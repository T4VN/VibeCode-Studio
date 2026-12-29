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
  parseWorkflowFrontmatter,
  selectMcpServersForTurn,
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
