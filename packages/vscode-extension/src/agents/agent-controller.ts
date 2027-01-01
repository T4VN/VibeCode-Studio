import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type AiProviderId,
  type IdePersona,
  fdeRule,
  parseVibeFilesFromResponse,
  tr,
} from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { type LiveFeedItem, LiveFeedStreamFilter } from "../live-feed.ts";
import { readSiteRulesPrompt } from "../site-rules.ts";
import { specContext } from "../specs.ts";
import { type MemberDeps, type MemberRunOptions, createMember } from "./agent-member.ts";
import { AgentPool, notifyNeeded } from "./agent-pool.ts";
import type {
  AutopilotRunRequest,
  ChatRequest,
  MeetingRunRequest,
  RoundtableRunRequest,
  TeamRunRequest,
  WriteMeetingSpecRequest,
  WriteMeetingSpecResult,
} from "./agent-runs.ts";
import { type AgentEngine, apiAgentOf, labelOf, providerOf, readAgentSettings } from "./agent-settings.ts";
import { type AutopilotOutcome, runAutopilot } from "./autopilot.ts";
import { CHAT_TIMEOUT_MS, buildChatInstructions, chatWith } from "./chat-answer.ts";
import { ChatCopies } from "./chat-copies.ts";
import {
  type MeetingOutcome,
  type MeetingRoleId,
  type MeetingSeat,
  type RoundtableTurnOutcome,
  buildMeetingSpecPrompt,
  filterMeetingSpecFiles,
  parseRoundtableMentions,
  runMeeting,
  runRoundtableTurn,
} from "./meeting.ts";
import {
  type ConflictResolution,
  type CustomTeamMember,
  DECISION_NAMES,
  DEFAULT_TEAM_LIMITS,
  type MemberSlot,
  ROLE_NAMES,
  type TeamDecision,
  type TeamMember,
  type TeamOutcome,
  type TeamRequest,
  type TeamRole,
  runTeam,
  scriptsOf,
} from "./orchestrator.ts";
import { sameChanges } from "./project-checks.ts";
import { readMemoryPrompt, readProjectRulesPrompt } from "./project-memory.ts";
import { approvePlan, askAutopilotOptions, askChangedScripts, checkUi } from "./run-questions.ts";
import { type SiteSource, findSite } from "./site-server.ts";
import { TEAM_TEMPLATES } from "./team-templates.ts";
import { API_AGENT_IDS, type AgentId, type AgentResult, type AgentUsage, isCliAgentId } from "./types.ts";
import { uiNotRun } from "./ui-check.ts";
import { addAgentUsage } from "./usage.ts";
import { WorkspaceCopy } from "./workspace-copy.ts";
export {
  type AgentEngine,
  AI_EFFORTS,
  type ChatPermission,
  CHAT_PERMISSIONS,
  type RoleModelPins,
  type AgentSettings,
  readAgentSettings,
  saveAgentModel,
  saveEngine,
  apiAgentOf,
  labelOf,
  configuredBrowserPath,
} from "./agent-settings.ts";
export type {
  AgentSession,
  ChatRequest,
  TeamRunRequest,
  AutopilotOptions,
  AutopilotRunRequest,
  MeetingRunRequest,
  WriteMeetingSpecRequest,
  RoundtableRunRequest,
  WriteMeetingSpecResult,
} from "./agent-runs.ts";
export type {
  CliDailyUsage,
} from "./agent-pool.ts";
export {
  type SuggestedCheck,
  suggestChecks,
} from "./project-checks.ts";
export {
  PLAN_ONLY_RULE,
} from "./chat-answer.ts";

/** The agents of one run and what happened to them. */
interface Crew {
  readonly ids: Record<TeamRole, AgentId>;
  secondaryCoderId: AgentId | null;
  readonly defaultEngine: AgentId;
  readonly failed: Set<AgentId>;
  /** Who the user chose for each place. */
  readonly chosen: { readonly ids: Readonly<Record<TeamRole, AgentId>>; readonly secondaryCoderId: AgentId | null };
}

export class AgentController {
  readonly #pool: AgentPool;
  readonly #copies: ChatCopies;
  readonly #memberDeps: MemberDeps;

