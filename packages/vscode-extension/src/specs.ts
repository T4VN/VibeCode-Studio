import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr, uiLanguage, type SpecKind } from "@vibecode/studio-ui";
import { decodeText, hashContent, isSecretFile, type FileChange } from "./agents/workspace-copy.ts";

/** The spec of a feature: what is needed, how it is built, and the tasks that are left. Normal files in the project. */

export const SPEC_DIR = ".vibecode/specs";
export const LEGACY_SPEC_SLUG = "default";
export const ACTIVE_SPEC_STORAGE_KEY = "vibecode.activeSpecSlug.v1";
const TEMPLATE_DIR = ".vibecode/spec-templates";
export const SPEC_PARTS = ["requirements", "design", "tasks"] as const;
export type SpecPart = (typeof SPEC_PARTS)[number];
export const SPEC_KINDS = ["feature", "bugfix", "quick"] as const;
export type { SpecKind };

const MAX_FILE_BYTES = 200 * 1024;
const MAX_META_BYTES = 16 * 1024;
const MAX_PROMPT_CHARS = 20_000;
const MAX_TASK_CHARS = 300;
const MAX_TITLE_CHARS = 80;
const MAX_SPECS = 60;
const SPEC_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DOS_DEVICE_SLUG_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const RESERVED_SPEC_SLUGS: ReadonlySet<string> = new Set([LEGACY_SPEC_SLUG]);
const TASK_LINE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*\S)\s*$/;
const lastActiveSlugByRoot = new Map<string, string>();

function safeLstat(targetPath: string): fs.Stats | null {
  try {
    return fs.lstatSync(targetPath, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
}

function rememberActiveSlug(root: string, slug: string): void {
  const key = path.resolve(root);
  lastActiveSlugByRoot.delete(key);
  lastActiveSlugByRoot.set(key, slug);
  while (lastActiveSlugByRoot.size > 32) {
    const oldest = lastActiveSlugByRoot.keys().next().value;
    if (oldest === undefined) break;
    lastActiveSlugByRoot.delete(oldest);
  }
}

export interface SpecTask {
  /** Line in tasks.md, from 0. */
  readonly line: number;
  readonly text: string;
  readonly done: boolean;
  /** What is written below the task, further in. */
  readonly details: string;
}

export interface SpecState {
  readonly parts: readonly SpecPart[];
  readonly tasks: readonly SpecTask[];
}

export interface SpecSummary {
  /** "default" for legacy flat `.vibecode/specs/*.md`; otherwise a validated subfolder slug (`2..48` chars). */
  readonly slug: string;
  readonly title: string;
  readonly kind: SpecKind;
  /** ".vibecode/specs" for "default", or ".vibecode/specs/<slug>". */
  readonly dir: string;
  readonly parts: readonly SpecPart[];
  readonly totalTasks: number;
  readonly doneTasks: number;
  readonly updatedAtMs: number;
}

export const isSpecPart = (value: unknown): value is SpecPart => SPEC_PARTS.some((part) => part === value);
export const isSpecKind = (value: unknown): value is SpecKind => SPEC_KINDS.some((kind) => kind === value);

/** Validates a Multi-Spec folder slug (`2..48` lowercase alphanumeric/hyphen chars, excluding `"default"`). */
export function normalizeSpecSlug(raw: string): string | null {
  const clean = raw.trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  if (clean.length < 2 || clean.length > 48 || !SPEC_SLUG_RE.test(clean)) return null;
  if (RESERVED_SPEC_SLUGS.has(clean) || DOS_DEVICE_SLUG_RE.test(clean)) return null;
  return clean;
}

/** Converts an arbitrary Vietnamese/English feature title or Git branch name into a clean Spec slug. */
export function slugifySpecName(raw: string): string {
  const trimmed = raw.trim().replace(/^\/+/, "");
  const withoutBranchPrefix = trimmed.replace(/^(?:feat|feature|fix|bugfix|hotfix|chore|refactor|docs|spec)\/+/i, "");
  const source = withoutBranchPrefix.trim().length >= 2 ? withoutBranchPrefix : trimmed;
  const slug = source
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  if (slug.length < 2 || RESERVED_SPEC_SLUGS.has(slug) || DOS_DEVICE_SLUG_RE.test(slug)) return "";
  return slug;
}

/** Relative directory for `slug` (`".vibecode/specs"` for `"default"`, or `".vibecode/specs/<slug>"`). */
export function specDirOf(slug = LEGACY_SPEC_SLUG): string {
  if (!slug || slug === LEGACY_SPEC_SLUG) return SPEC_DIR;
  const valid = normalizeSpecSlug(slug);
  if (!valid) {
    throw new Error(`Invalid spec slug: ${slug}`);
  }
  return `${SPEC_DIR}/${valid}`;
}

/** Allowed relative file paths for a spec (`requirements.md`, `design.md`, `tasks.md`). */
export function allowedSpecPathsFor(slug = LEGACY_SPEC_SLUG): ReadonlySet<string> {
  const dir = specDirOf(slug);
  return new Set(SPEC_PARTS.map((part) => `${dir}/${part}.md`));
}

/** Verifies every existing ancestor of `relDir` is a real directory inside `root` without symlinks or junctions. */
export function resolveSafeSpecDir(root: string, slug = LEGACY_SPEC_SLUG): string {
  const relDir = specDirOf(slug);
  const rootStat = safeLstat(root);
  if (!rootStat) {
    return relDir;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Invalid workspace root for spec.");
  }
  const realRoot = fs.realpathSync(root);
  let cur = root;
  for (const seg of relDir.split("/")) {
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (st) {
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new Error(`Unsafe spec directory path: ${relDir}`);
      }
      const realCur = fs.realpathSync(cur);
      const rel = path.relative(realRoot, realCur);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new Error(`Spec directory escapes workspace: ${relDir}`);
      }
    }
  }
  return relDir;
}

