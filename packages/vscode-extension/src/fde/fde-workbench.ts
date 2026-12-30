import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { tr } from "@vibecode/deployers";
import { escapeHtml } from "@vibecode/studio-ui";
import {
  createN8nLocalMcpPreset,
  deleteMcpToken,
  listMcpTools,
  parseMcpServerUrl,
  readMcpToken,
  sanitizeMcpServers,
  saveMcpToken,
  type McpServerConfig,
} from "../agents/mcp-client.ts";
import { RunTraceCollector, RunTraceStore, type RunTraceRecord } from "../agents/run-trace.ts";
import type { CommandLoopMode } from "../agents/types.ts";
import { isSecretFile } from "../agents/workspace-copy.ts";
import {
  EvalHistoryStore,
  createSampleEvalSuiteJson,
  discoverEvalSuites,
  exportToPromptfooYaml,
  parseEvalSuiteContent,
  runEvalSuite,
  scanEvalSuiteHygiene,
  type EvalJudgeFn,
  type EvalRunReport,
} from "../evals/eval-runner.ts";
import { currentUiLanguage, type UiLanguage } from "../i18n.ts";
import { createProjectFiles, sanitizeRelativeWorkspacePath } from "../diff-apply.ts";
import { pageColorsCss, svgIcon } from "../webview-ui-kit.ts";
import { generateHandoverRunbook } from "./handover.ts";

export interface FdeWorkbenchState {
  readonly nativeTools: boolean;
  readonly allowWebFetch: boolean;
  readonly commandLoopMode?: CommandLoopMode;
  readonly mcpServers: readonly McpServerConfig[];
  readonly invalidMcpCount?: number;
  readonly mcpHasToken: Readonly<Record<string, boolean>>;
  readonly evalSuites: readonly string[];
  readonly evalReports: Readonly<Record<string, EvalRunReport>>;
  readonly evalWarnings?: Readonly<Record<string, readonly string[]>>;
  readonly traces: readonly RunTraceRecord[];
  readonly hasWorkspace: boolean;
}

const TRACE_MODE_BADGES: Readonly<Record<string, { readonly vi: string; readonly en: string }>> = {
  chat: { vi: "CHAT", en: "CHAT" },
  team: { vi: "TEAM", en: "TEAM" },
  autopilot: { vi: "AUTOPILOT", en: "AUTOPILOT" },
  meeting: { vi: "MEETING", en: "MEETING" },
  eval: { vi: "EVAL", en: "EVAL" },
};

