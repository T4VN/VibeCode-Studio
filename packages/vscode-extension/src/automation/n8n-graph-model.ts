import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { noteHoldsSecret } from "../agents/project-memory.ts";
import { type N8nNodeCredentialRef, validateN8nWorkflowJson } from "./n8n-client.ts";


export type N8nNodeCategory = "trigger" | "ai" | "logic" | "settings" | "action";

export type N8nSettingValueType = "string" | "number" | "boolean";

export type N8nSettingStorageKind = "assignments-v3" | "values-v1" | "flat-param";

export interface N8nEditableSettingField {
  readonly key: string;
  readonly valueType: N8nSettingValueType;
  /** Masked to empty string when lockedSecret is true. */
  readonly value: string | number | boolean;
  readonly lockedSecret: boolean;
  /** True when the field holds an n8n expression (`=...`) or complex object/array and is shown read-only. */
  readonly readOnly?: boolean;
  readonly storage: N8nSettingStorageKind;
}

export interface N8nParamPreview {
  readonly key: string;
  readonly value: string;
}

export interface N8nGraphNode {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly shortType: string;
  readonly category: N8nNodeCategory;
  readonly disabled: boolean;
  readonly notes: string;
  readonly credentials: readonly string[];
  readonly credentialRefs: readonly N8nNodeCredentialRef[];
  readonly paramsPreview: readonly N8nParamPreview[];
  readonly editableSettings: readonly N8nEditableSettingField[];
  readonly rawPosition: readonly [number, number] | null;
  x: number;
  y: number;
}

export interface N8nGraphEdge {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly outputType: string;
  readonly isSubNode: boolean;
  readonly label: string;
}

export interface N8nWorkflowGraph {
  readonly name: string;
  readonly timezone?: string;
  readonly nodes: readonly N8nGraphNode[];
  readonly edges: readonly N8nGraphEdge[];
  readonly credentialNames: readonly string[];
  readonly usedRawPositions: boolean;
  readonly originOffset: { readonly x: number; readonly y: number };
  readonly width: number;
  readonly height: number;
}

export type N8nQuickEditPatch =
  | {
      readonly kind: "moveNode";
      readonly nodeId: string;
      readonly stageX: number;
      readonly stageY: number;
      readonly rawX?: number;
      readonly rawY?: number;
      readonly originOffset?: { readonly x: number; readonly y: number };
    }
  | {
      readonly kind: "toggleNodeDisabled";
      readonly nodeId: string;
      readonly disabled: boolean;
    }
  | {
      readonly kind: "updateSettingsParams";
      readonly nodeId: string;
      readonly updates: readonly {
        readonly key: string;
        readonly value: string | number | boolean;
      }[];
    };

export type N8nQuickEditResult =
  | { readonly ok: true; readonly nextText: string; readonly changed: boolean }
  | { readonly ok: false; readonly error: string };

export const N8N_NODE_W = 210;
export const N8N_NODE_H = 74;
const CANVAS_PAD = 56;
const COL_STEP = 260;
const ROW_STEP = 116;
const COORD_LIMIT = 50_000;

