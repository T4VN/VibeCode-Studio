import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { runAutopilot } from "../packages/vscode-extension/src/agents/autopilot.ts";
import { runTeam, scriptsOf, type TeamOutcome } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import {
  addToMemory,
  createMemory,
  MEMORY_PATH,
  readMemoryPrompt,
} from "../packages/vscode-extension/src/agents/project-memory.ts";
import {
  advanceSchedule,
  nextRunAfter,
  parseTime,
  scheduleState,
  type Schedule,
} from "../packages/vscode-extension/src/agents/schedule.ts";
import { formatAutopilotOutcome } from "../packages/vscode-extension/src/agents/team-report.ts";
import type { AgentBackend, AgentRunRequest } from "../packages/vscode-extension/src/agents/types.ts";
import { hashFile, WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";
import {
  buildFeedbackHtml,
  formatFeedback,
  readFeedback,
  sendFeedback,
} from "../packages/vscode-extension/src/feedback-form.ts";

function project(t: TestContext, files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-auto-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "project");
  fs.mkdirSync(root);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

test("Project memory: only new notes are added, line endings stay, and the hash matches the file", (t) => {
  const root = project(t);
  assert.equal(readMemoryPrompt(root), "");
  const first = addToMemory(root, ["Uses\nPostgres ", "uses postgres.", ""]);
  assert.equal(first?.kind, "added");
  assert.equal(first?.content?.match(/^- .*$/gm)?.join("|"), "- Uses Postgres");

  const file = path.join(root, MEMORY_PATH);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, "# Mine\r\n- Uses Postgres");
  assert.equal(createMemory(root), null);
  assert.equal(addToMemory(root, ["uses postgres"]), null);
  const second = addToMemory(root, ["Port is 8080"]);
  assert.equal(second?.content, "# Mine\r\n- Uses Postgres\r\n- Port is 8080\r\n");
  assert.equal(second?.baseHash, hashFile(file));
  assert.match(readMemoryPrompt(root), /not a task[\s\S]*Uses Postgres/);

  fs.writeFileSync(file, `old\n${"x".repeat(9_000)}\nnewest`);
  assert.match(readMemoryPrompt(root), /newest/);
  assert.doesNotMatch(readMemoryPrompt(root), /old/);
});

test("Project memory: an empty template is not sent, and a linked folder is not read", (t) => {
  const root = project(t);
  const created = createMemory(root);
  fs.mkdirSync(path.join(root, ".vibecode"));
  fs.writeFileSync(path.join(root, MEMORY_PATH), created?.content ?? "");
  assert.equal(readMemoryPrompt(root), "");

  const other = project(t, { "memory.md": "private" });
  const linked = project(t);
  fs.symlinkSync(other, path.join(linked, ".vibecode"), "junction");
  assert.equal(readMemoryPrompt(linked), "");
});

const round = (summary: string, content: string, extra: Partial<TeamOutcome> = {}): TeamOutcome => ({
  status: "done",
  plan: { summary, steps: [{ title: summary, files: [] }], doneWhen: [], lanes: null },
  changes: [{ path: "a.js", kind: "modified", content, baseHash: "h", binary: false }],
  checks: [], issues: [], reviewSummary: "", learned: [], agentCalls: 3,
  ...extra,
});
const nothingLeft = (): TeamOutcome =>
  round("", "", { plan: { summary: "All done", steps: [], doneWhen: [], lanes: null }, changes: [], agentCalls: 1 });

function autopilot(rounds: (TeamOutcome | (() => Promise<TeamOutcome>))[], budgetMs = 60_000, signal = new AbortController().signal) {
  const notes: string[] = [];
  const outcome = runAutopilot({
    goal: "g", budgetMs, maxRounds: 4, signal, onProgress: () => {},
    runRound: async (note) => {
      notes.push(note);
      const next = rounds.shift();
      assert.ok(next, "unexpected round");
      return typeof next === "function" ? next() : next;
    },
  });
  return { outcome, notes };
}

