import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { scanFilesForLeakedSecrets, tr } from "@vibecode/deployers";

export type EvalAssertionType =
  | "contains"
  | "not-contains"
  | "icontains"
  | "not-icontains"
  | "equals"
  | "regex"
  | "is-json"
  | "json-schema"
  | "min-length"
  | "max-length"
  | "latency"
  | "cost"
  | "llm-rubric";

export interface EvalAssertion {
  readonly type: EvalAssertionType;
  readonly value?: unknown;
  readonly threshold?: number;
}

export interface EvalTestCase {
  readonly id: string;
  readonly description?: string;
  readonly vars: Record<string, string>;
  readonly assert: readonly EvalAssertion[];
}

export interface EvalSuite {
  readonly name: string;
  readonly filePath: string;
  readonly description?: string;
  readonly prompts: readonly string[];
  readonly tests: readonly EvalTestCase[];
}

export interface EvalAssertionResult {
  readonly type: EvalAssertionType;
  readonly pass: boolean;
  readonly score: number;
  readonly reason: string;
}

export interface EvalCaseResult {
  readonly id: string;
  readonly description?: string;
  readonly prompt: string;
  readonly output: string;
  readonly pass: boolean;
  readonly latencyMs: number;
  readonly costUsd: number | null;
  readonly assertions: readonly EvalAssertionResult[];
  readonly regressed?: boolean;
}

export interface EvalRunReport {
  readonly suiteName: string;
  readonly filePath: string;
  readonly ranAt: number;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly passRate: number;
  readonly regressions: readonly string[];
  readonly p95LatencyMs: number;
  readonly totalCostUsd: number;
  readonly avgCostUsd: number;
  readonly warnings: readonly string[];
  readonly results: readonly EvalCaseResult[];
}

export type EvalJudgeFn = (
  rubric: string,
  output: string,
) => Promise<{ readonly pass: boolean; readonly score: number; readonly reason: string }>;

export interface EvalTargetOutput {
  readonly output: string;
  readonly latencyMs?: number;
  readonly costUsd?: number | null;
}

export type EvalTargetFn = (
  prompt: string,
  vars: Readonly<Record<string, string>>,
  signal: AbortSignal,
) => Promise<EvalTargetOutput>;

export interface EvalMemento {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

export const EVAL_HISTORY_STORAGE_KEY = "vibecode.evalHistory.v1";

const VALID_ASSERTION_TYPES = new Set<EvalAssertionType>([
  "contains",
  "not-contains",
  "icontains",
  "not-icontains",
  "equals",
  "regex",
  "is-json",
  "json-schema",
  "min-length",
  "max-length",
  "latency",
  "cost",
  "llm-rubric",
]);

function stripYamlComments(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitYamlFlowItems(inner: string): string[] {
  const items: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let braceDepth = 0;
  let bracketDepth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && inner[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === "," && braceDepth === 0 && bracketDepth === 0) {
        const piece = inner.slice(start, i).trim();
        if (piece) items.push(piece);
        start = i + 1;
      }
    }
  }
  const tail = inner.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

function parseYamlFlowMapping(inner: string): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const part of splitYamlFlowItems(inner)) {
    const colonIdx = findKeyColon(part);
    if (colonIdx === -1) continue;
    const key = unquoteKey(part.slice(0, colonIdx));
    const valRaw = part.slice(colonIdx + 1).trim();
    obj[key] = parseYamlScalar(valRaw);
  }
  return obj;
}

function parseYamlFlowSequence(inner: string): unknown[] {
  return splitYamlFlowItems(inner).map((part) => parseYamlScalar(part));
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (!s || s === "null" || s === "~") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1);
    return s.startsWith('"') ? inner.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner;
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return parseYamlFlowMapping(s.slice(1, -1));
    }
  }
  if (s.startsWith("[") && s.endsWith("]")) {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return parseYamlFlowSequence(s.slice(1, -1));
    }
  }
  return s;
}

interface YamlLine {
  readonly indent: number;
  readonly text: string;
}

