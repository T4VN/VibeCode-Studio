import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { tr } from "@vibecode/deployers";
import { escapeHtml } from "@vibecode/studio-ui";
import {
  createN8nLocalMcpPreset,
  listMcpTools,
  parseMcpServerUrl,
  readMcpToken,
  saveMcpToken,
  type McpServerConfig,
} from "../agents/mcp-client.ts";
import { RunTraceStore, type RunTraceRecord } from "../agents/run-trace.ts";
import {
  EvalHistoryStore,
  createSampleEvalSuiteJson,
  discoverEvalSuites,
  exportToPromptfooYaml,
  parseEvalSuiteContent,
  runEvalSuite,
  scanEvalSuiteHygiene,
  type EvalRunReport,
} from "../evals/eval-runner.ts";
import { currentUiLanguage, type UiLanguage } from "../i18n.ts";
import { createProjectFiles } from "../diff-apply.ts";
import { pageColorsCss, svgIcon } from "../webview-ui-kit.ts";
import { generateHandoverRunbook } from "./handover.ts";

export interface FdeWorkbenchState {
  readonly nativeTools: boolean;
  readonly allowWebFetch: boolean;
  readonly mcpServers: readonly McpServerConfig[];
  readonly mcpHasToken: Readonly<Record<string, boolean>>;
  readonly evalSuites: readonly string[];
  readonly evalReports: Readonly<Record<string, EvalRunReport>>;
  readonly traces: readonly RunTraceRecord[];
  readonly hasWorkspace: boolean;
}

