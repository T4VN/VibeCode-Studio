import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import type { VirtualFile } from "@vibecode/studio-ui";
import { merge3Text } from "./agents/merge3.ts";
import { decodeText, hashContent, type ProposedFileBase } from "./agents/workspace-copy.ts";

export const VIBECODE_PROPOSED_SCHEME = "vibecode-proposed";

export class VibecodeProposedContentProvider
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  readonly #contents = new Map<string, string>();
  readonly #onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.#onDidChangeEmitter.event;

  setContent(relPath: string, content: string): vscode.Uri {
    const clean = relPath.replace(/^\/+/, "");
    const uri = vscode.Uri.from({
      scheme: VIBECODE_PROPOSED_SCHEME,
      path: `/${clean}`,
    });
    this.#contents.set(uri.toString(), content);
    this.#onDidChangeEmitter.fire(uri);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.#contents.get(uri.toString()) ?? "";
  }

  dispose(): void {
    this.#contents.clear();
    this.#onDidChangeEmitter.dispose();
  }
}

function getPrimaryWorkspaceUri(): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error(tr("Hãy mở một thư mục trước."));
  }
  return folder.uri;
}

export function sanitizeRelativeWorkspacePath(relPath: string): string | null {
  const trimmed = (relPath ?? "").trim();
  if (
    !trimmed ||
    trimmed.includes("\\") ||
    /[\x00-\x1f]/.test(trimmed) ||
    /%2e%2e/i.test(trimmed) ||
    /^[a-zA-Z]:/.test(trimmed)
  ) {
    return null;
  }
  const clean = trimmed.replace(/^\/+/, "");
  if (
    !clean ||
    // Windows ignores dots and spaces at the end of a name, ":" opens another stream of a file or folder,
    // and "GIT~1" is the short name of ".git".
    clean
      .split("/")
      .some((seg) => !seg || seg === "." || seg === ".." || /[. ]$/.test(seg) || seg.includes(":") || /^(\.git|git~\d+)$/i.test(seg))
  ) {
    return null;
  }
  return clean;
}

function resolveSafeWorkspaceTarget(rootUri: vscode.Uri, relPath: string): vscode.Uri | null {
  const cleanRel = sanitizeRelativeWorkspacePath(relPath);
  if (!cleanRel) return null;
  const targetUri = vscode.Uri.joinPath(rootUri, cleanRel);
  const rootPrefix = `${rootUri.path.replace(/\/+$/, "")}/`;
  if (!targetUri.path.startsWith(rootPrefix)) {
    return null;
  }
  return targetUri;
}

export async function previewFileDiffInVscode(
  provider: VibecodeProposedContentProvider,
  relPath: string,
  proposedContent: string,
  base?: ProposedFileBase,
): Promise<void> {
  const rootUri = getPrimaryWorkspaceUri();
  const cleanRel = sanitizeRelativeWorkspacePath(relPath);
  const targetUri = resolveSafeWorkspaceTarget(rootUri, relPath);
  if (!cleanRel || !targetUri) {
    throw new Error(tr`Đã chặn đường dẫn không an toàn: "${relPath}"`);
  }

  let leftUri: vscode.Uri;
  let rightContent = proposedContent;
  let title = tr`So sánh: ${cleanRel}`;
  try {
    await vscode.workspace.fs.stat(targetUri);
    leftUri = targetUri;
    if (base && base.baseHash !== null && typeof base.baseContent === "string") {
      const diskBytes = await vscode.workspace.fs.readFile(targetUri);
      if (hashContent(diskBytes) !== base.baseHash) {
        const diskText = decodeText(diskBytes);
        if (diskText !== null) {
          const merged = merge3Text(base.baseContent, diskText, proposedContent);
          if (merged.ok) {
            rightContent = merged.content;
            title = tr`So sánh (đã gộp thay đổi mới): ${cleanRel}`;
          } else {
            title = tr`So sánh (cần gộp tay): ${cleanRel}`;
          }
        }
      }
    }
  } catch {
    leftUri = provider.setContent(`__empty__/${cleanRel}`, "");
  }

  const rightUri = provider.setContent(cleanRel, rightContent);
  await vscode.commands.executeCommand(
    "vscode.diff",
    leftUri,
    rightUri,
    title,
  );
}

export interface CreatedFiles {
  readonly written: readonly string[];
  /** Were there already and stay as they are. */
  readonly kept: readonly string[];
}