export function buildFdeWorkbenchHtml(state: FdeWorkbenchState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const nonce = randomBytes(16).toString("hex");
  const title = en ? "FDE Workbench" : "FDE Workbench";

  const rawServers = Array.isArray(state.mcpServers) ? state.mcpServers : [];
  const validMcpServers = sanitizeMcpServers(rawServers);
  const droppedMcpCount = (state.invalidMcpCount ?? 0) + Math.max(0, rawServers.length - validMcpServers.length);
  const invalidMcpNotice =
    droppedMcpCount > 0
      ? `<div class="wb-warn">${escapeHtml(
          en
            ? `Skipped ${droppedMcpCount} invalid MCP ${droppedMcpCount === 1 ? "entry" : "entries"} in settings (check name and HTTPS/localhost URL).`
            : `Đã bỏ qua ${droppedMcpCount} cấu hình MCP không hợp lệ trong cài đặt (kiểm tra tên và địa chỉ HTTPS/localhost).`,
        )}</div>`
      : "";

  const commandLoopMode: CommandLoopMode =
    state.commandLoopMode === "ask" || state.commandLoopMode === "approved-scripts"
      ? state.commandLoopMode
      : "off";

  const mcpRows = validMcpServers.length
    ? validMcpServers
        .map((s) => {
          const hasTok = Boolean(state.mcpHasToken?.[s.id]);
          const accessLabel = s.access === "read" ? (en ? "Read-only auto" : "Chỉ đọc tự động") : (en ? "Ask every call" : "Hỏi mỗi lần");
          const demandLabel = s.onDemandOnly
            ? en
              ? "Power on-demand"
              : "Chỉ nạp theo Power"
            : en
              ? "Always on"
              : "Luôn nạp";
          return `<div class="wb-row wb-row-stack">
            <div class="wb-row-main">
              <div class="wb-title-row">
                <strong>${escapeHtml(s.name)}</strong>
                <span class="wb-pill">${s.enabled ? (en ? "On" : "Bật") : (en ? "Off" : "Tắt")}</span>
                <span class="wb-pill">${accessLabel}</span>
                <span class="wb-pill">${demandLabel}</span>
                ${hasTok ? `<span class="wb-pill">${en ? "Token saved" : "Đã có token"}</span>` : ""}
              </div>
              <div class="wb-muted">${escapeHtml(s.url)}</div>
            </div>
            <div class="wb-actions">
              <button type="button" class="wb-btn" data-action="toggleMcpEnabled" data-id="${escapeHtml(s.id)}">${s.enabled ? (en ? "Disable" : "Tắt") : (en ? "Enable" : "Bật")}</button>
              <button type="button" class="wb-btn" data-action="toggleMcpAccess" data-id="${escapeHtml(s.id)}">${en ? "Mode" : "Quyền"}</button>
              <button type="button" class="wb-btn" data-action="toggleMcpOnDemand" data-id="${escapeHtml(s.id)}" aria-pressed="${Boolean(s.onDemandOnly)}">${s.onDemandOnly ? (en ? "Always Load" : "Luôn nạp") : (en ? "On-Demand" : "Theo Power")}</button>
              <button type="button" class="wb-btn" data-action="setMcpToken" data-id="${escapeHtml(s.id)}">${en ? "Token" : "Đặt token"}</button>
              <button type="button" class="wb-btn" data-action="testMcp" data-id="${escapeHtml(s.id)}">${en ? "Test" : "Kiểm tra"}</button>
              <button type="button" class="wb-btn" data-action="removeMcp" data-id="${escapeHtml(s.id)}">${en ? "Remove" : "Xóa"}</button>
            </div>
          </div>`;
        })
        .join("")
    : `<div class="wb-muted">${en ? "No MCP servers configured yet." : "Chưa có MCP server nào."}</div>`;

  const evalRows = state.evalSuites.length
    ? state.evalSuites
        .map((rel, idx) => {
          const rep = state.evalReports[rel];
          const total =
            typeof rep?.total === "number" && Number.isFinite(rep.total) && rep.total >= 0
              ? Math.trunc(rep.total)
              : Array.isArray(rep?.results)
                ? rep.results.length
                : 0;
          const passed =
            typeof rep?.passed === "number" && Number.isFinite(rep.passed) && rep.passed >= 0
              ? Math.trunc(rep.passed)
              : Array.isArray(rep?.results)
                ? rep.results.filter((r) => Boolean(r?.pass)).length
                : 0;
          const passRate =
            typeof rep?.passRate === "number" && Number.isFinite(rep.passRate)
              ? Math.round(rep.passRate)
              : total > 0
                ? Math.round((passed / total) * 100)
                : 0;
          const p95LatencyMs =
            typeof rep?.p95LatencyMs === "number" && Number.isFinite(rep.p95LatencyMs) && rep.p95LatencyMs >= 0
              ? Math.round(rep.p95LatencyMs)
              : 0;
          const rawRegressions = (rep as { readonly regressions?: unknown } | undefined)?.regressions;
          const regressionCount = Array.isArray(rawRegressions)
            ? rawRegressions.length
            : typeof rawRegressions === "number" && Number.isFinite(rawRegressions) && rawRegressions >= 0
              ? Math.trunc(rawRegressions)
              : 0;
          const stats = rep
            ? `${passRate}% (${passed}/${total}) · P95 ${p95LatencyMs}ms · ${regressionCount} ${en ? "regressions" : "hồi quy"}`
            : en
              ? "Not run yet"
              : "Chưa chạy";
          const combinedWarnings = [
            ...new Set([...(state.evalWarnings?.[rel] ?? []), ...(Array.isArray(rep?.warnings) ? rep.warnings : [])]),
          ];
          const warnHtml = combinedWarnings.length
            ? `<div class="wb-warn">${escapeHtml(combinedWarnings.join(" · "))}</div>`
            : "";
          const runBtnClass = idx === 0 ? "wb-btn wb-btn-primary" : "wb-btn";
          return `<div class="wb-row">
            <div class="wb-row-main">
              <div class="wb-title-row"><strong>${escapeHtml(rel)}</strong></div>
              <div class="wb-muted">${escapeHtml(stats)}</div>
              ${warnHtml}
            </div>
            <div class="wb-actions">
              <button type="button" class="${runBtnClass}" data-action="runEval" data-path="${escapeHtml(rel)}">${en ? "Run Eval" : "Chạy Eval"}</button>
              <button type="button" class="wb-btn" data-action="exportPromptfoo" data-path="${escapeHtml(rel)}">${en ? "Export YAML" : "Xuất YAML"}</button>
            </div>
          </div>`;
        })
        .join("")
    : `<div class="wb-muted">${en ? "No .vibecode/evals/*.eval.json or promptfooconfig.yaml found." : "Chưa có tệp .vibecode/evals/*.eval.json hoặc promptfooconfig.yaml."}</div>`;

  const traceRows = state.traces.length
    ? state.traces
        .slice(0, 12)
        .map((t) => {
          const rawMode = String(t.mode || "chat").toLowerCase();
          const badge = TRACE_MODE_BADGES[rawMode]?.[en ? "en" : "vi"] ?? rawMode.toUpperCase();
          const durationMs =
            typeof t.durationMs === "number" && Number.isFinite(t.durationMs) && t.durationMs >= 0
              ? Math.round(t.durationMs)
              : 0;
          const tokTotal =
            (typeof t.totalInputTokens === "number" && Number.isFinite(t.totalInputTokens) ? t.totalInputTokens : 0) +
            (typeof t.totalOutputTokens === "number" && Number.isFinite(t.totalOutputTokens) ? t.totalOutputTokens : 0);
          const spanCount = Array.isArray(t.spans) ? t.spans.length : 0;
          const meta = `${t.status || "ok"} · ${durationMs}ms · ${tokTotal} tok · ${spanCount} spans`;
          return `<div class="wb-row">
            <div class="wb-row-main">
              <div class="wb-title-row">
                <strong>${escapeHtml(t.title || t.id)}</strong>
                <span class="wb-pill">${escapeHtml(badge)}</span>
              </div>
              <div class="wb-muted">${escapeHtml(meta)}</div>
            </div>
          </div>`;
        })
        .join("")
    : `<div class="wb-muted">${en ? "No local run traces recorded yet." : "Chưa có nhật ký chạy cục bộ nào."}</div>`;

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
<title>${title}</title>
<style nonce="${nonce}">${pageColorsCss()}
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px;
    background: var(--vscode-editor-background, var(--vb-bg));
    color: var(--vb-bright);
    font-family: var(--vscode-font-family, system-ui, sans-serif);
    font-size: 13px;
    line-height: 1.5;
  }
  .wb-wrap { max-width: 1080px; margin: 0 auto; display: grid; gap: 16px; }
  .wb-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .wb-head h1 { margin: 0; font-size: 20px; }
  .wb-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 16px; }
  .wb-card { background: var(--vb-surface); border: 1px solid var(--vb-border); border-radius: 12px; padding: 16px; display: grid; gap: 12px; align-content: start; }
  .wb-card h2 { margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px; }
  .wb-card h2 svg, .wb-head h1 svg, .wb-subhead svg, .wb-btn svg { flex-shrink: 0; }
  .wb-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px; border: 1px solid var(--vb-border); border-radius: 8px; }
  .wb-row-stack { flex-direction: column; align-items: stretch; gap: 8px; }
  .wb-row-main { min-width: 0; flex: 1 1 220px; }
  .wb-row-stack .wb-row-main { flex: 1 1 auto; width: 100%; display: flex; flex-direction: column; gap: 4px; }
  .wb-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .wb-muted { color: var(--vb-muted); font-size: 12px; overflow-wrap: anywhere; }
  .wb-warn { color: var(--vb-warn); font-size: 12px; overflow-wrap: anywhere; margin-top: 2px; }
  .wb-pill { display: inline-flex; align-items: center; white-space: nowrap; flex-shrink: 0; margin: 0; font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border); background: var(--vb-accent-soft); color: var(--vb-bright); line-height: 1.35; }
  .wb-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .wb-btn { border: 1px solid var(--vb-border); background: transparent; color: var(--vb-bright); padding: 6px 10px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; flex-shrink: 0; max-width: 100%; }
  .wb-btn:hover { border-color: var(--vb-accent); }
  .wb-btn:focus-visible, .wb-toggles input:focus-visible, .wb-select:focus-visible { outline: 2px solid var(--vb-accent); outline-offset: 2px; }
  .wb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent); color: var(--vb-on-accent); font-weight: 600; }
  .wb-toggles { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; font-size: 12.5px; }
  .wb-toggles label { display: inline-flex; align-items: flex-start; gap: 8px; cursor: pointer; line-height: 1.4; }
  .wb-toggles input[type="checkbox"] { flex-shrink: 0; margin: 2px 0 0; accent-color: var(--vb-accent); }
  .wb-field-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12.5px; }
  .wb-select { border: 1px solid var(--vb-border); background: var(--vb-field); color: var(--vb-bright); padding: 5px 8px; border-radius: 7px; font: inherit; font-size: 12px; min-width: 210px; max-width: 100%; }
  .wb-subhead { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--vb-bright); padding-top: 4px; border-top: 1px dashed var(--vb-border); }
