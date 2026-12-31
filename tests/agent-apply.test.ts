import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { WorkspaceCopy, hashFile, type FileChange } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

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
  Uri: {
    file: (fsPath: string) => ({ scheme: "file", fsPath }),
    parse: (text: string) => ({ scheme: "https", fsPath: text }),
  },
  Range: class {},
  WorkspaceEdit,
  EventEmitter: class {
    event = () => ({ dispose() {} });
    fire() {}
    dispose() {}
  },
  StatusBarAlignment: { Right: 2 },
  ViewColumn: { Active: -1 },
  env: { language: "vi", uriScheme: "vibecode", openExternal: async (_uri: Uri) => true },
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

test("WorkspaceCopy.fork & merge: propagates deletion of >512 KiB / binary files and preserves UTF-8 BOM on merged files", async (t) => {
  const { root, at } = project(t, { "plain.ts": "start\n" });
  const copiesBase = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-copies-test-"));
  t.after(() => fs.rmSync(copiesBase, { recursive: true, force: true }));

  // Create a >512 KiB file and a UTF-8 BOM text file in the real project before creating the copy.
  const largeText = `${"X".repeat(600 * 1024)}\n`;
  fs.writeFileSync(at("oversized.txt"), largeText);
  const bomBase = "\uFEFFconst top = 1;\nconst mid = 2;\nconst bot = 3;\n";
  fs.writeFileSync(at("bom.ts"), bomBase, "utf8");

  const parent = await WorkspaceCopy.create({ root, baseDir: copiesBase });
  t.after(() => parent.dispose());

  const child = await parent.fork();
  t.after(() => child.dispose());

  // [14] Child deletes >512 KiB file (which exceeds MAX_MERGE_BASE_FILE_BYTES so has no fork-base text snapshot).
  fs.rmSync(path.join(child.dir, "oversized.txt"));

  // [15] Parent edits top of UTF-8 BOM file, child edits bottom of UTF-8 BOM file.
  fs.writeFileSync(path.join(parent.dir, "bom.ts"), "\uFEFFconst top = 100;\nconst mid = 2;\nconst bot = 3;\n", "utf8");
  fs.writeFileSync(path.join(child.dir, "bom.ts"), "const top = 1;\nconst mid = 2;\nconst bot = 300;\n", "utf8");

  const clashes = await parent.merge(child);
  assert.deepEqual(clashes, []);
  assert.equal(fs.existsSync(path.join(parent.dir, "oversized.txt")), false);

  const mergedBomRaw = fs.readFileSync(path.join(parent.dir, "bom.ts"));
  assert.equal(mergedBomRaw[0], 0xef);
  assert.equal(mergedBomRaw[1], 0xbb);
  assert.equal(mergedBomRaw[2], 0xbf);
  assert.match(mergedBomRaw.toString("utf8"), /const top = 100;/);
  assert.match(mergedBomRaw.toString("utf8"), /const bot = 300;/);
});

test("Apply: re-scans post-merge text and prompts again when a new secret enters during a modal even after pass-1 secret approval", async (t) => {
  const baseB = ["export const top = 1;", "export const mid = 2;", "export const bot = 3;", ""].join("\n");
  const { root, at, read } = project(t, {
    "a.ts": "export const key = 'placeholder';\n",
    "b.ts": baseB,
  });

  const baseHashA = hashFile(at("a.ts"));
  const baseHashB = hashFile(at("b.ts"));
  const pass1SecretA = `export const key = "sk-proj-${"A1b2C3d4E5f6G7h8I9j0K1l2"}";\n`;
  const agentEditB = ["export const top = 1;", "export const mid = 2;", "export const bot = 300;", ""].join("\n");
  const diskSecretEditB = [
    `export const top = "ghp_${"Z9y8X7w6V5u4T3s2R1q0P9o8N7m6"}";`,
    "export const mid = 2;",
    "export const bot = 3;",
    "",
  ].join("\n");

  // 1. User approves pass-1 secret on a.ts, while b.ts gains a secret on disk during the modal, then user declines the 2nd modal.
  let warningPrompts = 0;
  whileAsking = () => {
    warningPrompts++;
    if (warningPrompts === 1) {
      fs.writeFileSync(at("b.ts"), diskSecretEditB);
      answer = "Vẫn áp dụng";
    } else {
      answer = undefined; // Decline the new post-merge secret in b.ts
    }
  };
  const declined = await applyChanges(root, [
    { path: "a.ts", kind: "modified", content: pass1SecretA, baseHash: baseHashA, baseContent: "export const key = 'placeholder';\n", binary: false },
    { path: "b.ts", kind: "modified", content: agentEditB, baseHash: baseHashB, baseContent: baseB, binary: false },
  ]);
  assert.equal(warningPrompts, 2);
  assert.deepEqual(declined.applied, []);
  assert.equal(read("a.ts"), "export const key = 'placeholder';\n");

  // 2. When user explicitly approves the 2nd modal as well, both apply cleanly.
  fs.writeFileSync(at("b.ts"), baseB);
  warningPrompts = 0;
  whileAsking = () => {
    warningPrompts++;
    if (warningPrompts === 1) {
      fs.writeFileSync(at("b.ts"), diskSecretEditB);
    }
    answer = "Vẫn áp dụng";
  };
  const approved = await applyChanges(root, [
    { path: "a.ts", kind: "modified", content: pass1SecretA, baseHash: baseHashA, baseContent: "export const key = 'placeholder';\n", binary: false },
    { path: "b.ts", kind: "modified", content: agentEditB, baseHash: baseHashB, baseContent: baseB, binary: false },
  ]);
  assert.equal(warningPrompts, 2);
  assert.deepEqual(approved.applied, ["a.ts", "b.ts"]);
  assert.deepEqual(approved.merged, ["b.ts"]);
});

