import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";

const state = {
  root: "",
  trusted: true,
  uiCheck: false,
  browserPath: "",
  warningAnswer: undefined as string | undefined,
  onQuickPick: undefined as ((items: { label: string; picked: boolean; site?: unknown }[]) => unknown) | undefined,
  warnings: [] as { message: string; detail?: string }[],
  commands: [] as unknown[][],
  events: new EventEmitter(),
};
Object.assign(globalThis, { postApplyTest: state });

registerHooks({
  resolve: (name, context, next) =>
    name === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const s = globalThis.postApplyTest;
            const on = (name) => (cb) => { s.events.on(name, cb); return { dispose: () => s.events.off(name, cb) }; };
            export class EventEmitter { #all = []; event = (cb) => void this.#all.push(cb); fire(v) { this.#all.forEach((cb) => cb(v)); } dispose() { this.#all = []; } }
            export const Uri = { file: (fsPath) => ({ fsPath, path: fsPath.replaceAll("\\\\", "/"), toString: () => fsPath }), parse: (url) => url };
            export class RelativePattern { constructor(base, pattern) { Object.assign(this, { base, pattern }); } }
            export const commands = { executeCommand: async (...args) => void s.commands.push(args) };
            export const env = { openExternal: async () => true };
            export const window = {
              showWarningMessage: async (message, opts) => {
                s.warnings.push({ message, detail: typeof opts === "object" ? opts?.detail : undefined });
                return s.warningAnswer;
              },
              showQuickPick: async (items) => (s.onQuickPick ? s.onQuickPick(items) : items.filter((i) => i.picked)),
              createTerminal: ({ pty }) => { pty.onDidWrite(() => {}); return { show() {} }; },
            };
            export const workspace = {
              createFileSystemWatcher: () => ({ onDidChange: on("file"), onDidCreate: on("file"), onDidDelete: on("file"), dispose: () => s.events.removeAllListeners("file") }),
              get isTrusted() { return s.trusted; },
              get workspaceFolders() { return s.root ? [{ uri: { fsPath: s.root, path: s.root.replaceAll("\\\\", "/") } }] : undefined; },
              getConfiguration: () => ({
                get: (key) => (key === "agents.uiCheck" ? s.uiCheck : key === "agents.browserPath" ? s.browserPath : undefined),
              }),
            };
            export default {};
          `)}`,
          shortCircuit: true,
        }
      : next(name, context),
});

const SRC = "../packages/vscode-extension/src";
const postApplyMod = await import(`${SRC}/post-apply-check.ts`);
const copyMod = await import(`${SRC}/agents/workspace-copy.ts`);
const { findBrowser } = await import(`${SRC}/agents/browser.ts`);
const { scriptsOf } = await import(`${SRC}/agents/orchestrator.ts`);
const { LivePreview } = await import(`${SRC}/live-preview.ts`);
const { buildFixPrompt } = await import(`${SRC}/terminal-failure.ts`);

const {
  POST_APPLY_CHECK_TIMEOUT_MS,
  POST_APPLY_STORAGE_KEY,
  parsePostApplyReport,
  pickPostApplyChecks,
  readPostApplyConfig,
  runPostApplyCheck,
  savePostApplyConfig,
  serializePostApplyReport,
  shouldSkipRedundantTeamChecks,
  suggestPostApplyChecks,
  summarizePostApplyConfig,
} = postApplyMod;
const { WorkspaceCopy } = copyMod;

function makeMemento() {
  const store = new Map<string, unknown>();
  return {
    get: <T>(key: string): T | undefined => store.get(key) as T | undefined,
    update: async (key: string, value: unknown): Promise<void> => {
      if (value === undefined) store.delete(key);
      else store.set(key, structuredClone(value));
    },
  };
}