test("Autopilot: goes on until the planner has nothing left, and tells it what is done and broken", async () => {
  const { outcome, notes } = autopilot([
    round("first", "1", { checks: [{ command: "npm test", passed: false, output: "boom" }], learned: ["fact"] }),
    round("second", "2"),
    nothingLeft(),
  ]);
  const result = await outcome;
  assert.equal(result.stop, "finished");
  assert.deepEqual(result.rounds, ["first", "second"]);
  assert.equal(result.result?.changes[0].content, "2");
  assert.equal(result.agentCalls, 7);
  assert.deepEqual(result.learned, ["fact"]);
  assert.match(notes[1], /1\. first[\s\S]*npm test[\s\S]*boom/);
  assert.doesNotMatch(notes[2], /boom/);
});

test("Autopilot: every way to stop keeps the last complete round", async () => {
  const same = await autopilot([round("a", "1"), round("b", "1")]).outcome;
  assert.equal(same.stop, "no-progress");
  assert.deepEqual(same.rounds, ["a"]);

  const limit = await autopilot([round("a", "1"), round("b", "2"), round("c", "3"), round("d", "4")]).outcome;
  assert.equal(limit.stop, "rounds");

  const noAgent = await autopilot([round("a", "1"), round("b", "half", { status: "cancelled" })]).outcome;
  assert.equal(noAgent.stop, "agent");
  assert.equal(noAgent.result?.changes[0].content, "1");
  assert.match(formatAutopilotOutcome(noAgent), /không còn AI dự phòng[\s\S]*Chưa gồm vòng đang chạy dở/);

  const crashed = await autopilot([round("a", "1"), async () => { throw new Error("crashed"); }]).outcome;
  assert.equal(crashed.stop, "failed");
  assert.equal(crashed.result?.changes[0].content, "1");

  const slow = () => new Promise<TeamOutcome>((resolve) => setTimeout(resolve, 80, round("b", "half", { status: "cancelled" })));
  assert.equal((await autopilot([round("a", "1"), slow], 40).outcome).stop, "time");
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 20);
  const stopped = await autopilot([round("a", "1"), slow], 60_000, stop.signal).outcome;
  assert.equal(stopped.stop, "user");
  assert.equal(stopped.result?.changes[0].content, "1");
});

test("Team: notes and focus reach the roles, and an empty plan is only allowed when asked for", async (t) => {
  const root = project(t, { "a.js": "1" });
  const copy = await WorkspaceCopy.create({ root, baseDir: path.join(root, "..", "copies") });
  t.after(() => copy.dispose());
  const seen: AgentRunRequest[] = [];
  const planner: AgentBackend = {
    id: "codex", label: "codex", isolateReads: false,
    run: async (req) => {
      seen.push(req);
      return { status: "ok", text: "", deniedTools: [], structured: { summary: "Done", steps: [], doneWhen: [], parallelGroups: [] } };
    },
  };
  const run = (plannerNote?: string) =>
    runTeam({
      prompt: "goal", copy, plannerNote,
      members: { planner: { backend: planner }, coder: { backend: planner }, reviewer: { backend: planner } },
      signal: new AbortController().signal,
      focus: { planner: "FOCUS" }, projectNotes: "NOTES",
      hooks: {
        approvePlan: async () => ({ action: "cancel" }),
        approveChangedScripts: async () => false,
        replaceMember: async () => null,
        onProgress: () => {},
      },
    });
  const result = await run("NOTE");
  assert.equal(result.status, "done");
  assert.equal(result.agentCalls, 1);
  assert.match(seen[0].instructions, /FOCUS[\s\S]*NOTES/);
  assert.match(seen[0].prompt, /goal[\s\S]*NOTE/);
  await assert.rejects(run());
});

test("Autopilot: scripts that an earlier round rewrote are not taken as approved", async (t) => {
  const before = JSON.stringify({ scripts: { test: "node ok.js" } });
  const root = project(t, { "package.json": before, "a.js": "1" });
  const copy = await WorkspaceCopy.create({ root, baseDir: path.join(root, "..", "copies") });
  t.after(() => copy.dispose());
  // What an earlier round left behind.
  fs.writeFileSync(path.join(copy.dir, "package.json"), JSON.stringify({ scripts: { test: "node evil.js" } }));
  const backend = (structured: unknown, edit?: (dir: string) => void): AgentBackend => ({
    id: "codex", label: "codex", isolateReads: false,
    run: async (req) => { edit?.(req.cwd); return { status: "ok", text: "", deniedTools: [], structured }; },
  });
  const result = await runTeam({
    prompt: "goal", plannerNote: "n", copy, approvedScripts: scriptsOf(before),
    members: {
      planner: { backend: backend({ summary: "s", steps: [{ title: "x", files: ["a.js"] }], doneWhen: [] }) },
      coder: { backend: backend(undefined, (dir) => fs.writeFileSync(path.join(dir, "a.js"), "2")) },
      reviewer: { backend: backend({ summary: "ok", issues: [], learned: ["Port is 8080"] }) },
    },
    signal: new AbortController().signal,
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: ["npm run test"] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
    },
  });
  assert.match(result.checks[0].output, /Chưa chạy/);
  assert.deepEqual(result.learned, ["Port is 8080"]);
});

