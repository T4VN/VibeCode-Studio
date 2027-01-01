import * as vscode from "vscode";
import { configuredBrowserPath, readAgentSettings } from "../agents/agent-controller.ts";
import { API_AGENT_IDS } from "../agents/types.ts";
import { type ChatEvent, listAttachments } from "../chat-service.ts";
import { collectWorkspaceDiagnostics } from "../diagnostics.ts";
import { inspectInstalledEcosystem, readVscodeGitContext } from "../ecosystem-bridge.ts";
import { currentUiLanguage, readUiLanguageSetting } from "../i18n.ts";
import { type MachineTool, checkMachine } from "../machine-check.ts";
import {
  ONBOARDING_GUIDE_VISIBLE_KEY,
  ONBOARDING_STEP_KEY,
  type OnboardingTrack,
  type OnboardingViewState,
  clampOnboardingStep,
  computeRecommendedOnboardingStep,
  trackOfPersona,
} from "../onboarding.ts";
import { inspectPackageDependencies } from "../package-install.ts";
import { readPostApplyConfig, summarizePostApplyConfig } from "../post-apply-check.ts";
import { isEmptyFolder } from "../project-starters.ts";
import {
  type SidebarTabId,
  buildSidebarHtml,
  formatLiveStreamPreview,
  noFileLabel,
  renderNotices,
} from "../sidebar-webview.ts";
import { readSiteRegion, readSiteRules } from "../site-rules.ts";
import { LEGACY_SPEC_SLUG } from "../specs.ts";
import { type TerminalFailure, describeTerminalFailure } from "../terminal-failure.ts";
import { matchWorkflowCommand } from "../workflows.ts";
import type { AppParts } from "./app-parts.ts";
import {
  getConfig,
  isPostApplyCheckEnabled,
  isShowUsageEnabled,
  isSuggestMemoryEnabled,
  readActiveFilePath,
} from "./workspace-context.ts";
import { readStartIn } from "../studio/start-in.ts";

/** The page beside the editor: which tab is open, what it shows, and when it is drawn again. */
export class SidebarPage {
  readonly #app: AppParts;
  view: vscode.WebviewView | null = null;
  activeTab: SidebarTabId = "vibe";
  strixOptIn = false;
  terminalFailure: TerminalFailure | null = null;
  /** The libraries that the user does not want to install now. */
  installLater = "";
  #machine: readonly MachineTool[] | null = null;
  emptyProject = false;
  /** The page opens the list of commands when it is built the next time. */
  #openCommands = false;
  #onPersonaChanged: (() => void) | null = null;
  #userPickedOnboardingStep: number | null = null;
  #keepStepOnNextRefresh = false;
  #prevAiReady = false;
  #lookedForAgents = false;
  #prevFolderReady = false;
  #prevPromptTried = false;

  constructor(app: AppParts) {
    this.#app = app;
  }

  setOnPersonaChanged(listener: () => void): void {
    this.#onPersonaChanged = listener;
  }

  /** A chat that is opened or sent to must be on screen. */
  showChatTab(): void {
    if (this.activeTab !== "vibe" && this.activeTab !== "spec") this.activeTab = "vibe";
  }

  /** What was written in the message box. */
  async send(rawPrompt: string, meetingDecisions?: unknown): Promise<void> {
    const { chats, feed } = this.#app;
    if (/^\/live-feed(?:\s|$)/i.test(rawPrompt.trim()) && chats.current.attachments.length === 0) {
      feed.open(chats.current.id);
      return;
    }
    this.showChatTab();
    await chats.send(rawPrompt, this.activeTab === "spec", meetingDecisions);
  }

  /** Changes what belongs to the chat on screen, without building the page again. */
  onChatEvent(event: ChatEvent): void | Promise<void> {
    const { chats } = this.#app;
    if (event.type === "changed") return this.refresh();
    if (event.type === "shown") this.showChatTab();
    if (!("chat" in event) || event.chat !== chats.current) return;
    const { chat } = event;
    if (event.type === "progress") this.#post({ type: "agentProgress", lines: chat.progress });
    else if (event.type === "text") this.#post({ type: "streamChunk", text: formatLiveStreamPreview(chat.streamText, currentUiLanguage()) });
    else if (event.type === "attachments") this.#post({ type: "attachments", items: listAttachments(chat.attachments) });
  }

