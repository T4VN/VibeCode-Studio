/** What the page beside the editor shows. */
import type { DeployProviderId } from "@vibecode/deployers";
import type { AiProviderId, IdePersona, SiteCategory, SiteRegion, VirtualFile } from "@vibecode/studio-ui";
import type { AgentSettings, CliDailyUsage } from "../agents/agent-controller.ts";
import type { CliStatus } from "../agents/cli-locator.ts";
import type { MeetingRecord, SpecRunMode } from "../agents/meeting.ts";
import type { AgentModel } from "../agents/models.ts";
import type { MemorySuggestion } from "../agents/project-memory.ts";
import type { Schedule } from "../agents/schedule.ts";
import type { AgentId, CliAgentId } from "../agents/types.ts";
import type { SavedUndo } from "../agents/undo-store.ts";
import type { MessageUsage } from "../agents/usage.ts";
import type { FileChange, ProposedFileBase } from "../agents/workspace-copy.ts";
import type { Attachment } from "../attachments.ts";
import type { ChatStatus } from "../chat-session.ts";
import type { ClarifyQuestion } from "../clarify.ts";
import type { HookEventType, HookNoticeState } from "../hooks.ts";
import type { UiLanguage, UiLanguageSetting } from "../i18n.ts";
import type { MachineTool } from "../machine-check.ts";
import type { OnboardingViewState } from "../onboarding.ts";
import type { PostApplyReport, TeamVerifiedStamp } from "../post-apply-check.ts";
import type { SpecKind, SpecPart, SpecState, SpecSummary } from "../specs.ts";
import type { TerminalFailure } from "../terminal-failure.ts";
import type { WorkflowScope, WorkflowSummary } from "../workflows.ts";

/** One agent answers, a team works on one request, or the team works on alone for a while. */
export type RunMode = "chat" | "team" | "autopilot";

export type SidebarTabId = "vibe" | "spec" | "deploy" | "settings";

export interface SidebarChatMessage {
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly files?: readonly VirtualFile[];
  /** Baseline hashes/text captured at turn start for safe 3-way merging across tabs. */
  readonly fileBases?: Readonly<Record<string, ProposedFileBase>>;
  /** Paths in `files` or `changes` that the user already applied. */
  applied?: readonly string[];
  /** Paths that 3-way merged with concurrent edits during an earlier or current Apply. */
  mergedPaths?: readonly string[];
  /** Result of a Team run. These are applied with conflict checks and can be undone. */
  readonly changes?: readonly FileChange[];
  /** The proposed files were too big to keep after a restart. */
  readonly filesNotSaved?: boolean;
  /** What Undo needs after a restart. */
  readonly savedUndo?: SavedUndo;
  readonly action?: "openFolder" | "runPlan";
  /** Names of what was sent along. */
  readonly attached?: readonly string[];
  /** The same things with their content, until the editor is closed. */
  readonly sent?: readonly Attachment[];
  /** [Part 1] Post-apply verification status & report shown below the message. */
  postApply?: PostApplyReport;
  /** [Part 1] Commands and UI Check already verified by a Team/Autopilot run (RAM only). */
  readonly verifiedByTeam?: TeamVerifiedStamp;
  /** [Part 2] Suggested project notes for .vibecode/memory.md awaiting user confirmation. */
  memorySuggestion?: MemorySuggestion;
  /** [Part 2] Token count, estimated API cost, or CLI-reported quota summary. */
  readonly usage?: MessageUsage;
  /** [Part 3] Multi-role specification meeting record and decision state. */
  meeting?: MeetingRecord;
  /** [v1.6.0 - /compact] Number of older chat messages summarized into this message. */
  readonly compactedCount?: number;
  /** [v1.6.0 - Merge Arbiter] Relative paths resolved by AI Semantic Merge Arbiter (always requires manual diff review). */
  arbiterMergedPaths?: readonly string[];
}

export type SidebarSpecItem =
  | SpecSummary
  | {
      readonly slug: string;
      readonly title: string;
      readonly kind: SpecKind;
      readonly hasRequirements?: boolean;
      readonly hasDesign?: boolean;
      readonly hasTasks?: boolean;
      readonly tasksDone?: number;
      readonly tasksTotal?: number;
      readonly totalTasks?: number;
      readonly doneTasks?: number;
      readonly parts?: readonly SpecPart[];
      readonly updatedAtMs: number;
    };

