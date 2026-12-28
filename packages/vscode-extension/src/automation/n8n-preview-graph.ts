import { tr, uiLanguage } from "@vibecode/studio-ui";
import { escapeHtml, pageColorsCss, svgIcon, type UiIconName } from "../webview-ui-kit.ts";
import { validateN8nWorkflowJson } from "./n8n-client.ts";

export type N8nNodeCategory = "trigger" | "ai" | "logic" | "settings" | "action";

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
  readonly paramsPreview: readonly N8nParamPreview[];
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
  readonly width: number;
  readonly height: number;
}

export const N8N_NODE_W = 210;
export const N8N_NODE_H = 74;
const CANVAS_PAD = 56;
const COL_STEP = 260;
const ROW_STEP = 116;

const SECRET_PARAM_RE = /pass|secret|token|key|auth|cookie/i;
const TRIGGER_RE = /trigger|webhook|cron|poll|manualtrigger|formtrigger|chattrigger/i;
const AI_RE = /(?:^|[^a-z])(ai|agent|openai|anthropic|gemini|ollama|lmchat|vectorstore|memory)(?:[^a-z]|$)/i;
const LOGIC_SHORT_RE = /^(if|switch|merge|splitinbatches|filter|wait|noop|errortrigger|respondtowebhook)$/i;

