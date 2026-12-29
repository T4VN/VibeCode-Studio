import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { closestEffort, decidePermission, probeAcp, UNSAFE_ARGS } from "../packages/vscode-extension/src/agents/acp-backend.ts";
import { createCliBackend } from "../packages/vscode-extension/src/agents/backends.ts";
import { CLI_INFO } from "../packages/vscode-extension/src/agents/cli-locator.ts";
import { quotaEndsAt, RETRY_AFTER_MS } from "../packages/vscode-extension/src/agents/quota.ts";
import type { AcpAgentId, AgentEvent, AgentRunRequest } from "../packages/vscode-extension/src/agents/types.ts";

const fake = path.join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs");
const PNG = { mimeType: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64") } as const;

function folder(t: TestContext, files: Record<string, string> = {}): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-acp-test-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const cwd = path.join(base, "project");
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(base, "outside.txt"), "outside");
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(cwd, name), text);
  return cwd;
}

async function run(id: AcpAgentId, scenario: string, cwd: string, extra: Partial<AgentRunRequest> = {}, onEvent?: (e: AgentEvent) => void) {
  const events: AgentEvent[] = [];
  const result = await createCliBackend(id, () => process.execPath, [fake, scenario]).run(
    { cwd, access: "read", instructions: "RULES", prompt: "Hỏi", timeoutMs: 20_000, signal: new AbortController().signal, ...extra },
    (e) => {
      events.push(e);
      onEvent?.(e);
    },
  );
  return { result, events };
}

test("ACP: a read-only run can read the project and nothing else", async (t) => {
  const cwd = folder(t, { "a.js": "code", ".env": "KEY=1" });
  const { result, events } = await run("acp", "ok", cwd, { model: "m2", effort: "max", images: [PNG] });
  assert.equal(result.status, "ok", result.errorMessage);
  const report = JSON.parse(result.text);
  assert.match(report.text, /^RULES[\s\S]*read-only[\s\S]*Hỏi$/);
  assert.equal(report.images, 1);
  assert.deepEqual(report.chosen, { model: "m2", think: "xhigh" });
  assert.equal(report.read, "code");
  assert.equal(report.readOutside, undefined);
  assert.equal(report.readSecret, undefined);
  assert.equal(report.write, false);
  assert.equal(report.terminal, -32601);
  assert.deepEqual(
    [report.mayRead, report.mayReadOutside, report.mayEdit, report.mayRun, report.mayUnknown],
    ["once", "no", "no", "no", "no"],
  );
  assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 2 });
  assert.ok(result.deniedTools.includes("write") && result.deniedTools.includes("Run calc"));
  assert.ok(events.some((e) => e.type === "tool" && e.target === "a.js"));
  assert.deepEqual(fs.readdirSync(cwd).sort(), [".env", "a.js"]);
});

test("ACP: an editing run writes inside its folder only, never secret files", async (t) => {
  const cwd = folder(t, { "a.js": "code", ".env": "KEY=1" });
  const { result } = await run("acp", "ok", cwd, { access: "edit" });
  const report = JSON.parse(result.text);
  assert.deepEqual(
    [report.write, report.writeOutside, report.mayEdit, report.mayEditSecret, report.mayRun],
    [true, false, "once", "no", "no"],
  );
  assert.equal(fs.readFileSync(path.join(cwd, "new", "b.js"), "utf8"), "b");
  assert.equal(fs.readFileSync(path.join(cwd, "..", "outside.txt"), "utf8"), "outside");
});

test("ACP: images go through files for an agent that cannot take them, and are removed again", async (t) => {
  const cwd = folder(t, { "a.js": "code" });
  const { result } = await run("acp", "no-images", cwd, { images: [PNG] });
  const report = JSON.parse(result.text);
  assert.equal(report.images, 0);
  assert.match(report.text, /vibecode-images-\w+[\\/]image-1\.png/);
  assert.deepEqual(fs.readdirSync(cwd), ["a.js"]);
});

test("ACP: failures are told apart and never look like success", async (t) => {
  const cwd = folder(t, { "a.js": "code" });
  const stop = new AbortController();
  const [signedOut, quota, cut, crash, stopped, late] = await Promise.all([
    run("acp", "signed-out", cwd),
    run("acp", "quota", cwd),
    run("acp", "cut", cwd),
    run("acp", "crash", cwd),
    run("acp", "hang", cwd, { signal: stop.signal }, (e) => {
      if (e.type === "text" && e.delta.includes("started")) stop.abort();
    }),
    run("acp", "hang", folder(t), { timeoutMs: 1_500 }),
  ]);
  assert.equal(signedOut.result.errorKind, "not-signed-in");
  assert.equal(quota.result.errorKind, "quota");
  assert.equal(cut.result.status, "failed");
  assert.equal(crash.result.status, "failed");
  assert.match(crash.result.errorMessage ?? "", /something broke/);
  assert.equal(stopped.result.status, "cancelled");
  assert.equal(late.result.status, "timeout");
  assert.ok(fs.existsSync(path.join(cwd, "cancelled")), "the agent is told to stop");
});

