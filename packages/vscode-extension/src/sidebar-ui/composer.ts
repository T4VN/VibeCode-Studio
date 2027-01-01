import { type IdePersona, tr } from "@vibecode/studio-ui";
import type { ChatPermission } from "../agents/agent-controller.ts";
import type { SpecRunMode } from "../agents/meeting.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import { renderModelMenu } from "./model-menu.ts";
import { type MenuChoice, noFileLabel, renderMenu } from "./parts.ts";
import type { RunMode, SidebarWebviewState } from "./types.ts";

function getRunModeChoices(en: boolean): readonly (MenuChoice & { readonly value: RunMode })[] {
  return en
    ? [
        { value: "chat", label: "Chat", hint: "One AI answers your prompt directly." },
        {
          value: "team",
          label: "Team",
          hint: "Multiple AIs plan, code in parallel, and review. Uses more quota or API credits.",
        },
        {
          value: "autopilot",
          label: "Autopilot",
          hint: "The team works autonomously toward a goal within your time budget.",
        },
      ]
    : [
        { value: "chat", label: "Chat", hint: "Một AI trả lời câu hỏi của bạn." },
        {
          value: "team",
          label: "Team",
          hint: "Nhiều AI cùng lập kế hoạch, viết code và rà soát. Tốn nhiều hạn mức hoặc tiền API hơn.",
        },
        {
          value: "autopilot",
          label: "Autopilot",
          hint: "Cả đội tự làm một mục tiêu dài cho tới khi hết giờ bạn chọn.",
        },
      ];
}

function getSpecModeChoices(en: boolean): readonly (MenuChoice & { readonly value: SpecRunMode })[] {
  return en
    ? [
        { value: "solo", label: "Solo", hint: "One AI writes the spec right away." },
        {
          value: "meeting",
          label: "Meeting",
          hint: "Three AIs weigh in and debate; you decide before the spec is written.",
        },
      ]
    : [
        { value: "solo", label: "Solo", hint: "Một AI viết đặc tả ngay." },
        {
          value: "meeting",
          label: "Meeting",
          hint: "Ba AI góp ý và phản biện, bạn chốt rồi mới viết đặc tả.",
        },
      ];
}

function getPersonaChoices(en: boolean): readonly (MenuChoice & { readonly value: IdePersona })[] {
  return en
    ? [
        { value: "dev", label: "Vibe", hint: "Concise, production-ready answers." },
        { value: "teach", label: "Teach", hint: "Step-by-step explanations for learners." },
        { value: "fde", label: "FDE", hint: "MCP tools, Golden Dataset evals, traces & handover." },
      ]
    : [
        { value: "dev", label: "Vibe", hint: "Trả lời gọn, đi thẳng vào việc." },
        { value: "teach", label: "Teach", hint: "Giải thích từng bước, hợp với người mới học." },
        { value: "fde", label: "FDE", hint: "Công cụ MCP, kiểm thử Eval, nhật ký chạy và bàn giao." },
      ];
}

function getPermissionChoices(en: boolean): readonly (MenuChoice & { readonly value: ChatPermission })[] {
  return en
    ? [
        { value: "plan", label: "Plan only", short: "Plan", hint: "The AI looks at the project and writes a plan. It proposes no files." },
        { value: "ask", label: "Ask me", short: "Ask", hint: "You look at each proposed file and apply it yourself." },
        { value: "accept", label: "Accept edits", short: "Accept", hint: "Proposed files are applied at once. You can undo them. Files with secrets still wait for you." },
      ]
    : [
        { value: "plan", label: "Plan only", short: "Plan", hint: "AI xem dự án rồi viết kế hoạch, không đề xuất tệp nào." },
        { value: "ask", label: "Ask me", short: "Ask", hint: "Bạn xem từng tệp AI đề xuất rồi tự bấm áp dụng." },
        { value: "accept", label: "Accept edits", short: "Accept", hint: "Tệp AI đề xuất được áp dụng ngay và hoàn tác được. Tệp chứa khóa bí mật vẫn chờ bạn." },
      ];
}

