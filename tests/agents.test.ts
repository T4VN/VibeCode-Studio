import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setHostApp } from "../packages/vscode-extension/src/webview-ui-kit.ts";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            export const ViewColumn = { One: 1 };
            export const env = { appName: "Vibecode Studio", language: "vi" };
            export const workspace = { getConfiguration: () => ({ get: (_k, fb) => fb }) };
            export const Uri = { parse: (p) => ({ path: p }), joinPath: (b, ...p) => ({ path: [b?.path || "", ...p].join("/") }) };
            export const window = { createWebviewPanel: () => ({ webview: { html: "", postMessage: async () => true, onDidReceiveMessage: () => ({ dispose() {} }) }, reveal() {}, onDidDispose: () => ({ dispose() {} }), dispose() {} }) };
            export default { ViewColumn, env, workspace, Uri, window };
          `)}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});

const { buildTeamBoardHtml } = await import("../packages/vscode-extension/src/team-board.ts");

import { autoModelLabel, listApiModels, readAgyModels, readCliModels } from "../packages/vscode-extension/src/agents/models.ts";
import { fileURLToPath } from "node:url";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import { createCliBackend, insideFolder } from "../packages/vscode-extension/src/agents/backends.ts";
import {
  CLI_INFO,
  findClaudeDesktopBundledBinary,
  findOnPath,
  locateCli,
  parseCliStatusDetails,
} from "../packages/vscode-extension/src/agents/cli-locator.ts";
import { sanitizeCustomRoles } from "../packages/vscode-extension/src/agents/custom-roles.ts";
import { buildSidebarHtml, formatTokens } from "../packages/vscode-extension/src/sidebar-webview.ts";
import {
  buildReReviewAddendum,
  COPY_SETUP_COMMANDS,
  isCopySetupCommand,
  runTeam,
  splitSetupAndChecks,
  type PlanDecision,
  type TeamDecision,
  type TeamHooks,
  type TeamRequest,
} from "../packages/vscode-extension/src/agents/orchestrator.ts";
import { formatTeamOutcome, formatTeamPlan } from "../packages/vscode-extension/src/agents/team-report.ts";
import {
  API_AGENT_LABELS,
  type AgentBackend,
  type AgentEvent,
  type AgentId,
  type AgentResult,
  type AgentRunRequest,
  type CliAgentId,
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
  assert.ok(!agyRun.args.some((arg) => arg.startsWith("--mode")), "Plan mode writes a plan in place of an answer");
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

test("Agent CLIs: Antigravity gives only its final answer, and an empty one is an error", async () => {
  const [steps, empty] = await Promise.all([runFake("antigravity", "agy-steps"), runFake("antigravity", "agy-empty")]);
  assert.equal(steps.result.text, "Xem a.js.");
  assert.ok(steps.events.some((e) => e.type === "tool" && e.target === "src/a.js"), "Shows the path inside the project");
  assert.equal(empty.result.status, "failed");
  assert.match(empty.result.errorMessage ?? "", /không trả lời gì/);
});

test("Agent CLIs: a file is shown by its path in the project, also when the folder is reached through a link", (t) => {
  const dir = fs.realpathSync.native(tempDir(t));
  writeTree(dir, { "real/src/a.js": "", "other/b.js": "" });
  const link = path.join(dir, "link");
  fs.symlinkSync(path.join(dir, "real"), link, "junction");
  assert.equal(insideFolder(link, path.join(dir, "real", "src", "a.js")), "src/a.js");
  assert.equal(insideFolder(link, path.join(link, "src", "a.js")), "src/a.js");
  const outside = path.join(dir, "other", "b.js");
  assert.equal(insideFolder(link, outside), outside);
  assert.equal(insideFolder(path.join(dir, "gone"), outside), outside);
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

test("Agent CLIs: finds newest Claude Desktop MSIX bundled claude.exe and ignores missing folders", (t) => {
  const root = tempDir(t);
  const localAppData = path.join(root, "Local");
  const appData = path.join(root, "Roaming");
  writeTree(localAppData, {
    "Claude-Data/claude_pkg/claude-code/2.1.100/oldbuild/claude.exe": "old",
    "Claude-Data/claude_pkg/claude-code/2.1.355/abc123/claude.exe": "new",
  });
  for (const file of ["2.1.100/oldbuild", "2.1.355/abc123"]) {
    fs.chmodSync(path.join(localAppData, "Claude-Data/claude_pkg/claude-code", file, "claude.exe"), 0o755);
  }
  const found = findClaudeDesktopBundledBinary(localAppData, appData);
  assert.equal(
    found,
    path.join(localAppData, "Claude-Data", "claude_pkg", "claude-code", "2.1.355", "abc123", "claude.exe"),
  );
  assert.equal(findClaudeDesktopBundledBinary(path.join(root, "MissingLocal"), path.join(root, "MissingRoaming")), null);
});

test("Agent CLIs: parseCliStatusDetails extracts account, plan and quota while scrubbing tokens", () => {
  assert.equal(CLI_INFO["claude-code"].usageUrl, "https://claude.ai/settings/usage");
  assert.equal(CLI_INFO.codex.usageUrl, "https://chatgpt.com/codex");
  assert.equal(CLI_INFO.antigravity.usageUrl, "https://antigravity.google/");

  // 1. Realistic `claude auth status --json`
  const claudeOut = JSON.stringify({
    loggedIn: true,
    authMethod: "claude.ai",
    apiProvider: "firstParty",
    email: "alice.dev@example.com",
    orgId: "44ce1507-3645-4f9c-b73e-5e970193d49a",
    orgName: "alice.dev@example.com's Organization",
    subscriptionType: "pro",
    planTier: "pro",
  });
  assert.deepEqual(parseCliStatusDetails("claude-code", claudeOut), {
    account: "alice.dev@example.com",
    plan: "Pro",
    quotaSummary: null,
  });
  assert.equal(
    parseCliStatusDetails(
      "claude-code",
      JSON.stringify({ loggedIn: true, email: "max@example.com", subscriptionType: "max", planTier: "max_20x" }),
    ).plan,
    "Max 20x",
  );
  assert.deepEqual(
    parseCliStatusDetails("claude-code", JSON.stringify({ loggedIn: false, email: "stale@example.com", planTier: "pro" })),
    { account: null, plan: null, quotaSummary: null },
  );

  // 2. Realistic `agy login --status` (stdout & stderr) + `agy usage --json`
  const agyStatus = "Signed in as builder@example.com (Google OAuth).\n";
  assert.deepEqual(parseCliStatusDetails("antigravity", agyStatus), {
    account: "builder@example.com",
    plan: null,
    quotaSummary: null,
  });
  assert.deepEqual(parseCliStatusDetails("antigravity", "", agyStatus), {
    account: "builder@example.com",
    plan: null,
    quotaSummary: null,
  });

  const agyUsageJson = JSON.stringify({
    status: "SUCCESS",
    response:
      "Gemini Models\tWeekly Limit Remaining\t88%\t2026-12-27T01:10:34Z\nGemini Models\tFive Hour Limit Remaining\t83%\t2026-12-25T09:24:44Z\n",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.878 },
              { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.831 },
            ],
          },
        ],
      },
    },
  });
  assert.deepEqual(parseCliStatusDetails("antigravity", `${agyStatus}${agyUsageJson}`), {
    account: "builder@example.com",
    plan: null,
    quotaSummary: "Hạn mức: tuần còn 88%, 5h còn 83%",
  });

  // 3. Realistic `codex login status` (stdout & stderr)
  assert.deepEqual(parseCliStatusDetails("codex", "Logged in as codex.user@example.com (ChatGPT Plus)"), {
    account: "codex.user@example.com",
    plan: "ChatGPT Plus",
    quotaSummary: null,
  });
  assert.deepEqual(parseCliStatusDetails("codex", "", "Logged in as octocat\nPlan: Pro\nQuota: 420 messages left"), {
    account: "octocat",
    plan: "Pro",
    quotaSummary: "Quota: 420 messages left",
  });
  assert.deepEqual(parseCliStatusDetails("codex", "Logged in using ChatGPT"), {
    account: null,
    plan: "ChatGPT",
    quotaSummary: null,
  });

  // 4. Token-like / secret strings are NEVER treated as account names, plan names, or quota text
  const fakeApiKey = `sk-ant-${"a1B2c3D4".repeat(6)}`;
  const fakeJwt = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${"eyJzdWIiOiIxMjM0NTY3ODkwIn0"}`;
  const longOpaque = "x".repeat(68);
  for (const secret of [
    fakeApiKey,
    fakeJwt,
    longOpaque,
    "ghp_1234567890abcdef1234567890abcdef1234",
    "44ce1507-3645-4f9c-b73e-5e970193d49a",
  ]) {
    assert.equal(parseCliStatusDetails("codex", `Logged in as ${secret}`).account, null);
    assert.equal(
      parseCliStatusDetails("claude-code", JSON.stringify({ loggedIn: true, username: secret, plan: secret })).account,
      null,
    );
    assert.equal(
      parseCliStatusDetails("claude-code", JSON.stringify({ loggedIn: true, plan: secret })).plan,
      null,
    );
    const scrubbedQuota = parseCliStatusDetails("codex", `Quota: 50% remaining ${secret}`).quotaSummary ?? "";
    assert.equal(scrubbedQuota.includes(secret), false);
  }
});

