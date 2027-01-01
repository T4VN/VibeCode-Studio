/** What the app knows about the open folder, file and settings at this moment. */
import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import {
  type AiProviderId,
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  type IdePersona,
  type VirtualFile,
  tr,
} from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { scriptsOf } from "../agents/orchestrator.ts";
import { type ProposedFileBase, hashContent, isSecretFile } from "../agents/workspace-copy.ts";
import { getConfiguredDeployProvider } from "../deploy-debug.ts";
import { collectWorkspaceDiagnostics } from "../diagnostics.ts";
import { sanitizeRelativeWorkspacePath } from "../diff-apply.ts";

export const SCHEDULES_KEY = "vibecode.schedules";
export const DISMISSED_MEMORY_KEY = "vibecode.dismissedMemoryHashes.v1";
export const PINNED_POWERS_KEY = "vibecode.pinnedPowers.v1";
export const MAX_DISMISSED_MEMORY = 100;
export const SCHEDULE_TICK_MS = 30_000;
/** The local scan costs no tokens. What an AI gets of these files is cut in buildWorkspaceSecurityContext(). */
const STRIX_FILE_LIMIT = 2_000;
const STRIX_MAX_FILE_BYTES = 1024 * 1024;
const STRIX_READ_BATCH = 16;
const STRIX_SCAN_GLOB = "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,astro,html,htm,py,go,rs,cs,php,sql,json,yml,yaml,toml}";
const STRIX_SCAN_EXCLUDE =
  "**/{node_modules,.git,dist,build,out,coverage,.next,.nuxt,.cloudflare,.wrangler,target,bin,obj,.venv,vendor}/**";
const STRIX_PRIORITY_PATH_RE =
  /(?:auth|login|jwt|token|secret|crypto|admin|api|route|controller|middleware|db|sql|query|upload|webhook|payment|config|worker|server|index|app)/i;

function selectPriorityStrixUris(
  uris: readonly vscode.Uri[],
  limit: number,
): { selected: vscode.Uri[]; truncated: boolean } {
  const truncated = uris.length > limit;
  if (!truncated) {
    return { selected: [...uris], truncated: false };
  }
  const ranked = [...uris].sort((a, b) => {
    const aRel = vscode.workspace.asRelativePath(a, false);
    const bRel = vscode.workspace.asRelativePath(b, false);
    const aScore = STRIX_PRIORITY_PATH_RE.test(aRel) ? 1 : 0;
    const bScore = STRIX_PRIORITY_PATH_RE.test(bRel) ? 1 : 0;
    return bScore - aScore || aRel.localeCompare(bRel);
  });
  return { selected: ranked.slice(0, limit), truncated: true };
}

interface StrixFiles {
  readonly files: VirtualFile[];
  readonly truncated: boolean;
  /** Not read because of their size. */
  readonly tooLarge: readonly string[];
}

/** The code that the local security scan looks at. Without secret files: keys belong there, and an AI can get this text. */
export async function readFilesForStrix(): Promise<StrixFiles> {
  const uris = await vscode.workspace.findFiles(STRIX_SCAN_GLOB, STRIX_SCAN_EXCLUDE, STRIX_FILE_LIMIT + 1);
  const { selected, truncated } = selectPriorityStrixUris(uris, STRIX_FILE_LIMIT);
  const decoder = new TextDecoder();
  const tooLarge: string[] = [];
  const read = async (uri: vscode.Uri): Promise<VirtualFile[]> => {
    const path = vscode.workspace.asRelativePath(uri, false);
    if (isSecretFile(path)) return [];
    try {
      if ((await vscode.workspace.fs.stat(uri)).size > STRIX_MAX_FILE_BYTES) {
        tooLarge.push(path);
        return [];
      }
      return [{ path, content: decoder.decode(await vscode.workspace.fs.readFile(uri)) }];
    } catch {
      return []; // Locked, or gone by now.
    }
  };
  const files: VirtualFile[] = [];
  for (let i = 0; i < selected.length; i += STRIX_READ_BATCH) {
    files.push(...(await Promise.all(selected.slice(i, i + STRIX_READ_BATCH).map(read))).flat());
  }
  return { files, truncated, tooLarge };
}

const firstNames = (names: readonly string[]): string => `${names.slice(0, 5).join(", ")}${names.length > 5 ? "..." : ""}`;

