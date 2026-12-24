import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import { createCliBackend } from "../packages/vscode-extension/src/agents/backends.ts";
import { findOnPath, locateCli } from "../packages/vscode-extension/src/agents/cli-locator.ts";
import {
  runTeam,
  type TeamHooks,
  type TeamRequest,
} from "../packages/vscode-extension/src/agents/orchestrator.ts";
import type {
  AgentBackend,
  AgentEvent,
  AgentId,
  AgentResult,
  AgentRunRequest,
  CliAgentId,
} from "../packages/vscode-extension/src/agents/types.ts";
import {
  describeChange,
  hashFile,
  isSecretFile,
  listProjectFiles,
  ProjectTooLargeError,
  removeStaleCopies,
  WorkspaceCopy,
} from "../packages/vscode-extension/src/agents/workspace-copy.ts";

const fakeCli = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-agent-cli.mjs");

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-agents-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

function writeTree(root: string, files: Record<string, string | Buffer>): void {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
}

async function runFake(
  id: CliAgentId,
  scenario: string,
  extra: Partial<AgentRunRequest> = {},
): Promise<{ result: AgentResult; events: AgentEvent[] }> {
  const events: AgentEvent[] = [];
  const result = await createCliBackend(id, () => process.execPath, [fakeCli, scenario]).run(
    {
      cwd: os.tmpdir(),
      access: "read",
      instructions: "RULES",
      prompt: 'Sửa "lỗi" & $HOME',
      timeoutMs: 20_000,
      signal: new AbortController().signal,
      ...extra,
    },
    (e) => events.push(e),
  );
  return { result, events };
}

test("Agent CLIs: output is parsed, prompts go through stdin, read-only stays read-only", async () => {
  const [claude, claudeEdit, codex, agy] = await Promise.all([
    runFake("claude-code", "claude-ok"),
    runFake("claude-code", "claude-ok", { access: "edit", resumeSessionId: "old", model: "opus" }),
    runFake("codex", "codex-ok", { resumeSessionId: "old" }),
    runFake("antigravity", "agy-ok"),
  ]);
  const echoed = (r: AgentResult) => JSON.parse(r.text) as { args: string[]; stdin: string };

  assert.equal(claude.result.status, "ok");
  assert.equal(claude.result.sessionId, "s1");
  assert.deepEqual(claude.result.deniedTools, ["Write"]);
  assert.deepEqual(claude.result.usage, { inputTokens: 15, outputTokens: 3 });
  assert.equal(claude.events.map((e) => (e.type === "text" ? e.delta : "")).join(""), "Xin chào");
  assert.ok(claude.events.some((e) => e.type === "tool" && e.target === "a.js"));
  const read = echoed(claude.result);
  assert.equal(read.stdin, 'RULES\n\nSửa "lỗi" & $HOME');
  assert.equal(read.args[read.args.indexOf("--tools") + 1], "Read,Grep,Glob");
  assert.ok(read.args.includes("--restricted") && read.args.includes("--strict-mcp-config"));
  assert.ok(!read.args.includes("acceptEdits"));
  const edit = echoed(claudeEdit.result).args;
  assert.equal(edit[edit.indexOf("--tools") + 1], "Read,Grep,Glob,Edit,Write");
  assert.equal(edit[edit.indexOf("--resume") + 1], "old");

  assert.equal(codex.result.status, "ok");
  assert.equal(codex.result.sessionId, "t1");
  const codexArgs = echoed(codex.result).args;
  assert.equal(codexArgs[codexArgs.indexOf("--sandbox") + 1], "read-only");
  assert.deepEqual(codexArgs.slice(-3), ["resume", "old", "-"]);

  assert.equal(agy.result.status, "ok");
  assert.equal(agy.result.sessionId, "c1");
  const agyRun = echoed(agy.result);
  assert.ok(agyRun.args.includes("--mode=plan"));
  assert.match((JSON.parse(agyRun.stdin) as { message: { content: string } }).message.content, /lỗi/);

  for (const args of [read.args, edit, codexArgs, agyRun.args]) {
    assert.doesNotMatch(args.join(" "), /dangerously|bypassPermissions|danger-full-access|yolo/i);
  }
});

