import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import vm from "node:vm";

interface MockPanelRecord {
  viewType: string;
  title: string;
  disposed: boolean;
  posted: unknown[];
  webview: {
    html: string;
    postMessage(msg: unknown): Promise<boolean>;
    onDidReceiveMessage(cb: (msg: unknown) => void): { dispose(): void };
  };
  sendFromWebview(msg: unknown): void;
  dispose(): void;
}

const mockFlowVscode = {
  lang: "vi",
  panels: [] as MockPanelRecord[],
  executedCommands: [] as Array<{ command: string; args: unknown[] }>,
  configMap: new Map<string, unknown>(),
};
Object.assign(globalThis, { __vbFlowWorkbenchVscode: mockFlowVscode });

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(`
            const s = globalThis.__vbFlowWorkbenchVscode;
            export const ViewColumn = { One: 1 };
            export const ConfigurationTarget = { Global: 1, Workspace: 2 };
            export const env = { appName: "Vibecode Studio", get language() { return s.lang; } };
            export const workspace = {
              isTrusted: true,
              workspaceFolders: [],
              getConfiguration: () => ({
                get: (key, fallback) => {
                  if (key === "uiLanguage") return s.lang;
                  return s.configMap.has(key) ? s.configMap.get(key) : fallback;
                },
                update: async (key, val) => { s.configMap.set(key, val); },
              }),
            };
            export const commands = {
              executeCommand: async (command, ...args) => {
                s.executedCommands.push({ command, args });
              },
            };
            export const Uri = {
              parse: (p) => ({ path: p }),
              file: (fsPath) => ({ fsPath }),
              joinPath: (base, ...parts) => ({ path: [base?.path || "", ...parts].join("/") }),
            };
            export const window = {
              tabGroups: { all: [] },
              showErrorMessage: async () => undefined,
              showWarningMessage: async () => undefined,
              showInformationMessage: async () => undefined,
              createWebviewPanel: (viewType, title) => {
                const msgListeners = [];
                const disposeListeners = [];
                const rec = {
                  viewType,
                  title,
                  disposed: false,
                  posted: [],
                  webview: {
                    html: "",
                    postMessage: async (msg) => { rec.posted.push(msg); return true; },
                    onDidReceiveMessage: (cb) => { msgListeners.push(cb); return { dispose() {} }; },
                  },
                  reveal: () => {},
                  onDidDispose: (cb) => { disposeListeners.push(cb); return { dispose() {} }; },
                  sendFromWebview: (msg) => { msgListeners.forEach((cb) => cb(msg)); },
                  dispose: () => {
                    if (rec.disposed) return;
                    rec.disposed = true;
                    disposeListeners.forEach((cb) => cb());
                  },
                };
                s.panels.push(rec);
                return rec;
              },
            };
            export default { ViewColumn, ConfigurationTarget, env, workspace, commands, Uri, window };
          `)}`,
          shortCircuit: true,
        }
      : next(specifier, context),
});

const {
  TEAM_BOARD_VIEW_MODE_KEY,
  TeamBoardPanel,
  applyTeamBoardPatch,
  buildTeamBoardHtml,
} = await import("../packages/vscode-extension/src/team-board.ts");
const { FdeWorkbenchPanel, buildFdeWorkbenchHtml } = await import(
  "../packages/vscode-extension/src/fde/fde-workbench.ts"
);
const { RunTraceStore } = await import("../packages/vscode-extension/src/agents/run-trace.ts");
const { EvalHistoryStore } = await import("../packages/vscode-extension/src/evals/eval-runner.ts");
const { pageColorsCss } = await import("../packages/vscode-extension/src/webview-ui-kit.ts");

import type { AgentSettings } from "../packages/vscode-extension/src/agents/agent-controller.ts";
import type { TeamBoardViewState } from "../packages/vscode-extension/src/team-board.ts";

const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
// Raw pictographic emoji range (excluding standard ASCII/typographic punctuation like ·, …, —)
const RAW_EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function baseSettings(): AgentSettings {
  return {
    engine: "claude-code",
    roles: { planner: "claude-code", coder: "antigravity", reviewer: "api-gemini" },
    secondaryCoder: "copilot",
    models: { "claude-code": "claude-sonnet-4-6" },
    roleModels: { planner: "claude-opus-4-7", coder: "gemini-2.5-pro" },
    parallelCoders: true,
    crossAudit: true,
    decisionGate: true,
    uiCheck: true,
    template: "standard",
    fallback: ["antigravity", "api-gemini"],
    customRoles: [
      {
        id: "pre-arch",
        name: "Arch Guard",
        stage: "before-plan",
        access: "read",
        agent: "claude-code",
        instructions: "Check architecture boundaries",
        enabled: true,
      },
      {
        id: "post-fixer",
        name: "Style Polisher",
        stage: "after-code",
        access: "edit",
        agent: "antigravity",
        instructions: "Polish CSS spacing",
        enabled: true,
      },
      {
        id: "rev-sec",
        name: "Security Audit",
        stage: "review",
        access: "read",
        agent: "claude-code",
        instructions: "Audit OWASP issues",
        enabled: true,
      },
    ],
  };
}

function sampleState(overrides?: Partial<TeamBoardViewState>): TeamBoardViewState {
  return {
    provider: "gemini",
    model: "gemini-2.5-flash",
    configuredProviders: ["gemini"],
    cliStatuses: [
      { id: "claude-code", path: "/bin/claude", version: "2.1.0", auth: "signed-in" },
      { id: "antigravity", path: "/bin/agy", version: "1.6.0", auth: "signed-in" },
      { id: "copilot", path: "/bin/copilot", version: "1.0.0", auth: "signed-in" },
    ],
    agentSettings: baseSettings(),
    agentModels: {
      "claude-code": [{ id: "claude-opus-4-7", name: "Claude Opus 4.7", isDefault: true }],
      antigravity: [{ id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", isDefault: true }],
      copilot: [{ id: "gpt-5.4", name: "GPT-5.4", isDefault: true }],
    },
    viewMode: "flow",
    ...overrides,
  };
}

function makeMemento() {
  const store = new Map<string, unknown>();
  return {
    get: <T>(k: string) => store.get(k) as T | undefined,
    update: async (k: string, v: unknown) => {
      if (v === undefined) store.delete(k);
      else store.set(k, v);
    },
  };
}

test("Flow Diagram mode: renders SVG Cubic Bezier pipeline, parallel split vs ghost branch, Read-only shields, live pulse + reduced-motion, 0 emojis & 0 hardcoded colors", () => {
  for (const lang of ["vi", "en"] as const) {
    const html = buildTeamBoardHtml(
      sampleState({
        liveRun: {
          activeStage: "coder",
          activeLanes: ["lane-1", "lane-2"],
          paused: false,
          stageStates: { planner: "done", "decision-gate": "done" },
        },
      }),
      lang,
    );

    // 1. Valid browser script & 0 raw emojis & 0 hardcoded colors outside pageColorsCss()
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]));
    assert.doesNotMatch(html, RAW_EMOJI, `Flow mode (${lang}) must use 100% svgIcon() with 0 raw emojis`);

    const styleMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch);
    assert.match(html, /style-src 'unsafe-inline'; script-src 'nonce-[0-9a-f]+';/);
    const ownCss = styleMatch[1].replace(pageColorsCss(), "");
    assert.doesNotMatch(ownCss, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
    assert.match(ownCss, /width:\s*320px/);
    assert.match(ownCss, /prefers-reduced-motion:\s*reduce/);

    // 2. <= 1 .vb-btn-primary in .board-shell and <= 1 in <dialog>
    const [shellPart, dialogPart] = html.split('<dialog id="vb-role-dialog"');
    assert.ok(dialogPart);
    assert.equal([...shellPart.matchAll(/class="vb-btn-primary"/g)].length, 1);
    assert.equal([...dialogPart.matchAll(/class="vb-btn-primary"/g)].length, 1);

    // 3. SVG Cubic Bezier pipeline + 8 stages + parallel Coder 1 & Coder 2 + Inspector + Fallback chain
    assert.match(html, /data-view-mode="flow"[^>]*aria-pressed="true"/);
    assert.match(html, /data-action="openLiveFeed"/);
    assert.match(html, /<svg class="tb-flow-wires"/);
    assert.match(html, /M 584 156 C \d+ 156, \d+ 90, 624 90/);
    assert.match(html, /M 584 156 C \d+ 156, \d+ 238, 624 238/);
    assert.match(html, /data-flow-inspect="meeting"/);
    assert.match(html, /data-flow-inspect="decision-gate"/);
    assert.match(html, /data-flow-inspect="planner"/);
    assert.match(html, /data-flow-inspect="coder"/);
    assert.match(html, /data-flow-inspect="secondaryCoder"/);
    assert.match(html, /data-flow-inspect="after-code"/);
    assert.match(html, /data-flow-inspect="checks"/);
    assert.match(html, /data-flow-inspect="reviewer"/);
    assert.match(html, /data-flow-inspect="done"/);
    assert.match(html, /id="vb-flow-inspector"/);

    // Live highlighting on active coder stage & completed planner stage
    assert.match(html, /tb-flow-node is-live-done" data-flow-inspect="planner"/);
    assert.match(html, /tb-flow-node is-live-running" data-flow-inspect="coder"/);
    assert.match(html, /tb-flow-node is-live-running" data-flow-inspect="secondaryCoder"/);
    assert.match(html, /tb-flow-wire is-live-wire/);

    // Specialist badges: Read-only shield on before-plan & review, Can edit files on after-code
    if (lang === "vi") {
      assert.match(html, /Bảng cột/);
      assert.match(html, /Sơ đồ luồng/);
      assert.match(html, /Bảng trực tiếp AI/);
      assert.match(html, /Xem dòng suy nghĩ ở Bảng trực tiếp/);
      assert.match(html, /Arch Guard[\s\S]*?Chỉ đọc/);
      assert.match(html, /Style Polisher[\s\S]*?Được sửa tệp/);
      assert.match(html, /Security Audit[\s\S]*?Chỉ đọc/);
    } else {
      assert.match(html, /Column Board/);
      assert.match(html, /Flow Diagram/);
      assert.match(html, /AI Live Feed/);
      assert.match(html, /View thinking stream in AI Live Feed/);
      assert.match(html, /Arch Guard[\s\S]*?Read-only/);
      assert.match(html, /Style Polisher[\s\S]*?Can edit files/);
      assert.match(html, /Security Audit[\s\S]*?Read-only/);

      const visible = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/(?<!:)\/\/ .*$/gm, "");
      const vietnameseLines = visible
        .split("\n")
        .filter((line) => VIETNAMESE.test(line))
        .map((line) => line.trim());
      assert.deepEqual(vietnameseLines, [], "English Flow Diagram must contain zero Vietnamese diacritics");
    }
  }

  // When parallelCoders === false, Lane 2 collapses into dashed ghost card data-flow-enable-parallel="true"
  const singleLaneHtml = buildTeamBoardHtml(
    sampleState({ agentSettings: { ...baseSettings(), parallelCoders: false } }),
    "en",
  );
  assert.match(singleLaneHtml, /data-flow-enable-parallel="true"/);
  assert.match(singleLaneHtml, /Enable 2 parallel coders/);
  assert.doesNotMatch(singleLaneHtml, /data-flow-inspect="secondaryCoder"/);
});

test("Flow Diagram runtime & TeamBoardPanel: viewMode persistence, Inspector click/keyboard navigation, 2-step Escape, and openLiveFeed", async () => {
  mockFlowVscode.panels = [];
  mockFlowVscode.executedCommands = [];
  mockFlowVscode.lang = "en";

  const globalState = makeMemento();
  let settings = baseSettings();

  const panel = new TeamBoardPanel(
    { extensionUri: { path: "/ext" }, globalState } as never,
    () => sampleState({ viewMode: undefined, agentSettings: settings }),
    async (patch) => {
      if (patch.type === "close" || patch.type === "applyPreset") return;
      settings = applyTeamBoardPatch(settings, patch);
      panel.refresh(true);
    },
  );

  // Default viewMode is "board"
  panel.open();
  assert.equal(panel.viewMode, "board");
  const rawPanel = mockFlowVscode.panels[0];
  assert.match(rawPanel.webview.html, /data-view-mode="board"/);

  // Switch to "flow": persists in globalState ("vibecode.teamBoard.viewMode") without losing any role pins
  rawPanel.posted = [];
  rawPanel.sendFromWebview({ type: "setViewMode", viewMode: "flow" });
  assert.equal(panel.viewMode, "flow");
  assert.equal(globalState.get(TEAM_BOARD_VIEW_MODE_KEY), "flow");
  assert.equal(rawPanel.posted.length, 1);
  const flowUpdate = rawPanel.posted[0] as { type: string; bodyHtml: string };
  assert.equal(flowUpdate.type, "updateBoard");
  assert.match(flowUpdate.bodyHtml, /data-view-mode="flow"/);
  assert.equal(settings.roles.planner, "claude-code");
  assert.equal(settings.roleModels.planner, "claude-opus-4-7");

  // Live status updates highlight active stage and paused state
  rawPanel.posted = [];
  panel.setLiveStatus({ activeStage: "planner", paused: true });
  assert.equal(rawPanel.posted.length, 1);
  assert.match((rawPanel.posted[0] as { bodyHtml: string }).bodyHtml, /Paused:/);
  assert.match((rawPanel.posted[0] as { bodyHtml: string }).bodyHtml, /tb-flow-node is-live-paused" data-flow-inspect="planner"/);

  // Clicking AI Live Feed button triggers vibecode.openLiveFeed
  rawPanel.sendFromWebview({ type: "openLiveFeed" });
  assert.deepEqual(mockFlowVscode.executedCommands, [{ command: "vibecode.openLiveFeed", args: [] }]);

  // Execute inline script in a lightweight DOM harness to verify Inspector open, ArrowRight focus, and 2-step Escape
  const fullFlowHtml = buildTeamBoardHtml(
    sampleState({ agentSettings: { ...baseSettings(), parallelCoders: false } }),
    "en",
  );
  const scriptCode = fullFlowHtml.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)![1];
  const postedFromScript: unknown[] = [];
  const docListeners = new Map<string, Array<(e: unknown) => void>>();

  class FakeEl {
    id = "";
    hidden = false;
    value = "";
    checked = false;
    textContent = "";
    innerHTML = "";
    clientWidth = 1200;
    offsetWidth = 300;
    offsetHeight = 360;
    scrollHeight = 360;
    scrollLeft = 0;
    scrollTop = 0;
    rect = { left: 20, top: 560, bottom: 592, width: 280, height: 32 };
    attrs = new Map<string, string>();
    style: Record<string, string> = {};
    dataset: Record<string, string> = {};
    focused = false;
    readonly #classes = new Set<string>();
    readonly #listeners = new Map<string, Array<(e: unknown) => void>>();
    children: FakeEl[] = [];

    constructor(init?: Partial<FakeEl> & { classes?: string[] }) {
      if (init) Object.assign(this, init);
      for (const c of init?.classes ?? []) this.#classes.add(c);
    }
    classList = {
      add: (c: string) => this.#classes.add(c),
      remove: (c: string) => this.#classes.delete(c),
      contains: (c: string) => this.#classes.has(c),
      toggle: (c: string, force?: boolean) => {
        const on = force ?? !this.#classes.has(c);
        if (on) this.#classes.add(c);
        else this.#classes.delete(c);
      },
    };
    addEventListener(ev: string, fn: (e: unknown) => void) {
      const arr = this.#listeners.get(ev) ?? [];
      arr.push(fn);
      this.#listeners.set(ev, arr);
    }
    removeEventListener() {}
    dispatch(ev: string, payload: Record<string, unknown> = {}) {
      for (const fn of this.#listeners.get(ev) ?? []) {
        fn({ preventDefault() {}, stopPropagation() {}, target: this, ...payload });
      }
    }
    focus() {
      this.focused = true;
    }
    getBoundingClientRect() {
      return this.rect;
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    removeAttribute(k: string) {
      this.attrs.delete(k);
    }
    matches() {
      return false;
    }
    showPopover() {
      this.attrs.set("open", "");
    }
    hidePopover() {
      this.attrs.delete("open");
    }
    closest(sel: string) {
      if (sel === ".tb-flow-node" && this.#classes.has("tb-flow-node")) return this;
      return null;
    }
    querySelector(sel: string): FakeEl | null {
      if (sel === "[data-combo-trigger]") return this.children.find((c) => "comboTrigger" in c.dataset) ?? null;
      if (sel === ".tb-combo-search") return this.children.find((c) => c.classList.contains("tb-combo-search")) ?? null;
      if (sel === ".tb-combo-list") return this.children.find((c) => c.classList.contains("tb-combo-list")) ?? null;
      if (sel === ".tb-combo-empty") return this.children.find((c) => c.classList.contains("tb-combo-empty")) ?? null;
      return this.querySelectorAll(sel)[0] ?? null;
    }
    querySelectorAll(sel: string): FakeEl[] {
      if (sel === "[data-inspector-panel]") return this.children;
      if (sel.startsWith('[data-inspector-panel="')) {
        const key = sel.slice('[data-inspector-panel="'.length, -2);
        return this.children.filter((c) => c.dataset.inspectorPanel === key);
      }
      if (sel === ".tb-flow-node") return this.children.filter((c) => c.classList.contains("tb-flow-node"));
      if (sel === "button, input, select, textarea") return this.children;
      return [];
    }
  }

  const boardShell = new FakeEl({ classes: ["board-shell"], dataset: { viewMode: "board" } });
  const modeBoardBtn = new FakeEl({ dataset: { viewMode: "board" } });
  const modeFlowBtn = new FakeEl({ dataset: { viewMode: "flow" } });
  const plannerNode = new FakeEl({ classes: ["tb-flow-node"], dataset: { flowInspect: "planner" } });
  const coderNode = new FakeEl({ classes: ["tb-flow-node"], dataset: { flowInspect: "coder" } });
  const enableParallelBtn = new FakeEl({ classes: ["tb-flow-node"], dataset: { flowEnableParallel: "true" } });
  const flowCanvas = new FakeEl({ id: "vb-flow-canvas", children: [plannerNode, coderNode, enableParallelBtn] });
  const flowViewport = new FakeEl({ id: "vb-flow-viewport" });
  const plannerFocusBtn = new FakeEl();
  const plannerSec = new FakeEl({ dataset: { inspectorPanel: "planner" }, hidden: true, children: [plannerFocusBtn] });
  const coderSec = new FakeEl({ dataset: { inspectorPanel: "coder" }, hidden: true });
  const inspectorCloseBtn = new FakeEl({ id: "vb-inspector-close" });
  const inspectorTitle = new FakeEl({ id: "vb-inspector-title" });
  const inspectorEl = new FakeEl({ id: "vb-flow-inspector", hidden: true, children: [plannerSec, coderSec] });

  // Searchable combobox fixture for 360x700 clamping & synchronous <1ms double-Escape test
  const comboSel = new FakeEl({ id: "vb-role-planner", value: "" });
  const comboBtn = new FakeEl({ dataset: { comboTrigger: "vb-role-planner" } });
  const comboSearch = new FakeEl({ classes: ["tb-combo-search"] });
  const comboList = new FakeEl({ classes: ["tb-combo-list"] });
  const comboPop = new FakeEl({ id: "vb-role-planner-pop", children: [comboSearch, comboList] });
  const comboWrap = new FakeEl({ dataset: { comboFor: "vb-role-planner", comboSlot: "planner" }, children: [comboSel, comboBtn, comboPop] });

  const byId = new Map<string, FakeEl>([
    ["vb-flow-canvas", flowCanvas],
    ["vb-flow-viewport", flowViewport],
    ["vb-flow-inspector", inspectorEl],
    ["vb-inspector-title", inspectorTitle],
    ["vb-inspector-close", inspectorCloseBtn],
    ["vb-role-planner", comboSel],
    ["vb-role-planner-pop", comboPop],
  ]);

  const fakeWindow: Record<string, unknown> = {
    innerWidth: 360,
    innerHeight: 700,
    addEventListener: () => {},
  };
  const fakeDocument = {
    getElementById: (id: string) => byId.get(id) ?? null,
    querySelector: (sel: string) => {
      if (sel === '.tb-flow-node[data-flow-inspect="planner"]') return plannerNode;
      if (sel === '.tb-flow-node[data-flow-inspect="coder"]') return coderNode;
      if (sel === '[aria-controls="vb-role-planner-pop"]') return comboBtn;
      return null;
    },
    querySelectorAll: (sel: string) => {
      if (sel === "[data-view-mode]") return [boardShell, modeBoardBtn, modeFlowBtn];
      if (sel === "button[data-view-mode]") return [modeBoardBtn, modeFlowBtn];
      if (sel === "[data-flow-inspect]") return [plannerNode, coderNode];
      if (sel === ".tb-flow-node" || sel === ".tb-flow-node.is-selected") return [plannerNode, coderNode];
      if (sel === "[data-flow-enable-parallel]") return [enableParallelBtn];
      if (sel === "[data-combo-for]") return [comboWrap];
      return [];
    },
    addEventListener: (ev: string, fn: (e: unknown) => void) => {
      const arr = docListeners.get(ev) ?? [];
      arr.push(fn);
      docListeners.set(ev, arr);
    },
  };

  vm.runInNewContext(scriptCode, {
    window: fakeWindow,
    document: fakeDocument,
    Element: FakeEl,
    Event: class {},
    acquireVsCodeApi: () => ({ postMessage: (m: unknown) => postedFromScript.push(m) }),
    setTimeout,
    clearTimeout,
  });

  // 0) (#43) Clicks bubbling to .board-shell[data-view-mode] must NOT post setViewMode; only mode buttons do
  boardShell.dispatch("click");
  assert.equal(postedFromScript.length, 0, ".board-shell must not have a mode-switch click listener");
  modeFlowBtn.dispatch("click");
  assert.deepEqual(JSON.parse(JSON.stringify(postedFromScript.pop())), {
    type: "setViewMode",
    viewMode: "flow",
  });

  // 1) Clicking ghost parallel card enables parallelCoders immediately
  enableParallelBtn.dispatch("click");
  assert.deepEqual(JSON.parse(JSON.stringify(postedFromScript.pop())), {
    type: "setToggle",
    key: "parallelCoders",
    value: true,
  });

  // 2) ArrowRight on plannerNode moves keyboard focus to coderNode
  coderNode.focused = false;
  flowCanvas.dispatch("keydown", { key: "ArrowRight", altKey: false, target: plannerNode });
  assert.equal(coderNode.focused, true);

  // 3) Clicking plannerNode opens 320px Inspector, reveals planner section, and focuses inside Inspector
  assert.equal(inspectorEl.hidden, true);
  plannerNode.dispatch("click");
  assert.equal(inspectorEl.hidden, false);
  assert.equal(plannerSec.hidden, false);
  assert.equal(coderSec.hidden, true);
  assert.equal(inspectorTitle.textContent, "Planner Seat");
  assert.equal(plannerFocusBtn.focused, true);

  // 4) Opening combobox at 360x700 clamps maxHeight + top inside viewport, and synchronous <1ms double-Escape closes popover -> Inspector!
  comboBtn.dispatch("click");
  const popTop = Number.parseInt(comboPop.style.top, 10);
  const popMaxH = Number.parseInt(comboPop.style.maxHeight, 10);
  assert.ok(popTop >= 8, `Expected popTop >= 8, got ${popTop}`);
  assert.ok(
    popTop + Math.min(popMaxH, comboPop.offsetHeight) <= 700 - 8,
    `Expected combobox bottom <= 692 at 360x700, got top=${popTop} maxH=${popMaxH}`,
  );
  // First Escape inside combobox search closes popover synchronously (without firing async toggle event!)
  comboSearch.dispatch("keydown", { key: "Escape" });
  assert.equal(comboBtn.getAttribute("aria-expanded"), "false");
  assert.equal(inspectorEl.hidden, false, "1st Escape on open combobox must keep Inspector open");

  // Immediate (<1ms) second Escape closes Inspector and restores focus to plannerNode WITHOUT closing TeamBoardPanel
  plannerNode.focused = false;
  for (const fn of docListeners.get("keydown") ?? []) {
    fn({ key: "Escape", preventDefault() {} });
  }
  assert.equal(inspectorEl.hidden, true);
  assert.equal(plannerNode.focused, true);
  assert.equal(postedFromScript.some((m) => (m as { type?: string }).type === "close"), false);

  // 5) Third Escape (now that Inspector is closed) posts { type: "close" }
  for (const fn of docListeners.get("keydown") ?? []) {
    fn({ key: "Escape", preventDefault() {} });
  }
  assert.deepEqual(JSON.parse(JSON.stringify(postedFromScript.pop())), { type: "close" });

  panel.dispose();
});

test("FDE Workbench v1.6.0: onDemandOnly MCP toggle, commandLoopMode control, and 3 Self-Hosted Team Space starters", async () => {
  mockFlowVscode.panels = [];
  mockFlowVscode.executedCommands = [];
  mockFlowVscode.configMap.clear();
  mockFlowVscode.configMap.set("mcp.servers", [
    {
      id: "cf-docs",
      name: "Cloudflare Docs MCP",
      url: "https://docs.mcp.example.com/sse",
      enabled: true,
      access: "read",
    },
  ]);

  for (const lang of ["vi", "en"] as const) {
    const html = buildFdeWorkbenchHtml(
      {
        nativeTools: true,
        allowWebFetch: false,
        commandLoopMode: "approved-scripts",
        mcpServers: [
          {
            id: "cf-docs",
            name: "Cloudflare Docs MCP",
            url: "https://docs.mcp.example.com/sse",
            enabled: true,
            access: "read",
            onDemandOnly: true,
          },
        ],
        mcpHasToken: { "cf-docs": true },
        evalSuites: [],
        evalReports: {},
        traces: [],
        hasWorkspace: true,
      },
      lang,
    );

    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]));
    assert.doesNotMatch(html, RAW_EMOJI);

    const styleMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch);
    const ownCss = styleMatch[1].replace(pageColorsCss(), "");
    assert.doesNotMatch(ownCss, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);

    // Keeps 4 .wb-card sections and <= 1 .wb-btn-primary per card
    const cards = html.split('<section class="wb-card">').slice(1);
    assert.equal(cards.length, 4);
    for (const card of cards) {
      assert.ok((card.match(/wb-btn-primary/g) ?? []).length <= 1);
    }

    assert.match(html, /id="select-command-loop"/);
    assert.match(html, /<option value="approved-scripts" selected>/);
    assert.match(html, /data-action="toggleMcpOnDemand" data-id="cf-docs" aria-pressed="true"/);
    assert.match(html, /data-action="starter" data-id="team-content-planner"/);
    assert.match(html, /data-action="starter" data-id="team-mood-board"/);
    assert.match(html, /data-action="starter" data-id="team-event-hub"/);

    if (lang === "en") {
      const visible = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/(?<!:)\/\/ .*$/gm, "");
      const vietnameseLines = visible
        .split("\n")
        .filter((line) => VIETNAMESE.test(line))
        .map((line) => line.trim());
      assert.deepEqual(vietnameseLines, []);
    }
  }

  // Verify FdeWorkbenchPanel persists toggleMcpOnDemand, commandLoopMode, and Team Space starter launches
  const memento = makeMemento();
  const wbPanel = new FdeWorkbenchPanel(
    {
      extensionUri: { path: "/ext" },
      secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
    } as never,
    new RunTraceStore(memento),
    new EvalHistoryStore(memento),
  );
  await wbPanel.open();
  const rawWb = mockFlowVscode.panels[0];

  rawWb.sendFromWebview({ type: "setSetting", key: "agents.commandLoopMode", value: "approved-scripts" });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mockFlowVscode.configMap.get("agents.commandLoopMode"), "approved-scripts");

  rawWb.sendFromWebview({ type: "toggleMcpOnDemand", id: "cf-docs" });
  await new Promise((r) => setTimeout(r, 15));
  const savedServers1 = mockFlowVscode.configMap.get("mcp.servers") as Array<{ onDemandOnly?: boolean }>;
  assert.equal(savedServers1[0].onDemandOnly, true);

  rawWb.sendFromWebview({ type: "toggleMcpOnDemand", id: "cf-docs" });
  await new Promise((r) => setTimeout(r, 15));
  const savedServers2 = mockFlowVscode.configMap.get("mcp.servers") as Array<{ onDemandOnly?: boolean }>;
  assert.equal(savedServers2[0].onDemandOnly, undefined);

  rawWb.sendFromWebview({ type: "starter", id: "team-content-planner" });
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(mockFlowVscode.executedCommands.at(-1), {
    command: "vibecode.createFromTemplate",
    args: ["team-content-planner"],
  });

  wbPanel.dispose();
});

test("UI polish invariants: vertical popover menus, nowrap pills/buttons, and 0 XML var() presentation attributes in Flow SVG", async () => {
  const { buildSidebarHtml } = await import("../packages/vscode-extension/src/sidebar-webview.ts");
  const { buildLiveFeedHtml } = await import("../packages/vscode-extension/src/live-feed.ts");
  const { buildOnboardingPanelHtml } = await import("../packages/vscode-extension/src/onboarding.ts");

  const sidebarHtml = buildSidebarHtml({
    activeTab: "spec",
    specMode: "meeting",
    persona: "fde",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    customBaseUrl: "",
    userLabel: null,
    configuredProviders: ["gemini"],
    activeFilePath: null,
    gitSummary: "main",
    diagnosticCount: 0,
    messages: [],
    ecosystem: [],
    isBusy: false,
    agentSettings: baseSettings(),
    agentModels: {},
    cliStatuses: [],
    runMode: "team",
    schedules: [],
    progress: [],
    awaitingPlan: false,
    hasWorkspaceFolder: true,
    undoableMessages: [],
    siteRules: null,
    siteRegion: "vn",
    deployProvider: "cloudflare",
    uiLanguage: "vi",
  });

  assert.match(sidebarHtml, /\.vb-menu\s*\{[^}]*flex-direction:\s*column/);
  assert.match(sidebarHtml, /\.vb-menu:popover-open,\s*\.vb-menu\[open\]\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column/);
  assert.match(sidebarHtml, /\.vb-menu-item:not\(\.vb-menu-row\)\s*>\s*span:last-child\s*\{[^}]*min-width:\s*0;\s*flex:\s*1\s+1\s+auto/);
  assert.match(sidebarHtml, /\.vb-pill\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(sidebarHtml, /\.vb-btn-sm\s*\{[^}]*white-space:\s*nowrap/);

  const flowHtml = buildTeamBoardHtml(sampleState({ viewMode: "flow" }), "vi");
  assert.doesNotMatch(flowHtml, /(?:stroke|fill)="var\(/);
  assert.match(flowHtml, /\.tb-chip\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(flowHtml, /\.tb-seg-btn\s*\{[^}]*white-space:\s*nowrap/);

  const feedHtml = buildLiveFeedHtml(
    {
      activeChatId: "c1",
      chats: [{ id: "c1", title: "Test", running: true, paused: false }],
      stage: "coder",
      running: true,
      paused: false,
      items: [],
    },
    "vi",
  );
  assert.match(feedHtml, /\.lf-step\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(feedHtml, /\.lf-pill\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(feedHtml, /\.lf-btn-sm\s*\{[^}]*white-space:\s*nowrap/);

  const welcomeHtml = buildOnboardingPanelHtml("fde", "vi");
  assert.doesNotMatch(welcomeHtml, /(?:stroke|fill)="var\(/);
  assert.doesNotMatch(welcomeHtml, /\.mode-now\s*\{[^}]*white-space:\s*nowrap/);
  assert.doesNotMatch(welcomeHtml, /\.mode-now\s*\{[^}]*flex-shrink:\s*0/);
  assert.match(welcomeHtml, /\.track-pill\s*\{[^}]*white-space:\s*nowrap/);
});
