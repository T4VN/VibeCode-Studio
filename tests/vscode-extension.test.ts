import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import Module, { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { pageColorsCss, setHostApp } from "../packages/vscode-extension/src/webview-ui-kit.ts";
import { inflateRawSync } from "node:zlib";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedVersion = (
  JSON.parse(readFileSync(path.join(rootDir, "packages", "vscode-extension", "package.json"), "utf8")) as {
    version: string;
  }
).version;
const extBundlePath = path.join(rootDir, "packages", "vscode-extension", "dist", "extension.cjs");
const vsixPath = path.join(
  rootDir,
  "packages",
  "vscode-extension",
  "build",
  `vibecode-studio-${expectedVersion}.vsix`,
);
const staleVsixPath = path.join(
  rootDir,
  "packages",
  "vscode-extension",
  "build",
  "vibecode-studio-1.0.0.vsix",
);

test("Pages use the editor's theme colours, and green only in Vibecode Studio", (t) => {
  t.after(() => setHostApp(""));
  setHostApp("Visual Studio Code");
  const inVsCode = pageColorsCss();
  assert.doesNotMatch(inVsCode, /#[0-9a-f]{3,8}\b|rgba?\(/i);
  assert.match(inVsCode, /--vb-accent: var\(--vscode-button-background\)/);
  setHostApp("Vibecode Studio");
  const inApp = pageColorsCss();
  assert.match(inApp, /--vb-accent: #1d7d4f/);

  // A name that only one of the two sets would leave that page without the colour.
  const names = (css: string) => [...new Set([...css.matchAll(/(--vb-[\w-]+):/g)].map((m) => m[1]))].sort();
  assert.deepEqual(names(inVsCode), names(inApp));

  const srcDir = path.join(rootDir, "packages", "vscode-extension", "src");
  // The pages that are split into folders: every file of a folder counts.
  const filesOf = (dir: string) => readdirSync(path.join(srcDir, dir)).map((name) => `${dir}/${name}`);
  const pages = ["onboarding.ts", "sidebar-webview.ts", "team-board.ts", "live-feed.ts", "fde/fde-workbench.ts", "feedback-form.ts", "automation/cron-view.ts", "automation/n8n-view.ts", "automation/n8n-preview-graph.ts", ...filesOf("sidebar-ui"), ...filesOf("team-board"), ...filesOf("studio/ui")];
  for (const page of pages) {
    const source = readFileSync(path.join(srcDir, page), "utf8");
    assert.doesNotMatch(source, /color: ?#|rgba\((?:109|143|94), ?/, `${page} must take its colours from pageColorsCss()`);
    for (const [, name] of source.matchAll(/var\((--vb-[\w-]+)/g)) {
      assert.ok(names(inApp).includes(name), `${page} uses ${name}, which is not set`);
    }
  }
});

test("Compiled VS Code extension (dist/extension.cjs) integrates with VS Code Extension Host, ecosystems, secrets, debug & .vsix", async () => {
  assert.equal(existsSync(extBundlePath), true, "Expected dist/extension.cjs to be built");

  const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
  const executedCommands: Array<{ cmd: string; args: unknown[] }> = [];
  const appliedEdits: Array<{ ops: unknown[] }> = [];
  const debugSessions: Array<{ folder: unknown; config: unknown }> = [];
  const secretMap = new Map<string, string>();
  const configMap = new Map<string, unknown>([
    ["vibecode.provider", "gemini"],
    ["vibecode.model", "gemini-3.5-flash-lite"],
    ["vibecode.customBaseUrl", "http://localhost:11434/v1/chat/completions"],
    ["vibecode.persona", "dev"],
    ["vibecode.accountOrigin", "https://account.t4vn.com"],
  ]);

  let editorChanged: (() => void) | null = null;
  const postedToSidebar: unknown[] = [];
  let registeredWebviewProvider: { resolveWebviewView: (v: unknown) => void } | null = null;
  const registeredWebviewProviders = new Map<string, { resolveWebviewView: (v: unknown) => void }>();
  const registeredWebviewOptions = new Map<string, unknown>();
  let registeredCodeActionProvider: {
    provideCodeActions: (doc: unknown, range: unknown, ctx: unknown) => unknown[];
  } | null = null;
  let registeredContentProvider: {
    provideTextDocumentContent: (uri: unknown) => string;
  } | null = null;
  let registeredUriHandler: unknown = null;
  const registeredWebviewPanelSerializers = new Map<
    string,
    { deserializeWebviewPanel: (panel: unknown, state?: unknown) => Promise<void> }
  >();
  const statusItems: Array<{ text: string; tooltip?: string; command?: string }> = [];
  const terminalCommands: string[] = [];
  interface MockTab {
    label: string;
    input?: unknown;
    isActive?: boolean;
    group?: { viewColumn: number };
  }
  interface MockWebviewPanelRecord {
    viewType: string;
    title: string;
    column: unknown;
    options: unknown;
    html: string;
    disposed: boolean;
    revealCount: number;
    posted: unknown[];
    sendMessage: (msg: Record<string, unknown>) => Promise<void>;
    panel: {
      viewType: string;
      title: string;
      iconPath?: unknown;
      webview: {
        options: unknown;
        html: string;
        onDidReceiveMessage: (cb: (msg: Record<string, unknown>) => unknown) => { dispose: () => void };
        postMessage: (msg: unknown) => Promise<boolean>;
      };
      reveal: () => void;
      dispose: () => void;
      onDidDispose: (cb: () => void) => { dispose: () => void };
    };
  }
  const createdWebviewPanels: MockWebviewPanelRecord[] = [];
  const makeMockWebviewPanelRecord = (
    viewType: string,
    initialTitle: string,
    column: unknown,
    initialOptions: unknown,
  ): MockWebviewPanelRecord => {
    let title = initialTitle;
    let webviewOptions = initialOptions;
    let html = "";
    let messageListener: ((msg: Record<string, unknown>) => unknown) | null = null;
    const disposeListeners: Array<() => void> = [];
    const record: MockWebviewPanelRecord = {
      viewType,
      get title() {
        return title;
      },
      set title(v: string) {
        title = v;
      },
      column,
      get options() {
        return webviewOptions;
      },
      set options(v: unknown) {
        webviewOptions = v;
      },
      get html() {
        return html;
      },
      set html(v: string) {
        html = v;
      },
      disposed: false,
      revealCount: 0,
      posted: [],
      sendMessage: async (msg: Record<string, unknown>) => {
        await messageListener?.(msg);
      },
      panel: {
        viewType,
        get title() {
          return title;
        },
        set title(v: string) {
          title = v;
        },
        iconPath: undefined,
        webview: {
          get options() {
            return webviewOptions;
          },
          set options(v: unknown) {
            webviewOptions = v;
          },
          get html() {
            return html;
          },
          set html(v: string) {
            html = v;
          },
          onDidReceiveMessage: (cb: (msg: Record<string, unknown>) => unknown) => {
            messageListener = cb;
            return { dispose() {} };
          },
          postMessage: async (msg: unknown) => {
            record.posted.push(msg);
            return true;
          },
        },
        reveal: () => {
          record.revealCount += 1;
        },
        dispose: () => {
          if (record.disposed) return;
          record.disposed = true;
          for (const fn of disposeListeners) fn();
        },
        onDidDispose: (cb: () => void) => {
          disposeListeners.push(cb);
          return { dispose() {} };
        },
      },
    };
    return record;
  };

  class MockUri {
    scheme: string;
    authority: string;
    path: string;
    query: string;
    fsPath: string;
    constructor(scheme: string, p: string, query = "", authority = "") {
      this.scheme = scheme;
      this.authority = authority;
      this.path = p;
      this.query = query;
      this.fsPath = p;
    }
    toString() {
      return `${this.scheme}://${this.authority}${this.path}${this.query ? `?${this.query}` : ""}`;
    }
    static parse(s: string) {
      const u = new URL(s);
      return new MockUri(u.protocol.replace(":", ""), u.pathname, u.search.replace(/^\?/, ""), u.host);
    }
    static from(opts: { scheme: string; path: string; query?: string; authority?: string }) {
      return new MockUri(opts.scheme, opts.path, opts.query ?? "", opts.authority ?? "");
    }
    static joinPath(base: MockUri, ...segs: string[]) {
      return new MockUri(base.scheme, [base.path.replace(/\/+$/, ""), ...segs].join("/"), "", base.authority);
    }
  }

  class MockEventEmitter<T> {
    #listeners: Array<(e: T) => void> = [];
    event = (fn: (e: T) => void) => {
      this.#listeners.push(fn);
      return { dispose() {} };
    };
    fire(data: T) {
      for (const l of this.#listeners) l(data);
    }
    dispose() {
      this.#listeners = [];
    }
  }

  class MockWorkspaceEdit {
    ops: unknown[] = [];
    createFile(uri: unknown, opts: unknown) {
      this.ops.push({ type: "createFile", uri, opts });
    }
    replace(uri: unknown, range: unknown, text: string) {
      this.ops.push({ type: "replace", uri, range, text });
    }
  }

  const gitRepo = {
    inputBox: { value: "" },
    state: {
      HEAD: { name: "main" },
      workingTreeChanges: [{ uri: MockUri.from({ scheme: "file", path: "/ws/src/index.ts" }) }],
      indexChanges: [{ uri: MockUri.from({ scheme: "file", path: "/ws/README.md" }) }],
    },
  };

  const installedExtensions = new Map<string, { id: string; isActive: boolean; exports?: unknown }>([
    [
      "vscode.git",
      {
        id: "vscode.git",
        isActive: true,
        exports: {
          getAPI: () => ({
            repositories: [gitRepo],
          }),
        },
      },
    ],
    ["ritwickdey.LiveServer", { id: "ritwickdey.LiveServer", isActive: true }],
    ["usernamehw.errorlens", { id: "usernamehw.errorlens", isActive: true }],
    ["ms-python.python", { id: "ms-python.python", isActive: false }],
  ]);

  interface MockSession {
    readonly account: { readonly label: string; readonly icon?: unknown };
  }
  interface MockAccountProvider {
    onDidChangeSessions(cb: (e: { added: unknown[]; removed: unknown[] }) => void): unknown;
    getSessions(): Promise<MockSession[]>;
    createSession(): Promise<MockSession>;
    removeSession(): Promise<void>;
  }
  const openedUrls: string[] = [];
  const accountProviders: Array<{ id: string; label: string; provider: MockAccountProvider }> = [];
  const accountRequests: Array<{ id: string; options: unknown }> = [];

  const configListeners: Array<(e: { affectsConfiguration: (s: string) => boolean }) => void> = [];
  const existingFiles = new Set(["/ws/main.py", "/ws/pyproject.toml", "/ws/src/index.ts"]);
  const builds: string[] = [];
  let buildExitCode = 0;
  let failNextConfigUpdate = false;
  let delayConfigUpdateMs = 0;
  const taskEnded = new Set<(e: unknown) => void>();
  const vscodeMock = {
    Task: class {
      command: string;
      constructor(_kind: unknown, _folder: unknown, _name: string, _source: string, execution: { command: string }) {
        this.command = execution.command;
      }
    },
    ShellExecution: class {
      command: string;
      constructor(command: string) { this.command = command; }
    },
    tasks: {
      onDidEndTask: () => ({ dispose() {} }),
      onDidEndTaskProcess: (cb: (e: unknown) => void) => {
        taskEnded.add(cb);
        return { dispose: () => taskEnded.delete(cb) };
      },
      executeTask: async (task: { command: string }) => {
        builds.push(task.command);
        const execution = {};
        setTimeout(() => taskEnded.forEach((cb) => cb({ execution, exitCode: buildExitCode })), 1);
        return execution;
      },
    },
    EventEmitter: MockEventEmitter,
    Uri: MockUri,
    WorkspaceEdit: MockWorkspaceEdit,
    Range: class {
      sl: number;
      sc: number;
      el: number;
      ec: number;
      constructor(sl: number, sc: number, el: number, ec: number) {
        this.sl = sl;
        this.sc = sc;
        this.el = el;
        this.ec = ec;
      }
    },
    ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    CodeActionKind: { QuickFix: "quickfix" },
    CodeAction: class {
      title: string;
      kind: string;
      diagnostics?: unknown[];
      isPreferred?: boolean;
      command?: unknown;
      constructor(title: string, kind: string) {
        this.title = title;
        this.kind = kind;
      }
    },
    extensions: {
      getExtension: (id: string) => installedExtensions.get(id),
      onDidChange: () => ({ dispose() {} }),
    },
    languages: {
      getDiagnostics: () => [
        [
          MockUri.from({ scheme: "file", path: "/ws/src/index.ts" }),
          [{ severity: 0, range: { start: { line: 4 } }, message: "Unexpected any" }],
        ],
      ],
      registerCodeActionsProvider: (_sel: unknown, provider: typeof registeredCodeActionProvider) => {
        registeredCodeActionProvider = provider;
        return { dispose() {} };
      },
    },
    debug: {
      startDebugging: async (folder: unknown, config: unknown) => {
        debugSessions.push({ folder, config });
        return true;
      },
    },
    ProgressLocation: { Notification: 15 },
    env: {
      uriScheme: "vibecode",
      appName: "Vibecode Studio",
      language: "vi",
      openExternal: async (uri: unknown) => {
        openedUrls.push(String(uri));
        return true;
      },
    },
    authentication: {
      registerAuthenticationProvider: (id: string, label: string, provider: MockAccountProvider) => {
        accountProviders.push({ id, label, provider });
        return { dispose() {} };
      },
      getSession: async (id: string, _scopes: readonly string[], options: unknown) => {
        accountRequests.push({ id, options });
        return undefined;
      },
    },
    commands: {
      registerCommand: (cmd: string, handler: (...args: unknown[]) => unknown) => {
        registeredCommands.set(cmd, handler);
        return { dispose() {} };
      },
      executeCommand: async (cmd: string, ...args: unknown[]) => {
        executedCommands.push({ cmd, args });
        if (registeredCommands.has(cmd)) {
          return registeredCommands.get(cmd)!(...args);
        }
        return undefined;
      },
    },
    window: {
      withProgress: (_options: unknown, task: (progress: unknown, token: unknown) => unknown) =>
        task({ report() {} }, { onCancellationRequested() {} }),
      onDidChangeActiveTextEditor: (listener: () => void) => {
        editorChanged = listener;
        return { dispose() {} };
      },
      activeTextEditor: {
        document: {
          uri: MockUri.from({ scheme: "file", path: "/ws/src/index.ts" }),
          getText: () => "const x: any = 1;",
        },
        selection: {},
      },
      createStatusBarItem: () => {
        const item = { text: "", tooltip: "", command: "", show() {}, dispose() {} };
        statusItems.push(item);
        return item;
      },
      registerUriHandler: (h: unknown) => {
        registeredUriHandler = h;
        return { dispose() {} };
      },
      registerWebviewViewProvider: (
        id: string,
        provider: { resolveWebviewView: (v: unknown) => void },
        options?: unknown,
      ) => {
        registeredWebviewProviders.set(id, provider);
        registeredWebviewOptions.set(id, options);
        if (id === "vibecode.sidebarView") registeredWebviewProvider = provider;
        return { dispose() {} };
      },
      registerWebviewPanelSerializer: (
        viewType: string,
        serializer: { deserializeWebviewPanel: (panel: unknown, state?: unknown) => Promise<void> },
      ) => {
        registeredWebviewPanelSerializers.set(viewType, serializer);
        return { dispose: () => registeredWebviewPanelSerializers.delete(viewType) };
      },
      tabGroups: (() => {
        let openTabs: MockTab[] = [
          { label: "Welcome", input: undefined, isActive: true },
          { label: "Get Started", input: undefined, isActive: false },
          {
            label: "Welcome",
            input: { viewType: "mainThreadWebview-vibecode.onboarding" },
            isActive: false,
          },
          {
            label: "Welcome",
            input: { uri: MockUri.from({ scheme: "file", path: "/ws/Welcome" }) },
            isActive: false,
          },
          {
            label: "index.ts",
            input: { uri: MockUri.from({ scheme: "file", path: "/ws/src/index.ts" }) },
            isActive: false,
          },
        ];
        return {
          get all() {
            return [{ isActive: true, viewColumn: 1, tabs: openTabs }];
          },
          setTabs(next: MockTab[]) {
            openTabs = next;
          },
          close: async (tabs: MockTab | readonly MockTab[]) => {
            const toClose = Array.isArray(tabs) ? tabs : [tabs];
            openTabs = openTabs.filter((t) => !toClose.includes(t));
            return true;
          },
        };
      })(),
      createWebviewPanel: (viewType: string, title: string, column: unknown, options: unknown) => {
        const record = makeMockWebviewPanelRecord(viewType, title, column, options);
        createdWebviewPanels.push(record);
        return record.panel;
      },
      createTerminal: () => ({
        show() {},
        dispose() {},
        sendText: (cmd: string) => terminalCommands.push(cmd),
        exitStatus: undefined,
      }),
      showInformationMessage: async () => "Later",
      showWarningMessage: async () => undefined,
      showErrorMessage: async () => undefined,
      showQuickPick: async (items: Array<{ value?: string } | string>) => items[0],
      showInputBox: async () => "test-api-key-123",
      showOpenDialog: async () => [MockUri.from({ scheme: "file", path: "/picked-project" })],
    },
    workspace: {
      workspaceFolders: [{ name: "demo-ws", uri: MockUri.from({ scheme: "file", path: "/ws" }) }],
      asRelativePath: (uri: MockUri) => uri.path.replace(/^\/ws\//, ""),
      getWorkspaceFolder: () => undefined,
      getConfiguration: (section: string) => ({
        // A new user who wants the full editor: the sidebar and the welcome page come first.
        inspect: (key: string) => ({ globalValue: key === "startIn" ? "editor" : undefined }),
        get: (key: string, fallback?: unknown) => {
          const full = `${section}.${key}`;
          return configMap.has(full) ? configMap.get(full) : fallback;
        },
        update: async (key: string, val: unknown) => {
          if (delayConfigUpdateMs > 0) {
            await new Promise((r) => setTimeout(r, delayConfigUpdateMs));
          }
          if (failNextConfigUpdate) {
            failNextConfigUpdate = false;
            throw new Error("Simulated corrupt settings.json");
          }
          if (val === undefined) configMap.delete(`${section}.${key}`);
          else configMap.set(`${section}.${key}`, val);
        },
      }),
      onDidChangeConfiguration: (cb: (e: { affectsConfiguration: (s: string) => boolean }) => void) => {
        configListeners.push(cb);
        return { dispose() {} };
      },
      onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
      registerTextDocumentContentProvider: (_scheme: string, p: typeof registeredContentProvider) => {
        registeredContentProvider = p;
        return { dispose() {} };
      },
      findFiles: async () => [
        MockUri.from({ scheme: "file", path: "/ws/main.py" }),
        MockUri.from({ scheme: "file", path: "/ws/pyproject.toml" }),
      ],
      fs: {
        readFile: async () => Buffer.from("[project]\nname='demo'\n"),
        stat: async (uri: MockUri) => {
          if (!existingFiles.has(uri.path)) throw new Error("FileNotFound");
          return {};
        },
      },
      openTextDocument: async () => {
        throw new Error("new file");
      },
      applyEdit: async (edit: MockWorkspaceEdit) => {
        appliedEdits.push({ ops: edit.ops });
        return true;
      },
    },
  };

  const originalLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
  (Module as unknown as { _load: (req: string, ...rest: unknown[]) => unknown })._load = (
    req: string,
    ...rest: unknown[]
  ) => {
    if (req === "vscode") return vscodeMock;
    return originalLoad.call(Module, req, ...rest);
  };

  try {
    const req = createRequire(import.meta.url);
    const ext = req(extBundlePath) as {
      activate: (ctx: unknown) => void;
      deactivate: () => void;
      sanitizeRelativeWorkspacePath: (p: string) => string | null;
      resolveUiLanguage: (cfg?: string, envLang?: string, appName?: string) => "vi" | "en";
      CHAT_HISTORY_KEY: string;
      serializeChatHistoryForStorage: (msgs: unknown[]) => unknown[];
    };

    const subscriptions: Array<{ dispose?: () => void }> = [];
    const globalStateMap = new Map<string, unknown>();
    const workspaceStateMap = new Map<string, unknown>();
    ext.activate({
      subscriptions,
      extensionUri: MockUri.from({ scheme: "file", path: "/ext/vibecode-studio" }),
      workspaceState: {
        get: (k: string, defaultValue?: unknown) =>
          workspaceStateMap.has(k) ? workspaceStateMap.get(k) : defaultValue,
        update: async (k: string, v: unknown) => {
          if (v === undefined) workspaceStateMap.delete(k);
          else workspaceStateMap.set(k, v);
        },
      },
      globalState: {
        get: (k: string, defaultValue?: unknown) =>
          globalStateMap.has(k) ? globalStateMap.get(k) : defaultValue,
        update: async (k: string, v: unknown) => {
          if (v === undefined) globalStateMap.delete(k);
          else globalStateMap.set(k, v);
        },
      },
      secrets: {
        get: async (k: string) => secretMap.get(k),
        store: async (k: string, v: string) => {
          secretMap.set(k, v);
        },
        delete: async (k: string) => {
          secretMap.delete(k);
        },
      },
    });

    // 1. Verify registrations & retainContextWhenHidden on all 3 Activity Bar webview views
    assert.ok(registeredWebviewProvider, "WebviewViewProvider must be registered");
    assert.ok(registeredWebviewProviders.has("vibecode.n8nView"), "n8nView must be registered");
    assert.ok(registeredWebviewProviders.has("vibecode.cronView"), "cronView must be registered");
    for (const viewId of ["vibecode.sidebarView", "vibecode.n8nView", "vibecode.cronView"]) {
      assert.deepEqual(
        registeredWebviewOptions.get(viewId),
        { webviewOptions: { retainContextWhenHidden: true } },
        `Expected ${viewId} to register with retainContextWhenHidden: true`,
      );
    }
    assert.ok(registeredCodeActionProvider, "CodeActionProvider must be registered");
    assert.ok(registeredContentProvider, "TextDocumentContentProvider must be registered");
    assert.ok(registeredUriHandler, "UriHandler must be registered");
    assert.equal(statusItems.length, 3, "Expected 3 status bar items (T4VN Account + Persona + the way back to Studio)");
    assert.ok(registeredCommands.has("vibecode.startOnboarding"));
    assert.ok(registeredCommands.has("vibecode.newSpec"));
    assert.ok(registeredCommands.has("vibecode.login"));
    assert.ok(registeredCommands.has("vibecode.autoConfigureDebug"));
    assert.ok(registeredCommands.has("vibecode.toggleTeachMode"));
    assert.ok(registeredCommands.has("vibecode.testConnection"));
    assert.ok(registeredCommands.has("vibecode.generateCommitMessage"));

    // The Accounts menu of the editor offers T4VN while nobody is signed in
    assert.deepEqual(accountProviders.map((p) => [p.id, p.label]), [["t4vn", "T4VN"]]);
    assert.deepEqual(accountRequests, [{ id: "t4vn", options: { createIfNone: false } }]);
    const accounts = accountProviders[0].provider;
    assert.deepEqual(await accounts.getSessions(), []);

    const changes: Array<{ added: unknown[]; removed: unknown[] }> = [];
    accounts.onDidChangeSessions((e) => changes.push(e));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) =>
      String(url).endsWith("/oauth/token")
        ? Response.json({ access_token: "secret-token", user: { sub: "u1", email: "demo@example.com" } })
        : realFetch(url, init);
    try {
      const signingIn = accounts.createSession();
      for (let i = 0; i < 100 && openedUrls.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
      const authorize = new URL(openedUrls[0]);
      const callback = new URL(authorize.searchParams.get("redirect_uri") ?? "");
      callback.searchParams.set("code", "c1");
      callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");
      if (callback.protocol === "http:") {
        await realFetch(callback);
      } else {
        // Port 49155 is in use here, so the sign-in comes back through a link to the app.
        await (registeredUriHandler as { handleUri(uri: MockUri): Promise<void> }).handleUri(MockUri.parse(callback.href));
      }
      const signedIn = await signingIn;
      assert.equal(signedIn.account.label, "demo@example.com");
      assert.match(String(signedIn.account.icon), /^data:.*image\/svg/, "the icon with the tick");
      assert.doesNotMatch(JSON.stringify(signedIn), /secret-token/, "other extensions can read this session");
      assert.equal((await accounts.getSessions()).length, 1);
      await accounts.removeSession();
      assert.deepEqual(await accounts.getSessions(), []);
      assert.deepEqual(changes.map((c) => [c.added.length, c.removed.length]), [[1, 0], [0, 1]]);
      assert.equal(accountRequests.length, 2, "signing out offers the sign-in again");
    } finally {
      globalThis.fetch = realFetch;
    }

    // 2. Verify CodeActionProvider QuickFix lightbulb
    const actions = registeredCodeActionProvider.provideCodeActions(
      { uri: MockUri.from({ scheme: "file", path: "/ws/src/index.ts" }) },
      {},
      { diagnostics: [{ message: "Unexpected any" }] },
    );
    assert.equal(actions.length, 1);

    // 3. Verify Webview HTML renders Git context, diagnostics, and installed ecosystem
    let renderedHtml = "";
    let onMessageCb: ((m: unknown) => void) | null = null;
    registeredWebviewProvider.resolveWebviewView({
      webview: {
        options: {},
        set html(v: string) {
          renderedHtml = v;
        },
        get html() {
          return renderedHtml;
        },
        postMessage: async (m: unknown) => postedToSidebar.push(m) > 0,
        onDidReceiveMessage: (cb: (m: unknown) => void) => {
          onMessageCb = cb;
        },
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Nhánh main, 2 tệp chưa commit/);
    assert.match(renderedHtml, /1 lỗi, cảnh báo/);
    assert.match(renderedHtml, /<span id="vb-file" class="vb-pill-text">src\/index\.ts<\/span>/);
    editorChanged?.();
    assert.deepEqual(postedToSidebar.at(-1), { type: "activeFile", text: "src/index.ts" }, "The file label follows the editor");
    assert.match(renderedHtml, /body\.vscode-light/, "The panel needs its own colours in light themes");
    assert.match(renderedHtml, /\.vb-btn-primary:hover \{[^}]*color: var\(--vb-on-accent\)/);
    assert.match(renderedHtml, /streamChunk/);
    assert.match(renderedHtml, /data-action="clearChat"/);

    // 3a. Verify per-render CSP nonce on meta and script tag
    const cspMatch = renderedHtml.match(
      /<meta http-equiv="Content-Security-Policy"[^>]*script-src 'nonce-([a-f0-9]+)'/,
    );
    assert.ok(cspMatch?.[1], "Expected CSP meta tag with script-src nonce");
    assert.ok(
      renderedHtml.includes(`<script nonce="${cspMatch[1]}">`),
      "Expected matching nonce attribute on <script> tag",
    );

    // 3a2. Verify diff-apply path sanitizer rejects traversal and .git/
    assert.equal(ext.sanitizeRelativeWorkspacePath("../outside.ts"), null);
    assert.equal(ext.sanitizeRelativeWorkspacePath(".git/hooks/pre-commit"), null);
    assert.equal(ext.sanitizeRelativeWorkspacePath("src/index.ts"), "src/index.ts");

    // 3b0. Switch to Specs tab and verify Vibecode Spec Planner + Create Vibecode Spec button
    await onMessageCb?.({ type: "switchTab", tab: "spec" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Mô tả tính năng cần viết đặc tả/);
    assert.match(renderedHtml, /data-action="newSpec"/);
    assert.match(renderedHtml, /Tạo đặc tả mới/);
    const editsBeforeNewSpec = appliedEdits.length;
    await onMessageCb?.({ type: "newSpec" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      appliedEdits
        .slice(editsBeforeNewSpec)
        .some((e) => JSON.stringify(e.ops).includes(".vibecode/specs/requirements.md")),
      "Expected newSpec to create .vibecode/specs/{requirements,design,tasks}.md",
    );

    // 3b. Switch to Run & Deploy tab and verify clickable installSingleExt + generateCommitMessage + Multi-Cloud Deploy
    await onMessageCb?.({ type: "switchTab", tab: "deploy" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Đưa web lên mạng/);
    assert.match(renderedHtml, /id="vb-deploy-provider"/);
    assert.match(renderedHtml, /cloudflare\.config\.ts/);
    assert.match(renderedHtml, /Đưa lên mạng/);
    assert.match(renderedHtml, /#1d7d4f/);
    assert.match(renderedHtml, /#186f47/);
    assert.doesNotMatch(renderedHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);
    assert.match(renderedHtml, /data-action="installSingleExt"/);
    assert.match(renderedHtml, /data-action="generateCommitMessage"/);

    // Switch Multi-Cloud Deploy platform to Vercel & Netlify and verify HTML + config generation
    await onMessageCb?.({ type: "setDeployProvider", provider: "vercel" });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.deploy.provider"), "vercel");
    assert.match(renderedHtml, /vercel\.json/);
    assert.match(renderedHtml, /Đưa lên mạng/);

    const editsBeforeInit = appliedEdits.length;
    await onMessageCb?.({ type: "deployInitConfig" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(appliedEdits.length > editsBeforeInit, "Expected deployInitConfig to apply workspace edit");
    assert.ok(
      appliedEdits
        .slice(editsBeforeInit)
        .some((e) => JSON.stringify(e.ops).includes("vercel.json")),
      "Expected deployInitConfig to create vercel.json",
    );

    await onMessageCb?.({ type: "setDeployProvider", provider: "netlify" });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.deploy.provider"), "netlify");
    assert.match(renderedHtml, /netlify\.toml/);
    assert.match(renderedHtml, /Đưa lên mạng/);

    const editsBeforeNetlifyInit = appliedEdits.length;
    await onMessageCb?.({ type: "deployInitConfig" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      appliedEdits
        .slice(editsBeforeNetlifyInit)
        .some((e) => JSON.stringify(e.ops).includes("netlify.toml")),
      "Expected deployInitConfig to create netlify.toml",
    );

    // Files that are already there are only replaced when the user says so, and package.json never is.
    {
      const askedBefore = vscodeMock.window.showWarningMessage;
      const openBefore = vscodeMock.workspace.openTextDocument;
      const saved: string[] = [];
      const initWith = async (answer: string | undefined, present: string[]): Promise<string> => {
        const editsBefore = appliedEdits.length;
        for (const p of present) existingFiles.add(p);
        vscodeMock.window.showWarningMessage = (async () => answer) as typeof askedBefore;
        try {
          await onMessageCb?.({ type: "deployInitConfig", provider: "cloudflare" });
          await new Promise((r) => setTimeout(r, 30));
        } finally {
          vscodeMock.window.showWarningMessage = askedBefore;
          for (const p of present) existingFiles.delete(p);
        }
        return JSON.stringify(appliedEdits.slice(editsBefore));
      };
      const present = ["/ws/cloudflare.config.ts", "/ws/package.json"];
      assert.equal(await initWith(undefined, present), "[]", "Cancel must not write anything");
      const kept = await initWith("Giữ tệp cũ", present);
      assert.match(kept, /vite\.config\.ts/);
      assert.doesNotMatch(kept, /\/ws\/(?:cloudflare\.config\.ts|package\.json)/);
      // Without a save the files would stay empty on disk.
      vscodeMock.workspace.openTextDocument = (async (uri: MockUri) => ({
        isDirty: true, lineCount: 0, getText: () => "", save: async () => Boolean(saved.push(uri.path)),
      })) as unknown as typeof openBefore;
      const replaced = await initWith("Ghi đè", present);
      vscodeMock.workspace.openTextDocument = openBefore;
      assert.ok(saved.includes("/ws/cloudflare.config.ts") && !saved.includes("/ws/package.json"), saved.join());
      assert.match(replaced, /cloudflare\.config\.ts/);
      assert.doesNotMatch(replaced, /\/ws\/package\.json/);
      const withOwnConfig = await initWith("Ghi đè", ["/ws/vite.config.js"]);
      assert.match(withOwnConfig, /cloudflare\.config\.ts/);
      assert.doesNotMatch(withOwnConfig, /\/ws\/vite\.config/, "the plugins of the project stay");
    }

    const termCountBeforeDeploy = terminalCommands.length;
    await onMessageCb?.({ type: "deployLogin" });
    await onMessageCb?.({ type: "deployDev" });
    await onMessageCb?.({ type: "deployProd" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      terminalCommands.slice(termCountBeforeDeploy).some((c) => c.includes("netlify")),
      "Expected deploy commands to run Netlify CLI in terminal",
    );
    // The site is built first, so that the check sees what goes online. A failed build stops there.
    assert.deepEqual(builds, ["npx netlify build --offline"]);
    assert.ok(terminalCommands.includes("npx netlify deploy --prod --no-build"));
    {
      const before = terminalCommands.length;
      buildExitCode = 1;
      await onMessageCb?.({ type: "deployProd" });
      await new Promise((r) => setTimeout(r, 30));
      buildExitCode = 0;
      assert.equal(terminalCommands.length, before, "A failed build must not go online");
    }

    // Verify deployProd warns via modal confirmation when leaked secrets exist
    const origReadFile = vscodeMock.workspace.fs.readFile;
    const origWarn = vscodeMock.window.showWarningMessage;
    const warnCalls: unknown[][] = [];
    const deployCfDir = mkdtempSync(path.join(tmpdir(), "vibecode-cf-"));
    writeFileSync(path.join(deployCfDir, process.platform === "win32" ? "cf.cmd" : "cf"), "#!/bin/sh\n", { mode: 0o755 });
    const pathBeforeDeploy = process.env.PATH;
    try {
      process.env.PATH = deployCfDir;
      const fakeAws = "AKIA" + "IOSFODNN7EXAMPLE";
      vscodeMock.workspace.fs.readFile = async () => Buffer.from(`KEY=${fakeAws}\n`);
      vscodeMock.window.showWarningMessage = async (...args: unknown[]) => {
        warnCalls.push(args);
        return undefined;
      };
      const termBeforeBlocked = terminalCommands.length;
      await onMessageCb?.({ type: "deployProd" });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(warnCalls.length, 1, "Expected modal warning on secret leak");
      assert.equal(terminalCommands.length, termBeforeBlocked, "Expected deploy to cancel when user cancels modal");
      // The command that the palette uses goes through the same check.
      await registeredCommands.get("vibecode.cfDeploy")!();
      assert.equal(warnCalls.length, 2, "Expected cfDeploy to scan for secrets too");
      assert.equal(terminalCommands.length, termBeforeBlocked);
      // A file that is too large to read is reported instead of silently left out.
      const origStat = vscodeMock.workspace.fs.stat;
      vscodeMock.workspace.fs.stat = async () => ({ size: 50_000_000 });
      await registeredCommands.get("vibecode.cfDeploy")!();
      vscodeMock.workspace.fs.stat = origStat;
      // A build with a great many pictures can hide that other files were left out.
      const allFiles = vscodeMock.workspace.findFiles;
      const asked = warnCalls.length;
      vscodeMock.workspace.findFiles = (async (_glob: string, _skip: string, most = 0) =>
        Array.from({ length: most }, (_, i) => MockUri.from({ scheme: "file", path: `/ws/dist/${i}.png` }))) as unknown as typeof allFiles;
      await registeredCommands.get("vibecode.cfDeploy")!();
      vscodeMock.workspace.findFiles = allFiles;
      assert.equal(warnCalls.length, asked + 1, "a search that was cut short must be reported");
      warnCalls.pop();
      // A key in .env is only a problem when a build copies it into the pages.
      existingFiles.add("/ws/.env.production");
      const findFiles = vscodeMock.workspace.findFiles;
      vscodeMock.workspace.findFiles = (async () => [MockUri.from({ scheme: "file", path: "/ws/.env.production" })]) as unknown as typeof findFiles;
      await registeredCommands.get("vibecode.cfDeploy")!();
      assert.equal(warnCalls.length, 3, "A private value in .env needs no warning");
      terminalCommands.pop();
      vscodeMock.workspace.fs.readFile = async () => Buffer.from(`VITE_KEY=${fakeAws}\n`);
      await registeredCommands.get("vibecode.cfDeploy")!();
      assert.equal(warnCalls.length, 4, "A public value in .env goes online");
      vscodeMock.workspace.findFiles = findFiles;
      existingFiles.delete("/ws/.env.production");
      assert.match(String(warnCalls[2]?.[0]), /Chưa quét hết/);
      assert.equal(terminalCommands.length, termBeforeBlocked);
    } finally {
      vscodeMock.workspace.fs.readFile = origReadFile;
      vscodeMock.window.showWarningMessage = origWarn;
      process.env.PATH = pathBeforeDeploy;
      rmSync(deployCfDir, { recursive: true, force: true });
    }

    await onMessageCb?.({ type: "installSingleExt", extId: "eamodio.gitlens" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      executedCommands.some(
        (c) => c.cmd === "workbench.extensions.installExtension" && c.args[0] === "eamodio.gitlens",
      ),
      "Expected installSingleExt message to install eamodio.gitlens",
    );

    await onMessageCb?.({ type: "generateCommitMessage" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(gitRepo.inputBox.value, /src\/index\.ts/);

    await onMessageCb?.({ type: "testConnection" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(executedCommands.some((c) => c.cmd === "vibecode.testConnection"));

    await onMessageCb?.({ type: "stopGeneration" });
    await onMessageCb?.({ type: "clearChat" });
    await new Promise((r) => setTimeout(r, 30));

    // Verify "No project folder open" banner + inline Open Folder button when no folder is open
    const savedFolders = vscodeMock.workspace.workspaceFolders;
    vscodeMock.workspace.workspaceFolders = [];
    await onMessageCb?.({ type: "switchTab", tab: "vibe" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Chưa mở dự án/);
    assert.match(renderedHtml, /data-action="openFolder"/);

    await onMessageCb?.({ type: "openFolder" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      executedCommands.some(
        (c) =>
          c.cmd === "vscode.openFolder" &&
          (c.args[0] as { path?: string } | undefined)?.path === "/picked-project",
      ),
    );

    await onMessageCb?.({ type: "setPersona", value: "teach" });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.persona"), "teach");
    assert.match(renderedHtml, /aria-checked="true" data-action="setPersona" data-value="teach"/);
    await onMessageCb?.({ type: "setPersona", value: "fde" });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.persona"), "fde");
    assert.equal(globalStateMap.get("vibecode.onboardingTrack"), "fde");
    assert.ok(statusItems.some((item) => item.text.includes("Vibecode: FDE")));
    await onMessageCb?.({ type: "setPersona", value: "dev" });
    await onMessageCb?.({ type: "setRunMode", value: "team" });
    await onMessageCb?.({ type: "setRunMode", value: "something else" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /aria-checked="true" data-action="setRunMode" data-value="team"/);
    await onMessageCb?.({ type: "sendPrompt", prompt: "Build profile UI" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Hãy mở một thư mục trước\./);
    assert.match(renderedHtml, /vb-msg-system[\s\S]*data-action="openFolder"/);
    vscodeMock.workspace.workspaceFolders = savedFolders;
    await onMessageCb?.({ type: "clearChat" });
    await new Promise((r) => setTimeout(r, 30));

    // Verify slimmed AI Team card in Settings tab + TeamBoardPanel (openTeamBoard, presets, saveAgents isolation, serialized writes & error rollback)
    await onMessageCb?.({ type: "switchTab", tab: "settings" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /data-keep="ai-team"/);
    assert.match(renderedHtml, /data-action="presetOpusDualAudit"/);
    assert.match(renderedHtml, /data-action="presetClaudeAgyTeam"/);
    assert.match(renderedHtml, /class="vb-btn vb-btn-primary" data-action="openTeamBoard"/);
    assert.doesNotMatch(renderedHtml, /id="vb-role-secondary-coder"/);
    assert.doesNotMatch(renderedHtml, /id="vb-open-custom-role"/);

    configMap.set("vibecode.agents.fallback", ["codex"]);
    await onMessageCb?.({ type: "presetOpusDualAudit" });
    for (
      let i = 0;
      i < 500 && !renderedHtml.includes("Lập kế hoạch: Claude Code");
      i++
    ) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(configMap.get("vibecode.engine"), "antigravity");
    assert.equal(configMap.get("vibecode.agents.planner"), "claude-code");
    assert.equal(configMap.get("vibecode.agents.coder"), "antigravity");
    assert.equal(configMap.get("vibecode.agents.secondaryCoder"), "codex");
    assert.equal(configMap.get("vibecode.agents.reviewer"), "claude-code");
    assert.equal(configMap.get("vibecode.agents.parallelCoders"), true);
    assert.equal(configMap.get("vibecode.agents.crossAudit"), true);
    assert.equal(configMap.get("vibecode.agents.decisionGate"), true);
    assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {
      planner: "opus",
      reviewer: "opus",
    });
    assert.deepEqual(configMap.get("vibecode.agents.fallback"), ["codex"], "The user's own list stays");

    // Open TeamBoardPanel via sidebar openTeamBoard button; invoking vibecode.openTeamBoard command reveals singleton tab
    await onMessageCb?.({ type: "openTeamBoard" });
    await new Promise((r) => setTimeout(r, 30));
    const teamBoardPanels = createdWebviewPanels.filter((p) => p.viewType === "vibecode.teamBoard");
    assert.equal(teamBoardPanels.length, 1, "Expected openTeamBoard to open vibecode.teamBoard panel");
    const teamBoard = teamBoardPanels[0];
    assert.equal(teamBoard.title, "Bàn phân vai AI");
    assert.match(teamBoard.html, /id="vb-role-planner"/);
    assert.match(teamBoard.html, /id="vb-role-secondary-coder"/);
    assert.match(teamBoard.html, /id="vb-decision-gate"/);
    assert.match(teamBoard.html, /id="vb-cross-audit"/);
    assert.match(teamBoard.html, /data-action="addPresetRole"/);
    assert.match(teamBoard.html, /id="vb-open-custom-role"/);
    assert.match(teamBoard.html, /value="claude-code\|opus" selected/);

    await registeredCommands.get("vibecode.openTeamBoard")!();
    assert.equal(
      createdWebviewPanels.filter((p) => p.viewType === "vibecode.teamBoard").length,
      1,
      "Re-opening Team Board must reveal existing panel instead of opening a second tab",
    );
    assert.equal(teamBoard.revealCount, 1);

    // Saving primary chat AI from left sidebar ONLY writes engine + engineModel without wiping team roles, pins, toggles, or fallback
    await onMessageCb?.({
      type: "saveAgents",
      engine: "antigravity",
      engineModel: "gemini-x",
    });
    for (let i = 0; i < 500 && !configMap.get("vibecode.agents.models"); i++) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(configMap.get("vibecode.engine"), "antigravity");
    assert.deepEqual(configMap.get("vibecode.agents.models"), { antigravity: "gemini-x" });
    assert.equal(configMap.get("vibecode.agents.planner"), "claude-code");
    assert.equal(configMap.get("vibecode.agents.coder"), "antigravity");
    assert.equal(configMap.get("vibecode.agents.secondaryCoder"), "codex");
    assert.equal(configMap.get("vibecode.agents.reviewer"), "claude-code");
    assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {
      planner: "opus",
      reviewer: "opus",
    });
    assert.deepEqual(configMap.get("vibecode.agents.fallback"), ["codex"]);
    assert.equal(configMap.get("vibecode.agents.parallelCoders"), true);
    assert.equal(configMap.get("vibecode.agents.crossAudit"), true);
    assert.equal(configMap.get("vibecode.agents.decisionGate"), true);

    await onMessageCb?.({ type: "saveAgents", engine: "antigravity", engineModel: "" });
    for (
      let i = 0;
      i < 150 && Object.keys((configMap.get("vibecode.agents.models") as Record<string, unknown>) ?? {}).length > 0;
      i++
    ) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.deepEqual(configMap.get("vibecode.agents.models"), {}, "An empty model goes back to the default");
    assert.equal(configMap.get("vibecode.agents.planner"), "claude-code", "Clearing chat model pin must not wipe planner role");

    // The other team preset has one coder and no pinned models, whatever was chosen before.
    await onMessageCb?.({ type: "presetClaudeAgyTeam" });
    for (let i = 0; i < 150 && configMap.get("vibecode.agents.template") !== "ui"; i++) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(configMap.get("vibecode.agents.secondaryCoder"), "");
    assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {});

    // Rapid back-to-back TeamBoardPatch writes serialize cleanly without overwriting each other's roleModels
    delayConfigUpdateMs = 10;
    try {
      void teamBoard.sendMessage({
        type: "assignSlot",
        slot: "planner",
        agent: "claude-code",
        model: "sonnet",
      });
      void teamBoard.sendMessage({
        type: "assignSlot",
        slot: "reviewer",
        agent: "antigravity",
        model: "pro",
      });
      for (
        let i = 0;
        i < 500 &&
        (configMap.get("vibecode.agents.roleModels") as Record<string, string> | undefined)?.reviewer !== "pro";
        i++
      ) {
        await new Promise((r) => setTimeout(r, 40));
      }
      await new Promise((r) => setTimeout(r, 40));
      assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {
        planner: "sonnet",
        reviewer: "pro",
      });
    } finally {
      delayConfigUpdateMs = 0;
    }

    // Write failure posts error banner to TeamBoardPanel without corrupting subsequent writes
    teamBoard.posted.length = 0;
    failNextConfigUpdate = true;
    await teamBoard.sendMessage({
      type: "setToggle",
      key: "uiCheck",
      value: true,
    });
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(
      teamBoard.posted.some((m) => (m as { type?: string }).type === "error"),
      "Failed config write must post an error message to TeamBoardPanel",
    );

    // Custom specialist lifecycle through TeamBoardPanel (addPresetRole, saveCustomRole locking edit outside after-code, moveCustomRole, toggleCustomRole, removeCustomRole)
    await teamBoard.sendMessage({ type: "addPresetRole", presetId: "ui-ux-designer" });
    await teamBoard.sendMessage({
      type: "saveCustomRole",
      role: {
        id: "",
        name: "Architect",
        agent: "claude-code",
        stage: "before-plan",
        access: "edit", // Should be forced to "read" for before-plan
        instructions: "Review module boundaries.",
        enabled: true,
      },
    });
    await new Promise((r) => setTimeout(r, 50));
    const rolesAfterAdd = configMap.get("vibecode.agents.customRoles") as Array<{
      id: string;
      name: string;
      access: string;
      enabled: boolean;
    }>;
    assert.equal(rolesAfterAdd.length, 2);
    assert.equal(rolesAfterAdd[0].id, "ui-ux-designer");
    assert.equal(rolesAfterAdd[1].name, "Architect");
    assert.equal(rolesAfterAdd[1].access, "read");

    await teamBoard.sendMessage({
      type: "moveCustomRole",
      roleId: rolesAfterAdd[1].id,
      stage: "before-plan",
      index: 0,
    });
    await new Promise((r) => setTimeout(r, 40));
    const rolesAfterMove = configMap.get("vibecode.agents.customRoles") as Array<{ id: string }>;
    assert.equal(rolesAfterMove[0].id, rolesAfterAdd[1].id);

    await teamBoard.sendMessage({ type: "toggleCustomRole", roleId: rolesAfterAdd[1].id });
    await new Promise((r) => setTimeout(r, 40));
    const rolesAfterToggle = configMap.get("vibecode.agents.customRoles") as Array<{ enabled: boolean }>;
    assert.equal(rolesAfterToggle[0].enabled, false);

    await teamBoard.sendMessage({ type: "removeCustomRole", roleId: "ui-ux-designer" });
    await teamBoard.sendMessage({ type: "removeCustomRole", roleId: rolesAfterAdd[1].id });
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(configMap.get("vibecode.agents.customRoles"), []);

    await teamBoard.sendMessage({ type: "close" });
    assert.equal(teamBoard.disposed, true);

    // Verify cliUsage action opens official provider usage pages in external browser
    const urlsBeforeCliUsage = openedUrls.length;
    await onMessageCb?.({ type: "cliUsage", cli: "claude-code" });
    await onMessageCb?.({ type: "cliUsage", cli: "codex" });
    await onMessageCb?.({ type: "cliUsage", cli: "antigravity" });
    await onMessageCb?.({ type: "cliUsage", cli: "not-a-cli" });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(openedUrls.slice(urlsBeforeCliUsage), [
      "https://claude.ai/settings/usage",
      "https://chatgpt.com/codex",
      "https://antigravity.google/",
    ]);

    // Verify Vibecode n8n & Cloudflare Cron Activity Bar webviews render with Forest Emerald theme + CSP nonce
    let n8nHtml = "";
    let n8nOnMessage: ((m: unknown) => void) | null = null;
    registeredWebviewProviders.get("vibecode.n8nView")!.resolveWebviewView({
      webview: {
        options: {},
        set html(v: string) { n8nHtml = v; },
        get html() { return n8nHtml; },
        onDidReceiveMessage: (cb: (m: unknown) => void) => {
          n8nOnMessage = cb;
        },
      },
    });
    let cronHtml = "";
    let cronOnMessage: ((m: unknown) => void) | null = null;
    registeredWebviewProviders.get("vibecode.cronView")!.resolveWebviewView({
      webview: {
        options: {},
        set html(v: string) { cronHtml = v; },
        get html() { return cronHtml; },
        onDidReceiveMessage: (cb: (m: unknown) => void) => {
          cronOnMessage = cb;
        },
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(n8nHtml, /n8n trên máy này/);
    assert.match(n8nHtml, /Lấy API key/);
    assert.match(n8nHtml, /#1d7d4f/);
    assert.doesNotMatch(n8nHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

    // Verify 1-click Get API Key opens /settings/api inside the editor pane, openN8nExternal opens external browser, and previewN8nWorkflow opens WebviewPanel
    const execBeforeN8nKey = executedCommands.length;
    await n8nOnMessage?.({ type: "openApiKeySettings" });
    assert.ok(
      executedCommands
        .slice(execBeforeN8nKey)
        .some((c) => c.cmd === "simpleBrowser.show" && String(c.args[0] ?? "").includes("/settings/api")),
      "Expected Get API Key to open /settings/api inside editor pane via simpleBrowser.show",
    );
    const urlsBeforeExternalN8n = openedUrls.length;
    await n8nOnMessage?.({ type: "openN8nExternal" });
    assert.ok(
      openedUrls.slice(urlsBeforeExternalN8n).some((u) => u.startsWith("http://localhost:5678")),
      "Expected openN8nExternal to open n8n in external browser",
    );
    const panelsBeforeN8nPreview = createdWebviewPanels.length;
    await registeredCommands.get("vibecode.previewN8nWorkflow")!(
      MockUri.from({ scheme: "file", path: "/ws/workflows/demo.n8n.json" }),
    );
    assert.ok(
      createdWebviewPanels.slice(panelsBeforeN8nPreview).some((p) => p.viewType === "vibecode.n8nWorkflowPreview"),
      "Expected vibecode.previewN8nWorkflow to open a WebviewPanel",
    );
    const origInfoMsg = vscodeMock.window.showInformationMessage;
    try {
      vscodeMock.window.showInformationMessage = async () => "Cài";
      const termBeforeInstallN8n = terminalCommands.length;
      await n8nOnMessage?.({ type: "installN8n" });
      assert.ok(
        terminalCommands.slice(termBeforeInstallN8n).some((c) => c.includes("npm install -g n8n")),
        "Expected confirmed installN8n to launch npm install -g n8n in terminal",
      );
    } finally {
      vscodeMock.window.showInformationMessage = origInfoMsg;
    }
    assert.match(cronHtml, /Thêm vào dự án/);
    assert.match(cronHtml, /Xuất tệp lịch/);
    assert.match(cronHtml, /exportCronForPlatform/);
    assert.match(cronHtml, /id="vb-cron-platform"/);
    assert.match(cronHtml, /Vercel \(mỗi ngày một lần\)/);
    assert.match(cronHtml, /GitHub Actions/);
    assert.match(cronHtml, /#1d7d4f/);
    assert.doesNotMatch(cronHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

    const editsBeforeCronExport = appliedEdits.length;
    await cronOnMessage?.({
      type: "exportCronForPlatform",
      provider: "github-pages",
      schedule: "0 1 * * *",
      jobName: "daily-sync",
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      appliedEdits
        .slice(editsBeforeCronExport)
        .some((e) => JSON.stringify(e.ops).includes(".github/workflows/cron-daily-sync.yml")),
      "Expected exportCronForPlatform to write GitHub Actions cron workflow",
    );

    // 4. Verify SecretStorage BYOK save & wipe
    await registeredCommands.get("vibecode.configureApiKey")!();
    assert.equal(secretMap.get("vibecode.byok.gemini"), "test-api-key-123");
    secretMap.set("vibecode.secret.n8nApiKey", "x");
    await registeredCommands.get("vibecode.wipeApiKeys")!();
    assert.equal(secretMap.size, 0);

    // 4b. Verify first-launch Beginner/Pro OnboardingPanel Webview & interactive 4-step sidebar guide
    const titleButtons: { command: string }[] = JSON.parse(readFileSync(new URL("../packages/vscode-extension/package.json", import.meta.url), "utf8")).contributes.menus["view/title"];
    for (const command of ["vibecode.startOnboarding", "vibecode.openSettings"]) {
      assert.ok(titleButtons.some((b) => b.command === command) && registeredCommands.has(command));
    }
    await registeredCommands.get("vibecode.openSettings")!();
    assert.match(renderedHtml, /class="vb-page-bar"><b>Cài đặt.*href="https:\/\/vibecode\.t4vn\.com\/guide"/s);
    await onMessageCb?.({ type: "switchTab", tab: "vibe" });
    const initialOnboardingPanels = createdWebviewPanels.filter(
      (p) => p.viewType === "vibecode.onboarding",
    );
    assert.equal(
      initialOnboardingPanels.length,
      1,
      "Expected vibecode.onboarding WebviewPanel to open automatically on fresh globalState",
    );
    const firstOnboarding = initialOnboardingPanels[0];
    assert.equal(firstOnboarding.title, "Chào mừng đến Vibecode Studio");
    assert.equal(
      String(firstOnboarding.panel.iconPath),
      "file:///ext/vibecode-studio/media/logo.svg",
      "Expected onboarding tab iconPath to use Vibecode green branch logo.svg",
    );
    assert.match(firstOnboarding.html, /<title>Chào mừng đến Vibecode Studio<\/title>/);
    assert.ok(
      registeredWebviewPanelSerializers.has("vibecode.onboarding"),
      "Expected WebviewPanelSerializer to be registered for vibecode.onboarding",
    );
    // Built-in Welcome/Get Started and stale vibecode.onboarding webview tabs are closed while real file tabs (including a file named Welcome) remain open
    const remainingStartupTabs = vscodeMock.window.tabGroups.all[0].tabs;
    assert.deepEqual(
      remainingStartupTabs.map((t) => [t.label, Boolean(t.input && typeof t.input === "object" && "uri" in t.input)]),
      [
        ["Welcome", true],
        ["index.ts", true],
      ],
      "Opening OnboardingPanel must close editorless Welcome/Get Started & stale onboarding tabs without closing real file tabs",
    );
    assert.equal(firstOnboarding.disposed, false);
    assert.equal(
      globalStateMap.get("vibecode.onboardingV2Completed"),
      undefined,
      "Opening first-launch onboarding panel must not prematurely mark completed or alter persona",
    );
    assert.equal(configMap.get("vibecode.persona"), "dev");

    // Verify strict CSP nonce on both <style> and <script>, Vibecode Forest Emerald palette, zero blue/purple hexes, and track cards
    const obStyleCsp = firstOnboarding.html.match(
      /<meta http-equiv="Content-Security-Policy"[^>]*style-src 'nonce-([a-f0-9]+)'[^>]*script-src 'nonce-([a-f0-9]+)'/,
    );
    assert.ok(obStyleCsp?.[1], "Expected CSP meta tag with style-src and script-src nonces");
    assert.equal(obStyleCsp[1], obStyleCsp[2], "Expected matching nonce in style-src and script-src");
    assert.ok(
      firstOnboarding.html.includes(`<style nonce="${obStyleCsp[1]}">`),
      "Expected matching nonce attribute on <style> tag",
    );
    assert.ok(
      firstOnboarding.html.includes(`<script nonce="${obStyleCsp[1]}">`),
      "Expected matching nonce attribute on <script> tag",
    );
    assert.match(firstOnboarding.html, /#1d7d4f/);
    assert.match(firstOnboarding.html, /#1B6043/i);
    assert.doesNotMatch(firstOnboarding.html, /#2f81f7|#0078d4|#4493f8|#60a5fa|#6d55e8|#5e47db|#a394ff|#8f7cff|#150e2c|#2e1f6b|#7c65f2/i);
    assert.match(firstOnboarding.html, /data-select="beginner"/);
    assert.match(firstOnboarding.html, /data-select="pro"/);

    try {
      await onMessageCb?.({ type: "switchTab", tab: "vibe" });
      await new Promise((r) => setTimeout(r, 30));

      await firstOnboarding.sendMessage({ type: "selectTrack", track: "beginner" });
      await new Promise((r) => setTimeout(r, 30));

      assert.equal(firstOnboarding.disposed, true, "Selecting beginner track must dispose onboarding panel");
      assert.equal(configMap.get("vibecode.persona"), "teach");
      assert.equal(globalStateMap.get("vibecode.onboardingV2Completed"), true);
      assert.equal(globalStateMap.get("vibecode.onboardingTrack"), "beginner");
      assert.match(renderedHtml, /Hướng dẫn nhanh cho người mới/);
      assert.match(renderedHtml, /data-action="onboardingGoSettings"/);
      assert.match(renderedHtml, /#1d7d4f/);
      assert.doesNotMatch(renderedHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

      // Step navigation (Step 2 -> folder, Step 4 -> preview & deploy)
      await onMessageCb?.({ type: "setOnboardingStep", step: 1 });
      await new Promise((r) => setTimeout(r, 30));
      assert.match(renderedHtml, /Bước 2: Chọn thư mục lưu dự án/);
      assert.match(renderedHtml, /data-action="openFolder"/);

      await onMessageCb?.({ type: "setOnboardingStep", step: 3 });
      await new Promise((r) => setTimeout(r, 30));
      assert.match(renderedHtml, /Bước 4: Xem thử kết quả/);
      assert.match(renderedHtml, /data-action="livePreview"/);
      assert.match(renderedHtml, /data-action="onboardingGoDeploy"/);

      // Dismissing hides the beginner guide card
      await onMessageCb?.({ type: "dismissOnboarding" });
      await new Promise((r) => setTimeout(r, 30));
      assert.doesNotMatch(renderedHtml, /Hướng dẫn nhanh cho người mới/);

      // Re-opening via vibecode.startOnboarding and switching to Pro restores dev persona and keeps guide hidden
      await registeredCommands.get("vibecode.startOnboarding")!();
      const secondOnboarding = createdWebviewPanels.filter(
        (p) => p.viewType === "vibecode.onboarding",
      )[1];
      assert.ok(secondOnboarding, "Expected vibecode.startOnboarding to open a new onboarding panel");
      assert.equal(secondOnboarding.disposed, false);
      assert.match(secondOnboarding.html, /data-track="beginner"[^>]*is-active|class="track-card is-active" data-track="beginner"/);

      // Invoking startOnboarding while already open reveals singleton panel instead of creating another
      await registeredCommands.get("vibecode.startOnboarding")!();
      assert.equal(
        createdWebviewPanels.filter((p) => p.viewType === "vibecode.onboarding").length,
        2,
      );
      assert.equal(secondOnboarding.revealCount, 1);

      // The rest of the card only changes the mode: the page stays open and follows the setting.
      await secondOnboarding.sendMessage({ type: "setMode", track: "fde" });
      assert.equal(configMap.get("vibecode.persona"), "fde");
      assert.equal(globalStateMap.get("vibecode.onboardingTrack"), "fde");
      assert.equal(secondOnboarding.disposed, false);
      await registeredCommands.get("vibecode.startOnboarding")!();
      assert.match(secondOnboarding.html, /class="track-card is-active" data-track="fde"/);

      await secondOnboarding.sendMessage({ type: "setMode", track: "pro" });
      assert.equal(configMap.get("vibecode.persona"), "dev");
      assert.equal(secondOnboarding.disposed, false);
      await registeredCommands.get("vibecode.startOnboarding")!();
      assert.match(secondOnboarding.html, /class="track-card is-active" data-track="pro"/);

      await secondOnboarding.sendMessage({ type: "selectTrack", track: "pro" });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(secondOnboarding.disposed, true, "Selecting pro track must dispose onboarding panel");
      assert.equal(configMap.get("vibecode.persona"), "dev");
      assert.equal(globalStateMap.get("vibecode.onboardingTrack"), "pro");
      assert.doesNotMatch(renderedHtml, /Hướng dẫn nhanh cho người mới/);

      // Re-opening from sidebar "?" button (openOnboarding) and clicking "Để sau" (dismiss) marks completed without mutating persona
      await onMessageCb?.({ type: "openOnboarding" });
      const thirdOnboarding = createdWebviewPanels.filter(
        (p) => p.viewType === "vibecode.onboarding",
      )[2];
      assert.ok(thirdOnboarding, "Expected sidebar openOnboarding action to open onboarding panel");
      await thirdOnboarding.sendMessage({ type: "dismiss" });
      assert.equal(thirdOnboarding.disposed, true, "Dismissing must dispose onboarding panel");
      assert.equal(globalStateMap.get("vibecode.onboardingV2Completed"), true);
      assert.equal(configMap.get("vibecode.persona"), "dev");

      // Closing the tab itself counts as an answer, or it would open again at every start.
      globalStateMap.delete("vibecode.onboardingV2Completed");
      await onMessageCb?.({ type: "openOnboarding" });
      const closed = createdWebviewPanels.filter((p) => p.viewType === "vibecode.onboarding")[3];
      closed.panel.dispose();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(globalStateMap.get("vibecode.onboardingV2Completed"), true);

      // Serializer disposes zombie restored panels when onboarding is already completed
      const onboardingSerializer = registeredWebviewPanelSerializers.get("vibecode.onboarding")!;
      const zombieWhenDone = makeMockWebviewPanelRecord("vibecode.onboarding", "Welcome", 1, {});
      await onboardingSerializer.deserializeWebviewPanel(zombieWhenDone.panel, {});
      assert.equal(
        zombieWhenDone.disposed,
        true,
        "Expected restored vibecode.onboarding tab to be disposed immediately when onboarding is already completed",
      );
      assert.equal(zombieWhenDone.html, "");

      // Serializer hydrates & adopts restored panel on fresh/incomplete onboarding without opening a duplicate 2nd panel
      const freshSubscriptions: Array<{ dispose?: () => void }> = [];
      const freshState = new Map<string, unknown>([["vibecode.onboardingTrack", "pro"]]);
      const panelsBeforeFresh = createdWebviewPanels.length;
      const revivedTab: MockTab = {
        label: "Welcome",
        input: { viewType: "mainThreadWebview-vibecode.onboarding" },
        isActive: true,
      };
      const builtinWelcomeTab: MockTab = { label: "Welcome", input: undefined, isActive: false };
      const realWelcomeFileTab: MockTab = {
        label: "Welcome",
        input: { uri: MockUri.from({ scheme: "file", path: "/ws/Welcome" }) },
        isActive: false,
      };
      vscodeMock.window.tabGroups.setTabs([revivedTab, builtinWelcomeTab, realWelcomeFileTab]);

      ext.activate({
        subscriptions: freshSubscriptions,
        extensionUri: MockUri.from({ scheme: "file", path: "/ext/vibecode-studio" }),
        globalState: {
          get: (k: string, defaultValue?: unknown) =>
            freshState.has(k) ? freshState.get(k) : defaultValue,
          update: async (k: string, v: unknown) => {
            if (v === undefined) freshState.delete(k);
            else freshState.set(k, v);
          },
        },
        secrets: {
          get: async (k: string) => secretMap.get(k),
          store: async (k: string, v: string) => {
            secretMap.set(k, v);
          },
          delete: async (k: string) => {
            secretMap.delete(k);
          },
        },
      });
      const freshSerializer = registeredWebviewPanelSerializers.get("vibecode.onboarding")!;
      const restoredIncomplete = makeMockWebviewPanelRecord("vibecode.onboarding", "Welcome", 1, {});
      await freshSerializer.deserializeWebviewPanel(restoredIncomplete.panel, {});
      await new Promise((r) => setTimeout(r, 30));

      assert.equal(restoredIncomplete.disposed, false, "Restored panel must be adopted when onboarding is not completed");
      assert.equal(restoredIncomplete.title, "Chào mừng đến Vibecode Studio");
      assert.equal(String(restoredIncomplete.panel.iconPath), "file:///ext/vibecode-studio/media/logo.svg");
      assert.match(restoredIncomplete.html, /<title>Chào mừng đến Vibecode Studio<\/title>/);
      assert.equal(
        createdWebviewPanels.length,
        panelsBeforeFresh,
        "Adopting restored panel must prevent activate() from opening a duplicate 2nd OnboardingPanel",
      );
      assert.equal(
        restoredIncomplete.revealCount >= 1,
        true,
        "activate() openOnboarding() should reveal the adopted panel",
      );
      // Built-in Welcome tab closed, while adopted onboarding tab and real Welcome file tab remain open
      assert.deepEqual(vscodeMock.window.tabGroups.all[0].tabs, [revivedTab, realWelcomeFileTab]);

      // If another duplicate restored panel arrives while #panel is already active, dispose the duplicate immediately
      const duplicateRestored = makeMockWebviewPanelRecord("vibecode.onboarding", "Welcome", 1, {});
      await freshSerializer.deserializeWebviewPanel(duplicateRestored.panel, {});
      assert.equal(duplicateRestored.disposed, true, "Duplicate restored panel must be disposed when #panel is active");
      assert.equal(restoredIncomplete.disposed, false, "Active adopted panel must stay open");
      assert.equal(freshState.get("vibecode.onboardingV2Completed"), undefined);

      // Hydrated restored panel handles selectTrack messages identically to a freshly opened panel
      await restoredIncomplete.sendMessage({ type: "selectTrack", track: "beginner" });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(restoredIncomplete.disposed, true);
      assert.equal(freshState.get("vibecode.onboardingV2Completed"), true);
      assert.equal(freshState.get("vibecode.onboardingTrack"), "beginner");
      for (const s of freshSubscriptions) s.dispose?.();
    } finally {
      configMap.set("vibecode.persona", "dev");
    }

    // 5. Verify 3-mode Vibe (dev) -> Teach -> FDE -> Vibe -> Teach persona cycle
    assert.equal(configMap.get("vibecode.persona"), "dev");
    await registeredCommands.get("vibecode.toggleTeachMode")!();
    assert.equal(configMap.get("vibecode.persona"), "teach");
    assert.equal(configMap.get("vibecode.fde.enabled"), false);
    assert.ok(statusItems.some((item) => item.text.includes("Vibecode: Teach")));
    await registeredCommands.get("vibecode.toggleTeachMode")!();
    assert.equal(configMap.get("vibecode.persona"), "fde");
    assert.equal(configMap.get("vibecode.fde.enabled"), true);
    assert.ok(statusItems.some((item) => item.text.includes("Vibecode: FDE")));
    await registeredCommands.get("vibecode.toggleTeachMode")!();
    assert.equal(configMap.get("vibecode.persona"), "dev");
    assert.equal(configMap.get("vibecode.fde.enabled"), false);
    assert.ok(statusItems.some((item) => item.text.includes("Vibecode: Vibe")));
    await registeredCommands.get("vibecode.toggleTeachMode")!();
    assert.equal(configMap.get("vibecode.persona"), "teach");

    // 6. 1-click extension install (tests/preview.test.ts has the preview)

    await registeredCommands.get("vibecode.installExtensionPack")!();
    assert.ok(
      executedCommands.some((c) => c.cmd === "workbench.extensions.installExtension"),
    );

    // 7. Verify F5 launch.json + tasks.json auto-configuration & startDebugging
    await registeredCommands.get("vibecode.startDebugging")!();
    assert.ok(appliedEdits.length >= 1);
    assert.equal(debugSessions.length, 1);

    // 7b. vibecode.cfDev runs the installed cf (tests/cf-cli.test.ts has the other cases)
    const cfDir = mkdtempSync(path.join(tmpdir(), "vibecode-cf-"));
    writeFileSync(path.join(cfDir, process.platform === "win32" ? "cf.cmd" : "cf"), "#!/bin/sh\n", { mode: 0o755 });
    const pathBefore = process.env.PATH;
    try {
      process.env.PATH = cfDir;
      const termBeforeCfDev = terminalCommands.length;
      await registeredCommands.get("vibecode.cfDev")!();
      assert.deepEqual(terminalCommands.slice(termBeforeCfDev), ["cf dev"]);
    } finally {
      process.env.PATH = pathBefore;
      rmSync(cfDir, { recursive: true, force: true });
    }

    // 7c. The local scan reads far more than the 30 files of before, and says so when it had to choose
    const origFindFilesForStrix = vscodeMock.workspace.findFiles;
    const seenFindLimits: Array<number | undefined> = [];
    const origStatForStrix = vscodeMock.workspace.fs.stat;
    try {
      vscodeMock.workspace.findFiles = (async (_glob: string, _excl: string, maxResults?: number) => {
        seenFindLimits.push(maxResults);
        return Array.from({ length: 2_001 }, (_, idx) =>
          MockUri.from({
            scheme: "file",
            path: idx === 2_000 ? "/ws/src/auth-handler.ts" : `/ws/src/page-${idx}.ts`,
          }),
        );
      }) as unknown as typeof origFindFilesForStrix;
      vscodeMock.workspace.fs.stat = (async () => ({ size: 40 })) as unknown as typeof origStatForStrix;
      await onMessageCb?.({ type: "strixLocalSast" });
      await new Promise((r) => setTimeout(r, 200));
      assert.ok(seenFindLimits.includes(2_001), "Expected one file more than the limit, to notice when there are too many");
      assert.match(renderedHtml, /chỉ quét 2000 tệp ưu tiên hàng đầu/);

      vscodeMock.workspace.findFiles = (async () => [MockUri.from({ scheme: "file", path: "/ws/src/bundle.js" })]) as unknown as typeof origFindFilesForStrix;
      vscodeMock.workspace.fs.stat = (async () => ({ size: 2 * 1024 * 1024 })) as unknown as typeof origStatForStrix;
      await onMessageCb?.({ type: "strixLocalSast" });
      await new Promise((r) => setTimeout(r, 30));
      assert.match(renderedHtml, /chưa quét 1 tệp lớn hơn 1 MB: \S*bundle\.js/);
    } finally {
      vscodeMock.workspace.findFiles = origFindFilesForStrix;
      vscodeMock.workspace.fs.stat = origStatForStrix;
    }

    // 7d. Verify workspace chat history persistence across reload + clearChat wipe + < 256 KB cap
    assert.equal(ext.CHAT_HISTORY_KEY, "vibecode.chatHistory.v1");
    const savedHistory = workspaceStateMap.get("vibecode.chatHistory.v1") as Array<{ role: string; text: string }> | undefined;
    assert.ok(Array.isArray(savedHistory) && savedHistory.length >= 1, "Expected chat history to be saved in workspaceState");

    // Cap & trimming check on 50 oversized messages (< 256 KB and <= 40 messages)
    const oversizedInput = Array.from({ length: 50 }, (_, idx) => ({
      role: idx % 2 === 0 ? "user" : "assistant",
      text: `msg-${idx}-` + "x".repeat(12_000),
      files: [{ path: `f-${idx}.ts`, content: "y".repeat(20_000) }],
    }));
    const trimmedForStorage = ext.serializeChatHistoryForStorage(oversizedInput);
    assert.ok(trimmedForStorage.length <= 40, "Must cap saved chat messages at <= 40");
    assert.ok(
      Buffer.byteLength(JSON.stringify(trimmedForStorage), "utf8") < 256 * 1024,
      "Serialized chat history must stay under 256 KB",
    );

    // A proposed file is kept whole or not at all: applying a cut one would destroy the real file.
    const big = { path: "big.ts", content: "z".repeat(60_000) + "END" };
    const change = { ...big, kind: "modified", binary: false, baseHash: "h" };
    const keep = (message: Record<string, unknown>) =>
      ext.serializeChatHistoryForStorage([{ role: "assistant", text: "done", ...message }])[0] as Record<string, unknown>;
    assert.deepEqual(keep({ files: [big], applied: ["big.ts"] }), { role: "assistant", text: "done", files: [big], applied: ["big.ts"] });
    assert.deepEqual(keep({ changes: [change] }).changes, [change]);
    assert.deepEqual(keep({ changes: [change, change] }), { role: "assistant", text: "done", filesNotSaved: true });
    // Many small files stay together, so a Team result is never applied by halves.
    const many = Array.from({ length: 45 }, (_, i) => ({ path: `m-${i}.ts`, content: "ok" }));
    assert.equal((keep({ files: many }).files as unknown[]).length, 45);

    // Simulate window reload by re-activating with existing workspaceStateMap -> conversation restores!
    const reloadSubs: Array<{ dispose?: () => void }> = [];
    const reloadGlobal = new Map<string, unknown>([["vibecode.onboardingV2Completed", true]]);
    ext.activate({
      subscriptions: reloadSubs,
      extensionUri: MockUri.from({ scheme: "file", path: "/ext/vibecode-studio" }),
      workspaceState: {
        get: (k: string, defaultValue?: unknown) =>
          workspaceStateMap.has(k) ? workspaceStateMap.get(k) : defaultValue,
        update: async (k: string, v: unknown) => {
          if (v === undefined) workspaceStateMap.delete(k);
          else workspaceStateMap.set(k, v);
        },
      },
      globalState: {
        get: (k: string, defaultValue?: unknown) =>
          reloadGlobal.has(k) ? reloadGlobal.get(k) : defaultValue,
        update: async (k: string, v: unknown) => {
          if (v === undefined) reloadGlobal.delete(k);
          else reloadGlobal.set(k, v);
        },
      },
      secrets: {
        get: async (k: string) => secretMap.get(k),
        store: async (k: string, v: string) => {
          secretMap.set(k, v);
        },
        delete: async (k: string) => {
          secretMap.delete(k);
        },
      },
    });
    let reloadedHtml = "";
    let reloadedOnMsg: ((m: unknown) => void) | null = null;
    registeredWebviewProvider!.resolveWebviewView({
      webview: {
        options: {},
        set html(v: string) {
          reloadedHtml = v;
        },
        get html() {
          return reloadedHtml;
        },
        onDidReceiveMessage: (cb: (m: unknown) => void) => {
          reloadedOnMsg = cb;
        },
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(reloadedHtml, /chỉ quét 2000 tệp ưu tiên hàng đầu/, "Reloaded sidebar must restore persisted chat thread");

    // Clearing chat wipes both in-memory messages and vibecode.chatHistory.v1
    await reloadedOnMsg?.({ type: "clearChat" });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(workspaceStateMap.get("vibecode.chatHistory.v1"), undefined);
    assert.doesNotMatch(reloadedHtml, /đã quét 30 tệp ưu tiên hàng đầu/);

    // 7e. Verify resolveUiLanguage & live English UI mode ("en" and "auto" in English VS Code)
    assert.equal(ext.resolveUiLanguage("vi", "en-US", "Visual Studio Code"), "vi");
    assert.equal(ext.resolveUiLanguage("en", "vi", "Vibecode Studio"), "en");
    assert.equal(ext.resolveUiLanguage("auto", "vi-VN", "Visual Studio Code"), "vi");
    assert.equal(ext.resolveUiLanguage("auto", "en", "Vibecode Studio", "vi-vn"), "vi");
    assert.equal(ext.resolveUiLanguage("auto", "en", "Vibecode Studio", "en-us"), "en");
    assert.equal(ext.resolveUiLanguage("auto", "en", "Vibecode Studio", "fr-fr"), "en");
    assert.equal(ext.resolveUiLanguage("auto", "en", "Vibecode Studio"), "en");
    assert.equal(ext.resolveUiLanguage("en", "en", "Vibecode Studio", "vi"), "en");
    assert.equal(ext.resolveUiLanguage("auto", "en", "Visual Studio Code", "vi-vn"), "en");
    assert.equal(ext.resolveUiLanguage("auto", "en-US", "Visual Studio Code"), "en");

    await reloadedOnMsg?.({ type: "setUiLanguage", value: "en" });
    for (const listener of configListeners) {
      listener({ affectsConfiguration: (s: string) => s === "vibecode" });
    }
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.uiLanguage"), "en");
    assert.match(reloadedHtml, /<html lang="en">/);
    assert.match(reloadedHtml, /<span>Assistant<\/span>/);
    assert.match(reloadedHtml, /<span>Specs<\/span>/);
    assert.match(reloadedHtml, /<span>Deploy<\/span>/);
    assert.match(reloadedHtml, /<span>Deploy<\/span>/);
    assert.match(reloadedHtml, /What would you like to build\?/);
    assert.ok(
      statusItems.some((item) => item.text.includes("Sign in to T4VN")),
      "Expected T4VN status bar item to localize to English",
    );
    assert.ok(
      statusItems.some((item) => (item.tooltip ?? "").includes("Click to switch mode: Vibe")),
      "Expected Persona status bar tooltip to localize to English",
    );

    // Settings tab exposes #vb-ui-language selector in English mode
    await reloadedOnMsg?.({ type: "switchTab", tab: "settings" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(reloadedHtml, /vb-page-bar"><b>Settings<.*href="https:\/\/vibecode\.t4vn\.com\/en\/guide"/s);
    assert.match(reloadedHtml, /id="vb-ui-language"/);
    assert.match(reloadedHtml, /Interface language/);

    // OnboardingPanel opens in English when uiLanguage is "en"
    const panelsBeforeEnOnboard = createdWebviewPanels.length;
    await registeredCommands.get("vibecode.startOnboarding")!();
    const enOnboard = createdWebviewPanels[panelsBeforeEnOnboard];
    assert.ok(enOnboard, "Expected English onboarding panel to open");
    assert.equal(enOnboard.title, "Welcome to Vibecode Studio");
    assert.match(enOnboard.html, /<html lang="en">/);
    assert.match(enOnboard.html, /Guided · Step-by-Step/);
    assert.match(enOnboard.html, /Start in Vibe Mode/);
    enOnboard.panel.dispose();

    for (const s of reloadSubs) s.dispose?.();

    // Clean up subscriptions
    void onMessageCb;
    ext.deactivate();
    for (const s of subscriptions) {
      s.dispose?.();
    }
  } finally {
    (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = originalLoad;
  }

  // 8. Verify .vsix packaging & Code-OSS assemble-distro --verify
  assert.equal(existsSync(vsixPath), true, `Expected vibecode-studio-${expectedVersion}.vsix to exist`);
  assert.equal(existsSync(staleVsixPath), false, "Expected stale vibecode-studio-1.0.0.vsix to be removed");
  const verifyOut = execFileSync(
    process.execPath,
    [path.join(rootDir, "apps", "desktop", "scripts", "assemble-distro.mjs"), "--verify"],
    { cwd: rootDir, encoding: "utf8" },
  );
  assert.match(verifyOut, /verify/i);
});

function parseZipEntries(zipBuf: Buffer): Map<string, Buffer> {
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, "Expected valid PKZIP EOCD signature in .vsix");
  const entryCount = zipBuf.readUInt16LE(eocdOffset + 10);
  let cursor = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();
  for (let idx = 0; idx < entryCount; idx++) {
    assert.equal(zipBuf.readUInt32LE(cursor), 0x02014b50, "Expected central directory header");
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = zipBuf.subarray(dataStart, dataStart + compSize);
    entries.set(name, method === 8 ? inflateRawSync(comp) : Buffer.from(comp));
  }
  return entries;
}

test("VS Code Marketplace & Open VSX package compliance (package.json, optional themes, PNG icon, HTTPS README, .vsixmanifest)", () => {
  const extDir = path.join(rootDir, "packages", "vscode-extension");
  const pkgBuf = readFileSync(path.join(extDir, "package.json"));
  assert.notEqual(pkgBuf[0], 0xef, "package.json must not carry a UTF-8 BOM");
  const pkg = JSON.parse(pkgBuf.toString("utf8")) as Record<string, unknown>;

  // Standard VS Code installs must never hijack user color theme, telemetry, or formatOnSave.
  assert.equal("configurationDefaults" in pkg, false, "Top-level configurationDefaults must be absent");
  const contributes = pkg.contributes as Record<string, unknown>;
  assert.equal(
    "configurationDefaults" in contributes,
    false,
    "contributes.configurationDefaults must be absent for VS Code Marketplace compliance",
  );

  // Required Marketplace metadata + bilingual NLS files (zero UTF-8 BOM, 100% key parity)
  const nlsEnBuf = readFileSync(path.join(extDir, "package.nls.json"));
  const nlsViBuf = readFileSync(path.join(extDir, "package.nls.vi.json"));
  assert.notEqual(nlsEnBuf[0], 0xef, "package.nls.json must not carry a UTF-8 BOM");
  assert.notEqual(nlsViBuf[0], 0xef, "package.nls.vi.json must not carry a UTF-8 BOM");
  const nlsEn = JSON.parse(nlsEnBuf.toString("utf8")) as Record<string, string>;
  const nlsVi = JSON.parse(nlsViBuf.toString("utf8")) as Record<string, string>;
  assert.deepEqual(
    Object.keys(nlsVi).sort(),
    Object.keys(nlsEn).sort(),
    "package.nls.vi.json and package.nls.json must define identical keys",
  );
  const pkgRawText = pkgBuf.toString("utf8");
  const placeholderKeys = [...pkgRawText.matchAll(/"%([^"%]+)%"/g)].map((m) => m[1]);
  assert.ok(placeholderKeys.length >= 25, "Expected package.json to localize manifest fields with %key% placeholders");
  for (const key of placeholderKeys) {
    assert.ok(typeof nlsEn[key] === "string" && nlsEn[key].length > 0, `Missing key "${key}" in package.nls.json`);
    assert.ok(typeof nlsVi[key] === "string" && nlsVi[key].length > 0, `Missing key "${key}" in package.nls.vi.json`);
  }

  const rootPkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8")) as { version: string };
  assert.equal(pkg.name, "vibecode-studio");
  assert.equal(pkg.version, rootPkg.version);
  assert.equal(pkg.publisher, "t4vn");
  assert.equal(pkg.displayName, "%displayName%");
  assert.equal(nlsEn.displayName, "Vibecode Studio — AI Coding Team, Teach, n8n & Deploy");
  assert.equal(pkg.homepage, "https://vibecode.t4vn.com");
  assert.deepEqual(pkg.repository, {
    type: "git",
    url: "https://github.com/T4VN/VibeCode-Studio.git",
    directory: "packages/vscode-extension",
  });
  assert.deepEqual(pkg.bugs, {
    url: "https://github.com/T4VN/VibeCode-Studio/issues",
    email: "security@t4vn.com",
  });
  assert.equal(pkg.qna, "https://github.com/T4VN/VibeCode-Studio/issues");
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.length >= 5 && pkg.keywords.length <= 30);
  assert.deepEqual(pkg.galleryBanner, { color: "#121715", theme: "dark" });
  assert.ok(pkg.capabilities && typeof pkg.capabilities === "object");

  // Optional Vibecode Dark & Vibecode Light themes
  const themes = contributes.themes as Array<{ label: string; uiTheme: string; path: string }>;
  assert.deepEqual(themes, [
    { label: "Vibecode Dark", uiTheme: "vs-dark", path: "./themes/vibecode-dark.json" },
    { label: "Vibecode Light", uiTheme: "vs", path: "./themes/vibecode-light.json" },
  ]);

  for (const themeEntry of themes) {
    const themeFile = path.join(extDir, themeEntry.path);
    assert.equal(existsSync(themeFile), true, `Missing theme file: ${themeFile}`);
    const buf = readFileSync(themeFile);
    assert.equal(buf[0], 0x7b, `${themeEntry.path} must start with '{' (zero UTF-8 BOM)`);
    const rawText = buf.toString("utf8");
    assert.doesNotMatch(
      rawText,
      /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff|#16141f|#e9e5fc/i,
      `${themeEntry.path} must contain zero blue or purple hexes`,
    );
    assert.doesNotMatch(
      rawText,
      /"(modernUI\.|modernPanel\.|modernActivityBar)/,
      `${themeEntry.path} must omit desktop-only modernUI workbench patch tokens`,
    );
    const parsed = JSON.parse(rawText) as { name: string; type: string; colors: Record<string, string>; tokenColors: unknown[] };
    assert.equal(parsed.name, themeEntry.label);
    assert.ok(parsed.colors["button.background"], `Expected button.background in ${themeEntry.path}`);
    assert.ok(Array.isArray(parsed.tokenColors));
  }

  // Marketplace icon must be valid PNG >= 128x128
  const iconBuf = readFileSync(path.join(extDir, "media", "icon.png"));
  assert.equal(iconBuf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "icon.png must have PNG signature");
  const iconWidth = iconBuf.readUInt32BE(16);
  const iconHeight = iconBuf.readUInt32BE(20);
  assert.ok(iconWidth >= 128 && iconHeight >= 128, `Expected icon.png >= 128x128, got ${iconWidth}x${iconHeight}`);

  // Marketplace README & CHANGELOG: zero BOM, HTTPS-only image URLs
  const readmeBuf = readFileSync(path.join(extDir, "README.md"));
  const changelogBuf = readFileSync(path.join(extDir, "CHANGELOG.md"));
  assert.notEqual(readmeBuf[0], 0xef, "README.md must not carry a UTF-8 BOM");
  assert.notEqual(changelogBuf[0], 0xef, "CHANGELOG.md must not carry a UTF-8 BOM");
  const readme = readmeBuf.toString("utf8");
  const mdImageUrls = [...readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]);
  const htmlImageUrls = [...readme.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]);
  const allImages = [...mdImageUrls, ...htmlImageUrls];
  assert.ok(allImages.length >= 1, "Expected README.md to include at least one HTTPS product screenshot");
  for (const imgUrl of allImages) {
    assert.match(imgUrl, /^https:\/\//, `Marketplace README image must use https://, got: ${imgUrl}`);
  }

  // Built .vsix archive contents & extension.vsixmanifest Marketplace properties
  const vsixEntries = parseZipEntries(readFileSync(vsixPath));
  for (const requiredEntry of [
    "[Content_Types].xml",
    "extension.vsixmanifest",
    "extension/package.json",
    "extension/package.nls.json",
    "extension/package.nls.vi.json",
    "extension/README.md",
    "extension/CHANGELOG.md",
    "extension/LICENSE.txt",
    "extension/media/icon.png",
    "extension/themes/vibecode-dark.json",
    "extension/themes/vibecode-light.json",
  ]) {
    assert.equal(vsixEntries.has(requiredEntry), true, `Expected .vsix to pack ${requiredEntry}`);
  }

  const contentTypes = vsixEntries.get("[Content_Types].xml")!.toString("utf8");
  assert.doesNotMatch(contentTypes, /Extension="\./, "[Content_Types].xml Extension values must follow OPC (no leading dot)");

  const manifestXml = vsixEntries.get("extension.vsixmanifest")!.toString("utf8");
  assert.match(
    manifestXml,
    new RegExp(`<Identity Language="en-US" Id="vibecode-studio" Version="${expectedVersion.replaceAll(".", "\\.")}" Publisher="t4vn"/>`),
  );
  assert.match(
    manifestXml,
    /<DisplayName>Vibecode Studio — AI Coding Team, Teach, n8n &amp; Deploy<\/DisplayName>/,
  );
  assert.match(manifestXml, /<GalleryFlags>Public<\/GalleryFlags>/);
  assert.match(manifestXml, /<Tags>[^<]*multi-agent[^<]*<\/Tags>/);
  assert.match(manifestXml, /Id="Microsoft\.VisualStudio\.Services\.Links\.Source"\s+Value="https:\/\/github\.com\/T4VN\/VibeCode-Studio\.git"/);
  assert.match(manifestXml, /Id="Microsoft\.VisualStudio\.Services\.Branding\.Color"\s+Value="#121715"/);
  assert.match(manifestXml, /Id="Microsoft\.VisualStudio\.Services\.Branding\.Theme"\s+Value="dark"/);
  assert.match(manifestXml, /Id="Microsoft\.VisualStudio\.Services\.GitHubFlavoredMarkdown"\s+Value="true"/);
  assert.match(manifestXml, /Type="Microsoft\.VisualStudio\.Services\.Content\.Changelog"\s+Path="extension\/CHANGELOG\.md"/);

  const packedPkg = JSON.parse(vsixEntries.get("extension/package.json")!.toString("utf8"));
  assert.equal("configurationDefaults" in (packedPkg.contributes ?? {}), false);
});

test("Extension webviews enforce responsive narrow-sidebar/split-pane CSS, WCAG AA contrast tokens, focus-visible rings, and aria-labels", async (t) => {
  t.after(() => setHostApp(""));
  setHostApp("Vibecode Studio");
  const appColors = pageColorsCss();
  // The welcome page's module also imports `vscode`, which only exists inside the editor.
  const hooks = registerHooks({
    resolve: (specifier, context, next) =>
      specifier === "vscode" ? { url: "data:text/javascript,export default {}; export const env = { appName: 'Vibecode Studio', language: 'vi' }; export const workspace = { getConfiguration: () => ({ get: () => 'auto' }) };", shortCircuit: true } : next(specifier, context),
  });
  t.after(() => hooks.deregister());
  const { buildSidebarHtml, formatLiveStreamPreview } = await import("../packages/vscode-extension/src/sidebar-webview.ts");
  const { buildOnboardingPanelHtml } = await import("../packages/vscode-extension/src/onboarding.ts");

  assert.equal(
    formatLiveStreamPreview('Mình sẽ tạo trang cho bạn:\n<vibe-file path="index.html"><h1>Hi</h1></vibe-file>\n<vibe-file path="app.js">const a = 1;', "vi"),
    "Mình sẽ tạo trang cho bạn:\n\n[Đang viết tệp: index.html...]\n\n[Đang viết tệp: app.js...]",
  );
  assert.equal(
    formatLiveStreamPreview('Creating files:\n<vibe-file path="src/main.ts">export const x = 1;', "en"),
    "Creating files:\n\n[Writing file: src/main.ts...]",
  );
  assert.doesNotMatch(
    formatLiveStreamPreview('Intro\n<vibe-file path="a.ts">code</vibe-file>\n<vibe-file', "en"),
    /<vibe-file/i,
  );

  assert.match(appColors, /:focus-visible\s*\{[\s\S]*outline:\s*2px solid var\(--vb-focus\)/);
  assert.match(appColors, /--vb-muted:\s*#a1a1aa/);
  assert.match(appColors, /--vb-ok:\s*#116329/);
  assert.match(appColors, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(appColors, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

  const sidebarChat = buildSidebarHtml({
    activeTab: "vibe",
    persona: "dev",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    customBaseUrl: "http://localhost:11434/v1/chat/completions",
    userLabel: "long.user@enterprise.t4vn.com",
    configuredProviders: [],
    activeFilePath: "src/index.ts",
    gitSummary: "main",
    diagnosticCount: 0,
    messages: [],
    ecosystem: [],
    isBusy: false,
    agentSettings: {
      engine: "antigravity",
      roles: { planner: "", coder: "", reviewer: "" },
      secondaryCoder: "",
      models: {},
      roleModels: {},
      parallelCoders: false,
      crossAudit: false,
      decisionGate: false,
      uiCheck: false,
      template: "standard",
      fallback: [],
      customRoles: [
        {
          id: "ux-auditor",
          name: "UX Auditor",
          agent: "",
          stage: "review",
          access: "read",
          instructions: "Check responsive breakpoints.",
          enabled: true,
        },
      ],
    },
    agentModels: {},
    cliStatuses: [],
    runMode: "chat",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: false,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "all",
    deployProvider: "cloudflare",
  });

  assert.match(sidebarChat, /@media \(max-width: 295px\)/);
  assert.match(sidebarChat, /aria-label="Cuộc trò chuyện mới"/);
  assert.match(sidebarChat, /aria-label="Gửi tin nhắn"/);
  assert.match(sidebarChat, /id="vb-prompt"[^>]*aria-label="/);
  assert.match(sidebarChat, /!e\.isComposing && e\.keyCode !== 229/);
  assert.doesNotMatch(sidebarChat, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

  const onboardingHtml = buildOnboardingPanelHtml("beginner");
  assert.match(onboardingHtml, /<title>Chào mừng đến Vibecode Studio<\/title>/);
  assert.match(onboardingHtml, /minmax\(min\(100%, 280px\), 1fr\)/);
  assert.match(onboardingHtml, /@media \(max-width: 560px\)/);
  assert.doesNotMatch(onboardingHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

  const onboardingEnHtml = buildOnboardingPanelHtml("pro", "en");
  assert.match(onboardingEnHtml, /<html lang="en">/);
  assert.match(onboardingEnHtml, /<title>Welcome to Vibecode Studio<\/title>/);
  assert.match(onboardingEnHtml, /Fast · Full Control/);
  assert.doesNotMatch(onboardingEnHtml, /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff/i);
});

test("OnboardingPanel revives persisted tabs, disposes completed/duplicate zombie tabs, sets logo.svg iconPath, and closes redundant Welcome tabs safely", async () => {
  interface SimTab {
    label: string;
    input?: unknown;
    isActive?: boolean;
    group?: { viewColumn: number };
  }
  let tabs: SimTab[] = [];
  const closedCalls: Array<{ closed: SimTab[]; preserveFocus?: boolean }> = [];
  const createdPanels: Array<{
    title: string;
    iconPath?: unknown;
    html: string;
    disposed: boolean;
    revealCount: number;
  }> = [];

  const mockVscode = {
    Uri: {
      joinPath: (base: { path: string }, ...parts: string[]) => ({
        path: [base.path.replace(/\/+$/, ""), ...parts].join("/"),
        toString() {
          return `file://${this.path}`;
        },
      }),
    },
    ViewColumn: { One: 1 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    commands: {
      executeCommand: async () => undefined,
    },
    env: {
      appName: "Vibecode Studio",
      language: "vi",
    },
    workspace: {
      getConfiguration: () => ({
        get: () => "auto",
        update: async () => undefined,
        inspect: () => undefined,
      }),
    },
    window: {
      showErrorMessage: async () => undefined,
      tabGroups: {
        get all() {
          return [{ isActive: true, viewColumn: 1, tabs }];
        },
        close: async (target: SimTab | readonly SimTab[], preserveFocus?: boolean) => {
          const list = Array.isArray(target) ? [...target] : [target];
          closedCalls.push({ closed: list, preserveFocus });
          tabs = tabs.filter((t) => !list.includes(t));
          return true;
        },
      },
      createWebviewPanel: (_viewType: string, initialTitle: string) => {
        const rec = {
          title: initialTitle,
          iconPath: undefined as unknown,
          html: "",
          disposed: false,
          revealCount: 0,
        };
        createdPanels.push(rec);
        const disposeCbs: Array<() => void> = [];
        return {
          viewType: "vibecode.onboarding",
          get title() {
            return rec.title;
          },
          set title(v: string) {
            rec.title = v;
          },
          get iconPath() {
            return rec.iconPath;
          },
          set iconPath(v: unknown) {
            rec.iconPath = v;
          },
          webview: {
            options: {},
            get html() {
              return rec.html;
            },
            set html(v: string) {
              rec.html = v;
            },
            onDidReceiveMessage: () => ({ dispose() {} }),
            postMessage: async () => true,
          },
          reveal: () => {
            rec.revealCount += 1;
          },
          dispose: () => {
            if (rec.disposed) return;
            rec.disposed = true;
            for (const fn of disposeCbs) fn();
          },
          onDidDispose: (cb: () => void) => {
            disposeCbs.push(cb);
            return { dispose() {} };
          },
        };
      },
    },
  };

  const mockKey = "__vibecodeOnboardingTestVscodeMock";
  (globalThis as Record<string, unknown>)[mockKey] = mockVscode;
  const hook = Module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,const m = globalThis.${mockKey}; export default m; export const Uri = m.Uri; export const env = m.env; export const ViewColumn = m.ViewColumn; export const ConfigurationTarget = m.ConfigurationTarget; export const commands = m.commands; export const workspace = m.workspace; export const window = m.window;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });

  try {
    const onboardingMod = await import(
      `../packages/vscode-extension/src/onboarding.ts?welcome-fix=${Date.now()}`
    );
    const { OnboardingPanel, ONBOARDING_COMPLETED_KEY, buildOnboardingPanelHtml } = onboardingMod;
    const state = new Map<string, unknown>();
    const ctx = {
      extensionUri: { path: "/ext/vibecode" },
      globalState: {
        get: (k: string) => state.get(k),
        update: async (k: string, v: unknown) => {
          state.set(k, v);
        },
      },
    };

    const makeRestored = () => {
      let title = "Welcome";
      let html = "";
      let disposed = false;
      let iconPath: unknown;
      let options: unknown = {};
      const disposeCbs: Array<() => void> = [];
      return {
        get title() {
          return title;
        },
        get html() {
          return html;
        },
        get disposed() {
          return disposed;
        },
        get iconPath() {
          return iconPath;
        },
        get options() {
          return options;
        },
        panel: {
          viewType: "vibecode.onboarding",
          get title() {
            return title;
          },
          set title(v: string) {
            title = v;
          },
          get iconPath() {
            return iconPath;
          },
          set iconPath(v: unknown) {
            iconPath = v;
          },
          webview: {
            get options() {
              return options;
            },
            set options(v: unknown) {
              options = v;
            },
            get html() {
              return html;
            },
            set html(v: string) {
              html = v;
            },
            onDidReceiveMessage: () => ({ dispose() {} }),
            postMessage: async () => true,
          },
          reveal: () => {},
          dispose: () => {
            if (disposed) return;
            disposed = true;
            for (const fn of disposeCbs) fn();
          },
          onDidDispose: (cb: () => void) => {
            disposeCbs.push(cb);
            return { dispose() {} };
          },
        },
      };
    };

    // 1. Disposes zombie restored panel immediately when onboarding is already completed
    state.set(ONBOARDING_COMPLETED_KEY, true);
    const ob1 = new OnboardingPanel(ctx as never);
    const zombie = makeRestored();
    ob1.revive(zombie.panel as never);
    assert.equal(zombie.disposed, true);
    assert.equal(zombie.html, "");

    // 2. Adopts & hydrates restored panel when incomplete, sets logo.svg iconPath, closes built-in Welcome & duplicate onboarding tabs, preserves real file tabs
    state.set(ONBOARDING_COMPLETED_KEY, false);
    const adoptedTab: SimTab = {
      label: "Welcome",
      input: { viewType: "mainThreadWebview-vibecode.onboarding" },
      isActive: true,
      group: { viewColumn: 1 },
    };
    const staleOnboardingTab: SimTab = {
      label: "Welcome",
      input: { viewType: "mainThreadWebview-vibecode.onboarding" },
      isActive: false,
      group: { viewColumn: 1 },
    };
    const builtinWelcome: SimTab = { label: "Welcome", input: undefined, isActive: false };
    const builtinGetStarted: SimTab = { label: "Get Started", input: undefined, isActive: false };
    const userWelcomeFile: SimTab = {
      label: "Welcome",
      input: { uri: { path: "/ws/Welcome" } },
      isActive: false,
    };
    tabs = [adoptedTab, staleOnboardingTab, builtinWelcome, builtinGetStarted, userWelcomeFile];

    const ob2 = new OnboardingPanel(ctx as never);
    const revived = makeRestored();
    ob2.revive(revived.panel as never);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(revived.disposed, false);
    assert.equal(revived.title, "Chào mừng đến Vibecode Studio");
    assert.equal(String(revived.iconPath), "file:///ext/vibecode/media/logo.svg");
    assert.deepEqual(revived.options, { enableScripts: true, localResourceRoots: [] });
    assert.match(revived.html, /<title>Chào mừng đến Vibecode Studio<\/title>/);
    assert.deepEqual(tabs, [adoptedTab, userWelcomeFile]);
    assert.equal(closedCalls.at(-1)?.preserveFocus, true);

    // Calling open() after revive() reuses the revived panel instead of creating a 2nd panel
    ob2.open();
    assert.equal(createdPanels.length, 0);
    assert.match(revived.html, /@media \(max-height: 760px\)/);
    ob2.dispose();
    const enWelcome = buildOnboardingPanelHtml("pro", "en");
    assert.match(enWelcome, /data-ui-lang="vi"/);
    assert.match(enWelcome, /data-ui-lang="en"/);
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
  }

  // Verify third-party VS Code theme fallback for --vb-surface and multiline memory <textarea>
  const { pageColorsCss } = await import("../packages/vscode-extension/src/webview-ui-kit.ts");
  assert.match(pageColorsCss(), /--vb-surface:\s*var\(--vscode-editorWidget-background,\s*var\(--vscode-sideBar-background\)\)/);
  const { buildSidebarHtml } = await import("../packages/vscode-extension/src/sidebar-webview.ts");
  const memHtml = buildSidebarHtml({
    activeTab: "vibe",
    persona: "teach",
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
    customBaseUrl: "",
    userLabel: null,
    configuredProviders: [],
    activeFilePath: null,
    gitSummary: "",
    diagnosticCount: 0,
    messages: [
      {
        role: "assistant",
        text: "ok",
        memorySuggestion: { id: "m1", source: "chat", notes: ["Always keep CSS responsive."] },
      },
    ],
    ecosystem: [],
    isBusy: false,
    agentSettings: {
      engine: "claude-code",
      roles: { planner: "", coder: "", reviewer: "" },
      secondaryCoder: "",
      roleModels: { planner: "", coder: "", secondaryCoder: "", reviewer: "" },
      models: {},
      efforts: {},
      parallelCoders: false,
      crossAudit: false,
      decisionGate: false,
      uiCheck: false,
      teamTemplate: "standard",
      customRoles: [],
      fallback: [],
      acpCommand: "",
      acpArgs: [],
    },
    agentModels: {},
    cliStatuses: [],
    runMode: "chat",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: true,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "all",
    deployProvider: "cloudflare",
    suggestMemory: true,
  });
  assert.match(memHtml, /<textarea class="vb-memory-input" data-memory-note="0" rows="2"/);
  const settingsHtml = buildSidebarHtml({
    activeTab: "settings",
    persona: "teach",
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
    customBaseUrl: "",
    userLabel: null,
    configuredProviders: [],
    activeFilePath: null,
    gitSummary: "",
    diagnosticCount: 0,
    messages: [],
    ecosystem: [],
    isBusy: false,
    agentSettings: {
      engine: "claude-code",
      roles: { planner: "", coder: "", reviewer: "" },
      secondaryCoder: "",
      roleModels: { planner: "", coder: "", secondaryCoder: "", reviewer: "" },
      models: {},
      efforts: {},
      parallelCoders: false,
      crossAudit: false,
      decisionGate: false,
      uiCheck: false,
      teamTemplate: "standard",
      customRoles: [],
      fallback: [],
      acpCommand: "",
      acpArgs: [],
    },
    agentModels: {},
    cliStatuses: [],
    runMode: "chat",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: true,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "all",
    deployProvider: "cloudflare",
  });
  assert.match(settingsHtml, /<select id="vb-engine" data-searchable="true">/);
  assert.match(settingsHtml, /<select id="vb-model" data-searchable="true"/);
  assert.match(settingsHtml, /<select id="site-rules" data-searchable="true">/);
  assert.match(settingsHtml, /GitHub Copilot CLI/);
  assert.match(settingsHtml, /overscroll-behavior:\s*contain/);
  assert.match(settingsHtml, /const closeOpenPopovers = \(\) =>/);
  assert.match(settingsHtml, /window\.addEventListener\(\s*"scroll"/);
  assert.match(settingsHtml, /window\.addEventListener\(\s*"wheel"/);
  assert.match(settingsHtml, /window\.addEventListener\("blur", closeOpenPopovers\)/);
  assert.match(settingsHtml, /window\.addEventListener\("resize", closeOpenPopovers\)/);
  assert.doesNotMatch(settingsHtml, /opt\.scrollIntoView\(\{\s*block:\s*"nearest"\s*\}\)/);
  assert.match(settingsHtml, /id="vb-ui-language" class="vb-lang-pills" role="group" aria-labelledby="vb-ui-language-label"/);
  assert.doesNotMatch(settingsHtml, /<select[^>]*id="vb-ui-language"/);
  assert.match(settingsHtml, /data-ui-lang-pick="vi"/);
  assert.match(settingsHtml, /data-ui-lang-pick="en"/);
  assert.match(settingsHtml, /data-ui-lang-pick="auto"/);

  // n8n view enforces <= 1 primary CTA per card (dockerExposed setup box & multi-file local workflows)
  const n8nSource = readFileSync(path.join(rootDir, "packages/vscode-extension/src/automation/n8n-view.ts"), "utf8");
  assert.match(n8nSource, /const isExposed = Boolean\(env\.dockerContainerRunning && env\.dockerExposed\);/);
  assert.match(n8nSource, /class="vb-btn\$\{isExposed \? "" : " vb-btn-primary"\}" data-action="openN8nUi"/);
  assert.match(n8nSource, /class="vb-btn-sm\$\{idx === 0 \? " vb-btn-primary" : ""\}" data-action="pushFile"/);

  // Extension manifest exposes quick language switching, application-scoped 3-mode persona, GitHub Copilot CLI (ACP), and v1.6.0 commands & safe-off application settings
  const pkgJson = JSON.parse((await import("node:fs")).readFileSync(path.resolve("packages/vscode-extension/package.json"), "utf8"));
  const nlsVi = JSON.parse((await import("node:fs")).readFileSync(path.resolve("packages/vscode-extension/package.nls.vi.json"), "utf8"));
  const nlsEn = JSON.parse((await import("node:fs")).readFileSync(path.resolve("packages/vscode-extension/package.nls.json"), "utf8"));
  assert.equal(pkgJson.version, "1.6.3");
  assert.ok(pkgJson.contributes.commands.some((c: { command: string }) => c.command === "vibecode.switchLanguage"));
  assert.ok(pkgJson.contributes.menus["view/title"].some((m: { command: string }) => m.command === "vibecode.switchLanguage"));
  for (const cmdId of [
    "vibecode.compactChat",
    "vibecode.switchSpec",
    "vibecode.manageHooks",
    "vibecode.runBeforeCommitHooks",
    "vibecode.openLiveFeed",
  ]) {
    assert.ok(pkgJson.contributes.commands.some((c: { command: string }) => c.command === cmdId), `Missing command ${cmdId}`);
  }
  const props = pkgJson.contributes.configuration.properties;
  assert.equal(props["vibecode.persona"].scope, "application");
  assert.deepEqual(props["vibecode.persona"].enum, ["dev", "teach", "fde"]);
  assert.ok(props["vibecode.engine"].enum.includes("copilot"));
  assert.equal(props["vibecode.agents.copilotPath"].scope, "machine");
  assert.equal(props["vibecode.hooks.enabled"].scope, "application");
  assert.equal(props["vibecode.hooks.enabled"].default, false);
  assert.equal(props["vibecode.agents.commandLoopMode"].scope, "application");
  assert.equal(props["vibecode.agents.commandLoopMode"].default, "off");
  assert.deepEqual(props["vibecode.agents.commandLoopMode"].enum, ["off", "ask", "approved-scripts"]);
  assert.equal(props["vibecode.agents.semanticMergeArbiter"].scope, "application");
  assert.equal(props["vibecode.agents.semanticMergeArbiter"].default, false);
  for (const match of JSON.stringify(pkgJson).matchAll(/"%([^%]+)%"/g)) {
    const key = match[1];
    assert.equal(typeof nlsVi[key], "string", `Missing key ${key} in package.nls.vi.json`);
    assert.equal(typeof nlsEn[key], "string", `Missing key ${key} in package.nls.json`);
  }
});

