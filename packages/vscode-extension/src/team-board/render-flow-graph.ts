import type { CustomRoleStage } from "../agents/custom-roles.ts";
import { type AgentId, isCliAgentId } from "../agents/types.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import type { BoardParts } from "./board-parts.ts";
import {
  type LiveFeedStageId,
  type TeamBoardSlotId,
  type TeamBoardViewState,
  agentName,
  modelOfApi,
} from "./board-state.ts";

export function liveStageName(stage: LiveFeedStageId, en: boolean): string {
  const mapVi: Record<LiveFeedStageId, string> = {
    meeting: "Họp đặc tả",
    "decision-gate": "Cổng quyết định",
    "before-plan": "Trước kế hoạch",
    planner: "Lập kế hoạch",
    coder: "Viết code",
    merge: "Gộp 3 chiều",
    "after-code": "Sau viết code",
    checks: "Chạy kiểm tra",
    reviewer: "Rà soát",
    done: "Xem Diff & Áp dụng",
  };
  const mapEn: Record<LiveFeedStageId, string> = {
    meeting: "Spec Meeting",
    "decision-gate": "Decision Gate",
    "before-plan": "Before Planning",
    planner: "Planner",
    coder: "Coding",
    merge: "3-Way Merge",
    "after-code": "After Coding",
    checks: "Checks",
    reviewer: "Reviewer",
    done: "Review Diff & Apply",
  };
  return en ? mapEn[stage] : mapVi[stage];
}

