import { FLOW_FIELDS, type FlowAction, type FlowField, type FlowStep, type UiFlow, UI_FLOW_DIR, formatUiFlow, scanFilesForLeakedSecrets, toSlug } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { normalizeRelPath } from "../agents/workspace-copy.ts";

/** Reads and writes the tests in `.vibecode/ui-flows/`. What is in them is checked before anything runs. */

export const MAX_FLOWS = 50;
export const MAX_FLOW_STEPS = 30;
const MAX_FLOW_BYTES = 32 * 1024;
const MAX_TITLE_CHARS = 120;
const MAX_CHARS: Readonly<Record<FlowField, number>> = { role: 20, name: 200, value: 1_000, text: 300, path: 300, key: 20 };

/** What a person can use on a page or find in it. */
export const FLOW_ROLES: readonly string[] = ["button", "link", "textbox", "searchbox", "checkbox", "radio", "switch", "combobox", "spinbutton", "slider", "tab", "menuitem", "option", "heading"];
export const FLOW_KEYS: readonly string[] = ["Enter", "Tab", "Escape", "Space", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];
export const FLOW_ACTIONS = Object.keys(FLOW_FIELDS) as readonly FlowAction[];

export class FlowError extends Error {}

export interface FlowFile {
  /** The name of the file without `.yaml`. */
  readonly slug: string;
  readonly flow: UiFlow | null;
  /** Why the file cannot be used. */
  readonly error: string;
  /** Changes with the content of the file. */
  readonly hash: string;
}

const isSlug = (slug: string): boolean => /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug) && !/^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(slug);

/** True for everything in the folder of the tests, however the path is written. */
export const isFlowPath = (relPath: string): boolean => /(?:^|\/)\.vibecode\/ui-flows(?:\/|$)/i.test(normalizeRelPath(relPath));

/** An AI that repairs a page must not make its test easier, so a repair never comes with one. */
export const withoutFlowFiles = <T extends { readonly path: string }>(files: readonly T[]): T[] => files.filter((file) => !isFlowPath(file.path));

/** A page of the site itself. "//host" and "/\host" are other places for a browser. */
export function isSitePath(value: string): boolean {
  if (!/^\/(?![/\\])/.test(value)) return false;
  try {
    return new URL(value, "http://site.localhost").origin === "http://site.localhost";
  } catch {
    return false;
  }
}

const clean = (value: unknown, max: number, where: string): string => {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") throw new FlowError(where);
  const text = String(value).normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").trim();
  if (text.length > max) throw new FlowError(tr`${where} Dài quá ${max} ký tự.`);
  return text;
};

