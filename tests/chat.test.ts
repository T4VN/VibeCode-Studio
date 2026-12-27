import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

/** VS Code with real files, for whole conversations with a pretended AI. */
const noop = () => ({ dispose() {} });
const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath, toString: () => fsPath });
type Uri = ReturnType<typeof uri>;
interface Edit { ops: (() => void)[] }

const config = new Map<string, unknown>();
const docs: { uri: Uri; isDirty: boolean; text: string }[] = [];
const warnings: string[] = [];
let answer: (buttons: string[]) => string | undefined = () => undefined;
let provider: { resolveWebviewView(view: unknown): void } | null = null;
let root = "";

const ask = async (text: string, ...rest: unknown[]) => {
  warnings.push(text);
  return answer(rest.filter((r): r is string => typeof r === "string"));
};
const mock: Record<string, unknown> = {
  Uri: { file: uri, parse: (text: string) => uri(text), joinPath: (base: Uri, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)), from: (o: { path: string }) => uri(o.path) },
  Range: class {},
  WorkspaceEdit: class {
    ops: (() => void)[] = [];
    createFile(at: Uri, opts: { contents: Uint8Array }) {
      this.ops.push(() => fs.writeFileSync(at.fsPath, opts.contents));
    }
    replace(at: Uri, _range: unknown, text: string) {
      this.ops.push(() => Object.assign(docs.findLast((d) => d.uri.fsPath === at.fsPath) ?? {}, { text, isDirty: true }));
    }
  },
  EventEmitter: class { event = noop; fire() {} dispose() {} },
  CodeAction: class {},
  CodeActionKind: { QuickFix: 1 },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  ProgressLocation: { Notification: 1 },
  QuickPickItemKind: { Separator: -1 },
  StatusBarAlignment: { Right: 2 },
  ViewColumn: { Active: -1, One: 1 },
  authentication: { registerAuthenticationProvider: noop, getSession: async () => undefined },
  commands: { registerCommand: noop, executeCommand: async () => undefined },
  debug: {},
  env: { language: "vi", appName: "Test", uriScheme: "vscode", clipboard: {} },
  extensions: { getExtension: () => undefined, onDidChange: noop },
  languages: { registerCodeActionsProvider: noop, getDiagnostics: () => [] },
  tasks: { onDidEndTask: noop, onDidEndTaskProcess: noop },
  window: {
    tabGroups: { all: [] },
    registerWebviewViewProvider: (id: string, p: typeof provider) => {
      if (id === "vibecode.sidebarView") provider = p;
      return noop();
    },
    registerWebviewPanelSerializer: noop,
    registerUriHandler: noop,
    onDidChangeActiveTextEditor: noop,
    onDidCloseTerminal: noop,
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    showInformationMessage: ask,
    showWarningMessage: ask,
    showErrorMessage: ask,
  },
  workspace: {
    isTrusted: true,
    get workspaceFolders() {
      return [{ name: "demo", uri: uri(root) }];
    },
    textDocuments: docs,
    getWorkspaceFolder: (u: Uri) => (path.relative(root, u.fsPath).startsWith("..") ? undefined : { uri: uri(root) }),
    asRelativePath: (u: Uri) => path.relative(root, u.fsPath).replaceAll("\\", "/"),
    getConfiguration: (section: string) => ({
      get: (key: string) => config.get(`${section}.${key}`),
      update: async (key: string, value: unknown) => void config.set(`${section}.${key}`, value),
    }),
    onDidChangeConfiguration: noop,
    onDidChangeWorkspaceFolders: noop,
    registerTextDocumentContentProvider: noop,
    findFiles: async () => fs.readdirSync(root, { recursive: true, encoding: "utf8" }).map((f) => uri(path.join(root, f))).filter((u) => fs.statSync(u.fsPath).isFile()),
    openTextDocument: async (at: Uri) => {
      const doc = {
        uri: at,
        isDirty: false,
        text: fs.readFileSync(at.fsPath, "utf8"),
        getText: () => doc.text,
        positionAt: (offset: number) => offset,
        save: async () => {
          fs.writeFileSync(at.fsPath, doc.text);
          doc.isDirty = false;
          return true;
        },
      };
      docs.push(doc);
      return doc;
    },
    applyEdit: async (edit: Edit) => {
      edit.ops.forEach((op) => op());
      return true;
    },
    fs: {
      readFile: async (at: Uri) => fs.readFileSync(at.fsPath),
      stat: async (at: Uri) => fs.statSync(at.fsPath),
      writeFile: async (at: Uri, data: Uint8Array) => fs.writeFileSync(at.fsPath, data),
      delete: async (at: Uri) => fs.rmSync(at.fsPath),
    },
  },
};
Object.assign(globalThis, { chatVscodeMock: mock });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(
            Object.keys(mock).map((key) => `export const ${key} = globalThis.chatVscodeMock.${key};`).join("\n"),
          )}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});
const SRC = "../packages/vscode-extension/src";
const { activate, deactivate } = await import(`${SRC}/extension.ts`);
const { askInTurn, inTurnOf } = await import(`${SRC}/chat-session.ts`);
const { suggestChecks } = await import(`${SRC}/agents/agent-controller.ts`);
const { buildNotifyCommand } = await import(`${SRC}/notify.ts`);
const { readProjectRulesPrompt } = await import(`${SRC}/agents/project-memory.ts`);
const { UNDO_LIMITS, UndoStore } = await import(`${SRC}/agents/undo-store.ts`);
const { WorkspaceCopy } = await import(`${SRC}/agents/workspace-copy.ts`);
const { addAttachment, createAttachment, describeAttachments, rankNames, readMentions } = await import(`${SRC}/attachments.ts`);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const vibeFile = (name: string, text: string) => `<vibe-file path="${name}">\n${text}\n</vibe-file>`;

