import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import vm from "node:vm";

interface MockPanelRecord {
  viewType: string;
  title: string;
  column: number;
  iconPath?: unknown;
  disposed: boolean;
  revealCount: number;
  posted: unknown[];
  webview: {
    html: string;
    postMessage(msg: unknown): Promise<boolean>;
    onDidReceiveMessage(cb: (msg: unknown) => void): { dispose(): void };
  };
  sendFromWebview(msg: unknown): void;
  dispose(): void;
}

const mockVscodeState = {
  lang: "vi",
  panels: [] as MockPanelRecord[],
};
Object.assign(globalThis, { teamBoardTestState: mockVscodeState });

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const s = globalThis.teamBoardTestState;
            export const ViewColumn = { One: 1 };
            export const env = { appName: "Vibecode Studio", get language() { return s.lang; } };
            export const workspace = {
              getConfiguration: () => ({
                get: (key, fallback) => (key === "uiLanguage" ? s.lang : fallback),
              }),
            };
            export const Uri = {
              parse: (p) => ({ path: p }),
              file: (fsPath) => ({ fsPath }),
              joinPath: (base, ...parts) => ({ path: [base?.path || "", ...parts].join("/") }),
            };
            export const window = {
              createWebviewPanel: (viewType, title, column) => {
                const msgListeners = [];
                const disposeListeners = [];
                const rec = {
                  viewType,
                  title,
                  column,
                  disposed: false,
                  revealCount: 0,
                  posted: [],
                  webview: {
                    html: "",
                    postMessage: async (msg) => { rec.posted.push(msg); return true; },
                    onDidReceiveMessage: (cb) => { msgListeners.push(cb); return { dispose() {} }; },
                  },
                  reveal: () => { rec.revealCount++; },
                  onDidDispose: (cb) => { disposeListeners.push(cb); return { dispose() {} }; },
                  sendFromWebview: (msg) => { msgListeners.forEach((cb) => cb(msg)); },
                  dispose: () => {
                    if (rec.disposed) return;
                    rec.disposed = true;
                    disposeListeners.forEach((cb) => cb());
                  },
                };
                Object.defineProperty(rec, "panelProxy", { value: true });
                s.panels.push(rec);
                return rec;
              },
            };
            export default { ViewColumn, env, workspace, Uri, window };
          `)}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});

const {
  applyTeamBoardPatch,
  buildRoleModelChoices,
  buildTeamBoardHtml,
  isBoardAgentConnected,
  summarizeTeamSettings,
  TeamBoardPanel,
  teamBoardPanelTitle,
} = await import("../packages/vscode-extension/src/team-board.ts");
const { pageColorsCss } = await import("../packages/vscode-extension/src/webview-ui-kit.ts");
const { buildSidebarHtml } = await import("../packages/vscode-extension/src/sidebar-webview.ts");

import type { AgentSettings } from "../packages/vscode-extension/src/agents/agent-controller.ts";
import type { TeamBoardPatch, TeamBoardViewState } from "../packages/vscode-extension/src/team-board.ts";

const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

function baseSettings(): AgentSettings {
  return {
    engine: "claude-code",
    roles: { planner: "", coder: "", reviewer: "" },
    secondaryCoder: "",
    models: { "claude-code": "claude-sonnet-4-6" },
    roleModels: {},
    parallelCoders: true,
    crossAudit: true,
    decisionGate: true,
    uiCheck: false,
    template: "standard",
    fallback: [],
    customRoles: [],
  };
}

function sampleBoardState(overrides?: Partial<TeamBoardViewState>): TeamBoardViewState {
  return {
    provider: "gemini",
    model: "gemini-2.5-flash",
    configuredProviders: ["gemini"],
    cliStatuses: [
      { id: "claude-code", path: "/usr/bin/claude", version: "2.1.0", auth: "signed-in" },
      { id: "antigravity", path: "/usr/bin/agy", version: "1.6.0", auth: "signed-in" },
      { id: "codex", path: null, version: null, auth: "signed-out" },
    ],
    agentSettings: baseSettings(),
    agentModels: {
      "claude-code": [
        { id: "claude-opus-4-7", name: "Claude Opus 4.7", isDefault: true },
        { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      ],
      antigravity: [{ id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", isDefault: true }],
    },
    ...overrides,
  };
}

test("applyTeamBoardPatch: updates 4 seats, toggles, template, specialists (locking edit outside after-code), fallback, and resetDefaults", () => {
  let s = baseSettings();

  // 1) Assign all 4 main seats + model pins
  s = applyTeamBoardPatch(s, { type: "assignSlot", slot: "planner", agent: "claude-code", model: "claude-opus-4-7" });
  s = applyTeamBoardPatch(s, { type: "assignSlot", slot: "coder", agent: "antigravity", model: "gemini-2.5-pro" });
  s = applyTeamBoardPatch(s, { type: "assignSlot", slot: "secondaryCoder", agent: "api-gemini", model: "gemini-2.5-flash" });
  s = applyTeamBoardPatch(s, { type: "assignSlot", slot: "reviewer", agent: "claude-code", model: "" });
  assert.deepEqual(s.roles, {
    planner: "claude-code",
    coder: "antigravity",
    reviewer: "claude-code",
  });
  assert.equal(s.secondaryCoder, "api-gemini");
  assert.deepEqual(s.roleModels, {
    planner: "claude-opus-4-7",
    coder: "gemini-2.5-pro",
    secondaryCoder: "gemini-2.5-flash",
  });

  // Clearing a seat clears its pinned model too
  s = applyTeamBoardPatch(s, { type: "assignSlot", slot: "planner", agent: "", model: "" });
  assert.equal(s.roles.planner, "");
  assert.equal(s.roleModels.planner, undefined);

  // 2) Toggles & template
  s = applyTeamBoardPatch(s, { type: "setToggle", key: "uiCheck", value: true });
  s = applyTeamBoardPatch(s, { type: "setToggle", key: "parallelCoders", value: false });
  s = applyTeamBoardPatch(s, { type: "setTemplate", template: "security" });
  assert.equal(s.uiCheck, true);
  assert.equal(s.parallelCoders, false);
  assert.equal(s.template, "security");

  // 3) Preset specialist: ui-polish has default stage "after-code" and access "edit"
  s = applyTeamBoardPatch(s, { type: "addPresetRole", presetId: "ui-polish" });
  assert.equal(s.customRoles.length, 1);
  assert.equal(s.customRoles[0].stage, "after-code");
  assert.equal(s.customRoles[0].access, "edit");

  // Dropping/moving an "edit" specialist onto "before-plan" or "review" automatically locks access to "read"
  s = applyTeamBoardPatch(s, { type: "moveCustomRole", roleId: "ui-polish", stage: "before-plan", index: 0 });
  assert.equal(s.customRoles[0].stage, "before-plan");
  assert.equal(s.customRoles[0].access, "read");

  // Dropping ui-polish preset directly into "review" also forces "read"
  s = applyTeamBoardPatch(s, { type: "removeCustomRole", roleId: "ui-polish" });
  s = applyTeamBoardPatch(s, { type: "addPresetRole", presetId: "ui-polish", stage: "review" });
  assert.equal(s.customRoles[0].stage, "review");
  assert.equal(s.customRoles[0].access, "read");

  // 4) Custom specialist creation, edit, reorder, toggle, remove
  s = applyTeamBoardPatch(s, {
    type: "saveCustomRole",
    role: {
      name: "Accessibility Checker",
      agent: "claude-code",
      stage: "review",
      access: "edit", // must be coerced to "read" because stage !== "after-code"
      instructions: "Check keyboard focus and contrast.",
    },
  });
  const created = s.customRoles.find((r) => r.name === "Accessibility Checker")!;
  assert.ok(created);
  assert.equal(created.access, "read");

  s = applyTeamBoardPatch(s, {
    type: "saveCustomRole",
    role: {
      id: created.id,
      name: "Accessibility Fixer",
      agent: "antigravity",
      stage: "after-code",
      access: "edit",
      instructions: "Fix missing labels.",
    },
  });
  const updated = s.customRoles.find((r) => r.id === created.id)!;
  assert.equal(updated.name, "Accessibility Fixer");
  assert.equal(updated.stage, "after-code");
  assert.equal(updated.access, "edit");

  s = applyTeamBoardPatch(s, { type: "toggleCustomRole", roleId: created.id });
  assert.equal(s.customRoles.find((r) => r.id === created.id)?.enabled, false);

  // 5) Fallback deduplication and invalid ID filtering
  s = applyTeamBoardPatch(s, {
    type: "setFallback",
    fallback: ["antigravity", "api-gemini", "antigravity", "unknown-ai" as never],
  });
  assert.deepEqual(s.fallback, ["antigravity", "api-gemini"]);

  // 6) Saving chat AI engine externally does not touch team roles; resetDefaults resets team board but keeps engine + models
  s = { ...s, engine: "antigravity" };
  assert.equal(s.roles.coder, "antigravity");
  assert.deepEqual(s.fallback, ["antigravity", "api-gemini"]);

  const reset = applyTeamBoardPatch(s, { type: "resetDefaults" });
  assert.equal(reset.engine, "antigravity", "resetDefaults must keep primary chat engine intact");
  assert.deepEqual(reset.models, s.models, "resetDefaults must keep chat model map intact");
  assert.deepEqual(reset.roles, { planner: "", coder: "", reviewer: "" });
  assert.equal(reset.secondaryCoder, "");
  assert.deepEqual(reset.roleModels, {});
  assert.deepEqual(reset.fallback, []);
  assert.deepEqual(reset.customRoles, []);
});

test("summarizeTeamSettings & teamBoardPanelTitle produce concise bilingual summaries", () => {
  assert.equal(teamBoardPanelTitle("vi"), "Bàn phân vai AI");
  assert.equal(teamBoardPanelTitle("en"), "AI Role Board");

  const defaultState = sampleBoardState();
  assert.equal(
    summarizeTeamSettings(defaultState, "vi"),
    "Lập kế hoạch: Giống AI trả lời · Viết code: Giống AI trả lời · Rà soát: Giống AI trả lời",
  );
  assert.equal(
    summarizeTeamSettings(defaultState, "en"),
    "Plan: Same as chat AI · Code: Same as chat AI · Review: Same as chat AI",
  );

  const customState = sampleBoardState({
    agentSettings: {
      ...baseSettings(),
      roles: { planner: "claude-code", coder: "antigravity", reviewer: "api-gemini" },
      secondaryCoder: "claude-code",
      roleModels: { planner: "claude-opus-4-7" },
      customRoles: [
        { id: "qa", name: "QA", stage: "review", access: "read", agent: "", instructions: "", enabled: true },
        { id: "off", name: "Off", stage: "review", access: "read", agent: "", instructions: "", enabled: false },
      ],
    },
  });
  assert.equal(
    summarizeTeamSettings(customState, "vi"),
    "Lập kế hoạch: Claude Code (Claude Opus 4.7) · Viết code: Antigravity + Claude Code · Rà soát: Gemini (API key) · +1 vai chuyên gia",
  );
  assert.equal(
    summarizeTeamSettings(customState, "en"),
    "Plan: Claude Code (Claude Opus 4.7) · Code: Antigravity + Claude Code · Review: Gemini (API key) · +1 specialist",
  );
});

test("buildTeamBoardHtml: valid browser script, zero Vietnamese in English, pageColorsCss only, Meeting tags, retired/offline pins, and edit lock", () => {
  const richState = sampleBoardState({
    agentSettings: {
      ...baseSettings(),
      // codex is signed-out -> must still show on planner seat with disconnected note
      // coder uses a retired model id -> must still show on coder seat with not-listed note
      roles: { planner: "codex", coder: "claude-code", reviewer: "antigravity" },
      roleModels: { coder: "claude-3-retired" },
      fallback: ["antigravity", "codex"],
      customRoles: [
        {
          id: "ui-polish",
          name: "UI Polish",
          stage: "after-code",
          access: "edit",
          agent: "antigravity",
          instructions: "Refine spacing",
          enabled: true,
        },
      ],
    },
  });

  assert.equal(isBoardAgentConnected("claude-code", richState), true);
  assert.equal(isBoardAgentConnected("codex", richState), false);
  assert.equal(isBoardAgentConnected("api-gemini", richState), true);
  assert.equal(isBoardAgentConnected("api-openai", richState), false);

  const retiredChoices = buildRoleModelChoices(richState, "claude-code", "claude-3-retired", false, true);
  assert.equal(retiredChoices.selected, "claude-code|claude-3-retired");
  assert.match(retiredChoices.groups[0][0][1], /\(not listed\)/);

  for (const lang of ["vi", "en"] as const) {
    const html = buildTeamBoardHtml(richState, lang);

    // 1) Browser <script> parses cleanly via vm.Script
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]), `script syntax failed for ${lang}`);

    // 2) No hardcoded hex / rgb / hsl colors outside pageColorsCss()
    const styleMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch);
    const ownCss = styleMatch[1].replace(pageColorsCss(), "");
    assert.doesNotMatch(ownCss, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);

    // 3) Pure Pointer Events drag-and-drop (no HTML5 draggable="true")
    assert.doesNotMatch(html, /draggable\s*=/i);
    assert.match(html, /setPointerCapture/);

    // 4) At most 1 .vb-btn-primary in .board-shell and at most 1 in <dialog>
    const [shellPart, dialogPart] = html.split('<dialog id="vb-role-dialog"');
    assert.ok(dialogPart, "missing custom role <dialog>");
    assert.equal([...shellPart.matchAll(/class="vb-btn-primary"/g)].length, 1);
    assert.equal([...dialogPart.matchAll(/class="vb-btn-primary"/g)].length, 1);

    // 5) Dialog locks option[value="edit"] when default stage is "review"
    assert.match(dialogPart, /<option value="edit" disabled>/);
    assert.match(html, /allowEdit = stageSelect\.value === "after-code"/);

    if (lang === "vi") {
      assert.match(html, /<html lang="vi">/);
      assert.match(html, /Họp: Sản phẩm/);
      assert.match(html, /Họp: Kỹ thuật/);
      assert.match(html, /Họp: Rủi ro/);
      assert.match(html, /\(chưa kết nối\)/);
      assert.match(html, /\(không có trong danh sách\)/);
    } else {
      assert.match(html, /<html lang="en">/);
      assert.match(html, /Meeting: Product/);
      assert.match(html, /Meeting: Engineering/);
      assert.match(html, /Meeting: Risk/);
      assert.match(html, /\(not connected\)/);
      assert.match(html, /\(not listed\)/);

      const visible = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/(?<!:)\/\/ .*$/gm, "");
      const vietnameseLines = visible
        .split("\n")
        .filter((line) => VIETNAMESE.test(line))
        .map((line) => line.trim());
      assert.deepEqual(vietnameseLines, [], "English Team Board must contain zero Vietnamese diacritics");
    }
  }

  // Hiding Meeting tags works when showMeetingLabels === false
  const noMeetingHtml = buildTeamBoardHtml({ ...richState, showMeetingLabels: false }, "en");
  assert.doesNotMatch(noMeetingHtml, /Meeting: Product/);

  // Header switcher renders both Column Board and Flow Diagram modes + AI Live Feed button
  const enBoardHtml = buildTeamBoardHtml(richState, "en");
  assert.match(enBoardHtml, /data-view-mode="board"[^>]*aria-pressed="true"/);
  assert.match(enBoardHtml, /data-view-mode="flow"[^>]*aria-pressed="false"/);
  assert.match(enBoardHtml, /data-action="openLiveFeed"/);
});

test("TeamBoardPanel: reveals existing tab, serializes rapid patches without losing pins, syncs external language change, and recovers from write errors", async () => {
  mockVscodeState.panels = [];
  mockVscodeState.lang = "vi";

  let persisted = baseSettings();
  let failNextWrite = false;
  let pendingWrites = 0;
  let writeQueue = Promise.resolve();

  const panel = new TeamBoardPanel(
    { extensionUri: { path: "/ext" } } as never,
    () => sampleBoardState({ agentSettings: persisted }),
    (patch: TeamBoardPatch) => {
      if (patch.type === "close" || patch.type === "applyPreset") return Promise.resolve();
      pendingWrites++;
      const step = writeQueue
        .then(async () => {
          await new Promise((r) => setTimeout(r, 15));
          if (failNextWrite) {
            failNextWrite = false;
            throw new Error("Invalid settings.json");
          }
          persisted = applyTeamBoardPatch(persisted, patch);
          // Simulated mid-flight onDidChangeConfiguration fires while another write may still be queued:
          if (pendingWrites === 1) panel.refresh(true);
        })
        .catch(() => {
          panel.showError("Chưa lưu được cài đặt đội AI. Kiểm tra tệp settings.json rồi thử lại.");
        })
        .finally(() => {
          pendingWrites--;
        });
      writeQueue = step;
      return step;
    },
  );

  panel.open();
  assert.equal(panel.isOpen, true);
  assert.equal(mockVscodeState.panels.length, 1);
  const rawPanel = mockVscodeState.panels[0];
  assert.equal(rawPanel.title, "Bàn phân vai AI");

  // Second open() reveals the existing tab instead of opening a duplicate tab
  panel.open();
  assert.equal(mockVscodeState.panels.length, 1);
  assert.equal(rawPanel.revealCount, 1);

  // Two rapid back-to-back patches without awaiting between them: neither pin overwrites the other, and only 1 saved refresh posts
  rawPanel.posted = [];
  rawPanel.sendFromWebview({
    type: "assignSlot",
    slot: "planner",
    agent: "claude-code",
    model: "claude-opus-4-7",
  });
  rawPanel.sendFromWebview({
    type: "assignSlot",
    slot: "reviewer",
    agent: "antigravity",
    model: "gemini-2.5-pro",
  });
  await writeQueue;

  assert.equal(persisted.roles.planner, "claude-code");
  assert.equal(persisted.roles.reviewer, "antigravity");
  assert.equal(persisted.roleModels.planner, "claude-opus-4-7");
  assert.equal(persisted.roleModels.reviewer, "gemini-2.5-pro");
  assert.deepEqual(
    rawPanel.posted.map((m) => (m as { type: string }).type),
    ["updateBoard"],
  );
  assert.equal((rawPanel.posted[0] as { saved?: boolean }).saved, true);
  assert.match((rawPanel.posted[0] as { bodyHtml: string }).bodyHtml, /tb-header/);

  // External language change rebuilds panel title & HTML directly
  mockVscodeState.lang = "en";
  panel.refresh(false);
  assert.equal(rawPanel.title, "AI Role Board");
  assert.match(rawPanel.webview.html, /<html lang="en">/);

  // Write failure rolls back UI state, posts error banner, and keeps queue alive for subsequent save
  rawPanel.posted = [];
  failNextWrite = true;
  rawPanel.sendFromWebview({
    type: "assignSlot",
    slot: "coder",
    agent: "antigravity",
    model: "gemini-2.5-pro",
  });
  await writeQueue;
  assert.equal(persisted.roles.coder, "", "failed write must not mutate persisted settings");
  assert.ok(
    rawPanel.posted.some((m) => (m as { type: string }).type === "error"),
    "failed write must post an error message to the board",
  );

  // Next write after failure succeeds cleanly
  rawPanel.sendFromWebview({
    type: "assignSlot",
    slot: "coder",
    agent: "antigravity",
    model: "gemini-2.5-pro",
  });
  await writeQueue;
  assert.equal(persisted.roles.coder, "antigravity");

  // Webview { type: "close" } disposes the panel immediately
  rawPanel.sendFromWebview({ type: "close" });
  assert.equal(panel.isOpen, false);
  assert.equal(rawPanel.disposed, true);
});

test("Sidebar and Team Board stay in sync: identical ai-team summary line and all 4 openTeamBoard entry points", () => {
  const boardState = sampleBoardState({
    agentSettings: {
      ...baseSettings(),
      roles: { planner: "claude-code", coder: "antigravity", reviewer: "api-gemini" },
      secondaryCoder: "claude-code",
      roleModels: { planner: "claude-opus-4-7" },
      customRoles: [
        { id: "qa", name: "QA", stage: "review", access: "read", agent: "", instructions: "", enabled: true },
      ],
    },
  });

  for (const lang of ["vi", "en"] as const) {
    const expectedSummary = summarizeTeamSettings(boardState, lang);
    const settingsHtml = buildSidebarHtml({
      activeTab: "settings",
      uiLanguage: lang,
      persona: "dev",
      provider: boardState.provider,
      model: boardState.model,
      customBaseUrl: "",
      userLabel: null,
      configuredProviders: boardState.configuredProviders,
      activeFilePath: null,
      gitSummary: "main",
      diagnosticCount: 0,
      messages: [],
      ecosystem: [],
      isBusy: false,
      agentSettings: boardState.agentSettings,
      agentModels: boardState.agentModels,
      cliStatuses: boardState.cliStatuses,
      runMode: "team",
      schedules: [],
      progress: [],
      awaitingPlan: false,
      hasWorkspaceFolder: true,
      undoableMessages: [],
      siteRules: null,
      siteRegion: "all",
      deployProvider: "cloudflare",
    });
    assert.ok(
      settingsHtml.includes(expectedSummary),
      `Sidebar ai-team summary must match summarizeTeamSettings (${lang})`,
    );
    assert.match(settingsHtml, /data-action="openTeamBoard"/);
  }

  // Entry points from RunMode menu (vibe tab), SpecMode menu (spec tab), and Meeting sameModel hint
  const vibeWithSameModelMeeting = buildSidebarHtml({
    activeTab: "vibe",
    uiLanguage: "vi",
    persona: "dev",
    provider: boardState.provider,
    model: boardState.model,
    customBaseUrl: "",
    userLabel: null,
    configuredProviders: boardState.configuredProviders,
    activeFilePath: null,
    gitSummary: "main",
    diagnosticCount: 0,
    messages: [
      {
        role: "assistant",
        text: "summary",
        meeting: {
          request: "Build app",
          round: 1,
          calls: 4,
          state: "waiting",
          sameModel: true,
          missing: [],
          opinions: { product: { recommendation: "ok", reuse: [], concerns: [], questions: [] } },
          summary: { agreed: ["ok"], agreedAfterDebate: [], topics: [], questionsForUser: [] },
          replies: {},
        },
      },
    ],
    ecosystem: [],
    isBusy: false,
    agentSettings: boardState.agentSettings,
    agentModels: boardState.agentModels,
    cliStatuses: boardState.cliStatuses,
    runMode: "team",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: true,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "all",
    deployProvider: "cloudflare",
  });
  assert.match(vibeWithSameModelMeeting, /id="vb-menu-setRunMode"[\s\S]*?data-action="openTeamBoard"/);
  assert.match(vibeWithSameModelMeeting, /vb-meeting-hint[\s\S]*?data-action="openTeamBoard"/);

  // Escapes quotes in custom role names inside localized aria-label attributes
  const quotedHtml = buildTeamBoardHtml(
    {
      ...boardState,
      agentSettings: {
        ...boardState.agentSettings,
        customRoles: [
          {
            id: "role-quoted",
            name: 'Role "Quote" <Admin>',
            agent: "codex",
            stage: "after-code",
            access: "read",
            instructions: "Check output",
            enabled: true,
          },
        ],
      },
    },
    "en",
  );
  assert.match(quotedHtml, /aria-label="Remove role Role &quot;Quote&quot; &lt;Admin&gt;"/);
  assert.match(quotedHtml, /class="tb-btn-xs tb-btn-remove"/);
  assert.match(quotedHtml, /data-slot-select="planner" title="/);
  assert.match(quotedHtml, /var\(--vb-backdrop/);
  assert.match(quotedHtml, /max-width:\s*none/);
  assert.match(quotedHtml, /role="combobox"/);
  assert.match(quotedHtml, /class="tb-combo-search" placeholder="Search AI or model…"/);
  assert.match(quotedHtml, /role="listbox"/);
  assert.match(quotedHtml, /role="option"/);

  const viBoardHtml = buildTeamBoardHtml(boardState, "vi");
  assert.match(viBoardHtml, /class="tb-combo-search" placeholder="Tìm AI hoặc model…"/);
  assert.match(viBoardHtml, /data-combo-for="vb-cr-agent"/);
  assert.match(viBoardHtml, /data-combo-for="vb-fallback-add"/);
  assert.match(viBoardHtml, /\.split\(\/\\s\+\/\)/);
  assert.match(viBoardHtml, /aria-labelledby="lbl-vb-role-planner"/);
  assert.match(viBoardHtml, /pendingFallback/);
  assert.match(viBoardHtml, /overscroll-behavior:\s*contain/);
  assert.match(viBoardHtml, /const closeOpenPopovers = \(\) =>/);
  assert.match(viBoardHtml, /window\.addEventListener\(\s*"scroll"/);
  assert.match(viBoardHtml, /window\.addEventListener\(\s*"wheel"/);
  assert.match(viBoardHtml, /window\.addEventListener\("blur", closeOpenPopovers\)/);
  assert.match(viBoardHtml, /window\.addEventListener\("resize", closeOpenPopovers\)/);
  assert.doesNotMatch(viBoardHtml, /\.scrollIntoView\(\{\s*block:\s*"nearest"\s*\}\)/);
});
