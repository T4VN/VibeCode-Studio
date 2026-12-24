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
  let registeredCodeActionProvider: {
    provideCodeActions: (doc: unknown, range: unknown, ctx: unknown) => unknown[];
  } | null = null;
  let registeredContentProvider: {
    provideTextDocumentContent: (uri: unknown) => string;
  } | null = null;
  let registeredUriHandler: unknown = null;
  const statusItems: Array<{ text: string; command?: string }> = [];
  const terminalCommands: string[] = [];

  class MockUri {
    scheme: string;
    path: string;
    query: string;
    fsPath: string;
    constructor(scheme: string, p: string, query = "") {
      this.scheme = scheme;
      this.path = p;
      this.query = query;
      this.fsPath = p;
    }
    toString() {
      return `${this.scheme}://${this.path}${this.query ? `?${this.query}` : ""}`;
    }
    static parse(s: string) {
      const u = new URL(s);
      return new MockUri(u.protocol.replace(":", ""), u.pathname, u.search.replace(/^\?/, ""));
    }
    static from(opts: { scheme: string; path: string; query?: string }) {
      return new MockUri(opts.scheme, opts.path, opts.query ?? "");
    }
    static joinPath(base: MockUri, ...segs: string[]) {
      return new MockUri(base.scheme, [base.path.replace(/\/+$/, ""), ...segs].join("/"));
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

  const vscodeMock = {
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
      registerWebviewViewProvider: (_id: string, provider: typeof registeredWebviewProvider) => {
        registeredWebviewProvider = provider;
        return { dispose() {} };
      },
      createTerminal: () => ({
        show() {},
        sendText: (cmd: string) => terminalCommands.push(cmd),
        exitStatus: undefined,
      }),
      showInformationMessage: async () => "Later",
      showWarningMessage: async () => undefined,
      showErrorMessage: async () => undefined,
      showQuickPick: async (items: Array<{ value?: string } | string>) => items[0],
      showInputBox: async () => "test-api-key-123",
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
        stat: async () => ({}),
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
    ext.activate({
      subscriptions,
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
    assert.ok(registeredCodeActionProvider, "CodeActionProvider must be registered");
    assert.ok(registeredContentProvider, "TextDocumentContentProvider must be registered");
    assert.ok(registeredUriHandler, "UriHandler must be registered");
    assert.equal(statusItems.length, 2, "Expected 2 status bar items (T4VN Account + Persona)");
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
    assert.match(renderedHtml, /Branch main, 2 uncommitted file/);
    assert.match(renderedHtml, /1 diagnostic\(s\)/);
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

    // 3b. Switch to Run & Deploy tab and verify clickable installSingleExt + generateCommitMessage + handlers
    await onMessageCb?.({ type: "switchTab", tab: "deploy" });
    await new Promise((r) => setTimeout(r, 30));
    assert.match(renderedHtml, /data-action="installSingleExt"/);
    assert.match(renderedHtml, /data-action="generateCommitMessage"/);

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

    // 4. Verify SecretStorage BYOK save & wipe
    await registeredCommands.get("vibecode.configureApiKey")!();
    assert.equal(secretMap.get("vibecode.byok.gemini"), "test-api-key-123");
    await registeredCommands.get("vibecode.wipeApiKeys")!();
    assert.equal(secretMap.size, 0);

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
