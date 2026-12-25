import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extBundlePath = path.join(rootDir, "packages", "vscode-extension", "dist", "extension.cjs");
const vsixPath = path.join(
  rootDir,
  "packages",
  "vscode-extension",
  "build",
  "vibecode-ai-1.0.0.vsix",
);

test("Compiled VS Code extension (dist/extension.cjs) integrates with VS Code Extension Host, ecosystems, secrets, debug & .vsix", async () => {
  assert.equal(existsSync(extBundlePath), true, "Expected dist/extension.cjs to be built");

  const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
  const executedCommands: Array<{ cmd: string; args: unknown[] }> = [];
  const appliedEdits: Array<{ ops: unknown[] }> = [];
  const debugSessions: Array<{ folder: unknown; config: unknown }> = [];
  const secretMap = new Map<string, string>();
  const configMap = new Map<string, unknown>([
    ["vibecode.provider", "gemini"],
    ["vibecode.model", "gemini-2.5-flash"],
    ["vibecode.customBaseUrl", "http://localhost:11434/v1/chat/completions"],
    ["vibecode.persona", "dev"],
    ["vibecode.accountOrigin", "https://account.t4vn.com"],
  ]);

  let registeredWebviewProvider: { resolveWebviewView: (v: unknown) => void } | null = null;
  const registeredWebviewProviders = new Map<string, { resolveWebviewView: (v: unknown) => void }>();
  let registeredCodeActionProvider: {
    provideCodeActions: (doc: unknown, range: unknown, ctx: unknown) => unknown[];
  } | null = null;
  let registeredContentProvider: {
    provideTextDocumentContent: (uri: unknown) => string;
  } | null = null;
  let registeredUriHandler: unknown = null;
  const statusItems: Array<{ text: string; command?: string }> = [];
  const terminalCommands: string[] = [];
  interface MockWebviewPanelRecord {
    viewType: string;
    title: string;
    column: unknown;
    options: unknown;
    html: string;
    disposed: boolean;
    revealCount: number;
    sendMessage: (msg: Record<string, unknown>) => Promise<void>;
    panel: {
      viewType: string;
      title: string;
      webview: {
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

  const existingFiles = new Set(["/ws/main.py", "/ws/pyproject.toml", "/ws/src/index.ts"]);
  const builds: string[] = [];
  let buildExitCode = 0;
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
    env: {
      uriScheme: "vibecode",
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
      registerWebviewViewProvider: (id: string, provider: { resolveWebviewView: (v: unknown) => void }) => {
        registeredWebviewProviders.set(id, provider);
        if (id === "vibecode.sidebarView") registeredWebviewProvider = provider;
        return { dispose() {} };
      },
      createWebviewPanel: (viewType: string, title: string, column: unknown, options: unknown) => {
        let html = "";
        let messageListener: ((msg: Record<string, unknown>) => unknown) | null = null;
        const disposeListeners: Array<() => void> = [];
        const record: MockWebviewPanelRecord = {
          viewType,
          title,
          column,
          options,
          get html() {
            return html;
          },
          set html(v: string) {
            html = v;
          },
          disposed: false,
          revealCount: 0,
          sendMessage: async (msg: Record<string, unknown>) => {
            await messageListener?.(msg);
          },
          panel: {
            viewType,
            title,
            webview: {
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
              postMessage: async () => true,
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
      getConfiguration: (section: string) => ({
        get: (key: string) => configMap.get(`${section}.${key}`),
        update: async (key: string, val: unknown) => {
          configMap.set(`${section}.${key}`, val);
        },
      }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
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
    };

    const subscriptions: Array<{ dispose?: () => void }> = [];
    const globalStateMap = new Map<string, unknown>();
    ext.activate({
      subscriptions,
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

    // 1. Verify registrations
    assert.ok(registeredWebviewProvider, "WebviewViewProvider must be registered");
    assert.ok(registeredWebviewProviders.has("vibecode.n8nView"), "n8nView must be registered");
    assert.ok(registeredWebviewProviders.has("vibecode.cronView"), "cronView must be registered");
    assert.ok(registeredCodeActionProvider, "CodeActionProvider must be registered");
    assert.ok(registeredContentProvider, "TextDocumentContentProvider must be registered");
    assert.ok(registeredUriHandler, "UriHandler must be registered");
    assert.equal(statusItems.length, 2, "Expected 2 status bar items (T4VN Account + Persona)");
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
        onDidReceiveMessage: (cb: (m: unknown) => void) => {
          onMessageCb = cb;
        },
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Nhánh main, 2 tệp chưa commit/);
    assert.match(renderedHtml, /1 lỗi, cảnh báo/);
    assert.match(renderedHtml, /body\.vscode-light/, "The panel needs its own colours in light themes");
    assert.match(renderedHtml, /\.vb-btn-primary:hover \{[^}]*color: #ffffff/);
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
    assert.match(renderedHtml, /Viết đặc tả/);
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
    assert.match(renderedHtml, /#6d55e8/);
    assert.doesNotMatch(renderedHtml, /#2f81f7/);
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
      assert.doesNotMatch(kept, /cloudflare\.config\.ts|package\.json/);
      // Without a save the files would stay empty on disk.
      vscodeMock.workspace.openTextDocument = (async (uri: MockUri) => ({
        isDirty: true, lineCount: 0, getText: () => "", save: async () => Boolean(saved.push(uri.path)),
      })) as unknown as typeof openBefore;
      const replaced = await initWith("Ghi đè", present);
      vscodeMock.workspace.openTextDocument = openBefore;
      assert.ok(saved.includes("/ws/cloudflare.config.ts") && !saved.includes("/ws/package.json"), saved.join());
      assert.match(replaced, /cloudflare\.config\.ts/);
      assert.doesNotMatch(replaced, /\/ws\/package\.json/);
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
    try {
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

    // Verify Custom Roles (presets + free-form add, move, toggle, remove) in Settings tab
    await onMessageCb?.({ type: "switchTab", tab: "settings" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /Thêm vai trò riêng cho đội/);
    assert.match(renderedHtml, /data-action="addPresetRole"/);
    assert.match(renderedHtml, /id="vb-open-custom-role"/);

    // Verify Secondary Coder, Decision Gate, Cross-Audit, Role Model pin, and Opus Dual-Audit preset in Settings tab
    assert.match(renderedHtml, /id="vb-role-secondary-coder"/);
    assert.match(renderedHtml, /id="vb-decision-gate"/);
    assert.match(renderedHtml, /id="vb-cross-audit"/);
    assert.match(renderedHtml, /data-action="presetOpusDualAudit"/);

    configMap.set("vibecode.agents.fallback", ["codex"]);
    await onMessageCb?.({ type: "presetOpusDualAudit" });
    for (
      let i = 0;
      i < 150 && !renderedHtml.includes('value="claude-code|opus" selected');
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
    assert.match(renderedHtml, /value="claude-code\|opus" selected/);

    await onMessageCb?.({
      type: "saveAgents",
      engine: "antigravity",
      engineModel: "gemini-x",
      planner: "claude-code",
      plannerModel: "sonnet",
      coder: "antigravity",
      coderModel: "pro",
      uiCheck: true,
      secondaryCoder: "codex",
      reviewer: "claude-code",
      parallel: true,
      crossAudit: false,
      decisionGate: false,
      template: "standard",
      fallback: ["api-custom"],
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(configMap.get("vibecode.agents.secondaryCoder"), "codex");
    assert.equal(configMap.get("vibecode.agents.crossAudit"), false);
    assert.equal(configMap.get("vibecode.agents.decisionGate"), false);
    assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {
      planner: "sonnet",
      coder: "pro",
      reviewer: "opus",
    });
    assert.equal(configMap.get("vibecode.agents.uiCheck"), true);
    assert.deepEqual(configMap.get("vibecode.agents.models"), { antigravity: "gemini-x" });
    await onMessageCb?.({ type: "saveAgents", engine: "antigravity", engineModel: "" });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(configMap.get("vibecode.agents.models"), {}, "An empty model goes back to the default");
    configMap.set("vibecode.agents.uiCheck", false);

    // The other team has one coder and no pinned models, whatever was chosen before.
    await onMessageCb?.({ type: "presetClaudeAgyTeam" });
    for (let i = 0; i < 150 && configMap.get("vibecode.agents.template") !== "ui"; i++) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(configMap.get("vibecode.agents.secondaryCoder"), "");
    assert.deepEqual(configMap.get("vibecode.agents.roleModels"), {});

    await onMessageCb?.({ type: "addPresetRole", preset: "ui-ux-designer" });
    await new Promise((r) => setTimeout(r, 30));
    await onMessageCb?.({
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
    await new Promise((r) => setTimeout(r, 30));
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

    await onMessageCb?.({ type: "moveCustomRole", roleId: rolesAfterAdd[1].id, dir: "up" });
    await new Promise((r) => setTimeout(r, 30));
    const rolesAfterMove = configMap.get("vibecode.agents.customRoles") as Array<{ id: string }>;
    assert.equal(rolesAfterMove[0].id, rolesAfterAdd[1].id);

    await onMessageCb?.({ type: "toggleCustomRole", roleId: rolesAfterAdd[1].id });
    await new Promise((r) => setTimeout(r, 30));
    const rolesAfterToggle = configMap.get("vibecode.agents.customRoles") as Array<{ enabled: boolean }>;
    assert.equal(rolesAfterToggle[0].enabled, false);

    await onMessageCb?.({ type: "removeCustomRole", roleId: "ui-ux-designer" });
    await onMessageCb?.({ type: "removeCustomRole", roleId: rolesAfterAdd[1].id });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(configMap.get("vibecode.agents.customRoles"), []);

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

    // Verify Vibecode n8n & Cloudflare Cron Activity Bar webviews render with purple theme + CSP nonce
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
    assert.match(n8nHtml, /#6d55e8/);
    assert.doesNotMatch(n8nHtml, /#2f81f7/);

    // Verify 1-click Get API Key opens /settings/api and modal installN8n works cleanly even when onDidCloseTerminal is omitted
    const urlsBeforeN8nKey = openedUrls.length;
    await n8nOnMessage?.({ type: "openApiKeySettings" });
    assert.ok(
      openedUrls.slice(urlsBeforeN8nKey).some((u) => u.includes("/settings/api")),
      "Expected Get API Key to open /settings/api in browser",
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
    assert.match(cronHtml, /#6d55e8/);
    assert.doesNotMatch(cronHtml, /#2f81f7/);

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
    assert.match(renderedHtml, /data-action="openOnboarding"/);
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
    assert.equal(firstOnboarding.disposed, false);
    assert.equal(
      globalStateMap.get("vibecode.onboardingV2Completed"),
      undefined,
      "Opening first-launch onboarding panel must not prematurely mark completed or alter persona",
    );
    assert.equal(configMap.get("vibecode.persona"), "dev");

    // Verify strict CSP nonce on both <style> and <script>, Vibecode Purple palette, zero blue hexes, and track cards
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
    assert.match(firstOnboarding.html, /#6d55e8/);
    assert.doesNotMatch(firstOnboarding.html, /#2f81f7|#0078d4|#4493f8|#60a5fa/i);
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
      assert.match(renderedHtml, /#6d55e8/);
      assert.doesNotMatch(renderedHtml, /#2f81f7/);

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
    } finally {
      configMap.set("vibecode.persona", "dev");
    }

    // 5. Verify Dev <-> Teach persona toggle
    assert.equal(configMap.get("vibecode.persona"), "dev");
    await registeredCommands.get("vibecode.toggleTeachMode")!();
    assert.equal(configMap.get("vibecode.persona"), "teach");

    // 6. Verify LiveServer delegation & 1-click extension install
    await registeredCommands.get("vibecode.livePreview")!();
    assert.ok(executedCommands.some((c) => c.cmd === "extension.liveServer.goOnline"));

    await registeredCommands.get("vibecode.installExtensionPack")!();
    assert.ok(
      executedCommands.some((c) => c.cmd === "workbench.extensions.installExtension"),
    );

    // 7. Verify F5 launch.json + tasks.json auto-configuration & startDebugging
    await registeredCommands.get("vibecode.startDebugging")!();
    assert.ok(appliedEdits.length >= 1);
    assert.equal(debugSessions.length, 1);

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
  assert.equal(existsSync(vsixPath), true, "Expected vibecode-ai-1.0.0.vsix to exist");
  const verifyOut = execFileSync(
    process.execPath,
    [path.join(rootDir, "apps", "desktop", "scripts", "assemble-distro.mjs"), "--verify"],
    { cwd: rootDir, encoding: "utf8" },
  );
  assert.match(verifyOut, /verify/i);
});
