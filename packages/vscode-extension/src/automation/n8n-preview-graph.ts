import { tr, uiLanguage } from "@vibecode/studio-ui";
import { type UiIconName, escapeHtml, pageColorsCss, svgIcon } from "../webview-ui-kit.ts";
import type { N8nCredentialAudit } from "./n8n-client.ts";
import {
  N8N_NODE_H,
  N8N_NODE_W,
  type N8nGraphEdge,
  type N8nNodeCategory,
  type N8nWorkflowGraph,
  parseN8nWorkflowGraph,
} from "./n8n-graph-model.ts";
export {
  type N8nNodeCategory,
  type N8nSettingValueType,
  type N8nSettingStorageKind,
  type N8nEditableSettingField,
  type N8nParamPreview,
  type N8nGraphNode,
  type N8nGraphEdge,
  type N8nWorkflowGraph,
  type N8nQuickEditPatch,
  type N8nQuickEditResult,
  N8N_NODE_W,
  N8N_NODE_H,
  isEditableSettingsNode,
  parseN8nWorkflowGraph,
  applyN8nQuickEditPatch,
} from "./n8n-graph-model.ts";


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
