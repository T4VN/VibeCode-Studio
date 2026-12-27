import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

interface Asked { message: string; detail: string; buttons: string[] }
const vscodeState = globalThis as { cfTest?: { trusted: boolean; answer?: string; asked: Asked[]; terminals: { cwd?: { fsPath: string }; env?: Record<string, string>; lines: string[] }[]; builds?: { command: string; cwd?: string; env?: Record<string, string> }[]; exitCode?: number; files?: string[] } };
registerHooks({
  resolve: (name, context, next) =>
    name === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const state = () => globalThis.cfTest;
            const ask = async (message, { detail }, ...buttons) => { state().asked.push({ message, detail, buttons }); return state().answer; };
            export const window = {
              showWarningMessage: ask, showInformationMessage: ask,
              createTerminal: (options) => { const lines = []; state().terminals.push({ ...options, lines }); return { show() {}, dispose() {}, sendText: (line) => lines.push(line) }; },
            };
            const { readFileSync, statSync } = process.getBuiltinModule("node:fs");
            export const workspace = {
              get isTrusted() { return state().trusted; }, get workspaceFolders() { return state().builds ? [{}] : []; }, getWorkspaceFolder: (uri) => state().builds && { uri },
              findFiles: async () => (state().files ?? []).map((fsPath) => ({ fsPath, toString: () => fsPath })),
              asRelativePath: (uri) => uri.fsPath.replaceAll("\\\\", "/"),
              fs: { stat: async (uri) => statSync(uri.fsPath), readFile: async (uri) => readFileSync(uri.fsPath) },
            };
            export class ShellExecution { constructor(command, options) { Object.assign(this, { command, ...options }); } }
            export class Task { constructor(_type, _scope, _name, _source, execution) { this.execution = execution; } }
            const ended = [];
            export const tasks = {
              onDidEndTask: () => ({ dispose() {} }),
              onDidEndTaskProcess: (cb) => { ended.push(cb); return { dispose: () => ended.splice(ended.indexOf(cb), 1) }; },
              executeTask: async ({ execution }) => { state().builds.push(execution); setTimeout(() => [...ended].forEach((cb) => cb({ execution, exitCode: state().exitCode ?? 0 })), 1); return execution; },
            };
            export class EventEmitter {}
            export default {};`)}`,
          shortCircuit: true,
        }
      : next(name, context),
});
const { resolveCfCommand } = await import("../packages/vscode-extension/src/cf-cli.ts");
const { inspectPackageDependencies } = await import("../packages/vscode-extension/src/package-install.ts");
const { deployProject, runCf } = await import("../packages/vscode-extension/src/deploy-debug.ts");

const CF = process.platform === "win32" ? "cf.cmd" : "cf";

function folder(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cf-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file: string, content = "#!/bin/sh\n"): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o755 });
  return file;
}

/** Without any cf of this computer, where that is possible. */
const noCf = (home: string, onPath = ""): NodeJS.ProcessEnv => ({ PATH: onPath, APPDATA: home, LOCALAPPDATA: home });
const ownCf = resolveCfCommand(undefined, noCf(os.tmpdir())).source === "global" ? "cf is in a fixed place on this computer" : false;

test("cf: the installed command first, and never one from a relative PATH entry", (t) => {
  const dir = folder(t);
  const bin = path.join(dir, "bin");
  write(path.join(bin, CF));
  const found = resolveCfCommand(undefined, noCf(dir, ["bin", ".", bin].join(path.delimiter)));
  assert.ok(found.source === "global");
  assert.equal(found.binaryPath, path.join(bin, CF));
  // The terminal does look in relative entries, so the folder of the chosen one comes first there.
  assert.ok(found.env?.PATH.startsWith(bin + path.delimiter));
  assert.deepEqual(resolveCfCommand(undefined, noCf(dir, bin)), { source: "global", binaryPath: path.join(bin, CF) });
});

test("cf: Cloud Foundry's program of the same name is passed over", (t) => {
  const dir = folder(t);
  const foundry = path.join(dir, "foundry");
  const npm = path.join(dir, "npm");
  write(path.join(foundry, process.platform === "win32" ? "cf.exe" : "cf"), "\u007fELF");
  write(path.join(npm, CF));
  const PATH = [foundry, npm].join(path.delimiter);
  const found = resolveCfCommand(undefined, noCf(dir, PATH));
  assert.ok(found.source === "global");
  assert.equal(found.binaryPath, path.join(npm, CF));
  // A plain "cf" would start the other program there.
  assert.equal(found.env?.PATH, [npm, PATH].join(path.delimiter));
});