/** Null when there is no such file. A link is not followed: it could lead out of the project. */
function readPlainFile(root: string, relPath: string, maxBytes = MAX_FILE_BYTES): { data: Buffer; mtimeMs: number } | null {
  const rootStat = safeLstat(root);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return null;
  let at = root;
  const names = relPath.split("/");
  let lastMtime = 0;
  for (const [i, name] of names.entries()) {
    at = path.join(at, name);
    const stat = safeLstat(at);
    if (!stat || stat.isSymbolicLink()) return null;
    if (i === names.length - 1) {
      if (!stat.isFile() || stat.size > maxBytes) return null;
      lastMtime = stat.mtimeMs;
    } else if (!stat.isDirectory()) {
      return null;
    }
  }
  try {
    const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    const fd = fs.openSync(at, openFlags);
    try {
      const fstat = fs.fstatSync(fd);
      if (!fstat.isFile() || fstat.size > maxBytes) return null;
      lastMtime = fstat.mtimeMs;
      return { data: fs.readFileSync(fd), mtimeMs: lastMtime };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

const readText = (root: string, relPath: string, maxBytes = MAX_FILE_BYTES): string | null => {
  const res = readPlainFile(root, relPath, maxBytes);
  return res && (decodeText(res.data)?.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n") ?? null);
};

const defaultTemplate = (part: SpecPart, kind: SpecKind = "feature"): string => {
  const en = uiLanguage() === "en";
  if (kind === "bugfix") {
    if (part === "requirements") {
      return en
        ? "# Bug Report & Acceptance\n\n## R1. Bug reproduction & expected behavior\n\nSteps to reproduce:\n\n- [Step 1]\n\nAcceptance criteria:\n\n- When [the trigger happens], then [the fixed behavior occurs].\n- When [invalid or edge input is given], then [no regression or crash occurs].\n"
        : "# Mô tả lỗi & Nghiệm thu\n\n## R1. Tái hiện lỗi và kết quả đúng\n\nCác bước tái hiện:\n\n- [Bước 1]\n\nTiêu chí nghiệm thu:\n\n- Khi [tình huống gây lỗi], thì [kết quả đúng sau khi sửa].\n- Khi [dữ liệu rỗng hoặc biên], thì [không phát sinh lỗi hồi quy].\n";
    }
    if (part === "design") {
      return en
        ? "# Fix Scope\n\n## Root Cause & Files Touched\n\n## Blast Radius & Safety\n\n## Regression Tests\n"
        : "# Phạm vi bản vá\n\n## Nguyên nhân gốc & Tệp cần sửa\n\n## Rủi ro ảnh hưởng & Bảo mật\n\n## Kiểm thử chống hồi quy\n";
    }
    return en
      ? "# Tasks\n\n- [ ] [Add regression test reproducing R1] (R1)\n- [ ] [Fix root cause and verify all tests pass] (R1)\n"
      : "# Việc cần làm\n\n- [ ] [Viết bài test tái hiện lỗi R1] (R1)\n- [ ] [Sửa nguyên nhân gốc và chạy lại kiểm thử] (R1)\n";
  }
  if (kind === "quick") {
    if (part === "requirements") {
      return en
        ? "# Quick Goal\n\n## R1. Outcome\n\n- When [action], then [expected outcome].\n"
        : "# Mục tiêu nhanh\n\n## R1. Kết quả cần đạt\n\n- Khi [thao tác], thì [kết quả mong muốn].\n";
    }
    if (part === "design") {
      return en
        ? "# Files & Notes\n\n## Files Touched\n\n## Security & Verification\n"
        : "# Tệp liên quan & Lưu ý\n\n## Tệp chạm tới\n\n## Bảo mật & Kiểm tra\n";
    }
    return en
      ? "# Tasks\n\n- [ ] [Implement R1] (R1)\n- [ ] [Verify R1] (R1)\n"
      : "# Việc cần làm\n\n- [ ] [Thực hiện R1] (R1)\n- [ ] [Kiểm tra R1] (R1)\n";
  }
  if (part === "requirements") {
    return tr("# Yêu cầu\n\n## R1. Tên yêu cầu\n\nLà [người dùng], tôi muốn [việc cần làm] để [lợi ích].\n\nTiêu chí nghiệm thu:\n\n- Khi [tình huống], thì [kết quả].\n- Khi [nhập sai hoặc để trống], thì [thông báo].\n");
  }
  if (part === "design") {
    return tr("# Thiết kế\n\n## Các phần chính\n\n## Dữ liệu\n\n## Bảo mật\n\n## Cách kiểm tra\n");
  }
  return tr("# Việc cần làm\n\n- [ ] [Việc đầu tiên] (R1)\n- [ ] [Viết test cho R1] (R1)\n");
};

/** The user's own template, or the one of the app. */
export const readTemplate = (root: string, part: SpecPart, kind: SpecKind = "feature"): string =>
  readText(root, `${TEMPLATE_DIR}/${kind}/${part}.md`) ??
  readText(root, `${TEMPLATE_DIR}/${part}.md`) ??
  defaultTemplate(part, kind);

function isUntouchedTasksText(root: string, text: string, kind: SpecKind): boolean {
  for (const k of new Set<SpecKind>([kind, "feature", "bugfix", "quick"])) {
    if (text === readTemplate(root, "tasks", k)) return true;
  }
  return false;
}

function readSpecMeta(root: string, dir: string): { readonly kind: SpecKind; readonly title?: string } {
  const raw = readText(root, `${dir}/spec.json`, MAX_META_BYTES);
  if (!raw) return { kind: "feature" };
  try {
    const parsed = JSON.parse(raw) as { kind?: unknown; title?: unknown };
    const kind: SpecKind = isSpecKind(parsed.kind) ? parsed.kind : "feature";
    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, MAX_TITLE_CHARS)
        : undefined;
    return title ? { kind, title } : { kind };
  } catch {
    return { kind: "feature" };
  }
}

function extractSpecHeading(root: string, dir: string, fallback: string): string {
  const req = readText(root, `${dir}/requirements.md`);
  if (req) {
    for (const rawLine of req.split("\n")) {
      const m = /^#{1,2}\s+(.+)$/.exec(rawLine.trim());
      if (m?.[1]) return m[1].trim().slice(0, MAX_TITLE_CHARS);
    }
  }
  return fallback;
}

export interface NewSpecOptions {
  readonly slug?: string;
  readonly kind?: SpecKind;
  readonly title?: string;
}

export function newSpecFiles(
  root: string,
  opts?: NewSpecOptions,
): { path: string; content: string }[] {
  const slug = opts?.slug ?? LEGACY_SPEC_SLUG;
  const kind: SpecKind = opts?.kind && isSpecKind(opts.kind) ? opts.kind : "feature";
  const dir = resolveSafeSpecDir(root, slug);
  const files = SPEC_PARTS.map((part) => ({
    path: `${dir}/${part}.md`,
    content: readTemplate(root, part, kind),
  }));
  if (slug !== LEGACY_SPEC_SLUG || opts?.kind || opts?.title) {
    const title = opts?.title?.trim().slice(0, MAX_TITLE_CHARS);
    const meta: Record<string, string> = { kind };
    if (title) meta.title = title;
    files.unshift({
      path: `${dir}/spec.json`,
      content: `${JSON.stringify(meta, null, 2)}\n`,
    });
  }
  return files;
}

export const templateFiles = () =>
  SPEC_PARTS.map((part) => ({ path: `${TEMPLATE_DIR}/${part}.md`, content: defaultTemplate(part) }));

export function parseTasks(text: string): SpecTask[] {
  const tasks: SpecTask[] = [];
  const lines = text.split(/\r?\n/);
  let fence = "";
  let indent = -1;
  let details: string[] = [];
  const close = () => {
    const last = tasks.at(-1);
    if (last && indent >= 0) tasks[tasks.length - 1] = { ...last, details: details.join("\n").trimEnd() };
    indent = -1;
    details = [];
  };
  for (const [line, raw] of lines.entries()) {
    const mark = /^\s*(```|~~~)/.exec(raw)?.[1];
    const inFence = fence !== "" || mark !== undefined;
    if (mark && (!fence || fence === mark)) fence = fence ? "" : mark;
    const match = inFence ? null : TASK_LINE.exec(raw);
    if (match) {
      close();
      indent = match[1].length;
      tasks.push({ line, text: match[3].slice(0, MAX_TASK_CHARS), done: match[2] !== " ", details: "" });
    } else if (indent >= 0) {
      if (raw.trim() && /^\s*/.exec(raw)![0].length <= indent) close();
      else details.push(raw);
    }
  }
  close();
  return tasks;
}

/** Null when the project has no such spec yet. The examples of a template are not tasks. */
export function readSpec(root: string, slug = LEGACY_SPEC_SLUG): SpecState | null {
  let dir: string;
  try {
    dir = specDirOf(slug);
  } catch {
    return null;
  }
  const parts = SPEC_PARTS.filter((part) => readPlainFile(root, `${dir}/${part}.md`));
  if (parts.length === 0) return null;
  const meta = readSpecMeta(root, dir);
  const text = readText(root, `${dir}/tasks.md`);
  const tasks = text === null || isUntouchedTasksText(root, text, meta.kind) ? [] : parseTasks(text);
  return { parts, tasks };
}

function summarizeOneSpec(root: string, slug: string): SpecSummary | null {
  const dir = specDirOf(slug);
  const partEntries = SPEC_PARTS.map((part) => ({
    part,
    info: readPlainFile(root, `${dir}/${part}.md`),
  })).filter((entry): entry is { part: SpecPart; info: { data: Buffer; mtimeMs: number } } => entry.info !== null);
  if (partEntries.length === 0) return null;
  const meta = readSpecMeta(root, dir);
  const text = readText(root, `${dir}/tasks.md`);
  const tasks = text === null || isUntouchedTasksText(root, text, meta.kind) ? [] : parseTasks(text);
  const updatedAtMs = Math.max(...partEntries.map((e) => e.info.mtimeMs));
  const fallbackTitle =
    slug === LEGACY_SPEC_SLUG
      ? uiLanguage() === "en"
        ? "Default spec"
        : "Đặc tả chung"
      : slug;
  const title = meta.title ?? extractSpecHeading(root, dir, fallbackTitle);
  return {
    slug,
    title,
    kind: meta.kind,
    dir,
    parts: partEntries.map((e) => e.part),
    totalTasks: tasks.length,
    doneTasks: tasks.filter((t) => t.done).length,
    updatedAtMs,
  };
}

/** Lists all valid specs in `.vibecode/specs/` (legacy `"default"` flat files + `<slug>/` subfolders, capped at 60 while retaining the active spec). */
export function listSpecs(root: string, activeSlug?: string | null): SpecSummary[] {
  const rootStat = safeLstat(root);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return [];

  const results: SpecSummary[] = [];
  const vibeStat = safeLstat(path.join(root, ".vibecode"));
  if (!vibeStat || vibeStat.isSymbolicLink() || !vibeStat.isDirectory()) {
    return results;
  }

  const legacy = summarizeOneSpec(root, LEGACY_SPEC_SLUG);
  if (legacy) results.push(legacy);

  const specsDirPath = path.join(root, SPEC_DIR);
  const specsStat = safeLstat(specsDirPath);
  const subSummaries: SpecSummary[] = [];
  if (specsStat && !specsStat.isSymbolicLink() && specsStat.isDirectory()) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(specsDirPath, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      if (entry.name !== entry.name.toLowerCase()) continue;
      const slug = normalizeSpecSlug(entry.name);
      if (!slug) continue;
      const summary = summarizeOneSpec(root, slug);
      if (summary) subSummaries.push(summary);
    }
    subSummaries.sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.slug.localeCompare(b.slug));
    for (const item of subSummaries) {
      if (results.length >= MAX_SPECS) break;
      results.push(item);
    }
  }

  const rawPinned =
    activeSlug !== undefined ? activeSlug : (lastActiveSlugByRoot.get(path.resolve(root)) ?? null);
  const pinnedSlug =
    rawPinned === LEGACY_SPEC_SLUG ? LEGACY_SPEC_SLUG : rawPinned ? normalizeSpecSlug(rawPinned) : null;
  if (pinnedSlug && !results.some((s) => s.slug === pinnedSlug)) {
    const pinnedSummary =
      subSummaries.find((s) => s.slug === pinnedSlug) ??
      (pinnedSlug === LEGACY_SPEC_SLUG ? legacy : summarizeOneSpec(root, pinnedSlug));
    if (pinnedSummary) {
      if (results.length >= MAX_SPECS) {
        results[results.length - 1] = pinnedSummary;
      } else {
        results.push(pinnedSummary);
      }
    }
  }
  return results;
}

/** Picks the active spec slug: validates `savedSlug` directly on disk (independent of the 60-item list cap), else most recently updated spec, else `"default"`. */
export function resolveActiveSpecSlug(root: string, savedSlug?: string | null): string {
  if (savedSlug) {
    const candidate = savedSlug === LEGACY_SPEC_SLUG ? LEGACY_SPEC_SLUG : normalizeSpecSlug(savedSlug);
    if (candidate && readSpec(root, candidate) !== null) {
      rememberActiveSlug(root, candidate);
      return candidate;
    }
  }
  const all = listSpecs(root, null);
  if (all.length === 0) {
    rememberActiveSlug(root, LEGACY_SPEC_SLUG);
    return LEGACY_SPEC_SLUG;
  }
  const newestFolder = all.filter((s) => s.slug !== LEGACY_SPEC_SLUG).sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0];
  const chosen = newestFolder?.slug ?? all[0].slug;
  rememberActiveSlug(root, chosen);
  return chosen;
}

/** Names a task for the page. The line alone could be another task by the time of the click. */
export const taskKey = (task: SpecTask): string => `${task.line}|${task.text}`;

export function findTask(root: string, key: unknown, slug = LEGACY_SPEC_SLUG): SpecTask {
  const tasks = readSpec(root, slug)?.tasks ?? [];
  const same = tasks.filter((task) => key === taskKey(task));
  const text = String(key).replace(/^\d+\|/, "");
  const moved = tasks.filter((task) => task.text === text);
  const found = same[0] ?? (moved.length === 1 ? moved[0] : undefined);
  if (!found) throw new Error(tr("Danh sách việc vừa thay đổi. Hãy thử lại."));
  return found;
}

const tasksChange = (tasksPath: string, data: Buffer | null, content: string): FileChange => ({
  path: tasksPath,
  kind: data ? "modified" : "added",
  content,
  baseHash: data && hashContent(data),
  binary: false,
});

/** Ticks a task off or re-opens it, returning change metadata including whether it transitioned `[ ]` -> `[x]`. */
export function markTaskWithMeta(
  root: string,
  key: unknown,
  slug = LEGACY_SPEC_SLUG,
): { readonly change: FileChange; readonly task: SpecTask; readonly becameDone: boolean } {
  const dir = resolveSafeSpecDir(root, slug);
  const tasksPath = `${dir}/tasks.md`;
  const task = findTask(root, key, slug);
  const plain = readPlainFile(root, tasksPath)!;
  const lines = plain.data.toString("utf8").split("\n");
  lines[task.line] = lines[task.line].replace(/\[[ xX]\]/, task.done ? "[ ]" : "[x]");
  return {
    change: tasksChange(tasksPath, plain.data, lines.join("\n")),
    task: { ...task, done: !task.done },
    becameDone: !task.done,
  };
}

/** The change that ticks a task off, or opens it again. */
export function markTask(root: string, key: unknown, slug = LEGACY_SPEC_SLUG): FileChange {
  return markTaskWithMeta(root, key, slug).change;
}

const oneLine = (text: string, max: number): string => text.replace(/\s+/g, " ").trim().slice(0, max);

export interface CodePlace {
  readonly path: string;
  /** From 1. */
  readonly from: number;
  readonly to: number;
  readonly code: string;
}

/** The change that adds a task, or a bug, about a piece of code. */
export function addTask(
  root: string,
  note: { readonly text: string; readonly expected?: string; readonly isBug: boolean },
  place: CodePlace,
  slug = LEGACY_SPEC_SLUG,
): FileChange {
  const dir = resolveSafeSpecDir(root, slug);
  const tasksPath = `${dir}/tasks.md`;
  const plain = readPlainFile(root, tasksPath);
  if (!plain && fs.existsSync(path.join(root, tasksPath))) throw new Error(tr`Không mở được ${tasksPath}.`);
  const existing = plain?.data.toString("utf8") ?? "";
  const meta = readSpecMeta(root, dir);
  const text = oneLine(note.text, MAX_TASK_CHARS - 20);
  const firstLine = isSecretFile(place.path) ? "" : oneLine(place.code.split("\n").find((l) => l.trim()) ?? "", 100).replaceAll("`", "'");
  const lines = place.from === place.to ? `${place.from}` : `${place.from}-${place.to}`;
  // Line numbers move, so the code itself helps to find the place again.
  const entry = [
    `- [ ] ${note.isBug ? tr`Sửa lỗi: ${text}` : text}`,
    `  - ${tr`Chỗ cần xem: \`${place.path}\`, dòng ${lines}`}`,
    firstLine ? `  - ${tr`Đoạn này bắt đầu bằng: \`${firstLine}\``}` : "",
    note.expected?.trim() ? `  - ${tr`Đúng ra phải: ${oneLine(note.expected, 500)}`}` : "",
  ].filter(Boolean);
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const untouched = isUntouchedTasksText(root, existing.replaceAll("\r\n", "\n"), meta.kind);
  const before = !existing.trim() || untouched ? `${tr("# Việc cần làm")}${eol}${eol}` : existing.endsWith("\n") ? existing : existing + eol;
  return tasksChange(tasksPath, plain?.data ?? null, `${before}${entry.join(eol)}${eol}`);
}

/** Text for the AI. A file with something like a key in it stays on this computer. */
function readForPrompt(root: string, part: SpecPart, dir = SPEC_DIR): string {
  const file = `${dir}/${part}.md`;
  const text = readText(root, file)?.trim();
  if (!text || scanFilesForLeakedSecrets([{ path: file, content: text }]).length > 0) return "";
  const kept = text.length > MAX_PROMPT_CHARS ? `${text.slice(0, MAX_PROMPT_CHARS)}\n[cut: the rest is in ${file}]` : text;
  return `<file path="${file}">\n${kept}\n</file>`;
}

/** For writing a spec: the shape the user wants, and what is written so far. */
export function specContext(root: string, slug = LEGACY_SPEC_SLUG, kind?: SpecKind): string {
  let dir: string;
  try {
    dir = specDirOf(slug);
  } catch {
    return "";
  }
  const effectiveKind = kind ?? readSpecMeta(root, dir).kind;
  const templates = SPEC_PARTS.map((part) => {
    const kindSpecific = readForPrompt(root, part, `${TEMPLATE_DIR}/${effectiveKind}`);
    return kindSpecific || readForPrompt(root, part, TEMPLATE_DIR);
  }).filter(Boolean);
  const current = SPEC_PARTS.filter((part) => {
    const cur = readText(root, `${dir}/${part}.md`);
    return cur !== null && cur !== readTemplate(root, part, effectiveKind);
  })
    .map((part) => readForPrompt(root, part, dir))
    .filter(Boolean);
  return [
    templates.length ? `The user's own templates. Use their headings and order for the spec files:\n${templates.join("\n")}` : "",
    current.length ? `The spec so far (${dir}). Keep what is still right, and the marks of finished tasks:\n${current.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What an AI gets to do one task of the spec and no other. */
export function buildTaskPrompt(root: string, task: SpecTask, slug = LEGACY_SPEC_SLUG): string {
  const dir = specDirOf(slug);
  const meta = readSpecMeta(root, dir);
  const files = (["requirements", "design"] as const)
    .filter((part) => {
      const cur = readText(root, `${dir}/${part}.md`);
      return cur !== null && cur !== readTemplate(root, part, meta.kind);
    })
    .map((part) => readForPrompt(root, part, dir))
    .filter(Boolean);
  const others = (readSpec(root, slug)?.tasks ?? []).filter((t) => t.line !== task.line).slice(0, 40);
  return [
    `Do this one task from the spec of the project (${dir}):\n<task>\n${task.text}${task.details ? `\n${task.details}` : ""}\n</task>`,
    files.length ? `The spec:\n${files.join("\n")}` : "",
    others.length ? `The other tasks, so that you know what is not part of this one:\n${others.map((t) => `- [${t.done ? "x" : " "}] ${t.text}`).join("\n")}` : "",
    [
      "Rules:",
      "- Change only what this task needs. Do not start the other tasks.",
      "- Meet the acceptance criteria of the requirements that the task names. If it names none, use those that fit.",
      "- Add or update tests when the project has tests.",
      `- Do not change files in ${SPEC_DIR}. The user ticks the task off.`,
      "- End with a short list of the acceptance criteria for this task: which are met by the change, and which are not or could not be checked.",
      "- Write to the user in the language of the task.",
    ].join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
}
