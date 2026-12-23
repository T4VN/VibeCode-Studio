import * as vscode from "vscode";
import type { VirtualFile } from "@vibecode/studio-ui";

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
    throw new Error("Open a workspace folder first.");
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
    clean.split("/").some((seg) => seg === ".." || seg === ".") ||
    /(?:^|\/)\.git(?:\/|$)/i.test(clean)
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
): Promise<void> {
  const rootUri = getPrimaryWorkspaceUri();
  const cleanRel = sanitizeRelativeWorkspacePath(relPath);
  const targetUri = resolveSafeWorkspaceTarget(rootUri, relPath);
  if (!cleanRel || !targetUri) {
    throw new Error(`Unsafe workspace path blocked: "${relPath}"`);
  }

  let leftUri: vscode.Uri;
  try {
    await vscode.workspace.fs.stat(targetUri);
    leftUri = targetUri;
  } catch {
    leftUri = provider.setContent(`__empty__/${cleanRel}`, "");
  }

  const rightUri = provider.setContent(cleanRel, proposedContent);
  await vscode.commands.executeCommand(
    "vscode.diff",
    leftUri,
    rightUri,
    `Vibecode Diff: ${cleanRel}`,
  );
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
    edit.createFile(targetUri, { ignoreIfExists: true, overwrite: false });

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
    throw new Error("VS Code WorkspaceEdit failed to apply changes.");
  }
  return applied;
}
