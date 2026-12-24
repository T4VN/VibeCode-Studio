import * as vscode from "vscode";
import {
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  buildIdeSystemPrompt,
  buildSiteFixPrompt,
  buildStrixCliCommand,
  buildStrixSecurityPromptAddon,
  buildWorkspaceSecurityContext,
  formatSiteReport,
  formatStrixSastMarkdownReport,
  isSecurityScanIntent,
  parseVibeFilesFromResponse,
  runLocalStrixSastScan,
  streamAiGeneration,
  testAiProviderConnection,
  type AiProviderId,
  type IdePersona,
  type VirtualFile,
} from "@vibecode/studio-ui";
import {
  AgentController,
  apiAgentOf,
  labelOf,
  readAgentSettings,
  type AgentEngine,
  type AutopilotOptions,
} from "./agents/agent-controller.ts";
import { describeFailure } from "./agents/api-backend.ts";
import { applyChanges, undoChanges, type AppliedChanges } from "./agents/change-apply.ts";
import { addToMemory, createMemory, MEMORY_PATH, readMemoryPrompt } from "./agents/project-memory.ts";
import {
  advanceSchedule,
  nextRunAfter,
  parseTime,
  scheduleState,
  type Schedule,
  type ScheduleRepeat,
} from "./agents/schedule.ts";
import { formatAutopilotOutcome, formatTeamOutcome, formatTeamPlan } from "./agents/team-report.ts";
import { isTeamTemplateId } from "./agents/team-templates.ts";
import { isAgentId, isCliAgentId, type AgentId } from "./agents/types.ts";
import type { FileChange } from "./agents/workspace-copy.ts";
import { registerAccountProvider } from "./account-provider.ts";
import {
  askSiteCategory,
  checkOpenSite,
  readSiteRules,
  readSiteRulesPrompt,
  saveSiteRules,
} from "./site-rules.ts";
import { T4vnVscodeAuth } from "./auth.ts";
import {
  autoConfigureVscodeDebug,
  collectWorkspaceFileInventory,
  runInVibecodeTerminal,
  scaffoldCfVicodeStarter,
} from "./deploy-debug.ts";
import {
  collectWorkspaceDiagnostics,
  VibecodeCodeActionProvider,
} from "./diagnostics.ts";
import {
  applyGeneratedFilesToWorkspace,
  previewFileDiffInVscode,
  VIBECODE_PROPOSED_SCHEME,
  VibecodeProposedContentProvider,
} from "./diff-apply.ts";
import {
  inspectInstalledEcosystem,
  installExtensionOrPack,
  readVscodeGitContext,
  triggerLivePreviewOrFallback,
} from "./ecosystem-bridge.ts";
import { FeedbackForm } from "./feedback.ts";
import { VscodeSecretKeyStore } from "./secrets.ts";
import {
  buildSidebarHtml,
  type RunMode,
  type SidebarChatMessage,
  type SidebarTabId,
} from "./sidebar-webview.ts";

const SCHEDULES_KEY = "vibecode.schedules";
const SCHEDULE_TICK_MS = 30_000;
const NEXT_MODE: Readonly<Record<RunMode, RunMode>> = { chat: "team", team: "autopilot", autopilot: "chat" };

function getConfig() {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  return {
    provider: (cfg.get<AiProviderId>("provider") || "gemini") as AiProviderId,
    model: cfg.get<string>("model") || DEFAULT_AI_MODELS.gemini,
    customBaseUrl: cfg.get<string>("customBaseUrl") || DEFAULT_CUSTOM_AI_URL,
    persona: (cfg.get<IdePersona>("persona") || "dev") as IdePersona,
  };
}

class VibecodeSidebarProvider implements vscode.WebviewViewProvider {
  #view: vscode.WebviewView | null = null;
  #activeTab: SidebarTabId = "vibe";
  #messages: SidebarChatMessage[] = [];
  #isBusy = false;
  #strixOptIn = false;
  #abortController: AbortController | null = null;
  #runMode: RunMode = "chat";
  #progress: string[] = [];
  #resolvePlan: ((answer: "approve" | "revise" | "cancel") => void) | null = null;
  readonly #undoByMessage = new Map<SidebarChatMessage, AppliedChanges["undo"]>();

  readonly #auth: T4vnVscodeAuth;
  readonly #secrets: VscodeSecretKeyStore;
  readonly #proposedProvider: VibecodeProposedContentProvider;
  readonly #agents: AgentController;
  readonly #workspaceState: vscode.Memento | undefined;

