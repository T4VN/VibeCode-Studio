import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { ENGLISH_TEXTS, tr } from "../packages/deployers/src/index.ts";
import { PARTIAL_CATALOGS } from "../packages/deployers/src/texts-en.ts";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

const vscodeState = globalThis as { vibecodeTestLanguage?: string };
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const vscode = {
              env: { appName: "Vibecode Studio", language: "en" },
              workspace: {
                getConfiguration: () => ({ get: (key, fallback) => (key === "uiLanguage" ? globalThis.vibecodeTestLanguage : fallback) }),
                findFiles: async () => [], workspaceFolders: [{ uri: { path: "/ws", fsPath: "/ws" } }], asRelativePath: String,
              },
              Uri: {
                parse: (path) => ({ path }),
                joinPath: (uri) => uri,
                from: (parts) => ({ ...parts, toString: () => parts.scheme + ":" + parts.path }),
              },
              RelativePattern: class {},
              EventEmitter: class {
                event = () => ({ dispose() {} });
                fire() {}
                dispose() {}
              },
              ViewColumn: { Beside: 2 },
            };
            export default vscode;
            export const { env, workspace, Uri, RelativePattern, EventEmitter, ViewColumn } = vscode;`)}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});

const ext = (file: string) => import(`../packages/vscode-extension/src/${file}`);
const { buildSidebarHtml } = await ext("sidebar-webview.ts");
const { buildTeamBoardHtml } = await ext("team-board.ts");
const { buildLiveFeedHtml } = await ext("live-feed.ts");
const { buildOnboardingPanelHtml } = await ext("onboarding.ts");
const { buildFdeWorkbenchHtml } = await ext("fde/fde-workbench.ts");
const { buildFeedbackHtml } = await ext("feedback-form.ts");
const { VibecodeN8nViewProvider } = await ext("automation/n8n-view.ts");
const { buildN8nPreviewHtml } = await ext("automation/n8n-preview-graph.ts");
const { VibecodeCronViewProvider } = await ext("automation/cron-view.ts");

async function renderView(provider: { resolveWebviewView(view: unknown): void; refresh(): Promise<void> }): Promise<string> {
  const webview = { options: {}, html: "", onDidReceiveMessage() {}, postMessage: async () => true };
  provider.resolveWebviewView({ webview });
  await provider.refresh();
  return webview.html;
}

const customRole = { id: "ux", name: "UX", agent: "", stage: "review", access: "read", instructions: "Check.", enabled: true };
const sidebarState = {
  persona: "dev", provider: "gemini", model: "gemini-3.5-flash-lite", customBaseUrl: "", userLabel: null, configuredProviders: ["gemini"],
  activeFilePath: "src/index.ts", gitSummary: "main", diagnosticCount: 2, ecosystem: [{ id: "a.b", label: "AB", pack: "debug", installed: false }], isBusy: false,
  messages: [
    { role: "user", text: "Hello" },
    {
      role: "assistant",
      text: "Done",
      files: [{ path: "a.ts", content: "1" }],
      applied: ["a.ts"],
      postApply: {
        state: "done",
        checks: [{ command: "npm test", result: "passed" }],
        changedByChecks: ["a.ts"],
      },
      memorySuggestion: {
        id: "mem-1",
        source: "chat",
        notes: ["Use pnpm in this workspace"],
        more: 1,
      },
      usage: {
        source: "api",
        calls: 4,
        inputTokens: 3200,
        outputTokens: 840,
        costUsd: 0.01,
      },
    },
    {
      role: "assistant",
      text: "Meeting summary",
      meeting: {
        request: "Add booking page",
        round: 1,
        calls: 6,
        state: "waiting",
        sameModel: true,
        missing: ["risk"],
        opinions: {
          product: { recommendation: "Keep booking form short", reuse: ["index.html"], concerns: ["Mobile layout"], questions: [] },
          tech: { recommendation: "Store in D1", reuse: ["db.ts"], concerns: [], questions: [] },
        },
        summary: {
          agreed: ["Keep existing header"],
          agreedAfterDebate: ["Confirm bookings manually in v1"],
          topics: [
            {
              id: "t1",
              question: "Require phone OTP?",
              options: [
                { id: "a", text: "Callback confirmation", backedBy: ["product"] },
                { id: "b", text: "SMS OTP", backedBy: ["tech"] },
              ],
            },
          ],
          questionsForUser: ["Opening hours?"],
        },
        replies: {
          product: { stances: [{ topicId: "t1", optionId: "a", reason: "No SMS fee" }] },
        },
      },
    },
    {
      role: "assistant",
      text: "Done",
      compactedCount: 6,
      changes: [
        { path: "b.ts", kind: "added", content: "1", baseHash: null, binary: false },
        { path: "c.ts", kind: "deleted", content: null, baseHash: "x", binary: true },
      ],
      arbiterMergedPaths: ["b.ts"],
      filesNotSaved: true,
      postApply: { state: "ready", checks: [] },
    },
  ],
  agentSettings: {
    engine: "claude-code", roles: { planner: "claude-code", coder: "codex", reviewer: "" }, secondaryCoder: "antigravity", models: {}, roleModels: {},
    parallelCoders: true, crossAudit: true, decisionGate: true, uiCheck: true, template: "standard", fallback: [], customRoles: [customRole],
  },
  agentModels: { codex: [{ id: "gpt", name: "GPT" }] }, runMode: "team",
  cliStatuses: [
    { id: "claude-code", path: "claude", version: "2.0.0", auth: "signed-in", plan: "pro" },
    { id: "codex", path: "codex", version: "1.0.0", auth: "signed-out" },
    { id: "antigravity", path: null, version: null, auth: "unknown" },
  ],
  onboarding: { visible: true, track: "beginner", activeStep: 1, aiReady: true, folderReady: false, promptTried: false },
  schedules: [{ id: "s", goal: "Tidy up", minutes: 30, repeat: "daily", nextRun: 1_800_000_000_000 }],
  missingLibraries: 2, isEmptyProject: true, clarify: [{ question: "Who is it for?", options: ["Me", "Everyone"] }],
  machine: [
    { id: "git", label: "Git", state: "outdated", found: "", purpose: "History", url: "https://git-scm.com/downloads" },
    { id: "cf", label: "Cloudflare cf", state: "missing", found: "", purpose: "Cloudflare", command: "npm install -g cf" },
  ],
  progress: [], awaitingPlan: true, hasWorkspaceFolder: true, undoableMessages: [], siteRules: "ecommerce", siteRegion: "all", deployProvider: "cloudflare",
  postApplyCheck: true,
  suggestMemory: true,
  showUsage: true,
  specMode: "meeting",
  workflows: [{ slug: "review-pr", title: "Review PR", scope: "project", filePath: ".vibecode/workflows/review-pr.md" }],
  specs: [
    { slug: "default", title: "", kind: "feature", dir: ".vibecode/specs", parts: ["requirements", "design", "tasks"], totalTasks: 4, doneTasks: 2, updatedAtMs: 1 },
    { slug: "fix-hmac", title: "Fix HMAC check", kind: "bugfix", dir: ".vibecode/specs/fix-hmac", parts: ["requirements", "tasks"], totalTasks: 2, doneTasks: 1, updatedAtMs: 2 },
  ],
  activeSpecSlug: "default",
  activePowers: [{ slug: "stripe-billing", title: "Stripe Billing", scope: "project", reason: "auto-trigger" }],
  suggestedPowers: [{ slug: "security-audit", title: "Security Audit" }],
  hookNotice: {
    hookId: "lint-on-save",
    hookName: "Lint check",
    event: "onSave",
    status: "prompt-ready",
    pendingPrompt: { filePath: "src/index.ts" },
  },
  liveFeedSummary: {
    stageLabel: "Coding",
    activeCount: 2,
    paused: true,
  },
};

async function allPages(lang: "vi" | "en"): Promise<Map<string, string>> {
  vscodeState.vibecodeTestLanguage = lang;
  const pages = new Map<string, string>();
  for (const activeTab of ["vibe", "spec", "deploy", "settings"] as const)
    pages.set(`sidebar ${activeTab}`, buildSidebarHtml({ ...sidebarState, activeTab, uiLanguage: lang }));
  pages.set("sidebar spec solo", buildSidebarHtml({ ...sidebarState, activeTab: "spec", specMode: "solo", uiLanguage: lang }));
  pages.set("sidebar fde empty", buildSidebarHtml({ ...sidebarState, activeTab: "vibe", persona: "fde", messages: [], isEmptyProject: true, uiLanguage: lang }));
  pages.set(
    "team board",
    buildTeamBoardHtml(
      {
        provider: sidebarState.provider as "gemini",
        model: sidebarState.model,
        configuredProviders: sidebarState.configuredProviders as ["gemini"],
        cliStatuses: sidebarState.cliStatuses as never,
        agentSettings: sidebarState.agentSettings as never,
        agentModels: sidebarState.agentModels as never,
      },
      lang,
    ),
  );
  pages.set(
    "team board flow",
    buildTeamBoardHtml(
      {
        provider: sidebarState.provider as "gemini",
        model: sidebarState.model,
        configuredProviders: sidebarState.configuredProviders as ["gemini"],
        cliStatuses: sidebarState.cliStatuses as never,
        agentSettings: sidebarState.agentSettings as never,
        agentModels: sidebarState.agentModels as never,
        viewMode: "flow",
        liveRun: {
          activeStage: "coder",
          activeLanes: ["lane-1", "lane-2"],
          paused: false,
          stageStates: { planner: "done", coder: "running" },
        },
      },
      lang,
    ),
  );
  pages.set(
    "live feed",
    buildLiveFeedHtml(
      {
        activeChatId: "c1",
        chats: [{ id: "c1", title: "Feature chat", running: true, paused: false }],
        stage: "coder",
        running: true,
        paused: false,
        pauseRequested: false,
        roundInfo: "1/2",
        calls: 3,
        items: [
          {
            id: "i1",
            at: 1_800_000_000_000,
            stage: "coder",
            lane: "lane-1",
            roleLabel: "Coder 1",
            backendLabel: "Claude Code",
            kind: "thinking",
            text: "Checking schema constraints",
          },
          {
            id: "i2",
            at: 1_800_000_000_500,
            stage: "coder",
            lane: "lane-2",
            roleLabel: "Coder 2",
            backendLabel: "Codex",
            kind: "file-touch",
            text: "src/index.ts",
            targetPath: "src/index.ts",
            status: "ok",
          },
          {
            id: "i3",
            at: 1_800_000_001_000,
            stage: "meeting",
            lane: "shared",
            roleLabel: "Engineering",
            backendLabel: "Claude Code",
            kind: "roundtable",
            text: "Keep D1 queries parameterized.",
          },
        ],
      },
      lang,
    ),
  );
  for (const track of ["beginner", "pro", "fde"] as const) pages.set(`welcome ${track}`, buildOnboardingPanelHtml(track, lang));
  pages.set(
    "fde workbench",
    buildFdeWorkbenchHtml(
      {
        nativeTools: true,
        allowWebFetch: false,
        commandLoopMode: "approved-scripts",
        mcpServers: [{ id: "n8n-local", name: "n8n MCP", url: "http://127.0.0.1:5678/mcp-server/http", enabled: true, access: "ask", onDemandOnly: true }],
        mcpHasToken: { "n8n-local": true },
        evalSuites: [".vibecode/evals/sample.eval.json"],
        evalReports: {},
        traces: [],
        hasWorkspace: true,
      },
      lang,
    ),
  );
  pages.set("feedback", buildFeedbackHtml("Vibecode Studio"));
  pages.set("n8n", await renderView(new VibecodeN8nViewProvider({ getNamedSecret: async () => undefined }, async () => {})));
  pages.set(
    "n8n preview",
    buildN8nPreviewHtml({
      fileLabel: "workflows/sample.n8n.json",
      rawText: JSON.stringify({
        name: "Sample Flow",
        settings: { timezone: "Asia/Ho_Chi_Minh" },
        nodes: [
          { id: "1", name: "Trigger", type: "n8n-nodes-base.manualTrigger", position: [0, 0] },
          {
            id: "2",
            name: "Settings",
            type: "n8n-nodes-base.set",
            position: [220, 0],
            parameters: { values: { string: [{ name: "SITE_URL", value: "https://example.com" }] } },
          },
          { id: "3", name: "AI", type: "@n8n/n8n-nodes-langchain.agent", position: [460, 0], credentials: { openAiApi: { id: "cred-1", name: "OpenAI" } } },
        ],
        connections: {
          Trigger: { main: [[{ node: "Settings", type: "main", index: 0 }]] },
          Settings: { main: [[{ node: "AI", type: "main", index: 0 }]] },
        },
      }),
      statusMessage: "Sample status",
      pushedWorkflow: { id: "42", name: "Sample Flow" },
      credentialAudit: {
        checkedRemote: true,
        missingTypes: ["openAiApi"],
        mismatchedNodes: [],
      },
    }),
  );
  pages.set("cron", await renderView(new VibecodeCronViewProvider(async () => {})));
  return pages;
}

for (const lang of ["vi", "en"] as const) {
  test(`The script of every page can be read by the browser (${lang})`, async () => {
    for (const [name, html] of await allPages(lang)) {
      const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
      assert.ok(scripts.length > 0, `${name} has no script`);
      // One mistake in it, such as a backslash lost in a template, leaves every button of the page dead.
      for (const [, code] of scripts) assert.doesNotThrow(() => new vm.Script(code), `script of ${name}`);
    }
  });
}

test("An empty project is offered the templates, also in Teach", () => {
  const html = buildSidebarHtml({ ...sidebarState, activeTab: "vibe", uiLanguage: "en", persona: "teach", messages: [], isEmptyProject: true });
  assert.match(html, /Pick a template that works at once/);
  assert.doesNotMatch(html, /Teach Mode active/);
});

test("No page in English shows Vietnamese", async () => {
  const enPages = await allPages("en");
  assert.match(enPages.get("live feed") ?? "", /Keep D1 queries parameterized\./);
  for (const [name, html] of enPages) {
    const shown = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/(?<!:)\/\/ .*$/gm, "").replaceAll("Tiếng Việt", "");
    const left = shown.split("\n").filter((line) => VIETNAMESE.test(line)).map((line) => line.trim().slice(0, 160));
    assert.deepEqual(left, [], name);
    assert.match(html, /<html lang="en">/, name);
  }
});

test("A team plan in English shows no Vietnamese", async () => {
  const { formatTeamPlan } = await ext("agents/team-report.ts");
  vscodeState.vibecodeTestLanguage = "en";
  const steps = [{ title: "Add the cart", files: ["app.js"] }, { title: "Style it", files: [] }];
  const plan = formatTeamPlan({ summary: "Cart", steps, lanes: [[0], [1]], pages: ["/menu"], doneWhen: ["The total is right"] });
  assert.match(plan, /\*\*Done when:\*\*\n\n- The total is right/);
  assert.doesNotMatch(plan, VIETNAMESE);
});

/** The texts given to tr`...` and tr("..."), with {0} for each value. */
function translatedTexts(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/\btr\(\s*("(?:[^"\\\n]|\\.)*")/g)) found.push(JSON.parse(match[1]));
  for (const match of source.matchAll(/\btr`/g)) {
    let key = "";
    let values = 0;
    let i = match.index + match[0].length;
    while (source[i] !== "`") {
      if (source[i] === "\\") {
        key += source[i + 1] === "n" ? "\n" : source[i + 1];
        i += 2;
      } else if (source.startsWith("${", i)) {
        i = endOfValue(source, i + 2);
        key += `{${values++}}`;
      } else key += source[i++];
    }
    found.push(key);
  }
  return found;
}

