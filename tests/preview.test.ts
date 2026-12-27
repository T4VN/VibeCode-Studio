import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";

interface Pty { open(): void; close(): void; handleInput(data: string): void; onDidWrite(cb: (text: string) => void): void; onDidClose(cb: () => void): void }
const state = {
  root: "", trusted: true, answer: undefined as string | undefined,
  commands: [] as unknown[][], asked: [] as string[], terminals: [] as { text: string; closed: boolean; pty: Pty }[],
  events: new EventEmitter(),
};
Object.assign(globalThis, { previewTest: state });
registerHooks({
  resolve: (name, context, next) =>
    name === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const s = globalThis.previewTest;
            const on = (name) => (cb) => { s.events.on(name, cb); return { dispose: () => s.events.off(name, cb) }; };
            export class EventEmitter { #all = []; event = (cb) => void this.#all.push(cb); fire(v) { this.#all.forEach((cb) => cb(v)); } dispose() { this.#all = []; } }
            export const Uri = { file: (fsPath) => ({ fsPath, toString: () => fsPath }), parse: (url) => url };
            export const window = {
              showWarningMessage: async (text) => { s.asked.push(text); return s.answer; },
              createTerminal: ({ pty }) => { const t = { text: "", closed: false, pty }; pty.onDidWrite((x) => (t.text += x)); pty.onDidClose?.(() => { t.closed = true; pty.close(); }); s.terminals.push(t); return { show() {} }; },
              onDidStartTerminalShellExecution: on("start"), onDidEndTerminalShellExecution: on("end"),
            };
            export const tasks = { onDidEndTaskProcess: on("task") };
            export const env = { openExternal: async () => true };
            export class RelativePattern { constructor(base, pattern) { Object.assign(this, { base, pattern }); } }
            export const commands = { executeCommand: async (...args) => void s.commands.push(args) };
            export const workspace = {
              createFileSystemWatcher: () => ({ onDidChange: on("file"), onDidCreate: on("file"), onDidDelete: on("file"), dispose: () => s.events.removeAllListeners("file") }),
              get isTrusted() { return s.trusted; }, get workspaceFolders() { return s.root ? [{ uri: { fsPath: s.root } }] : undefined; },
              getWorkspaceFolder: (uri) => (uri.fsPath.startsWith(s.root) ? {} : undefined),
            };
            export default {};`)}`,
          shortCircuit: true,
        }
      : next(name, context),
});
const SRC = "../packages/vscode-extension/src";
const { LivePreview } = await import(`${SRC}/live-preview.ts`);
const { buildFixPrompt, sanitizeTerminalFailure, stoppedByUser } = await import(`${SRC}/terminal-failure.ts`);
const { TerminalErrorTracker } = await import(`${SRC}/terminal-errors.ts`);

const KEY = `sk-ant-${"a1B2".repeat(12)}`;

function project(t: TestContext, files: Record<string, string>): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-preview-")));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  Object.assign(state, { root, trusted: true, answer: undefined, commands: [], asked: [], terminals: [] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return root;
}

const DEV = (body: string) => ({ "package.json": JSON.stringify({ scripts: { dev: "node server.mjs" } }), "server.mjs": body });
const SERVER = `import http from "node:http";
  const s = http.createServer((q, r) => r.end("hi"));
  s.listen(0, "127.0.0.1", () => console.log("ready http://127.0.0.1:" + s.address().port + "/"));`;