const SECRET_PARAM_RE = /pass|secret|token|key|auth|cookie|bearer|private|credential/i;
const N8N_ENV_EXPR_RE = /\{\{[\s\S]*?\$env\b|(?<![A-Za-z0-9_])\$env(?:\b|\.|\[)/i;
const TRIGGER_RE = /trigger|webhook|cron|poll|manualtrigger|formtrigger|chattrigger/i;
const AI_RE = /(?:^|[^a-z])(ai|agent|openai|anthropic|gemini|ollama|lmchat|vectorstore|memory)(?:[^a-z]|$)/i;
const LOGIC_SHORT_RE = /^(if|switch|merge|splitinbatches|filter|wait|noop|errortrigger|respondtowebhook)$/i;

const SET_SYSTEM_PARAM_KEYS = new Set([
  "keepOnlySet",
  "dotNotation",
  "include",
  "mode",
  "duplicateItem",
  "duplicateCount",
  "options",
  "assignments",
  "values",
  "includeOtherFields",
  "ignoreConversionErrors",
]);

export function isEditableSettingsNode(name: string, shortType: string): boolean {
  return name.trim().toLowerCase() === "settings" || shortType.trim().toLowerCase() === "set";
}

function classifyNodeCategory(name: string, type: string, shortType: string): N8nNodeCategory {
  if (TRIGGER_RE.test(type) || TRIGGER_RE.test(name)) return "trigger";
  if (type.toLowerCase().includes("langchain") || AI_RE.test(type)) return "ai";
  if (LOGIC_SHORT_RE.test(shortType)) return "logic";
  if (isEditableSettingsNode(name, shortType)) return "settings";
  return "action";
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function formatParamValue(key: string, val: unknown): string | null {
  if (SECRET_PARAM_RE.test(key)) return "••••••";
  if (val === null || val === undefined) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed ? truncateText(trimmed, 80) : '""';
  }
  if (typeof val === "number" || typeof val === "boolean") {
    return String(val);
  }
  if (Array.isArray(val)) {
    return `[${val.length} ${val.length === 1 ? "item" : "items"}]`;
  }
  if (typeof val === "object") {
    const keys = Object.keys(val as Record<string, unknown>);
    return `{${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ", …" : ""}}`;
  }
  return null;
}

function extractParamsPreview(rawParams: unknown): N8nParamPreview[] {
  if (typeof rawParams !== "object" || rawParams === null || Array.isArray(rawParams)) {
    return [];
  }
  const result: N8nParamPreview[] = [];
  for (const [key, val] of Object.entries(rawParams as Record<string, unknown>)) {
    if (result.length >= 6) break;
    const formatted = formatParamValue(key, val);
    if (formatted !== null) {
      result.push({ key, value: formatted });
    }
  }
  return result;
}

function coerceSettingValue(raw: unknown, valueType: N8nSettingValueType): string | number | boolean {
  if (valueType === "number") {
    const n = typeof raw === "number" ? raw : Number(raw ?? 0);
    return Number.isFinite(n) ? n : 0;
  }
  if (valueType === "boolean") {
    if (typeof raw === "boolean") return raw;
    return String(raw ?? "").trim().toLowerCase() === "true";
  }
  return raw === null || raw === undefined ? "" : String(raw);
}

function isN8nExpressionValue(raw: unknown): boolean {
  return typeof raw === "string" && raw.trimStart().startsWith("=");
}

function isNonPrimitiveSettingValue(raw: unknown, rawType?: string): boolean {
  if (rawType && rawType !== "string" && rawType !== "number" && rawType !== "boolean") {
    return true;
  }
  return typeof raw === "object" && raw !== null;
}

function formatReadOnlySettingPreview(raw: unknown): string {
  if (typeof raw === "string") return raw;
  try {
    return JSON.stringify(raw);
  } catch {
    return String(raw);
  }
}

function extractEditableSettings(
  name: string,
  shortType: string,
  rawParams: unknown,
): N8nEditableSettingField[] {
  if (!isEditableSettingsNode(name, shortType)) return [];
  if (typeof rawParams !== "object" || rawParams === null || Array.isArray(rawParams)) return [];

  const rec = rawParams as Record<string, unknown>;
  const fields: N8nEditableSettingField[] = [];
  const seenKeys = new Set<string>();

  // Format A: n8n Set v3+ (parameters.assignments.assignments)
  const assignmentsWrap = rec.assignments;
  if (typeof assignmentsWrap === "object" && assignmentsWrap !== null && !Array.isArray(assignmentsWrap)) {
    const list = (assignmentsWrap as Record<string, unknown>).assignments;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const key = typeof entry.name === "string" ? entry.name.trim() : "";
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        const rawType = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : "string";
        const valueType: N8nSettingValueType =
          rawType === "number" ? "number" : rawType === "boolean" ? "boolean" : "string";
        const lockedSecret = SECRET_PARAM_RE.test(key);
        const readOnly =
          !lockedSecret && (isN8nExpressionValue(entry.value) || isNonPrimitiveSettingValue(entry.value, rawType));
        fields.push({
          key,
          valueType: readOnly ? "string" : valueType,
          value: lockedSecret
            ? ""
            : readOnly
              ? formatReadOnlySettingPreview(entry.value)
              : coerceSettingValue(entry.value, valueType),
          lockedSecret,
          ...(readOnly ? { readOnly: true } : {}),
          storage: "assignments-v3",
        });
      }
    }
  }

  // Format B: n8n Set v1/v2 (parameters.values.{string|number|boolean})
  const valuesWrap = rec.values;
  if (typeof valuesWrap === "object" && valuesWrap !== null && !Array.isArray(valuesWrap)) {
    const valObj = valuesWrap as Record<string, unknown>;
    for (const bucket of ["string", "number", "boolean"] as const) {
      const list = valObj[bucket];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const key = typeof entry.name === "string" ? entry.name.trim() : "";
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        const lockedSecret = SECRET_PARAM_RE.test(key);
        const readOnly =
          !lockedSecret && (isN8nExpressionValue(entry.value) || isNonPrimitiveSettingValue(entry.value));
        fields.push({
          key,
          valueType: readOnly ? "string" : bucket,
          value: lockedSecret
            ? ""
            : readOnly
              ? formatReadOnlySettingPreview(entry.value)
              : coerceSettingValue(entry.value, bucket),
          lockedSecret,
          ...(readOnly ? { readOnly: true } : {}),
          storage: "values-v1",
        });
      }
    }
  }

  // Format C: flat parameters on Settings / Set node
  for (const [rawKey, rawVal] of Object.entries(rec)) {
    const key = rawKey.trim();
    if (!key || SET_SYSTEM_PARAM_KEYS.has(key) || seenKeys.has(key)) continue;
    const isPrim = typeof rawVal === "string" || typeof rawVal === "number" || typeof rawVal === "boolean";
    const isComplex = typeof rawVal === "object" && rawVal !== null;
    if (!isPrim && !isComplex) continue;
    seenKeys.add(key);
    const valueType: N8nSettingValueType =
      typeof rawVal === "number" ? "number" : typeof rawVal === "boolean" ? "boolean" : "string";
    const lockedSecret = SECRET_PARAM_RE.test(key);
    const readOnly = !lockedSecret && (isComplex || isN8nExpressionValue(rawVal));
    fields.push({
      key,
      valueType: readOnly ? "string" : valueType,
      value: lockedSecret ? "" : readOnly ? formatReadOnlySettingPreview(rawVal) : (rawVal as string | number | boolean),
      lockedSecret,
      ...(readOnly ? { readOnly: true } : {}),
      storage: "flat-param",
    });
  }

  return fields;
}

