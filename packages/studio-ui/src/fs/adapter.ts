import type { DesktopBridge, VirtualFile } from "../types.ts";

const DRAFT_STORAGE_KEY = "vibecode_workspace_draft_v1";
const MAX_IMPORT_FILE_BYTES = 1_048_576; // 1 MB

export interface ProjectCheckpoint {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly files: VirtualFile[];
}

export function saveWorkspaceDraft(files: readonly VirtualFile[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(files));
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
}

export function loadWorkspaceDraft(): VirtualFile[] | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VirtualFile[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore corrupted draft.
  }
  return null;
}

export function clearWorkspaceDraft(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

interface DirectoryPickerWindow {
  showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
}

function normalizePath(path: string): string {
  const clean = path.trim().replaceAll("\\", "/").replace(/^\/+/, "");
  if (!clean || clean.includes("..")) {
    throw new Error(`Invalid file path: ${path}`);
  }
  return clean;
}

export class WorkspaceFsAdapter {
  readonly #desktopBridge?: DesktopBridge;
  #webDirHandle: FileSystemDirectoryHandle | null = null;

  constructor(desktopBridge?: DesktopBridge) {
    this.#desktopBridge = desktopBridge;
  }

  getModeLabel(): string {
    if (this.#desktopBridge) return "Tauri Native FS";
    if (this.#webDirHandle) return "Local Folder (Web FS API)";
    return "Browser Draft (localStorage)";
  }

  supportsWebDirectoryPicker(): boolean {
    return typeof window !== "undefined" && typeof (window as unknown as DirectoryPickerWindow).showDirectoryPicker === "function";
  }

  async openLocalDirectory(): Promise<VirtualFile[] | null> {
    if (this.#desktopBridge) {
      if (this.#desktopBridge.pickWorkspaceFolder) {
        const picked = await this.#desktopBridge.pickWorkspaceFolder();
        if (!picked) return null;
      }
      return await this.#desktopBridge.readWorkspaceFiles();
    }

    const picker = (window as unknown as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) return null;
    this.#webDirHandle = await picker();
    return await readWebDirectoryRecursive(this.#webDirHandle, "");
  }

  async loadInitialFiles(fallbackFiles: readonly VirtualFile[]): Promise<VirtualFile[]> {
    if (this.#desktopBridge) {
      try {
        const diskFiles = await this.#desktopBridge.readWorkspaceFiles();
        if (diskFiles.length > 0) return diskFiles;
      } catch {
        // Fall through to starter template when no folder is open yet.
      }
    }

    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as VirtualFile[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {
        // Ignore corrupted draft.
      }
    }

    return fallbackFiles.map((f) => ({ ...f }));
  }

  async saveAllFiles(files: readonly VirtualFile[]): Promise<void> {
    const cleanFiles = files.map((f) => ({ path: normalizePath(f.path), content: f.content }));

    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cleanFiles));
    }

    if (this.#desktopBridge) {
      for (const file of cleanFiles) {
        await this.#desktopBridge.writeWorkspaceFile(file.path, file.content);
      }
      return;
    }

    if (this.#webDirHandle) {
      for (const file of cleanFiles) {
        await writeWebFile(this.#webDirHandle, file.path, file.content);
      }
    }
  }

  async deleteFile(path: string): Promise<void> {
    const clean = normalizePath(path);
    if (this.#desktopBridge) {
      await this.#desktopBridge.deleteWorkspaceFile(clean);
    }
  }
}

const SKIPPED_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".cloudflare",
  ".wrangler",
  "out-distro",
  "strix_runs",
]);

const TEXT_SCAN_EXT_RE =
  /\.(?:html?|css|scss|js|mjs|cjs|ts|tsx|jsx|json|jsonc|md|txt|svg|xml|ya?ml|toml|sql|py|go|rs|cs|php|rb|java|sh|ps1|dockerfile|gitignore|env\.example)$/i;

function isLikelyTextPath(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  return TEXT_SCAN_EXT_RE.test(base) || /^(?:Dockerfile|Makefile|AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules)$/i.test(base);
}

interface WebkitEntryLike {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly name: string;
  file?: (success: (f: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: readonly WebkitEntryLike[]) => void,
      error?: (err: unknown) => void,
    ) => void;
  };
}

async function readWebkitEntryRecursive(
  entry: WebkitEntryLike,
  prefix: string,
): Promise<VirtualFile[]> {
  if (entry.isDirectory) {
    if (SKIPPED_DIR_NAMES.has(entry.name)) return [];
    const reader = entry.createReader?.();
    if (!reader) return [];
    const allEntries: WebkitEntryLike[] = [];
    while (true) {
      const batch = await new Promise<readonly WebkitEntryLike[]>((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });
      if (batch.length === 0) break;
      allEntries.push(...batch);
    }
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const out: VirtualFile[] = [];
    for (const child of allEntries) {
      out.push(...(await readWebkitEntryRecursive(child, nextPrefix)));
    }
    return out;
  }

  if (entry.isFile && entry.file) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (!isLikelyTextPath(relPath)) return [];
    const fileObj = await new Promise<File | null>((resolve) => {
      entry.file!(
        (f) => resolve(f),
        () => resolve(null),
      );
    });
    if (!fileObj || fileObj.size > MAX_IMPORT_FILE_BYTES) return [];
    return [{ path: relPath, content: await fileObj.text() }];
  }
  return [];
}