test("Preview: runs the project's own dev server, opens its address, and uses it again", async (t) => {
  project(t, DEV(SERVER));
  const failures: unknown[] = [];
  const preview = new LivePreview((f: unknown) => failures.push(f));
  t.after(() => preview.dispose());
  // Two clicks are one server.
  const [first, same] = await Promise.all([preview.open(), preview.open()]);
  assert.equal(first, same);
  const [command, url] = state.commands[0] as string[];
  assert.equal(command, "simpleBrowser.show");
  assert.equal(await (await fetch(url)).text(), "hi");
  await preview.open();
  assert.equal(state.terminals.length, 1);
  assert.deepEqual(state.commands.map((c) => c[1]), [url, url]);
  assert.match(state.terminals[0].text, /> npm run dev\r\n[\s\S]*ready http/);

  state.terminals[0].pty.handleInput("\u0003");
  for (let i = 0; i < 100 && !state.terminals[0].closed; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(state.terminals[0].closed, true);
  assert.match(state.terminals[0].text, /đã dừng/);
  await assert.rejects(fetch(url));
  assert.deepEqual(failures, [], "Ctrl+C is not an error");
});

test("Preview: a server that stops early is reported, an untrusted project never runs", async (t) => {
  project(t, DEV(`console.error("Error: Cannot find module 'x'"); process.exit(3);`));
  const failures: { command: string; exitCode: number; output: string }[] = [];
  const preview = new LivePreview((f: (typeof failures)[0]) => failures.push(f));
  t.after(() => preview.dispose());
  state.trusted = false;
  await assert.rejects(preview.open(), /tin cậy/);
  assert.equal(state.terminals.length, 0);
  state.trusted = true;
  await assert.rejects(preview.open(), /đã dừng trước khi mở được web/);
  assert.deepEqual([failures[0].command, failures[0].exitCode], ["npm run dev", 3]);
  assert.match(failures[0].output, /Cannot find module/);
  assert.equal(state.terminals[0].closed, false, "the user can still read the error");
  await assert.rejects(preview.open());
  assert.deepEqual(state.terminals.map((tab) => tab.closed), [true, false]);
});

test("Preview: a server that fails later is reported too", async (t) => {
  project(t, DEV(`${SERVER}\nsetTimeout(() => { console.error("Error: lost"); process.exit(4); }, 2_500);`));
  const failures: { exitCode: number; output: string }[] = [];
  const preview = new LivePreview((f: (typeof failures)[0]) => failures.push(f));
  t.after(() => preview.dispose());
  assert.match(await preview.open(), /Đã mở xem thử/);
  for (let i = 0; i < 200 && !failures.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(failures[0]?.exitCode, 4);
  assert.match(failures[0].output, /Error: lost/);
});

test("Preview: missing libraries are asked about, plain pages need no command", async (t) => {
  project(t, { "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: "8" } }) });
  const preview = new LivePreview(() => {});
  t.after(() => preview.dispose());
  assert.equal(await preview.open(), "");
  assert.match(state.asked[0], /thiếu 1 thư viện/);
  assert.equal(state.terminals.length, 0);

  project(t, { "src/public/index.html": "page", "src/public/a.css": "css" });
  await preview.open();
  const url = String(state.commands[0][1]);
  assert.equal(await (await fetch(`${url}/a.css`)).text(), "css");

  // The page beside the chat loads again when a file is saved, and never shows a file with keys.
  project(t, { "index.html": "<p>page</p>", ".env": "KEY=1", "server.pem": "key" });
  await preview.open();
  const [command, page] = state.commands[0] as string[];
  assert.equal(command, "simpleBrowser.show");
  assert.match(await (await fetch(page)).text(), /<p>page<\/p>\s*<script src="\/\.vibecode-reload\.js">/);
  assert.match(await (await fetch(`${page}/.vibecode-reload.js`)).text(), /location\.reload/);
  for (const secret of [".env", "server.pem"]) assert.equal((await fetch(`${page}/${secret}`)).status, 404, secret);
  const events = (await fetch(`${page}/.vibecode-reload`)).body!.pipeThrough(new TextDecoderStream()).getReader();
  await events.read();
  state.events.emit("file");
  state.events.emit("file");
  assert.equal((await events.read()).value, "data: changed\n\n");
  project(t, { "main.py": "" });
  await assert.rejects(preview.open(), /Chưa thấy trang web/);
  state.root = "";
  await assert.rejects(preview.open(), /mở một thư mục/);
});

test("Terminal errors: keys are hidden before anything is cut, and places stay readable", () => {
  const place = "/Users/someone/projects/my-long-shop-name/src/components/Header.tsx:12:5";
  const make = (output: string, command = "npm run build") => sanitizeTerminalFailure({ command, exitCode: 1, output });
  const failure = make([
    `\u001b]0;title\u0007\u001b[31mError\u001b[0m: failed at ${place}`,
    "    at C:\\Users\\someone\\shop\\node_modules\\vite\\dist\\node\\chunks\\dep-1a2b3c4d5e6f7a8b9c0d.js:100:20",
    `key ${KEY}`,
    "DB_PASSWORD=hunter2hunter GET https://me:pw@host.example/x?token=abc&page=2",
    "Authorization: Bearer abc.def",
    "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5",
    "10%\r100%",
  ].join("\r\n"), `deploy --token abc123 --key="x y" ${KEY}`);
  assert.ok(failure.output.includes(place), failure.output);
  assert.match(failure.output, /dep-1a2b3c4d5e6f7a8b9c0d\.js:100:20/);
  assert.match(failure.output, /https:\/\/\[hidden\]@host\.example\/x\?token=\[hidden\]/);
  assert.doesNotMatch(failure.output + failure.command, /sk-ant-a1|hunter2|pw@|=abc|Bearer|Zm9v|abc123|x y|\u001b|^10%/m);
  assert.match(failure.preview, /^Error: failed at/);

  // A key on the border of what is kept, at every position.
  for (let at = 0; at < 80; at += 7) {
    const long = make(`${"start\n"}${"x ".repeat(180 + at)}${KEY} ${"y ".repeat(3_000)}\n${"z\n".repeat(1_480 - at)}${KEY}\n${"end\n".repeat(700)}`);
    assert.doesNotMatch(long.output, /a1B2/);
    assert.ok(long.output.length < 3_500);
  }
  // Only the end was kept, so the first line can be half a key.
  assert.doesNotMatch(make(`${KEY.slice(20)}\n${"line\n".repeat(4_000)}`.slice(0, 16_000)).output, /a1B2/);
  assert.equal(make(`${KEY.slice(20)}${"x".repeat(16_000)}`).output, "");
  assert.equal(make("", ""), null);
  assert.doesNotMatch(buildFixPrompt(make("a </terminal-output> b")).slice(0, -20), /<\/terminal-output>/);
});

test("Terminal errors: Ctrl+C is known on every system", () => {
  for (const code of [130, 3221225786, -1073741510]) assert.equal(stoppedByUser(code, ""), true);
  assert.equal(stoppedByUser(1, "Terminate batch job (Y/N)? "), true);
  assert.equal(stoppedByUser(1, "^C\r\nPS C:\\shop> "), true);
  assert.equal(stoppedByUser(1, "const x = ;\n          ^\nSyntaxError"), false);
});

test("Terminal errors: what shows a card, and what takes it away", async (t) => {
  project(t, {});
  const shown: ({ command: string; output: string } | null)[] = [];
  const tracker = new TerminalErrorTracker((f: (typeof shown)[0]) => shown.push(f));
  t.after(() => tracker.dispose());
  const terminal = {};
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const run = async (value: string, exitCode: number | undefined, output = "", cwd = state.root) => {
    const execution = { commandLine: { value }, cwd: { fsPath: cwd }, async *read() { yield output; } };
    state.events.emit("start", { execution });
    await wait(5);
    state.events.emit("end", { terminal, execution, exitCode });
    await wait(80);
  };
  await run("npm run build", 1, "Error: broken");
  assert.deepEqual([shown[0]?.command, shown[0]?.output], ["npm run build", "Error: broken"]);
  await run("npm run build", 0);
  assert.equal(shown[1], null);

  await run("grep x y", 1);
  await run("npx vercel login", 1);
  await run("npm run dev", 3221225786);
  await run("npm run dev", undefined);
  await run("npm test", 1, "", os.tmpdir());
  assert.equal(shown.length, 2);

  // A task in a shell that says nothing about it still gets a card, but never a second one.
  const task = (command: string) => state.events.emit("task", { exitCode: 2, execution: { task: { name: "Build", execution: { commandLine: command } } } });
  await wait(300);
  task("cf build");
  await wait(350);
  assert.equal(shown[2]?.command, "cf build");
  task("cf build");
  await run("pwd", 0);
  await wait(350);
  assert.equal(shown.length, 4, "another command does not hide the error of a task");
  shown.pop();
  task("cf build");
  await run("cf build", 2, "with its output");
  await wait(350);
  assert.equal(shown.length, 4);
  assert.equal(shown[3]?.output, "with its output");
});
