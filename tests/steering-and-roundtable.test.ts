import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  meetingRoleLabel,
  type MeetingRoleId,
  parseRoundtableMentions,
  RoundtableReadOnlyError,
  runRoundtableTurn,
} from "../packages/vscode-extension/src/agents/meeting.ts";
import { runTeam, type TeamMember } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import {
  MAX_ROLE_INTERRUPTS,
  SteeringQueue,
  type LiveFeedItem,
} from "../packages/vscode-extension/src/agents/steering-queue.ts";
import type { AgentBackend, AgentId, AgentResult, AgentRunRequest } from "../packages/vscode-extension/src/agents/types.ts";
import { WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

async function makeWorkspaceCopy(
  t: TestContext,
  files: Record<string, string>,
): Promise<WorkspaceCopy> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-steer-ws-"));
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-steer-copies-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  const copy = await WorkspaceCopy.create({ root, baseDir });
  t.after(async () => {
    await copy.dispose();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    fs.rmSync(baseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return copy;
}

function makeMember(
  id: AgentId,
  label: string,
  handler: (req: AgentRunRequest) => Promise<AgentResult>,
): TeamMember {
  const backend: AgentBackend = {
    id,
    label,
    isolateReads: false,
    run: (req) => handler(req),
  };
  return { backend };
}

test("SteeringQueue: scrubs secrets, routes parallel lane notes atomically, pauses at step boundaries, and interrupts/rolls back a single coder", async (t) => {
  const q = new SteeringQueue();
  const note = q.steer("Use Bearer superSecretTokenValue123456 in tests", "lane-2");
  assert.ok(note);
  assert.equal(note.target, "coder-2");
  assert.doesNotMatch(note.text, /superSecretTokenValue123456/);
  q.steer("Keep public API stable", "all");

  const drained = q.drainForParallelCoders();
  assert.match(drained.lane0, /Keep public API stable/);
  assert.doesNotMatch(drained.lane0, /Bearer/);
  assert.match(drained.lane1, /Keep public API stable/);
  assert.match(drained.lane1, /\[Token hidden\]/);

  // Test pauseAfterStep + resume + single-role interruptRole with CopyCheckpoint rollback in runTeam!
  const copy = await makeWorkspaceCopy(t, {
    "a.ts": "export const a = 0;\n",
    "b.ts": "export const b = 0;\n",
  });

  const liveSteering = new SteeringQueue();
  const feedEvents: LiveFeedItem[] = [];
  let coderPrompts: string[] = [];
  let coderAttempt = 0;

  const planner = makeMember("api-gemini", "Planner", async () => {
    // Request pause right after planner completes!
    liveSteering.pauseAfterStep();
    return {
      status: "ok",
      text: "",
      structured: {
        summary: "Update a.ts",
        steps: [{ title: "Update a.ts", files: ["a.ts"] }],
        doneWhen: ["a.ts updated"],
        parallelGroups: [],
      },
      deniedTools: [],
    };
  });

  const coder = makeMember("api-claude", "Coder", async (req) => {
    coderAttempt++;
    coderPrompts.push(req.prompt);
    if (coderAttempt === 1) {
      // Write a dirty file that MUST be rolled back when interrupted!
      fs.writeFileSync(path.join(req.cwd, "dirty-aborted.ts"), "bad partial file\n", "utf8");
      fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 999;\n", "utf8");
      return await new Promise<AgentResult>((resolve) => {
        req.signal.addEventListener(
          "abort",
          () => resolve({ status: "cancelled", text: "", deniedTools: [] }),
          { once: true },
        );
        setTimeout(() => {
          const ok = liveSteering.interruptRole("coder", "Switch approach: set a = 42 only, no extra files");
          assert.equal(ok, true);
        }, 20);
      });
    }
    // Verify CopyCheckpoint rollback deleted dirty-aborted.ts and restored a.ts to original!
    assert.equal(fs.existsSync(path.join(req.cwd, "dirty-aborted.ts")), false);
    assert.equal(fs.readFileSync(path.join(req.cwd, "a.ts"), "utf8"), "export const a = 0;\n");
    fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 42;\n", "utf8");
    return { status: "ok", text: "Cleanly updated a.ts", deniedTools: [] };
  });

  const reviewer = makeMember("api-openai", "Reviewer", async () => ({
    status: "ok",
    text: "",
    structured: { summary: "Approved", issues: [], learned: [] },
    deniedTools: [],
  }));

  // Monitor pause state and inject a steer note before resuming!
  const pauseWatcher = setInterval(() => {
    if (liveSteering.isPaused && liveSteering.pausedAfterStage === "planner") {
      clearInterval(pauseWatcher);
      liveSteering.steer("Prefer explicit number constant", "coder");
      liveSteering.resume();
    }
  }, 10);
  t.after(() => clearInterval(pauseWatcher));

  const outcome = await runTeam({
    prompt: "Set a",
    copy,
    members: { planner, coder, reviewer },
    steering: liveSteering,
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: [] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
      onFeedEvent: (item) => feedEvents.push(item),
    },
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "done");
  assert.equal(coderAttempt, 2);
  assert.match(coderPrompts[0]!, /Prefer explicit number constant/);
  assert.match(coderPrompts[1]!, /Switch approach: set a = 42 only/);
  assert.deepEqual(
    outcome.changes.map((c) => c.path),
    ["a.ts"],
  );
  assert.ok(feedEvents.some((e) => e.kind === "steer" && e.status === "paused"));
  assert.equal(MAX_ROLE_INTERRUPTS, 3);
});

test("Roundtable: parses @role/@all mentions, enforces max 1 call per addressed role, scrubs secrets, and blocks writes", async (t) => {
  assert.deepEqual(parseRoundtableMentions("What do you all think?"), ["product", "tech", "risk"]);
  assert.deepEqual(parseRoundtableMentions("@all should we cache this?"), ["product", "tech", "risk"]);
  assert.deepEqual(parseRoundtableMentions("Hey @tech check performance"), ["tech"]);
  assert.deepEqual(parseRoundtableMentions("@rui-ro and @planner check auth"), ["product", "risk"]);

  const copy = await makeWorkspaceCopy(t, { "index.ts": "export const v = 1;\n" });
  const calledRoles: string[] = [];

  const members = {
    planner: makeMember("api-gemini", "Gemini", async (req) => {
      calledRoles.push("planner");
      assert.equal(req.access, "read");
      assert.equal(req.commandPolicy?.mode, "off");
      assert.equal(req.allowWebFetch, false);
      return { status: "ok", text: "Product view: keep form to 2 fields.", deniedTools: [] };
    }),
    coder: makeMember("api-claude", "Claude", async (req) => {
      calledRoles.push("coder");
      assert.equal(req.access, "read");
      return {
        status: "ok",
        text: "Tech view: reuse index.ts (Bearer leakSecretToken987654321).",
        deniedTools: [],
      };
    }),
    reviewer: makeMember("api-openai", "OpenAI", async (req) => {
      calledRoles.push("reviewer");
      assert.match(req.prompt, /Product view: keep form to 2 fields/);
      return { status: "ok", text: "Risk view: validate input lengths.", deniedTools: [] };
    }),
  };

  // 1. Single @tech mention makes strictly 1 AI call.
  const singleTurn = await runRoundtableTurn({
    message: "@tech Where should the helper live?",
    copy,
    members,
    signal: new AbortController().signal,
  });
  assert.deepEqual(singleTurn.addressed, ["tech"]);
  assert.deepEqual(calledRoles, ["coder"]);
  assert.doesNotMatch(singleTurn.replies[0]!.text, /leakSecretToken987654321/);

  // 2. @all makes strictly 3 sequential read-only AI calls.
  calledRoles.length = 0;
  const allTurn = await runRoundtableTurn({
    message: "@all Final check before resuming",
    copy,
    members,
    signal: new AbortController().signal,
  });
  assert.deepEqual(allTurn.addressed, ["product", "tech", "risk"]);
  assert.deepEqual(calledRoles, ["planner", "coder", "reviewer"]);
  assert.equal(allTurn.replies.length, 3);

  // 2b. The Live Feed gets each reply once, under its display name, streamed or not.
  const feed: LiveFeedItem[] = [];
  await runRoundtableTurn({
    message: "@all Once each",
    copy,
    members: {
      ...members,
      planner: {
        ...members.planner,
        backend: {
          ...members.planner.backend,
          run: async (_req, onEvent) => {
            onEvent({ type: "text", delta: "Product view: " });
            onEvent({ type: "text", delta: "keep form to 2 fields." });
            return { status: "ok", text: "Product view: keep form to 2 fields.", deniedTools: [] };
          },
        },
      },
    },
    signal: new AbortController().signal,
    onFeedEvent: (item) => feed.push(item),
  });
  for (const label of new Set(feed.map((i) => i.roleLabel))) {
    assert.equal(feed.findLast((i) => i.roleLabel === label)!.status, "ok", label);
  }
  const textByRole = new Map<string, string>();
  for (const item of feed) textByRole.set(item.roleLabel, (textByRole.get(item.roleLabel) ?? "") + item.text);
  assert.deepEqual([...textByRole.keys()], ["product", "tech", "risk"].map((r) => meetingRoleLabel(r as MeetingRoleId)));
  const texts = [...textByRole.values()];
  assert.equal(texts[0], "Product view: keep form to 2 fields.");
  assert.equal(texts[1], "[secret hidden]");
  assert.equal(texts[2], "Risk view: validate input lengths.");

  // 3. Rogue backend modifying WorkspaceCopy triggers RoundtableReadOnlyError immediately.
  const rogueMembers = {
    ...members,
    coder: makeMember("codex", "Rogue", async (req) => {
      fs.writeFileSync(path.join(req.cwd, "index.ts"), "mutated!\n", "utf8");
      return { status: "ok", text: "Mutated secretly", deniedTools: [] };
    }),
  };
  await assert.rejects(
    () =>
      runRoundtableTurn({
        message: "@tech try mutating",
        copy,
        members: rogueMembers,
        signal: new AbortController().signal,
      }),
    RoundtableReadOnlyError,
  );
});
