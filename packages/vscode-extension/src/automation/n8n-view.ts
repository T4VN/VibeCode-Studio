import { scanFilesForLeakedSecrets, toSlug } from "@vibecode/deployers";
import { tr, uiLanguage } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { runInVibecodeTerminal } from "../deploy-debug.ts";
import type { VscodeSecretKeyStore } from "../secrets.ts";
import { escapeHtml, pageColorsCss, svgIcon } from "../webview-ui-kit.ts";
import {
  buildN8nDebugPrompt,
  buildN8nGeneratorPrompt,
  getLatestFailedN8nExecution,
  getN8nWorkflow,
  listN8nCredentialMetadata,
  listN8nWorkflows,
  N8nHttpError,
  n8nLinkKey,
  pushN8nWorkflow,
  readN8nKey,
  serializeN8nKey,
  setN8nWorkflowActive,
  updateN8nWorkflow,
  validateLocalWorkflowBeforePush,
  validateN8nBaseUrl,
  type N8nConnection,
  type N8nCredentialListOutcome,
  type N8nWorkflowLink,
  type N8nWorkflowLinkMap,
  type N8nWorkflowSummary,
} from "./n8n-client.ts";
import {
  buildN8nDockerRunCommand,
  buildN8nDockerStopCommand,
  buildN8nGlobalInstallCommand,
  buildN8nStartCommand,
  buildN8nStartEnv,
  buildNodeInstallCommand,
  checkN8nServerHealth,
  detectN8nLocalEnv,
  MIN_N8N_NODE_MAJOR,
  portOfUrl,
  type N8nLocalEnvStatus,
} from "./n8n-runtime.ts";
import { N8nWorkflowPreviewManager } from "./n8n-preview.ts";

const N8N_SECRET_KEY = "n8nApiKey";
const N8N_LINKS_KEY = "vibecode.n8nWorkflowLinks";
const DEFAULT_N8N_URL = "http://localhost:5678";
const HEALTH_POLL_MAX_ATTEMPTS = 12;
const HEALTH_POLL_INTERVAL_MS = 2500;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const N8N_RECIPES: readonly { readonly label: string; readonly goal: string }[] = [
  {
    label: "Báo giá BTC / Vàng → Telegram",
    goal: "Every 5 minutes schedule -> parallel HTTP Request nodes for BTC/USDT, Gold price, and USD/VND -> Merge -> Code node filtering price spike threshold or 08:00/17:00 summary -> send Telegram message",
  },
  {
    label: "Đơn hàng Form → Sheets + Telegram",
    goal: "n8n Form Trigger (customer name, phone, product, note) -> append row to Google Sheets -> send order notification to Telegram",
  },
  {
    label: "Chatbot AI trên n8n",
    goal: "When chat message received (Hosted Chat Trigger) -> AI Agent node with Buffer Window Memory and OpenAI-compatible Chat Model (works with BYOK or Ollama)",
  },
  {
    label: "Viết và đăng bài",
    goal: "Daily schedule -> AI writes SEO article -> generate cover image -> upload & publish to CMS/WordPress + notify Telegram",
  },
  {
    label: "Tổng hợp tin mới",
    goal: "Every 3 hours -> fetch RSS/news feeds -> deduplicate & AI summarize -> insert into database & send digest",
  },
];

interface LocalFile {
  readonly uri: vscode.Uri;
  readonly label: string;
}

export class VibecodeN8nViewProvider implements vscode.WebviewViewProvider {
  #view?: vscode.WebviewView;
  #workflows: N8nWorkflowSummary[] = [];
  /** Where the list came from. Its rows must never act on another server. */
  #listedFrom: N8nConnection | null = null;
  /** Only these files can be opened or uploaded from the page. */
  #localFiles: readonly LocalFile[] = [];
  #pollRun = 0;
  #envStatus: N8nLocalEnvStatus | null = null;
  #pollTimer: ReturnType<typeof setTimeout> | null = null;
  #statusMessage = "";
  #statusError = false;
  readonly #secrets: VscodeSecretKeyStore;
  readonly #runAgentPrompt: (prompt: string, shown: string) => Promise<void>;
  readonly #previews: N8nWorkflowPreviewManager;
  readonly #workspaceState?: vscode.Memento;
  #memoryLinks: N8nWorkflowLinkMap = {};