function extractCredentialRefs(rawCreds: unknown): N8nNodeCredentialRef[] {
  if (typeof rawCreds !== "object" || rawCreds === null || Array.isArray(rawCreds)) return [];
  const refs: N8nNodeCredentialRef[] = [];
  for (const [credType, val] of Object.entries(rawCreds as Record<string, unknown>)) {
    const cleanType = credType.trim();
    if (!cleanType) continue;
    if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      const rec = val as Record<string, unknown>;
      const credId =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim()
          : typeof rec.id === "number"
            ? String(rec.id)
            : undefined;
      const credName = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : undefined;
      refs.push({ credType: cleanType, ...(credId ? { credId } : {}), ...(credName ? { credName } : {}) });
    } else if (typeof val === "string" && val.trim()) {
      refs.push({ credType: cleanType, credName: val.trim() });
    } else {
      refs.push({ credType: cleanType });
    }
  }
  return refs;
}

function readRawPosition(rawPos: unknown): [number, number] | null {
  if (!Array.isArray(rawPos) || rawPos.length < 2) return null;
  const x = Number(rawPos[0]);
  const y = Number(rawPos[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

function applyAutoLayout(nodes: N8nGraphNode[], edges: readonly N8nGraphEdge[]): void {
  if (nodes.length === 0) return;

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) {
    incoming.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (e.sourceId === e.targetId) continue;
    outgoing.get(e.sourceId)?.push(e.targetId);
    incoming.set(e.targetId, (incoming.get(e.targetId) ?? 0) + 1);
  }

  const colOf = new Map<string, number>();
  const queue: string[] = [];

  for (const n of nodes) {
    if (n.category === "trigger" || (incoming.get(n.id) ?? 0) === 0) {
      colOf.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    colOf.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curCol = colOf.get(cur) ?? 0;
    for (const next of outgoing.get(cur) ?? []) {
      const nextCol = curCol + 1;
      const prevCol = colOf.get(next);
      if (prevCol === undefined || (nextCol > prevCol && nextCol <= nodes.length)) {
        colOf.set(next, nextCol);
        queue.push(next);
      }
    }
  }

  let maxAssignedCol = Math.max(0, ...colOf.values());
  for (const n of nodes) {
    if (!colOf.has(n.id)) {
      maxAssignedCol += 1;
      colOf.set(n.id, maxAssignedCol);
    }
  }

  const rowsByCol = new Map<number, number>();
  for (const n of nodes) {
    const col = colOf.get(n.id) ?? 0;
    const row = rowsByCol.get(col) ?? 0;
    rowsByCol.set(col, row + 1);
    n.x = CANVAS_PAD + col * COL_STEP;
    n.y = CANVAS_PAD + row * ROW_STEP;
  }
}

export function parseN8nWorkflowGraph(
  rawText: string,
): { ok: true; graph: N8nWorkflowGraph } | { ok: false; error: string } {
  const validated = validateN8nWorkflowJson(rawText);
  if (!validated.ok) return validated;

  const { payload } = validated;
  const nodes: N8nGraphNode[] = [];
  const rawPositions: Array<[number, number] | null> = [];
  const nameToId = new Map<string, string>();
  const idToNode = new Map<string, N8nGraphNode>();
  const credSet = new Set<string>();

  payload.nodes.forEach((rawNode, index) => {
    const rec =
      typeof rawNode === "object" && rawNode !== null && !Array.isArray(rawNode)
        ? (rawNode as Record<string, unknown>)
        : {};
    const id =
      typeof rec.id === "string" && rec.id.trim()
        ? rec.id.trim()
        : typeof rec.id === "number"
          ? String(rec.id)
          : `node-${index}`;
    const name =
      typeof rec.name === "string" && rec.name.trim()
        ? rec.name.trim()
        : `Node ${index + 1}`;
    const type = typeof rec.type === "string" && rec.type.trim() ? rec.type.trim() : "n8n-nodes-base.noOp";
    const shortType = type.includes(".") ? type.slice(type.lastIndexOf(".") + 1) : type;
    const category = classifyNodeCategory(name, type, shortType);
    const disabled = Boolean(rec.disabled);
    const notes = typeof rec.notes === "string" ? truncateText(rec.notes.trim(), 300) : "";

    const credentialRefs = extractCredentialRefs(rec.credentials);
    const credentials = credentialRefs.map((r) => r.credType);
    for (const credType of credentials) credSet.add(credType);

    const pos = readRawPosition(rec.position);
    rawPositions.push(pos);

    const node: N8nGraphNode = {
      id,
      name,
      type,
      shortType,
      category,
      disabled,
      notes,
      credentials,
      credentialRefs,
      paramsPreview: extractParamsPreview(rec.parameters),
      editableSettings: extractEditableSettings(name, shortType, rec.parameters),
      rawPosition: pos,
      x: pos ? pos[0] : 0,
      y: pos ? pos[1] : 0,
    };
    nodes.push(node);
    if (!nameToId.has(name)) nameToId.set(name, id);
    idToNode.set(id, node);
  });

  const edges: N8nGraphEdge[] = [];
  let edgeSeq = 0;

  for (const [sourceName, outputsRaw] of Object.entries(payload.connections)) {
    const sourceId = nameToId.get(sourceName);
    if (!sourceId || typeof outputsRaw !== "object" || outputsRaw === null || Array.isArray(outputsRaw)) {
      continue;
    }
    const sourceNode = idToNode.get(sourceId);
    const isIfNode = sourceNode?.shortType.toLowerCase() === "if";

    for (const [outputType, branchesRaw] of Object.entries(outputsRaw as Record<string, unknown>)) {
      if (!Array.isArray(branchesRaw)) continue;
      const isSubNode = outputType !== "main";

      branchesRaw.forEach((branchRaw, outIdx) => {
        if (!Array.isArray(branchRaw)) return;
        for (const targetRaw of branchRaw) {
          if (typeof targetRaw !== "object" || targetRaw === null) continue;
          const targetName = (targetRaw as Record<string, unknown>).node;
          if (typeof targetName !== "string") continue;
          const targetId = nameToId.get(targetName);
          if (!targetId) continue;

          let label = "";
          if (isSubNode) {
            label = outputType.replace(/^ai_/, "");
          } else if (isIfNode && (outIdx === 0 || outIdx === 1)) {
            label = outIdx === 0 ? "true" : "false";
          } else if (branchesRaw.length > 1) {
            label = `#${outIdx + 1}`;
          }

          edges.push({
            id: `edge-${edgeSeq++}`,
            sourceId,
            targetId,
            outputType,
            isSubNode,
            label,
          });
        }
      });
    }
  }

  const allHavePositions = rawPositions.length === nodes.length && rawPositions.every((p) => p !== null);
  const distinctPositions = new Set(
    rawPositions.filter((p): p is [number, number] => p !== null).map(([x, y]) => `${x},${y}`),
  );

  let usedRawPositions = false;
  let originOffset = { x: 0, y: 0 };

  if (allHavePositions && (nodes.length <= 1 || distinctPositions.size >= 2)) {
    usedRawPositions = true;
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    originOffset = {
      x: Math.round(minX - CANVAS_PAD),
      y: Math.round(minY - CANVAS_PAD),
    };
    for (const n of nodes) {
      n.x = Math.round(n.x - originOffset.x);
      n.y = Math.round(n.y - originOffset.y);
    }
    // Only separate nodes that collide on the exact same spot so intentional user placements stay put.
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(nodes[i].x - nodes[j].x) < 4 && Math.abs(nodes[i].y - nodes[j].y) < 4) {
          nodes[i].y = nodes[j].y + 96;
        }
      }
    }
  } else {
    applyAutoLayout(nodes, edges);
  }

  const maxX = nodes.length > 0 ? Math.max(...nodes.map((n) => n.x)) : 0;
  const maxY = nodes.length > 0 ? Math.max(...nodes.map((n) => n.y)) : 0;
  const width = Math.max(760, maxX + N8N_NODE_W + CANVAS_PAD);
  const height = Math.max(440, maxY + N8N_NODE_H + CANVAS_PAD);
  const timezone =
    typeof payload.settings.timezone === "string" && payload.settings.timezone.trim()
      ? payload.settings.timezone.trim()
      : undefined;

  return {
    ok: true,
    graph: {
      name: payload.name,
      timezone,
      nodes,
      edges,
      credentialNames: [...credSet],
      usedRawPositions,
      originOffset,
      width,
      height,
    },
  };
}