test("ACP: sign-in and models are known without a question to the AI", async (t) => {
  const cwd = folder(t);
  const [ok, out] = await Promise.all([
    probeAcp({ id: "acp", command: process.execPath, args: [fake, "ok"] }, cwd),
    probeAcp({ id: "acp", command: process.execPath, args: [fake, "signed-out"] }, cwd),
  ]);
  assert.equal(ok.auth, "signed-in");
  assert.deepEqual(ok.models, [{ id: "m1", name: "Model 1", isDefault: true }, { id: "m2", name: "Model 2" }]);
  assert.equal(out.auth, "signed-out");
});

test("ACP: Grok and OpenCode start with their commands turned off", async (t) => {
  const cwd = folder(t, { "a.js": "code" });
  fs.writeFileSync(path.join(cwd, "..", "vibecode-copy.json"), "{}");
  const [grok, opencode] = await Promise.all([run("grok", "ok", cwd), run("opencode", "ok", cwd)]);
  const { args } = JSON.parse(grok.result.text);
  assert.deepEqual(args.slice(-2), ["agent", "stdio"]);
  assert.ok(args.join(" ").includes("--deny Bash") && !args.some((a: string) => UNSAFE_ARGS.test(a)));
  assert.equal(opencode.result.status, "ok");
  const rules = JSON.parse(fs.readFileSync(path.join(cwd, "..", ".opencode", "opencode.json"), "utf8"));
  assert.deepEqual(rules.permissions[0], { action: "shell", resource: "*", effect: "deny" });
  // The settings of the project itself would win over these rules.
  fs.writeFileSync(path.join(cwd, "opencode.json"), "{}");
  assert.equal((await run("opencode", "ok", cwd)).result.status, "failed");

  const kiro = await run("kiro", "ok", cwd);
  assert.equal(kiro.result.status, "ok");
  assert.equal(JSON.parse(kiro.result.text).args.at(-1), "acp");
  assert.equal(CLI_INFO.kiro.binary, "kiro-cli");
  assert.deepEqual(CLI_INFO.kiro.loginArgs, ["login"]);
  assert.equal(UNSAFE_ARGS.test("--trust-all-tools"), true);

  const copilot = await run("copilot", "ok", cwd);
  assert.equal(copilot.result.status, "ok");
  assert.deepEqual(JSON.parse(copilot.result.text).args.slice(-2), ["--acp", "--stdio"]);
  assert.equal(CLI_INFO.copilot.label, "GitHub Copilot CLI");
  assert.equal(CLI_INFO.copilot.binary, "copilot");
  assert.deepEqual(CLI_INFO.copilot.loginArgs, ["login"]);
  for (const flag of ["--allow-all", "--allow-all-tools", "--allow-all-paths", "--allow-all-urls"]) {
    assert.equal(UNSAFE_ARGS.test(flag), true, flag);
  }
});

test("ACP: arguments that skip the permission step are refused", async (t) => {
  const cwd = folder(t);
  for (const arg of [
    "--yolo",
    "--always-approve",
    "--allow-all",
    "--allow-all-tools",
    "--allow-all-paths",
    "--allow-all-urls",
    "--dangerously-skip-permissions",
    "--permission-mode=bypassPermissions",
  ]) {
    const result = await createCliBackend("acp", () => process.execPath, [fake, "ok", arg]).run(
      { cwd, access: "read", instructions: "", prompt: "x", timeoutMs: 5_000, signal: new AbortController().signal },
      () => {},
    );
    assert.equal(result.status, "failed", arg);
  }
  // Without a one-time choice there is no permission at all.
  const always = { toolCall: { kind: "read" }, options: [{ optionId: "a", kind: "allow_always" }] };
  assert.deepEqual(decidePermission(always, cwd, "edit"), { outcome: { outcome: "cancelled" } });
  assert.equal(closestEffort(["low", "high"], "max"), "high");
  assert.equal(closestEffort(["on", "off"], "low"), null);
});

test("Quota: the time when a limit ends is read from the message", () => {
  const now = new Date(2026, 0, 5, 13, 0).getTime();
  const at = (h: number, m = 0, day = 5) => new Date(2026, 0, day, h, m).getTime();
  const MIN = 60_000;
  assert.equal(quotaEndsAt("You've hit your session limit · resets 3pm", now), at(15));
  assert.equal(quotaEndsAt("limit reached, resets at 3:30pm (Asia/Saigon)", now), at(15, 30));
  assert.equal(quotaEndsAt("resets 12am", now), at(0, 0, 6));
  assert.equal(quotaEndsAt("resets 9am", now), at(9, 0, 6));
  assert.equal(quotaEndsAt("Try again in 2h 15m.", now), now + 135 * MIN);
  assert.equal(quotaEndsAt("Please retry after 30 seconds", now), now + 30_000);
  assert.equal(quotaEndsAt(`limit reached|${now / 1000 + 600}`, now), now + 10 * MIN);
  for (const unclear of ["quota exceeded", "resets 3 Jan", "resets in 6 days"]) {
    assert.equal(quotaEndsAt(unclear, now), now + RETRY_AFTER_MS, unclear);
  }
});
