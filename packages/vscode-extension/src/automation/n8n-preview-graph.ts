import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr, uiLanguage } from "@vibecode/studio-ui";
import { noteHoldsSecret } from "../agents/project-memory.ts";
import { escapeHtml, pageColorsCss, svgIcon, type UiIconName } from "../webview-ui-kit.ts";
import {
  validateN8nWorkflowJson,
  type N8nCredentialAudit,
  type N8nNodeCredentialRef,
} from "./n8n-client.ts";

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

function categoryIcon(category: N8nNodeCategory): UiIconName {
  switch (category) {
    case "trigger":
      return "play";
    case "ai":
      return "sparkle";
    case "logic":
      return "git";
    case "settings":
      return "settings";
    case "action":
      return "layers";
  }
}

function categoryLabel(category: N8nNodeCategory): string {
  switch (category) {
    case "trigger":
      return tr("Kích hoạt");
    case "ai":
      return "AI";
    case "logic":
      return tr("Điều kiện");
    case "settings":
      return tr("Cấu hình");
    case "action":
      return tr("Hành động");
  }
}

function edgePathAndMid(src: { x: number; y: number }, dst: { x: number; y: number }): { d: string; mx: number; my: number } {
  const x1 = src.x + N8N_NODE_W + 4;
  const y1 = src.y + N8N_NODE_H / 2;
  const x2 = dst.x - 6;
  const y2 = dst.y + N8N_NODE_H / 2;

  if (x2 >= x1 - 12) {
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
    const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    return { d, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }
  const loopY = Math.max(y1, y2) + 64;
  const d = `M ${x1} ${y1} C ${x1 + 60} ${loopY}, ${x2 - 60} ${loopY}, ${x2} ${y2}`;
  return { d, mx: (x1 + x2) / 2, my: loopY - 10 };
}

export interface N8nPreviewRenderOptions {
  readonly fileLabel: string;
  readonly rawText: string;
  readonly statusMessage?: string;
  readonly statusError?: boolean;
  readonly pushedWorkflow?: { id: string; name: string } | null;
  readonly linkedWorkflow?: { id: string; name: string } | null;
  readonly credentialAudit?: N8nCredentialAudit | null;
}

export interface N8nPreviewHydrateModel {
  readonly title: string;
  readonly metaHtml: string;
  readonly actionsHtml: string;
  readonly statusHtml: string;
  readonly edgesSvg: string;
  readonly nodesHtml: string;
  readonly width: number;
  readonly height: number;
  readonly usedRawPositions: boolean;
  readonly originOffset: { readonly x: number; readonly y: number };
  readonly labels: Record<string, string>;
  readonly nodes: readonly unknown[];
  readonly edges: readonly N8nGraphEdge[];
}

function buildCredentialTopPillHtml(
  graph: N8nWorkflowGraph,
  audit: N8nCredentialAudit | null | undefined,
): string {
  if (graph.credentialNames.length === 0) return "";
  if (audit?.checkedRemote) {
    const missingTypes = new Set([
      ...audit.missingTypes,
      ...audit.mismatchedNodes.map((m) => m.credType),
    ]);
    if (missingTypes.size > 0) {
      return `<button type="button" class="pill pill-warn pill-btn" data-action="openCredentials" title="${tr("Mở trang tài khoản trên n8n")}">${tr`Thiếu ${missingTypes.size} tài khoản trên n8n`}</button>`;
    }
    return `<button type="button" class="pill pill-ok pill-btn" data-action="openCredentials" title="${tr("Mở trang tài khoản trên n8n")}">${tr`Đủ ${graph.credentialNames.length} tài khoản trên n8n`}</button>`;
  }
  return `<button type="button" class="pill pill-warn pill-btn" data-action="openCredentials" title="${tr("Mở trang tài khoản trên n8n")}">${tr`Cần ${graph.credentialNames.length} tài khoản`}</button>`;
}

export function buildN8nPreviewHydrateModel(
  opts: N8nPreviewRenderOptions,
): { ok: true; model: N8nPreviewHydrateModel } | { ok: false; error: string } {
  const parsed = parseN8nWorkflowGraph(opts.rawText);
  if (!parsed.ok) return parsed;

  const { graph } = parsed;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const audit = opts.credentialAudit ?? null;
  const missingTypeSet = new Set(audit?.checkedRemote ? audit.missingTypes : []);
  const mismatchedKeySet = new Set(
    audit?.checkedRemote ? audit.mismatchedNodes.map((m) => `${m.nodeName}::${m.credType}`) : [],
  );

  const statusHtml = opts.statusMessage
    ? `<div class="vb-banner ${opts.statusError ? "err" : "ok"}">
        <span>${escapeHtml(opts.statusMessage)}</span>
        ${
          opts.pushedWorkflow
            ? `<button type="button" class="vb-btn-sm" data-action="openPushedWorkflow">${svgIcon("globe", 12)}<span>${tr("Mở quy trình trên n8n")}</span></button>`
            : ""
        }
      </div>`
    : "";

  const metaHtml = `
    <span>${escapeHtml(opts.fileLabel)}</span>
    <span class="pill">${tr`${graph.nodes.length} bước`}</span>
    <span class="pill">${tr`${graph.edges.length} kết nối`}</span>
    ${graph.timezone ? `<span class="pill">${escapeHtml(graph.timezone)}</span>` : ""}
    ${buildCredentialTopPillHtml(graph, audit)}
  `;

  const actionsHtml = `
    <button type="button" class="vb-btn-sm" data-action="openJson">${svgIcon("code", 13)}<span>${tr("Xem JSON")}</span></button>
    <button type="button" class="vb-btn-sm vb-btn-primary" data-action="pushToN8n">${svgIcon("arrowUp", 13)}<span>${opts.linkedWorkflow ? tr("Cập nhật n8n") : tr("Đưa lên n8n")}</span></button>
    ${opts.linkedWorkflow ? `<button type="button" class="vb-btn-sm" data-action="debugWorkflow">${svgIcon("bug", 13)}<span>${tr("Sửa lỗi AI")}</span></button>` : ""}
    <button type="button" class="vb-btn-sm" data-action="openN8n">${svgIcon("globe", 13)}<span>${tr("Mở n8n")}</span></button>
  `;

  const edgesSvg = graph.edges
    .map((edge) => {
      const src = nodeById.get(edge.sourceId);
      const dst = nodeById.get(edge.targetId);
      if (!src || !dst) return "";
      const { d, mx, my } = edgePathAndMid(src, dst);
      const edgeClass = edge.isSubNode ? "n8n-edge is-sub" : "n8n-edge";
      const marker = edge.isSubNode ? "url(#n8n-arrow-sub)" : "url(#n8n-arrow-main)";
      const labelW = edge.label ? Math.round(Math.max(44, Math.min(124, edge.label.length * 6.4 + 16))) : 44;
      const halfW = Math.round(labelW / 2);
      const labelEl = edge.label
        ? `<g class="edge-label" data-edge-label-for="${escapeHtml(edge.id)}" transform="translate(${mx}, ${my})">
             <rect x="${-halfW}" y="-10" width="${labelW}" height="19" rx="9.5" />
             <text x="0" y="3.5" text-anchor="middle">${escapeHtml(edge.label)}</text>
           </g>`
        : "";
      return `<path class="${edgeClass}" data-edge-id="${escapeHtml(edge.id)}" data-source-id="${escapeHtml(edge.sourceId)}" data-target-id="${escapeHtml(edge.targetId)}" d="${d}" marker-end="${marker}" />${labelEl}`;
    })
    .join("");

  const nodesHtml = graph.nodes
    .map((node) => {
      const badgeDisabled = node.disabled
        ? `<span class="node-pill off">${tr("Tắt")}</span>`
        : "";
      const hasMissingCred = node.credentials.some(
        (c) => missingTypeSet.has(c) || mismatchedKeySet.has(`${node.name}::${c}`),
      );
      const badgeCred =
        node.credentials.length > 0
          ? `<span class="node-cred${hasMissingCred ? " is-missing" : ""}" title="${escapeHtml(node.credentials.join(", "))}">${svgIcon("key", 11)}</span>`
          : "";
      return `<button type="button" class="n8n-node cat-${node.category}${node.disabled ? " is-disabled" : ""}" data-node-id="${escapeHtml(node.id)}" style="left:${node.x}px;top:${node.y}px;width:${N8N_NODE_W}px;height:${N8N_NODE_H}px;">
        <span class="node-icon">${svgIcon(categoryIcon(node.category), 15)}</span>
        <span class="node-body">
          <span class="node-title" title="${escapeHtml(node.name)}">${escapeHtml(node.name)}</span>
          <span class="node-sub" title="${escapeHtml(node.type)}">${escapeHtml(node.shortType)}</span>
        </span>
        <span class="node-badges">${badgeCred}${badgeDisabled}</span>
      </button>`;
    })
    .join("");

  const labels = {
    category: tr("Loại bước"),
    nodeType: tr("Mã node"),
    stepStatus: tr("Trạng thái bước"),
    enabled: tr("Đang bật"),
    disabled: tr("Đang tắt"),
    disableBtn: tr("Tắt bước này"),
    enableBtn: tr("Bật lại bước này"),
    credentials: tr("Tài khoản cần chọn"),
    openCredsBtn: tr("Mở trang tài khoản trên n8n"),
    credMissing: tr("Chưa có trên n8n này"),
    credMismatch: tr("Cần chọn lại tài khoản trong n8n"),
    notes: tr("Ghi chú"),
    params: tr("Tham số"),
    quickSettings: tr("Chỉnh nhanh cấu hình (Settings)"),
    saveSettings: tr("Lưu cấu hình bước"),
    none: tr("Không có"),
  };

  const nodes = graph.nodes.map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    categoryLabel: categoryLabel(n.category),
    disabled: n.disabled,
    notes: n.notes,
    x: n.x,
    y: n.y,
    credentials: n.credentials.map((c) => ({
      type: c,
      state: missingTypeSet.has(c)
        ? "missing"
        : mismatchedKeySet.has(`${n.name}::${c}`)
          ? "mismatch"
          : audit?.checkedRemote
            ? "ready"
            : "unchecked",
    })),
    paramsPreview: n.paramsPreview,
    editableSettings: n.editableSettings,
  }));

  return {
    ok: true,
    model: {
      title: graph.name,
      metaHtml,
      actionsHtml,
      statusHtml,
      edgesSvg,
      nodesHtml,
      width: graph.width,
      height: graph.height,
      usedRawPositions: graph.usedRawPositions,
      originOffset: graph.originOffset,
      labels,
      nodes,
      edges: graph.edges,
    },
  };
}

