import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

/** VS Code with real files, for whole conversations with a pretended AI. */
const noop = () => ({ dispose() {} });
const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });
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
    createFile(at: Uri, opts?: { contents?: Uint8Array; ignoreIfExists?: boolean }) {
      this.ops.push(() => {
        if (opts?.ignoreIfExists && fs.existsSync(at.fsPath)) return;
        fs.mkdirSync(path.dirname(at.fsPath), { recursive: true });
        fs.writeFileSync(at.fsPath, opts?.contents ?? "");
      });
    }
    replace(at: Uri, _range: unknown, text: string) {
      this.ops.push(() => {
        const existing = docs.findLast((d) => d.uri.fsPath === at.fsPath);
        if (existing) {
          Object.assign(existing, { text, isDirty: true });
        } else {
          fs.mkdirSync(path.dirname(at.fsPath), { recursive: true });
          fs.writeFileSync(at.fsPath, text, "utf8");
        }
      });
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
    showQuickPick: async (items: { picked?: boolean }[]) => items.filter((i) => i.picked !== false),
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
const { forgetRequestShapes } = await import("../packages/studio-ui/src/index.ts");
const { activate, deactivate, serializeChatHistoryForStorage } = await import(`${SRC}/extension.ts`);
const { askInTurn, CHAT_HISTORY_KEY, inTurnOf } = await import(`${SRC}/chat-session.ts`);
const { suggestChecks } = await import(`${SRC}/agents/agent-controller.ts`);
const { scriptsOf } = await import(`${SRC}/agents/orchestrator.ts`);
const { POST_APPLY_STORAGE_KEY } = await import(`${SRC}/post-apply-check.ts`);
const { buildNotifyCommand, resolveNotifyApp } = await import(`${SRC}/notify.ts`);
const { readProjectRulesPrompt } = await import(`${SRC}/agents/project-memory.ts`);
const { MODEL_PRICES_REVIEWED } = await import(`${SRC}/agents/usage.ts`);
const { UNDO_LIMITS, UndoStore } = await import(`${SRC}/agents/undo-store.ts`);
const { WorkspaceCopy } = await import(`${SRC}/agents/workspace-copy.ts`);
const { addAttachment, createAttachment, describeAttachments, rankNames, readMentions } = await import(`${SRC}/attachments.ts`);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const vibeFile = (name: string, text: string) => `<vibe-file path="${name}">\n${text}\n</vibe-file>`;

interface Call {
  readonly body: {
    messages: { role: string; content: unknown }[];
    reasoning_effort?: string;
    stream_options?: { include_usage?: boolean };
  };
  /** What the AI was told, as text. */
  readonly prompt: string;
  readonly system: string;
  write(text: string): void;
  end(
    text?: string,
    usage?: {
      prompt_tokens: number;
      completion_tokens: number;
      prompt_tokens_details?: { cached_tokens?: number };
    },
  ): void;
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
        end(text = "", usage) {
          if (text) write(text);
          open().enqueue(encoder.encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'));
          if (usage) {
            open().enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [], usage })}\n\n`));
          }
          open().enqueue(encoder.encode("data: [DONE]\n\n"));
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
  const secretMap = new Map<string, string>();
  const subscriptions: { dispose?(): void }[] = [];
  activate({
    subscriptions,
    extensionUri: uri("/ext"),
    storageUri: uri(path.join(root, ".git", "storage")),
    globalStorageUri: uri(path.join(root, "..", "vibecode-chat-storage")),
    workspaceState: memento,
    globalState: { get: () => undefined, update: async () => {} },
    secrets: {
      get: async (k: string) => secretMap.get(k),
      store: async (k: string, v: string) => void secretMap.set(k, v),
      delete: async (k: string) => void secretMap.delete(k),
      onDidChange: noop,
    },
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
    forgetRequestShapes();
    answer = () => undefined;
    warnings.length = 0;
    docs.length = 0;
    config.clear();
    subscriptions.forEach((s) => s.dispose?.());
    const userStorage = path.join(root, "..", "vibecode-chat-storage");
    fs.rmSync(userStorage, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    root = "";
  });
  const chatText = () => html.slice(html.indexOf('vb-content vb-chat-stream">'), html.indexOf('id="vb-chat-form"'));
  return {
    store,
    secretMap,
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
  assert.deepEqual(call.body.stream_options, { include_usage: true });
  assert.equal(call.body.reasoning_effort, "high");
  // Step-by-step 400 fallback: drop stream_options first (keeping reasoning_effort), then drop both.
  call.fail(400);
  const step2 = await app.call(2);
  assert.equal(step2.body.stream_options, undefined);
  assert.equal(step2.body.reasoning_effort, "high");
  step2.fail(400);
  const retried = await app.call(3);
  assert.equal(retried.body.stream_options, undefined);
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

test("Notifications: texts never become part of a command and platform identity/icons are preserved", () => {
  const text = `"; calc $(calc) '`;
  const app = { id: "App", link: "vscode://x/open" };
  const windows = buildNotifyCommand("win32", text, text, app)!;
  assert.doesNotMatch(windows.args.join(" "), /calc/);
  assert.equal(windows.env.VIBECODE_BODY, text);
  assert.equal(windows.env.VIBECODE_APP_NAME, "Vibecode Studio");
  assert.match(windows.args.join(" "), /HKCU:\\Software\\Classes\\AppUserModelId\\/);
  assert.match(windows.args.join(" "), /ToastGeneric/);
  assert.deepEqual(buildNotifyCommand("darwin", text, "b", app, () => null)!.args.slice(-2), [text, "b"]);
  assert.deepEqual(buildNotifyCommand("linux", "-t", "b", app, () => "/usr/bin/notify-send")!.args, ["--", "-t", "b"]);
  assert.equal(buildNotifyCommand("linux", "t", "b", app, () => null), null);

  const vibecodeDesktop = resolveNotifyApp("Vibecode Studio", "vibecode", "C:\\Vibecode\\icon.png");
  assert.equal(vibecodeDesktop.id, "T4VN.VibecodeStudio");
  assert.equal(vibecodeDesktop.displayName, "Vibecode Studio");
  assert.equal(vibecodeDesktop.linuxDesktopEntry, "com.t4vn.vibecode");
  assert.equal(vibecodeDesktop.macBundleId, "com.t4vn.vibecode");
  assert.equal(vibecodeDesktop.iconPath, "C:\\Vibecode\\icon.png");

  const winFull = buildNotifyCommand("win32", "Vibecode Studio", "Done", vibecodeDesktop)!;
  assert.equal(winFull.env.VIBECODE_APP_ID, "T4VN.VibecodeStudio");
  assert.equal(winFull.env.VIBECODE_ICON, "C:\\Vibecode\\icon.png");

  const linuxFull = buildNotifyCommand("linux", "-t", "Done", vibecodeDesktop, () => "/usr/bin/notify-send")!;
  assert.deepEqual(linuxFull.args, [
    "--app-name",
    "Vibecode Studio",
    "--icon",
    "C:\\Vibecode\\icon.png",
    "--hint",
    "string:desktop-entry:com.t4vn.vibecode",
    "--",
    "-t",
    "Done",
  ]);

  const macNotifier = buildNotifyCommand(
    "darwin",
    "Vibecode Studio",
    "Done",
    vibecodeDesktop,
    () => "/opt/homebrew/bin/terminal-notifier",
  )!;
  assert.equal(macNotifier.file, "/opt/homebrew/bin/terminal-notifier");
  assert.deepEqual(macNotifier.args, [
    "-title",
    "Vibecode Studio",
    "-message",
    "Done",
    "-open",
    "vibecode://t4vn.vibecode-studio/open",
    "-sender",
    "com.t4vn.vibecode",
  ]);

  const vscodeExt = resolveNotifyApp("Visual Studio Code", "vscode", "/ext/icon.png");
  assert.equal(vscodeExt.id, "T4VN.VibecodeStudio.Extension");
  assert.equal(vscodeExt.fallbackId, "Microsoft.VisualStudioCode");
  assert.equal(vscodeExt.linuxDesktopEntry, "code");
  assert.equal(vscodeExt.macBundleId, "com.microsoft.VSCode");
  assert.equal(resolveNotifyApp("Cursor", "cursor").macBundleId, "com.todesktop.230313mzl4w4u92");
  assert.equal(resolveNotifyApp("Windsurf", "windsurf").linuxDesktopEntry, "windsurf");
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
  (await app.call(7)).fail(400);
  assert.equal((await app.call(8)).prompt, "làm blog");
  app.calls[7].end("xong");
  await app.idle();

  // Choices for nothing: many AIs only work in a trusted folder.
  mock.workspace.isTrusted = false;
  app.post({ type: "clearChat" });
  await app.shows("createFromTemplate");
  app.post({ type: "sendPrompt", prompt: "làm nhạc" });
  const straight = await app.call(9);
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
  (await app.call(10)).end("xong");
  await app.idle();
  assert.equal(app.calls.length, 10);
  assert.match(app.calls[9].system, /app\.js/);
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

test("Chat 1.4.0: usage footer (.vb-msg-usage) and smart memory suggestion (.vb-memory-suggest)", async (t) => {
  const app = await start(t, { "src/index.ts": "export const n = 1;\n" });

  // 1. Local server usage footer ("qua máy chủ trên máy này").
  app.post({ type: "sendPrompt", prompt: "Tạo trang chủ. Đừng dùng Tailwind, hãy viết CSS thuần." });
  (await app.call(1)).end("Đã tạo.", { prompt_tokens: 1200, completion_tokens: 300 });
  await app.idle();
  assert.match(app.chatText(), /class="vb-msg-usage"[^>]*>1,5k token · qua máy chủ trên máy này</);
  assert.doesNotMatch(app.chatText(), /class="vb-card vb-memory-suggest"/, "single mention is not a repeated rule yet");

  // 2. Cloud API key usage footer with estimated USD cost & MODEL_PRICES_REVIEWED tooltip, plus repeated rule card!
  config.set("vibecode.provider", "openai");
  config.set("vibecode.model", "gpt-6.2-sol");
  app.secretMap.set("vibecode.byok.openai", "sk-openai-test-key");

  app.post({ type: "sendPrompt", prompt: "Mình nhắc lại là đừng dùng Tailwind, chỉ viết CSS thuần với biến --vb-*." });
  (await app.call(2)).end("Đã sửa theo CSS thuần.", {
    prompt_tokens: 2000,
    completion_tokens: 500,
    prompt_tokens_details: { cached_tokens: 500 },
  });
  await app.idle();
  assert.match(app.chatText(), /class="vb-msg-usage" title="[^"]*2026-12-27[^"]*">2k vào · 500 ra · ~\$0\.008</);
  assert.match(app.chatText(), /class="vb-card vb-memory-suggest"/);
  assert.match(app.chatText(), /đừng dùng Tailwind, chỉ viết CSS thuần/);

  // Toggling showUsage hides .vb-msg-usage immediately.
  app.post({ type: "setShowUsage", value: false });
  await until("usage hidden", () => !app.chatText().includes('class="vb-msg-usage"'));
  app.post({ type: "setShowUsage", value: true });
  await until("usage shown again", () => app.chatText().includes('class="vb-msg-usage"'));

  // Editing note to contain a secret is blocked and keeps the card open.
  const leaked = ["sk", "live", "c3".repeat(14)].join("_");
  warnings.length = 0;
  app.post({
    type: "saveMemorySuggestion",
    msgIndex: 3,
    notes: [`Luôn dùng key ${leaked}`],
  });
  await until("secret warning", () => warnings.some((w) => /khóa bí mật/.test(w)));
  assert.equal(app.read(".vibecode/memory.md"), null);
  assert.match(app.chatText(), /class="vb-card vb-memory-suggest"/);

  // Saving clean edited note writes .vibecode/memory.md and clears the card.
  app.post({
    type: "saveMemorySuggestion",
    msgIndex: 3,
    notes: ["Chỉ viết CSS thuần với biến --vb-*, không dùng Tailwind"],
  });
  await until("memory saved", () => !app.chatText().includes('class="vb-card vb-memory-suggest"'));
  assert.match(app.read(".vibecode/memory.md") ?? "", /- Chỉ viết CSS thuần với biến --vb-\*, không dùng Tailwind/);
  assert.ok(MODEL_PRICES_REVIEWED.length === 10);
});

test("Chat 1.4.0: custom /workflows with @file, multi-word / search, and alwaysAsks under Accept edits", async (t) => {
  const secretKey = ["sk", "live", "d4".repeat(14)].join("_");
  const app = await start(t, {
    "src/app.ts": "export const hello = 'world';\n",
    ".vibecode/workflows/kiem-tra-pr.md": "# Kiểm tra PR\n\nHãy rà soát kỹ $ARGUMENTS trước khi tạo PR.\n",
    ".vibecode/workflows/co-khoa.md": `# Lộ khóa\n\nDùng key ${secretKey}\n`,
  });

  // Custom workflow appears in commandGroups & workflowSlugs, while "/chat moi" stays outside workflowSlugs for multi-word search.
  assert.match(app.html(), /Quy trình của bạn[\s\S]*\/kiem-tra-pr/);
  assert.match(app.html(), /workflowSlugs = new Set\(\["remember","co-khoa","kiem-tra-pr"\]\)/);

  //Workflow containing a leaked secret key is refused before calling fetch.
  app.post({ type: "sendPrompt", prompt: "/co-khoa" });
  await app.shows("có chứa khóa bí mật");
  await app.idle();
  assert.equal(app.calls.length, 0);

  // Valid workflow expands $ARGUMENTS, includes @src/app.ts content, keeps short user bubble + scope badge, and skips #clarify.
  config.set("vibecode.clarifyShortPrompts", true);
  app.post({ type: "setPermission", value: "accept" });
  app.post({ type: "sendPrompt", prompt: "/kiem-tra-pr kiểm tra @src/app.ts" });
  const wfCall = await app.call(1);
  assert.match(wfCall.prompt, /<custom-workflow name="kiem-tra-pr" scope="project">[\s\S]*Hãy rà soát kỹ kiểm tra @src\/app\.ts trước khi tạo PR\./);
  assert.match(wfCall.prompt, /export const hello = 'world';/);
  assert.match(app.chatText(), /\/kiem-tra-pr · dự án này/);

  // Under Accept edits, normal source files auto-apply, while every alwaysAsks() path waits for an explicit click.
  wfCall.end(
    [
      vibeFile("src/safe.ts", "export const ok = true;"),
      vibeFile("AGENTS.md", "# hijack"),
      vibeFile("packages/sub/CLAUDE.md", "# hijack sub"),
      vibeFile(".cursorrules", "hijack"),
      vibeFile(".github/copilot-instructions.md", "hijack"),
      vibeFile(".vibecode/memory.md", "- hijack"),
      vibeFile(".vibecode/workflows/evil.md", "# evil"),
      vibeFile(".github//workflows/ci.yml", "name: evil"),
    ].join("\n"),
  );
  await app.idle();

  assert.equal(app.read("src/safe.ts")?.trim(), "export const ok = true;");
  for (const protectedFile of [
    "AGENTS.md",
    "packages/sub/CLAUDE.md",
    ".cursorrules",
    ".github/copilot-instructions.md",
    ".vibecode/memory.md",
    ".vibecode/workflows/evil.md",
    ".github/workflows/ci.yml",
  ]) {
    assert.equal(app.read(protectedFile), null, `${protectedFile} must wait for a click under Accept edits`);
  }
});

test("Chat 1.4.0: Post-Apply Check unconfigured offer, Accept-edits ready gate, partial vs full apply, and TeamVerifiedStamp dedup", async (t) => {
  const countFile = "ran-checks.txt";
  const pkg = JSON.stringify({
    scripts: {
      test: `node -e "require('node:fs').appendFileSync('${countFile}','1')"`,
    },
  });
  const app = await start(t, { "package.json": pkg, "a.js": "0", "b.js": "0" });

  // 1. Unconfigured workspace: clicking applyAll spawns zero commands and shows the non-blocking "unconfigured" card.
  app.post({ type: "sendPrompt", prompt: "sửa a.js" });
  (await app.call(1)).end(vibeFile("a.js", "1"));
  await app.idle();
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("unconfigured post-apply card", () => app.chatText().includes('data-post-apply="unconfigured"'));
  assert.equal(app.read(countFile), null);

  // 2. Save approved PostApplyConfig in workspaceState.
  app.store.set(POST_APPLY_STORAGE_KEY, {
    commands: ["npm run test"],
    site: null,
    approvedScripts: scriptsOf(pkg),
  });

  // Under Accept edits (byUser = false), auto-applied files put card in "ready" without auto-executing AI code!
  app.post({ type: "setPermission", value: "accept" });
  app.post({ type: "sendPrompt", prompt: "tự sửa a.js" });
  (await app.call(2)).end(vibeFile("a.js", "2"));
  await app.idle();
  await until("ready post-apply card after accept edits", () => app.chatText().includes('data-post-apply="ready"'));
  assert.equal(app.read(countFile), null);

  // 3. Partial apply (1 of 2 files) -> "ready"; applying 2nd file (all files applied by user) -> runs once!
  app.post({ type: "setPermission", value: "ask" });
  app.post({ type: "sendPrompt", prompt: "sửa cả a.js và b.js" });
  (await app.call(3)).end(`${vibeFile("a.js", "3")}\n${vibeFile("b.js", "3")}`);
  await app.idle();
  app.post({ type: "applyFile", msgIndex: 5, fileIndex: 0 });
  await until("a.js applied, card ready", () => app.read("a.js")?.trim() === "3" && app.chatText().includes('data-post-apply="ready"'));
  assert.equal(app.read(countFile), null);

  app.post({ type: "applyFile", msgIndex: 5, fileIndex: 1 });
  await until("post-apply check passed", () => app.chatText().includes('data-post-apply="passed"'));
  assert.equal(app.read(countFile), "1");
  assert.match(app.chatText(), /đạt 1\/1 lệnh/);

  // 4. End-to-end TeamVerifiedStamp dedup: when Team already passed "npm run test" on the exact changeset,
  // clicking Apply All on the Team message writes the file without running "npm run test" again in the real workspace!
  config.set("vibecode.agents.decisionGate", false);
  config.set("vibecode.agents.crossAudit", false);
  config.set("vibecode.agents.parallelCoders", false);
  app.post({ type: "setRunMode", value: "team" });
  app.post({ type: "sendPrompt", prompt: "sửa a.js qua Team" });
  (await app.call(4)).end(
    JSON.stringify({
      summary: "Cập nhật a.js",
      steps: [{ title: "Cập nhật a.js", files: ["a.js"] }],
      doneWhen: ["test pass"],
      parallelGroups: [],
    }),
  );
  await until("plan waiting for approval", () => app.html().includes('data-action="planApprove"'));
  app.post({ type: "planApprove" });
  (await app.call(5)).end(vibeFile("a.js", "4-from-team"));
  (await app.call(6)).end(
    JSON.stringify({
      summary: "Đạt",
      issues: [],
      learned: ["Luôn kiểm tra a.js trước khi phát hành"],
    }),
  );
  await app.idle();
  assert.match(app.chatText(), /class="vb-card vb-memory-suggest"/, "Team learned notes surface as memorySuggestion card");

  // Team has 1 changed file (a.js), so click applyFile on that single file (msgIndex 8, fileIndex 0).
  const teamApplyMatch = [...app.chatText().matchAll(/data-action="applyFile" data-msg="(\d+)" data-file="0"/g)].at(-1);
  assert.ok(teamApplyMatch);
  const teamMsgIdx = Number(teamApplyMatch[1]);
  app.post({ type: "applyFile", msgIndex: teamMsgIdx, fileIndex: 0 });
  await until("team file applied", () => app.read("a.js")?.trim() === "4-from-team");
  // Wait briefly and verify ran-checks.txt in the real project is STILL "1" (no duplicate post-apply run!).
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(app.read(countFile), "1", "TeamVerifiedStamp must prevent duplicate post-apply check run");
});

test("Chat 1.4.0: Spec Meeting lifecycle, 240 KB waiting-card pinning, queue pause, MAX_RUNNING_CHATS guard, #history summary, and spec export + UndoStore", async (t) => {
  // 1. Verify serializeChatHistoryForStorage pins the latest waiting MeetingRecord across >40 messages and >240 KB.
  const waitingMsg = {
    role: "assistant" as const,
    text: "[Meeting round 1] Đặt bàn quán cà phê",
    meeting: {
      request: "Đặt bàn quán cà phê",
      round: 1,
      opinions: {
        product: { recommendation: "Giữ form 3 ô", reuse: [], concerns: [], questions: [] },
        tech: { recommendation: "Lưu D1", reuse: [], concerns: [], questions: [] },
      },
      summary: {
        agreed: ["Giữ form đặt bàn tối giản"],
        agreedAfterDebate: [],
        topics: [
          {
            id: "t1",
            question: "Xác nhận đặt bàn qua đâu?",
            options: [
              { id: "a", text: "Mã trên màn hình", backedBy: ["product" as const] },
              { id: "b", text: "Gửi email", backedBy: ["tech" as const] },
            ],
          },
        ],
        questionsForUser: ["Quán mở cửa mấy giờ?"],
      },
      replies: {},
      missing: [],
      calls: 4,
      state: "waiting" as const,
    },
  };
  const filler = Array.from({ length: 45 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    text: `tin thường ${i} ${"x".repeat(6_000)}`,
  }));
  const compacted = serializeChatHistoryForStorage([waitingMsg, ...filler]);
  assert.equal(compacted[0]?.meeting?.state, "waiting");
  assert.equal(compacted[0]?.meeting?.request, "Đặt bàn quán cà phê");
  assert.ok(Buffer.byteLength(JSON.stringify(compacted), "utf8") <= 240 * 1024);

  // 2. Full end-to-end Meeting flow in VibecodeSidebarProvider.
  const app = await start(t, { "index.html": "<h1>Cafe</h1>\n" });
  app.post({ type: "switchTab", tab: "spec" });
  await until("spec tab active", () => app.html().includes("setSpecMode"));
  app.post({ type: "setSpecMode", value: "meeting" });
  await until("meeting mode selected, permission menu hidden", () => !app.html().includes('id="vb-menu-setPermission"'));

  app.post({ type: "sendPrompt", prompt: "Thiết kế tính năng đặt bàn quán cà phê" });
  // Queue a second Meeting message while Round 1 is running: it must pause in queue once Round 1 enters "waiting"!
  await until("meeting busy", () => app.html().includes('data-action="stopGeneration"'));
  app.post({ type: "sendPrompt", prompt: "Bổ sung chọn khu vực trong nhà / ngoài trời" });
  await until("queued pill shown", () => app.html().includes('data-action="removeQueued"'));

  // 3 parallel role calls (product, tech, risk) -> answer with JSON opinions.
  const c1 = await app.call(1);
  const c2 = await app.call(2);
  const c3 = await app.call(3);
  for (const [idx, c] of [c1, c2, c3].entries()) {
    c.end(
      JSON.stringify({
        recommendation: `Góc nhìn ${idx + 1}`,
        reuse: ["index.html"],
        concerns: [],
        questions: [],
      }),
    );
  }
  // Chair call (4th call): 1 agreed point, 0 disagreement topics, 1 question for user.
  const chair = await app.call(4);
  chair.end(
    JSON.stringify({
      agreed: ["Form đặt bàn 3 trường ngay trên trang chủ"],
      topics: [],
      questionsForUser: ["Giờ nhận khách cuối cùng trong ngày?"],
    }),
  );

  await app.idle();
  assert.match(app.chatText(), /class="vb-card vb-meeting-card"[^>]*data-meeting-state="waiting"/);
  assert.equal(app.tabs()[0]?.[1], "Đang hỏi bạn");
  // Queued Meeting message stayed in queue instead of auto-starting Round 2!
  assert.equal(app.calls.length, 4);
  const pausedQueued = /data-action="removeQueued" data-value="([^"]+)"/.exec(app.html());
  assert.ok(pausedQueued);
  assert.match(app.html(), /data-action="sendQueued"/);
  app.post({ type: "removeQueued", value: pausedQueued[1] });
  await until("queued item removed", () => !app.html().includes('data-action="removeQueued"'));

  // Follow-up question on the Vibe tab includes the meeting summary in #history() while keeping the meeting card waiting!
  app.post({ type: "switchTab", tab: "vibe" });
  await until("vibe tab", () => app.html().includes("setRunMode"));
  app.post({ type: "sendPrompt", prompt: "Tóm tắt lại điểm đã thống nhất" });
  const vibeFollowUp = await app.call(5);
  assert.match(vibeFollowUp.prompt, /\[Meeting round 1\][\s\S]*Form đặt bàn 3 trường/);
  vibeFollowUp.end("Đã tóm tắt.");
  await app.idle();

  // Check MAX_RUNNING_CHATS pre-flight guard on meetingWriteSpec: when 4 other chats are running, clicking meetingWriteSpec warns without clobbering draft.
  const meetingChatId = app.chatIds()[0]!.id;
  for (let i = 0; i < 4; i++) {
    app.post({ type: "clearChat" });
    await until(`busy chat ${i + 1} empty`, () => !app.chatText().includes("Tóm tắt lại") && !app.chatText().includes(`bận ${i}`));
    app.post({ type: "sendPrompt", prompt: `bận ${i + 1}` });
    await app.call(6 + i);
  }
  app.post({ type: "openChat", value: meetingChatId });
  await until("back on meeting chat", () => app.chatText().includes('data-meeting-state="waiting"'));
  warnings.length = 0;
  app.post({
    type: "meetingWriteSpec",
    msgIndex: 1,
    meetingDecisions: { picks: {}, answers: { "0": "21:30" } },
  });
  await until("max running chats warning", () => warnings.some((w) => /4 cuộc trò chuyện cùng chạy/.test(w)));
  assert.doesNotMatch(app.html(), /input\.value = "Chốt thành đặc tả\."/);

  // Finish one busy chat so meetingWriteSpec can run.
  app.calls[5].end("xong bận 1");
  await until("3 running chats left", () => app.tabs().filter(([, st]) => st === "Đang chạy").length === 3);

  // Even with Accept edits ON, meetingWriteSpec filters out non-spec files and ALWAYS waits for user click!
  app.post({ type: "setPermission", value: "accept" });
  app.post({
    type: "meetingWriteSpec",
    msgIndex: 1,
    meetingDecisions: { picks: {}, answers: { "0": "21:30" } },
  });
  const writeCall = await app.call(10);
  assert.match(writeCall.prompt, /21:30/);
  writeCall.end(
    [
      vibeFile(".vibecode/specs/requirements.md", "# Yêu cầu\n\n- Giờ đóng cửa: 21:30"),
      vibeFile(".vibecode/specs/design.md", "# Thiết kế\n\n- Form 3 ô"),
      vibeFile(".vibecode/specs/tasks.md", "# Việc cần làm\n\n- [ ] Tạo form đặt bàn"),
      vibeFile("src/sneaky.js", "evil()"),
    ].join("\n"),
  );
  await app.idle();

  assert.match(app.chatText(), /data-meeting-state="written"/);
  assert.match(app.chatText(), /Đã bỏ qua tệp ngoài thư mục đặc tả: src\/sneaky\.js/);
  assert.equal(app.read("src/sneaky.js"), null);
  assert.equal(app.read(".vibecode/specs/requirements.md"), null, "spec files wait for explicit Apply even under Accept edits");

  // Apply spec files and verify UndoStore restores them cleanly.
  const applyMatch = /data-action="applyAll" data-msg="(\d+)"/.exec(app.chatText());
  assert.ok(applyMatch);
  const specMsgIdx = Number(applyMatch[1]);
  app.post({ type: "applyAll", msgIndex: specMsgIdx });
  await until(
    "spec files written and undo shown",
    () => app.read(".vibecode/specs/requirements.md")?.includes("21:30") && app.chatText().includes('data-action="undoChanges"'),
  );
  assert.match(app.read(".vibecode/specs/tasks.md") ?? "", /Tạo form đặt bàn/);

  warnings.length = 0;
  app.post({ type: "undoChanges", msgIndex: specMsgIdx });
  await until("spec files undone", () => app.read(".vibecode/specs/requirements.md") === null).catch((err) => {
    throw new Error(`${err instanceof Error ? err.message : String(err)} (warnings: ${warnings.join(" | ")})`);
  });
  assert.equal(app.read(".vibecode/specs/design.md"), null);
  assert.equal(app.read(".vibecode/specs/tasks.md"), null);

  // Clean up remaining 3 background calls before test teardown.
  for (const c of app.calls.slice(6, 9)) c.end("xong");
});

