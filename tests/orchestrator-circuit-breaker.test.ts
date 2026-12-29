import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { runAutopilot } from "../packages/vscode-extension/src/agents/autopilot.ts";
import {
  computeFailureSignature,
  normalizeFailureDiagnostic,
  runTeam,
  type TeamHooks,
  type TeamMember,
} from "../packages/vscode-extension/src/agents/orchestrator.ts";
import type { AgentBackend, AgentId, AgentResult, AgentRunRequest } from "../packages/vscode-extension/src/agents/types.ts";
import { WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

async function makeWorkspaceCopy(
  t: TestContext,
  files: Record<string, string>,
): Promise<WorkspaceCopy> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cb-ws-"));
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cb-copies-"));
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

test("computeFailureSignature normalizes ANSI, timestamps, durations, PIDs, ports, and temp copy paths", () => {
  const sigA = computeFailureSignature({
    copyDir: "C:\\Temp\\vibecode-copy-aaa\\project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output:
        "\u001b[31m[2026-12-29T07:10:01.123Z] FAIL C:\\Temp\\vibecode-copy-aaa\\project\\src\\calc.ts:12:5 - error TS2322: Type 'string' is not assignable to type 'number'.\u001b[0m\n" +
        "Server on http://127.0.0.1:54123 (pid: 41892) finished in 184ms at 0x7ff91a2b",
    },
  });
  const sigB = computeFailureSignature({
    copyDir: "/tmp/vibecode-copy-bbb/project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output:
        "[2026-12-29 09:44:59] FAIL /tmp/vibecode-copy-bbb/project/src/calc.ts:12:5 - error TS2322: Type 'string' is not assignable to type 'number'.\n" +
        "Server on http://127.0.0.1:61999 (pid: 9912) finished in 2.4s at 0x7ff00011",
    },
  });
  const sigDifferentError = computeFailureSignature({
    copyDir: "/tmp/vibecode-copy-bbb/project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output: "FAIL /tmp/vibecode-copy-bbb/project/src/calc.ts:18:2 - error TS2304: Cannot find name 'foo'.",
    },
  });

  assert.ok(sigA);
  assert.equal(sigA, sigB);
  assert.notEqual(sigA, sigDifferentError);
  assert.doesNotMatch(normalizeFailureDiagnostic("C:\\Temp\\p\\a.ts", "C:\\Temp\\p"), /Temp/);
});

test("Circuit-Breaker without secondaryCoder trips early after 2 identical check failures and stops Autopilot", async (t) => {
  const copy = await makeWorkspaceCopy(t, {
    "package.json": JSON.stringify({ name: "cb-test", scripts: { check: "node check.js" } }),
    "check.js": "console.error('SyntaxError: broken token in app.js'); process.exit(1);\n",
    "app.js": "export const a = 1;\n",
  });

  let coderCalls = 0;
  const planner = makeMember("api-gemini", "Planner", async () => ({
    status: "ok",
    text: "",
    structured: {
      summary: "Update app.js",
      steps: [{ title: "Edit app.js", files: ["app.js"] }],
      doneWhen: ["check passes"],
      parallelGroups: [],
    },
    deniedTools: [],
  }));
  const coder = makeMember("api-claude", "Coder 1", async (req) => {
    coderCalls++;
    fs.writeFileSync(path.join(req.cwd, "app.js"), `export const a = ${coderCalls + 1};\n`, "utf8");
    return { status: "ok", text: "Updated app.js", deniedTools: [] };
  });
  const reviewer = makeMember("api-openai", "Reviewer", async () => ({
    status: "ok",
    text: "",
    structured: { summary: "Looks fine", issues: [], learned: [] },
    deniedTools: [],
  }));

  const hooks: TeamHooks = {
    approvePlan: async () => ({ action: "approve", checks: ["node check.js"] }),
    approveChangedScripts: async () => false,
    replaceMember: async () => null,
    onProgress: () => {},
  };

  // Even though fixRounds is 5, identical failure on round 0 and round 1 trips the circuit breaker after 2 coder calls!
  const outcome = await runTeam({
    prompt: "Fix app.js",
    copy,
    members: { planner, coder, reviewer },
    hooks,
    limits: { fixRounds: 5, agentCalls: 16 },
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "done");
  assert.equal(outcome.circuitBreakerTripped, true);
  assert.equal(coderCalls, 3, "must break after initial + 2 consecutive failed fix rounds instead of burning all 6 rounds");
  assert.ok(outcome.warnings && outcome.warnings.length > 0);

  // Autopilot immediately terminates with stop === "no-progress" when a round trips circuitBreakerTripped.
  let autopilotRounds = 0;
  const autoOut = await runAutopilot({
    goal: "Keep fixing",
    budgetMs: 60_000,
    maxRounds: 5,
    signal: new AbortController().signal,
    onProgress: () => {},
    runRound: async () => {
      autopilotRounds++;
      return outcome;
    },
  });
  assert.equal(autoOut.stop, "no-progress");
  assert.equal(autopilotRounds, 1);
});

test("Circuit-Breaker pivots once to distinct secondaryCoder on 2 identical failures and succeeds when secondaryCoder fixes it", async (t) => {
  const copy = await makeWorkspaceCopy(t, {
    "check.js":
      "import fs from 'node:fs'; if (!fs.readFileSync('app.js','utf8').includes('FIXED_BY_SECONDARY')) { console.error('AssertionError: still broken'); process.exit(1); }\n",
    "app.js": "export const state = 'broken';\n",
  });

  let primaryCalls = 0;
  let secondaryCalls = 0;
  let secondarySawNotice = false;

  const planner = makeMember("api-gemini", "Planner", async () => ({
    status: "ok",
    text: "",
    structured: {
      summary: "Repair app.js",
      steps: [{ title: "Repair app.js", files: ["app.js"] }],
      doneWhen: ["check.js exits 0"],
      parallelGroups: [],
    },
    deniedTools: [],
  }));
  const primaryCoder = makeMember("claude-code", "Primary Coder", async (req) => {
    primaryCalls++;
    fs.writeFileSync(path.join(req.cwd, "app.js"), `export const state = 'still_broken_${primaryCalls}';\n`, "utf8");
    return { status: "ok", text: "Tried primary tweak", sessionId: "s-primary", deniedTools: [] };
  });
  const secondaryCoder = makeMember("codex", "Secondary Coder", async (req) => {
    secondaryCalls++;
    secondarySawNotice = req.prompt.includes("CIRCUIT-BREAKER NOTICE") && req.resumeSessionId === undefined;
    fs.writeFileSync(path.join(req.cwd, "app.js"), "export const state = 'FIXED_BY_SECONDARY';\n", "utf8");
    return { status: "ok", text: "Fixed root cause", deniedTools: [] };
  });
  const reviewer = makeMember("api-openai", "Reviewer", async () => ({
    status: "ok",
    text: "",
    structured: { summary: "Clean fix!", issues: [], learned: [] },
    deniedTools: [],
  }));

  const outcome = await runTeam({
    prompt: "Fix app.js",
    copy,
    members: { planner, coder: primaryCoder, reviewer },
    secondaryCoder,
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: ["node check.js"] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
    },
    limits: { fixRounds: 4, agentCalls: 14 },
    signal: new AbortController().signal,
  });

  assert.equal(primaryCalls, 2);
  assert.equal(secondaryCalls, 1);
  assert.equal(secondarySawNotice, true);
  assert.equal(outcome.circuitBreakerTripped, undefined);
  assert.equal(outcome.checks.every((c) => c.passed), true);
});