/** Ready-made files are a start, never worth losing what the project already lists in these. */
const NEVER_REPLACED = /(^|\/)package\.json$/;

/** Null when there is no such file. */
export async function readIfPresent(uri: vscode.Uri): Promise<string | null> {
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    return null;
  }
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return "";
  }
}

/**
 * Adds ready-made files to the project. Files that are already there are only replaced when the
 * user says so. Null when the user cancels, and then nothing is written.
 */
export async function createProjectFiles(
  files: readonly VirtualFile[],
  whenPresent: "ask" | "keep" = "ask",
): Promise<CreatedFiles | null> {
  const rootUri = getPrimaryWorkspaceUri();
  const fresh: VirtualFile[] = [];
  const kept: string[] = [];
  const present: VirtualFile[] = [];
  for (const file of files) {
    const target = resolveSafeWorkspaceTarget(rootUri, file.path);
    if (!target) continue;
    const current = await readIfPresent(target);
    if (current === null) fresh.push(file);
    else if (whenPresent === "keep" || NEVER_REPLACED.test(file.path) || current === file.content) kept.push(file.path);
    else present.push(file);
  }
  if (present.length > 0) {
    const answer = await vscode.window.showWarningMessage(
      tr`${present.length} tệp đã có trong dự án.`,
      {
        modal: true,
        detail: tr`${present.map((f) => f.path).join("\n")}\n\nGhi đè sẽ thay toàn bộ nội dung các tệp này.`,
      },
      tr("Giữ tệp cũ"),
      tr("Ghi đè"),
    );
    if (answer === tr("Ghi đè")) fresh.push(...present);
    else if (answer === tr("Giữ tệp cũ")) kept.push(...present.map((f) => f.path));
    else return null;
  }
  if (fresh.length > 0) {
    await applyGeneratedFilesToWorkspace(fresh);
  }
  return { written: fresh.map((f) => f.path), kept };
}

async function saveFile(uri: vscode.Uri | null): Promise<void> {
  if (!uri) return;
  const doc = await vscode.workspace.openTextDocument(uri).then((d) => d, () => null);
  if (doc?.isDirty && !(await doc.save())) {
    throw new Error(tr`Chưa lưu được ${vscode.workspace.asRelativePath(uri, false)}. Hãy lưu tệp này rồi thử lại.`);
  }
}

const listPaths = (paths: readonly string[]): string =>
  paths.length > 4 ? tr`${paths.slice(0, 3).join(", ")} và ${paths.length - 3} tệp khác` : paths.join(", ");

/** For example "Đã ghi 2 tệp: a, b. Giữ nguyên package.json." */
export function describeCreatedFiles({ written, kept }: CreatedFiles): string {
  return [
    written.length ? tr`Đã ghi ${written.length} tệp: ${listPaths(written)}.` : tr("Không ghi tệp nào."),
    kept.length ? tr`Giữ nguyên ${listPaths(kept)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export async function applyGeneratedFilesToWorkspace(
  files: readonly VirtualFile[],
): Promise<number> {
  const rootUri = getPrimaryWorkspaceUri();
  const edit = new vscode.WorkspaceEdit();
  let applied = 0;

  for (const file of files) {
    const targetUri = resolveSafeWorkspaceTarget(rootUri, file.path);
    if (!targetUri) {
      continue;
    }
    // With `overwrite` present, even as false, VS Code fails on an existing file instead of ignoring it.
    edit.createFile(targetUri, { ignoreIfExists: true });

    let existingLen = 0;
    let endLine = 0;
    let endChar = 0;
    try {
      const doc = await vscode.workspace.openTextDocument(targetUri);
      existingLen = doc.getText().length;
      if (doc.lineCount > 0) {
        const lastLine = doc.lineAt(doc.lineCount - 1);
        endLine = doc.lineCount - 1;
        endChar = lastLine.text.length;
      }
    } catch {
      // New file
    }

    const range =
      existingLen > 0
        ? new vscode.Range(0, 0, endLine, endChar)
        : new vscode.Range(0, 0, 0, 0);
    edit.replace(targetUri, range, file.content);
    applied++;
  }

  const ok = await vscode.workspace.applyEdit(edit);
  if (!ok) {
    throw new Error(tr("Không áp dụng được các thay đổi."));
  }
  // The terminal, tests and previews read the disk, not the open editors. Ctrl+Z still works after this.
  for (const file of files) await saveFile(resolveSafeWorkspaceTarget(rootUri, file.path));
  return applied;
}
