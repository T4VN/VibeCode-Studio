/** What the app asks an AI, or a team of them, to do. */
import type { AiImage, IdePersona, SpecKind } from "@vibecode/studio-ui";
import type { LiveFeedItem } from "../live-feed.ts";
import type { AgentEngine } from "./agent-settings.ts";
import type {
  MeetingDecisions,
  MeetingOpinion,
  MeetingRecord,
  MeetingRoleId,
  RoundtableEntry,
} from "./meeting.ts";
import type { TeamPlan } from "./orchestrator.ts";
import type { SiteSource } from "./site-server.ts";
import type { SteeringQueue } from "./steering-queue.ts";
import type { AgentId, AgentUsage } from "./types.ts";

/** The conversation as the agent itself keeps it. */
export interface AgentSession {
  readonly engine: AgentId;
  readonly id: string;
}

export interface ChatRequest {
  readonly chatId: string;
  readonly engine: AgentId;
  readonly session: AgentSession | null;
  readonly onSession: (session: AgentSession | null) => void;
  readonly planOnly: boolean;
  readonly images: readonly AiImage[];
  /** Agents that already failed for this message. */
  readonly failed?: readonly AgentId[];
  /** Earlier messages, for an agent that did not take part in them. */
  readonly history: string;
  readonly root: string;
  readonly persona: IdePersona;
  readonly specMode: boolean;
  readonly specSlug?: string;
  readonly specKind?: SpecKind;
  readonly activePowerMcpIds?: readonly string[];
  readonly forceCommandLoopOff?: boolean;
  /** Open file, problems and similar editor state. */
  readonly context: string;
  readonly prompt: string;
  readonly signal: AbortSignal;
  /** Gets the whole answer so far, not only the new part. */
  readonly onText: (text: string) => void;
  readonly onProgress: (line: string) => void;
  readonly onFeedItem?: (item: LiveFeedItem) => void;
}

export interface TeamRunRequest {
  readonly engine: AgentEngine;
  readonly root: string;
  readonly prompt: string;
  readonly images?: readonly AiImage[];
  readonly activePowerMcpIds?: readonly string[];
  readonly forceCommandLoopOff?: boolean;
  readonly steering?: SteeringQueue;
  readonly signal: AbortSignal;
  readonly onProgress: (line: string) => void;
  readonly onFeedItem?: (item: LiveFeedItem) => void;
  readonly onCopySnapshot?: (relPath: string, content: string) => void;
  /** Shows the plan and resolves when the user has decided. */
  readonly askPlan: (plan: TeamPlan) => Promise<"approve" | "revise" | "cancel">;
}

export interface AutopilotOptions {
  readonly budgetMinutes: number;
  /** Optional round cap (0 = unlimited rounds; positive integer = custom max rounds; undefined = default 12). */
  readonly maxRounds?: number;
  /** Package install commands for the workspace copy, run only when manifests change. */
  readonly setupCommands?: readonly string[];
  /** Commands the user approved, and the package.json scripts they had seen when doing so. */
  readonly checks: readonly string[];
  readonly approvedScripts: string;
  /** What UI Check may open, as the user approved it. Missing in schedules saved before it existed. */
  readonly uiCheck?: SiteSource | null;
  /** True when a schedule started it, so nothing may wait for an answer. */
  readonly unattended: boolean;
}

export interface AutopilotRunRequest extends Omit<TeamRunRequest, "askPlan">, AutopilotOptions {}

export interface MeetingRunRequest {
  readonly engine: AgentEngine;
  readonly root: string;
  readonly prompt: string;
  readonly specSlug?: string;
  readonly specKind?: SpecKind;
  readonly activePowerMcpIds?: readonly string[];
  readonly round?: number;
  readonly previous?: { readonly record: MeetingRecord; readonly decisions: MeetingDecisions };
  readonly existingOpinions?: Readonly<Partial<Record<MeetingRoleId, MeetingOpinion>>>;
  readonly attachmentsText?: string;
  readonly images?: readonly AiImage[];
  readonly signal: AbortSignal;
  readonly onProgress: (line: string) => void;
  readonly onFeedItem?: (item: LiveFeedItem) => void;
}

export interface WriteMeetingSpecRequest {
  readonly engine: AgentEngine;
  readonly root: string;
  readonly record: MeetingRecord;
  readonly decisions: MeetingDecisions;
  readonly specSlug?: string;
  readonly specKind?: SpecKind;
  readonly activePowerMcpIds?: readonly string[];
  readonly images?: readonly AiImage[];
  readonly attachmentsText?: string;
  readonly signal: AbortSignal;
  readonly onProgress: (line: string) => void;
  readonly onText: (text: string) => void;
  readonly onFeedItem?: (item: LiveFeedItem) => void;
}

export interface RoundtableRunRequest {
  readonly engine: AgentEngine;
  readonly root: string;
  readonly message: string;
  readonly history?: readonly RoundtableEntry[];
  readonly activeRunContext?: string;
  readonly activePowerMcpIds?: readonly string[];
  readonly signal: AbortSignal;
  readonly onProgress?: (line: string) => void;
  readonly onFeedItem?: (item: LiveFeedItem) => void;
}

export interface WriteMeetingSpecResult {
  readonly text: string;
  readonly files: readonly { readonly path: string; readonly content: string }[];
  readonly dropped: readonly string[];
  readonly cutOff: boolean;
  readonly usage?: AgentUsage;
  readonly costUsd?: number;
}
