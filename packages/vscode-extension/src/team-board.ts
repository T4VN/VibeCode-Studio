import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { DEFAULT_AI_MODELS, type AiProviderId } from "@vibecode/studio-ui";
import type { AgentSettings, RoleModelPins } from "./agents/agent-controller.ts";
import { CLI_INFO, type CliStatus } from "./agents/cli-locator.ts";
import {
  createCustomRoleId,
  CUSTOM_ROLE_STAGE_LABELS,
  isCustomRoleStage,
  PRESET_CUSTOM_ROLES,
  sanitizeCustomRoles,
  type CustomRoleConfig,
  type CustomRoleStage,
} from "./agents/custom-roles.ts";
import { autoModelLabel, type AgentModel } from "./agents/models.ts";
import { isTeamTemplateId, TEAM_TEMPLATES, type TeamTemplateId } from "./agents/team-templates.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  CLI_AGENT_IDS,
  isAgentId,
  isCliAgentId,
  type AgentId,
  type ApiAgentId,
} from "./agents/types.ts";
import { currentUiLanguage, type UiLanguage } from "./i18n.ts";
import { escapeHtml, pageColorsCss, svgIcon } from "./webview-ui-kit.ts";

export interface TeamBoardViewState {
  readonly provider: AiProviderId;
  readonly model: string;
  readonly configuredProviders: readonly AiProviderId[];
  readonly cliStatuses: readonly CliStatus[];
  readonly agentSettings: AgentSettings;
  readonly agentModels: Readonly<Partial<Record<AgentId, readonly AgentModel[]>>>;
  /** True once the Meeting mode is enabled on the Specs tab (PR 8+). Defaults to true so parallel role hints show. */
  readonly showMeetingLabels?: boolean;
}

export type TeamBoardSlotId = "planner" | "coder" | "secondaryCoder" | "reviewer";

export type TeamBoardPatch =
  | { readonly type: "assignSlot"; readonly slot: TeamBoardSlotId; readonly agent: AgentId | ""; readonly model: string }
  | { readonly type: "setToggle"; readonly key: "parallelCoders" | "crossAudit" | "decisionGate" | "uiCheck"; readonly value: boolean }
  | { readonly type: "setTemplate"; readonly template: TeamTemplateId }
  | { readonly type: "applyPreset"; readonly preset: "opusDualAudit" | "claudeAgyTeam" }
  | { readonly type: "resetDefaults" }
  | { readonly type: "addPresetRole"; readonly presetId: string; readonly stage?: CustomRoleStage }
  | { readonly type: "saveCustomRole"; readonly role: Partial<CustomRoleConfig> & { readonly name: string } }
  | { readonly type: "moveCustomRole"; readonly roleId: string; readonly stage: CustomRoleStage; readonly index: number }
  | { readonly type: "toggleCustomRole"; readonly roleId: string }
  | { readonly type: "removeCustomRole"; readonly roleId: string }
  | { readonly type: "setFallback"; readonly fallback: readonly AgentId[] }
  | { readonly type: "close" };

export type RoleChoice = readonly [value: string, label: string];

const STAGE_ORDER: readonly CustomRoleStage[] = ["before-plan", "after-code", "review"];

const STAGE_LABELS_EN: Readonly<Record<CustomRoleStage, string>> = {
  "before-plan": "Before planning",
  "after-code": "After coding",
  review: "During review",
};

const TEMPLATE_LABELS_EN: Readonly<Record<TeamTemplateId, string>> = {
  standard: "Standard",
  bugfix: "Bug fix",
  ui: "Web interface",
  security: "Security",
  tests: "Write tests",
};

const apiProviderOf = (id: ApiAgentId): AiProviderId => id.slice("api-".length) as AiProviderId;

const agentName = (id: AgentId): string => (isCliAgentId(id) ? CLI_INFO[id].label : API_AGENT_LABELS[id]);

export function isBoardAgentConnected(
  id: AgentId,
  state: Pick<TeamBoardViewState, "configuredProviders" | "cliStatuses" | "agentModels">,
): boolean {
  if (state.agentModels[id]?.length) return true;
  return isCliAgentId(id)
    ? state.cliStatuses.some((s) => s.id === id && Boolean(s.path) && s.auth === "signed-in")
    : state.configuredProviders.includes(apiProviderOf(id));
}

function missingNote(id: AgentId, state: TeamBoardViewState, en: boolean): string {
  const checking = isCliAgentId(id) && !state.cliStatuses.some((s) => s.id === id);
  if (checking) return "";
  if (en) return isBoardAgentConnected(id, state) ? " (not listed)" : " (not connected)";
  return isBoardAgentConnected(id, state) ? " (không có trong danh sách)" : " (chưa kết nối)";
}

const modelOfApi = (
  id: ApiAgentId,
  state: Pick<TeamBoardViewState, "provider" | "model" | "agentSettings">,
): string =>
  state.agentSettings.models[id] ||
  (apiProviderOf(id) === state.provider ? state.model : DEFAULT_AI_MODELS[apiProviderOf(id)]);

/** Shared AI + model option builder for role seats and primary engine selects. */
export function buildRoleModelChoices(
  state: TeamBoardViewState,
  current: AgentId | null,
  currentModel: string,
  forChat: boolean,
  en = false,
): { readonly selected: string; readonly groups: RoleChoice[][] } {
  const groups = [...CLI_AGENT_IDS, ...API_AGENT_IDS]
    .filter((id) => isBoardAgentConnected(id, state))
    .map((id): RoleChoice[] => {
      const models = state.agentModels[id];
      const named = (models ?? []).map((m): RoleChoice => [`${id}|${m.id}`, `${agentName(id)} · ${m.name}`]);
      if (!isCliAgentId(id)) {
        return named.length
          ? named
          : [[`${id}|${modelOfApi(id, state)}`, `${agentName(id)} · ${modelOfApi(id, state)}`]];
      }
      const chatModel = forChat ? "" : state.agentSettings.models[id];
      const ownDefault = models?.find((m) => m.isDefault)?.name;
      const auto = chatModel
        ? en
          ? `${agentName(id)} · Same as chat (${models?.find((m) => m.id === chatModel)?.name ?? chatModel})`
          : `${agentName(id)} · Như ô chat (${models?.find((m) => m.id === chatModel)?.name ?? chatModel})`
        : en
          ? `Let ${agentName(id)} choose${ownDefault ? ` (currently ${ownDefault})` : ""}`
          : autoModelLabel(agentName(id), models);
      return [[`${id}|`, auto], ...named];
    });
  if (!current) return { selected: "", groups };
  const model = currentModel || (isCliAgentId(current) ? "" : modelOfApi(current, state));
  const selected = `${current}|${model}`;
  if (!groups.flat().some(([value]) => value === selected)) {
    groups.unshift([
      [selected, [agentName(current), model].filter(Boolean).join(" · ") + missingNote(current, state, en)],
    ]);
  }
  return { selected, groups };
}