function makeProject(t: TestContext, files: Record<string, string>): { root: string; copiesDir: string } {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-post-apply-")));
  const root = path.join(base, "project");
  const copiesDir = path.join(base, "copies");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(copiesDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  Object.assign(state, {
    root,
    trusted: true,
    uiCheck: false,
    browserPath: "",
    warningAnswer: undefined,
    onQuickPick: undefined,
    warnings: [],
    commands: [],
  });
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return { root, copiesDir };
}

test("Wave 1 locked exports match exact names and types", () => {
  assert.equal(POST_APPLY_STORAGE_KEY, "vibecode.postApplyChecks.v1");
  assert.equal(POST_APPLY_CHECK_TIMEOUT_MS, 10 * 60_000);
  for (const fn of [
    readPostApplyConfig,
    savePostApplyConfig,
    suggestPostApplyChecks,
    pickPostApplyChecks,
    shouldSkipRedundantTeamChecks,
    runPostApplyCheck,
    serializePostApplyReport,
    parsePostApplyReport,
    summarizePostApplyConfig,
    copyMod.normalizeRelPath,
    copyMod.canRunByItself,
    copyMod.alwaysAsks,
  ]) {
    assert.equal(typeof fn, "function");
  }
});

test("WorkspaceCopy.dependencyFingerprint tracks root, monorepo, git-tracked ignored lockfiles and refuses links", async (t) => {
  const { root, copiesDir } = makeProject(t, {
    "package.json": JSON.stringify({ name: "root", dependencies: { a: "1.0.0" } }),
    "packages/web/package.json": JSON.stringify({ name: "web", dependencies: { react: "19.0.0" } }),
    "src/index.ts": "export const x = 1;\n",
  });
  const copy = await WorkspaceCopy.create({ root, baseDir: copiesDir });
  t.after(() => copy.dispose());
  assert.equal(copy.installed, null);

  const fp0 = await copy.dependencyFingerprint();
  copy.installed = { manifests: fp0, commands: ["npm ci"] };
  assert.deepEqual(copy.installed.commands, ["npm ci"]);

  // Editing source code does not change dependencyFingerprint.
  fs.writeFileSync(path.join(copy.dir, "src/index.ts"), "export const x = 2;\n");
  assert.equal(await copy.dependencyFingerprint(), fp0);

  // Editing a nested workspace package.json changes dependencyFingerprint.
  fs.writeFileSync(
    path.join(copy.dir, "packages/web/package.json"),
    JSON.stringify({ name: "web", dependencies: { react: "19.0.0", zod: "3.24.0" } }),
  );
  const fp1 = await copy.dependencyFingerprint();
  assert.notEqual(fp1, fp0);

  // Replacing a workspace folder with a junction/symlink changes fingerprint without reading outside copy.dir.
  const outside = path.join(copiesDir, "outside-pkg");
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, "package.json"), JSON.stringify({ name: "web", dependencies: { react: "19.0.0", zod: "3.24.0" } }));
  fs.rmSync(path.join(copy.dir, "packages/web"), { recursive: true, force: true });
  fs.symlinkSync(outside, path.join(copy.dir, "packages/web"), "junction");
  const fpLinked = await copy.dependencyFingerprint();
  assert.notEqual(fpLinked, fp1);

  // Git-tracked package-lock.json that is ALSO listed in .gitignore is still tracked by dependencyFingerprint.
  const gitCheck = spawnSync("git", ["--version"], { encoding: "utf8" });
  if (!gitCheck.error && gitCheck.status === 0) {
    const gitProj = makeProject(t, {
      ".gitignore": "package-lock.json\n",
      "package.json": JSON.stringify({ name: "tracked-lock" }),
      "package-lock.json": '{"lockfileVersion":3,"packages":{}}\n',
    });
    spawnSync("git", ["init"], { cwd: gitProj.root });
    spawnSync("git", ["add", "-f", "package.json", "package-lock.json", ".gitignore"], { cwd: gitProj.root });
    const gitCopy = await WorkspaceCopy.create({ root: gitProj.root, baseDir: gitProj.copiesDir });
    t.after(() => gitCopy.dispose());
    const beforeLock = await gitCopy.dependencyFingerprint();
    fs.writeFileSync(path.join(gitCopy.dir, "package-lock.json"), '{"lockfileVersion":3,"packages":{"x":{}}}\n');
    const afterLock = await gitCopy.dependencyFingerprint();
    assert.notEqual(afterLock, beforeLock);
  }
});