/** Skips the code of one ${...}, which can hold more template texts. */
function endOfValue(source: string, start: number): number {
  let i = start;
  for (let depth = 1; depth > 0; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") depth--;
    else if (source[i] === '"') for (i++; source[i] !== '"'; i++) if (source[i] === "\\") i++;
    if (source[i] === "`") {
      for (i++; source[i] !== "`"; ) {
        if (source.startsWith("${", i)) i = endOfValue(source, i + 2);
        else i += source[i] === "\\" ? 2 : 1;
      }
    }
  }
  return i;
}

test("Every text that goes through tr() has an English version with the same values", () => {
  const missing: string[] = [];
  for (const dir of ["deployers", "studio-ui", "vscode-extension"]) {
    const src = path.join(rootDir, "packages", dir, "src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"))) {
      const source = readFileSync(path.join(src, file), "utf8").replaceAll("\r\n", "\n");
      for (const text of translatedTexts(source))
        if (VIETNAMESE.test(text) && !Object.hasOwn(ENGLISH_TEXTS, text)) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);

  const keys = PARTIAL_CATALOGS.flatMap((catalog) => Object.keys(catalog));
  assert.deepEqual(keys.filter((key, i) => keys.indexOf(key) !== i), [], "a text is in two files of texts-en/");

  const valuesOf = (text: string) => [...text.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
  for (const [text, english] of Object.entries(ENGLISH_TEXTS)) assert.deepEqual(valuesOf(english), valuesOf(text), text);
});

test("tr() follows the chosen language and puts the values in place", () => {
  vscodeState.vibecodeTestLanguage = "en";
  assert.equal(tr`Đã áp dụng ${3} tệp.`, "Applied 3 files.");
  assert.equal(tr`Đã áp dụng ${1} tệp.`, "Applied 1 file.");
  assert.equal(tr`${1} ảnh chưa có chữ mô tả (alt).`, "1 image has no description (alt).");
  assert.equal(tr`${0} ảnh chưa có chữ mô tả (alt).`, "0 images have no description (alt).");
  vscodeState.vibecodeTestLanguage = "vi";
  assert.equal(tr`Đã áp dụng ${3} tệp.`, "Đã áp dụng 3 tệp.");
});