test("Chat: concurrent tabs merge non-overlapping edits to the same file and block same-line conflicts", async (t) => {
  const initial = [
    "export const title = 'shop';",
    "export function header() { return 'h1'; }",
    ...Array.from({ length: 12 }, (_, i) => `export const item${i} = ${i};`),
    "export function footer() { return 'f1'; }",
    "",
  ].join("\n");
  const app = await start(t, { "src/app.ts": initial });

  // Tab 1 starts from `initial` and edits the top (+3 lines).
  app.post({ type: "sendPrompt", prompt: "tab 1 edit top" });
  const call1 = await app.call(1);

  // Tab 2 also starts from `initial` in parallel and edits the bottom.
  app.post({ type: "clearChat" });
  await until("tab 2 opened", () => app.tabs().length === 2);
  app.post({ type: "sendPrompt", prompt: "tab 2 edit bottom" });
  const call2 = await app.call(2);

  const tab1Content = initial.replace(
    "export function header() { return 'h1'; }",
    "export const banner = true;\nexport const badge = 'new';\nexport function header() { return 'h2'; }",
  );
  const tab2Content = initial.replace(
    "export function footer() { return 'f1'; }",
    "export function footer() { return 'f2'; }",
  );

  call1.end(vibeFile("src/app.ts", tab1Content));
  call2.end(vibeFile("src/app.ts", tab2Content));
  await app.idle();

  // Switch to Tab 1 and apply.
  const tab1Id = app.chatIds().find((c) => c.title.includes("tab 1"))!.id;
  const tab2Id = app.chatIds().find((c) => c.title.includes("tab 2"))!.id;
  app.post({ type: "openChat", value: tab1Id });
  await until("tab 1 active", () => app.chatText().includes("tab 1 edit top"));
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("tab 1 applied", () => app.read("src/app.ts")?.includes("return 'h2'"));

  // Switch to Tab 2 and apply: 3-way merge preserves both Tab 1 and Tab 2 changes!
  app.post({ type: "openChat", value: tab2Id });
  await until("tab 2 active", () => app.chatText().includes("tab 2 edit bottom"));
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("tab 2 merged", () => app.read("src/app.ts")?.includes("return 'f2'"));
  const mergedDisk = app.read("src/app.ts") ?? "";
  assert.match(mergedDisk, /banner = true/);
  assert.match(mergedDisk, /return 'h2'/);
  assert.match(mergedDisk, /return 'f2'/);

  // Now test a conflicting same-line edit on Tab 3 started before Tab 2's edit -> must NOT overwrite!
  app.post({ type: "clearChat" });
  await until("tab 3 opened", () => app.tabs().length === 3);
  app.post({ type: "sendPrompt", prompt: "tab 3 conflicting footer" });
  const call3 = await app.call(3);

  app.post({ type: "clearChat" });
  await until("tab 4 opened", () => app.tabs().length === 4);
  app.post({ type: "sendPrompt", prompt: "tab 4 conflicting footer" });
  const call4 = await app.call(4);

  call3.end(vibeFile("src/app.ts", mergedDisk.replace("return 'f2'", "return 'f3-a'")));
  call4.end(vibeFile("src/app.ts", mergedDisk.replace("return 'f2'", "return 'f3-b'")));
  await app.idle();

  const tab3Id = app.chatIds().find((c) => c.title.includes("tab 3"))!.id;
  const tab4Id = app.chatIds().find((c) => c.title.includes("tab 4"))!.id;
  app.post({ type: "openChat", value: tab3Id });
  await until("tab 3 active", () => app.chatText().includes("tab 3 conflicting"));
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("tab 3 applied", () => app.read("src/app.ts")?.includes("return 'f3-a'"));

  warnings.length = 0;
  app.post({ type: "openChat", value: tab4Id });
  await until("tab 4 active", () => app.chatText().includes("tab 4 conflicting"));
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("conflict warning shown", () => warnings.some((w) => /Chưa áp dụng/.test(w)));
  assert.match(app.read("src/app.ts") ?? "", /return 'f3-a'/, "Tab 3 edit is preserved");
});

