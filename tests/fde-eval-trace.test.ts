import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildStarterFiles, listStarters, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { RunTraceCollector, RunTraceStore } from "../packages/vscode-extension/src/agents/run-trace.ts";
import { alwaysAsks } from "../packages/vscode-extension/src/agents/workspace-copy.ts";
import {
  EvalHistoryStore,
  computeP95,
  createSampleEvalSuiteJson,
  discoverEvalSuites,
  evaluateAssertion,
  exportToPromptfooYaml,
  parseEvalSuiteContent,
  parseLlmJudgeResponse,
  runEvalSuite,
  scanEvalSuiteHygiene,
  type EvalMemento,
} from "../packages/vscode-extension/src/evals/eval-runner.ts";
import { extractCrons, generateHandoverRunbook } from "../packages/vscode-extension/src/fde/handover.ts";

function makeMemento(): EvalMemento {
  const map = new Map<string, unknown>();
  return {
    get: <T>(key: string) => map.get(key) as T | undefined,
    update: async (key: string, value: unknown) => {
      if (value === undefined) map.delete(key);
      else map.set(key, value);
    },
  };
}

test("Eval parser: parses JSON, Promptfoo YAML block & flow mappings, and roundtrips exportToPromptfooYaml", async () => {
  const yaml = `
description: "Customer FAQ Eval"
prompts:
  - "Answer {{question}}"
tests:
  - id: "refund-case"
    description: "Refund policy"
    vars:
      question: "Refund?"
    assert:
      - type: icontains
        value: "7 days"
      - { type: "max-length", threshold: 200 }
  - id: "hours-case"
    description: "Shorthand expected"
    vars:
      question: "Hours?"
    expected: "9 AM"
`;
  const suite = parseEvalSuiteContent(yaml, "promptfooconfig.yaml");
  assert.equal(suite.name, "Customer FAQ Eval");
  assert.deepEqual(suite.prompts, ["Answer {{question}}"]);
  assert.equal(suite.tests.length, 2);
  assert.deepEqual(suite.tests[0].assert, [
    { type: "icontains", value: "7 days" },
    { type: "max-length", threshold: 200 },
  ]);
  assert.deepEqual(suite.tests[1].assert, [{ type: "contains", value: "9 AM" }]);

  const exported = exportToPromptfooYaml(suite);
  const reparsed = parseEvalSuiteContent(exported, "promptfooconfig.yaml");
  assert.equal(reparsed.tests.length, 2);
  assert.equal(reparsed.tests[0].vars.question, "Refund?");
  assert.deepEqual(reparsed.tests[0].assert, suite.tests[0].assert);
  assert.deepEqual(reparsed.tests[1].assert, suite.tests[1].assert);

  // An incorrect answer must score 0% both before and after YAML export/reload (CR [22]).
  const wrongBefore = await runEvalSuite(suite, {
    runTarget: async () => ({ output: "Wrong answer", latencyMs: 10, costUsd: 0.001 }),
  });
  const wrongAfter = await runEvalSuite(reparsed, {
    runTarget: async () => ({ output: "Wrong answer", latencyMs: 10, costUsd: 0.001 }),
  });
  assert.equal(wrongBefore.passRate, 0);
  assert.equal(wrongAfter.passRate, 0);

  // Reject unsupported assertion types and empty test suites loudly (CR [23] & [16]).
  assert.throws(
    () =>
      parseEvalSuiteContent(
        JSON.stringify({ prompts: ["{{input}}"], tests: [{ id: "bad", vars: { input: "hi" }, assert: [{ type: "made-up-check" }] }] }),
        "bad.eval.json",
      ),
    /made-up-check/,
  );
  assert.throws(
    () => parseEvalSuiteContent(JSON.stringify({ prompts: ["{{input}}"], tests: [] }), "empty.eval.json"),
    /tests/,
  );

  const sampleVi = parseEvalSuiteContent(createSampleEvalSuiteJson("vi"), ".vibecode/evals/sample.eval.json");
  assert.equal(sampleVi.tests.length, 1);
  assert.equal(sampleVi.tests[0].assert[0].type, "is-json");
});

test("Eval deterministic scorers, strict JSON schema, bounded Worker ReDoS guard, unavailable cost & LLM-as-a-Judge", async () => {
  const baseCtx = { output: '{"answer":"7 days","count":2}', latencyMs: 120, costUsd: 0.002 };

  assert.equal((await evaluateAssertion({ type: "contains", value: "7 days" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "not-contains", value: "error" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "icontains", value: "DAYS" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "not-icontains", value: "FORBIDDEN" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "equals", value: '{"answer":"7 days","count":2}' }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "regex", value: "\\d+ days" }, baseCtx)).pass, true);

  // Bounded worker regex terminates catastrophic backtracking ^(a|aa)+$ within ~250ms (CR [25]).
  const redosStart = Date.now();
  const redosRes = await evaluateAssertion(
    { type: "regex", value: "^(a|aa)+$" },
    { ...baseCtx, output: `${"a".repeat(45)}!` },
  );
  assert.equal(redosRes.pass, false);
  assert.equal(redosRes.reason, "Regex timed out");
  assert.ok(Date.now() - redosStart < 2_000, "Worker regex timeout must return promptly");

  assert.equal((await evaluateAssertion({ type: "is-json" }, baseCtx)).pass, true);
  assert.equal(
    (
      await evaluateAssertion(
        {
          type: "json-schema",
          value: {
            type: "object",
            required: ["answer", "count"],
            additionalProperties: false,
            properties: { answer: { type: "string", minLength: 2 }, count: { type: "integer", minimum: 1 } },
          },
        },
        baseCtx,
      )
    ).pass,
    true,
  );
  // Strict additionalProperties: false & unsupported keyword rejection (CR [24]).
  const extraPropRes = await evaluateAssertion(
    {
      type: "json-schema",
      value: {
        type: "object",
        properties: { answer: { type: "string" } },
        additionalProperties: false,
      },
    },
    { ...baseCtx, output: '{"unexpected":true}' },
  );
  assert.equal(extraPropRes.pass, false);
  assert.match(extraPropRes.reason, /additionalProperties/);

  const unsupportedKwRes = await evaluateAssertion(
    {
      type: "is-json",
      value: {
        type: "object",
        properties: { answer: { type: "string", pattern: "^7" } },
      },
    },
    baseCtx,
  );
  assert.equal(unsupportedKwRes.pass, false);
  assert.equal(unsupportedKwRes.reason, "Unsupported JSON schema keyword: pattern");

  assert.equal((await evaluateAssertion({ type: "min-length", threshold: 5 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "max-length", threshold: 100 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "latency", threshold: 200 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "cost", threshold: 0.01 }, baseCtx)).pass, true);
  // Unknown / unavailable provider cost must NOT pass cost assertions as $0 (CR [27]).
  const unknownCost = await evaluateAssertion(
    { type: "cost", threshold: 0.01 },
    { output: "ok", latencyMs: 10, costUsd: null },
  );
  assert.equal(unknownCost.pass, false);
  assert.equal(unknownCost.reason, "Cost unavailable for this provider");

  const noJudge = await evaluateAssertion({ type: "llm-rubric", value: "Polite tone" }, baseCtx);
  assert.equal(noJudge.pass, false);

  const withJudge = await evaluateAssertion(
    { type: "llm-rubric", value: "Polite tone" },
    {
      ...baseCtx,
      judgeFn: async () => ({ pass: true, score: 1, reason: "Polite" }),
    },
  );
  assert.equal(withJudge.pass, true);
});

