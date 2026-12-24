import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { sanitizeRelativeWorkspacePath } from "../diff-apply.ts";
import { hashFile, type FileChange } from "./workspace-copy.ts";

interface UndoEntry {
  readonly path: string;
  /** Null when the file did not exist before. */
  readonly before: Uint8Array | null;
  readonly afterHash: string | null;
}

export interface AppliedChanges {
  readonly applied: readonly string[];
  readonly conflicts: readonly string[];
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
  let accepted: { change: FileChange; file: string }[] = [];
  for (const change of selected) {
    if (change.binary) continue;
    const file = resolveInside(root, change.path);
    if (!file || findOpenDocument(file)?.isDirty || hashFile(file) !== change.baseHash) {
      conflicts.push(change.path);
    } else {
      accepted.push({ change, file });
    }
  }

  const secrets = scanFilesForLeakedSecrets(
    accepted.map(({ change }) => ({ path: change.path, content: change.content ?? "" })),
  );
  if (secrets.length > 0) {
    const answer = await vscode.window.showWarningMessage(
      "These changes seem to contain secret keys.",
      { modal: true, detail: secrets.join("\n") },
      "Apply Anyway",
    );
    if (answer !== "Apply Anyway") return { applied: [], conflicts, undo: [] };
  }

  const deletions = accepted.filter(({ change }) => change.kind === "deleted");
  if (deletions.length > 0) {
    const answer = await vscode.window.showWarningMessage(
      `Delete ${deletions.length} file(s) from your project?`,
      { modal: true, detail: deletions.map(({ change }) => change.path).join("\n") },
      "Delete",
      "Keep These Files",
    );
    if (!answer) return { applied: [], conflicts, undo: [] };
    if (answer !== "Delete") accepted = accepted.filter(({ change }) => change.kind !== "deleted");
  }
  if (accepted.length === 0) return { applied: [], conflicts, undo: [] };

  const edit = new vscode.WorkspaceEdit();
  const before = new Map<string, Uint8Array | null>();
  const toSave: vscode.TextDocument[] = [];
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
      const doc = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
      toSave.push(doc);
    }
  }
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error("VS Code could not apply the changes.");
  }
  for (const doc of toSave) await doc.save();

  return {
    applied: accepted.map(({ change }) => change.path),
    conflicts,
    undo: accepted.map(({ change, file }) => ({
      path: change.path,
      before: before.get(file) ?? null,
      afterHash: hashFile(file),
    })),
  };
}

/** Puts files back as they were before `applyChanges`. Returns false when nothing was done. */
export async function undoChanges(root: string, entries: readonly UndoEntry[]): Promise<boolean> {
  const files = entries.map((entry) => ({ entry, file: resolveInside(root, entry.path) }));
  const unsaved = files.filter(({ file }) => file && findOpenDocument(file)?.isDirty);
  if (unsaved.length > 0) {
    void vscode.window.showWarningMessage(
      `Save or close these files first: ${unsaved.map(({ entry }) => entry.path).join(", ")}`,
    );
    return false;
  }
  const edited = files.filter(({ entry, file }) => file && hashFile(file) !== entry.afterHash);
  if (edited.length > 0) {
    const answer = await vscode.window.showWarningMessage(
      "Some files changed after you applied them. Undo will also remove those later edits.",
      { modal: true, detail: edited.map(({ entry }) => entry.path).join("\n") },
      "Undo Anyway",
    );
    if (answer !== "Undo Anyway") return false;
  }
  for (const { entry, file } of files) {
    if (!file) continue;
    const uri = vscode.Uri.file(file);
    if (entry.before) await vscode.workspace.fs.writeFile(uri, entry.before);
    else if (fs.existsSync(file)) await vscode.workspace.fs.delete(uri, { useTrash: true });
  }
  return true;
}
