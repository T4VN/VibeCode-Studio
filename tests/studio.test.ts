import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-studio-"));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });
type Uri = ReturnType<typeof uri>;
const noop = () => ({ dispose() {} });
const config: Record<string, unknown> = { uiLanguage: "vi" };
const commands: unknown[][] = [];
interface Panel {
  html: string;
  posted: { type: string; parts: Record<string, string>; facts: { screen: string }; text?: string }[];
  say(message: object): void;
}
let panels: Panel[] = [];
const workspace: Record<string, unknown> = {
  isTrusted: true,
  workspaceFolders: undefined,
  textDocuments: [],
  asRelativePath: (at: Uri) => at.path,
  getConfiguration: () => ({ get: (key: string, fallback: unknown) => config[key] ?? fallback, inspect: (key: string) => ({ globalValue: config[key] }), update: async () => {} }),
  createFileSystemWatcher: () => ({ onDidChange: noop, onDidCreate: noop, onDidDelete: noop, dispose() {} }),
  findFiles: async () => [],
  openTextDocument: async (at: Uri) => ({ uri: at, isDirty: false, lineCount: 0, getText: () => fs.readFileSync(at.fsPath, "utf8"), save: async () => true }),
  applyEdit: async (edit: { ops: (() => void)[] }) => {
    for (const op of edit.ops) op();
    return true;
  },
  fs: {
    readFile: async (at: Uri) => fs.readFileSync(at.fsPath),
    stat: async (at: Uri) => fs.statSync(at.fsPath),
    createDirectory: async (at: Uri) => void fs.mkdirSync(at.fsPath, { recursive: true }),
    writeFile: async (at: Uri, data: Uint8Array) => {
      fs.mkdirSync(path.dirname(at.fsPath), { recursive: true });
      fs.writeFileSync(at.fsPath, data);
    },
  },
};
const mock: Record<string, unknown> = {
  Uri: { file: uri, parse: uri, joinPath: (base: Uri, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
  Range: class {},
  RelativePattern: class {},
  EventEmitter: class { event = noop; fire() {} dispose() {} },
  CodeAction: class {},
  CodeActionKind: { QuickFix: 1 },
  ConfigurationTarget: { Global: 1 },
  ViewColumn: { One: 1, Beside: 2 },
  StatusBarAlignment: { Left: 1 },
  WorkspaceEdit: class {
    ops: (() => void)[] = [];
    createFile(at: Uri, opts?: { contents?: Uint8Array }) {
      this.ops.push(() => {
        fs.mkdirSync(path.dirname(at.fsPath), { recursive: true });
        fs.writeFileSync(at.fsPath, opts?.contents ?? "");
      });
    }
    replace(at: Uri, _range: unknown, text: string) {
      this.ops.push(() => fs.writeFileSync(at.fsPath, text));
    }
  },
  env: { language: "vi", appName: "Vibecode Studio" },
  commands: { executeCommand: async (...args: unknown[]) => void commands.push(args), registerCommand: noop },
  window: {
    tabGroups: { all: [] },
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    showTextDocument: async () => {},
    createWebviewPanel: () => {
      let receive: (message: object) => void = () => {};
      const page: Panel = { html: "", posted: [], say: (message) => receive(message) };
      panels.push(page);
      const webview = {
        options: {},
        set html(value: string) {
          page.html = value;
        },
        postMessage: async (message: never) => void page.posted.push(message),
        onDidReceiveMessage: (listener: typeof receive) => void (receive = listener),
      };
      return { webview, reveal() {}, onDidDispose: noop, dispose() {} };
    },
  },
  workspace,
};
Object.assign(globalThis, { studioVscodeMock: mock });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? { url: `data:text/javascript,${encodeURIComponent(Object.keys(mock).map((key) => `export const ${key} = globalThis.studioVscodeMock.${key};`).join("\n"))}`, shortCircuit: true }
      : next(specifier, context),
});

const load = (file: string) => import(`../packages/vscode-extension/src/studio/${file}`);
const state = await load("studio-state.ts");
const { PendingProjects, folderFor, makeFolder } = await load("new-project.ts");
const { listProjectFiles, readProjectFile } = await load("project-files.ts");
const { forbidsFrames } = await load("studio-preview.ts");
const { startsIn } = await load("index.ts");
const { StudioPanel } = await load("studio-panel.ts");
const { buildStudioHtml, studioParts } = await load("ui/shell.ts");
const { pageColorsCss } = await import("../packages/vscode-extension/src/webview-ui-kit.ts");
const { listStarters } = await import("../packages/deployers/src/index.ts");