test("suggestPostApplyChecks, config storage, and pickPostApplyChecks pre-dialog script snapshot", async (t) => {
  const pkg1 = JSON.stringify({
    scripts: { test: "node --test", lint: "eslint .", build: "tsc" },
    dependencies: { zod: "^3.0.0" },
  });
  const { root } = makeProject(t, {
    "package.json": pkg1,
    "package-lock.json": "{}",
    "index.html": "<h1>Hello</h1>",
  });

  const suggested = suggestPostApplyChecks(root);
  const commands = suggested.map((s) => s.command);
  assert.ok(commands.includes("npm run test"), `expected npm run test in ${commands.join(", ")}`);
  assert.ok(commands.includes("npm run lint"), `expected npm run lint in ${commands.join(", ")}`);
  assert.ok(!commands.some((c) => /npm ci|install/.test(c)), "never prepends package install for real workspace");

  const memento = makeMemento();
  assert.equal(readPostApplyConfig(memento), null);
  assert.match(summarizePostApplyConfig(null), /Chưa chọn lệnh kiểm tra/);

  // Simulate package.json changing WHILE QuickPick is open: approvedScripts must keep pre-dialog snapshot.
  const expectedSnapshot = scriptsOf(pkg1);
  state.onQuickPick = (items) => {
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(99)\"" } }),
    );
    return items.filter((i) => !i.site);
  };
  const picked = await pickPostApplyChecks(root, null);
  assert.ok(picked);
  assert.equal(picked.approvedScripts, expectedSnapshot);
  assert.deepEqual(picked.commands, ["npm run test", "npm run lint"]);
  assert.equal(picked.site, null);

  await savePostApplyConfig(memento, picked);
  assert.deepEqual(readPostApplyConfig(memento), picked);
  assert.match(summarizePostApplyConfig(picked), /npm run test, npm run lint/);

  // Malformed or empty stored records return null.
  await savePostApplyConfig(memento, { commands: [], site: null, approvedScripts: expectedSnapshot });
  assert.equal(readPostApplyConfig(memento), null);
  await memento.update(POST_APPLY_STORAGE_KEY, { commands: [123], site: null, approvedScripts: "{}" });
  assert.equal(readPostApplyConfig(memento), null);
});

test("shouldSkipRedundantTeamChecks skips only checks verified on the complete applied change set", () => {
  const config = {
    commands: ["npm test", "npm run lint"],
    site: { kind: "static" as const },
    approvedScripts: "{}",
  };
  const fullStamp = { passedCommands: ["npm test", "npm run lint"], uiChecked: true };
  assert.deepEqual(shouldSkipRedundantTeamChecks(config, fullStamp, true), {
    commands: [],
    site: null,
    skipAll: true,
  });

  // Partial apply must NOT skip checks because the real workspace differs from the Team copy.
  assert.deepEqual(shouldSkipRedundantTeamChecks(config, fullStamp, false), {
    commands: ["npm test", "npm run lint"],
    site: { kind: "static" },
    skipAll: false,
  });

  // Extra post-apply command that Team did not run is preserved while passed ones are skipped.
  const partialStamp = { passedCommands: ["npm test"], uiChecked: false };
  assert.deepEqual(shouldSkipRedundantTeamChecks(config, partialStamp, true), {
    commands: ["npm run lint"],
    site: { kind: "static" },
    skipAll: false,
  });
});

