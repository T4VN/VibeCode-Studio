import { buildStarterFiles, isDeployProviderId, isStarterId, listStarters } from "@vibecode/deployers";
import { escapeHtml, renderRichChatMarkdown, tr } from "@vibecode/studio-ui";
import path from "node:path";
import * as vscode from "vscode";
import { readAgentSettings } from "../agents/agent-controller.ts";
import { CLI_INFO } from "../agents/cli-locator.ts";
import { type CliAgentId, isCliAgentId } from "../agents/types.ts";
import { runDeployProviderLogin, runDeployProviderProd, setConfiguredDeployProvider, getConfiguredDeployProvider } from "../deploy-debug.ts";
import { createProjectFiles } from "../diff-apply.ts";
import { currentUiLanguage } from "../i18n.ts";
import type { LivePreview } from "../live-preview.ts";
import { ProjectStarters, isEmptyFolder } from "../project-starters.ts";
import type { AppParts } from "../sidebar-handlers/app-parts.ts";
import { getConfig } from "../sidebar-handlers/workspace-context.ts";
import { formatLiveStreamPreview } from "../sidebar-webview.ts";
import { readSiteRules, saveSiteRules } from "../site-rules.ts";
import { type StudioLayout, isStudioApp } from "./layout.ts";
import { PendingProjects, folderFor, makeFolder, projectsHome } from "./new-project.ts";
import { listProjectFiles, readProjectFile } from "./project-files.ts";
import { StudioCheck, StudioLive } from "./studio-check.ts";
import { StudioPreview } from "./studio-preview.ts";
import { type StudioScreen, cleanIdea, cleanName, guessProjectName, holdsSecret, isProjectScreen, isStudioScreen, matchStarter } from "./studio-state.ts";
import { buildStudioHtml, studioFacts, studioParts } from "./ui/shell.ts";
import type { AiRow, ChatRow, StudioView } from "./ui/view.ts";

export const STUDIO_VIEW_TYPE = "vibecode.studio";
const SAVED_KEY = "vibecode.studio.v1";
/** Files that a page or its check can depend on. */
const PROJECT_FILES = "**/*.{html,htm,css,scss,js,mjs,cjs,ts,jsx,tsx,vue,svelte,astro,json,php,svg,md}";
const NOT_PROJECT = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.vibecode|\.vscode|\.cloudflare|\.wrangler|\.vercel|\.netlify)\//;
const DRAW_MS = 40;
const MAX_RECENT = 5;
const FIRST_AIS = ["claude-code", "codex", "antigravity"] as const satisfies readonly CliAgentId[];

interface Saved {
  readonly screen?: StudioScreen;
  readonly name?: string;
  /** The user went to the full editor and stays there, also after a restart. */
  readonly away?: boolean;
}

const openRoot = (): string | undefined => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

/** One window for the whole way from a wish to a page online. It shows the chats and services that the app has anyway. */
export class StudioPanel implements vscode.Disposable {
  readonly #app: AppParts;
  readonly #layout: StudioLayout;
  readonly #preview: StudioPreview;
  readonly #check: StudioCheck;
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
  #aisChecked = false;
  #codeOpen = false;
  #codeFile = "";
  #timer: NodeJS.Timeout | undefined;
  #draft = "";
  #ready = false;

  constructor(app: AppParts, layout: StudioLayout, site: LivePreview, state: vscode.Memento) {
    this.#app = app;
    this.#layout = layout;
    const draw = (): void => this.refresh();
    this.#preview = new StudioPreview(site, draw);
    this.#check = new StudioCheck(draw);
    this.#live = new StudioLive(draw);
    this.#pending = new PendingProjects(state);
    this.#starters = new ProjectStarters(state);
    this.#ends.push(
      app.chats.listen(() => this.refresh()),
      site.onChange(() => this.#look()),
    );
  }

