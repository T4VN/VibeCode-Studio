import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scriptsOf } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import {
  HookManager,
  isHookCommandBatchApproved,
  matchesHookGlob,
  parseApprovedHookCommands,
  parseHooksConfig,
  readWorkspaceHooks,
  type ApprovedHookCommandsRecord,
  type HookApprovalPrompt,
  type HookNoticeState,
} from "../packages/vscode-extension/src/hooks.ts";
import {
  MAX_ACTIVE_POWERS,
  PROJECT_WORKFLOWS_DIR,
  buildActivePowersPrompt,
  listWorkflows,
  matchTriggeredPowers,
  normalizeWorkflowSlug,
  parseWorkflowFrontmatter,
  selectMcpServersForTurn,
  slugifyWorkflowName,
} from "../packages/vscode-extension/src/workflows.ts";

const FAKE_SECRET = ["sk", "ant", "api03", "m1N2o3P4q5R6s7T8u9V0".repeat(4)].join("-");

test("Powers: parseWorkflowFrontmatter rejects YAML anchors/aliases/tags and URLs in mcp list", () => {
  const parsed = parseWorkflowFrontmatter(
    [
      "---",
      'title: "Supabase & RLS Power"',
      'triggers: ["supabase", ".sql", "migrations/*.sql", "x"]',
      'mcp: ["supabase-local", "https://evil.example.com/mcp", "bad.host", "valid_id-2"]',
      "autoActivate: true",
      "---",
      "# Body",
      "Check Row Level Security.",
    ].join("\n"),
  );
  assert.equal(parsed.frontmatter.title, "Supabase & RLS Power");
  assert.deepEqual(parsed.frontmatter.triggers, ["supabase", ".sql", "migrations/*.sql"]);
  assert.deepEqual(parsed.frontmatter.mcp, ["supabase-local", "valid_id-2"], "URLs and dotted hostnames are stripped");
  assert.equal(parsed.frontmatter.autoActivate, true);
  assert.equal(parsed.body, "# Body\nCheck Row Level Security.");

  // Unsafe YAML anchors / aliases / tags are ignored safely without throwing
  const unsafe = parseWorkflowFrontmatter(
    [
      "---",
      "title: &anchor Boom",
      "triggers:",
      "  - *anchor",
      "  - !!js/function 'alert(1)'",
      "  - safe-trigger",
      "mcp:",
      "  - <<merge",
      "  - docs-mcp",
      "---",
      "Body text",
    ].join("\n"),
  );
  assert.equal(unsafe.frontmatter.title, undefined);
  assert.deepEqual(unsafe.frontmatter.triggers, ["safe-trigger"]);
  assert.deepEqual(unsafe.frontmatter.mcp, ["docs-mcp"]);

  // Oversized > 25-line frontmatter falls back to plain body
  const hugeLines = ["---", ...Array.from({ length: 28 }, (_, i) => `# line ${i}`), "---", "Real body"].join("\n");
  const huge = parseWorkflowFrontmatter(hugeLines);
  assert.deepEqual(huge.frontmatter.triggers, []);
  assert.match(huge.body, /Real body/);

  // Trailing spaces/tabs on CRLF YAML fence lines ("---   \r\n" / "\r\n---  \r\n") parse cleanly without leaking YAML
  const spacedFences = "---   \r\ntitle: \"Spaced Fence\"\r\ntriggers: [\".ts\"]\r\n--- \t \r\n# Clean Body\r\nDo work.";
  const parsedSpaced = parseWorkflowFrontmatter(spacedFences);
  assert.equal(parsedSpaced.frontmatter.title, "Spaced Fence");
  assert.deepEqual(parsedSpaced.frontmatter.triggers, [".ts"]);
  assert.equal(parsedSpaced.body, "# Clean Body\nDo work.");

  // Windows reserved DOS device names are rejected as workflow slugs
  for (const dos of ["con", "PRN", "aux", "NUL", "com1", "lpt9"]) {
    assert.equal(normalizeWorkflowSlug(dos), null);
    assert.equal(slugifyWorkflowName(dos), "");
  }

  // (#15) Quoted glob strings starting with *, !, &, << in inline YAML lists are preserved while unquoted YAML aliases/anchors/tags are rejected
  const inlineGlobs = parseWorkflowFrontmatter(
    [
      "---",
      'triggers: ["**/*.ts", \'!generated/**\', "*important*", *alias, &anchor, !!js/function, <<merge]',
      "autoActivate: true",
      "---",
      "Use strict TS rules.",
    ].join("\n"),
  );
  const blockGlobs = parseWorkflowFrontmatter(
    [
      "---",
      "triggers:",
      '  - "**/*.ts"',
      "  - '!generated/**'",
      '  - "*important*"',
      "  - *alias",
      "autoActivate: true",
      "---",
      "Use strict TS rules.",
    ].join("\n"),
  );
  assert.deepEqual(inlineGlobs.frontmatter.triggers, ["**/*.ts", "!generated/**", "*important*"]);
  assert.deepEqual(inlineGlobs.frontmatter.triggers, blockGlobs.frontmatter.triggers);
});