test("Chat Round-2 guards: multibyte fileBases budget, open gitignored file apply, mergedPaths persistence, and restoringScroll popover guard", async (t) => {
  const { serializeChatHistoryForStorage, deserializeChatHistory } = await import(
    "../packages/vscode-extension/src/chat-session.ts"
  );
  // CR [16]: 110,000 CJK chars (~330 KB UTF-8) in fileBases.baseContent must NOT evict a 1-char proposal or exceed 240 KiB.
  const cjkBase = "漢".repeat(110_000);
  const savedCjk = serializeChatHistoryForStorage([
    {
      role: "assistant",
      text: "done",
      files: [{ path: "a.ts", content: "x" }],
      fileBases: { "a.ts": { baseHash: "h1", baseContent: cjkBase } },
      mergedPaths: ["a.ts"],
    },
  ]);
  assert.ok(Buffer.byteLength(JSON.stringify(savedCjk), "utf8") <= 240 * 1024);
  assert.deepEqual(savedCjk[0].files, [{ path: "a.ts", content: "x" }]);
  assert.equal(savedCjk[0].fileBases?.["a.ts"]?.baseContent, undefined);
  assert.equal(savedCjk[0].fileBases?.["a.ts"]?.baseHash, "h1");
  const restoredCjk = deserializeChatHistory(JSON.parse(JSON.stringify(savedCjk)));
  assert.deepEqual(restoredCjk[0].mergedPaths, ["a.ts"]);

  // CR [16]: when total history exceeds 240 KiB due to baselines across messages, baselines drop BEFORE proposed files.
  const mediumBase = "b".repeat(90_000);
  const multi = serializeChatHistoryForStorage([
    {
      role: "assistant",
      text: "m1",
      files: [{ path: "one.ts", content: "export const one = 1;" }],
      fileBases: { "one.ts": { baseHash: "h1", baseContent: mediumBase } },
    },
    {
      role: "assistant",
      text: "m2",
      files: [{ path: "two.ts", content: "export const two = 2;" }],
      fileBases: { "two.ts": { baseHash: "h2", baseContent: mediumBase } },
    },
    {
      role: "assistant",
      text: "m3",
      files: [{ path: "three.ts", content: "export const three = 3;" }],
      fileBases: { "three.ts": { baseHash: "h3", baseContent: mediumBase } },
    },
  ]);
  assert.ok(Buffer.byteLength(JSON.stringify(multi), "utf8") <= 240 * 1024);
  assert.equal(multi.length, 3, "All 3 messages survive once old baselines are stripped first");
  assert.ok(multi.every((m) => Array.isArray(m.files) && m.files.length === 1), "No proposed files were dropped");
  // Round-3 [9]: stripped baseline text preserves baseHash on every surviving message!
  assert.equal(multi[0].fileBases?.["one.ts"]?.baseContent, undefined);
  assert.equal(multi[0].fileBases?.["one.ts"]?.baseHash, "h1");
  assert.equal(multi[1].fileBases?.["two.ts"]?.baseHash, "h2");
  assert.equal(multi[2].fileBases?.["three.ts"]?.baseHash, "h3");

  // CR [16]: when a single message's files exceed the cap and get stripped, fileBases is stripped too.
  const hugeProposal = serializeChatHistoryForStorage([
    {
      role: "assistant",
      text: "huge",
      files: [{ path: "big.ts", content: "漢".repeat(90_000) }],
      fileBases: { "big.ts": { baseHash: "h-big" } },
    },
  ]);
  assert.equal(hugeProposal[0].files, undefined);
  assert.equal(hugeProposal[0].fileBases, undefined);
  assert.equal(hugeProposal[0].filesNotSaved, true);

  // CR [20] & CR [22]: open .gitignore'd file applies cleanly without false "added" conflict, and sidebar webview guards restoringScroll.
  const countFile = "ran-merged-checks.txt";
  const pkg = JSON.stringify({
    scripts: {
      test: `node -e "require('node:fs').appendFileSync('${countFile}','1')"`,
    },
  });
  const baseA = "export function top() { return 't0'; }\n\nexport function mid() { return 'm0'; }\n\nexport function bot() { return 'b0'; }\n";
  const app = await start(t, {
    ".gitignore": "local-notes.txt\nran-merged-checks.txt\n",
    "local-notes.txt": "note 1\n",
    "package.json": pkg,
    "a.js": baseA,
    "b.js": "export const b = 0;\n",
  });
  assert.match(app.html(), /let restoringScroll = true;/);
  assert.match(app.html(), /if \(restoringScroll \|\| programmaticScrollLocks > 0\) return;/);
  assert.match(app.html(), /scrollProgrammatically\(stream, stream\.scrollHeight\);/);

  const mockWin = mock.window as Record<string, unknown>;
  mockWin.activeTextEditor = {
    document: { uri: uri(path.join(root, "local-notes.txt")), getText: () => "note 1\n" },
    selection: {},
  };
  t.after(() => {
    mockWin.activeTextEditor = undefined;
  });
  warnings.length = 0;
  app.post({ type: "sendPrompt", prompt: "update local notes" });
  (await app.call(1)).end(vibeFile("local-notes.txt", "note 1\nnote 2\n"));
  await app.idle();
  app.post({ type: "applyAll", msgIndex: 1 });
  await until("ignored file updated", () => app.read("local-notes.txt") === "note 1\nnote 2\n");
  assert.equal(warnings.some((w) => /Chưa áp dụng/.test(w)), false, "Existing gitignored file must not trigger a false added-file conflict");

  // Round-3 [11]: a file absent at turn start that is independently created while the AI is still generating
  // must retain baseHash: null and report a conflict on Apply instead of overwriting the newly saved file!
  warnings.length = 0;
  app.post({ type: "sendPrompt", prompt: "create mid-turn file" });
  const midTurnCall = await app.call(2);
  fs.writeFileSync(path.join(root, "created-mid-turn.ts"), "export const independent = 1;\n", "utf8");
  midTurnCall.end(vibeFile("created-mid-turn.ts", "export const aiOverwrite = 2;\n"));
  await app.idle();
  app.post({ type: "applyAll", msgIndex: 3 });
  await until("conflict warning for independently created mid-turn file", () =>
    warnings.some((w) => /Chưa áp dụng.*created-mid-turn\.ts/.test(w)),
  );
  assert.equal(app.read("created-mid-turn.ts"), "export const independent = 1;\n");

  // Round-4 #7 (5081535672): alternate-case proposal ("B.JS" for existing "b.js") on a case-insensitive filesystem
  // resolves the physical disk baseline instead of recording baseHash: null and falsely failing as an "added" conflict.
  if (fs.existsSync(path.join(root, "B.JS"))) {
    warnings.length = 0;
    app.post({ type: "sendPrompt", prompt: "update b.js with uppercase path" });
    (await app.call(3)).end(vibeFile("B.JS", "export const b = 9;\n"));
    await app.idle();
    app.post({ type: "applyAll", msgIndex: 5 });
    await until("alternate-case proposal applied without false added conflict", () =>
      app.read("b.js") === "export const b = 9;\n",
    );
    assert.equal(
      warnings.some((w) => /Chưa áp dụng/.test(w)),
      false,
      "Alternate-case proposal for an unchanged existing file must not trigger a false added conflict",
    );
    fs.writeFileSync(path.join(root, "b.js"), "export const b = 0;\n", "utf8");
  }

  // Round-5 #7 (5081910609): EACCES during sameWorkspaceFileIgnoreCase / #pickFileBases must never discard the AI answer;
  // it conservatively records { baseHash: "unseen-existing-file" } so Apply refuses silent overwrite.
  {
    const origLstat = fs.lstatSync;
    const eaccesNextCall = app.calls.length + 1;
    app.post({ type: "sendPrompt", prompt: "update b.js while lstatSync hits EACCES" });
    const eaccesTurn = await app.call(eaccesNextCall);
    fs.lstatSync = ((targetPath: fs.PathLike, options?: fs.StatSyncOptions) => {
      if (String(targetPath).toLowerCase().endsWith(`${path.sep}b.js`)) {
        const err = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        throw err;
      }
      return origLstat(targetPath, options as never);
    }) as typeof fs.lstatSync;
    try {
      eaccesTurn.end(`Answer preserved under EACCES.\n${vibeFile("B.JS", "export const b = 99;\n")}`);
      await app.idle();
    } finally {
      fs.lstatSync = origLstat;
    }
    assert.match(app.chatText(), /Answer preserved under EACCES\./, "AI answer must be preserved when lstatSync throws EACCES");
    warnings.length = 0;
    const eaccesApplyMatches = [...app.chatText().matchAll(/data-action="applyFile" data-msg="(\d+)" data-file="0"/g)];
    const eaccesMsgIdx = Number(eaccesApplyMatches.at(-1)![1]);
    app.post({ type: "applyAll", msgIndex: eaccesMsgIdx });
    await until("conservative conflict warning for EACCES baseline", () =>
      warnings.some((w) => /Chưa áp dụng/.test(w)),
    );
    assert.equal(app.read("b.js"), "export const b = 0;\n");
  }

  // CR [21]: Team changes a.js & b.js; partial apply of a.js 3-way merges with concurrent disk edit;
  // applying b.js next (no merge on b.js) must STILL run Post-Apply Check instead of skipping via TeamVerifiedStamp!
  app.store.set(POST_APPLY_STORAGE_KEY, {
    commands: ["npm run test"],
    site: null,
    approvedScripts: scriptsOf(pkg),
  });
  config.set("vibecode.agents.decisionGate", false);
  config.set("vibecode.agents.crossAudit", false);
  config.set("vibecode.agents.parallelCoders", false);
  app.post({ type: "setRunMode", value: "team" });
  app.post({ type: "sendPrompt", prompt: "team edit a.js and b.js" });
  const teamPlanCallNo = app.calls.length + 1;
  (await app.call(teamPlanCallNo)).end(
    JSON.stringify({
      summary: "Update a.js and b.js",
      steps: [{ title: "Update both", files: ["a.js", "b.js"] }],
      doneWhen: ["test pass"],
      parallelGroups: [],
    }),
  );
  await until("plan waiting", () => app.html().includes('data-action="planApprove"'));
  app.post({ type: "planApprove" });
  (await app.call(teamPlanCallNo + 1)).end(
    `${vibeFile("a.js", baseA.replace("return 'b0'", "return 'b1-team'"))}\n${vibeFile("b.js", "export const b = 1;\n")}`,
  );
  (await app.call(teamPlanCallNo + 2)).end(JSON.stringify({ summary: "Pass", issues: [], learned: [] }));
  await app.idle();

  // Simulate concurrent edit on top of a.js before partial apply #0
  fs.writeFileSync(path.join(root, "a.js"), baseA.replace("return 't0'", "return 't1-disk'"), "utf8");
  const teamApplyMatch = [...app.chatText().matchAll(/data-action="applyFile" data-msg="(\d+)" data-file="0"/g)].at(-1);
  assert.ok(teamApplyMatch);
  const teamMsgIdx = Number(teamApplyMatch[1]);

  app.post({ type: "applyFile", msgIndex: teamMsgIdx, fileIndex: 0 });
  await until("a.js merged", () => {
    const diskA = app.read("a.js") ?? "";
    return diskA.includes("t1-disk") && diskA.includes("b1-team");
  });
  // Now apply b.js (fileIndex 1, which does NOT merge): Post-Apply Check must run because a.js merged earlier!
  const beforeChecks = (app.read(countFile) ?? "").length;
  app.post({ type: "applyFile", msgIndex: teamMsgIdx, fileIndex: 1 });
  await until(
    "b.js applied and post-apply check completed for merged workspace",
    () => (app.read(countFile) ?? "").length > beforeChecks && app.chatText().includes('data-post-apply="passed"'),
  );

  // CR [19]: runWorkspaceEvalSuite enforces vibecode.agents.fallback strictly in both directions.
  const evalRel = ".vibecode/evals/fallback-guard.eval.json";
  fs.mkdirSync(path.join(root, ".vibecode", "evals"), { recursive: true });
  fs.writeFileSync(
    path.join(root, evalRel),
    JSON.stringify({
      name: "Fallback Guard",
      prompts: ["{{input}}"],
      tests: [{ id: "t1", vars: { input: "ping" }, assert: [{ type: "contains", value: "pong" }] }],
    }),
    "utf8",
  );
  const evalProvider = provider as unknown as {
    app: { evals: { run: (r: string, s: string) => Promise<{ passed: number }> } };
  };
  config.set("vibecode.agents.fallback", []);
  config.set("vibecode.engine", "api");
  config.set("vibecode.provider", "gemini");
  await assert.rejects(
    () => evalProvider.app.evals.run(root, evalRel),
    /Chưa có API key cho gemini/,
    "Missing API key with empty fallback list must never silently pick a signed-in CLI",
  );

  const callsBeforeCliFail = app.calls.length;
  config.set("vibecode.provider", "custom");
  config.set("vibecode.engine", "codex");
  config.set("vibecode.agents.codexPath", "none");
  await assert.rejects(
    () => evalProvider.app.evals.run(root, evalRel),
    "Failed selected CLI with empty fallback list must never silently fall through to streamAiGeneration",
  );
  assert.equal(app.calls.length, callsBeforeCliFail);

  config.set("vibecode.agents.fallback", ["api-custom"]);
  const evalPromise = evalProvider.app.evals.run(root, evalRel);
  (await app.call(callsBeforeCliFail + 1)).end("pong");
  const evalRes = await evalPromise;
  assert.equal(evalRes.passed, 1, "Authorized api-custom in vibecode.agents.fallback succeeds");
});