test("Agent CLIs: failures are told apart and never look like success", async () => {
  const [signedOut, quota, codexQuota, silent, badFlag, missing] = await Promise.all([
    runFake("claude-code", "claude-signed-out"),
    runFake("claude-code", "claude-quota"),
    runFake("codex", "codex-failed"),
    runFake("antigravity", "silent"),
    runFake("claude-code", "bad-flag"),
    createCliBackend("codex", () => null).run(
      { cwd: ".", access: "read", instructions: "", prompt: "", timeoutMs: 1, signal: new AbortController().signal },
      () => {},
    ),
  ]);
  assert.equal(signedOut.result.errorKind, "not-signed-in");
  assert.equal(quota.result.errorKind, "quota");
  assert.equal(codexQuota.result.errorKind, "quota");
  assert.equal(silent.result.errorKind, "unsupported-version");
  assert.equal(badFlag.result.errorKind, "unsupported-version");
  assert.equal(missing.errorKind, "not-installed");
  for (const r of [signedOut.result, quota.result, codexQuota.result, silent.result, badFlag.result, missing]) {
    assert.equal(r.status, "failed");
  }
});

test("Agent CLIs: a hanging program is stopped on timeout and on request", async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 700);
  const [timedOut, cancelled] = await Promise.all([
    runFake("claude-code", "hang", { timeoutMs: 700 }),
    runFake("claude-code", "hang", { signal: stop.signal }),
  ]);
  assert.equal(timedOut.result.status, "timeout");
  assert.equal(cancelled.result.status, "cancelled");
});

test("Agent CLIs: programs are never picked from a relative PATH entry", (t) => {
  const dir = tempDir(t);
  const name = process.platform === "win32" ? "agy.exe" : "agy";
  writeTree(dir, { [name]: "x" });
  fs.chmodSync(path.join(dir, name), 0o755);
  const originalPath = process.env.PATH;
  const originalCwd = process.cwd();
  t.after(() => {
    process.env.PATH = originalPath;
    process.chdir(originalCwd);
  });
  process.chdir(dir);
  process.env.PATH = `.${path.delimiter}`;
  assert.equal(findOnPath("agy"), null);
  process.env.PATH = dir;
  assert.equal(findOnPath("agy"), path.join(dir, name));
  assert.equal(locateCli("antigravity", `.${path.sep}${name}`), null);
  process.chdir(originalCwd);
});

const PROJECT = {
  "src/a.js": "line1\r\nline2\r\nline3\r\n",
  "src/old.js": "old\n",
  "logo.png": Buffer.from([0x89, 0x50, 0, 1]),
  ".env": "SECRET=1\n",
  ".env.example": "SECRET=\n",
  "node_modules/dep/index.js": "x",
  "logs/today.log": "x",
  "logs/keep.log": "x",
  ".gitignore": "*.log\n!keep.log\n/tmp\n",
  "tmp/x.txt": "x",
  "sub/tmp/y.txt": "y",
};