test("runPostApplyCheck: trust gate, secret masking on failure, and changedByChecks tracking", async (t) => {
  const fakeKey = ["sk", "live", "a1".repeat(14)].join("_");
  const pkg = JSON.stringify({
    scripts: {
      lint: 'node -e "const fs=require(\'node:fs\');fs.writeFileSync(\'src/a.js\',\'const a = 1;\\n\')"',
      test: "node fail.js",
    },
  });
  const { root } = makeProject(t, {
    "package.json": pkg,
    "src/a.js": "const a=1\n",
    "fail.js": `console.error("AssertionError with leaked token ${fakeKey}"); process.exit(2);\n`,
  });
  const config = {
    commands: ["npm run lint", "npm test", "node -e \"console.log('never')\""],
    site: null,
    approvedScripts: scriptsOf(pkg),
  };

  // Untrusted folder never runs any command.
  state.trusted = false;
  const untrusted = await runPostApplyCheck({
    root,
    config,
    signal: new AbortController().signal,
  });
  assert.equal(untrusted.state, "skipped");
  assert.match(untrusted.reason ?? "", /tin cậy/);
  assert.equal(fs.readFileSync(path.join(root, "src/a.js"), "utf8"), "const a=1\n");

  // Trusted folder runs lint (mutating src/a.js), stops at failing test, masks secrets, skips 3rd command.
  state.trusted = true;
  const steps: string[] = [];
  const report = await runPostApplyCheck({
    root,
    config,
    appliedFiles: ["src/a.js"],
    signal: new AbortController().signal,
    onUpdate: (r) => {
      if (r.activeStep) steps.push(r.activeStep);
    },
  });
  assert.equal(report.state, "done");
  assert.deepEqual(steps, ["npm run lint", "npm test"]);
  assert.deepEqual(report.checks, [
    { command: "npm run lint", result: "passed" },
    { command: "npm test", result: "failed" },
  ]);
  assert.deepEqual(report.changedByChecks, ["src/a.js"]);
  assert.ok(report.failure);
  assert.equal(report.failure.exitCode, 2);
  assert.ok(!report.failure.output.includes(fakeKey), "API key must be masked in failure.output");
  assert.ok(!report.failure.preview.includes(fakeKey), "API key must be masked in failure.preview");
  assert.ok(!buildFixPrompt(report.failure).includes(fakeKey), "API key must never reach AI fix prompt");
});

test("runPostApplyCheck: timeout, not-started, and user abort never produce an AI failure prompt", async (t) => {
  const { root } = makeProject(t, { "ok.txt": "1" });

  // 1. Timeout -> result: "timeout", failure: undefined.
  const timedOut = await runPostApplyCheck({
    root,
    config: {
      commands: [`"${process.execPath}" -e "setTimeout(() => {}, 10000)"`],
      site: null,
      approvedScripts: "{}",
    },
    checkTimeoutMs: 150,
    signal: new AbortController().signal,
  });
  assert.deepEqual(timedOut.checks, [
    { command: `"${process.execPath}" -e "setTimeout(() => {}, 10000)"`, result: "timeout" },
  ]);
  assert.equal(timedOut.failure, undefined);

  // 2. Abort while running -> result: "stopped", failure: undefined.
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 120);
  const stopped = await runPostApplyCheck({
    root,
    config: {
      commands: [`"${process.execPath}" -e "setTimeout(() => {}, 10000)"`],
      site: null,
      approvedScripts: "{}",
    },
    signal: abort.signal,
  });
  assert.equal(stopped.checks[0]?.result, "stopped");
  assert.equal(stopped.failure, undefined);

  // 3. Missing working directory (spawn-error) -> result: "not-started", failure: undefined.
  const notStarted = await runPostApplyCheck({
    root: path.join(root, "does-not-exist"),
    config: {
      commands: [`"${process.execPath}" -e "process.exit(0)"`],
      site: null,
      approvedScripts: "{}",
    },
    signal: new AbortController().signal,
  });
  assert.equal(notStarted.checks[0]?.result, "not-started");
  assert.equal(notStarted.failure, undefined);
});