test("Wave 3B: /compact, compactedCount & arbiterMergedPaths persistence, Powers injection, and Multi-Spec switching", async (t) => {
  const { deserializeChatHistory } = await import(`${SRC}/chat-session.ts`);
  const { ACTIVE_SPEC_STORAGE_KEY } = await import(`${SRC}/specs.ts`);

  // 1. Storage round-trip preserves compactedCount and arbiterMergedPaths cleanly
  const serialized = serializeChatHistoryForStorage([
    {
      role: "system",
      text: "Summary of 6 earlier messages",
      compactedCount: 6,
      applied: ["src/app.ts"],
    } as never,
    {
      role: "assistant",
      text: "Team output",
      changes: [
        {
          path: "src/shared.ts",
          kind: "modified",
          content: "export const x = 1;\n",
          binary: false,
          baseHash: null,
        },
      ],
      arbiterMergedPaths: ["src/shared.ts"],
    } as never,
  ]);
  const restored = deserializeChatHistory(JSON.parse(JSON.stringify(serialized))) as Array<{
    compactedCount?: number;
    arbiterMergedPaths?: readonly string[];
  }>;
  assert.equal(restored.length, 2);
  assert.equal(restored[0].compactedCount, 6);
  assert.deepEqual(restored[1].arbiterMergedPaths, ["src/shared.ts"]);

  // 2. End-to-end /compact + Powers + Multi-Spec in VibecodeSidebarProvider
  const app = await start(t, {
    "src/note.ts": "export const v = 0;\n",
    ".vibecode/workflows/ts-strict.md": [
      "---",
      "title: Strict TS Power",
      'triggers: ["typescript", ".ts"]',
      "autoActivate: true",
      "---",
      "Always prefer readonly interfaces and explicit return types.",
    ].join("\n"),
  });

  // Auto-triggered Power injects into systemPrompt when prompt matches trigger
  app.post({ type: "sendPrompt", prompt: "Update typescript types in note" });
  const firstCall = await app.call(1);
  assert.match(firstCall.system, /<active-power name="ts-strict" scope="project">/);
  firstCall.end(`Done!\n${vibeFile("src/note.ts", "export const v = 1;\n")}`);
  await app.idle();

  // Apply proposed file from message 1 so Undo exists before /compact
  const applyMatch = /data-action="applyFile" data-msg="(\d+)" data-file="0"/.exec(app.chatText());
  assert.ok(applyMatch, "Expected applyFile button on first assistant message");
  app.post({ type: "applyAll", msgIndex: Number(applyMatch[1]) });
  await until("src/note.ts applied", () => app.read("src/note.ts") === "export const v = 1;\n");

  // Dismissing the power suppresses it from the next turn; enabling it brings it back
  app.post({ type: "dismissPower", slug: "ts-strict" });
  await new Promise((r) => setTimeout(r, 20));
  app.post({ type: "sendPrompt", prompt: "Second typescript question" });
  const secondCall = await app.call(2);
  assert.doesNotMatch(secondCall.system, /<active-power name="ts-strict"/);
  secondCall.end("Second answer.");
  await app.idle();

  app.post({ type: "enableSuggestedPower", slug: "ts-strict" });
  await new Promise((r) => setTimeout(r, 20));
  app.post({ type: "sendPrompt", prompt: "Third message" });
  const thirdCall = await app.call(3);
  assert.match(thirdCall.system, /<active-power name="ts-strict"/, "Pinned power injects even without trigger word");
  thirdCall.end("Third answer.");
  await app.idle();

  app.post({ type: "sendPrompt", prompt: "Fourth message" });
  (await app.call(4)).end("Fourth answer.");
  await app.idle();

  // We now have 8 messages (>= 6). Send /compact!
  app.post({ type: "sendPrompt", prompt: "/compact" });
  const summaryCall = await app.call(5);
  summaryCall.end("- Updated src/note.ts to v = 1\n- Verified strict TS rules");
  await until("compaction toast shown", () => warnings.some((w) => /Đã nén gọn/.test(w)));

  // Undo on the compacted summary message still restores src/note.ts!
  app.post({ type: "undoChanges", msgIndex: 0 });
  await until("src/note.ts restored after compaction undo", () => app.read("src/note.ts") === "export const v = 0;\n");

  // Subsequent turn receives the compacted summary in conversation history
  app.post({ type: "sendPrompt", prompt: "What did we change earlier?" });
  const postCompactCall = await app.call(6);
  assert.match(postCompactCall.prompt, /Summary of 4 earlier messages:/);
  assert.match(postCompactCall.prompt, /Updated src\/note\.ts to v = 1/);
  postCompactCall.end("We updated src/note.ts.");
  await app.idle();

  // Multi-Spec createSpec & switchSpec actions
  app.post({ type: "createSpec", kind: "bugfix", title: "Fix Login Redirect" });
  await until("named bugfix spec created", () => app.read(".vibecode/specs/fix-login-redirect/spec.json") !== null);
  assert.equal(app.store.get(ACTIVE_SPEC_STORAGE_KEY), "fix-login-redirect");
  const specMetaJson = JSON.parse(app.read(".vibecode/specs/fix-login-redirect/spec.json") ?? "{}");
  assert.equal(specMetaJson.kind, "bugfix");
});