  /** Follows the files while the page is open. */
  #watch(): () => void {
    const watcher = vscode.workspace.createFileSystemWatcher(PROJECT_FILES);
    let later: NodeJS.Timeout | undefined;
    const changed = (uri: vscode.Uri): void => {
      if (NOT_PROJECT.test(vscode.workspace.asRelativePath(uri, false))) return;
      clearTimeout(later);
      later = setTimeout(() => {
        this.#check.projectChanged();
        this.#look();
        this.refresh();
      }, 300);
    };
    watcher.onDidChange(changed);
    watcher.onDidCreate(changed);
    watcher.onDidDelete(changed);
    return () => {
      clearTimeout(later);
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
    } else this.#panel.reveal(vscode.ViewColumn.One);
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
    if (this.#screen === "live") void this.#live.look();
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
    if (screen === "live") void this.#live.look().catch((err: unknown) => this.#say(String(err)));
    if (screen === "build") this.#look();
    if (screen === "connect") void this.#checkAis();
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

  async #checkAis(ids?: readonly CliAgentId[]): Promise<void> {
    await this.#app.agents.refreshStatuses(ids);
    this.#aisChecked = true;
    this.refresh();
  }

  async #aiReady(): Promise<boolean> {
    if (this.#app.agents.statuses.some((s) => Boolean(s.path) && s.auth === "signed-in")) return true;
    if ((await this.#app.secrets.getConfiguredProviders()).length) return true;
    // An AI on this computer needs no key.
    return readAgentSettings().engine === "api" && getConfig().provider === "custom";
  }

  /** Makes the project that this folder was opened for. Also called when the user begins to trust the folder. */
  async resume(): Promise<void> {
    const root = openRoot();
    const pending = this.#pending.peek(root);
    if (!pending || !root || this.#resuming) return;
    if (vscode.workspace.isTrusted === false) {
      this.#idea = pending.idea;
      return this.#say(tr("Hãy tin cậy thư mục này để app tạo dự án ở đây."), "trust", tr("Xem lựa chọn"));
    }
    this.#resuming = true;
    try {
      // First of all: after this nothing can make it a second time.
      await this.#pending.forget();
      this.#notice = null;
      this.#name = pending.name || path.basename(root);
      await this.#save({ name: this.#name, screen: "build" });
      if (pending.starter) await this.#write(pending.starter);
      else this.#setDraft(pending.idea);
      this.#go("build");
      if (pending.starter === "online-shop" && !readSiteRules()) {
        this.#say(tr("Đã tạo cửa hàng. Cửa hàng ở Việt Nam cần thêm vài trang chính sách."), "shopRules", tr("Bật quy tắc cửa hàng"));
      }
    } finally {
      this.#resuming = false;
    }
  }

  /** The page with the choices about trust is in front of Studio, so Studio comes back. */
  async trusted(): Promise<void> {
    const waiting = this.hasWork;
    try {
      await this.resume();
    } catch (err) {
      this.#say(err instanceof Error ? err.message : String(err));
    }
    if (!waiting || !this.#panel) return;
    // Newer editors show that page in a window of its own over the others.
    await vscode.commands.executeCommand("workbench.action.closeModalEditor").then(undefined, () => undefined);
    await this.open();
  }

  async #write(id: unknown): Promise<void> {
    if (!isStarterId(id)) return;
    const release = this.#app.hooks.beginSaveSuppression();
    try {
      await createProjectFiles(buildStarterFiles(id, this.#name, currentUiLanguage()));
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
        this.#withAi = await this.#aiReady();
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
        if (!isCliAgentId(msg.ai)) return;
        if (type === "aiInstall") return agents.install(msg.ai);
        if (type === "aiLogin") return agents.login(msg.ai);
        if (type === "aiCheck") return this.#checkAis([msg.ai]);
        await agents.chooseModel(msg.ai, "");
        return this.#afterAi();
      case "aiKey":
        await run("vibecode.configureApiKey");
        if (await this.#aiReady()) this.#afterAi();
        return;
      case "typed":
        if (msg.what === "name") this.#name = cleanName(value);
        return this.refresh();
      case "change":
        if (msg.what === "starter" && isStarterId(value)) this.#starter = value;
        if (msg.what === "provider" && isDeployProviderId(value)) {
          this.#live.started = false;
          await setConfiguredDeployProvider(value);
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
      case "browser":
        if (this.#preview.state.origin) await vscode.env.openExternal(vscode.Uri.parse(this.#preview.state.origin));
        return;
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
        if (root && this.#preview.state.origin) await this.#check.run(root, this.#preview.state.origin);
        return;
      case "stopCheck":
        return this.#check.stop();
      case "deploy":
        return this.#live.do(() => runDeployProviderProd(getConfiguredDeployProvider()));
      case "deployConfig":
        return this.#live.do(() => messages.deployInitConfig({ provider: getConfiguredDeployProvider() }));
      case "deployLogin":
        return runDeployProviderLogin(getConfiguredDeployProvider());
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
    await this.#pending.keep({ idea, name: path.basename(folder), folder, starter: null, at: Date.now() });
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
      await this.#pending.keep({ idea: this.#idea, name, folder, starter: this.#withAi || !isStarterId(this.#starter) ? null : this.#starter, at: Date.now() });
      // A window with a project keeps it: an AI can be at work there.
      await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(folder), { forceNewWindow: openRoot() !== undefined });
      if (openRoot()) this.#go("build");
    } finally {
      this.#creating = false;
      this.refresh();
    }
  }

  async #send(text: string): Promise<void> {
    if (!text) return;
    if (!openRoot()) return this.#go("home");
    if (!this.#aisChecked && !(await this.#aiReady())) await this.#checkAis();
    if (!(await this.#aiReady())) return this.#say(tr("Hãy kết nối AI trước khi nhắn. Chữ bạn gõ vẫn còn trong ô."), "connect", tr("Kết nối AI"));
    this.#notice = null;
    void this.#panel?.webview.postMessage({ type: "message", text: "" });
    await this.#app.chats.attaching;
    await this.#app.chats.send(text, false);
  }

  #chatView(): StudioView["chat"] {
    const chat = this.#app.chats.current;
    const rows = chat.messages.map((message, index): ChatRow => {
      const applied = chat.appliedPaths(message);
      return {
        index,
        role: message.role,
        html: message.role === "user" ? escapeHtml(message.text) : renderRichChatMarkdown(message.text),
        files: [...(message.files ?? []), ...(message.changes ?? [])].map((file) => ({ path: file.path, applied: applied.has(file.path) })),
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
      undoIndex: undoIndex < 0 ? null : undoIndex,
      hint: !root || isEmptyFolder(root) ? tr("Dự án đang trống. Nhắn cho AI biết bạn muốn làm gì.") : tr("Dự án đã mở. Bạn thử bấm trên trang, rồi nhắn nếu muốn sửa gì."),
    };
  }

  #aiRows(): AiRow[] {
    const hints: Record<(typeof FIRST_AIS)[number], string> = {
      "claude-code": tr("Dùng gói Claude bạn đang có"),
      codex: tr("Dùng gói ChatGPT bạn đang có"),
      antigravity: tr("Dùng tài khoản Google bạn đang có"),
    };
    return FIRST_AIS.map((id): AiRow => {
      const known = this.#app.agents.statuses.find((s) => s.id === id);
      return { id, name: CLI_INFO[id].label, hint: hints[id], state: !known ? "checking" : !known.path ? "missing" : known.auth };
    });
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
      ais: this.#aiRows(),
      name: this.#name,
      folder: this.#home && this.#screen === "name" ? folderFor(this.#home, this.#name) : "",
      starter: this.#starter,
      starters: listStarters(),
      withAi: this.#withAi,
      creating: this.#creating,
      chat: this.#chatView(),
      preview: this.#preview.state,
      code: { open: this.#codeOpen, files, file, text: file && root ? readProjectFile(root, file) : null },
      check: this.#check.state,
      live: this.#live.view(root),
    };
  }

  dispose(): void {
    clearTimeout(this.#timer);
    for (const end of this.#ends) end();
    this.#unwatch();
    this.#check.stop();
    // The page stays: the editor brings it back, in Zen Mode, with the next start.
    this.#panel = null;
  }
}
