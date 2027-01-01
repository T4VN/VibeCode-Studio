import { listStarters } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import type { ChatStatus } from "../chat-session.ts";
import type { ClarifyQuestion } from "../clarify.ts";
import type { UiLanguage } from "../i18n.ts";
import {
  type UiIconName,
  escapeHtml,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  svgIcon,
} from "../webview-ui-kit.ts";
import {
  renderMeetingCard,
  renderMemorySuggestionCard,
  renderMessageUsageFooter,
  renderPostApplyCard,
} from "./cards-chat.ts";
import { renderFilePath } from "./parts.ts";
import type { SidebarChatEntry, SidebarWebviewState } from "./types.ts";

/**
 * Collapses raw `<vibe-file path="...">...</vibe-file>` XML blocks (including unclosed mid-stream
 * blocks and partial trailing tags) into friendly single-line file-write indicators during live streaming.
 */
export function formatLiveStreamPreview(rawText: string, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const writing = (p: string) =>
    en ? `[Writing file: ${p}...]` : `[Đang viết tệp: ${p}...]`;
  const preparing = en ? "[Writing file...]" : "[Đang viết tệp...]";

  return String(rawText || "")
    .replace(
      /<vibe-file\s+path=["']([^"']+)["']\s*>[\s\S]*?<\/vibe-file>/gi,
      (_m, p: string) => `\n${writing(String(p).trim())}\n`,
    )
    .replace(
      /<vibe-file\s+path=["']([^"']+)["']\s*>[\s\S]*$/i,
      (_m, p: string) => `\n${writing(String(p).trim())}\n`,
    )
    .replace(/<vibe-(?:file|read|delete)\b[^>]*$/i, `\n${preparing}`)
    .replace(/<\/?vibe-[a-z-]*$/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderClarify(questions: readonly ClarifyQuestion[] | undefined): string {
  if (!questions?.length) return "";
  return `<div class="vb-card vb-clarify">
      <div class="vb-group-title">${tr("Chọn nhanh vài ý để AI làm đúng hơn")}</div>
      ${questions
        .map(
          ({ question, options }, i) => `<fieldset><legend>${escapeHtml(question)}</legend><div class="vb-chips">${options
            .map((option, n) => `<label><input type="radio" name="vb-clarify-${i}" value="${n}" />${escapeHtml(option)}</label>`)
            .join("")}</div></fieldset>`,
        )
        .join("")}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="clarifyContinue">${tr("Tiếp tục")}</button>
        <button type="button" class="vb-btn-sm" data-action="clarifySkip">${tr("Bỏ qua")}</button>
      </div>
    </div>`;
}

const CHAT_STATUS_ORDER = ["asks", "failed", "new", "running"] as const satisfies readonly ChatStatus[];
const CHAT_STATUS_ICONS = { asks: "help", running: "refresh", failed: "alert", new: "check", seen: "check" } as const satisfies Record<ChatStatus, UiIconName>;
const CHAT_STATUS_LABELS: Record<"vi" | "en", Record<ChatStatus, string>> = {
  vi: { asks: "Đang hỏi bạn", running: "Đang chạy", failed: "Chưa làm xong", new: "Xong, chưa xem", seen: "Đã xem" },
  en: { asks: "Asking you", running: "Running", failed: "Not finished", new: "Done, not seen", seen: "Seen" },
};

/** The open chats as tabs, each with what it is doing, and the list of all chats. */
export function renderChatList(state: SidebarWebviewState, en: boolean): string {
  const chats = state.chats ?? [];
  const name = en ? "Chats" : "Các cuộc trò chuyện";
  const labels = CHAT_STATUS_LABELS[en ? "en" : "vi"];
  const titleOf = (chat: SidebarChatEntry) => escapeHtml(chat.title || (en ? "New chat" : "Chat mới"));
  const iconOf = (chat: SidebarChatEntry) => `<span class="vb-status vb-status-${chat.status}">${svgIcon(CHAT_STATUS_ICONS[chat.status], 13)}</span>`;
  const items = chats
    .map((chat) => {
      const title = titleOf(chat);
      const current = chat.id === state.chatId;
      const time = new Date(chat.updatedAt).toLocaleString(en ? "en" : "vi", { dateStyle: "short", timeStyle: "short" });
      return `<div class="vb-chat-row">
        <button type="button" class="vb-menu-item" data-action="openChat" data-value="${escapeHtml(chat.id)}" ${current ? 'aria-current="true"' : ""}>${iconOf(chat)}<span class="vb-chat-name"><b>${title}</b><small><span class="vb-status-${chat.status}">${labels[chat.status]}</span>${chat.hasProposal && chat.status !== "running" ? ` · ${en ? "files not applied" : "chưa áp dụng tệp"}` : ""} · ${escapeHtml(time)}</small></span></button>
        <button type="button" class="vb-icon-btn" data-action="deleteChat" data-value="${escapeHtml(chat.id)}" aria-label="${en ? `Delete chat ${title}` : `Xóa cuộc trò chuyện ${title}`}" title="${en ? "Delete" : "Xóa"}">${svgIcon("trash", 13)}</button>
      </div>`;
    })
    .join("");
  // The chats that go on behind this one, the ones that need the user first.
  const active = CHAT_STATUS_ORDER.flatMap((status) =>
    chats.filter((chat) => chat.id !== state.chatId && chat.status === status && (status !== "failed" || chat.unread)),
  );
  const summary = CHAT_STATUS_ORDER.map((status) => ({ status, count: active.filter((chat) => chat.status === status).length }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `${count} ${labels[status].toLowerCase()}`)
    .join(", ");
  const open = chats.filter((chat) => chat.openedAt !== null).sort((a, b) => a.openedAt! - b.openedAt!);
  const tabs = open
    .map((chat) => {
      const title = titleOf(chat);
      const label = labels[chat.status];
      const canClose = chat.status !== "running" && chat.status !== "asks" && (open.length > 1 || chat.title !== "");
      return `<div class="vb-chat-tab" ${chat.id === state.chatId ? "data-current" : ""}><button type="button" class="vb-chat-tab-open" data-action="openChat" data-value="${escapeHtml(chat.id)}" ${chat.id === state.chatId ? 'aria-current="true"' : ""} title="${title} (${label})">${iconOf(chat)}<span><b>${title}</b>${chat.title ? `<small class="vb-status-${chat.status}">${label}</small>` : ""}</span></button>${canClose ? `<button type="button" class="vb-pill-x" data-action="closeChat" data-value="${escapeHtml(chat.id)}" aria-label="${en ? `Close tab ${title}` : `Đóng tab ${title}`}" title="${en ? "Close tab, the chat stays in the list" : "Đóng tab, cuộc trò chuyện vẫn còn trong danh sách"}">${svgIcon("close", 11)}</button>` : ""}</div>`;
    })
    .join("");
  const newChat = en ? "New conversation" : "Cuộc trò chuyện mới";
  const history = summary ? `${name}: ${summary}` : name;
  return `<div class="vb-chat-bar">
    <nav class="vb-chat-tabs" aria-label="${en ? "Open chats" : "Các cuộc đang mở"}">${tabs}</nav>
    <button type="button" class="vb-icon-btn vb-chats-btn" popovertarget="vb-menu-chats" aria-haspopup="dialog" aria-label="${history}" title="${history}">${svgIcon("history", 14)}${active.length ? `<span class="vb-dot vb-status-${active[0].status}"></span>` : ""}</button>
    <div id="vb-menu-chats" class="vb-menu" role="dialog" aria-label="${name}" popover>${items}</div>
    <button type="button" class="vb-icon-btn" data-action="clearChat" aria-label="${newChat}" title="${newChat}">${svgIcon("plus", 14)}</button>
  </div>`;
}

export function renderChatMessages(state: SidebarWebviewState, lang: UiLanguage): string {
  const en = lang === "en";
  return state.messages
    .map((msg, msgIdx) => {
      if (msg.role === "user") {
        const rewind = en ? "Go back to before this message" : "Quay lại trước tin nhắn này";
        return `<div class="vb-msg vb-msg-user"><div class="vb-plain-body">${escapeHtml(msg.text)}</div>${
          msg.attached?.length
            ? `<div class="vb-ctx-row">${msg.attached.map((file) => `<span class="vb-ctx-pill">${svgIcon("paperclip", 11)} ${escapeHtml(file)}</span>`).join("")}</div>`
            : ""
        }${
          state.isBusy
            ? ""
            : `<button type="button" class="vb-icon-btn vb-rewind" data-action="rewind" data-msg="${msgIdx}" aria-label="${rewind}" title="${rewind}">${svgIcon("undo", 12)}</button>`
        }</div>`;
      }

      const cards = msg.changes
        ? msg.changes.map((c) => ({
            path: c.path,
            tag: msg.applied?.includes(c.path) ? tr("Đã áp dụng") : c.binary ? tr("tệp nhị phân") : { added: tr("tệp mới"), modified: tr("đã sửa"), deleted: tr("sẽ xóa") }[c.kind],
            canApply: !c.binary && !msg.applied?.includes(c.path),
          }))
        : (msg.files ?? []).map((f) => ({
            path: f.path,
            tag: msg.applied?.includes(f.path) ? tr("Đã áp dụng") : "",
            canApply: !msg.applied?.includes(f.path),
          }));
      const fileCount = cards.length;
      const editCardHtml =
        fileCount > 0
          ? `<div class="vb-edit-card">
              <div class="vb-edit-head">
                <span style="display:inline-flex;align-items:center;gap:5px;font-weight:600;color:var(--vb-bright);">
                  ${svgIcon("sparkle", 12)}
                  <span>${en ? `Proposed changes (${fileCount} ${fileCount === 1 ? "file" : "files"})` : `Thay đổi đề xuất (${fileCount} tệp)`}</span>
                </span>
                ${
                  fileCount > 1 && cards.some((f) => f.canApply)
                    ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyAll" data-msg="${msgIdx}">${en ? `Apply all (${fileCount})` : `Áp dụng tất cả (${fileCount})`}</button>`
                    : `<span class="vb-accent-tag">${msg.applied?.length ? (en ? "Applied" : "Đã áp dụng") : en ? "Ready" : "Sẵn sàng"}</span>`
                }
              </div>
              <div class="vb-edit-body">
                ${cards
                  .map(
                    (f, fileIdx) => {
                      const isArbiterMerged = Boolean(msg.arbiterMergedPaths?.includes(f.path));
                      return `<div class="vb-file-card">
                      <div class="vb-file-info">
                        ${renderFileTypeBadge(f.path)}
                        ${renderFilePath(f.path)}
                        ${f.tag ? `<span class="vb-eco-id vb-file-tag">${f.tag}</span>` : ""}
                        ${
                          isArbiterMerged
                            ? `<span class="vb-pill vb-pill-warn vb-arbiter-badge" title="${escapeHtml(tr("Tệp này có xung đột đã được AI Trọng tài gộp ngữ nghĩa. Hãy bấm Xem khác biệt trước khi Áp dụng."))}">${svgIcon("alert", 11)}<span>${tr("Đã gộp bằng AI — hãy xem Diff")}</span></span>`
                            : ""
                        }
                      </div>
                      <div class="vb-file-actions">
                        <button type="button" class="vb-btn-sm" data-action="diffFile" data-msg="${msgIdx}" data-file="${fileIdx}">${en ? "View diff" : "Xem khác biệt"}</button>
                        ${f.canApply ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyFile" data-msg="${msgIdx}" data-file="${fileIdx}">${svgIcon("check", 12)}<span>${en ? "Apply" : "Áp dụng"}</span></button>` : ""}
                      </div>
                    </div>`;
                    },
                  )
                  .join("")}
                ${
                  state.undoableMessages.includes(msgIdx) || msg.changes || msg.verifiedByTeam
                    ? `<div class="vb-file-actions">
                        ${state.undoableMessages.includes(msgIdx) ? `<button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>` : ""}
                        ${msg.changes || msg.verifiedByTeam ? `<button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>` : ""}
                      </div>`
                    : ""
                }
              </div>
            </div>`
          : "";

      const isCompactedSummary = typeof msg.compactedCount === "number" && msg.compactedCount > 0;
      const bodyHtml =
        msg.role === "assistant" || isCompactedSummary
          ? renderRichChatMarkdown(msg.text)
          : `<div class="vb-plain-body">${escapeHtml(msg.text)}</div>`;
      const showCompactedUndo =
        isCompactedSummary &&
        state.undoableMessages.includes(msgIdx) &&
        !editCardHtml &&
        !msg.filesNotSaved;
      const compactedHtml = isCompactedSummary
        ? `<div class="vb-compact-row"><div class="vb-compact-badge">${svgIcon("history", 12)}<span>${escapeHtml(tr`Đã tóm tắt ${msg.compactedCount} tin nhắn trước đó`)}</span></div>${
            showCompactedUndo
              ? `<button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>`
              : ""
          }</div>`
        : "";
      const meetingHtml = msg.meeting ? renderMeetingCard(msg.meeting, msgIdx, state.isBusy, en) : "";
      const postApplyHtml = renderPostApplyCard(msg.postApply, msgIdx, en);
      const memoryHtml = renderMemorySuggestionCard(msg.memorySuggestion, msgIdx, state.suggestMemory, en);
      const usageHtml = renderMessageUsageFooter(msg.usage, state.showUsage, lang, en);

      return `<div class="vb-msg vb-msg-${msg.role}">
        ${compactedHtml}
        ${msg.meeting ? "" : `<div class="vb-msg-body">${bodyHtml}</div>`}
        ${meetingHtml}
        ${editCardHtml}
        ${
          msg.filesNotSaved && state.undoableMessages.includes(msgIdx)
            ? `<div class="vb-edit-card"><div class="vb-edit-head">
                <span>${tr`Đã áp dụng ${msg.applied?.length ?? 0} tệp ở phiên trước`}</span>
                <button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>
              </div></div>`
            : msg.filesNotSaved
            ? `<div class="vb-hero-sub">${en ? "The proposed files were too big to keep after a restart. Ask the AI to make them again." : "Các tệp đề xuất quá lớn nên không giữ lại được sau khi mở lại. Hãy nhờ AI làm lại."}</div>`
            : ""
        }
        ${
          msg.action === "openFolder"
            ? `<div class="vb-file-actions" style="margin-top:6px;">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">${svgIcon("folder", 12)}<span>${en ? "Open Folder" : "Mở thư mục"}</span></button>
              </div>`
            : ""
        }
        ${
          msg.action === "runPlan" && !state.isBusy && msgIdx === state.messages.length - 1
            ? `<div class="vb-file-actions">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runPlan">${en ? "Do this plan" : "Làm theo kế hoạch này"}</button>
              </div>`
            : ""
        }
        ${
          state.awaitingPlan && msgIdx === state.messages.length - 1
            ? `<div class="vb-file-actions">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="planApprove">${en ? "Approve plan" : "Duyệt kế hoạch"}</button>
                <button type="button" class="vb-btn-sm" data-action="planRevise">${en ? "Request revision" : "Yêu cầu sửa"}</button>
                <button type="button" class="vb-btn-sm" data-action="planCancel">${en ? "Cancel" : "Hủy"}</button>
              </div>`
            : ""
        }
        ${postApplyHtml}
        ${memoryHtml}
        ${usageHtml}
      </div>`;
    })
    .join("");
}

export function renderHero(state: SidebarWebviewState, en: boolean): string {
  return `<div class="vb-hero">
      <div class="vb-hero-title">${en ? "What would you like to build?" : "Bạn muốn làm gì?"}</div>
      <div class="vb-hero-sub">${
        state.isEmptyProject
          ? en
            ? "Pick a template that works at once, or describe your idea below."
            : "Chọn một mẫu chạy được ngay, hoặc mô tả ý tưởng ở ô bên dưới."
          : state.persona === "teach"
            ? en
              ? "Teach Mode active: AI explains concepts step by step."
              : "Đang ở chế độ Teach: AI giải thích từng bước."
            : state.persona === "fde"
              ? en
                ? "FDE Mode active: AI prioritizes evals, security hygiene, and operational handover."
                : "Đang ở chế độ FDE: AI ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành."
              : en
                ? "Describe your task below, or pick a quick action."
                : "Mô tả bằng tiếng Việt vào ô bên dưới, hoặc chọn một việc."
      }</div>
      ${
        state.isEmptyProject
          ? (() => {
              const allStarters = listStarters();
              const primaryCat = state.persona === "fde" ? "fde" : "basic";
              const primaryStarters = allStarters.filter((s) => s.category === primaryCat);
              const teamStarters = allStarters.filter((s) => s.category === "team");
              const starterIcon = (id: string): UiIconName =>
                id === "react-vite" ? "code" : id === "landing" ? "globe" : id.startsWith("team-") ? "cloud" : "layers";
              const renderStarterCards = (items: typeof allStarters) =>
                items
                  .map(
                    ({ id, title, hint }) =>
                      `<button type="button" class="vb-quick-card" data-action="createFromTemplate" data-value="${id}">${svgIcon(starterIcon(id), 13)}<span>${title}<small>${hint}</small></span></button>`,
                  )
                  .join("");
              return `<div class="vb-group-title">${state.persona === "fde" ? tr("Mẫu dự án FDE & AI") : tr("Tạo ứng dụng mới")}</div>
      <div class="vb-quick-list">${renderStarterCards(primaryStarters)}</div>${
        teamStarters.length > 0
          ? `<div class="vb-group-title" style="margin-top:4px;">${tr("Không gian nhóm tự chủ (Cloudflare + D1)")}</div>
      <div class="vb-quick-list">${renderStarterCards(teamStarters)}</div>`
          : ""
      }`;
            })()
          : `<div class="vb-quick-list">
        ${
          state.persona === "fde"
            ? `<button type="button" class="vb-quick-card" data-action="openFdeWorkbench">
          ${svgIcon("layers", 13)}
          <span>${en ? "Open FDE Workbench (MCP · Eval · Trace)" : "Mở FDE Workbench (MCP · Eval · Trace)"}</span>
        </button>`
            : ""
        }
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Explain and review the currently open file." : "Giải thích và nhận xét tệp đang mở."}">
          ${svgIcon("code", 13)}
          <span>${en ? "Explain open file" : "Giải thích tệp đang mở"}</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Fix all reported diagnostics in this project." : "Sửa mọi lỗi đang được báo trong dự án."}">
          ${svgIcon("bug", 13)}
          <span>${en ? "Fix project errors" : "Sửa lỗi trong dự án"}</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Write comprehensive unit tests for the currently open file." : "Viết unit test đầy đủ cho tệp đang mở."}">
          ${svgIcon("check", 13)}
          <span>${en ? "Write tests for open file" : "Viết test cho tệp đang mở"}</span>
        </button>
      </div>`
      }
    </div>`;
}