  #post(message: object): void {
    void this.view?.webview.postMessage(message);
  }

  async openTab(tab: SidebarTabId): Promise<void> {
    this.activeTab = tab;
    await this.refresh();
    if (tab !== "settings") return;
    this.refreshAgents();
    if (!this.#machine) await this.checkMachine();
  }

  beginOnboardingAtStep(step = 0): void {
    this.#userPickedOnboardingStep = clampOnboardingStep(step);
    this.#keepStepOnNextRefresh = true;
  }

  async refresh(): Promise<void> {
    this.#onPersonaChanged?.();
    this.#app.studio?.refresh();
    const configuredProviders = await this.#app.secrets.getConfiguredProviders();
    this.#app.team.configuredProviders = configuredProviders;
    if (!this.view) return;
    const cfg = getConfig();
    const session = this.#app.auth.getSession();
    const activeFilePath = readActiveFilePath();
    const gitCtx = readVscodeGitContext();
    const diagnostics = collectWorkspaceDiagnostics(20);
    const ecosystem = inspectInstalledEcosystem();
    const hasWorkspaceFolder = Boolean(vscode.workspace.workspaceFolders?.length);
    const aiReady =
      configuredProviders.length > 0 ||
      this.#app.agents.statuses.some((s) => Boolean(s.path) && s.auth === "signed-in");
    const folderReady = hasWorkspaceFolder;
    this.emptyProject = !hasWorkspaceFolder || isEmptyFolder(vscode.workspace.workspaceFolders![0].uri.fsPath);
    const promptTried = this.#app.chats.all.some((c) => c.messages.some((m) => m.role === "user"));

    if (this.#keepStepOnNextRefresh) {
      this.#keepStepOnNextRefresh = false;
    } else if (
      (!this.#prevAiReady && aiReady) ||
      (!this.#prevFolderReady && folderReady) ||
      (!this.#prevPromptTried && promptTried)
    ) {
      this.#userPickedOnboardingStep = null;
    }
    this.#prevAiReady = aiReady;
    this.#prevFolderReady = folderReady;
    this.#prevPromptTried = promptTried;

    const recommendedStep = computeRecommendedOnboardingStep({
      aiReady,
      folderReady,
      promptTried,
    });
    const activeOnboardingStep =
      this.#userPickedOnboardingStep !== null ? this.#userPickedOnboardingStep : recommendedStep;
    const savedStep = this.#app.globalState?.get<number>(ONBOARDING_STEP_KEY);
    if (savedStep !== activeOnboardingStep) {
      void this.#app.globalState?.update(ONBOARDING_STEP_KEY, activeOnboardingStep);
    }
    const onboardingTrack: OnboardingTrack = trackOfPersona(cfg.persona);
    const onboarding: OnboardingViewState = {
      visible: Boolean(this.#app.globalState?.get<boolean>(ONBOARDING_GUIDE_VISIBLE_KEY)),
      track: onboardingTrack,
      activeStep: activeOnboardingStep,
      aiReady,
      folderReady,
      promptTried,
    };
    // The guide says if an AI is connected. Without a look, someone who is signed in would read "Not connected".
    if (onboarding.visible && !aiReady && !this.#lookedForAgents && !this.#app.agents.statuses.length) {
      this.#lookedForAgents = true;
      void this.#app.agents.refreshStatuses();
    }

    const chat = this.#app.chats.current;
    const draft = this.#app.chats.draft;
    this.#app.chats.draft = null;
    const openCommands = this.#openCommands;
    this.#openCommands = false;
    const rootPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const specMeta = rootPath ? this.#app.specs.activeSpecMeta(rootPath) : null;
    const lastUserText = chat.messages.findLast((m) => m.role === "user")?.text ?? "";
    const matchedWl = matchWorkflowCommand(lastUserText, this.#app.workflows.loadWorkflows());
    const powerMatches = this.#app.powers.computePowers(
      matchedWl ? matchedWl.extraText : lastUserText,
      matchedWl?.workflow.slug ?? null,
    );
    const rawNotice = this.#app.hooks.manager.notice;
    const hookNotice =
      rawNotice && rawNotice.status !== "passed"
        ? {
            id: `${rawNotice.hookId}:${rawNotice.status}`,
            hookId: rawNotice.hookId,
            title: rawNotice.hookName,
            status: rawNotice.status,
            ...(rawNotice.status === "running" && rawNotice.activeCommand
              ? { detail: rawNotice.activeCommand }
              : rawNotice.status === "failed"
                ? {
                    detail: rawNotice.failure
                      ? describeTerminalFailure(rawNotice.failure)
                      : rawNotice.activeCommand,
                  }
                : rawNotice.pendingPrompt?.filePath
                  ? { detail: rawNotice.pendingPrompt.filePath }
                  : {}),
          }
        : null;
    const liveFeedSummary = this.#app.feed.panel?.summaryFor(chat.id, currentUiLanguage()) ?? null;
    this.view.webview.html = buildSidebarHtml({
      chatId: chat.id,
      openCommands,
      draft,
      chats: this.#app.chats.all
        .filter((c) => c === chat || c.messages.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, openedAt: c.openedAt, status: c.status, unread: c.unread, hasProposal: c.hasProposal })),
      terminalFailure: this.terminalFailure,
      missingLibraries: this.missingLibraries().length,
      isEmptyProject: this.emptyProject,
      clarify: chat.clarify?.questions ?? [],
      machine: this.#machine,
      attachments: listAttachments(chat.attachments),
      queue: chat.queue.map((q) => ({ id: q.id, text: q.text, files: q.attachments.length })),
      streamText: formatLiveStreamPreview(chat.streamText, currentUiLanguage()),
      activeTab: this.activeTab,
      persona: cfg.persona,
      provider: cfg.provider,
      model: cfg.model,
      customBaseUrl: cfg.customBaseUrl,
      userLabel: session ? session.email || session.name || session.sub : null,
      configuredProviders,
      activeFilePath,
      gitSummary: gitCtx.summary,
      diagnosticCount: diagnostics.length,
      messages: chat.shownMessages(),
      ecosystem,
      isBusy: chat.isBusy,
      strixOptIn: this.strixOptIn,
      agentSettings: { ...readAgentSettings(), chatPermission: this.#app.chats.permission },
      cliStatuses: this.#app.agents.statuses,
      agentModels: this.#app.agents.models,
      cliUsage: this.#app.agents.dailyUsage,
      runMode: this.#app.chats.runMode,
      specMode: this.#app.chats.specMode,
      postApplyCheck: isPostApplyCheckEnabled(),
      postApplySummary: summarizePostApplyConfig(readPostApplyConfig(this.#app.workspaceState)),
      workflows: this.#app.workflows.loadWorkflows().map(({ slug, title, scope, filePath }) => ({
        slug,
        title,
        scope,
        filePath,
      })),
      activePowers: powerMatches.active.map((p) => ({
        slug: p.workflow.slug,
        title: p.workflow.title,
        scope: p.workflow.scope,
        reason: p.reason,
      })),
      suggestedPowers: powerMatches.suggested.map((w) => ({
        slug: w.slug,
        title: w.title,
      })),
      hookNotice,
      liveFeedSummary,
      suggestMemory: isSuggestMemoryEnabled(),
      showUsage: isShowUsageEnabled(),
      schedules: this.#app.schedules.list,
      progress: chat.progress,
      awaitingPlan: chat.resolvePlan !== null,
      spec: this.activeTab === "spec" ? this.#app.specs.readSpec() : null,
      specs: specMeta?.specs ?? [],
      activeSpecSlug: specMeta?.slug ?? LEGACY_SPEC_SLUG,
      hasWorkspaceFolder,
      siteRules: readSiteRules(),
      siteRegion: readSiteRegion(),
      deployProvider: cfg.deployProvider,
      undoableMessages: chat.messages.flatMap((m, i) => (chat.canUndo(m) ? [i] : [])),
      onboarding,
      uiLanguage: currentUiLanguage(),
      uiLanguageSetting: readUiLanguageSetting(),
      startIn: (this.#app.globalState && readStartIn(this.#app.globalState)) ?? undefined,
    });
  }

  /** Opens the list of everything the app can do. */
  async showCommands(): Promise<void> {
    if (this.activeTab !== "spec") this.activeTab = "vibe";
    this.#openCommands = true;
    await this.refresh();
  }

  refreshAgents(): void {
    void this.#app.agents.refreshStatuses();
    void this.refreshApiModels();
  }

  /** After a key or an address has changed. */
  refreshApiModels(): Promise<void> {
    return this.#app.agents.refreshModels(API_AGENT_IDS);
  }

  /** Changes only the label: rebuilding the page would move the chat and close open menus. */
  showActiveFile(): void {
    void this.view?.webview.postMessage({ type: "activeFile", text: readActiveFilePath() ?? noFileLabel(currentUiLanguage() === "en") });
  }

  showTerminalFailure(failure: TerminalFailure | null): void {
    this.terminalFailure = failure;
    this.showNotices();
  }

  /** Also after package.json or the installed libraries may have changed. */
  showNotices(): void {
    void this.view?.webview.postMessage({
      type: "notices",
      html: renderNotices(this.terminalFailure, this.missingLibraries().length, this.#app.hooks.manager.notice),
    });
  }

  missingLibraries(): readonly string[] {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const missing = root ? inspectPackageDependencies(root, root).missing : [];
    return missing.join() === this.installLater ? [] : missing;
  }

  /** The result of the check holds texts. */
  async languageChanged(): Promise<void> {
    if (this.#machine) await this.checkMachine();
  }

  async checkMachine(show = false): Promise<void> {
    if (show) await this.openTab("settings");
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    // The cf of a project is only looked at when the user trusts the project.
    const project = root && vscode.workspace.isTrusted !== false ? { dir: root, root } : undefined;
    this.#machine = await checkMachine(configuredBrowserPath(), project);
    await this.refresh();
    if (show) void this.view?.webview.postMessage({ type: "openPart", part: "machine" });
  }

  /** Changes only the label, like showActiveFile. */
  showGitSummary(summary: string): void {
    void this.view?.webview.postMessage({ type: "gitSummary", text: summary.split(": ")[0] });
  }
}
