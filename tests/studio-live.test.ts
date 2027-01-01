import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

/** Listeners of the editor's events. */
const on = { end: new Set<(e: object) => void>(), close: new Set<(t: object) => void>(), shell: new Set<(e: object) => void>(), focus: new Set<(e: object) => void>() };
const event = (set: Set<(e: never) => void>) => (listener: (e: never) => void) => (set.add(listener), { dispose: () => void set.delete(listener) });
const fire = (set: Set<(e: never) => void>, e: object): void => [...set].forEach((listener) => listener(e as never));

interface Opened { options: { name: string; cwd?: { fsPath: string }; env?: Record<string, string>; shellPath?: string }; typed: string[]; ran: string[]; terminal: object }
const opened: Opened[] = [];
const asked: { message: string; buttons: string[] }[] = [];
const updates: unknown[][] = [];
const config: Record<string, unknown> = { uiLanguage: "vi" };
/** What a shell does with a command, or null for a shell that tells nothing. */
let shell: ((command: string) => { exitCode?: number; output: string } | "closed") | null = null;
let answer: string | undefined;
let root = "";
const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });

function createTerminal(options: Opened["options"]) {
  const made: Opened = { options, typed: [], ran: [], terminal: {} };
  opened.push(made);
  const shellIntegration = {
    executeCommand(command: string) {
      made.ran.push(command);
      const result = shell!(command);
      const execution = { commandLine: { value: command }, async *read() { if (result !== "closed") yield result.output.slice(0, 20), yield result.output.slice(20); } };
      setTimeout(() => (result === "closed" ? fire(on.close, terminal) : fire(on.end, { terminal, execution, exitCode: result.exitCode })), 5);
      return execution;
    },
  };
  const terminal = { exitStatus: undefined, shellIntegration: undefined as object | undefined, show() {}, dispose() {}, sendText: (text: string) => made.typed.push(text) };
  made.terminal = terminal;
  // It is never there at once.
  if (shell) setTimeout(() => { terminal.shellIntegration = shellIntegration; fire(on.shell, { terminal, shellIntegration }); }, 5);
  return terminal;
}
const ask = async (message: string, _options: object, ...buttons: string[]) => (asked.push({ message, buttons }), answer);
const windowState = { focused: true };
const mock: Record<string, unknown> = {
  Uri: { file: uri, parse: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
  EventEmitter: class {}, Range: class {}, RelativePattern: class {}, WorkspaceEdit: class {}, CodeAction: class {}, CodeActionKind: {}, StatusBarAlignment: {}, ViewColumn: {},
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  env: { language: "vi", appName: "Vibecode Studio" },
  commands: { executeCommand: async () => {}, registerCommand: () => ({ dispose() {} }) },
  ShellExecution: class { command: string; constructor(command: string) { this.command = command; } },
  Task: class { execution: object; constructor(...args: object[]) { this.execution = args[4]; } },
  tasks: (() => {
    const ended = new Set<(e: object) => void>();
    return { onDidEndTask: () => ({ dispose() {} }), onDidEndTaskProcess: event(ended), executeTask: async ({ execution }: { execution: object }) => (setTimeout(() => fire(ended, { execution, exitCode: 0 }), 5), execution) };
  })(),
  window: {
    state: windowState, createTerminal, showInformationMessage: ask, showWarningMessage: ask,
    onDidEndTerminalShellExecution: event(on.end), onDidCloseTerminal: event(on.close), onDidChangeTerminalShellIntegration: event(on.shell), onDidChangeWindowState: event(on.focus),
  },
  workspace: {
    isTrusted: true, textDocuments: [],
    get workspaceFolders() { return root ? [{ name: path.basename(root), uri: uri(root) }] : undefined; },
    getWorkspaceFolder: () => ({ name: "x", uri: uri(root) }),
    findFiles: async () => [],
    getConfiguration: () => ({ get: (key: string) => config[key], inspect: (key: string) => ({ globalValue: config[key] }), update: async (...args: unknown[]) => void (updates.push(args), (config[String(args[0])] = args[1])) }),
  },
};
Object.assign(globalThis, { studioLiveMock: mock });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? { url: `data:text/javascript,${encodeURIComponent(Object.keys(mock).map((key) => `export const ${key} = globalThis.studioLiveMock.${key};`).join("\n"))}`, shortCircuit: true }
      : next(specifier, context),
});
const { githubRepo, readAddress, readOutcome } = await import("../packages/vscode-extension/src/deploy-result.ts");
const { StudioLive, needsConfig } = await import("../packages/vscode-extension/src/studio/studio-live.ts");
const { askForStudio, readStartIn, startsIn } = await import("../packages/vscode-extension/src/studio/start-in.ts");