function clampCoord(val: number): number | null {
  if (!Number.isFinite(val)) return null;
  return Math.round(Math.min(COORD_LIMIT, Math.max(-COORD_LIMIT, val)));
}

function checkSafeSettingKeyAndValue(
  key: string,
  value: string | number | boolean,
  filePath: string,
): string | null {
  const cleanKey = key.trim();
  if (!cleanKey) return tr("Tên tham số không hợp lệ.");
  if (SECRET_PARAM_RE.test(cleanKey)) {
    return tr(
      'Không lưu khóa bí mật vào tệp .n8n.json. Hãy bấm "Mở trang tài khoản trên n8n" để cất trong mục Credentials của n8n.',
    );
  }
  const strVal = String(value);
  if (N8N_ENV_EXPR_RE.test(strVal)) {
    return tr(
      "Không dùng biểu thức $env trong quy trình n8n. Hãy đặt giá trị thường hoặc dùng Credentials của n8n.",
    );
  }
  if (
    noteHoldsSecret(`${cleanKey}=${strVal}`) ||
    noteHoldsSecret(strVal) ||
    scanFilesForLeakedSecrets([{ path: filePath, content: strVal }]).length > 0
  ) {
    return tr(
      'Không lưu khóa bí mật vào tệp .n8n.json. Hãy bấm "Mở trang tài khoản trên n8n" để cất trong mục Credentials của n8n.',
    );
  }
  return null;
}