/** What the scan left out, so that no result looks more complete than it is. */
export const strixLimitNote = ({ files, truncated, tooLarge }: StrixFiles): string =>
  [
    truncated ? tr`Lưu ý: dự án có quá nhiều tệp nên chỉ quét ${files.length} tệp ưu tiên hàng đầu.` : "",
    tooLarge.length ? tr`Lưu ý: chưa quét ${tooLarge.length} tệp lớn hơn 1 MB: ${firstNames(tooLarge)}` : "",
  ].filter(Boolean).join(" ");

/** The same for the AI. */
export const strixLimitPrompt = ({ truncated, tooLarge }: StrixFiles): string =>
  truncated || tooLarge.length
    ? `\n\nThe local scan is incomplete, so say that in your answer.${truncated ? " The project has too many files." : ""}${tooLarge.length ? ` Not scanned because of their size: ${firstNames(tooLarge)}` : ""}`
    : "";

export function getConfig() {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  const rawPersona = cfg.get<string>("persona");
  const persona: IdePersona = rawPersona === "teach" || rawPersona === "fde" ? rawPersona : "dev";
  return {
    provider: (cfg.get<AiProviderId>("provider") || "gemini") as AiProviderId,
    model: cfg.get<string>("model") || DEFAULT_AI_MODELS.gemini,
    customBaseUrl: cfg.get<string>("customBaseUrl") || DEFAULT_CUSTOM_AI_URL,
    persona,
    deployProvider: getConfiguredDeployProvider(),
  };
}

export function readActiveFilePath(): string | null {
  const activeDoc = vscode.window.activeTextEditor?.document;
  // The proposed side of a comparison is not a file of the project, but has the path of one.
  return activeDoc ? vscode.workspace.asRelativePath(activeDoc.uri, false).replace(/^[\\/]+(?![\\/])/, "") : null;
}

/** The name of the open file for an AI. Never one from outside the project, and never one that holds keys. */
export function readOpenFileName(): string | null {
  const doc = vscode.window.activeTextEditor?.document;
  const file = readActiveFilePath();
  if (!doc || !file || !sanitizeRelativeWorkspacePath(file) || isSecretFile(file)) return null;
  return doc.uri.scheme === "file" && !vscode.workspace.getWorkspaceFolder(doc.uri) ? null : file;
}

/** The problems that an AI may see. The message of one can quote the line it is about. */
export const readProblems = () => collectWorkspaceDiagnostics(20).filter((d) => !isSecretFile(d.file.replaceAll("\\", "/")));

export const BASELINE_SKIP_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".gradle",
  ".terraform",
  ".wrangler",
  ".cloudflare",
]);
const BASELINE_EXISTING_WALK_CAP = 25_000;

export interface TurnStartInventory {
  readonly files: ReadonlySet<string>;
  readonly complete: boolean;
}

export async function scanExistingFilesAtTurnStart(root: string): Promise<TurnStartInventory> {
  const files = new Set<string>();
  let complete = true;
  const visit = async (rel: string): Promise<void> => {
    if (!complete) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(rel ? path.join(root, rel) : root, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (BASELINE_SKIP_DIRS.has(entry.name)) continue;
        await visit(child);
        if (!complete) return;
      } else if (entry.isFile()) {
        files.add(child);
        if (files.size >= BASELINE_EXISTING_WALK_CAP) {
          complete = false;
          return;
        }
      }
    }
  };
  await visit("");
  return { files, complete };
}

export function captureExplicitBaselineEntry(root: string, relPath: string): ProposedFileBase | undefined {
  try {
    const clean = sanitizeRelativeWorkspacePath(relPath.replaceAll("\\", "/"));
    if (!clean || isSecretFile(clean)) return undefined;
    let cur = root;
    for (const part of clean.split("/")) {
      cur = path.join(cur, part);
      const st = fs.lstatSync(cur, { throwIfNoEntry: false });
      if (!st || st.isSymbolicLink()) return undefined;
    }
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.size > 64 * 1024 * 1024) return undefined;
    const bytes = fs.readFileSync(cur);
    const baseHash = hashContent(bytes);
    if (bytes.byteLength <= 512 * 1024 && !bytes.includes(0)) {
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (scanFilesForLeakedSecrets([{ path: clean, content: text }]).length === 0) {
          return { baseHash, baseContent: text };
        }
      } catch {
        // Non-UTF-8 file: keep hash-only baseline derived from the same read buffer.
      }
    }
    return { baseHash };
  } catch {
    return undefined;
  }
}