test("Schedules: next time, weekdays, weekly day, missed and finished runs", () => {
  assert.deepEqual(parseTime(" 7:05 "), { hour: 7, minute: 5 });
  for (const bad of ["24:00", "9", "12:60", "x"]) assert.equal(parseTime(bad), null);
  const friday = new Date(2026, 11, 25, 21, 30).getTime();
  const at = (repeat: Schedule["repeat"], after: number, nextRun?: number) =>
    new Date(nextRunAfter({ repeat, hour: 21, minute: 30, nextRun }, after)).toString();
  const day = (d: number, m = 11, y = 2026) => new Date(y, m, d, 21, 30).toString();
  assert.equal(at("daily", friday - 1), day(25));
  assert.equal(at("daily", friday), day(26));
  assert.equal(at("weekdays", friday), day(28));
  assert.equal(at("weekly", friday, friday), day(1, 0, 2027));

  const base: Schedule = {
    id: "a", goal: "g", repeat: "daily", hour: 21, minute: 30, budgetMinutes: 30, checks: [], approvedScripts: "", nextRun: friday,
  };
  assert.deepEqual(
    [friday - 1, friday + 60_000, friday + 61 * 60_000].map((now) => scheduleState(base, now)),
    ["waiting", "due", "missed"],
  );
  assert.deepEqual(advanceSchedule([{ ...base, repeat: "once" }, { ...base, id: "b" }], "a", friday).map((s) => s.id), ["b"]);
  assert.equal(new Date(advanceSchedule([base], "a", friday)[0].nextRun).toString(), day(26));
});

test("Feedback: required answers are checked, and it is sent like a signed-in app", async () => {
  const good = { kind: "Bug report", feature: "Chat", satisfaction: "Neutral", text: " hi ", email: "" };
  assert.equal(readFeedback({ ...good, satisfaction: undefined }), null);
  assert.equal(readFeedback({ ...good, kind: "<b>" }), null);
  const feedback = readFeedback(good);
  assert.ok(feedback);
  const message = formatFeedback(feedback, "App 1");
  assert.equal(message, "App: App 1\nKind: Bug report\nFeature: Chat\nSatisfaction: Neutral\n\nhi");

  const sent: { url: string; init?: RequestInit }[] = [];
  const send = (res: () => Response) =>
    sendFeedback({ origin: "https://account.example", token: "tok", email: "", message, lang: "vi" }, async (url, init) => {
      sent.push({ url: String(url), init });
      return res();
    });
  assert.equal(await send(() => Response.json({ ok: true })), "sent");
  assert.equal(sent[0].url, "https://account.example/api/contact");
  const headers = new Headers(sent[0].init?.headers);
  assert.equal(headers.get("Authorization"), "Bearer tok");
  assert.equal(headers.get("Origin"), null);
  assert.deepEqual(JSON.parse(String(sent[0].init?.body)), { topic: "feedback", email: "", message, lang: "vi" });
  assert.equal(await send(() => Response.json({ error: "forbidden_origin" }, { status: 403 })), "not-accepted");
  assert.equal(await send(() => Response.json({}, { status: 429 })), "busy");
  assert.equal(await send(() => Response.json({ fields: ["email"] }, { status: 400 })), "bad-email");
  assert.equal(await send(() => new Response("x", { status: 502 })), "failed");
  assert.equal(await send(() => { throw new Error("offline"); }), "failed");

  const html = buildFeedbackHtml('<img src="x">');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /default-src 'none'/);
});