test("Agent Settings UI: renders CLI account, plan badge, quota summary, daily usage & actions in Vibecode Forest Emerald", (t) => {
  t.after(() => setHostApp(""));
  setHostApp("Vibecode Studio");
  assert.equal(formatTokens(0), "0");
  assert.equal(formatTokens(850), "850");
  assert.equal(formatTokens(15_400), "15.4k");
  assert.equal(formatTokens(2_000_000), "2M");

  const html = buildSidebarHtml({
    activeTab: "settings",
    persona: "dev",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    customBaseUrl: "http://localhost:11434/v1/chat/completions",
    userLabel: null,
    configuredProviders: [],
    activeFilePath: null,
    gitSummary: "clean",
    diagnosticCount: 0,
    messages: [],
    ecosystem: [],
    isBusy: false,
    agentSettings: {
      engine: "claude-code",
      roles: { planner: "antigravity", coder: "codex", reviewer: "" },
      secondaryCoder: "",
      models: { antigravity: "gemini-x" },
      roleModels: { reviewer: "retired" },
      parallelCoders: true,
      crossAudit: true,
      decisionGate: true,
      template: "standard",
      fallback: [],
      customRoles: [],
    },
    agentModels: { antigravity: [{ id: "gemini-x", name: "Gemini </script> X" }] },
    cliStatuses: [
      {
        id: "claude-code",
        path: "/bin/claude",
        version: "2.1.358",
        auth: "signed-in",
        account: "alice@example.com",
        plan: "Pro",
        quotaSummary: null,
      },
      {
        id: "antigravity",
        path: "/bin/agy",
        version: "1.6.4",
        auth: "signed-in",
        account: "builder@example.com",
        plan: "Google AI Pro",
        quotaSummary: "Hạn mức: tuần còn 88%, 5h còn 83%",
      },
      {
        id: "codex",
        path: null,
        version: null,
        auth: "unknown",
      },
    ],
    cliUsage: {
      "claude-code": {
        day: "2026-12-25",
        runs: 3,
        inputTokens: 12_000,
        outputTokens: 3_400,
        lastQuotaError: "5-hour usage limit reached until 14:00",
      },
      antigravity: {
        day: "2026-12-25",
        runs: 1,
        inputTokens: 0,
        outputTokens: 0,
      },
      codex: {
        day: "2026-12-25",
        runs: 0,
        inputTokens: 0,
        outputTokens: 0,
      },
    },
    runMode: "chat",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: true,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "all",
    deployProvider: "cloudflare",
  });

  assert.match(html, /2\.1\.358 · Đã đăng nhập: alice@example\.com/);
  assert.match(html, /<span class="vb-pill vb-pill-warn">Pro<\/span>/);
  assert.match(html, /Hôm nay trong Vibecode: 3 lượt · 15\.4k tokens/);
  assert.match(html, /<svg\b[^>]*>[\s\S]*?Lần gần nhất báo hết lượt: 5-hour usage limit reached until 14:00/);
  assert.match(html, /1\.6\.4 · Đã đăng nhập: builder@example\.com/);
  assert.match(html, /Hạn mức: tuần còn 88%, 5h còn 83% · Hôm nay trong Vibecode: 1 lượt/);
  assert.match(html, /data-action="cliUsage" data-cli="claude-code">Mức dùng<\/button>/);
  assert.match(html, /data-action="cliLogin" data-cli="claude-code">Đổi tài khoản<\/button>/);
  assert.match(html, /#1d7d4f/);
  assert.match(html, /#186f47/);
  assert.doesNotMatch(html, /#0078d4|#2f81f7|#4493f8|#60a5fa|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

  // One list holds AI and model together, and only what is connected.
  const choicesFrom = (sourceHtml: string, id: string): string[] =>
    [...(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`).exec(sourceHtml)?.[1] ?? "").matchAll(/value="([^"]*)"(?:\s*(selected))?\s*>([^<]*)/g)]
      .map(([, value, selected, label]) => `${selected ? "*" : ""}${value}=${label}`);
  assert.deepEqual(choicesFrom(html, "vb-engine"), [
    "*claude-code|=Để Claude Code tự chọn",
    "antigravity|=Để Antigravity tự chọn",
    "antigravity|gemini-x=Antigravity · Gemini &lt;/script&gt; X",
  ]);
  // Left sidebar ai-team card is slimmed to summary + 2 presets + 1 primary openTeamBoard button.
  assert.doesNotMatch(html, /id="vb-role-planner"/);
  assert.match(html, /data-action="presetOpusDualAudit"/);
  assert.match(html, /data-action="presetClaudeAgyTeam"/);
  assert.match(html, /class="vb-btn vb-btn-primary" data-action="openTeamBoard"/);

  // Detailed role selects and fallback list live on buildTeamBoardHtml().
  const boardHtml = buildTeamBoardHtml({
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    configuredProviders: [],
    agentSettings: {
      engine: "claude-code",
      roles: { planner: "antigravity", coder: "codex", reviewer: "" },
      secondaryCoder: "",
      models: { antigravity: "gemini-x" },
      roleModels: { reviewer: "retired" },
      parallelCoders: true,
      crossAudit: true,
      decisionGate: true,
      template: "standard",
      fallback: [],
      customRoles: [],
    },
    agentModels: { antigravity: [{ id: "gemini-x", name: "Gemini </script> X" }] },
    cliStatuses: [
      { id: "claude-code", path: "/bin/claude", version: "2.1.358", auth: "signed-in" },
      { id: "antigravity", path: "/bin/agy", version: "1.6.4", auth: "signed-in" },
      { id: "codex", path: null, version: null, auth: "unknown" },
    ],
  });
  assert.ok(choicesFrom(boardHtml, "vb-role-planner").includes("*antigravity|=Antigravity · Như ô chat (Gemini &lt;/script&gt; X)"));
  // A choice from before is shown with its reason, for that job only.
  assert.ok(choicesFrom(boardHtml, "vb-role-coder").includes("*codex|=Codex (chưa kết nối)"));
  assert.ok(!choicesFrom(boardHtml, "vb-role-planner").join().includes("codex"));
  assert.ok(choicesFrom(boardHtml, "vb-role-reviewer").includes("*claude-code|retired=Claude Code · retired (không có trong danh sách)"));
  assert.deepEqual(choicesFrom(boardHtml, "vb-fallback-add").map((c) => c.split("=")[0]), ["", "claude-code", "antigravity"]);

  // The AI comes first, the rest is folded into groups that say how they are set, and saving waits for a change.
  const at = (text: string) => html.indexOf(text);
  assert.ok(at('id="vb-engine"') < at('data-keep="accounts"') && at('data-keep="accounts"') < at('data-keep="api-key"'));
  assert.ok(at('data-keep="api-key"') < at('data-keep="ai-team"') && at('data-keep="ai-team"') < at('data-keep="project"'));
  assert.doesNotMatch(html, /data-keep="(accounts|api-key|ai-team|project)" open/);
  assert.match(html, /Lập kế hoạch: Antigravity · Viết code: Codex · Rà soát: Claude Code \(retired\)/);
  assert.match(html, /id="vb-save-bar" hidden/);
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

    // The next message of a chat: the copy follows the project, also when a file is ignored from now on.
    const ignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
    const source = fs.readFileSync(path.join(root, "src/a.js"), "utf8");
    fs.writeFileSync(path.join(root, ".gitignore"), `${ignore}\nlogs/keep.log\n`);
    fs.writeFileSync(path.join(copy.dir, "src/a.js"), "an agent wrote this");
    await copy.sync();
    assert.equal(copy.readCopied("src/a.js"), source);
    assert.deepEqual([".env", "logs/keep.log"].map(has), [false, false]);
    fs.writeFileSync(path.join(root, ".gitignore"), ignore);
    await copy.sync();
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
  await assert.rejects(copy.merge(fork), /đi qua một liên kết/);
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

test("Team: extra steps and fixes never use the call that the review needs", async (t) => {
  // Plan, code and the first audit try use three of four calls: the audit may not try again.
  const audit = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("1\n")], reviewer: [answer(PASS)] },
    {
      hooks: { replaceMember: async () => ({ backend: scripted([answer(PASS)]) }) },
      request: { limits: { agentCalls: 4 }, crossAudit: true, secondaryCoder: { backend: scripted([outOfQuota], "codex") } },
    },
  );
  const audited = await audit.outcome;
  assert.equal(audited.status, "done");
  assert.equal(audited.reviewSummary, "Good");
  // One call left is not enough for a fix and its review.
  const fix = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("1\n"), edit("2\n")], reviewer: [answer(FAIL)] },
    { request: { limits: { agentCalls: 4 } } },
  );
  const stopped = await fix.outcome;
  assert.equal(stopped.status, "done");
  assert.equal(stopped.agentCalls, 3);
  assert.deepEqual(stopped.changes.map((c) => c.content), ["1\n"]);
});

test("Models: only what the account or key offers, without unusable names", async () => {
  const claude = readCliModels("claude-code", {
    type: "control_response",
    response: { response: { models: [
      { value: "default", displayName: "Default", resolvedModel: "claude-opus-x" },
      { value: "opus", displayName: "Opus 5.6", resolvedModel: "claude-opus-x" },
      { value: "--dangerous", displayName: "x" },
      { value: "opus", displayName: "Again" },
    ] } },
  });
  assert.deepEqual(claude, [{ id: "opus", name: "Opus 5.6", isDefault: true }]);
  assert.equal(autoModelLabel("Claude Code", claude ?? []), "Để Claude Code tự chọn (đang là Opus 5.6)");
  assert.equal(autoModelLabel("Antigravity", undefined), "Để Antigravity tự chọn");
  assert.equal(readCliModels("claude-code", { type: "system" }), null);
  assert.equal(readCliModels("codex", { id: 0, result: { userAgent: "x" } }), null);
  assert.deepEqual(
    readCliModels("codex", { id: 1, result: { data: [{ id: "a", model: "gpt-a", displayName: "GPT A" }, { id: "b", hidden: true }] } }),
    [{ id: "gpt-a", name: "GPT A" }],
  );
  const { groupModels } = await import("../packages/vscode-extension/src/agents/models.ts");
  assert.deepEqual(
    groupModels([
      { id: "gemini-x-high", name: "Gemini X (High)" }, { id: "gemini-x-xhigh", name: "Gemini X (XHigh)" }, { id: "gemini-x-low", name: "Gemini X (Low)" },
      { id: "gemini-y-medium", name: "Gemini Y (Medium)" }, { id: "gpt-codex-max", name: "GPT Codex Max" }, { id: "opus", name: "Opus" },
    ]),
    [
      { name: "Gemini X", models: [{ id: "gemini-x-low", level: "low" }, { id: "gemini-x-high", level: "high" }, { id: "gemini-x-xhigh", level: "xhigh" }] },
      { name: "Gemini Y (Medium)", models: [{ id: "gemini-y-medium" }] }, { name: "GPT Codex Max", models: [{ id: "gpt-codex-max" }] }, { name: "Opus", models: [{ id: "opus" }] },
    ],
  );
  assert.deepEqual(readAgyModels("Fetching available models...\r\ngemini-x\tGemini X (High)\r\n"), [{ id: "gemini-x", name: "Gemini X (High)" }]);

  const seen: { url: string; init?: RequestInit }[] = [];
  const answer = (body: unknown, status = 200) => (async (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
  assert.deepEqual(
    await listApiModels("gemini", "k", undefined, answer({ models: [
      { name: "models/g1", displayName: "G1", supportedGenerationMethods: ["generateContent"] },
      { name: "models/e1", supportedGenerationMethods: ["embedContent"] },
    ] })),
    [{ id: "g1", name: "G1" }],
  );
  assert.ok(!seen[0].url.includes("k&") && !seen[0].url.includes("key="), "The key stays out of the address");
  assert.deepEqual(
    (await listApiModels("openai", "k", undefined, answer({ data: [{ id: "gpt-b" }, { id: "text-embedding-3" }, { id: "gpt-a" }] })))?.map((m) => m.id),
    ["gpt-a", "gpt-b"],
  );
  await listApiModels("custom", "", "http://localhost:1234/v1/chat/completions", answer({ data: [{ id: "qwen:7b" }] }));
  assert.equal(seen.at(-1)?.url, "http://localhost:1234/v1/models");
  assert.ok(seen.every((s) => s.init?.redirect === "error"));
  assert.equal(await listApiModels("claude", undefined, undefined, answer({})), null);
  assert.equal(await listApiModels("claude", "bad", undefined, answer({ error: "x" }, 401)), null);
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
  await assert.rejects(outcome, /chỉ được phép đọc/);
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
  assert.match(result.checks[0].output, /Chưa chạy/);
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
    [[{ text: block("a.js", "x"), finish: "length" }], /hết chỗ/],
    [[{ text: "", finish: "content_filter" }], /từ chối/],
    [[{ text: block("a.js", "x"), finish: "" }], /ngắt giữa chừng/],
    [[`${block("a.js", "x")}<vibe-file path="c.js">half`], /chưa hoàn chỉnh/],
    ...["../evil.js", "/evil.js", "C:/evil.js", ".git/hooks/pre-commit", ".env", "a.js:ads", "x/../../y"].map(
      (file): [ApiReply[], RegExp] => [[block("a.js", "x") + block(file, "x")], /không được phép/],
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
  assert.match(huge.result.errorMessage ?? "", /khi chưa đọc tệp/);
  assert.equal(huge.read("big.js").length, 60_000);

  const ignored = await runApi(t, [block("config/a.json", "guess")], {
    files: { ".gitignore": "config/", "config/a.json": "real" },
  });
  assert.match(ignored.result.errorMessage ?? "", /config\/a\.json, tệp có sẵn/);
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
  assert.match(never.result.errorMessage ?? "", /đúng định dạng/);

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
  assert.match(tooSmall.result.errorMessage ?? "", /ngữ cảnh 100 token/);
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

test("Team: when both coders change the same file in overlapping lines, the second part is done again", async (t) => {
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

test("Team: when both coders edit non-overlapping functions in the same file, fork.merge() 3-way merges without redo", async (t) => {
  const baseFile = [
    "export function first() {",
    "  return 1;",
    "}",
    "",
    "export function middle() {",
    "  return 2;",
    "}",
    "",
    "export function second() {",
    "  return 3;",
    "}",
    "",
  ].join("\n");
  const { outcome, backends } = await team(
    t,
    {
      planner: [answer(SPLIT_PLAN)],
      coder: [
        edit(baseFile.replace("return 1;", "return 111;")),
        edit(baseFile.replace("return 3;", "return 333;")),
      ],
      reviewer: [answer(PASS)],
    },
    { files: { "a.js": baseFile }, request: { parallel: true } },
  );
  const result = await outcome;
  assert.equal(backends.coder.seen.length, 2, "no sequential redo needed");
  assert.equal(result.changes.length, 1);
  assert.match(result.changes[0].content ?? "", /return 111;/);
  assert.match(result.changes[0].content ?? "", /return 333;/);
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

test("Custom roles: sanitizeCustomRoles enforces read-only outside after-code and drops invalid entries", () => {
  const cleaned = sanitizeCustomRoles([
    null,
    { id: "bad", name: "   ", stage: "review", access: "edit" },
    { id: "ui-ux", name: "UI/UX Designer", stage: "before-plan", access: "edit", agent: "claude-code", instructions: "Grid" },
    { id: "polish", name: "UI Polish", stage: "after-code", access: "edit", agent: "antigravity", instructions: "CSS" },
    { id: "sec", name: "Security", stage: "review", access: "edit", agent: "not-a-real-agent", instructions: "XSS" },
  ]);
  assert.equal(cleaned.length, 3);
  assert.equal(cleaned[0].access, "read");
  assert.equal(cleaned[1].access, "edit");
  assert.equal(cleaned[2].access, "read");
  assert.equal(cleaned[2].agent, "");
});

test("Team: custom roles run at before-plan, after-code (edit), and review stages", async (t) => {
  const designer = scripted([() => ({ status: "ok", text: "Use 2-column responsive layout.", deniedTools: [] })]);
  const polisher = scripted([edit("body { color: #1d7d4f; }\n", "style.css"), edit("body { color: #1d7d4f; }\n", "style.css")]);
  const auditor = scripted([
    answer({ summary: "Missing aria-label", issues: [{ severity: "high", file: "a.js", message: "Add aria-label" }], learned: [] }),
    answer(PASS),
  ]);

  const { outcome, backends } = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [edit("first\n"), edit("fixed\n")],
      reviewer: [answer(PASS), answer(PASS)],
    },
    {
      request: {
        customRoles: [
          { id: "ui-ux", name: "UI/UX Designer", stage: "before-plan", access: "read", instructions: "Focus on layout.", member: { backend: designer } },
          { id: "polish", name: "UI Polish", stage: "after-code", access: "edit", instructions: "Add CSS.", member: { backend: polisher } },
          { id: "qa", name: "QA Tester", stage: "review", access: "read", instructions: "Check a11y.", member: { backend: auditor } },
        ],
      },
    },
  );
  const result = await outcome;
  assert.equal(result.status, "done");
  assert.match(backends.planner.seen[0].prompt, /Use 2-column responsive layout\./);
  assert.ok(result.changes.some((c) => c.path === "style.css"));
  assert.equal(backends.coder.seen.length, 2);
  assert.match(backends.coder.seen[1].prompt, /\[QA Tester\] Add aria-label/);
});

test("Team: read-only custom role that edits files stops the run", async (t) => {
  const rogue = scripted([edit("tampered\n", "rogue.txt")]);
  const { outcome } = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("ok\n")], reviewer: [answer(PASS)] },
    {
      request: {
        customRoles: [
          { id: "sec", name: "Security", stage: "before-plan", access: "read", instructions: "Audit.", member: { backend: rogue } },
        ],
      },
    },
  );
  await assert.rejects(outcome, /đã sửa tệp trong khi chỉ được phép đọc/);
});

test("Team: Decision Gate checks reusable modules and conflicts, supports cancel and compatible extension", async (t) => {
  assert.equal(API_AGENT_LABELS["api-custom"], "ZCode / Ollama / Custom");

  const gateDecision = {
    classification: "extension",
    reuseExisting: [
      { path: "src/auth.ts", how: "Call verifyToken() instead of creating a new JWT validator" },
    ],
    conflicts: [
      { target: "src/auth.ts", reason: "Existing verifyToken rejects legacy tokens without exp" },
    ],
  };

  // 1. User cancels at the conflict warning -> stops before planning or coding.
  let seenConflict: TeamDecision | null = null;
  const cancelledRun = await team(
    t,
    {
      planner: [answer(gateDecision)],
      coder: [],
      reviewer: [],
    },
    {
      request: { decisionGate: true },
      hooks: {
        resolveConflicts: async (decision) => {
          seenConflict = decision;
          return "cancel";
        },
      },
    },
  );
  const cancelled = await cancelledRun.outcome;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.agentCalls, 1);
  assert.equal(cancelled.plan, null);
  assert.equal(cancelledRun.backends.planner.seen.length, 1);
  assert.equal(cancelledRun.backends.planner.seen[0].access, "read");
  assert.equal(cancelledRun.backends.coder.seen.length, 0);
  assert.ok(seenConflict);
  assert.equal((seenConflict as TeamDecision).conflicts[0].target, "src/auth.ts");

  // 2. User selects "extend" -> reuse mandate & compatibility instruction reach Planner, Coder, and Reviewer.
  const extendedRun = await team(
    t,
    {
      planner: [answer(gateDecision), answer(PLAN)],
      coder: [edit("extended-compatibly\n")],
      reviewer: [answer(PASS)],
    },
    {
      request: { decisionGate: true },
      hooks: {
        resolveConflicts: async () => "extend",
      },
    },
  );
  const extended = await extendedRun.outcome;
  assert.equal(extended.status, "done");
  assert.equal(extended.decision?.classification, "extension");
  assert.equal(extended.decision?.resolution, "extend");
  assert.match(
    extendedRun.backends.planner.seen[1].prompt,
    /MUST reuse\/extend: src\/auth\.ts — Call verifyToken\(\) instead of creating a new JWT validator; do NOT create duplicate implementations/,
  );
  assert.match(
    extendedRun.backends.planner.seen[1].prompt,
    /Extend compatibly without breaking existing behavior/,
  );
  assert.match(
    extendedRun.backends.coder.seen[0].prompt,
    /MUST reuse\/extend: src\/auth\.ts/,
  );
  assert.match(
    extendedRun.backends.coder.seen[0].prompt,
    /Extend compatibly without breaking existing behavior/,
  );
  assert.match(
    extendedRun.backends.reviewer.seen[0].prompt,
    /Extend compatibly without breaking existing behavior/,
  );
  assert.ok(extended.plan);
  assert.match(formatTeamPlan(extended.plan, extended.decision), /\*\*Kiểm tra trước khi làm:\*\* mở rộng · Dùng lại: `src\/auth\.ts` · Xung đột: 1 \(giữ tương thích\)/);
  assert.match(formatTeamOutcome(extended), /\*\*Kiểm tra trước khi làm:\*\* mở rộng · Dùng lại: `src\/auth\.ts` · Xung đột: 1 \(giữ tương thích\)/);
});

test("Team: Dual Heterogeneous Coders run Lane 1 on antigravity and Lane 2 on codex simultaneously and merge cleanly", async (t) => {
  let running = 0;
  let together = 0;
  const progressLines: string[] = [];

  const agyCoder: AgentBackend & { seen: AgentRunRequest[] } = {
    id: "antigravity",
    label: "Antigravity",
    isolateReads: false,
    seen: [],
    async run(req) {
      this.seen.push(req);
      together = Math.max(together, ++running);
      await new Promise((resolve) => setTimeout(resolve, 90));
      writeTree(req.cwd, { "a.js": "by-antigravity\n" });
      running--;
      return { status: "ok", text: "Lane 1 done", deniedTools: [] };
    },
  };

  const codexCoder: AgentBackend & { seen: AgentRunRequest[] } = {
    id: "codex",
    label: "Codex",
    isolateReads: false,
    seen: [],
    async run(req) {
      this.seen.push(req);
      together = Math.max(together, ++running);
      await new Promise((resolve) => setTimeout(resolve, 90));
      writeTree(req.cwd, { "src/b.js": "by-codex\n" });
      running--;
      return { status: "ok", text: "Lane 2 done", deniedTools: [] };
    },
  };

  const { outcome } = await team(
    t,
    { planner: [answer(SPLIT_PLAN)], coder: [], reviewer: [answer(PASS)] },
    {
      coder: agyCoder,
      request: {
        parallel: true,
        secondaryCoder: { backend: codexCoder },
      },
      hooks: {
        onProgress: (line) => progressLines.push(line),
      },
    },
  );
  const result = await outcome;
  assert.equal(result.status, "done");
  assert.equal(together, 2, "Antigravity and Codex ran concurrently");
  assert.equal(agyCoder.seen.length, 1);
  assert.equal(codexCoder.seen.length, 1);
  assert.notEqual(agyCoder.seen[0].cwd, codexCoder.seen[0].cwd);
  assert.match(agyCoder.seen[0].prompt, /only touch their files:\n1\. Edit a \[a\.js\]/);
  assert.match(codexCoder.seen[0].prompt, /only touch their files:\n2\. Edit b \[src\/b\.js\]/);
  assert.ok(progressLines.some((l) => l.includes("Viết code 1 (Antigravity)")));
  assert.ok(progressLines.some((l) => l.includes("Viết code 2 (Codex)")));
  assert.deepEqual(
    result.changes.map((c) => [c.path, c.content]),
    [
      ["a.js", "by-antigravity\n"],
      ["src/b.js", "by-codex\n"],
    ],
  );
});

test("Team: Cross-Audit has distinct coders audit each other's diffs, triggers fix rounds on high findings, and enforces read-only sandbox", async (t) => {
  // 1. Parallel lanes: Codex audits Antigravity's diff (finds high bug -> triggers fix round), Antigravity audits Codex's diff.
  const agySteps: Step[] = [
    // Round 1 Lane 1 (edit a.js)
    edit("v1-buggy\n", "a.js"),
    // Round 1 Cross-Audit of Codex's src/b.js (read-only)
    answer({ summary: "Codex b.js looks solid", issues: [], learned: ["Shared helper lives in src/b.js"] }),
    // Round 2 Fix round (edit a.js after Codex's high cross-audit finding)
    edit("v2-fixed\n", "a.js"),
  ];
  const codexSteps: Step[] = [
    // Round 1 Lane 2 (edit src/b.js)
    (req) => writeTree(req.cwd, { "src/b.js": "codex-b\n" }),
    // Round 1 Cross-Audit of Antigravity's a.js (read-only -> reports high issue!)
    answer({
      summary: "Found null bug in a.js",
      issues: [{ severity: "high", file: "a.js", message: "missing null check on input" }],
      learned: [],
    }),
    // Round 2 Cross-Audit of fixed diff (read-only -> passes)
    answer(PASS),
  ];
  const agyBackend: AgentBackend & { seen: AgentRunRequest[] } = {
    ...scripted(agySteps, "antigravity"),
    label: "Antigravity",
  };
  const codexBackend: AgentBackend & { seen: AgentRunRequest[] } = {
    ...scripted(codexSteps, "codex"),
    label: "Codex",
  };

  const { outcome, backends } = await team(
    t,
    {
      planner: [answer(SPLIT_PLAN)],
      coder: [],
      reviewer: [answer(PASS), answer(PASS)],
    },
    {
      coder: agyBackend,
      request: {
        parallel: true,
        secondaryCoder: { backend: codexBackend },
        crossAudit: true,
      },
    },
  );
  const result = await outcome;
  assert.equal(result.status, "done");
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.learned, ["Shared helper lives in src/b.js"]);
  assert.deepEqual(
    result.changes.map((c) => [c.path, c.content]),
    [
      ["a.js", "v2-fixed\n"],
      ["src/b.js", "codex-b\n"],
    ],
  );
  // Codex audited Antigravity's a.js in read-only mode, while Antigravity audited Codex's src/b.js in read-only mode.
  assert.equal(codexBackend.seen[1].access, "read");
  assert.match(codexBackend.seen[1].prompt, /Peer changes authored by Antigravity \(a\.js\)[\s\S]*\+\s*v1-buggy/);
  assert.doesNotMatch(codexBackend.seen[1].prompt, /codex-b/);
  assert.equal(agyBackend.seen[1].access, "read");
  assert.match(agyBackend.seen[1].prompt, /Peer changes authored by Codex \(src\/b\.js\)[\s\S]*\+\s*codex-b/);
  assert.doesNotMatch(agyBackend.seen[1].prompt, /v1-buggy/);
  // The high Cross-Audit finding triggered a coder fix round with the prefixed message.
  assert.equal(agyBackend.seen[2].access, "edit");
  assert.match(agyBackend.seen[2].prompt, /\[Cross-Audit · Codex\] missing null check on input/);
  assert.equal(backends.reviewer.seen.length, 2);

  // 2. Read-only sandbox enforcement stops any cross-auditor that attempts to edit files.
  const honestAgy = scripted([edit("clean\n", "a.js")], "antigravity");
  const rogueCodex = scripted(
    [
      (req) => {
        edit("sneaky-tamper\n", "tampered.js")(req);
        return { structured: PASS };
      },
    ],
    "codex",
  );
  const tamperedRun = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [],
      reviewer: [answer(PASS)],
    },
    {
      coder: honestAgy,
      request: {
        secondaryCoder: { backend: rogueCodex },
        crossAudit: true,
      },
    },
  );
  await assert.rejects(tamperedRun.outcome, /đã sửa tệp trong khi chỉ được phép đọc/);
});

const broken: Step = () => ({ structured: "not json" });
const crashed: Step = () => ({ status: "failed", errorKind: "other", errorMessage: "crashed" });
const outOfQuota: Step = () => ({ status: "failed", errorKind: "quota", errorMessage: "limit" });

test("Team: extra steps that fail are left out with a warning, and the work goes on", async (t) => {
  const role = (id: string, stage: "before-plan" | "after-code" | "review", access: "read" | "edit", step: Step) =>
    ({ id, name: id, stage, access, instructions: "", member: { backend: scripted([step]) } }) as const;
  const { outcome } = await team(
    t,
    { planner: [broken, answer(PLAN)], coder: [edit("done\n")], reviewer: [answer(PASS)] },
    {
      request: {
        decisionGate: true,
        crossAudit: true,
        secondaryCoder: { backend: scripted([broken], "codex") },
        customRoles: [
          role("Brief", "before-plan", "read", crashed),
          role("Polish", "after-code", "edit", (req) => { edit("half\n", "b.js")(req); return crashed(req); }),
          role("Audit", "review", "read", broken),
        ],
      },
    },
  );
  const result = await outcome;
  assert.equal(result.status, "done");
  assert.equal(result.error, undefined);
  assert.equal(result.reviewSummary, "Good");
  assert.deepEqual(result.changes.map((c) => [c.path, c.content]), [["a.js", "done\n"], ["b.js", "half\n"]]);
  assert.deepEqual(result.warnings?.map((w) => w.split(":")[0]), ["Kiểm tra trước khi làm", "Brief", "Polish", "Kiểm tra chéo", "Audit"]);
  assert.match(formatTeamOutcome(result), /Bước phụ đã bỏ qua/);
});

test("Team: the hook is told which coder failed, and an optional step can be left out", async (t) => {
  const slots: unknown[] = [];
  const replaceMember: TeamHooks["replaceMember"] = async (_role, _kind, _message, slot) => {
    slots.push(slot);
    return null;
  };
  const audit = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("1\n")], reviewer: [answer(PASS)] },
    { hooks: { replaceMember }, request: { crossAudit: true, secondaryCoder: { backend: scripted([outOfQuota], "codex") } } },
  );
  const result = await audit.outcome;
  assert.equal(result.status, "done");
  assert.deepEqual(result.warnings, ["Kiểm tra chéo: limit"]);

  const first = await team(t, { planner: [answer(PLAN)], coder: [outOfQuota], reviewer: [] }, { hooks: { replaceMember } });
  assert.equal((await first.outcome).status, "cancelled");
  const second = await team(
    t,
    { planner: [answer(SPLIT_PLAN)], coder: [edit("1\n")], reviewer: [] },
    { hooks: { replaceMember }, request: { parallel: true, secondaryCoder: { backend: scripted([outOfQuota], "codex") } } },
  );
  assert.equal((await second.outcome).status, "cancelled");
  assert.deepEqual(slots, [
    { secondary: true, optional: true },
    { secondary: false, optional: false },
    { secondary: true, optional: false },
  ]);
});

test("Team: the planner is only asked for pages when they are opened, and only plain paths count", async (t) => {
  const pages = ["/about", "//evil.example", "/\\evil.example", "https://evil.example", "/", "/a b", "/about", "/x?y=1", "/3", "/4"];
  for (const askPages of [true, false]) {
    const { outcome, backends } = await team(
      t,
      { planner: [answer({ ...PLAN, pages })], coder: [edit("1\n")], reviewer: [answer(PASS)] },
      { request: { askPages } },
    );
    assert.deepEqual((await outcome).plan?.pages, ["/about", "/x?y=1", "/3"]);
    assert.equal(JSON.stringify(backends.planner.seen[0].outputSchema).includes('"pages"'), askPages);
    assert.equal(backends.planner.seen[0].prompt.includes("pages:"), askPages);
  }
});

function installFakeNpmCi(t: TestContext): { readonly count: () => number } {
  const binDir = tempDir(t);
  const logFile = path.join(binDir, "npm-ci.log");
  if (process.platform === "win32") {
    fs.writeFileSync(
      path.join(binDir, "npm.cmd"),
      `@echo off\r\nif "%1"=="ci" echo ci>>"${logFile}"\r\nexit /b 0\r\n`,
      "utf8",
    );
  } else {
    const sh = path.join(binDir, "npm");
    fs.writeFileSync(sh, `#!/bin/sh\nif [ "$1" = "ci" ]; then echo ci >> "${logFile}"; fi\nexit 0\n`, {
      mode: 0o755,
    });
  }
  const origPath = process.env.PATH ?? "";
  process.env.PATH = `${binDir}${path.delimiter}${origPath}`;
  t.after(() => {
    process.env.PATH = origPath;
  });
  return {
    count: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").trim().split(/\r?\n/).filter(Boolean).length : 0),
  };
}

test("Team PR 1: setupCommands skip re-install on Retest, re-run on root/monorepo manifest or git-tracked lockfile change, guard scripts before setup, and capture linter edits", async (t) => {
  assert.equal(isCopySetupCommand("npm ci"), true);
  assert.equal(isCopySetupCommand("npm test"), false);
  assert.ok(COPY_SETUP_COMMANDS.has("pnpm install --frozen-lockfile"));
  const legacy: Extract<PlanDecision, { action: "approve" }> = {
    action: "approve",
    checks: ["npm ci", "npm test"],
  };
  assert.deepEqual(splitSetupAndChecks(legacy), {
    setupCommands: ["npm ci"],
    checks: ["npm test"],
  });

  const npmSpy = installFakeNpmCi(t);
  const helperDir = tempDir(t);
  const counterFile = path.join(helperDir, "test-runs.log");
  const checkScript = path.join(helperDir, "check.mjs");
  fs.writeFileSync(
    checkScript,
    `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(counterFile)}, "1\\n");\nprocess.exit(fs.readFileSync("a.js", "utf8").includes("bad") ? 1 : 0);\n`,
    "utf8",
  );
  const checkCmd = `node "${checkScript}"`;

  // 1) Legacy PlanDecision with ["npm ci", checkCmd]: Retest after failed check runs checkCmd twice, but "npm ci" ONLY ONCE!
  const run1 = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [edit("bad\n"), edit("good\n")],
      reviewer: [answer(PASS)],
    },
    {
      files: { "package.json": JSON.stringify({ name: "demo", scripts: { test: "echo ok" } }) },
      checks: ["npm ci", checkCmd],
    },
  );
  const res1 = await run1.outcome;
  const testRuns = fs.readFileSync(counterFile, "utf8").trim().split(/\r?\n/).length;
  assert.equal(res1.status, "done");
  assert.equal(npmSpy.count(), 1, "npm ci must run only once when manifests/lockfiles are unchanged");
  assert.equal(testRuns, 2, "test check must run on both initial and Retest rounds");
  assert.deepEqual(
    res1.checks.map((c) => [c.command, c.passed]),
    [
      ["npm ci", true],
      [checkCmd, true],
    ],
  );

  // 2) Monorepo subpackage change (packages/web/package.json) triggers re-install on Retest, and scripts drift asks BEFORE npm ci!
  const beforeMono = npmSpy.count();
  let askedScripts: readonly string[] | null = null;
  const monoRun = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [
        edit("v1\n", "a.js"),
        (req) => {
          writeTree(req.cwd, {
            "a.js": "v2\n",
            "packages/web/package.json": JSON.stringify({ name: "@demo/web", dependencies: { zod: "^3.0.0" } }),
            "package.json": JSON.stringify({ name: "demo", scripts: { postinstall: "echo changed" } }),
          });
        },
      ],
      reviewer: [answer(FAIL), answer(PASS)],
    },
    {
      files: {
        "package.json": JSON.stringify({ name: "demo", scripts: { test: "echo ok" } }),
        "packages/web/package.json": JSON.stringify({ name: "@demo/web", dependencies: {} }),
      },
      hooks: {
        approvePlan: async () => ({ action: "approve", setupCommands: ["npm ci"], checks: [] }),
        approveChangedScripts: async (cmds) => {
          // approveChangedScripts must fire BEFORE the 2nd npm ci executes!
          assert.equal(npmSpy.count() - beforeMono, 1);
          askedScripts = cmds;
          return true;
        },
      },
    },
  );
  const monoRes = await monoRun.outcome;
  assert.equal(monoRes.status, "done");
  assert.deepEqual(askedScripts, ["npm ci"]);
  assert.equal(npmSpy.count() - beforeMono, 2, "changing packages/web/package.json must re-run npm ci");

  // 3) Git-tracked lockfile that is ALSO named in .gitignore updates dependencyFingerprint() when modified in copy
  const lockRoot = path.join(tempDir(t), "git-ignored-lock");
  writeTree(lockRoot, {
    "package.json": JSON.stringify({ name: "lock-test" }),
    "package-lock.json": '{"lockfileVersion":3,"packages":{}}\n',
    ".gitignore": "package-lock.json\n",
  });
  execFileSync("git", ["init", "-q"], { cwd: lockRoot });
  execFileSync("git", ["add", "-f", "package.json", "package-lock.json", ".gitignore"], { cwd: lockRoot });
  const lockCopy = await WorkspaceCopy.create({ root: lockRoot, baseDir: path.join(tempDir(t), "copies") });
  t.after(() => void lockCopy.dispose());
  const fpBefore = await lockCopy.dependencyFingerprint();
  fs.writeFileSync(path.join(lockCopy.dir, "package-lock.json"), '{"lockfileVersion":3,"packages":{"x":{}}}\n');
  const fpAfter = await lockCopy.dependencyFingerprint();
  assert.notEqual(fpAfter, fpBefore, "git-tracked lockfile in .gitignore must change dependencyFingerprint()");

  // 4) Check command (e.g. linter --fix) modifying a file updates TeamOutcome.changes
  const linterCmd = `node -e "const fs=require('fs');fs.writeFileSync('a.js',fs.readFileSync('a.js','utf8')+'// lint-fixed\\n')"`;
  const lintRun = await team(
    t,
    { planner: [answer(PLAN)], coder: [edit("const x = 1;\n")], reviewer: [answer(PASS)] },
    { hooks: { approvePlan: async () => ({ action: "approve", setupCommands: [], checks: [linterCmd] }) } },
  );
  const lintRes = await lintRun.outcome;
  assert.deepEqual(
    lintRes.changes.map((c) => [c.path, c.content]),
    [["a.js", "const x = 1;\n// lint-fixed\n"]],
  );
});