function applySingleSettingUpdate(
  rawParams: Record<string, unknown>,
  key: string,
  rawVal: string | number | boolean,
): boolean {
  // 1. Format A: assignments.assignments (n8n Set v3+)
  const assignmentsWrap = rawParams.assignments;
  if (typeof assignmentsWrap === "object" && assignmentsWrap !== null && !Array.isArray(assignmentsWrap)) {
    const list = (assignmentsWrap as Record<string, unknown>).assignments;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        if (typeof entry.name === "string" && entry.name.trim() === key) {
          const rawType = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : "string";
          if (isN8nExpressionValue(entry.value) || isNonPrimitiveSettingValue(entry.value, rawType)) {
            return false;
          }
          const vt: N8nSettingValueType =
            rawType === "number" ? "number" : rawType === "boolean" ? "boolean" : "string";
          entry.value = coerceSettingValue(rawVal, vt);
          return true;
        }
      }
    }
  }

  // 2. Format B: values.{string|number|boolean} (n8n Set v1/v2)
  const valuesWrap = rawParams.values;
  if (typeof valuesWrap === "object" && valuesWrap !== null && !Array.isArray(valuesWrap)) {
    const valObj = valuesWrap as Record<string, unknown>;
    for (const bucket of ["string", "number", "boolean"] as const) {
      const list = valObj[bucket];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        if (typeof entry.name === "string" && entry.name.trim() === key) {
          if (isN8nExpressionValue(entry.value) || isNonPrimitiveSettingValue(entry.value)) {
            return false;
          }
          entry.value = coerceSettingValue(rawVal, bucket);
          return true;
        }
      }
    }
  }

  // 3. Format C: flat primitive parameter
  if (Object.prototype.hasOwnProperty.call(rawParams, key) && !SET_SYSTEM_PARAM_KEYS.has(key)) {
    const existing = rawParams[key];
    if (isN8nExpressionValue(existing) || isNonPrimitiveSettingValue(existing)) {
      return false;
    }
    const vt: N8nSettingValueType =
      typeof existing === "number" ? "number" : typeof existing === "boolean" ? "boolean" : "string";
    rawParams[key] = coerceSettingValue(rawVal, vt);
    return true;
  }

  return false;
}