interface Call {
  readonly body: { messages: { role: string; content: unknown }[]; reasoning_effort?: string };
  /** What the AI was told, as text. */
  readonly prompt: string;
  readonly system: string;
  write(text: string): void;
  end(text?: string): void;
  fail(status: number): void;
}

async function until<T>(what: string, check: () => T): Promise<NonNullable<T>> {
  for (let i = 0; i < 200; i++) {
    const value = check();
    if (value) return value as NonNullable<T>;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Never happened: ${what}`);
}

async function start(t: TestContext, files: Record<string, string> = {}, store = new Map<string, unknown>()) {
  if (!root) root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-chat-test-"));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  config.set("vibecode.provider", "custom");
  config.set("vibecode.model", "m");
  config.set("vibecode.engine", "api");
  config.set("vibecode.customBaseUrl", "http://127.0.0.1:9/v1/chat/completions");
  config.set("vibecode.uiLanguage", "vi");
  config.set("vibecode.clarifyShortPrompts", false);
  const calls: Call[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "POST") return new Response("{}", { status: 404 });
    const body = JSON.parse(String(init.body)) as Call["body"];
    const content = body.messages[1].content;
    const encoder = new TextEncoder();
    return new Promise((resolve, reject) => {
      let stream: ReadableStreamDefaultController | null = null;
      const open = () => {
        if (stream) return stream;
        resolve(new Response(new ReadableStream({ start: (c) => void (stream = c) }), { status: 200 }));
        return stream as unknown as ReadableStreamDefaultController;
      };
      init.signal?.addEventListener("abort", () => {
        const err = new DOMException("stopped", "AbortError");
        if (stream) stream.error(err);
        reject(err);
      });
      const write = (text: string) => open().enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`));
      calls.push({
        body,
        prompt: typeof content === "string" ? content : (content as { text?: string }[]).map((c) => c.text ?? "").join(""),
        system: String(body.messages[0].content),
        write,
        end(text = "") {
          if (text) write(text);
          open().enqueue(encoder.encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
          open().close();
        },
        fail: (status) => resolve(new Response('{"error":{"message":"no"}}', { status })),
      });
    });
  };
  const memento = {
    get: (key: string) => structuredClone(store.get(key)),
    update: async (key: string, value: unknown) => void (value === undefined ? store.delete(key) : store.set(key, JSON.parse(JSON.stringify(value)))),
  };
  const subscriptions: { dispose?(): void }[] = [];
  activate({
    subscriptions,
    extensionUri: uri("/ext"),
    storageUri: uri(path.join(root, ".git", "storage")),
    globalStorageUri: uri(path.join(root, "..", "vibecode-chat-storage")),
    workspaceState: memento,
    globalState: { get: () => undefined, update: async () => {} },
    secrets: { get: async () => undefined, store: async () => {}, delete: async () => {}, onDidChange: noop },
  });
  let html = "";
  const posted: Record<string, unknown>[] = [];
  let send: (msg: unknown) => unknown = () => {};
  provider!.resolveWebviewView({
    onDidDispose: noop,
    onDidChangeVisibility: noop,
    webview: {
      options: {},
      get html() {
        return html;
      },
      set html(value: string) {
        html = value;
      },
      postMessage: async (m: Record<string, unknown>) => posted.push(m) > 0,
      onDidReceiveMessage: (cb: typeof send) => ((send = cb), noop()),
    },
  });
  await until("the first page", () => html);
  t.after(() => {
    globalThis.fetch = realFetch;
    answer = () => undefined;
    warnings.length = 0;
    docs.length = 0;
    config.clear();
    subscriptions.forEach((s) => s.dispose?.());
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    root = "";
  });
  const chatText = () => html.slice(html.indexOf('vb-content vb-chat-stream">'), html.indexOf('id="vb-chat-form"'));
  return {
    store,
    calls,
    posted,
    html: () => html,
    chatText,
    post: (msg: Record<string, unknown>) => void send(msg),
    call: (n: number) => until(`request ${n}`, () => calls[n - 1]),
    shows: (text: string) => until(`the chat shows "${text}"`, () => chatText().includes(text)),
    idle: () => until("the answer is finished", () => !html.includes('vb-stop-btn" data-action="stopGeneration"')),
    chatIds: () => [...html.matchAll(/class="vb-menu-item" data-action="openChat" data-value="([^"]+)"[^>]*>.*?<b>(.*?)<\/b><small>(.*?)<\/small>/g)].map(([, id, title, note]) => ({ id, title, note })),
    /** Title, status and whether it can be closed. */
    tabs: () => [...html.matchAll(/<div class="vb-chat-tab" (data-current)?>.*?<b>(.*?)<\/b>(?:<small[^>]*>(.*?)<\/small>)?.*?<\/div>/g)].map(([all, current, title, status]) => [title, status, /closeChat/.test(all), Boolean(current)]),
    read: (name: string) => (fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), "utf8") : null),
  };
}