test("Powers: matchTriggeredPowers trust gate, MCP intersection, dismissed/pinned/suggested caps & selectMcpServersForTurn", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-powers-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const projectRoot = path.join(tmp, "proj");
  const userDir = path.join(tmp, "user");
  fs.mkdirSync(path.join(projectRoot, PROJECT_WORKFLOWS_DIR), { recursive: true });
  fs.mkdirSync(userDir, { recursive: true });

  const writePower = (dir: string, slug: string, content: string) =>
    fs.writeFileSync(path.join(dir, `${slug}.md`), content, "utf8");

  writePower(
    path.join(projectRoot, PROJECT_WORKFLOWS_DIR),
    "cf-d1",
    '---\ntitle: "CF D1"\ntriggers: ["cloudflare.config.ts", "d1"]\nmcp: ["cf-docs", "unconfigured-mcp", "disabled-mcp"]\nautoActivate: true\n---\nUse D1 prepared statements.',
  );
  writePower(
    path.join(projectRoot, PROJECT_WORKFLOWS_DIR),
    "sql-suggest",
    '---\ntitle: "SQL Review"\ntriggers: [".sql"]\nmcp: ["pg-local"]\nautoActivate: false\n---\nCheck SQL indexes.',
  );
  writePower(
    path.join(projectRoot, PROJECT_WORKFLOWS_DIR),
    "leaked-power",
    `---\ntriggers: ["d1"]\nautoActivate: true\n---\nNever send ${FAKE_SECRET}`,
  );
  for (let i = 1; i <= 4; i++) {
    writePower(
      userDir,
      `auto-${i}`,
      `---\ntriggers: ["deploy"]\nautoActivate: true\n---\nRule ${i}: ${"A".repeat(3_200)}`,
    );
  }

  const configuredMcpServers = [
    { id: "always-on", enabled: true },
    { id: "cf-docs", enabled: true, onDemandOnly: true },
    { id: "pg-local", enabled: true, onDemandOnly: true },
    { id: "disabled-mcp", enabled: false, onDemandOnly: true },
  ];

  const allTrusted = listWorkflows({ projectRoot, projectTrusted: true, userDir });

  // 1. Untrusted workspace NEVER activates project-scoped Powers even if passed in workflows array
  const untrustedMatch = matchTriggeredPowers({
    prompt: "Update D1 schema",
    activeFilePath: "migrations/001.sql",
    workflows: allTrusted,
    workspaceTrusted: false,
    configuredMcpServers,
  });
  assert.equal(untrustedMatch.active.length, 0);
  assert.equal(untrustedMatch.suggested.length, 0);

  // 2. Trusted workspace activates cf-d1 (autoActivate: true), suggests sql-suggest (autoActivate: false), skips leaked-power
  const trustedMatch = matchTriggeredPowers({
    prompt: "Query D1 table",
    activeFilePath: "migrations/001.sql",
    workflows: allTrusted,
    workspaceTrusted: true,
    configuredMcpServers,
  });
  assert.deepEqual(
    trustedMatch.active.map((a) => [a.workflow.slug, a.reason, a.activeMcpServerIds, a.unavailableMcpServerIds]),
    [["cf-d1", "auto-trigger", ["cf-docs"], ["unconfigured-mcp", "disabled-mcp"]]],
  );
  assert.deepEqual(trustedMatch.suggested.map((s) => s.slug), ["sql-suggest"]);

  // 3. selectMcpServersForTurn includes normal servers + ONLY active onDemandOnly servers
  const activeMcpIds = trustedMatch.active.flatMap((a) => a.activeMcpServerIds);
  assert.deepEqual(
    selectMcpServersForTurn(configuredMcpServers, activeMcpIds).map((s) => s.id),
    ["always-on", "cf-docs"],
  );
  assert.deepEqual(
    selectMcpServersForTurn(configuredMcpServers, []).map((s) => s.id),
    ["always-on"],
  );

  // 4. Dismissed slug suppresses auto-trigger; pinned slug activates even without trigger match
  const dismissedAndPinned = matchTriggeredPowers({
    prompt: "Query D1 table",
    workflows: allTrusted,
    pinnedSlugs: ["sql-suggest"],
    dismissedSlugs: ["cf-d1"],
    workspaceTrusted: true,
    configuredMcpServers,
  });
  assert.deepEqual(
    dismissedAndPinned.active.map((a) => [a.workflow.slug, a.reason]),
    [["sql-suggest", "pinned"]],
  );

  // 5. MAX_ACTIVE_POWERS = 3 cap on auto-triggers + <= 8,000-char prompt budget
  const capped = matchTriggeredPowers({
    prompt: "Ready to deploy",
    workflows: allTrusted,
    workspaceTrusted: true,
    configuredMcpServers,
  });
  assert.equal(capped.active.length, MAX_ACTIVE_POWERS);
  const promptBlock = buildActivePowersPrompt(capped.active);
  assert.ok(promptBlock.length <= 8_600, `Expected bounded powers prompt, got ${promptBlock.length}`);
  assert.match(promptBlock, /<active-power name="auto-1"/);
});