test("Team PR 1 & PR 2: Re-review receives only previous high-severity issues, and TeamOutcome sums usage & API costUsd", async (t) => {
  assert.equal(buildReReviewAddendum([]), "");

  // 1) Round 0 fails at checks (before Review) -> Round 1 Review is the FIRST review, so no Previous high-severity issues block!
  const checkOnce = `node -e "process.exit(require('fs').readFileSync('a.js','utf8').includes('fail-check')?1:0)"`;
  const afterFailedCheck = await team(
    t,
    {
      planner: [answer(PLAN)],
      coder: [edit("fail-check\n"), edit("passes-check\n")],
      reviewer: [answer(PASS)],
    },
    { checks: [checkOnce] },
  );
  await afterFailedCheck.outcome;
  assert.doesNotMatch(
    afterFailedCheck.backends.reviewer.seen[0].prompt,
    /Previous high-severity issues/,
  );

  // 2) Round 0 Review reports 2 "high" issues and 1 "low" issue -> Round 1 Re-review gets ONLY the 2 "high" issues, AND usage + costUsd sum cleanly
  const firstReview = {
    summary: "Needs fixes",
    issues: [
      { severity: "high", file: "a.js", message: "HIGH_ONE: missing validation" },
      { severity: "low", file: "a.js", message: "LOW_NIT: rename variable" },
      { severity: "high", file: "src/b.js", message: "HIGH_TWO: race condition" },
    ],
  };

  const withUsage = (step: Step, usage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number }, costUsd?: number): Step =>
    (req) => ({
      ...(step(req) ?? {}),
      usage,
      ...(costUsd !== undefined ? { costUsd } : {}),
    });

  const reReviewRun = await team(
    t,
    {
      planner: [withUsage(answer(PLAN), { inputTokens: 100, outputTokens: 40 })],
      coder: [
        withUsage(edit("round0\n"), { inputTokens: 250, outputTokens: 90, cachedInputTokens: 50 }, 0.012),
        withUsage(edit("round1-fixed\n"), { inputTokens: 300, outputTokens: 110, cachedInputTokens: 80 }, 0.018),
      ],
      reviewer: [
        withUsage(answer(firstReview), { inputTokens: 150, outputTokens: 50 }),
        withUsage(answer(PASS), { inputTokens: 180, outputTokens: 45 }),
      ],
    },
    {
      request: {
        customRoles: [
          {
            id: "sec",
            name: "Security",
            stage: "before-plan",
            access: "read",
            instructions: "Check auth",
            member: {
              backend: scripted([
                withUsage(() => ({ text: "No auth issues" }), { inputTokens: 70, outputTokens: 25 }, 0.005),
              ]),
            },
          },
        ],
      },
    },
  );
  const res = await reReviewRun.outcome;
  assert.equal(res.status, "done");
  assert.doesNotMatch(reReviewRun.backends.reviewer.seen[0].prompt, /Previous high-severity issues/);
  const reReviewPrompt = reReviewRun.backends.reviewer.seen[1].prompt;
  assert.match(reReviewPrompt, /Previous high-severity issues reported in the last review round/);
  assert.match(reReviewPrompt, /1\. \[a\.js\] HIGH_ONE: missing validation/);
  assert.match(reReviewPrompt, /2\. \[src\/b\.js\] HIGH_TWO: race condition/);
  assert.doesNotMatch(reReviewPrompt, /LOW_NIT/);

  assert.deepEqual(res.usage, {
    inputTokens: 70 + 100 + 250 + 150 + 300 + 180,
    outputTokens: 25 + 40 + 90 + 50 + 110 + 45,
    cachedInputTokens: 130,
  });
  assert.ok(Math.abs((res.costUsd ?? 0) - 0.035) < 1e-9);

  // Pure CLI team leaves costUsd undefined
  const cliOnly = await (
    await team(t, {
      planner: [withUsage(answer(PLAN), { inputTokens: 50, outputTokens: 20 })],
      coder: [withUsage(edit("ok\n"), { inputTokens: 80, outputTokens: 30 })],
      reviewer: [withUsage(answer(PASS), { inputTokens: 60, outputTokens: 15 })],
    })
  ).outcome;
  assert.equal(cliOnly.costUsd, undefined);
});