/** What goes along with a message, all behind the + button. */
function renderAddMenu(strixOptIn: boolean, en: boolean): string {
  const name = en ? "Add to the message" : "Thêm vào tin nhắn";
  const item = (attrs: string, icon: string, label: string, hint: string) =>
    `<button type="button" class="vb-menu-item" ${attrs}><span class="vb-menu-check">${icon}</span><span><b>${label}</b><small>${hint}</small></span></button>`;
  return `<button type="button" class="vb-icon-btn" popovertarget="vb-menu-add" aria-haspopup="menu" aria-label="${name}" title="${name}">${svgIcon("plus", 16)}</button>
    <div id="vb-menu-add" class="vb-menu" role="menu" aria-label="${name}" popover>
      ${item('role="menuitem" data-action="pickAttachments"', svgIcon("paperclip", 14), en ? "Images or files" : "Ảnh hoặc tệp", en ? "Or paste with Ctrl+V, or drop them here" : "Hoặc dán bằng Ctrl+V, kéo thả vào đây")}
      ${item('role="menuitem" id="vb-add-mention"', '<b aria-hidden="true">@</b>', en ? "File or folder of the project" : "Tệp, thư mục trong dự án", en ? "Or type @ in the box" : "Hoặc gõ @ trong ô chat")}
      ${item('role="menuitem" id="vb-commands"', '<b aria-hidden="true">/</b>', en ? "All commands" : "Tất cả lệnh", en ? "Or type / in the empty box" : "Hoặc gõ / khi ô đang trống")}
      ${item(`role="menuitemcheckbox" aria-checked="${strixOptIn}" data-action="toggleStrixOptIn"`, svgIcon(strixOptIn ? "check" : "shield", 14), en ? "Security check" : "Check bảo mật", en ? "The AI also checks the security of the code. Uses extra tokens" : "AI kiểm tra thêm bảo mật của code. Tốn thêm token")}
    </div>`;
}

