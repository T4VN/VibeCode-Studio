import * as vscode from "vscode";
import { AgentController } from "../agents/agent-controller.ts";
import { RunTraceStore } from "../agents/run-trace.ts";
import { UndoStore } from "../agents/undo-store.ts";
import { T4vnVscodeAuth } from "../auth.ts";
import type { ChatService } from "../chat-service.ts";
import { VibecodeProposedContentProvider } from "../diff-apply.ts";
import { LivePreview } from "../live-preview.ts";
import { VscodeSecretKeyStore } from "../secrets.ts";
import type { AppProjects } from "../studio/app-projects.ts";
import type { EvalRunner } from "./eval-runner-handlers.ts";
import type { FirstQuestions } from "./first-questions.ts";
import type { HookHandlers } from "./hook-handlers.ts";
import type { LiveFeedActions } from "./live-feed-actions.ts";
import type { MeetingTurns } from "./meeting-turns.ts";
import type { SidebarMessages } from "./message-handlers.ts";
import type { PowerPicker } from "./power-picker.ts";
import type { ScheduleHandlers } from "./schedule-handlers.ts";
import type { SidebarPage } from "./sidebar-page.ts";
import type { SpecHandlers } from "./spec-handlers.ts";
import type { TeamBoardSync } from "./team-board-sync.ts";
import type { TurnExecution } from "./turn-execution.ts";
import type { TurnReports } from "./turn-reports.ts";
import type { WorkflowHandlers } from "./workflow-handlers.ts";

/** The parts of the app that work together behind the page. Each one is made once, when the editor starts. */
export interface AppParts {
  readonly workspaceState: vscode.Memento | undefined;
  readonly globalState: vscode.Memento | undefined;
  readonly extensionUri: vscode.Uri | undefined;
  /** The projects that Studio has made. */
  readonly projects: AppProjects;
  /** Where the editor keeps files for this project, outside of it. */
  readonly projectStorage: string | null;
  readonly userWorkflowsDir: string | null;
  readonly openOnboarding: () => void;
  readonly auth: T4vnVscodeAuth;
  readonly secrets: VscodeSecretKeyStore;
  readonly proposedProvider: VibecodeProposedContentProvider;
  readonly agents: AgentController;
  readonly traceStore: RunTraceStore;
  readonly undoStore: UndoStore;
  preview: LivePreview | null;
  /** The large page over the editor. It shows the same chats, AIs and settings as the sidebar. */
  studio: { refresh(): void; runFlows(root: string, signal: AbortSignal): Promise<{ passed: number; total: number; ran: boolean } | null> } | null;
  readonly chats: ChatService;
  readonly page: SidebarPage;
  readonly messages: SidebarMessages;
  readonly hooks: HookHandlers;
  readonly feed: LiveFeedActions;
  readonly powers: PowerPicker;
  readonly specs: SpecHandlers;
  readonly workflows: WorkflowHandlers;
  readonly schedules: ScheduleHandlers;
  readonly evals: EvalRunner;
  readonly team: TeamBoardSync;
  readonly asks: FirstQuestions;
  readonly reports: TurnReports;
  readonly turns: TurnExecution;
  readonly meetings: MeetingTurns;
}
