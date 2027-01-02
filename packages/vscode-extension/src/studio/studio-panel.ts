import { UI_FLOW_DIR, buildStarterFiles, hideSecrets, isDeployProviderId, isStarterId, listStarters } from "@vibecode/deployers";
import { DEFAULT_AI_MODELS, escapeHtml, renderRichChatMarkdown, testAiProviderConnection, tr } from "@vibecode/studio-ui";
import path from "node:path";
import * as vscode from "vscode";
import { apiAgentOf, labelOf, readAgentSettings } from "../agents/agent-controller.ts";
import { providerOf } from "../agents/agent-settings.ts";
import { CLI_INFO } from "../agents/cli-locator.ts";
import { API_AGENT_IDS, type ApiAgentId, type CliAgentId, isApiAgentId, isCliAgentId } from "../agents/types.ts";
import { findSite } from "../agents/site-server.ts";
import { alwaysAsks } from "../agents/workspace-copy.ts";
import { MAX_RUNNING_CHATS } from "../chat-service.ts";
import { setConfiguredDeployProvider, getConfiguredDeployProvider } from "../deploy-debug.ts";
import { createProjectFiles } from "../diff-apply.ts";
import { currentUiLanguage } from "../i18n.ts";
import type { LivePreview } from "../live-preview.ts";
import { ProjectStarters, isEmptyFolder } from "../project-starters.ts";
import type { AppParts } from "../sidebar-handlers/app-parts.ts";
import { readPostApplyConfig, savePostApplyConfig } from "../post-apply-check.ts";
import { getConfig, isPostApplyCheckEnabled, readRootScripts } from "../sidebar-handlers/workspace-context.ts";
import type { SidebarChatMessage } from "../sidebar-ui/types.ts";
import { formatLiveStreamPreview } from "../sidebar-webview.ts";
import { readSiteRules, saveSiteRules } from "../site-rules.ts";
import { buildFixPrompt, describeTerminalFailure, sanitizeTerminalFailure } from "../terminal-failure.ts";
import type { Attachment } from "../attachments.ts";
import { type FlowFile, describeStep, flowFilePath } from "../ui-testing/flow-file.ts";
import { buildFlowFixPrompt, describeFlowFix } from "../ui-testing/flow-report.ts";
import { stepsOf } from "../ui-testing/flow-runner.ts";
import { PLAYWRIGHT_FILE, exportPlaywright } from "../ui-testing/playwright-export.ts";
import { type StudioLayout, isStudioApp } from "./layout.ts";
import { PendingProjects, folderFor, makeFolder, projectsHome } from "./new-project.ts";
import { hasSecretFile, listProjectFiles, readPicture, readProjectFile } from "./project-files.ts";
import { type SavedCheck, StudioCheck, overallState } from "./studio-check.ts";
import { StudioFlows } from "./studio-flows.ts";
import { type SavedOnline, StudioLive } from "./studio-live.ts";
import { readPicked, suggestionsFor } from "./element-picker.ts";
import { StudioPreview } from "./studio-preview.ts";
import { type StudioScreen, cleanIdea, cleanName, guessProjectName, holdsSecret, isProjectScreen, isStudioScreen, matchStarter } from "./studio-state.ts";
import { buildStudioHtml, studioFacts, studioParts } from "./ui/shell.ts";
import type { AiRow, ChatRow, StudioView, TestState } from "./ui/view.ts";

export const STUDIO_VIEW_TYPE = "vibecode.studio";
const SAVED_KEY = "vibecode.studio.v1";
/** Files that a page or its check can depend on. */
const PROJECT_FILES = "**/*.{html,htm,css,scss,js,mjs,cjs,ts,jsx,tsx,vue,svelte,astro,json,php,svg,md}";
const NOT_PROJECT = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.vibecode|\.vscode|\.cloudflare|\.wrangler|\.vercel|\.netlify)\//;
const DRAW_MS = 40;
const MAX_RECENT = 5;
/** Google's own page for keys. */
const GEMINI_KEY_PAGE = "https://aistudio.google.com/apikey";
/** Coming back to the window many times in a row is one look at the AIs. */
const LOOK_AGAIN_MS = 3_000;
const FIRST_AIS = ["claude-code", "codex", "antigravity"] as const satisfies readonly CliAgentId[];

interface Saved {
  readonly screen?: StudioScreen;
  readonly name?: string;
  /** The user went to the full editor and stays there, also after a restart. */
  readonly away?: boolean;
  /** What the last check and the tests said. */
  readonly check?: SavedCheck;
  /** The user knows that tests use the real server of this project, which has keys. */
  readonly secretsOk?: boolean;
  /** Where the last version went that is known to be online. */
  readonly online?: SavedOnline;
}

const openRoot = (): string | undefined => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

/** One window for the whole way from a wish to a page online. It shows the chats and services that the app has anyway. */
export class StudioPanel implements vscode.Disposable {
  readonly #app: AppParts;
  readonly #layout: StudioLayout;
  readonly #preview: StudioPreview;
  readonly #check: StudioCheck;
  readonly #flows: StudioFlows;
  readonly #live: StudioLive;
  readonly #pending: PendingProjects;
  readonly #starters: ProjectStarters;
  readonly #ends: (() => void)[] = [];
  #panel: vscode.WebviewPanel | null = null;
  #unwatch = (): void => {};
  #screen: StudioScreen = "home";
  #notice: StudioView["notice"] = null;
  #idea = "";
  #name = "";
  #starter = "landing";
  #withAi = false;
  /** Where the project goes. Empty until the user gets to that page. */
  #home = "";
  #creating = false;
  #resuming = false;
  #recent: StudioView["recent"] = [];
  #checking: Promise<void> | null = null;
  #checkedAt = 0;
  /** The AI that the user is installing or signing in to right now. It is used as soon as it can be. */
  #wanted: CliAgentId | null = null;
  /** No AI could answer when the page for connecting one came up, so the first that can takes the user on. */
  #needsAi = false;
  #key: StudioView["key"] = { open: false, busy: false, error: "" };
  #unsent: StudioView["chat"]["unsent"] = null;
  #auto = true;
  #codeOpen = false;
  #codeFile = "";
  #timer: NodeJS.Timeout | undefined;
  #draft = "";
  #ready = false;
  /** The answer of the AI that repairs what the tests found. Once it is in the project, they run again. */
  #repair: SidebarChatMessage | null = null;
  #testing: Promise<void> | null = null;
  /** The page with the choices about trust was opened from Studio. */
  #askedTrust = false;

