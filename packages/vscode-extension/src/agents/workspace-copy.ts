import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { findOnPath } from "./cli-locator.ts";
import { runProcess } from "./cli-process.ts";
import { merge3Text } from "./merge3.ts";

/**
 * Agents never edit the real project. They work in a plain copy of it, which behaves the same
 * with and without git. Git is only used, when available, to list files exactly as it sees them.
 */

export const WORKSPACE_COPY_ALWAYS_SKIPPED_DIRS: ReadonlySet<string> = new Set([
  ".git", ".hg", ".svn", "node_modules", ".venv", "venv", "__pycache__", ".next", ".nuxt",
  ".turbo", ".cache", ".gradle", ".terraform", ".wrangler", ".cloudflare",
]);
const ALWAYS_SKIPPED_DIRS = WORKSPACE_COPY_ALWAYS_SKIPPED_DIRS;
/** Only skipped in projects that do not say themselves (.gitignore) what is generated. */
export const WORKSPACE_COPY_LIKELY_OUTPUT_DIRS: ReadonlySet<string> = new Set([
  "dist", "build", "out", "target", "coverage", "bin", "obj",
]);
const LIKELY_OUTPUT_DIRS = WORKSPACE_COPY_LIKELY_OUTPUT_DIRS;
const COPY_MARKER = "vibecode-copy.json";
const DEFAULT_MAX_BYTES = 500 * 1024 * 1024;
const DEFAULT_MAX_FILES = 20_000;

/** Windows opens ".npmrc." and ".npmrc::$DATA" as ".npmrc". */
const realName = (relPath: string): string =>
  path.posix.basename(relPath).toLowerCase().replace(/:.*$/, "").replace(/[. ]+$/, "");

/** Shows which values a project needs, without the values. */
export const isEnvTemplateFile = (relPath: string): boolean => /^\.env\.(example|sample|template)$/.test(realName(relPath));

export function isSecretFile(relPath: string): boolean {
  const name = realName(relPath);
  if (isEnvTemplateFile(name)) return false;
  return (
    /^\.env(\..*)?$/.test(name) ||
    /^\.dev\.vars/.test(name) ||
    /\.(pem|key|p12|pfx|jks|keystore)$/.test(name) ||
    /^id_(rsa|dsa|ecdsa|ed25519)$/.test(name) ||
    /^\.(npmrc|netrc|envrc|pypirc|pgpass|git-credentials)$/.test(name)
  );
}

/** The same files as patterns, for a CLI that opens the real project. Keep both in step. */
export const SECRET_FILE_GLOBS: readonly string[] = [
  ".env", ".env.*", ".dev.vars*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".npmrc", ".netrc", ".envrc", ".pypirc", ".pgpass", ".git-credentials",
];

const DEPENDENCY_FILES: ReadonlySet<string> = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "yarn.lock",
]);

/** Package manifests and install commands that have already succeeded in a workspace copy. */
export interface InstalledSetup {
  readonly manifests: string;
  readonly commands: readonly string[];
  readonly hadNodeModules?: boolean;
}

/**
 * Turns backslashes, repeated slashes, "." segments, and Windows trailing dots/spaces or stream
 * suffixes into a canonical forward-slash relative path for security checks.
 */
export function normalizeRelPath(relPath: string): string {
  const parts: string[] = [];
  for (const raw of (relPath ?? "").trim().replaceAll("\\", "/").split("/")) {
    if (!raw || raw === ".") continue;
    const clean = raw === ".." ? raw : raw.replace(/:.*$/, "").replace(/[. ]+$/, "");
    if (!clean || clean === ".") continue;
    if (clean === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
      else parts.push("..");
    } else {
      parts.push(clean);
    }
  }
  return parts.join("/");
}

/** Files that can start a program by themselves, or change what other tools may do. They always wait for a click. */
export function canRunByItself(relPath: string): boolean {
  const clean = normalizeRelPath(relPath);
  return /(^|\/)(\.(vscode|husky|devcontainer|claude|codex|cursor|gemini)\/|\.github\/(workflows|actions)\/|\.mcp\.json$)/i.test(clean);
}

/**
 * Files that always require an explicit click even in "Accept edits" or trusted workflow steps:
 * secrets, self-running tool configs, and AI instruction/memory/workflow files.
 */
export function alwaysAsks(relPath: string): boolean {
  const clean = normalizeRelPath(relPath);
  if (!clean) return false;
  if (isSecretFile(relPath) || isSecretFile(clean) || canRunByItself(clean)) return true;
  return (
    /(^|\/)(AGENTS|CLAUDE|CLAUDE\.local|GEMINI)\.md$/i.test(clean) ||
    /(^|\/)\.(cursorrules|windsurfrules|clinerules)$/i.test(clean) ||
    /(^|\/)\.github\/copilot-instructions\.md$/i.test(clean) ||
    /(^|\/)promptfooconfig\.(ya?ml|json)$/i.test(clean) ||
    /(^|\/)\.vibecode\/(memory\.md$|hooks\.json$|workflows(\/|$)|evals(\/|$)|specs(\/|$)|spec-templates(\/|$)|ui-flows(\/|$))/i.test(clean)
  );
}

