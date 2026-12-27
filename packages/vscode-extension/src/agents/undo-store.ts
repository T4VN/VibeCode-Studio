import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import type { UndoEntry } from "./change-apply.ts";
import { hashContent, isSecretFile } from "./workspace-copy.ts";

/**
 * Old versions of files that the AI changed, so that Undo still works after a restart. Each is a file
 * named after its content. The chat history only keeps the names: the editor writes all of it at once.
 */

export interface SavedUndoEntry {
  readonly path: string;
  /** Null when the file did not exist before. */
  readonly beforeHash: string | null;
  readonly beforeBytes: number;
  readonly afterHash: string | null;
}

/** What one message can undo after a restart. */
export interface SavedUndo {
  readonly entries: readonly SavedUndoEntry[];
  /** Changed too, but their old version is not kept: secret files, files with keys, very large files. */
  readonly skipped: readonly string[];
}

export const UNDO_LIMITS = {
  fileBytes: 5 * 1024 * 1024,
  totalBytes: 50 * 1024 * 1024,
  messages: 40,
  /** The names and hashes of one message. They are stored with the chats, which have little room. */
  listChars: 100_000,
};

const HASH = /^[0-9a-f]{64}$/;

const holdsSecret = (file: string, data: Uint8Array): boolean =>
  isSecretFile(file) ||
  // Read so that keys are found whatever the encoding of the text around them is.
  scanFilesForLeakedSecrets([{ path: file, content: Buffer.from(data).toString("latin1").replaceAll("\0", "") }]).length > 0;

/** The first old version of a file and the last new one. */
export function mergeUndo(earlier: readonly UndoEntry[], later: readonly UndoEntry[]): UndoEntry[] {
  const merged = new Map(earlier.map((entry) => [entry.path, entry]));
  for (const entry of later) {
    const first = merged.get(entry.path);
    merged.set(entry.path, first ? { ...entry, before: first.before } : entry);
  }
  return [...merged.values()];
}

/** Reads what the editor has stored. Anything unexpected is left out. */
export function parseSavedUndo(raw: unknown): SavedUndo | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { entries, skipped } = raw as { entries?: unknown; skipped?: unknown };
  const isHash = (value: unknown) => value === null || (typeof value === "string" && HASH.test(value));
  const valid = (Array.isArray(entries) ? entries : []).flatMap((entry: unknown): SavedUndoEntry[] => {
    const { path: file, beforeHash, beforeBytes, afterHash } = (entry ?? {}) as Record<string, unknown>;
    if (typeof file !== "string" || !isHash(beforeHash) || !isHash(afterHash)) return [];
    if (typeof beforeBytes !== "number" || !(beforeBytes >= 0)) return [];
    return [{ path: file, beforeHash: beforeHash as string | null, beforeBytes, afterHash: afterHash as string | null }];
  });
  if (valid.length === 0) return null;
  return { entries: valid, skipped: (Array.isArray(skipped) ? skipped : []).filter((p): p is string => typeof p === "string") };
}

interface ChatWithUndo<M extends { applied?: readonly string[] } = { applied?: readonly string[] }> {
  readonly updatedAt: number;
  readonly messages: readonly M[];
  readonly savedUndo: Map<M, SavedUndo>;
}

/** Everything here happens at once, so that no clean-up can come between saving a file and naming it. */
export class UndoStore {
  readonly #dir: string | null;

  /** Without a folder nothing is kept, and Undo works until the app is closed. */
  constructor(storageDir: string | null) {
    this.#dir = storageDir && path.join(storageDir, "undo-files");
  }

  /** Null when none of the files can be kept, or when there are too many of them. */
  save(entries: readonly UndoEntry[], alreadyLost: readonly string[] = []): SavedUndo | null {
    if (!this.#dir) return null;
    const saved: SavedUndoEntry[] = [];
    const skipped = [...alreadyLost];
    for (const { path: file, before, afterHash } of entries) {
      if (before && (before.byteLength > UNDO_LIMITS.fileBytes || holdsSecret(file, before))) {
        skipped.push(file);
        continue;
      }
      const beforeHash = before && hashContent(before);
      try {
        if (before && beforeHash) this.#write(beforeHash, before);
        saved.push({ path: file, beforeHash, beforeBytes: before?.byteLength ?? 0, afterHash });
      } catch {
        skipped.push(file); // A full disk must not stop the change itself.
      }
    }
    const undo: SavedUndo = { entries: saved, skipped };
    return saved.length > 0 && JSON.stringify(undo).length <= UNDO_LIMITS.listChars ? undo : null;
  }

  #write(hash: string, data: Uint8Array): void {
    const target = path.join(this.#dir!, hash);
    if (fs.statSync(target, { throwIfNoEntry: false })?.size === data.byteLength) return;
    fs.mkdirSync(this.#dir!, { recursive: true, mode: 0o700 });
    const temp = path.join(this.#dir!, `${randomUUID()}.tmp`);
    fs.writeFileSync(temp, data, { mode: 0o600 });
    fs.renameSync(temp, target);
  }

  /** What can be restored, and the names of what cannot. */
  load({ entries, skipped }: SavedUndo): { readonly entries: UndoEntry[]; readonly lost: string[] } {
    const lost = [...skipped];
    const found = entries.flatMap(({ path: file, beforeHash, afterHash }): UndoEntry[] => {
      if (beforeHash === null) return [{ path: file, before: null, afterHash }];
      try {
        const before = fs.readFileSync(path.join(this.#dir ?? "", beforeHash));
        if (hashContent(before) === beforeHash) return [{ path: file, before, afterHash }];
      } catch {
        // Deleted from the disk.
      }
      lost.push(file);
      return [];
    });
    return { entries: found, lost };
  }

  /** Forgets the oldest changes beyond the limits, and deletes the files that no chat needs. */
  prune<M extends { applied?: readonly string[] }>(chats: readonly ChatWithUndo<M>[]): void {
    if (!this.#dir || !fs.existsSync(this.#dir)) return;
    const needed = new Set<string>();
    let messages = 0;
    let bytes = 0;
    for (const chat of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
      for (const message of [...chat.messages].reverse()) {
        const undo = chat.savedUndo.get(message);
        if (!undo) continue;
        messages++;
        bytes += undo.entries.reduce((sum, entry) => sum + entry.beforeBytes, 0);
        if (messages > UNDO_LIMITS.messages || bytes > UNDO_LIMITS.totalBytes) {
          const paths = [...undo.entries.map((entry) => entry.path), ...undo.skipped];
          if (paths.length > 0) {
            message.applied = [...new Set([...(message.applied ?? []), ...paths])];
          }
          chat.savedUndo.delete(message);
        } else {
          for (const { beforeHash } of undo.entries) if (beforeHash) needed.add(beforeHash);
        }
      }
    }
    for (const name of fs.readdirSync(this.#dir)) {
      if (!needed.has(name)) fs.rmSync(path.join(this.#dir, name), { force: true });
    }
  }
}