export function teamBoardPanelTitle(lang: UiLanguage = "vi"): string {
  return lang === "en" ? "AI Role Board" : "Bàn phân vai AI";
}

/** Compact one-line summary for the collapsed AI Team card in the left Settings tab. */
export function summarizeTeamSettings(
  state: Pick<TeamBoardViewState, "provider" | "model" | "agentSettings" | "agentModels">,
  lang: UiLanguage = "vi",
): string {
  const en = lang === "en";
  const { engine, roles, secondaryCoder, roleModels, parallelCoders, crossAudit, customRoles } = state.agentSettings;
  const chatAgent: AgentId = engine === "api" ? `api-${state.provider}` : engine;
  const describeSlot = (agent: AgentId | "", pinnedModel?: string, fallbackLabel?: string): string => {
    if (!agent && !pinnedModel) return fallbackLabel ?? (en ? "Same as chat AI" : "Giống AI trả lời");
    const resolved = agent || chatAgent;
    const modelName = pinnedModel
      ? (state.agentModels[resolved]?.find((m) => m.id === pinnedModel)?.name ?? pinnedModel)
      : "";
    return modelName ? `${agentName(resolved)} (${modelName})` : agentName(resolved);
  };
  const planText = describeSlot(roles.planner, roleModels.planner);
  const coder1Text = describeSlot(roles.coder, roleModels.coder);
  const hasLane2 = (parallelCoders || crossAudit) && Boolean(secondaryCoder || roleModels.secondaryCoder);
  const coderText = hasLane2
    ? `${coder1Text} + ${describeSlot(secondaryCoder || roles.coder || chatAgent, roleModels.secondaryCoder)}`
    : coder1Text;
  const reviewText = describeSlot(roles.reviewer, roleModels.reviewer);
  const activeCustom = customRoles.filter((r) => r.enabled).length;
  const extra =
    activeCustom > 0
      ? en
        ? `+${activeCustom} ${activeCustom === 1 ? "specialist" : "specialists"}`
        : `+${activeCustom} vai chuyên gia`
      : "";
  return [
    `${en ? "Plan" : "Lập kế hoạch"}: ${planText}`,
    `${en ? "Code" : "Viết code"}: ${coderText}`,
    `${en ? "Review" : "Rà soát"}: ${reviewText}`,
    extra,
  ]
    .filter(Boolean)
    .join(" · ");
}

function cleanModelPin(value: string): string | undefined {
  const trimmed = value.trim().slice(0, 80);
  return trimmed || undefined;
}

function buildRoleModels(pins: RoleModelPins): RoleModelPins {
  return {
    ...(pins.planner ? { planner: pins.planner } : {}),
    ...(pins.coder ? { coder: pins.coder } : {}),
    ...(pins.secondaryCoder ? { secondaryCoder: pins.secondaryCoder } : {}),
    ...(pins.reviewer ? { reviewer: pins.reviewer } : {}),
  };
}