const memento = (store = new Map<string, unknown>()) => ({ get: (key: string) => store.get(key), update: async (key: string, value: unknown) => void store.set(key, value) }) as never;
function project(t: TestContext, files: Record<string, string>): string {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-live-")));
  const dir = root;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

test("Only an address of the chosen place counts, and only when the command worked", () => {
  const cases: [Parameters<typeof readAddress>[0], string, string][] = [
    ["cloudflare", "Deployed\n  \u001b[36mhttps://moc.acc.workers.dev\u001b[39m\n", "https://moc.acc.workers.dev"],
    ["cloudflare", "https://1a2b.moc.pages.dev then https://moc.pages.dev.", "https://moc.pages.dev"],
    ["cloudflare", "https://workers.dev.evil.com https://evil.com/?a=https://x.workers.dev.evil.com https://a.workers.dev@evil.com https://evilworkers.dev http://a.b.workers.dev", ""],
    ["cloudflare", "https://a.b.workers.dev:8443/ https://u:p@a.b.workers.dev", ""],
    ["cloudflare", "https://moc.vercel.app", ""],
    ["vercel", "Inspect: https://vercel.com/me/moc/x\nProduction: https://moc-1a2b3c-me.vercel.app [2s]\nAliased: https://moc.vercel.app [3s]", "https://moc.vercel.app"],
    ["netlify", "Unique deploy URL: https://65af--moc.netlify.app\nWebsite URL: https://moc.netlify.app", "https://moc.netlify.app"],
    ["netlify", "See https://docs.netlify.com", ""],
  ];
  for (const [provider, output, url] of cases) assert.equal(readAddress(provider, output), url, output);

  const ended = (exitCode: number, output: string) => ({ kind: "ended", exitCode, output }) as const;
  assert.deepEqual(readOutcome("cloudflare", ended(1, "see https://moc.acc.workers.dev\nbroken")), { state: "failed" });
  assert.deepEqual(readOutcome("cloudflare", ended(1, "Error: Not logged in")), { state: "signed-out" });
  assert.deepEqual(readOutcome("vercel", ended(1, "Error: The specified token is not valid. Use `vercel login`")), { state: "signed-out" });
  assert.deepEqual(readOutcome("cloudflare", ended(0, "Deployed to https://shop.example.com")), { state: "unsure", ended: true });
  assert.deepEqual(readOutcome("vercel", { kind: "unknown" }), { state: "unsure", ended: false });
  assert.deepEqual(readOutcome("netlify", { kind: "closed" }), { state: "unsure", ended: false });
  assert.deepEqual(readOutcome("github-pages", ended(0, "https://x.github.io")), { state: "building", nothingNew: false }, "never said to be online");
  assert.deepEqual(readOutcome("github-pages", ended(0, "Everything up-to-date")), { state: "building", nothingNew: true });
  assert.deepEqual(readOutcome("github-pages", ended(128, "Authentication failed")), { state: "failed" });

  for (const remote of ["https://github.com/me/moc.git", "git@github.com:me/moc.git", "ssh://git@github.com/me/moc", "https://user@github.com/me/moc/"]) assert.equal(githubRepo(remote), "me/moc", remote);
  for (const remote of ["https://gitlab.com/me/moc.git", "https://github.com.evil.com/me/moc", "", "C:/me/moc"]) assert.equal(githubRepo(remote), null, remote);
});

test("The way online: what is missing comes first, then how the command ended", async (t) => {
  // The CLI of Vercel is never started here: the shell is one of this test.
  const dir = project(t, { "index.html": "<h1>x</h1>", ".vercel/project.json": "{}", ".vercel/output/static/.vibecode/memory.md": "mine", ".vercel/output/static/index.html": "x" });
  config["deploy.provider"] = "vercel";
  const kept: { url: string }[] = [];
  const live = new StudioLive(() => {}, (online) => kept.push(online));
  const view = () => live.view(dir, kept.at(-1) as never);
  assert.equal(view().step, "deploy");

  const deploy = async (run: typeof shell) => {
    shell = run;
    opened.length = 0;
    const work = live.deploy();
    await tick(1);
    assert.equal(view().busy !== "", true);
    await live.deploy();
    await work;
    assert.equal(view().busy, "");
    return view().outcome;
  };
  assert.deepEqual(await deploy(() => ({ exitCode: 0, output: "Production: https://moc-1-me.vercel.app\nAliased: https://moc.vercel.app\n" })), { state: "done", url: "https://moc.vercel.app" });
  assert.equal(opened.length, 1, "two clicks are one");
  assert.deepEqual(opened[0].ran, ["npx vercel deploy --prebuilt --prod"]);
  assert.equal(opened[0].options.cwd?.fsPath, dir);
  if (process.platform === "win32") assert.match(opened[0].options.shellPath!, /powershell\.exe$/);
  assert.equal(kept[0].url, "https://moc.vercel.app");
  assert.equal(fs.existsSync(path.join(dir, ".vercel/output/static/.vibecode")), false, "notes and tests stay here");
  assert.ok(fs.existsSync(path.join(dir, ".vercel/output/static/index.html")));

  assert.deepEqual(await deploy(() => ({ exitCode: 1, output: "https://moc.vercel.app\nboom" })), { state: "failed" });
  assert.deepEqual(await deploy(() => ({ output: "https://moc.vercel.app" })), { state: "unsure", ended: false }, "a shell without an exit code");
  assert.deepEqual(await deploy(() => "closed"), { state: "unsure", ended: false });
  assert.equal(kept.length, 1);

  assert.deepEqual(await deploy(() => ({ exitCode: 1, output: "Error: Not authenticated" })), { state: "signed-out" });
  assert.equal(view().step, "login");
  shell = () => ({ exitCode: 1, output: "no" });
  await live.login(dir);
  assert.equal(view().step, "login");
  shell = () => ({ exitCode: 0, output: "ok" });
  await live.login(dir);
  assert.deepEqual([view().step, view().outcome, opened.at(-1)!.ran], ["deploy", null, ["npx vercel login"]]);
});

test("A shell that tells nothing still gets the command, and the app says that it does not know", async (t) => {
  project(t, { "index.html": "x", ".vercel/project.json": "{}" });
  config["deploy.provider"] = "vercel";
  shell = null;
  opened.length = 0;
  const live = new StudioLive(() => {}, () => assert.fail("nothing is known to be online"));
  await live.deploy();
  assert.deepEqual(opened[0].typed, ["npx vercel deploy --prebuilt --prod"]);
  assert.deepEqual(live.view(root, undefined).outcome, { state: "unsure", ended: false });
});

test("GitHub Pages: the config, the repository and the commit come before the button that deploys", async (t) => {
  const dir = project(t, { "index.html": "x" });
  config["deploy.provider"] = "github-pages";
  const live = new StudioLive(() => {}, () => {});
  const step = async () => (await live.lookAtTools(dir), live.view(dir, undefined).step);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" });
  assert.equal(await step(), "config");
  fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".github", "workflows", "deploy.yml"), "x");
  assert.equal(await step(), "github");
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/me/moc.git");
  assert.equal(await step(), "commit");
  assert.equal(live.view(dir, undefined).changed, 2);
  git("add", "-A");
  git("commit", "-qm", "x");
  fs.writeFileSync(path.join(dir, ".env"), "KEY=1");
  assert.equal(await step(), "deploy", "nobody is asked to add a file with keys");
  assert.equal(live.actionsPage, "https://github.com/me/moc/actions");
  git("mv", "index.html", "home.html");
  assert.equal(await step(), "commit");
  assert.equal(live.view(dir, undefined).changed, 1, "a file with a new name is one file");
  git("mv", "home.html", "index.html");
  assert.equal(await step(), "deploy");
  shell = () => ({ exitCode: 0, output: "main -> main" });
  await live.deploy();
  assert.deepEqual(live.view(dir, undefined).outcome, { state: "building", nothingNew: false });

  // Plain files need the config of the app on Cloudflare too. A project with a build does not.
  assert.equal(needsConfig(dir, "cloudflare"), true);
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  assert.equal(needsConfig(dir, "cloudflare"), false);
  assert.equal(needsConfig(dir, "vercel"), false);
});

