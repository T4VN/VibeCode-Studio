import type { AiProviderId, IdePersona, VirtualFile } from "@vibecode/studio-ui";
import {
  escapeHtml,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  svgIcon,
} from "./webview-ui-kit.ts";

export type SidebarTabId = "vibe" | "spec" | "deploy" | "settings";

export interface SidebarChatMessage {
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly files?: readonly VirtualFile[];
}

export interface SidebarEcosystemRow {
  readonly id: string;
  readonly label: string;
  readonly pack: string;
  readonly installed: boolean;
}

export interface SidebarWebviewState {
  readonly activeTab: SidebarTabId;
  readonly persona: IdePersona;
  readonly provider: AiProviderId;
  readonly model: string;
  readonly customBaseUrl: string;
  readonly userLabel: string | null;
  readonly configuredProviders: readonly AiProviderId[];
  readonly activeFilePath: string | null;
  readonly gitSummary: string;
  readonly diagnosticCount: number;
  readonly messages: readonly SidebarChatMessage[];
  readonly ecosystem: readonly SidebarEcosystemRow[];
  readonly isBusy: boolean;
  readonly strixOptIn?: boolean;
}

export function buildSidebarHtml(state: SidebarWebviewState): string {
  const tabBtn = (
    id: SidebarTabId,
    icon: "sparkle" | "layers" | "play" | "settings",
    label: string,
  ) =>
    `<button type="button" class="vb-tab ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
      ${svgIcon(icon, 13)}
      <span>${label}</span>
    </button>`;

  const hasConversation = state.messages.some((m) => m.role === "user" || m.role === "assistant");
  const firstUserMsg = state.messages.find((m) => m.role === "user")?.text ?? "";
  const taskTitle = firstUserMsg
    ? firstUserMsg.length > 30
      ? `${firstUserMsg.slice(0, 30)}…`
      : firstUserMsg
    : state.activeTab === "spec"
      ? "Kiro Spec Planner"
      : "Vibecode Agent";

  const chatHtml = state.messages
    .map((msg, msgIdx) => {
      if (msg.role === "user") {
        return `<div class="vb-msg vb-msg-user"><div class="vb-plain-body">${escapeHtml(msg.text)}</div></div>`;
      }

      const fileCount = msg.files?.length ?? 0;
      const editCardHtml =
        fileCount > 0
          ? `<div class="vb-edit-card">
              <div class="vb-edit-head">
                <span style="display:inline-flex;align-items:center;gap:5px;font-weight:600;color:#f4f4f5;">
                  ${svgIcon("sparkle", 12)}
                  <span>Proposed edit (${fileCount} file${fileCount > 1 ? "s" : ""})</span>
                </span>
                ${
                  fileCount > 1
                    ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyAll" data-msg="${msgIdx}">Apply All (${fileCount})</button>`
                    : `<span class="vb-blue-tag">Ready</span>`
                }
              </div>
              <div class="vb-edit-body">
                ${(msg.files ?? [])
                  .map(
                    (f, fileIdx) => `<div class="vb-file-card">
                      <div class="vb-file-info">
                        ${renderFileTypeBadge(f.path)}
                        <span class="vb-file-path">${escapeHtml(f.path)}</span>
                      </div>
                      <div class="vb-file-actions">
                        <button type="button" class="vb-btn-sm" data-action="diffFile" data-msg="${msgIdx}" data-file="${fileIdx}">Raw Diff</button>
                        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyFile" data-msg="${msgIdx}" data-file="${fileIdx}">✓ Apply</button>
                      </div>
                    </div>`,
                  )
                  .join("")}
              </div>
            </div>`
          : "";

      const bodyHtml =
        msg.role === "assistant"
          ? renderRichChatMarkdown(msg.text)
          : `<div class="vb-plain-body">${escapeHtml(msg.text)}</div>`;

      return `<div class="vb-msg vb-msg-${msg.role}">
        ${editCardHtml}
        <div class="vb-msg-body">${bodyHtml}</div>
      </div>`;
    })
    .join("");

  const heroWelcome = `<div class="vb-steps-card">
      <div class="vb-step done"><span class="vb-step-dot ok">✓</span><span>Workspace synced (${escapeHtml(state.gitSummary)})</span></div>
      <div class="vb-step done"><span class="vb-step-dot ok">✓</span><span>Diagnostics tracked (${state.diagnosticCount} diagnostic(s))</span></div>
      <div class="vb-step"><span class="vb-step-dot">○</span><span>Ready for ${state.persona === "teach" ? "Teach Mode" : "Vibe / Dev"} prompts</span></div>
    </div>
    <div class="vb-hero">
      <div class="vb-hero-title">Vibecode AI Agent</div>
      <div class="vb-hero-sub">${
        state.persona === "teach"
          ? "Teach Mode: step-by-step explanations and guided code reviews."
          : "Zero-Backend BYOK: fast diffs, F5 debug configs, and Cloudflare deploys."
      }</div>
      <div class="vb-quick-list">
        <button type="button" class="vb-quick-card" data-quick-prompt="Explain and review the active file line-by-line.">
          ${svgIcon("code", 13)}
          <span>Explain &amp; Review Active File</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="Fix all current workspace diagnostics cleanly.">
          ${svgIcon("bug", 13)}
          <span>Fix Workspace Diagnostics</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="Generate comprehensive unit tests for the active file.">
          ${svgIcon("check", 13)}
          <span>Generate Unit Tests</span>
        </button>
      </div>
    </div>`;

  const ecoRows = state.ecosystem
    .map(
      (ext) => `<div class="vb-eco-row">
        <div style="min-width:0;">
          <div class="vb-eco-name">${escapeHtml(ext.label)}</div>
          <div class="vb-eco-id">${escapeHtml(ext.id)}</div>
        </div>
        ${
          ext.installed
            ? `<span class="vb-pill vb-pill-ok">Installed</span>`
            : `<button type="button" class="vb-pill vb-pill-warn vb-pill-action" data-action="installSingleExt" data-ext-id="${escapeHtml(ext.id)}">Install</button>`
        }
      </div>`,
    )
    .join("");

  const isChatTab = state.activeTab === "vibe" || state.activeTab === "spec";
  const nonce = crypto.randomUUID().replaceAll("-", "");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data: https:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      color-scheme: light dark;
      --vb-bg: var(--vscode-sideBar-background, #1c1c1f);
      --vb-surface: #26262b;
      --vb-surface-soft: #212126;
      --vb-border: rgba(255, 255, 255, 0.085);
      --vb-border-strong: rgba(255, 255, 255, 0.14);
      --vb-accent: #2f81f7;
      --vb-accent-hover: #4493f8;
      --vb-accent-border: rgba(47, 129, 247, 0.42);
      --vb-text: var(--vscode-foreground, #d4d4d8);
      --vb-bright: #f4f4f5;
      --vb-muted: var(--vscode-descriptionForeground, #8e8e93);
      --vb-ok: #3fb950;
    }
    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(161,161,170,0.22); border-radius: 999px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(161,161,170,0.4); }
    body {
      margin: 0;
      padding: 0;
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif);
      font-size: var(--vscode-font-size, 13px);
      color: var(--vb-text);
      background: var(--vb-bg);
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .vb-header {
      height: 36px;
      padding: 0 10px;
      border-bottom: 1px solid var(--vb-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .vb-brand {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
      font-size: 12.5px;
      color: var(--vb-bright);
      min-width: 0;
    }
    .vb-brand-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-icon-btn {
      width: 25px;
      height: 25px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-icon-btn:hover { background: rgba(255,255,255,0.06); color: var(--vb-bright); }
    .vb-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      border-bottom: 1px solid var(--vb-border);
      background: var(--vb-bg);
    }
    .vb-tab {
      padding: 7px 4px;
      background: transparent;
      border: 0;
      border-bottom: 2px solid transparent;
      color: var(--vb-muted);
      cursor: pointer;
      font-size: 11px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    .vb-tab:hover { color: var(--vb-bright); }
    .vb-tab.active {
      color: var(--vb-bright);
      border-bottom-color: var(--vb-accent);
    }
    .vb-content {
      flex: 1;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .vb-steps-card {
      padding: 9px 11px;
      border-radius: 10px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 11.5px;
      color: var(--vb-muted);
    }
    .vb-step { display: flex; align-items: center; gap: 7px; }
    .vb-step.done { color: var(--vb-text); }
    .vb-step-dot { font-size: 11px; color: var(--vb-muted); }
    .vb-step-dot.ok { color: var(--vb-ok); font-weight: 700; }
    .vb-hero {
      padding: 12px;
      border-radius: 11px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vb-hero-title { font-weight: 600; font-size: 13px; color: var(--vb-bright); }
    .vb-hero-sub { font-size: 11.5px; color: var(--vb-muted); line-height: 1.48; }
    .vb-quick-list { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .vb-quick-card {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface);
      color: var(--vb-text);
      cursor: pointer;
      font-size: 12px;
      text-align: left;
    }
    .vb-quick-card:hover { border-color: var(--vb-accent-border); color: var(--vb-bright); }
    .vb-msg { font-size: 12.5px; line-height: 1.55; }
    .vb-msg-user {
      align-self: flex-end;
      max-width: 88%;
      padding: 8px 11px;
      border-radius: 12px;
      background: var(--vb-surface);
      border: 1px solid var(--vb-border-strong);
      color: var(--vb-bright);
    }
    .vb-msg-assistant, .vb-msg-system {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vb-edit-card {
      border-radius: 10px;
      border: 1px solid var(--vb-accent-border);
      background: var(--vb-surface-soft);
      overflow: hidden;
    }
    .vb-edit-head {
      padding: 7px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11.5px;
      background: rgba(47, 129, 247, 0.08);
      border-bottom: 1px solid var(--vb-border);
    }
    .vb-blue-tag {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 999px;
      background: rgba(47, 129, 247, 0.16);
      color: #60a5fa;
    }
    .vb-edit-body {
      padding: 7px 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vb-plain-body { white-space: pre-wrap; word-break: break-word; line-height: 1.5; font-size: 12px; }
    .vb-md-p { margin: 0 0 6px; line-height: 1.52; font-size: 12.2px; }
    .vb-md-p:last-child { margin-bottom: 0; }
    .vb-md-h, .vb-md-h4 { margin: 6px 0 4px; font-size: 12.5px; font-weight: 600; color: var(--vb-bright); }
    .vb-md-list { margin: 4px 0 6px; padding-left: 16px; font-size: 12px; line-height: 1.5; }
    .vb-md-inline, .vb-inline-code {
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--vb-surface);
      color: #60a5fa;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
    }
    .vb-md-codeblock {
      margin: 6px 0;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--vb-border);
      background: #141416;
    }
    .vb-md-codehead {
      padding: 4px 8px;
      font-size: 10px;
      text-transform: uppercase;
      color: var(--vb-muted);
      background: rgba(255,255,255,0.03);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .vb-md-copy, .vb-copy-btn {
      background: transparent;
      border: 0;
      color: var(--vb-accent);
      cursor: pointer;
      font-size: 10px;
      font-weight: 600;
    }
    .vb-md-codeblock pre {
      margin: 0;
      padding: 8px;
      overflow-x: auto;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
      line-height: 1.45;
    }
    .vb-file-card {
      padding: 6px 8px;
      border-radius: 7px;
      background: rgba(0, 0, 0, 0.2);
      border-left: 3px solid var(--vb-ok);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .vb-file-info { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .vb-file-badge, .vb-ftype {
      font-size: 9px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid rgba(255,255,255,0.14);
      flex-shrink: 0;
    }
    .vb-file-path {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-file-actions { display: flex; gap: 4px; flex-shrink: 0; }
    .vb-btn, .vb-btn-sm {
      border: 1px solid var(--vb-border);
      border-radius: 6px;
      background: var(--vb-surface);
      color: var(--vb-text);
      cursor: pointer;
      font-size: 12px;
      padding: 7px 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .vb-btn:hover, .vb-btn-sm:hover { border-color: var(--vb-border-strong); color: var(--vb-bright); }
    .vb-btn-sm { padding: 3px 8px; font-size: 11px; }
    .vb-btn-primary {
      background: var(--vb-accent);
      border-color: var(--vb-accent);
      color: #ffffff;
      font-weight: 600;
    }
    .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
    .vb-card {
      padding: 10px;
      border-radius: 10px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vb-card-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--vb-muted);
    }
    .vb-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .vb-eco-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 9px;
      border-radius: 8px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      gap: 8px;
    }
    .vb-eco-name { font-size: 12px; font-weight: 600; color: var(--vb-bright); }
    .vb-eco-id { font-size: 10px; color: var(--vb-muted); }
    .vb-pill {
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 999px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .vb-pill-ok { background: rgba(63,185,80,0.16); color: #3fb950; }
    .vb-pill-warn { background: rgba(47,129,247,0.16); color: #60a5fa; }
    .vb-pill-action { border: 0; cursor: pointer; }
    .vb-composer-wrap { padding: 4px 10px 10px; }
    .vb-composer {
      border-radius: 13px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-surface);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.22);
    }
    .vb-composer:focus-within { border-color: var(--vb-accent-border); }
    .vb-ctx-row { display: flex; flex-wrap: wrap; gap: 4px; }
    .vb-ctx-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 10.5px;
      color: var(--vb-muted);
      border: 1px solid var(--vb-border);
      background: rgba(255,255,255,0.03);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-composer textarea {
      width: 100%;
      border: 0;
      outline: none;
      resize: none;
      background: transparent;
      color: var(--vb-bright);
      font-family: inherit;
      font-size: 12.5px;
      line-height: 1.46;
    }
    .vb-composer-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .vb-model-badge {
      font-size: 11px;
      color: var(--vb-muted);
      padding: 2px 6px;
      border-radius: 5px;
    }
    .vb-mode-btn {
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      font-size: 11px;
      font-weight: 500;
      padding: 3px 6px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .vb-mode-btn:hover { background: rgba(255,255,255,0.06); color: var(--vb-bright); }
    .vb-send-btn {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      border: 0;
      background: var(--vb-accent);
      color: #ffffff;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-send-btn:hover { background: var(--vb-accent-hover); }
    input, select {
      width: 100%;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid var(--vb-border-strong);
      background: #161618;
      color: var(--vb-bright);
      font-family: inherit;
      font-size: 12px;
    }
    label { font-size: 11px; color: var(--vb-muted); display: block; margin-bottom: 3px; }
  </style>
</head>
<body>
  <div class="vb-header">
    <div class="vb-brand">
      <span style="color:var(--vb-accent);display:inline-flex;">${svgIcon("sparkle", 13)}</span>
      <span class="vb-brand-title">${escapeHtml(taskTitle)}</span>
    </div>
    <div style="display:flex;align-items:center;gap:4px;">
      ${
        isChatTab
          ? `<button type="button" class="vb-icon-btn" data-action="clearChat" title="New Chat">${svgIcon("plus", 14)}</button>`
          : ""
      }
    </div>
  </div>

  <div class="vb-tabs">
    ${tabBtn("vibe", "sparkle", "Agent")}
    ${tabBtn("spec", "layers", "Specs")}
    ${tabBtn("deploy", "play", "Deploy")}
    ${tabBtn("settings", "settings", "Settings")}
  </div>

  <div class="vb-content vb-chat-stream">
    ${
      isChatTab
        ? `${
            state.activeTab === "spec"
              ? `<button type="button" class="vb-btn" data-action="newKiroSpec">${svgIcon("plus", 14)}<span>Create Kiro Spec (.vibecode/specs)</span></button>`
              : ""
          }
          ${hasConversation ? chatHtml : `${heroWelcome}${chatHtml}`}`
        : state.activeTab === "deploy"
          ? `<div class="vb-card">
              <div class="vb-card-title">Debugging &amp; Git</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="autoDebug">${svgIcon("bug", 14)}<span>Auto-Configure F5</span></button>
                <button type="button" class="vb-btn" data-action="startDebug">${svgIcon("play", 14)}<span>Start F5</span></button>
              </div>
              <button type="button" class="vb-btn" data-action="generateCommitMessage">${svgIcon("git", 14)}<span>AI Git Commit</span></button>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">Cloudflare &amp; Web</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="livePreview">${svgIcon("globe", 14)}<span>Live Preview</span></button>
                <button type="button" class="vb-btn" data-action="cfDev">${svgIcon("cloud", 14)}<span>cf dev</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="cfDeploy">${svgIcon("cloud", 14)}<span>cf deploy</span></button>
                <button type="button" class="vb-btn" data-action="scaffoldCf">${svgIcon("layers", 14)}<span>Scaffold CF-ViCode</span></button>
              </div>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">Strix Security (Opt-In · 0 Token Default)</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="strixLocalSast">${svgIcon("check", 14)}<span>Local SAST (0 Token)</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="strixCliScan">${svgIcon("bug", 14)}<span>Run Strix CLI</span></button>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
              <span class="vb-card-title">VS Code Ecosystem</span>
              <button type="button" class="vb-btn-sm" data-action="installPack">Install Missing</button>
            </div>
            ${ecoRows}`
          : `<div class="vb-card">
              <div class="vb-card-title">T4VN Account (account.t4vn.com)</div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <span style="font-size:12px;">${escapeHtml(state.userLabel ?? "Not signed in")}</span>
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="${state.userLabel ? "logout" : "login"}">${state.userLabel ? "Sign Out" : "Sign In (T4VN)"}</button>
              </div>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">Zero-Backend BYOK AI</div>
              <div>
                <label for="vb-provider">AI Provider</label>
                <select id="vb-provider">
                  <option value="gemini" ${state.provider === "gemini" ? "selected" : ""}>Google Gemini</option>
                  <option value="openai" ${state.provider === "openai" ? "selected" : ""}>OpenAI</option>
                  <option value="claude" ${state.provider === "claude" ? "selected" : ""}>Anthropic Claude</option>
                  <option value="custom" ${state.provider === "custom" ? "selected" : ""}>Custom / Ollama</option>
                </select>
              </div>
              <div>
                <label for="vb-model">Model ID</label>
                <input id="vb-model" value="${escapeHtml(state.model)}" />
              </div>
              <div>
                <label for="vb-baseurl">Custom / Ollama URL</label>
                <input id="vb-baseurl" value="${escapeHtml(state.customBaseUrl)}" />
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="saveSettings">Save Settings</button>
                <button type="button" class="vb-btn" data-action="configureKey">${svgIcon("key", 14)}<span>Set API Key</span></button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="testConnection">${svgIcon("refresh", 14)}<span>Test Connection</span></button>
                <button type="button" class="vb-btn" data-action="wipeKeys">Wipe Keys</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;">
                <span style="font-size:11px;color:var(--vb-muted);">OS Keychain:</span>
                ${
                  state.configuredProviders.length > 0
                    ? state.configuredProviders
                        .map((p) => `<span class="vb-pill vb-pill-ok">${escapeHtml(p)}</span>`)
                        .join("")
                    : '<span class="vb-pill vb-pill-warn">none</span>'
                }
              </div>
            </div>`
    }
  </div>

  ${
    isChatTab
      ? `<div class="vb-composer-wrap">
          <form class="vb-composer" id="vb-chat-form">
            <div class="vb-ctx-row">
              <span class="vb-ctx-pill">${svgIcon("code", 11)} ${escapeHtml(state.activeFilePath ?? "no file")}</span>
              <span class="vb-ctx-pill">${svgIcon("git", 11)} ${escapeHtml(state.gitSummary)}</span>
              <span class="vb-ctx-pill">${svgIcon("alert", 11)} ${state.diagnosticCount} diagnostic(s)</span>
              <button type="button" class="vb-ctx-pill" data-action="toggleStrixOptIn" title="Enable Strix White-Box Security mode only when checked (0 extra tokens when unchecked)" style="cursor:pointer;${state.strixOptIn ? "border-color:var(--vb-accent-border);color:var(--vb-bright);background:rgba(47,129,247,0.16);" : ""}">${state.strixOptIn ? "☑" : "☐"} Strix Scan</button>
            </div>
            <textarea id="vb-prompt" rows="2" placeholder="${state.activeTab === "spec" ? "Describe feature spec (requirements -> design -> tasks)..." : "Ask anything, @ to mention, / for actions..."}"></textarea>
            <div class="vb-composer-foot">
              <span class="vb-model-badge">${escapeHtml(state.provider)} · ${escapeHtml(state.model)} ▾</span>
              <div style="display:flex;align-items:center;gap:4px;">
                <button type="button" class="vb-mode-btn" data-action="togglePersona" title="Switch Vibe (Dev) / Teach Mode">
                  ${svgIcon(state.persona === "teach" ? "graduation" : "sparkle", 12)}
                  <span>${state.persona === "teach" ? "Teach ▾" : "Vibe ▾"}</span>
                </button>
                ${
                  state.isBusy
                    ? `<button type="button" class="vb-btn-sm" data-action="stopGeneration" title="Stop generation" style="border-color:rgba(248,81,73,0.45);color:#f85149;">${svgIcon("stop", 12)}<span>Stop</span></button>`
                    : `<button type="submit" class="vb-send-btn" title="Send">${svgIcon("arrowUp", 14)}</button>`
                }
              </div>
            </div>
          </form>
        </div>`
      : ""
  }

  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const post = (msg) => vscode && vscode.postMessage(msg);

      document.querySelectorAll("[data-tab]").forEach((el) => {
        el.addEventListener("click", () => post({ type: "switchTab", tab: el.dataset.tab }));
      });
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
          const action = el.dataset.action;
          if (action === "saveSettings") {
            post({
              type: "saveSettings",
              provider: document.getElementById("vb-provider")?.value,
              model: document.getElementById("vb-model")?.value,
              customBaseUrl: document.getElementById("vb-baseurl")?.value,
            });
            return;
          }
          post({
            type: action,
            extId: el.dataset.extId,
            msgIndex: el.dataset.msg !== undefined ? Number(el.dataset.msg) : undefined,
            fileIndex: el.dataset.file !== undefined ? Number(el.dataset.file) : undefined,
          });
        });
      });
      document.querySelectorAll("[data-quick-prompt]").forEach((el) => {
        el.addEventListener("click", () => {
          const prompt = el.dataset.quickPrompt;
          if (prompt) post({ type: "sendPrompt", prompt });
        });
      });
      document.querySelectorAll("[data-copy-code]").forEach((el) => {
        el.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(el.dataset.copyCode || "");
          } catch {}
        });
      });

      const providerDefaults = {
        gemini: "gemini-2.5-flash",
        openai: "gpt-4.1-mini",
        claude: "claude-sonnet-4-5",
        custom: "qwen2.5-coder:7b",
      };
      const defaultModelSet = new Set(Object.values(providerDefaults));
      const providerEl = document.getElementById("vb-provider");
      const modelEl = document.getElementById("vb-model");
      if (providerEl && modelEl) {
        providerEl.addEventListener("change", () => {
          const nextDefault = providerDefaults[providerEl.value];
          const cur = (modelEl.value || "").trim();
          if (nextDefault && (!cur || defaultModelSet.has(cur))) {
            modelEl.value = nextDefault;
          }
        });
      }

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg || msg.type !== "streamChunk") return;
        const stream = document.querySelector(".vb-chat-stream");
        if (!stream) return;
        const hero = stream.querySelector(".vb-hero");
        if (hero) hero.remove();
        let body = stream.querySelector('.vb-msg-assistant[data-streaming="true"] .vb-msg-body');
        if (!body) {
          const wrap = document.createElement("div");
          wrap.className = "vb-msg vb-msg-assistant";
          wrap.dataset.streaming = "true";
          body = document.createElement("div");
          body.className = "vb-msg-body";
          wrap.appendChild(body);
          stream.appendChild(wrap);
        }
        body.textContent = String(msg.text || "");
        stream.scrollTop = stream.scrollHeight;
      });

      const form = document.getElementById("vb-chat-form");
      const input = document.getElementById("vb-prompt");
      if (form && input) {
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            form.requestSubmit();
          }
        });
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const prompt = input.value?.trim() || "";
          if (!prompt) return;
          input.value = "";
          post({ type: "sendPrompt", prompt });
        });
      }
    })();
  </script>
</body>
</html>`;
}