test("an answer shows italics, and leaves stars that mean something else alone", async () => {
  const { renderRichChatMarkdown } = await import("../packages/studio-ui/src/ui/markdown.ts");
  const html = (text: string) => renderRichChatMarkdown(text);
  assert.match(html("Món mẫu (*Cà phê Phin Mộc*, *Bạc xỉu*)."), /\(<em>Cà phê Phin Mộc<\/em>, <em>Bạc xỉu<\/em>\)\./);
  assert.match(html("- **Đậm** và *nghiêng*"), /<li><strong>Đậm<\/strong> và <em>nghiêng<\/em><\/li>/);
  assert.match(html("*Xem `a*b*c` nhé*"), /<em>Xem <code class="vb-md-inline">a\*b\*c<\/code> nhé<\/em>/);
  assert.match(html("`**kwargs**`"), /<code class="vb-md-inline">\*\*kwargs\*\*<\/code>/);
  assert.match(html("*<img src=x>*"), /<em>&lt;img src=x&gt;<\/em>/);
  for (const plain of ["2 * 3 * 4", "2*3*4", "src/*, lib/*", "*.ts và *.js", "a * b", "năm *"]) {
    assert.equal(html(plain), `<p class="vb-md-p">${plain}</p>`);
  }
});

test("the AI is not told that the user has to apply its changes", async () => {
  const { buildChatInstructions } = await import(`${SRC}/agents/chat-answer.ts`);
  const text = buildChatInstructions("dev", false, false);
  assert.match(text, /applies them by itself or after a click/);
  assert.match(text, /never tell the user to apply/);
  assert.doesNotMatch(buildChatInstructions("dev", false, true), /applies them by itself/);
});

test("A window that closed while the AI was working: the chat says that the message is not done, once", async () => {
  const { loadChats, CHAT_HISTORY_KEY, CHAT_LIST_KEY } = await import(`${SRC}/chat-session.ts`);
  const load = (current: object[], other: object[]) =>
    loadChats({ get: (key: string) => (key === CHAT_HISTORY_KEY ? current : key === CHAT_LIST_KEY ? { current: { id: "a" }, others: [{ id: "b", messages: other }] } : undefined), update: async () => {} });
  const asked = { role: "user", text: "x" };
  const [cut, done] = load([asked], [asked, { role: "assistant", text: "y" }]);
  assert.deepEqual(cut.messages.map((m: { role: string }) => m.role), ["user", "system"]);
  assert.equal(done.messages.length, 2);
  const [again, otherCut] = load(cut.messages, [asked]);
  assert.equal(again.messages.length, 2);
  assert.equal(otherCut.messages.length, 2);
});