</style>
</head>
<body>
  <main class="wb-wrap">
    <header class="wb-head">
      <div>
        <h1>${svgIcon("layers", 18)} FDE Workbench</h1>
        <div class="wb-muted">${en ? "Local-first AI Harness, Controlled MCP, Golden Dataset Evals, Run Traces & Handover." : "Bộ công cụ FDE cục bộ: AI Harness, MCP có kiểm soát, AI Eval, Run Trace & Bàn giao."}</div>
      </div>
      <div class="wb-actions">
        <button type="button" class="wb-btn" data-action="refresh">${en ? "Refresh" : "Làm mới"}</button>
        <button type="button" class="wb-btn wb-btn-primary" data-action="generateHandover">${en ? "Generate Handover Runbook" : "Xuất tài liệu bàn giao"}</button>
      </div>
    </header>

    <div class="wb-grid">
      <section class="wb-card">
        <h2>${svgIcon("puzzle", 15)} ${en ? "AI Harness & MCP Servers" : "AI Harness & Máy chủ MCP"}</h2>
        <div class="wb-toggles">
          <label><input type="checkbox" id="toggle-native" ${state.nativeTools ? "checked" : ""} /> ${en ? "Native Tool-Use Loop" : "Vòng lặp Native Tool-Use"}</label>
          <label><input type="checkbox" id="toggle-webfetch" ${state.allowWebFetch ? "checked" : ""} /> ${en ? "Read-only public HTTPS fetch (asks first)" : "Đọc docs HTTPS công khai (luôn hỏi duyệt)"}</label>
        </div>
        <div class="wb-field-row">
          <label for="select-command-loop">${en ? "Check commands inside temp copy:" : "Chạy lệnh kiểm tra trong bản sao:"}</label>
          <select id="select-command-loop" class="wb-select">
            <option value="off" ${commandLoopMode === "off" ? "selected" : ""}>${en ? "Off (no mid-turn shell)" : "Tắt (không chạy lệnh giữa lượt)"}</option>
            <option value="ask" ${commandLoopMode === "ask" ? "selected" : ""}>${en ? "Ask every command" : "Hỏi duyệt từng lệnh"}</option>
            <option value="approved-scripts" ${commandLoopMode === "approved-scripts" ? "selected" : ""}>${en ? "Approved scripts (package.json checked)" : "Lệnh đã duyệt (khớp package.json)"}</option>
          </select>
        </div>
        ${invalidMcpNotice}
        ${mcpRows}
        <div class="wb-actions">
          <button type="button" class="wb-btn wb-btn-primary" data-action="addN8nMcp">${svgIcon("plus", 12)}<span>n8n Local MCP</span></button>
          <button type="button" class="wb-btn" data-action="addMcp">${svgIcon("plus", 12)}<span>${en ? "Add MCP Server" : "Thêm máy chủ MCP"}</span></button>
        </div>
      </section>

      <section class="wb-card">
        <h2>${svgIcon("check", 15)} ${en ? "Local AI Evals (Promptfoo-compatible)" : "Kiểm thử AI cục bộ (tương thích Promptfoo)"}</h2>
        ${evalRows}
        <div class="wb-actions">
          <button type="button" class="${state.evalSuites.length === 0 ? "wb-btn wb-btn-primary" : "wb-btn"}" data-action="createSampleEval">${svgIcon("plus", 12)}<span>${en ? "Create Sample Eval" : "Tạo bộ Eval mẫu"}</span></button>
        </div>
      </section>

      <section class="wb-card">
        <h2>${svgIcon("history", 15)} ${en ? "Local Run Traces" : "Nhật ký chạy cục bộ (Run Traces)"}</h2>
        ${traceRows}
        <div class="wb-actions">
          <button type="button" class="wb-btn" data-action="clearTraces">${en ? "Clear Traces" : "Xóa nhật ký"}</button>
        </div>
      </section>

      <section class="wb-card">
        <h2>${svgIcon("layers", 15)} ${en ? "FDE Starter Packs & Team Spaces" : "Mẫu khởi tạo FDE & Không gian nhóm"}</h2>
        <div class="wb-muted">${en ? "Create a ready-to-run FDE project with Golden Datasets and workflows." : "Tạo nhanh dự án mẫu FDE kèm sẵn Golden Dataset và quy trình tự động."}</div>
        <div class="wb-actions">
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-rag-chatbot">${en ? "RAG Chatbot" : "RAG Chatbot nội bộ"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-automation-hybrid">${en ? "Hybrid Automation" : "Tự động hóa Hybrid"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-ops-portal">${en ? "Ops Portal" : "Cổng vận hành (Ops)"}</button>
        </div>
        <div class="wb-subhead">${svgIcon("globe", 13)}<span>${en ? "Self-Hosted Team Spaces (Cloudflare Workers + D1 + n8n)" : "Không gian nhóm tự chủ (Cloudflare Workers + D1 + n8n)"}</span></div>
        <div class="wb-actions">
          <button type="button" class="wb-btn" data-action="starter" data-id="team-content-planner">${en ? "Team Content & Task Space" : "Lịch nội dung & phân công nhóm"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="team-mood-board">${en ? "Team Design & Review Board" : "Bảng chốt thiết kế & phương án"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="team-event-hub">${en ? "Event & Live Q&A Hub" : "Trang sự kiện & gom câu hỏi Q&A"}</button>
        </div>
      </section>
    </div>
  </main>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById("toggle-native")?.addEventListener("change", (e) => {
      vscode.postMessage({ type: "setSetting", key: "agents.nativeTools", value: Boolean(e.target.checked) });
    });
    document.getElementById("toggle-webfetch")?.addEventListener("change", (e) => {
      vscode.postMessage({ type: "setSetting", key: "agents.allowWebFetch", value: Boolean(e.target.checked) });
    });
    document.getElementById("select-command-loop")?.addEventListener("change", (e) => {
      vscode.postMessage({ type: "setSetting", key: "agents.commandLoopMode", value: e.target.value });
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      vscode.postMessage({
        type: btn.dataset.action,
        id: btn.dataset.id,
        path: btn.dataset.path,
      });
    });
  </script>
</body>
</html>`;
}

export class FdeWorkbenchPanel implements vscode.Disposable {
  readonly #context: vscode.ExtensionContext;
  readonly #traceStore: RunTraceStore;
  readonly #evalHistory: EvalHistoryStore;
  #panel: vscode.WebviewPanel | null = null;

  constructor(context: vscode.ExtensionContext, traceStore: RunTraceStore, evalHistory: EvalHistoryStore) {
    this.#context = context;
    this.#traceStore = traceStore;
    this.#evalHistory = evalHistory;
  }

  async open(): Promise<void> {
    const lang = currentUiLanguage();
    if (this.#panel) {
      this.#panel.reveal(vscode.ViewColumn.One);
      await this.refresh();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      "vibecode.fdeWorkbench",
      "FDE Workbench",
      vscode.ViewColumn.One,
      { enableScripts: true, localResourceRoots: [] },
    );
    this.#panel = panel;
    if (this.#context.extensionUri && typeof vscode.Uri?.joinPath === "function") {
      panel.iconPath = vscode.Uri.joinPath(this.#context.extensionUri, "media", "logo.svg");
    }
    panel.onDidDispose(() => {
      if (this.#panel === panel) this.#panel = null;
    });
    panel.webview.onDidReceiveMessage((msg: Record<string, unknown>) => {
      void this.#handleMessage(msg).catch((err: unknown) => {
        void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      });
    });
    panel.webview.html = buildFdeWorkbenchHtml(await this.#collectState(), lang);
  }

  async refresh(): Promise<void> {
    if (!this.#panel) return;
    this.#panel.webview.html = buildFdeWorkbenchHtml(await this.#collectState(), currentUiLanguage());
  }

  async #collectState(): Promise<FdeWorkbenchState> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const rawMcp = cfg.get<unknown>("mcp.servers");
    const mcpServers = sanitizeMcpServers(rawMcp);
    const invalidMcpCount = Array.isArray(rawMcp) ? Math.max(0, rawMcp.length - mcpServers.length) : 0;
    const mcpHasToken: Record<string, boolean> = {};
    for (const srv of mcpServers) {
      mcpHasToken[srv.id] = Boolean(await readMcpToken(this.#context.secrets, srv.id, srv.url));
    }
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const evalSuites = root ? discoverEvalSuites(root) : [];
    const evalWarnings: Record<string, readonly string[]> = {};
    if (root) {
      for (const rel of evalSuites) {
        try {
          const { cleanRel, fullPath } = assertSafeEvalSuitePath(root, rel);
          const warnings = scanEvalSuiteHygiene(cleanRel, fs.readFileSync(fullPath, "utf8"));
          if (warnings.length > 0) evalWarnings[rel] = warnings;
        } catch {
          // Ignore unreadable entries during background state collection.
        }
      }
    }
    const rawLoop = cfg.get<string>("agents.commandLoopMode", "off");
    const commandLoopMode: CommandLoopMode =
      rawLoop === "ask" || rawLoop === "approved-scripts" ? rawLoop : "off";
    return {
      nativeTools: cfg.get<boolean>("agents.nativeTools", true),
      allowWebFetch: cfg.get<boolean>("agents.allowWebFetch", false),
      commandLoopMode,
      mcpServers,
      invalidMcpCount,
      mcpHasToken,
      evalSuites,
      evalReports: this.#evalHistory.getAll(),
      evalWarnings,
      traces: this.#traceStore.list(),
      hasWorkspace: Boolean(root),
    };
  }

  async #saveMcpServers(servers: McpServerConfig[]): Promise<void> {
    await vscode.workspace.getConfiguration("vibecode").update("mcp.servers", servers, vscode.ConfigurationTarget.Global);
    await this.refresh();
  }

  async #handleMessage(msg: Record<string, unknown>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const servers = [...sanitizeMcpServers(cfg.get<unknown>("mcp.servers"))];
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const lang = currentUiLanguage();

    switch (msg.type) {
      case "refresh":
        await this.refresh();
        return;
      case "setSetting":
        if (msg.key === "agents.nativeTools" || msg.key === "agents.allowWebFetch") {
          await cfg.update(msg.key, Boolean(msg.value), vscode.ConfigurationTarget.Global);
          await this.refresh();
        } else if (
          msg.key === "agents.commandLoopMode" &&
          (msg.value === "off" || msg.value === "ask" || msg.value === "approved-scripts")
        ) {
          await cfg.update("agents.commandLoopMode", msg.value, vscode.ConfigurationTarget.Global);
          await this.refresh();
        }
        return;
      case "addN8nMcp": {
        try {
          const preset = createN8nLocalMcpPreset(cfg.get<string>("n8n.baseUrl") || "http://127.0.0.1:5678");
          const existing = servers.find((s) => s.id === preset.id);
          if (!existing || existing.url !== preset.url) {
            await deleteMcpToken(this.#context.secrets, preset.id);
          }
          const updated: McpServerConfig = existing
            ? { ...existing, url: preset.url, enabled: true }
            : { ...preset, enabled: true };
          const next = existing
            ? servers.map((s) => (s.id === preset.id ? updated : s))
            : [...servers, updated];
          await this.#saveMcpServers(next);
        } catch (err) {
          void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      case "addMcp": {
        const name = await vscode.window.showInputBox({ title: tr("Tên máy chủ MCP"), prompt: tr("VD: Internal Docs MCP") });
        if (!name?.trim()) return;
        const rawUrl = await vscode.window.showInputBox({ title: tr("Địa chỉ MCP (HTTPS hoặc localhost)"), value: "https://" });
        if (!rawUrl?.trim()) return;
        try {
          const parsed = parseMcpServerUrl(rawUrl);
          const latestServers = sanitizeMcpServers(
            vscode.workspace.getConfiguration("vibecode").get<unknown>("mcp.servers"),
          );
          const baseId =
            name
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "")
              .slice(0, 24) || "mcp";
          const used = new Set(latestServers.map((s) => s.id));
          let id = baseId;
          let suffix = 2;
          while (used.has(id)) {
            id = `${baseId}-${suffix++}`;
          }
          await deleteMcpToken(this.#context.secrets, id);
          await this.#saveMcpServers([
            ...latestServers,
            { id, name: name.trim(), url: parsed.toString(), enabled: true, access: "ask" },
          ]);
        } catch (err) {
          void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      case "toggleMcpEnabled":
        await this.#saveMcpServers(servers.map((s) => (s.id === msg.id ? { ...s, enabled: !s.enabled } : s)));
        return;
      case "toggleMcpAccess":
        await this.#saveMcpServers(
          servers.map((s) => (s.id === msg.id ? { ...s, access: s.access === "read" ? "ask" : "read" } : s)),
        );
        return;
      case "toggleMcpOnDemand":
        await this.#saveMcpServers(
          servers.map((s) =>
            s.id === msg.id
              ? s.onDemandOnly
                ? (({ onDemandOnly: _drop, ...rest }) => rest)(s)
                : { ...s, onDemandOnly: true }
              : s,
          ),
        );
        return;
      case "setMcpToken": {
        const srv = servers.find((s) => s.id === msg.id);
        if (!srv) return;
        const token = await vscode.window.showInputBox({ title: tr`Nhập Bearer token cho ${srv.name}`, password: true });
        if (token === undefined) return;
        const latestServers = sanitizeMcpServers(
          vscode.workspace.getConfiguration("vibecode").get<unknown>("mcp.servers"),
        );
        const current = latestServers.find((s) => s.id === srv.id);
        if (!current || current.url !== srv.url) {
          await this.refresh();
          return;
        }
        await saveMcpToken(this.#context.secrets, current.id, current.url, token);
        await this.refresh();
        return;
      }
      case "testMcp": {
        const srv = servers.find((s) => s.id === msg.id);
        if (!srv) return;
        try {
          const token = await readMcpToken(this.#context.secrets, srv.id, srv.url);
          const tools = await listMcpTools(srv, token);
          void vscode.window.showInformationMessage(tr`MCP "${srv.name}" hoạt động (${tools.length} công cụ).`);
        } catch (err) {
          void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      case "removeMcp":
        if (typeof msg.id === "string" && msg.id) {
          await deleteMcpToken(this.#context.secrets, msg.id);
          await this.#saveMcpServers(servers.filter((s) => s.id !== msg.id));
        }
        return;
      case "clearTraces":
        await this.#traceStore.clear();
        await this.refresh();
        return;
      case "createSampleEval": {
        if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
        if (vscode.workspace.isTrusted === false) {
          return void vscode.window.showWarningMessage(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
        }
        try {
          const rel = ".vibecode/evals/sample.eval.json";
          const written = await createProjectFiles([{ path: rel, content: createSampleEvalSuiteJson(lang) }]);
          if (!written || (written.written.length === 0 && written.kept.length === 0)) return;
          const targetFile = path.join(root, rel);
          if (fs.existsSync(targetFile)) {
            await vscode.window.showTextDocument(vscode.Uri.file(targetFile));
          }
          await this.refresh();
        } catch (err) {
          void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      case "runEval": {
        if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
        if (typeof msg.path !== "string") return;
        await vscode.commands.executeCommand("vibecode.runEvals", msg.path);
        await this.refresh();
        return;
      }
      case "exportPromptfoo": {
        if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
        if (vscode.workspace.isTrusted === false) {
          return void vscode.window.showWarningMessage(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
        }
        if (typeof msg.path !== "string") return;
        try {
          const { cleanRel, fullPath } = assertSafeEvalSuitePath(root, msg.path);
          const raw = fs.readFileSync(fullPath, "utf8");
          const suite = parseEvalSuiteContent(raw, cleanRel);
          const outRel = "promptfooconfig.yaml";
          const written = await createProjectFiles([{ path: outRel, content: exportToPromptfooYaml(suite) }]);
          if (!written || (written.written.length === 0 && written.kept.length === 0)) return;
          const outPath = path.join(root, outRel);
          if (fs.existsSync(outPath)) {
            await vscode.window.showTextDocument(vscode.Uri.file(outPath));
          }
          await this.refresh();
        } catch (err) {
          void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      case "generateHandover":
        await vscode.commands.executeCommand("vibecode.generateHandover");
        return;
      case "starter":
        if (typeof msg.id === "string") {
          await vscode.commands.executeCommand("vibecode.createFromTemplate", msg.id);
        }
        return;
    }
  }

  dispose(): void {
    this.#panel?.dispose();
  }
}

function assertSafeEvalSuitePath(root: string, relPath: string): { cleanRel: string; fullPath: string } {
  const cleanRel = sanitizeRelativeWorkspacePath(relPath.replaceAll("\\", "/"));
  if (!cleanRel || isSecretFile(cleanRel)) {
    throw new Error(tr`Đã chặn đường dẫn không an toàn: "${relPath}"`);
  }
  const realRoot = fs.realpathSync(root);
  let current = realRoot;
  for (const seg of cleanRel.split("/")) {
    current = path.join(current, seg);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new Error(tr`Không cho phép truy cập qua liên kết: ${cleanRel}`);
    }
  }
  return { cleanRel, fullPath: current };
}

export async function runEvalSuiteFromWorkspace(
  root: string,
  relPath: string,
  history: EvalHistoryStore,
  runTarget: Parameters<typeof runEvalSuite>[1]["runTarget"],
  signal?: AbortSignal,
  extra?: {
    readonly judgeFn?: EvalJudgeFn;
    readonly traceStore?: RunTraceStore;
    readonly inputTokens?: () => number;
    readonly outputTokens?: () => number;
    readonly unattended?: boolean;
    readonly confirmHygieneWarnings?: (warnings: readonly string[], relPath: string) => Promise<boolean>;
  },
) {
  if (vscode.workspace.isTrusted === false) {
    throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
  }
  const { cleanRel, fullPath } = assertSafeEvalSuitePath(root, relPath);
  const raw = fs.readFileSync(fullPath, "utf8");
  const warnings = scanEvalSuiteHygiene(cleanRel, raw);
  const suite = parseEvalSuiteContent(raw, cleanRel);
  if (warnings.length > 0) {
    if (extra?.unattended) {
      throw new Error(tr`Đã chặn chạy tự động Eval "${cleanRel}" vì có cảnh báo dữ liệu nhạy cảm.`);
    }
    let approved = false;
    if (extra?.confirmHygieneWarnings) {
      approved = await extra.confirmHygieneWarnings(warnings, cleanRel);
    } else {
      const runAnywayBtn = tr("Vẫn chạy");
      const answer = await vscode.window.showWarningMessage(
        tr`Bộ Eval "${cleanRel}" có cảnh báo dữ liệu nhạy cảm. Vẫn gửi tới AI?`,
        { modal: true, detail: warnings.join("\n") },
        runAnywayBtn,
      );
      approved = answer === runAnywayBtn;
    }
    if (!approved) {
      throw new Error(tr("Đã hủy chạy Eval do cảnh báo dữ liệu nhạy cảm."));
    }
  }
  const collector = extra?.traceStore ? new RunTraceCollector("eval", `${suite.name} (${cleanRel})`) : null;
  const report = await runEvalSuite(suite, {
    runTarget,
    judgeFn: extra?.judgeFn,
    previousReport: history.getLatest(cleanRel),
    warnings,
    signal,
  });
  await history.save(report);
  if (collector && extra?.traceStore) {
    for (const r of report.results) {
      collector.addSpan({
        tool: "eval_case",
        target: r.id,
        durationMs: r.latencyMs,
        status: r.pass ? "ok" : "error",
      });
    }
    collector.addUsage(extra.inputTokens?.() ?? 0, extra.outputTokens?.() ?? 0, report.totalCostUsd);
    try {
      await extra.traceStore.save(
        collector.finish(signal?.aborted ? "cancelled" : report.failed === 0 ? "ok" : "failed"),
      );
    } catch {
      // Preserve completed EvalRunReport even if trace storage fails.
    }
  }
  return report;
}

export { generateHandoverRunbook };