  constructor(
    secrets: VscodeSecretKeyStore,
    runAgentPrompt: (prompt: string, shown: string) => Promise<void>,
    workspaceState?: vscode.Memento,
  ) {
    this.#secrets = secrets;
    this.#runAgentPrompt = runAgentPrompt;
    this.#workspaceState = workspaceState;
    this.#previews = new N8nWorkflowPreviewManager({
      openN8nUrl: (url, external) => this.#openN8nUrl(url, external),
      pushFile: (uri) => this.#pushLocalWorkflowUri(uri),
      getBaseUrl: () => this.#getBaseUrl(),
      getLinkedWorkflow: (uri) => this.#getLinkForUri(uri),
      debugWorkflow: (id, name) => this.#debugWorkflowById(id, name),
      listCredentials: () => this.#listRemoteCredentialsSafe(),
    });
  }

  async #listRemoteCredentialsSafe(): Promise<N8nCredentialListOutcome | null> {
    const checkUrl = validateN8nBaseUrl(this.#getBaseUrl());
    if (!checkUrl.ok) return null;
    const apiKey = await this.#getApiKey(checkUrl.url);
    if (!apiKey) return null;
    try {
      return await listN8nCredentialMetadata(checkUrl.url, apiKey);
    } catch {
      return null;
    }
  }

  #readLinks(): N8nWorkflowLinkMap {
    return this.#workspaceState?.get<N8nWorkflowLinkMap>(N8N_LINKS_KEY) ?? this.#memoryLinks;
  }

  async #saveLink(baseUrl: string, relPath: string, link: N8nWorkflowLink): Promise<void> {
    const next: N8nWorkflowLinkMap = {
      ...this.#readLinks(),
      [n8nLinkKey(baseUrl, relPath)]: link,
    };
    this.#memoryLinks = next;
    await this.#workspaceState?.update(N8N_LINKS_KEY, next);
  }

  #relPathOf(uri: vscode.Uri): string {
    const folders = vscode.workspace.workspaceFolders?.length ?? 0;
    return vscode.workspace.asRelativePath(uri, folders > 1).replaceAll("\\", "/");
  }

  #getLinkForUri(uri: vscode.Uri): N8nWorkflowLink | null {
    const check = validateN8nBaseUrl(this.#getBaseUrl());
    if (!check.ok) return null;
    const links = this.#readLinks();
    return links[n8nLinkKey(check.url, this.#relPathOf(uri))] ?? null;
  }

  #findLocalFileByRemoteId(baseUrl: string, id: string): LocalFile | undefined {
    const links = this.#readLinks();
    const normUrl = baseUrl.trim().replace(/\/+$/, "");
    return this.#localFiles.find((f) => {
      const link = links[n8nLinkKey(normUrl, f.label)];
      return link?.id === id;
    });
  }

  async openPreview(uri: vscode.Uri): Promise<void> {
    await this.#previews.open(uri);
  }

  async refreshPreviews(uri?: vscode.Uri): Promise<void> {
    await this.#previews.refreshForUri(uri);
  }

  dispose(): void {
    this.#stopHealthPolling();
    this.#previews.dispose();
  }

  async #openN8nUrl(url: string, external = false): Promise<void> {
    if (external) {
      await vscode.env.openExternal(vscode.Uri.parse(url));
      return;
    }
    try {
      await vscode.commands.executeCommand("simpleBrowser.show", url);
    } catch {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.#view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    if (typeof webviewView.onDidDispose === "function") {
      webviewView.onDidDispose(() => {
        this.#stopHealthPolling();
      });
    }
    webviewView.webview.onDidReceiveMessage((msg) => {
      this.#handleMessage(msg as Record<string, unknown>).catch((err: unknown) => {
        this.#statusMessage = err instanceof Error ? err.message : String(err);
        this.#statusError = true;
        void this.refresh();
      });
    });
    void this.refresh();
    void this.#refreshEnvStatus();
  }

  #getBaseUrl(): string {
    return (
      vscode.workspace.getConfiguration("vibecode").get<string>("n8n.baseUrl")?.trim() ||
      DEFAULT_N8N_URL
    );
  }

  #getLocalN8nUrl(): string {
    const baseUrl = this.#getBaseUrl();
    try {
      const parsed = new URL(baseUrl);
      if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
        return parsed.origin;
      }
    } catch {
      // Fall back to default localhost URL
    }
    return DEFAULT_N8N_URL;
  }

  async #refreshEnvStatus(): Promise<N8nLocalEnvStatus> {
    const status = await detectN8nLocalEnv(this.#getLocalN8nUrl());
    this.#envStatus = status;
    await this.refresh();
    return status;
  }

  #stopHealthPolling(): void {
    this.#pollRun++; // A check that is still waiting for its answer must not start the next one.
    if (this.#pollTimer !== null) {
      clearTimeout(this.#pollTimer);
      this.#pollTimer = null;
    }
  }

  #startHealthPolling(): void {
    this.#stopHealthPolling();
    const run = this.#pollRun;
    let attempts = 0;
    const pollNext = () => {
      const timer = setTimeout(async () => {
        this.#pollTimer = null;
        attempts += 1;
        const localUrl = this.#getLocalN8nUrl();
        const env = await detectN8nLocalEnv(localUrl);
        if (run !== this.#pollRun) return;
        this.#envStatus = env;
        if (env.serverRunning) {
          this.#stopHealthPolling();
          this.#statusMessage = tr`n8n đang chạy tại ${localUrl}.`;
          this.#statusError = false;
          await this.refresh();
          void this.#openN8nUrl(localUrl);
          void vscode.window
            .showInformationMessage(tr`n8n đang chạy tại ${localUrl}.`, tr("Mở ngoài trình duyệt"))
            .then((choice) => {
              if (choice === tr("Mở ngoài trình duyệt")) {
                void this.#openN8nUrl(localUrl, true);
              }
            });
          return;
        }
        if (attempts < HEALTH_POLL_MAX_ATTEMPTS) {
          pollNext();
        } else {
          await this.refresh();
        }
      }, HEALTH_POLL_INTERVAL_MS);
      timer.unref?.();
      this.#pollTimer = timer;
    };
    pollNext();
  }

  #recheckOnTerminalClose(terminal: vscode.Terminal): void {
    if (typeof vscode.window.onDidCloseTerminal !== "function") return;
    const subscription = vscode.window.onDidCloseTerminal((closed) => {
      if (closed !== terminal) return;
      subscription.dispose();
      void this.#refreshEnvStatus();
    });
  }

  #launchManagedSetupTerminal(terminalName: string, command: string): void {
    const windows = process.platform === "win32";
    const terminal = vscode.window.createTerminal({
      name: terminalName,
      ...(windows
        ? { shellPath: "powershell.exe", shellArgs: ["-NoProfile"] }
        : { shellPath: "/bin/bash" }),
    });
    this.#recheckOnTerminalClose(terminal);
    terminal.show();
    const wrappedCommand = windows
      ? tr`${command}; Write-Host ''; Write-Host 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; Read-Host; exit`
      : tr`${command}; echo ''; read -r -p 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; exit`;
    terminal.sendText(wrappedCommand, true);
  }

  async #scanWorkspaceWorkflows(): Promise<LocalFile[]> {
    const folders = vscode.workspace.workspaceFolders?.length ?? 0;
    if (folders === 0) return [];
    const uris = await vscode.workspace.findFiles("**/*.n8n.json", "**/node_modules/**", 20);
    return uris
      .map((uri) => ({ uri, label: vscode.workspace.asRelativePath(uri, folders > 1) }))
      .sort((a, b) => (a.label < b.label ? -1 : 1));
  }

  /** The key is only given out for the address it was saved for. */
  async #getApiKey(url: string): Promise<string | null> {
    return readN8nKey(await this.#secrets.getNamedSecret(N8N_SECRET_KEY), url);
  }

  /** The server of the rows on the page, or null when the settings point somewhere else by now. */
  async #getListedConnection(): Promise<N8nConnection | null> {
    const listed = this.#listedFrom;
    const check = validateN8nBaseUrl(this.#getBaseUrl());
    if (listed && check.ok && check.url === listed.url && (await this.#getApiKey(check.url)) === listed.apiKey) return listed;
    this.#forgetWorkflows();
    this.#statusMessage = tr("Địa chỉ hoặc API key đã đổi. Hãy tải lại danh sách quy trình.");
    this.#statusError = true;
    await this.refresh();
    return null;
  }

  #forgetWorkflows(): void {
    this.#workflows = [];
    this.#listedFrom = null;
  }

  /** For after a change that n8n already accepted: a list that does not load must not look like a failed change. */
  async #refreshAfterChange(done: string): Promise<void> {
    this.#statusError = false;
    try {
      await this.#refreshRemoteWorkflows();
      if (this.#statusError) return;
      this.#statusMessage = done;
    } catch {
      this.#statusMessage = tr`${done} Chưa tải lại được danh sách quy trình.`;
    }
    this.#statusError = false;
    await this.refresh();
  }

  async refresh(): Promise<void> {
    if (!this.#view) return;
    const baseUrl = this.#getBaseUrl();
    const checkUrl = validateN8nBaseUrl(baseUrl);
    const hasApiKey = checkUrl.ok && (await this.#getApiKey(checkUrl.url)) !== null;
    const hasFolder = Boolean(vscode.workspace.workspaceFolders?.length);
    const localFiles = await this.#scanWorkspaceWorkflows();
    this.#localFiles = localFiles;
    this.#view.webview.html = this.#buildHtml({
      baseUrl,
      localUrl: this.#getLocalN8nUrl(),
      hasApiKey,
      hasFolder,
      localFiles,
    });
  }

  async #refreshRemoteWorkflows(): Promise<void> {
    const checkUrl = validateN8nBaseUrl(this.#getBaseUrl());
    if (!checkUrl.ok) {
      this.#statusMessage = checkUrl.error;
      this.#statusError = true;
      await this.refresh();
      return;
    }
    const apiKey = await this.#getApiKey(checkUrl.url);
    if (!apiKey) {
      this.#statusMessage = tr("Hãy nhập API key cho địa chỉ n8n này trước.");
      this.#statusError = true;
      await this.refresh();
      return;
    }
    const workflows = await listN8nWorkflows(checkUrl.url, apiKey);
    // The settings can change while the answer is on its way.
    const now = validateN8nBaseUrl(this.#getBaseUrl());
    if (!now.ok || now.url !== checkUrl.url || (await this.#getApiKey(now.url)) !== apiKey) return;
    this.#workflows = workflows;
    this.#listedFrom = { url: checkUrl.url, apiKey };
    this.#statusMessage = tr`Đã kết nối, có ${this.#workflows.length} quy trình.`;
    this.#statusError = false;
    await this.refresh();
  }

  async #handleMessage(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    switch (type) {
      case "saveUrl": {
        const raw = typeof msg.url === "string" ? msg.url : "";
        const check = validateN8nBaseUrl(raw);
        if (!check.ok) {
          this.#statusMessage = check.error;
          this.#statusError = true;
          await this.refresh();
          return;
        }
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("n8n.baseUrl", check.url, vscode.ConfigurationTarget.Global);
        if (this.#listedFrom?.url !== check.url) this.#forgetWorkflows();
        this.#statusMessage = (await this.#getApiKey(check.url))
          ? tr`Đã lưu địa chỉ ${check.url}.`
          : tr`Đã lưu địa chỉ ${check.url}. Hãy nhập API key của địa chỉ này.`;
        this.#statusError = false;
        await this.refresh();
        void this.#refreshEnvStatus();
        return;
      }
      case "setApiKey": {
        const checkUrl = validateN8nBaseUrl(this.#getBaseUrl());
        if (!checkUrl.ok) throw new Error(checkUrl.error);
        const key = await vscode.window.showInputBox({
          prompt: tr`Nhập API key của ${checkUrl.url}. Key được lưu trong kho khóa của hệ điều hành và chỉ gửi tới địa chỉ này. Để trống để xóa.`,
          password: true,
          ignoreFocusOut: true,
        });
        if (key === undefined) return;
        const apiKey = key.trim();
        await this.#secrets.setNamedSecret(N8N_SECRET_KEY, apiKey ? serializeN8nKey({ url: checkUrl.url, apiKey }) : "");
        this.#forgetWorkflows();
        this.#statusMessage = key.trim() ? tr("Đã lưu API key.") : tr("Đã xóa API key.");
        this.#statusError = false;
        await this.refresh();
        return;
      }
      case "openApiKeySettings": {
        const check = validateN8nBaseUrl(this.#getBaseUrl());
        if (!check.ok) {
          this.#statusMessage = check.error;
          this.#statusError = true;
          await this.refresh();
          return;
        }
        await this.#openN8nUrl(`${check.url}/settings/api`);
        return;
      }
      case "checkEnv": {
        this.#statusMessage = tr("Đang kiểm tra máy của bạn…");
        this.#statusError = false;
        await this.#refreshEnvStatus();
        const env = this.#envStatus;
        this.#statusMessage = env?.serverRunning
          ? tr`n8n đang chạy tại ${this.#getLocalN8nUrl()}.`
          : env?.n8nVersion
            ? tr`Máy đã cài n8n ${env.n8nVersion}.`
            : env?.nodeSupported
              ? tr`Máy có Node.js ${env.nodeVersion}, chưa cài n8n.`
              : env?.dockerAvailable
                ? tr("Máy có Docker.")
                : tr`Máy chưa có Node.js ${MIN_N8N_NODE_MAJOR} trở lên hoặc Docker.`;
        await this.refresh();
        return;
      }
      case "installNode": {
        const { command, fallbackUrl } = buildNodeInstallCommand(process.platform);
        const answer = await vscode.window.showInformationMessage(
          tr("Cài Node.js?"),
          {
            modal: true,
            detail: tr`App sẽ chạy lệnh này trong terminal:\n\n${command}\n\nCài xong, nếu app chưa nhận ra Node.js thì hãy mở lại Vibecode.`,
          },
          tr("Cài"),
          tr("Tải từ nodejs.org"),
        );
        if (answer === tr("Tải từ nodejs.org")) {
          await vscode.env.openExternal(vscode.Uri.parse(fallbackUrl));
          return;
        }
        if (answer !== tr("Cài")) return;
        this.#launchManagedSetupTerminal(tr("Cài Node.js LTS"), command);
        this.#statusMessage = tr("Đang cài Node.js trong terminal…");
        this.#statusError = false;
        await this.refresh();
        return;
      }
      case "openNodeDownload": {
        const { fallbackUrl } = buildNodeInstallCommand(process.platform);
        await vscode.env.openExternal(vscode.Uri.parse(fallbackUrl));
        return;
      }
      case "installN8n": {
        const command = buildN8nGlobalInstallCommand();
        const answer = await vscode.window.showInformationMessage(
          tr("Cài hoặc cập nhật n8n?"),
          {
            modal: true,
            detail: tr`App sẽ tải bản n8n chính thức về máy bằng lệnh:\n\n${command}`,
          },
          tr("Cài"),
        );
        if (answer !== tr("Cài")) return;
        this.#launchManagedSetupTerminal("Install n8n CLI", command);
        this.#statusMessage = tr("Đang cài n8n trong terminal…");
        this.#statusError = false;
        await this.refresh();
        return;
      }
      case "refreshWorkflows": {
        await this.#refreshRemoteWorkflows();
        return;
      }
      case "startLocalN8n": {
        const hasGlobalN8n = Boolean(this.#envStatus?.n8nVersion);
        const command = buildN8nStartCommand(hasGlobalN8n);
        runInVibecodeTerminal("Vibecode n8n (Local)", command, {
          env: buildN8nStartEnv(portOfUrl(this.#getLocalN8nUrl()), this.#envStatus?.n8nPath ?? null),
        });
        this.#statusMessage = tr`Đang mở n8n tại ${this.#getLocalN8nUrl()}…`;
        this.#statusError = false;
        this.#startHealthPolling();
        await this.refresh();
        return;
      }
      case "startDockerN8n": {
        const env = await this.#refreshEnvStatus();
        const port = portOfUrl(this.#getLocalN8nUrl());
        const otherPort = env.dockerPort !== null && env.dockerPort !== port;
        const recreate = env.dockerExposed || otherPort;
        if (recreate && !env.dockerDataInVolume) {
          throw new Error(
            tr("Container vibecode-n8n cần tạo lại, nhưng dữ liệu của nó không nằm trong volume vibecode_n8n_data nên app không xóa. Hãy xuất quy trình ra tệp, tự xóa container rồi thử lại."),
          );
        }
        const command = buildN8nDockerRunCommand(process.platform, recreate, port);
        const recreateNote = recreate
          ? tr`Container cũ ${env.dockerExposed ? tr("cho cả mạng truy cập") : tr`dùng cổng ${env.dockerPort}`}, nên app sẽ xóa và tạo lại nó. Dữ liệu trong volume giữ nguyên. `
          : "";
        const answer = await vscode.window.showInformationMessage(
          tr("Chạy n8n bằng Docker?"),
          {
            modal: true,
            detail: tr`${recreateNote}n8n sẽ chạy nền ở cổng ${port}, chỉ máy này mở được, cho tới khi bạn dừng. Dữ liệu nằm trong volume vibecode_n8n_data. Lệnh sẽ chạy:\n\n${command}`,
          },
          tr("Chạy"),
        );
        if (answer !== tr("Chạy")) return;
        this.#launchManagedSetupTerminal("Vibecode n8n (Docker)", command);
        this.#statusMessage = tr("Đang mở n8n bằng Docker…");
        this.#statusError = false;
        this.#startHealthPolling();
        await this.refresh();
        return;
      }
      case "stopDockerN8n": {
        this.#stopHealthPolling();
        const command = buildN8nDockerStopCommand();
        this.#launchManagedSetupTerminal(tr("Dừng n8n (Docker)"), command);
        this.#statusMessage = tr("Đang dừng n8n trong Docker…");
        this.#statusError = false;
        await this.refresh();
        return;
      }
      case "openN8nUi": {
        const check = validateN8nBaseUrl(this.#getBaseUrl());
        if (!check.ok) {
          this.#statusMessage = check.error;
          this.#statusError = true;
          await this.refresh();
          return;
        }
        let isLoopback = false;
        try {
          isLoopback = LOOPBACK_HOSTS.has(new URL(check.url).hostname.toLowerCase());
        } catch {
          isLoopback = false;
        }
        if (isLoopback && this.#envStatus?.serverRunning !== true) {
          const running = await checkN8nServerHealth(check.url);
          if (!running) {
            this.#statusMessage = tr`n8n chưa chạy tại ${check.url}. Hãy khởi động n8n ở mục Kết nối n8n trước rồi bấm Mở n8n.`;
            this.#statusError = true;
            await this.refresh();
            return;
          }
          if (this.#envStatus) {
            this.#envStatus = { ...this.#envStatus, serverRunning: true };
          }
        }
        await this.#openN8nUrl(check.url);
        this.#statusMessage = tr`Đã mở n8n trong khung bên phải (${check.url}).`;
        this.#statusError = false;
        await this.refresh();
        return;
      }
      case "openN8nExternal": {
        const check = validateN8nBaseUrl(this.#getBaseUrl());
        if (!check.ok) {
          this.#statusMessage = check.error;
          this.#statusError = true;
          await this.refresh();
          return;
        }
        await this.#openN8nUrl(check.url, true);
        return;
      }
      case "openFolder": {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: false,
          canSelectFolders: true,
          canSelectMany: false,
          openLabel: tr("Mở thư mục"),
        });
        if (picked?.[0]) {
          await vscode.commands.executeCommand("vscode.openFolder", picked[0], false);
        }
        return;
      }
      case "generateWorkflow": {
        const goal = typeof msg.goal === "string" ? msg.goal.trim() : "";
        if (!goal) return;
        await this.#runAgentPrompt(buildN8nGeneratorPrompt(goal), tr`Tạo quy trình n8n: ${goal}`);
        return;
      }
      case "openFile": {
        const uri = this.#localFiles.find((f) => f.uri.toString() === msg.file)?.uri;
        if (!uri) return;
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
        return;
      }
      case "previewFile": {
        const uri = this.#localFiles.find((f) => f.uri.toString() === msg.file)?.uri;
        if (!uri) return;
        await this.#previews.open(uri);
        return;
      }
      case "pushFile": {
        const uri = this.#localFiles.find((f) => f.uri.toString() === msg.file)?.uri;
        if (!uri) return;
        const result = await this.#pushLocalWorkflowUri(uri);
        if (!result.ok) {
          this.#statusMessage = result.error;
          this.#statusError = true;
          await this.refresh();
        }
        return;
      }
      case "toggleWorkflow": {
        const id = typeof msg.id === "string" ? msg.id : "";
        const active = msg.active === true;
        if (!id) return;
        const server = await this.#getListedConnection();
        if (!server) return;
        await setN8nWorkflowActive(server.url, server.apiKey, id, !active);
        this.#workflows = this.#workflows.map((w) => (w.id === id ? { ...w, active: !active } : w));
        await this.#refreshAfterChange(active ? tr("Đã tắt quy trình.") : tr("Đã bật quy trình."));
        return;
      }
      case "openWorkflow": {
        const id = typeof msg.id === "string" ? msg.id : "";
        const server = id ? await this.#getListedConnection() : null;
        if (!server) return;
        await this.#openN8nUrl(`${server.url}/workflow/${encodeURIComponent(id)}`);
        return;
      }
      case "pullWorkflow": {
        const id = typeof msg.id === "string" ? msg.id : "";
        if (!id) return;
        await this.#pullRemoteWorkflow(id);
        return;
      }
      case "debugWorkflow": {
        const id = typeof msg.id === "string" ? msg.id : "";
        if (!id) return;
        const wfName = this.#workflows.find((w) => w.id === id)?.name || `#${id}`;
        const note = await this.#debugWorkflowById(id, wfName);
        if (note) {
          this.#statusMessage = note;
          this.#statusError = false;
          await this.refresh();
        }
        return;
      }
    }
  }

  async #pullRemoteWorkflow(id: string): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      this.#statusMessage = tr("Mở thư mục dự án để tạo và lưu quy trình.");
      this.#statusError = true;
      await this.refresh();
      return;
    }
    const server = await this.#getListedConnection();
    if (!server) return;

    const pulled = await getN8nWorkflow(server.url, server.apiKey, id);
    const formatted = `${JSON.stringify(pulled.payload, null, 2)}\n`;
    const mapped = this.#findLocalFileByRemoteId(server.url, id);
    const relPath = mapped ? mapped.label : `workflows/${toSlug(pulled.name, 40) || `workflow-${id}`}.n8n.json`;
    const findings = scanFilesForLeakedSecrets([{ path: relPath, content: formatted }]);
    if (findings.length > 0) {
      this.#statusMessage = tr`Không lưu quy trình vì phát hiện khóa bí mật: ${findings[0]}`;
      this.#statusError = true;
      await this.refresh();
      return;
    }

    const targetUri = mapped ? mapped.uri : vscode.Uri.joinPath(folder.uri, ...relPath.split("/"));
    let exists = false;
    try {
      await vscode.workspace.fs.stat(targetUri);
      exists = true;
    } catch {
      exists = false;
    }
    if (exists) {
      const answer = await vscode.window.showInformationMessage(
        tr("Ghi đè tệp quy trình?"),
        { modal: true, detail: tr`Tệp ${relPath} đã tồn tại. Thay bằng bản mới nhất trên n8n?` },
        tr("Ghi đè"),
      );
      if (answer !== tr("Ghi đè")) return;
    }

    const lastSlash = relPath.lastIndexOf("/");
    if (lastSlash > 0) {
      await vscode.workspace.fs.createDirectory(
        vscode.Uri.joinPath(folder.uri, ...relPath.slice(0, lastSlash).split("/")),
      );
    }
    await vscode.workspace.fs.writeFile(targetUri, new TextEncoder().encode(formatted));
    await this.#saveLink(server.url, relPath, { id: pulled.id, name: pulled.name });
    this.#statusMessage = tr`Đã kéo "${pulled.name}" về ${relPath}.`;
    this.#statusError = false;
    await this.refresh();
    await this.#previews.refreshForUri(targetUri);
  }

  async #debugWorkflowById(id: string, wfName: string): Promise<string | null> {
    const checkUrl = validateN8nBaseUrl(this.#getBaseUrl());
    if (!checkUrl.ok) return checkUrl.error;
    const apiKey = await this.#getApiKey(checkUrl.url);
    if (!apiKey) {
      return tr("Hãy nhập API key cho địa chỉ n8n này trước.");
    }
    const execErr = await getLatestFailedN8nExecution(checkUrl.url, apiKey, id);
    if (!execErr) {
      return tr("Quy trình này chưa có lần chạy lỗi nào trên n8n.");
    }
    const mapped = this.#findLocalFileByRemoteId(checkUrl.url, id);
    let workflowJson: string | undefined;
    if (mapped) {
      try {
        workflowJson = new TextDecoder().decode(await vscode.workspace.fs.readFile(mapped.uri));
      } catch {
        workflowJson = undefined;
      }
    }
    const prompt = buildN8nDebugPrompt({
      workflowName: wfName,
      workflowId: id,
      filePath: mapped?.label,
      error: execErr,
      workflowJson,
    });
    await this.#runAgentPrompt(prompt, tr`Sửa lỗi quy trình n8n: ${wfName}`);
    return null;
  }

  async #pushLocalWorkflowUri(
    uri: vscode.Uri,
  ): Promise<{ ok: true; id: string; name: string; baseUrl: string; updated: boolean } | { ok: false; error: string }> {
    const checkUrl = validateN8nBaseUrl(this.#getBaseUrl());
    if (!checkUrl.ok) return { ok: false, error: checkUrl.error };
    const apiKey = await this.#getApiKey(checkUrl.url);
    if (!apiKey) {
      return { ok: false, error: tr("Hãy nhập API key cho địa chỉ n8n này trước khi đưa quy trình lên.") };
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const rawText = new TextDecoder().decode(bytes);
      const relPath = this.#relPathOf(uri);
      const validated = validateLocalWorkflowBeforePush(relPath, rawText);
      if (!validated.ok) return { ok: false, error: validated.error };
      const existing = this.#getLinkForUri(uri);
      let saved: N8nWorkflowSummary;
      let updated = false;
      if (existing) {
        try {
          saved = await updateN8nWorkflow(checkUrl.url, apiKey, existing.id, validated.payload);
          updated = true;
        } catch (err) {
          if (err instanceof N8nHttpError && err.status === 404) {
            saved = await pushN8nWorkflow(checkUrl.url, apiKey, validated.payload, fetch, relPath);
          } else {
            throw err;
          }
        }
      } else {
        saved = await pushN8nWorkflow(checkUrl.url, apiKey, validated.payload, fetch, relPath);
      }
      await this.#saveLink(checkUrl.url, relPath, { id: saved.id, name: saved.name });
      await this.#refreshAfterChange(
        updated ? tr`Đã cập nhật "${saved.name}" trên n8n.` : tr`Đã đưa "${saved.name}" lên n8n.`,
      );
      return { ok: true, id: saved.id, name: saved.name, baseUrl: checkUrl.url, updated };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  #buildLocalSetupBoxHtml(localUrl: string): string {
    const env = this.#envStatus;
    let hostLabel = "localhost:5678";
    try {
      hostLabel = new URL(localUrl).host;
    } catch {
      // Keep default label
    }

    if (env === null) {
      return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <button type="button" class="vb-btn-sm" data-action="checkEnv">${tr("Kiểm tra lại")}</button>
        </div>
        <div class="vb-muted">${tr("Đang kiểm tra máy của bạn…")}</div>
      </div>`;
    }

    if (env.serverRunning) {
      const isExposed = Boolean(env.dockerContainerRunning && env.dockerExposed);
      return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <span class="vb-pill-running"><span class="vb-live-dot" aria-hidden="true"></span><span>${tr("Đang chạy")}</span></span>
        </div>
        <div class="vb-muted">${tr("Địa chỉ:")} <code>${escapeHtml(hostLabel)}</code>${env.dockerContainerRunning ? " (Docker)" : ""}</div>
        <button type="button" class="vb-btn${isExposed ? "" : " vb-btn-primary"}" data-action="openN8nUi">${svgIcon("globe", 13)}<span>${tr("Mở n8n")}</span></button>
        ${
          isExposed
            ? `<div class="vb-warn-note">${svgIcon("alert", 13)}<span>${tr("Máy khác trong mạng cũng mở được n8n này. Hãy tạo lại để chỉ máy này dùng, dữ liệu vẫn giữ.")}</span></div>
               <button type="button" class="vb-btn vb-btn-primary" data-action="startDockerN8n">${svgIcon("refresh", 13)}<span>${tr("Tạo lại cho an toàn")}</span></button>`
            : ""
        }
        ${
          env.dockerContainerRunning
            ? `<button type="button" class="vb-btn" data-action="stopDockerN8n">${svgIcon("stop", 13)}<span>${tr("Dừng Docker")}</span></button>`
            : ""
        }
      </div>`;
    }

    const dockerBtn = env.dockerAvailable
      ? `<button type="button" class="vb-btn" data-action="startDockerN8n">${svgIcon("layers", 13)}<span>${tr("Chạy nền bằng Docker")}</span></button>`
      : "";

    if (!env.nodeSupported && !env.dockerAvailable) {
      return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <button type="button" class="vb-btn-sm" data-action="checkEnv">${tr("Kiểm tra lại")}</button>
        </div>
        <div class="vb-muted">${tr("Cần Node.js")} ${MIN_N8N_NODE_MAJOR} ${tr("trở lên hoặc Docker để chạy n8n.")}${env.nodeVersion ? tr` Máy đang có ${escapeHtml(env.nodeVersion)}.` : ""}</div>
        <button type="button" class="vb-btn vb-btn-primary" data-action="installNode">${svgIcon("plus", 13)}<span>${tr("Cài Node.js")}</span></button>
        <button type="button" class="vb-btn" data-action="openNodeDownload">${svgIcon("globe", 13)}<span>${tr("Tải từ nodejs.org")}</span></button>
      </div>`;
    }

    if (env.nodeSupported && !env.n8nVersion) {
      return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <button type="button" class="vb-btn-sm" data-action="checkEnv">${tr("Kiểm tra lại")}</button>
        </div>
        <div class="vb-muted">${tr("Đã có Node.js, chưa cài n8n.")}</div>
        <button type="button" class="vb-btn vb-btn-primary" data-action="installN8n">${svgIcon("plus", 13)}<span>${tr("Cài n8n")}</span></button>
        <button type="button" class="vb-btn" data-action="startLocalN8n">${svgIcon("play", 13)}<span>${tr("Chạy thử, không cài")}</span></button>
        ${dockerBtn}
      </div>`;
    }

    if (env.n8nVersion) {
      return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <button type="button" class="vb-btn-sm" data-action="checkEnv">${tr("Kiểm tra lại")}</button>
        </div>
        <div class="vb-muted">${tr("Đã cài n8n")} ${escapeHtml(env.n8nVersion)}${tr(", chưa chạy.")}</div>
        <div class="vb-grid-2">
          <button type="button" class="vb-btn vb-btn-primary" data-action="startLocalN8n">${svgIcon("play", 13)}<span>${tr("Chạy n8n")}</span></button>
          <button type="button" class="vb-btn" data-action="installN8n">${svgIcon("refresh", 13)}<span>${tr("Cập nhật")}</span></button>
        </div>
        ${dockerBtn}
      </div>`;
    }

    // Docker is available, Node.js is not installed or too old
    return `
      <div class="vb-setup-box">
        <div class="vb-setup-head">
          <span class="vb-setup-title">${tr("n8n trên máy này")}</span>
          <button type="button" class="vb-btn-sm" data-action="checkEnv">${tr("Kiểm tra lại")}</button>
        </div>
        <div class="vb-muted">${tr("Đã có Docker, có thể chạy n8n ngay.")}</div>
        ${dockerBtn}
        <button type="button" class="vb-btn" data-action="installNode">${svgIcon("plus", 13)}<span>${tr("Cài Node.js")}</span></button>
      </div>`;
  }

  #buildHtml(data: {
    baseUrl: string;
    localUrl: string;
    hasApiKey: boolean;
    hasFolder: boolean;
    localFiles: readonly LocalFile[];
  }): string {
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const statusBox = this.#statusMessage
      ? `<div class="vb-status ${this.#statusError ? "err" : "ok"}">${escapeHtml(this.#statusMessage)}</div>`
      : "";

    const localSetupHtml = this.#buildLocalSetupBoxHtml(data.localUrl);

    const localFilesHtml = !data.hasFolder
      ? `<div class="vb-muted">${tr("Mở thư mục dự án để tạo và lưu quy trình.")}</div>
         <button type="button" class="vb-btn vb-btn-primary" data-action="openFolder">${svgIcon("folder", 13)}<span>${tr("Mở thư mục")}</span></button>`
      : data.localFiles.length === 0
        ? tr("<div class=\"vb-muted\">Chưa có quy trình nào.</div>")
        : data.localFiles
            .map((f, idx) => {
              const linked = this.#getLinkForUri(f.uri);
              return `<div class="vb-row">
                <span class="vb-path" title="${escapeHtml(f.label)}">${escapeHtml(f.label)}${linked ? ` <span class="vb-muted">#${escapeHtml(linked.id)}</span>` : ""}</span>
                <div class="vb-row-actions">
                  <button type="button" class="vb-btn-sm" data-action="previewFile" data-file="${escapeHtml(f.uri.toString())}">${tr("Sơ đồ")}</button>
                  <button type="button" class="vb-btn-sm" data-action="openFile" data-file="${escapeHtml(f.uri.toString())}">${tr("JSON")}</button>
                  <button type="button" class="vb-btn-sm${idx === 0 ? " vb-btn-primary" : ""}" data-action="pushFile" data-file="${escapeHtml(f.uri.toString())}">${linked ? tr("Cập nhật") : tr("Đưa lên n8n")}</button>
                </div>
              </div>`;
            })
            .join("");

    const remoteHtml =
      this.#workflows.length === 0
        ? `<div class="vb-muted">${tr("Nhập API key, rồi bấm")} <strong>${tr("Tải danh sách")}</strong>.</div>`
        : this.#workflows
            .map(
              (w) => `<div class="vb-row">
                <div class="vb-row-info">
                  <div class="vb-name" title="${escapeHtml(w.name)}">${escapeHtml(w.name)}</div>
                  <div class="vb-muted">${w.active ? tr("Đang bật") : tr("Đang tắt")} · #${escapeHtml(w.id)}</div>
                </div>
                <div class="vb-row-actions">
                  <button type="button" class="vb-btn-sm" data-action="toggleWorkflow" data-id="${escapeHtml(w.id)}" data-active="${w.active ? "1" : "0"}">${w.active ? tr("Tắt") : tr("Bật")}</button>
                  <button type="button" class="vb-btn-sm" data-action="pullWorkflow" data-id="${escapeHtml(w.id)}">${tr("Kéo về")}</button>
                  <button type="button" class="vb-btn-sm" data-action="debugWorkflow" data-id="${escapeHtml(w.id)}">${tr("Sửa lỗi AI")}</button>
                  <button type="button" class="vb-btn-sm" data-action="openWorkflow" data-id="${escapeHtml(w.id)}">${tr("Mở")}</button>
                </div>
              </div>`,
            )
            .join("");

    return `<!DOCTYPE html>
<html lang="${uiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
    * { box-sizing: border-box; }
    body { margin: 0; padding: 10px; font-family: var(--vscode-font-family, sans-serif); font-size: 13px; color: var(--vb-text); background: var(--vb-bg); display: flex; flex-direction: column; gap: 10px; }
    .vb-card { border-radius: 14px; border: 1px solid var(--vb-border); background: var(--vb-surface); padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .vb-title { font-size: 12px; font-weight: 600; color: var(--vb-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .vb-setup-box { border-radius: 8px; border: 1px solid var(--vb-accent-border); background: var(--vb-surface-soft); padding: 8px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .vb-setup-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
    .vb-setup-title { font-size: 12.5px; font-weight: 600; color: var(--vb-bright); }
    .vb-pill-running { font-size: 12px; font-weight: 600; color: var(--vb-ok); background: var(--vb-ok-soft); border: 1px solid var(--vb-ok); border-radius: 999px; padding: 2px 8px; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px; }
    .vb-live-dot { width: 7px; height: 7px; border-radius: 999px; background: currentColor; flex-shrink: 0; }
    .vb-warn-note { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; color: var(--vb-warn); line-height: 1.4; overflow-wrap: anywhere; }
    .vb-warn-note svg { flex-shrink: 0; margin-top: 2px; }
    .vb-name { font-size: 13px; font-weight: 600; color: var(--vb-bright); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-muted { font-size: 12px; color: var(--vb-muted); line-height: 1.4; overflow-wrap: anywhere; }
    .vb-path { font-size: 12.5px; color: var(--vb-bright); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1 1 135px; }
    .vb-row-info { min-width: 0; flex: 1 1 135px; }
    .vb-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .vb-grid-2 > * { min-width: 0; }
    .vb-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 8px; border-radius: 7px; background: var(--vb-surface-soft); border: 1px solid var(--vb-border); min-width: 0; }
    .vb-row-actions { display: flex; flex-wrap: wrap; gap: 4px; flex-shrink: 0; margin-left: auto; }
    .vb-btn { width: 100%; min-width: 0; min-height: 30px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-bright); cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 500; padding: 6px 9px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; text-align: center; white-space: nowrap; }
    .vb-btn > span { overflow: hidden; text-overflow: ellipsis; }
    .vb-btn:hover { border-color: var(--vb-accent-border); }
    .vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); color: var(--vb-on-accent); }
    .vb-btn-sm { min-width: 26px; min-height: 26px; border-radius: 6px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); color: var(--vb-text); cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 500; padding: 4px 8px; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; flex-shrink: 0; }
    .vb-chips .vb-btn-sm { white-space: normal; flex-shrink: 1; text-align: left; }
    .vb-btn-sm:hover { border-color: var(--vb-accent-border); }
    .vb-btn-sm.vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-sm.vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); color: var(--vb-on-accent); }
    input, textarea { width: 100%; padding: 6px 8px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-field); color: var(--vb-bright); font-family: inherit; font-size: 13px; }
    :where(button, input, textarea):focus-visible { outline: 2px solid var(--vb-focus); outline-offset: 2px; }
    textarea { resize: vertical; }
    label { font-size: 12px; color: var(--vb-muted); display: block; margin-bottom: 3px; }
    .vb-status { font-size: 12.5px; padding: 6px 8px; border-radius: 7px; border: 1px solid var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); overflow-wrap: anywhere; }
    .vb-status.err { border-color: var(--vb-danger-border); background: var(--vb-danger-soft); }
    .vb-chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .vb-inline { display: flex; flex-wrap: wrap; gap: 6px; }
    .vb-inline input { flex: 1 1 130px; min-width: 0; }
    code { color: var(--vb-accent-text); overflow-wrap: anywhere; }
    @media (max-width: 285px) {
      body { padding: 8px; }
      .vb-grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  ${statusBox}
  <div class="vb-card">
    <div class="vb-title">${tr("Tạo quy trình bằng AI")}</div>
    <div class="vb-muted">${tr("Mô tả việc cần tự động, hoặc chọn một mẫu. AI tạo tệp quy trình trong dự án để bạn xem trước.")}</div>
    <textarea id="vb-n8n-goal" rows="2" aria-label="${tr("Việc cần tự động")}" placeholder="${tr("Ví dụ: có đơn hàng mới thì nhắn Telegram cho tôi")}"></textarea>
    <button type="button" class="vb-btn vb-btn-primary" id="vb-n8n-gen">${svgIcon("sparkle", 13)}<span>${tr("Tạo quy trình")}</span></button>
    <div class="vb-chips">${N8N_RECIPES.map(
      (r) => `<button type="button" class="vb-btn-sm" data-recipe="${escapeHtml(r.goal)}">${escapeHtml(tr(r.label))}</button>`,
    ).join("")}</div>
  </div>

  <div class="vb-card">
    <div class="vb-title">${tr("Quy trình trong dự án")}</div>
    ${localFilesHtml}
  </div>

  <div class="vb-card">
    <div class="vb-title">${tr("Kết nối n8n")}</div>
    ${localSetupHtml}
    <div>
      <label for="vb-n8n-url">${tr("Địa chỉ n8n")}</label>
      <div class="vb-inline">
        <input id="vb-n8n-url" value="${escapeHtml(data.baseUrl)}" placeholder="http://localhost:5678" />
        <button type="button" class="vb-btn-sm" data-action="saveUrl">${tr("Lưu")}</button>
      </div>
    </div>
    <div class="vb-grid-2">
      <button type="button" class="vb-btn" data-action="openApiKeySettings">${svgIcon("globe", 13)}<span>${tr("Lấy API key")}</span></button>
      <button type="button" class="vb-btn" data-action="setApiKey">${svgIcon("key", 13)}<span>${data.hasApiKey ? tr("Đổi API key") : tr("Nhập API key")}</span></button>
    </div>
  </div>

  <div class="vb-card">
    <div class="vb-title">${tr("Quy trình trên n8n")}</div>
    ${remoteHtml}
    <div class="vb-grid-2">
      <button type="button" class="vb-btn" data-action="refreshWorkflows">${svgIcon("refresh", 13)}<span>${tr("Tải danh sách")}</span></button>
      <button type="button" class="vb-btn" data-action="openN8nUi">${svgIcon("globe", 13)}<span>${tr("Mở n8n")}</span></button>
    </div>
    <button type="button" class="vb-btn" data-action="openN8nExternal">${svgIcon("globe", 13)}<span>${tr("Mở ngoài trình duyệt")}</span></button>
  </div>

  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const post = (m) => vscode && vscode.postMessage(m);
      // The page is rebuilt when a workflow file appears: keep what the user has typed.
      const goalBox = document.getElementById("vb-n8n-goal");
      const urlBox = document.getElementById("vb-n8n-url");
      const saved = vscode?.getState() || {};
      const savedUrl = urlBox?.value;
      if (goalBox && saved.goal) goalBox.value = saved.goal;
      if (urlBox && saved.url !== undefined && saved.savedUrl === savedUrl) urlBox.value = saved.url;
      const keep = () => vscode?.setState({ goal: goalBox?.value, url: urlBox?.value, savedUrl });
      goalBox?.addEventListener("input", keep);
      urlBox?.addEventListener("input", keep);
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
          const action = el.dataset.action;
          if (action === "saveUrl") {
            post({ type: "saveUrl", url: document.getElementById("vb-n8n-url")?.value || "" });
            return;
          }
          post({
            type: action,
            file: el.dataset.file,
            id: el.dataset.id,
            active: el.dataset.active === "1",
          });
        });
      });
      document.querySelectorAll("[data-recipe]").forEach((el) => {
        el.addEventListener("click", () => {
          post({ type: "generateWorkflow", goal: el.dataset.recipe || "" });
        });
      });
      document.getElementById("vb-n8n-gen")?.addEventListener("click", () => {
        const goal = document.getElementById("vb-n8n-goal")?.value?.trim() || "";
        if (goal) post({ type: "generateWorkflow", goal });
      });
    })();
  </script>
</body>
</html>`;
  }
}