test("Who had the app before is asked once, when they look at the window, and can change it later", async () => {
  assert.equal(startsIn(undefined, undefined, false), "ask");
  const ask = async (choice: string | undefined, store = new Map<string, unknown>()) => {
    delete config.startIn;
    asked.length = updates.length = 0;
    answer = choice;
    let opens = 0;
    await askForStudio(memento(store), async () => void opens++);
    return { opens, store, startIn: config.startIn, asked: asked.length };
  };
  const yes = await ask("Dùng giao diện mới");
  assert.deepEqual([yes.opens, yes.startIn, yes.asked], [1, "studio", 1]);
  assert.deepEqual(updates, [["startIn", "studio", 1]]);
  assert.equal((await ask("Dùng giao diện mới", yes.store)).asked, 0, "once");
  const no = await ask("Giữ giao diện cũ");
  assert.deepEqual([no.opens, no.startIn], [0, "editor"]);
  const closed = await ask(undefined);
  assert.deepEqual([closed.opens, closed.startIn, readStartIn(memento(closed.store))], [0, undefined, "editor"]);

  // Two windows at the start: the one behind asks when it is in front, and then finds the answer.
  windowState.focused = false;
  const store = new Map<string, unknown>();
  const behind = ask("Dùng giao diện mới", store);
  await tick();
  assert.equal(asked.length, 0);
  store.set("vibecode.startIn.v1", "editor");
  fire(on.focus, { focused: true });
  assert.equal((await behind).asked, 0);
  windowState.focused = true;
});
