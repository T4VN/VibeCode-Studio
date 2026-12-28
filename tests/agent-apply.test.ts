import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { hashFile, type FileChange } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

/** Just enough of VS Code to apply edits to real files. */
interface Doc {
  readonly uri: { scheme: string; fsPath: string };
  isDirty: boolean;
  text: string;
  getText(): string;
  positionAt(offset: number): number;
  save(): Promise<boolean>;
}
type Uri = Doc["uri"];

let whileAsking: () => void = () => {};
let answer: string | undefined;
let canSave = true;
let accountOrigin = "";
let onForm: (msg: Record<string, unknown>) => Promise<void> = async () => {};
let onFormClosed: () => void = () => {};
const docs: Doc[] = [];

class WorkspaceEdit {
  readonly ops: (() => void)[] = [];
  createFile(uri: Uri, opts: { contents: Uint8Array }) {
    this.ops.push(() => fs.writeFileSync(uri.fsPath, opts.contents));
  }
  deleteFile(uri: Uri) {
    this.ops.push(() => fs.rmSync(uri.fsPath));
  }
  replace(uri: Uri, _range: unknown, text: string) {
    this.ops.push(() => {
      const doc = docs.findLast((d) => d.uri.fsPath === uri.fsPath);
      if (doc) Object.assign(doc, { text, isDirty: true });
    });
  }
}

const mock = {
  Uri: { file: (fsPath: string) => ({ scheme: "file", fsPath }) },
  Range: class {},
  WorkspaceEdit,
  EventEmitter: class {
    event = () => ({ dispose() {} });
    fire() {}
    dispose() {}
  },
  StatusBarAlignment: { Right: 2 },
  ViewColumn: { Active: -1 },
  env: { language: "vi" },
  window: {
    showWarningMessage: async () => {
      whileAsking();
      return answer;
    },
    showInformationMessage: async () => answer,
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    createWebviewPanel: () => ({
      webview: {
        html: "",
        postMessage: async () => true,
        onDidReceiveMessage: (cb: typeof onForm) => void (onForm = cb),
      },
      onDidDispose: (cb: () => void) => void (onFormClosed = cb),
      dispose: () => onFormClosed(),
    }),
  },
  workspace: {
    textDocuments: docs,
    getConfiguration: () => ({ get: () => accountOrigin }),
    openTextDocument: async (uri: Uri) => {
      const doc: Doc = {
        uri,
        isDirty: false,
        text: fs.readFileSync(uri.fsPath, "utf8"),
        getText: () => doc.text,
        positionAt: (offset) => offset,
        save: async () => {
          if (canSave) {
            fs.writeFileSync(uri.fsPath, doc.text);
            doc.isDirty = false;
          }
          return canSave;
        },
      };
      docs.push(doc);
      return doc;
    },
    applyEdit: async (edit: WorkspaceEdit) => {
      edit.ops.forEach((op) => op());
      return true;
    },
    fs: {
      writeFile: async (uri: Uri, data: Uint8Array) => fs.writeFileSync(uri.fsPath, data),
      delete: async (uri: Uri) => fs.rmSync(uri.fsPath),
    },
  },
};
Object.assign(globalThis, { vscodeMock: mock });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(
            Object.keys(mock).map((key) => `export const ${key} = globalThis.vscodeMock.${key};`).join("\n"),
          )}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});
const { applyChanges, undoChanges } = await import("../packages/vscode-extension/src/agents/change-apply.ts");
const { T4vnVscodeAuth } = await import("../packages/vscode-extension/src/auth.ts");
const { FeedbackForm } = await import("../packages/vscode-extension/src/feedback.ts");

function project(t: TestContext, files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-apply-test-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    docs.length = 0;
    whileAsking = () => {};
    answer = undefined;
    canSave = true;
  });
  const at = (rel: string) => path.join(root, rel);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), text);
  }
  const change = (rel: string, content: string | null): FileChange => ({
    path: rel,
    kind: content === null ? "deleted" : fs.existsSync(at(rel)) ? "modified" : "added",
    content,
    baseHash: hashFile(at(rel)),
    binary: false,
  });
  const read = (rel: string) => (fs.existsSync(at(rel)) ? fs.readFileSync(at(rel), "utf8") : null);
  return { root, at, change, read };
}

test("Apply: a file that changes while a question is open is not overwritten or deleted", async (t) => {
  const { root, at, change, read } = project(t, { "a.js": "a", "b.js": "b", "old.js": "old", "old2.js": "old" });
  const changes = [change("a.js", "A"), change("b.js", "B"), change("old.js", null), change("old2.js", null)];
  answer = "Xóa";
  whileAsking = () => {
    fs.writeFileSync(at("a.js"), "mine");
    fs.writeFileSync(at("old.js"), "mine");
  };
  const result = await applyChanges(root, changes);
  assert.deepEqual(result.applied, ["b.js", "old2.js"]);
  assert.deepEqual(result.conflicts, ["a.js", "old.js"]);
  assert.deepEqual(["a.js", "b.js", "old.js", "old2.js"].map(read), ["mine", "B", "mine", null]);

  whileAsking = () => {};
  assert.deepEqual(await undoChanges(root, result.undo), []);
  assert.deepEqual(["b.js", "old2.js"].map(read), ["b", "old"]);
});