  constructor(
    storageDir: string | null,
    getKey: (provider: AiProviderId) => Promise<string | undefined>,
    onStatusChange: () => void,
    globalState?: vscode.Memento,
    extras: MemberDeps = {},
  ) {
    this.#pool = new AgentPool(getKey, onStatusChange, globalState);
    this.#copies = new ChatCopies(storageDir);
    this.#memberDeps = extras;
  }

  get dailyUsage(): AgentPool["dailyUsage"] {
    return this.#pool.dailyUsage;
  }

  get statuses(): AgentPool["statuses"] {
    return this.#pool.statuses;
  }

  get models(): AgentPool["models"] {
    return this.#pool.models;
  }

  refreshStatuses(...args: Parameters<AgentPool["refreshStatuses"]>): ReturnType<AgentPool["refreshStatuses"]> {
    return this.#pool.refreshStatuses(...args);
  }

  refreshModels(...args: Parameters<AgentPool["refreshModels"]>): ReturnType<AgentPool["refreshModels"]> {
    return this.#pool.refreshModels(...args);
  }

  chooseModel(...args: Parameters<AgentPool["chooseModel"]>): ReturnType<AgentPool["chooseModel"]> {
    return this.#pool.chooseModel(...args);
  }

  install(...args: Parameters<AgentPool["install"]>): ReturnType<AgentPool["install"]> {
    return this.#pool.install(...args);
  }

  login(...args: Parameters<AgentPool["login"]>): ReturnType<AgentPool["login"]> {
    return this.#pool.login(...args);
  }

  noteFailure(...args: Parameters<AgentPool["noteFailure"]>): ReturnType<AgentPool["noteFailure"]> {
    return this.#pool.noteFailure(...args);
  }

  standInFor(...args: Parameters<AgentPool["standInFor"]>): ReturnType<AgentPool["standInFor"]> {
    return this.#pool.standInFor(...args);
  }

  describeStandIn(...args: Parameters<AgentPool["describeStandIn"]>): ReturnType<AgentPool["describeStandIn"]> {
    return this.#pool.describeStandIn(...args);
  }

  nextFallback(...args: Parameters<AgentPool["nextFallback"]>): ReturnType<AgentPool["nextFallback"]> {
    return this.#pool.nextFallback(...args);
  }

  offerSignedIn(...args: Parameters<AgentPool["offerSignedIn"]>): ReturnType<AgentPool["offerSignedIn"]> {
    return this.#pool.offerSignedIn(...args);
  }

  closeChatCopy(chatId: string): Promise<void> {
    return this.#copies.close(chatId);
  }

  closeAllChatCopies(): Promise<void> {
    return this.#copies.closeAll();
  }

  askAutopilotOptions(...args: Parameters<typeof askAutopilotOptions>): ReturnType<typeof askAutopilotOptions> {
    return askAutopilotOptions(...args);
  }

  #member(id: AgentId, roleModelOverride?: string, runOpts?: MemberRunOptions): TeamMember {
    return createMember(this.#pool, this.#memberDeps, id, roleModelOverride, runOpts);
  }

