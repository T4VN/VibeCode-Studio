import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import vm from "node:vm";
import { buildStarterFiles, listStarters, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { checkSite } from "@vibecode/studio-ui";

const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });
const state = {
  root: "", trusted: true, picked: "", typed: undefined as string | undefined, answer: undefined as string | undefined,
  commands: [] as unknown[][], asked: [] as string[], config: new Map<string, unknown>(),
};
const mock: Record<string, unknown> = {
  Uri: { file: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
  Range: class {},
  EventEmitter: class {},
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  WorkspaceEdit: class {
    ops: (() => void)[] = [];
    createFile() {}
    replace(at: { fsPath: string }, _range: unknown, text: string) {
      this.ops.push(() => (fs.mkdirSync(path.dirname(at.fsPath), { recursive: true }), fs.writeFileSync(at.fsPath, text)));
    }
  },
  env: { language: "vi" },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: async (...args: unknown[]) => void state.commands.push(args) },
  window: {
    showOpenDialog: async () => (state.picked ? [uri(state.picked)] : undefined),
    showInputBox: async () => state.typed,
    showWarningMessage: async (text: string) => (state.asked.push(text), state.answer),
    showInformationMessage: async (text: string, ...buttons: string[]) => (state.asked.push([text, ...buttons].join("|")), state.answer),
  },
  workspace: {
    get isTrusted() { return state.trusted; },
    get workspaceFolders() { return state.root ? [{ name: path.basename(state.root), uri: uri(state.root) }] : undefined; },
    getConfiguration: () => ({ get: (key: string) => state.config.get(key), update: async (key: string, v: unknown) => void state.config.set(key, v) }),
    fs: {
      createDirectory: async (at: { fsPath: string }) => void fs.mkdirSync(at.fsPath, { recursive: true }),
      stat: async (at: { fsPath: string }) => fs.statSync(at.fsPath),
      readFile: async (at: { fsPath: string }) => fs.readFileSync(at.fsPath),
      writeFile: async (at: { fsPath: string }, data: Uint8Array) => (fs.mkdirSync(path.dirname(at.fsPath), { recursive: true }), fs.writeFileSync(at.fsPath, data)),
    },
    applyEdit: async (edit: { ops: (() => void)[] }) => (edit.ops.forEach((op) => op()), true),
    openTextDocument: async () => {
      throw new Error("new");
    },
    textDocuments: [],
  },
};
Object.assign(globalThis, { startersMock: mock });
registerHooks({
  resolve: (name, context, next) =>
    name === "vscode"
      ? { url: `data:text/javascript,${encodeURIComponent(Object.keys(mock).map((k) => `export const ${k} = globalThis.startersMock.${k};`).join("\n"))}`, shortCircuit: true }
      : next(name, context),
});
const SRC = "../packages/vscode-extension/src";
const { isEmptyFolder, ProjectStarters } = await import(`${SRC}/project-starters.ts`);
const { checkMachine, nodeState } = await import(`${SRC}/machine-check.ts`);
const { locateNodeBinary } = await import(`${SRC}/automation/n8n-runtime.ts`);
const { isShortRequest } = await import(`${SRC}/clarify.ts`);

const VIETNAMESE = /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i;