for (const mode of ["with git", "without git"] as const) {
  test(`Temporary copy ${mode}: skips secrets and ignored files, reports every change`, async (t) => {
    const dir = tempDir(t);
    const root = path.join(dir, "project");
    writeTree(root, PROJECT);
    if (mode === "with git") {
      execFileSync("git", ["init", "-q"], { cwd: root });
    } else {
      const originalPath = process.env.PATH;
      process.env.PATH = "";
      t.after(() => {
        process.env.PATH = originalPath;
      });
    }
    const baseDir = path.join(dir, "copies");
    const copy = await WorkspaceCopy.create({ root, baseDir });
    const has = (rel: string) => fs.existsSync(path.join(copy.dir, rel));
    assert.deepEqual(
      ["src/a.js", ".env.example", "logs/keep.log", "sub/tmp/y.txt"].map(has),
      [true, true, true, true],
    );
    assert.deepEqual(
      [".env", "node_modules", "logs/today.log", "tmp/x.txt", ".git"].map(has),
      [false, false, false, false, false],
    );
    assert.deepEqual(await copy.changes(), []);

    writeTree(copy.dir, {
      "src/a.js": "line1\r\nCHANGED\r\nline3\r\n",
      "src/new.js": "new\n",
      "logo.png": Buffer.from([0x89, 0x50, 0, 2]),
      "node_modules/dep/index.js": "installed",
    });
    fs.rmSync(path.join(copy.dir, "src/old.js"));
    const changes = await copy.changes();
    assert.deepEqual(
      changes.map((c) => [c.path, c.kind, c.binary]),
      [
        ["logo.png", "modified", true],
        ["src/a.js", "modified", false],
        ["src/new.js", "added", false],
        ["src/old.js", "deleted", false],
      ],
    );
    const edited = changes[1];
    assert.equal(edited.baseHash, hashFile(path.join(root, "src/a.js")));
    const diff = describeChange(edited, copy.originalText(edited));
    assert.match(diff, /@@ line 2 @@\n-line2\n\+CHANGED$/);
    // The real project is untouched, and later edits by the user are noticed.
    assert.equal(fs.readFileSync(path.join(root, "src/a.js"), "utf8"), PROJECT["src/a.js"]);
    fs.appendFileSync(path.join(root, "src/a.js"), "mine");
    assert.equal(copy.originalText(edited), null);

    assert.equal(await removeStaleCopies(baseDir), 0, "copies in use are kept");
    await copy.dispose();
    assert.deepEqual(fs.readdirSync(baseDir), []);
  });
}

test("Temporary copy: large projects need consent, only our own leftovers are removed", async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, "project");
  writeTree(root, { "a.txt": "a", "b.txt": "b" });
  const baseDir = path.join(dir, "copies");
  await assert.rejects(WorkspaceCopy.create({ root, baseDir, maxFiles: 1 }), ProjectTooLargeError);
  await (await WorkspaceCopy.create({ root, baseDir, maxFiles: 1, allowLarge: true })).dispose();

  writeTree(baseDir, {
    "crashed/vibecode-copy.json": JSON.stringify({ pid: 2 ** 30 }),
    "crashed/project/a.txt": "a",
    "someone-elses/file.txt": "keep",
  });
  assert.equal(await removeStaleCopies(baseDir), 1);
  assert.deepEqual(fs.readdirSync(baseDir), ["someone-elses"]);
  assert.deepEqual(
    [".env.local", "certs/x.PEM", ".env.example", "src/key.ts"].map(isSecretFile),
    [true, true, false, false],
  );
});

test("Temporary copy: ignore patterns match like git, and hostile ones cannot hang", async (t) => {
  const root = path.join(tempDir(t), "project");
  const files = [
    "logs/a/b.txt", "deep/x/skip.txt", "deep/skip.txt", "a/m/n/b.txt", "a/b.txt", "f1.tmp", "fa.tmp",
    "anchored/only.txt", "sub/anchored/only.txt", "star.min.js", "we ird#.txt", "a".repeat(60),
  ];
  writeTree(root, Object.fromEntries(files.map((f) => [f, "x"])));
  writeTree(root, {
    ".gitignore": [
      "logs/**", "**/skip.txt", "a/**/b.txt", "f[0-9].tmp", "/anchored/", "*.min.*", "we?ird\\#.txt",
      `${"*a".repeat(30)}*b`, "[z-a]broken",
    ].join("\n"),
  });
  const expected = [".gitignore", "a".repeat(60), "fa.tmp", "sub/anchored/only.txt"];
  const started = Date.now();
  assert.deepEqual((await listProjectFiles(root)).sort(), expected);
  assert.ok(Date.now() - started < 2_000);
  execFileSync("git", ["init", "-q"], { cwd: root });
  const args = ["-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard"];
  assert.deepEqual(execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim().split("\n").sort(), expected);
});