export function renderComposer(state: SidebarWebviewState, en: boolean): string {
  const runModeChoices = getRunModeChoices(en);
  const personaChoices = getPersonaChoices(en);
  return `<div class="vb-composer-wrap">
          <form class="vb-composer" id="vb-chat-form">
            <div class="vb-mentions" id="vb-mentions" role="listbox" aria-label="${en ? "Files or commands" : "Tệp hoặc lệnh"}" hidden></div>
            ${
              state.queue?.length
                ? `<div class="vb-queue" role="group" aria-label="${en ? "Waiting messages" : "Tin nhắn đang chờ"}">${state.queue
                    .map(
                      (q) => `<div class="vb-ctx-pill"><span class="vb-pill-text" title="${escapeHtml(q.text)}">${en ? "Next" : "Chờ gửi"}: ${escapeHtml(q.text)}${q.files ? ` (+${q.files})` : ""}</span>${state.isBusy ? "" : `<button type="button" class="vb-btn-sm" data-action="sendQueued" data-value="${q.id}">${en ? "Send" : "Gửi"}</button>`}<button type="button" class="vb-pill-x" data-action="removeQueued" data-value="${q.id}" aria-label="${en ? "Remove waiting message" : "Bỏ tin nhắn đang chờ"}">${svgIcon("close", 11)}</button></div>`,
                    )
                    .join("")}</div>`
                : ""
            }
            <div class="vb-ctx-row" id="vb-attachments" hidden></div>
            <div class="vb-ctx-row vb-ctx-line">
              <span class="vb-ctx-pill vb-ctx-shrink" ${state.activeFilePath ? "" : "hidden"}>${svgIcon("code", 11)} <span id="vb-file" class="vb-pill-text">${escapeHtml(state.activeFilePath ?? noFileLabel(en))}</span></span>
              ${state.diagnosticCount > 0 ? `<span class="vb-ctx-pill">${svgIcon("alert", 11)} ${en ? `${state.diagnosticCount} ${state.diagnosticCount === 1 ? "problem" : "problems"}` : `${state.diagnosticCount} lỗi, cảnh báo`}</span>` : ""}
              ${state.strixOptIn ? `<span class="vb-ctx-pill">${svgIcon("shield", 11)} ${en ? "Security check" : "Check bảo mật"}<button type="button" class="vb-pill-x" data-action="toggleStrixOptIn" aria-label="${en ? "Turn off the security check" : "Tắt check bảo mật"}">${svgIcon("close", 11)}</button></span>` : ""}
            </div>
            ${
              (state.activePowers?.length ?? 0) > 0 || (state.suggestedPowers?.length ?? 0) > 0
                ? `<div class="vb-ctx-row vb-powers-row">${(state.activePowers ?? [])
                    .map(
                      (p) =>
                        `<span class="vb-ctx-pill vb-power-pill" title="${escapeHtml(tr`Đang dùng ngữ cảnh: ${p.title}`)}">${svgIcon("bolt", 11)}<span class="vb-pill-text">${escapeHtml(p.title)}</span>${
                          p.reason !== "pinned"
                            ? `<button type="button" class="vb-pill-x" data-action="pinPower" data-slug="${escapeHtml(p.slug)}" title="${escapeHtml(tr("Ghim ngữ cảnh này cho cuộc trò chuyện"))}" aria-label="${escapeHtml(tr`Ghim ngữ cảnh ${p.title}`)}">${svgIcon("check", 10)}</button>`
                            : ""
                        }<button type="button" class="vb-pill-x" data-action="dismissPower" data-slug="${escapeHtml(p.slug)}" aria-label="${escapeHtml(tr`Tắt ngữ cảnh ${p.title}`)}">${svgIcon("close", 11)}</button></span>`,
                    )
                    .join("")}${(state.suggestedPowers ?? [])
                    .map(
                      (s) =>
                        `<button type="button" class="vb-ctx-pill vb-power-suggest" data-action="enableSuggestedPower" data-slug="${escapeHtml(s.slug)}" title="${escapeHtml(tr`Bật ngữ cảnh: ${s.title}`)}">${svgIcon("plus", 11)}<span class="vb-pill-text">${escapeHtml(s.title)}</span></button>`,
                    )
                    .join("")}</div>`
                : ""
            }
            <textarea id="vb-prompt" rows="2" aria-label="${state.activeTab === "spec" ? (en ? "Describe the feature to write specs for" : "Mô tả tính năng cần viết đặc tả") : en ? "Enter prompt for AI assistant" : "Nhập yêu cầu cho trợ lý AI"}" placeholder="${state.activeTab === "spec" ? (en ? "Describe the feature; AI will draft requirements, design, and tasks" : "Mô tả tính năng, AI sẽ viết yêu cầu, thiết kế và việc cần làm") : en ? "Ask anything, @ to mention, / for actions" : "Hỏi gì cũng được, @ nhắc tệp, / xem lệnh"}"></textarea>
            <div class="vb-composer-foot">
              ${renderAddMenu(Boolean(state.strixOptIn), en)}
              ${renderModelMenu(state, en)}
              <div class="vb-composer-end">
                ${
                  state.activeTab === "vibe"
                    ? renderMenu(
                        "setRunMode",
                        svgIcon("layers", 12),
                        en ? "Execution mode" : "Cách làm việc",
                        runModeChoices,
                        state.runMode,
                        `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openTeamBoard"><span class="vb-menu-check">${svgIcon("settings", 13)}</span><span><b>${en ? "Customize AI Team…" : "Tùy chỉnh đội AI…"}</b></span></button>`,
                      )
                    : state.activeTab === "spec"
                      ? renderMenu(
                          "setSpecMode",
                          svgIcon("layers", 12),
                          en ? "Spec mode" : "Chế độ đặc tả",
                          getSpecModeChoices(en),
                          state.specMode === "meeting" ? "meeting" : "solo",
                          `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openTeamBoard"><span class="vb-menu-check">${svgIcon("settings", 13)}</span><span><b>${en ? "Customize AI Team…" : "Tùy chỉnh đội AI…"}</b></span></button>`,
                        )
                      : ""
                }
                ${
                  (state.activeTab === "spec" ? state.specMode !== "meeting" : state.runMode === "chat")
                    ? renderMenu("setPermission", svgIcon("shield", 12), en ? "What the AI may do with files" : "Quyền sửa tệp của AI", getPermissionChoices(en), state.agentSettings.chatPermission ?? "ask")
                    : ""
                }
                ${
                  state.isBusy
                    ? `<button type="button" class="vb-send-btn vb-stop-btn" data-action="stopGeneration" aria-label="${en ? "Stop generating response" : "Dừng tạo câu trả lời"}" title="${en ? "Stop" : "Dừng"}">${svgIcon("stop", 14)}</button>`
                    : ""
                }
                <button type="submit" class="vb-send-btn" ${state.isBusy ? "hidden" : ""} aria-label="${en ? "Send message" : "Gửi tin nhắn"}" title="${state.isBusy ? (en ? "Send when this answer is done" : "Gửi khi câu trả lời này xong") : en ? "Send" : "Gửi"}">${svgIcon("arrowUp", 14)}</button>
              </div>
            </div>
          </form>
          <div class="vb-git-line">
            ${svgIcon("git", 11)} <span id="vb-git" class="vb-pill-text" title="${escapeHtml(state.gitSummary.split(": ")[0] ?? "")}">${escapeHtml(state.gitSummary.split(": ")[0] ?? "")}</span>
            ${renderMenu(
              "setPersona",
              svgIcon(state.persona === "teach" ? "graduation" : state.persona === "fde" ? "layers" : "sparkle", 12),
              en ? "Response style" : "Cách trả lời",
              personaChoices,
              state.persona,
              `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openFdeWorkbench"><span class="vb-menu-check">${svgIcon("layers", 13)}</span><span><b>${en ? "Open FDE Workbench…" : "Mở FDE Workbench…"}</b></span></button>`,
            )}
          </div>
        </div>`;
}
