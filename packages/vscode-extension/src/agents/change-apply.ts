import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { sanitizeRelativeWorkspacePath } from "../diff-apply.ts";
import { requiresExplicitApplyConfirmation, type MergeArbiterResult } from "./merge-arbiter.ts";
import { merge3Text } from "./merge3.ts";
import { decodeText, hashFile, type FileChange } from "./workspace-copy.ts";

export { requiresExplicitApplyConfirmation };

export interface UndoEntry {
  readonly path: string;
  /** Null when the file did not exist before. */
  readonly before: Uint8Array | null;
  readonly afterHash: string | null;
}

export interface ArbiterConflictProposal {
  readonly path: string;
  readonly content: string;
  readonly explanation: string;
}

export interface ApplyChangesOptions {
  /**
   * Paths previously merged by the opt-in AI Semantic Merge Arbiter. Always treated on par with
   * `alwaysAsks()` — never written automatically when `autoAccept === true`.
   */
  readonly arbiterMergedPaths?: readonly string[];
  /** True when called from automatic `Accept edits`; withholds `alwaysAsks()` and `arbiterMergedPaths` for manual click. */
  readonly autoAccept?: boolean;
  /**
   * Optional read-only AI Merge Arbiter callback invoked when `merge3Text()` detects a 3-way conflict
   * against newer workspace edits. Produces a Diff proposal without ever silently overwriting the file on disk.
   */
  readonly mergeArbiter?: (conflict: {
    readonly path: string;
    readonly baseContent: string;
    readonly diskContent: string;
    readonly proposedContent: string;
  }) => Promise<MergeArbiterResult>;
}