function classifyNodeCategory(name: string, type: string, shortType: string): N8nNodeCategory {
  if (TRIGGER_RE.test(type) || TRIGGER_RE.test(name)) return "trigger";
  if (type.toLowerCase().includes("langchain") || AI_RE.test(type)) return "ai";
  if (LOGIC_SHORT_RE.test(shortType)) return "logic";
  if (name.trim().toLowerCase() === "settings" || shortType.toLowerCase() === "set") return "settings";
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

    const credentials: string[] = [];
    if (typeof rec.credentials === "object" && rec.credentials !== null && !Array.isArray(rec.credentials)) {
      for (const credType of Object.keys(rec.credentials as Record<string, unknown>)) {
        credentials.push(credType);
        credSet.add(credType);
      }
    }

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
      paramsPreview: extractParamsPreview(rec.parameters),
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

  if (allHavePositions && (nodes.length <= 1 || distinctPositions.size >= 2)) {
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    for (const n of nodes) {
      n.x = Math.round(n.x - minX + CANVAS_PAD);
      n.y = Math.round(n.y - minY + CANVAS_PAD);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(nodes[i].x - nodes[j].x) < 180 && Math.abs(nodes[i].y - nodes[j].y) < 60) {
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
      width,
      height,
    },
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

function edgePathAndMid(src: N8nGraphNode, dst: N8nGraphNode): { d: string; mx: number; my: number } {
  const x1 = src.x + N8N_NODE_W;
  const y1 = src.y + N8N_NODE_H / 2;
  const x2 = dst.x;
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

export function buildN8nPreviewHtml(opts: {
  fileLabel: string;
  rawText: string;
  statusMessage?: string;
  statusError?: boolean;
  pushedWorkflow?: { id: string; name: string } | null;
  linkedWorkflow?: { id: string; name: string } | null;
}): string {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const parsed = parseN8nWorkflowGraph(opts.rawText);

  const statusHtml = opts.statusMessage
    ? `<div class="vb-banner ${opts.statusError ? "err" : "ok"}">
        <span>${escapeHtml(opts.statusMessage)}</span>
        ${
          opts.pushedWorkflow
            ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="openPushedWorkflow">${svgIcon("globe", 12)}<span>${tr("Mở quy trình trên n8n")}</span></button>`
            : ""
        }
      </div>`
    : "";

  if (!parsed.ok) {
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
  </style>
</head>
<body>
  <div class="err-card">
    <div class="err-title">${escapeHtml(opts.fileLabel)}</div>
    <div class="err-msg">${escapeHtml(parsed.error)}</div>
    <button type="button" class="vb-btn" data-action="openJson">${svgIcon("code", 14)}<span>${tr("Mở JSON để sửa")}</span></button>
  </div>
  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => vscode && vscode.postMessage({ type: el.dataset.action }));
      });
    })();
  </script>
</body>
</html>`;
  }

  const { graph } = parsed;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  const edgesSvg = graph.edges
    .map((edge) => {
      const src = nodeById.get(edge.sourceId);
      const dst = nodeById.get(edge.targetId);
      if (!src || !dst) return "";
      const { d, mx, my } = edgePathAndMid(src, dst);
      const stroke = edge.isSubNode ? "var(--vb-muted)" : "var(--vb-accent-text)";
      const marker = edge.isSubNode ? "url(#n8n-arrow-sub)" : "url(#n8n-arrow-main)";
      const dash = edge.isSubNode ? ' stroke-dasharray="5 4"' : "";
      const labelEl = edge.label
        ? `<g transform="translate(${mx}, ${my})">
             <rect x="-22" y="-10" width="44" height="18" rx="9" fill="var(--vb-surface)" stroke="var(--vb-border-strong)" />
             <text x="0" y="3" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--vb-bright)">${escapeHtml(edge.label)}</text>
           </g>`
        : "";
      return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2"${dash} marker-end="${marker}" />${labelEl}`;
    })
    .join("");

  const nodesHtml = graph.nodes
    .map((node) => {
      const badgeDisabled = node.disabled
        ? `<span class="node-pill off">${tr("Tắt")}</span>`
        : "";
      const badgeCred =
        node.credentials.length > 0
          ? `<span class="node-cred" title="${escapeHtml(node.credentials.join(", "))}">${svgIcon("key", 11)}</span>`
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

  const inspectorPayload = JSON.stringify({
    width: graph.width,
    height: graph.height,
    labels: {
      category: tr("Loại bước"),
      nodeType: tr("Mã node"),
      credentials: tr("Tài khoản cần chọn"),
      notes: tr("Ghi chú"),
      params: tr("Tham số"),
      none: tr("Không có"),
    },
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      name: n.name,
      type: n.type,
      categoryLabel: categoryLabel(n.category),
      disabled: n.disabled,
      notes: n.notes,
      credentials: n.credentials,
      paramsPreview: n.paramsPreview,
    })),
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
    .app { display: flex; flex-direction: column; height: 100%; }
    .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--vb-border); background: var(--vb-surface); flex-shrink: 0; }
    .title-wrap { min-width: 0; flex: 1 1 240px; }
    .title { font-size: 15px; font-weight: 600; color: var(--vb-bright); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; font-size: 11.5px; color: var(--vb-muted); }
    .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-text); }
    .pill-warn { border-color: var(--vb-warn); color: var(--vb-warn); }
    .pill-btn { cursor: pointer; font-family: inherit; font-size: inherit; }
    .pill-btn:hover { background: var(--vb-surface); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .vb-btn-sm { min-height: 28px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-bright); cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 500; padding: 4px 10px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
    .vb-btn-sm:hover { border-color: var(--vb-accent-border); }
    .vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
    .vb-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; font-size: 12.5px; border-bottom: 1px solid var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); flex-shrink: 0; }
    .vb-banner.err { border-color: var(--vb-danger-border); background: var(--vb-danger-soft); }
    .main { position: relative; flex: 1 1 auto; min-height: 0; display: flex; overflow: hidden; }
    .viewport { position: relative; flex: 1 1 auto; overflow: hidden; cursor: grab; touch-action: none; background-color: var(--vb-bg); background-image: radial-gradient(color-mix(in srgb, var(--vb-border-strong) 45%, transparent) 1px, transparent 1px); background-size: 20px 20px; }
    .viewport.dragging { cursor: grabbing; }
    .stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    .edges { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
    .n8n-node { position: absolute; display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); color: var(--vb-text); cursor: pointer; text-align: left; font-family: inherit; box-shadow: 0 2px 8px var(--vb-shadow); transition: border-color 0.12s ease, transform 0.12s ease; }
    .n8n-node:hover { border-color: var(--vb-accent-border); transform: translateY(-1px); }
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
    .node-pill.off { font-size: 10px; padding: 1px 5px; border-radius: 999px; border: 1px solid var(--vb-border-strong); color: var(--vb-muted); }
    .zoom-bar { position: absolute; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 8px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); box-shadow: 0 2px 8px var(--vb-shadow); z-index: 5; }
    .zoom-label { min-width: 44px; text-align: center; font-size: 11.5px; color: var(--vb-muted); }
    .inspector { width: 290px; max-width: 42vw; border-left: 1px solid var(--vb-border); background: var(--vb-surface); padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; flex-shrink: 0; }
    .inspector[hidden] { display: none; }
    .ins-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .ins-title { font-size: 14px; font-weight: 600; color: var(--vb-bright); overflow-wrap: anywhere; }
    .ins-sec { display: flex; flex-direction: column; gap: 3px; padding-top: 8px; border-top: 1px solid var(--vb-border); }
    .ins-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--vb-muted); }
    .ins-val { font-size: 12.5px; color: var(--vb-text); overflow-wrap: anywhere; }
    .ins-kv { display: flex; flex-direction: column; gap: 2px; padding: 5px 7px; border-radius: 6px; background: var(--vb-surface-soft); border: 1px solid var(--vb-border); }
    .ins-k { font-size: 11px; color: var(--vb-muted); }
    .ins-v { font-size: 12px; color: var(--vb-bright); overflow-wrap: anywhere; font-family: var(--vscode-editor-font-family, monospace); }
    @media (max-width: 720px) {
      .main { flex-direction: column; }
      .inspector { width: 100%; max-width: none; max-height: 44%; border-left: none; border-top: 1px solid var(--vb-border); }
    }
  </style>