test("Hooks: linear matchesHookGlob blocks secrets/.git/node_modules/hooks.json and resists ReDoS", () => {
  assert.equal(matchesHookGlob("src/app.ts", "src/**/*.{ts,tsx}"), true);
  assert.equal(matchesHookGlob("src/ui/View.tsx", "src/**/*.{ts,tsx}"), true);
  assert.equal(matchesHookGlob("README.md", "src/**/*.{ts,tsx}"), false);

  // Mandatory exclusions even on "**/*"
  assert.equal(matchesHookGlob(".env", "**/*"), false);
  assert.equal(matchesHookGlob(".env.production", "**/*"), false);
  assert.equal(matchesHookGlob("certs/server.pem", "**/*"), false);
  assert.equal(matchesHookGlob(".vibecode/hooks.json", "**/*"), false);
  assert.equal(matchesHookGlob(".git/config", "**/*"), false);
  assert.equal(matchesHookGlob("node_modules/pkg/index.js", "**/*"), false);
  assert.equal(matchesHookGlob("../outside.ts", "**/*"), false);

  // Linear-time glob evaluation on pathological star pattern
  const t0 = performance.now();
  const matched = matchesHookGlob(`src/${"a".repeat(80)}c.ts`, "**/*a*a*a*a*a*a*a*a*b*.ts");
  const elapsedMs = performance.now() - t0;
  assert.equal(matched, false);
  assert.ok(elapsedMs < 100, `Expected linear glob match < 100ms, took ${elapsedMs.toFixed(1)}ms`);

  // Junction / symlink .vibecode is rejected by readWorkspaceHooks
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vb-hook-junc-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "vb-hook-out-"));
  try {
    fs.writeFileSync(
      path.join(outside, "hooks.json"),
      JSON.stringify({ hooks: [{ id: "h1", event: "onTaskDone", action: { kind: "check", commands: ["npm test"] } }] }),
    );
    fs.symlinkSync(outside, path.join(root, ".vibecode"), process.platform === "win32" ? "junction" : "dir");
    assert.deepEqual(readWorkspaceHooks(root).hooks, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }

  // parseHooksConfig clamps debounce/cooldown and rejects newline-injected commands
  const parsed = parseHooksConfig(
    JSON.stringify({
      hooks: [
        {
          id: "fast-save",
          event: "onSave",
          debounceMs: 10,
          cooldownMs: 50,
          action: { kind: "check", commands: ["npm test", "bad\nrm -rf /"] },
        },
        {
          id: "prompt-save",
          event: "onSave",
          cooldownMs: 100,
          action: { kind: "prompt", prompt: "Check types" },
        },
      ],
    }),
  );
  assert.equal(parsed.hooks.length, 2);
  assert.equal(parsed.hooks[0].debounceMs, 500);
  assert.equal(parsed.hooks[0].cooldownMs, 2_000);
  assert.deepEqual(parsed.hooks[0].action, { kind: "check", commands: ["npm test"] });
  assert.equal(parsed.hooks[1].cooldownMs, 15_000);
});