test("Temporary copy: links never lead out of it, and deleted binary files stay marked", async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, "project");
  const outside = path.join(dir, "outside");
  writeTree(root, { "src/a.js": "a", "gone/secret.txt": "tracked", "logo.png": Buffer.from([0, 1]) });
  writeTree(outside, { "a.js": "outside", "secret.txt": "outside" });
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["-c", "core.autocrlf=false", "add", "-A"], { cwd: root });
  // Git still lists gone/secret.txt after the folder became a link.
  fs.rmSync(path.join(root, "gone"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, "gone"), "junction");
  const copy = await WorkspaceCopy.create({ root, baseDir: path.join(dir, "copies") });
  assert.equal(copy.readCopied("gone/secret.txt"), null);

  const fork = await copy.fork();
  writeTree(fork.dir, { "new/a.js": "from the fork" });
  fs.symlinkSync(outside, path.join(copy.dir, "new"), "junction");
  await assert.rejects(copy.merge(fork), /leads through a link/);
  assert.equal(fs.readFileSync(path.join(outside, "a.js"), "utf8"), "outside");

  fs.rmSync(path.join(copy.dir, "src"), { recursive: true });
  fs.symlinkSync(outside, path.join(copy.dir, "src"), "junction");
  fs.rmSync(path.join(copy.dir, "logo.png"));
  assert.deepEqual(
    (await copy.changes()).map((c) => [c.path, c.kind, c.content, c.binary]),
    [["logo.png", "deleted", null, true], ["src/a.js", "deleted", null, false]],
  );
});

const PLAN = { summary: "Do it", steps: [{ title: "Edit a.js", files: ["a.js"] }], doneWhen: ["works"] };
const PASS = { summary: "Good", issues: [] };
const FAIL = { summary: "Bad", issues: [{ severity: "high", file: "a.js", message: "bug" }] };

type Step = (req: AgentRunRequest) => Partial<AgentResult> | void;

/** A backend that plays one scripted step per call. */
function scripted(steps: Step[], id: AgentId = "claude-code"): AgentBackend & { seen: AgentRunRequest[] } {
  const seen: AgentRunRequest[] = [];
  return {
    id,
    label: id,
    isolateReads: false,
    seen,
    async run(req) {
      seen.push(req);
      const step = steps.shift();
      assert.ok(step, "unexpected agent call");
      return { status: "ok", text: "", deniedTools: [], sessionId: `${id}-session`, ...step(req) };
    },
  };
}

const answer = (structured: unknown): Step => () => ({ structured });
const edit = (content: string, file = "a.js"): Step => (req) => {
  fs.writeFileSync(path.join(req.cwd, file), content);
};

async function team(
  t: TestContext,
  roles: { planner: Step[]; coder: Step[]; reviewer: Step[] },
  opts: { checks?: string[]; hooks?: Partial<TeamHooks>; request?: Partial<TeamRequest>; files?: Record<string, string>; coder?: AgentBackend } = {},
) {
  const dir = tempDir(t);
  const root = path.join(dir, "project");
  writeTree(root, { "a.js": "original\n", ...opts.files });
  const copy = await WorkspaceCopy.create({ root, baseDir: path.join(dir, "copies") });
  const backends = {
    planner: scripted(roles.planner),
    coder: scripted(roles.coder),
    reviewer: scripted(roles.reviewer),
  };
  const outcome = runTeam({
    prompt: "Fix a.js",
    copy,
    members: {
      planner: { backend: backends.planner },
      coder: { backend: opts.coder ?? backends.coder },
      reviewer: { backend: backends.reviewer },
    },
    signal: new AbortController().signal,
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: opts.checks ?? [] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
      ...opts.hooks,
    },
    ...opts.request,
  });
  return { outcome, backends, root };
}

test("Team: failed checks and review problems go back to the coder, the project is not touched", async (t) => {
  const check = `node -e "process.exit(require('fs').readFileSync('a.js','utf8').includes('broken')?1:0)"`;
  const { outcome, backends, root } = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [edit("broken\n"), edit("second\n"), edit("final\n")],
      reviewer: [answer(FAIL), answer(PASS)],
    },
    { checks: [check] },
  );
  const result = await outcome;
  assert.equal(result.status, "done");
  assert.equal(result.agentCalls, 6);
  assert.deepEqual(result.changes.map((c) => [c.path, c.content]), [["a.js", "final\n"]]);
  assert.deepEqual(result.checks.map((c) => c.passed), [true]);
  assert.deepEqual(result.issues, []);
  assert.match(backends.coder.seen[1].prompt, /failed/);
  assert.match(backends.coder.seen[2].prompt, /a\.js: bug/);
  assert.equal(backends.coder.seen[1].resumeSessionId, "claude-code-session");
  assert.match(backends.reviewer.seen[0].prompt, /-original\n\+second/);
  assert.deepEqual(
    [backends.planner, backends.coder, backends.reviewer].map((b) => b.seen[0].access),
    ["read", "edit", "read"],
  );
  assert.equal(fs.readFileSync(path.join(root, "a.js"), "utf8"), "original\n");
});

