/** What the Role Board shows, and how a change on it becomes settings. */
import { type AiProviderId, DEFAULT_AI_MODELS } from "@vibecode/studio-ui";
import type { AgentSettings, RoleModelPins } from "../agents/agent-controller.ts";
import { CLI_INFO, type CliStatus } from "../agents/cli-locator.ts";
import {
  type CustomRoleConfig,
  type CustomRoleStage,
  PRESET_CUSTOM_ROLES,
  createCustomRoleId,
  isCustomRoleStage,
  sanitizeCustomRoles,
} from "../agents/custom-roles.ts";
import { type AgentModel, autoModelLabel } from "../agents/models.ts";
import { type TeamTemplateId, isTeamTemplateId } from "../agents/team-templates.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  type AgentId,
  type ApiAgentId,
  CLI_AGENT_IDS,
  isAgentId,
  isCliAgentId,
} from "../agents/types.ts";
import type { UiLanguage } from "../i18n.ts";

export type LiveFeedStageId =
  | "meeting"
  | "decision-gate"
  | "before-plan"
  | "planner"
  | "coder"
  | "merge"
  | "after-code"
  | "checks"
  | "reviewer"
  | "done";

export type TeamBoardViewMode = "board" | "flow";

export const TEAM_BOARD_VIEW_MODE_KEY = "vibecode.teamBoard.viewMode";

export interface TeamBoardLiveStatus {
  readonly activeStage: LiveFeedStageId;
  readonly activeLanes?: readonly ("lane-1" | "lane-2")[];
  readonly paused?: boolean;
  readonly stageStates?: Readonly<Partial<Record<LiveFeedStageId, "done" | "running" | "warning">>>;
}

export interface TeamBoardViewState {
  readonly provider: AiProviderId;
  readonly model: string;
  readonly configuredProviders: readonly AiProviderId[];
  readonly cliStatuses: readonly CliStatus[];
  readonly agentSettings: AgentSettings;
  readonly agentModels: Readonly<Partial<Record<AgentId, readonly AgentModel[]>>>;
  /** True once the Meeting mode is enabled on the Specs tab (PR 8+). Defaults to true so parallel role hints show. */
  readonly showMeetingLabels?: boolean;
  /** "board" (4-column default) or "flow" (Level-1 n8n-style SVG pipeline). */
  readonly viewMode?: TeamBoardViewMode;
  /** Live active-stage status while an AI Team or Spec Meeting run is executing. */
  readonly liveRun?: TeamBoardLiveStatus | null;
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

export const STAGE_ORDER: readonly CustomRoleStage[] = ["before-plan", "after-code", "review"];

export const STAGE_LABELS_EN: Readonly<Record<CustomRoleStage, string>> = {
  "before-plan": "Before planning",
  "after-code": "After coding",
  review: "During review",
};

export const TEMPLATE_LABELS_EN: Readonly<Record<TeamTemplateId, string>> = {
  standard: "Standard",
  bugfix: "Bug fix",
  ui: "Web interface",
  security: "Security",
  tests: "Write tests",
};

const apiProviderOf = (id: ApiAgentId): AiProviderId => id.slice("api-".length) as AiProviderId;

export const agentName = (id: AgentId): string => (isCliAgentId(id) ? CLI_INFO[id].label : API_AGENT_LABELS[id]);

export function isBoardAgentConnected(
  id: AgentId,
  state: Pick<TeamBoardViewState, "configuredProviders" | "cliStatuses" | "agentModels">,
): boolean {
  if (state.agentModels[id]?.length) return true;
  return isCliAgentId(id)
    ? state.cliStatuses.some((s) => s.id === id && Boolean(s.path) && s.auth === "signed-in")
    : state.configuredProviders.includes(apiProviderOf(id));
}

export function missingNote(id: AgentId, state: TeamBoardViewState, en: boolean): string {
  const checking = isCliAgentId(id) && !state.cliStatuses.some((s) => s.id === id);
  if (checking) return "";
  if (en) return isBoardAgentConnected(id, state) ? " (not listed)" : " (not connected)";
  return isBoardAgentConnected(id, state) ? " (không có trong danh sách)" : " (chưa kết nối)";
}

export const modelOfApi = (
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