export function renderFlowSection(state: TeamBoardViewState, en: boolean, parts: BoardParts): string {
  const liveRun = state.liveRun ?? null;
  const showMeeting = state.showMeetingLabels !== false;
  const { roles, secondaryCoder, roleModels, parallelCoders, crossAudit, decisionGate, uiCheck, fallback, customRoles } = state.agentSettings;
  const { engineAgent, stageLabel, renderStageDropzone, renderSeatSelect } = parts;

  const describeSeatShort = (
    slot: TeamBoardSlotId,
    agent: AgentId | "",
    pinnedModel: string | undefined,
    fallbackText: string,
  ): string => {
    const fallbackAgent = slot === "secondaryCoder" ? roles.coder || engineAgent : engineAgent;
    const resolved = agent || (pinnedModel ? fallbackAgent : null);
    if (!resolved) return fallbackText;
    const modelLabel = pinnedModel
      ? (state.agentModels[resolved]?.find((m) => m.id === pinnedModel)?.name ?? pinnedModel)
      : isCliAgentId(resolved)
        ? (state.agentSettings.models[resolved] ?? "")
        : modelOfApi(resolved, state);
    return [agentName(resolved), modelLabel].filter(Boolean).join(" · ");
  };

  type FlowNodeKey =
    | "meeting"
    | "decision-gate"
    | "planner"
    | "coder"
    | "secondaryCoder"
    | "after-code"
    | "checks"
    | "reviewer"
    | "done";

  const flowNodeLiveClass = (key: FlowNodeKey): string => {
    if (!liveRun) return "";
    const active = liveRun.activeStage;
    const states = liveRun.stageStates ?? {};
    const matchesActive =
      (key === "meeting" && active === "meeting") ||
      (key === "decision-gate" && (active === "decision-gate" || active === "before-plan")) ||
      (key === "planner" && active === "planner") ||
      (key === "coder" &&
        active === "coder" &&
        (!liveRun.activeLanes?.length || liveRun.activeLanes.includes("lane-1"))) ||
      (key === "secondaryCoder" &&
        active === "coder" &&
        (liveRun.activeLanes?.includes("lane-2") ?? parallelCoders)) ||
      (key === "after-code" && (active === "merge" || active === "after-code")) ||
      (key === "checks" && active === "checks") ||
      (key === "reviewer" && active === "reviewer") ||
      (key === "done" && active === "done");
    if (matchesActive) return liveRun.paused ? " is-live-paused" : " is-live-running";
    const mappedState =
      key === "decision-gate"
        ? (states["decision-gate"] ?? states["before-plan"])
        : key === "after-code"
          ? (states["after-code"] ?? states.merge)
          : key === "secondaryCoder"
            ? states.coder
            : states[key as LiveFeedStageId];
    if (mappedState === "warning") return " is-live-warn";
    if (mappedState === "done") return " is-live-done";
    return "";
  };

  const wireClass = (toKey: FlowNodeKey, dashed = false): string => {
    const cls = ["tb-flow-wire"];
    if (dashed) cls.push("is-dashed");
    const nodeCls = flowNodeLiveClass(toKey);
    if (nodeCls.includes("is-live-running")) cls.push("is-live-wire");
    else if (nodeCls.includes("is-live-done")) cls.push("is-done-wire");
    return cls.join(" ");
  };

  const bezierPath = (x1: number, y1: number, x2: number, y2: number): string => {
    const dx = Math.max(28, Math.round(Math.abs(x2 - x1) * 0.45));
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  const renderFlowSpecialists = (stage: CustomRoleStage, x: number, y: number, w: number): string => {
    const list = customRoles.filter((r) => r.stage === stage);
    const pills = list
      .map((r) => {
        const readOnly = r.stage !== "after-code" || r.access !== "edit";
        const badgeText = readOnly
          ? en
            ? "Read-only"
            : "Chỉ đọc"
          : en
            ? "Can edit files"
            : "Được sửa tệp";
        return `<button type="button" class="tb-subnode tb-subnode-role${r.enabled ? "" : " is-off"}" data-edit-role="${escapeHtml(r.id)}" data-role-card="${escapeHtml(r.id)}" data-role-stage="${r.stage}" data-role-index="${list.indexOf(r)}" title="${escapeHtml(r.instructions || r.name)}">
          ${readOnly ? `<span class="tb-shield" aria-hidden="true">${svgIcon("shield", 11)}</span>` : svgIcon("code", 11)}
          <span class="tb-subnode-name">${escapeHtml(r.name)}</span>
          <span class="tb-subnode-tag">${escapeHtml(badgeText)}</span>
        </button>`;
      })
      .join("");
    return `<div class="tb-subnode-stack" data-stage-drop="${stage}" style="left:${x}px;top:${y}px;width:${w}px;" aria-label="${escapeHtml(stageLabel(stage))}">
      ${pills}
      <button type="button" class="tb-subnode tb-subnode-add" data-flow-add-role="${stage}">${svgIcon("plus", 11)}<span>${en ? "Add specialist" : "Thêm chuyên gia"}</span></button>
    </div>`;
  };

  const c1Y = parallelCoders ? 44 : 110;
  const c1CenterY = c1Y + 46;
  const c2Y = parallelCoders ? 196 : 236;
  const c2CenterY = c2Y + 42;
  const mainY = 110;
  const mainCenterY = mainY + 46;

  const wires: string[] = [
    // Main horizontal Cubic Bezier pipeline
    `<path class="${wireClass("decision-gate")}" d="${bezierPath(172, mainCenterY, 208, mainCenterY)}" />`,
    `<path class="${wireClass("planner")}" d="${bezierPath(380, mainCenterY, 416, mainCenterY)}" />`,
    `<path class="${wireClass("coder")}" d="${bezierPath(584, mainCenterY, 624, c1CenterY)}" />`,
    `<path class="${wireClass("secondaryCoder", !parallelCoders)}" d="${bezierPath(584, mainCenterY, 624, c2CenterY)}" />`,
    `<path class="${wireClass("after-code")}" d="${bezierPath(804, c1CenterY, 844, mainCenterY)}" />`,
    ...(parallelCoders
      ? [`<path class="${wireClass("after-code")}" d="${bezierPath(804, c2CenterY, 844, mainCenterY)}" />`]
      : []),
    `<path class="${wireClass("checks")}" d="${bezierPath(1020, mainCenterY, 1056, mainCenterY)}" />`,
    `<path class="${wireClass("reviewer")}" d="${bezierPath(1208, mainCenterY, 1244, mainCenterY)}" />`,
    `<path class="${wireClass("done")}" d="${bezierPath(1416, mainCenterY, 1452, mainCenterY)}" />`,
    // Dashed fix-loop feedback arc Reviewer -> Coder 1
    `<path class="tb-flow-wire is-dashed is-feedback" d="M 1330 ${mainY} C 1330 12, 714 12, 714 ${c1Y}" />`,
    // Dashed vertical satellite sub-node tethers
    `<line class="tb-flow-tether" x1="294" y1="${mainY + 92}" x2="294" y2="250" />`,
    `<line class="tb-flow-tether" x1="500" y1="${mainY + 92}" x2="500" y2="250" />`,
    `<line class="tb-flow-tether" x1="714" y1="${c1Y + 92}" x2="714" y2="${c1Y + 108}" />`,
    ...(parallelCoders
      ? [`<line class="tb-flow-tether" x1="714" y1="${c2Y + 92}" x2="714" y2="${c2Y + 108}" />`]
      : []),
    `<line class="tb-flow-tether" x1="932" y1="${mainY + 92}" x2="932" y2="250" />`,
    `<line class="tb-flow-tether" x1="1330" y1="${mainY + 92}" x2="1330" y2="250" />`,
  ];

  const plannerShort = describeSeatShort(
    "planner",
    roles.planner,
    roleModels.planner,
    en ? "Same as chat AI" : "Giống AI trả lời",
  );
  const coder1Short = describeSeatShort(
    "coder",
    roles.coder,
    roleModels.coder,
    en ? "Same as chat AI" : "Giống AI trả lời",
  );
  const coder2Short = describeSeatShort(
    "secondaryCoder",
    secondaryCoder,
    roleModels.secondaryCoder,
    en ? "Same as primary coder" : "Giống người viết code chính",
  );
  const reviewerShort = describeSeatShort(
    "reviewer",
    roles.reviewer,
    roleModels.reviewer,
    en ? "Same as chat AI" : "Giống AI trả lời",
  );

  const fallbackChainHtml = fallback.length
    ? fallback
        .map(
          (id, idx) =>
            `<span class="tb-flow-fb-node"><b>${idx + 1}.</b> ${escapeHtml(agentName(id))}</span><span class="tb-flow-fb-arrow" aria-hidden="true">${svgIcon("arrowRight", 12)}</span>`,
        )
        .join("") + `<span class="tb-flow-fb-ask">${en ? "Ask you" : "Hỏi bạn"}</span>`
    : `<span class="tb-muted">${en ? "Direct: Ask you on quota exhaustion" : "Trực tiếp: Hỏi bạn ngay khi hết lượt"}</span>`;

  return `<div class="tb-flow-layout">
      <div class="tb-flow-main">
        <div class="tb-flow-bar">
          <div class="tb-flow-hint">${svgIcon("git", 13)}<span>${en ? "Click any stage to configure in the right Inspector, drag AIs onto nodes, or drag background to pan." : "Bấm vào chặng bất kỳ để chỉnh ở ngăn bên phải, kéo AI thả vào nút, hoặc kéo nền để dịch chuyển."}</span></div>
          <div class="tb-flow-zoom" role="group" aria-label="${en ? "Diagram zoom" : "Thu phóng sơ đồ"}">
            <button type="button" class="tb-btn-xs" data-flow-zoom="0.75">75%</button>
            <button type="button" class="tb-btn-xs is-zoom-on" data-flow-zoom="1">100%</button>
            <button type="button" class="tb-btn-xs" data-flow-zoom="fit">${en ? "Fit" : "Vừa khung"}</button>
          </div>
        </div>

        <div class="tb-flow-viewport" id="vb-flow-viewport" tabindex="0" aria-label="${en ? "AI team pipeline flow diagram" : "Sơ đồ luồng đường ống đội AI"}">
          <div class="tb-flow-canvas" id="vb-flow-canvas">
            <svg class="tb-flow-wires" viewBox="0 0 1580 410" preserveAspectRatio="xMinYMin meet" aria-hidden="true">
              ${wires.join("")}
            </svg>

            <button type="button" class="tb-flow-node${flowNodeLiveClass("meeting")}" data-flow-inspect="meeting" style="left:20px;top:${mainY}px;width:152px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("shield", 13)}</span><span class="tb-flow-step">${en ? "Spec" : "Đặc tả"}</span></span>
              <strong class="tb-flow-title">${en ? "Spec Meeting" : "Họp đặc tả"}</strong>
              <span class="tb-flow-meta">${en ? "3 read-only seats" : "3 vai chỉ đọc"}</span>
            </button>

            <button type="button" class="tb-flow-node${flowNodeLiveClass("decision-gate")}" data-flow-inspect="decision-gate" data-stage-drop="before-plan" style="left:208px;top:${mainY}px;width:172px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("shield", 13)}</span><span class="tb-flow-pill">${decisionGate ? (en ? "Gate: On" : "Cổng: Bật") : en ? "Gate: Off" : "Cổng: Tắt"}</span></span>
              <strong class="tb-flow-title">${en ? "Decision Gate" : "Cổng quyết định"}</strong>
              <span class="tb-flow-meta">${en ? "Conflicts & reuse check" : "Kiểm tra xung đột & tái sử dụng"}</span>
            </button>
            ${renderFlowSpecialists("before-plan", 200, 250, 188)}

            <button type="button" class="tb-flow-node${flowNodeLiveClass("planner")}" data-flow-inspect="planner" data-slot-drop="planner" style="left:416px;top:${mainY}px;width:168px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("layers", 13)}</span>${showMeeting ? `<span class="tb-flow-pill">${en ? "Meeting: Product" : "Họp: Sản phẩm"}</span>` : ""}</span>
              <strong class="tb-flow-title">${en ? "Planner" : "Lập kế hoạch"}</strong>
              <span class="tb-flow-meta">${escapeHtml(plannerShort)}</span>
            </button>
            <button type="button" class="tb-subnode tb-subnode-model" data-flow-inspect="planner" data-slot-drop="planner" style="left:416px;top:250px;width:168px;" title="${escapeHtml(plannerShort)}">
              ${svgIcon("sparkle", 11)}<span class="tb-subnode-name">${escapeHtml(plannerShort)}</span>
            </button>

            <button type="button" class="tb-flow-node${flowNodeLiveClass("coder")}" data-flow-inspect="coder" data-slot-drop="coder" style="left:624px;top:${c1Y}px;width:180px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("code", 13)}</span>${showMeeting ? `<span class="tb-flow-pill">${en ? "Meeting: Engineering" : "Họp: Kỹ thuật"}</span>` : ""}</span>
              <strong class="tb-flow-title">${en ? "Coder 1 (Primary)" : "Viết code 1 (Chính)"}</strong>
              <span class="tb-flow-meta">${escapeHtml(coder1Short)}</span>
            </button>
            <button type="button" class="tb-subnode tb-subnode-model" data-flow-inspect="coder" data-slot-drop="coder" style="left:624px;top:${c1Y + 104}px;width:180px;" title="${escapeHtml(coder1Short)}">
              ${svgIcon("sparkle", 11)}<span class="tb-subnode-name">${escapeHtml(coder1Short)}</span>
            </button>

            ${
              parallelCoders
                ? `<button type="button" class="tb-flow-node${flowNodeLiveClass("secondaryCoder")}" data-flow-inspect="secondaryCoder" data-slot-drop="secondaryCoder" style="left:624px;top:${c2Y}px;width:180px;">
                    <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("code", 13)}</span><span class="tb-flow-pill">${en ? "Parallel fork" : "Nhánh song song"}</span></span>
                    <strong class="tb-flow-title">${en ? "Coder 2 (Parallel)" : "Viết code 2 (Song song)"}</strong>
                    <span class="tb-flow-meta">${escapeHtml(coder2Short)}</span>
                  </button>
                  <button type="button" class="tb-subnode tb-subnode-model" data-flow-inspect="secondaryCoder" data-slot-drop="secondaryCoder" style="left:624px;top:${c2Y + 104}px;width:180px;" title="${escapeHtml(coder2Short)}">
                    ${svgIcon("sparkle", 11)}<span class="tb-subnode-name">${escapeHtml(coder2Short)}</span>
                  </button>`
                : `<button type="button" class="tb-flow-node is-ghost-branch" data-flow-enable-parallel="true" style="left:624px;top:${c2Y}px;width:180px;">
                    <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("plus", 13)}</span><span class="tb-flow-step">${en ? "Lane 2" : "Làn 2"}</span></span>
                    <strong class="tb-flow-title">${en ? "Enable 2 parallel coders" : "Bật 2 AI viết song song"}</strong>
                    <span class="tb-flow-meta">${en ? "Click to split parallel fork" : "Bấm để mở nhánh viết song song"}</span>
                  </button>`
            }

            <button type="button" class="tb-flow-node${flowNodeLiveClass("after-code")}" data-flow-inspect="after-code" data-stage-drop="after-code" style="left:844px;top:${mainY}px;width:176px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("git", 13)}</span><span class="tb-flow-step">${en ? "3-way merge" : "Gộp 3 chiều"}</span></span>
              <strong class="tb-flow-title">${en ? "Merge & After-Code" : "Gộp & Sau viết code"}</strong>
              <span class="tb-flow-meta">${en ? "Patience merge + specialists" : "Gộp cấu trúc + vai chuyên gia"}</span>
            </button>
            ${renderFlowSpecialists("after-code", 838, 250, 188)}

            <button type="button" class="tb-flow-node${flowNodeLiveClass("checks")}" data-flow-inspect="checks" style="left:1056px;top:${mainY}px;width:152px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("play", 13)}</span><span class="tb-flow-pill">${uiCheck ? "UI Check: On" : "UI Check: Off"}</span></span>
              <strong class="tb-flow-title">${en ? "Checks" : "Chạy kiểm tra"}</strong>
              <span class="tb-flow-meta">${en ? "Approved scripts & UI" : "Lệnh đã duyệt & giao diện"}</span>
            </button>

            <button type="button" class="tb-flow-node${flowNodeLiveClass("reviewer")}" data-flow-inspect="reviewer" data-slot-drop="reviewer" data-stage-drop="review" style="left:1244px;top:${mainY}px;width:172px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("shield", 13)}</span>${showMeeting ? `<span class="tb-flow-pill">${en ? "Meeting: Risk" : "Họp: Rủi ro"}</span>` : ""}</span>
              <strong class="tb-flow-title">${en ? "Reviewer" : "Kiểm tra & Rà soát"}</strong>
              <span class="tb-flow-meta">${escapeHtml(reviewerShort)}</span>
            </button>
            ${renderFlowSpecialists("review", 1236, 250, 188)}

            <button type="button" class="tb-flow-node${flowNodeLiveClass("done")}" data-flow-inspect="done" style="left:1452px;top:${mainY}px;width:112px;">
              <span class="tb-flow-node-top"><span class="tb-flow-icon">${svgIcon("check", 13)}</span></span>
              <strong class="tb-flow-title">${en ? "Diff & Apply" : "Xem Diff & Áp dụng"}</strong>
              <span class="tb-flow-meta">${en ? "Secret scan + Undo" : "Quét khóa + Hoàn tác"}</span>
            </button>
          </div>
        </div>

        <div class="tb-flow-fb-chain">
          <span class="tb-tray-label">${en ? "Fallback chain:" : "Chuỗi dự phòng:"}</span>
          ${fallbackChainHtml}
        </div>
      </div>

      <aside id="vb-flow-inspector" class="tb-inspector" aria-label="${en ? "Stage Inspector" : "Ngăn chỉnh sửa chặng"}" hidden>
        <div class="tb-inspector-head">
          <strong id="vb-inspector-title" class="tb-col-title">${en ? "Stage Settings" : "Cài đặt chặng"}</strong>
          <button type="button" class="tb-btn-xs" id="vb-inspector-close" aria-label="${en ? "Close inspector" : "Đóng ngăn chỉnh sửa"}">${svgIcon("close", 12)}</button>
        </div>

        <div class="tb-inspector-section" data-inspector-panel="meeting" hidden>
          <div class="tb-muted">${en ? "Spec Meeting runs 3 read-only viewpoints (Product, Engineering, Risk) using your Planner, Primary Coder, and Reviewer seats." : "Họp đặc tả chạy 3 góc nhìn chỉ-đọc (Sản phẩm, Kỹ thuật, Rủi ro) theo đúng 3 ghế Lập kế hoạch, Viết code 1 và Rà soát."}</div>
          <div class="tb-inspector-links">
            <button type="button" class="tb-btn" data-flow-jump="planner">${en ? "Configure Product (Planner)" : "Chỉnh ghế Sản phẩm (Lập kế hoạch)"}</button>
            <button type="button" class="tb-btn" data-flow-jump="coder">${en ? "Configure Engineering (Coder 1)" : "Chỉnh ghế Kỹ thuật (Viết code 1)"}</button>
            <button type="button" class="tb-btn" data-flow-jump="reviewer">${en ? "Configure Risk (Reviewer)" : "Chỉnh ghế Rủi ro (Rà soát)"}</button>
          </div>
        </div>

        <div class="tb-inspector-section" data-inspector-panel="decision-gate" hidden>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-decision-gate" data-toggle-key="decisionGate" ${decisionGate ? "checked" : ""} />
            <span>${en ? "Check conflicts & reuse existing code" : "Kiểm tra xung đột và dùng lại code"}</span>
          </label>
          ${renderStageDropzone("before-plan", en ? "Read-only" : "Chỉ đọc")}
        </div>

        <div class="tb-inspector-section" data-inspector-panel="planner" hidden>
          <div class="tb-seat" data-slot-drop="planner">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-planner" for="vb-role-planner" class="tb-seat-label">${en ? "Planner" : "Lập kế hoạch"}</label>
              ${showMeeting ? `<span class="tb-meeting-tag">${en ? "Meeting: Product" : "Họp: Sản phẩm"}</span>` : ""}
            </div>
            ${renderSeatSelect("vb-role-planner", "planner", roles.planner, roleModels.planner, en ? "Same as chat AI" : "Giống AI trả lời", "lbl-vb-role-planner")}
          </div>
        </div>

        <div class="tb-inspector-section" data-inspector-panel="coder" hidden>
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
        </div>

        <div class="tb-inspector-section" data-inspector-panel="secondaryCoder" hidden>
          <div class="tb-seat" data-slot-drop="secondaryCoder">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-secondary-coder" for="vb-role-secondary-coder" class="tb-seat-label">${en ? "Lane 2 (Secondary Coder)" : "Làn 2 (Người viết thứ hai)"}</label>
            </div>
            ${renderSeatSelect("vb-role-secondary-coder", "secondaryCoder", secondaryCoder, roleModels.secondaryCoder, en ? "Same as primary coder" : "Giống người viết code chính", "lbl-vb-role-secondary-coder")}
          </div>
        </div>

        <div class="tb-inspector-section" data-inspector-panel="after-code" hidden>
          <div class="tb-muted">${en ? "Specialists here may be Read-only or Can edit files inside the isolated workspace copy." : "Chuyên gia ở chặng này có thể Chỉ đọc hoặc Được sửa tệp bên trong bản sao cô lập."}</div>
          ${renderStageDropzone("after-code", en ? "Read or Edit" : "Chỉ đọc / Sửa tệp")}
        </div>

        <div class="tb-inspector-section" data-inspector-panel="checks" hidden>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-ui-check" data-toggle-key="uiCheck" ${uiCheck ? "checked" : ""} />
            <span>${en ? "UI Check in headless browser (reports only to you)" : "UI Check bằng trình duyệt ẩn (chỉ báo cho bạn)"}</span>
          </label>
        </div>

        <div class="tb-inspector-section" data-inspector-panel="reviewer" hidden>
          <label class="tb-toggle">
            <input type="checkbox" id="vb-cross-audit" data-toggle-key="crossAudit" ${crossAudit ? "checked" : ""} />
            <span>${en ? "Peer cross-audit" : "Hai người viết kiểm tra chéo"}</span>
          </label>
          <div class="tb-seat" data-slot-drop="reviewer">
            <div class="tb-seat-head">
              <label id="lbl-vb-role-reviewer" for="vb-role-reviewer" class="tb-seat-label">${en ? "Reviewer" : "Rà soát"}</label>
              ${showMeeting ? `<span class="tb-meeting-tag">${en ? "Meeting: Risk" : "Họp: Rủi ro"}</span>` : ""}
            </div>
            ${renderSeatSelect("vb-role-reviewer", "reviewer", roles.reviewer, roleModels.reviewer, en ? "Same as chat AI" : "Giống AI trả lời", "lbl-vb-role-reviewer")}
          </div>
          ${renderStageDropzone("review", en ? "Read-only" : "Chỉ đọc")}
        </div>

        <div class="tb-inspector-section" data-inspector-panel="done" hidden>
          <div class="tb-muted">${en ? "Every proposed change is scanned for leaked secrets and reviewed in VS Code Diff before touching your real workspace, with full Undo support." : "Mọi thay đổi đề xuất đều được quét khóa bí mật và mở VS Code Diff để bạn duyệt trước khi chạm vào dự án thật, kèm hỗ trợ Hoàn tác đầy đủ."}</div>
        </div>
      </aside>
    </div>`;
}