const memento = (store = new Map<string, unknown>()) => ({ get: (key: string) => store.get(key), update: async (key: string, value: unknown) => void store.set(key, value) });
const aSecret = ["sk", "ant", "api03", "q8Zr2LkV7nXw4TbY9mCf6HjD3sGpA5eU1oKi"].join("-");
const until = async (ok: () => unknown, what: string) => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`never: ${what}`);
};

test("A wish finds the nearest template and a name for the project", () => {
  for (const [idea, starter] of [
    ["Trang bán cà phê có giỏ hàng", "online-shop"],
    ["Trang giới thiệu về bạn bè của mình", "landing"],
    ["Trang sự kiện thử cà phê, khách đăng ký", "team-event-hub"],
    ["Lịch nội dung để cả nhóm phân công bài viết", "team-content-planner"],
    ["an online store for candles", "online-shop"],
    ["something else", "landing"],
  ]) assert.equal(state.matchStarter(idea), starter, idea);
  assert.equal(state.guessProjectName("làm trang bán cà phê có giỏ hàng, khách đặt món"), "Trang bán cà phê");
  assert.equal(state.guessProjectName("make me a page for my dog with photos"), "Page for my dog");
  assert.ok(state.guessProjectName("..."), "there is always a name");
  assert.equal(state.freeFolderName("Quán Mộc", (f: string) => f === "quan-moc"), "quan-moc-2");
  assert.equal(state.growthOf(false, "passed", false), 1);
  assert.equal(state.growthOf(true, "passed", false), 3);
  assert.equal(state.growthOf(true, "passed", true), 2, "an old result does not count");
});

test("A new project waits for its own folder only, for a while, and once", async () => {
  const pending = new PendingProjects(memento());
  const folder = path.join(temp, "waits");
  const project = { idea: "Trang", name: "Trang", folder, starter: "landing", at: Date.now() };
  await pending.keep(project);
  assert.deepEqual(pending.peek(folder), project);
  assert.equal(pending.peek(path.join(temp, "other")), null);
  assert.equal(pending.peek(undefined), null);
  await pending.forget();
  assert.equal(pending.peek(folder), null);
  await pending.keep({ ...project, at: Date.now() - state.PENDING_MS - 1 });
  assert.equal(pending.peek(folder), null, "too old");
  await pending.keep({ ...project, starter: "../evil" });
  assert.equal(pending.peek(folder)?.starter, null, "only known templates");
  assert.equal(state.holdsSecret(`dùng key ${aSecret}`), true);

  const made = folderFor(temp, "Quán Mộc");
  makeFolder(made);
  assert.equal(path.basename(made), "quan-moc");
  assert.equal(path.basename(folderFor(temp, "Quán Mộc")), "quan-moc-2");
  assert.throws(() => makeFolder(made), "never into a folder that is there");
});

test("The code view shows files of the project, but no secrets and nothing outside", () => {
  const root = path.join(temp, "code");
  fs.mkdirSync(path.join(root, "node_modules", "x"), { recursive: true });
  for (const [file, text] of [["index.html", "<h1>Hi</h1>"], [".env", "A=1"], ["node_modules/x/i.js", "1"], ["big.txt", "x".repeat(300 * 1024)]]) fs.writeFileSync(path.join(root, file), text);
  fs.writeFileSync(path.join(temp, "outside.txt"), "no");
  assert.deepEqual(listProjectFiles(root).sort(), ["big.txt", "index.html"]);
  assert.equal(readProjectFile(root, "index.html"), "<h1>Hi</h1>");
  for (const file of ["../outside.txt", ".env", "big.txt", "none.txt"]) assert.equal(readProjectFile(root, file), null, file);
});

test("A page that forbids frames is found out, and the start screen follows the user's choice", () => {
  assert.equal(forbidsFrames({ "x-frame-options": "DENY" }), true);
  assert.equal(forbidsFrames({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }), true);
  assert.equal(forbidsFrames({ "content-security-policy": "default-src 'self'" }), false);
  assert.equal(startsIn(undefined, undefined, true), "studio", "new user");
  assert.equal(startsIn(undefined, undefined, false), "editor", "someone who knows the app keeps what they know");
  assert.equal(startsIn(undefined, "studio", false), "studio");
  assert.equal(startsIn("editor", "studio", true), "editor", "the setting decides");
});

