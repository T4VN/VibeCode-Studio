import { tr } from "@vibecode/studio-ui";
import type { UiLanguage } from "./i18n.ts";
import { renderChatList, renderChatMessages, renderClarify, renderHero } from "./sidebar-ui/chat-stream.ts";
import { chatActionsScript } from "./sidebar-ui/client-chat-actions.ts";
import { comboPopoverScript } from "./sidebar-ui/client-combos-popovers.ts";
import { formsAndMenusScript } from "./sidebar-ui/client-forms-menus.ts";
import { renderComposer } from "./sidebar-ui/composer.ts";
import { renderNotices } from "./sidebar-ui/notices.ts";
import { renderOnboardingGuide } from "./sidebar-ui/onboarding-guide.ts";
import { SIDEBAR_CORE_STYLES } from "./sidebar-ui/styles-core.ts";
import { SIDEBAR_TAB_STYLES } from "./sidebar-ui/styles-tabs.ts";
import { renderDeployTab } from "./sidebar-ui/tab-deploy.ts";
import { renderSettingsTab } from "./sidebar-ui/tab-settings.ts";
import { renderSpec } from "./sidebar-ui/tab-spec.ts";
import type { SidebarTabId, SidebarWebviewState } from "./sidebar-ui/types.ts";
import { escapeHtml, pageColorsCss, svgIcon } from "./webview-ui-kit.ts";
export type {
  RunMode,
  SidebarTabId,
  SidebarChatMessage,
  SidebarSpecItem,
  SidebarHookNotice,
  SidebarChatEntry,
  SidebarEcosystemRow,
  SidebarWebviewState,
} from "./sidebar-ui/types.ts";
export {
  noFileLabel,
  formatTokens,
} from "./sidebar-ui/parts.ts";
export {
  formatLiveStreamPreview,
} from "./sidebar-ui/chat-stream.ts";
export {
  renderNotices,
} from "./sidebar-ui/notices.ts";

export function buildSidebarHtml(state: SidebarWebviewState): string {
  const lang: UiLanguage = state.uiLanguage === "en" ? "en" : "vi";
  const en = lang === "en";
  const tabBtn = (
    id: SidebarTabId,
    icon: "sparkle" | "layers" | "play",
    label: string,
  ) =>
    `<button type="button" class="vb-tab ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
      ${svgIcon(icon, 13)}
      <span>${label}</span>
    </button>`;

  const hasConversation = state.messages.some((m) => m.role === "user" || m.role === "assistant");

  const chatHtml = renderChatMessages(state, lang);
  const isChatTab = state.activeTab === "vibe" || state.activeTab === "spec";
  const chatList = renderChatList(state, en);
  const noFolderBanner = !state.hasWorkspaceFolder
    ? `<div class="vb-card" style="border-color:var(--vb-accent-border);background:var(--vb-accent-soft);">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
          <div style="min-width:0;flex:1 1 130px;">
            <div class="vb-eco-name">${en ? "No project open" : "Chưa mở dự án"}</div>
            <div class="vb-eco-id">${en ? "Open a folder so AI can read and edit files." : "Mở thư mục để AI đọc và sửa được tệp."}</div>
          </div>
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder" style="flex-shrink:0;">${svgIcon("folder", 12)}<span>${en ? "Open Folder" : "Mở thư mục"}</span></button>
        </div>
      </div>`
    : "";
  const nonce = crypto.randomUUID().replaceAll("-", "");

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}${SIDEBAR_CORE_STYLES}${SIDEBAR_TAB_STYLES}  </style>
</head>
<body>
  <div class="vb-tabs">
    ${tabBtn("vibe", "sparkle", en ? "Assistant" : "Trợ lý")}
    ${tabBtn("spec", "layers", en ? "Specs" : "Đặc tả")}
    ${tabBtn("deploy", "play", en ? "Deploy" : "Đăng web")}
  </div>

  ${
    isChatTab
      ? chatList
      : state.activeTab === "settings"
        ? `<div class="vb-page-bar"><b>${en ? "Settings" : "Cài đặt"}</b><button type="button" class="vb-btn-sm" data-tab="vibe">${en ? "Back to chat" : "Về khung chat"}</button></div>`
        : ""
  }
  <div class="vb-content vb-chat-stream">
    ${renderOnboardingGuide(state, en)}
    ${
      isChatTab
        ? `${noFolderBanner}
          ${
            state.activeTab === "spec"
              ? renderSpec(state, en)
              : ""
          }
          ${hasConversation || state.activeTab === "spec" ? chatHtml : `${renderHero(state, en)}${chatHtml}`}
          ${
            state.liveFeedSummary
              ? `<div class="vb-card vb-live-bar">
                  <div class="vb-live-bar-info">
                    <span class="vb-live-dot${state.liveFeedSummary.paused ? " is-paused" : ""}" aria-hidden="true"></span>
                    <span class="vb-live-stage">${escapeHtml(state.liveFeedSummary.stageLabel)}</span>
                    ${state.liveFeedSummary.activeCount > 0 ? `<span class="vb-pill">${escapeHtml(tr`${state.liveFeedSummary.activeCount} vai đang chạy`)}</span>` : ""}
                    ${state.liveFeedSummary.paused ? `<span class="vb-pill vb-pill-warn">${tr("Tạm dừng")}</span>` : ""}
                  </div>
                  <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Mở bảng trực tiếp")}</span>${svgIcon("arrowRight", 11)}</button>
                </div>`
              : ""
          }
          <div class="vb-steps-card" id="vb-progress" ${state.progress.length > 0 && !state.awaitingPlan && !state.clarify?.length ? "" : "hidden"}>
            <div class="vb-steps-head">
              <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--vb-bright);"><span class="vb-live-dot" aria-hidden="true"></span><span>${tr("Tiến độ thực hiện")}</span></span>
              <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>
            </div>
            <div class="vb-steps-list" id="vb-progress-lines">${state.progress.map((line) => `<div class="vb-step">${escapeHtml(line)}</div>`).join("")}</div>
          </div>
          ${renderClarify(state.clarify)}
          ${state.isBusy && state.streamText ? `<div class="vb-msg vb-msg-assistant" data-streaming="true"><div class="vb-msg-body">${escapeHtml(state.streamText)}</div></div>` : ""}`
        : state.activeTab === "deploy"
          ? renderDeployTab(state, en)
          : renderSettingsTab(state, en)
    }
  </div>

  <div id="vb-notices">${renderNotices(state.terminalFailure, state.missingLibraries, state.hookNotice)}</div>
  ${
    isChatTab
      ? renderComposer(state, en)
      : state.activeTab === "settings"
        ? `<div class="vb-save-bar" id="vb-save-bar" hidden><span>${en ? "Changes not saved" : "Có thay đổi chưa lưu"}</span><button type="button" class="vb-btn-sm" data-action="discardAgents">${en ? "Undo" : "Bỏ"}</button><button type="button" class="vb-btn-sm vb-btn-primary" data-action="saveAgents">${en ? "Save AI Selection" : "Lưu lựa chọn AI"}</button></div>`
        : ""
  }

  <script nonce="${nonce}">${comboPopoverScript(state, en)}${formsAndMenusScript(state, en)}${chatActionsScript(state, en)}</script>
</body>
</html>`;
}
