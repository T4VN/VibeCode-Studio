import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildStarterFiles, listStarters, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { RunTraceCollector, RunTraceStore } from "../packages/vscode-extension/src/agents/run-trace.ts";
import {
  EvalHistoryStore,
  computeP95,
  createSampleEvalSuiteJson,
  discoverEvalSuites,
  evaluateAssertion,
  exportToPromptfooYaml,
  parseEvalSuiteContent,
  runEvalSuite,
  scanEvalSuiteHygiene,
  type EvalMemento,
} from "../packages/vscode-extension/src/evals/eval-runner.ts";
import { generateHandoverRunbook } from "../packages/vscode-extension/src/fde/handover.ts";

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

test("Eval parser: parses JSON, Promptfoo YAML subset, and roundtrips exportToPromptfooYaml", () => {
  const yaml = `
description: "Customer FAQ Eval"
prompts:
  - "Answer {{question}}"
tests:
  - description: "Refund policy"
    vars:
      question: "Refund?"
    assert:
      - type: icontains
        value: "7 days"
      - type: max-length
        threshold: 200
  - description: "Shorthand expected"
    vars:
      question: "Hours?"
    expected: "9 AM"
`;
  const suite = parseEvalSuiteContent(yaml, "promptfooconfig.yaml");
  assert.equal(suite.name, "Customer FAQ Eval");
  assert.deepEqual(suite.prompts, ["Answer {{question}}"]);
  assert.equal(suite.tests.length, 2);
  assert.equal(suite.tests[0].assert[0].type, "icontains");
  assert.equal(suite.tests[1].assert[0].type, "contains");
  assert.equal(suite.tests[1].assert[0].value, "9 AM");

  const exported = exportToPromptfooYaml(suite);
  const reparsed = parseEvalSuiteContent(exported, "promptfooconfig.yaml");
  assert.equal(reparsed.tests.length, 2);
  assert.equal(reparsed.tests[0].vars.question, "Refund?");

  const sampleVi = parseEvalSuiteContent(createSampleEvalSuiteJson("vi"), ".vibecode/evals/sample.eval.json");
  assert.equal(sampleVi.tests.length, 1);
  assert.equal(sampleVi.tests[0].assert[0].type, "is-json");
});

test("Eval deterministic scorers, JSON schema, ReDoS guard & LLM-as-a-Judge", async () => {
  const baseCtx = { output: '{"answer":"7 days","count":2}', latencyMs: 120, costUsd: 0.002 };

  assert.equal((await evaluateAssertion({ type: "contains", value: "7 days" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "not-contains", value: "error" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "icontains", value: "DAYS" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "not-icontains", value: "FORBIDDEN" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "equals", value: '{"answer":"7 days","count":2}' }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "regex", value: "\\d+ days" }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "regex", value: "(a+)+" }, baseCtx)).pass, false);
  assert.equal((await evaluateAssertion({ type: "is-json" }, baseCtx)).pass, true);
  assert.equal(
    (
      await evaluateAssertion(
        {
          type: "json-schema",
          value: {
            type: "object",
            required: ["answer", "count"],
            properties: { answer: { type: "string" }, count: { type: "integer", minimum: 1 } },
          },
        },
        baseCtx,
      )
    ).pass,
    true,
  );
  assert.equal((await evaluateAssertion({ type: "min-length", threshold: 5 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "max-length", threshold: 100 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "latency", threshold: 200 }, baseCtx)).pass, true);
  assert.equal((await evaluateAssertion({ type: "cost", threshold: 0.01 }, baseCtx)).pass, true);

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
    assert.equal(runbook.relPath, "docs/handover-runbook.md");
    assert.deepEqual(runbook.warnings, []);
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