test("Chat: several chats work at the same time and stay apart, also after a restart", async (t) => {
  const app = await start(t);
  app.post({ type: "sendPrompt", prompt: "việc một" });
  (await app.call(1)).write("đang viết một");
  await until("the first words", () => app.posted.some((m) => m.type === "streamChunk"));
  app.post({ type: "clearChat" });
  await until("an empty chat", () => !app.chatText().includes("việc một"));
  app.post({ type: "sendPrompt", prompt: "việc hai" });
  const second = await app.call(2);
  assert.doesNotMatch(second.prompt, /việc một/);
  app.posted.length = 0;

  // What the first chat does must not show up in the second one.
  app.calls[0].write(" thêm");
  app.calls[0].end(" xong một");
  const first = await until("the note in the list", () => app.chatIds().find((c) => c.title === "việc một" && /Xong, chưa xem/.test(c.note)));
  assert.ok(!app.posted.some((m) => m.type === "streamChunk"));
  assert.doesNotMatch(app.chatText(), /xong một/);
  // Stop takes the place of Send until something is written.
  assert.match(app.html(), /vb-stop-btn" data-action="stopGeneration"[\s\S]*?<button type="submit" class="vb-send-btn" hidden/);

  // Opening a chat that is working shows what is there already.
  second.write("nửa câu trả lời");
  await until("the second answer", () => app.posted.some((m) => m.type === "streamChunk"));
  const { id } = app.chatIds().find((c) => c.title === "việc hai")!;
  app.post({ type: "openChat", value: first.id });
  await app.shows("đang viết một thêm xong một");
  app.post({ type: "openChat", value: id });
  await app.shows("nửa câu trả lời");
  second.end(" rồi");
  await app.idle();
  await app.shows("nửa câu trả lời rồi");

  const again = await start(t, {}, app.store);
  assert.match(again.chatText(), /việc hai/);
  assert.deepEqual(again.chatIds().map((c) => c.title).sort(), ["việc hai", "việc một"]);
  again.post({ type: "openChat", value: first.id });
  await again.shows("xong một");
  answer = () => "Xóa";
  again.post({ type: "deleteChat", value: first.id });
  await until("the chat is gone", () => !again.html().includes("xong một"));
  assert.doesNotMatch(JSON.stringify([...app.store]), /xong một/);
});

test("Chat: tabs show what every chat is doing, and close without losing the chat", async (t) => {
  const app = await start(t, { "a.txt": "cũ" });
  app.post({ type: "sendPrompt", prompt: "việc một" });
  const one = await app.call(1);
  assert.deepEqual(app.tabs(), [["việc một", "Đang chạy", false, true]]);
  app.post({ type: "clearChat" });
  await until("a second tab", () => app.tabs().length === 2);
  app.post({ type: "sendPrompt", prompt: "việc hai" });
  const two = await app.call(2);
  one.end(vibeFile("a.txt", "mới"));
  await until("the first is done", () => app.tabs()[0][1] === "Xong, chưa xem");
  assert.match(app.chatIds().find((c) => c.title === "việc một")!.note, /chưa áp dụng tệp/);
  assert.match(app.html(), /aria-label="Các cuộc trò chuyện: 1 xong, chưa xem"/);
  const { id } = app.chatIds().find((c) => c.title === "việc một")!;

  // Not seen stays not seen after a restart.
  const saved = new Map(structuredClone([...app.store]));
  app.post({ type: "openChat", value: id });
  await until("it was seen", () => app.tabs()[0][1] === "Đã xem");
  two.fail(500);
  await until("the second has a problem", () => app.tabs()[1][1] === "Chưa làm xong");
  app.post({ type: "closeChat", value: id });
  await until("one tab is left", () => app.tabs().length === 1);
  assert.deepEqual(app.tabs(), [["việc hai", "Chưa làm xong", true, true]]);
  assert.equal(app.chatIds().length, 2);

  const again = await start(t, {}, saved);
  assert.ok(again.tabs().some(([title, status]) => title === "việc một" && status === "Xong, chưa xem"));
});

test("Chat: a dialog that a turn opens counts as a question of that chat", async () => {
  const seen: boolean[] = [];
  await inTurnOf((asking: boolean) => seen.push(asking), async () => {
    await Promise.resolve();
    assert.equal(await askInTurn(async () => "x"), "x");
    await assert.rejects(askInTurn(async () => { throw new Error("no"); }));
  });
  assert.deepEqual(seen, [true, false, true, false]);
  assert.equal(await askInTurn(async () => 1), 1);
});

test("Chat: messages sent during an answer wait, and stay when something goes wrong", async (t) => {
  const app = await start(t);
  app.post({ type: "sendPrompt", prompt: "một" });
  const first = await app.call(1);
  app.post({ type: "sendPrompt", prompt: "hai" });
  app.post({ type: "sendPrompt", prompt: "ba" });
  await until("two waiting messages", () => app.html().split('data-action="removeQueued"').length === 3);
  assert.equal(app.calls.length, 1);
  first.end("trả lời một");
  const second = await app.call(2);
  assert.match(second.prompt, /trả lời một[\s\S]*User message:\nhai$/);
  app.post({ type: "stopGeneration" });
  await app.idle();
  assert.equal(app.calls.length, 2, "a stopped run does not go on with the next message");
  const waiting = /data-action="sendQueued" data-value="([^"]+)"/.exec(app.html());
  assert.ok(waiting);
  app.post({ type: "sendQueued", value: waiting[1] });
  (await app.call(3)).end("trả lời ba");
  await app.shows("trả lời ba");
  await app.idle();
  assert.doesNotMatch(app.html(), /data-action="removeQueued"/);
});

