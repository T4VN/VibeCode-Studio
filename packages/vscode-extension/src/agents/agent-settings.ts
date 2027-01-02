import type { AiEffort, AiProviderId } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { CLI_INFO } from "./cli-locator.ts";
import { type CustomRoleConfig, sanitizeCustomRoles } from "./custom-roles.ts";
import type { TeamRole } from "./orchestrator.ts";
import { type TeamTemplateId, isTeamTemplateId } from "./team-templates.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  type AgentId,
  type ApiAgentId,
  type CliAgentId,
  type CommandLoopMode,
  isAgentId,
  isCliAgentId,
} from "./types.ts";

export type AgentEngine = "api" | CliAgentId;

const PATH_SETTINGS: Readonly<Record<CliAgentId, string>> = {
  "claude-code": "agents.claudeCodePath",
  codex: "agents.codexPath",
  antigravity: "agents.antigravityPath",
  grok: "agents.grokPath",
  opencode: "agents.opencodePath",
  kiro: "agents.kiroPath",
  copilot: "agents.copilotPath",
  acp: "agents.acpPath",
};

export const AI_EFFORTS: readonly AiEffort[] = ["low", "medium", "high", "max"];

/** What Chat may do with the files an AI proposes. No choice lets an agent write by itself. */
export type ChatPermission = "plan" | "ask" | "accept";
export const CHAT_PERMISSIONS: readonly ChatPermission[] = ["plan", "ask", "accept"];

export interface RoleModelPins {
  readonly planner?: string;
  readonly coder?: string;
  readonly secondaryCoder?: string;
  readonly reviewer?: string;
}

export interface AgentSettings {
  /** The model of each agent when a role does not name one. */
  readonly models: Readonly<Record<string, string>>;
  readonly engine: AgentEngine;
  /** Empty = same as the engine. */
  readonly roles: Readonly<Record<TeamRole, AgentId | "">>;
  readonly secondaryCoder: AgentId | "";
  readonly roleModels: RoleModelPins;
  readonly parallelCoders: boolean;
  readonly crossAudit: boolean;
  readonly decisionGate: boolean;
  /** Offers to open the changed site in a hidden browser after a run. */
  readonly uiCheck: boolean;
  readonly template: TeamTemplateId;
  /** Who takes over, in this order, when an agent cannot go on. Empty = ask. */
  readonly fallback: readonly AgentId[];
  /** Optional user-configured custom specialist roles for Team/Autopilot runs. */
  readonly customRoles: readonly CustomRoleConfig[];
  /** How long every AI thinks. Empty = the AI's own choice. */
  readonly effort?: AiEffort | "";
  readonly chatPermission?: ChatPermission;
  readonly commandLoopMode?: CommandLoopMode;
  readonly semanticMergeArbiter?: boolean;
}

function sanitizeRoleModels(raw: unknown): RoleModelPins {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const rec = raw as Record<string, unknown>;
  const pin = (key: keyof RoleModelPins): string | undefined => {
    const val = rec[key];
    if (typeof val !== "string") return undefined;
    const trimmed = val.trim().slice(0, 80);
    return trimmed || undefined;
  };
  const planner = pin("planner");
  const coder = pin("coder");
  const secondaryCoder = pin("secondaryCoder");
  const reviewer = pin("reviewer");
  return {
    ...(planner ? { planner } : {}),
    ...(coder ? { coder } : {}),
    ...(secondaryCoder ? { secondaryCoder } : {}),
    ...(reviewer ? { reviewer } : {}),
  };
}

export function readAgentSettings(): AgentSettings {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  const engine = cfg.get<string>("engine");
  const role = (name: TeamRole): AgentId | "" => {
    const value = cfg.get<string>(`agents.${name}`);
    return isAgentId(value) ? value : "";
  };
  const secondaryRaw = cfg.get<string>("agents.secondaryCoder");
  const template = cfg.get<string>("agents.template");
  const fallback = cfg.get<unknown>("agents.fallback");
  return {
    models: cfg.get<Record<string, string>>("agents.models") ?? {},
    engine: isCliAgentId(engine) ? engine : "api",
    roles: { planner: role("planner"), coder: role("coder"), reviewer: role("reviewer") },
    secondaryCoder: isAgentId(secondaryRaw) ? secondaryRaw : "",
    roleModels: sanitizeRoleModels(cfg.get<unknown>("agents.roleModels")),
    parallelCoders: cfg.get<boolean>("agents.parallelCoders") ?? true,
    crossAudit: cfg.get<boolean>("agents.crossAudit") ?? true,
    decisionGate: cfg.get<boolean>("agents.decisionGate") ?? true,
    uiCheck: cfg.get<boolean>("agents.uiCheck") ?? false,
    template: isTeamTemplateId(template) ? template : "standard",
    fallback: Array.isArray(fallback) ? [...new Set(fallback.filter(isAgentId))] : [],
    customRoles: sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles")),
    effort: AI_EFFORTS.find((level) => level === cfg.get<string>("agents.effort")) ?? "",
    chatPermission: CHAT_PERMISSIONS.find((mode) => mode === cfg.get<string>("chatPermission")) ?? "ask",
    commandLoopMode: (["off", "ask", "approved-scripts"] as const).find(
      (mode) => mode === cfg.get<string>("agents.commandLoopMode"),
    ) ?? "off",
    semanticMergeArbiter: cfg.get<boolean>("agents.semanticMergeArbiter") ?? false,
  };
}

/** What the user's own ACP agent is started with. */
export function acpArgs(id: CliAgentId): string[] {
  const raw = id === "acp" ? vscode.workspace.getConfiguration("vibecode").get<unknown>("agents.acpArgs") : null;
  return Array.isArray(raw) ? raw.filter((arg): arg is string => typeof arg === "string") : [];
}

export function configuredPath(id: CliAgentId): string {
  return vscode.workspace.getConfiguration("vibecode").get<string>(PATH_SETTINGS[id]) ?? "";
}

/** An empty model goes back to the default of that AI. */
export async function saveAgentModel(id: AgentId, model: string): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  const { [id]: _old, ...others } = cfg.get<Record<string, string>>("agents.models") ?? {};
  await cfg.update("agents.models", model ? { ...others, [id]: model } : others, vscode.ConfigurationTarget.Global);
}

/** Who answers in the chat, and with which model. */
export async function saveEngine(agent: AgentId, model: string): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  if (isCliAgentId(agent)) {
    await saveAgentModel(agent, model);
  } else {
    // A model that is set for this provider elsewhere would win over the chosen one.
    await saveAgentModel(agent, "");
    await cfg.update("provider", providerOf(agent), vscode.ConfigurationTarget.Global);
    if (model) await cfg.update("model", model, vscode.ConfigurationTarget.Global);
  }
  await cfg.update("engine", isCliAgentId(agent) ? agent : "api", vscode.ConfigurationTarget.Global);
}

export const providerOf = (id: ApiAgentId): AiProviderId => id.slice("api-".length) as AiProviderId;

export const apiAgentOf = (provider: string | undefined): ApiAgentId =>
  API_AGENT_IDS.find((id) => providerOf(id) === provider) ?? "api-gemini";

export const labelOf = (id: AgentId): string =>
  isCliAgentId(id) ? CLI_INFO[id].label : API_AGENT_LABELS[id];

export const configuredBrowserPath = (): string =>
  vscode.workspace.getConfiguration("vibecode").get<string>("agents.browserPath") ?? "";