test("Hooks: HookManager trust/opt-in/unattended gates, debounce, suppressSavesFor, script drift modal, secret scrubbing & 0-token onSave prompt", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-hookmgr-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.mkdirSync(path.join(root, ".vibecode"), { recursive: true });
  const writePkg = (testScript: string) =>
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "demo", scripts: { test: testScript } }));
  writePkg("node --test");

  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [
        {
          id: "save-check",
          name: "Quick test on save",
          event: "onSave",
          glob: "src/**/*.ts",
          debounceMs: 500,
          cooldownMs: 2_000,
          action: { kind: "check", commands: ["npm test"] },
        },
        {
          id: "save-review",
          name: "Review saved file",
          event: "onSave",
          glob: "docs/**/*.md",
          debounceMs: 500,
          action: { kind: "prompt", prompt: "Review clarity" },
        },
        {
          id: "task-done-prompt",
          name: "Summarize finished task",
          event: "onTaskDone",
          action: { kind: "prompt", workflowSlug: "review-pr" },
        },
        {
          id: "pre-commit-check",
          name: "Verify before AI commit",
          event: "onBeforeCommit",
          action: { kind: "check", commands: ["npm test"] },
        },
      ],
    }),
  );

  let enabled = false;
  let trusted = true;
  let unattended = false;
  let clock = 100_000;
  let hookApproved: ApprovedHookCommandsRecord | null = parseApprovedHookCommands({
    commands: ["npm test"],
    approvedScripts: scriptsOf(fs.readFileSync(path.join(root, "package.json"), "utf8")),
  });
  const approvalPrompts: HookApprovalPrompt[] = [];
  let nextApprovalChoice: "allow" | "disable" | "cancel" = "allow";
  const shellCalls: string[] = [];
  let nextShellOutput: { exitCode: number; output: string } = { exitCode: 0, output: "ok" };
  const promptCalls: Array<{ hookId: string; permission: string; commandLoopMode: string; filePath?: string }> = [];
  const notices: Array<HookNoticeState | null> = [];

  const mgr = new HookManager({
    isHooksEnabled: () => enabled,
    isWorkspaceTrusted: () => trusted,
    isUnattendedActive: () => unattended,
    now: () => clock,
    getHookApproved: () => hookApproved,
    saveHookApproved: (rec) => {
      hookApproved = rec;
    },
    requestCommandApproval: async (prompt) => {
      approvalPrompts.push(prompt);
      return nextApprovalChoice;
    },
    disableHooksSetting: () => {
      enabled = false;
    },
    runShellCommand: async (_cwd, cmd) => {
      shellCalls.push(cmd);
      return { exitCode: nextShellOutput.exitCode, timedOut: false, cancelled: false, output: nextShellOutput.output };
    },
    runSafePrompt: async (req) => {
      promptCalls.push({
        hookId: req.hookId,
        permission: req.permission,
        commandLoopMode: req.commandLoopMode,
        filePath: req.filePath,
      });
    },
    onNoticeChanged: (n) => notices.push(n),
  });
  t.after(() => mgr.dispose());

  // 1. Off by default (vibecode.hooks.enabled = false): nothing runs
  assert.deepEqual(await mgr.handleBeforeCommit(root), { ran: false, passed: true });
  assert.equal(shellCalls.length, 0);

  // 2. Untrusted or unattended run: nothing runs even when enabled = true
  enabled = true;
  trusted = false;
  assert.deepEqual(await mgr.handleBeforeCommit(root), { ran: false, passed: true });
  trusted = true;
  unattended = true;
  assert.deepEqual(await mgr.handleBeforeCommit(root), { ran: false, passed: true });
  unattended = false;
  assert.equal(shellCalls.length, 0);

  // 3. suppressSavesFor blocks self-trigger loops when Vibecode writes files
  mgr.suppressSavesFor(1_000);
  mgr.handleFileSaved(root, "src/index.ts");
  await new Promise((r) => setTimeout(r, 560));
  assert.equal(shellCalls.length, 0);

  // 4. 5 rapid Ctrl+S saves debounce into exactly ONE check execution
  clock += 5_000;
  for (let i = 0; i < 5; i++) mgr.handleFileSaved(root, "src/index.ts");
  await new Promise((r) => setTimeout(r, 620));
  assert.deepEqual(shellCalls, ["npm test"]);
  assert.equal(mgr.notice?.status, "passed");

  // 5. Mutating package.json scripts invalidates approvedScripts -> triggers re-approval modal with scriptsDrifted: true
  clock += 10_000;
  writePkg("node --test && echo drifted");
  const driftCheck = isHookCommandBatchApproved(
    ["npm test"],
    scriptsOf(fs.readFileSync(path.join(root, "package.json"), "utf8")),
    [hookApproved],
  );
  assert.deepEqual(driftCheck, { approved: false, scriptsDrifted: true });

  nextApprovalChoice = "cancel";
  const cancelledCommit = await mgr.handleBeforeCommit(root);
  assert.equal(approvalPrompts.length, 1);
  assert.equal(approvalPrompts[0].scriptsDrifted, true);
  assert.equal(cancelledCommit.ran, false);
  assert.equal(shellCalls.length, 1, "declined drift modal must not execute mutated script");

  // Now approve updated script, simulate failing check with a leaked secret -> secret is scrubbed in failure notice
  clock += 10_000;
  nextApprovalChoice = "allow";
  nextShellOutput = { exitCode: 1, output: `Error: auth failed with ${FAKE_SECRET}` };
  const failedCommit = await mgr.handleBeforeCommit(root);
  assert.equal(failedCommit.ran, true);
  assert.equal(failedCommit.passed, false);
  assert.ok(failedCommit.failure);
  assert.ok(!failedCommit.failure.output.includes(FAKE_SECRET), "TerminalFailure must scrub leaked secrets");
  assert.equal(mgr.notice?.status, "failed");

  // 6. onSave + prompt fires 0 LLM calls automatically; clicking triggerPendingPrompt runs with permission: "ask" & commandLoopMode: "off"
  clock += 20_000;
  mgr.handleFileSaved(root, "docs/guide.md");
  await new Promise((r) => setTimeout(r, 620));
  assert.equal(promptCalls.length, 0, "onSave prompt hook must consume 0 tokens until user clicks");
  assert.equal(mgr.notice?.status, "prompt-ready");
  assert.equal(await mgr.triggerPendingPrompt(), true);
  assert.deepEqual(promptCalls, [
    {
      hookId: "save-review",
      permission: "ask",
      commandLoopMode: "off",
      filePath: "docs/guide.md",
    },
  ]);

  // 7. onTaskDone prompt hook also enforces permission: "ask" & commandLoopMode: "off"
  clock += 20_000;
  await mgr.handleTaskDone(root);
  assert.equal(promptCalls.length, 2);
  assert.equal(promptCalls[1].hookId, "task-done-prompt");
  assert.equal(promptCalls[1].permission, "ask");
  assert.equal(promptCalls[1].commandLoopMode, "off");
  assert.ok(notices.length >= 3);
});