/** Takes what was read from a file, typed in the form or written by an AI. Throws a `FlowError` that says what is wrong. */
export function checkFlow(raw: unknown): UiFlow {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new FlowError(tr("Kịch bản không đúng dạng."));
  const given = raw as Record<string, unknown>;
  const extra = Object.keys(given).find((key) => !["title", "viewport", "startPath", "spec", "steps"].includes(key));
  if (extra) throw new FlowError(tr`Không có mục "${extra.slice(0, 40)}" trong kịch bản.`);
  const title = clean(given.title ?? "", MAX_TITLE_CHARS, tr("Tên kịch bản chưa dùng được."));
  if (!title) throw new FlowError(tr("Hãy đặt tên cho kịch bản."));
  const viewport = given.viewport ?? "desktop";
  if (viewport !== "desktop" && viewport !== "mobile") throw new FlowError(tr("Cỡ màn hình chỉ có desktop hoặc mobile."));
  const startPath = clean(given.startPath ?? "/", MAX_CHARS.path, tr("Trang bắt đầu chưa dùng được."));
  if (!isSitePath(startPath)) throw new FlowError(tr("Trang bắt đầu phải là một trang của dự án, ví dụ /lien-he.html."));
  const spec = given.spec === undefined ? "" : clean(given.spec, 80, tr("Mục spec chưa dùng được."));
  if (spec && !/^[a-z0-9-]+#[A-Za-z]{1,4}\d{1,3}(?:\.\d{1,3})?$/.test(spec)) throw new FlowError(tr("Mục spec phải có dạng ten-dac-ta#R1."));
  if (!Array.isArray(given.steps) || given.steps.length === 0) throw new FlowError(tr("Kịch bản chưa có bước nào."));
  if (given.steps.length > MAX_FLOW_STEPS) throw new FlowError(tr`Mỗi kịch bản có tối đa ${MAX_FLOW_STEPS} bước.`);
  const steps = given.steps.map((step: unknown, i) => checkStep(step, i + 1));
  if (!steps.some((step) => step.action.startsWith("expect"))) throw new FlowError(tr("Cần ít nhất một bước nói điều phải thấy, nếu không thì kịch bản luôn đạt."));
  return { title, viewport, startPath, ...(spec ? { spec } : {}), steps };
}

function checkStep(raw: unknown, number: number): FlowStep {
  const fail = (why: string): never => {
    throw new FlowError(tr`Bước ${number}: ${why}`);
  };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(tr("không đúng dạng."));
  const given = raw as Record<string, unknown>;
  const action = FLOW_ACTIONS.find((a) => a === given.action);
  if (!action) return fail(tr`không có việc "${String(given.action ?? "").slice(0, 40)}".`);
  const fields = FLOW_FIELDS[action];
  const extra = Object.keys(given).find((key) => key !== "action" && !fields.some((field) => field === key));
  if (extra) fail(tr`${action} không dùng mục "${extra.slice(0, 40)}".`);
  const step: Record<string, string> = { action };
  for (const field of fields) {
    const where = tr`Bước ${number}: mục ${field} chưa dùng được.`;
    const value = clean(given[field] ?? "", MAX_CHARS[field], where);
    // An empty value is a real one: it clears the field.
    if (!value && field !== "value") fail(tr`thiếu ${field}.`);
    step[field] = value;
  }
  if (step.role && !FLOW_ROLES.includes(step.role)) fail(tr`không có loại phần tử "${step.role}".`);
  if (step.key && !FLOW_KEYS.includes(step.key)) fail(tr`không có phím "${step.key}".`);
  if (step.path && !isSitePath(step.path)) fail(tr("chỉ mở được trang của dự án, ví dụ /lien-he.html."));
  return step as unknown as FlowStep;
}

/** One value: in quotes, or plain when it cannot mean anything else. */
function readValue(text: string, line: number): string {
  const bad = (): never => {
    throw new FlowError(tr`Dòng ${line}: không đọc được giá trị này. Hãy đặt nó trong dấu ngoặc kép.`);
  };
  if (text.startsWith('"')) {
    const end = /^"(?:[^"\\]|\\.)*"/.exec(text)?.[0];
    if (!end || !/^\s*(?:#.*)?$/.test(text.slice(end.length))) return bad();
    try {
      return JSON.parse(end) as string;
    } catch {
      return bad();
    }
  }
  if (text.startsWith("'")) {
    const end = /^'(?:[^']|'')*'/.exec(text)?.[0];
    if (!end || !/^\s*(?:#.*)?$/.test(text.slice(end.length))) return bad();
    return end.slice(1, -1).replaceAll("''", "'");
  }
  const plain = text.replace(/\s+#.*$/, "").trim();
  return /^[[\]{}&*!|>%@`,#?]|^-\s|:\s|:$/.test(plain) ? bad() : plain;
}

/** Only the part of YAML that these files use, line by line. Everything else is refused instead of guessed. */
export function parseFlow(text: string): UiFlow {
  const top: Record<string, unknown> = {};
  let steps: Record<string, unknown>[] | null = null;
  let indent = 0;
  const put = (into: Record<string, unknown>, key: string, value: string, line: number): void => {
    if (Object.hasOwn(into, key)) throw new FlowError(tr`Dòng ${line}: mục ${key} có hai lần.`);
    Object.defineProperty(into, key, { value: readValue(value, line), enumerable: true });
  };
  for (const [i, whole] of text.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = whole.trimEnd();
    if (!line.trim() || /^\s*#/.test(line) || (i === 0 && line === "---")) continue;
    const [, space, dash, key, value] = /^( *)(- +)?([A-Za-z]{1,40}):(?: +(.*))?$/.exec(line) ?? [];
    if (key === undefined) throw new FlowError(tr`Dòng ${i + 1}: không đúng dạng "mục: giá trị".`);
    if (dash) {
      if (!steps) throw new FlowError(tr`Dòng ${i + 1}: bước phải nằm dưới "steps:".`);
      if (steps.length > MAX_FLOW_STEPS) break;
      indent = space.length + dash.length;
      steps.push({});
      put(steps.at(-1)!, key, value ?? "", i + 1);
    } else if (space.length === 0) {
      if (key === "steps" && !value?.trim()) {
        if (steps) throw new FlowError(tr`Dòng ${i + 1}: mục ${key} có hai lần.`);
        steps = [];
      } else if (steps) throw new FlowError(tr`Dòng ${i + 1}: mục ${key} phải nằm trên "steps:".`);
      else put(top, key, value ?? "", i + 1);
    } else if (steps?.length && space.length === indent) put(steps.at(-1)!, key, value ?? "", i + 1);
    else throw new FlowError(tr`Dòng ${i + 1}: thụt đầu dòng chưa đúng.`);
  }
  return checkFlow({ ...top, steps: steps ?? [] });
}

/** A key does not belong in a file that goes into git and into a report. */
const holdsKey = (flow: UiFlow): boolean => scanFilesForLeakedSecrets([{ path: "flow.txt", content: formatUiFlow(flow) }]).length > 0;
const KEY_IN_FLOW = (): string => tr("Kịch bản có vẻ chứa khóa bí mật. Hãy thay bằng giá trị thử.");

/** The folder on disk, or null when it is not there. A link can lead out of the project, so it is refused. */
function flowFolder(root: string, make = false): string | null {
  let at = root;
  for (const name of UI_FLOW_DIR.split("/")) {
    at = path.join(at, name);
    let stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!stat && make) {
      fs.mkdirSync(at);
      stat = fs.lstatSync(at);
    }
    if (!stat) return null;
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new FlowError(tr`${UI_FLOW_DIR} là liên kết hoặc không phải thư mục nên app không dùng.`);
  }
  return at;
}

/** All tests of the project. One that cannot be used is there too, with the reason. */
export function readFlows(root: string): FlowFile[] {
  let folder: string | null;
  let names: string[];
  try {
    folder = flowFolder(root);
    names = folder ? fs.readdirSync(folder) : [];
  } catch {
    return [];
  }
  return names
    .flatMap((name) => (name.endsWith(".yaml") && isSlug(name.slice(0, -5)) ? [name.slice(0, -5)] : []))
    .sort()
    .slice(0, MAX_FLOWS)
    .map((slug): FlowFile => {
      const broken = (error: string, hash = ""): FlowFile => ({ slug, flow: null, error, hash });
      const file = path.join(folder!, `${slug}.yaml`);
      let hash = "";
      try {
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile()) return broken(tr("Đây là liên kết nên app không mở."));
        if (stat.size > MAX_FLOW_BYTES) return broken(tr("Tệp quá lớn."));
        const text = fs.readFileSync(file, "utf8");
        hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
        const flow = parseFlow(text);
        return holdsKey(flow) ? broken(KEY_IN_FLOW(), hash) : { slug, flow, error: "", hash };
      } catch (err) {
        return broken(err instanceof FlowError ? err.message : tr("Không đọc được tệp."), hash);
      }
    });
}

/** Writes a test and gives the name of its file. Without `slug` it is a new one. */
export function saveFlow(root: string, flow: UiFlow, slug?: string): string {
  if (holdsKey(flow)) throw new FlowError(KEY_IN_FLOW());
  const folder = flowFolder(root, true)!;
  const taken = new Set(fs.readdirSync(folder).map((name) => name.toLowerCase()));
  let name = slug ?? "";
  if (!slug) {
    if ([...taken].filter((file) => file.endsWith(".yaml")).length >= MAX_FLOWS) throw new FlowError(tr`Mỗi dự án có tối đa ${MAX_FLOWS} kịch bản.`);
    const base = toSlug(flow.title, 50);
    const first = isSlug(base) ? base : `kich-ban${base ? `-${base}` : ""}`;
    name = first;
    for (let i = 2; taken.has(`${name}.yaml`); i++) name = `${first}-${i}`;
  }
  if (!isSlug(name)) throw new FlowError(tr("Tên tệp kịch bản không đúng."));
  const file = path.join(folder, `${name}.yaml`);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (stat.isSymbolicLink() || !stat.isFile())) throw new FlowError(tr("Đây là liên kết nên app không mở."));
  const temp = path.join(folder, `${name}.${process.pid}.tmp`);
  fs.writeFileSync(temp, formatUiFlow(flow), { flag: "wx" });
  try {
    fs.renameSync(temp, file);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
  return name;
}

/** Where the file of a test is, for the trash. Null when it is not a file of this folder. */
export function flowFilePath(root: string, slug: string): string | null {
  const folder = isSlug(slug) ? flowFolder(root) : null;
  const file = folder && path.join(folder, `${slug}.yaml`);
  return file && fs.lstatSync(file, { throwIfNoEntry: false }) ? file : null;
}

export const upperFirst = (text: string): string => text.slice(0, 1).toUpperCase() + text.slice(1);

/** One step in the words of the user. */
export function describeStep(step: FlowStep): string {
  const { name = "", value = "", text = "" } = step;
  const thing = `${describeRole(step.role ?? "")} "${name}"`;
  switch (step.action) {
    case "goto":
      return tr`Mở trang ${step.path ?? "/"}`;
    case "click":
      return tr`Bấm ${thing}`;
    case "fill":
      return value ? tr`Điền "${value}" vào ${thing}` : tr`Xóa trống ${thing}`;
    case "select":
      return tr`Chọn "${value}" trong ${thing}`;
    case "check":
      return tr`Đánh dấu ${thing}`;
    case "press":
      return tr`Nhấn phím ${step.key ?? ""}`;
    case "expectText":
      return tr`Phải thấy chữ "${text}"`;
    case "expectNoText":
      return tr`Không được thấy chữ "${text}"`;
    case "expectValue":
      return upperFirst(tr`${thing} phải có giá trị "${value}"`);
  }
}

export function describeRole(role: string): string {
  switch (role) {
    case "button":
      return tr("nút");
    case "link":
      return tr("liên kết");
    case "textbox":
    case "searchbox":
    case "spinbutton":
      return tr("ô");
    case "checkbox":
    case "radio":
    case "switch":
      return tr("ô chọn");
    case "combobox":
      return tr("danh sách chọn");
    case "slider":
      return tr("thanh kéo");
    case "tab":
      return tr("thẻ");
    case "menuitem":
    case "option":
      return tr("mục");
    case "heading":
      return tr("tiêu đề");
    default:
      return role;
  }
}