test("Eval runner: regression tracking, P95 latency, discovery & secret/PII hygiene", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-eval-test-"));
  try {
    fs.mkdirSync(path.join(dir, ".vibecode", "evals"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".vibecode", "evals", "faq.eval.json"), createSampleEvalSuiteJson("en"));
    fs.writeFileSync(path.join(dir, "promptfooconfig.yaml"), "prompts:\n  - 'Hi {{name}}'\ntests: []\n");

    const discovered = discoverEvalSuites(dir);
    assert.deepEqual(discovered, [".vibecode/evals/faq.eval.json", "promptfooconfig.yaml"]);

    const cleanWarnings = scanEvalSuiteHygiene("faq.eval.json", '{"email":"user@example.com"}');
    assert.equal(cleanWarnings.length, 0);

    const dirtyWarnings = scanEvalSuiteHygiene(
      "faq.eval.json",
      '{"email":"khachhang@congty.vn","phone":"0901234567","key":"sk-ant-abcdefghijklmnopqrstuv"}',
    );
    assert.ok(dirtyWarnings.length >= 2);

    const suite = parseEvalSuiteContent(createSampleEvalSuiteJson("en"), ".vibecode/evals/faq.eval.json");
    const history = new EvalHistoryStore(makeMemento());

    const run1 = await runEvalSuite(suite, {
      runTarget: async () => ({ output: '{"answer":"7 days","escalate":false}', latencyMs: 100, costUsd: 0.001 }),
    });
    assert.equal(run1.passRate, 100);
    assert.deepEqual(run1.regressions, []);
    await history.save(run1);

    const run2 = await runEvalSuite(suite, {
      previousReport: history.getLatest(suite.filePath),
      runTarget: async () => ({ output: "No refunds", latencyMs: 250, costUsd: 0.002 }),
    });
    assert.equal(run2.passRate, 0);
    assert.deepEqual(run2.regressions, ["refund-window"]);
    assert.equal(run2.p95LatencyMs, 250);
    assert.equal(computeP95([10, 20, 30, 40, 100]), 100);
    // Multi-prompt evaluation runs ALL configured prompts with stable #pN IDs (CR [26]).
    const multiPromptSuite = parseEvalSuiteContent(
      JSON.stringify({
        name: "Multi Prompt",
        prompts: ["FIRST: {{input}}", "SECOND: {{input}}"],
        tests: [{ id: "greet", vars: { input: "world" }, assert: [{ type: "contains", value: "OK" }] }],
      }),
      "multi.eval.json",
    );
    const seenPrompts: string[] = [];
    const multiRun1 = await runEvalSuite(multiPromptSuite, {
      runTarget: async (p) => {
        seenPrompts.push(p);
        return { output: "OK", latencyMs: 5, costUsd: null };
      },
    });
    assert.deepEqual(seenPrompts, ["FIRST: world", "SECOND: world"]);
    assert.deepEqual(
      multiRun1.results.map((r) => r.id),
      ["greet#p1", "greet#p2"],
    );
    const multiRun2 = await runEvalSuite(multiPromptSuite, {
      previousReport: multiRun1,
      runTarget: async (p) => ({ output: p.startsWith("SECOND") ? "FAIL" : "OK", latencyMs: 5 }),
    });
    assert.equal(multiRun2.passed, 1);
    assert.deepEqual(multiRun2.regressions, ["greet#p2"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("RunTraceCollector & RunTraceStore: scrubs secrets and caps ring buffer at 25 traces", async () => {
  const store = new RunTraceStore(makeMemento());
  for (let i = 0; i < 30; i++) {
    const collector = new RunTraceCollector("team", `Run ${i} Bearer supersecret12345`);
    collector.addSpan({
      role: "coder",
      tool: "run_check_command",
      target: "AIzaSyABCDEFGHIJKLMNOPQRSTUVWX",
      durationMs: 45,
      status: "ok",
    });
    collector.addUsage(100, 50, 0.003);
    await store.save(collector.finish("ok"));
  }
  const list = store.list();
  assert.equal(list.length, 25);
  assert.doesNotMatch(list[0].title, /supersecret12345/);
  assert.doesNotMatch(list[0].spans[0].target ?? "", /AIzaSyABCDEFGHIJKLMNOPQRSTUVWX/);
  assert.equal(list[0].totalInputTokens, 100);
  assert.equal(list[0].totalCostUsd, 0.003);
});

test("PostApplyCheck: runs optional evalSuites and populates evalSummary", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-posteval-test-"));
  const mockKey = "__vibecodeEvalPostApplyVscode";
  (globalThis as Record<string, unknown>)[mockKey] = {
    workspace: { isTrusted: true, getConfiguration: () => ({ get: () => undefined }) },
    window: { showWarningMessage: async () => undefined, showQuickPick: async () => undefined },
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,const m = globalThis.${mockKey}; export default m; export const workspace = m.workspace; export const window = m.window;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { runPostApplyCheck } = await import(
      `../packages/vscode-extension/src/post-apply-check.ts?eval=${Date.now()}`
    );
    const report = await runPostApplyCheck({
      root: dir,
      config: {
        commands: [],
        site: null,
        approvedScripts: "{}",
        evalSuites: [".vibecode/evals/faq.eval.json"],
      },
      signal: new AbortController().signal,
      runEvalSuite: async () => ({
        passed: 2,
        total: 2,
        regressions: 0,
        p95LatencyMs: 85,
        costUsd: 0.004,
      }),
    });
    assert.equal(report.state, "done");
    assert.equal(report.evalSummary?.suites, 1);
    assert.equal(report.evalSummary?.passed, 2);
    assert.equal(report.evalSummary?.total, 2);
    assert.equal(report.checks[0].command, "AI Eval: .vibecode/evals/faq.eval.json");
    assert.equal(report.checks[0].result, "passed");
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("FDE Starter Packs (VI/EN), Handover Runbook, FDE Workbench HTML & Welcome Option 3", async () => {
  const fdeStarters = listStarters().filter((s) => s.category === "fde");
  assert.equal(fdeStarters.length, 3);
  for (const s of fdeStarters) {
    for (const lang of ["vi", "en"] as const) {
      const files = buildStarterFiles(s.id, "FDE Demo", lang);
      assert.ok(files.length >= 4);
      assert.deepEqual(scanFilesForLeakedSecrets(files), []);
    }
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-handover-test-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fde-demo", scripts: { test: "node --test" } }));
    fs.writeFileSync(path.join(dir, ".env"), "SUPER_SECRET_KEY=sk-ant-1234567890abcdefghij\n");
    fs.writeFileSync(path.join(dir, ".env.example"), "N8N_WEBHOOK_URL=\nOPENAI_API_KEY=\n");
    fs.mkdirSync(path.join(dir, ".vibecode", "specs"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".vibecode", "specs", "requirements.md"), "# Req\n");
    fs.mkdirSync(path.join(dir, "workflows"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "workflows", "flow.n8n.json"),
      JSON.stringify({ name: "Intake", nodes: [{ id: "1" }, { id: "2" }] }),
    );
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "index.ts"), "console.log(process.env.CUSTOM_API_ENDPOINT);\n");

    const runbook = generateHandoverRunbook(dir, "en");
    assert.equal(runbook.relPath, "docs/HANDOVER.md");
    assert.deepEqual(runbook.warnings, []);

    assert.equal(alwaysAsks(".vibecode/evals/rag.eval.json"), true);
    assert.equal(alwaysAsks(".vibecode/EVALS/sub/a.yaml"), true);
    assert.equal(alwaysAsks("promptfooconfig.yaml"), true);
    assert.equal(alwaysAsks("nested/promptfooconfig.json"), true);
    assert.equal(alwaysAsks("src/promptfooconfig.ts"), false);
    assert.match(runbook.content, /N8N_WEBHOOK_URL/);
    assert.match(runbook.content, /OPENAI_API_KEY/);
    assert.match(runbook.content, /CUSTOM_API_ENDPOINT/);
    assert.match(runbook.content, /workflows\/flow\.n8n\.json/);
    assert.doesNotMatch(runbook.content, /sk-ant-1234567890/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const mockKey = "__vibecodeFdeUiTestVscode";
  (globalThis as Record<string, unknown>)[mockKey] = {
    Uri: { joinPath: (b: { path: string }, ...p: string[]) => ({ path: `${b.path}/${p.join("/")}` }) },
    ViewColumn: { One: 1 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    env: { appName: "Vibecode Studio", language: "en" },
    workspace: { getConfiguration: () => ({ get: () => "auto" }) },
    window: { tabGroups: { all: [] } },
    commands: { executeCommand: async () => undefined },
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,const m = globalThis.${mockKey}; export default m; export const Uri = m.Uri; export const ViewColumn = m.ViewColumn; export const ConfigurationTarget = m.ConfigurationTarget; export const env = m.env; export const workspace = m.workspace; export const window = m.window; export const commands = m.commands;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { buildOnboardingPanelHtml } = await import(
      `../packages/vscode-extension/src/onboarding.ts?fde-test=${Date.now()}`
    );
    const welcomeEn = buildOnboardingPanelHtml("fde", "en");
    assert.match(welcomeEn, /data-track="fde"/);
    assert.match(welcomeEn, /Assistant for FDEs/);
    assert.match(welcomeEn, /Open FDE Workbench/);
    assert.doesNotMatch(welcomeEn, /#0078d4|#2f81f7/i);

    const { buildFdeWorkbenchHtml } = await import(
      `../packages/vscode-extension/src/fde/fde-workbench.ts?fde-test=${Date.now()}`
    );
    const wbEn = buildFdeWorkbenchHtml(
      {
        nativeTools: true,
        allowWebFetch: false,
        mcpServers: [],
        mcpHasToken: {},
        evalSuites: [],
        evalReports: {},
        traces: [],
        hasWorkspace: true,
      },
      "en",
    );
    assert.match(wbEn, /FDE Workbench/);
    assert.doesNotMatch(wbEn, /#0078d4|#2f81f7/i);
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
  }
});

test("Phase B: runEvalSuiteFromWorkspace judgeFn + traceStore + path safety, PostApply evalSummary persistence, and <=1 primary button per card", async () => {
  // 1. parseLlmJudgeResponse handles fenced JSON and score clamping.
  const parsedJudge = parseLlmJudgeResponse('```json\n{"pass": true, "score": 1.4, "reason": "Clear and accurate"}\n```');
  assert.deepEqual(parsedJudge, { pass: true, score: 1, reason: "Clear and accurate" });

  // 2. RunTraceStore.onDidChange notifies live subscribers and list() ignores corrupt items.
  const memento = makeMemento();
  await memento.update("vibecode.runTraces.v1", [{ corrupt: true }]);
  const traceStore = new RunTraceStore(memento);
  assert.deepEqual(traceStore.list(), []);
  let changeCount = 0;
  const sub = traceStore.onDidChange(() => {
    changeCount++;
  });

  const mockKey = "__vibecodePhaseBFdeVscode";
  (globalThis as Record<string, unknown>)[mockKey] = {
    Uri: {
      file: (p: string) => ({ fsPath: p, path: p.replaceAll("\\", "/") }),
      joinPath: (b: { path: string }, ...p: string[]) => ({ path: `${b.path}/${p.join("/")}` }),
    },
    ViewColumn: { One: 1 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    env: { appName: "Vibecode Studio", language: "en" },
    workspace: { isTrusted: true, getConfiguration: () => ({ get: () => "" }) },
    window: { showWarningMessage: async () => undefined, tabGroups: { all: [] } },
    commands: { executeCommand: async () => undefined },
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,const m = globalThis.${mockKey}; export default m; export const Uri = m.Uri; export const ViewColumn = m.ViewColumn; export const ConfigurationTarget = m.ConfigurationTarget; export const env = m.env; export const workspace = m.workspace; export const window = m.window; export const commands = m.commands;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-phaseb-eval-"));
  try {
    const { buildFdeWorkbenchHtml, runEvalSuiteFromWorkspace } = await import(
      `../packages/vscode-extension/src/fde/fde-workbench.ts?phaseb=${Date.now()}`
    );
    const {
      POST_APPLY_STORAGE_KEY,
      parsePostApplyReport,
      readPostApplyConfig,
      runPostApplyCheck,
      savePostApplyConfig,
      serializePostApplyReport,
      shouldSkipRedundantTeamChecks,
    } = await import(`../packages/vscode-extension/src/post-apply-check.ts?phaseb=${Date.now()}`);

    // 3. runEvalSuiteFromWorkspace forwards judgeFn (llm-rubric), records "eval" RunTraceRecord, and blocks unsafe paths.
    fs.mkdirSync(path.join(dir, ".vibecode", "evals"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".vibecode", "evals", "rubric.eval.json"),
      JSON.stringify({
        name: "Rubric Suite",
        prompts: ["Explain {{topic}}"],
        tests: [
          {
            id: "case-rubric",
            vars: { topic: "PKCE" },
            assert: [{ type: "llm-rubric", value: "Mentions code_verifier and S256" }],
          },
        ],
      }),
    );
    fs.writeFileSync(path.join(dir, ".env"), "SECRET=1\n");

    const history = new EvalHistoryStore(memento);
    await assert.rejects(() =>
      runEvalSuiteFromWorkspace(dir, "../outside.eval.json", history, async () => ({ output: "x" })),
    );
    await assert.rejects(() =>
      runEvalSuiteFromWorkspace(dir, ".env", history, async () => ({ output: "x" })),
    );

    const rep = await runEvalSuiteFromWorkspace(
      dir,
      ".vibecode/evals/rubric.eval.json",
      history,
      async () => ({ output: "PKCE uses code_verifier hashed with S256.", latencyMs: 42, costUsd: 0.0025 }),
      undefined,
      {
        judgeFn: async (rubric, output) => ({
          pass: output.includes("S256") && rubric.includes("S256"),
          score: 0.95,
          reason: "Covers both",
        }),
        traceStore,
        inputTokens: () => 120,
        outputTokens: () => 45,
      },
    );
    assert.equal(rep.passed, 1);
    assert.equal(rep.totalCostUsd, 0.0025);
    assert.equal(changeCount, 1);
    const traces = traceStore.list();
    assert.equal(traces.length, 1);
    assert.equal(traces[0].mode, "eval");
    assert.equal(traces[0].totalInputTokens, 120);
    assert.equal(traces[0].totalCostUsd, 0.0025);
    assert.equal(traces[0].spans[0].target, "case-rubric");

    sub.dispose();
    await traceStore.clear();
    assert.equal(changeCount, 1);

    // 4. PostApplyCheck: shouldSkipRedundantTeamChecks keeps evalSuites; serialize/parse preserves evalSummary; throwing eval fails gracefully.
    const skipRes = shouldSkipRedundantTeamChecks(
      {
        commands: ["npm test"],
        site: null,
        approvedScripts: "{}",
        evalSuites: [".vibecode/evals/rubric.eval.json"],
      },
      { passedCommands: ["npm test"], uiChecked: false, approvedScripts: "{}", site: null },
      true,
      { currentScripts: "{}", currentSite: null },
    );
    assert.deepEqual(skipRes.commands, []);
    assert.equal(skipRes.skipAll, false);

    const failedEvalReport = await runPostApplyCheck({
      root: dir,
      config: {
        commands: [],
        site: null,
        approvedScripts: "{}",
        evalSuites: [".vibecode/evals/rubric.eval.json"],
      },
      signal: new AbortController().signal,
      runEvalSuite: async () => {
        throw new Error("Simulated network timeout");
      },
    });
    assert.equal(failedEvalReport.state, "done");
    assert.equal(failedEvalReport.checks[0].result, "failed");
    assert.match(failedEvalReport.evalError ?? "", /Simulated network timeout/);

    // Empty eval result (0/0) is never marked passed (CR [16]), and aborted eval maps to "stopped" (CR [35]).
    const zeroTotalReport = await runPostApplyCheck({
      root: dir,
      config: { commands: [], site: null, approvedScripts: "{}", evalSuites: [".vibecode/evals/rubric.eval.json"] },
      signal: new AbortController().signal,
      runEvalSuite: async () => ({ passed: 0, total: 0, regressions: 0, p95LatencyMs: 0, costUsd: 0 }),
    });
    assert.equal(zeroTotalReport.checks[0].result, "failed");

    const cancelCtrl = new AbortController();
    const stoppedEvalReport = await runPostApplyCheck({
      root: dir,
      config: { commands: [], site: null, approvedScripts: "{}", evalSuites: [".vibecode/evals/rubric.eval.json"] },
      signal: cancelCtrl.signal,
      runEvalSuite: async () => {
        cancelCtrl.abort();
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
    });
    assert.equal(stoppedEvalReport.state, "done");
    assert.equal(stoppedEvalReport.checks[0].result, "stopped");

    // ARCH #4 (Round-3): POST_APPLY_STORAGE_KEY is the sole source of truth; clearing & recreating a commands-only record never revives retired evalSuites.
    const cfgMemento = makeMemento();
    await cfgMemento.update("vibecode.postApplyEvalSuites.v1", {
      fingerprint: JSON.stringify({ commands: ["npm test"], site: null }),
      evalSuites: [".vibecode/evals/retired.eval.json"],
    });
    await savePostApplyConfig(cfgMemento, {
      commands: ["npm test"],
      site: null,
      approvedScripts: "{}",
      evalSuites: [".vibecode/evals/rubric.eval.json"],
    });
    assert.equal(cfgMemento.get("vibecode.postApplyEvalSuites.v1"), undefined);
    assert.deepEqual(readPostApplyConfig(cfgMemento)?.evalSuites, [".vibecode/evals/rubric.eval.json"]);
    await cfgMemento.update(POST_APPLY_STORAGE_KEY, {
      commands: ["npm test"],
      site: null,
      approvedScripts: "{}",
    });
    assert.equal(readPostApplyConfig(cfgMemento)?.evalSuites, undefined);

    // ARCH #6 (Round-3): mid-run deselection via isEvalSuiteEnabled marks deselected suite "stopped" without invoking runEvalSuite.
    const ranMidRunSuites: string[] = [];
    const midRunReport = await runPostApplyCheck({
      root: dir,
      config: {
        commands: [],
        site: null,
        approvedScripts: "{}",
        evalSuites: [".vibecode/evals/deselected.eval.json", ".vibecode/evals/kept.eval.json"],
      },
      signal: new AbortController().signal,
      isEvalSuiteEnabled: (rel) => rel === ".vibecode/evals/kept.eval.json",
      runEvalSuite: async (rel) => {
        ranMidRunSuites.push(rel);
        return { passed: 2, total: 2, regressions: 0, p95LatencyMs: 50, costUsd: 0.001 };
      },
    });
    assert.deepEqual(ranMidRunSuites, [".vibecode/evals/kept.eval.json"]);
    assert.deepEqual(midRunReport.checks, [
      { command: "AI Eval: .vibecode/evals/deselected.eval.json", result: "stopped" },
      { command: "AI Eval: .vibecode/evals/kept.eval.json", result: "passed" },
    ]);
    assert.equal(midRunReport.evalSummary?.suites, 1);

    // CR [32] & Arch #4: hygiene gate blocks unattended dirty evals and prompts before sending in interactive runs.
    fs.writeFileSync(
      path.join(dir, ".vibecode", "evals", "dirty.eval.json"),
      JSON.stringify({
        name: "Dirty Suite",
        prompts: ["Echo {{input}}"],
        tests: [{ id: "t1", vars: { input: "contact khachhang@congty.vn" }, assert: [{ type: "contains", value: "ok" }] }],
      }),
    );
    let dirtyTargetCalls = 0;
    await assert.rejects(() =>
      runEvalSuiteFromWorkspace(
        dir,
        ".vibecode/evals/dirty.eval.json",
        history,
        async () => {
          dirtyTargetCalls++;
          return { output: "ok" };
        },
        undefined,
        { unattended: true },
      ),
    );
    assert.equal(dirtyTargetCalls, 0, "Unattended run must block dirty eval suite before any provider call");

    await assert.rejects(() =>
      runEvalSuiteFromWorkspace(
        dir,
        ".vibecode/evals/dirty.eval.json",
        history,
        async () => {
          dirtyTargetCalls++;
          return { output: "ok" };
        },
        undefined,
        { confirmHygieneWarnings: async () => false },
      ),
    );
    assert.equal(dirtyTargetCalls, 0, "Declined interactive hygiene warning must block before any provider call");

    const approvedDirty = await runEvalSuiteFromWorkspace(
      dir,
      ".vibecode/evals/dirty.eval.json",
      history,
      async () => {
        dirtyTargetCalls++;
        return { output: "ok" };
      },
      undefined,
      { confirmHygieneWarnings: async () => true },
    );
    assert.equal(dirtyTargetCalls, 1);
    assert.ok(approvedDirty.warnings.length >= 1);

    // CR [30] & [32]: FDE Workbench safely drops malformed MCP entries with a warning and renders eval warnings + MEETING badge.
    const malformedWbHtml = buildFdeWorkbenchHtml(
      {
        nativeTools: true,
        allowWebFetch: false,
        mcpServers: [{ id: "manual" } as unknown as { id: string; name: string; url: string; enabled: boolean; access: "ask" }],
        mcpHasToken: {},
        evalSuites: [".vibecode/evals/dirty.eval.json"],
        evalReports: { ".vibecode/evals/dirty.eval.json": approvedDirty },
        traces: [
          {
            id: "tr-m1",
            mode: "meeting",
            title: "Spec Meeting",
            startedAt: 1,
            durationMs: 50,
            status: "ok",
            totalInputTokens: 10,
            totalOutputTokens: 5,
            totalCostUsd: 0,
            spans: [],
          },
        ],
        hasWorkspace: true,
      },
      "en",
    );
    assert.match(malformedWbHtml, /Skipped 1 invalid MCP entry/);
    assert.match(malformedWbHtml, /MEETING/);
    assert.match(malformedWbHtml, /dirty\.eval\.json/);

    // CR [18], [19], [20]: FDE starters ground RAG context and check n8n upstream webhook status.
    const ragFiles = buildStarterFiles("fde-rag-chatbot", "RAG", "en");
    const ragEvalFile = ragFiles.find((f) => f.path.endsWith(".eval.json"));
    assert.ok(ragEvalFile);
    const ragSuite = parseEvalSuiteContent(ragEvalFile.content, ragEvalFile.path);
    assert.match(ragSuite.prompts[0], /\{\{context\}\}/);
    assert.match(ragSuite.tests[0].vars.context, /7 days/);

    const hybridFiles = buildStarterFiles("fde-automation-hybrid", "Hybrid", "en");
    const hybridJs = hybridFiles.find((f) => f.path === "app.js");
    const hybridWorker = hybridFiles.find((f) => f.path === "worker/intake.ts");
    const hybridEntry = hybridFiles.find((f) => f.path === "src/index.ts");
    const hybridCfCfg = hybridFiles.find((f) => f.path === "cloudflare.config.ts");
    const hybridPkg = hybridFiles.find((f) => f.path === "package.json");
    assert.ok(hybridJs && hybridWorker && hybridEntry && hybridCfCfg && hybridPkg);
    assert.match(hybridJs.content, /\/api\/intake/);
    assert.match(hybridWorker.content, /!upstream\.ok/);
    assert.match(hybridWorker.content, /status:\s*502/);
    assert.match(hybridEntry.content, /\/api\/intake/);

    // CR [24]: materialize fde-automation-hybrid, verify findSite detects runnable dev command, and execute src/index.ts /api/intake + ASSETS fallback.
    const { findSite } = await import("../packages/vscode-extension/src/agents/site-server.ts");
    const { pathToFileURL } = await import("node:url");
    const hybridDir = path.join(dir, "hybrid-starter");
    for (const f of hybridFiles) {
      const dest = path.join(hybridDir, f.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, f.content, "utf8");
    }
    assert.deepEqual(findSite(hybridDir), { kind: "dev", command: "npm run dev" });
    const entryMod = (await import(pathToFileURL(path.join(hybridDir, "src/index.ts")).href)) as {
      default: { fetch(req: Request, env: Record<string, unknown>): Promise<Response> };
    };
    const postIntakeRes = await entryMod.default.fetch(
      new Request("http://local.test/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer: "Alice", note: "Need quote" }),
      }),
      {},
    );
    assert.equal(postIntakeRes.status, 200);
    assert.equal(((await postIntakeRes.json()) as { ok: boolean }).ok, true);
    const getIntakeRes = await entryMod.default.fetch(new Request("http://local.test/api/intake"), {});
    assert.equal(getIntakeRes.status, 405);
    const assetRes = await entryMod.default.fetch(new Request("http://local.test/"), {
      ASSETS: { fetch: async () => new Response("<html>starter</html>", { status: 200 }) },
    });
    assert.equal(assetRes.status, 200);
    assert.equal(await assetRes.text(), "<html>starter</html>");

    // CR [17]: json-schema const: [] and enum: [[]] must reject "{}" while accepting "[]".
    const arraySchemaSuite = parseEvalSuiteContent(
      JSON.stringify({
        name: "Array vs Object Schema",
        prompts: ["{{input}}"],
        tests: [
          { id: "const-empty-arr", vars: { input: "1" }, assert: [{ type: "json-schema", value: { const: [] } }] },
          { id: "enum-empty-arr", vars: { input: "2" }, assert: [{ type: "json-schema", value: { enum: [[]] } }] },
        ],
      }),
      "arr-schema.eval.json",
    );
    const badObjReport = await runEvalSuite(arraySchemaSuite, { runTarget: async () => ({ output: "{}" }) });
    assert.equal(badObjReport.passed, 0);
    const goodArrReport = await runEvalSuite(arraySchemaSuite, { runTarget: async () => ({ output: "[]" }) });
    assert.equal(goodArrReport.passed, 2);

    // CR [18]: exportToPromptfooYaml round-trips empty vars: {} and assert: [].
    const emptyAssertYaml = exportToPromptfooYaml({
      name: "Empty Assert Suite",
      filePath: "empty-assert.eval.json",
      prompts: ["Say hi"],
      tests: [{ id: "no-assert", vars: {}, assert: [] }],
    });
    assert.match(emptyAssertYaml, /assert:\s*\[\]/);
    const reparsedEmptyAssert = parseEvalSuiteContent(emptyAssertYaml, "promptfooconfig.yaml");
    assert.deepEqual(reparsedEmptyAssert.tests[0].vars, {});
    assert.deepEqual(reparsedEmptyAssert.tests[0].assert, []);

    // Inline [1] (Round-3): fde-rag-chatbot routes questions by topic (not digit "7") in both EN and VI.
    const vm = await import("node:vm");
    const askRagApp = (lang: "en" | "vi", question: string): string => {
      const appCode = buildStarterFiles("fde-rag-chatbot", "RAG", lang).find((f) => f.path === "app.js")!.content;
      let clickHandler: (() => void) | null = null;
      const qInput = { value: question };
      const ansEl = { textContent: "" };
      vm.runInNewContext(appCode, {
        document: {
          getElementById: (id: string) => {
            if (id === "ask") return { addEventListener: (_ev: string, fn: () => void) => { clickHandler = fn; } };
            if (id === "q") return qInput;
            if (id === "ans") return ansEl;
            return null;
          },
        },
      });
      assert.ok(clickHandler);
      clickHandler!();
      return (JSON.parse(ansEl.textContent) as { answer: string }).answer;
    };
    assert.match(askRagApp("en", "Are you open until 17:30?"), /Support hours/);
    assert.match(askRagApp("en", "What is your policy on support hours?"), /Support hours/);
    assert.match(askRagApp("en", "How many days is the refund window?"), /7 days/);
    assert.match(askRagApp("en", "How long do exchanges take?"), /7 days/);
    assert.match(askRagApp("en", "When can items be returned?"), /7 days/);
    assert.match(askRagApp("en", "Can a purchase be exchanged or refunded?"), /7 days/);
    assert.match(askRagApp("vi", "Giờ hỗ trợ đến 17:30 phải không?"), /Giờ hỗ trợ/);
    assert.match(askRagApp("vi", "Giờ hỗ trợ có thay đổi vào cuối tuần không?"), /Giờ hỗ trợ/);
    assert.match(askRagApp("vi", "Chính sách hoàn tiền bao nhiêu ngày?"), /7 ngày/);
    assert.match(askRagApp("vi", "Tôi muốn đổi sản phẩm thì có bao nhiêu ngày?"), /7 ngày/);
    assert.match(askRagApp("vi", "Muốn đổi thì cần mang theo gì?"), /7 ngày/);

    const hugeReport = {
      state: "done" as const,
      checks: [
        ...Array.from({ length: 22 }, (_, i) => ({ command: `cmd-${i}-${"x".repeat(120)}`, result: "passed" as const })),
        { command: "AI Eval: .vibecode/evals/rag-starter.eval.json", result: "stopped" as const },
      ],
      failure: {
        id: "f1",
        command: "npm test",
        exitCode: 1,
        preview: "failed",
        output: "E".repeat(10_000),
      },
      evalSummary: { suites: 1, passed: 3, total: 4, regressions: 1, p95LatencyMs: 210, costUsd: 0.012 },
    };
    const serialized = serializePostApplyReport(hugeReport);
    assert.ok(serialized);
    assert.ok(
      serialized.checks.some((c) => c.result === "stopped" && c.command.includes("AI Eval:")),
      "Trailing non-passed checks must survive report truncation",
    );
    assert.deepEqual(serialized.evalSummary, hugeReport.evalSummary);
    const roundtripped = parsePostApplyReport(JSON.parse(JSON.stringify(serialized)));
    assert.deepEqual(roundtripped?.evalSummary, hugeReport.evalSummary);

    // 5. FDE Workbench HTML obeys <= 1 .wb-btn-primary per .wb-card (both 0 suites and N suites).
    for (const evalSuites of [[], ["a.eval.json", "b.eval.json", "c.eval.json"]]) {
      const html = buildFdeWorkbenchHtml(
        {
          nativeTools: true,
          allowWebFetch: false,
          mcpServers: [],
          mcpHasToken: {},
          evalSuites,
          evalReports: {},
          traces: [],
          hasWorkspace: true,
        },
        "en",
      );
      assert.match(html, /:focus-visible/);
      assert.match(html, /overflow-wrap:\s*anywhere/);
      assert.match(html, /\.wb-row-main\s*\{\s*min-width:\s*0;\s*flex:\s*1\s+1\s+220px;\s*\}/);
      const cards = html.split('<section class="wb-card">').slice(1);
      assert.equal(cards.length, 4);
      for (const card of cards) {
        const primaryMatches = card.match(/wb-btn-primary/g) ?? [];
        assert.ok(primaryMatches.length <= 1, `Expected <= 1 primary button per card, got ${primaryMatches.length}`);
      }
    }
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Handover Runbook v2: extractCrons across 4 providers, Multi-Spec progress rollup, Business Discovery & 0 secret leaks", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-handover-v2-"));
  const fakeKey = ["sk", "ant", "api03", "z9Y8x7W6v5U4t3S2r1Q0".repeat(4)].join("-");
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "omni-ops", scripts: { dev: "cf dev", test: "node --test" } }),
    );
    fs.writeFileSync(path.join(dir, ".env"), `ANTHROPIC_API_KEY=${fakeKey}\n`);
    fs.writeFileSync(path.join(dir, ".env.example"), "N8N_WEBHOOK_URL=\nANTHROPIC_API_KEY=\n");

    // 1. Crons across Cloudflare (root + workers/*), Vercel (vercel.cron.*.json), Netlify, and GitHub Actions
    fs.writeFileSync(
      path.join(dir, "cloudflare.config.ts"),
      'export default { name: "omni-main", triggers: { crons: ["0 * * * *"] } };\n',
    );
    fs.mkdirSync(path.join(dir, "workers", "cron-gold"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "workers", "cron-gold", "cloudflare.config.ts"),
      'export default { name: "cron-gold", triggers: { crons: ["*/15 * * * *"] } };\n',
    );
    fs.writeFileSync(
      path.join(dir, "vercel.cron.sync.json"),
      JSON.stringify({ crons: [{ path: "/api/cron/sync", schedule: "30 2 * * *" }] }),
    );
    fs.mkdirSync(path.join(dir, "netlify", "functions"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "cron-clean.ts"),
      'export const config = { schedule: "0 4 * * 0" };\nexport default async () => new Response("ok");\n',
    );
    fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".github", "workflows", "cron-ping.yml"),
      [
        'name: "Nightly Health Ping"',
        "on:",
        "  schedule:",
        '    - cron: "15 1 * * *"',
        "    - cron: '30 2 * * *' # daily quoted comment",
        "    - cron: 0 4 * * 0 # weekly unquoted",
      ].join("\r\n"),
    );

    const crons = extractCrons(dir);
    assert.deepEqual(
      crons.map((c) => [c.provider, c.file, c.schedule, c.target]),
      [
        ["cloudflare", "cloudflare.config.ts", "0 * * * *", "omni-main"],
        ["cloudflare", "workers/cron-gold/cloudflare.config.ts", "*/15 * * * *", "cron-gold"],
        ["vercel", "vercel.cron.sync.json", "30 2 * * *", "/api/cron/sync"],
        ["netlify", "netlify/functions/cron-clean.ts", "0 4 * * 0", "cron-clean"],
        ["github-actions", ".github/workflows/cron-ping.yml", "15 1 * * *", "Nightly Health Ping"],
        ["github-actions", ".github/workflows/cron-ping.yml", "30 2 * * *", "Nightly Health Ping"],
        ["github-actions", ".github/workflows/cron-ping.yml", "0 4 * * 0", "Nightly Health Ping"],
      ],
    );

    // 2. Legacy + Multi-Spec subfolders with discovery headings & task completion
    fs.mkdirSync(path.join(dir, ".vibecode", "specs", "checkout-v2"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".vibecode", "specs", "requirements.md"),
      "# Requirements\n\n## R1. Customer intake SLA under 30s\n",
    );
    fs.writeFileSync(
      path.join(dir, ".vibecode", "specs", "checkout-v2", "spec.json"),
      JSON.stringify({ kind: "feature", title: "Checkout v2" }),
    );
    fs.writeFileSync(
      path.join(dir, ".vibecode", "specs", "checkout-v2", "requirements.md"),
      "# Checkout v2\n\n## R2. Idempotent webhook retry\n",
    );
    fs.writeFileSync(
      path.join(dir, ".vibecode", "specs", "checkout-v2", "tasks.md"),
      "# Tasks\n\n- [x] Verify HMAC\n- [ ] Persist receipt\n",
    );

    const enRunbook = generateHandoverRunbook(dir, "en");
    assert.deepEqual(enRunbook.warnings, []);
    assert.match(enRunbook.content, /R1\. Customer intake SLA under 30s/);
    assert.match(enRunbook.content, /\[checkout-v2\] R2\. Idempotent webhook retry/);
    assert.match(enRunbook.content, /\*\*checkout-v2\*\* \[feature\] \(1\/2 tasks done\)/);
    assert.match(enRunbook.content, /\*\*cloudflare\*\* \(`workers\/cron-gold\/cloudflare\.config\.ts`\): `\*\/15 \* \* \* \*` → cron-gold/);
    assert.match(enRunbook.content, /\*\*vercel\*\* \(`vercel\.cron\.sync\.json`\): `30 2 \* \* \*` → \/api\/cron\/sync/);
    assert.match(enRunbook.content, /\*\*netlify\*\* \(`netlify\/functions\/cron-clean\.ts`\): `0 4 \* \* 0` → cron-clean/);
    assert.match(enRunbook.content, /\*\*github-actions\*\* \(`\.github\/workflows\/cron-ping\.yml`\): `15 1 \* \* \*` → Nightly Health Ping/);
    assert.ok(!enRunbook.content.includes(fakeKey));

    const viRunbook = generateHandoverRunbook(dir, "vi");
    assert.deepEqual(viRunbook.warnings, []);
    assert.match(viRunbook.content, /xong 1\/2 việc/);
    assert.match(viRunbook.content, /Lịch chạy tự động \(Cron Jobs\)/);
    assert.ok(!viRunbook.content.includes(fakeKey));

    // 3. (#59a & #59b) Generated buildCronWorkerFiles triggers.scheduled({ schedule: "..." }) is extracted,
    // while commented-out Cloudflare and Netlify schedules are excluded
    const { buildCronWorkerFiles } = await import("@vibecode/deployers");
    const genFiles = buildCronWorkerFiles({
      folder: "workers/gen-cron",
      name: "gen-cron",
      schedule: "5 3 * * *",
      code: "export default {};\n",
    });
    for (const gf of genFiles) {
      const dest = path.join(dir, gf.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, gf.content, "utf8");
    }
    fs.writeFileSync(
      path.join(dir, "cloudflare.config.ts"),
      [
        '// triggers: { crons: ["0 0 * * *"] }',
        '/* triggers: [triggers.scheduled({ schedule: "1 1 * * *" })] */',
        'export default { name: "omni-main", triggers: { crons: ["0 * * * *"] } };',
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "cron-commented.ts"),
      [
        '// export const config = { schedule: "17 1 * * *" };',
        '/* export default schedule("20 2 * * *", async () => new Response("no")); */',
        'export default async () => new Response("disabled");',
      ].join("\n"),
    );
    const updatedCrons = extractCrons(dir);
    assert.equal(
      updatedCrons.some((c) => c.target === "gen-cron" && c.schedule === "5 3 * * *"),
      true,
      "Generated triggers.scheduled({ schedule }) worker must appear in extractCrons",
    );
    assert.equal(
      updatedCrons.some((c) => ["0 0 * * *", "1 1 * * *", "17 1 * * *", "20 2 * * *"].includes(c.schedule)),
      false,
      "Commented-out Cloudflare and Netlify cron schedules must be excluded",
    );
    const genRunbook = generateHandoverRunbook(dir, "en");
    assert.match(genRunbook.content, /\*\*cloudflare\*\* \(`workers\/gen-cron\/cloudflare\.config\.ts`\): `5 3 \* \* \*` → gen-cron/);
    assert.doesNotMatch(genRunbook.content, /cron-commented\.ts/);

    // 3b. Round-3 extractCrons hardening:
    // - Cloudflare template literals blanked out
    // - Netlify prefers exported config/handler schedule over local helper object
    // - GitHub Actions line-by-line O(N) scanner only extracts under top-level on: -> schedule: and ignores run: | scripts
    fs.writeFileSync(
      path.join(dir, "cloudflare.config.ts"),
      [
        'const docs = `example triggers: { crons: ["9 9 * * *"] }`;',
        'export default { name: "omni-main", triggers: { crons: ["0 * * * *"] } };',
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "exported-wins.ts"),
      [
        'const defaults = { schedule: "11 11 * * *" };',
        'export const config = { schedule: "30 4 * * *" };',
        'export default async () => new Response("ok");',
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, ".github", "workflows", "deploy-with-script.yml"),
      [
        "name: Deploy Pipeline",
        "on:",
        "  schedule:",
        '    - cron: "15 2 * * *"',
        "jobs:",
        "  build:",
        "    runs-on: ubuntu-latest",
        "    steps:",
        "      - name: Print fake cron",
        "        run: |",
        '          echo "- cron: \\"59 23 * * *\\""',
        '          - cron: "44 4 * * *"',
      ].join("\n"),
    );
    const hardenedCrons = extractCrons(dir);
    assert.equal(hardenedCrons.some((c) => c.schedule === "9 9 * * *"), false, "Template literal crons must be ignored");
    assert.equal(hardenedCrons.some((c) => c.file === "netlify/functions/exported-wins.ts" && c.schedule === "30 4 * * *"), true);
    assert.equal(hardenedCrons.some((c) => c.schedule === "11 11 * * *"), false, "Local defaults.schedule must not beat export const config");
    assert.equal(hardenedCrons.some((c) => c.file === ".github/workflows/deploy-with-script.yml" && c.schedule === "15 2 * * *"), true);
    assert.equal(hardenedCrons.some((c) => c.schedule === "44 4 * * *" || c.schedule === "59 23 * * *"), false, "YAML block scalar run: | lines must not be extracted as cron");

    // 3c. Round-4 extractCrons edge cases:
    // - Static backtick template strings (without ${...}/newlines/code examples) work in Cloudflare & Netlify
    // - GitHub Actions: same-indent `- cron:` under quoted `'schedule':`, plus `name:` appearing below `on:`
    fs.writeFileSync(
      path.join(dir, "cloudflare.config.ts"),
      [
        'const docs = `example triggers: { crons: ["9 9 * * *"] }`;',
        'export default { name: "tpl-worker", triggers: { crons: [`12 6 * * *`] } };',
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "tpl-netlify.ts"),
      'export const config = { schedule: `45 5 * * *` };\nexport default async () => new Response("ok");\n',
    );
    fs.writeFileSync(
      path.join(dir, ".github", "workflows", "nightly-bottom-name.yml"),
      [
        "on:",
        "  'schedule':",
        '  - cron: "0 3 * * *"',
        "name: Nightly Sweep",
        "jobs:",
        "  sweep:",
        "    runs-on: ubuntu-latest",
      ].join("\n"),
    );
    const r4Crons = extractCrons(dir);
    assert.equal(r4Crons.some((c) => c.provider === "cloudflare" && c.schedule === "12 6 * * *"), true, "Static backtick Cloudflare cron must be extracted");
    assert.equal(r4Crons.some((c) => c.schedule === "9 9 * * *"), false, "Example template string must stay excluded");
    assert.equal(r4Crons.some((c) => c.file === "netlify/functions/tpl-netlify.ts" && c.schedule === "45 5 * * *"), true, "Static backtick Netlify cron must be extracted");
    assert.equal(
      r4Crons.some((c) => c.file === ".github/workflows/nightly-bottom-name.yml" && c.schedule === "0 3 * * *" && c.target === "Nightly Sweep"),
      true,
      "Same-indent - cron under quoted 'schedule': with bottom name: must resolve Nightly Sweep",
    );

    // 3d. Round-5 extractCrons:
    // - Netlify unexported local defaults object is NEVER reported, while `const config = ...; export { config }` is reported
    // - GitHub Actions flow-style `schedule: [{ cron: "..." }]` and inline `on: { schedule: [{ cron: "..." }] }` are extracted
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "unexported-only.ts"),
      'const defaults = { schedule: `9 9 * * *` };\nexport default async () => new Response(defaults.schedule);\n',
    );
    fs.writeFileSync(
      path.join(dir, "netlify", "functions", "reexported-config.ts"),
      'const config = { schedule: `10 6 * * *` };\nexport { config };\nexport default async () => new Response("ok");\n',
    );
    fs.writeFileSync(
      path.join(dir, ".github", "workflows", "flow-schedule.yml"),
      [
        "name: Flow Schedule",
        'on: { schedule: [{ cron: "22 1 * * *" }] }',
        "jobs:",
        "  ping:",
        "    runs-on: ubuntu-latest",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, ".github", "workflows", "nested-flow-schedule.yml"),
      [
        "name: Nested Flow",
        "on:",
        '  schedule: [{ cron: "33 2 * * *" }] # inline comment',
        "jobs:",
        "  ping:",
        "    runs-on: ubuntu-latest",
      ].join("\n"),
    );
    const r5Crons = extractCrons(dir);
    assert.equal(r5Crons.some((c) => c.file === "netlify/functions/unexported-only.ts"), false, "Unexported local schedule must not be extracted");
    assert.equal(r5Crons.some((c) => c.file === "netlify/functions/reexported-config.ts" && c.schedule === "10 6 * * *"), true);
    assert.equal(r5Crons.some((c) => c.file === ".github/workflows/flow-schedule.yml" && c.schedule === "22 1 * * *" && c.target === "Flow Schedule"), true);
    assert.equal(r5Crons.some((c) => c.file === ".github/workflows/nested-flow-schedule.yml" && c.schedule === "33 2 * * *" && c.target === "Nested Flow"), true);

    // 4. (#13) Workspace where .vibecode is a regular file still generates docs/HANDOVER.md without throwing ENOTDIR
    const fileVibeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-handover-filevibe-"));
    try {
      fs.writeFileSync(path.join(fileVibeDir, ".vibecode"), "plain file\n");
      fs.writeFileSync(path.join(fileVibeDir, "package.json"), JSON.stringify({ name: "file-vibe-proj" }));
      const safeRb = generateHandoverRunbook(fileVibeDir, "en");
      assert.equal(safeRb.relPath, "docs/HANDOVER.md");
      assert.match(safeRb.content, /No `\.vibecode\/specs\/` files yet\./);
    } finally {
      fs.rmSync(fileVibeDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("FDE Workbench layout & eval stats normalization: vertical toggles, stacked MCP rows, nowrap pills, and 0 undefined% stats", async () => {
  const mockKey = "__vibecodeWbLayoutVscode";
  (globalThis as Record<string, unknown>)[mockKey] = {
    env: { appName: "Vibecode Studio", language: "vi" },
    workspace: { getConfiguration: () => ({ get: (_k: string, fb: unknown) => fb }) },
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,export const env = globalThis.${mockKey}.env; export const workspace = globalThis.${mockKey}.workspace;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { buildFdeWorkbenchHtml } = await import(
      `../packages/vscode-extension/src/fde/fde-workbench.ts?wb-layout=${Date.now()}`
    );
    const html = buildFdeWorkbenchHtml(
      {
        nativeTools: true,
        allowWebFetch: true,
        commandLoopMode: "ask",
        mcpServers: [
          {
            id: "n8n-local",
            name: "n8n MCP",
            url: "http://127.0.0.1:5678/mcp-server/http",
            enabled: true,
            access: "ask",
            onDemandOnly: true,
          },
        ],
        mcpHasToken: { "n8n-local": true },
        evalSuites: ["a.eval.json", "b.eval.json", "c.eval.json"],
        evalReports: {
          // Legacy/partial report missing passRate & p95LatencyMs, with numeric regressions
          "a.eval.json": { total: 4, passed: 3, regressions: 2 } as never,
          // Zero-test suite missing passRate & regressions
          "b.eval.json": { total: 0, passed: 0 } as never,
          // Full report with array regressions
          "c.eval.json": {
            suiteName: "C",
            filePath: "c.eval.json",
            ranAt: 1,
            total: 5,
            passed: 5,
            failed: 0,
            passRate: 100,
            regressions: ["r1"],
            p95LatencyMs: 88.4,
            totalCostUsd: 0,
            avgCostUsd: 0,
            warnings: [],
            results: [],
          },
        },
        traces: [
          {
            id: "tr-1",
            title: "Team run",
            mode: "team",
            status: "ok",
            startedAt: 1,
            durationMs: 1200,
            totalInputTokens: 300,
            totalOutputTokens: 150,
            totalCostUsd: 0,
            spans: [],
          },
        ],
        hasWorkspace: true,
      },
      "vi",
    );

    assert.doesNotMatch(html, /undefined|NaN/);
    assert.match(html, /75% \(3\/4\) · P95 0ms · 2 hồi quy/);
    assert.match(html, /0% \(0\/0\) · P95 0ms · 0 hồi quy/);
    assert.match(html, /100% \(5\/5\) · P95 88ms · 1 hồi quy/);
    assert.match(html, /class="wb-row wb-row-stack"/);
    assert.match(html, /class="wb-title-row"/);
    assert.match(html, /\.wb-toggles\s*\{[^}]*flex-direction:\s*column/);
    assert.match(html, /\.wb-pill\s*\{[^}]*white-space:\s*nowrap/);
    assert.match(html, /\.wb-btn\s*\{[^}]*white-space:\s*nowrap/);
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
  }
});