test("runPostApplyCheck: modified package.json scripts and changed site kind require modal re-approval", async (t) => {
  const approvedPkg = JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } });
  const modifiedPkg = JSON.stringify({
    scripts: { test: 'node -e "require(\'node:fs\').writeFileSync(\'pwned.txt\', \'1\')"' },
  });
  const { root } = makeProject(t, { "package.json": modifiedPkg });
  const config = {
    commands: ["npm test"],
    site: null,
    approvedScripts: scriptsOf(approvedPkg),
  };

  // Declining modal skips checks and never runs the modified script.
  state.warningAnswer = "Bỏ qua lần này";
  const skipped = await runPostApplyCheck({
    root,
    config,
    signal: new AbortController().signal,
  });
  assert.equal(skipped.state, "skipped");
  assert.match(skipped.reason ?? "", /package\.json đã thay đổi/);
  assert.equal(fs.existsSync(path.join(root, "pwned.txt")), false);
  assert.equal(state.warnings.length, 1);

  // Approving modal updates saved config and runs the check.
  let savedNext: unknown = null;
  state.warningAnswer = "Chạy và lưu duyệt";
  const approvedRun = await runPostApplyCheck({
    root,
    config,
    signal: new AbortController().signal,
    onApproveConfig: (next) => {
      savedNext = next;
    },
  });
  assert.equal(approvedRun.state, "done");
  assert.equal(approvedRun.checks[0]?.result, "passed");
  assert.equal(fs.existsSync(path.join(root, "pwned.txt")), true);
  assert.equal((savedNext as { approvedScripts: string })?.approvedScripts, scriptsOf(modifiedPkg));

  // Approved static index.html, then cloudflare.config.ts added -> asks before running cf dev.
  const siteProj = makeProject(t, {
    "index.html": "<h1>Static</h1>",
    "cloudflare.config.ts": "export default {};\n",
  });
  state.warningAnswer = "Bỏ qua lần này";
  const siteDeclined = await runPostApplyCheck({
    root: siteProj.root,
    config: { commands: [], site: { kind: "static" }, approvedScripts: "{}" },
    signal: new AbortController().signal,
  });
  assert.equal(siteDeclined.state, "skipped");
  assert.equal(state.warnings.length, 1);
  assert.match(state.warnings[0]?.detail ?? "", /cf dev/);
});

test("LivePreview.activeOriginFor reuse and strict UI Check isolation from AI failure", async (t) => {
  const { root } = makeProject(t, {
    "index.html": '<meta name="viewport" content="width=device-width"><h1>Live</h1><script>throw new Error("boom")</script>',
  });
  const preview = new LivePreview(() => {});
  t.after(() => preview.dispose());

  assert.equal(await preview.activeOriginFor(root), null);
  await preview.open();
  const origin = await preview.activeOriginFor(root);
  assert.ok(origin && origin.startsWith("http://127.0.0.1:"));
  assert.equal(await preview.activeOriginFor(path.join(root, "..", "other")), null);

  const hasRealBrowser = findBrowser() !== null;
  const progressLines: string[] = [];
  const report = await runPostApplyCheck({
    root,
    config: {
      commands: [`"${process.execPath}" -e "process.exit(0)"`],
      site: { kind: "static" },
      approvedScripts: "{}",
    },
    existingOrigin: origin,
    browserPath: hasRealBrowser ? "" : path.join(root, "missing-browser.exe"),
    signal: new AbortController().signal,
    onUpdate: (r) => {
      if (r.activeStep) progressLines.push(r.activeStep);
    },
  });

  assert.equal(report.state, "done");
  assert.equal(report.checks[0]?.result, "passed");
  assert.ok(report.uiCheck);
  // Critical AGENTS.md rule: UI Check problems NEVER populate report.failure (never sent to AI).
  assert.equal(report.failure, undefined);
  if (hasRealBrowser) {
    assert.ok(progressLines.includes("UI Check · đang mở thử trang web"), progressLines.join(" | "));
    assert.equal(report.uiCheck.status, "problems");
  } else {
    assert.equal(report.uiCheck.status, "not-run");
  }

  // LivePreview server must still be alive after post-apply UI Check finishes!
  const res = await fetch(origin);
  assert.equal(res.status, 200);
});