/** Safe zero-dependency Promptfoo YAML subset parser (never uses eval/new Function). */
function parseSimpleYaml(raw: string): unknown {
  const lines: YamlLine[] = [];
  for (const rawLine of raw.replaceAll("\r\n", "\n").split("\n")) {
    const cleaned = stripYamlComments(rawLine).replace(/\s+$/, "");
    if (!cleaned.trim()) continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: cleaned.trim() });
  }
  let pos = 0;

  const parseBlock = (minIndent: number): unknown => {
    if (pos >= lines.length) return {};
    if (lines[pos].text.startsWith("- ") || lines[pos].text === "-") {
      return parseArray(lines[pos].indent);
    }
    return parseObject(minIndent);
  };

  const parseArray = (arrIndent: number): unknown[] => {
    const out: unknown[] = [];
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < arrIndent || !(line.text.startsWith("- ") || line.text === "-")) break;
      const rest = line.text === "-" ? "" : line.text.slice(2).trim();
      pos++;
      if (!rest) {
        if (pos < lines.length && lines[pos].indent > arrIndent) {
          out.push(parseBlock(lines[pos].indent));
        } else {
          out.push(null);
        }
        continue;
      }
      if ((rest.startsWith("{") && rest.endsWith("}")) || (rest.startsWith("[") && rest.endsWith("]"))) {
        out.push(parseYamlScalar(rest));
        continue;
      }
      const colonIdx = findKeyColon(rest);
      if (colonIdx !== -1) {
        const key = unquoteKey(rest.slice(0, colonIdx));
        const valRaw = rest.slice(colonIdx + 1).trim();
        const obj: Record<string, unknown> = {};
        if (valRaw) {
          obj[key] = parseYamlScalar(valRaw);
        } else if (pos < lines.length && lines[pos].indent > arrIndent) {
          obj[key] = parseBlock(lines[pos].indent);
        } else {
          obj[key] = null;
        }
        if (pos < lines.length && lines[pos].indent > arrIndent) {
          const extra = parseObject(arrIndent + 1);
          Object.assign(obj, extra);
        }
        out.push(obj);
      } else {
        out.push(parseYamlScalar(rest));
      }
    }
    return out;
  };

  const parseObject = (objIndent: number): Record<string, unknown> => {
    const obj: Record<string, unknown> = {};
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < objIndent || line.text.startsWith("- ") || line.text === "-") break;
      const colonIdx = findKeyColon(line.text);
      if (colonIdx === -1) {
        pos++;
        continue;
      }
      const key = unquoteKey(line.text.slice(0, colonIdx));
      const valRaw = line.text.slice(colonIdx + 1).trim();
      pos++;
      if (valRaw) {
        obj[key] = parseYamlScalar(valRaw);
      } else if (pos < lines.length && lines[pos].indent > line.indent) {
        obj[key] = parseBlock(lines[pos].indent);
      } else {
        obj[key] = {};
      }
    }
    return obj;
  };

  return parseBlock(lines[0]?.indent ?? 0);
}

function findKeyColon(text: string): number {
  let inSingle = false;
  let inDouble = false;
  let braceDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (
        ch === ":" &&
        braceDepth === 0 &&
        bracketDepth === 0 &&
        (i === text.length - 1 || /\s/.test(text[i + 1]))
      ) {
        return i;
      }
    }
  }
  return -1;
}

function unquoteKey(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function normalizeAssertion(raw: unknown, baseName: string, caseId: string): EvalAssertion {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    const label = typeof raw === "string" ? raw : JSON.stringify(raw);
    throw new Error(tr`Ca kiểm thử "${caseId}" trong ${baseName} có assertion không hợp lệ: "${label}".`);
  }
  const rec = raw as Record<string, unknown>;
  const type = typeof rec.type === "string" ? rec.type.trim() : "";
  if (!VALID_ASSERTION_TYPES.has(type as EvalAssertionType)) {
    throw new Error(tr`Ca kiểm thử "${caseId}" trong ${baseName} có assertion không hợp lệ: "${type || "<empty>"}".`);
  }
  return {
    type: type as EvalAssertionType,
    ...(rec.value !== undefined ? { value: rec.value } : {}),
    ...(typeof rec.threshold === "number" && Number.isFinite(rec.threshold) ? { threshold: rec.threshold } : {}),
  };
}