test("Chat: images and files go along, secret files do not", async (t) => {
  const app = await start(t, { "src/app.ts": "let x = 1;", "my notes.md": "ghi chú", ".env": "TOKEN=abc" });
  const data = (name: string, content: Buffer | string) => ({ name, data: Buffer.from(content).toString("base64") });
  app.post({ type: "attachData", files: [data("a.png", PNG), data("b.png", PNG), data("log.txt", "dòng lỗi"), data(".env", "K=1"), data("x.exe", Buffer.from([0, 1, 2, 0]))] });
  const shown = await until("the attachments", () => app.posted.find((m) => m.type === "attachments"));
  assert.deepEqual((shown.items as { name: string }[]).map((i) => i.name), ["a.png", "b.png", "log.txt"]);
  assert.match(warnings.join(), /\.env[\s\S]*x\.exe/);

  app.post({ type: "searchFiles", query: "app" });
  const names = await until("the file names", () => app.posted.find((m) => m.type === "fileNames"));
  assert.deepEqual(names.names, ["src/app.ts"]);

  config.set("vibecode.agents.effort", "high");
  app.post({ type: "sendPrompt", prompt: 'xem @src/app.ts, @"my notes.md" và @.env' });
  const call = await app.call(1);
  const content = call.body.messages[1].content as { type: string; image_url?: { url: string } }[];
  assert.equal(content.filter((c) => c.type === "image_url").length, 2);
  assert.equal(content[0].image_url?.url, `data:image/png;base64,${PNG.toString("base64")}`);
  assert.match(call.prompt, /dòng lỗi/);
  assert.match(call.prompt, /let x = 1;/);
  assert.match(call.prompt, /ghi chú/);
  assert.doesNotMatch(call.prompt, /TOKEN/);
  assert.equal(call.body.reasoning_effort, "high");
  // A model that does not know the level answers without it.
  call.fail(400);
  const retried = await app.call(2);
  assert.equal(retried.body.reasoning_effort, undefined);
  retried.end("đã xem");
  await app.shows("đã xem");
  await app.shows("log.txt");
  assert.doesNotMatch(JSON.stringify([...app.store]), /dòng lỗi|base64/, "contents are not stored");
});

test("Chat: the open file goes along, but not one with keys or from outside the project", async (t) => {
  const key = ["sk", "ant", "x".repeat(24)].join("-");
  const app = await start(t, { "src/app.ts": "let open = 1;", ".env": "TOKEN=abc", "keys.ts": `const k = "${key}";` });
  const outside = path.join(root, "..", `outside-${path.basename(root)}.txt`);
  fs.writeFileSync(outside, "private note");
  const window = mock.window as { activeTextEditor?: unknown };
  t.after(() => {
    fs.rmSync(outside, { force: true });
    delete window.activeTextEditor;
  });
  const open = (file: string) => (window.activeTextEditor = { document: { uri: uri(file), getText: () => fs.readFileSync(file, "utf8") }, selection: {} });
  const sentWith = async (file: string, turn: number) => {
    open(file);
    app.post({ type: "sendPrompt", prompt: "xem giúp" });
    const call = await app.call(turn);
    call.end("ok");
    await app.idle();
    return call.system + call.prompt;
  };
  assert.match(await sentWith(path.join(root, "src/app.ts"), 1), /let open = 1;/);
  assert.doesNotMatch(await sentWith(path.join(root, ".env"), 2), /TOKEN=abc/);
  assert.ok(!(await sentWith(path.join(root, "keys.ts"), 3)).includes(key));
  assert.doesNotMatch(await sentWith(outside, 4), /private note/);
});

