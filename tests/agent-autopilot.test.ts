import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { runAutopilot } from "../packages/vscode-extension/src/agents/autopilot.ts";
import {
  buildReReviewAddendum,
  isCopySetupCommand,
  runTeam,
  scriptsOf,
  splitSetupAndChecks,
  type TeamOutcome,
} from "../packages/vscode-extension/src/agents/orchestrator.ts";
import {
  addToMemory,
  createMemory,
  detectRepeatedUserRule,
  filterMemoryCandidates,
  MEMORY_PATH,
  memoryNoteHash,
  noteHoldsSecret,
  readMemoryPrompt,
} from "../packages/vscode-extension/src/agents/project-memory.ts";
import {
  advanceSchedule,
  nextRunAfter,
  parseAutopilotDurationInput,
  parseAutopilotMaxRoundsInput,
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

test("Project memory suggestion: noteHoldsSecret, filterMemoryCandidates, and detectRepeatedUserRule", (t) => {
  const fakeKey = ["sk", "live", "b2".repeat(14)].join("_");
  const dbSecret = "postgres://app:S3cretPassw0rd@db.example.com:5432/prod";

  // noteHoldsSecret flags leaked keys/passwords/headers/tokens while preserving long file paths.
  assert.equal(noteHoldsSecret(`Use key ${fakeKey}`), true);
  assert.equal(noteHoldsSecret(`DATABASE_URL=${dbSecret}`), true);
  assert.equal(noteHoldsSecret('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret'), true);
  assert.equal(noteHoldsSecret("--api-key=superSecretValue123"), true);
  assert.equal(
    noteHoldsSecret("Keep AgentController in packages/vscode-extension/src/agents/agent-controller.ts:142"),
    false,
  );
  assert.equal(noteHoldsSecret("Luôn dùng cf dev với cloudflare.config.ts thay vì npx wrangler."), false);

  const root = project(t);
  fs.mkdirSync(path.join(root, ".vibecode"), { recursive: true });
  fs.writeFileSync(path.join(root, MEMORY_PATH), "# Project memory\n\n- Port is 8080\n");

  const dismissed = new Set([memoryNoteHash("Luôn dùng Tiếng Việt trong giao diện")]);
  const filtered = filterMemoryCandidates(
    root,
    [
      "port is 8080.",
      `API_TOKEN=${fakeKey}`,
      "Luôn dùng Tiếng Việt trong giao diện",
      "Luôn dùng Node.js LTS thay vì Bun",
      "luôn dùng node.js lts thay vì bun.",
    ],
    dismissed,
  );
  assert.deepEqual(filtered, ["Luôn dùng Node.js LTS thay vì Bun"]);

  // Repeated rule in Vietnamese picks the latest wording.
  const viRepeat = detectRepeatedUserRule(root, [
    "Tạo trang chủ. Đừng dùng Tailwind, viết CSS thuần.",
    "Thêm trang giới thiệu.",
    "Mình nhắc lại: đừng dùng Tailwind, chỉ viết CSS thuần với biến --vb-*.",
  ]);
  assert.ok(viRepeat);
  assert.equal(viRepeat.source, "chat");
  assert.deepEqual(viRepeat.notes, ["Mình nhắc lại: đừng dùng Tailwind, chỉ viết CSS thuần với biến --vb-*."]);

  // Repeated rule in English.
  const enRepeat = detectRepeatedUserRule(root, [
    "Please always use Vitest instead of Jest for unit tests.",
    "Add tests for login. Always use Vitest instead of Jest.",
  ]);
  assert.ok(enRepeat);
  assert.deepEqual(enRepeat.notes, ["Always use Vitest instead of Jest."]);

  // Opposite-direction flip (user changed their mind) must NOT trigger a suggestion.
  const flipped = detectRepeatedUserRule(root, [
    "Luôn dùng Tailwind cho mọi trang.",
    "Thôi đổi ý rồi, đừng dùng Tailwind nữa.",
  ]);
  assert.equal(flipped, null);
});

test("Autopilot & Team: setupCommands install once across 2 rounds unless manifests change, Re-review gets high issues, and usage/costUsd accumulate", async (t) => {
  assert.equal(isCopySetupCommand(" npm ci "), true);
  assert.equal(isCopySetupCommand("npm test"), false);
  assert.deepEqual(splitSetupAndChecks({ action: "approve", checks: ["npm ci", "npm run test"] }), {
    setupCommands: ["npm ci"],
    checks: ["npm run test"],
  });

  const counterDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-setup-count-"));
  t.after(() => fs.rmSync(counterDir, { recursive: true, force: true }));
  const installCountFile = path.join(counterDir, "installs.txt").replaceAll("\\", "/");
  const testCountFile = path.join(counterDir, "tests.txt").replaceAll("\\", "/");

  const root = project(t, {
    "package.json": JSON.stringify({
      name: "demo",
      scripts: { test: "node check.mjs" },
      dependencies: { a: "1.0.0" },
    }),
    "packages/web/package.json": JSON.stringify({ name: "web", dependencies: { b: "1.0.0" } }),
    "install.mjs": `import fs from "node:fs"; fs.appendFileSync("${installCountFile}", "1");\n`,
    "check.mjs": `import fs from "node:fs"; fs.appendFileSync("${testCountFile}", "1");\n`,
    "a.js": "export const a = 0;\n",
  });
  const copy = await WorkspaceCopy.create({ root, baseDir: path.join(root, "..", "copies") });
  t.after(() => copy.dispose());

  let roundNum = 0;
  const reviewerPrompts: string[] = [];

  const outcome = await runAutopilot({
    goal: "ship feature",
    budgetMs: 60_000,
    signal: new AbortController().signal,
    onProgress: () => {},
    runRound: (plannerNote, signal) => {
      roundNum++;
      const currentRound = roundNum;
      let reviewerTurn = 0;
      let coderTurn = 0;

      const planner: AgentBackend = {
        id: "api-openai",
        label: "OpenAI",
        isolateReads: false,
        run: async () => ({
          status: "ok",
          text: "",
          deniedTools: [],
          usage: { inputTokens: 100, outputTokens: 40, cachedInputTokens: 20 },
          costUsd: 0.01,
          structured:
            currentRound <= 2
              ? {
                  summary: `Round ${currentRound}`,
                  steps: [{ title: `Edit in round ${currentRound}`, files: ["a.js"] }],
                  doneWhen: [],
                  parallelGroups: [],
                }
              : { summary: "All done", steps: [], doneWhen: [], parallelGroups: [] },
        }),
      };

      const coder: AgentBackend = {
        id: "codex",
        label: "Codex",
        isolateReads: false,
        run: async (req) => {
          coderTurn++;
          fs.writeFileSync(path.join(req.cwd, "a.js"), `export const a = "${currentRound}.${coderTurn}";\n`);
          return {
            status: "ok",
            text: "done",
            deniedTools: [],
            usage: { inputTokens: 200, outputTokens: 80 },
          };
        },
      };

      const reviewer: AgentBackend = {
        id: "api-anthropic",
        label: "Claude",
        isolateReads: false,
        run: async (req) => {
          reviewerTurn++;
          reviewerPrompts.push(req.prompt);
          // In round 1, fail first review with 1 high + 1 low issue to exercise Retest + Re-review.
          const issues =
            currentRound === 1 && reviewerTurn === 1
              ? [
                  { severity: "high", file: "a.js", message: "Missing null check" },
                  { severity: "low", file: "a.js", message: "Minor naming nit" },
                ]
              : [];
          return {
            status: "ok",
            text: "",
            deniedTools: [],
            usage: { inputTokens: 150, outputTokens: 50 },
            costUsd: 0.02,
            structured: { summary: "Reviewed", issues, learned: [] },
          };
        },
      };

      return runTeam({
        prompt: "ship feature",
        plannerNote,
        copy,
        members: {
          planner: { backend: planner },
          coder: { backend: coder },
          reviewer: { backend: reviewer },
        },
        signal,
        hooks: {
          approvePlan: async () => ({
            action: "approve",
            setupCommands: [`"${process.execPath}" install.mjs`],
            checks: [`"${process.execPath}" check.mjs`],
          }),
          approveChangedScripts: async () => false,
          replaceMember: async () => null,
          onProgress: () => {},
        },
      });
    },
  });

  assert.equal(outcome.stop, "finished");
  assert.deepEqual(outcome.rounds, ["Round 1", "Round 2"]);

  // Round 1 had 2 code/test/review passes (initial + 1 fix), Round 2 had 1 pass => 3 test runs, ONLY 1 install run!
  const installRuns = fs.readFileSync(installCountFile, "utf8").length;
  const testRuns = fs.readFileSync(testCountFile, "utf8").length;
  assert.equal(installRuns, 1, "setupCommands must run only once across Retest AND Autopilot round 2");
  assert.equal(testRuns, 3, "checks must run on every pass");

  // Re-review prompt verification: first review has no addendum; re-review has ONLY the high issue (no low nit).
  assert.doesNotMatch(reviewerPrompts[0], /Previous high-severity issues/);
  assert.match(reviewerPrompts[1], /Previous high-severity issues[\s\S]*1\. \[a\.js\] Missing null check/);
  assert.doesNotMatch(reviewerPrompts[1], /Minor naming nit/);
  assert.equal(buildReReviewAddendum([]), "");

  // Now simulate Round 3 where coder updates packages/web/package.json -> setupCommands MUST re-run!
  await runTeam({
    prompt: "add workspace dep",
    copy,
    members: {
      planner: {
        backend: {
          id: "codex",
          label: "Codex",
          isolateReads: false,
          run: async () => ({
            status: "ok",
            text: "",
            deniedTools: [],
            structured: { summary: "Add dep", steps: [{ title: "Add dep", files: ["packages/web/package.json"] }], doneWhen: [], parallelGroups: [] },
          }),
        },
      },
      coder: {
        backend: {
          id: "codex",
          label: "Codex",
          isolateReads: false,
          run: async (req) => {
            fs.writeFileSync(
              path.join(req.cwd, "packages/web/package.json"),
              JSON.stringify({ name: "web", dependencies: { b: "1.0.0", c: "2.0.0" } }),
            );
            return { status: "ok", text: "added", deniedTools: [] };
          },
        },
      },
      reviewer: {
        backend: {
          id: "codex",
          label: "Codex",
          isolateReads: false,
          run: async () => ({
            status: "ok",
            text: "",
            deniedTools: [],
            structured: { summary: "ok", issues: [], learned: [] },
          }),
        },
      },
    },
    signal: new AbortController().signal,
    hooks: {
      approvePlan: async () => ({
        action: "approve",
        setupCommands: [`"${process.execPath}" install.mjs`],
        checks: [`"${process.execPath}" check.mjs`],
      }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
    },
  });
  assert.equal(fs.readFileSync(installCountFile, "utf8").length, 2, "monorepo manifest change triggers reinstall");

  // Usage & costUsd accumulation across all 3 Autopilot rounds:
  // Planners: 3 calls * (100 in, 40 out, 20 cached, $0.01) = 300 in, 120 out, 60 cached, $0.03
  // Coders:   3 calls * (200 in, 80 out, CLI no $)          = 600 in, 240 out
  // Reviewers:3 calls * (150 in, 50 out, $0.02)             = 450 in, 150 out, $0.06
  assert.deepEqual(outcome.usage, {
    inputTokens: 1350,
    outputTokens: 510,
    cachedInputTokens: 60,
  });
  assert.ok(outcome.costUsd !== undefined && Math.abs(outcome.costUsd - 0.09) < 1e-9, `costUsd=${outcome.costUsd}`);
});

test("Autopilot: custom duration & maxRounds parsers, unlimited time/rounds (>12 rounds), and 32-bit timeout clamping", async () => {
  // Duration input parser: minutes, hours, Vietnamese & English units, combined 1h30, and bounds [1, 10080]
  assert.equal(parseAutopilotDurationInput("45"), 45);
  assert.equal(parseAutopilotDurationInput(" 90m "), 90);
  assert.equal(parseAutopilotDurationInput("90p"), 90);
  assert.equal(parseAutopilotDurationInput("90 min"), 90);
  assert.equal(parseAutopilotDurationInput("90 phút"), 90);
  assert.equal(parseAutopilotDurationInput("6h"), 360);
  assert.equal(parseAutopilotDurationInput("6g"), 360);
  assert.equal(parseAutopilotDurationInput("1.5h"), 90);
  assert.equal(parseAutopilotDurationInput("6 giờ"), 360);
  assert.equal(parseAutopilotDurationInput("6 hours"), 360);
  assert.equal(parseAutopilotDurationInput("1h30"), 90);
  assert.equal(parseAutopilotDurationInput("1h30m"), 90);
  assert.equal(parseAutopilotDurationInput("168h"), 10_080);
  for (const invalid of ["", "   ", "0", "-15", "0m", "169h", "10081", "1h60", "abc", "2d"]) {
    assert.equal(parseAutopilotDurationInput(invalid), null, `Expected null for duration "${invalid}"`);
  }

  // Max rounds parser: blank -> 0 (unlimited), "1".."500" -> integer, else null
  assert.equal(parseAutopilotMaxRoundsInput(""), 0);
  assert.equal(parseAutopilotMaxRoundsInput("   "), 0);
  assert.equal(parseAutopilotMaxRoundsInput("1"), 1);
  assert.equal(parseAutopilotMaxRoundsInput("15"), 15);
  assert.equal(parseAutopilotMaxRoundsInput("500"), 500);
  for (const invalid of ["0", "-3", "1.5", "501", "abc"]) {
    assert.equal(parseAutopilotMaxRoundsInput(invalid), null, `Expected null for maxRounds "${invalid}"`);
  }

  // Unlimited time (budgetMs: 0) + unlimited rounds (maxRounds: 0) runs past 12 rounds and stops on "finished"
  const progressLines: string[] = [];
  let rCount = 0;
  const unlimitedFinished = await runAutopilot({
    goal: "big refactor",
    budgetMs: 0,
    maxRounds: 0,
    signal: new AbortController().signal,
    onProgress: (line) => progressLines.push(line),
    runRound: async () => {
      rCount++;
      return rCount <= 14 ? round(`step-${rCount}`, `v${rCount}`) : nothingLeft();
    },
  });
  assert.equal(unlimitedFinished.stop, "finished");
  assert.equal(unlimitedFinished.rounds.length, 14);
  assert.match(progressLines[13], /vòng 14 \(không giới hạn\)/);

  // Unlimited time + unlimited rounds still stops on "no-progress"
  let stuckTurn = 0;
  const unlimitedNoProgress = await runAutopilot({
    goal: "stuck",
    budgetMs: 0,
    maxRounds: 0,
    signal: new AbortController().signal,
    onProgress: () => {},
    runRound: async () => {
      stuckTurn++;
      return round(`s-${stuckTurn}`, "same-content");
    },
  });
  assert.equal(unlimitedNoProgress.stop, "no-progress");
  assert.equal(unlimitedNoProgress.rounds.length, 1);

  // Unlimited time + unlimited rounds still stops cleanly on user Stop
  const userStop = new AbortController();
  let abortTurn = 0;
  const unlimitedStopped = await runAutopilot({
    goal: "cancel me",
    budgetMs: 0,
    maxRounds: 0,
    signal: userStop.signal,
    onProgress: () => {},
    runRound: async (_note, sig) => {
      abortTurn++;
      if (abortTurn === 2) {
        userStop.abort();
        assert.equal(sig.aborted, true);
        return round("r2", "partial", { status: "cancelled" });
      }
      return round("r1", "ok-1");
    },
  });
  assert.equal(unlimitedStopped.stop, "user");
  assert.deepEqual(unlimitedStopped.rounds, ["r1"]);

  // Unlimited time + custom maxRounds (15) stops at 15 rounds with finite progress message
  const finiteProgress: string[] = [];
  let customCount = 0;
  const customCap = await runAutopilot({
    goal: "15 rounds",
    budgetMs: 0,
    maxRounds: 15,
    signal: new AbortController().signal,
    onProgress: (line) => finiteProgress.push(line),
    runRound: async () => {
      customCount++;
      return round(`c-${customCount}`, `val-${customCount}`);
    },
  });
  assert.equal(customCap.stop, "rounds");
  assert.equal(customCap.rounds.length, 15);
  assert.match(finiteProgress[14], /vòng 15, tối đa 15/);

  // Multi-day custom budgetMs (> 2_147_483_647 ms) clamps safely without ERR_OUT_OF_RANGE
  const multiDay = await runAutopilot({
    goal: "7 days",
    budgetMs: 5_000_000_000,
    signal: new AbortController().signal,
    onProgress: () => {},
    runRound: async () => nothingLeft(),
  });
  assert.equal(multiDay.stop, "finished");
});
