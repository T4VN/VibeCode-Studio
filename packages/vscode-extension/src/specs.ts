import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { decodeText, hashContent, isSecretFile, type FileChange } from "./agents/workspace-copy.ts";

/** The spec of a feature: what is needed, how it is built, and the tasks that are left. Normal files in the project. */

export const SPEC_DIR = ".vibecode/specs";
const TEMPLATE_DIR = ".vibecode/spec-templates";
export const SPEC_PARTS = ["requirements", "design", "tasks"] as const;
export type SpecPart = (typeof SPEC_PARTS)[number];

const TASKS_PATH = `${SPEC_DIR}/tasks.md`;
const MAX_FILE_BYTES = 200 * 1024;
const MAX_PROMPT_CHARS = 20_000;
const MAX_TASK_CHARS = 300;
const TASK_LINE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*\S)\s*$/;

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

export const isSpecPart = (value: unknown): value is SpecPart => SPEC_PARTS.some((part) => part === value);

/** Null when there is no such file. A link is not followed: it could lead out of the project. */
function readPlainFile(root: string, relPath: string): Buffer | null {
  let at = root;
  const names = relPath.split("/");
  for (const [i, name] of names.entries()) {
    at = path.join(at, name);
    const stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!stat || !(i === names.length - 1 ? stat.isFile() && stat.size <= MAX_FILE_BYTES : stat.isDirectory())) return null;
  }
  return fs.readFileSync(at);
}

const readText = (root: string, relPath: string): string | null => {
  const data = readPlainFile(root, relPath);
  return data && (decodeText(data)?.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n") ?? null);
};

const defaultTemplate = (part: SpecPart): string => {
  if (part === "requirements") {
    return tr("# Yêu cầu\n\n## R1. Tên yêu cầu\n\nLà [người dùng], tôi muốn [việc cần làm] để [lợi ích].\n\nTiêu chí nghiệm thu:\n\n- Khi [tình huống], thì [kết quả].\n- Khi [nhập sai hoặc để trống], thì [thông báo].\n");
  }
  if (part === "design") {
    return tr("# Thiết kế\n\n## Các phần chính\n\n## Dữ liệu\n\n## Bảo mật\n\n## Cách kiểm tra\n");
  }
  return tr("# Việc cần làm\n\n- [ ] [Việc đầu tiên] (R1)\n- [ ] [Viết test cho R1] (R1)\n");
};

/** The user's own template, or the one of the app. */
export const readTemplate = (root: string, part: SpecPart): string =>
  readText(root, `${TEMPLATE_DIR}/${part}.md`) ?? defaultTemplate(part);

export const newSpecFiles = (root: string) =>
  SPEC_PARTS.map((part) => ({ path: `${SPEC_DIR}/${part}.md`, content: readTemplate(root, part) }));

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

/** Null when the project has no spec yet. The examples of a template are not tasks. */
export function readSpec(root: string): SpecState | null {
  const parts = SPEC_PARTS.filter((part) => readPlainFile(root, `${SPEC_DIR}/${part}.md`));
  if (parts.length === 0) return null;
  const text = readText(root, TASKS_PATH);
  return { parts, tasks: text === null || text === readTemplate(root, "tasks") ? [] : parseTasks(text) };
}

/** Names a task for the page. The line alone could be another task by the time of the click. */
export const taskKey = (task: SpecTask): string => `${task.line}|${task.text}`;

export function findTask(root: string, key: unknown): SpecTask {
  const tasks = readSpec(root)?.tasks ?? [];
  const same = tasks.filter((task) => key === taskKey(task));
  const text = String(key).replace(/^\d+\|/, "");
  const moved = tasks.filter((task) => task.text === text);
  const found = same[0] ?? (moved.length === 1 ? moved[0] : undefined);
  if (!found) throw new Error(tr("Danh sách việc vừa thay đổi. Hãy thử lại."));
  return found;
}

const tasksChange = (data: Buffer | null, content: string): FileChange => ({
  path: TASKS_PATH,
  kind: data ? "modified" : "added",
  content,
  baseHash: data && hashContent(data),
  binary: false,
});

/** The change that ticks a task off, or opens it again. */
export function markTask(root: string, key: unknown): FileChange {
  const { line, done } = findTask(root, key);
  const data = readPlainFile(root, TASKS_PATH)!;
  const lines = data.toString("utf8").split("\n");
  lines[line] = lines[line].replace(/\[[ xX]\]/, done ? "[ ]" : "[x]");
  return tasksChange(data, lines.join("\n"));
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
export function addTask(root: string, note: { readonly text: string; readonly expected?: string; readonly isBug: boolean }, place: CodePlace): FileChange {
  const data = readPlainFile(root, TASKS_PATH);
  if (!data && fs.existsSync(path.join(root, TASKS_PATH))) throw new Error(tr`Không mở được ${TASKS_PATH}.`);
  const existing = data?.toString("utf8") ?? "";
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
  const untouched = existing.replaceAll("\r\n", "\n") === readTemplate(root, "tasks");
  const before = !existing.trim() || untouched ? `${tr("# Việc cần làm")}${eol}${eol}` : existing.endsWith("\n") ? existing : existing + eol;
  return tasksChange(data, `${before}${entry.join(eol)}${eol}`);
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
export function specContext(root: string): string {
  const templates = SPEC_PARTS.map((part) => readForPrompt(root, part, TEMPLATE_DIR)).filter(Boolean);
  const current = SPEC_PARTS.filter((part) => readText(root, `${SPEC_DIR}/${part}.md`) !== readTemplate(root, part))
    .map((part) => readForPrompt(root, part))
    .filter(Boolean);
  return [
    templates.length ? `The user's own templates. Use their headings and order for the spec files:\n${templates.join("\n")}` : "",
    current.length ? `The spec so far. Keep what is still right, and the marks of finished tasks:\n${current.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What an AI gets to do one task of the spec and no other. */
export function buildTaskPrompt(root: string, task: SpecTask): string {
  const files = (["requirements", "design"] as const)
    .filter((part) => readText(root, `${SPEC_DIR}/${part}.md`) !== readTemplate(root, part))
    .map((part) => readForPrompt(root, part))
    .filter(Boolean);
  const others = (readSpec(root)?.tasks ?? []).filter((t) => t.line !== task.line).slice(0, 40);
  return [
    `Do this one task from the spec of the project:\n<task>\n${task.text}${task.details ? `\n${task.details}` : ""}\n</task>`,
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