export function buildN8nPreviewHtml(opts: N8nPreviewRenderOptions): string {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const built = buildN8nPreviewHydrateModel(opts);

  if (!built.ok) {
    return `<!DOCTYPE html>
<html lang="${uiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: var(--vscode-font-family, sans-serif); color: var(--vb-text); background: var(--vb-bg); }
    .err-card { max-width: 560px; margin: 24px auto; padding: 20px; border-radius: 12px; border: 1px solid var(--vb-danger-border); background: var(--vb-danger-soft); display: flex; flex-direction: column; gap: 12px; }
    .err-title { font-size: 16px; font-weight: 600; color: var(--vb-bright); }
    .err-msg { font-size: 13px; color: var(--vb-text); line-height: 1.5; }
    .vb-btn { align-self: flex-start; min-height: 32px; border-radius: 7px; border: 1px solid var(--vb-accent-line); background: var(--vb-accent); color: var(--vb-on-accent); cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 500; padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px; }
    .vb-btn:hover { background: var(--vb-accent-hover); }
    :where(button, input):focus-visible { outline: 2px solid var(--vb-focus); outline-offset: 2px; }
  </style>
</head>
<body>
  <div class="err-card">
    <div class="err-title">${escapeHtml(opts.fileLabel)}</div>
    <div class="err-msg">${escapeHtml(built.error)}</div>
    <button type="button" class="vb-btn" data-action="openJson">${svgIcon("code", 14)}<span>${tr("Mở JSON để sửa")}</span></button>
  </div>
  <script nonce="${nonce}">
    (() => {
      const vscode = window.__vbVscodeApi || (typeof acquireVsCodeApi === "function" ? (window.__vbVscodeApi = acquireVsCodeApi()) : null);
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => vscode && vscode.postMessage({ type: el.dataset.action }));
      });
    })();
  </script>
</body>
</html>`;
  }

  const { model } = built;
  const serializedModel = JSON.stringify({
    width: model.width,
    height: model.height,
    labels: model.labels,
    nodes: model.nodes,
    edges: model.edges,
    nodeW: N8N_NODE_W,
    nodeH: N8N_NODE_H,
    usedRawPositions: model.usedRawPositions,
    originOffset: model.originOffset,
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="${uiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; font-family: var(--vscode-font-family, sans-serif); font-size: 13px; color: var(--vb-text); background: var(--vb-bg); }
    :where(button, input):focus-visible { outline: 2px solid var(--vb-focus); outline-offset: 2px; }
    .app { display: flex; flex-direction: column; height: 100%; }
    .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--vb-border); background: var(--vb-surface); flex-shrink: 0; }
    .title-wrap { min-width: 0; flex: 1 1 240px; }
    .title { font-size: 15px; font-weight: 600; color: var(--vb-bright); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; font-size: 11.5px; color: var(--vb-muted); }
    .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-text); white-space: nowrap; flex-shrink: 0; }
    .pill-warn { border-color: var(--vb-warn); color: var(--vb-warn); }
    .pill-ok { border-color: var(--vb-ok); color: var(--vb-ok); background: var(--vb-ok-soft); }
    .pill-btn { cursor: pointer; font-family: inherit; font-size: inherit; }
    .pill-btn:hover { background: var(--vb-surface); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .vb-btn-sm { min-height: 28px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-bright); cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 500; padding: 4px 10px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap; flex-shrink: 0; }
    .vb-btn-sm:hover:not(:disabled) { border-color: var(--vb-accent-border); }
    .vb-btn-sm:disabled { opacity: 0.5; cursor: default; }
    .vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-primary:hover:not(:disabled) { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
    .vb-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; font-size: 12.5px; border-bottom: 1px solid var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); flex-shrink: 0; }
    .vb-banner.err { border-color: var(--vb-danger-border); background: var(--vb-danger-soft); }
    .main { position: relative; flex: 1 1 auto; min-height: 0; display: flex; overflow: hidden; }
    .viewport { position: relative; flex: 1 1 auto; overflow: hidden; cursor: grab; touch-action: none; background-color: var(--vb-bg); background-image: radial-gradient(color-mix(in srgb, var(--vb-border-strong) 45%, transparent) 1px, transparent 1px); background-size: 20px 20px; }
    .viewport.dragging { cursor: grabbing; }
    .stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    .edges { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
    .n8n-edge { fill: none; stroke: var(--vb-accent-text); stroke-width: 2.25px; stroke-linecap: round; opacity: 0.88; transition: stroke-width 0.12s ease, opacity 0.12s ease, stroke 0.12s ease; }
    .n8n-edge.is-sub { stroke: var(--vb-muted); stroke-width: 2px; stroke-dasharray: 5 4; opacity: 0.86; }
    .n8n-edge.is-selected { stroke: var(--vb-accent-strong); stroke-width: 3.2px; opacity: 1; filter: drop-shadow(0 0 4px var(--vb-accent-border)); }
    #n8n-arrow-main path { fill: var(--vb-accent-text); }
    #n8n-arrow-sub path { fill: var(--vb-muted); }
    #n8n-arrow-selected path { fill: var(--vb-accent-strong); }
    .edge-label rect { fill: var(--vb-surface); stroke: var(--vb-border-strong); stroke-width: 1px; }
    .edge-label text { fill: var(--vb-bright); font-size: 10.5px; font-weight: 600; font-family: var(--vscode-font-family, sans-serif); }
    .n8n-node { position: absolute; display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); color: var(--vb-text); cursor: grab; text-align: left; font-family: inherit; box-shadow: 0 2px 8px var(--vb-shadow); transition: border-color 0.12s ease; touch-action: none; user-select: none; }
    .n8n-node::before, .n8n-node::after { content: ""; position: absolute; top: 50%; width: 9px; height: 9px; border-radius: 999px; background: var(--vb-surface); border: 2px solid var(--vb-accent-text); transform: translateY(-50%); pointer-events: none; }
    .n8n-node::before { left: -5px; }
    .n8n-node::after { right: -5px; }
    .n8n-node.cat-trigger::before { display: none; }
    .n8n-node.selected::before, .n8n-node.selected::after { border-color: var(--vb-accent-strong); background: var(--vb-accent-soft); }
    .n8n-node:hover { border-color: var(--vb-accent-border); }
    .n8n-node.is-moving { cursor: grabbing; z-index: 4; border-color: var(--vb-accent-text); }
    .n8n-node.selected { border-color: var(--vb-accent-text); box-shadow: 0 0 0 2px var(--vb-accent-soft); }
    .n8n-node.is-disabled { opacity: 0.6; border-style: dashed; }
    .node-icon { width: 32px; height: 32px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; background: var(--vb-surface-soft); border: 1px solid var(--vb-border); color: var(--vb-accent-text); }
    .cat-trigger .node-icon { background: var(--vb-ok-soft); border-color: var(--vb-ok); color: var(--vb-ok); }
    .cat-ai .node-icon { background: var(--vb-accent-soft); border-color: var(--vb-accent-border); color: var(--vb-accent-text); }
    .cat-logic .node-icon { color: var(--vb-warn); border-color: var(--vb-warn); }
    .node-body { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
    .node-title { font-size: 12.5px; font-weight: 600; color: var(--vb-bright); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .node-sub { font-size: 11px; color: var(--vb-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .node-badges { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex-shrink: 0; }
    .node-cred { color: var(--vb-warn); display: inline-flex; }
    .node-cred.is-missing { color: var(--vb-danger); }
    .node-pill.off { font-size: 10px; padding: 1px 5px; border-radius: 999px; border: 1px solid var(--vb-border-strong); color: var(--vb-muted); }
    .zoom-bar { position: absolute; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 8px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); box-shadow: 0 2px 8px var(--vb-shadow); z-index: 5; }
    .zoom-label { min-width: 44px; text-align: center; font-size: 11.5px; color: var(--vb-muted); }
    .canvas-tip { position: absolute; right: 12px; bottom: 12px; padding: 4px 9px; border-radius: 8px; border: 1px solid var(--vb-border); background: var(--vb-surface); color: var(--vb-muted); font-size: 11px; pointer-events: none; z-index: 4; max-width: calc(100% - 210px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .inspector { width: 300px; max-width: 44vw; border-left: 1px solid var(--vb-border); background: var(--vb-surface); padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; flex-shrink: 0; }
    .inspector[hidden] { display: none; }
    .ins-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .ins-title { font-size: 14px; font-weight: 600; color: var(--vb-bright); overflow-wrap: anywhere; }
    .ins-sec { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid var(--vb-border); }
    .ins-row-inline { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .ins-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--vb-muted); }
    .ins-val { font-size: 12.5px; color: var(--vb-text); overflow-wrap: anywhere; }
    .ins-kv { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; border-radius: 6px; background: var(--vb-surface-soft); border: 1px solid var(--vb-border); }
    .ins-k { font-size: 11px; color: var(--vb-muted); }
    .ins-v { font-size: 12px; color: var(--vb-bright); overflow-wrap: anywhere; font-family: var(--vscode-editor-font-family, monospace); }
    .ins-input { width: 100%; padding: 5px 7px; border-radius: 6px; border: 1px solid var(--vb-border-strong); background: var(--vb-field); color: var(--vb-bright); font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
    .ins-check-row { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--vb-bright); cursor: pointer; }
    .ins-cred-warn { font-size: 11.5px; color: var(--vb-warn); }
    @media (max-width: 720px) {
      .main { flex-direction: column; }
      .inspector { width: 100%; max-width: none; max-height: 46%; border-left: none; border-top: 1px solid var(--vb-border); }
      .canvas-tip { display: none; }
    }
  </style>
</head>
<body>
  <div class="app">
    <div class="topbar">
      <div class="title-wrap">
        <div class="title" id="n8n-title">${escapeHtml(model.title)}</div>
        <div class="meta" id="n8n-meta">${model.metaHtml}</div>
      </div>
      <div class="actions" id="n8n-actions">${model.actionsHtml}</div>
    </div>
    <div id="n8n-status-slot">${model.statusHtml}</div>
    <div class="main">
      <div class="viewport" id="n8n-viewport">
        <div class="stage" id="n8n-stage" style="width:${model.width}px;height:${model.height}px;">
          <svg class="edges" id="n8n-edges" width="${model.width}" height="${model.height}">
            <defs>
              <marker id="n8n-arrow-main" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" />
              </marker>
              <marker id="n8n-arrow-sub" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" />
              </marker>
              <marker id="n8n-arrow-selected" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" />
              </marker>
            </defs>
            <g id="n8n-edges-group">${model.edgesSvg}</g>
          </svg>
          <div id="n8n-nodes-slot">${model.nodesHtml}</div>
        </div>
        <div class="zoom-bar">
          <button type="button" class="vb-btn-sm" id="zoom-out" aria-label="${tr("Thu nhỏ")}" title="${tr("Thu nhỏ")}">${svgIcon("minus", 13)}</button>
          <span class="zoom-label" id="zoom-label">100%</span>
          <button type="button" class="vb-btn-sm" id="zoom-in" aria-label="${tr("Phóng to")}" title="${tr("Phóng to")}">${svgIcon("plus", 13)}</button>
          <button type="button" class="vb-btn-sm" id="zoom-fit">${tr("Vừa khung")}</button>
        </div>
        <div class="canvas-tip">${escapeHtml(tr("Mẹo: Kéo các bước hoặc nhấn Alt + Phím mũi tên để sắp lại sơ đồ (Ctrl+Z để hoàn tác)."))}</div>
      </div>
      <aside class="inspector" id="n8n-inspector" hidden>
        <div class="ins-head">
          <div class="ins-title" id="ins-name"></div>
          <button type="button" class="vb-btn-sm" id="ins-close" aria-label="${tr("Đóng")}" title="${tr("Đóng")}">${svgIcon("close", 13)}</button>
        </div>
        <div id="ins-body"></div>
      </aside>
    </div>
  </div>
  <script nonce="${nonce}">
    (() => {
      const vscode = window.__vbVscodeApi || (typeof acquireVsCodeApi === "function" ? (window.__vbVscodeApi = acquireVsCodeApi()) : null);
      const post = (payload) => vscode && vscode.postMessage(payload);
      let data = ${serializedModel};
      let nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
      let selectedNodeId = null;

      const viewport = document.getElementById("n8n-viewport");
      const stage = document.getElementById("n8n-stage");
      const edgesSvgEl = document.getElementById("n8n-edges");
      const edgesGroupEl = document.getElementById("n8n-edges-group");
      const nodesSlotEl = document.getElementById("n8n-nodes-slot");
      const zoomLabel = document.getElementById("zoom-label");
      const inspector = document.getElementById("n8n-inspector");
      const insName = document.getElementById("ins-name");
      const insBody = document.getElementById("ins-body");

      let scale = 1;
      let tx = 0;
      let ty = 0;

      const applyTransform = () => {
        if (!stage) return;
        stage.style.transform = "translate(" + tx + "px, " + ty + "px) scale(" + scale + ")";
        if (zoomLabel) zoomLabel.textContent = Math.round(scale * 100) + "%";
      };

      const fitToView = () => {
        if (!viewport) return;
        const rect = viewport.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nextScale = Math.min(1, Math.max(0.35, Math.min((rect.width - 24) / data.width, (rect.height - 24) / data.height)));
        scale = nextScale;
        tx = Math.max(12, Math.round((rect.width - data.width * scale) / 2));
        ty = Math.max(12, Math.round((rect.height - data.height * scale) / 2));
        applyTransform();
      };

      const setZoom = (next) => {
        const clamped = Math.min(1.8, Math.max(0.35, next));
        if (viewport) {
          const rect = viewport.getBoundingClientRect();
          const cx = rect.width / 2;
          const cy = rect.height / 2;
          tx = cx - ((cx - tx) / scale) * clamped;
          ty = cy - ((cy - ty) / scale) * clamped;
        }
        scale = clamped;
        applyTransform();
      };

      const computeEdgePath = (src, dst) => {
        const x1 = src.x + data.nodeW + 4;
        const y1 = src.y + data.nodeH / 2;
        const x2 = dst.x - 6;
        const y2 = dst.y + data.nodeH / 2;
        if (x2 >= x1 - 12) {
          const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
          return {
            d: "M " + x1 + " " + y1 + " C " + (x1 + dx) + " " + y1 + ", " + (x2 - dx) + " " + y2 + ", " + x2 + " " + y2,
            mx: (x1 + x2) / 2,
            my: (y1 + y2) / 2,
          };
        }
        const loopY = Math.max(y1, y2) + 64;
        return {
          d: "M " + x1 + " " + y1 + " C " + (x1 + 60) + " " + loopY + ", " + (x2 - 60) + " " + loopY + ", " + x2 + " " + y2,
          mx: (x1 + x2) / 2,
          my: loopY - 10,
        };
      };

      const redrawEdgesForNode = (movedId) => {
        for (const edge of data.edges) {
          if (edge.sourceId !== movedId && edge.targetId !== movedId) continue;
          const src = nodeMap.get(edge.sourceId);
          const dst = nodeMap.get(edge.targetId);
          if (!src || !dst) continue;
          const { d, mx, my } = computeEdgePath(src, dst);
          const pathEl = document.querySelector('path[data-edge-id="' + CSS.escape(edge.id) + '"]');
          if (pathEl) pathEl.setAttribute("d", d);
          const lblEl = document.querySelector('g[data-edge-label-for="' + CSS.escape(edge.id) + '"]');
          if (lblEl) lblEl.setAttribute("transform", "translate(" + mx + ", " + my + ")");
        }
      };

      document.getElementById("zoom-in")?.addEventListener("click", () => setZoom(scale + 0.15));
      document.getElementById("zoom-out")?.addEventListener("click", () => setZoom(scale - 0.15));
      document.getElementById("zoom-fit")?.addEventListener("click", fitToView);

      let panning = false;
      let panStartX = 0;
      let panStartY = 0;
      viewport?.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".n8n-node") || e.target.closest(".zoom-bar")) return;
        panning = true;
        panStartX = e.clientX - tx;
        panStartY = e.clientY - ty;
        viewport.classList.add("dragging");
        viewport.setPointerCapture?.(e.pointerId);
      });
      viewport?.addEventListener("pointermove", (e) => {
        if (!panning) return;
        tx = e.clientX - panStartX;
        ty = e.clientY - panStartY;
        applyTransform();
      });
      const stopPan = () => {
        panning = false;
        viewport?.classList.remove("dragging");
      };
      viewport?.addEventListener("pointerup", stopPan);
      viewport?.addEventListener("pointercancel", stopPan);

      viewport?.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        setZoom(scale + (e.deltaY < 0 ? 0.1 : -0.1));
      }, { passive: false });

      const addSection = (title, text) => {
        if (!insBody) return;
        const sec = document.createElement("div");
        sec.className = "ins-sec";
        const lbl = document.createElement("div");
        lbl.className = "ins-label";
        lbl.textContent = title;
        const val = document.createElement("div");
        val.className = "ins-val";
        val.textContent = text;
        sec.appendChild(lbl);
        sec.appendChild(val);
        insBody.appendChild(sec);
      };

      const syncSelectedEdges = (activeId) => {
        document.querySelectorAll("path.n8n-edge").forEach((p) => {
          const hit = Boolean(activeId && (p.dataset.sourceId === activeId || p.dataset.targetId === activeId));
          p.classList.toggle("is-selected", hit);
          if (!p.classList.contains("is-sub")) {
            p.setAttribute("marker-end", hit ? "url(#n8n-arrow-selected)" : "url(#n8n-arrow-main)");
          }
        });
      };

      const renderInspector = (id) => {
        const node = nodeMap.get(id);
        document.querySelectorAll(".n8n-node.selected").forEach((el) => el.classList.remove("selected"));
        const nodeBtn = document.querySelector('.n8n-node[data-node-id="' + CSS.escape(id) + '"]');
        nodeBtn?.classList.add("selected");
        syncSelectedEdges(id);
        if (!node || !inspector || !insName || !insBody) return;
        selectedNodeId = id;
        insName.textContent = node.name;
        insBody.textContent = "";

        // Step status & 1-click Disable / Enable toggle
        const statusSec = document.createElement("div");
        statusSec.className = "ins-sec";
        const statusLbl = document.createElement("div");
        statusLbl.className = "ins-label";
        statusLbl.textContent = data.labels.stepStatus;
        const statusRow = document.createElement("div");
        statusRow.className = "ins-row-inline";
        const statusText = document.createElement("span");
        statusText.className = "ins-val";
        statusText.textContent = node.disabled ? data.labels.disabled : data.labels.enabled;
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "vb-btn-sm";
        toggleBtn.textContent = node.disabled ? data.labels.enableBtn : data.labels.disableBtn;
        toggleBtn.addEventListener("click", () => {
          post({
            type: "quickEditPatch",
            patch: { kind: "toggleNodeDisabled", nodeId: node.id, disabled: !node.disabled },
          });
        });
        statusRow.appendChild(statusText);
        statusRow.appendChild(toggleBtn);
        statusSec.appendChild(statusLbl);
        statusSec.appendChild(statusRow);
        insBody.appendChild(statusSec);

        addSection(data.labels.category, node.categoryLabel);
        addSection(data.labels.nodeType, node.type);

        // Credentials section with remote audit hints
        const credSec = document.createElement("div");
        credSec.className = "ins-sec";
        const credLbl = document.createElement("div");
        credLbl.className = "ins-label";
        credLbl.textContent = data.labels.credentials;
        credSec.appendChild(credLbl);
        if (!node.credentials || node.credentials.length === 0) {
          const noneEl = document.createElement("div");
          noneEl.className = "ins-val";
          noneEl.textContent = data.labels.none;
          credSec.appendChild(noneEl);
        } else {
          for (const cred of node.credentials) {
            const row = document.createElement("div");
            row.className = "ins-kv";
            const k = document.createElement("div");
            k.className = "ins-v";
            k.textContent = cred.type;
            row.appendChild(k);
            if (cred.state === "missing" || cred.state === "mismatch") {
              const warn = document.createElement("div");
              warn.className = "ins-cred-warn";
              warn.textContent = cred.state === "missing" ? data.labels.credMissing : data.labels.credMismatch;
              row.appendChild(warn);
            }
            credSec.appendChild(row);
          }
          const openBtn = document.createElement("button");
          openBtn.type = "button";
          openBtn.className = "vb-btn-sm";
          openBtn.textContent = data.labels.openCredsBtn;
          openBtn.addEventListener("click", () => post({ type: "openCredentials" }));
          credSec.appendChild(openBtn);
        }
        insBody.appendChild(credSec);

        if (node.notes) addSection(data.labels.notes, node.notes);

        // Editable Settings form for Settings / Set nodes; read-only preview for other nodes
        if (Array.isArray(node.editableSettings) && node.editableSettings.length > 0) {
          const editSec = document.createElement("div");
          editSec.className = "ins-sec";
          const editLbl = document.createElement("div");
          editLbl.className = "ins-label";
          editLbl.textContent = data.labels.quickSettings;
          editSec.appendChild(editLbl);

          const controls = [];
          const saveBtn = document.createElement("button");
          saveBtn.type = "button";
          saveBtn.className = "vb-btn-sm";
          saveBtn.textContent = data.labels.saveSettings;
          saveBtn.disabled = true;

          const readControlValue = (ctrl) =>
            ctrl.valueType === "boolean"
              ? Boolean(ctrl.el.checked)
              : ctrl.valueType === "number"
                ? Number(ctrl.el.value || 0)
                : String(ctrl.el.value ?? "");

          const syncDirtyState = () => {
            let anyDirty = false;
            for (const ctrl of controls) {
              ctrl.dirty = readControlValue(ctrl) !== ctrl.initialValue;
              if (ctrl.dirty) anyDirty = true;
            }
            saveBtn.disabled = !anyDirty;
          };

          for (const field of node.editableSettings) {
            const row = document.createElement("div");
            row.className = "ins-kv";
            const k = document.createElement("div");
            k.className = "ins-k";
            k.textContent = field.key;
            row.appendChild(k);

            if (field.lockedSecret) {
              const masked = document.createElement("div");
              masked.className = "ins-v";
              masked.textContent = "••••••";
              const openCred = document.createElement("button");
              openCred.type = "button";
              openCred.className = "vb-btn-sm";
              openCred.textContent = data.labels.openCredsBtn;
              openCred.addEventListener("click", () => post({ type: "openCredentials" }));
              row.appendChild(masked);
              row.appendChild(openCred);
            } else if (field.readOnly) {
              const ro = document.createElement("div");
              ro.className = "ins-v";
              ro.textContent = String(field.value ?? "");
              row.appendChild(ro);
            } else if (field.valueType === "boolean") {
              const wrap = document.createElement("label");
              wrap.className = "ins-check-row";
              const cb = document.createElement("input");
              cb.type = "checkbox";
              const initBool = Boolean(field.value);
              cb.checked = initBool;
              cb.dataset.settingKey = field.key;
              cb.addEventListener("change", syncDirtyState);
              const span = document.createElement("span");
              span.textContent = field.key;
              wrap.appendChild(cb);
              wrap.appendChild(span);
              row.appendChild(wrap);
              controls.push({ key: field.key, valueType: "boolean", el: cb, initialValue: initBool, dirty: false });
            } else {
              const inp = document.createElement("input");
              inp.className = "ins-input";
              inp.type = field.valueType === "number" ? "number" : "text";
              if (field.valueType === "number") inp.step = "any";
              const initVal = field.valueType === "number" ? Number(field.value || 0) : String(field.value ?? "");
              inp.value = String(field.value ?? "");
              inp.dataset.settingKey = field.key;
              inp.setAttribute("aria-label", field.key);
              inp.addEventListener("input", syncDirtyState);
              row.appendChild(inp);
              controls.push({ key: field.key, valueType: field.valueType, el: inp, initialValue: initVal, dirty: false });
            }
            editSec.appendChild(row);
          }

          if (controls.length > 0) {
            saveBtn.addEventListener("click", () => {
              syncDirtyState();
              const updates = controls
                .filter((ctrl) => ctrl.dirty)
                .map((ctrl) => ({
                  key: ctrl.key,
                  value: readControlValue(ctrl),
                }));
              if (updates.length === 0) return;
              saveBtn.disabled = true;
              post({
                type: "quickEditPatch",
                patch: { kind: "updateSettingsParams", nodeId: node.id, updates },
              });
            });
            editSec.appendChild(saveBtn);
          }
          insBody.appendChild(editSec);
        } else if (node.paramsPreview.length > 0) {
          const sec = document.createElement("div");
          sec.className = "ins-sec";
          const lbl = document.createElement("div");
          lbl.className = "ins-label";
          lbl.textContent = data.labels.params;
          sec.appendChild(lbl);
          for (const item of node.paramsPreview) {
            const row = document.createElement("div");
            row.className = "ins-kv";
            const k = document.createElement("div");
            k.className = "ins-k";
            k.textContent = item.key;
            const v = document.createElement("div");
            v.className = "ins-v";
            v.textContent = item.value;
            row.appendChild(k);
            row.appendChild(v);
            sec.appendChild(row);
          }
          insBody.appendChild(sec);
        }
        const wasHidden = inspector.hidden;
        inspector.hidden = false;
        if (wasHidden) fitToView();
      };

      const bindNodeInteractions = () => {
        document.querySelectorAll(".n8n-node").forEach((el) => {
          let dragId = null;
          let startClientX = 0;
          let startClientY = 0;
          let origX = 0;
          let origY = 0;
          let moved = false;

          el.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            const id = el.dataset.nodeId;
            const node = id ? nodeMap.get(id) : null;
            if (!id || !node) return;
            e.stopPropagation();
            dragId = id;
            startClientX = e.clientX;
            startClientY = e.clientY;
            origX = node.x;
            origY = node.y;
            moved = false;
            el.setPointerCapture?.(e.pointerId);
          });

          el.addEventListener("pointermove", (e) => {
            if (!dragId) return;
            const dist = Math.hypot(e.clientX - startClientX, e.clientY - startClientY);
            if (!moved && dist < 4) return;
            moved = true;
            el.classList.add("is-moving");
            const node = nodeMap.get(dragId);
            if (!node) return;
            const nextX = Math.max(16, Math.round((origX + (e.clientX - startClientX) / scale) / 10) * 10);
            const nextY = Math.max(16, Math.round((origY + (e.clientY - startClientY) / scale) / 10) * 10);
            node.x = nextX;
            node.y = nextY;
            el.style.left = nextX + "px";
            el.style.top = nextY + "px";
            const growW = Math.max(data.width, nextX + data.nodeW + 56);
            const growH = Math.max(data.height, nextY + data.nodeH + 56);
            if (stage && edgesSvgEl) {
              stage.style.width = growW + "px";
              stage.style.height = growH + "px";
              edgesSvgEl.setAttribute("width", String(growW));
              edgesSvgEl.setAttribute("height", String(growH));
            }
            redrawEdgesForNode(dragId);
          });

          const finishNodeDrag = () => {
            if (!dragId) return;
            const finishedId = dragId;
            const didMove = moved;
            dragId = null;
            moved = false;
            el.classList.remove("is-moving");
            if (didMove) {
              const node = nodeMap.get(finishedId);
              if (node && (node.x !== origX || node.y !== origY)) {
                const origin = data.originOffset || { x: 0, y: 0 };
                post({
                  type: "quickEditPatch",
                  patch: {
                    kind: "moveNode",
                    nodeId: finishedId,
                    stageX: node.x,
                    stageY: node.y,
                    originOffset: origin,
                    ...(data.usedRawPositions
                      ? { rawX: Math.round(node.x + origin.x), rawY: Math.round(node.y + origin.y) }
                      : {}),
                  },
                });
              }
              el.dataset.suppressClick = "1";
            }
          };

          el.addEventListener("pointerup", finishNodeDrag);
          el.addEventListener("pointercancel", finishNodeDrag);

          el.addEventListener("click", () => {
            if (el.dataset.suppressClick === "1") {
              delete el.dataset.suppressClick;
              return;
            }
            const id = el.dataset.nodeId;
            if (id) renderInspector(id);
          });

          el.addEventListener("keydown", (e) => {
            const id = el.dataset.nodeId;
            const node = id ? nodeMap.get(id) : null;
            if (!id || !node || !e.altKey) return;
            const step = e.shiftKey ? 60 : 20;
            let dx = 0;
            let dy = 0;
            if (e.key === "ArrowLeft") dx = -step;
            else if (e.key === "ArrowRight") dx = step;
            else if (e.key === "ArrowUp") dy = -step;
            else if (e.key === "ArrowDown") dy = step;
            else return;
            e.preventDefault();
            node.x = Math.max(16, node.x + dx);
            node.y = Math.max(16, node.y + dy);
            el.style.left = node.x + "px";
            el.style.top = node.y + "px";
            redrawEdgesForNode(id);
            const origin = data.originOffset || { x: 0, y: 0 };
            post({
              type: "quickEditPatch",
              patch: {
                kind: "moveNode",
                nodeId: id,
                stageX: node.x,
                stageY: node.y,
                originOffset: origin,
                ...(data.usedRawPositions
                  ? { rawX: Math.round(node.x + origin.x), rawY: Math.round(node.y + origin.y) }
                  : {}),
              },
            });
          });
        });
      };

      const bindActionButtons = (root) => {
        root.querySelectorAll("[data-action]").forEach((el) => {
          el.addEventListener("click", () => post({ type: el.dataset.action }));
        });
      };

      document.getElementById("ins-close")?.addEventListener("click", () => {
        selectedNodeId = null;
        if (inspector) inspector.hidden = true;
        document.querySelectorAll(".n8n-node.selected").forEach((el) => el.classList.remove("selected"));
        syncSelectedEdges(null);
        fitToView();
      });

      const replaceHtmlFragment = (target, html) => {
        if (!target) return;
        const frag = document.createRange().createContextualFragment(html);
        target.replaceChildren(frag);
      };

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg || msg.type !== "hydrateGraph" || !msg.model) return;
        const m = msg.model;
        data = {
          width: m.width,
          height: m.height,
          usedRawPositions: Boolean(m.usedRawPositions),
          originOffset: m.originOffset || { x: 0, y: 0 },
          labels: m.labels,
          nodes: m.nodes,
          edges: m.edges,
          nodeW: data.nodeW,
          nodeH: data.nodeH,
        };
        nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
        const titleEl = document.getElementById("n8n-title");
        if (titleEl) titleEl.textContent = m.title;
        const metaEl = document.getElementById("n8n-meta");
        if (metaEl) {
          replaceHtmlFragment(metaEl, m.metaHtml);
          bindActionButtons(metaEl);
        }
        const actionsEl = document.getElementById("n8n-actions");
        if (actionsEl) {
          replaceHtmlFragment(actionsEl, m.actionsHtml);
          bindActionButtons(actionsEl);
        }
        const statusSlot = document.getElementById("n8n-status-slot");
        if (statusSlot) {
          replaceHtmlFragment(statusSlot, m.statusHtml);
          bindActionButtons(statusSlot);
        }
        if (stage && edgesSvgEl) {
          stage.style.width = m.width + "px";
          stage.style.height = m.height + "px";
          edgesSvgEl.setAttribute("width", String(m.width));
          edgesSvgEl.setAttribute("height", String(m.height));
        }
        if (edgesGroupEl) {
          const svgDoc = new DOMParser().parseFromString(
            '<svg xmlns="http://www.w3.org/2000/svg">' + m.edgesSvg + "</svg>",
            "image/svg+xml",
          );
          edgesGroupEl.replaceChildren(...[...svgDoc.documentElement.childNodes].map((n) => document.importNode(n, true)));
        }
        if (nodesSlotEl) {
          replaceHtmlFragment(nodesSlotEl, m.nodesHtml);
          bindNodeInteractions();
        }
        if (selectedNodeId && nodeMap.has(selectedNodeId)) {
          renderInspector(selectedNodeId);
        } else if (inspector) {
          selectedNodeId = null;
          inspector.hidden = true;
          syncSelectedEdges(null);
        }
      });

      bindActionButtons(document);
      bindNodeInteractions();
      fitToView();
      window.addEventListener("resize", fitToView);
    })();
  </script>
</body>
</html>`;
}
