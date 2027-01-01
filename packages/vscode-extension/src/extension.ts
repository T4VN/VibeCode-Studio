import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import {
  type AiProviderId,
  type IdePersona,
  buildStrixCliCommand,
  testAiProviderConnection,
  tr,
  uiLanguage,
} from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { registerAccountProvider } from "./account-provider.ts";
import { RunTraceStore } from "./agents/run-trace.ts";
import { isSecretFile } from "./agents/workspace-copy.ts";
import { T4vnVscodeAuth } from "./auth.ts";
import { VibecodeCronViewProvider } from "./automation/cron-view.ts";
import { VibecodeN8nViewProvider } from "./automation/n8n-view.ts";
import {
  autoConfigureVscodeDebug,
  runCf,
  runDeployProviderProd,
  runInVibecodeTerminal,
  scaffoldCfVicodeStarter,
} from "./deploy-debug.ts";
import { VibecodeCodeActionProvider, collectWorkspaceDiagnostics } from "./diagnostics.ts";
import {
  VIBECODE_PROPOSED_SCHEME,
  VibecodeProposedContentProvider,
  createProjectFiles,
  describeCreatedFiles,
  sanitizeRelativeWorkspacePath,
} from "./diff-apply.ts";
import { installExtensionOrPack, readVscodeGitContext } from "./ecosystem-bridge.ts";
import { EvalHistoryStore, discoverEvalSuites } from "./evals/eval-runner.ts";
import { FdeWorkbenchPanel, generateHandoverRunbook } from "./fde/fde-workbench.ts";
import { FeedbackForm } from "./feedback.ts";
import { currentUiLanguage, readUiLanguageSetting, saveUiLanguage } from "./i18n.ts";
import { LiveFeedPanel, VIBECODE_COPY_PREVIEW_SCHEME, VibecodeCopyPreviewProvider } from "./live-feed.ts";
import { LivePreview } from "./live-preview.ts";
import { setNotifyIconPath } from "./notify.ts";
import {
  ONBOARDING_COMPLETED_KEY,
  ONBOARDING_TRACK_KEY,
  OnboardingPanel,
  type OnboardingTrack,
  saveFdeEnabled,
  savePersona,
  trackOfPersona,
} from "./onboarding.ts";
import { ProjectStarters } from "./project-starters.ts";
import { VscodeSecretKeyStore } from "./secrets.ts";
import { SCHEDULE_TICK_MS, getConfig } from "./sidebar-handlers/workspace-context.ts";
import { VibecodeSidebarProvider } from "./sidebar-provider.ts";
import { ACTIVE_SPEC_STORAGE_KEY, LEGACY_SPEC_SLUG, listSpecs, newSpecFiles } from "./specs.ts";
import { createStudio } from "./studio/index.ts";
import { TeamBoardPanel } from "./team-board.ts";
import { TerminalErrorTracker } from "./terminal-errors.ts";
import { setHostApp } from "./webview-ui-kit.ts";
export { CHAT_HISTORY_KEY, serializeChatHistoryForStorage } from "./chat-session.ts";
export { resolveUiLanguage } from "./i18n.ts";
export { sanitizeRelativeWorkspacePath } from "./diff-apply.ts";
export {
  sameWorkspaceFileIgnoreCase,
} from "./sidebar-handlers/workspace-context.ts";