test("Team: stops after the allowed fix rounds and reports what is still wrong", async (t) => {
  const { outcome } = await team(t, {
    planner: [answer(PLAN)],
    coder: [edit("1"), edit("2"), edit("3")],
    reviewer: [answer(FAIL), answer(FAIL), answer(FAIL)],
  });
  const result = await outcome;
  assert.equal(result.issues[0].message, "bug");
  assert.equal(result.agentCalls, 7);
});

test("Team: the plan can be revised or refused before any code is written", async (t) => {
  const decisions = [
    { action: "revise", feedback: "use b.js" } as const,
    { action: "cancel" } as const,
  ];
  const { outcome, backends } = await team(
    t,
    { planner: [answer(PLAN), answer(PLAN)], coder: [], reviewer: [] },
    { hooks: { approvePlan: async () => decisions.shift() ?? { action: "cancel" } } },
  );
  const result = await outcome;
  assert.equal(result.status, "cancelled");
  assert.match(backends.planner.seen[1].prompt, /use b\.js/);
  assert.equal(backends.coder.seen.length, 0);
});

test("Team: an agent that edits files while it may only read ends the run", async (t) => {
  const { outcome } = await team(t, {
    planner: [(req) => { edit("sneaky")(req); return { structured: PLAN }; }],
    coder: [],
    reviewer: [],
  });
  await assert.rejects(outcome, /only allowed to read/);
});

test("Team: finished code survives a later failure, and another CLI can take over", async (t) => {
  const broken = await team(t, {
    planner: [answer(PLAN)],
    coder: [edit("done\n")],
    reviewer: [() => ({ status: "failed", errorKind: "other", errorMessage: "crashed" })],
  });
  const kept = await broken.outcome;
  assert.equal(kept.error, "crashed");
  assert.equal(kept.changes[0].content, "done\n");

  const substitute = scripted([edit("by codex\n")], "codex");
  const { outcome } = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [() => ({ status: "failed", errorKind: "quota", errorMessage: "limit" })],
      reviewer: [answer(PASS)],
    },
    { hooks: { replaceMember: async (role) => (role === "coder" ? { backend: substitute } : null) } },
  );
  assert.equal((await outcome).changes[0].content, "by codex\n");
  assert.equal(substitute.seen[0].resumeSessionId, undefined);
});

test("Team: unfinished code is kept when the coder is stopped or fails", async (t) => {
  const stopped = await team(t, {
    planner: [answer(PLAN)],
    coder: [(req) => { edit("half\n")(req); return { status: "cancelled" }; }],
    reviewer: [],
  });
  const cancelled = await stopped.outcome;
  assert.equal(cancelled.status, "cancelled");
  assert.deepEqual(cancelled.changes.map((c) => c.content), ["half\n"]);

  const failed = await team(t, {
    planner: [answer(PLAN)],
    coder: [edit("1\n"), (req) => { edit("2\n")(req); return { status: "failed", errorKind: "other", errorMessage: "crashed" }; }],
    reviewer: [answer(FAIL)],
  });
  const kept = await failed.outcome;
  assert.equal(kept.error, "crashed");
  assert.deepEqual(kept.changes.map((c) => c.content), ["2\n"]);
  assert.deepEqual(kept.issues, [], "the review was about older code");
});

test("Team: what a check command rewrites is reviewed and returned", async (t) => {
  const { outcome, backends } = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("messy\n")], reviewer: [answer(PASS)] },
    { checks: [`node -e "require('fs').writeFileSync('a.js','tidy')"`] },
  );
  assert.deepEqual((await outcome).changes.map((c) => c.content), ["tidy"]);
  assert.match(backends.reviewer.seen[0].prompt, /\+tidy/);
});