/** Tests one character, or stands for any number of them. */
type PatternToken = RegExp | "*";
/** The pattern of one path part, or any number of parts. */
type PatternSegment = readonly PatternToken[] | "**";

/**
 * Matches with wildcards without regular expressions: a pattern with many stars would make those
 * take exponential time, and patterns come from the project. Only the last star is ever retried.
 */
function matchWildcards<P, T>(
  pattern: readonly P[],
  items: ArrayLike<T>,
  isStar: (part: P) => boolean,
  fits: (part: P, item: T) => boolean,
): boolean {
  let p = 0;
  let i = 0;
  let star = -1;
  let resumeAt = 0;
  while (i < items.length) {
    if (p < pattern.length && isStar(pattern[p])) {
      star = p++;
      resumeAt = i;
    } else if (p < pattern.length && fits(pattern[p], items[i])) {
      p++;
      i++;
    } else if (star !== -1) {
      p = star + 1;
      i = ++resumeAt;
    } else {
      return false;
    }
  }
  while (p < pattern.length && isStar(pattern[p])) p++;
  return p === pattern.length;
}

const matchesPath = (segments: readonly PatternSegment[], relPath: string): boolean =>
  matchWildcards<PatternSegment, string>(
    segments,
    relPath.split("/"),
    (segment) => segment === "**",
    (segment, name) =>
      segment !== "**" &&
      matchWildcards<PatternToken, string>(
        segment,
        name,
        (token) => token === "*",
        (token, char) => token !== "*" && token.test(char),
      ),
  );

function parseSegment(text: string): PatternToken[] {
  return (text.match(/\*+|\?|\[!?[^\]]+\]|\\?[\s\S]/g) ?? []).map((token) => {
    if (token.startsWith("*")) return "*";
    if (token === "?") return /[\s\S]/;
    if (token.length > 2 && token.startsWith("[")) {
      return new RegExp(`^${token.replace(/^\[!/, "[^").replaceAll("\\", "\\\\")}$`);
    }
    return new RegExp(`^${token.slice(-1).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`);
  });
}

function expandSingleBraceGroup(pattern: string): string[] {
  const open = pattern.indexOf("{");
  if (open < 0) return [pattern];
  const close = pattern.indexOf("}", open + 1);
  if (close < 0) return [pattern];
  const prefix = pattern.slice(0, open);
  const suffix = pattern.slice(close + 1);
  const items = pattern
    .slice(open + 1, close)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
  return items.length > 0 ? items.map((item) => `${prefix}${item}${suffix}`) : [pattern];
}

/**
 * Linear-time wildcard glob matcher (`*`, `**`, `?`, `[...]`, and one `{a,b}` group up to 8 choices).
 * Never compiles untrusted unbounded regular expressions, so repository globs cannot trigger ReDoS.
 */