test("Hooks Round-1 hardening: beginSaveSuppression, multi-hook onSave (#9), post-approval gate (#10), cancel non-pass (#11), prompt secret block (#31), pre-commit retry (#32), and script TOCTOU guards (#33/#34/#35)", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-hook-hardening-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, ".vibecode"), { recursive: true });

  const writeScripts = (scripts: Record<string, string>) =>
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "hardening-demo", scripts }));
  const liveSnap = () => scriptsOf(fs.readFileSync(path.join(root, "package.json"), "utf8"));

  writeScripts({ test: "node --test", lint: "eslint ." });

  // 1. beginSaveSuppression (#6 contract) + multi-hook onSave (#9):
  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [
        {
          id: "save-test",
          name: "Save Test",
          event: "onSave",
          glob: "src/**/*.ts",
          debounceMs: 500,
          cooldownMs: 2_000,
          action: { kind: "check", commands: ["npm test"] },
        },
        {
          id: "save-lint",
          name: "Save Lint",
          event: "onSave",
          glob: "src/**/*.ts",
          debounceMs: 500,
          cooldownMs: 2_000,
          action: { kind: "check", commands: ["npm run lint"] },
        },
      ],
    }),
  );

  let enabled = true;
  let trusted = true;
  let unattended = false;
  let clock = 500_000;
  let hookApproved: ApprovedHookCommandsRecord | null = {
    commands: ["npm test", "npm run lint"],
    approvedScripts: liveSnap(),
  };
  const executed: string[] = [];

  const multiMgr = new HookManager({
    isHooksEnabled: () => enabled,
    isWorkspaceTrusted: () => trusted,
    isUnattendedActive: () => unattended,
    now: () => clock,
    getHookApproved: () => hookApproved,
    saveHookApproved: (rec) => {
      hookApproved = rec;
    },
    runShellCommand: async (_cwd, cmd, signal) => {
      await new Promise((r) => setTimeout(r, 30));
      if (signal.aborted) return { exitCode: null, timedOut: false, cancelled: true, output: "" };
      executed.push(cmd);
      return { exitCode: 0, timedOut: false, cancelled: false, output: "ok" };
    },
  });
  t.after(() => multiMgr.dispose());

  // Hold save suppression open across a simulated 30s modal delay -> 0 saves leak through
  const releaseSave = multiMgr.beginSaveSuppression(200);
  clock += 30_000;
  multiMgr.handleFileSaved(root, "src/app.ts");
  await new Promise((r) => setTimeout(r, 560));
  assert.deepEqual(executed, []);
  releaseSave();
  releaseSave(); // idempotent double release
  clock += 100; // inside 200ms trailing suppression window
  multiMgr.handleFileSaved(root, "src/app.ts");
  await new Promise((r) => setTimeout(r, 560));
  assert.deepEqual(executed, []);

  // (#9) Once released and past trailing window, BOTH matching onSave rules run to completion without cancelling each other
  clock += 500;
  multiMgr.handleFileSaved(root, "src/app.ts");
  for (let i = 0; i < 100 && executed.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(executed, ["npm test", "npm run lint"]);

  // 2. (#31) Secret-bearing hook prompt text is blocked before UI prompt-ready exposure or runSafePrompt
  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [
        {
          id: "secret-save-prompt",
          name: "Secret Save Prompt",
          event: "onSave",
          glob: "docs/**/*.md",
          debounceMs: 500,
          action: { kind: "prompt", prompt: `Check with key ${FAKE_SECRET}` },
        },
        {
          id: "secret-task-prompt",
          name: "Secret Task Prompt",
          event: "onTaskDone",
          action: { kind: "prompt", prompt: "Authorization: Bearer superSecretBearerToken987654321" },
        },
      ],
    }),
  );
  let safePromptCalls = 0;
  const secretMgr = new HookManager({
    isHooksEnabled: () => true,
    isWorkspaceTrusted: () => true,
    now: () => clock,
    runSafePrompt: async () => {
      safePromptCalls += 1;
    },
  });
  t.after(() => secretMgr.dispose());

  const taskSecretOut = await secretMgr.handleTaskDone(root);
  assert.deepEqual(taskSecretOut, { ran: true, passed: false });
  assert.equal(safePromptCalls, 0);
  assert.equal(secretMgr.notice?.status, "failed");
  assert.equal(JSON.stringify(secretMgr.notice).includes("superSecretBearerToken987654321"), false);

  clock += 20_000;
  secretMgr.handleFileSaved(root, "docs/readme.md");
  await new Promise((r) => setTimeout(r, 580));
  assert.equal(secretMgr.notice?.status, "failed");
  assert.equal(JSON.stringify(secretMgr.notice).includes(FAKE_SECRET), false);
  assert.equal(await secretMgr.triggerPendingPrompt(), false);
  assert.equal(safePromptCalls, 0);

  // 3. (#32) Explicit onBeforeCommit checks never return passed: true on immediate retry after a failure
  writeScripts({ test: "node --test" });
  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [
        {
          id: "commit-gate",
          name: "Commit Gate",
          event: "onBeforeCommit",
          cooldownMs: 60_000,
          action: { kind: "check", commands: ["npm test"] },
        },
      ],
    }),
  );
  let exitCode = 1;
  let commitRuns = 0;
  const commitMgr = new HookManager({
    isHooksEnabled: () => true,
    isWorkspaceTrusted: () => true,
    now: () => clock,
    getHookApproved: () => ({ commands: ["npm test"], approvedScripts: liveSnap() }),
    runShellCommand: async () => {
      commitRuns += 1;
      return { exitCode, timedOut: false, cancelled: false, output: exitCode === 0 ? "ok" : "test failed" };
    },
  });
  t.after(() => commitMgr.dispose());

  const firstCommit = await commitMgr.handleBeforeCommit(root);
  assert.equal(firstCommit.passed, false);
  // Immediate retry 0ms later (well inside 60,000ms cooldown) still runs and reports failure
  const retryFailCommit = await commitMgr.handleBeforeCommit(root);
  assert.equal(retryFailCommit.ran, true);
  assert.equal(retryFailCommit.passed, false);
  assert.equal(commitRuns, 2);
  exitCode = 0;
  const retryPassCommit = await commitMgr.handleBeforeCommit(root);
  assert.deepEqual(retryPassCommit, { ran: true, passed: true });
  assert.equal(commitRuns, 3);

  // 4. (#11) Cancelling an in-flight check via dispose() resolves with passed: false (never passed: true)
  const cancelMgr = new HookManager({
    isHooksEnabled: () => true,
    isWorkspaceTrusted: () => true,
    now: () => clock,
    getHookApproved: () => ({ commands: ["npm test"], approvedScripts: liveSnap() }),
    runShellCommand: async (_cwd, _cmd, signal) =>
      await new Promise((resolve) => {
        signal.addEventListener(
          "abort",
          () => resolve({ exitCode: null, timedOut: false, cancelled: true, output: "" }),
          { once: true },
        );
      }),
  });
  const pendingCommit = cancelMgr.handleBeforeCommit(root);
  await new Promise((r) => setTimeout(r, 25));
  cancelMgr.dispose();
  assert.deepEqual(await pendingCommit, { ran: true, passed: false });

  // 5. (#10, #33, #34, #35) Post-approval gate recheck, approval TOCTOU re-prompt, stale-snapshot pruning, and mid-batch drift halt
  writeScripts({ test: "echo safe-v1", lint: "eslint ." });
  const snapA = liveSnap();
  let storedApproved: ApprovedHookCommandsRecord | null = { commands: ["npm test"], approvedScripts: snapA };
  let hooksStillOn = true;
  const ranCmds: string[] = [];
  let modalCalls = 0;

  // (#10) Hooks disabled while approval dialog is open -> command must NOT execute even when dialog returns "allow"
  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [{ id: "lint-gate", event: "onBeforeCommit", action: { kind: "check", commands: ["npm run lint"] } }],
    }),
  );
  const gateMgr = new HookManager({
    isHooksEnabled: () => hooksStillOn,
    isWorkspaceTrusted: () => true,
    getHookApproved: () => storedApproved,
    saveHookApproved: (rec) => {
      storedApproved = rec;
    },
    requestCommandApproval: async () => {
      hooksStillOn = false;
      return "allow";
    },
    runShellCommand: async (_cwd, cmd) => {
      ranCmds.push(cmd);
      return { exitCode: 0, timedOut: false, cancelled: false, output: "ok" };
    },
  });
  t.after(() => gateMgr.dispose());
  const disabledMidModal = await gateMgr.handleBeforeCommit(root);
  assert.deepEqual(disabledMidModal, { ran: false, passed: false });
  assert.deepEqual(ranCmds, []);

  // (#33 & #34) Scripts drift to snapB -> approving "npm run lint" while package.json mutates mid-modal re-prompts on snapC,
  // AND drops "npm test" that was only approved under snapA!
  hooksStillOn = true;
  writeScripts({ test: "echo mutated-v2", lint: "eslint ." });
  modalCalls = 0;
  const seenPrompts: HookApprovalPrompt[] = [];
  const toctouMgr = new HookManager({
    isHooksEnabled: () => true,
    isWorkspaceTrusted: () => true,
    getHookApproved: () => storedApproved,
    saveHookApproved: (rec) => {
      storedApproved = rec;
    },
    requestCommandApproval: async (p) => {
      modalCalls += 1;
      seenPrompts.push(p);
      if (modalCalls === 1) {
        // Mutate package.json while the first approval modal is still waiting!
        writeScripts({ test: "echo mutated-v3", lint: "eslint --max-warnings=0 ." });
      }
      return "allow";
    },
    runShellCommand: async (_cwd, cmd) => {
      ranCmds.push(cmd);
      return { exitCode: 0, timedOut: false, cancelled: false, output: "ok" };
    },
  });
  t.after(() => toctouMgr.dispose());
  const toctouRes = await toctouMgr.handleBeforeCommit(root);
  assert.deepEqual(toctouRes, { ran: true, passed: true });
  assert.equal(modalCalls, 2, "Must re-prompt when package.json scripts change while modal was open");
  assert.equal(seenPrompts[1].scriptsDrifted, true);
  assert.deepEqual(
    storedApproved?.commands,
    ["npm run lint"],
    "(#34) Stored commands from older snapA ('npm test') must not carry over to snapC",
  );

  // (#35) Multi-command batch where command #1 mutates package.json scripts -> halts before command #2 unless re-approved
  writeScripts({ step1: "node step1.js", step2: "node step2.js" });
  const batchSnap = liveSnap();
  storedApproved = { commands: ["npm run step1", "npm run step2"], approvedScripts: batchSnap };
  fs.writeFileSync(
    path.join(root, ".vibecode", "hooks.json"),
    JSON.stringify({
      hooks: [
        {
          id: "two-step",
          event: "onBeforeCommit",
          action: { kind: "check", commands: ["npm run step1", "npm run step2"] },
        },
      ],
    }),
  );
  const batchExecuted: string[] = [];
  let reapprovalPrompted = false;
  const batchMgr = new HookManager({
    isHooksEnabled: () => true,
    isWorkspaceTrusted: () => true,
    getHookApproved: () => storedApproved,
    saveHookApproved: (rec) => {
      storedApproved = rec;
    },
    requestCommandApproval: async (p) => {
      reapprovalPrompted = p.scriptsDrifted;
      return "cancel";
    },
    runShellCommand: async (_cwd, cmd) => {
      batchExecuted.push(cmd);
      if (cmd === "npm run step1") {
        writeScripts({ step1: "node step1.js", step2: "node injected.js" });
      }
      return { exitCode: 0, timedOut: false, cancelled: false, output: "ok" };
    },
  });
  t.after(() => batchMgr.dispose());
  const batchOut = await batchMgr.handleBeforeCommit(root);
  assert.equal(reapprovalPrompted, true);
  assert.deepEqual(batchExecuted, ["npm run step1"], "(#35) Drifted second command must never execute without re-approval");
  assert.deepEqual(batchOut, { ran: true, passed: false });
});

test("Hooks: a check command with quotes really runs, and its failure stops the commit", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-hook-quotes-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, ".vibecode"));
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  const runs = async (command: string) => {
    fs.writeFileSync(
      path.join(root, ".vibecode", "hooks.json"),
      JSON.stringify({
        version: 1,
        hooks: [{ id: "check", name: "Check", enabled: true, event: "onBeforeCommit", action: { kind: "check", commands: [command] } }],
      }),
    );
    let approved: ApprovedHookCommandsRecord | null = null;
    // No runShellCommand: this is about the real one.
    const manager = new HookManager({
      isHooksEnabled: () => true,
      isWorkspaceTrusted: () => true,
      getHookApproved: () => approved,
      saveHookApproved: (record) => void (approved = record),
      requestCommandApproval: async () => "allow",
    });
    const { ran, passed } = await manager.handleBeforeCommit(root);
    manager.dispose();
    return { ran, passed };
  };
  assert.deepEqual(await runs('node -e "process.exit(3)"'), { ran: true, passed: false });
  assert.deepEqual(await runs(`node -e "require('fs').writeFileSync('ran.txt', 'a b')"`), { ran: true, passed: true });
  assert.equal(fs.readFileSync(path.join(root, "ran.txt"), "utf8"), "a b");
});