export type EntryIdentityMatch = "same" | "different" | "unknown";

function isMissingPathError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function compareNonSymlinkEntries(pathA: string, pathB: string): EntryIdentityMatch {
  try {
    const statA = fs.lstatSync(pathA, { throwIfNoEntry: false });
    const statB = fs.lstatSync(pathB, { throwIfNoEntry: false });
    if (!statA || !statB) return "different";
    if (statA.isSymbolicLink() || statB.isSymbolicLink()) return "different";
    if (statA.isFile() !== statB.isFile() || statA.isDirectory() !== statB.isDirectory()) return "different";
    if (statA.ino !== 0 && statB.ino !== 0 && statA.dev === statB.dev && statA.ino === statB.ino) {
      return "same";
    }
    return fs.realpathSync.native(pathA) === fs.realpathSync.native(pathB) ? "same" : "different";
  } catch (err) {
    return isMissingPathError(err) ? "different" : "unknown";
  }
}

export function probePathExistence(fullPath: string): "exists" | "absent" | "unknown" {
  try {
    return fs.lstatSync(fullPath, { throwIfNoEntry: false }) ? "exists" : "absent";
  } catch (err) {
    return isMissingPathError(err) ? "absent" : "unknown";
  }
}

export function sameWorkspaceFileIgnoreCase(
  root: string | undefined,
  proposedRel: string,
  existingRel: string,
): EntryIdentityMatch {
  if (!root || proposedRel === existingRel || proposedRel.toLowerCase() !== existingRel.toLowerCase()) {
    return "different";
  }
  try {
    const fullExisting = path.join(root, existingRel);
    const fullProposed = path.join(root, proposedRel);
    if (fs.lstatSync(fullExisting, { throwIfNoEntry: false })) {
      return compareNonSymlinkEntries(fullProposed, fullExisting);
    }
    const partsA = proposedRel.split("/");
    const partsB = existingRel.split("/");
    if (partsA.length !== partsB.length) return "different";
    for (let len = partsA.length - 1; len >= 1; len--) {
      const subA = partsA.slice(0, len).join("/");
      const subB = partsB.slice(0, len).join("/");
      const fullSubB = path.join(root, subB);
      if (!fs.lstatSync(fullSubB, { throwIfNoEntry: false })) continue;
      if (subA !== subB) {
        return compareNonSymlinkEntries(path.join(root, subA), fullSubB);
      }
    }
    const parentRel = partsB.slice(0, -1).join("/");
    const parentFull = parentRel ? path.join(root, parentRel) : root;
    for (const name of fs.readdirSync(parentFull)) {
      const toggled = name.replace(/[a-zA-Z]/, (ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()));
      if (toggled !== name) {
        return compareNonSymlinkEntries(path.join(parentFull, name), path.join(parentFull, toggled));
      }
    }
    return process.platform === "win32" || process.platform === "darwin" ? "same" : "different";
  } catch (err) {
    if (isMissingPathError(err)) {
      return process.platform === "win32" || process.platform === "darwin" ? "same" : "different";
    }
    return "unknown";
  }
}

/** The open file for an AI that cannot open files. */
export function readActiveFile(): VirtualFile | undefined {
  const doc = vscode.window.activeTextEditor?.document;
  const file = readOpenFileName();
  if (!doc || !file) return undefined;
  const content = doc.getText();
  if (scanFilesForLeakedSecrets([{ path: file, content }]).length > 0) return undefined;
  return { path: file, content: content.slice(0, 12_000) };
}

export function agentRoot(): string {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) throw new Error(tr("Hãy mở một thư mục trước."));
  if (vscode.workspace.isTrusted === false) {
    throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
  }
  return root;
}

export function isPostApplyCheckEnabled(): boolean {
  return vscode.workspace.getConfiguration("vibecode").get<boolean>("postApplyCheck") !== false;
}

export function isSuggestMemoryEnabled(): boolean {
  return vscode.workspace.getConfiguration("vibecode").get<boolean>("suggestMemory") !== false;
}

export function isShowUsageEnabled(): boolean {
  return vscode.workspace.getConfiguration("vibecode").get<boolean>("showUsage") !== false;
}

export function readRootScripts(root: string): string {
  try {
    return scriptsOf(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  } catch {
    return "";
  }
}