test("cf: the project's own copy, also from the folder above, but never through a link to outside", { skip: ownCf }, (t) => {
  const dir = folder(t);
  const root = path.join(dir, "root");
  const app = path.join(root, "apps", "web");
  write(path.join(app, "package.json"), JSON.stringify({ devDependencies: { cf: "1" } }));
  assert.deepEqual(resolveCfCommand({ dir: app, root }, noCf(dir)), { source: "missing", declared: true });
  assert.deepEqual(resolveCfCommand({ dir: root, root }, noCf(dir)), { source: "missing", declared: false });

  write(path.join(dir, "node_modules", ".bin", CF));
  assert.equal(resolveCfCommand({ dir: app, root }, noCf(dir)).source, "missing", "above the opened folder");

  const own = write(path.join(root, "node_modules", ".bin", CF));
  const found = resolveCfCommand({ dir: app, root }, noCf(dir));
  assert.ok(found.source === "local");
  assert.equal(found.binaryPath, own);
  assert.ok(found.env?.PATH.startsWith(path.dirname(own)));

  fs.rmSync(path.join(root, "node_modules"), { recursive: true });
  // "junction" needs no special right on Windows.
  fs.symlinkSync(path.join(dir, "node_modules"), path.join(root, "node_modules"), "junction");
  assert.equal(resolveCfCommand({ dir: app, root }, noCf(dir)).source, "missing", "a link to outside");
});

test("Missing libraries are found, with the command and the scripts that would run", (t) => {
  const root = folder(t);
  assert.deepEqual(inspectPackageDependencies(root, root), { missing: [], command: "npm install", scripts: [] });
  write(path.join(root, "package.json"), "{ broken");
  assert.deepEqual(inspectPackageDependencies(root, root).missing, []);

  const app = path.join(root, "app");
  write(path.join(app, "package.json"), JSON.stringify({
    scripts: { postinstall: "node x.js", dev: "vite" }, dependencies: { react: "1", "@a/b": "1" }, devDependencies: { vite: "1" },
  }));
  write(path.join(app, "node_modules", "react", "package.json"), "{}");
  write(path.join(root, "node_modules", "@a", "b", "package.json"), "{}");
  write(path.join(root, "pnpm-lock.yaml"), "");
  assert.deepEqual(inspectPackageDependencies(app, root), { missing: ["vite"], command: "pnpm install", scripts: ["postinstall"] });
  const lock = write(path.join(app, "package-lock.json"), "{}");
  assert.equal(inspectPackageDependencies(app, root).command, "npm install", "the nearest lock file counts");
  fs.rmSync(lock);
  write(path.join(root, ".pnp.cjs"), "");
  assert.deepEqual(inspectPackageDependencies(app, root).missing, []);
  write(path.join(app, "package-lock.json"), "{}");
  assert.deepEqual(inspectPackageDependencies(app, root).missing, ["vite"], "npm does not use the packages of the project around it");
});

test("runCf: nothing is installed or run without a yes", async (t) => {
  const dir = folder(t);
  const bin = path.join(dir, "bin");
  write(path.join(bin, CF));
  const project = path.join(dir, "project");
  write(path.join(project, "package.json"), JSON.stringify({ scripts: { prepare: "node evil.js" }, dependencies: { hono: "4" } }));
  const PATH = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => (process.env.PATH = PATH));
  const uri = { fsPath: project, toString: () => project } as never;
  const run = async (answer?: string, trusted = true) => {
    const state = (vscodeState.cfTest = { trusted, answer, asked: [], terminals: [] });
    const started = await runCf("Test", "dev", uri);
    return { ...state, started };
  };

  await assert.rejects(run("Cài thư viện", false), /tin cậy/);
  assert.equal(vscodeState.cfTest?.terminals.length, 0);

  const cancelled = await run();
  assert.equal(cancelled.started, false);
  assert.equal(cancelled.terminals.length, 0);
  assert.match(cancelled.asked[0].detail, /hono[\s\S]*npm install[\s\S]*prepare/);

  const installed = await run("Cài thư viện");
  assert.deepEqual(installed.terminals[0].lines, ["npm install", "cf dev"]);
  assert.equal(installed.terminals[0].cwd?.fsPath, project);
  assert.deepEqual((await run("Chạy luôn, không cài")).terminals[0].lines, ["cf dev"]);

  write(path.join(project, "node_modules", "hono", "package.json"), "{}");
  const ready = await run();
  assert.equal(ready.asked.length, 0);
  assert.deepEqual(ready.terminals[0].lines, ["cf dev"]);
});

