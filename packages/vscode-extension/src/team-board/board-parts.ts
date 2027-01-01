import {
  CUSTOM_ROLE_STAGE_LABELS,
  type CustomRoleConfig,
  type CustomRoleStage,
  PRESET_CUSTOM_ROLES,
} from "../agents/custom-roles.ts";
import { TEAM_TEMPLATES, type TeamTemplateId } from "../agents/team-templates.ts";
import { API_AGENT_IDS, type AgentId, CLI_AGENT_IDS, isCliAgentId } from "../agents/types.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import {
  type RoleChoice,
  STAGE_LABELS_EN,
  STAGE_ORDER,
  TEMPLATE_LABELS_EN,
  type TeamBoardSlotId,
  type TeamBoardViewState,
  agentName,
  buildRoleModelChoices,
  isBoardAgentConnected,
  missingNote,
  modelOfApi,
} from "./board-state.ts";

/** The pieces that the columns and the flow diagram share. */
export function createBoardParts(state: TeamBoardViewState, en: boolean) {
  const { engine, roles, template, fallback, customRoles } = state.agentSettings;

  const engineAgent: AgentId = engine === "api" ? `api-${state.provider}` : engine;
  const allAgents: readonly AgentId[] = [...CLI_AGENT_IDS, ...API_AGENT_IDS];
  const connectedIds = allAgents.filter((id) => isBoardAgentConnected(id, state));

  const renderOptions = (selected: string, choices: readonly RoleChoice[]): string =>
    choices
      .map(
        ([value, label]) =>
          `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`,
      )
      .join("");

  const renderComboItems = (selected: string, groups: readonly RoleChoice[][]): string => {
    const parts: string[] = [];
    groups.forEach((group, gIdx) => {
      if (group.length === 0) return;
      if (gIdx > 0 && parts.length > 0) {
        parts.push(`<div class="tb-combo-sep" role="separator"></div>`);
      }
      for (const [value, label] of group) {
        const isOn = value === selected;
        parts.push(
          `<button type="button" class="tb-combo-opt" role="option" aria-selected="${isOn}" data-combo-value="${escapeHtml(value)}"><span class="tb-combo-check" aria-hidden="true">${isOn ? svgIcon("check", 12) : ""}</span><span class="tb-combo-opt-text">${escapeHtml(label)}</span></button>`,
        );
      }
    });
    return parts.join("");
  };

  const renderSearchableSelect = (opts: {
    readonly id: string;
    readonly slot?: TeamBoardSlotId;
    readonly groups: readonly RoleChoice[][];
    readonly selected: string;
    readonly ariaLabel?: string;
    readonly labelId?: string;
    readonly inlineWidth?: boolean;
  }): string => {
    const selectedLabel =
      opts.groups.flat().find(([value]) => value === opts.selected)?.[1] ??
      opts.groups[0]?.[0]?.[1] ??
      "";
    const popId = `${opts.id}-pop`;
    const btnA11y = opts.labelId
      ? ` aria-labelledby="${escapeHtml(opts.labelId)}"`
      : opts.ariaLabel
        ? ` aria-label="${escapeHtml(opts.ariaLabel)}"`
        : "";
    return `<div class="tb-combo${opts.inlineWidth ? " is-inline" : ""}" data-combo-for="${opts.id}"${opts.slot ? ` data-combo-slot="${opts.slot}"` : ""}>
      <select id="${opts.id}" class="tb-native-select"${opts.slot ? ` data-slot-select="${opts.slot}"` : ""}${opts.ariaLabel ? ` aria-label="${escapeHtml(opts.ariaLabel)}"` : ""} title="${escapeHtml(selectedLabel)}" tabindex="-1" aria-hidden="true">${opts.groups
        .map((g) => renderOptions(opts.selected, g))
        .join("<hr>")}</select>
      <button type="button" class="tb-combo-btn" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${popId}" data-combo-trigger="${opts.id}"${btnA11y} title="${escapeHtml(selectedLabel)}">
        <span class="tb-combo-label">${escapeHtml(selectedLabel)}</span>
        <span class="tb-combo-caret" aria-hidden="true">${svgIcon("chevronDown", 12)}</span>
      </button>
      <div id="${popId}" class="tb-combo-pop" popover>
        <div class="tb-combo-search-wrap">
          <input type="search" class="tb-combo-search" placeholder="${en ? "Search AI or model…" : "Tìm AI hoặc model…"}" aria-label="${en ? "Search AI or model" : "Tìm AI hoặc model"}" autocomplete="off" />
        </div>
        <div class="tb-combo-list" role="listbox">${renderComboItems(opts.selected, opts.groups)}</div>
        <div class="tb-combo-empty" hidden>${en ? "No matching models" : "Không tìm thấy model phù hợp"}</div>
      </div>
    </div>`;
  };

  const renderSeatSelect = (
    selectId: string,
    slot: TeamBoardSlotId,
    agent: AgentId | "",
    pinnedModel: string | undefined,
    sameAsLabel: string,
    labelId: string,
  ): string => {
    const fallbackAgent = slot === "secondaryCoder" ? roles.coder || engineAgent : engineAgent;
    const current = agent || (pinnedModel ? fallbackAgent : null);
    const { selected, groups } = buildRoleModelChoices(state, current, pinnedModel ?? "", false, en);
    return renderSearchableSelect({
      id: selectId,
      slot,
      groups: [[["", sameAsLabel]], ...groups],
      selected,
      labelId,
    });
  };

  const connectedAgentOptions = (...alsoShow: string[]): RoleChoice[] =>
    allAgents
      .filter((id) => isBoardAgentConnected(id, state) || alsoShow.includes(id))
      .map((id): RoleChoice => {
        const model = isCliAgentId(id) ? state.agentSettings.models[id] : modelOfApi(id, state);
        const name = state.agentModels[id]?.find((m) => m.id === model)?.name ?? model;
        return [
          id,
          [agentName(id), name].filter(Boolean).join(" · ") +
            (isBoardAgentConnected(id, state) ? "" : missingNote(id, state, en)),
        ];
      });

  const stageLabel = (stage: CustomRoleStage): string =>
    en ? STAGE_LABELS_EN[stage] : CUSTOM_ROLE_STAGE_LABELS[stage];

  const renderRoleCard = (role: CustomRoleConfig, idxInStage: number, totalInStage: number): string => {
    const stageIdx = STAGE_ORDER.indexOf(role.stage);
    const agentText = role.agent ? agentName(role.agent) : en ? "Same as chat AI" : "Giống AI trả lời";
    const accessText =
      role.stage === "after-code" && role.access === "edit"
        ? en
          ? "Can edit files"
          : "Được sửa tệp"
        : en
          ? "Read-only"
          : "Chỉ đọc";
    return `<div class="tb-role-card${role.enabled ? "" : " is-off"}" tabindex="0" data-role-card="${escapeHtml(role.id)}" data-role-stage="${role.stage}" data-role-index="${idxInStage}" aria-label="${escapeHtml(role.name)} (${escapeHtml(stageLabel(role.stage))}, ${escapeHtml(accessText)})">
      <div class="tb-role-head">
        <span class="tb-grip" data-drag-role="${escapeHtml(role.id)}" title="${en ? "Drag to another stage or reorder (or use Alt + Arrow keys)" : "Kéo sang chặng khác hoặc đổi thứ tự (hoặc dùng Alt + phím mũi tên)"}" aria-hidden="true">${svgIcon("grip", 13)}</span>
        <div class="tb-role-meta">
          <div class="tb-role-name">${escapeHtml(role.name)}${role.enabled ? "" : en ? " (disabled)" : " (đang tắt)"}</div>
          <div class="tb-role-sub"><span class="tb-badge">${escapeHtml(accessText)}</span> · ${escapeHtml(agentText)}</div>
        </div>
      </div>
      ${role.instructions ? `<div class="tb-role-note">${escapeHtml(role.instructions.slice(0, 120))}${role.instructions.length > 120 ? "…" : ""}</div>` : ""}
      <div class="tb-role-actions">
        <button type="button" class="tb-btn-xs" data-role-move="prev-stage" data-role-id="${escapeHtml(role.id)}" title="${en ? "Move to earlier stage" : "Chuyển sang chặng trước"}" aria-label="${escapeHtml(en ? `Move ${role.name} to earlier stage` : `Chuyển ${role.name} sang chặng trước`)}" ${stageIdx <= 0 ? "disabled" : ""}>${svgIcon("arrowLeft", 12)}</button>
        <button type="button" class="tb-btn-xs" data-role-move="next-stage" data-role-id="${escapeHtml(role.id)}" title="${en ? "Move to later stage" : "Chuyển sang chặng sau"}" aria-label="${escapeHtml(en ? `Move ${role.name} to later stage` : `Chuyển ${role.name} sang chặng sau`)}" ${stageIdx >= STAGE_ORDER.length - 1 ? "disabled" : ""}>${svgIcon("arrowRight", 12)}</button>
        <button type="button" class="tb-btn-xs" data-role-move="up" data-role-id="${escapeHtml(role.id)}" title="${en ? "Move up" : "Chuyển lên"}" aria-label="${escapeHtml(en ? `Move ${role.name} up` : `Chuyển ${role.name} lên`)}" ${idxInStage === 0 ? "disabled" : ""}>${svgIcon("arrowUp", 12)}</button>
        <button type="button" class="tb-btn-xs" data-role-move="down" data-role-id="${escapeHtml(role.id)}" title="${en ? "Move down" : "Chuyển xuống"}" aria-label="${escapeHtml(en ? `Move ${role.name} down` : `Chuyển ${role.name} xuống`)}" ${idxInStage >= totalInStage - 1 ? "disabled" : ""}>${svgIcon("arrowDown", 12)}</button>
        <button type="button" class="tb-btn-xs" data-action="toggleCustomRole" data-role-id="${escapeHtml(role.id)}">${role.enabled ? (en ? "Disable" : "Tắt") : en ? "Enable" : "Bật"}</button>
        <button type="button" class="tb-btn-xs" data-edit-role="${escapeHtml(role.id)}">${en ? "Edit" : "Sửa"}</button>
        <button type="button" class="tb-btn-xs tb-btn-remove" data-action="removeCustomRole" data-role-id="${escapeHtml(role.id)}" aria-label="${escapeHtml(en ? `Remove role ${role.name}` : `Xóa vai trò ${role.name}`)}" title="${en ? "Remove role" : "Xóa vai trò"}">${svgIcon("close", 12)}</button>
      </div>
    </div>`;
  };

  const renderStageDropzone = (stage: CustomRoleStage, accessHint: string): string => {
    const inStage = customRoles.filter((r) => r.stage === stage);
    return `<div class="tb-dropzone" data-stage-drop="${stage}" aria-label="${escapeHtml(stageLabel(stage))}">
      <div class="tb-zone-label"><span>${en ? "Specialists" : "Vai chuyên gia"}</span><small>${escapeHtml(accessHint)}</small></div>
      ${
        inStage.length
          ? inStage.map((r, i) => renderRoleCard(r, i, inStage.length)).join("")
          : `<div class="tb-empty-zone">${en ? "Drop a specialist here or click + above" : "Thả vai chuyên gia vào đây hoặc bấm + ở trên"}</div>`
      }
    </div>`;
  };

  const connectedChips = connectedIds.length
    ? connectedIds
        .map((id) => {
          const defModel = isCliAgentId(id) ? (state.agentSettings.models[id] ?? "") : modelOfApi(id, state);
          return `<button type="button" class="tb-chip" data-drag-agent="${escapeHtml(id)}" data-drag-model="${escapeHtml(defModel)}" title="${en ? "Drag onto a seat or fallback row below" : "Kéo thả vào ghế hoặc hàng dự phòng bên dưới"}"><span class="tb-grip" aria-hidden="true">${svgIcon("grip", 12)}</span><span>${escapeHtml(agentName(id))}</span></button>`;
        })
        .join("")
    : `<span class="tb-muted">${en ? "No AI connected yet. Sign in or enter an API key in Settings." : "Chưa có AI nào kết nối. Hãy đăng nhập hoặc nhập API key trong Cài đặt."}</span>`;

  const presetChips = PRESET_CUSTOM_ROLES.map((p) => {
    const added = customRoles.some((r) => r.id === p.id);
    return `<button type="button" class="tb-chip ${added ? "is-added" : ""}" data-action="addPresetRole" data-preset="${escapeHtml(p.id)}" data-drag-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.instructions)}"><span aria-hidden="true" style="display:inline-flex;">${added ? svgIcon("check", 12) : svgIcon("plus", 12)}</span><span>${escapeHtml(p.name)}</span></button>`;
  }).join("");

  const templateChoices = (Object.keys(TEAM_TEMPLATES) as TeamTemplateId[]).map(
    (id): RoleChoice => [id, en ? TEMPLATE_LABELS_EN[id] : TEAM_TEMPLATES[id].label],
  );

  const fallbackChips = fallback
    .map(
      (id, idx) => `<div class="tb-fallback-chip" data-fallback-item="${escapeHtml(id)}" data-fallback-index="${idx}">
      <span class="tb-grip" data-drag-fallback="${escapeHtml(id)}" aria-hidden="true">${svgIcon("grip", 12)}</span>
      <span><b>${idx + 1}.</b> ${escapeHtml(agentName(id))}${isBoardAgentConnected(id, state) ? "" : escapeHtml(missingNote(id, state, en))}</span>
      <button type="button" class="tb-btn-xs" data-fallback-move="-1" data-agent="${escapeHtml(id)}" aria-label="${en ? `Move ${agentName(id)} earlier` : `Đưa ${agentName(id)} lên trước`}" ${idx === 0 ? "disabled" : ""}>${svgIcon("arrowLeft", 12)}</button>
      <button type="button" class="tb-btn-xs" data-fallback-move="1" data-agent="${escapeHtml(id)}" aria-label="${en ? `Move ${agentName(id)} later` : `Đưa ${agentName(id)} ra sau`}" ${idx >= fallback.length - 1 ? "disabled" : ""}>${svgIcon("arrowRight", 12)}</button>
      <button type="button" class="tb-btn-xs" data-fallback-remove="${escapeHtml(id)}" aria-label="${en ? `Remove ${agentName(id)} from fallback` : `Bỏ ${agentName(id)} khỏi dự phòng`}">${svgIcon("close", 12)}</button>
    </div>`,
    )
    .join("");

  const availableForFallback = connectedIds.filter((id) => !fallback.includes(id));

  return {
    engineAgent,
    stageLabel,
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
  };
}

export type BoardParts = ReturnType<typeof createBoardParts>;