/** Pure state transition for TeamBoardPatch, enforcing read-only access outside after-code. */
export function applyTeamBoardPatch(
  current: AgentSettings,
  patch: Exclude<TeamBoardPatch, { type: "applyPreset" | "close" }>,
): AgentSettings {
  switch (patch.type) {
    case "assignSlot": {
      const agent: AgentId | "" = isAgentId(patch.agent) ? patch.agent : "";
      const pin = agent || patch.model.trim() ? cleanModelPin(patch.model) : undefined;
      const nextPins: RoleModelPins = buildRoleModels({
        ...current.roleModels,
        [patch.slot]: agent === "" && !patch.model.trim() ? undefined : pin,
      });
      if (patch.slot === "secondaryCoder") {
        return {
          ...current,
          secondaryCoder: agent,
          roleModels: buildRoleModels({ ...nextPins, secondaryCoder: agent || pin ? pin : undefined }),
        };
      }
      return {
        ...current,
        roles: { ...current.roles, [patch.slot]: agent },
        roleModels: buildRoleModels({ ...nextPins, [patch.slot]: agent || pin ? pin : undefined }),
      };
    }
    case "setToggle": {
      return { ...current, [patch.key]: Boolean(patch.value) };
    }
    case "setTemplate": {
      return {
        ...current,
        template: isTeamTemplateId(patch.template) ? patch.template : current.template,
      };
    }
    case "resetDefaults": {
      return {
        ...current,
        roles: { planner: "", coder: "", reviewer: "" },
        secondaryCoder: "",
        roleModels: {},
        parallelCoders: true,
        crossAudit: true,
        decisionGate: true,
        uiCheck: false,
        template: "standard",
        fallback: [],
        customRoles: [],
      };
    }
    case "addPresetRole": {
      const preset = PRESET_CUSTOM_ROLES.find((p) => p.id === patch.presetId);
      if (!preset) return current;
      const targetStage: CustomRoleStage =
        patch.stage && isCustomRoleStage(patch.stage) ? patch.stage : preset.stage;
      const existingIdx = current.customRoles.findIndex((r) => r.id === preset.id);
      const nextList =
        existingIdx >= 0
          ? current.customRoles.map((r, i) =>
              i === existingIdx
                ? {
                    ...r,
                    enabled: true,
                    stage: targetStage,
                    access: targetStage === "after-code" ? r.access : "read",
                  }
                : r,
            )
          : [
              ...current.customRoles,
              {
                ...preset,
                stage: targetStage,
                access: targetStage === "after-code" ? preset.access : "read",
              },
            ];
      return { ...current, customRoles: sanitizeCustomRoles(nextList) };
    }
    case "saveCustomRole": {
      const raw = patch.role;
      const existingId = typeof raw.id === "string" ? raw.id.trim() : "";
      const existingIdx = existingId ? current.customRoles.findIndex((r) => r.id === existingId) : -1;
      const existing = existingIdx >= 0 ? current.customRoles[existingIdx] : undefined;
      const stage: CustomRoleStage = isCustomRoleStage(raw.stage)
        ? raw.stage
        : (existing?.stage ?? "review");
      const candidate = {
        ...existing,
        ...raw,
        id:
          existing?.id ??
          createCustomRoleId(String(raw.name ?? ""), new Set(current.customRoles.map((r) => r.id))),
        stage,
        access: stage === "after-code" && raw.access === "edit" ? "edit" : "read",
        enabled: existing ? (raw.enabled ?? existing.enabled) : raw.enabled !== false,
      };
      const parsed = sanitizeCustomRoles([candidate]);
      if (parsed.length === 0) return current;
      const nextList =
        existingIdx >= 0
          ? current.customRoles.map((r, i) => (i === existingIdx ? parsed[0] : r))
          : [...current.customRoles, parsed[0]];
      return { ...current, customRoles: sanitizeCustomRoles(nextList) };
    }
    case "moveCustomRole": {
      const role = current.customRoles.find((r) => r.id === patch.roleId);
      if (!role || !isCustomRoleStage(patch.stage)) return current;
      const moved: CustomRoleConfig = {
        ...role,
        stage: patch.stage,
        access: patch.stage === "after-code" ? role.access : "read",
      };
      const without = current.customRoles.filter((r) => r.id !== patch.roleId);
      const byStage = new Map<CustomRoleStage, CustomRoleConfig[]>(
        STAGE_ORDER.map((s) => [s, without.filter((r) => r.stage === s)]),
      );
      const bucket = [...(byStage.get(patch.stage) ?? [])];
      const clamped = Math.max(0, Math.min(bucket.length, Math.trunc(patch.index)));
      bucket.splice(clamped, 0, moved);
      byStage.set(patch.stage, bucket);
      const ordered = STAGE_ORDER.flatMap((s) => byStage.get(s) ?? []);
      return { ...current, customRoles: sanitizeCustomRoles(ordered) };
    }
    case "toggleCustomRole": {
      return {
        ...current,
        customRoles: current.customRoles.map((r) =>
          r.id === patch.roleId ? { ...r, enabled: !r.enabled } : r,
        ),
      };
    }
    case "removeCustomRole": {
      return {
        ...current,
        customRoles: current.customRoles.filter((r) => r.id !== patch.roleId),
      };
    }
    case "setFallback": {
      return {
        ...current,
        fallback: [...new Set(patch.fallback.filter(isAgentId))],
      };
    }
  }
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

function renderTeamBoardRootHtml(state: TeamBoardViewState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const title = teamBoardPanelTitle(lang);
  const showMeeting = state.showMeetingLabels !== false;
  const {
    engine,
    roles,
    secondaryCoder,
    roleModels,
    parallelCoders,
    crossAudit,
    decisionGate,
    uiCheck,
    template,
    fallback,
    customRoles,
  } = state.agentSettings;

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

  return `<main class="board-backdrop">
    <div class="board-shell">
      <header class="tb-header">
        <div class="tb-title-group">
          <h1 class="tb-title">${escapeHtml(title)}</h1>
          <div class="tb-sub">${en ? "Drag an AI into a seat below, or click a seat to choose." : "Kéo AI vào ghế bên dưới, hoặc bấm thẳng vào ghế để chọn."}</div>
        </div>
        <div class="tb-head-actions">
          <span id="vb-board-status" class="tb-status" role="status" aria-live="polite" hidden>${svgIcon("check", 12)}<span>${en ? "Saved" : "Đã lưu"}</span></span>
          <button type="button" class="tb-btn" id="vb-board-reset">${en ? "Reset defaults" : "Đặt lại mặc định"}</button>
          <button type="button" class="vb-btn-primary" id="vb-board-done">${en ? "Done" : "Xong"}</button>
        </div>
      </header>

      <div id="vb-board-error" class="tb-error" role="alert" hidden></div>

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

      <section class="tb-grid" aria-label="${en ? "Workflow stages" : "Các chặng công việc"}">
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
      </section>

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

export function buildTeamBoardHtml(state: TeamBoardViewState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const nonce = randomBytes(16).toString("hex");
  const title = teamBoardPanelTitle(lang);
  const { fallback, customRoles } = state.agentSettings;

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:;" />
<title>${escapeHtml(title)}</title>
<style nonce="${nonce}">${pageColorsCss()}
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--vscode-editor-background, var(--vb-bg));
    color: var(--vb-text);
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
    font-size: 13px;
    line-height: 1.45;
  }
  .board-backdrop {
    min-height: 100vh;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    background: radial-gradient(ellipse 460px 180px at 50% 0%, var(--vb-accent-soft), transparent);
  }
  .board-shell {
    width: 100%;
    max-width: none;
    flex: 1;
    background: transparent;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    padding: 14px 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .tb-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--vb-border);
  }
  .tb-title-group { display: flex; flex-direction: column; gap: 2px; }
  .tb-title { margin: 0; font-size: 17px; font-weight: 700; color: var(--vb-bright); }
  .tb-sub { font-size: 12.5px; color: var(--vb-muted); }
  .tb-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .tb-status {
    font-size: 12px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--vb-ok-soft);
    color: var(--vb-ok);
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .tb-status[hidden], .tb-error[hidden] { display: none; }
  .tb-error {
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--vb-danger-soft);
    border: 1px solid var(--vb-danger-border);
    color: var(--vb-danger);
    font-size: 12.5px;
  }
  .tb-btn, .vb-btn-primary {
    min-height: 30px;
    padding: 5px 12px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface-soft);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .tb-btn:hover { background: var(--vb-hover); border-color: var(--vb-accent-border); }
  .vb-btn-primary {
    background: var(--vb-accent);
    border-color: var(--vb-accent-line);
    color: var(--vb-on-accent);
    font-weight: 600;
  }
  .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
  .tb-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
  }
  .tb-toolbar-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-tray {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
  }
  .tb-tray-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-tray-label { font-size: 12px; font-weight: 600; color: var(--vb-bright); margin-right: 4px; }
  .tb-chip {
    min-height: 27px;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12px;
    cursor: grab;
    touch-action: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .tb-chip:hover { border-color: var(--vb-accent-border); background: var(--vb-hover); }
  .tb-chip.is-added { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-accent-text); }
  .tb-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    flex: 1;
  }
  @media (max-width: 899px) {
    .tb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 519px) {
    .tb-grid { grid-template-columns: 1fr; }
  }
  .tb-col {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 11px;
    border-radius: 11px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
    min-width: 0;
  }
  .tb-col-title { font-size: 13px; font-weight: 700; color: var(--vb-bright); }
  .tb-seat {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px 9px;
    border-radius: 9px;
    background: var(--vb-surface);
    border: 1px dashed var(--vb-border-strong);
  }
  .tb-seat.is-dim { opacity: 0.58; }
  .tb-seat-head { display: flex; flex-direction: column; gap: 1px; }
  .tb-seat-label { font-size: 12px; font-weight: 600; color: var(--vb-bright); }
  .tb-meeting-tag { font-size: 11.5px; color: var(--vb-accent-text); }
  .tb-select, .tb-input, .tb-textarea {
    width: 100%;
    min-height: 30px;
    padding: 4px 7px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
  }
  .tb-textarea { resize: vertical; min-height: 68px; }
  .tb-native-select { display: none; }
  .tb-combo { position: relative; width: 100%; }
  .tb-combo.is-inline { width: auto; min-width: 210px; max-width: 100%; }
  .tb-combo-btn {
    width: 100%;
    min-height: 32px;
    padding: 5px 10px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-align: left;
    cursor: pointer;
  }
  .tb-combo-btn:hover { border-color: var(--vb-accent-border); }
  .tb-combo-label { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb-combo-caret { flex: none; color: var(--vb-muted); display: inline-flex; align-items: center; }
  .tb-combo-pop {
    margin: 0;
    padding: 0;
    border: 1px solid var(--vb-border-strong);
    border-radius: 10px;
    background: var(--vb-surface);
    color: var(--vb-text);
    box-shadow: 0 12px 32px var(--vb-shadow);
    width: min(360px, calc(100vw - 24px));
    max-height: min(360px, 65vh);
    overflow: hidden;
    overscroll-behavior: contain;
  }
  .tb-combo-pop:popover-open { display: flex; flex-direction: column; position: fixed; }
  .tb-combo-search-wrap {
    padding: 8px;
    border-bottom: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
  }
  .tb-combo-search {
    width: 100%;
    min-height: 30px;
    padding: 5px 9px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
  }
  .tb-combo-list {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tb-combo-sep { height: 1px; margin: 4px 6px; background: var(--vb-border); }
  .tb-combo-opt {
    width: 100%;
    min-height: 30px;
    padding: 5px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--vb-text);
    font: inherit;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    cursor: pointer;
  }
  .tb-combo-opt[hidden], .tb-combo-sep[hidden], .tb-combo-empty[hidden] { display: none; }
  .tb-combo-opt:hover, .tb-combo-opt.is-active { background: var(--vb-hover); color: var(--vb-bright); }
  .tb-combo-opt[aria-selected="true"] {
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    font-weight: 600;
  }
  .tb-combo-check { width: 14px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--vb-accent-text); font-weight: 700; }
  .tb-combo-opt-text { min-width: 0; flex: 1; overflow-wrap: anywhere; }
  .tb-combo-empty { padding: 12px; text-align: center; font-size: 12px; color: var(--vb-muted); }
  .tb-toggle {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 12px;
    color: var(--vb-text);
    cursor: pointer;
  }
  .tb-toggle input { margin-top: 2px; accent-color: var(--vb-accent); }
  .tb-dropzone {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: 9px;
    border: 1px dashed var(--vb-border-strong);
    background: var(--vb-surface);
    min-height: 74px;
  }
  .tb-seat.is-drop-target, .tb-dropzone.is-drop-target, .tb-fallback-bar.is-drop-target {
    border-style: solid;
    border-color: var(--vb-accent-border);
    background: var(--vb-accent-soft);
  }
  .tb-zone-label {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--vb-muted);
  }
  .tb-empty-zone { font-size: 11.5px; color: var(--vb-muted); padding: 6px 2px; }
  .tb-role-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 7px 8px;
    border-radius: 8px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
  }
  .tb-role-card.is-off { opacity: 0.6; }
  .tb-role-head { display: flex; align-items: flex-start; gap: 6px; }
  .tb-grip {
    cursor: grab;
    touch-action: none;
    color: var(--vb-muted);
    user-select: none;
    padding: 0 2px;
    display: inline-flex;
    align-items: center;
  }
  .tb-role-meta { min-width: 0; flex: 1; }
  .tb-role-name { font-size: 12.5px; font-weight: 600; color: var(--vb-bright); word-break: break-word; }
  .tb-role-sub { font-size: 11.5px; color: var(--vb-muted); }
  .tb-badge { color: var(--vb-accent-text); font-weight: 600; }
  .tb-role-note { font-size: 11.5px; color: var(--vb-muted); word-break: break-word; }
  .tb-role-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
  .tb-btn-xs {
    min-height: 28px;
    min-width: 28px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface);
    color: var(--vb-text);
    font: inherit;
    font-size: 11.5px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
  }
  .tb-btn-remove { margin-left: auto; }
  .tb-btn-remove:hover:not(:disabled) {
    border-color: var(--vb-danger-border);
    color: var(--vb-danger);
    background: var(--vb-danger-soft);
  }
  .tb-btn-xs:hover:not(:disabled) { border-color: var(--vb-accent-border); color: var(--vb-bright); }
  .tb-btn-xs:disabled { opacity: 0.4; cursor: default; }
  .tb-fallback-bar {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px dashed var(--vb-border-strong);
  }
  .tb-fallback-list { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-fallback-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border-radius: 8px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    font-size: 12px;
  }
  .tb-muted { font-size: 12px; color: var(--vb-muted); }
  .tb-ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 9999;
    pointer-events: none;
    padding: 5px 10px;
    border-radius: 999px;
    background: var(--vb-accent);
    color: var(--vb-on-accent);
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 8px 20px var(--vb-shadow);
  }
  dialog.tb-dialog {
    width: min(440px, calc(100vw - 32px));
    padding: 16px 18px;
    border-radius: 12px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    box-shadow: 0 16px 40px var(--vb-shadow);
  }
  dialog.tb-dialog::backdrop { background: var(--vb-backdrop); }
  .tb-dialog-form { display: flex; flex-direction: column; gap: 10px; }
  .tb-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
</head>
<body>
  <div id="vb-board-root">${renderTeamBoardRootHtml(state, lang)}</div>

  <script nonce="${nonce}">
    (() => {
      const vscode = window.__vbVscodeApi || (window.__vbVscodeApi = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null);
      const post = (patch) => vscode && vscode.postMessage(patch);
      const CHECK_SVG = ${scriptJson(svgIcon("check", 12))};
      let rolesById = new Map(${scriptJson(customRoles.map((r) => [r.id, r]))});
      const stages = ["before-plan", "after-code", "review"];
      let currentFallback = ${scriptJson([...fallback])};
      let pendingFallback = null;
      let dragging = null;
      let pendingUpdate = null;
      let activeComboPop = null;
      let statusTimer = 0;
      const scrollComboOptIntoView = (listEl, optEl) => {
        if (!listEl || !optEl || optEl.hidden) return;
        const top = optEl.offsetParent === listEl ? optEl.offsetTop : optEl.offsetTop - listEl.offsetTop;
        const bottom = top + optEl.offsetHeight;
        if (top < listEl.scrollTop) listEl.scrollTop = top;
        else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
      };
      const isInsideOpenPopover = (t) =>
        t instanceof Element && Boolean(t.closest(":popover-open, [popover][open]"));
      const closeOpenPopovers = () => {
        const openList = [
          ...document.querySelectorAll(":popover-open"),
          ...document.querySelectorAll("[popover][open]"),
        ];
        if (!openList.length && !activeComboPop) return;
        openList.forEach((p) => {
          try {
            p.hidePopover();
          } catch {
            p.removeAttribute("open");
          }
        });
        if (activeComboPop) {
          const prev = activeComboPop;
          activeComboPop = null;
          try {
            prev.hidePopover();
          } catch {
            prev.removeAttribute("open");
          }
          applyPendingUpdate();
        }
      };
      const sendFallback = (nextList) => {
        currentFallback = [...nextList];
        pendingFallback = [...nextList];
        post({ type: "setFallback", fallback: currentFallback });
      };

      const rootEl = document.getElementById("vb-board-root");
      let dialog = null;
      let stageSelect = null;
      let accessSelect = null;

      const syncAccessLock = () => {
        if (!stageSelect || !accessSelect) return;
        const allowEdit = stageSelect.value === "after-code";
        const editOpt = accessSelect.querySelector('option[value="edit"]');
        if (editOpt) editOpt.disabled = !allowEdit;
        if (!allowEdit) accessSelect.value = "read";
      };

      const showSavedStatus = () => {
        const statusEl = document.getElementById("vb-board-status");
        const errorEl = document.getElementById("vb-board-error");
        if (errorEl) errorEl.hidden = true;
        if (statusEl) {
          statusEl.hidden = false;
          clearTimeout(statusTimer);
          statusTimer = setTimeout(() => (statusEl.hidden = true), 2000);
        }
      };

      const applyPendingUpdate = () => {
        if (!pendingUpdate || dragging || dialog?.open || activeComboPop) return;
        const next = pendingUpdate;
        pendingUpdate = null;
        if (rootEl && typeof next.bodyHtml === "string") {
          rootEl.innerHTML = next.bodyHtml;
          if (Array.isArray(next.customRoles)) {
            rolesById = new Map(next.customRoles.map((r) => [r.id, r]));
          }
          if (Array.isArray(next.fallback)) {
            if (pendingFallback === null) {
              currentFallback = [...next.fallback];
            } else if (JSON.stringify(next.fallback) === JSON.stringify(pendingFallback)) {
              currentFallback = [...next.fallback];
              pendingFallback = null;
            }
          }
          bindBoardDom();
          if (next.saved) showSavedStatus();
        }
      };

      const syncComboFromSelect = (sel) => {
        if (!sel || typeof sel._syncCombo !== "function") return;
        sel._syncCombo();
      };

      const openRoleDialog = (role) => {
        if (!dialog || !stageSelect || !accessSelect) return;
        document.getElementById("vb-cr-id").value = role?.id || "";
        document.getElementById("vb-cr-name").value = role?.name || "";
        const crAgentEl = document.getElementById("vb-cr-agent");
        if (crAgentEl) {
          crAgentEl.value = role?.agent || "";
          syncComboFromSelect(crAgentEl);
        }
        stageSelect.value = role?.stage || "review";
        syncAccessLock();
        accessSelect.value = role?.stage === "after-code" && role?.access === "edit" ? "edit" : "read";
        document.getElementById("vb-cr-instructions").value = role?.instructions || "";
        dialog.showModal();
      };

      const moveRoleByKeyOrBtn = (roleId, dir) => {
        const card = document.querySelector('[data-role-card="' + roleId + '"]');
        if (!card) return;
        const stage = card.dataset.roleStage;
        const idx = Number(card.dataset.roleIndex || "0");
        const stageIdx = stages.indexOf(stage);
        if (dir === "prev-stage" && stageIdx > 0) {
          post({ type: "moveCustomRole", roleId, stage: stages[stageIdx - 1], index: 999 });
        } else if (dir === "next-stage" && stageIdx < stages.length - 1) {
          post({ type: "moveCustomRole", roleId, stage: stages[stageIdx + 1], index: 999 });
        } else if (dir === "up" && idx > 0) {
          post({ type: "moveCustomRole", roleId, stage, index: idx - 1 });
        } else if (dir === "down") {
          post({ type: "moveCustomRole", roleId, stage, index: idx + 1 });
        }
      };

      const clearHighlights = () =>
        document.querySelectorAll(".is-drop-target").forEach((el) => el.classList.remove("is-drop-target"));

      const findDropTarget = (kind, x, y) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return null;
        if (kind === "agent") return el.closest("[data-slot-drop], [data-fallback-drop]");
        if (kind === "role" || kind === "preset") return el.closest("[data-stage-drop]");
        if (kind === "fallback") return el.closest("[data-fallback-item], [data-fallback-drop]");
        return null;
      };

      const startPointerDrag = (sourceEl, payload, label) => {
        sourceEl.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          const startX = e.clientX;
          const startY = e.clientY;
          let moved = false;
          let ghost = null;
          sourceEl.setPointerCapture(e.pointerId);

          const onMove = (ev) => {
            if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
            if (!moved) {
              moved = true;
              dragging = payload;
              ghost = document.createElement("div");
              ghost.className = "tb-ghost";
              ghost.textContent = label;
              document.body.appendChild(ghost);
            }
            ghost.style.transform = "translate3d(" + (ev.clientX + 10) + "px, " + (ev.clientY + 10) + "px, 0)";
            clearHighlights();
            const target = findDropTarget(payload.kind, ev.clientX, ev.clientY);
            if (target) target.classList.add("is-drop-target");
          };

          const finish = (ev, cancelled) => {
            sourceEl.removeEventListener("pointermove", onMove);
            sourceEl.removeEventListener("pointerup", onUp);
            sourceEl.removeEventListener("pointercancel", onCancel);
            if (ghost) ghost.remove();
            clearHighlights();
            const active = dragging;
            dragging = null;
            if (moved && sourceEl.dataset.preset) sourceEl.dataset.justDragged = "1";
            if (!cancelled && active) {
              const target = findDropTarget(active.kind, ev.clientX, ev.clientY);
              if (target) {
                if (active.kind === "agent" && target.dataset.slotDrop) {
                  post({ type: "assignSlot", slot: target.dataset.slotDrop, agent: active.agent, model: active.model });
                } else if (active.kind === "agent" && target.dataset.fallbackDrop) {
                  if (!currentFallback.includes(active.agent)) {
                    currentFallback = [...currentFallback, active.agent];
                    post({ type: "setFallback", fallback: currentFallback });
                  }
                } else if (active.kind === "preset" && target.dataset.stageDrop) {
                  post({ type: "addPresetRole", presetId: active.presetId, stage: target.dataset.stageDrop });
                } else if (active.kind === "role" && target.dataset.stageDrop) {
                  const cards = [...target.querySelectorAll("[data-role-card]")].filter((c) => c.dataset.roleCard !== active.roleId);
                  let index = cards.length;
                  for (let i = 0; i < cards.length; i++) {
                    const box = cards[i].getBoundingClientRect();
                    if (ev.clientY < box.top + box.height / 2) {
                      index = i;
                      break;
                    }
                  }
                  post({ type: "moveCustomRole", roleId: active.roleId, stage: target.dataset.stageDrop, index });
                } else if (active.kind === "fallback") {
                  const item = target.closest("[data-fallback-item]");
                  if (item && item.dataset.fallbackItem !== active.agent) {
                    const without = currentFallback.filter((id) => id !== active.agent);
                    const toIdx = Number(item.dataset.fallbackIndex || "0");
                    without.splice(toIdx, 0, active.agent);
                    sendFallback(without);
                  }
                }
              }
            }
            applyPendingUpdate();
          };

          const onUp = (ev) => finish(ev, false);
          const onCancel = (ev) => finish(ev, true);
          sourceEl.addEventListener("pointermove", onMove);
          sourceEl.addEventListener("pointerup", onUp);
          sourceEl.addEventListener("pointercancel", onCancel);
        });
      };

      const bindBoardDom = () => {
        dialog = document.getElementById("vb-role-dialog");
        stageSelect = document.getElementById("vb-cr-stage");
        accessSelect = document.getElementById("vb-cr-access");
        stageSelect?.addEventListener("change", syncAccessLock);

        document.getElementById("vb-open-custom-role")?.addEventListener("click", () => openRoleDialog(null));
        document.querySelectorAll("[data-edit-role]").forEach((btn) => {
          btn.addEventListener("click", () => openRoleDialog(rolesById.get(btn.dataset.editRole)));
        });
        document.getElementById("vb-cr-cancel")?.addEventListener("click", () => dialog?.close());
        dialog?.addEventListener("close", applyPendingUpdate);
        document.getElementById("vb-role-form")?.addEventListener("submit", (e) => {
          e.preventDefault();
          const name = document.getElementById("vb-cr-name").value.trim();
          if (!name) return;
          syncAccessLock();
          dialog?.close();
          post({
            type: "saveCustomRole",
            role: {
              id: document.getElementById("vb-cr-id").value || undefined,
              name,
              agent: document.getElementById("vb-cr-agent").value,
              stage: stageSelect.value,
              access: stageSelect.value === "after-code" ? accessSelect.value : "read",
              instructions: document.getElementById("vb-cr-instructions").value.trim(),
            },
          });
        });

        document.getElementById("vb-board-done")?.addEventListener("click", () => post({ type: "close" }));
        document.getElementById("vb-board-reset")?.addEventListener("click", () => post({ type: "resetDefaults" }));

        const normText = (s) =>
          String(s || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replaceAll("\\u0111", "d");

        const placeComboPop = (btn, pop) => {
          const r = btn.getBoundingClientRect();
          const popW = Math.min(360, window.innerWidth - 24);
          pop.style.width = Math.max(popW, Math.round(r.width)) + "px";
          const left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8));
          const spaceBelow = window.innerHeight - r.bottom - 10;
          const spaceAbove = r.top - 10;
          const popH = Math.min(360, pop.scrollHeight || 300);
          const top =
            spaceBelow >= Math.min(popH, 180) || spaceBelow >= spaceAbove
              ? Math.min(r.bottom + 4, window.innerHeight - Math.min(popH, spaceBelow) - 8)
              : Math.max(8, r.top - Math.min(popH, spaceAbove) - 4);
          pop.style.left = Math.round(left) + "px";
          pop.style.top = Math.round(top) + "px";
        };

        document.querySelectorAll("[data-combo-for]").forEach((wrap) => {
          const selectId = wrap.dataset.comboFor;
          const slot = wrap.dataset.comboSlot;
          const sel = document.getElementById(selectId);
          const btn = wrap.querySelector("[data-combo-trigger]");
          const pop = document.getElementById(selectId + "-pop");
          const search = pop?.querySelector(".tb-combo-search");
          const list = pop?.querySelector(".tb-combo-list");
          const empty = pop?.querySelector(".tb-combo-empty");
          if (!sel || !btn || !pop || !search || !list) return;

          const visibleOpts = () => [...list.querySelectorAll(".tb-combo-opt")].filter((o) => !o.hidden);
          const setActiveOpt = (opt) => {
            list.querySelectorAll(".tb-combo-opt.is-active").forEach((o) => o.classList.remove("is-active"));
            if (opt) {
              opt.classList.add("is-active");
              scrollComboOptIntoView(list, opt);
            }
          };

          const filterList = (query) => {
            const tokens = normText(query).trim().split(/\\s+/).filter(Boolean);
            const items = [...list.children];
            let matchCount = 0;
            for (const el of items) {
              if (el.classList.contains("tb-combo-opt")) {
                const hay = normText(el.textContent);
                const ok = tokens.every((t) => hay.includes(t));
                el.hidden = !ok;
                if (ok) matchCount++;
              }
            }
            // Show separators only when visible options exist both before and after them.
            let seenOptBefore = false;
            for (let i = 0; i < items.length; i++) {
              const el = items[i];
              if (el.classList.contains("tb-combo-opt") && !el.hidden) {
                seenOptBefore = true;
              } else if (el.classList.contains("tb-combo-sep")) {
                const hasOptAfter = items.slice(i + 1).some((n) => n.classList.contains("tb-combo-opt") && !n.hidden);
                el.hidden = !seenOptBefore || !hasOptAfter;
              }
            }
            if (empty) empty.hidden = matchCount > 0;
            const vis = visibleOpts();
            setActiveOpt(vis.find((o) => o.getAttribute("aria-selected") === "true") || vis[0] || null);
          };

          const syncFromSelect = () => {
            const val = sel.value || "";
            const opt = [...list.querySelectorAll(".tb-combo-opt")].find((o) => (o.dataset.comboValue || "") === val);
            const label =
              opt?.querySelector(".tb-combo-opt-text")?.textContent?.trim() ||
              sel.selectedOptions?.[0]?.textContent?.trim() ||
              "";
            sel.title = label;
            btn.title = label;
            const lbl = btn.querySelector(".tb-combo-label");
            if (lbl) lbl.textContent = label;
            list.querySelectorAll(".tb-combo-opt").forEach((o) => {
              const on = o === opt;
              o.setAttribute("aria-selected", on ? "true" : "false");
              const chk = o.querySelector(".tb-combo-check");
              if (chk) chk.innerHTML = on ? CHECK_SVG : "";
            });
          };
          sel._syncCombo = syncFromSelect;

          const commitOption = (opt) => {
            const value = opt.dataset.comboValue || "";
            const label = opt.querySelector(".tb-combo-opt-text")?.textContent?.trim() || "";
            sel.value = value;
            syncFromSelect();
            try { pop.hidePopover(); } catch {}
            if (slot) {
              const [agent = "", model = ""] = value.split("|");
              post({ type: "assignSlot", slot, agent, model });
            } else {
              sel.dispatchEvent(new Event("change", { bubbles: true }));
            }
          };

          btn.addEventListener("click", () => {
            if (activeComboPop && activeComboPop !== pop) {
              try { activeComboPop.hidePopover(); } catch {}
            }
            if (pop.matches(":popover-open")) {
              try { pop.hidePopover(); } catch {}
              return;
            }
            search.value = "";
            filterList("");
            try {
              pop.showPopover();
            } catch {
              pop.setAttribute("open", "");
            }
            activeComboPop = pop;
            btn.setAttribute("aria-expanded", "true");
            placeComboPop(btn, pop);
            search.focus({ preventScroll: true });
            const current = list.querySelector('.tb-combo-opt[aria-selected="true"]');
            if (current && !current.hidden) scrollComboOptIntoView(list, current);
          });

          const seatLabel = wrap.closest(".tb-seat, div")?.querySelector('label[for="' + selectId + '"]');
          if (seatLabel) seatLabel.addEventListener("click", (e) => { e.preventDefault(); btn.click(); });

          search.addEventListener("input", () => filterList(search.value));
          search.addEventListener("keydown", (e) => {
            const vis = visibleOpts();
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!vis.length) return;
              const cur = list.querySelector(".tb-combo-opt.is-active");
              const idx = Math.max(0, vis.indexOf(cur));
              const nextIdx = e.key === "ArrowDown" ? (idx + 1) % vis.length : (idx - 1 + vis.length) % vis.length;
              setActiveOpt(vis[nextIdx]);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const target = list.querySelector(".tb-combo-opt.is-active:not([hidden])") || vis[0];
              if (target) commitOption(target);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              try { pop.hidePopover(); } catch {}
              btn.focus();
            }
          });

          list.addEventListener("click", (e) => {
            const opt = e.target.closest(".tb-combo-opt");
            if (opt) commitOption(opt);
          });

          pop.addEventListener("toggle", (e) => {
            if (e.newState === "closed") {
              btn.setAttribute("aria-expanded", "false");
              if (activeComboPop === pop) {
                activeComboPop = null;
                applyPendingUpdate();
              }
            }
          });
        });

        document.querySelectorAll("[data-slot-select]").forEach((sel) => {
          sel.addEventListener("change", () => {
            sel.title = sel.selectedOptions?.[0]?.textContent?.trim() || "";
            const [agent = "", model = ""] = (sel.value || "").split("|");
            post({ type: "assignSlot", slot: sel.dataset.slotSelect, agent, model });
          });
        });

        document.querySelectorAll("[data-toggle-key]").forEach((box) => {
          box.addEventListener("change", () => {
            post({ type: "setToggle", key: box.dataset.toggleKey, value: box.checked });
          });
        });

        document.getElementById("vb-template")?.addEventListener("change", (e) => {
          post({ type: "setTemplate", template: e.target.value });
        });

        document.querySelectorAll('[data-action="presetOpusDualAudit"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "applyPreset", preset: "opusDualAudit" })),
        );
        document.querySelectorAll('[data-action="presetClaudeAgyTeam"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "applyPreset", preset: "claudeAgyTeam" })),
        );
        document.querySelectorAll('[data-action="addPresetRole"]').forEach((btn) =>
          btn.addEventListener("click", () => {
            if (btn.dataset.justDragged === "1") {
              btn.dataset.justDragged = "";
              return;
            }
            post({ type: "addPresetRole", presetId: btn.dataset.preset });
          }),
        );
        document.querySelectorAll('[data-action="toggleCustomRole"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "toggleCustomRole", roleId: btn.dataset.roleId })),
        );
        document.querySelectorAll('[data-action="removeCustomRole"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "removeCustomRole", roleId: btn.dataset.roleId })),
        );

        document.querySelectorAll("[data-role-move]").forEach((btn) =>
          btn.addEventListener("click", () => moveRoleByKeyOrBtn(btn.dataset.roleId, btn.dataset.roleMove)),
        );
        document.querySelectorAll("[data-role-card]").forEach((card) => {
          card.addEventListener("keydown", (e) => {
            if (!e.altKey) return;
            const map = { ArrowLeft: "prev-stage", ArrowRight: "next-stage", ArrowUp: "up", ArrowDown: "down" };
            const dir = map[e.key];
            if (!dir) return;
            e.preventDefault();
            moveRoleByKeyOrBtn(card.dataset.roleCard, dir);
          });
        });

        document.getElementById("vb-fallback-add")?.addEventListener("change", (e) => {
          const id = e.target.value;
          if (!id) return;
          e.target.value = "";
          if (!currentFallback.includes(id)) {
            sendFallback([...currentFallback, id]);
          }
        });
        document.querySelectorAll("[data-fallback-remove]").forEach((btn) =>
          btn.addEventListener("click", () => {
            sendFallback(currentFallback.filter((id) => id !== btn.dataset.fallbackRemove));
          }),
        );
        document.querySelectorAll("[data-fallback-move]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const id = btn.dataset.agent;
            const delta = Number(btn.dataset.fallbackMove);
            const idx = currentFallback.indexOf(id);
            const nextIdx = idx + delta;
            if (idx < 0 || nextIdx < 0 || nextIdx >= currentFallback.length) return;
            const copy = [...currentFallback];
            [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
            sendFallback(copy);
          }),
        );

        document.querySelectorAll("[data-drag-agent]").forEach((chip) => {
          startPointerDrag(
            chip,
            { kind: "agent", agent: chip.dataset.dragAgent, model: chip.dataset.dragModel || "" },
            chip.textContent.trim(),
          );
        });
        document.querySelectorAll("[data-drag-preset]").forEach((chip) => {
          startPointerDrag(chip, { kind: "preset", presetId: chip.dataset.dragPreset }, chip.textContent.trim());
        });
        document.querySelectorAll("[data-drag-role]").forEach((grip) => {
          const id = grip.dataset.dragRole;
          const role = rolesById.get(id);
          startPointerDrag(grip, { kind: "role", roleId: id }, role ? role.name : id);
        });
        document.querySelectorAll("[data-drag-fallback]").forEach((grip) => {
          const id = grip.dataset.dragFallback;
          startPointerDrag(grip, { kind: "fallback", agent: id }, id);
        });
      };

      bindBoardDom();

      window.addEventListener(
        "scroll",
        (e) => {
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener(
        "wheel",
        (e) => {
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener(
        "touchmove",
        (e) => {
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener("resize", closeOpenPopovers);
      window.addEventListener("blur", closeOpenPopovers);

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !dialog?.open && !activeComboPop) {
          e.preventDefault();
          post({ type: "close" });
        }
      });

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg) return;
        const errorEl = document.getElementById("vb-board-error");
        if (msg.type === "saved") {
          showSavedStatus();
        } else if (msg.type === "error" && errorEl) {
          errorEl.textContent = msg.message || "";
          errorEl.hidden = !msg.message;
        } else if (msg.type === "updateBoard" && typeof msg.bodyHtml === "string") {
          if (dragging || dialog?.open || activeComboPop) {
            pendingUpdate = msg;
          } else {
            pendingUpdate = msg;
            applyPendingUpdate();
          }
        }
      });
    })();
  </script>
</body>
</html>`;
}

const TEAM_BOARD_VIEW_TYPE = "vibecode.teamBoard";

export class TeamBoardPanel implements vscode.Disposable {
  readonly #context: vscode.ExtensionContext;
  readonly #getState: () => TeamBoardViewState;
  readonly #onPatch: (patch: TeamBoardPatch) => Promise<void>;
  #panel: vscode.WebviewPanel | null = null;
  #lang: UiLanguage = "vi";

  constructor(
    context: vscode.ExtensionContext,
    getState: () => TeamBoardViewState,
    onPatch: (patch: TeamBoardPatch) => Promise<void>,
  ) {
    this.#context = context;
    this.#getState = getState;
    this.#onPatch = onPatch;
  }

  get isOpen(): boolean {
    return this.#panel !== null;
  }

  open(): void {
    const lang = currentUiLanguage();
    const title = teamBoardPanelTitle(lang);
    if (this.#panel) {
      this.#lang = lang;
      this.#panel.title = title;
      this.#panel.reveal(vscode.ViewColumn.One);
      this.#panel.webview.html = buildTeamBoardHtml(this.#getState(), lang);
      return;
    }
    const panel = vscode.window.createWebviewPanel(TEAM_BOARD_VIEW_TYPE, title, vscode.ViewColumn.One, {
      enableScripts: true,
      localResourceRoots: [],
    });
    this.#panel = panel;
    this.#lang = lang;
    if (this.#context.extensionUri && typeof vscode.Uri?.joinPath === "function") {
      panel.iconPath = vscode.Uri.joinPath(this.#context.extensionUri, "media", "logo.svg");
    }
    panel.onDidDispose(() => {
      if (this.#panel === panel) this.#panel = null;
    });
    if (typeof panel.onDidChangeViewState === "function") {
      panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.visible && this.#panel === panel) {
          this.refresh(false);
        }
      });
    }
    panel.webview.onDidReceiveMessage((msg: unknown) => {
      if (!msg || typeof msg !== "object") return;
      const patch = msg as TeamBoardPatch;
      if (patch.type === "close") {
        panel.dispose();
        return;
      }
      void this.#onPatch(patch);
    });
    panel.webview.html = buildTeamBoardHtml(this.#getState(), lang);
  }

  /** Updates the board in place when idle, or rebuilds full HTML when the language changed. */
  refresh(saved = false): void {
    if (!this.#panel) return;
    const lang = currentUiLanguage();
    const title = teamBoardPanelTitle(lang);
    const state = this.#getState();
    if (lang !== this.#lang || this.#panel.title !== title) {
      this.#lang = lang;
      this.#panel.title = title;
      this.#panel.webview.html = buildTeamBoardHtml(state, lang);
      return;
    }
    void this.#panel.webview.postMessage({
      type: "updateBoard",
      bodyHtml: renderTeamBoardRootHtml(state, lang),
      customRoles: state.agentSettings.customRoles,
      fallback: state.agentSettings.fallback,
      saved,
    });
  }

  showError(message: string): void {
    if (!this.#panel) return;
    this.refresh(false);
    void this.#panel.webview.postMessage({ type: "error", message });
  }

  dispose(): void {
    this.#panel?.dispose();
    this.#panel = null;
  }
}