export function buildFdeWorkbenchHtml(state: FdeWorkbenchState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const nonce = randomBytes(16).toString("hex");
  const title = en ? "FDE Workbench" : "FDE Workbench";

  const mcpRows = state.mcpServers.length
    ? state.mcpServers
        .map((s) => {
          const hasTok = Boolean(state.mcpHasToken[s.id]);
          const accessLabel = s.access === "read" ? (en ? "Read-only auto" : "Chỉ đọc tự động") : (en ? "Ask every call" : "Hỏi mỗi lần");
          return `<div class="wb-row">
            <div class="wb-row-main">
              <strong>${escapeHtml(s.name)}</strong>
              <span class="wb-pill">${s.enabled ? (en ? "On" : "Bật") : (en ? "Off" : "Tắt")}</span>
              <span class="wb-pill">${accessLabel}</span>
              ${hasTok ? `<span class="wb-pill">${en ? "Token saved" : "Đã có token"}</span>` : ""}
              <div class="wb-muted">${escapeHtml(s.url)}</div>
            </div>
            <div class="wb-actions">
              <button type="button" class="wb-btn" data-action="toggleMcpEnabled" data-id="${escapeHtml(s.id)}">${s.enabled ? (en ? "Disable" : "Tắt") : (en ? "Enable" : "Bật")}</button>
              <button type="button" class="wb-btn" data-action="toggleMcpAccess" data-id="${escapeHtml(s.id)}">${en ? "Mode" : "Quyền"}</button>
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
        .map((rel) => {
          const rep = state.evalReports[rel];
          const stats = rep
            ? `${rep.passRate}% (${rep.passed}/${rep.total}) · P95 ${rep.p95LatencyMs}ms · ${rep.regressions.length} ${en ? "regressions" : "hồi quy"}`
            : en
              ? "Not run yet"
              : "Chưa chạy";
          return `<div class="wb-row">
            <div class="wb-row-main">
              <strong>${escapeHtml(rel)}</strong>
              <div class="wb-muted">${escapeHtml(stats)}</div>
            </div>
            <div class="wb-actions">
              <button type="button" class="wb-btn wb-btn-primary" data-action="runEval" data-path="${escapeHtml(rel)}">${en ? "Run Eval" : "Chạy Eval"}</button>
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
          const meta = `${t.mode.toUpperCase()} · ${t.status} · ${t.durationMs}ms · ${t.totalInputTokens + t.totalOutputTokens} tok · ${t.spans.length} spans`;
          return `<div class="wb-row">
            <div class="wb-row-main">
              <strong>${escapeHtml(t.title || t.id)}</strong>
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
  .wb-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px; border: 1px solid var(--vb-border); border-radius: 8px; }
  .wb-row-main { min-width: 0; flex: 1; }
  .wb-muted { color: var(--vb-muted); font-size: 12px; word-break: break-word; }
  .wb-pill { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--vb-border); background: var(--vb-accent-soft); color: var(--vb-bright); margin-left: 4px; }
  .wb-actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .wb-btn { border: 1px solid var(--vb-border); background: transparent; color: var(--vb-bright); padding: 6px 10px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 12px; }
  .wb-btn:hover { border-color: var(--vb-accent); }
  .wb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent); color: var(--vb-on-accent); font-weight: 600; }
  .wb-toggles { display: flex; gap: 16px; flex-wrap: wrap; font-size: 12.5px; }
  .wb-toggles label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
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
        ${mcpRows}
        <div class="wb-actions">
          <button type="button" class="wb-btn wb-btn-primary" data-action="addN8nMcp">+ n8n Local MCP</button>
          <button type="button" class="wb-btn" data-action="addMcp">${en ? "+ Add MCP Server" : "+ Thêm máy chủ MCP"}</button>
        </div>
      </section>

      <section class="wb-card">
        <h2>${svgIcon("check", 15)} ${en ? "Local AI Evals (Promptfoo-compatible)" : "Kiểm thử AI cục bộ (tương thích Promptfoo)"}</h2>
        ${evalRows}
        <div class="wb-actions">
          <button type="button" class="wb-btn" data-action="createSampleEval">${en ? "+ Create Sample Eval" : "+ Tạo bộ Eval mẫu"}</button>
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
        <h2>${svgIcon("layers", 15)} ${en ? "FDE Starter Packs" : "Mẫu khởi tạo FDE"}</h2>
        <div class="wb-muted">${en ? "Create a ready-to-run FDE project with Golden Datasets and workflows." : "Tạo nhanh dự án mẫu FDE kèm sẵn Golden Dataset và quy trình tự động."}</div>
        <div class="wb-actions">
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-rag-chatbot">${en ? "RAG Chatbot" : "RAG Chatbot nội bộ"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-automation-hybrid">${en ? "Hybrid Automation" : "Tự động hóa Hybrid"}</button>
          <button type="button" class="wb-btn" data-action="starter" data-id="fde-ops-portal">${en ? "Ops Portal" : "Cổng vận hành (Ops)"}</button>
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
    panel.webview.onDidReceiveMessage((msg: Record<string, unknown>) => void this.#handleMessage(msg));
    panel.webview.html = buildFdeWorkbenchHtml(await this.#collectState(), lang);
  }

  async refresh(): Promise<void> {
    if (!this.#panel) return;
    this.#panel.webview.html = buildFdeWorkbenchHtml(await this.#collectState(), currentUiLanguage());
  }

  async #collectState(): Promise<FdeWorkbenchState> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const mcpServers = (cfg.get<McpServerConfig[]>("mcp.servers") ?? []).filter((s) => s && typeof s.id === "string");
    const mcpHasToken: Record<string, boolean> = {};
    for (const srv of mcpServers) {
      mcpHasToken[srv.id] = Boolean(await readMcpToken(this.#context.secrets, srv.id, srv.url));
    }
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return {
      nativeTools: cfg.get<boolean>("agents.nativeTools", true),
      allowWebFetch: cfg.get<boolean>("agents.allowWebFetch", false),
      mcpServers,
      mcpHasToken,
      evalSuites: root ? discoverEvalSuites(root) : [],
      evalReports: this.#evalHistory.getAll(),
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
    const servers = [...(cfg.get<McpServerConfig[]>("mcp.servers") ?? [])];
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
        }
        return;
      case "addN8nMcp": {
        const preset = createN8nLocalMcpPreset(cfg.get<string>("n8n.baseUrl") || "http://127.0.0.1:5678");
        const next = [...servers.filter((s) => s.id !== preset.id), { ...preset, enabled: true }];
        await this.#saveMcpServers(next);
        return;
      }
      case "addMcp": {
        const name = await vscode.window.showInputBox({ title: tr("Tên máy chủ MCP"), prompt: "VD: Internal Docs MCP" });
        if (!name?.trim()) return;
        const rawUrl = await vscode.window.showInputBox({ title: tr("Địa chỉ MCP (HTTPS hoặc localhost)"), value: "https://" });
        if (!rawUrl?.trim()) return;
        try {
          const parsed = parseMcpServerUrl(rawUrl);
          const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || `mcp-${Date.now()}`;
          await this.#saveMcpServers([...servers, { id, name: name.trim(), url: parsed.toString(), enabled: true, access: "ask" }]);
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
      case "setMcpToken": {
        const srv = servers.find((s) => s.id === msg.id);
        if (!srv) return;
        const token = await vscode.window.showInputBox({ title: tr`Nhập Bearer token cho ${srv.name}`, password: true });
        if (token === undefined) return;
        await saveMcpToken(this.#context.secrets, srv.id, srv.url, token);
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
        await this.#saveMcpServers(servers.filter((s) => s.id !== msg.id));
        return;
      case "clearTraces":
        await this.#traceStore.clear();
        await this.refresh();
        return;
      case "createSampleEval": {
        if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
        const rel = ".vibecode/evals/sample.eval.json";
        const written = await createProjectFiles([{ path: rel, content: createSampleEvalSuiteJson(lang) }]);
        if (!written) return;
        await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, rel)));
        await this.refresh();
        return;
      }
      case "runEval": {
        if (!root || typeof msg.path !== "string") return;
        await vscode.commands.executeCommand("vibecode.runEvals", msg.path);
        await this.refresh();
        return;
      }
      case "exportPromptfoo": {
        if (!root || typeof msg.path !== "string") return;
        const raw = fs.readFileSync(path.join(root, msg.path), "utf8");
        const suite = parseEvalSuiteContent(raw, msg.path);
        const outRel = "promptfooconfig.yaml";
        const written = await createProjectFiles([{ path: outRel, content: exportToPromptfooYaml(suite) }]);
        if (!written) return;
        await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, outRel)));
        await this.refresh();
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

export async function runEvalSuiteFromWorkspace(
  root: string,
  relPath: string,
  history: EvalHistoryStore,
  runTarget: Parameters<typeof runEvalSuite>[1]["runTarget"],
  signal?: AbortSignal,
) {
  const fullPath = path.join(root, relPath);
  const raw = fs.readFileSync(fullPath, "utf8");
  const warnings = scanEvalSuiteHygiene(relPath, raw);
  const suite = parseEvalSuiteContent(raw, relPath);
  const report = await runEvalSuite(suite, {
    runTarget,
    previousReport: history.getLatest(relPath),
    warnings,
    signal,
  });
  await history.save(report);
  return report;
}

export { generateHandoverRunbook };