/**
 * Reads dropped folders, .ZIP archives, or individual files from a browser DataTransfer event.
 */
export async function readDroppedDataTransfer(
  dataTransfer: DataTransfer,
): Promise<{ folderName: string | null; files: VirtualFile[] }> {
  const items = Array.from(dataTransfer.items ?? []);
  const collected: VirtualFile[] = [];
  let folderName: string | null = null;

  for (const item of items) {
    if (item.kind !== "file") continue;
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => WebkitEntryLike | null;
    };
    const entry = withEntry.webkitGetAsEntry?.() ?? null;
    if (entry) {
      if (entry.isDirectory) {
        folderName = folderName ?? entry.name;
        const subFiles = await readWebkitEntryRecursive(entry, "");
        const stripPrefix = `${entry.name}/`;
        for (const sf of subFiles) {
          collected.push({
            path: sf.path.startsWith(stripPrefix) ? sf.path.slice(stripPrefix.length) : sf.path,
            content: sf.content,
          });
        }
        continue;
      }
      const single = await readWebkitEntryRecursive(entry, "");
      if (single.length > 0) {
        collected.push(...single);
        continue;
      }
    }

    const rawFile = item.getAsFile();
    if (!rawFile) continue;
    if (rawFile.name.toLowerCase().endsWith(".zip")) {
      folderName = folderName ?? rawFile.name.replace(/\.zip$/i, "");
      const extracted = await extractZipArchive(new Uint8Array(await rawFile.arrayBuffer()));
      collected.push(...extracted);
    } else if (rawFile.size <= MAX_IMPORT_FILE_BYTES && isLikelyTextPath(rawFile.name)) {
      collected.push({ path: rawFile.name, content: await rawFile.text() });
    }
  }

  return { folderName, files: collected };
}

async function readWebDirectoryRecursive(
  dir: FileSystemDirectoryHandle,
  prefix: string,
): Promise<VirtualFile[]> {
  const out: VirtualFile[] = [];
  const entries = (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
  for await (const handle of entries) {
    if (SKIPPED_DIR_NAMES.has(handle.name)) {
      continue;
    }
    const relPath = prefix ? `${prefix}/${handle.name}` : handle.name;
    if (handle.kind === "file") {
      if (!isLikelyTextPath(relPath)) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      if (file.size > MAX_IMPORT_FILE_BYTES) continue;
      out.push({ path: relPath, content: await file.text() });
    } else if (handle.kind === "directory") {
      const nested = await readWebDirectoryRecursive(handle as FileSystemDirectoryHandle, relPath);
      out.push(...nested);
    }
  }
  return out;
}

async function writeWebFile(
  root: FileSystemDirectoryHandle,
  relPath: string,
  content: string,
): Promise<void> {
  const parts = relPath.split("/");
  const fileName = parts.pop();
  if (!fileName) return;

  let current = root;
  for (const segment of parts) {
    current = await current.getDirectoryHandle(segment, { create: true });
  }
  const fileHandle = await current.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZipArchive(files: readonly VirtualFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(normalizePath(file.path));
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + endRecord.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(endRecord, cursor);
  return output;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream('deflate-raw') is not supported in this runtime.");
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Extracts text files from a PKZIP archive (supports method 0 Stored and method 8 Deflate).
 * Skips directories, `.git/`, `node_modules/`, files > 1 MB, binary files, and `..` traversal.
 */
export async function extractZipArchive(zipBytes: Uint8Array): Promise<VirtualFile[]> {
  if (zipBytes.length < 22) {
    throw new Error("Invalid ZIP archive: file too small.");
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: End of Central Directory not found.");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const files: VirtualFile[] = [];

  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > zipBytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP archive: corrupt Central Directory header.");
    }
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const rawName = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const cleanName = rawName.replaceAll("\\", "/").replace(/^\/+/, "");
    if (!cleanName || cleanName.endsWith("/")) continue;
    if (cleanName.includes("..")) continue;
    if (
      cleanName === ".git" ||
      cleanName.startsWith(".git/") ||
      cleanName.includes("/.git/") ||
      cleanName === "node_modules" ||
      cleanName.startsWith("node_modules/") ||
      cleanName.includes("/node_modules/") ||
      cleanName.startsWith("__MACOSX/")
    ) {
      continue;
    }
    if (uncompSize > MAX_IMPORT_FILE_BYTES) continue;
    if (localHeaderOffset + 30 > zipBytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > zipBytes.length) continue;

    const compressed = zipBytes.subarray(dataStart, dataStart + compSize);
    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = compressed;
    } else if (method === 8) {
      rawBytes = await inflateRawBytes(compressed);
    } else {
      continue;
    }

    if (rawBytes.length > MAX_IMPORT_FILE_BYTES) continue;
    if (rawBytes.includes(0)) continue; // skip binary files

    files.push({
      path: cleanName,
      content: decoder.decode(rawBytes),
    });
  }

  return files;
}