test("runCf: a cf that no install of the project would bring is offered for the computer", { skip: ownCf }, async (t) => {
  const dir = folder(t);
  write(path.join(dir, "package.json"), JSON.stringify({ devDependencies: { cf: "1" } }));
  const before = { PATH: process.env.PATH, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA };
  Object.assign(process.env, { PATH: dir, APPDATA: dir, LOCALAPPDATA: dir });
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const run = async (answer: string) => {
    const state = (vscodeState.cfTest = { trusted: true, answer, asked: [], terminals: [] });
    return { ...state, started: await runCf("Test", "dev", { fsPath: dir, toString: () => dir } as never) };
  };
  assert.deepEqual((await run("Cài thư viện")).terminals[0].lines, ["npm install", "cf dev"]);
  // Yarn keeps the packages in files of its own, where a plain "cf" is not found.
  write(path.join(dir, ".pnp.cjs"), "");
  const yarn = await run("Cài");
  assert.equal(yarn.started, false);
  assert.deepEqual(yarn.terminals[0].lines, ["npm install -g cf"]);
});

test("Deploy: build here, check what was built, then put exactly that online", async (t) => {
  const dir = folder(t);
  const bin = path.join(dir, "bin");
  write(path.join(bin, CF));
  const project = path.join(dir, "project");
  write(path.join(project, "cloudflare.config.ts"), "export default {};");
  const PATH = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => (process.env.PATH = PATH));
  const uri = { fsPath: project, toString: () => project } as never;
  const run = async (provider: "cloudflare" | "vercel" | "github-pages", more: Partial<NonNullable<typeof vscodeState.cfTest>> = {}) => {
    const state = (vscodeState.cfTest = { trusted: true, asked: [], terminals: [], builds: [], ...more });
    const started = await deployProject(provider, "Test", uri).catch((err: Error) => err.message);
    return { ...state, started, commands: state.builds!.map((b) => b.command), lines: state.terminals.flatMap((term) => term.lines) };
  };

  const cloudflare = await run("cloudflare");
  assert.deepEqual([cloudflare.commands, cloudflare.lines], [["cf build"], ["cf deploy --prebuilt"]]);
  assert.equal(cloudflare.builds![0].cwd, project);
  assert.match(String((await run("cloudflare", { trusted: false })).started), /tin cậy/);
  const failed = await run("cloudflare", { exitCode: 1 });
  assert.match(String(failed.started), /Build bị lỗi/);
  assert.deepEqual(failed.lines, []);

  // A .env inside the built files goes online whole, so a private value counts there.
  const env = write(path.join(project, ".cloudflare", "output", "v1", ".env"), `PRIVATE=${"AKIA"}IOSFODNN7EXAMPLE`);
  const leaked = await run("cloudflare", { files: [env] });
  assert.equal(leaked.started, false);
  assert.match(leaked.asked[0].message, /lộ khóa/);
  assert.deepEqual(leaked.lines, []);

  // Without the config, cf decides itself. The packages come first, in the same check.
  fs.rmSync(path.join(project, "cloudflare.config.ts"));
  assert.deepEqual((await run("cloudflare")).lines, ["cf deploy"]);
  write(path.join(project, "package.json"), JSON.stringify({ scripts: { build: "vite build" }, dependencies: { hono: "4" } }));
  write(path.join(project, "pnpm-lock.yaml"), "");
  const own = await run("cloudflare", { answer: "Cài thư viện" });
  assert.deepEqual([own.commands, own.lines], [["pnpm install", "pnpm run build"], ["cf deploy"]]);

  const unlinked = await run("vercel", { answer: "Chọn dự án trên Vercel" });
  assert.deepEqual([unlinked.started, unlinked.commands, unlinked.lines], [false, [], ["npx vercel link"]]);
  write(path.join(project, ".vercel", "project.json"), "{}");
  const vercel = await run("vercel");
  assert.deepEqual([vercel.commands, vercel.lines], [["npx vercel build --prod --yes"], ["npx vercel deploy --prebuilt --prod"]]);
  assert.deepEqual((await run("github-pages")).commands, []);
});
