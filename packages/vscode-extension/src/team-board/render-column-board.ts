import type { UiLanguage } from "../i18n.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import { createBoardParts } from "./board-parts.ts";
import {
  type RoleChoice,
  type TeamBoardViewMode,
  type TeamBoardViewState,
  agentName,
  teamBoardPanelTitle,
} from "./board-state.ts";
import { liveStageName, renderFlowSection } from "./render-flow-graph.ts";

export function renderTeamBoardRootHtml(state: TeamBoardViewState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const title = teamBoardPanelTitle(lang);
  const viewMode: TeamBoardViewMode = state.viewMode === "flow" ? "flow" : "board";
  const liveRun = state.liveRun ?? null;
  const showMeeting = state.showMeetingLabels !== false;
  const { roles, secondaryCoder, roleModels, parallelCoders, crossAudit, decisionGate, uiCheck, template, customRoles } = state.agentSettings;
  const parts = createBoardParts(state, en);
  const {
    renderStageDropzone,
    renderSeatSelect,
    renderOptions,
    templateChoices,
    connectedChips,
    presetChips,
    fallbackChips,
    availableForFallback,
    renderSearchableSelect,
    connectedAgentOptions,
  } = parts;

  const liveBannerHtml = liveRun
    ? `<section class="tb-live-banner" role="status" aria-live="polite">
        <span class="tb-live-dot${liveRun.paused ? " is-paused" : ""}" aria-hidden="true"></span>
        <span><strong>${liveRun.paused ? (en ? "Paused:" : "Đang tạm dừng:") : en ? "Active stage:" : "Chặng đang chạy:"}</strong> ${escapeHtml(liveStageName(liveRun.activeStage, en))}</span>
        <button type="button" class="tb-btn-xs tb-live-link" data-action="openLiveFeed">${en ? "View thinking stream in AI Live Feed" : "Xem dòng suy nghĩ ở Bảng trực tiếp"}${svgIcon("arrowRight", 12)}</button>
      </section>`
    : "";

  return `<main class="board-backdrop">
    <div class="board-shell" data-view-mode="${viewMode}">
      <header class="tb-header">
        <div class="tb-title-group">
          <h1 class="tb-title">${escapeHtml(title)}</h1>
          <div class="tb-sub">${en ? "Drag an AI into a seat below, or click a seat to choose." : "Kéo AI vào ghế bên dưới, hoặc bấm thẳng vào ghế để chọn."}</div>
        </div>
        <div class="tb-head-actions">
          <div class="tb-mode-switch" role="group" aria-label="${en ? "Board view mode" : "Chế độ hiển thị bàn phân vai"}">
            <button type="button" class="tb-seg-btn${viewMode === "board" ? " is-on" : ""}" data-view-mode="board" aria-pressed="${viewMode === "board"}">${svgIcon("layers", 13)}<span>${en ? "Column Board" : "Bảng cột"}</span></button>
            <button type="button" class="tb-seg-btn${viewMode === "flow" ? " is-on" : ""}" data-view-mode="flow" aria-pressed="${viewMode === "flow"}">${svgIcon("git", 13)}<span>${en ? "Flow Diagram" : "Sơ đồ luồng"}</span></button>
          </div>
          <button type="button" class="tb-btn${liveRun ? " is-live-btn" : ""}" data-action="openLiveFeed">${svgIcon("activity", 13)}<span>${en ? "AI Live Feed" : "Bảng trực tiếp AI"}</span></button>
          <span id="vb-board-status" class="tb-status" role="status" aria-live="polite" hidden>${svgIcon("check", 12)}<span>${en ? "Saved" : "Đã lưu"}</span></span>
          <button type="button" class="tb-btn" id="vb-board-reset">${en ? "Reset defaults" : "Đặt lại mặc định"}</button>
          <button type="button" class="vb-btn-primary" id="vb-board-done">${en ? "Done" : "Xong"}</button>
        </div>
      </header>

      <div id="vb-board-error" class="tb-error" role="alert" hidden></div>
      ${liveBannerHtml}

      <section class="tb-toolbar" aria-label="${en ? "Team presets and focus" : "Đội mẫu và kiểu công việc"}">
        <div class="tb-toolbar-group">
          <span class="tb-tray-label">${en ? "Quick presets:" : "Đội dựng sẵn:"}</span>
          <button type="button" class="tb-btn" data-action="presetOpusDualAudit">${svgIcon("sparkle", 13)}<span>${en ? "Opus leads, Antigravity & Codex code" : "Opus quản lý, Antigravity và Codex viết code"}</span></button>
          <button type="button" class="tb-btn" data-action="presetClaudeAgyTeam">${svgIcon("sparkle", 13)}<span>${en ? "Claude leads, Antigravity codes" : "Claude quản lý, Antigravity viết code"}</span></button>
        </div>
        <div class="tb-toolbar-group">
          <label for="vb-template" class="tb-tray-label">${en ? "Team focus:" : "Kiểu công việc:"}</label>
          <select id="vb-template" class="tb-select" style="width:auto;">${renderOptions(template, templateChoices)}</select>
        </div>
      </section>

      <section class="tb-tray" aria-label="${en ? "Connected AIs and specialists" : "AI đã kết nối và chuyên gia"}">
        <div class="tb-tray-row">
          <span class="tb-tray-label">${en ? "Connected AIs:" : "AI đã kết nối:"}</span>
          ${connectedChips}
        </div>
        <div class="tb-tray-row">
          <span class="tb-tray-label">${en ? "Add specialist:" : "Chuyên gia thêm:"}</span>
          ${presetChips}
          <button type="button" class="tb-btn" id="vb-open-custom-role">${svgIcon("plus", 13)}<span>${en ? "Create Custom Role" : "Tạo vai trò mới"}</span></button>
        </div>
      </section>

      ${
        viewMode === "flow"
          ? renderFlowSection(state, en, parts)
          : `<section class="tb-grid" aria-label="${en ? "Workflow stages" : "Các chặng công việc"}">
        <article class="tb-col">
          <div class="tb-col-title">${en ? "1. Before Planning" : "1. Trước kế hoạch"}</div>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-decision-gate" data-toggle-key="decisionGate" ${decisionGate ? "checked" : ""} />
            <span>${en ? "Check conflicts & reuse existing code" : "Kiểm tra xung đột và dùng lại code"}</span>
          </label>
          ${renderStageDropzone("before-plan", en ? "Read-only" : "Chỉ đọc")}
        </article>

        <article class="tb-col">
          <div class="tb-col-title">${en ? "2. Planning" : "2. Lập kế hoạch"}</div>
          <div class="tb-seat" data-slot-drop="planner">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-planner" for="vb-role-planner" class="tb-seat-label">${en ? "Planner" : "Lập kế hoạch"}</label>
              ${showMeeting ? `<span class="tb-meeting-tag">${en ? "Meeting: Product" : "Họp: Sản phẩm"}</span>` : ""}
            </div>
            ${renderSeatSelect("vb-role-planner", "planner", roles.planner, roleModels.planner, en ? "Same as chat AI" : "Giống AI trả lời", "lbl-vb-role-planner")}
          </div>
        </article>

        <article class="tb-col">
          <div class="tb-col-title">${en ? "3. Coding" : "3. Viết code"}</div>
          <div class="tb-seat" data-slot-drop="coder">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-coder" for="vb-role-coder" class="tb-seat-label">${en ? "Lane 1 (Primary Coder)" : "Làn 1 (Viết code chính)"}</label>
              ${showMeeting ? `<span class="tb-meeting-tag">${en ? "Meeting: Engineering" : "Họp: Kỹ thuật"}</span>` : ""}
            </div>
            ${renderSeatSelect("vb-role-coder", "coder", roles.coder, roleModels.coder, en ? "Same as chat AI" : "Giống AI trả lời", "lbl-vb-role-coder")}
          </div>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-parallel" data-toggle-key="parallelCoders" ${parallelCoders ? "checked" : ""} />
            <span>${en ? "Allow 2 parallel coders" : "Cho hai người viết code cùng lúc"}</span>
          </label>
          <div class="tb-seat${parallelCoders || crossAudit ? "" : " is-dim"}" data-slot-drop="secondaryCoder">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-secondary-coder" for="vb-role-secondary-coder" class="tb-seat-label">${en ? "Lane 2 (Secondary Coder)" : "Làn 2 (Người viết thứ hai)"}</label>
            </div>
            ${renderSeatSelect("vb-role-secondary-coder", "secondaryCoder", secondaryCoder, roleModels.secondaryCoder, en ? "Same as primary coder" : "Giống người viết code chính", "lbl-vb-role-secondary-coder")}
          </div>
          ${renderStageDropzone("after-code", en ? "Read or Edit" : "Chỉ đọc / Sửa tệp")}
        </article>

        <article class="tb-col">
          <div class="tb-col-title">${en ? "4. Review & Checks" : "4. Kiểm tra & Rà soát"}</div>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-cross-audit" data-toggle-key="crossAudit" ${crossAudit ? "checked" : ""} />
            <span>${en ? "Peer cross-audit" : "Hai người viết kiểm tra chéo"}</span>
          </label>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-ui-check" data-toggle-key="uiCheck" ${uiCheck ? "checked" : ""} />
            <span>${en ? "UI Check in headless browser" : "UI Check bằng trình duyệt ẩn"}</span>
          </label>
          <div class="tb-seat" data-slot-drop="reviewer">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-reviewer" for="vb-role-reviewer" class="tb-seat-label">${en ? "Reviewer" : "Rà soát"}</label>
              ${showMeeting ? `<span class="tb-meeting-tag">${en ? "Meeting: Risk" : "Họp: Rủi ro"}</span>` : ""}
            </div>
            ${renderSeatSelect("vb-role-reviewer", "reviewer", roles.reviewer, roleModels.reviewer, en ? "Same as chat AI" : "Giống AI trả lời", "lbl-vb-role-reviewer")}
          </div>
          ${renderStageDropzone("review", en ? "Read-only" : "Chỉ đọc")}
        </article>
      </section>`
      }

      <section class="tb-fallback-bar" data-fallback-drop="true" aria-label="${en ? "Fallback AIs on quota limit" : "AI dự phòng khi hết lượt"}">
        <div class="tb-zone-label">
          <span style="color:var(--vb-bright);font-size:12.5px;">${en ? "Fallback AIs on quota exhaustion (automatic takeover in this order):" : "AI dự phòng khi hết lượt (tự vào làm thay theo thứ tự này):"}</span>
          <small>${en ? "Empty = ask you first" : "Để trống = luôn hỏi bạn trước"}</small>
        </div>
        <div class="tb-fallback-list">
          ${fallbackChips || `<span class="tb-muted">${en ? "None configured (app will ask you)." : "Chưa đặt AI dự phòng (app sẽ hỏi bạn)."}</span>`}
          ${
            availableForFallback.length
              ? renderSearchableSelect({
                  id: "vb-fallback-add",
                  groups: [
                    [
                      ["", `+ ${en ? "Add fallback AI…" : "Thêm AI dự phòng…"}`],
                      ...availableForFallback.map((id): RoleChoice => [id, agentName(id)]),
                    ],
                  ],
                  selected: "__unset__",
                  ariaLabel: en ? "Add fallback AI" : "Thêm AI dự phòng",
                  inlineWidth: true,
                })
              : ""
          }
        </div>
      </section>
    </div>
  </main>

  <dialog id="vb-role-dialog" class="tb-dialog" aria-labelledby="vb-role-dialog-title">
    <form method="dialog" class="tb-dialog-form" id="vb-role-form">
      <h2 id="vb-role-dialog-title" class="tb-title" style="font-size:15px;">${en ? "Custom Specialist Role" : "Vai trò chuyên gia"}</h2>
      <input type="hidden" id="vb-cr-id" value="" />
      <div>
        <label for="vb-cr-name" class="tb-seat-label">${en ? "Role name" : "Tên vai trò"}</label>
        <input id="vb-cr-name" class="tb-input" maxlength="60" required placeholder="${en ? "e.g. Security Auditor" : "Ví dụ: Người viết nội dung"}" />
      </div>
      <div>
        <label for="vb-cr-agent" class="tb-seat-label">${en ? "AI for this role" : "AI dùng cho vai này"}</label>
        ${renderSearchableSelect({
          id: "vb-cr-agent",
          groups: [[["", en ? "Same as chat AI" : "Giống AI trả lời"], ...connectedAgentOptions(...customRoles.map((r) => r.agent))]],
          selected: "",
        })}
      </div>
      <div>
        <label for="vb-cr-stage" class="tb-seat-label">${en ? "Stage" : "Khi nào làm việc"}</label>
        <select id="vb-cr-stage" class="tb-select">
          <option value="before-plan">${en ? "Before planning" : "Trước khi lập kế hoạch"}</option>
          <option value="after-code">${en ? "After coding" : "Sau khi viết code"}</option>
          <option value="review" selected>${en ? "During review" : "Cùng lúc rà soát"}</option>
        </select>
      </div>
      <div>
        <label for="vb-cr-access" class="tb-seat-label">${en ? "Access" : "Quyền"}</label>
        <select id="vb-cr-access" class="tb-select">
          <option value="read">${en ? "Read-only" : "Chỉ đọc"}</option>
          <option value="edit" disabled>${en ? "Can edit files (after coding only)" : "Được sửa tệp (chỉ sau khi viết code)"}</option>
        </select>
      </div>
      <div>
        <label for="vb-cr-instructions" class="tb-seat-label">${en ? "Instructions" : "Hướng dẫn"}</label>
        <textarea id="vb-cr-instructions" class="tb-textarea" maxlength="2000" placeholder="${en ? "What should this role focus on?" : "Vai này cần chú ý điều gì?"}"></textarea>
      </div>
      <div class="tb-dialog-actions">
        <button type="button" class="tb-btn" id="vb-cr-cancel">${en ? "Cancel" : "Hủy"}</button>
        <button type="submit" class="vb-btn-primary" id="vb-cr-save">${en ? "Save Role" : "Lưu vai trò"}</button>
      </div>
    </form>
  </dialog>`;
}
