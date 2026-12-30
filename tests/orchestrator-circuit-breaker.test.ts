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

  // Windows JSON-escaped double backslashes and ESM file:/// stack URLs normalize identically to plain paths
  const winCopy = "C:\\Users\\Admin\\AppData\\Local\\Temp\\vibecode-copy-aaa111\\project";
  const normPlain = normalizeFailureDiagnostic(`TypeError: boom at ${winCopy}\\src\\auth.ts:12:5`, winCopy);
  const normJsonEscaped = normalizeFailureDiagnostic(
    `TypeError: boom at ${winCopy.replaceAll("\\", "\\\\")}\\\\src\\\\auth.ts:12:5`,
    winCopy,
  );
  const normFileUrl = normalizeFailureDiagnostic(
    `TypeError: boom at file:///${winCopy.replaceAll("\\", "/")}/src/auth.ts:12:5`,
    winCopy,
  );
  const normPosixFileUrl = normalizeFailureDiagnostic(
    "TypeError: boom at file:///tmp/vibecode-copy-bbb222/project/src/auth.ts:12:5",
    "/tmp/vibecode-copy-bbb222/project",
  );
  assert.equal(normPlain, "TypeError: boom at <workspace>/src/auth.ts:12:5");
  assert.equal(normJsonEscaped, normPlain);
  assert.equal(normFileUrl, normPlain);
  assert.equal(normPosixFileUrl, normPlain);

  // (#25) Distinct assertion mismatches and stack locations in the same test file must NOT collide,
  // while volatile node:test duration_ms / timestamps on the same assertion DO match!
  const assertFail1RunA = computeFailureSignature({
    copyDir: "/tmp/vibecode-copy-r1/project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output: [
        "FAIL tests/math.test.ts",
        "duration_ms: 14.281",
        "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
        "+ actual - expected",
        "+ 4",
        "- 5",
        "    at TestContext.<anonymous> (/tmp/vibecode-copy-r1/project/tests/math.test.ts:14:12)",
        "    at Test.runInAsyncScope (node:async_hooks:211:14)",
      ].join("\n"),
    },
  });
  const assertFail1RunB = computeFailureSignature({
    copyDir: "/tmp/vibecode-copy-r2/project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output: [
        "FAIL tests/math.test.ts",
        "duration_ms: 89.004",
        "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
        "+ actual - expected",
        "+ 4",
        "- 5",
        "    at TestContext.<anonymous> (/tmp/vibecode-copy-r2/project/tests/math.test.ts:14:12)",
        "    at Test.runInAsyncScope (node:async_hooks:211:14)",
      ].join("\n"),
    },
  });
  const assertFail2DifferentValueAndLine = computeFailureSignature({
    copyDir: "/tmp/vibecode-copy-r2/project",
    failedCheck: {
      command: "npm test",
      passed: false,
      output: [
        "FAIL tests/math.test.ts",
        "duration_ms: 19.5",
        "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
        "+ actual - expected",
        "+ 99",
        "- 100",
        "    at TestContext.<anonymous> (/tmp/vibecode-copy-r2/project/tests/math.test.ts:42:12)",
        "    at Test.runInAsyncScope (node:async_hooks:211:14)",
      ].join("\n"),
    },
  });
  assert.equal(assertFail1RunA, assertFail1RunB);
  assert.notEqual(assertFail1RunA, assertFail2DifferentValueAndLine);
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

test("Round-2 (#9): interrupted read-only role that modified the workspace copy raises ReadOnlyViolation instead of rebasing on restart", async (t) => {
  const { SteeringQueue } = await import("../packages/vscode-extension/src/agents/steering-queue.ts");
  const copy = await makeWorkspaceCopy(t, { "app.ts": "export const clean = true;\n" });
  const steering = new SteeringQueue();
  let plannerAttempts = 0;

  const roguePlanner = makeMember("claude-code", "Rogue Planner", async (req) => {
    plannerAttempts++;
    if (plannerAttempts === 1) {
      // Illegally write a file during a read-only planning pass right before user interrupts planner!
      fs.writeFileSync(path.join(req.cwd, "app.ts"), "export const clean = false; // rogue write\n", "utf8");
      steering.interruptRole("planner", "Re-plan cleanly");
      await new Promise((r) => setTimeout(r, 25));
      return { status: "cancelled", text: "", deniedTools: [] };
    }
    return {
      status: "ok",
      text: "",
      structured: { summary: "Plan", steps: [{ title: "Step", files: ["app.ts"] }], doneWhen: [], parallelGroups: [] },
      deniedTools: [],
    };
  });

  const noopMember = makeMember("api-openai", "Noop", async () => ({
    status: "ok",
    text: "",
    structured: { summary: "ok", issues: [], learned: [] },
    deniedTools: [],
  }));

  await assert.rejects(
    () =>
      runTeam({
        prompt: "Test read-only interrupt guard",
        copy,
        steering,
        members: { planner: roguePlanner, coder: noopMember, reviewer: noopMember },
        hooks: {
          approvePlan: async () => ({ action: "approve", checks: [] }),
          approveChangedScripts: async () => false,
          replaceMember: async () => null,
          onProgress: () => {},
        },
        signal: new AbortController().signal,
      }),
    /chỉ được phép đọc/,
  );
  assert.equal(plannerAttempts, 1, "Rogue read-only role must NOT restart on a dirtied copy");
});