const baseView = {
  screen: "home", ownApp: true, projectName: "Moc", hasFolder: true, notice: { text: "N", action: "trust", label: "T" }, idea: "<b>x</b>", recent: [{ path: "C:/a", name: "a" }],
  aiReady: false, name: "Moc", folder: "C:/Vibecode/moc", starter: "landing", starters: listStarters(), withAi: false, creating: false,
  ais: ["checking", "missing", "signed-out", "signed-in", "unknown"].map((s) => ({ id: s, name: s, hint: "h", state: s })),
  chat: {
    rows: [{ index: 0, role: "user", html: "hi", files: [] }, { index: 1, role: "assistant", html: "ok", files: [{ path: "a.js", applied: false }, { path: "b.js", applied: true }] }],
    busy: false, steps: [], streamHtml: "", queued: [{ id: "q1", text: "next" }], asks: null, undoIndex: 1, hint: "H",
  },
  preview: { state: "running", origin: "http://127.0.0.1:5000", detail: "" },
  code: { open: false, files: ["a.js"], file: "", text: null },
  check: { state: "idle", stale: false, progress: "", reason: "R", pages: [], findings: [] },
  live: { provider: "cloudflare", secrets: null, rules: null, needsConfig: false, busy: false, started: false },
};
type View = typeof baseView;
const variants = (): View[] => {
  const change = (patch: object) => ({ ...baseView, ...patch }) as View;
  return [
    ...state.STUDIO_SCREENS.map((screen: string) => change({ screen })),
    change({ screen: "name", withAi: true }),
    ...["none", "ask", "starting", "blocked", "failed"].map((s) => change({ screen: "build", preview: { state: s, origin: "", detail: "npm run dev" } })),
    ...["plan", "other", null].map((asks) => change({ screen: "build", aiReady: true, chat: { ...baseView.chat, busy: true, asks }, preview: { ...baseView.preview, state: "none" } })),
    change({ screen: "build", chat: { ...baseView.chat, rows: [] }, code: { open: true, files: ["a.js"], file: "a.js", text: "<script>" } }),
    ...["running", "passed", "problems", "not-run"].flatMap((s) =>
      [true, false].map((stale) => change({ screen: "verify", check: { ...baseView.check, state: s, stale, pages: ["/"], findings: [{ mustFix: true, where: "/", message: "M" }] } })),
    ),
    change({ screen: "live", live: { provider: "github-pages", secrets: { found: 2, unread: false }, rules: { open: 3 }, needsConfig: true, busy: false, started: true } }),
    change({ screen: "live", live: { ...baseView.live, secrets: { found: 0, unread: true }, rules: { open: 0 }, busy: true } }),
  ];
};

