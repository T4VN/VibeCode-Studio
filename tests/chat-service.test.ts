import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

/** The chats without any page: no extension is started, and no webview exists. */
const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });
type Uri = ReturnType<typeof uri>;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-chat-service-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const shown: string[] = [];
const ask = async (text: string) => void shown.push(text);
const openDocument = async (at: Uri) => {
  const doc = {
    uri: at,
    isDirty: false,
    text: fs.readFileSync(at.fsPath, "utf8"),
    getText: () => doc.text,
    positionAt: (offset: number) => offset,
    save: async () => {
      fs.writeFileSync(at.fsPath, doc.text);
      return true;
    },
  };
  docs.push(doc);
  return doc;
};
const docs: { uri: Uri; text: string; isDirty: boolean }[] = [];
const noop = () => ({ dispose() {} });
const mock: Record<string, unknown> = {
  Uri: { file: uri, parse: uri, joinPath: (base: Uri, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
  Range: class {},
  EventEmitter: class { event = noop; fire() {} dispose() {} },
  CodeAction: class {},
  CodeActionKind: { QuickFix: 1 },
  ConfigurationTarget: { Global: 1 },
  WorkspaceEdit: class {
    ops: (() => void)[] = [];
    createFile(at: Uri, opts?: { contents?: Uint8Array }) {
      this.ops.push(() => fs.writeFileSync(at.fsPath, opts?.contents ?? ""));
    }
    deleteFile(at: Uri) {
      this.ops.push(() => fs.rmSync(at.fsPath));
    }
    replace(at: Uri, _range: unknown, text: string) {
      this.ops.push(() => {
        const open = docs.findLast((d) => d.uri.fsPath === at.fsPath);
        if (open) open.text = text;
      });
    }
  },
  env: { language: "vi", appName: "Test" },
  window: { tabGroups: { all: [] }, state: { focused: true }, showInformationMessage: ask, showWarningMessage: ask, showErrorMessage: ask },
  workspace: {
    isTrusted: true,
    workspaceFolders: [{ name: "demo", uri: uri(root) }],
    textDocuments: docs,
    getWorkspaceFolder: () => ({ uri: uri(root) }),
    asRelativePath: (at: Uri) => path.relative(root, at.fsPath).replaceAll("\\", "/"),
    getConfiguration: () => ({ get: (key: string) => (key === "postApplyCheck" ? false : undefined), update: async () => {} }),
    openTextDocument: openDocument,
    applyEdit: async (edit: { ops: (() => void)[] }) => {
      for (const op of edit.ops) op();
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
Object.assign(globalThis, { chatServiceVscodeMock: mock });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(
            Object.keys(mock).map((key) => `export const ${key} = globalThis.chatServiceVscodeMock.${key};`).join("\n"),
          )}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});
const SRC = "../packages/vscode-extension/src";
const { ChatService } = await import(`${SRC}/chat-service.ts`);
const { UndoStore } = await import(`${SRC}/agents/undo-store.ts`);

interface FakeTurn {
  readonly prompt: string;
  readonly spec: boolean;
  readonly signal: AbortSignal;
  readonly chat: { push(message: object): void; id: string };
  onFeedItem(item: object): void;
}
function start(answer: (turn: FakeTurn) => Promise<void>) {
  const store = new Map<string, unknown>();
  const closed: string[] = [];
  const service = new ChatService({
    workspaceState: { get: (key: string) => store.get(key), update: async (key: string, value: unknown) => void store.set(key, value) },
    globalState: undefined,
    undoStore: new UndoStore(null),
    answer,
    writeText: async () => ({ text: "" }),
    closeChatCopy: async (id: string) => void closed.push(id),
    specOf: () => ({ slug: "shop", kind: "feature" }),
    autoApplies: () => false,
    suppressSaves: () => () => {},
    suppressSavesFor: () => {},
    previewOrigin: async () => null,
    runEvalSuite: async () => assert.fail("no eval may run"),
  } as never);
  return { service, closed, store };
}

test("Two interfaces that listen to the chats get the same events, in the order in which things happen", async () => {
  const { service } = start(async (turn) => {
    turn.onFeedItem({ stage: "coder", lane: "shared", roleLabel: "Chat", backendLabel: "AI", kind: "text", text: "a" });
    turn.chat.push({ role: "assistant", text: `Xong: ${turn.prompt}` });
  });
  const first: string[] = [];
  const second: string[] = [];
  service.listen((event: { type: string }) => void first.push(event.type));
  const stop = service.listen((event: { type: string }) => void second.push(event.type));
  await service.send("Thêm nút", false);
  assert.deepEqual(first, second);
  assert.deepEqual(first.filter((type) => type !== "changed"), ["started", "feed", "finished"]);
  assert.equal(first.at(-1), "changed");
  assert.deepEqual(service.current.messages.map((m: { text: string }) => m.text), ["Thêm nút", "Xong: Thêm nút"]);

  stop();
  const before = second.length;
  await service.changed();
  assert.equal(second.length, before);
  assert.equal(first.at(-1), "changed");
});

test("An interface that fails does not keep the event from the other ones", async () => {
  const { service } = start(async () => {});
  let told = 0;
  service.listen(() => {
    throw new Error("broken page");
  });
  service.listen(() => void told++);
  await assert.rejects(service.changed(), /broken page/);
  assert.equal(told, 1);
});

test("A message that is sent while the AI works waits for its turn, and Stop ends only that answer", async () => {
  const turns: FakeTurn[] = [];
  const ends: (() => void)[] = [];
  const { service } = start(
    (turn) =>
      new Promise((resolve, reject) => {
        turns.push(turn);
        ends.push(resolve);
        turn.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const until = async (count: number) => {
    for (let i = 0; i < 300 && turns.length < count; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(turns.length, count);
  };
  const running = service.send("một", false);
  await until(1);
  await service.send("hai", true);
  assert.equal(turns.length, 1);
  assert.deepEqual(service.current.queue.map((q: { text: string; spec: boolean }) => [q.text, q.spec]), [["hai", true]]);
  ends[0]();
  await until(2);
  assert.equal(turns[1].prompt, "hai");
  assert.equal(turns[1].spec, true);
  service.stop();
  await running;
  assert.equal(service.current.isBusy, false);
  assert.equal(service.current.messages.at(-1).text, "Đã dừng trả lời.");
});

test("With too many chats at work a message stays with the user, and one for a chat that works still waits there", async () => {
  // A chat can be stopped before its answer begins.
  const { service } = start(async (turn) => {
    while (!turn.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 5));
    throw new Error("aborted");
  });
  const running: Promise<void>[] = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(service.isFull, false);
    if (i > 0) await service.newChat();
    running.push(service.send(`việc ${i}`, false));
  }
  assert.equal(service.isFull, false, "this one works, so a message waits for its turn");
  await service.newChat();
  assert.equal(service.isFull, true);
  await service.send("thêm", false);
  assert.deepEqual([service.current.messages.length, service.draft], [0, "thêm"]);
  for (const chat of service.all) chat.abort?.abort();
  await Promise.all(running);
  assert.equal(service.isFull, false);
});

test("Files are applied and taken back through the service, and a closed chat is forgotten", async () => {
  fs.writeFileSync(path.join(root, "a.js"), "cũ\n");
  const { service, closed } = start(async (turn) => {
    turn.chat.push({ role: "assistant", text: "Đây", files: [{ path: "a.js", content: "mới\n" }] });
  });
  const forgotten: string[] = [];
  service.listen((event: { type: string; chat?: { id: string } }) => {
    if (event.type === "forgotten") forgotten.push(event.chat!.id);
  });
  await service.send("sửa a.js", false);
  const { current } = service;
  const message = current.messages.at(-1);
  await service.changes.applyFiles(current, message, message.files);
  assert.equal(fs.readFileSync(path.join(root, "a.js"), "utf8"), "mới\n");
  assert.equal(current.canUndo(message), true);
  assert.equal(await service.undo(current, message), true);
  assert.equal(fs.readFileSync(path.join(root, "a.js"), "utf8"), "cũ\n");

  await service.newChat();
  const empty = service.current.id;
  assert.notEqual(empty, current.id);
  await service.open(current.id);
  assert.deepEqual(forgotten, [empty]);
  assert.ok(closed.includes(empty));
  assert.deepEqual(service.all.map((c: { id: string }) => c.id), [current.id]);
});

test("The chats know no page", () => {
  const src = path.resolve(import.meta.dirname, "../packages/vscode-extension/src");
  for (const file of ["chat-service.ts", "chat-changes.ts"]) {
    const source = fs.readFileSync(path.join(src, file), "utf8");
    assert.doesNotMatch(source, /webview|postMessage|sidebar-page|sidebar-provider|activeTab/i, file);
  }
});