export function applyN8nQuickEditPatch(
  rawText: string,
  patch: N8nQuickEditPatch,
  filePath = "workflows/workflow.n8n.json",
): N8nQuickEditResult {
  const parsed = parseN8nWorkflowGraph(rawText);
  if (!parsed.ok) return parsed;

  const { graph } = parsed;
  const nodeIndex = graph.nodes.findIndex((n) => n.id === patch.nodeId);
  if (nodeIndex < 0) {
    return { ok: false, error: tr("Không tìm thấy bước cần sửa trong tệp JSON.") };
  }
  const graphNode = graph.nodes[nodeIndex];

  const eol = rawText.includes("\r\n") ? "\r\n" : "\n";
  const trailingNewline = /\r?\n$/.test(rawText);
  const indentMatch = /^([ \t]+)"/m.exec(rawText);
  const indent = indentMatch ? indentMatch[1] : "  ";

  let root: Record<string, unknown>;
  try {
    root = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return { ok: false, error: tr("Tệp quy trình không phải JSON hợp lệ.") };
  }
  const rawNodes = root.nodes;
  if (!Array.isArray(rawNodes) || typeof rawNodes[nodeIndex] !== "object" || rawNodes[nodeIndex] === null) {
    return { ok: false, error: tr("Không tìm thấy bước cần sửa trong tệp JSON.") };
  }
  const targetNode = rawNodes[nodeIndex] as Record<string, unknown>;

  if (patch.kind === "moveNode") {
    const sx = clampCoord(patch.stageX);
    const sy = clampCoord(patch.stageY);
    if (sx === null || sy === null) {
      return { ok: false, error: tr("Tọa độ bước không hợp lệ.") };
    }
    if (graph.usedRawPositions) {
      const hasExplicitRaw = typeof patch.rawX === "number" && typeof patch.rawY === "number";
      const frameOffset = patch.originOffset ?? graph.originOffset;
      const nextRawX = hasExplicitRaw ? clampCoord(patch.rawX!) : clampCoord(sx + frameOffset.x);
      const nextRawY = hasExplicitRaw ? clampCoord(patch.rawY!) : clampCoord(sy + frameOffset.y);
      if (nextRawX === null || nextRawY === null) {
        return { ok: false, error: tr("Tọa độ bước không hợp lệ.") };
      }
      targetNode.position = [nextRawX, nextRawY];
    } else {
      // First drag on an auto-laid-out workflow locks explicit positions for all nodes so layout stays stable.
      rawNodes.forEach((item, idx) => {
        if (typeof item !== "object" || item === null || Array.isArray(item)) return;
        const rec = item as Record<string, unknown>;
        if (idx === nodeIndex) {
          rec.position = [sx, sy];
        } else {
          rec.position = [Math.round(graph.nodes[idx].x), Math.round(graph.nodes[idx].y)];
        }
      });
    }
  } else if (patch.kind === "toggleNodeDisabled") {
    if (patch.disabled) {
      targetNode.disabled = true;
    } else {
      delete targetNode.disabled;
    }
  } else if (patch.kind === "updateSettingsParams") {
    if (!isEditableSettingsNode(graphNode.name, graphNode.shortType)) {
      return { ok: false, error: tr("Chỉ hỗ trợ chỉnh nhanh tham số trên bước Settings / Set.") };
    }
    if (patch.updates.length === 0) {
      return { ok: true, nextText: rawText, changed: false };
    }
    if (typeof targetNode.parameters !== "object" || targetNode.parameters === null || Array.isArray(targetNode.parameters)) {
      targetNode.parameters = {};
    }
    const rawParams = targetNode.parameters as Record<string, unknown>;
    for (const upd of patch.updates) {
      const err = checkSafeSettingKeyAndValue(upd.key, upd.value, filePath);
      if (err) return { ok: false, error: err };
      const updated = applySingleSettingUpdate(rawParams, upd.key.trim(), upd.value);
      if (!updated) {
        return { ok: false, error: tr("Không tìm thấy bước cần sửa trong tệp JSON.") };
      }
    }
  }

  const formatted = JSON.stringify(root, null, indent).replaceAll("\n", eol) + (trailingNewline ? eol : "");
  if (patch.kind === "updateSettingsParams") {
    const findings = scanFilesForLeakedSecrets([{ path: filePath, content: formatted }]);
    if (findings.length > 0) {
      return {
        ok: false,
        error: tr(
          'Không lưu khóa bí mật vào tệp .n8n.json. Hãy bấm "Mở trang tài khoản trên n8n" để cất trong mục Credentials của n8n.',
        ),
      };
    }
  }

  return {
    ok: true,
    nextText: formatted,
    changed: formatted !== rawText,
  };
}