test("Every page of Studio: one language, no colours of its own, no markup from the user, a script that parses", () => {
  const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
  for (const lang of ["vi", "en"] as const) {
    config.uiLanguage = lang;
    for (const view of variants()) {
      const html: string = buildStudioHtml({ ...view, starters: listStarters() }, lang);
      assert.doesNotMatch(html.replace(/<script nonce[\s\S]*/, ""), /undefined|\[object|NaN/, view.screen);
      assert.doesNotMatch(html, /<b>x<\/b>/);
      if (lang === "en") assert.doesNotMatch(html, VIETNAMESE, `${view.screen}: ${html.match(VIETNAMESE)?.index}`);
      const css = /<style>([\s\S]*?)<\/style>/.exec(html)![1].replace(pageColorsCss(), "");
      assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![^{]*\{)|\brgba?\(|\bhsla?\(/i);
      const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)![1];
      assert.doesNotThrow(() => new vm.Script(script));
      // The site in the frame can send messages to this page.
      assert.match(script, /if \(e\.origin !== window\.origin\) return;/);
      assert.match(html, /default-src 'none'.*script-src 'nonce-/);
      for (const button of html.match(/<button[^>]*class="[^"]*\bicon\b[^>]*>/g) ?? []) assert.match(button, /aria-label="[^"]+"/);
    }
  }
  config.uiLanguage = "vi";
});

test("Every button of the pages is known to the extension", () => {
  const source = fs.readFileSync(path.resolve("packages/vscode-extension/src/studio/studio-panel.ts"), "utf8");
  const inPage = new Set(["reload"]);
  for (const view of variants())
    for (const html of Object.values(studioParts(view) as Record<string, string>))
      for (const [, action] of html.matchAll(/data-a="([^"]*)"/g)) assert.ok(inPage.has(action) || source.includes(`case "${action}":`), action);
});

function startPanel(global: ReturnType<typeof memento>, folder?: string) {
  workspace.workspaceFolders = folder ? [{ name: path.basename(folder), uri: uri(folder) }] : undefined;
  panels = [];
  const chat = { messages: [], isBusy: false, progress: [], queue: [], streamText: "", resolvePlan: null, clarify: null, pendingMeeting: null, canUndo: () => false, appliedPaths: () => new Set() };
  const sent: string[] = [];
  const app = {
    workspaceState: memento(),
    extensionUri: undefined,
    chats: { current: chat, listen: () => () => {}, send: async (text: string) => void sent.push(text), attaching: Promise.resolve() },
    agents: { statuses: [] as object[], refreshStatuses: async () => {} },
    secrets: { getConfiguredProviders: async () => [] },
    hooks: { beginSaveSuppression: () => () => {} },
    messages: {},
    page: {},
  };
  const site = { onChange: () => () => {}, activeOriginFor: async () => null, isCurrent: () => true, serve: async () => null };
  const layout = { enter: async () => {}, leave: async () => {}, refresh() {} };
  const panel = new StudioPanel(app as never, layout as never, site as never, global as never);
  return { panel, app, sent, page: () => panels[0], last: () => panels[0].posted.filter((m) => m.type === "parts").at(-1) };
}

test("From a wish to a project without any AI: it is made once, in the window of its folder", async () => {
  const global = memento();
  const first = startPanel(global);
  await first.panel.open();
  await until(() => first.page().html, "page");
  first.page().say({ type: "ready" });
  first.page().say({ type: "start", value: `bán cà phê, key ${aSecret}` });
  await until(() => first.last()?.parts["p-said"].includes("khóa bí mật"), "told about the key");
  assert.equal(first.last()!.facts.screen, "home");
  assert.ok(!JSON.stringify(first.page().posted).includes(aSecret), "the key is not shown again");

  first.page().say({ type: "start", value: "Trang giới thiệu quán cà phê" });
  await until(() => first.last()?.facts.screen === "connect", "connect");
  assert.match(first.last()!.parts["p-page"], /Trang giới thiệu quán cà phê/);
  first.page().say({ type: "useTemplate" });
  await until(() => first.last()?.facts.screen === "name", "name");
  // So that the test writes into its own folder.
  (mock.window as Record<string, unknown>).showOpenDialog = async () => [uri(temp)];
  first.page().say({ type: "otherPlace" });
  await until(() => first.last()?.parts["p-page"].includes(path.basename(temp)), "other place");
  first.page().say({ type: "create", value: "Quán Của Tôi" });
  const opened = () => commands.find(([name]) => name === "vscode.openFolder") as [string, Uri, { forceNewWindow: boolean }] | undefined;
  await until(opened, "folder opened");
  const folder = opened()![1].fsPath;
  assert.equal(path.basename(folder), "quan-cua-toi");
  assert.equal(opened()![2].forceNewWindow, false);
  assert.deepEqual(fs.readdirSync(folder), [], "nothing is written before the folder is open");
  first.panel.dispose();

  workspace.isTrusted = false;
  const second = startPanel(global, folder);
  await second.panel.open();
  await until(() => second.page().html, "page");
  second.page().say({ type: "ready" });
  await until(() => second.last()?.parts["p-said"].includes('data-a="trust"'), "asks for trust");
  assert.deepEqual(fs.readdirSync(folder), []);
  workspace.isTrusted = true;
  await Promise.all([second.panel.resume(), second.panel.resume()]);
  assert.ok(fs.readFileSync(path.join(folder, "index.html"), "utf8").includes("Quán Của Tôi"));
  assert.equal(second.panel.hasWork, false);
  fs.rmSync(path.join(folder, "index.html"));
  await second.panel.resume();
  assert.equal(fs.existsSync(path.join(folder, "index.html")), false, "never made twice");

  second.page().say({ type: "send", value: "đổi màu" });
  await until(() => second.last()?.parts["p-said"].includes('data-a="connect"'), "asks for an AI");
  assert.deepEqual(second.sent, []);
  assert.ok(!second.page().posted.some((m) => m.type === "message"), "what was typed stays");
  second.app.agents.statuses.push({ id: "codex", path: "codex", auth: "signed-in" });
  second.page().say({ type: "send", value: "đổi màu" });
  await until(() => second.sent.length, "sent");
  assert.deepEqual(second.sent, ["đổi màu"]);
  second.panel.dispose();
});
