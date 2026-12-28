import fs from "node:fs";
import path from "node:path";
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
  readonly costUsd: number;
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

export type EvalTargetFn = (
  prompt: string,
  vars: Readonly<Record<string, string>>,
  signal: AbortSignal,
) => Promise<{ readonly output: string; readonly latencyMs?: number; readonly costUsd?: number }>;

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
  if ((s.startsWith("{") && s.endsWith("}")) || (s.startsWith("[") && s.endsWith("]"))) {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return s;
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
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === ":" && !inSingle && !inDouble && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      return i;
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

function normalizeAssertion(raw: unknown): EvalAssertion | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const type = typeof rec.type === "string" ? rec.type.trim() : "";
  if (!VALID_ASSERTION_TYPES.has(type as EvalAssertionType)) return null;
  return {
    type: type as EvalAssertionType,
    ...(rec.value !== undefined ? { value: rec.value } : {}),
    ...(typeof rec.threshold === "number" && Number.isFinite(rec.threshold) ? { threshold: rec.threshold } : {}),
  };
}

export function parseEvalSuiteContent(raw: string, filePath: string): EvalSuite {
  const isYaml = /\.(ya?ml)$/i.test(filePath);
  let parsed: unknown;
  try {
    parsed = isYaml ? parseSimpleYaml(raw) : JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new Error(tr`Không đọc được tệp Eval ${path.basename(filePath)}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(tr`Tệp Eval ${path.basename(filePath)} phải là một object hợp lệ.`);
  }
  const rec = parsed as Record<string, unknown>;
  const name =
    typeof rec.name === "string" && rec.name.trim()
      ? rec.name.trim()
      : typeof rec.description === "string" && rec.description.trim()
        ? rec.description.trim()
        : path.basename(filePath);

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
    if (!item || typeof item !== "object") return;
    const t = item as Record<string, unknown>;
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
    if (Array.isArray(t.assert)) {
      for (const a of t.assert) {
        const norm = normalizeAssertion(a);
        if (norm) assertions.push(norm);
      }
    }
    if (typeof t.expected === "string" && assertions.length === 0) {
      assertions.push({ type: "contains", value: t.expected });
    }
    tests.push({
      id: typeof t.id === "string" && t.id.trim() ? t.id.trim() : `case-${idx + 1}`,
      ...(typeof t.description === "string" ? { description: t.description } : {}),
      vars,
      assert: assertions,
    });
  });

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

  const evalDir = path.join(root, ".vibecode", "evals");
  try {
    const dirStat = fs.lstatSync(evalDir);
    if (dirStat.isDirectory() && !dirStat.isSymbolicLink()) {
      for (const entry of fs.readdirSync(evalDir)) {
        if (/\.eval\.(json|ya?ml)$/i.test(entry)) {
          checkFile(path.join(evalDir, entry), `.vibecode/evals/${entry}`);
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

function validateJsonSchema(data: unknown, schema: Record<string, unknown>, pathLabel = "$"): string | null {
  if (typeof schema.type === "string") {
    const expected = schema.type;
    const actual = Array.isArray(data) ? "array" : data === null ? "null" : typeof data;
    if (expected === "integer") {
      if (typeof data !== "number" || !Number.isInteger(data)) return `${pathLabel} expected integer`;
    } else if (actual !== expected) {
      return `${pathLabel} expected ${expected}, got ${actual}`;
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((v) => v === data)) {
    return `${pathLabel} not in enum`;
  }
  if (typeof data === "string") {
    if (typeof schema.minLength === "number" && data.length < schema.minLength) return `${pathLabel} too short`;
    if (typeof schema.maxLength === "number" && data.length > schema.maxLength) return `${pathLabel} too long`;
  }
  if (typeof data === "number") {
    if (typeof schema.minimum === "number" && data < schema.minimum) return `${pathLabel} < minimum`;
    if (typeof schema.maximum === "number" && data > schema.maximum) return `${pathLabel} > maximum`;
  }
  if (Array.isArray(data) && schema.items && typeof schema.items === "object") {
    for (let i = 0; i < data.length; i++) {
      const err = validateJsonSchema(data[i], schema.items as Record<string, unknown>, `${pathLabel}[${i}]`);
      if (err) return err;
    }
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === "string" && !(reqKey in obj)) return `${pathLabel}.${reqKey} is required`;
      }
    }
    if (schema.properties && typeof schema.properties === "object") {
      for (const [k, propSchema] of Object.entries(schema.properties as Record<string, unknown>)) {
        if (k in obj && propSchema && typeof propSchema === "object") {
          const err = validateJsonSchema(obj[k], propSchema as Record<string, unknown>, `${pathLabel}.${k}`);
          if (err) return err;
        }
      }
    }
  }
  return null;
}

export async function evaluateAssertion(
  assertion: EvalAssertion,
  ctx: { readonly output: string; readonly latencyMs: number; readonly costUsd: number; readonly judgeFn?: EvalJudgeFn },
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
      if (
        strVal.length > 200 ||
        /(\+|\*|\{[^}]*\})\s*(\+|\*|\{[^}]*\})/.test(strVal) ||
        /\([^)]*(\+|\*|\{[^}]*\})[^)]*\)\s*(\+|\*|\{[^}]*\})/.test(strVal)
      ) {
        return { type: assertion.type, pass: false, score: 0, reason: "Unsafe or overly long regex" };
      }
      try {
        const pass = new RegExp(strVal, "i").test(ctx.output);
        return { type: assertion.type, pass, score: pass ? 1 : 0, reason: pass ? "Regex matched" : `Did not match /${strVal}/` };
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Invalid regex pattern" };
      }
    }
    case "is-json": {
      try {
        JSON.parse(ctx.output);
        return { type: assertion.type, pass: true, score: 1, reason: "Valid JSON" };
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Output is not valid JSON" };
      }
    }
    case "json-schema": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(ctx.output);
      } catch {
        return { type: assertion.type, pass: false, score: 0, reason: "Output is not valid JSON" };
      }
      const schema =
        typeof assertion.value === "string"
          ? (JSON.parse(assertion.value) as Record<string, unknown>)
          : (assertion.value as Record<string, unknown>);
      const err = validateJsonSchema(parsed, schema ?? {});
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
  const signal = opts.signal ?? new AbortController().signal;
  const prevById = new Map((opts.previousReport?.results ?? []).map((r) => [r.id, r.pass]));
  const promptTemplate = suite.prompts[0] ?? "{{input}}";
  const results: EvalCaseResult[] = [];
  const regressions: string[] = [];

  for (const tc of suite.tests) {
    signal.throwIfAborted();
    const prompt = renderEvalPrompt(promptTemplate, tc.vars);
    const started = Date.now();
    const targetRes = await opts.runTarget(prompt, tc.vars, signal);
    const latencyMs = targetRes.latencyMs ?? Math.max(1, Date.now() - started);
    const costUsd = targetRes.costUsd ?? 0;

    const assertions: EvalAssertionResult[] = [];
    for (const a of tc.assert) {
      assertions.push(
        await evaluateAssertion(a, { output: targetRes.output, latencyMs, costUsd, judgeFn: opts.judgeFn }),
      );
    }
    const pass = assertions.every((a) => a.pass);
    const regressed = prevById.get(tc.id) === true && !pass;
    if (regressed) regressions.push(tc.id);

    results.push({
      id: tc.id,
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

  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  const totalCostUsd = results.reduce((sum, r) => sum + r.costUsd, 0);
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
    lines.push(`  - description: ${JSON.stringify(tc.description ?? tc.id)}`);
    lines.push("    vars:");
    for (const [k, v] of Object.entries(tc.vars)) {
      lines.push(`      ${k}: ${JSON.stringify(v)}`);
    }
    lines.push("    assert:");
    for (const a of tc.assert) {
      const valPart = a.value !== undefined ? `, value: ${JSON.stringify(a.value)}` : "";
      const thrPart = a.threshold !== undefined ? `, threshold: ${a.threshold}` : "";
      lines.push(`      - { type: ${JSON.stringify(a.type)}${valPart}${thrPart} }`);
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

export class EvalHistoryStore {
  readonly #state: EvalMemento | undefined;
  constructor(state: EvalMemento | undefined) {
    this.#state = state;
  }

  getAll(): Record<string, EvalRunReport> {
    const raw = this.#state?.get<Record<string, EvalRunReport>>(EVAL_HISTORY_STORAGE_KEY);
    return raw && typeof raw === "object" ? raw : {};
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