export function parseEvalSuiteContent(raw: string, filePath: string): EvalSuite {
  const isYaml = /\.(ya?ml)$/i.test(filePath);
  const baseName = path.basename(filePath);
  let parsed: unknown;
  try {
    parsed = isYaml ? parseSimpleYaml(raw) : JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new Error(tr`Không đọc được tệp Eval ${baseName}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(tr`Tệp Eval ${baseName} phải là một object hợp lệ.`);
  }
  const rec = parsed as Record<string, unknown>;
  const name =
    typeof rec.name === "string" && rec.name.trim()
      ? rec.name.trim()
      : typeof rec.description === "string" && rec.description.trim()
        ? rec.description.trim()
        : baseName;

  const promptsRaw = Array.isArray(rec.prompts)
    ? rec.prompts
    : typeof rec.prompts === "string"
      ? [rec.prompts]
      : typeof rec.prompt === "string"
        ? [rec.prompt]
        : [];
  const prompts = promptsRaw.filter((p): p is string => typeof p === "string" && p.trim().length > 0);

  const rawTests = Array.isArray(rec.tests) ? rec.tests : [];
  const tests: EvalTestCase[] = [];
  rawTests.forEach((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(tr`Tệp Eval ${baseName} phải là một object hợp lệ.`);
    }
    const t = item as Record<string, unknown>;
    const caseId = typeof t.id === "string" && t.id.trim() ? t.id.trim() : `case-${idx + 1}`;
    const vars: Record<string, string> = {};
    if (t.vars && typeof t.vars === "object" && !Array.isArray(t.vars)) {
      for (const [k, v] of Object.entries(t.vars as Record<string, unknown>)) {
        vars[k] = typeof v === "string" ? v : JSON.stringify(v);
      }
    }
    if (typeof t.input === "string" && vars.input === undefined) {
      vars.input = t.input;
    }
    const assertions: EvalAssertion[] = [];
    if (t.assert !== undefined) {
      if (!Array.isArray(t.assert)) {
        const badLabel = "assert";
        throw new Error(tr`Ca kiểm thử "${caseId}" trong ${baseName} có assertion không hợp lệ: "${badLabel}".`);
      }
      for (const a of t.assert) {
        assertions.push(normalizeAssertion(a, baseName, caseId));
      }
    }
    if (typeof t.expected === "string" && assertions.length === 0) {
      assertions.push({ type: "contains", value: t.expected });
    }
    tests.push({
      id: caseId,
      ...(typeof t.description === "string" ? { description: t.description } : {}),
      vars,
      assert: assertions,
    });
  });

  if (tests.length === 0) {
    throw new Error(tr`Tệp Eval ${baseName} chưa có ca kiểm thử nào (tests rỗng).`);
  }

  return {
    name,
    filePath: filePath.replaceAll("\\", "/"),
    ...(typeof rec.description === "string" ? { description: rec.description } : {}),
    prompts: prompts.length > 0 ? prompts : ["{{input}}"],
    tests,
  };
}

export function discoverEvalSuites(root: string): string[] {
  const found: string[] = [];
  const checkFile = (fullPath: string, rel: string): void => {
    try {
      const stat = fs.lstatSync(fullPath);
      if (stat.isFile() && !stat.isSymbolicLink()) {
        found.push(rel.replaceAll("\\", "/"));
      }
    } catch {
      // Ignore inaccessible entries.
    }
  };

  for (const name of ["promptfooconfig.yaml", "promptfooconfig.yml", "promptfooconfig.json"]) {
    checkFile(path.join(root, name), name);
  }

  const vibecodeDir = path.join(root, ".vibecode");
  const evalDir = path.join(vibecodeDir, "evals");
  try {
    const parentStat = fs.lstatSync(vibecodeDir);
    if (parentStat.isDirectory() && !parentStat.isSymbolicLink()) {
      const dirStat = fs.lstatSync(evalDir);
      if (dirStat.isDirectory() && !dirStat.isSymbolicLink()) {
        for (const entry of fs.readdirSync(evalDir)) {
          if (/\.eval\.(json|ya?ml)$/i.test(entry)) {
            checkFile(path.join(evalDir, entry), `.vibecode/evals/${entry}`);
          }
        }
      }
    }
  } catch {
    // No .vibecode/evals directory.
  }

  return found.sort();
}

const PLACEHOLDER_EMAIL_RE = /@(?:example\.com|example\.org|example\.net|test\.local)\b/i;

export function scanEvalSuiteHygiene(relPath: string, rawContent: string): string[] {
  const warnings = [...scanFilesForLeakedSecrets([{ path: relPath, content: rawContent }])];
  const emails = rawContent.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g) ?? [];
  if (emails.some((e) => !PLACEHOLDER_EMAIL_RE.test(e))) {
    warnings.push(tr`${relPath}: có địa chỉ email thật (nên ẩn danh hóa trước khi commit)`);
  }
  const phones = rawContent.match(/\b(?:\+?84|0)(?:[.\s-]?\d){8,10}\b/g) ?? [];
  if (phones.length > 0) {
    warnings.push(tr`${relPath}: có số điện thoại (nên ẩn danh hóa trước khi commit)`);
  }
  return warnings;
}

const JSON_SCHEMA_META_KEYS = new Set(["$schema", "$id", "title", "description", "examples", "default"]);
const JSON_SCHEMA_VALID_KEYS = new Set([
  "type",
  "enum",
  "const",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "items",
  "properties",
  "required",
  "additionalProperties",
]);

function deepJsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepJsonEqual(v, b[i]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.hasOwn(b, k) && deepJsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

function findUnsupportedSchemaKeyword(schema: unknown): string | null {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return "Invalid JSON schema object";
  const rec = schema as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (!JSON_SCHEMA_META_KEYS.has(key) && !JSON_SCHEMA_VALID_KEYS.has(key)) {
      return `Unsupported JSON schema keyword: ${key}`;
    }
  }
  if (rec.properties !== undefined) {
    if (!rec.properties || typeof rec.properties !== "object" || Array.isArray(rec.properties)) {
      return "Invalid JSON schema properties";
    }
    for (const sub of Object.values(rec.properties as Record<string, unknown>)) {
      const err = findUnsupportedSchemaKeyword(sub);
      if (err) return err;
    }
  }
  if (rec.items !== undefined) {
    if (Array.isArray(rec.items)) {
      for (const sub of rec.items) {
        const err = findUnsupportedSchemaKeyword(sub);
        if (err) return err;
      }
    } else {
      const err = findUnsupportedSchemaKeyword(rec.items);
      if (err) return err;
    }
  }
  if (rec.additionalProperties !== undefined && typeof rec.additionalProperties !== "boolean") {
    const err = findUnsupportedSchemaKeyword(rec.additionalProperties);
    if (err) return err;
  }
  return null;
}

function matchesJsonType(data: unknown, expected: string): boolean {
  const actual = Array.isArray(data) ? "array" : data === null ? "null" : typeof data;
  if (expected === "integer") return typeof data === "number" && Number.isInteger(data);
  if (expected === "number") return typeof data === "number" && Number.isFinite(data);
  return actual === expected;
}

function validateJsonSchema(data: unknown, schema: unknown, pathLabel = "$"): string | null {
  const kwErr = findUnsupportedSchemaKeyword(schema);
  if (kwErr) return kwErr;
  const rec = schema as Record<string, unknown>;

  if (typeof rec.type === "string") {
    if (!matchesJsonType(data, rec.type)) {
      const actual = Array.isArray(data) ? "array" : data === null ? "null" : typeof data;
      return `${pathLabel} expected ${rec.type}, got ${actual}`;
    }
  } else if (Array.isArray(rec.type)) {
    const allowed = rec.type.filter((t): t is string => typeof t === "string");
    if (allowed.length === 0 || !allowed.some((t) => matchesJsonType(data, t))) {
      return `${pathLabel} expected one of [${allowed.join(", ")}]`;
    }
  }
  if ("const" in rec && !deepJsonEqual(data, rec.const)) {
    return `${pathLabel} does not match const`;
  }
  if (Array.isArray(rec.enum) && !rec.enum.some((v) => deepJsonEqual(data, v))) {
    return `${pathLabel} not in enum`;
  }
  if (typeof data === "string") {
    if (typeof rec.minLength === "number" && data.length < rec.minLength) return `${pathLabel} too short`;
    if (typeof rec.maxLength === "number" && data.length > rec.maxLength) return `${pathLabel} too long`;
  }
  if (typeof data === "number") {
    if (typeof rec.minimum === "number" && data < rec.minimum) return `${pathLabel} < minimum`;
    if (typeof rec.maximum === "number" && data > rec.maximum) return `${pathLabel} > maximum`;
  }
  if (Array.isArray(data)) {
    if (typeof rec.minItems === "number" && data.length < rec.minItems) return `${pathLabel} has fewer than ${rec.minItems} items`;
    if (typeof rec.maxItems === "number" && data.length > rec.maxItems) return `${pathLabel} has more than ${rec.maxItems} items`;
    if (Array.isArray(rec.items)) {
      for (let i = 0; i < Math.min(data.length, rec.items.length); i++) {
        const err = validateJsonSchema(data[i], rec.items[i], `${pathLabel}[${i}]`);
        if (err) return err;
      }
    } else if (rec.items && typeof rec.items === "object") {
      for (let i = 0; i < data.length; i++) {
        const err = validateJsonSchema(data[i], rec.items, `${pathLabel}[${i}]`);
        if (err) return err;
      }
    }
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(rec.required)) {
      for (const reqKey of rec.required) {
        if (typeof reqKey === "string" && !Object.hasOwn(obj, reqKey)) return `${pathLabel}.${reqKey} is required`;
      }
    }
    const props = rec.properties && typeof rec.properties === "object" && !Array.isArray(rec.properties)
      ? (rec.properties as Record<string, unknown>)
      : {};
    for (const [k, propSchema] of Object.entries(props)) {
      if (Object.hasOwn(obj, k)) {
        const err = validateJsonSchema(obj[k], propSchema, `${pathLabel}.${k}`);
        if (err) return err;
      }
    }
    if (rec.additionalProperties === false) {
      for (const k of Object.keys(obj)) {
        if (!Object.hasOwn(props, k)) {
          return `${pathLabel}.${k} is not allowed (additionalProperties: false)`;
        }
      }
    } else if (rec.additionalProperties && typeof rec.additionalProperties === "object") {
      for (const k of Object.keys(obj)) {
        if (!Object.hasOwn(props, k)) {
          const err = validateJsonSchema(obj[k], rec.additionalProperties, `${pathLabel}.${k}`);
          if (err) return err;
        }
      }
    }
  }
  return null;
}

const REGEX_WORKER_TIMEOUT_MS = 250;
const REGEX_WORKER_SCRIPT = `
const { parentPort, workerData } = require("node:worker_threads");
try {
  const re = new RegExp(workerData.pattern, workerData.flags);
  parentPort.postMessage({ matched: re.test(workerData.input) });
} catch (err) {
  parentPort.postMessage({ error: err && err.message ? err.message : String(err) });
}
`;

function runBoundedRegex(
  pattern: string,
  flags: string,
  input: string,
  timeoutMs = REGEX_WORKER_TIMEOUT_MS,
): Promise<{ readonly matched?: boolean; readonly timedOut?: boolean; readonly error?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const worker = new Worker(REGEX_WORKER_SCRIPT, {
      eval: true,
      workerData: { pattern, flags, input },
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      resolve({ timedOut: true });
    }, timeoutMs);
    worker.once("message", (msg: { matched?: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(msg);
    });
    worker.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve({ error: err.message });
    });
    worker.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code === 0 ? { matched: false } : { error: `Worker exited with code ${code}` });
    });
  });
}

export async function evaluateAssertion(
  assertion: EvalAssertion,
  ctx: {
    readonly output: string;
    readonly latencyMs: number;
    readonly costUsd?: number | null;
    readonly judgeFn?: EvalJudgeFn;
  },
): Promise<EvalAssertionResult> {
  const strVal = assertion.value === undefined || assertion.value === null ? "" : String(assertion.value);

  switch (assertion.type) {
    case "contains": {
      const pass = ctx.output.includes(strVal);
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Contains expected text" : `Missing "${strVal}"` };
    }
    case "not-contains": {
      const pass = !ctx.output.includes(strVal);
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Absent as expected" : `Unexpected "${strVal}"` };
    }
    case "icontains": {
      const pass = ctx.output.toLowerCase().includes(strVal.toLowerCase());
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Contains expected text (ci)" : `Missing "${strVal}"` };
    }
    case "not-icontains": {
      const pass = !ctx.output.toLowerCase().includes(strVal.toLowerCase());
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Absent as expected (ci)" : `Unexpected "${strVal}"` };
    }
    case "equals": {
      const pass = ctx.output.trim() === strVal.trim();
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Exact match" : "Output differs from expected" };
    }
    case "regex": {
      if (strVal.length > 500) {
        return { type: assertion.type, pass: false, score: 0, reason: "Regex pattern exceeds 500 chars" };
      }
      try {
        new RegExp(strVal, "i");
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Invalid regex pattern" };
      }
      const res = await runBoundedRegex(strVal, "i", ctx.output);
      if (res.timedOut) {
        return { type: assertion.type, pass: false, score: 0, reason: "Regex timed out" };
      }
      if (res.error) {
        return { type: assertion.type, pass: false, score: 0, reason: "Invalid regex pattern" };
      }
      const pass = Boolean(res.matched);
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Regex matched" : `Did not match /${strVal}/` };
    }
    case "is-json": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(ctx.output);
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Output is not valid JSON" };
      }
      if (assertion.value !== undefined && assertion.value !== null && assertion.value !== "") {
        let schema: unknown = assertion.value;
        if (typeof assertion.value === "string") {
          try {
            schema = JSON.parse(assertion.value);
          } catch {
            return { type: assertion.type, pass: false, score: 0, reason: "Invalid JSON schema definition" };
          }
        }
        const err = validateJsonSchema(parsed, schema);
        return {
          type: assertion.type,
          pass: err === null,
          score: err === null ? 1 : 0,
          reason: err === null ? "Matches JSON schema" : err,
        };
      }
      return { type: assertion.type, pass: true, score: 1, reason: "Valid JSON" };
    }
    case "json-schema": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(ctx.output);
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Output is not valid JSON" };
      }
      let schema: unknown = assertion.value;
      if (typeof assertion.value === "string") {
        try {
          schema = JSON.parse(assertion.value);
        } catch {
          return { type: assertion.type, pass: false, score: 0, reason: "Invalid JSON schema definition" };
        }
      }
      const err = validateJsonSchema(parsed, schema);
      return {
        type: assertion.type,
        pass: err === null,
        score: err === null ? 1 : 0,
        reason: err === null ? "Matches JSON schema" : err,
      };
    }
    case "min-length": {
      const min = Number(assertion.threshold ?? assertion.value ?? 0);
      const pass = ctx.output.length >= min;
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: `Length ${ctx.output.length} >= ${min}` };
    }
    case "max-length": {
      const max = Number(assertion.threshold ?? assertion.value ?? Infinity);
      const pass = ctx.output.length <= max;
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: `Length ${ctx.output.length} <= ${max}` };
    }
    case "latency": {
      const maxMs = Number(assertion.threshold ?? assertion.value ?? Infinity);
      const pass = ctx.latencyMs <= maxMs;
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: `${ctx.latencyMs}ms <= ${maxMs}ms` };
    }
    case "cost": {
      if (ctx.costUsd === undefined || ctx.costUsd === null || !Number.isFinite(ctx.costUsd)) {
        return { type: assertion.type, pass: false, score: 0, reason: "Cost unavailable for this provider" };
      }
      const maxCost = Number(assertion.threshold ?? assertion.value ?? Infinity);
      const pass = ctx.costUsd <= maxCost;
      return { type: assertion.type, pass, score: pass ? 1 : 0, reason: `$${ctx.costUsd.toFixed(4)} <= $${maxCost}` };
    }
    case "llm-rubric": {
      if (!ctx.judgeFn) {
        return { type: assertion.type, pass: false, score: 0, reason: tr("Chưa cấu hình AI chấm điểm (LLM Judge).") };
      }
      const res = await ctx.judgeFn(strVal, ctx.output);
      return { type: assertion.type, pass: res.pass, score: res.score, reason: res.reason };
    }
  }
}

export function renderEvalPrompt(template: string, vars: Readonly<Record<string, string>>): string {
  return template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_m, key: string) => vars[key] ?? "");
}

export function computeP95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return sorted[idx];
}

export async function runEvalSuite(
  suite: EvalSuite,
  opts: {
    readonly runTarget: EvalTargetFn;
    readonly judgeFn?: EvalJudgeFn;
    readonly previousReport?: EvalRunReport;
    readonly warnings?: readonly string[];
    readonly signal?: AbortSignal;
  },
): Promise<EvalRunReport> {
  if (suite.tests.length === 0) {
    throw new Error(tr`Tệp Eval ${path.basename(suite.filePath)} chưa có ca kiểm thử nào (tests rỗng).`);
  }
  const signal = opts.signal ?? new AbortController().signal;
  const prevById = new Map((opts.previousReport?.results ?? []).map((r) => [r.id, r.pass]));
  const prompts = suite.prompts.length > 0 ? suite.prompts : ["{{input}}"];
  const results: EvalCaseResult[] = [];
  const regressions: string[] = [];

  for (let pIdx = 0; pIdx < prompts.length; pIdx++) {
    const promptTemplate = prompts[pIdx];
    for (const tc of suite.tests) {
      signal.throwIfAborted();
      const caseId = prompts.length > 1 ? `${tc.id}#p${pIdx + 1}` : tc.id;
      const prompt = renderEvalPrompt(promptTemplate, tc.vars);
      const started = Date.now();
      const targetRes = await opts.runTarget(prompt, tc.vars, signal);
      const latencyMs = targetRes.latencyMs ?? Math.max(1, Date.now() - started);
      const costUsd =
        typeof targetRes.costUsd === "number" && Number.isFinite(targetRes.costUsd) ? targetRes.costUsd : null;

      const assertions: EvalAssertionResult[] = [];
      for (const a of tc.assert) {
        assertions.push(
          await evaluateAssertion(a, { output: targetRes.output, latencyMs, costUsd, judgeFn: opts.judgeFn }),
        );
      }
      const pass = assertions.every((a) => a.pass);
      const regressed = prevById.get(caseId) === true && !pass;
      if (regressed) regressions.push(caseId);

      results.push({
        id: caseId,
        ...(tc.description ? { description: tc.description } : {}),
        prompt,
        output: targetRes.output,
        pass,
        latencyMs,
        costUsd,
        assertions,
        ...(regressed ? { regressed: true } : {}),
      });
    }
  }

  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  const totalCostUsd = results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);
  return {
    suiteName: suite.name,
    filePath: suite.filePath,
    ranAt: Date.now(),
    total,
    passed,
    failed: total - passed,
    passRate: total > 0 ? Math.round((passed / total) * 100) : 0,
    regressions,
    p95LatencyMs: computeP95(results.map((r) => r.latencyMs)),
    totalCostUsd,
    avgCostUsd: total > 0 ? totalCostUsd / total : 0,
    warnings: opts.warnings ?? [],
    results,
  };
}