/** Calls back once after files come or go, and also after they are edited when `edits` is set. */
function watchFiles(glob: string, changed: () => void, edits: boolean): vscode.Disposable[] {
  const watcher = vscode.workspace.createFileSystemWatcher(glob, false, !edits, false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (uri: vscode.Uri) => {
    if (/\/(node_modules|\.cloudflare|\.wrangler|dist|build)\//.test(uri.path)) return;
    clearTimeout(timer);
    timer = setTimeout(changed, 400);
  };
  return [
    watcher,
    watcher.onDidCreate(later),
    watcher.onDidDelete(later),
    watcher.onDidChange(later),
    { dispose: () => clearTimeout(timer) },
  ];
}

export function activate(context: vscode.ExtensionContext): void {
  setHostApp(vscode.env.appName);
  if (context.extensionPath) {
    setNotifyIconPath(path.join(context.extensionPath, "media", "icon.png"));
  }
  const auth = new T4vnVscodeAuth();
  const secrets = new VscodeSecretKeyStore(context.secrets);
  const proposedProvider = new VibecodeProposedContentProvider();
  const personaBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    91,
  );
  personaBar.command = "vibecode.toggleTeachMode";
  const updatePersonaBar = () => {
    const { persona } = getConfig();
    const en = currentUiLanguage() === "en";
    personaBar.text =
      persona === "teach"
        ? "$(mortar-board) Vibecode: Teach"
        : persona === "fde"
          ? "$(layers) Vibecode: FDE"
          : "$(sparkle) Vibecode: Vibe";
    personaBar.tooltip = en
      ? "Click to switch mode: Vibe (concise) · Teach (step-by-step) · FDE (evals & ops)"
      : "Bấm để đổi chế độ: Vibe (trả lời gọn) · Teach (giải thích từng bước) · FDE (kiểm thử & bàn giao)";
  };
  updatePersonaBar();
  personaBar.show();

  let sidebarProvider: VibecodeSidebarProvider;
  const onboardingPanel = new OnboardingPanel(context, () => {
    updatePersonaBar();
    void sidebarProvider?.refresh();
  });
  const handleOnboardingTrackChosen = (track: OnboardingTrack) => {
    if (track === "beginner") {
      app.page.beginOnboardingAtStep(0);
    }
    updatePersonaBar();
    void sidebarProvider.refresh();
  };
  const openOnboarding = () => {
    onboardingPanel.open(handleOnboardingTrackChosen);
  };
  const onboardingSerializer = vscode.window.registerWebviewPanelSerializer?.(
    "vibecode.onboarding",
    {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
        onboardingPanel.revive(panel, handleOnboardingTrackChosen);
      },
    },
  );
  if (onboardingSerializer) {
    context.subscriptions.push(onboardingSerializer);
  }

  const traceStore = new RunTraceStore(context.workspaceState);
  sidebarProvider = new VibecodeSidebarProvider(
    context,
    auth,
    secrets,
    proposedProvider,
    context.globalStorageUri?.fsPath ?? null,
    context.workspaceState,
    openOnboarding,
    traceStore,
  );
  const { app } = sidebarProvider;
  const copyPreviewProvider = new VibecodeCopyPreviewProvider();
  const liveFeedPanel = new LiveFeedPanel({
    copyPreviews: copyPreviewProvider,
    onAction: (chatId, action) => app.feed.handleAction(chatId, action),
  });
  app.feed.setPanel(liveFeedPanel);
  const teamBoardPanel = new TeamBoardPanel(
    context,
    () => app.team.state(),
    (patch) => app.team.applyPatch(patch),
  );
  app.team.setPanel(teamBoardPanel);
  app.page.setOnPersonaChanged(() => {
    updatePersonaBar();
    onboardingPanel.refresh();
  });
  closeCopies = async () => {
    app.hooks.dispose();
    app.chats.changes.stopAllChecks();
    await app.agents.closeAllChatCopies();
  };
  const runPromptInMainSidebar = async (prompt: string, shown: string) => {
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.turns.runPrompt(prompt, "vibe", shown);
  };
  const n8nViewProvider = new VibecodeN8nViewProvider(secrets, runPromptInMainSidebar, context.workspaceState);
  const cronViewProvider = new VibecodeCronViewProvider(runPromptInMainSidebar);

  const retainHiddenWebview = { webviewOptions: { retainContextWhenHidden: true } } as const;

  // The file label under the chat box follows the editor.
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(() => app.page.showActiveFile()));

  // The Git label under the chat box follows the project, also after files change on disk.
  void (async () => {
    try {
      const git = (await vscode.extensions.getExtension("vscode.git")?.activate())?.getAPI?.(1);
      let shown = readVscodeGitContext().summary;
      const watch = (repo: { state?: { onDidChange?: (listener: () => void) => vscode.Disposable } }) => {
        const watcher = repo.state?.onDidChange?.(() => {
          const now = readVscodeGitContext().summary;
          if (now === shown) return;
          shown = now;
          app.page.showGitSummary(now);
        });
        if (watcher) context.subscriptions.push(watcher);
      };
      git?.repositories?.forEach(watch);
      const opened = git?.onDidOpenRepository?.(watch);
      if (opened) context.subscriptions.push(opened);
    } catch {
      // Without Git the label keeps what the last refresh read.
    }
  })();

  context.subscriptions.push(
    auth,
    proposedProvider,
    copyPreviewProvider,
    liveFeedPanel,
    { dispose: () => app.hooks.dispose() },
    personaBar,
    onboardingPanel,
    teamBoardPanel,
    vscode.window.registerUriHandler(auth),
    registerAccountProvider(auth),
    vscode.workspace.registerTextDocumentContentProvider(
      VIBECODE_PROPOSED_SCHEME,
      proposedProvider,
    ),
    vscode.workspace.registerTextDocumentContentProvider(
      VIBECODE_COPY_PREVIEW_SCHEME,
      copyPreviewProvider,
    ),
    vscode.languages.registerCodeActionsProvider(
      { scheme: "file" },
      new VibecodeCodeActionProvider(),
      { providedCodeActionKinds: VibecodeCodeActionProvider.providedCodeActionKinds },
    ),
    vscode.window.registerWebviewViewProvider("vibecode.sidebarView", sidebarProvider, retainHiddenWebview),
    vscode.window.registerWebviewViewProvider("vibecode.n8nView", n8nViewProvider, retainHiddenWebview),
    vscode.window.registerWebviewViewProvider("vibecode.cronView", cronViewProvider, retainHiddenWebview),
    auth.onDidChangeSession(() => {
      void sidebarProvider.refresh();
    }),
    vscode.extensions.onDidChange(() => {
      void sidebarProvider.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("vibecode.persona")) {
        const nextPersona = getConfig().persona;
        const nextTrack = trackOfPersona(nextPersona);
        if (context.globalState?.get<string>(ONBOARDING_TRACK_KEY) !== nextTrack) {
          void context.globalState?.update(ONBOARDING_TRACK_KEY, nextTrack);
        }
        void saveFdeEnabled(nextPersona === "fde");
      }
      if (e.affectsConfiguration("vibecode")) {
        updatePersonaBar();
        auth.refreshStatusBar();
        onboardingPanel.refresh();
        if (!app.team.isWriting) teamBoardPanel.refresh();
        void sidebarProvider.refresh();
      }
      if (e.affectsConfiguration("vibecode.uiLanguage")) {
        void n8nViewProvider.refresh();
        void n8nViewProvider.refreshPreviews();
        void cronViewProvider.refresh();
        if (!app.team.isWriting) teamBoardPanel.refresh();
        liveFeedPanel.renderFull(currentUiLanguage());
        void app.page.languageChanged();
        void studio.languageChanged();
      }
    }),
  );
  if (typeof vscode.workspace.createFileSystemWatcher === "function") {
    // A workflow or a job the AI has just written must show up without closing the panel.
    context.subscriptions.push(
      ...watchFiles("**/.vibecode/specs/**", () => void app.specs.refreshSpec(), true),
      ...watchFiles("**/.vibecode/workflows/*.md", () => void sidebarProvider.refresh(), true),
      ...watchFiles("**/.vibecode/hooks.json", () => void sidebarProvider.refresh(), true),
      ...watchFiles("**/package.json", () => app.page.showNotices(), true),
      ...watchFiles("**/*.n8n.json", () => {
        void n8nViewProvider.refresh();
        void n8nViewProvider.refreshPreviews();
      }, false),
      ...watchFiles("**/{cloudflare.config.ts,wrangler.toml,wrangler.jsonc,wrangler.json}", () => void cronViewProvider.refresh(), true),
    );
  }
  if (typeof vscode.workspace.onDidSaveTextDocument === "function") {
    context.subscriptions.push(
      vscode.workspace.onDidSaveTextDocument((doc) => {
        app.hooks.handleSaved(doc);
        if (doc.uri.fsPath.toLowerCase().endsWith(".md")) void sidebarProvider.refresh();
      }),
    );
  }
  if (typeof vscode.workspace.onDidChangeWorkspaceFolders === "function") {
    context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void sidebarProvider.refresh();
        void n8nViewProvider.refresh();
        void cronViewProvider.refresh();
      }),
    );
  }

  const reg = (cmd: string, handler: (...args: unknown[]) => unknown) => {
    context.subscriptions.push(vscode.commands.registerCommand(cmd, handler));
  };

  reg("vibecode.openSettings", async () => {
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.page.openTab("settings");
  });

  reg("vibecode.startOnboarding", () => {
    try {
      openOnboarding();
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.login", async () => {
    try {
      const session = await auth.login();
      void vscode.window.showInformationMessage(
        tr`Đã đăng nhập T4VN: ${session.email || session.name || session.sub}.`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  const showError = (err: unknown) =>
    void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
  reg("vibecode.openMemory", () => app.workflows.openMemory().catch(showError));
  reg("vibecode.checkWebsite", () => app.turns.checkWebsite().catch(showError));
  reg("vibecode.addSchedule", () => app.schedules.add().catch(showError));
  reg("vibecode.openTeamBoard", () => app.team.open().catch(showError));
  context.subscriptions.push({ dispose: () => n8nViewProvider.dispose() });
  reg("vibecode.previewN8nWorkflow", (rawUri?: unknown) => {
    const uri =
      rawUri && typeof (rawUri as vscode.Uri).fsPath === "string" ? (rawUri as vscode.Uri) : undefined;
    const target = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!target || !target.fsPath.toLowerCase().endsWith(".n8n.json")) {
      void vscode.window.showInformationMessage(tr("Hãy mở một tệp .n8n.json trước để xem sơ đồ."));
      return;
    }
    void n8nViewProvider.openPreview(target).catch(showError);
  });
  reg("vibecode.switchLanguage", async () => {
    const cur = readUiLanguageSetting();
    const picked = await vscode.window.showQuickPick(
      [
        { label: "Tiếng Việt", description: cur === "vi" ? tr("Đang dùng") : "", value: "vi" as const },
        { label: "English", description: cur === "en" ? tr("Đang dùng") : "", value: "en" as const },
        { label: tr("Tự động (theo máy)"), description: cur === "auto" ? tr("Đang dùng") : "", value: "auto" as const },
      ],
      { title: tr("Chọn ngôn ngữ giao diện"), ignoreFocusOut: true },
    );
    if (!picked) return;
    await saveUiLanguage(picked.value);
  });
  reg("vibecode.configurePostApplyChecks", () =>
    app.chats.changes.configureChecks().catch(showError),
  );
  reg("vibecode.createWorkflow", () => app.workflows.createWorkflow().catch(showError));
  reg("vibecode.manageWorkflows", () => app.workflows.manageWorkflows().catch(showError));
  reg("vibecode.compactChat", () => app.chats.compact().catch(showError));
  reg("vibecode.switchSpec", () => app.specs.switchOrCreateSpec().catch(showError));
  reg("vibecode.manageHooks", () => app.hooks.manageHooks().catch(showError));
  reg("vibecode.runBeforeCommitHooks", () => app.hooks.runBeforeCommitHooks(false).catch(showError));
  reg("vibecode.openLiveFeed", () => {
    try {
      app.feed.open();
    } catch (err) {
      showError(err);
    }
  });

  const evalHistory = new EvalHistoryStore(context.workspaceState);
  const fdeWorkbench = new FdeWorkbenchPanel(context, traceStore, evalHistory);
  app.evals.setFdeWorkbench(fdeWorkbench, evalHistory);
  context.subscriptions.push(
    fdeWorkbench,
    traceStore.onDidChange(() => void fdeWorkbench.refresh()),
  );

  const ensureFdeEnabled = async (): Promise<boolean> => {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    if (cfg.get<boolean>("fde.enabled", false)) return true;
    const enableBtn = tr("Bật FDE");
    const picked = await vscode.window.showWarningMessage(
      tr("Tính năng FDE đang tắt. Bật FDE Workbench và kiểm thử AI Eval?"),
      { modal: true },
      enableBtn,
    );
    if (picked !== enableBtn) return false;
    await saveFdeEnabled(true);
    return true;
  };

  reg("vibecode.openFdeWorkbench", async () => {
    if (!(await ensureFdeEnabled())) return;
    await fdeWorkbench.open().catch(showError);
  });
  reg("vibecode.runEvals", async (rawSuitePath?: unknown) => {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
    if (vscode.workspace.isTrusted === false) {
      return void vscode.window.showWarningMessage(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
    }
    if (!(await ensureFdeEnabled())) return;
    const suites = discoverEvalSuites(root);
    if (suites.length === 0) {
      return void vscode.window.showInformationMessage(tr("Chưa có bộ kiểm thử .vibecode/evals/*.eval.json hoặc promptfooconfig.yaml."));
    }
    const target =
      typeof rawSuitePath === "string" && suites.includes(rawSuitePath)
        ? rawSuitePath
        : suites.length === 1
          ? suites[0]
          : (await vscode.window.showQuickPick(suites, { title: tr("Chọn bộ kiểm thử AI Eval") }));
    if (!target) return;
    try {
      const rep = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `AI Eval: ${target}`, cancellable: true },
        (_progress, token) => {
          const stop = new AbortController();
          token.onCancellationRequested(() => stop.abort());
          return app.evals.run(root, target, stop.signal);
        },
      );
      void vscode.window.showInformationMessage(
        tr`Eval "${rep.suiteName}": đạt ${rep.passed}/${rep.total} (${rep.passRate}%), P95 ${rep.p95LatencyMs}ms, hồi quy: ${rep.regressions.length}.`,
      );
      await fdeWorkbench.refresh();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });
  reg("vibecode.generateHandover", async () => {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) return void vscode.window.showInformationMessage(tr("Hãy mở một thư mục trước."));
    if (vscode.workspace.isTrusted === false) {
      return void vscode.window.showWarningMessage(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
    }
    if (!(await ensureFdeEnabled())) return;
    try {
      const res = generateHandoverRunbook(root, uiLanguage());
      const written = await createProjectFiles([{ path: res.relPath, content: res.content }]);
      if (!written || (written.written.length === 0 && written.kept.length === 0)) return;
      const targetFile = path.join(root, res.relPath);
      if (fs.existsSync(targetFile)) {
        await vscode.window.showTextDocument(vscode.Uri.file(targetFile));
      }
      void vscode.window.showInformationMessage(
        written.written.length > 0 ? tr`Đã tạo ${res.relPath}.` : describeCreatedFiles(written),
      );
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });
  const feedback = new FeedbackForm(auth, String(context.extension?.packageJSON?.version ?? ""));
  context.subscriptions.push(feedback);
  reg("vibecode.giveFeedback", () => feedback.open());
  const scheduleTimer = setInterval(() => void app.schedules.runDue().catch(showError), SCHEDULE_TICK_MS);
  scheduleTimer.unref();
  context.subscriptions.push({ dispose: () => clearInterval(scheduleTimer) });

  reg("vibecode.logout", () => {
    auth.logout();
    void vscode.window.showInformationMessage(tr("Đã đăng xuất tài khoản T4VN."));
  });

  reg("vibecode.configureApiKey", async () => {
    const provider = await vscode.window.showQuickPick(
      ["gemini", "openai", "claude", "custom"],
      { placeHolder: tr("Chọn nhà cung cấp AI để lưu key") },
    );
    if (!provider) return;
    const key = await vscode.window.showInputBox({
      prompt: tr`Nhập API key cho ${provider}. Key được lưu trong kho khóa của hệ điều hành.`,
      password: true,
      ignoreFocusOut: true,
    });
    if (key === undefined) return;
    await secrets.setKey(provider as AiProviderId, key);
    void vscode.window.showInformationMessage(tr`Đã lưu API key cho ${provider}.`);
    await sidebarProvider.refresh();
    if (!app.team.isWriting) teamBoardPanel.refresh();
    void app.page.refreshApiModels();
  });

  reg("vibecode.wipeApiKeys", async () => {
    await secrets.wipeAllKeys();
    void vscode.window.showInformationMessage(tr("Đã xóa mọi API key đã lưu."));
    await sidebarProvider.refresh();
    if (!app.team.isWriting) teamBoardPanel.refresh();
    void app.page.refreshApiModels();
  });

  reg("vibecode.toggleTeachMode", async () => {
    const current = getConfig().persona;
    const next: IdePersona = current === "dev" ? "teach" : current === "teach" ? "fde" : "dev";
    await savePersona(next);
    await context.globalState?.update(ONBOARDING_TRACK_KEY, trackOfPersona(next));
    await saveFdeEnabled(next === "fde");
    updatePersonaBar();
    await sidebarProvider.refresh();
    void vscode.window.showInformationMessage(
      next === "teach"
        ? tr("Đã chuyển sang Teach: AI giải thích từng bước.")
        : next === "fde"
          ? tr("Đã chuyển sang FDE: AI ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành.")
          : tr("Đã chuyển sang Vibe: AI trả lời gọn."),
    );
  });

  reg("vibecode.explainSelection", async () => {
    const editor = vscode.window.activeTextEditor;
    const selection = editor?.document.getText(editor.selection).trim();
    if (!selection) {
      void vscode.window.showWarningMessage(tr("Hãy bôi đen đoạn code cần giải thích trước."));
      return;
    }
    const file = editor!.document.uri.path.split("/").pop() ?? "";
    if (isSecretFile(file) || scanFilesForLeakedSecrets([{ path: file, content: selection }]).length > 0) {
      void vscode.window.showWarningMessage(tr`Không gửi ${file} vì tệp này thường chứa khóa bí mật.`);
      return;
    }
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.turns.runPrompt(
      tr`Giải thích rõ đoạn code này:\n\`\`\`\n${selection}\n\`\`\``,
      "vibe",
    );
  });

  reg("vibecode.fixDiagnostics", async () => {
    const diags = collectWorkspaceDiagnostics(15);
    const summary = diags
      .map((d) => `- [${d.severity}] ${d.file}:${d.line} - ${d.message}`)
      .join("\n");
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.turns.runPrompt(
      summary
        ? tr`Sửa các lỗi sau trong dự án:\n${summary}`
        : tr("Tìm lỗi và điểm cần cải thiện trong tệp đang mở."),
      "vibe",
    );
  });

  reg("vibecode.generateTests", async () => {
    const editor = vscode.window.activeTextEditor;
    const relPath = editor
      ? vscode.workspace.asRelativePath(editor.document.uri, false)
      : tr("tệp đang mở");
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.turns.runPrompt(
      tr`Viết unit test đầy đủ cho ${relPath}.`,
      "vibe",
    );
  });

  reg("vibecode.autoConfigureDebug", async () => {
    try {
      const result = await autoConfigureVscodeDebug(false);
      if (!result) return;
      void vscode.window.showInformationMessage(
        tr`Đã thiết lập debug cho ${result.detectedStack}. Nhấn F5 để chạy.`,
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

  const starters = new ProjectStarters(context.globalState);
  const createStarter = async (work: () => Promise<void>) => {
    try {
      await work();
      await sidebarProvider.refresh();
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };
  reg("vibecode.createFromTemplate", (id) => createStarter(() => starters.create(id)));
  reg("vibecode.checkMachine", async () => {
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.page.checkMachine(true);
  });
  void createStarter(() => starters.resume());
  context.subscriptions.push(
    ...[
      vscode.workspace.onDidGrantWorkspaceTrust?.(() => void createStarter(() => starters.resume())),
      // An install has often just ended.
      vscode.window.onDidEndTerminalShellExecution?.(() => app.page.showNotices()),
      vscode.window.onDidCloseTerminal?.(() => app.page.showNotices()),
    ].filter((s) => s !== undefined),
  );

  const terminalErrors = new TerminalErrorTracker((failure) => app.page.showTerminalFailure(failure));
  const preview = new LivePreview((failure) => terminalErrors.report(failure));
  app.preview = preview;
  const studio = createStudio(app, context, preview);
  context.subscriptions.push(terminalErrors, preview, studio);
  reg("vibecode.livePreview", async () => {
    try {
      const message = await preview.open();
      if (message) {
        terminalErrors.worksAgain("app");
        // The built-in browser hides the page while a notification is over it.
        vscode.window.setStatusBarMessage(message, 8000);
      }
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
    app.page.showNotices(); // Preview installs libraries in a terminal of its own, which reports no end.
  });

  reg("vibecode.cfDev", async () => {
    try {
      await runCf("Vibecode cf dev", "dev");
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.cfDeploy", async () => {
    try {
      await runDeployProviderProd("cloudflare");
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.runStrixCli", () => {
    runInVibecodeTerminal("Vibecode Strix Security", buildStrixCliCommand());
  });

  reg("vibecode.scaffoldCfVicode", async () => {
    try {
      const result = await scaffoldCfVicodeStarter();
      if (result) void vscode.window.showInformationMessage(tr`Khung dự án: ${describeCreatedFiles(result)}`);
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.newSpec", async () => {
    try {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      if (!root) throw new Error(tr("Hãy mở một thư mục trước."));
      if (listSpecs(root).length > 0) {
        await app.specs.createNamedSpec();
        return;
      }
      const result = await createProjectFiles(newSpecFiles(root));
      if (result) {
        await context.workspaceState?.update(ACTIVE_SPEC_STORAGE_KEY, LEGACY_SPEC_SLUG);
        await sidebarProvider.refresh();
        void vscode.window.showInformationMessage(tr`Đặc tả: ${describeCreatedFiles(result)}`);
      }
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.showCommands", async () => {
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    await app.page.showCommands();
  });

  reg("vibecode.addToSpec", async () => {
    const editor = vscode.window.activeTextEditor;
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const code = editor?.document.getText(editor.selection) ?? "";
    if (!editor || !root || !code.trim()) {
      void vscode.window.showWarningMessage(tr("Hãy mở một tệp của dự án và bôi đen đoạn code trước."));
      return;
    }
    const file = editor.document.uri.scheme === "file" ? sanitizeRelativeWorkspacePath(vscode.workspace.asRelativePath(editor.document.uri, false)) : null;
    if (!file) {
      void vscode.window.showWarningMessage(tr("Tệp này không nằm trong dự án đang mở."));
      return;
    }
    const { start, end } = editor.selection;
    // A selection that ends at the start of a line does not hold that line.
    const to = end.character === 0 && end.line > start.line ? end.line : end.line + 1;
    try {
      await app.specs.addToSpec({ path: file, from: start.line + 1, to, code });
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    }
  });

  reg("vibecode.installExtensionPack", async () => {
    const pack = await vscode.window.showQuickPick(
      [
        { label: tr("Tất cả các gói"), value: "all" },
        { label: tr("Debug và Git (GitLens, Error Lens, ESLint, Prettier)"), value: "debug-git" },
        { label: tr("Đăng web (Live Server, REST Client, YAML)"), value: "deploy-cloud" },
        { label: tr("Ngôn ngữ lập trình (Python, Rust, C/C++, C#)"), value: "teach-lang" },
      ],
      { placeHolder: tr("Chọn gói extension cần cài") },
    );
    if (!pack) return;
    const installed = await installExtensionOrPack(pack.value);
    void vscode.window.showInformationMessage(
      installed.length > 0
        ? tr`Đang cài ${installed.length} extension.`
        : tr("Các extension trong gói này đã được cài."),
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
            diff?(cached: boolean): Promise<string>;
            state?: {
              workingTreeChanges?: Array<{ uri?: vscode.Uri }>;
              indexChanges?: Array<{ uri?: vscode.Uri }>;
            };
          }>;
        }
      | undefined;
    const repo = api?.repositories?.[0];
    if (!repo) {
      void vscode.window.showInformationMessage(tr("Dự án này chưa dùng Git."));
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
      void vscode.window.showInformationMessage(tr("Không có thay đổi nào để commit."));
      return;
    }

    if (!(await app.hooks.runBeforeCommitHooks(true))) {
      return;
    }

    const staged = (repo.state?.indexChanges?.length ?? 0) > 0;
    const diff = (await repo.diff?.(staged).catch(() => "")) ?? "";
    const written = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: tr("Đang viết lời commit"), cancellable: true },
      (_progress, token) => {
        const stop = new AbortController();
        token.onCancellationRequested(() => stop.abort());
        return app.turns.writeCommitMessage(changedPaths, diff, stop.signal);
      },
    );
    if (written.cancelled) return;
    const commitMsg =
      written.text ??
      `chore: update ${changedPaths.slice(0, 3).join(", ")}${changedPaths.length > 3 ? ` (+${changedPaths.length - 3} more)` : ""}`;
    if (repo.inputBox) {
      repo.inputBox.value = commitMsg;
    }
    if (written.text) void vscode.window.showInformationMessage(tr`Đã viết lời commit: ${commitMsg}`);
    else void vscode.window.showWarningMessage(tr`Đã điền lời commit mẫu, vì AI chưa viết được: ${written.error}`);
  });

  // Studio first, or else the sidebar on first launch and the offer of a Beginner/Pro setup.
  void (async () => {
    try {
      if (await studio.start()) return;
      if (!context.globalState?.get<boolean>("vibecode.firstLaunchFocused")) {
        await context.globalState?.update("vibecode.firstLaunchFocused", true);
        await vscode.commands.executeCommand("vibecode.sidebarView.focus");
      }
      if (!context.globalState?.get<boolean>(ONBOARDING_COMPLETED_KEY)) {
        openOnboarding();
      }
    } catch {
      // Safe no-op in mock/headless environments
    }
  })();
}

let closeCopies = async (): Promise<void> => {};

/** Subscriptions are disposed by VS Code, but it does not wait for them. */
export async function deactivate(): Promise<void> {
  await closeCopies();
}