export interface AppliedChanges {
  readonly applied: readonly string[];
  readonly conflicts: readonly string[];
  /** Subset of `applied` that was cleanly 3-way merged onto newer edits from another tab/user. */
  readonly merged?: readonly string[];
  /** Changed in the editor, but VS Code could not save them. */
  readonly unsaved: readonly string[];
  readonly undo: readonly UndoEntry[];
  /** Files withheld during `autoAccept` because they match `alwaysAsks()` or `arbiterMergedPaths`. */
  readonly pendingConfirmation?: readonly string[];
  /** Optional read-only AI Merge Arbiter suggestions for 3-way conflicts (require explicit Diff review + click). */
  readonly arbiterProposals?: readonly ArbiterConflictProposal[];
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

interface ResolvedChange {
  readonly change: FileChange;
  readonly file: string;
  readonly resolvedContent: string | null;
  readonly wasMerged: boolean;
}

/**
 * Writes the chosen changes into the real project. When a file was modified after the run started,
 * non-overlapping text edits are cleanly 3-way merged; true conflicts are never overwritten and
 * are returned in `conflicts` instead.
 */
export async function applyChanges(
  root: string,
  selected: readonly FileChange[],
  opts?: ApplyChangesOptions,
): Promise<AppliedChanges> {
  const conflicts: string[] = [];
  const pendingConfirmation: string[] = [];
  const conflictCandidates = new Map<
    string,
    { readonly baseContent: string; readonly diskContent: string; readonly proposedContent: string }
  >();
  const normalizeText = (s: string) => s.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");

  const eligibleSelected = opts?.autoAccept
    ? selected.filter((change) => {
        if (requiresExplicitApplyConfirmation(change.path, opts.arbiterMergedPaths)) {
          pendingConfirmation.push(change.path);
          return false;
        }
        return true;
      })
    : selected;

  /** Keeps what can still be applied (or safely 3-way merged). Files can change while a question is open. */
  const resolveChanges = (changes: readonly FileChange[]): ResolvedChange[] =>
    changes.flatMap((change): ResolvedChange[] => {
      const file = resolveInside(root, change.path);
      if (!file || change.binary || findOpenDocument(file)?.isDirty) {
        conflicts.push(change.path);
        return [];
      }
      const diskHash = hashFile(file);
      if (diskHash === change.baseHash) {
        return [{ change, file, resolvedContent: change.content, wasMerged: false }];
      }
      if (
        (change.kind === "modified" || change.kind === "added") &&
        diskHash !== null &&
        change.content !== null
      ) {
        let diskText: string | null = null;
        try {
          diskText = decodeText(fs.readFileSync(file));
        } catch {
          diskText = null;
        }
        if (diskText === null) {
          conflicts.push(change.path);
          return [];
        }
        if (normalizeText(diskText) === normalizeText(change.content)) {
          return [{ change, file, resolvedContent: diskText, wasMerged: false }];
        }
        if (change.kind === "modified" && typeof change.baseContent === "string") {
          const merged = merge3Text(change.baseContent, diskText, change.content);
          if (merged.ok) {
            return [{ change, file, resolvedContent: merged.content, wasMerged: merged.changed }];
          }
          conflictCandidates.set(change.path, {
            baseContent: change.baseContent,
            diskContent: diskText,
            proposedContent: change.content,
          });
        }
      }
      conflicts.push(change.path);
      return [];
    });

  const collectArbiterProposals = async (): Promise<ArbiterConflictProposal[]> => {
    if (!opts?.mergeArbiter || conflictCandidates.size === 0) return [];
    const proposals: ArbiterConflictProposal[] = [];
    for (const [conflictPath, data] of conflictCandidates) {
      if (requiresExplicitApplyConfirmation(conflictPath, opts.arbiterMergedPaths)) continue;
      const res = await opts.mergeArbiter({
        path: conflictPath,
        baseContent: data.baseContent,
        diskContent: data.diskContent,
        proposedContent: data.proposedContent,
      });
      if (res.ok) {
        proposals.push({ path: conflictPath, content: res.content, explanation: res.explanation });
      }
    }
    return proposals;
  };

  const uniqueConflicts = () => [...new Set(conflicts)];
  let accepted = resolveChanges(eligibleSelected.filter((change) => !change.binary));
  const arbiterProposals = await collectArbiterProposals();
  const emptyResult = (): AppliedChanges => ({
    applied: [],
    conflicts: uniqueConflicts(),
    merged: [],
    unsaved: [],
    undo: [],
    ...(pendingConfirmation.length > 0 ? { pendingConfirmation } : {}),
    ...(arbiterProposals.length > 0 ? { arbiterProposals } : {}),
  });
  const scannedContent = new Map(
    accepted.map((item) => [item.change.path, item.resolvedContent ?? ""]),
  );

  const secrets = scanFilesForLeakedSecrets(
    accepted.map(({ change, resolvedContent }) => ({
      path: change.path,
      content: resolvedContent ?? "",
    })),
  );
  if (secrets.length > 0) {
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr("Các thay đổi này có vẻ chứa khóa bí mật."),
      { modal: true, detail: secrets.join("\n") },
      tr("Vẫn áp dụng"),
    ));
    if (answer !== tr("Vẫn áp dụng")) return emptyResult();
  }

  const deletions = accepted.filter(({ change }) => change.kind === "deleted");
  if (deletions.length > 0) {
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr`Xóa ${deletions.length} tệp khỏi dự án?`,
      { modal: true, detail: deletions.map(({ change }) => change.path).join("\n") },
      tr("Xóa"),
      tr("Giữ các tệp này"),
    ));
    if (!answer) return emptyResult();
    if (answer !== tr("Xóa")) accepted = accepted.filter(({ change }) => change.kind !== "deleted");
  }

  const docs = new Map<string, vscode.TextDocument>();
  for (;;) {
    docs.clear();
    for (const { change, file } of accepted) {
      if (change.kind !== "modified" && !(change.kind === "added" && hashFile(file) !== null)) continue;
      // A file that is gone by now is a conflict below.
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file)).then((d) => d, () => null);
      if (doc) docs.set(file, doc);
    }
    // From here to applyEdit nothing waits unless a new post-merge secret requires user confirmation.
    accepted = resolveChanges(accepted.map(({ change }) => change));
    const changedAfterScan = accepted.filter(
      (item) => (item.resolvedContent ?? "") !== scannedContent.get(item.change.path),
    );
    if (changedAfterScan.length === 0) break;

    for (const item of changedAfterScan) {
      scannedContent.set(item.change.path, item.resolvedContent ?? "");
    }
    const postMergeSecrets = scanFilesForLeakedSecrets(
      changedAfterScan.map(({ change, resolvedContent }) => ({
        path: change.path,
        content: resolvedContent ?? "",
      })),
    );
    if (postMergeSecrets.length === 0) break;

    const answer = await askInTurn(() =>
      vscode.window.showWarningMessage(
        tr("Các thay đổi này có vẻ chứa khóa bí mật."),
        { modal: true, detail: postMergeSecrets.join("\n") },
        tr("Vẫn áp dụng"),
      ),
    );
    if (answer !== tr("Vẫn áp dụng")) return emptyResult();
  }
  if (accepted.length === 0) return emptyResult();

  const edit = new vscode.WorkspaceEdit();
  const before = new Map<string, Uint8Array | null>();
  for (const { change, file, resolvedContent } of accepted) {
    const uri = vscode.Uri.file(file);
    const existsOnDisk = hashFile(file) !== null;
    before.set(file, change.kind === "added" && !existsOnDisk ? null : fs.readFileSync(file));
    // VS Code keeps a file's byte order mark by itself.
    const text = (resolvedContent ?? "").replace(/^\uFEFF/, "");
    if (change.kind === "deleted") {
      edit.deleteFile(uri);
    } else if (change.kind === "added" && !existsOnDisk) {
      edit.createFile(uri, { contents: new TextEncoder().encode(resolvedContent ?? "") });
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
    conflicts: uniqueConflicts(),
    merged: accepted
      .filter((item) => item.wasMerged && !unsaved.includes(item.change.path))
      .map((item) => item.change.path),
    unsaved,
    undo: accepted.map(({ change, file }) => ({
      path: change.path,
      before: before.get(file) ?? null,
      afterHash: hashFile(file),
    })),
    ...(pendingConfirmation.length > 0 ? { pendingConfirmation } : {}),
    ...(arbiterProposals.length > 0 ? { arbiterProposals } : {}),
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