  constructor(app: AppParts, layout: StudioLayout, site: LivePreview, state: vscode.Memento) {
    this.#app = app;
    this.#layout = layout;
    const draw = (): void => this.refresh();
    this.#preview = new StudioPreview(site, draw);
    this.#check = new StudioCheck(
      {
        load: () => this.#saved.check,
        save: (check) => this.#save({ check }),
        pictures: app.projectStorage ? path.join(app.projectStorage, "ui-testing") : null,
      },
      draw,
    );
    this.#flows = new StudioFlows(draw);
    this.#live = new StudioLive(draw, (online) => this.#save({ online }));
    this.#pending = new PendingProjects(state);
    this.#starters = new ProjectStarters(state);
    this.#ends.push(
      app.chats.listen(() => this.refresh()),
      site.onChange(() => this.#look()),
      (() => {
        // A CLI signs in through the browser. The user comes back from there.
        const focus = vscode.window.onDidChangeWindowState?.(({ focused }) => {
          if (focused && this.#panel && this.#screen === "connect" && Date.now() - this.#checkedAt > LOOK_AGAIN_MS) void this.#checkAis();
          // The same for Git, GitHub and the tools of the places for a page.
          if (focused && this.#panel && this.#screen === "live") void this.#live.lookAtTools(openRoot());
        });
        return () => focus?.dispose();
      })(),
    );
  }

  /** Follows the files while the page is open. */
  #watch(): () => void {
    const watcher = vscode.workspace.createFileSystemWatcher(PROJECT_FILES);
    const tests = vscode.workspace.createFileSystemWatcher(`**/${UI_FLOW_DIR}/*.yaml`);
    const testsChanged = (): void => this.#flows.look(openRoot());
    tests.onDidChange(testsChanged);
    tests.onDidCreate(testsChanged);
    tests.onDidDelete(testsChanged);
    let later: NodeJS.Timeout | undefined;
    const changed = (uri: vscode.Uri): void => {
      if (NOT_PROJECT.test(vscode.workspace.asRelativePath(uri, false))) return;
      clearTimeout(later);
      later = setTimeout(() => {
        const root = openRoot();
        if (root) this.#check.projectChanged(root);
        this.#look();
        this.refresh();
      }, 300);
    };
    watcher.onDidChange(changed);
    watcher.onDidCreate(changed);
    watcher.onDidDelete(changed);
    return () => {
      clearTimeout(later);
      tests.dispose();
      watcher.dispose();
    };
  }