test("Starters: every template is complete in both languages, and invents nothing about the owner", () => {
  for (const { id } of listStarters()) {
    for (const lang of ["vi", "en"] as const) {
      const files = buildStarterFiles(id, 'My "<b>" Shop', lang);
      const all = files.map((f) => f.content).join("\n");
      assert.deepEqual(scanFilesForLeakedSecrets(files), []);
      assert.doesNotMatch(all, /<b>"? Shop|wrangler|https?:\/\//, `${id} ${lang}`);
      if (lang === "en") assert.doesNotMatch(all, VIETNAMESE, id);
      for (const f of files.filter((f) => f.path.endsWith(".html"))) assert.ok(f.content.includes(`<html lang="${lang}">`), f.path);
      for (const f of files.filter((f) => f.path.endsWith(".js"))) assert.doesNotThrow(() => new vm.Script(f.content), f.path);
      const names = new Set(files.map((f) => f.path));
      for (const [, link] of all.matchAll(/(?:href|src)="([\w./-]+)"/g)) assert.ok(names.has(link.replace(/^\//, "")), `${id}: ${link}`);
      if (id !== "react-vite") assert.match(all, /<mark>\[/);
    }
  }
  const shop = buildStarterFiles("online-shop", "Shop", "en");
  const problems = checkSite(shop, "ecommerce").findings.filter((f) => f.level === "problem").map((f) => f.message);
  assert.equal(problems.length, 2, "only robots.txt and sitemap.xml, which need the address of the site");
  const code = (lang: "vi" | "en") => buildStarterFiles("online-shop", "Shop", lang).find((f) => f.path === "shop.js")!.content;
  assert.match(code("vi"), /CURRENCY = "VND"/);
  assert.match(code("en"), /CURRENCY = "USD"/);
  assert.doesNotMatch(shop[0].content, /\bchecked\b/);
});

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-starters-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  Object.assign(state, { root: "", trusted: true, picked: "", typed: undefined, answer: undefined, commands: [], asked: [], config: new Map() });
  const store = new Map<string, unknown>();
  const memento = { get: (k: string) => store.get(k), update: async (k: string, v: unknown) => void (v === undefined ? store.delete(k) : store.set(k, v)) };
  return { dir, store, starters: () => new ProjectStarters(memento) };
}

test("Starters: without a folder, the wish waits until the new folder is open and trusted", async (t) => {
  const { dir, store, starters } = setup(t);
  fs.writeFileSync(path.join(dir, "photo.jpg"), "x");
  state.picked = dir;
  await starters().create("landing");
  assert.equal(store.size, 0, "no name was given");
  state.typed = "../Tiệm Bánh";
  await starters().create("landing");
  const folder = path.join(dir, "tiem-banh");
  assert.deepEqual(state.commands.at(-1)?.slice(0, 1), ["vscode.openFolder"]);
  assert.equal((state.commands.at(-1)?.[1] as { fsPath: string }).fsPath, folder);
  assert.deepEqual(fs.readdirSync(folder), []);

  // The editor starts again. Another folder leaves it alone.
  state.root = dir;
  await starters().resume();
  assert.equal(store.size, 1);
  Object.assign(state, { root: folder, trusted: false });
  await starters().resume();
  assert.match(state.asked.at(-1)!, /tin cậy/);
  assert.deepEqual([fs.readdirSync(folder).length, store.size], [0, 1]);
  state.trusted = true;
  await starters().resume();
  assert.ok(fs.readFileSync(path.join(folder, "index.html"), "utf8").includes("<title>tiem-banh</title>"));
  assert.ok(fs.existsSync(path.join(folder, ".gitignore")));
  assert.equal(store.size, 0);

  // Too old.
  store.set("vibecode.pendingStarter", { id: "react-vite", folder, at: Date.now() - 2 * 60 * 60_000 });
  await starters().resume();
  assert.ok(!fs.existsSync(path.join(folder, "package.json")) && store.size === 0);
});

test("Starters: an open folder keeps its package.json, and shop rules need a click", async (t) => {
  const { dir, starters } = setup(t);
  state.root = dir;
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  await starters().create("react-vite");
  assert.equal(fs.readFileSync(path.join(dir, "package.json"), "utf8"), "{}");
  assert.ok(fs.existsSync(path.join(dir, "src", "App.tsx")));
  state.answer = "Giữ tệp cũ";
  await starters().create("online-shop");
  assert.match(state.asked.at(-1)!, /Bật quy tắc cửa hàng/);
  assert.equal(state.config.size, 0);
  state.answer = "Ghi đè";
  await starters().create("landing");
  assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /styles\.css/);
});

test("Starters: which folder counts as empty", (t) => {
  const { dir } = setup(t);
  for (const name of [".git", ".vscode"]) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, "README.md"), "");
  assert.equal(isEmptyFolder(dir), true);
  fs.writeFileSync(path.join(dir, "main.py"), "");
  assert.equal(isEmptyFolder(dir), false);
  assert.equal(isEmptyFolder(path.join(dir, "nowhere")), false);
});

test("Quick questions: only for a short wish", () => {
  for (const yes of ["làm web bán bánh", "Build a portfolio site"]) assert.equal(isShortRequest(yes), true, yes);
  for (const no of ["", "/remember x", "sửa @src/app.ts", "chạy `npm test`", "Vite là gì?", "a ".repeat(30), "như https://a.example"]) assert.equal(isShortRequest(no), false, no);
});

test("Computer check: versions, and a cf of the project", async (t) => {
  assert.deepEqual(["22.19.0", "24.1.0", "22.14.0", "20.19.0", ""].map(nodeState), ["ready", "ready", "outdated", "outdated", "missing"]);
  const { dir } = setup(t);
  const tools = await checkMachine(path.join(dir, "no-browser.exe"));
  assert.deepEqual(tools.map((tool: { id: string }) => tool.id), ["node", "git", "cf", "browser"]);
  const inUse = spawnSync(locateNodeBinary(), ["--version"], { encoding: "utf8" }).stdout.trim().slice(1);
  assert.equal(tools[0].found, inUse, "the one on PATH, which can be another than the one of this test");
  assert.equal(tools[3].state, "missing");
  assert.deepEqual(fs.readdirSync(dir), []);
});