export function matchGlobPattern(relPath: string, globPattern: string): boolean {
  const cleanPath = normalizeRelPath(relPath);
  if (!cleanPath || cleanPath.startsWith("../") || cleanPath === "..") return false;
  const trimmed = globPattern.trim().replaceAll("\\", "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!trimmed) return false;
  for (const variant of expandSingleBraceGroup(trimmed)) {
    const anchored = variant.includes("/");
    try {
      const segments = variant
        .split("/")
        .filter(Boolean)
        .map((part): PatternSegment => (part === "**" ? part : parseSegment(part)));
      if (segments.length === 0) continue;
      if (!anchored) segments.unshift("**");
      if (segments.at(-1) === "**") segments.push(["*"]);
      if (matchesPath(segments, cleanPath)) return true;
    } catch {
      // Malformed character class in pattern fails closed.
    }
  }
  return false;
}

export interface IgnoreRule {
  readonly base: string;
  readonly segments: readonly PatternSegment[];
  readonly negated: boolean;
  readonly dirOnly: boolean;
}

export function parseIgnoreFile(content: string, base: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const raw of content.split(/\r?\n/)) {
    let line = raw.replace(/(?<!\\)\s+$/, "");
    if (!line || line.startsWith("#")) continue;
    const negated = line.startsWith("!");
    if (negated) line = line.slice(1);
    line = line.replace(/^\\([#!])/, "$1");
    const dirOnly = line.endsWith("/");
    line = line.replace(/\/+$/, "");
    const anchored = line.includes("/");
    line = line.replace(/^\//, "");
    if (!line) continue;
    try {
      const segments = line
        .split("/")
        .map((part): PatternSegment => (part === "**" ? part : parseSegment(part)));
      if (!anchored) segments.unshift("**");
      // "logs/**" means what is inside logs, not logs itself.
      if (segments.at(-1) === "**") segments.push(["*"]);
      rules.push({ base, segments, negated, dirOnly });
    } catch {
      // Not a pattern we understand. Copying one file too many is harmless.
    }
  }
  return rules;
}

export function isIgnored(relPath: string, isDir: boolean, rules: readonly IgnoreRule[]): boolean {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.base && !relPath.startsWith(`${rule.base}/`)) continue;
    const local = rule.base ? relPath.slice(rule.base.length + 1) : relPath;
    if (matchesPath(rule.segments, local)) ignored = !rule.negated;
  }
  return ignored;
}

/**
 * Tells whether a path stays inside `root`, so that nothing on the way, or the file itself, is a
 * link. Folders are only looked at once, so use a new one for each pass over the files.
 */
function linkGuard(root: string): (relPath: string) => Promise<boolean> {
  const folders = new Map<string, Promise<boolean>>();
  const isPlain = async (rel: string): Promise<boolean> => {
    const parent = path.posix.dirname(rel);
    if (parent !== "." && !(await isPlainFolder(parent))) return false;
    const stat = await fs.promises.lstat(path.join(root, rel)).catch(() => null);
    return !stat?.isSymbolicLink();
  };
  const isPlainFolder = (rel: string): Promise<boolean> => {
    let known = folders.get(rel);
    if (!known) folders.set(rel, (known = isPlain(rel)));
    return known;
  };
  return isPlain;
}

/** Lists project files as forward-slash relative paths. Links are never followed. */
async function walkProject(root: string, keepDirs: ReadonlySet<string>): Promise<string[]> {
  const files: string[] = [];
  const hasIgnoreFile = fs.existsSync(path.join(root, ".gitignore"));
  const visit = async (rel: string, inherited: readonly IgnoreRule[]): Promise<void> => {
    const entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true });
    let rules = inherited;
    if (entries.some((e) => e.name === ".gitignore" && e.isFile())) {
      const text = await fs.promises.readFile(path.join(root, rel, ".gitignore"), "utf8");
      rules = [...inherited, ...parseIgnoreFile(text, rel)];
    }
    for (const entry of entries) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ALWAYS_SKIPPED_DIRS.has(entry.name)) continue;
        if (!keepDirs.has(child)) {
          if (!hasIgnoreFile && LIKELY_OUTPUT_DIRS.has(entry.name)) continue;
          if (isIgnored(child, true, rules)) continue;
        }
        await visit(child, rules);
      } else if (entry.isFile() && !isIgnored(child, false, rules)) {
        files.push(child);
      }
    }
  };
  await visit("", []);
  return files;
}

/** Lists the files of a copy the way `changes()` sees them. */
export const listProjectFiles = (root: string): Promise<string[]> => walkProject(root, new Set());