</head>
<body>
  <div class="app">
    <div class="topbar">
      <div class="title-wrap">
        <div class="title">${escapeHtml(graph.name)}</div>
        <div class="meta">
          <span>${escapeHtml(opts.fileLabel)}</span>
          <span class="pill">${tr`${graph.nodes.length} bước`}</span>
          <span class="pill">${tr`${graph.edges.length} kết nối`}</span>
          ${graph.timezone ? `<span class="pill">${escapeHtml(graph.timezone)}</span>` : ""}
          ${graph.credentialNames.length > 0 ? `<button type="button" class="pill pill-warn pill-btn" data-action="openCredentials" title="${tr("Mở trang tài khoản trên n8n")}">${tr`Cần ${graph.credentialNames.length} tài khoản`}</button>` : ""}
        </div>
      </div>
      <div class="actions">
        <button type="button" class="vb-btn-sm" data-action="openJson">${svgIcon("code", 13)}<span>${tr("Xem JSON")}</span></button>
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="pushToN8n">${svgIcon("arrowUp", 13)}<span>${opts.linkedWorkflow ? tr("Cập nhật n8n") : tr("Đưa lên n8n")}</span></button>
        ${opts.linkedWorkflow ? `<button type="button" class="vb-btn-sm" data-action="debugWorkflow">${svgIcon("bug", 13)}<span>${tr("Sửa lỗi AI")}</span></button>` : ""}
        <button type="button" class="vb-btn-sm" data-action="openN8n">${svgIcon("globe", 13)}<span>${tr("Mở n8n")}</span></button>
      </div>
    </div>
    ${statusHtml}
    <div class="main">
      <div class="viewport" id="n8n-viewport">
        <div class="stage" id="n8n-stage" style="width:${graph.width}px;height:${graph.height}px;">
          <svg class="edges" width="${graph.width}" height="${graph.height}">
            <defs>
              <marker id="n8n-arrow-main" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vb-accent-text)" />
              </marker>
              <marker id="n8n-arrow-sub" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vb-muted)" />
              </marker>
            </defs>
            ${edgesSvg}
          </svg>
          ${nodesHtml}
        </div>
        <div class="zoom-bar">
          <button type="button" class="vb-btn-sm" id="zoom-out" aria-label="${tr("Thu nhỏ")}" title="${tr("Thu nhỏ")}">${svgIcon("minus", 13)}</button>
          <span class="zoom-label" id="zoom-label">100%</span>
          <button type="button" class="vb-btn-sm" id="zoom-in" aria-label="${tr("Phóng to")}" title="${tr("Phóng to")}">${svgIcon("plus", 13)}</button>
          <button type="button" class="vb-btn-sm" id="zoom-fit">${tr("Vừa khung")}</button>
        </div>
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
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const data = ${inspectorPayload};
      const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
      const viewport = document.getElementById("n8n-viewport");
      const stage = document.getElementById("n8n-stage");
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

      document.getElementById("zoom-in")?.addEventListener("click", () => setZoom(scale + 0.15));
      document.getElementById("zoom-out")?.addEventListener("click", () => setZoom(scale - 0.15));
      document.getElementById("zoom-fit")?.addEventListener("click", fitToView);

      let dragging = false;
      let startX = 0;
      let startY = 0;
      viewport?.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".n8n-node") || e.target.closest(".zoom-bar")) return;
        dragging = true;
        startX = e.clientX - tx;
        startY = e.clientY - ty;
        viewport.classList.add("dragging");
        viewport.setPointerCapture?.(e.pointerId);
      });
      viewport?.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        tx = e.clientX - startX;
        ty = e.clientY - startY;
        applyTransform();
      });
      const stopDrag = () => {
        dragging = false;
        viewport?.classList.remove("dragging");
      };
      viewport?.addEventListener("pointerup", stopDrag);
      viewport?.addEventListener("pointercancel", stopDrag);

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

      const selectNode = (id) => {
        const node = nodeMap.get(id);
        document.querySelectorAll(".n8n-node.selected").forEach((el) => el.classList.remove("selected"));
        document.querySelector('.n8n-node[data-node-id="' + CSS.escape(id) + '"]')?.classList.add("selected");
        if (!node || !inspector || !insName || !insBody) return;
        insName.textContent = node.name;
        insBody.textContent = "";
        addSection(data.labels.category, node.categoryLabel);
        addSection(data.labels.nodeType, node.type);
        addSection(data.labels.credentials, node.credentials.length ? node.credentials.join(", ") : data.labels.none);
        if (node.notes) addSection(data.labels.notes, node.notes);
        if (node.paramsPreview.length > 0) {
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
        inspector.hidden = false;
      };

      document.querySelectorAll(".n8n-node").forEach((el) => {
        el.addEventListener("click", () => {
          const id = el.dataset.nodeId;
          if (id) selectNode(id);
        });
      });
      document.getElementById("ins-close")?.addEventListener("click", () => {
        if (inspector) inspector.hidden = true;
        document.querySelectorAll(".n8n-node.selected").forEach((el) => el.classList.remove("selected"));
      });
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => vscode && vscode.postMessage({ type: el.dataset.action }));
      });

      fitToView();
      window.addEventListener("resize", fitToView);
    })();
  </script>
</body>
</html>`;
}