  get #saved(): Saved {
    return this.#app.workspaceState?.get<Saved>(SAVED_KEY) ?? {};
  }

  async #save(patch: Saved): Promise<void> {
    await this.#app.workspaceState?.update(SAVED_KEY, { ...this.#saved, ...patch });
  }

  /** Whether the user was in the full editor when this window closed. */
  get isAway(): boolean {
    return this.#saved.away === true;
  }

  /** A project that was just made is waiting for this folder. */
  get hasWork(): boolean {
    return this.#pending.peek(openRoot()) !== null;
  }

  async open(): Promise<void> {
    if (!this.#panel) {
      this.#attach(
        vscode.window.createWebviewPanel(STUDIO_VIEW_TYPE, "Vibecode Studio", vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }),
      );
    } else {
      this.#panel.reveal(vscode.ViewColumn.One);
      // The user can have made a commit or changed files in the editor meanwhile.
      if (this.#screen === "live") void this.#live.look(openRoot()).catch((err: unknown) => this.#say(String(err)));
    }
    await this.#save({ away: false });
    await this.#layout.enter();
  }

  /** The editor brings the page back after a restart. */
  async revive(panel: vscode.WebviewPanel): Promise<void> {
    if (this.#panel && this.#panel !== panel) return panel.dispose();
    panel.webview.options = { enableScripts: true, localResourceRoots: [] };
    this.#attach(panel);
    if (!this.isAway) await this.#layout.enter();
  }

  #attach(panel: vscode.WebviewPanel): void {
    this.#panel = panel;
    this.#ready = false;
    this.#unwatch = this.#watch();
    if (this.#app.extensionUri) panel.iconPath = vscode.Uri.joinPath(this.#app.extensionUri, "media", "logo.svg");
    panel.webview.onDidReceiveMessage((msg: Record<string, unknown>) => {
      this.#receive(msg).catch((err: unknown) => this.#say(err instanceof Error ? err.message : String(err)));
    });
    panel.onDidDispose(() => {
      if (this.#panel !== panel) return;
      this.#panel = null;
      this.#unwatch();
      this.#check.stop();
      // Closed with the button of the window. The editor must not stay hidden behind nothing.
      void this.#layout.leave();
    });
    const root = openRoot();
    const { screen, name } = this.#saved;
    this.#screen = !root ? "home" : screen && isProjectScreen(screen) ? screen : "build";
    this.#name = root ? name || path.basename(root) : "";
    void this.#view().then((view) => {
      if (this.#panel === panel) panel.webview.html = buildStudioHtml(view, currentUiLanguage());
    });
    void this.#readRecent();
    void this.resume().catch((err: unknown) => this.#say(err instanceof Error ? err.message : String(err)));
    if (this.#screen === "live") void this.#live.look(root);
    this.#flows.look(root);
    if (root) this.#check.restore(root);
    this.#look();
  }

  /** The language or the theme changed. Texts are in the page itself, so it is built again. */
  async languageChanged(): Promise<void> {
    this.#layout.refresh();
    if (!this.#panel) return;
    this.#ready = false;
    this.#panel.webview.html = buildStudioHtml(await this.#view(), currentUiLanguage());
  }

  /** Draws what changed. Many calls in a row are one. */
  refresh(): void {
    if (!this.#panel) return;
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      void this.#draw();
    }, DRAW_MS);
  }

  async #draw(): Promise<void> {
    if (!this.#panel || !this.#ready) return;
    await this.#goOn();
    const view = await this.#view();
    void this.#panel?.webview.postMessage({ type: "parts", parts: studioParts(view), facts: studioFacts(view) });
  }

  #say(text: string, action?: string, label?: string): void {
    this.#notice = { text, ...(action ? { action, label } : {}) };
    this.refresh();
  }

  #look(): void {
    if (this.#panel) void this.#preview.look(openRoot());
  }

  #go(screen: StudioScreen): void {
    this.#screen = screen;
    this.#codeOpen = false;
    this.#notice = null;
    if (isProjectScreen(screen)) void this.#save({ screen });
    if (screen === "live") void this.#live.look(openRoot()).catch((err: unknown) => this.#say(String(err)));
    if (screen === "build") this.#look();
    this.#wanted = null;
    this.#needsAi = false;
    this.#key = { open: false, busy: false, error: "" };
    if (screen === "connect") {
      void this.#aiReady().then((ready) => (this.#needsAi = !ready && this.#screen === "connect"));
      void this.#checkAis();
    }
    this.refresh();
  }

  async #readRecent(): Promise<void> {
    try {
      // The editor's own list. Without it the page only has no list.
      const known = (await vscode.commands.executeCommand("_workbench.getRecentlyOpened")) as { workspaces?: { folderUri?: vscode.Uri }[] } | undefined;
      this.#recent = (known?.workspaces ?? [])
        .flatMap(({ folderUri }) => (folderUri?.scheme === "file" ? [vscode.Uri.from(folderUri).fsPath] : []))
        .filter((folder) => folder !== openRoot())
        .slice(0, MAX_RECENT)
        .map((folder) => ({ path: folder, name: path.basename(folder) }));
      this.refresh();
    } catch {
      this.#recent = [];
    }
  }

  /** Two looks at the same time are one. */
  #checkAis(ids?: readonly CliAgentId[]): Promise<void> {
    return (this.#checking ??= this.#app.agents.refreshStatuses(ids).finally(() => {
      this.#checking = null;
      this.#checkedAt = Date.now();
      this.refresh();
    }));
  }

  /** Whether the AI that is chosen now can answer. Another one that is signed in waits until the user picks it. */
  async #aiReady(): Promise<boolean> {
    const { engine } = readAgentSettings();
    if (engine !== "api") {
      // Not looked at yet: it is the user's choice, and it is looked at before anything is sent.
      const known = this.#app.agents.statuses.find((s) => s.id === engine);
      return !known || (known.path !== null && known.auth !== "signed-out");
    }
    const { provider } = getConfig();
    // An AI on this computer needs no key.
    if (provider === "custom" || (await this.#app.secrets.getKey(provider))) return true;
    return (await this.#app.agents.nextFallback(new Set([apiAgentOf(provider)]))) !== null;
  }

  /** The same, but sure: the chosen AI is asked when nobody has done that yet. */
  async #aiAnswers(): Promise<boolean> {
    const { engine } = readAgentSettings();
    if (engine !== "api" && !this.#app.agents.statuses.some((s) => s.id === engine)) await this.#app.agents.refreshStatuses([engine]);
    return this.#aiReady();
  }

  /** Once an AI is connected nobody has to press anything more: the next page opens and a message that waits goes out. */
  async #goOn(): Promise<void> {
    const wanted = this.#wanted;
    if (wanted && this.#app.agents.statuses.some((s) => s.id === wanted && s.path && s.auth === "signed-in")) {
      this.#wanted = null;
      await this.#app.agents.chooseModel(wanted, "");
      // What is left of the terminal only says that it worked.
      if (isStudioApp()) await vscode.commands.executeCommand("workbench.action.closePanel");
      if (this.#screen === "connect") return this.#afterAi();
    }
    if (this.#screen === "connect") {
      if (this.#needsAi && (await this.#aiReady())) this.#afterAi();
      return;
    }
    const repair = this.#repair;
    if (repair && !this.#app.chats.current.isBusy && this.#app.chats.current.appliedPaths(repair).size > 0) {
      this.#repair = null;
      this.#go("verify");
      void this.#runTests().catch((err: unknown) => this.#say(err instanceof Error ? err.message : String(err)));
    }
    if (this.#unsent?.why === "ai" && openRoot() && (await this.#aiReady())) this.#sendUnsent();
  }

  #sendUnsent(): void {
    const waiting = this.#unsent;
    if (!waiting) return;
    // First of all: after this nothing can send it a second time.
    this.#unsent = null;
    this.#send(waiting.text, false).catch((err: unknown) => this.#say(err instanceof Error ? err.message : String(err)));
  }

  /** A key is tried first. Only one that works is kept. */
  async #tryKey(key: string): Promise<void> {
    if (this.#key.busy) return;
    if (!key) {
      this.#key = { ...this.#key, error: tr("Hãy dán key vào ô trước.") };
      return this.refresh();
    }
    this.#key = { open: true, busy: true, error: "" };
    this.refresh();
    const { ok, message, model } = await testAiProviderConnection({ provider: "gemini", apiKey: key });
    if (!ok) {
      // A reply of the service can repeat the key.
      const why = hideSecrets(message.replaceAll(key, "[hidden]")).slice(0, 300);
      this.#key = { open: true, busy: false, error: tr`Key này chưa dùng được nên app không lưu. Lý do: ${why}` };
      return this.refresh();
    }
    try {
      await this.#app.secrets.setKey("gemini", key);
      await this.#app.agents.chooseModel("api-gemini", model);
    } catch (err) {
      this.#key = { open: true, busy: false, error: "" };
      throw err;
    }
    void this.#app.page.refreshApiModels();
    this.#afterAi();
    await this.#app.page.refresh();
  }

  async #useSavedKey(id: ApiAgentId): Promise<void> {
    const provider = providerOf(id);
    const { provider: before, model } = getConfig();
    // The model that is set belongs to the service that is set.
    await this.#app.agents.chooseModel(id, before === provider ? model : DEFAULT_AI_MODELS[provider]);
  }

  /** Lets the AI repair what keeps the page from opening. Keys in the log are hidden before it gets it. */
  async #fixPreview(): Promise<void> {
    const root = openRoot();
    const found = root ? findSite(root) : null;
    const failure =
      this.#app.page.terminalFailure ??
      sanitizeTerminalFailure({ command: found?.kind === "dev" ? found.command : "", exitCode: null, output: this.#preview.state.detail });
    if (!root || !failure) return;
    if (!(await this.#aiAnswers())) return this.#say(tr("Hãy kết nối AI trước khi nhờ sửa."), "connect", tr("Kết nối AI"));
    this.#app.page.showTerminalFailure(null);
    await this.#app.turns.runPrompt(buildFixPrompt(failure), "vibe", describeTerminalFailure(failure));
    const answer = this.#app.chats.current.messages.at(-1);
    if (answer && this.#app.chats.current.appliedPaths(answer).size > 0) await this.#preview.repaired(root);
  }

  /** False when the user does not want the tests to use a server that has keys. Asked once for a project. */
  async #mayUseServer(root: string): Promise<boolean> {
    if (this.#saved.secretsOk || !this.#flows.files.some((f) => f.flow) || !hasSecretFile(root)) return true;
    const run = tr("Chạy kiểm thử");
    const answer = await vscode.window.showWarningMessage(
      tr("Dự án này có tệp bí mật, như .env."),
      { modal: true, detail: tr("Kiểm thử bấm nút và gửi biểu mẫu như người dùng thật. Máy chủ của dự án có thể ghi vào dữ liệu thật hoặc gửi email thật. App chỉ hỏi một lần cho dự án này.") },
      run,
    );
    if (answer !== run) return false;
    await this.#save({ secretsOk: true });
    return true;
  }

  /** Applying the repair of an AI can ask for this twice. Then both get the same run. */
  #runTests(outer?: AbortSignal): Promise<void> {
    return (this.#testing ??= this.#runTestsNow(outer).finally(() => (this.#testing = null)));
  }

  async #runTestsNow(outer?: AbortSignal): Promise<void> {
    const root = openRoot();
    const { origin } = this.#preview.state;
    if (!root || !origin || this.#check.busy) return;
    if (!(await this.#mayUseServer(root))) return this.#say(tr("Chưa thử gì cả. Bấm lại khi bạn sẵn sàng."));
    this.#flows.look(root);
    await this.#check.run(root, origin, this.#flows.files, outer);
    const first = this.#flows.files.find((f) => this.#check.resultOf(f)?.state === "failed");
    if (first) this.#flows.open = first.slug;
    this.refresh();
  }

  /** For the checks after applying. Null when there is nothing that could run. */
  async runFlows(root: string, signal: AbortSignal): Promise<{ passed: number; total: number; ran: boolean } | null> {
    if (root !== openRoot()) return null;
    this.#flows.look(root);
    const files = this.#flows.files.filter((f) => f.flow);
    if (files.length === 0) return null;
    await this.#preview.look(root);
    if (!this.#preview.state.origin) return { passed: 0, total: files.length, ran: false };
    await this.#runTests(signal);
    const results = files.map((f) => this.#check.resultOf(f));
    const passed = results.filter((r) => r?.state === "passed").length;
    if (this.#screen === "build") this.#say(tr`Đã thử lại: đạt ${passed}/${files.length} kịch bản.`, "goVerify", tr("Xem kết quả"));
    return { passed, total: files.length, ran: !this.#check.state.stale && results.some((r) => r && r.state !== "not-run") };
  }

  /** Lets the AI repair the page. It gets the report of the tests and may not change them. */
  async #fixTests(): Promise<void> {
    const failed = this.#check.state.stale
      ? []
      : this.#flows.files.flatMap((f) => {
          const result = this.#check.resultOf(f);
          return f.flow && result?.state === "failed" ? [{ flow: f.flow, result }] : [];
        });
    if (failed.length === 0 || this.#app.chats.current.isBusy) return;
    const prompt = buildFlowFixPrompt(failed);
    if (!prompt) return this.#say(tr("Báo cáo có vẻ chứa khóa bí mật nên app không gửi cho AI."));
    if (!(await this.#aiAnswers())) return this.#say(tr("Hãy kết nối AI trước khi nhờ sửa."), "connect", tr("Kết nối AI"));
    this.#repair = null;
    this.#go("build");
    const { current } = this.#app.chats;
    const before = current.messages.length;
    await this.#app.turns.runPrompt(prompt, "vibe", describeFlowFix(failed), { keepFlows: true });
    this.#repair = this.#app.chats.current.messages.slice(before).findLast((m) => m.role === "assistant" && (m.files?.length || m.changes?.length)) ?? null;
    this.refresh();
  }

  async #suggestTests(root: string): Promise<void> {
    if (!(await this.#aiAnswers())) return this.#say(tr("Hãy kết nối AI trước khi nhờ đề xuất."), "connect", tr("Kết nối AI"));
    const wishes = this.#app.chats.current.messages.filter((m) => m.role === "user").map((m) => m.text);
    const problem = await this.#flows.suggest(root, wishes, (instructions, prompt, signal) => this.#app.turns.writeText(instructions, prompt, signal));
    if (problem) this.#say(problem);
  }

  async #exportTests(root: string): Promise<void> {
    const flows = this.#flows.files.flatMap(({ flow }) => (flow ? [flow] : []));
    if (flows.length === 0) return;
    const release = this.#app.hooks.beginSaveSuppression();
    try {
      const created = await createProjectFiles([{ path: PLAYWRIGHT_FILE, content: exportPlaywright(flows, this.#preview.state.origin || "http://127.0.0.1:3000") }]);
      if (!created?.written.length && !created?.kept.length) return;
      this.#say(tr`Đã xuất ${flows.length} kịch bản vào ${PLAYWRIGHT_FILE}. Muốn chạy thì dự án cần có @playwright/test, app không tự thêm.`, "openExport", tr("Mở tệp"));
    } finally {
      release();
    }
  }

  /** The switch is one of the checks after applying, so both places show the same. */
  async #switchTestAgain(root: string): Promise<void> {
    const on = !this.#testsAgain;
    const state = this.#app.workspaceState;
    const config = readPostApplyConfig(state);
    if (on && !isPostApplyCheckEnabled()) await vscode.workspace.getConfiguration("vibecode").update("postApplyCheck", true, vscode.ConfigurationTarget.Global);
    await savePostApplyConfig(state, { commands: [], site: null, approvedScripts: readRootScripts(root), ...config, flows: on });
    this.refresh();
  }

  get #testsAgain(): boolean {
    return isPostApplyCheckEnabled() && readPostApplyConfig(this.#app.workspaceState)?.flows === true;
  }

  async #deleteTest(root: string, slug: string): Promise<void> {
    const file = flowFilePath(root, slug);
    if (!file) return;
    await vscode.workspace.fs.delete(vscode.Uri.file(file), { useTrash: true });
    this.#flows.look(root);
    this.#say(tr`Đã chuyển kịch bản ${slug} vào thùng rác.`);
  }

  #testsView(): StudioView["tests"] {
    const { files, form, drafts, suggesting } = this.#flows;
    const { stale } = this.#check.state;
    const stateOf = (file: FlowFile): TestState => {
      if (!file.flow) return "broken";
      if (this.#check.running === file.slug) return "running";
      const result = this.#check.resultOf(file);
      return !result ? "untried" : stale ? "stale" : result.state;
    };
    const items = files.map((file) => ({ slug: file.slug, title: file.flow?.title ?? `${file.slug}.yaml`, state: stateOf(file) }));
    const at = files.findIndex((file) => file.slug === this.#flows.open);
    const file = files[at];
    const result = file && this.#check.resultOf(file);
    return {
      items,
      open: file && this.#screen === "verify"
        ? {
            ...items[at],
            phone: file.flow?.viewport === "mobile",
            steps: file.flow ? stepsOf(file.flow).map(describeStep) : [],
            failedStep: result?.failedStep ?? -1,
            reason: file.error || result?.reason || "",
            expected: result?.expected ?? "",
            seen: result?.seen ?? "",
            errors: result?.errors ?? [],
            notes: result?.notes ?? [],
            picture: result?.picture ? readPicture(result.picture) : "",
          }
        : null,
      // A file that cannot be used was not tried, so the whole is not passed either.
      overall: overallState(this.#check.state.state, files.map((f) => this.#check.resultOf(f))),
      suggesting,
      drafts: drafts.map(({ id, flow }) => ({ id, title: flow.title, phone: flow.viewport === "mobile", steps: stepsOf(flow).map(describeStep) })),
      form,
      again: this.#testsAgain,
    };
  }

  /** Makes the project that this folder was opened for. Also called when the user begins to trust the folder. */
  async resume(): Promise<void> {
    const root = openRoot();
    const pending = this.#pending.peek(root);
    if (!pending || !root || this.#resuming) return;
    if (vscode.workspace.isTrusted === false) {
      this.#idea = pending.idea;
      if (pending.send) this.#unsent = { text: pending.idea, why: "trust" };
      return this.#say(tr("Hãy tin cậy thư mục này để app tạo dự án ở đây."), "trust", tr("Xem lựa chọn"));
    }
    this.#resuming = true;
    try {
      // First of all: after this nothing can make it a second time.
      await this.#pending.forget();
      this.#unsent = null;
      this.#notice = null;
      this.#name = pending.name || path.basename(root);
      await this.#save({ name: this.#name, screen: "build" });
      if (pending.starter) await this.#write(pending.starter);
      this.#go("build");
      if (pending.send) {
        this.#unsent = { text: pending.idea, why: "ai" };
        this.#sendUnsent();
      } else this.#setDraft(pending.idea);
      if (pending.starter === "online-shop" && !readSiteRules()) {
        this.#say(tr("Đã tạo cửa hàng. Cửa hàng ở Việt Nam cần thêm vài trang chính sách."), "shopRules", tr("Bật quy tắc cửa hàng"));
      }
    } finally {
      this.#resuming = false;
    }
  }

  /** The page with the choices about trust is in front of Studio, so Studio comes back. */
  async trusted(): Promise<void> {
    const waiting = this.hasWork || this.#unsent?.why === "trust";
    try {
      await this.resume();
      if (this.#unsent?.why === "trust") this.#sendUnsent();
    } catch (err) {
      this.#say(err instanceof Error ? err.message : String(err));
    }
    this.#look();
    if (!this.#panel) return;
    // In another editor, or while the user works outside Studio, only who came from here is brought back.
    if (!waiting && !this.#askedTrust && (!isStudioApp() || this.isAway)) return;
    this.#askedTrust = false;
    // Newer editors show that page in a window of its own over the others.
    await vscode.commands.executeCommand("workbench.action.closeModalEditor").then(undefined, () => undefined);
    await this.open();
  }

  async #write(id: unknown): Promise<void> {
    const root = openRoot();
    if (!isStarterId(id) || !root) return;
    // Not `#name`: that can be the next project by now.
    const name = this.#saved.name || path.basename(root);
    const release = this.#app.hooks.beginSaveSuppression();
    try {
      await createProjectFiles(buildStarterFiles(id, name, currentUiLanguage()));
    } finally {
      release();
    }
  }

  #setDraft(text: string): void {
    this.#draft = text;
    if (!this.#ready || !this.#panel) return;
    void this.#panel.webview.postMessage({ type: "message", text });
    this.#draft = "";
  }

  /** Away from Studio, to something that only the editor can show. */
  async #leaveFor(show: () => unknown): Promise<void> {
    await this.#save({ away: true });
    await this.#layout.leave();
    await show();
  }

  async #receive(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type ?? "");
    const value = typeof msg.value === "string" ? msg.value : "";
    const { chats, messages, agents } = this.#app;
    const root = openRoot();
    const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);
    switch (type) {
      case "ready":
        this.#ready = true;
        await this.#draw();
        if (this.#draft) this.#setDraft(this.#draft);
        return;
      case "go":
        if (isStudioScreen(msg.screen) && isProjectScreen(msg.screen) && root) this.#go(msg.screen);
        return;
      case "goHome":
        return this.#go("home");
      case "goBuild":
      case "backToProject":
        return this.#go(root ? "build" : "home");
      case "goVerify":
        return this.#go("verify");
      case "goLive":
        return this.#go("live");
      case "connect":
        return this.#go("connect");
      case "hideNotice":
        this.#notice = null;
        return this.refresh();
      case "start": {
        const idea = cleanIdea(value);
        if (!idea) return;
        if (holdsSecret(idea)) return this.#say(tr("Yêu cầu có vẻ chứa khóa bí mật. Hãy bỏ khóa ra rồi thử lại."));
        this.#idea = idea;
        this.#starter = matchStarter(idea);
        this.#name = guessProjectName(idea);
        this.#home ||= await projectsHome();
        this.#auto = true;
        this.#withAi = await this.#aiAnswers();
        return this.#go(this.#withAi ? "name" : "connect");
      }
      case "useTemplate":
        this.#withAi = false;
        return this.#go("name");
      case "openFolder": {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: tr("Mở thư mục") });
        const folder = picked?.[0]?.fsPath;
        if (!folder) return;
        await this.#keepIdeaFor(folder, cleanIdea(value));
        return void (await run("vscode.openFolder", vscode.Uri.file(folder), { forceNewWindow: !!root }));
      }
      case "openRecent": {
        const known = this.#recent.find((r) => r.path === msg.path);
        if (known) await run("vscode.openFolder", vscode.Uri.file(known.path), { forceNewWindow: !!root });
        return;
      }
      case "aiInstall":
      case "aiLogin":
      case "aiCheck":
      case "aiUse":
        if (type === "aiUse" && isApiAgentId(msg.ai)) {
          await this.#useSavedKey(msg.ai);
          return this.#afterAi();
        }
        if (!isCliAgentId(msg.ai)) return;
        if (type === "aiInstall" || type === "aiLogin") {
          this.#wanted = msg.ai;
          return type === "aiInstall" ? agents.install(msg.ai) : agents.login(msg.ai);
        }
        if (type === "aiCheck") return this.#checkAis([msg.ai]);
        await agents.chooseModel(msg.ai, "");
        return this.#afterAi();
      case "aiKey":
        this.#key = { open: true, busy: false, error: "" };
        return this.refresh();
      case "getKey":
        return void (await vscode.env.openExternal(vscode.Uri.parse(GEMINI_KEY_PAGE)));
      case "tryKey":
        return this.#tryKey(value.trim());
      case "editUnsent": {
        const waiting = this.#unsent;
        this.#unsent = null;
        if (this.hasWork) await this.#pending.forget();
        if (waiting) this.#setDraft(waiting.text);
        return this.refresh();
      }
      case "auto":
        await this.#app.projects.setAutoApply(root, !this.#app.projects.autoApplies(root));
        return this.#app.page.refresh();
      case "typed":
        if (msg.what === "name") this.#name = cleanName(value);
        if (msg.what === "siteName") this.#live.siteName = cleanName(value);
        return this.refresh();
      case "change":
        if (msg.what === "starter" && isStarterId(value)) this.#starter = value;
        if (msg.what === "stepAction") this.#flows.fill((msg.fields ?? {}) as Record<string, unknown>);
        if (msg.what === "auto") this.#auto = value === "true";
        if (msg.what === "provider" && isDeployProviderId(value)) {
          await setConfiguredDeployProvider(value);
          this.refresh();
          return this.#live.choose(root);
        }
        return this.refresh();
      case "otherPlace": {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: tr("Chọn nơi lưu dự án"), title: tr("Thư mục dự án sẽ nằm trong thư mục bạn chọn") });
        if (picked?.[0]) this.#home = picked[0].fsPath;
        return this.refresh();
      }
      case "create":
        return this.#create(cleanName(value));
      case "trust":
        this.#askedTrust = true;
        return void (await run("workbench.trust.manage"));
      case "shopRules":
        await saveSiteRules("ecommerce");
        return this.#say(tr("Đã bật quy tắc cửa hàng. Xem kết quả ở bước Lên mạng."));
      case "template": {
        const id = await this.#starters.pick();
        if (id) await this.#write(id);
        return this.#look();
      }
      case "send":
        return this.#send(value.trim());
      case "sendQueued":
      case "removeQueued":
        return messages.changeQueue(msg);
      case "stop":
        return chats.stop();
      case "apply": {
        const target = chats.current.messages[Number(msg.index)];
        if (target?.changes?.length) await chats.changes.applyChanges(chats.current, target, target.changes);
        else if (target?.files?.length) await chats.changes.applyFiles(chats.current, target, target.files);
        // An error of the page from before says nothing any more.
        if (root && target && chats.current.appliedPaths(target).size > 0) await this.#preview.repaired(root);
        return;
      }
      case "undo": {
        const target = chats.current.messages[Number(msg.index)];
        if (target && (await chats.undo(chats.current, target))) this.#look();
        return;
      }
      case "diff": {
        const target = chats.current.messages[Number(msg.index)];
        if (!target) return;
        const applied = chats.current.appliedPaths(target);
        const fileIndex = (target.changes ?? target.files ?? []).findIndex((file) => !applied.has(file.path));
        return this.#leaveFor(() => messages.diffFile({ msgIndex: msg.index, fileIndex }));
      }
      case "planYes":
      case "planNo":
        return chats.current.resolvePlan?.(type === "planYes" ? "approve" : "cancel");
      case "fullChat":
        return this.#leaveFor(() => run("vibecode.sidebarView.focus"));
      case "runPreview":
        await this.#preview.run();
        // The terminal of a server that works only takes room. After a failure it says why.
        if (isStudioApp() && this.#preview.state.state === "running") await run("workbench.action.closePanel");
        return;
      case "fixPreview":
        return this.#fixPreview();
      case "terminal":
        return void (await run("workbench.action.terminal.focus"));
      case "browser":
        if (this.#preview.state.origin) await vscode.env.openExternal(vscode.Uri.parse(this.#preview.state.origin));
        return;
      case "picked": {
        const place = readPicked(msg.element);
        if (place) this.#pointAt(place);
        return;
      }
      case "dropTarget":
        return this.#pointAt(null);
      case "cannotPick":
        return this.#say(tr("Trang này chưa chọn trực tiếp được. Hãy tả chỗ cần sửa bằng lời, hoặc xem trang trong trình duyệt."), "browser", tr("Mở trong trình duyệt"));
      case "toggleCode":
        this.#codeOpen = !this.#codeOpen;
        return this.refresh();
      case "openCode":
        this.#codeFile = String(msg.file ?? "");
        return this.refresh();
      case "editFile": {
        const file = String(msg.file ?? "");
        if (!root || !listProjectFiles(root).includes(file)) return;
        return this.#leaveFor(() => vscode.window.showTextDocument(vscode.Uri.joinPath(vscode.Uri.file(root), ...file.split("/"))));
      }
      case "runCheck":
        return this.#runTests();
      case "openTest":
        this.#flows.open = this.#flows.open === msg.slug ? "" : String(msg.slug ?? "");
        return this.refresh();
      case "newTest":
        return this.#flows.create();
      case "editTest":
        return this.#flows.edit(String(msg.slug ?? ""));
      case "deleteTest":
        return root ? this.#deleteTest(root, String(msg.slug ?? "")) : undefined;
      case "testFile": {
        const file = root && flowFilePath(root, String(msg.slug ?? ""));
        return file ? this.#leaveFor(() => vscode.window.showTextDocument(vscode.Uri.file(file))) : undefined;
      }
      case "addStep":
      case "removeStep":
      case "stepUp":
      case "saveTest":
        this.#flows.fill((msg.fields ?? {}) as Record<string, unknown>);
        if (type !== "saveTest") return this.#flows.changeStep(type === "addStep" ? "add" : type === "removeStep" ? "remove" : "up", String(msg.id ?? ""));
        if (root) this.#flows.saveForm(root);
        return;
      case "closeForm":
        return this.#flows.closeForm();
      case "suggestTests":
        return root ? this.#suggestTests(root) : undefined;
      case "stopSuggest":
        return this.#flows.stopAsking();
      case "editDraft":
        return this.#flows.editDraft(String(msg.id ?? ""));
      case "dropDraft":
        return this.#flows.dropDraft(String(msg.id ?? ""));
      case "saveDrafts":
        return root ? this.#flows.saveDrafts(root) : undefined;
      case "fixTests":
        return this.#fixTests();
      case "exportTests":
        return root ? this.#exportTests(root) : undefined;
      case "openExport":
        return root ? this.#leaveFor(() => vscode.window.showTextDocument(vscode.Uri.joinPath(vscode.Uri.file(root), ...PLAYWRIGHT_FILE.split("/")))) : undefined;
      case "testAgain":
        return root ? this.#switchTestAgain(root) : undefined;
      case "stopCheck":
        return this.#check.stop();
      case "deploy":
      case "deployTool":
      case "deployLogin":
      case "deployConfig":
        return this.#deploy(type, root);
      case "stopDeploy":
        return this.#live.stop();
      case "openOnline": {
        const url = this.#saved.online?.url;
        return url ? void (await vscode.env.openExternal(vscode.Uri.parse(url))) : undefined;
      }
      case "copyOnline":
        if (!this.#saved.online) return;
        await vscode.env.clipboard.writeText(this.#saved.online.url);
        return this.#say(tr("Đã chép địa chỉ trang."));
      case "openActions":
        return this.#live.actionsPage ? void (await vscode.env.openExternal(vscode.Uri.parse(this.#live.actionsPage))) : undefined;
      case "getNode":
        return void (await vscode.env.openExternal(vscode.Uri.parse("https://nodejs.org/")));
      case "getGit":
        return void (await vscode.env.openExternal(vscode.Uri.parse("https://git-scm.com/downloads")));
      case "toGithub":
        // The editor's own way: it asks for the account, the name and who can see it.
        await run("github.publish");
        return this.#live.lookAtTools(root);
      case "toGit":
        return this.#leaveFor(() => run("workbench.view.scm"));
      case "theme":
        return void (await run("workbench.action.toggleLightDarkThemes"));
      case "settings":
        return this.#leaveFor(() => run("vibecode.openSettings"));
      case "editor":
        return this.#leaveFor(() => undefined);
      case "tool":
        return this.#openTool(String(msg.tool ?? ""));
    }
  }

  async #deploy(type: string, root: string | undefined): Promise<void> {
    if (vscode.workspace.isTrusted === false) return this.#say(tr("Hãy xác nhận tin cậy thư mục này trước khi đưa lên mạng."), "trust", tr("Xem lựa chọn"));
    this.#notice = null;
    try {
      if (type === "deployTool") await this.#live.install(root);
      else if (type === "deployLogin") await this.#live.login(root);
      else if (type === "deployConfig") {
        await this.#live.config(() => this.#app.messages.deployInitConfig({ provider: getConfiguredDeployProvider(), name: this.#live.siteName }));
        await this.#live.lookAtTools(root);
      } else {
        await this.#live.deploy();
        // The terminal only takes room once it is known that the page is online.
        if (isStudioApp() && this.#live.isOnline) await vscode.commands.executeCommand("workbench.action.closePanel");
      }
    } catch (err) {
      return this.#say(err instanceof Error ? err.message : String(err), "terminal", tr("Xem chi tiết"));
    }
  }

  #openTool(tool: string): Promise<void> | undefined {
    const run = (command: string) => vscode.commands.executeCommand(command);
    const show: Readonly<Record<string, () => unknown>> = {
      team: () => run("vibecode.openTeamBoard"),
      feed: () => run("vibecode.openLiveFeed"),
      chat: () => run("vibecode.sidebarView.focus"),
      spec: async () => {
        await run("vibecode.sidebarView.focus");
        await this.#app.page.openTab("spec");
      },
      n8n: () => run("vibecode.n8nView.focus"),
      cron: () => run("vibecode.cronView.focus"),
      fde: () => run("vibecode.openFdeWorkbench"),
      editor: () => undefined,
      settings: () => run("vibecode.openSettings"),
    };
    return Object.hasOwn(show, tool) ? this.#leaveFor(show[tool]) : undefined;
  }

  #afterAi(): void {
    this.#withAi = true;
    this.#go(openRoot() ? "build" : this.#idea ? "name" : "home");
  }

  /** So that what was typed is still there in the window with the other folder. */
  async #keepIdeaFor(folder: string, idea: string): Promise<void> {
    if (!idea || holdsSecret(idea)) return;
    await this.#pending.keep({ idea, name: path.basename(folder), folder, starter: null, send: false, at: Date.now() });
  }

  async #create(name: string): Promise<void> {
    if (this.#creating) return;
    this.#name = name;
    if (!name) return this.#say(tr("Hãy đặt tên cho dự án."));
    this.#creating = true;
    this.#notice = null;
    this.refresh();
    try {
      this.#home ||= await projectsHome();
      const folder = folderFor(this.#home, name);
      try {
        makeFolder(folder);
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        return this.#say(tr`Chưa tạo được thư mục ở đây. Hãy chọn nơi khác. (${why})`, "otherPlace", tr("Chọn nơi khác"));
      }
      await this.#app.projects.add(folder, this.#auto);
      await this.#pending.keep({ idea: this.#idea, name, folder, starter: this.#withAi || !isStarterId(this.#starter) ? null : this.#starter, send: this.#withAi && this.#idea !== "", at: Date.now() });
      // A window with a project keeps it: an AI can be at work there.
      await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(folder), { forceNewWindow: openRoot() !== undefined });
      if (openRoot()) this.#go("build");
    } finally {
      this.#creating = false;
      this.refresh();
    }
  }

  /** `typed`: it comes from the message box, which is empty after that. */
  async #send(text: string, typed = true): Promise<void> {
    if (!text) return;
    const root = openRoot();
    if (!root) return this.#go("home");
    if (this.#app.chats.isFull) {
      if (!typed) this.#setDraft(text);
      return this.#say(tr`Đang có ${MAX_RUNNING_CHATS} cuộc trò chuyện cùng chạy. Hãy đợi hoặc dừng bớt một cuộc.`);
    }
    if (typed) void this.#panel?.webview.postMessage({ type: "message", text: "" });
    const why = vscode.workspace.isTrusted === false && this.#app.projects.isOurs(root) ? "trust" : (await this.#aiAnswers()) ? null : "ai";
    if (why) {
      // It stays in the chat with a button, and goes out by itself when the button has done its work.
      this.#unsent = { text: this.#unsent ? `${this.#unsent.text}\n\n${text}` : text, why };
      return this.refresh();
    }
    this.#notice = null;
    await this.#app.chats.attaching;
    await this.#app.chats.send(text, false);
  }

  /** A message is about one place. It waits with the message, so it is still there after an AI is connected. */
  #pointAt(place: Attachment | null): void {
    const { chats } = this.#app;
    const others = chats.current.attachments.filter((a) => a.kind !== "element");
    chats.current.attachments = place ? [...others, place] : others;
    chats.showAttachments(chats.current);
    this.refresh();
  }

  get #target(): StudioView["target"] {
    const place = this.#app.chats.current.attachments.find((a) => a.kind === "element");
    return place ? { id: place.id, name: place.name, suggestions: suggestionsFor(place.look) } : null;
  }

  #chatView(): StudioView["chat"] {
    const chat = this.#app.chats.current;
    const auto = this.#app.chats.permission === "accept";
    const rows = chat.messages.map((message, index): ChatRow => {
      const applied = chat.appliedPaths(message);
      return {
        index,
        role: message.role,
        about: message.attached?.join(", ") ?? "",
        html: message.role === "user" ? escapeHtml(message.text) : renderRichChatMarkdown(message.text),
        files: [...(message.files ?? []), ...(message.changes ?? [])].map((file) => ({ path: file.path, applied: applied.has(file.path), risky: auto && alwaysAsks(file.path) })),
      };
    });
    const undoIndex = chat.messages.findLastIndex((message) => chat.canUndo(message) && chat.appliedPaths(message).size > 0);
    const root = openRoot();
    return {
      rows,
      busy: chat.isBusy,
      steps: chat.progress,
      streamHtml: chat.streamText ? renderRichChatMarkdown(formatLiveStreamPreview(chat.streamText, currentUiLanguage())) : "",
      queued: chat.queue.map(({ id, text }) => ({ id, text })),
      // Dialogs of the editor are on screen by themselves, so they need nothing here.
      asks: chat.resolvePlan ? "plan" : chat.clarify || chat.pendingMeeting ? "other" : null,
      unsent: this.#unsent,
      undoIndex: undoIndex < 0 ? null : undoIndex,
      hint: !root || isEmptyFolder(root) ? tr("Dự án đang trống. Nhắn cho AI biết bạn muốn làm gì.") : tr("Dự án đã mở. Bạn thử bấm trên trang, rồi nhắn nếu muốn sửa gì, hoặc chỉ thẳng vào chỗ cần sửa."),
    };
  }

  async #aiRows(): Promise<AiRow[]> {
    const hints: Record<(typeof FIRST_AIS)[number], string> = {
      "claude-code": tr("Dùng gói Claude bạn đang có"),
      codex: tr("Dùng gói ChatGPT bạn đang có"),
      antigravity: tr("Dùng tài khoản Google bạn đang có"),
    };
    const saved = await this.#app.secrets.getConfiguredProviders();
    const keys = API_AGENT_IDS.filter((id) => id !== "api-custom" && saved.includes(providerOf(id)));
    const clis = FIRST_AIS.map((id): AiRow => {
      const known = this.#app.agents.statuses.find((s) => s.id === id);
      return { id, name: CLI_INFO[id].label, hint: hints[id], state: !known ? "checking" : !known.path ? "missing" : known.auth };
    });
    return [...clis, ...keys.map((id): AiRow => ({ id, name: labelOf(id), hint: tr("Dùng API key đã lưu trên máy này"), state: "ready" }))];
  }

  async #view(): Promise<StudioView> {
    const root = openRoot();
    const files = this.#codeOpen && root ? listProjectFiles(root) : [];
    const file = files.includes(this.#codeFile) ? this.#codeFile : "";
    return {
      screen: this.#screen,
      ownApp: isStudioApp(),
      projectName: (root && (this.#saved.name || path.basename(root))) || tr("Dự án mới"),
      hasFolder: root !== undefined,
      notice: this.#notice,
      idea: this.#idea,
      recent: this.#recent,
      aiReady: await this.#aiReady(),
      ais: this.#screen === "connect" ? await this.#aiRows() : [],
      name: this.#name,
      folder: this.#home && this.#screen === "name" ? folderFor(this.#home, this.#name) : "",
      starter: this.#starter,
      starters: listStarters(),
      withAi: this.#withAi,
      creating: this.#creating,
      key: this.#key,
      auto: this.#screen === "name" ? this.#auto : this.#app.projects.isOurs(root) && readAgentSettings().chatPermission === "ask" ? this.#app.projects.autoApplies(root) : null,
      chat: this.#chatView(),
      preview: this.#preview.state,
      target: this.#target,
      code: { open: this.#codeOpen, files, file, text: file && root ? readProjectFile(root, file) : null },
      check: this.#check.state,
      tests: this.#testsView(),
      live: this.#live.view(root, this.#saved.online),
    };
  }

  dispose(): void {
    clearTimeout(this.#timer);
    for (const end of this.#ends) end();
    this.#unwatch();
    this.#check.stop();
    this.#preview.dispose();
    // The page stays: the editor brings it back, in Zen Mode, with the next start.
    this.#panel = null;
  }
}