test("Chat: going back restores the message and the files", async (t) => {
  const app = await start(t, { "a.js": "cũ" });
  app.post({ type: "sendPrompt", prompt: "câu đầu" });
  (await app.call(1)).end("chào");
  await app.idle();
  app.post({ type: "attachData", files: [{ name: "a.png", data: PNG.toString("base64") }] });
  app.post({ type: "sendPrompt", prompt: "sửa a.js" });
  (await app.call(2)).end(`${vibeFile("a.js", "mới")}\n${vibeFile("b.js", "tệp mới")}`);
  await app.idle();
  assert.equal(app.read("a.js"), "cũ", "nothing is written without a click");
  app.post({ type: "applyAll", msgIndex: 3 });
  await until("the files", () => app.read("b.js") !== null && app.html().includes('data-action="undoChanges"'));
  assert.equal(app.read("a.js")?.trim(), "mới");

  answer = (buttons) => buttons.find((b) => b === "Quay lại và khôi phục tệp" || b === "Khôi phục");
  app.post({ type: "rewind", msgIndex: 2 });
  await until("the text is back in the box", () => /input\.value = "sửa a\.js" \?\?/.test(app.html()));
  assert.equal(app.read("a.js"), "cũ");
  assert.equal(app.read("b.js"), null);
  assert.match(app.chatText(), /câu đầu/);
  assert.doesNotMatch(app.chatText(), /sửa a\.js/);
  assert.match(app.html(), /showAttachments\(\[\{[^\]]*a\.png/);
});

test("Chat: plan only proposes no files, accept edits applies them but never secret ones", async (t) => {
  const app = await start(t, { "a.js": "cũ" });
  app.post({ type: "setPermission", value: "bypass" });
  app.post({ type: "setPermission", value: "plan" });
  app.post({ type: "sendPrompt", prompt: "làm gì đó" });
  const plan = await app.call(1);
  assert.match(plan.system, /Plan mode/);
  plan.end(`kế hoạch ${vibeFile("a.js", "lén sửa")}`);
  await app.idle();
  assert.doesNotMatch(app.chatText(), /data-action="applyFile"/);
  app.post({ type: "runPlan" });
  const doing = await app.call(2);
  assert.equal(config.get("vibecode.chatPermission"), "ask");
  assert.match(doing.prompt, /kế hoạch/);
  assert.doesNotMatch(doing.system, /Plan mode/);
  doing.end("xong");
  await app.idle();

  app.post({ type: "setPermission", value: "accept" });
  app.post({ type: "sendPrompt", prompt: "sửa luôn" });
  (await app.call(3)).end(`${vibeFile("a.js", "mới")}\n${vibeFile(".env", "K=1")}\n${vibeFile(".vscode/tasks.json", "{}")}`);
  await app.idle();
  assert.equal(app.read("a.js")?.trim(), "mới");
  assert.equal(app.read(".env"), null);
  assert.equal(app.read(".vscode/tasks.json"), null, "nor a file that can start a program");
  assert.match(app.chatText(), /data-action="undoChanges"/);
  assert.match(app.chatText(), /data-action="applyFile"/, "the secret file waits for a click");
});

test("Chat with Codex: one copy per chat that follows the project, and the session goes on", async (t) => {
  const app = await start(t, { "a.txt": "một", "gone.txt": "x", ".env": "K=1", ".env.example": "K=" });
  const log = path.join(root, "..", `fake-codex-${path.basename(root)}.log`);
  const before = process.env.NODE_OPTIONS;
  process.env.FAKE_CODEX_LOG = log;
  process.env.NODE_OPTIONS = `--import=${pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-codex.mjs"))}`;
  const window = mock.window as { activeTextEditor?: unknown };
  t.after(() => {
    delete process.env.FAKE_CODEX_LOG;
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
    delete window.activeTextEditor;
    fs.rmSync(log, { force: true });
  });
  config.set("vibecode.engine", "codex");
  config.set("vibecode.agents.codexPath", process.execPath);
  answer = (buttons) => buttons[0]; // A key in the environment asks about billing first.
  interface Run { cwd: string; resumed: string | null; stdin: string; files: Record<string, string> }
  const runs = (): Run[] => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run) : []);
  const say = async (prompt: string, count: number) => {
    app.post({ type: "sendPrompt", prompt });
    for (let i = 0; i < 4 && runs().length < count; i++) await until(prompt, () => runs().length >= count).catch(() => {});
    await app.shows(`answer ${count}`);
    await app.idle();
    return runs()[count - 1];
  };
  const open = (file: string) => (window.activeTextEditor = { document: { uri: uri(path.join(root, file)), getText: () => "" }, selection: {} });

  open(".env");
  const first = await say("câu một", 1);
  assert.deepEqual(first.files, { ".env.example": "K=", "a.txt": "một", "gone.txt": "x" });
  assert.equal(first.resumed, null);
  assert.doesNotMatch(first.stdin, /Open file/, "not even the name of a secret file");

  open("a.txt");
  fs.writeFileSync(path.join(root, "a.txt"), "hai hai");
  fs.writeFileSync(path.join(root, "new.txt"), "mới");
  fs.rmSync(path.join(root, "gone.txt"));
  const second = await say("câu hai", 2);
  assert.equal(second.cwd, first.cwd);
  assert.equal(second.resumed, "t2");
  assert.deepEqual(second.files, { ".env.example": "K=", "a.txt": "hai hai", "new.txt": "mới" });
  assert.match(second.stdin, /Open file: a\.txt/);
  assert.doesNotMatch(second.stdin, /câu một/, "Codex remembers it");

  // The session is lost: the same message goes again, with what was said before.
  await say("LOSE IT", 4);
  const [lost, retried] = runs().slice(2);
  assert.deepEqual([lost.resumed, retried.resumed], ["t2", null]);
  assert.match(retried.stdin, /câu một/);

  // Closing the tab frees the disk, and the chat still goes on after that.
  const [{ id }] = app.chatIds();
  app.post({ type: "clearChat" });
  await until("two tabs", () => app.tabs().length === 2);
  app.post({ type: "closeChat", value: id });
  await until("the copy is gone", () => !fs.existsSync(first.cwd));
  app.post({ type: "openChat", value: id });
  await app.shows("answer 4");
  const reopened = await say("câu cuối", 5);
  assert.notEqual(reopened.cwd, first.cwd);
  assert.equal(reopened.resumed, null);
  assert.match(reopened.stdin, /LOSE IT/);
  await deactivate();
  assert.equal(fs.existsSync(reopened.cwd), false);
});

