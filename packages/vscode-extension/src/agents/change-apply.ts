import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { sanitizeRelativeWorkspacePath } from "../diff-apply.ts";
import { hashFile, type FileChange } from "./workspace-copy.ts";

export interface UndoEntry {
  readonly path: string;
  /** Null when the file did not exist before. */
  readonly before: Uint8Array | null;
  readonly afterHash: string | null;
}

export interface AppliedChanges {
  readonly applied: readonly string[];
  readonly conflicts: readonly string[];
  /** Changed in the editor, but VS Code could not save them. */
  readonly unsaved: readonly string[];
  readonly undo: readonly UndoEntry[];
}

/** Resolves a project path and refuses anything that leaves the project, also through links. */
function resolveInside(root: string, relPath: string): string | null {
  const clean = sanitizeRelativeWorkspacePath(relPath);
  if (!clean) return null;
  const target = path.join(root, clean);
  let existing = path.dirname(target);
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const inside = path.relative(fs.realpathSync(root), fs.realpathSync(existing));
  if (inside.startsWith("..") || path.isAbsolute(inside)) return null;
  if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
  return target;
}

const findOpenDocument = (file: string): vscode.TextDocument | undefined =>
  vscode.workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === file);

/**
 * Writes the chosen changes into the real project. A file that was edited after the agents
 * started is never overwritten; it is returned as a conflict instead.
 */
export async function applyChanges(
  root: string,
  selected: readonly FileChange[],
): Promise<AppliedChanges> {
  const conflicts: string[] = [];
  /** Keeps what can still be applied. Files can change while a question is open. */
  const withoutConflicts = (changes: readonly FileChange[]) =>
    changes.flatMap((change) => {
      const file = resolveInside(root, change.path);
      if (file && !findOpenDocument(file)?.isDirty && hashFile(file) === change.baseHash) return [{ change, file }];
      conflicts.push(change.path);
      return [];
    });
  const nothing = { applied: [], conflicts, unsaved: [], undo: [] };
  let accepted = withoutConflicts(selected.filter((change) => !change.binary));

  const secrets = scanFilesForLeakedSecrets(
    accepted.map(({ change }) => ({ path: change.path, content: change.content ?? "" })),
  );
  if (secrets.length > 0) {
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr("Các thay đổi này có vẻ chứa khóa bí mật."),
      { modal: true, detail: secrets.join("\n") },
      tr("Vẫn áp dụng"),
    ));
    if (answer !== tr("Vẫn áp dụng")) return nothing;
  }

  const deletions = accepted.filter(({ change }) => change.kind === "deleted");
  if (deletions.length > 0) {
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr`Xóa ${deletions.length} tệp khỏi dự án?`,
      { modal: true, detail: deletions.map(({ change }) => change.path).join("\n") },
      tr("Xóa"),
      tr("Giữ các tệp này"),
    ));
    if (!answer) return nothing;
    if (answer !== tr("Xóa")) accepted = accepted.filter(({ change }) => change.kind !== "deleted");
  }

  const docs = new Map<string, vscode.TextDocument>();
  for (const { change, file } of accepted) {
    if (change.kind !== "modified") continue;
    // A file that is gone by now is a conflict below.
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file)).then((d) => d, () => null);
    if (doc) docs.set(file, doc);
  }
  // From here to applyEdit nothing waits, so no other edit can slip in between.
  accepted = withoutConflicts(accepted.map(({ change }) => change));
  if (accepted.length === 0) return nothing;

  const edit = new vscode.WorkspaceEdit();
  const before = new Map<string, Uint8Array | null>();
  for (const { change, file } of accepted) {
    const uri = vscode.Uri.file(file);
    before.set(file, change.kind === "added" ? null : fs.readFileSync(file));
    // VS Code keeps a file's byte order mark by itself.
    const text = (change.content ?? "").replace(/^\uFEFF/, "");
    if (change.kind === "deleted") {
      edit.deleteFile(uri);
    } else if (change.kind === "added") {
      edit.createFile(uri, { contents: new TextEncoder().encode(change.content ?? "") });
    } else {
      const doc = docs.get(file);
      if (!doc) throw new Error(tr`Không mở được ${change.path}.`);
      edit.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
    }
  }
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error(tr("Không áp dụng được các thay đổi."));
  }
  const unsaved: string[] = [];
  for (const { change, file } of accepted) {
    const doc = docs.get(file);
    if (!doc) continue;
    const saved = await doc.save().then((ok) => ok, () => false);
    if (!saved && doc.isDirty) unsaved.push(change.path);
  }

  return {
    applied: accepted.map(({ change }) => change.path).filter((file) => !unsaved.includes(file)),
    conflicts,
    unsaved,
    undo: accepted.map(({ change, file }) => ({
      path: change.path,
      before: before.get(file) ?? null,
      afterHash: hashFile(file),
    })),
  };
}

/**
 * Puts files back as they were before `applyChanges`. Returns the entries that could not be
 * restored, or null when nothing was done.
 */
export async function undoChanges(root: string, entries: readonly UndoEntry[]): Promise<UndoEntry[] | null> {
  const files = entries.map((entry) => ({ entry, file: resolveInside(root, entry.path) }));
  const unsaved = files.filter(({ file }) => file && findOpenDocument(file)?.isDirty);
  if (unsaved.length > 0) {
    void vscode.window.showWarningMessage(
      tr`Hãy lưu hoặc đóng các tệp này trước: ${unsaved.map(({ entry }) => entry.path).join(", ")}`,
    );
    return null;
  }
  const edited = files.filter(({ entry, file }) => file && hashFile(file) !== entry.afterHash);
  if (edited.length > 0) {
    const answer = await vscode.window.showWarningMessage(
      tr("Một số tệp đã được sửa thêm sau khi áp dụng. Hoàn tác sẽ xóa cả các chỉnh sửa đó."),
      { modal: true, detail: edited.map(({ entry }) => entry.path).join("\n") },
      tr("Vẫn hoàn tác"),
    );
    if (answer !== tr("Vẫn hoàn tác")) return null;
  }
  const left: UndoEntry[] = [];
  for (const { entry } of files) {
    // Looked up again, because the question above can stay open for a long time.
    const file = resolveInside(root, entry.path);
    if (!file) {
      left.push(entry);
      continue;
    }
    const uri = vscode.Uri.file(file);
    if (entry.before) await vscode.workspace.fs.writeFile(uri, entry.before);
    else if (fs.existsSync(file)) await vscode.workspace.fs.delete(uri, { useTrash: true });
  }
  return left;
}