test("Apply: a failed save is reported, and undo keeps what it could not restore", async (t) => {
  const { root, at, change, read } = project(t, { "a.js": "a", "dir/b.js": "b" });
  canSave = false;
  const failed = await applyChanges(root, [change("a.js", "A"), change("new.js", "new")]);
  assert.deepEqual([failed.applied, failed.unsaved], [["new.js"], ["a.js"]]);
  assert.equal(failed.undo.length, 2);
  canSave = true;
  docs.length = 0;

  const { undo } = await applyChanges(root, [change("a.js", "A"), change("dir/b.js", "B")]);
  const other = project(t, { "b.js": "outside" });
  fs.renameSync(at("dir"), at("moved"));
  fs.symlinkSync(other.root, at("dir"), "junction");
  const left = await undoChanges(root, undo);
  assert.deepEqual(left?.map((e) => e.path), ["dir/b.js"]);
  assert.deepEqual([read("a.js"), other.read("b.js")], ["a", "outside"]);
  fs.unlinkSync(at("dir"));
  fs.renameSync(at("moved"), at("dir"));
  assert.deepEqual(await undoChanges(root, left ?? []), []);
  assert.equal(read("dir/b.js"), "b");
});

test("Apply: cross-tab 3-way merge preserves non-overlapping edits and Undo restores Tab 1 state", async (t) => {
  const baseText = [
    "export const header = 'v1';",
    "export function top() { return 1; }",
    "export function middle() { return 2; }",
    "export function bottom() { return 3; }",
    "",
  ].join("\n");
  const { root, read } = project(t, { "app.ts": baseText });

  const tab1Text = [
    "export const header = 'v1';",
    "export function top() { return 100; }",
    "export const extra = true;",
    "export function middle() { return 2; }",
    "export function bottom() { return 3; }",
    "",
  ].join("\n");
  const tab2Text = [
    "export const header = 'v1';",
    "export function top() { return 1; }",
    "export function middle() { return 2; }",
    "export function bottom() { return 300; }",
    "",
  ].join("\n");

  const baseHash = hashFile(path.join(root, "app.ts"));
  const res1 = await applyChanges(root, [
    { path: "app.ts", kind: "modified", content: tab1Text, baseHash, baseContent: baseText, binary: false },
  ]);
  assert.deepEqual(res1.applied, ["app.ts"]);
  assert.deepEqual(res1.merged, []);

  // Tab 2 started from the same baseHash/baseContent and edits a disjoint region at the bottom.
  const res2 = await applyChanges(root, [
    { path: "app.ts", kind: "modified", content: tab2Text, baseHash, baseContent: baseText, binary: false },
  ]);
  assert.deepEqual(res2.applied, ["app.ts"]);
  assert.deepEqual(res2.merged, ["app.ts"]);
  assert.deepEqual(res2.conflicts, []);
  const afterMerge = read("app.ts") ?? "";
  assert.match(afterMerge, /return 100;/);
  assert.match(afterMerge, /extra = true/);
  assert.match(afterMerge, /return 300;/);

  // Undoing Tab 2 restores Tab 1's state cleanly.
  assert.deepEqual(await undoChanges(root, res2.undo), []);
  assert.equal(read("app.ts"), tab1Text);
});

test("Feedback: closing the form while signing in cancels sending", async (t) => {
  let sent = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    sent++;
    return Response.json({ ok: true });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    answer = undefined;
  });
  accountOrigin = "";
  answer = "Đăng nhập";
  for (const closes of [true, false]) {
    const auth = new T4vnVscodeAuth();
    let token: string | null = null;
    auth.getAccessToken = () => token;
    auth.login = async () => {
      if (closes) await onForm({ type: "cancel" });
      token = "tok";
      return { sub: "u", plan: "free", authMode: "oidc" };
    };
    new FeedbackForm(auth, "1").open();
    await onForm({ type: "submit", kind: "Bug report", feature: "Chat", satisfaction: "Neutral", text: "hi", email: "" });
    assert.equal(sent, closes ? 0 : 1);
  }
});

test("Sign-in: the account server must use https, except on this computer", () => {
  const auth = new T4vnVscodeAuth();
  for (const bad of ["http://account.t4vn.com", "http://localhost.evil.com", "ftp://x", "nonsense"]) {
    accountOrigin = bad;
    assert.throws(() => auth.getAccountOrigin(), /https/, bad);
  }
  for (const [good, expected] of [
    ["", "https://account.t4vn.com"],
    ["https://account.t4vn.com/", "https://account.t4vn.com"],
    ["http://127.0.0.1:8080", "http://127.0.0.1:8080"],
  ]) {
    accountOrigin = good;
    assert.equal(auth.getAccountOrigin(), expected);
  }
});