  /** Answers one message. When an agent cannot go on, the next one in the fallback list does. */
  async chat(req: ChatRequest): Promise<(AgentResult & { readonly agent: AgentId }) | null> {
    const failed = new Set(req.failed);
    let engine = req.engine;
    const standIn = await this.#pool.standInFor(engine, failed);
    if (standIn) {
      req.onProgress(this.#pool.describeStandIn(engine, standIn));
      engine = standIn;
    }
    for (;;) {
      if (isCliAgentId(engine) && !(await this.#pool.confirmBilling(engine))) return null;
      const result = await chatWith(this.#pool, this.#copies, this.#memberDeps, engine, req);
      if (!result) return null;
      failed.add(engine);
      this.#pool.noteFailure(engine, result.errorKind, result.errorMessage);
      const replaceable = result.status === "failed" && (result.errorKind ?? "other") !== "other";
      const next = replaceable && !req.signal.aborted ? await this.#pool.nextFallback(failed) : null;
      if (!next) return { ...result, agent: engine };
      req.onProgress(this.#pool.describeStandIn(engine, next));
      req.onText("");
      engine = next;
    }
  }

  /** One short text from one AI. It runs in an empty folder: everything it needs is in the prompt. */
  async writeText(engine: AgentId, instructions: string, prompt: string, signal: AbortSignal): Promise<AgentResult | null> {
    if (isCliAgentId(engine) && !(await this.#pool.confirmBilling(engine))) return null;
    const { backend, model } = this.#member(engine, undefined, { traceMode: "none", unattended: true });
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-text-"));
    try {
      return await backend.run({ cwd, access: "read", instructions, prompt, model, timeoutMs: 90_000, signal }, () => {});
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }

  /** Null when the user does not want to go on. */
  async #assembleCrew(chosen: AgentEngine, unattended = false): Promise<Crew | null> {
    const { roles, secondaryCoder, customRoles, parallelCoders, crossAudit } = readAgentSettings();
    const engine: AgentId =
      chosen === "api"
        ? apiAgentOf(vscode.workspace.getConfiguration("vibecode").get<string>("provider"))
        : chosen;
    const ids: Record<TeamRole, AgentId> = {
      planner: roles.planner || engine,
      coder: roles.coder || engine,
      reviewer: roles.reviewer || engine,
    };
    // Not needed, and so not checked, while nothing uses a second coder.
    const secondaryCoderId: AgentId | null = (parallelCoders || crossAudit) && secondaryCoder ? secondaryCoder : null;
    const needed = new Set<AgentId>([
      ...Object.values(ids),
      ...(secondaryCoderId ? [secondaryCoderId] : []),
      ...customRoles.filter((r) => r.enabled).map((r) => r.agent || engine),
    ]);
    for (const id of needed) {
      if (!(await this.#pool.ensureReady(id, unattended))) return null;
    }
    return { ids, secondaryCoderId, defaultEngine: engine, failed: new Set(), chosen: { ids: { ...ids }, secondaryCoderId } };
  }

  /** What every team run has in common. */
  #teamBasics(
    root: string,
    crew: Crew,
    runOpts: MemberRunOptions = { traceMode: "team", unattended: false },
  ): Pick<
    TeamRequest,
    | "members"
    | "secondaryCoder"
    | "parallel"
    | "crossAudit"
    | "decisionGate"
    | "askPages"
    | "focus"
    | "forLearner"
    | "projectNotes"
    | "customRoles"
  > {
    const { roleModels, parallelCoders, crossAudit, decisionGate, uiCheck, template, customRoles } =
      readAgentSettings();
    const mappedCustom: CustomTeamMember[] = customRoles
      .filter((r) => r.enabled)
      .map((r) => ({
        id: r.id,
        name: r.name,
        stage: r.stage,
        access: r.access,
        instructions: r.instructions,
        member: this.#member(r.agent || crew.defaultEngine, undefined, runOpts),
      }));
    return {
      members: {
        planner: this.#member(crew.ids.planner, roleModels.planner, runOpts),
        coder: this.#member(crew.ids.coder, roleModels.coder, runOpts),
        reviewer: this.#member(crew.ids.reviewer, roleModels.reviewer, runOpts),
      },
      // The same agent as the first coder can still have a model of its own.
      secondaryCoder:
        crew.secondaryCoderId || roleModels.secondaryCoder
          ? this.#member(crew.secondaryCoderId ?? crew.ids.coder, roleModels.secondaryCoder, runOpts)
          : undefined,
      parallel: parallelCoders,
      crossAudit,
      decisionGate,
      askPages: uiCheck && findSite(root) !== null,
      focus: TEAM_TEMPLATES[template].focus,
      forLearner: vscode.workspace.getConfiguration("vibecode").get<string>("persona") === "teach",
      projectNotes: [
        vscode.workspace.getConfiguration("vibecode").get<string>("persona") === "fde" ? fdeRule() : "",
        readSiteRulesPrompt(),
        readProjectRulesPrompt(root),
        readMemoryPrompt(root),
      ]
        .filter(Boolean)
        .join("\n\n"),
      customRoles: mappedCustom,
    };
  }

  async #resolveConflicts(decision: TeamDecision): Promise<ConflictResolution> {
    const extendLabel = tr("Giữ tương thích và mở rộng (nên chọn)");
    const overrideLabel = tr("Ghi đè theo yêu cầu mới");
    const conflictLines = decision.conflicts.map((c) => `• ${c.target}: ${c.reason}`);
    const reuseLines = decision.reuseExisting.map((r) => `• ${r.path}: ${r.how}`);
    const detail = [
      tr`Loại việc: ${tr(DECISION_NAMES[decision.classification])}`,
      conflictLines.length > 0 ? tr`Xung đột:\n${conflictLines.join("\n")}` : "",
      reuseLines.length > 0 ? tr`Phần có thể dùng lại:\n${reuseLines.join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    notifyNeeded();
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr`Yêu cầu này có ${decision.conflicts.length} xung đột với code hiện tại.`,
      { modal: true, detail },
      extendLabel,
      overrideLabel,
    ));
    if (answer === extendLabel) return "extend";
    if (answer === overrideLabel) return "override";
    return "cancel";
  }

  async #assembleMeetingCrew(
    chosen: AgentEngine,
    requiredSeats?: ReadonlySet<MeetingSeat>,
  ): Promise<Crew | null> {
    const { roles } = readAgentSettings();
    const engine: AgentId =
      chosen === "api"
        ? apiAgentOf(vscode.workspace.getConfiguration("vibecode").get<string>("provider"))
        : chosen;
    const ids: Record<TeamRole, AgentId> = {
      planner: roles.planner || engine,
      coder: roles.coder || engine,
      reviewer: roles.reviewer || engine,
    };
    const seatsToValidate: readonly MeetingSeat[] = requiredSeats
      ? (["planner", "coder", "reviewer"] as const).filter((seat) => requiredSeats.has(seat))
      : ["planner", "coder", "reviewer"];
    for (const id of new Set<AgentId>(seatsToValidate.map((seat) => ids[seat]))) {
      if (!(await this.#pool.ensureReady(id))) return null;
    }
    return {
      ids,
      secondaryCoderId: null,
      defaultEngine: engine,
      failed: new Set(),
      chosen: { ids: { ...ids }, secondaryCoderId: null },
    };
  }

  async meeting(req: MeetingRunRequest): Promise<MeetingOutcome | null> {
    const crew = await this.#assembleMeetingCrew(req.engine);
    if (!crew) return null;
    const { roleModels } = readAgentSettings();
    const meetingOpts: MemberRunOptions = {
      traceMode: "meeting",
      unattended: false,
      activePowerMcpIds: req.activePowerMcpIds,
      forceCommandLoopOff: true,
    };
    const seats: Record<MeetingSeat, TeamMember> = {
      planner: this.#member(crew.ids.planner, roleModels.planner, meetingOpts),
      coder: this.#member(crew.ids.coder, roleModels.coder, meetingOpts),
      reviewer: this.#member(crew.ids.reviewer, roleModels.reviewer, meetingOpts),
    };
    const seatKey = (seat: MeetingSeat): string => `${crew.ids[seat]}::${seats[seat].model ?? ""}`;
    const sameModel =
      seatKey("planner") === seatKey("coder") && seatKey("coder") === seatKey("reviewer");
    const rawMeetingPersona = vscode.workspace.getConfiguration("vibecode").get<string>("persona");
    const projectContext = [
      rawMeetingPersona === "fde" ? fdeRule() : "",
      readSiteRulesPrompt(),
      readProjectRulesPrompt(req.root),
      readMemoryPrompt(req.root),
      specContext(req.root, req.specSlug, req.specKind),
    ]
      .filter(Boolean)
      .join("\n\n");
    req.onProgress(tr("Đang sao chép dự án"));
    const copy = await this.#copies.create(req.root, req.signal);
    if (!copy) return null;
    try {
      return await runMeeting({
        request: req.prompt,
        specSlug: req.specSlug,
        specKind: req.specKind,
        round: req.round,
        previous: req.previous,
        existingOpinions: req.existingOpinions,
        images: req.images,
        attachmentsText: req.attachmentsText,
        copy,
        seats,
        sameModel,
        forLearner: vscode.workspace.getConfiguration("vibecode").get<string>("persona") === "teach",
        projectContext,
        signal: req.signal,
        hooks: {
          onProgress: req.onProgress,
          onFeedEvent: req.onFeedItem,
          replaceMember: async (seat, reason) => {
            if (reason === "other") return null;
            return this.#takeOver(crew, seat, { secondary: false, optional: true }, req.onProgress, meetingOpts);
          },
        },
      });
    } finally {
      await copy.dispose();
    }
  }

  async roundtable(req: RoundtableRunRequest): Promise<RoundtableTurnOutcome | null> {
    const addressedRoles = parseRoundtableMentions(req.message);
    const seatOfRole: Readonly<Record<MeetingRoleId, MeetingSeat>> = {
      product: "planner",
      tech: "coder",
      risk: "reviewer",
    };
    const requiredSeats = new Set<MeetingSeat>(addressedRoles.map((role) => seatOfRole[role]));
    const crew = await this.#assembleMeetingCrew(req.engine, requiredSeats);
    if (!crew) return null;
    const { roleModels } = readAgentSettings();
    const rtOpts: MemberRunOptions = {
      traceMode: "meeting",
      unattended: false,
      activePowerMcpIds: req.activePowerMcpIds,
      forceCommandLoopOff: true,
    };
    const seats: Record<MeetingSeat, TeamMember> = {
      planner: this.#member(crew.ids.planner, roleModels.planner, rtOpts),
      coder: this.#member(crew.ids.coder, roleModels.coder, rtOpts),
      reviewer: this.#member(crew.ids.reviewer, roleModels.reviewer, rtOpts),
    };
    const rawPersona = vscode.workspace.getConfiguration("vibecode").get<string>("persona");
    const projectNotes = [
      rawPersona === "fde" ? fdeRule() : "",
      readSiteRulesPrompt(),
      readProjectRulesPrompt(req.root),
      readMemoryPrompt(req.root),
    ]
      .filter(Boolean)
      .join("\n\n");
    req.onProgress?.(tr("Đang mở bàn tròn chỉ đọc"));
    const copy = await this.#copies.create(req.root, req.signal);
    if (!copy) return null;
    try {
      return await runRoundtableTurn({
        message: req.message,
        copy,
        members: seats,
        history: req.history,
        activeRunContext: req.activeRunContext,
        projectNotes,
        forLearner: rawPersona === "teach",
        signal: req.signal,
        onFeedEvent: req.onFeedItem,
      });
    } finally {
      await copy.dispose();
    }
  }

  async writeMeetingSpec(req: WriteMeetingSpecRequest): Promise<WriteMeetingSpecResult | null> {
    const { roles, roleModels } = readAgentSettings();
    const defaultEngine: AgentId =
      req.engine === "api"
        ? apiAgentOf(vscode.workspace.getConfiguration("vibecode").get<string>("provider"))
        : req.engine;
    const initialId: AgentId = roles.planner || defaultEngine;
    if (!(await this.#pool.ensureReady(initialId))) return null;
    const crew: Crew = {
      ids: {
        planner: initialId,
        coder: roles.coder || defaultEngine,
        reviewer: roles.reviewer || defaultEngine,
      },
      secondaryCoderId: null,
      defaultEngine,
      failed: new Set(),
      chosen: {
        ids: {
          planner: initialId,
          coder: roles.coder || defaultEngine,
          reviewer: roles.reviewer || defaultEngine,
        },
        secondaryCoderId: null,
      },
    };
    const rawPersona = vscode.workspace.getConfiguration("vibecode").get<string>("persona");
    const persona: IdePersona =
      rawPersona === "teach" || rawPersona === "fde" ? rawPersona : "dev";
    const effectiveSlug = req.specSlug ?? req.record.specSlug;
    const effectiveKind = req.specKind ?? req.record.specKind;
    const instructions = [
      buildChatInstructions(persona, true, false, effectiveSlug, effectiveKind),
      readSiteRulesPrompt(),
      readProjectRulesPrompt(req.root),
      readMemoryPrompt(req.root),
    ]
      .filter(Boolean)
      .join("\n\n");
    const prompt = [
      buildMeetingSpecPrompt(req.record, req.decisions, specContext(req.root, effectiveSlug, effectiveKind), {
        specSlug: effectiveSlug,
        specKind: effectiveKind,
      }),
      req.attachmentsText ? `Attached context:\n${req.attachmentsText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const meetingOpts: MemberRunOptions = {
      traceMode: "meeting",
      unattended: false,
      activePowerMcpIds: req.activePowerMcpIds,
      forceCommandLoopOff: true,
    };
    let member = this.#member(crew.ids.planner, roleModels.planner, meetingOpts);
    let copy: WorkspaceCopy | null = null;
    let totalUsage: AgentUsage | undefined;
    let totalCostUsd: number | undefined;
    let sawNonLocal = false;
    try {
      for (;;) {
        if (req.signal.aborted) return null;
        const needsCopy = member.backend.isolateReads || isCliAgentId(crew.ids.planner);
        if (needsCopy && !copy) {
          req.onProgress(tr("Đang sao chép dự án"));
          copy = await this.#copies.create(req.root, req.signal);
          if (!copy) return null;
        }
        let streamed = "";
        req.onText("");
        const feedFilter = req.onFeedItem
          ? new LiveFeedStreamFilter({
              stage: "meeting",
              lane: "shared",
              roleLabel: tr("Viết đặc tả"),
              backendLabel: member.backend.label,
              model: member.model,
            })
          : null;
        const result = await member.backend.run(
          {
            cwd: copy?.dir ?? req.root,
            access: "read",
            instructions,
            prompt,
            model: member.model,
            effort: member.effort,
            images: req.images,
            timeoutMs: CHAT_TIMEOUT_MS,
            signal: req.signal,
          },
          (event) => {
            if (event.type === "text") req.onText((streamed += event.delta));
            else if (event.type === "tool") req.onProgress(event.target ? `${event.name} ${event.target}` : event.name);
            if (feedFilter && req.onFeedItem) {
              for (const item of feedFilter.pushEvent(event)) req.onFeedItem(item);
            }
          },
        );
        if (feedFilter && req.onFeedItem) {
          for (const item of feedFilter.flush()) req.onFeedItem(item);
        }
        if (!result.usage?.local) sawNonLocal = true;
        if (result.usage) totalUsage = addAgentUsage(totalUsage, result.usage);
        if (sawNonLocal && totalUsage?.local) {
          const { local: _local, ...rest } = totalUsage;
          totalUsage = rest;
        }
        if (typeof result.costUsd === "number" && Number.isFinite(result.costUsd) && result.costUsd >= 0) {
          totalCostUsd = (totalCostUsd ?? 0) + result.costUsd;
        }
        if (result.status === "cancelled" || req.signal.aborted) return null;
        if (copy && (await copy.changes()).length > 0) {
          throw new Error(tr`${member.backend.label} đã sửa tệp trong khi chỉ được phép đọc. Đã dừng lượt chạy.`);
        }
        if (result.status === "ok") {
          const rest = result.text
            .replaceAll("\r\n", "\n")
            .replace(/<vibe-file\s+path=["'][^"']+["'][^>]*>[\s\S]*?<\/vibe-file>/gi, "");
          const cutOff = /<\/?vibe-file\b/i.test(rest);
          const parsed = cutOff ? [] : parseVibeFilesFromResponse(result.text);
          const { kept, dropped } = cutOff
            ? { kept: [], dropped: [] }
            : filterMeetingSpecFiles(parsed, effectiveSlug);
          return {
            text: result.text,
            files: kept,
            dropped,
            cutOff,
            ...(totalUsage ? { usage: totalUsage } : {}),
            ...(totalCostUsd !== undefined ? { costUsd: totalCostUsd } : {}),
          };
        }
        const message = result.errorMessage ?? tr`${member.backend.label} bị lỗi.`;
        const kind = result.errorKind ?? "other";
        if (kind === "other") throw new Error(message);
        const slot: MemberSlot = { secondary: false, optional: false };
        const replacement =
          (await this.#takeOver(crew, "planner", slot, req.onProgress, meetingOpts)) ??
          (await this.#askReplacement(crew, "planner", slot, message, meetingOpts));
        if (!replacement) return null;
        member = replacement;
      }
    } finally {
      await copy?.dispose();
    }
  }

  async team(req: TeamRunRequest): Promise<TeamOutcome | null> {
    const crew = await this.#assembleCrew(req.engine);
    if (!crew) return null;
    req.onProgress(tr`Đang sao chép dự án (tối đa ${DEFAULT_TEAM_LIMITS.agentCalls} lượt gọi AI)`);
    const copy = await this.#copies.create(req.root, req.signal);
    if (!copy) return null;
    // What the user agreed to run, which an agent may change afterwards.
    let approved: { site: SiteSource | null; scripts: string } = { site: null, scripts: "" };
    let refusedScripts: string | null = null;
    const teamOpts: MemberRunOptions = {
      traceMode: "team",
      unattended: false,
      copy,
      copySignal: req.signal,
      activePowerMcpIds: req.activePowerMcpIds,
      forceCommandLoopOff: req.forceCommandLoopOff,
    };
    const handleFeedEvent = (item: LiveFeedItem) => {
      req.onFeedItem?.(item);
      if (item.targetPath && req.onCopySnapshot) {
        const snap = copy.readCopied(item.targetPath);
        if (snap !== null) req.onCopySnapshot(item.targetPath, snap);
      }
    };
    try {
      let outcome = await runTeam({
        ...this.#teamBasics(req.root, crew, teamOpts),
        semanticMergeArbiter: Boolean(readAgentSettings().semanticMergeArbiter),
        steering: req.steering,
        prompt: req.prompt,
        images: req.images,
        copy,
        signal: req.signal,
        hooks: {
          onProgress: req.onProgress,
          onFeedEvent: handleFeedEvent,
          resolveConflicts: (decision) => this.#resolveConflicts(decision),
          approvePlan: async (plan) => {
            const scripts = scriptsOf(copy.readCopied("package.json"));
            const { site, ...decision } = await approvePlan(plan, copy, req.askPlan);
            approved = { site: site ?? null, scripts };
            return decision;
          },
          approveChangedScripts: async (commands) => {
            const scripts = scriptsOf(copy.readCopied("package.json"));
            const allowed = await askChangedScripts(copy, commands);
            if (allowed) approved = { ...approved, scripts };
            else refusedScripts = scripts;
            return allowed;
          },
          replaceMember: async (role, _reason, message, slot) =>
            (await this.#takeOver(crew, role, slot, req.onProgress, teamOpts)) ??
            this.#askReplacement(crew, role, slot, message, teamOpts),
        },
      });
      if (req.onCopySnapshot) {
        for (const ch of outcome.changes) {
          if (!ch.binary && typeof ch.content === "string") req.onCopySnapshot(ch.path, ch.content);
        }
      }
      const { site } = approved;
      if (site && outcome.status === "done" && outcome.changes.length > 0) {
        const uiCheck = await checkUi(copy, site, approved.scripts, outcome, req, async (command) =>
          // Not asked twice about the same scripts.
          refusedScripts !== scriptsOf(copy.readCopied("package.json")) && askChangedScripts(copy, [command]),
        );
        outcome = { ...outcome, uiCheck };
      }
      return outcome;
    } finally {
      await copy.dispose();
    }
  }

  async autopilot(req: AutopilotRunRequest): Promise<AutopilotOutcome | null> {
    const crew = await this.#assembleCrew(req.engine, req.unattended);
    if (!crew) return null;
    req.onProgress(tr("Đang sao chép dự án"));
    const copy = await this.#copies.create(req.root, req.signal, req.unattended);
    if (!copy) return null;
    const autopilotOpts: MemberRunOptions = {
      traceMode: "autopilot",
      unattended: true,
      copy,
      copySignal: req.signal,
      activePowerMcpIds: req.activePowerMcpIds,
      forceCommandLoopOff: req.forceCommandLoopOff,
    };
    const handleFeedEvent = (item: LiveFeedItem) => {
      req.onFeedItem?.(item);
      if (item.targetPath && req.onCopySnapshot) {
        const snap = copy.readCopied(item.targetPath);
        if (snap !== null) req.onCopySnapshot(item.targetPath, snap);
      }
    };
    try {
      const outcome = await runAutopilot({
        goal: req.prompt,
        budgetMs: req.budgetMinutes > 0 ? req.budgetMinutes * 60_000 : 0,
        ...(req.maxRounds !== undefined ? { maxRounds: req.maxRounds } : {}),
        signal: req.signal,
        onProgress: req.onProgress,
        runRound: (plannerNote, signal) => {
          for (const id of this.#returnToChosen(crew)) req.onProgress(tr`${labelOf(id)} đã có lượt lại và làm tiếp`);
          return runTeam({
            // Read again each round, so that an agent that took over stays.
            ...this.#teamBasics(req.root, crew, autopilotOpts),
            semanticMergeArbiter: Boolean(readAgentSettings().semanticMergeArbiter),
            steering: req.steering,
            prompt: req.prompt,
            images: req.images,
            plannerNote,
            copy,
            signal,
            approvedScripts: req.approvedScripts,
            hooks: {
              onProgress: req.onProgress,
              onFeedEvent: handleFeedEvent,
              resolveConflicts: async () => "extend",
              approvePlan: async () => ({
                action: "approve",
                ...(req.setupCommands !== undefined ? { setupCommands: req.setupCommands } : {}),
                checks: req.checks,
              }),
              // Only the user can allow commands that an agent has rewritten.
              approveChangedScripts: async () => false,
              replaceMember: (role, _reason, _message, slot) =>
                this.#takeOver(crew, role, slot, req.onProgress, autopilotOpts),
            },
          });
        },
      });
      if (req.onCopySnapshot && outcome.result) {
        for (const ch of outcome.result.changes) {
          if (!ch.binary && typeof ch.content === "string") req.onCopySnapshot(ch.path, ch.content);
        }
      }
      let { result } = outcome;
      if (result && req.uiCheck && readAgentSettings().uiCheck && result.status === "done" && result.changes.length > 0) {
        // Only the last complete round is offered to the user, so an interrupted one is not what to look at.
        const complete = sameChanges(result.changes, await copy.changes());
        const uiCheck = complete
          ? await checkUi(copy, req.uiCheck, req.approvedScripts, result, req, async () => false)
          : uiNotRun(tr("Vòng cuối bị dừng giữa chừng."));
        result = { ...result, uiCheck };
      }
      return { ...outcome, result };
    } finally {
      await copy.dispose();
    }
  }

  /** Gives places back to the agents the user chose, once their limit should be over. Returns who is back. */
  #returnToChosen(crew: Crew): AgentId[] {
    const back = new Set<AgentId>();
    const returns = (chosen: AgentId | null, now: AgentId | null): chosen is AgentId =>
      chosen !== null && chosen !== now && this.#pool.hasRecovered(chosen);
    for (const role of Object.keys(crew.ids) as TeamRole[]) {
      const chosen = crew.chosen.ids[role];
      if (!returns(chosen, crew.ids[role])) continue;
      crew.ids[role] = chosen;
      back.add(chosen);
    }
    const second = crew.chosen.secondaryCoderId;
    if (returns(second, crew.secondaryCoderId)) {
      crew.secondaryCoderId = second;
      back.add(second);
    }
    for (const id of back) crew.failed.delete(id);
    return [...back];
  }

  /** The next agent of the user's fallback list, or null when there is none. */
  async #takeOver(
    crew: Crew,
    role: TeamRole,
    slot: MemberSlot,
    onProgress: (line: string) => void,
    runOpts?: MemberRunOptions,
  ): Promise<TeamMember | null> {
    const from = (slot.secondary ? crew.secondaryCoderId : null) ?? crew.ids[role];
    crew.failed.add(from);
    const next = await this.#pool.nextFallback(crew.failed);
    if (!next) return null;
    onProgress(tr`${labelOf(from)} không chạy tiếp được. ${labelOf(next)} làm thay phần ${tr(ROLE_NAMES[role]).toLowerCase()}`);
    assignSlot(crew, role, slot, next);
    return this.#member(next, undefined, runOpts);
  }

  async #askReplacement(
    crew: Crew,
    role: TeamRole,
    slot: MemberSlot,
    message: string,
    runOpts?: MemberRunOptions,
  ): Promise<TeamMember | null> {
    await this.#pool.refreshStatuses();
    const ready: AgentId[] = this.#pool.statuses
      .filter((s) => s.path && s.auth !== "signed-out")
      .map((s) => s.id);
    for (const id of API_AGENT_IDS) {
      if (id === "api-custom" || (await this.#pool.getKey(providerOf(id)))) ready.push(id);
    }
    notifyNeeded();
    const picked = await askInTurn(() => vscode.window.showQuickPick(
      ready.map((id) => ({ label: labelOf(id), id })),
      {
        ignoreFocusOut: true,
        title: tr`Không thể tiếp tục phần ${tr(ROLE_NAMES[role]).toLowerCase()}: ${message.slice(0, 150)}`,
        placeHolder: tr`Chọn AI làm thay, hoặc nhấn Esc để ${slot.optional ? tr("bỏ qua bước này") : tr("dừng")}`,
      },
    ));
    if (!picked || !(await this.#pool.ensureReady(picked.id))) return null;
    assignSlot(crew, role, slot, picked.id);
    return this.#member(picked.id, undefined, runOpts);
  }
}

/** Autopilot builds its team again each round, so the crew has to know who took over which place. */
export function assignSlot(
  crew: Pick<Crew, "ids" | "secondaryCoderId">,
  role: TeamRole,
  slot: MemberSlot,
  id: AgentId,
): void {
  if (slot.secondary) crew.secondaryCoderId = id;
  else crew.ids[role] = id;
}