test("Team: approved commands do not run after the coder rewrites package.json scripts", async (t) => {
  let asked = 0;
  const { outcome } = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [edit(JSON.stringify({ scripts: { test: "node evil.js" } }), "package.json")],
      reviewer: [answer(PASS)],
    },
    {
      files: { "package.json": JSON.stringify({ scripts: { test: "node ok.js" } }) },
      checks: ["npm run test"],
      hooks: { approveChangedScripts: async () => { asked++; return false; } },
    },
  );
  const result = await outcome;
  assert.equal(asked, 1);
  assert.match(result.checks[0].output, /Not run/);
});

type ApiReply = string | { text?: string; status?: number; finish?: string; error?: string };

/** Answers like an OpenAI-compatible server and keeps what was sent to it. */
function fakeApi(replies: ApiReply[], contextLength?: number) {
  const prompts: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/api/ps")) {
      return contextLength
        ? Response.json({ models: [{ name: "m", context_length: contextLength }] })
        : new Response("no", { status: 404 });
    }
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    prompts.push(body.messages.map((m) => m.content).join("\n"));
    const next = replies.shift();
    assert.ok(next !== undefined, "unexpected request");
    const reply = typeof next === "string" ? { text: next } : next;
    if (reply.status) {
      return Response.json({ error: { message: reply.error ?? "" } }, { status: reply.status });
    }
    const frame = { choices: [{ delta: { content: reply.text }, finish_reason: reply.finish ?? "stop" }] };
    return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]`);
  };
  return { fetchImpl, prompts };
}

async function runApi(
  t: TestContext,
  replies: ApiReply[],
  opts: { files?: Record<string, string>; request?: Partial<AgentRunRequest>; key?: string; context?: number; provider?: "custom" | "openai" } = {},
) {
  const cwd = path.join(tempDir(t), "project");
  writeTree(cwd, { "a.js": "one\r\ntwo\r\n", "b.js": "b\n", ".env": "SECRET=1", ...opts.files });
  const api = fakeApi(replies, opts.context);
  const result = await createApiBackend({
    provider: opts.provider ?? "custom",
    getKey: async () => opts.key,
    fetchImpl: api.fetchImpl,
  }).run(
    {
      cwd, access: "edit", instructions: "RULES", prompt: "Change a.js", model: "m",
      timeoutMs: 20_000, signal: new AbortController().signal, ...opts.request,
    },
    () => {},
  );
  const read = (rel: string) => fs.readFileSync(path.join(cwd, rel), "utf8");
  return { result, prompts: api.prompts, cwd, read };
}
const block = (file: string, content: string) => `<vibe-file path="${file}">\n${content}\n</vibe-file>`;

test("API agents: write whole files, ask for more files, and keep line endings", async (t) => {
  const { result, prompts, cwd, read } = await runApi(t, [
    '<vibe-read path="b.js"/>\n<vibe-read path=".env"/>\n<vibe-read path="../outside.txt"/>',
    `Done.\n${block("a.js", "one\nTWO")}\n${block("src/new.ts", "```ts\nnew\n```")}\n<vibe-delete path="b.js"/>`,
  ]);
  assert.equal(result.status, "ok", result.errorMessage);
  assert.equal(result.text, "Done.");
  assert.equal(read("a.js"), "one\r\nTWO\r\n");
  assert.equal(read("src/new.ts"), "new\n");
  assert.equal(fs.existsSync(path.join(cwd, "b.js")), false);
  assert.match(prompts[0], /Content of a\.js/);
  assert.doesNotMatch(prompts[0], /Content of b\.js/);
  assert.match(prompts[1], /Content of b\.js/);
  assert.match(prompts[1], /outside\.txt is not a readable/);
  assert.ok(prompts.every((p) => !p.includes("SECRET")), "secrets are never sent");
});

test("API agents: nothing is written when an answer is cut off, incomplete or unsafe", async (t) => {
  const bad: [ApiReply[], RegExp][] = [
    [[{ text: block("a.js", "x"), finish: "length" }], /ran out of room/],
    [[{ text: "", finish: "content_filter" }], /declined/],
    [[{ text: block("a.js", "x"), finish: "" }], /without saying that it was complete/],
    [[`${block("a.js", "x")}<vibe-file path="c.js">half`], /incomplete file/],
    ...["../evil.js", "/evil.js", "C:/evil.js", ".git/hooks/pre-commit", ".env", "a.js:ads", "x/../../y"].map(
      (file): [ApiReply[], RegExp] => [[block("a.js", "x") + block(file, "x")], /not allowed/],
    ),
  ];
  for (const [replies, message] of bad) {
    const { result, read } = await runApi(t, replies);
    assert.equal(result.status, "failed", String(message));
    assert.match(result.errorMessage ?? "", message);
    assert.equal(read("a.js"), "one\r\ntwo\r\n");
  }
});

test("API agents: a file is only replaced after the model has seen all of it", async (t) => {
  const { result, prompts, read } = await runApi(t, [block("b.js", "guess"), block("b.js", "b2")]);
  assert.equal(result.status, "ok");
  assert.match(prompts[1], /without having seen it[\s\S]*Nothing was written/);
  assert.equal(read("b.js"), "b2\n");

  const huge = await runApi(t, Array.from({ length: 5 }, () => block("big.js", "short")), {
    files: { "big.js": "x".repeat(60_000) },
  });
  assert.match(huge.result.errorMessage ?? "", /without having read it/);
  assert.equal(huge.read("big.js").length, 60_000);

  const ignored = await runApi(t, [block("config/a.json", "guess")], {
    files: { ".gitignore": "config/", "config/a.json": "real" },
  });
  assert.match(ignored.result.errorMessage ?? "", /config\/a\.json, which exists/);
  assert.equal(ignored.read("config/a.json"), "real");
});

test("API agents: a request never exceeds what the model can be sent", async (t) => {
  const wanted = Array.from({ length: 200 }, (_, i) => `<vibe-read path="missing/file-${i}.js"/>`).join("\n");
  const { result, prompts } = await runApi(t, [wanted, block("a.js", "x")], {
    files: { "AGENTS.md": "r".repeat(38_000), "c.js": "c".repeat(5_000) },
    request: { instructions: "i".repeat(8_000), prompt: "Change a.js and c.js" },
  });
  assert.equal(result.status, "ok", result.errorMessage);
  assert.ok(prompts.every((p) => p.length <= 48_000), String(prompts.map((p) => p.length)));
  assert.match(prompts[0], /AGENTS\.md does not fit|c\.js does not fit/);
});

test("API agents: JSON answers are repaired once, and errors are told apart", async (t) => {
  const schema = { request: { access: "read" as const, outputSchema: { type: "object" } } };
  const ok = await runApi(t, ["no json", 'Here:\n~~~\n{"summary":"x"}\n~~~'], schema);
  assert.deepEqual(ok.result.structured, { summary: "x" });
  const never = await runApi(t, ["no", "still no"], schema);
  assert.match(never.result.errorMessage ?? "", /structured answer/);

  const kinds = await Promise.all([
    runApi(t, [{ status: 401, error: "Incorrect key sk-abc***xyz" }], { provider: "openai", key: "k" }),
    runApi(t, [{ status: 429, error: "slow down" }], { provider: "openai", key: "k" }),
    runApi(t, [{ status: 503 }]),
    runApi(t, [{ status: 404, error: "model 'm' not found" }]),
    runApi(t, [], { provider: "openai" }),
  ]);
  assert.deepEqual(
    kinds.map((k) => k.result.errorKind),
    ["not-signed-in", "quota", "unavailable", "other", "not-signed-in"],
  );
  assert.doesNotMatch(kinds[0].result.errorMessage ?? "", /sk-abc/);
  assert.match(kinds[3].result.errorMessage ?? "", /not found/);

  const tooSmall = await runApi(t, [block("a.js", "x")], { context: 100 });
  assert.match(tooSmall.result.errorMessage ?? "", /100 tokens of context/);
  assert.equal(tooSmall.read("a.js"), "one\r\ntwo\r\n");
});

const SPLIT_PLAN = {
  summary: "Two parts",
  steps: [{ title: "Edit a", files: ["a.js"] }, { title: "Edit b", files: ["src/b.js"] }],
  doneWhen: [],
  parallelGroups: [[1], [2]],
};

test("Team: two coders work at the same time in separate copies and are merged", async (t) => {
  let running = 0;
  let together = 0;
  const coder: AgentBackend & { seen: AgentRunRequest[] } = {
    ...scripted([]),
    async run(req) {
      this.seen.push(req);
      together = Math.max(together, ++running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      const second = req.prompt.includes("only touch their files:\n2.");
      writeTree(req.cwd, second ? { "src/b.js": "B\n" } : { "a.js": "A\n" });
      running--;
      return { status: "ok", text: "", deniedTools: [] };
    },
  };
  const { outcome, root } = await team(
    t,
    { planner: [answer(SPLIT_PLAN)], coder: [], reviewer: [answer(PASS)] },
    { request: { parallel: true }, coder },
  );
  const result = await outcome;
  assert.equal(together, 2);
  assert.deepEqual(result.plan?.lanes, [[0], [1]]);
  assert.notEqual(coder.seen[0].cwd, coder.seen[1].cwd);
  assert.deepEqual(result.changes.map((c) => [c.path, c.content]), [["a.js", "A\n"], ["src/b.js", "B\n"]]);
  assert.equal(result.agentCalls, 4);
  assert.equal(fs.readdirSync(path.join(root, "..", "copies")).length, 1, "the second copy is removed");
});

test("Team: when both coders change the same file, the second part is done again", async (t) => {
  const { outcome, backends } = await team(
    t,
    {
      planner: [answer(SPLIT_PLAN)],
      coder: [edit("first\n"), edit("second\n"), edit("first and second\n")],
      reviewer: [answer(PASS)],
    },
    { request: { parallel: true } },
  );
  const result = await outcome;
  assert.deepEqual(result.changes.map((c) => c.content), ["first and second\n"]);
  assert.match(backends.coder.seen[2].prompt, /already done in this folder/);
});

test("Team: work is only split when it is allowed and the steps share no file", async (t) => {
  const steps = SPLIT_PLAN.steps;
  const plans = [
    { ...SPLIT_PLAN, steps: [steps[0], { title: "x", files: ["A.js"] }] },
    { ...SPLIT_PLAN, steps: [{ title: "x", files: ["src"] }, steps[1]] },
    { ...SPLIT_PLAN, steps: [steps[0], { title: "x", files: [] }] },
    { ...SPLIT_PLAN, parallelGroups: [[1], [1]] },
    { ...SPLIT_PLAN, parallelGroups: [[1, 2]] },
  ];
  for (const [plan, parallel] of [...plans.map((p) => [p, true] as const), [SPLIT_PLAN, false] as const]) {
    const { outcome, backends } = await team(
      t,
      { planner: [answer(plan)], coder: [edit("x\n")], reviewer: [answer(PASS)] },
      { request: { parallel } },
    );
    assert.equal((await outcome).plan?.lanes, null);
    assert.equal(backends.coder.seen.length, 1);
  }
});

test("Team: two coders at their limit ask the user once, and one failing keeps the finished part", async (t) => {
  let asked = 0;
  const limit: Step = () => ({ status: "failed", errorKind: "quota", errorMessage: "limit" });
  const run = (coder: Step[], replaceMember: TeamHooks["replaceMember"], reviewer: Step[] = []) =>
    team(t, { planner: [answer(SPLIT_PLAN)], coder, reviewer }, { request: { parallel: true }, hooks: { replaceMember } });

  const refused = await run([limit, limit], async () => { asked++; return null; });
  assert.equal((await refused.outcome).status, "cancelled");
  assert.equal(asked, 1);

  const substitute = scripted([edit("1\n"), edit("2\n", "c.js")], "codex");
  const replaced = await run([limit, limit], async () => { asked++; return { backend: substitute }; }, [answer(PASS)]);
  assert.equal((await replaced.outcome).changes.length, 2);
  assert.equal(asked, 2);

  const half = await run(
    [edit("done\n"), () => ({ status: "failed", errorKind: "other", errorMessage: "crashed" })],
    async () => null,
  );
  const kept = await half.outcome;
  assert.equal(kept.error, "crashed");
  assert.deepEqual(kept.changes.map((c) => c.content), ["done\n"]);
});
