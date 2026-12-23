import type { VirtualFile } from "../types.ts";

export interface EditorState {
  files: VirtualFile[];
  activePath: string;
}

export function sortWorkspaceFiles(files: readonly VirtualFile[]): VirtualFile[] {
  return [...files].sort((a, b) => a.path.localeCompare(b.path));
}

export function upsertWorkspaceFile(
  files: readonly VirtualFile[],
  path: string,
  content: string,
): VirtualFile[] {
  const cleanPath = path.trim().replaceAll("\\", "/").replace(/^\/+/, "");
  const next = files.map((f) => ({ ...f }));
  const existing = next.find((f) => f.path === cleanPath);
  if (existing) {
    existing.content = content;
  } else {
    next.push({ path: cleanPath, content });
  }
  return sortWorkspaceFiles(next);
}

export function removeWorkspaceFile(files: readonly VirtualFile[], path: string): VirtualFile[] {
  return files.filter((f) => f.path !== path);
}

export function mergeGeneratedFiles(
  existingFiles: readonly VirtualFile[],
  generatedFiles: readonly VirtualFile[],
): VirtualFile[] {
  let next = [...existingFiles];
  for (const file of generatedFiles) {
    next = upsertWorkspaceFile(next, file.path, file.content);
  }
  return next;
}