test("Chat without a key: asks to use an AI that is signed in, and keeps it only after a yes", async (t) => {
  const app = await start(t, { "a.txt": "một" });
  const log = path.join(root, "..", `fake-codex-${path.basename(root)}.log`);
  const before = process.env.NODE_OPTIONS;
  process.env.FAKE_CODEX_LOG = log;
  process.env.NODE_OPTIONS = `--import=${pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-codex.mjs"))}`;
  t.after(() => {
    delete process.env.FAKE_CODEX_LOG;
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
    fs.rmSync(log, { force: true });
  });
  config.set("vibecode.provider", "gemini");
  config.set("vibecode.agents.codexPath", process.execPath);
  // Only the pretended one, whatever this computer has.
  for (const other of ["claudeCode", "antigravity", "grok"]) config.set(`vibecode.agents.${other}Path`, "none");
  const wait = async (what: string, check: () => unknown) => {
    for (let i = 0; i < 5; i++) if (await until(what, check).catch(() => null)) return;
    assert.fail(what);
  };
  const asked = () => warnings.filter((w) => /Dùng AI đã đăng nhập/.test(w)).length;

  app.post({ type: "sendPrompt", prompt: "câu một" });
  await wait("the reason after a no", () => /Chưa có API key/.test(app.chatText()));
  assert.equal(asked(), 1);
  assert.equal(config.get("vibecode.engine"), "api");
  assert.equal(fs.existsSync(log), false, "nothing was sent");

  await app.idle();
  answer = (buttons) => buttons.find((b) => b === "Dùng Codex") ?? buttons[0]; // The other one is about billing.
  app.post({ type: "sendPrompt", prompt: "câu hai" });
  await wait("the answer", () => app.chatText().includes("answer 1"));
  await app.idle();
  assert.equal(config.get("vibecode.engine"), "codex");
  app.post({ type: "sendPrompt", prompt: "câu ba" });
  await wait("the next answer", () => app.chatText().includes("answer 2"));
  assert.equal(asked(), 2, "not asked again");
  assert.equal(app.calls.length, 0);
});

test("Chat: an undo button without its old files goes away and no longer stops a rewind", async (t) => {
  const app = await start(t, { "a.txt": "cũ" });
  app.post({ type: "sendPrompt", prompt: "sửa" });
  (await app.call(1)).end(vibeFile("a.txt", "mới"));
  await app.idle();
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("the file", () => /data-action="undoChanges"/.test(app.chatText()));
  fs.rmSync(path.join(root, ".git", "storage", "undo-files"), { recursive: true });

  const again = await start(t, {}, app.store);
  warnings.length = 0;
  answer = (buttons) => buttons[0];
  again.post({ type: "rewind", msgIndex: 0 });
  await until("the reason", () => warnings.some((w) => /Không còn bản lưu cũ của a\.txt/.test(w)));
  await until("the button is gone", () => !/data-action="undoChanges"/.test(again.chatText()));
  assert.match(again.chatText(), /sửa/);
  again.post({ type: "rewind", msgIndex: 0 });
  await until("the text is back in the box", () => /input\.value = "sửa" \?\?/.test(again.html()));
  assert.equal(again.read("a.txt")?.trim(), "mới");
});

test("Chat: applied files can be undone after a restart, and secret ones are named", async (t) => {
  const key = `sk-ant-${"a1B2".repeat(12)}`;
  const app = await start(t, { "a.txt": "cũ", "key.txt": key });
  app.post({ type: "sendPrompt", prompt: "sửa" });
  (await app.call(1)).end([vibeFile("a.txt", "x".repeat(130_000)), vibeFile("key.txt", "mới"), vibeFile("new.txt", "mới")].join("\n"));
  await app.idle();
  answer = (buttons) => buttons[0];
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("the files are there", () => app.read("new.txt") && /data-action="undoChanges"/.test(app.chatText()));
  const stored = path.join(root, ".git", "storage", "undo-files");
  assert.deepEqual(fs.readdirSync(stored).map((f) => fs.readFileSync(path.join(stored, f), "utf8")), ["cũ"]);
  assert.doesNotMatch(JSON.stringify([...app.store]), new RegExp(key));

  const again = await start(t, {}, app.store);
  assert.match(again.chatText(), /Đã áp dụng 3 tệp ở phiên trước/);
  warnings.length = 0;
  answer = () => undefined;
  again.post({ type: "undoChanges", msgIndex: 1 });
  await until("the question", () => warnings.length);
  assert.match(warnings[0], /Có tệp không khôi phục được/);
  assert.equal(again.read("a.txt")?.trim().length, 130_000);
  answer = (buttons) => buttons[0];
  again.post({ type: "undoChanges", msgIndex: 1 });
  await until("the old text", () => again.read("a.txt") === "cũ" && again.read("new.txt") === null);
  assert.equal(again.read("key.txt")?.trim(), "mới");
  await until("nothing is left to undo", () => !/data-action="undoChanges"/.test(again.chatText()));
  assert.deepEqual(fs.readdirSync(stored), []);
});

test("Chat: restored files can be applied again after a restart", async (t) => {
  const app = await start(t, { "a.txt": "cũ" });
  app.post({ type: "sendPrompt", prompt: "sửa" });
  (await app.call(1)).end(vibeFile("a.txt", "mới"));
  await app.idle();
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("the new text", () => app.read("a.txt")?.trim() === "mới" && /data-action="undoChanges"/.test(app.chatText()));
  const again = await start(t, {}, app.store);
  assert.doesNotMatch(again.chatText(), /data-action="applyFile"/);
  again.post({ type: "undoChanges", msgIndex: 1 });
  await until("the button to apply", () => again.read("a.txt") === "cũ" && /data-action="applyFile"/.test(again.chatText()));
});

