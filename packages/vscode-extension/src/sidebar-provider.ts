import path from "node:path";
import { isDeployProviderId } from "@vibecode/deployers";
import { buildStrixCliCommand, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { AI_EFFORTS, AgentController, CHAT_PERMISSIONS } from "./agents/agent-controller.ts";
import { CLI_INFO } from "./agents/cli-locator.ts";
import { sanitizeCustomRoles } from "./agents/custom-roles.ts";
import { RunTraceStore } from "./agents/run-trace.ts";
import { isAgentId, isCliAgentId } from "./agents/types.ts";
import { UndoStore } from "./agents/undo-store.ts";
import { MAX_ATTACHMENTS, attachUri, createAttachment, searchProject } from "./attachments.ts";
import { T4vnVscodeAuth } from "./auth.ts";
import { ChatService } from "./chat-service.ts";
import { findCommand } from "./command-list.ts";
import {
  getConfiguredDeployProvider,
  runDeployProviderDev,
  runDeployProviderLogin,
  runDeployProviderProd,
  runInVibecodeTerminal,
  setConfiguredDeployProvider,
} from "./deploy-debug.ts";
import { VibecodeProposedContentProvider } from "./diff-apply.ts";
import { installExtensionOrPack } from "./ecosystem-bridge.ts";
import { currentUiLanguage, saveUiLanguage } from "./i18n.ts";
import {
  ONBOARDING_GUIDE_VISIBLE_KEY,
  ONBOARDING_STEP_KEY,
  ONBOARDING_TRACK_KEY,
  clampOnboardingStep,
  saveFdeEnabled,
  savePersona,
  trackOfPersona,
} from "./onboarding.ts";
import { confirmInstall, inspectPackageDependencies } from "./package-install.ts";
import { VscodeSecretKeyStore } from "./secrets.ts";
import type { AppParts } from "./sidebar-handlers/app-parts.ts";
import { EvalRunner } from "./sidebar-handlers/eval-runner-handlers.ts";
import { FirstQuestions } from "./sidebar-handlers/first-questions.ts";
import { HookHandlers } from "./sidebar-handlers/hook-handlers.ts";
import { LiveFeedActions } from "./sidebar-handlers/live-feed-actions.ts";
import { MeetingTurns } from "./sidebar-handlers/meeting-turns.ts";
import { SidebarMessages } from "./sidebar-handlers/message-handlers.ts";
import { PowerPicker } from "./sidebar-handlers/power-picker.ts";
import { ScheduleHandlers } from "./sidebar-handlers/schedule-handlers.ts";
import { SidebarPage } from "./sidebar-handlers/sidebar-page.ts";
import { SpecHandlers } from "./sidebar-handlers/spec-handlers.ts";
import { TeamBoardSync } from "./sidebar-handlers/team-board-sync.ts";
import { TurnExecution } from "./sidebar-handlers/turn-execution.ts";
import { TurnReports } from "./sidebar-handlers/turn-reports.ts";
import { WorkflowHandlers } from "./sidebar-handlers/workflow-handlers.ts";
import { agentRoot } from "./sidebar-handlers/workspace-context.ts";
import type { SidebarTabId } from "./sidebar-webview.ts";
import { saveSiteRegion, saveSiteRules } from "./site-rules.ts";
import { AppProjects } from "./studio/app-projects.ts";
import { isSpecKind, isSpecPart, markTaskWithMeta, specDirOf } from "./specs.ts";
import { buildFixPrompt, describeTerminalFailure } from "./terminal-failure.ts";
import { guideUrl } from "./webview-ui-kit.ts";
import { saveStartIn } from "./studio/start-in.ts";

export class VibecodeSidebarProvider implements vscode.WebviewViewProvider {
  readonly app: AppParts;

  constructor(
    context: vscode.ExtensionContext,
    auth: T4vnVscodeAuth,
    secrets: VscodeSecretKeyStore,
    proposedProvider: VibecodeProposedContentProvider,
    storageDir: string | null,
    workspaceState: vscode.Memento | undefined,
    openOnboarding: () => void,
    traceStore = new RunTraceStore(workspaceState),
  ) {
    const undoStore = new UndoStore(context.storageUri?.fsPath ?? null);
    const agents = new AgentController(
      storageDir,
      (provider) => secrets.getKey(provider),
      () => {
        if (!app.team.isWriting) app.team.panel?.refresh();
        void app.page.refresh();
      },
      context.globalState,
      { secrets: context.secrets, traceStore, workspaceState },
    );
    const projects = new AppProjects(context.globalState);
    const chats = new ChatService({
      workspaceState,
      globalState: context.globalState,
      undoStore,
      answer: (turn) => app.turns.answer(turn),
      writeText: (instructions, prompt, signal) => app.turns.writeText(instructions, prompt, signal),
      closeChatCopy: (chatId) => agents.closeChatCopy(chatId),
      specOf: (root) => app.specs.activeSpecMeta(root),
      autoApplies: () => projects.autoApplies(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath),
      suppressSaves: () => app.hooks.beginSaveSuppression(),
      suppressSavesFor: (ms) => app.hooks.manager.suppressSavesFor(ms),
      previewOrigin: async (root) => (await app.preview?.activeOriginFor(root)) ?? null,
      runFlows: async (root, signal) => (await app.studio?.runFlows(root, signal)) ?? null,
      runEvalSuite: (root, suite, signal) => app.evals.run(root, suite, signal),
    });
    // The parts call each other, so each one gets the whole and looks the others up when it needs them.
    const app = {
      workspaceState,
      globalState: context.globalState,
      extensionUri: context.extensionUri,
      projects,
      userWorkflowsDir: storageDir ? path.join(storageDir, "workflows") : null,
      openOnboarding,
      auth,
      secrets,
      proposedProvider,
      agents,
      traceStore,
      undoStore,
      projectStorage: context.storageUri?.fsPath ?? null,
      preview: null,
      studio: null,
      chats,
    } as unknown as { -readonly [K in keyof AppParts]: AppParts[K] };
    app.page = new SidebarPage(app);
    app.messages = new SidebarMessages(app);
    app.hooks = new HookHandlers(app);
    app.feed = new LiveFeedActions(app);
    app.powers = new PowerPicker(app);
    app.specs = new SpecHandlers(app);
    app.workflows = new WorkflowHandlers(app);
    app.schedules = new ScheduleHandlers(app);
    app.evals = new EvalRunner(app);
    app.team = new TeamBoardSync(app);
    app.asks = new FirstQuestions(app);
    app.reports = new TurnReports(app);
    app.turns = new TurnExecution(app);
    app.meetings = new MeetingTurns(app);
    this.app = app;
    chats.listen((event) => app.feed.onChatEvent(event));
    chats.listen((event) => app.team.onChatEvent(event));
    chats.listen((event) => app.page.onChatEvent(event));
  }

  refresh(): Promise<void> {
    return this.app.page.refresh();
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.app.page.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.onDidReceiveMessage((msg) => {
      this.handleMessage(msg as Record<string, unknown>).catch((err: unknown) => {
        void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      });
    });
    void this.refresh();
  }

  /** Every message that the page sends has its line here. */
  private async handleMessage(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    switch (type) {
      case "switchTab": {
        await this.app.page.openTab((msg.tab as SidebarTabId) || "vibe");
        break;
      }
      case "setRunMode": {
        if (msg.value !== "chat" && msg.value !== "team" && msg.value !== "autopilot") break;
        this.app.chats.runMode = msg.value;
        await this.app.page.refresh();
        break;
      }
      case "setSpecMode": {
        if (msg.value !== "solo" && msg.value !== "meeting") break;
        this.app.chats.specMode = msg.value;
        await this.app.page.refresh();
        break;
      }
      case "openTeamBoard": {
        await this.app.team.open();
        break;
      }
      case "openFdeWorkbench": {
        await vscode.commands.executeCommand("vibecode.openFdeWorkbench");
        break;
      }
      case "setPostApplyCheck": {
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("postApplyCheck", Boolean(msg.value), vscode.ConfigurationTarget.Global);
        await this.app.page.refresh();
        break;
      }
      case "disablePostApplyCheck": {
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("postApplyCheck", false, vscode.ConfigurationTarget.Global);
        for (const m of this.app.chats.current.messages) {
          if (m.postApply?.state === "unconfigured") delete m.postApply;
        }
        await this.app.chats.save();
        await this.app.page.refresh();
        break;
      }
      case "pickPostApplyChecks": {
        const idx = msg.msgIndex !== undefined && Number.isFinite(Number(msg.msgIndex)) ? Number(msg.msgIndex) : undefined;
        await this.app.chats.changes.configureChecks(idx);
        break;
      }
      case "runPostApplyChecks": {
        await this.app.messages.runPostApplyChecks(msg);
        break;
      }
      case "stopPostApplyCheck": {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (root) this.app.chats.changes.stopChecksForRoot(root, tr("Đã dừng kiểm tra."));
        break;
      }
      case "fixPostApplyError": {
        const target = this.app.chats.current.messages[Number(msg.msgIndex)];
        const failure = target?.postApply?.failure;
        if (!failure) break;
        await this.app.turns.runPrompt(buildFixPrompt(failure), "vibe", describeTerminalFailure(failure));
        break;
      }
      case "setSuggestMemory": {
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("suggestMemory", Boolean(msg.value), vscode.ConfigurationTarget.Global);
        await this.app.page.refresh();
        break;
      }
      case "setStartIn": {
        if (this.app.globalState && (msg.value === "studio" || msg.value === "editor")) await saveStartIn(this.app.globalState, msg.value);
        await this.app.page.refresh();
        break;
      }
      case "setShowUsage": {
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("showUsage", Boolean(msg.value), vscode.ConfigurationTarget.Global);
        await this.app.page.refresh();
        break;
      }
      case "saveMemorySuggestion": {
        await this.app.messages.saveMemorySuggestion(msg);
        break;
      }
      case "dismissMemorySuggestion": {
        const target = this.app.chats.current.messages[Number(msg.msgIndex)];
        if (!target?.memorySuggestion) break;
        await this.app.workflows.addDismissedMemory(target.memorySuggestion.notes);
        delete target.memorySuggestion;
        await this.app.chats.save();
        await this.app.page.refresh();
        break;
      }
      case "meetingClose": {
        await this.app.messages.meetingClose(msg);
        break;
      }
      case "meetingWriteSpec":
      case "meetingMoreRound":
      case "meetingRetryChair": {
        await this.app.messages.continueMeeting(msg);
        break;
      }
      case "planApprove":
      case "planRevise":
      case "planCancel": {
        this.app.chats.current.resolvePlan?.(
          type === "planApprove" ? "approve" : type === "planRevise" ? "revise" : "cancel",
        );
        break;
      }
      case "undoChanges": {
        const target = this.app.chats.current.messages[Number(msg.msgIndex)];
        if (target) await this.app.chats.changes.undo(this.app.chats.current, target);
        break;
      }
      case "cliUsage": {
        if (isCliAgentId(msg.cli)) {
          await vscode.env.openExternal(vscode.Uri.parse(CLI_INFO[msg.cli].usageUrl));
        }
        break;
      }
      case "cliInstall":
      case "cliLogin":
      case "cliCheck": {
        if (!isCliAgentId(msg.cli)) break;
        if (type === "cliInstall") await this.app.agents.install(msg.cli);
        else if (type === "cliLogin") await this.app.agents.login(msg.cli);
        else await this.app.agents.refreshStatuses([msg.cli]);
        break;
      }
      case "pickModel": {
        if (this.app.page.activeTab !== "vibe" && this.app.page.activeTab !== "spec") this.app.page.activeTab = "vibe";
        await this.app.page.refresh();
        void this.app.page.view?.webview.postMessage({ type: "openModelMenu" });
        break;
      }
      case "loadModels": {
        if (!this.app.agents.statuses.length) await this.app.agents.refreshStatuses();
        break;
      }
      case "setModel": {
        const [agent, model = "", effort] = String(msg.value ?? "").split("|");
        // Models with levels of their own come without one: the general setting stays.
        if (effort !== undefined) {
          await vscode.workspace.getConfiguration("vibecode").update("agents.effort", AI_EFFORTS.find((e) => e === effort) ?? "", vscode.ConfigurationTarget.Global);
        }
        if (isAgentId(agent)) await this.app.agents.chooseModel(agent, model.slice(0, 80));
        break;
      }
      case "saveAgents": {
        await this.app.messages.saveAgents(msg);
        break;
      }
      case "presetOpusDualAudit": {
        await this.app.team.enqueueTeamWrite(() => this.app.team.applyPresetTeam("opusDualAudit", true));
        break;
      }
      case "presetClaudeAgyTeam": {
        await this.app.team.enqueueTeamWrite(() => this.app.team.applyPresetTeam("claudeAgyTeam", true));
        break;
      }
      case "addPresetRole": {
        await this.app.messages.addPresetRole(msg);
        break;
      }
      case "saveCustomRole": {
        await this.app.messages.saveCustomRole(msg);
        break;
      }
      case "toggleCustomRole": {
        const roleId = typeof msg.roleId === "string" ? msg.roleId : "";
        if (!roleId) break;
        const cfg = vscode.workspace.getConfiguration("vibecode");
        const current = sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles"));
        const updated = current.map((r) => (r.id === roleId ? { ...r, enabled: !r.enabled } : r));
        await cfg.update("agents.customRoles", updated, vscode.ConfigurationTarget.Global);
        await this.app.page.refresh();
        break;
      }
      case "moveCustomRole": {
        await this.app.messages.moveCustomRole(msg);
        break;
      }
      case "removeCustomRole": {
        const roleId = typeof msg.roleId === "string" ? msg.roleId : "";
        if (!roleId) break;
        const cfg = vscode.workspace.getConfiguration("vibecode");
        const current = sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles"));
        const updated = current.filter((r) => r.id !== roleId);
        await cfg.update("agents.customRoles", updated, vscode.ConfigurationTarget.Global);
        await this.app.page.refresh();
        break;
      }
      case "saveSiteRules": {
        await saveSiteRules(msg.value).finally(() => this.app.page.refresh());
        break;
      }
      case "saveSiteRegion": {
        await saveSiteRegion(msg.value).finally(() => this.app.page.refresh());
        break;
      }
      case "checkWebsite":
      case "openMemory":
      case "addSchedule":
      case "giveFeedback": {
        await vscode.commands.executeCommand(`vibecode.${type}`);
        break;
      }
      case "removeSchedule": {
        await this.app.schedules.save(this.app.schedules.list.filter((s) => s.id !== msg.schedule));
        break;
      }
      case "setPersona": {
        if (msg.value !== "dev" && msg.value !== "teach" && msg.value !== "fde") break;
        await savePersona(msg.value);
        await this.app.globalState?.update(ONBOARDING_TRACK_KEY, trackOfPersona(msg.value));
        await saveFdeEnabled(msg.value === "fde");
        await this.app.page.refresh();
        break;
      }
      case "setUiLanguage": {
        if (msg.value !== "auto" && msg.value !== "vi" && msg.value !== "en") break;
        await saveUiLanguage(msg.value);
        await this.app.page.refresh();
        break;
      }
      case "toggleStrixOptIn": {
        this.app.page.strixOptIn = !this.app.page.strixOptIn;
        await this.app.page.refresh();
        break;
      }
      case "strixLocalSast": {
        await this.app.messages.strixLocalSast(msg);
        break;
      }
      case "strixCliScan": {
        runInVibecodeTerminal("Vibecode Strix Security", buildStrixCliCommand());
        break;
      }
      case "openOnboarding": {
        this.app.openOnboarding();
        break;
      }
      case "dismissOnboarding": {
        await this.app.globalState?.update(ONBOARDING_GUIDE_VISIBLE_KEY, false);
        await this.app.page.refresh();
        break;
      }
      case "setOnboardingStep": {
        const nextStep = clampOnboardingStep(Number(msg.step));
        this.app.page.beginOnboardingAtStep(nextStep);
        await this.app.globalState?.update(ONBOARDING_STEP_KEY, nextStep);
        await this.app.globalState?.update(ONBOARDING_GUIDE_VISIBLE_KEY, true);
        await this.app.page.refresh();
        break;
      }
      case "onboardingGoSettings": {
        this.app.page.activeTab = "settings";
        this.app.page.beginOnboardingAtStep(0);
        await this.app.globalState?.update(ONBOARDING_STEP_KEY, 0);
        await this.app.page.refresh();
        this.app.page.refreshAgents();
        break;
      }
      case "onboardingGoDeploy": {
        this.app.page.activeTab = "deploy";
        this.app.page.beginOnboardingAtStep(3);
        await this.app.globalState?.update(ONBOARDING_STEP_KEY, 3);
        await this.app.page.refresh();
        break;
      }
      case "sendPrompt": {
        const rawPrompt = String(msg.prompt || "").trim();
        await this.app.chats.attaching;
        if (rawPrompt || this.app.chats.current.attachments.length) {
          await this.app.page.send(rawPrompt, msg.meetingDecisions);
        }
        break;
      }
      case "clearChat": {
        await this.app.chats.newChat();
        break;
      }
      case "openChat": {
        await this.app.chats.open(msg.value);
        break;
      }
      case "closeChat": {
        await this.app.chats.close(msg.value);
        break;
      }
      case "deleteChat": {
        await this.app.chats.delete(msg.value);
        break;
      }
      case "rewind": {
        await this.app.chats.rewind(Number(msg.msgIndex));
        break;
      }
      case "runPlan": {
        // Doing it needs an answer with files in it, from the AI that knows the plan.
        this.app.chats.runMode = "chat";
        await vscode.workspace.getConfiguration("vibecode").update("chatPermission", "ask", vscode.ConfigurationTarget.Global);
        await this.app.page.send(tr("Làm theo kế hoạch trên."));
        break;
      }
      case "removeQueued":
      case "sendQueued": {
        await this.app.messages.changeQueue(msg);
        break;
      }
      case "pickAttachments": {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: true,
          openLabel: tr("Gửi kèm"),
          title: tr("Chọn ảnh hoặc tệp để gửi kèm"),
        });
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (picked?.length) await this.app.chats.attach(picked.map((uri) => () => attachUri(uri, root)));
        break;
      }
      case "attachUris": {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        const uris = Array.isArray(msg.uris) ? msg.uris.filter((u): u is string => typeof u === "string") : [];
        await this.app.chats.attach(uris.slice(0, MAX_ATTACHMENTS + 1).map((uri) => () => {
          const parsed = vscode.Uri.parse(uri);
          // In a remote window the page knows a file under another name than the code that runs there.
          return attachUri(parsed.scheme === "vscode-remote" && vscode.env.remoteName ? vscode.Uri.file(parsed.path) : parsed, root);
        }));
        break;
      }
      case "attachData": {
        const files = Array.isArray(msg.files) ? (msg.files as { name?: unknown; data?: unknown }[]) : [];
        await this.app.chats.attach(
          files.slice(0, MAX_ATTACHMENTS + 1).map(({ name, data }) => () => {
            // The page does not read files that are too big.
            if (typeof data !== "string") throw new Error(tr`${String(name)} quá lớn để gửi.`);
            return createAttachment(String(name), Buffer.from(data, "base64"));
          }),
        );
        break;
      }
      case "removeAttachment": {
        this.app.chats.current.attachments = this.app.chats.current.attachments.filter((a) => a.id !== msg.value);
        this.app.chats.showAttachments(this.app.chats.current);
        break;
      }
      case "searchFiles": {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        const query = String(msg.query ?? "").slice(0, 200);
        const names = root ? await searchProject(root, query) : [];
        void this.app.page.view?.webview.postMessage({ type: "fileNames", query, names });
        break;
      }
      case "setPermission": {
        if (!CHAT_PERMISSIONS.some((mode) => mode === msg.value)) break;
        await vscode.workspace.getConfiguration("vibecode").update("chatPermission", msg.value, vscode.ConfigurationTarget.Global);
        // Who wants to be asked is asked, also in a project that Studio has made.
        if (msg.value === "ask") await this.app.projects.setAutoApply(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath, false);
        await this.app.page.refresh();
        break;
      }
      case "openAcpSettings": {
        await vscode.commands.executeCommand("workbench.action.openSettings", "vibecode.agents.acp");
        break;
      }
      case "stopGeneration": {
        this.app.chats.stop();
        break;
      }
      case "openFolder": {
        await this.app.messages.openFolder(msg);
        break;
      }
      case "testConnection": {
        await vscode.commands.executeCommand("vibecode.testConnection");
        break;
      }
      case "generateCommitMessage": {
        await vscode.commands.executeCommand("vibecode.generateCommitMessage");
        break;
      }
      case "diffFile": {
        await this.app.messages.diffFile(msg);
        break;
      }
      case "applyFile": {
        await this.app.messages.applyFile(msg);
        break;
      }
      case "applyAll": {
        const mIdx = Number(msg.msgIndex);
        const target = this.app.chats.current.messages[mIdx];
        if (target?.changes?.length) await this.app.chats.changes.applyChanges(this.app.chats.current, target, target.changes);
        else if (target?.files?.length) await this.app.chats.changes.applyFiles(this.app.chats.current, target, target.files);
        break;
      }
      case "autoDebug": {
        await vscode.commands.executeCommand("vibecode.autoConfigureDebug");
        break;
      }
      case "startDebug": {
        await vscode.commands.executeCommand("vibecode.startDebugging");
        break;
      }
      case "fixTerminalError": {
        const failure = this.app.page.terminalFailure;
        if (!failure || failure.id !== msg.value) break;
        this.app.page.showTerminalFailure(null);
        await this.app.turns.runPrompt(buildFixPrompt(failure), "vibe", describeTerminalFailure(failure));
        break;
      }
      case "clarifyContinue":
      case "clarifySkip": {
        this.app.chats.current.clarify?.answer(type === "clarifyContinue" && Array.isArray(msg.picks) ? msg.picks : null);
        break;
      }
      case "createFromTemplate": {
        await vscode.commands.executeCommand("vibecode.createFromTemplate", msg.value);
        break;
      }
      case "checkMachine": {
        await this.app.page.checkMachine();
        break;
      }
      case "installLater": {
        this.app.page.installLater = this.app.page.missingLibraries().join();
        this.app.page.showNotices();
        break;
      }
      case "installLibraries": {
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!folder) break;
        const status = inspectPackageDependencies(folder.fsPath, folder.fsPath);
        if (status.missing.length && (await confirmInstall(status)) === "install") {
          runInVibecodeTerminal("Vibecode Install", status.command, { cwd: folder });
        }
        break;
      }
      case "dismissTerminalError": {
        this.app.page.showTerminalFailure(null);
        break;
      }
      case "livePreview": {
        await vscode.commands.executeCommand("vibecode.livePreview");
        break;
      }
      case "setDeployProvider": {
        if (isDeployProviderId(msg.provider)) {
          await setConfiguredDeployProvider(msg.provider);
          await this.app.page.refresh();
        }
        break;
      }
      case "deployLogin": {
        const provider = isDeployProviderId(msg.provider)
          ? msg.provider
          : getConfiguredDeployProvider();
        await runDeployProviderLogin(provider);
        break;
      }
      case "deployInitConfig": {
        await this.app.messages.deployInitConfig(msg);
        break;
      }
      case "deployDev": {
        const provider = isDeployProviderId(msg.provider)
          ? msg.provider
          : getConfiguredDeployProvider();
        await runDeployProviderDev(provider);
        break;
      }
      case "deployProd": {
        const provider = isDeployProviderId(msg.provider)
          ? msg.provider
          : getConfiguredDeployProvider();
        await runDeployProviderProd(provider);
        break;
      }
      case "cfDev": {
        await vscode.commands.executeCommand("vibecode.cfDev");
        break;
      }
      case "cfDeploy": {
        await vscode.commands.executeCommand("vibecode.cfDeploy");
        break;
      }
      case "scaffoldCf": {
        await vscode.commands.executeCommand("vibecode.scaffoldCfVicode");
        break;
      }
      case "newSpec": {
        await vscode.commands.executeCommand("vibecode.newSpec");
        break;
      }
      case "switchSpec": {
        if (typeof msg.slug === "string" && msg.slug) {
          await this.app.specs.setActiveSpecSlug(msg.slug);
        } else {
          await vscode.commands.executeCommand("vibecode.switchSpec");
        }
        break;
      }
      case "createSpec": {
        await this.app.specs.createNamedSpec({
          kind: isSpecKind(msg.kind) ? msg.kind : undefined,
          title: typeof msg.title === "string" ? msg.title : undefined,
        });
        break;
      }
      case "dismissPower": {
        if (typeof msg.slug === "string") await this.app.powers.dismissPower(msg.slug);
        break;
      }
      case "pinPower": {
        if (typeof msg.slug === "string") await this.app.powers.togglePinPower(msg.slug);
        break;
      }
      case "enableSuggestedPower": {
        if (typeof msg.slug === "string") await this.app.powers.enablePower(msg.slug);
        break;
      }
      case "runHookPrompt": {
        await this.app.hooks.manager.triggerPendingPrompt();
        break;
      }
      case "fixHookFailure": {
        const failure = this.app.hooks.manager.notice?.failure;
        this.app.hooks.manager.dismissNotice();
        if (failure) {
          await this.app.turns.runPrompt(buildFixPrompt(failure), "vibe", describeTerminalFailure(failure), {
            permission: "ask",
            forceCommandLoopOff: true,
          });
        }
        break;
      }
      case "dismissHookNotice": {
        this.app.hooks.manager.dismissNotice();
        break;
      }
      case "openLiveFeed": {
        this.app.feed.open(this.app.chats.current.id);
        break;
      }
      case "compactChat": {
        await this.app.chats.compact();
        break;
      }
      case "specTask": {
        await this.app.specs.startTask(msg.value);
        break;
      }
      case "specToggle": {
        const root = agentRoot();
        const slug = this.app.specs.activeSpecSlug(root);
        const marked = markTaskWithMeta(root, msg.value, slug);
        if ((await this.app.specs.writeSpec(root, marked.change)) && marked.becameDone) {
          void this.app.hooks.manager.handleTaskDone(root);
        }
        await this.app.page.refresh();
        break;
      }
      case "specOpen": {
        const root = agentRoot();
        if (!isSpecPart(msg.value)) break;
        const dir = specDirOf(this.app.specs.activeSpecSlug(root));
        await vscode.window.showTextDocument(vscode.Uri.joinPath(vscode.Uri.file(root), ...dir.split("/"), `${msg.value}.md`));
        break;
      }
      case "specTemplates": {
        await this.app.messages.specTemplates(msg);
        break;
      }
      case "specFromBranch": {
        await this.app.specs.specFromBranch();
        break;
      }
      case "releaseNotes": {
        await this.app.specs.writeReleaseNotes();
        break;
      }
      case "runCommand": {
        const entry = findCommand(msg.value, this.app.workflows.loadWorkflows());
        if (entry?.insert) {
          this.app.chats.draft = entry.insert;
          await this.app.page.refresh();
        } else if (entry?.command) {
          await vscode.commands.executeCommand(entry.command);
        } else if (entry?.message) {
          await this.handleMessage(entry.message);
        }
        break;
      }
      case "showCommands": {
        await this.app.page.showCommands();
        break;
      }
      case "openGuide": {
        await vscode.env.openExternal(vscode.Uri.parse(guideUrl(currentUiLanguage() === "en")));
        break;
      }
      case "installPack": {
        await vscode.commands.executeCommand("vibecode.installExtensionPack");
        break;
      }
      case "installSingleExt": {
        if (msg.extId) {
          await installExtensionOrPack(String(msg.extId));
          await this.app.page.refresh();
        }
        break;
      }
      case "login": {
        await vscode.commands.executeCommand("vibecode.login");
        break;
      }
      case "logout": {
        await vscode.commands.executeCommand("vibecode.logout");
        break;
      }
      case "configureKey": {
        await vscode.commands.executeCommand("vibecode.configureApiKey");
        break;
      }
      case "wipeKeys": {
        await vscode.commands.executeCommand("vibecode.wipeApiKeys");
        break;
      }
      case "saveSettings": {
        await this.app.messages.saveSettings(msg);
        break;
      }
    }
  }
}