  constructor(
    auth: T4vnVscodeAuth,
    secrets: VscodeSecretKeyStore,
    proposedProvider: VibecodeProposedContentProvider,
    storageDir: string | null,
    workspaceState: vscode.Memento | undefined,
  ) {
    this.#workspaceState = workspaceState;
    this.#auth = auth;
    this.#secrets = secrets;
    this.#proposedProvider = proposedProvider;
    this.#agents = new AgentController(
      storageDir,
      (provider) => secrets.getKey(provider),
      () => void this.refresh(),
    );
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.#view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.onDidReceiveMessage((msg) => {
      this.handleMessage(msg as Record<string, unknown>).catch((err: unknown) => {
        void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      });
    });
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (!this.#view) return;
    const cfg = getConfig();
    const session = this.#auth.getSession();
    const activeDoc = vscode.window.activeTextEditor?.document;
    const activeFilePath = activeDoc
      ? vscode.workspace.asRelativePath(activeDoc.uri, false)
      : null;
    const gitCtx = readVscodeGitContext();
    const diagnostics = collectWorkspaceDiagnostics(20);
    const configuredProviders = await this.#secrets.getConfiguredProviders();
    const ecosystem = inspectInstalledEcosystem();

    this.#view.webview.html = buildSidebarHtml({
      activeTab: this.#activeTab,
      persona: cfg.persona,
      provider: cfg.provider,
      model: cfg.model,
      customBaseUrl: cfg.customBaseUrl,
      userLabel: session ? session.email || session.name || session.sub : null,
      configuredProviders,
      activeFilePath,
      gitSummary: gitCtx.summary,
      diagnosticCount: diagnostics.length,
      messages: this.#messages,
      ecosystem,
      isBusy: this.#isBusy,
      strixOptIn: this.#strixOptIn,
      agentSettings: readAgentSettings(),
      cliStatuses: this.#agents.statuses,
      runMode: this.#runMode,
      schedules: this.#schedules,
      progress: this.#progress,
      awaitingPlan: this.#resolvePlan !== null,
      siteRules: readSiteRules(),
      undoableMessages: this.#messages.flatMap((m, i) => (this.#undoByMessage.has(m) ? [i] : [])),
    });
  }

  #showProgress(line: string): void {
    this.#progress = [...this.#progress, line].slice(-6);
    void this.#view?.webview.postMessage({ type: "agentProgress", lines: this.#progress });
  }

  #askPlan(text: string, signal: AbortSignal): Promise<"approve" | "revise" | "cancel"> {
    if (signal.aborted) return Promise.resolve("cancel");
    if (this.#messages.at(-1)?.text !== text) this.#messages.push({ role: "assistant", text });
    return new Promise((resolve) => {
      const settle = (answer: "approve" | "revise" | "cancel") => {
        signal.removeEventListener("abort", onAbort);
        this.#resolvePlan = null;
        void this.refresh();
        resolve(answer);
      };
      const onAbort = () => settle("cancel");
      signal.addEventListener("abort", onAbort, { once: true });
      this.#resolvePlan = settle;
      void this.refresh();
    });
  }

  #agentRoot(): string {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) throw new Error("Open a folder first.");
    if (vscode.workspace.isTrusted === false) {
      throw new Error("Trust this folder before running agents in it.");
    }
    return root;
  }

  async #runTeamPrompt(
    engine: AgentEngine,
    prompt: string,
    extraContext: string,
    signal: AbortSignal,
  ): Promise<void> {
    const root = this.#agentRoot();
    const outcome = await this.#agents.team({
      engine,
      root,
      prompt: extraContext ? `${prompt}\n\n${extraContext}` : prompt,
      signal,
      onProgress: (line) => this.#showProgress(line),
      askPlan: (plan) => this.#askPlan(formatTeamPlan(plan), signal),
    });
    this.#messages.push(
      outcome
        ? { role: "assistant", text: formatTeamOutcome(outcome), changes: outcome.changes }
        : { role: "system", text: "Run cancelled." },
    );
  }

  async #runAutopilotPrompt(
    engine: AgentEngine,
    prompt: string,
    options: AutopilotOptions,
    signal: AbortSignal,
  ): Promise<void> {
    const root = this.#agentRoot();
    const outcome = await this.#agents.autopilot({
      ...options,
      engine,
      root,
      prompt,
      signal,
      onProgress: (line) => this.#showProgress(line),
    });
    if (!outcome) {
      this.#messages.push({ role: "system", text: "Run cancelled." });
      return;
    }
    this.#messages.push({
      role: "assistant",
      text: formatAutopilotOutcome(outcome),
      changes: outcome.result?.changes,
    });
    void vscode.window.showInformationMessage(
      outcome.result?.changes.length
        ? `Autopilot stopped. ${outcome.result.changes.length} changed file(s) are waiting in the chat for you to apply.`
        : "Autopilot stopped without changes. The chat says why.",
    );
  }

  get #schedules(): readonly Schedule[] {
    return this.#workspaceState?.get<Schedule[]>(SCHEDULES_KEY) ?? [];
  }

  async #saveSchedules(schedules: readonly Schedule[]): Promise<void> {
    await this.#workspaceState?.update(SCHEDULES_KEY, schedules);
    await this.refresh();
  }

  async addSchedule(): Promise<void> {
    const root = this.#agentRoot();
    if (!this.#workspaceState) throw new Error("Vibecode cannot store schedules for this folder.");
    const ask = { ignoreFocusOut: true };
    const goal = (
      await vscode.window.showInputBox({ ...ask, title: "Scheduled run: goal", prompt: "What should Autopilot work on?" })
    )?.trim();
    if (!goal) return;
    const repeats: { label: string; repeat: ScheduleRepeat }[] = [
      { label: "Once", repeat: "once" },
      { label: "Every day", repeat: "daily" },
      { label: "Monday to Friday", repeat: "weekdays" },
      { label: "Every week, on the day of the first run", repeat: "weekly" },
    ];
    const picked = await vscode.window.showQuickPick(repeats, { ...ask, title: "Scheduled run: how often?" });
    if (!picked) return;
    const text = await vscode.window.showInputBox({
      ...ask,
      title: "Scheduled run: time",
      prompt: "The next time the clock shows this, for example 21:30. Vibecode must be open with this project.",
      validateInput: (value) => (parseTime(value) ? undefined : "Use 24-hour time, for example 21:30"),
    });
    const time = parseTime(text ?? "");
    if (!time) return;
    const options = await this.#agents.askAutopilotOptions(root);
    if (!options) return;
    const when = { repeat: picked.repeat, ...time };
    const schedule: Schedule = {
      id: crypto.randomUUID(),
      goal,
      ...when,
      budgetMinutes: options.budgetMinutes,
      checks: options.checks,
      approvedScripts: options.approvedScripts,
      nextRun: nextRunAfter(when, Date.now()),
    };
    await this.#saveSchedules([...this.#schedules, schedule]);
    void vscode.window.showInformationMessage(
      `Scheduled for ${new Date(schedule.nextRun).toLocaleString()}. Keep Vibecode open with this project and the computer awake.`,
    );
  }

  /** Starts the run whose time has come. A run waits while another one is working. */
  async runDueSchedule(): Promise<void> {
    const now = Date.now();
    for (const schedule of this.#schedules) {
      const state = scheduleState(schedule, now);
      if (state === "waiting" || (state === "due" && this.#isBusy)) continue;
      const advance = () => this.#saveSchedules(advanceSchedule(this.#schedules, schedule.id, now));
      if (state === "missed") {
        await advance();
        const text = `A scheduled run was skipped, because Vibecode was closed or busy at ${new Date(schedule.nextRun).toLocaleString()}: ${schedule.goal}`;
        this.#messages.push({ role: "system", text });
        void vscode.window.showWarningMessage(text);
        await this.refresh();
        continue;
      }
      void vscode.window.showInformationMessage(`Scheduled run started: ${schedule.goal}`);
      // Nothing may wait between the busy check above and #run, or two runs could start.
      await this.#run(schedule.goal, async (signal) => {
        // Stored before the work, so that a crash cannot start it twice.
        await advance();
        const options: AutopilotOptions = {
          budgetMinutes: schedule.budgetMinutes,
          checks: schedule.checks,
          approvedScripts: schedule.approvedScripts,
          unattended: true,
        };
        await this.#runAutopilotPrompt(readAgentSettings().engine, schedule.goal, options, signal);
      });
      return;
    }
  }

  async openMemory(): Promise<void> {
    const root = this.#agentRoot();
    const change = createMemory(root);
    if (change) await applyChanges(root, [change]);
    await vscode.window.showTextDocument(
      vscode.Uri.joinPath(vscode.Uri.file(root), ...MEMORY_PATH.split("/")),
    );
  }

  /** Shows what the check found. The user decides whether an agent may fix it. */
  async checkWebsite(): Promise<void> {
    if (!vscode.workspace.workspaceFolders?.length) throw new Error("Open a folder first.");
    const category = readSiteRules() ?? (await askSiteCategory());
    if (!category) return;
    const report = await checkOpenSite(category);
    // A running answer replaces the last message when it ends, so the report must not come in between.
    if (this.#refuseWhileBusy()) return;
    this.#activeTab = "vibe";
    this.#messages.push({ role: "assistant", text: formatSiteReport(report) });
    await this.refresh();
    if (report.findings.length === 0) return;
    const answer = await vscode.window.showInformationMessage(
      `The website check found ${report.findings.length} thing(s) to improve.`,
      "Fix with AI",
    );
    if (answer !== "Fix with AI" || this.#refuseWhileBusy()) return;
    this.#activeTab = "vibe";
    const prompt = buildSiteFixPrompt(report);
    const { engine } = readAgentSettings();
    // Plain API chat only sees the open file. As an agent, the same model can read the pages it has to fix.
    const agent = engine === "api" ? apiAgentOf(getConfig().provider) : engine;
    await this.#run(prompt, (signal) =>
      this.#runMode === "chat" ? this.#runAgentPrompt(agent, prompt, "", signal) : this.#answer(prompt, signal),
    );
  }

  async #remember(note: string): Promise<void> {
    const root = this.#agentRoot();
    const change = addToMemory(root, [note]);
    if (!change) {
      this.#messages.push({ role: "system", text: "The project memory already says this." });
      return;
    }
    const { applied } = await applyChanges(root, [change]);
    this.#messages.push({
      role: "system",
      text: applied.length
        ? `Added to ${MEMORY_PATH}. Every agent gets it from now on.`
        : `Not saved. Save ${MEMORY_PATH} if it has unsaved changes, and try again.`,
    });
  }

  /** What was said before the current message, for an agent that was not part of it. */
  #history(): string {
    return this.#messages
      .slice(0, -1)
      .filter((m) => m.role !== "system" && m.text)
      .slice(-6)
      .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text.slice(0, 2_000)}`)
      .join("\n\n");
  }

  /** Runs one message through an agent of the user's choice. */
  async #runAgentPrompt(
    engine: AgentId,
    prompt: string,
    extraContext: string,
    signal: AbortSignal,
    failed: readonly AgentId[] = [],
  ): Promise<void> {
    const root = this.#agentRoot();
    const editor = vscode.window.activeTextEditor;
    const problems = collectWorkspaceDiagnostics(20)
      .map((d) => `- [${d.severity}] ${d.file}:${d.line} - ${d.message}`)
      .join("\n");
    const context = [
      editor ? `Open file: ${vscode.workspace.asRelativePath(editor.document.uri, false)}` : "",
      problems ? `Current problems:\n${problems}` : "",
      extraContext,
    ]
      .filter(Boolean)
      .join("\n\n");
    let lastPostAt = 0;
    const result = await this.#agents.chat({
      engine,
      failed,
      history: this.#history(),
      root,
      persona: getConfig().persona,
      specMode: this.#activeTab === "spec",
      context,
      prompt,
      signal,
      onProgress: (line) => this.#showProgress(line),
      onText: (text) => {
        if (Date.now() - lastPostAt < 60) return;
        lastPostAt = Date.now();
        void this.#view?.webview.postMessage({ type: "streamChunk", text });
      },
    });
    if (!result || result.status === "cancelled") {
      this.#messages.push({ role: "system", text: "Generation stopped." });
      return;
    }
    if (result.status !== "ok") {
      const hint =
        result.errorKind === "not-signed-in" || result.errorKind === "not-installed"
          ? " Open Settings to install it or sign in."
          : result.errorKind === "unsupported-version"
            ? " Update it in Settings."
            : "";
      throw new Error(`${labelOf(result.agent)}: ${result.errorMessage ?? "failed"}${hint}`);
    }
    this.#messages.push({
      role: "assistant",
      text: result.text,
      files: parseVibeFilesFromResponse(result.text),
    });
  }

  async #applyTeamChanges(msg: SidebarChatMessage, selected: readonly FileChange[]): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) throw new Error("Open a folder first.");
    const result = await applyChanges(root, selected);
    if (result.undo.length > 0) {
      this.#undoByMessage.set(msg, [...(this.#undoByMessage.get(msg) ?? []), ...result.undo]);
    }
    if (result.conflicts.length > 0) {
      void vscode.window.showWarningMessage(
        `Not applied, because you changed them in the meantime or they already exist: ${result.conflicts.join(", ")}. Use Raw Diff to merge by hand.`,
      );
    }
    if (result.unsaved.length > 0) {
      void vscode.window.showWarningMessage(
        `Changed in the editor but not saved: ${result.unsaved.join(", ")}. Save them yourself.`,
      );
    }
    if (result.applied.length > 0) {
      void vscode.window.showInformationMessage(`Applied ${result.applied.length} file(s).`);
    }
    await this.refresh();
  }

  #refuseWhileBusy(): boolean {
    if (this.#isBusy) {
      void vscode.window.showWarningMessage("Vibecode is still working. Stop the current run first.");
    }
    return this.#isBusy;
  }

  async runPrompt(prompt: string, tabOverride?: SidebarTabId): Promise<void> {
    if (this.#refuseWhileBusy()) return;
    if (tabOverride) {
      this.#activeTab = tabOverride;
    }
    await this.#run(prompt, (signal) => this.#answer(prompt, signal));
  }

  /** Shows the message, does the work, and always leaves the sidebar ready for the next one. */
  async #run(prompt: string, work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.#messages.push({ role: "user", text: prompt });
    this.#isBusy = true;
    // Made here, so that Stop also works while a run is still asking for its options.
    const { signal } = (this.#abortController = new AbortController());
    this.#progress = [];
    await this.refresh();
    try {
      await work(signal);
    } catch (err) {
      const text = signal.aborted
        ? "Generation stopped."
        : err instanceof Error
          ? err.message
          : String(err);
      this.#messages.push({ role: "system", text });
    } finally {
      this.#abortController = null;
      this.#progress = [];
      this.#isBusy = false;
      await this.refresh();
    }
  }

  async #answer(prompt: string, signal: AbortSignal): Promise<void> {
    const note = /^\/remember\s+([\s\S]+)/i.exec(prompt)?.[1];
    if (note) return this.#remember(note);
    const cfg = getConfig();
    const runStrixForTurn = this.#strixOptIn || isSecurityScanIntent(prompt);
    const { engine } = readAgentSettings();
    const apiKey = (await this.#secrets.getKey(cfg.provider)) ?? "";
    const folderName = vscode.workspace.workspaceFolders?.[0]?.name || "workspace";

    // Helper to read workspace source files when running a standalone Strix security scan
    const loadWorkspaceSourceFiles = async (): Promise<VirtualFile[]> => {
      const uris = await vscode.workspace.findFiles(
        "**/*.{ts,tsx,js,mjs,cjs,html,htm,py,go,rs,cs,php,sql,json}",
        "**/node_modules/**",
        35,
      );
      const loaded: VirtualFile[] = [];
      const decoder = new TextDecoder();
      for (const u of uris) {
        try {
          const bytes = await vscode.workspace.fs.readFile(u);
          loaded.push({
            path: vscode.workspace.asRelativePath(u, false),
            content: decoder.decode(bytes),
          });
        } catch {
          // Ignore unreadable file
        }
      }
      return loaded;
    };

    const mode = this.#activeTab === "vibe" ? this.#runMode : "chat";
    const securityContext = async (): Promise<string> =>
      runStrixForTurn
        ? buildStrixSecurityPromptAddon(runLocalStrixSastScan(await loadWorkspaceSourceFiles()))
        : "";
    if (mode === "autopilot") {
      const options = await this.#agents.askAutopilotOptions(this.#agentRoot());
      if (!options || signal.aborted) {
        this.#messages.push({ role: "system", text: "Run cancelled." });
        return;
      }
      return this.#runAutopilotPrompt(engine, prompt, options, signal);
    }
    if (mode === "team") return this.#runTeamPrompt(engine, prompt, await securityContext(), signal);
    if (engine !== "api") return this.#runAgentPrompt(engine, prompt, await securityContext(), signal);

    const apiAgent = apiAgentOf(cfg.provider);

    if (!apiKey && cfg.provider !== "custom") {
      if (runStrixForTurn) {
        const scanned = await loadWorkspaceSourceFiles();
        const report = runLocalStrixSastScan(scanned);
        this.#messages.push({
          role: "assistant",
          text: `${formatStrixSastMarkdownReport(report, scanned.length, folderName)}\n\n> *Tip:* Configure a BYOK API key in **Settings** for deep AI White-Box remediation, or click **Run Strix CLI** in the **Deploy** tab to run dynamic Docker pentesting.`,
        });
        return;
      }
      const next = await this.#agents.nextFallback(new Set([apiAgent]));
      if (next) return this.#runAgentPrompt(next, prompt, "", signal, [apiAgent]);
      throw new Error(
        `No API key configured for "${cfg.provider}". Run "Vibecode: Configure AI API Key (BYOK)" first.`,
      );
    }

    const activeEditor = vscode.window.activeTextEditor;
    const activeFile: VirtualFile | undefined = activeEditor
      ? {
          path: vscode.workspace.asRelativePath(activeEditor.document.uri, false),
          content: activeEditor.document.getText().slice(0, 12_000),
        }
      : undefined;

    const inventory = await collectWorkspaceFileInventory(60);
    const gitCtx = readVscodeGitContext();
    const diagnostics = collectWorkspaceDiagnostics(20);

    const baseSystemPrompt = buildIdeSystemPrompt({
      mode: this.#activeTab === "spec" ? "spec" : "vibe",
      persona: cfg.persona,
      workspaceName: folderName,
      fileList: inventory.map((f) => f.path),
      activeFile,
      diagnostics,
      gitSummary: gitCtx.summary,
    });
    const scannedForStrix = runStrixForTurn ? await loadWorkspaceSourceFiles() : [];
    const localSast = runStrixForTurn ? runLocalStrixSastScan(scannedForStrix) : null;
    const secSnapshot =
      runStrixForTurn && scannedForStrix.length > 0
        ? `\n\nWORKSPACE SOURCE SNAPSHOT FOR SECURITY AUDIT:\n${buildWorkspaceSecurityContext(scannedForStrix, localSast)}`
        : "";
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const systemPrompt = [
      baseSystemPrompt,
      readSiteRulesPrompt(),
      root ? readMemoryPrompt(root) : "",
      runStrixForTurn ? `${buildStrixSecurityPromptAddon(localSast)}${secSnapshot}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const assistantMsg: SidebarChatMessage = {
      role: "assistant",
      text: "",
    };
    this.#messages.push(assistantMsg);

    let accumulated = "";
    let cutOff = false;
    let lastPostAt = 0;
    const request = streamAiGeneration({
      provider: cfg.provider,
      model: cfg.model,
      apiKey: apiKey || "ollama",
      customEndpoint: cfg.customBaseUrl,
      systemPrompt,
      userPrompt: prompt,
      signal,
      onFinish: (reason) => {
        cutOff = reason === "length";
      },
      onToken: (chunk) => {
        accumulated += chunk;
        const now = Date.now();
        if (now - lastPostAt >= 60) {
          lastPostAt = now;
          void this.#view?.webview.postMessage({
            type: "streamChunk",
            text: accumulated,
          });
        }
      },
    });

    let fullText: string;
    try {
      fullText = await request;
    } catch (err) {
      const reason = describeFailure(err, labelOf(apiAgent), cfg.provider, cfg.customBaseUrl);
      const next =
        signal.aborted || reason.kind === "other"
          ? null
          : await this.#agents.nextFallback(new Set([apiAgent]));
      if (!next) throw err;
      this.#messages.pop();
      await this.refresh();
      this.#showProgress(`${labelOf(apiAgent)} cannot go on. ${labelOf(next)} takes over`);
      return this.#runAgentPrompt(next, prompt, await securityContext(), signal, [apiAgent]);
    }

    const parsedFiles = parseVibeFilesFromResponse(fullText);
    this.#messages[this.#messages.length - 1] = {
      role: "assistant",
      text: fullText,
      files: parsedFiles,
    };
    if (cutOff) {
      this.#messages.push({
        role: "system",
        text: "The answer was cut off at the model's output limit. A file that was not finished is not offered for applying.",
      });
    }
  }

  stopGeneration(): void {
    this.#abortController?.abort();
  }

  async clearChat(): Promise<void> {
    this.#abortController?.abort();
    this.#agents.resetChat();
    this.#undoByMessage.clear();
    this.#messages = [];
    await this.refresh();
  }

  private async handleMessage(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    switch (type) {
      case "switchTab": {
        this.#activeTab = (msg.tab as SidebarTabId) || "vibe";
        await this.refresh();
        if (this.#activeTab === "settings") void this.#agents.refreshStatuses();
        break;
      }
      case "switchRunMode": {
        this.#runMode = NEXT_MODE[this.#runMode];
        await this.refresh();
        break;
      }
      case "planApprove":
      case "planRevise":
      case "planCancel": {
        this.#resolvePlan?.(
          type === "planApprove" ? "approve" : type === "planRevise" ? "revise" : "cancel",
        );
        break;
      }
      case "undoChanges": {
        const target = this.#messages[Number(msg.msgIndex)];
        const entries = target && this.#undoByMessage.get(target);
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        const left = entries && root ? await undoChanges(root, entries) : null;
        if (!entries || !left) break;
        if (left.length > 0) {
          this.#undoByMessage.set(target, left);
          void vscode.window.showWarningMessage(
            `Not restored, because these paths now lead out of the project: ${left.map((e) => e.path).join(", ")}. You can try again later.`,
          );
        } else {
          this.#undoByMessage.delete(target);
        }
        if (left.length < entries.length) {
          void vscode.window.showInformationMessage(`Restored ${entries.length - left.length} file(s).`);
        }
        await this.refresh();
        break;
      }
      case "cliInstall":
      case "cliLogin":
      case "cliCheck": {
        if (!isCliAgentId(msg.cli)) break;
        if (type === "cliInstall") await this.#agents.install(msg.cli);
        else if (type === "cliLogin") await this.#agents.login(msg.cli);
        else await this.#agents.refreshStatuses([msg.cli]);
        break;
      }
      case "saveAgents": {
        const cfg = vscode.workspace.getConfiguration("vibecode");
        const role = (value: unknown) => (isAgentId(value) ? value : "");
        for (const [key, value] of [
          ["engine", isCliAgentId(msg.engine) ? msg.engine : "api"],
          ["agents.planner", role(msg.planner)],
          ["agents.coder", role(msg.coder)],
          ["agents.reviewer", role(msg.reviewer)],
          ["agents.parallelCoders", msg.parallel !== false],
          ["agents.template", isTeamTemplateId(msg.template) ? msg.template : "standard"],
          ["agents.fallback", Array.isArray(msg.fallback) ? [...new Set(msg.fallback.filter(isAgentId))] : []],
        ] as const) {
          await cfg.update(key, value, vscode.ConfigurationTarget.Global);
        }
        void vscode.window.showInformationMessage("Agent settings saved.");
        await this.refresh();
        break;
      }
      case "saveSiteRules": {
        await saveSiteRules(msg.value).finally(() => this.refresh());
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
        await this.#saveSchedules(this.#schedules.filter((s) => s.id !== msg.schedule));
        break;
      }
      case "togglePersona": {
        await vscode.commands.executeCommand("vibecode.toggleTeachMode");
        break;
      }
      case "toggleStrixOptIn": {
        this.#strixOptIn = !this.#strixOptIn;
        await this.refresh();
        break;
      }
      case "strixLocalSast": {
        const uris = await vscode.workspace.findFiles(
          "**/*.{ts,tsx,js,mjs,html,htm}",
          "**/node_modules/**",
          30,
        );
        const scannedFiles: VirtualFile[] = [];
        const decoder = new TextDecoder();
        for (const u of uris) {
          try {
            const bytes = await vscode.workspace.fs.readFile(u);
            scannedFiles.push({
              path: vscode.workspace.asRelativePath(u, false),
              content: decoder.decode(bytes),
            });
          } catch {
            // Skip unreadable binary/locked file
          }
        }
        const report = runLocalStrixSastScan(scannedFiles);
        const summary =
          report.findings.length === 0
            ? `Strix Local SAST (0 Tokens): ${report.score}/100 - No static vulnerabilities found across ${scannedFiles.length} file(s).`
            : `Strix Local SAST (0 Tokens): ${report.score}/100 (${report.findings.length} finding(s)):\n` +
              report.findings
                .slice(0, 15)
                .map((f) => `- [${f.severity.toUpperCase()} ${f.cwe}] ${f.file}:${f.line} - ${f.message}`)
                .join("\n");
        this.#activeTab = "vibe";
        this.#messages.push({ role: "system", text: summary });
        await this.refresh();
        break;
      }
      case "strixCliScan": {
        runInVibecodeTerminal("Vibecode Strix Security", buildStrixCliCommand());
        break;
      }
      case "sendPrompt": {
        const prompt = String(msg.prompt || "").trim();
        if (prompt) {
          await this.runPrompt(prompt);
        }
        break;
      }
      case "clearChat": {
        await this.clearChat();
        break;
      }
      case "stopGeneration": {
        this.stopGeneration();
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
        const mIdx = Number(msg.msgIndex);
        const fIdx = Number(msg.fileIndex);
        const change = this.#messages[mIdx]?.changes?.[fIdx];
        const file = change
          ? { path: change.path, content: change.content ?? "" }
          : this.#messages[mIdx]?.files?.[fIdx];
        if (file) {
          await previewFileDiffInVscode(this.#proposedProvider, file.path, file.content);
        }
        break;
      }
      case "applyFile": {
        const mIdx = Number(msg.msgIndex);
        const fIdx = Number(msg.fileIndex);
        const target = this.#messages[mIdx];
        const change = target?.changes?.[fIdx];
        if (change) {
          await this.#applyTeamChanges(target, [change]);
          break;
        }
        const file = target?.files?.[fIdx];
        if (file) {
          await applyGeneratedFilesToWorkspace([file]);
          void vscode.window.showInformationMessage(`Applied ${file.path} (Ctrl+Z to undo).`);
        }
        break;
      }
      case "applyAll": {
        const mIdx = Number(msg.msgIndex);
        const target = this.#messages[mIdx];
        if (target?.changes?.length) {
          await this.#applyTeamChanges(target, target.changes);
          break;
        }
        const files = target?.files;
        if (files && files.length > 0) {
          const count = await applyGeneratedFilesToWorkspace(files);
          void vscode.window.showInformationMessage(
            `Applied ${count} file(s) to workspace (Ctrl+Z to undo).`,
          );
        }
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
      case "livePreview": {
        await vscode.commands.executeCommand("vibecode.livePreview");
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
      case "newKiroSpec": {
        await vscode.commands.executeCommand("vibecode.newKiroSpec");
        break;
      }
      case "installPack": {
        await vscode.commands.executeCommand("vibecode.installExtensionPack");
        break;
      }
      case "installSingleExt": {
        if (msg.extId) {
          await installExtensionOrPack(String(msg.extId));
          await this.refresh();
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
        const cfg = vscode.workspace.getConfiguration("vibecode");
        if (msg.provider) {
          await cfg.update("provider", String(msg.provider), vscode.ConfigurationTarget.Global);
        }
        if (msg.model) {
          await cfg.update("model", String(msg.model), vscode.ConfigurationTarget.Global);
        }
        if (msg.customBaseUrl) {
          await cfg.update(
            "customBaseUrl",
            String(msg.customBaseUrl),
            vscode.ConfigurationTarget.Global,
          );
        }
        void vscode.window.showInformationMessage("Vibecode AI settings saved.");
        await this.refresh();
        break;
      }
    }
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const auth = new T4vnVscodeAuth();
  const secrets = new VscodeSecretKeyStore(context.secrets);
  const proposedProvider = new VibecodeProposedContentProvider();
  const sidebarProvider = new VibecodeSidebarProvider(
    auth,
    secrets,
    proposedProvider,
    context.globalStorageUri?.fsPath ?? null,
    context.workspaceState,
  );

  const personaBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    91,
  );
  personaBar.command = "vibecode.toggleTeachMode";
  const updatePersonaBar = () => {
    const { persona } = getConfig();
    personaBar.text = persona === "teach" ? "$(mortar-board) Vibecode: Teach" : "$(zap) Vibecode: Dev";
    personaBar.tooltip = "Click to toggle Dev / Teach AI persona";
  };
  updatePersonaBar();
  personaBar.show();

  context.subscriptions.push(
    auth,
    proposedProvider,
    personaBar,
    vscode.window.registerUriHandler(auth),
    registerAccountProvider(auth),
    vscode.workspace.registerTextDocumentContentProvider(
      VIBECODE_PROPOSED_SCHEME,
      proposedProvider,
    ),
    vscode.languages.registerCodeActionsProvider(
      { scheme: "file" },
      new VibecodeCodeActionProvider(),
      { providedCodeActionKinds: VibecodeCodeActionProvider.providedCodeActionKinds },
    ),
    vscode.window.registerWebviewViewProvider("vibecode.sidebarView", sidebarProvider),
    auth.onDidChangeSession(() => {
      void sidebarProvider.refresh();
    }),
    vscode.extensions.onDidChange(() => {
      void sidebarProvider.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("vibecode")) {
        updatePersonaBar();
        void sidebarProvider.refresh();
      }
    }),
  );

  const reg = (cmd: string, handler: (...args: unknown[]) => unknown) => {
    context.subscriptions.push(vscode.commands.registerCommand(cmd, handler));
  };

  reg("vibecode.login", async () => {
    try {
      const session = await auth.login();
      void vscode.window.showInformationMessage(
        `Signed in to T4VN as ${session.email || session.name || session.sub}.`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  const showError = (err: unknown) =>
    void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
  reg("vibecode.openMemory", () => sidebarProvider.openMemory().catch(showError));
  reg("vibecode.checkWebsite", () => sidebarProvider.checkWebsite().catch(showError));
  reg("vibecode.addSchedule", () => sidebarProvider.addSchedule().catch(showError));
  const feedback = new FeedbackForm(auth, String(context.extension?.packageJSON?.version ?? ""));
  context.subscriptions.push(feedback);
  reg("vibecode.giveFeedback", () => feedback.open());
  const scheduleTimer = setInterval(() => void sidebarProvider.runDueSchedule().catch(showError), SCHEDULE_TICK_MS);
  scheduleTimer.unref();
  context.subscriptions.push({ dispose: () => clearInterval(scheduleTimer) });

  reg("vibecode.logout", () => {
    auth.logout();
    void vscode.window.showInformationMessage("Signed out of T4VN Account.");
  });

  reg("vibecode.configureApiKey", async () => {
    const provider = await vscode.window.showQuickPick(
      ["gemini", "openai", "claude", "custom"],
      { placeHolder: "Select AI provider to store key in OS Keychain" },
    );
    if (!provider) return;
    const key = await vscode.window.showInputBox({
      prompt: `Enter API key for ${provider} (stored in VS Code SecretStorage / OS Keychain)`,
      password: true,
      ignoreFocusOut: true,
    });
    if (key === undefined) return;
    await secrets.setKey(provider as AiProviderId, key);
    void vscode.window.showInformationMessage(`Saved ${provider} API key in OS Keychain.`);
    await sidebarProvider.refresh();
  });

  reg("vibecode.wipeApiKeys", async () => {
    await secrets.wipeAllKeys();
    void vscode.window.showInformationMessage("All Vibecode BYOK API keys wiped from OS Keychain.");
    await sidebarProvider.refresh();
  });

  reg("vibecode.toggleTeachMode", async () => {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const current = cfg.get<IdePersona>("persona") || "dev";
    const next: IdePersona = current === "dev" ? "teach" : "dev";
    await cfg.update("persona", next, vscode.ConfigurationTarget.Global);
    updatePersonaBar();
    await sidebarProvider.refresh();
    void vscode.window.showInformationMessage(
      `Vibecode persona switched to ${next === "teach" ? "Teach Mode (pedagogical)" : "Dev Mode (concise diffs)"}.`,
    );
  });

  reg("vibecode.explainSelection", async () => {
    const editor = vscode.window.activeTextEditor;
    const selection = editor?.document.getText(editor.selection).trim();
    if (!selection) {
      void vscode.window.showWarningMessage("Select some code first to explain.");
      return;
    }
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await sidebarProvider.runPrompt(
      `Explain this selected code clearly:\n\`\`\`\n${selection}\n\`\`\``,
      "vibe",
    );
  });

  reg("vibecode.fixDiagnostics", async () => {
    const diags = collectWorkspaceDiagnostics(15);
    const summary = diags
      .map((d) => `- [${d.severity}] ${d.file}:${d.line} - ${d.message}`)
      .join("\n");
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await sidebarProvider.runPrompt(
      summary
        ? `Fix these workspace diagnostics:\n${summary}`
        : "Review the active file for any bugs or improvements.",
      "vibe",
    );
  });

  reg("vibecode.generateTests", async () => {
    const editor = vscode.window.activeTextEditor;
    const relPath = editor
      ? vscode.workspace.asRelativePath(editor.document.uri, false)
      : "active file";
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await sidebarProvider.runPrompt(
      `Generate comprehensive unit tests for ${relPath}.`,
      "vibe",
    );
  });

  reg("vibecode.autoConfigureDebug", async () => {
    try {
      const result = await autoConfigureVscodeDebug(false);
      void vscode.window.showInformationMessage(
        `Configured .vscode/launch.json & tasks.json for ${result.detectedStack}. Press F5 to debug!`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.startDebugging", async () => {
    try {
      await autoConfigureVscodeDebug(true);
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.livePreview", async () => {
    const result = await triggerLivePreviewOrFallback(runInVibecodeTerminal);
    void vscode.window.showInformationMessage(result.message);
  });

  reg("vibecode.cfDev", () => {
    runInVibecodeTerminal("Vibecode cf dev", "cf dev");
  });

  reg("vibecode.cfDeploy", () => {
    runInVibecodeTerminal("Vibecode cf deploy", "cf deploy");
  });

  reg("vibecode.runStrixCli", () => {
    runInVibecodeTerminal("Vibecode Strix Security", buildStrixCliCommand());
  });

  reg("vibecode.scaffoldCfVicode", async () => {
    try {
      const count = await scaffoldCfVicodeStarter();
      void vscode.window.showInformationMessage(
        `Scaffolded ${count} CF-ViCode starter file(s) into workspace.`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.newKiroSpec", async () => {
    try {
      await applyGeneratedFilesToWorkspace([
        {
          path: ".vibecode/specs/requirements.md",
          content: "# Requirements\n\n- Define user stories and acceptance criteria.\n",
        },
        {
          path: ".vibecode/specs/design.md",
          content: "# Design\n\n- Architecture, data flow, and security boundaries.\n",
        },
        {
          path: ".vibecode/specs/tasks.md",
          content: "# Tasks\n\n- [ ] Implement core module\n- [ ] Add unit tests\n",
        },
      ]);
      void vscode.window.showInformationMessage("Created .vibecode/specs/{requirements,design,tasks}.md");
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.installExtensionPack", async () => {
    const pack = await vscode.window.showQuickPick(
      [
        { label: "All Curated Packs", value: "all" },
        { label: "Debug & Git Pack (GitLens, Error Lens, ESLint, Prettier)", value: "debug-git" },
        { label: "Deploy & Cloud Pack (Live Server, REST Client, YAML)", value: "deploy-cloud" },
        { label: "Teach & Languages Pack (Python, Rust, C/C++, C#)", value: "teach-lang" },
      ],
      { placeHolder: "Choose VS Code extension pack to install" },
    );
    if (!pack) return;
    const installed = await installExtensionOrPack(pack.value);
    void vscode.window.showInformationMessage(
      installed.length > 0
        ? `Triggered installation for ${installed.length} extension(s).`
        : "All extensions in this pack are already installed!",
    );
  });

  reg("vibecode.testConnection", async () => {
    const cfg = getConfig();
    const apiKey = (await secrets.getKey(cfg.provider)) ?? "";
    const res = await testAiProviderConnection({
      provider: cfg.provider,
      apiKey: apiKey || undefined,
      model: cfg.model,
      customBaseUrl: cfg.customBaseUrl,
    });
    if (res.ok) {
      void vscode.window.showInformationMessage(res.message);
    } else {
      void vscode.window.showErrorMessage(res.message);
    }
  });

  reg("vibecode.generateCommitMessage", async () => {
    const gitExt = vscode.extensions.getExtension("vscode.git");
    const api = gitExt?.exports?.getAPI?.(1) as
      | {
          repositories?: Array<{
            inputBox?: { value: string };
            state?: {
              workingTreeChanges?: Array<{ uri?: vscode.Uri }>;
              indexChanges?: Array<{ uri?: vscode.Uri }>;
            };
          }>;
        }
      | undefined;
    const repo = api?.repositories?.[0];
    if (!repo) {
      void vscode.window.showInformationMessage("No active Git repository found.");
      return;
    }

    const changedPaths = Array.from(
      new Set(
        [...(repo.state?.workingTreeChanges ?? []), ...(repo.state?.indexChanges ?? [])]
          .map((c) => (c.uri ? vscode.workspace.asRelativePath(c.uri, false) : ""))
          .filter(Boolean),
      ),
    );
    if (changedPaths.length === 0) {
      void vscode.window.showInformationMessage("Working tree is clean - no changes to commit.");
      return;
    }

    const cfg = getConfig();
    const apiKey = (await secrets.getKey(cfg.provider)) ?? "";
    let commitMsg = `chore: update ${changedPaths.slice(0, 3).join(", ")}${changedPaths.length > 3 ? ` (+${changedPaths.length - 3} more)` : ""}`;

    if (apiKey || cfg.provider === "custom") {
      try {
        const aiText = await streamAiGeneration({
          provider: cfg.provider,
          model: cfg.model,
          apiKey: apiKey || "ollama",
          customEndpoint: cfg.customBaseUrl,
          systemPrompt:
            "Generate one concise single-line Conventional Commit message (feat:, fix:, refactor:, docs:, or chore:) with no markdown or quotes.",
          userPrompt: `Changed files:\n${changedPaths.slice(0, 20).join("\n")}`,
        });
        const firstLine = aiText
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/^["'`]+|["'`]+$/g, ""))
          .find(Boolean);
        if (firstLine) {
          commitMsg = firstLine;
        }
      } catch {
        // Fallback to deterministic file summary when AI call fails
      }
    }

    if (repo.inputBox) {
      repo.inputBox.value = commitMsg;
    }
    void vscode.window.showInformationMessage(`Commit message ready: ${commitMsg}`);
  });

  // Focus Vibecode AI sidebar on first launch just like Kiro IDE
  void (async () => {
    try {
      if (!context.globalState?.get<boolean>("vibecode.firstLaunchFocused")) {
        await context.globalState?.update("vibecode.firstLaunchFocused", true);
        await vscode.commands.executeCommand("vibecode.sidebarView.focus");
      }
    } catch {
      // Safe no-op in mock/headless environments
    }
  })();
}

export function deactivate(): void {
  // Subscriptions are disposed automatically by VS Code.
}

export { sanitizeRelativeWorkspacePath } from "./diff-apply.ts";