test("Chat copy: follows a change that keeps size and time, and asks again when the project has grown", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-copy-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, "project");
  const file = path.join(project, "a.txt");
  fs.mkdirSync(project);
  fs.writeFileSync(file, "old");
  const { atime, mtime } = fs.statSync(file);
  const copy = await WorkspaceCopy.create({ root: project, baseDir: path.join(dir, "copies"), maxBytes: 100 });
  await new Promise((r) => setTimeout(r, 30));
  fs.writeFileSync(file, "new");
  fs.utimesSync(file, atime, mtime);
  await copy.sync();
  assert.equal(fs.readFileSync(path.join(copy.dir, "a.txt"), "utf8"), "new");
  // A folder of the copy that became a link leads to files that are not ours to delete.
  const outside = path.join(dir, "outside");
  fs.mkdirSync(path.join(project, "sub"));
  fs.writeFileSync(path.join(project, "sub", "b.txt"), "b");
  await copy.sync();
  fs.cpSync(path.join(copy.dir, "sub"), outside, { recursive: true });
  fs.rmSync(path.join(copy.dir, "sub"), { recursive: true });
  fs.symlinkSync(outside, path.join(copy.dir, "sub"), "junction");
  fs.rmSync(path.join(project, "sub"), { recursive: true });
  await assert.rejects(copy.sync(), /liên kết/);
  assert.equal(fs.readFileSync(path.join(outside, "b.txt"), "utf8"), "b");
  fs.writeFileSync(path.join(project, "big.txt"), "x".repeat(200));
  await assert.rejects(copy.sync(), /Dự án có 2 tệp/);
  await copy.dispose();
});

test("Undo store: limits, damage and clean-up", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-undo-test-"));
  const limit = UNDO_LIMITS.messages;
  try {
    const store = new UndoStore(dir);
    const files = path.join(dir, "undo-files");
    const entry = (name: string, before: string | null) => ({ path: name, before: before === null ? null : Buffer.from(before), afterHash: null });
    assert.equal(store.save([entry(".env", "K=1")]), null);
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...entry(`src/page-${i}.ts`, null), afterHash: "a".repeat(64) }));
    assert.ok(store.save(many(100)));
    assert.equal(store.save(many(2_000)), null, "too long a list for the chat history");
    const [older, newer] = [{}, {}];
    const chat = {
      updatedAt: 1,
      messages: [older, newer],
      savedUndo: new Map([[older, store.save([entry("a", "one")])], [newer, store.save([entry("a", "two"), entry("b", null)])]]),
    };
    fs.writeFileSync(path.join(files, "left.tmp"), "");
    UNDO_LIMITS.messages = 1;
    store.prune([chat]);
    assert.deepEqual([chat.savedUndo.has(older), chat.savedUndo.has(newer), fs.readdirSync(files).length], [false, true, 1]);
    fs.writeFileSync(path.join(files, fs.readdirSync(files)[0]), "bad");
    const loaded = store.load(chat.savedUndo.get(newer)!);
    assert.deepEqual([loaded.entries.map((e: { path: string }) => e.path), loaded.lost], [["b"], ["a"]]);
    store.prune([]);
    assert.deepEqual(fs.readdirSync(files), []);
    assert.equal(new UndoStore(null).save([entry("a", "one")]), null);
  } finally {
    UNDO_LIMITS.messages = limit;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Project rules: both files, cut when long, never with a key", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-rules-test-"));
  try {
    assert.equal(readProjectRulesPrompt(dir), "");
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "Use tabs.");
    fs.writeFileSync(path.join(dir, "claude.md"), "line\n".repeat(5_000));
    const text = readProjectRulesPrompt(dir);
    assert.match(text, /AGENTS\.md">\nUse tabs\.\n<\/project-rules>\n<project-rules path="claude\.md">/);
    assert.match(text, /\[The file goes on\]/);
    assert.ok(text.length < 12_500);
    fs.writeFileSync(path.join(dir, "AGENTS.md"), `key sk-ant-${"a1B2".repeat(12)}`);
    assert.doesNotMatch(readProjectRulesPrompt(dir), /sk-ant/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Attachments: an env template comes along as text, also for an agent that opens files itself", () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-chat-test-"));
  try {
    fs.writeFileSync(path.join(root, ".env.example"), `URL=\nKEY=sk-ant-${"a1B2".repeat(12)}\n`);
    fs.writeFileSync(path.join(root, "a.ts"), "let a;");
    fs.writeFileSync(path.join(root, ".env"), "K=1");
    const names = [".env.example", "a.ts", ".env"];
    const forCli = describeAttachments([], names, root).text;
    assert.match(forCli, /Content of \.env\.example:\n<content>\nURL=/);
    assert.match(forCli, /Do not try to open this file/);
    assert.doesNotMatch(forCli, /sk-ant-a1B2|let a;|K=1/);
    assert.match(describeAttachments([], names, root, true).text, /let a;/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    root = "";
  }
});

test("Attachments: limits, types and names", () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-chat-test-"));
  try {
    fs.writeFileSync(path.join(root, "a.ts"), "");
    fs.mkdirSync(path.join(root, "src"));
    assert.deepEqual(readMentions(root, "Xem @a.ts. và (@src/) mail me@a.ts @../x @missing.ts"), ["a.ts", "src/"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    root = "";
  }
  assert.equal(createAttachment("C:\\x\\ảnh.txt", PNG).kind, "image", "the content decides");
  assert.throws(() => createAttachment("big.txt", Buffer.alloc(201 * 1024, 97)), /200 KB/);
  assert.throws(() => createAttachment("big.png", Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)])), /3,5 MB/);
  let all: ReturnType<typeof addAttachment> = [];
  for (let i = 0; i < 10; i++) all = addAttachment(all, createAttachment(`${i}.txt`, Buffer.from("x")));
  assert.throws(() => addAttachment(all, createAttachment("11.txt", Buffer.from("x"))), /10/);
  assert.deepEqual(rankNames(["lib/app/x.ts", "src/my-app.ts", "src/app.ts", "z.md"], "app"), ["src/app.ts", "src/my-app.ts", "lib/app/x.ts"]);
});