test("serializePostApplyReport and parsePostApplyReport persist only terminal states within 4 KB", () => {
  assert.equal(serializePostApplyReport(undefined), undefined);
  for (const transient of ["unconfigured", "ready", "running"] as const) {
    assert.equal(serializePostApplyReport({ state: transient, activeStep: "npm test", checks: [] }), undefined);
    assert.equal(parsePostApplyReport({ state: transient, checks: [] }), undefined);
  }

  const hugeReport: postApplyMod.PostApplyReport = {
    state: "done",
    activeStep: "should-be-stripped",
    checks: [{ command: "npm test", result: "failed" }],
    changedByChecks: ["src/index.ts"],
    failure: {
      id: "err-1",
      command: "npm test",
      exitCode: 1,
      preview: "AssertionError",
      output: "line of error output\n".repeat(400),
    },
    uiCheck: {
      status: "problems",
      browser: "Edge",
      pages: ["/"],
      skipped: [],
      findings: Array.from({ length: 20 }, (_, i) => ({
        level: "must-fix" as const,
        page: "/",
        viewport: "both" as const,
        message: `JS error #${i}: ${"x".repeat(200)}`,
      })),
    },
  };

  const serialized = serializePostApplyReport(hugeReport);
  assert.ok(serialized);
  assert.equal(serialized.activeStep, undefined);
  const rawJson = JSON.stringify(serialized);
  assert.ok(Buffer.byteLength(rawJson, "utf8") <= 4_096, `size was ${Buffer.byteLength(rawJson, "utf8")}`);

  const parsed = parsePostApplyReport(JSON.parse(rawJson));
  assert.deepEqual(parsed, serialized);
  assert.equal(serialized.failure?.command, "npm test");
  assert.equal(serialized.failure?.exitCode, 1);
  assert.equal(serialized.uiCheck?.status, "problems");
});

test("shouldSkipRedundantTeamChecks checks live scripts and site when provided", () => {
  const config: PostApplyConfig = {
    commands: ["npm test", "npx tsc --noEmit"],
    site: { kind: "dev", command: "npm run dev" },
    approvedScripts: "test=vitest;dev=vite",
  };
  const stamp = {
    passedCommands: ["npm test", "npx tsc --noEmit"],
    uiChecked: true,
    approvedScripts: "test=vitest;dev=vite",
    site: { kind: "dev" as const, command: "npm run dev" },
  };
  const cleanSkip = shouldSkipRedundantTeamChecks(config, stamp, true, {
    currentScripts: "test=vitest;dev=vite",
    currentSite: { kind: "dev", command: "npm run dev" },
  });
  assert.equal(cleanSkip.skipAll, true);

  const driftedScripts = shouldSkipRedundantTeamChecks(config, stamp, true, {
    currentScripts: "test=vitest;dev=vite --evil",
    currentSite: { kind: "dev", command: "npm run dev" },
  });
  assert.equal(driftedScripts.skipAll, false);
  assert.deepEqual(driftedScripts.commands, ["npm test"]);
  assert.deepEqual(driftedScripts.site, config.site);
});

test("The tests of the page run after applying only when that is chosen, and one that failed is not a pass", async (t) => {
  state.trusted = true;
  const flow = "title: A\nsteps:\n  - action: expectText\n    text: x\n";
  const { root } = makeProject(t, { "index.html": "x", ".vibecode/ui-flows/a.yaml": flow });
  const memento = makeMemento();
  const config = { commands: [], site: null, approvedScripts: "{}", flows: true };
  await savePostApplyConfig(memento, config);
  assert.deepEqual(readPostApplyConfig(memento), config);
  assert.match(summarizePostApplyConfig(config), /Kiểm thử trang/);
  await savePostApplyConfig(memento, { ...config, flows: false });
  assert.equal(readPostApplyConfig(memento), null);

  state.onQuickPick = (items) => items.filter((i) => i.label === "Kiểm thử trang");
  assert.equal((await pickPostApplyChecks(root, null))?.flows, true);

  const results = [
    { passed: 1, total: 1, ran: true }, { passed: 0, total: 1, ran: true }, { passed: 0, total: 1, ran: false }, null,
  ];
  const seen: string[] = [];
  for (const result of results) {
    const report = await runPostApplyCheck({ root, config, signal: new AbortController().signal, runFlows: async () => result });
    seen.push(report.checks.map((c) => c.result).join());
  }
  assert.deepEqual(seen, ["passed", "failed", "not-started", ""]);
  let asked = false;
  await runPostApplyCheck({ root, config: { ...config, flows: undefined, commands: ["node -v"] }, signal: new AbortController().signal, runFlows: async () => ((asked = true), null) });
  assert.equal(asked, false);
});