export interface SidebarHookNotice {
  readonly id?: string;
  readonly hookId: string;
  readonly title?: string;
  readonly hookName?: string;
  readonly event?: HookEventType;
  readonly status: "running" | "passed" | "failed" | "prompt-ready";
  readonly detail?: string;
  readonly activeCommand?: string;
  readonly failure?: TerminalFailure;
  readonly pendingPrompt?: {
    readonly text?: string;
    readonly workflowSlug?: string;
    readonly filePath?: string;
  };
}

export interface SidebarChatEntry {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly openedAt: number | null;
  readonly status: ChatStatus;
  readonly unread: boolean;
  readonly hasProposal: boolean;
}

export interface SidebarEcosystemRow {
  readonly id: string;
  readonly label: string;
  readonly pack: string;
  readonly installed: boolean;
}

export interface SidebarWebviewState {
  readonly chatId?: string;
  readonly openCommands?: boolean;
  /** Text to put into the message box in place of what is there. */
  readonly draft?: string | null;
  /** All chats, the newest first. */
  readonly chats?: readonly SidebarChatEntry[];
  readonly attachments?: readonly Pick<Attachment, "id" | "kind" | "name">[];
  readonly queue?: readonly { readonly id: string; readonly text: string; readonly files: number }[];
  /** The part of the answer that is there already. */
  readonly streamText?: string;
  readonly activeTab: SidebarTabId;
  readonly persona: IdePersona;
  readonly provider: AiProviderId;
  readonly model: string;
  readonly customBaseUrl: string;
  readonly userLabel: string | null;
  readonly configuredProviders: readonly AiProviderId[];
  readonly activeFilePath: string | null;
  readonly gitSummary: string;
  readonly diagnosticCount: number;
  readonly messages: readonly SidebarChatMessage[];
  readonly ecosystem: readonly SidebarEcosystemRow[];
  readonly isBusy: boolean;
  readonly strixOptIn?: boolean;
  readonly agentSettings: AgentSettings;
  /** What the accounts and API keys offer. No entry: not known. */
  readonly agentModels: Readonly<Partial<Record<AgentId, readonly AgentModel[]>>>;
  readonly cliStatuses: readonly CliStatus[];
  readonly cliUsage?: Readonly<Record<CliAgentId, CliDailyUsage>>;
  readonly runMode: RunMode;
  readonly schedules: readonly Schedule[];
  readonly progress: readonly string[];
  readonly awaitingPlan: boolean;
  /** Only for the Specs tab. Null when the project has no spec. */
  readonly spec?: SpecState | null;
  readonly hasWorkspaceFolder: boolean;
  readonly undoableMessages: readonly number[];
  /** A command that failed in a terminal, until the user deals with it. */
  readonly terminalFailure?: TerminalFailure | null;
  /** Libraries of package.json that are not installed. */
  readonly missingLibraries?: number;
  readonly isEmptyProject?: boolean;
  /** Quick choices about a short request, before the AI starts. */
  readonly clarify?: readonly ClarifyQuestion[];
  /** Null until the first look at this computer is done. */
  readonly machine?: readonly MachineTool[] | null;
  /** Kind of website the Vietnam law and SEO rules are on for, or null. */
  readonly siteRules: SiteCategory | null;
  readonly siteRegion: SiteRegion;
  readonly deployProvider: DeployProviderId;
  readonly onboarding?: OnboardingViewState;
  readonly uiLanguage?: UiLanguage;
  readonly uiLanguageSetting?: UiLanguageSetting;
  /** What the app opens with. Not there in another editor. */
  readonly startIn?: "studio" | "editor";
  readonly postApplyCheck?: boolean;
  readonly postApplySummary?: string;
  readonly workflows?: readonly WorkflowSummary[];
  readonly suggestMemory?: boolean;
  readonly showUsage?: boolean;
  readonly specMode?: SpecRunMode;
  readonly specs?: readonly SidebarSpecItem[];
  readonly activeSpecSlug?: string;
  readonly activePowers?: readonly {
    readonly slug: string;
    readonly title: string;
    readonly scope: WorkflowScope;
    readonly reason: "explicit" | "pinned" | "auto-trigger";
  }[];
  readonly suggestedPowers?: readonly { readonly slug: string; readonly title: string }[];
  readonly hookNotice?: HookNoticeState | SidebarHookNotice | null;
  readonly liveFeedSummary?: {
    readonly stageLabel: string;
    readonly activeCount: number;
    readonly paused: boolean;
  } | null;
}