async function listWithGit(root: string): Promise<string[] | null> {
  const git = findOnPath("git");
  if (!git) return null;
  let stdout = "";
  const result = await runProcess({
    command: git,
    args: ["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    cwd: root,
    timeoutMs: 30_000,
    onStdout: (chunk) => {
      stdout += chunk;
    },
  });
  if (result.ending !== "exit" || result.exitCode !== 0) return null;
  return [...new Set(stdout.split("\0").filter(Boolean))].filter(
    (file) => !file.split("/").some((segment) => ALWAYS_SKIPPED_DIRS.has(segment)),
  );
}

export class ProjectTooLargeError extends Error {
  readonly files: number;
  readonly bytes: number;
  constructor(files: number, bytes: number) {
    super(tr`Dự án có ${files} tệp (${Math.round(bytes / 1024 / 1024)} MB).`);
    this.files = files;
    this.bytes = bytes;
  }
}

export const MAX_MERGE_BASE_FILE_BYTES = 512 * 1024;
export const MAX_MERGE_BASE_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_COPY_BASE_TOTAL_BYTES = 32 * 1024 * 1024;

export interface ProposedFileBase {
  readonly baseHash: string | null;
  readonly baseContent?: string | null;
}

export interface FileChange {
  readonly path: string;
  readonly kind: "added" | "modified" | "deleted";
  /** Null for deleted files and for files that are not UTF-8 text. */
  readonly content: string | null;
  /** Hash of the original file, or null for added files. */
  readonly baseHash: string | null;
  /** Optional UTF-8 baseline text at copy/turn start for safe 3-way merging. */
  readonly baseContent?: string | null;
  /** Not UTF-8 text now or, for deleted files, before. */
  readonly binary: boolean;
}

/**
 * Captures a lightweight baseline snapshot (SHA-256 + bounded non-secret UTF-8 text) of the
 * workspace at turn start so concurrent Chat tabs can 3-way merge without overwriting each other.
 */
export async function captureProjectBaseline(root: string): Promise<ReadonlyMap<string, ProposedFileBase>> {
  const baseline = new Map<string, ProposedFileBase>();
  const files = await listForCopy(root);
  let usedBytes = 0;
  for (const file of files) {
    try {
      const data = await fs.promises.readFile(path.join(root, file.path));
      const baseHash = hashContent(data);
      if (data.byteLength <= MAX_MERGE_BASE_FILE_BYTES && usedBytes + data.byteLength <= MAX_MERGE_BASE_TOTAL_BYTES) {
        const text = decodeText(data);
        if (text !== null && scanFilesForLeakedSecrets([{ path: file.path, content: text }]).length === 0) {
          usedBytes += data.byteLength;
          baseline.set(file.path, { baseHash, baseContent: text });
          continue;
        }
      }
      baseline.set(file.path, { baseHash });
    } catch {
      // Ignore files that disappeared mid-scan.
    }
  }
  return baseline;
}

export const hashContent = (data: Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/** Returns null when the file does not exist. */
export function hashFile(file: string): string | null {
  try {
    return hashContent(fs.readFileSync(file));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export function decodeText(data: Uint8Array): string | null {
  if (data.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return null;
  }
}

async function forEachLimit<T>(items: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  const workers = Array.from({ length: 16 }, () =>
    worker().catch((err: unknown) => {
      next = items.length; // The others finish what they are doing and stop.
      throw err;
    }),
  );
  // Nothing may still be writing when the caller cleans up after a failure.
  const failed = (await Promise.allSettled(workers)).find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

interface CopyLimits {
  /** Set after the user agreed to copy a large project. */
  readonly allowLarge?: boolean;
  readonly maxBytes?: number;
  readonly maxFiles?: number;
}

export interface CreateCopyOptions extends CopyLimits {
  readonly root: string;
  /** Folder owned by the extension that holds all copies. */
  readonly baseDir: string;
  readonly signal?: AbortSignal;
}

/** True for the same path, ignoring case, and when one is a folder that contains the other. */
export function pathsOverlap(a: string, b: string): boolean {
  const [x, y] = [a, b].map((p) => `${p.toLowerCase().replace(/\/+$/, "")}/`);
  return x.startsWith(y) || y.startsWith(x);
}

const isSameChange = (a: FileChange, b: FileChange): boolean =>
  a.kind === b.kind && !a.binary && !b.binary && a.content === b.content;

interface BaseFile {
  readonly hash: string;
  readonly binary: boolean;
}

interface ListedFile {
  readonly path: string;
  readonly stat: fs.Stats;
}

function refuseTooLarge(files: readonly ListedFile[], limits: CopyLimits): void {
  const bytes = files.reduce((sum, { stat }) => sum + stat.size, 0);
  if (limits.allowLarge) return;
  if (files.length > (limits.maxFiles ?? DEFAULT_MAX_FILES) || bytes > (limits.maxBytes ?? DEFAULT_MAX_BYTES)) {
    throw new ProjectTooLargeError(files.length, bytes);
  }
}

/** The files of the project that an agent may see. */
async function listForCopy(root: string): Promise<ListedFile[]> {
  const listed = ((await listWithGit(root)) ?? (await walkProject(root, new Set()))).filter((file) => !isSecretFile(file));
  const files: ListedFile[] = [];
  const isPlain = linkGuard(root);
  await forEachLimit(listed, async (file) => {
    try {
      // Git still lists files of a folder that was replaced by a link to somewhere else.
      if (!(await isPlain(file))) return;
      const stat = await fs.promises.lstat(path.join(root, file));
      if (stat.isFile()) files.push({ path: file, stat });
    } catch {
      // Listed by git but deleted on disk.
    }
  });
  return files;
}

/** The copy gets the time of the original, so that sync() sees later which files changed. */
async function copyFile(root: string, dir: string, { path: file, stat }: ListedFile): Promise<Buffer> {
  const data = await fs.promises.readFile(path.join(root, file));
  const target = path.join(dir, file);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, data, { mode: stat.mode | 0o200 });
  await fs.promises.utimes(target, stat.atime, stat.mtime);
  return data;
}

async function createContainer(baseDir: string): Promise<string> {
  const container = path.join(baseDir, randomUUID());
  await fs.promises.mkdir(path.join(container, "project"), { recursive: true });
  await fs.promises.writeFile(path.join(container, COPY_MARKER), JSON.stringify({ pid: process.pid }));
  return container;
}

export class WorkspaceCopy {
  readonly root: string;
  readonly dir: string;
  /** Tracks which dependency manifests and setup commands were last installed inside `dir`. */
  installed: InstalledSetup | null = null;
  readonly #arbiterMergedPaths = new Set<string>();

  /** Paths merged by the AI Semantic Merge Arbiter across rounds sharing this copy. */
  get arbiterMergedPaths(): readonly string[] {
    return [...this.#arbiterMergedPaths];
  }

  noteArbiterMergedPaths(paths: Iterable<string>): void {
    for (const p of paths) {
      const clean = normalizeRelPath(p);
      if (clean) this.#arbiterMergedPaths.add(clean);
    }
  }
  readonly #container: string;
  readonly #baseline: ReadonlyMap<string, BaseFile>;
  readonly #keepDirs: ReadonlySet<string>;
  readonly #forkBaseDir: string | null;
  readonly #existedAtFork: ReadonlySet<string> | null;
  readonly #forkPreHashes: ReadonlyMap<string, string> | null;
  /** Files that came from the project. One that .gitignore names now would not be found in the copy. */
  #copied: ReadonlySet<string>;
  /** When each original last changed in any way. A program can set the usual time of a file back, but not this one. */
  readonly #changedAt = new Map<string, number>();
  readonly #limits: CopyLimits;

  private constructor(
    root: string,
    container: string,
    baseline: ReadonlyMap<string, BaseFile>,
    limits: CopyLimits,
    forkBaseDir: string | null = null,
    existedAtFork: ReadonlySet<string> | null = null,
    forkPreHashes: ReadonlyMap<string, string> | null = null,
  ) {
    this.root = root;
    this.dir = path.join(container, "project");
    this.#container = container;
    this.#baseline = baseline;
    this.#limits = limits;
    this.#forkBaseDir = forkBaseDir;
    this.#existedAtFork = existedAtFork;
    this.#forkPreHashes = forkPreHashes;
    this.#copied = new Set(baseline.keys());
    const keepDirs = new Set<string>();
    for (const file of baseline.keys()) {
      for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) {
        keepDirs.add(dir);
      }
    }
    this.#keepDirs = keepDirs;
  }

  static async create(opts: CreateCopyOptions): Promise<WorkspaceCopy> {
    const { root, baseDir, signal } = opts;
    const files = await listForCopy(root);
    refuseTooLarge(files, opts);

    const container = await createContainer(baseDir);
    const dir = path.join(container, "project");
    const baseSnapshotDir = path.join(container, "base");
    try {
      const baseline = new Map<string, BaseFile>();
      let snapshotBytes = 0;
      await forEachLimit(files, async (file) => {
        signal?.throwIfAborted();
        const data = await copyFile(root, dir, file);
        const binary = decodeText(data) === null;
        baseline.set(file.path, { hash: hashContent(data), binary });
        if (!binary && data.byteLength <= MAX_MERGE_BASE_FILE_BYTES && snapshotBytes + data.byteLength <= MAX_COPY_BASE_TOTAL_BYTES) {
          snapshotBytes += data.byteLength;
          const snapPath = path.join(baseSnapshotDir, file.path);
          await fs.promises.mkdir(path.dirname(snapPath), { recursive: true });
          await fs.promises.writeFile(snapPath, data);
        }
      });
      const copy = new WorkspaceCopy(root, container, baseline, opts);
      for (const { path: file, stat } of files) copy.#changedAt.set(file, stat.ctimeMs);
      return copy;
    } catch (err) {
      await fs.promises.rm(container, { recursive: true, force: true });
      throw err;
    }
  }

  /**
   * Brings the copy in line with the project again, and undoes what an agent wrote into it. Only for
   * Chat, where the agent proposes its files in the answer: changes() still compares with the start.
   */
  async sync(signal?: AbortSignal): Promise<void> {
    const files = await listForCopy(this.root);
    refuseTooLarge(files, this.#limits); // It can have grown since the user agreed to the copy.
    const wanted = new Set(files.map((file) => file.path));
    // An agent can have put a link in place of a folder. Deleting through it would reach real files.
    const isPlain = linkGuard(this.dir);
    const refuseLink = async (file: string): Promise<void> => {
      if (!(await isPlain(file))) throw new Error(tr`Không chép ${file} vì đường dẫn đi qua một liên kết.`);
    };
    for (const file of new Set([...this.#copied, ...(await walkProject(this.dir, this.#keepDirs))])) {
      if (wanted.has(file)) continue;
      await refuseLink(file);
      await fs.promises.rm(path.join(this.dir, file), { force: true });
    }
    this.#copied = wanted;
    await forEachLimit(files, async (file) => {
      signal?.throwIfAborted();
      await refuseLink(file.path);
      const copied = await fs.promises.lstat(path.join(this.dir, file.path)).catch(() => null);
      // Setting a time can round it a little.
      const same =
        copied?.isFile() && copied.size === file.stat.size && Math.abs(copied.mtimeMs - file.stat.mtimeMs) < 1 &&
        this.#changedAt.get(file.path) === file.stat.ctimeMs;
      if (same) return;
      await copyFile(this.root, this.dir, file);
      this.#changedAt.set(file.path, file.stat.ctimeMs);
    });
  }

  /** A second copy in the same state, for an agent that works at the same time. */
  async fork(signal?: AbortSignal): Promise<WorkspaceCopy> {
    const container = await createContainer(path.dirname(this.#container));
    const forkBaseDir = path.join(container, "fork-base");
    try {
      await fs.promises.cp(this.dir, path.join(container, "project"), {
        recursive: true,
        // Installed packages can be there after a check has run. They are large and not needed to edit.
        filter: (source) => !signal?.aborted && !ALWAYS_SKIPPED_DIRS.has(path.basename(source)),
      });
      signal?.throwIfAborted();
      const preForkFiles = await walkProject(this.dir, this.#keepDirs);
      const existedAtFork = new Set<string>();
      const forkPreHashes = new Map<string, string>();
      let snapBytes = 0;
      for (const rel of preForkFiles) {
        signal?.throwIfAborted();
        const full = path.join(this.dir, rel);
        const stat = await fs.promises.lstat(full).catch(() => null);
        if (!stat || stat.isSymbolicLink() || !stat.isFile()) continue;
        existedAtFork.add(rel);
        const data = await fs.promises.readFile(full).catch(() => null);
        if (!data) continue;
        forkPreHashes.set(rel, hashContent(data));
        if (stat.size > MAX_MERGE_BASE_FILE_BYTES || snapBytes + stat.size > MAX_COPY_BASE_TOTAL_BYTES) continue;
        if (decodeText(data) === null) continue;
        snapBytes += data.byteLength;
        const snap = path.join(forkBaseDir, rel);
        await fs.promises.mkdir(path.dirname(snap), { recursive: true });
        await fs.promises.writeFile(snap, data);
      }
      return new WorkspaceCopy(
        this.root,
        container,
        this.#baseline,
        this.#limits,
        forkBaseDir,
        existedAtFork,
        forkPreHashes,
      );
    } catch (err) {
      await fs.promises.rm(container, { recursive: true, force: true });
      throw err;
    }
  }

  #readBaseText(relPath: string, expectedHash: string | null): string | null {
    if (expectedHash === null) return "";
    for (const candidate of [path.join(this.#container, "base", relPath), path.join(this.root, relPath)]) {
      try {
        const data = fs.readFileSync(candidate);
        if (hashContent(data) === expectedHash) return decodeText(data);
      } catch {
        // Missing or unreadable candidate.
      }
    }
    return null;
  }

  #readForkBaseText(relPath: string): string | null | undefined {
    if (!this.#forkBaseDir) return undefined;
    const snap = path.join(this.#forkBaseDir, relPath);
    try {
      const data = fs.readFileSync(snap);
      return decodeText(data);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      return undefined;
    }
  }

  /**
   * Returns the exact common baseline text at the moment `fork` was branched from `this` copy
   * (matching the 3-way merge baseline used by `this.merge(fork)` so pre-fork edits in `this` copy
   * are preserved), or `null` when unavailable.
   */
  preForkBaselineText(
    fork: WorkspaceCopy,
    relPath: string,
    oursChange?: FileChange,
    theirsChange?: FileChange,
  ): string | null {
    const forkBase = fork.#readForkBaseText(relPath);
    if (typeof forkBase === "string") return forkBase;
    if (fork.#existedAtFork !== null) {
      if (!fork.#existedAtFork.has(relPath)) {
        return (!oursChange || oursChange.kind === "added") && (!theirsChange || theirsChange.kind === "added")
          ? ""
          : null;
      }
      const preForkHash = fork.#forkPreHashes?.get(relPath) ?? null;
      if (preForkHash !== null && (!oursChange || preForkHash === oursChange.baseHash)) {
        return this.#readBaseText(relPath, preForkHash);
      }
      return null;
    }
    if (oursChange?.kind === "added" && theirsChange?.kind === "added") return "";
    return oursChange ? this.#readBaseText(relPath, oursChange.baseHash) : null;
  }

  /**
   * Brings the changes of a fork into this copy, performing a strict 3-way merge when both edited
   * non-overlapping regions of the same text file. When a real conflict exists, nothing is merged
   * and the clashing paths are returned. Throws rather than write through a link.
   */
  async merge(fork: WorkspaceCopy): Promise<string[]> {
    const [ours, theirs] = await Promise.all([this.changes(), fork.changes()]);
    const isPlain = linkGuard(this.dir);

    const readForkState = (file: string): { readonly exists: boolean; readonly hash: string | null; readonly text: string | null } => {
      const full = path.join(fork.dir, file);
      try {
        if (fs.lstatSync(full).isSymbolicLink()) return { exists: true, hash: null, text: null };
        const data = fs.readFileSync(full);
        return { exists: true, hash: hashContent(data), text: decodeText(data) };
      } catch {
        return { exists: false, hash: null, text: null };
      }
    };

    const hasUtf8Bom = (buf: Uint8Array): boolean =>
      buf.byteLength >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;

    const clashes: string[] = [];
    const stagedMerged: { readonly path: string; readonly content: string }[] = [];
    const stagedCopies: FileChange[] = [];

    for (const t of theirs) {
      const forkBase = fork.#readForkBaseText(t.path);
      const forkNow = readForkState(t.path);
      // If `fork` did not change this file relative to the pre-fork state, skip it.
      if (fork.#existedAtFork !== null) {
        const wasPresent = fork.#existedAtFork.has(t.path);
        const preHash = fork.#forkPreHashes?.get(t.path);
        const unchangedSinceFork =
          (!wasPresent && !forkNow.exists) ||
          (wasPresent &&
            forkNow.exists &&
            ((preHash !== undefined && forkNow.hash === preHash) ||
              (typeof forkBase === "string" && forkNow.text === forkBase)));
        if (unchangedSinceFork) continue;
      } else if (forkBase !== undefined) {
        const unchangedSinceFork =
          (forkBase === null && !forkNow.exists) ||
          (typeof forkBase === "string" && forkNow.exists && forkNow.text === forkBase);
        if (unchangedSinceFork) continue;
      }

      const overlapping = ours.filter((o) => pathsOverlap(o.path, t.path));
      if (overlapping.length === 0) {
        stagedCopies.push(t);
        continue;
      }

      const exact = overlapping.find((o) => o.path === t.path);
      if (overlapping.length === 1 && exact) {
        if (isSameChange(exact, t)) continue;
        let baseText: string | null = null;
        if (typeof forkBase === "string") {
          baseText = forkBase;
        } else if (fork.#existedAtFork !== null) {
          if (!fork.#existedAtFork.has(t.path)) {
            if (exact.kind === "added" && t.kind === "added") baseText = "";
          } else {
            const preForkHash = fork.#forkPreHashes?.get(t.path) ?? null;
            if (preForkHash !== null && preForkHash === exact.baseHash) {
              baseText = this.#readBaseText(t.path, preForkHash);
            }
          }
        } else {
          baseText =
            exact.kind === "added" && t.kind === "added"
              ? ""
              : this.#readBaseText(t.path, exact.baseHash);
        }
        if (
          typeof baseText === "string" &&
          !exact.binary &&
          !t.binary &&
          exact.content !== null &&
          t.content !== null
        ) {
          const merged = merge3Text(baseText, exact.content, t.content);
          if (merged.ok) {
            const destRaw = await fs.promises.readFile(path.join(this.dir, t.path)).catch(() => null);
            const keepBom = destRaw !== null && hasUtf8Bom(destRaw);
            const content =
              keepBom && !merged.content.startsWith("\uFEFF") ? `\uFEFF${merged.content}` : merged.content;
            stagedMerged.push({ path: t.path, content });
            continue;
          }
        }
      }

      clashes.push(t.path);
    }

    if (clashes.length > 0) return clashes;
    for (const item of [...stagedCopies, ...stagedMerged]) {
      if (!(await isPlain(item.path))) throw new Error(tr`Không gộp ${item.path} vì đường dẫn đi qua một liên kết.`);
    }
    for (const change of stagedCopies) {
      const target = path.join(this.dir, change.path);
      if (change.kind === "deleted") {
        await fs.promises.rm(target, { force: true });
      } else {
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.copyFile(path.join(fork.dir, change.path), target);
      }
    }
    for (const merged of stagedMerged) {
      const target = path.join(this.dir, merged.path);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(target, merged.content, "utf8");
    }
    return [];
  }

  /** Compares the copy with the original by content, whatever the agent says it did. */
  async changes(): Promise<FileChange[]> {
    const changes: FileChange[] = [];
    const isPlain = linkGuard(this.dir);
    const read = async (file: string): Promise<Buffer | null> => {
      try {
        if (!(await isPlain(file))) return null;
        const full = path.join(this.dir, file);
        return (await fs.promises.lstat(full)).isFile() ? await fs.promises.readFile(full) : null;
      } catch {
        return null;
      }
    };
    await forEachLimit([...this.#baseline], async ([file, base]) => {
      const baseHash = base.hash;
      const data = await read(file);
      if (!data) {
        changes.push({ path: file, kind: "deleted", content: null, baseHash, binary: base.binary });
      } else if (hashContent(data) !== baseHash) {
        const content = decodeText(data);
        const baseContent =
          content !== null && !base.binary && data.byteLength <= MAX_MERGE_BASE_FILE_BYTES
            ? this.#readBaseText(file, baseHash)
            : undefined;
        changes.push({
          path: file,
          kind: "modified",
          content,
          baseHash,
          ...(typeof baseContent === "string" ? { baseContent } : {}),
          binary: content === null,
        });
      }
    });
    const added = (await walkProject(this.dir, this.#keepDirs)).filter((f) => !this.#baseline.has(f));
    await forEachLimit(added, async (file) => {
      const data = await read(file);
      if (!data) return;
      const content = decodeText(data);
      changes.push({ path: file, kind: "added", content, baseHash: null, binary: content === null });
    });
    return changes.sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  /** The original text of a file, or null when the user has changed it since the copy was made. */
  originalText(change: FileChange): string | null {
    if (change.baseHash === null) return "";
    try {
      const data = fs.readFileSync(path.join(this.root, change.path));
      return hashContent(data) === change.baseHash ? decodeText(data) : null;
    } catch {
      return null;
    }
  }

  readCopied(relPath: string): string | null {
    try {
      return fs.readFileSync(path.join(this.dir, relPath), "utf8");
    } catch {
      return null;
    }
  }

  /**
   * Content fingerprint of every package manifest and lockfile in the copy (root and workspaces,
   * including git-tracked lockfiles that also appear in .gitignore). Symlinks are never followed.
   */
  async dependencyFingerprint(): Promise<string> {
    const seen = new Set([...this.#baseline.keys(), ...(await walkProject(this.dir, this.#keepDirs))]);
    const walkDependencyFiles = async (dir: string, relBase: string): Promise<void> => {
      let items: fs.Dirent[];
      try {
        items = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const item of items) {
        if (item.isSymbolicLink()) continue;
        const rel = relBase ? `${relBase}/${item.name}` : item.name;
        if (item.isDirectory()) {
          if (ALWAYS_SKIPPED_DIRS.has(item.name)) continue;
          await walkDependencyFiles(path.join(dir, item.name), rel);
        } else if (item.isFile() && DEPENDENCY_FILES.has(item.name)) {
          seen.add(rel);
        }
      }
    };
    await walkDependencyFiles(this.dir, "");
    const candidates = [...seen]
      .filter(
        (file) =>
          DEPENDENCY_FILES.has(path.posix.basename(file)) &&
          !file.split("/").some((segment) => ALWAYS_SKIPPED_DIRS.has(segment)),
      )
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const isPlain = linkGuard(this.dir);
    const entries: [string, string][] = [];
    for (const file of candidates) {
      if (!(await isPlain(file))) {
        entries.push([file, "linked"]);
        continue;
      }
      try {
        const full = path.join(this.dir, file);
        const stat = await fs.promises.lstat(full);
        entries.push([file, stat.isFile() ? hashContent(await fs.promises.readFile(full)) : "non-file"]);
      } catch {
        entries.push([file, "missing"]);
      }
    }
    return hashContent(Buffer.from(JSON.stringify(entries)));
  }

  async dispose(): Promise<void> {
    await fs.promises.rm(this.#container, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Removes copies left behind by a crash. Copies of other open windows are kept. */
export async function removeStaleCopies(baseDir: string): Promise<number> {
  let removed = 0;
  const entries = await fs.promises.readdir(baseDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const container = path.join(baseDir, entry.name);
    try {
      const marker = JSON.parse(
        await fs.promises.readFile(path.join(container, COPY_MARKER), "utf8"),
      ) as { pid?: number };
      if (typeof marker.pid !== "number" || isProcessAlive(marker.pid)) continue;
      await fs.promises.rm(container, { recursive: true, force: true });
      removed++;
    } catch {
      // No marker: not ours to delete.
    }
  }
  return removed;
}

/** One hunk that spans everything between the first and the last changed line. */
export function describeChange(change: FileChange, original: string | null): string {
  const title = `### ${change.path} (${change.kind})`;
  if (change.kind === "deleted") return title;
  if (change.content === null) return `${title}\nNot a text file.`;
  if (original === null) return `${title}\nThe original is not available. Read the file.`;
  const before = original === "" ? [] : original.split(/\r?\n/);
  const after = change.content.split(/\r?\n/);
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return [
    title,
    `@@ line ${start + 1} @@`,
    ...before.slice(start, before.length - end).map((line) => `-${line}`),
    ...after.slice(start, after.length - end).map((line) => `+${line}`),
  ].join("\n");
}