export function exportToPromptfooYaml(suite: EvalSuite): string {
  const lines: string[] = [];
  if (suite.description || suite.name) {
    lines.push(`description: ${JSON.stringify(suite.description ?? suite.name)}`);
  }
  lines.push("prompts:");
  for (const p of suite.prompts) lines.push(`  - ${JSON.stringify(p)}`);
  lines.push("tests:");
  for (const tc of suite.tests) {
    lines.push(`  - id: ${JSON.stringify(tc.id)}`);
    if (tc.description) {
      lines.push(`    description: ${JSON.stringify(tc.description)}`);
    }
    if (Object.keys(tc.vars).length === 0) {
      lines.push("    vars: {}");
    } else {
      lines.push("    vars:");
      for (const [k, v] of Object.entries(tc.vars)) {
        lines.push(`      ${k}: ${JSON.stringify(v)}`);
      }
    }
    if (tc.assert.length === 0) {
      lines.push("    assert: []");
    } else {
      lines.push("    assert:");
      for (const a of tc.assert) {
        lines.push(`      - type: ${JSON.stringify(a.type)}`);
        if (a.value !== undefined) {
          lines.push(`        value: ${JSON.stringify(a.value)}`);
        }
        if (a.threshold !== undefined) {
          lines.push(`        threshold: ${a.threshold}`);
        }
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

export function createSampleEvalSuiteJson(lang: "vi" | "en"): string {
  const sample =
    lang === "en"
      ? {
          name: "Customer Support Assistant Eval",
          description: "Golden dataset checking policy accuracy and response brevity",
          prompts: ["Answer concisely in JSON with keys {answer, escalate}: {{input}}"],
          tests: [
            {
              id: "refund-window",
              description: "States 7-day refund window",
              vars: { input: "What is your refund policy?" },
              assert: [
                { type: "is-json" },
                { type: "icontains", value: "7" },
                { type: "max-length", threshold: 500 },
              ],
            },
          ],
        }
      : {
          name: "Bộ kiểm thử Trợ lý CSKH",
          description: "Golden dataset kiểm tra độ chính xác chính sách và cấu trúc JSON",
          prompts: ["Trả lời ngắn gọn dạng JSON với khóa {answer, escalate}: {{input}}"],
          tests: [
            {
              id: "chinh-sach-doi-tra",
              description: "Nêu đúng hạn đổi trả 7 ngày",
              vars: { input: "Chính sách đổi trả bên mình thế nào?" },
              assert: [
                { type: "is-json" },
                { type: "icontains", value: "7" },
                { type: "max-length", threshold: 500 },
              ],
            },
          ],
        };
  return `${JSON.stringify(sample, null, 2)}\n`;
}

export function parseLlmJudgeResponse(raw: string): {
  readonly pass: boolean;
  readonly score: number;
  readonly reason: string;
} {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
  const match = /\{[\s\S]*\}/.exec(trimmed);
  const candidate = match ? match[0] : trimmed;
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const rawScore = typeof parsed.score === "number" && Number.isFinite(parsed.score) ? parsed.score : undefined;
    const pass =
      typeof parsed.pass === "boolean"
        ? parsed.pass
        : rawScore !== undefined
          ? rawScore >= 0.5
          : false;
    const score = rawScore !== undefined ? Math.max(0, Math.min(1, rawScore)) : pass ? 1 : 0;
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 300)
        : pass
          ? "Passed LLM rubric"
          : "Failed LLM rubric";
    return { pass, score, reason };
  } catch {
    const lower = trimmed.toLowerCase();
    const pass = /^pass\b|\b"pass"\s*:\s*true\b/.test(lower);
    return {
      pass,
      score: pass ? 1 : 0,
      reason: trimmed.slice(0, 240) || "Invalid judge output",
    };
  }
}

export class EvalHistoryStore {
  readonly #state: EvalMemento | undefined;
  constructor(state: EvalMemento | undefined) {
    this.#state = state;
  }

  getAll(): Record<string, EvalRunReport> {
    const raw = this.#state?.get<unknown>(EVAL_HISTORY_STORAGE_KEY);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, EvalRunReport>) : {};
  }

  getLatest(filePath: string): EvalRunReport | undefined {
    return this.getAll()[filePath.replaceAll("\\", "/")];
  }

  async save(report: EvalRunReport): Promise<void> {
    if (!this.#state) return;
    const next = { ...this.getAll(), [report.filePath.replaceAll("\\", "/")]: report };
    await this.#state.update(EVAL_HISTORY_STORAGE_KEY, next);
  }
}