test("Notifications: texts never become part of a command", () => {
  const text = `"; calc $(calc) '`;
  const app = { id: "App", link: "vscode://x/open" };
  const windows = buildNotifyCommand("win32", text, text, app);
  assert.doesNotMatch(windows.args.join(" "), /calc/);
  assert.equal(windows.env.VIBECODE_BODY, text);
  assert.deepEqual(buildNotifyCommand("darwin", text, "b", app).args.slice(-2), [text, "b"]);
  assert.deepEqual(buildNotifyCommand("linux", "-t", "b", app, () => "/usr/bin/notify-send").args, ["--", "-t", "b"]);
  assert.equal(buildNotifyCommand("linux", "t", "b", app, () => null), null);
});

test("Chat: a short request in an empty project gets quick questions, and never waits for them in vain", async (t) => {
  const app = await start(t);
  config.set("vibecode.clarifyShortPrompts", true);
  assert.match(app.chatText(), /data-action="createFromTemplate" data-value="online-shop"/);
  const questions = JSON.stringify({ questions: [
    { question: "Cho <b>ai</b>?", options: ["Khách quen", "Người mới", "Khách quen"] },
    { question: "Màu gì?", options: ["Sáng", "Tối"] }, { question: "Một lựa chọn?", options: ["A"] },
    { question: "Ba?", options: ["1", "2"] }, { question: "Bốn?", options: ["1", "2"] },
  ] });

  app.post({ type: "sendPrompt", prompt: "làm web bán bánh" });
  const asked = await app.call(1);
  assert.equal(asked.prompt, "làm web bán bánh");
  asked.end(`Đây:\n\`\`\`json\n${questions}\n\`\`\``);
  await app.shows("Cho &lt;b&gt;ai&lt;/b&gt;?");
  assert.equal(app.html().match(/<fieldset>/g)?.length, 3);
  assert.equal(app.html().match(/Khách quen/g)?.length, 1);
  app.post({ type: "clarifyContinue", picks: [1, null, 99] });
  const build = await app.call(2);
  assert.match(build.prompt, /^làm web bán bánh\n\n- Cho <b>ai<\/b>\? Người mới$/);
  build.end("xong");
  await app.idle();
  assert.doesNotMatch(app.html(), /<fieldset>/);
  // Only the first message of a chat.
  app.post({ type: "sendPrompt", prompt: "đổi màu" });
  (await app.call(3)).end("rồi");
  await app.idle();
  assert.match(app.calls[2].prompt, /đổi màu/);

  app.post({ type: "clearChat" });
  await app.shows("createFromTemplate");
  app.post({ type: "sendPrompt", prompt: "làm game" });
  (await app.call(4)).end(questions);
  await app.shows("Màu gì?");
  app.post({ type: "clarifySkip" });
  assert.equal((await app.call(5)).prompt, "làm game");
  app.calls[4].end("xong");
  await app.idle();

  // An answer that cannot be read is no reason to stop.
  app.post({ type: "clearChat" });
  await app.shows("createFromTemplate");
  app.post({ type: "sendPrompt", prompt: "làm blog" });
  (await app.call(6)).fail(400);
  assert.equal((await app.call(7)).prompt, "làm blog");
  app.calls[6].end("xong");
  await app.idle();

  // Choices for nothing: many AIs only work in a trusted folder.
  mock.workspace.isTrusted = false;
  app.post({ type: "clearChat" });
  await app.shows("createFromTemplate");
  app.post({ type: "sendPrompt", prompt: "làm nhạc" });
  const straight = await app.call(8);
  mock.workspace.isTrusted = true;
  assert.equal(straight.prompt, "làm nhạc");
  assert.doesNotMatch(straight.system, /"questions"/);
  straight.end("xong");
  await app.idle();

  // With code in the project the request goes straight to the AI.
  fs.writeFileSync(path.join(root, "app.js"), "1");
  app.post({ type: "clearChat" });
  await until("the usual actions", () => app.chatText().includes("Viết test cho tệp đang mở"));
  app.post({ type: "sendPrompt", prompt: "làm thêm" });
  (await app.call(9)).end("xong");
  await app.idle();
  assert.equal(app.calls.length, 9);
  assert.match(app.calls[8].system, /app\.js/);
});

test("checks of a team install the libraries first, also without a lock file", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-checks-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const commands = (pkg: object, runsDevServer = false): string[] => {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
    return suggestChecks(dir, runsDevServer).map((c: { command: string }) => c.command);
  };
  const scripts = { test: "vitest run", build: "vite build" };
  const devDependencies = { vitest: "^3" };
  const install = "npm install --no-package-lock";
  assert.deepEqual(commands({ scripts, devDependencies }), [install, "npm run test"]);
  assert.deepEqual(commands({ scripts: { test: "node --test" } }), ["npm run test"], "nothing to install");
  assert.deepEqual(commands({ devDependencies }), [], "nothing to check");
  assert.deepEqual(commands({ devDependencies }, true), [install]);
  fs.writeFileSync(path.join(dir, "package-lock.json"), "{}");
  assert.deepEqual(commands({ scripts, devDependencies }), ["npm ci", "npm run test"]);
});