test("WorkspaceCopy.fork & merge Round-3: refuses stale real-project baseline when >512 KiB file already differed before fork", async (t) => {
  // [8] + ARCH #7: >512 KiB file modified in parent BEFORE fork omits fork text snapshot; parent reverting top line must NOT be undone by stale root baseline.
  const padding = Array.from({ length: 10_000 }, (_, i) => `const pad_${i} = "${"P".repeat(42)}";`);
  const makeBig = (topVal: string, midVal: string, botVal: string) =>
    [`const top = "${topVal}";`, ...padding.slice(0, 5_000), `const mid = "${midVal}";`, ...padding.slice(5_000), `const bot = "${botVal}";`, ""].join("\n");

  const origBig = makeBig("original", "m0", "b0");
  assert.ok(Buffer.byteLength(origBig, "utf8") > 512 * 1024);

  const { root } = project(t, { "big.ts": origBig });
  const copiesBase = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-copies-r3-"));
  t.after(() => fs.rmSync(copiesBase, { recursive: true, force: true }));

  const parent = await WorkspaceCopy.create({ root, baseDir: copiesBase });
  t.after(() => parent.dispose());

  // 1. Parent edits top -> "inherited" BEFORE forking.
  fs.writeFileSync(path.join(parent.dir, "big.ts"), makeBig("inherited", "m0", "b0"));
  const child = await parent.fork();
  t.after(() => child.dispose());

  // 2. Parent deliberately reverts top -> "original" and edits mid -> "m1"; child keeps inherited top and edits bot -> "b1".
  const parentWanted = makeBig("original", "m1", "b0");
  fs.writeFileSync(path.join(parent.dir, "big.ts"), parentWanted);
  fs.writeFileSync(path.join(child.dir, "big.ts"), makeBig("inherited", "m0", "b1"));

  // Must report a clash instead of substituting root baseline and restoring top="inherited"!
  const clashes = await parent.merge(child);
  assert.deepEqual(clashes, ["big.ts"]);
  assert.equal(fs.readFileSync(path.join(parent.dir, "big.ts"), "utf8"), parentWanted);
});

test("Sign-in: a second click shows the same sign-in again, and nobody is left waiting", async (t) => {
  const opened: URL[] = [];
  mock.env.openExternal = async (uri) => {
    opened.push(new URL(uri.fsPath));
    return true;
  };
  const realFetch = globalThis.fetch;
  let accepts = true;
  globalThis.fetch = async () =>
    accepts ? Response.json({ access_token: "tok", user: { sub: "u1" } }) : new Response("", { status: 400 });
  const auth = new T4vnVscodeAuth();
  t.after(() => {
    globalThis.fetch = realFetch;
    accountOrigin = "";
    auth.dispose();
  });
  const pageOpened = async (count: number) => {
    for (let i = 0; i < 200 && opened.length < count; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(opened.length, count);
    return opened[count - 1].searchParams.get("state");
  };
  const answerWith = (state: string | null) =>
    auth.handleUri({ path: "/auth-callback", query: `code=c&state=${state}` } as unknown as Parameters<typeof auth.handleUri>[0]);

  accountOrigin = "";
  const first = auth.login();
  const state = await pageOpened(1);
  const second = auth.login();
  assert.equal(await pageOpened(2), state);
  await answerWith(state);
  assert.deepEqual((await Promise.all([first, second])).map((s) => s.sub), ["u1", "u1"]);

  // Another account server cannot share the sign-in, so the first one ends.
  const old = assert.rejects(auth.login(), /đã đổi/);
  await pageOpened(3);
  accountOrigin = "https://other.example.com";
  const refused = assert.rejects(auth.login(), /từ chối đăng nhập \(400\)/);
  await old;
  accepts = false;
  await answerWith(await pageOpened(4));
  await refused;

  // An answer for a sign-in that was replaced leaves the new one alone, good or bad.
  let page = 4;
  for (const late of [new Response("", { status: 400 }), Response.json({ access_token: "old", user: { sub: "old" } })]) {
    let respond = (_res: Response) => {};
    globalThis.fetch = () => new Promise((resolve) => void (respond = resolve));
    accountOrigin = "https://one.example.com";
    const replaced = assert.rejects(auth.login(), /đã đổi/);
    const exchange = answerWith(await pageOpened(++page));
    accountOrigin = "https://two.example.com";
    const current = auth.login();
    await replaced;
    const state = await pageOpened(++page);
    respond(late);
    await exchange;
    assert.notEqual(auth.getAccessToken(), "old");
    globalThis.fetch = async () => Response.json({ access_token: "new", user: { sub: "new" } });
    await answerWith(state);
    assert.equal((await current).sub, "new");
  }
});
