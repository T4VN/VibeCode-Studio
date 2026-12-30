import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import vm from "node:vm";

registerHooks({
  resolve: (name, ctx, next) =>
    name === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(
            'const vscode = { env: { appName: "Vibecode Studio", language: "vi" }, workspace: { getConfiguration: () => ({ get: (_k, fb) => fb }) } }; export default vscode; export const env = vscode.env; export const workspace = vscode.workspace;',
          )}`,
          shortCircuit: true,
        }
      : next(name, ctx),
});

const { applyN8nQuickEditPatch, buildN8nPreviewHtml, buildN8nPreviewHydrateModel } = await import(
  "../packages/vscode-extension/src/automation/n8n-preview-graph.ts"
);

test("n8n SVG connection lines use CSS classes with pageColorsCss() tokens and zero XML var(...) paint attributes", () => {
  const orderTelegramJson = JSON.stringify({
    name: "Đơn hàng Form -> AI Phân loại -> Sheets + Telegram",
    settings: { timezone: "Asia/Ho_Chi_Minh" },
    nodes: [
      {
        id: "t1",
        name: "Order Webhook",
        type: "n8n-nodes-base.webhook",
        position: [80, 190],
        parameters: { path: "order-intake", httpMethod: "POST" },
      },
      {
        id: "ai1",
        name: "AI Order Triage",
        type: "@n8n/n8n-nodes-langchain.agent",
        position: [370, 190],
        parameters: { promptType: "define" },
      },
      {
        id: "m1",
        name: "Gemini Model",
        type: "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
        position: [370, 340],
        credentials: { googlePalmApi: { id: "c1", name: "Gemini Key" } },
      },
      {
        id: "act1",
        name: "Google Sheets",
        type: "n8n-nodes-base.googleSheets",
        position: [690, 110],
        credentials: { googleSheetsOAuth2Api: { id: "c2", name: "Ops Sheets" } },
        parameters: { operation: "append" },
      },
      {
        id: "act2",
        name: "Telegram Alert",
        type: "n8n-nodes-base.telegram",
        position: [690, 270],
        credentials: { telegramApi: { id: "c3", name: "Telegram Bot" } },
        parameters: { chatId: "@team_orders" },
      },
    ],
    connections: {
      "Order Webhook": { main: [[{ node: "AI Order Triage", type: "main", index: 0 }]] },
      "Gemini Model": {
        ai_languageModel: [[{ node: "AI Order Triage", type: "ai_languageModel", index: 0 }]],
      },
      "AI Order Triage": {
        main: [
          [
            { node: "Google Sheets", type: "main", index: 0 },
            { node: "Telegram Alert", type: "main", index: 0 },
          ],
        ],
      },
    },
  });

  const built = buildN8nPreviewHydrateModel({
    fileLabel: "workflows/order-telegram.n8n.json",
    rawText: orderTelegramJson,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  // Hydrate SVG fragment must carry .n8n-edge / .n8n-edge.is-sub classes and zero XML var(...) stroke/fill attributes
  assert.doesNotMatch(built.model.edgesSvg, /(?:stroke|fill)="var\(/);
  assert.match(built.model.edgesSvg, /class="n8n-edge"/);
  assert.match(built.model.edgesSvg, /class="n8n-edge is-sub"/);
  assert.match(built.model.edgesSvg, /class="edge-label"/);

  const html = buildN8nPreviewHtml({
    fileLabel: "workflows/order-telegram.n8n.json",
    rawText: orderTelegramJson,
  });
  assert.doesNotMatch(html, /(?:stroke|fill)="var\(/, "zero invalid SVG 1.1 var(...) presentation attributes");
  assert.match(html, /\.n8n-edge\s*\{[^}]*stroke:\s*var\(--vb-accent-text\)/);
  assert.match(html, /\.n8n-edge\.is-sub\s*\{[^}]*stroke:\s*var\(--vb-muted\)/);
  assert.match(html, /\.n8n-edge\.is-selected\s*\{[^}]*stroke:\s*var\(--vb-accent-strong\)/);
  assert.match(html, /#n8n-arrow-main path\s*\{[^}]*fill:\s*var\(--vb-accent-text\)/);
  assert.match(html, /#n8n-arrow-sub path\s*\{[^}]*fill:\s*var\(--vb-muted\)/);
  assert.match(html, /\.n8n-node::before,\s*\.n8n-node::after/);
  assert.match(html, /\.pill\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(html, /\.vb-btn-sm\s*\{[^}]*white-space:\s*nowrap/);

  const scriptMatch = /<script[^>]*>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch);
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));

  // Round-3 & Round-4: initial serializedModel includes usedRawPositions & originOffset;
  // execute BOTH pointer-drag and keyboard Alt+Arrow moveNode handlers in generated script (usedRawPositions: false)
  // and verify applyN8nQuickEditPatch yields identical saved B coordinates ([336, 56]) for queued moves vs moving B alone.
  assert.match(html, /"usedRawPositions":true/);
  assert.match(html, /"originOffset":\{"x":/);

  const unpositionedJson = JSON.stringify({
    name: "Unpositioned Two-Node Flow",
    nodes: [
      { id: "A", name: "Node A", type: "n8n-nodes-base.webhook", typeVersion: 2, parameters: {} },
      { id: "B", name: "Node B", type: "n8n-nodes-base.telegram", typeVersion: 1, parameters: {} },
    ],
    connections: {
      "Node A": { main: [[{ node: "Node B", type: "main", index: 0 }]] },
    },
  });
  const unposHtml = buildN8nPreviewHtml({ fileLabel: "workflows/unpos.n8n.json", rawText: unpositionedJson });
  assert.match(unposHtml, /"usedRawPositions":false/);
  const unposScript = /<script[^>]*>([\s\S]*?)<\/script>/.exec(unposHtml)?.[1];
  assert.ok(unposScript);

  // Build minimal DOM harness to execute the generated webview script and fire pointer-drag + Alt+Arrow events
  const postedPatches: Array<{ type: string; patch?: Record<string, unknown> }> = [];
  type Listener = (ev: Record<string, unknown>) => void;
  const makeEl = (dataset: Record<string, string> = {}) => {
    const listeners = new Map<string, Listener[]>();
    const classes = new Set<string>();
    return {
      dataset,
      style: {} as Record<string, string>,
      hidden: false,
      textContent: "",
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        toggle: (c: string, force?: boolean) => (force === false ? classes.delete(c) : classes.add(c)),
        contains: (c: string) => classes.has(c),
      },
      addEventListener: (type: string, fn: Listener) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatch: (type: string, ev: Record<string, unknown>) => {
        for (const fn of listeners.get(type) ?? []) fn(ev);
      },
      setAttribute: () => {},
      getAttribute: () => null,
      setPointerCapture: () => {},
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
      querySelectorAll: () => [],
      querySelector: () => null,
      replaceChildren: () => {},
    };
  };
  const nodeAEl = makeEl({ nodeId: "A" });
  const nodeBEl = makeEl({ nodeId: "B" });
  const stageEl = makeEl();
  const viewportEl = makeEl();
  const edgesSvgEl = makeEl();
  const byId: Record<string, ReturnType<typeof makeEl>> = {
    stage: stageEl,
    viewport: viewportEl,
    edges: edgesSvgEl,
    inspector: makeEl(),
    "ins-body": makeEl(),
    "ins-close": makeEl(),
    "zoom-label": makeEl(),
  };
  const sandbox = {
    window: {
      __vbVscodeApi: { postMessage: (m: { type: string; patch?: Record<string, unknown> }) => postedPatches.push(m) },
      addEventListener: () => {},
    },
    document: {
      getElementById: (id: string) => byId[id] ?? null,
      querySelectorAll: (sel: string) => (sel === ".n8n-node" ? [nodeAEl, nodeBEl] : []),
      querySelector: () => null,
      createRange: () => ({ createContextualFragment: () => ({}) }),
    },
    Math,
    JSON,
    Number,
    String,
    Array,
    Map,
    Set,
    Object,
    parseInt,
    isNaN,
    CSS: { escape: (s: string) => s },
    requestAnimationFrame: (cb: () => void) => cb(),
    setTimeout: (cb: () => void) => { cb(); return 0; },
    clearTimeout: () => {},
  };
  vm.runInNewContext(unposScript, sandbox);

  // 1) Pointer-drag Node A by +20px X (scale is 1 before fit or we read stageX/stageY delta)
  nodeAEl.dispatch("pointerdown", { button: 0, pointerId: 1, clientX: 100, clientY: 100, stopPropagation: () => {}, target: {} });
  nodeAEl.dispatch("pointermove", { clientX: 120, clientY: 100 });
  nodeAEl.dispatch("pointerup", {});

  // 2) Keyboard Alt+ArrowRight on Node B (+20px X)
  nodeBEl.dispatch("keydown", { altKey: true, shiftKey: false, key: "ArrowRight", preventDefault: () => {} });

  const movePatches = postedPatches.filter((m) => m.type === "quickEditPatch" && m.patch?.kind === "moveNode");
  assert.equal(movePatches.length, 2, "Expected both pointer-drag (A) and keyboard Alt+Arrow (B) moveNode patches");
  for (const mp of movePatches) {
    assert.ok(mp.patch?.originOffset && typeof (mp.patch.originOffset as { x?: unknown }).x === "number", "moveNode patch must include originOffset");
  }

  // Feed queued moves (A +20x then B +20x) vs moving B alone (+20x) through applyN8nQuickEditPatch
  const model = buildN8nPreviewHydrateModel({ fileLabel: "workflows/unpos.n8n.json", rawText: unpositionedJson });
  assert.equal(model.ok, true);
  if (!model.ok) return;
  const nodeAModel = model.model.nodes.find((n) => n.id === "A")!;
  const nodeBModel = model.model.nodes.find((n) => n.id === "B")!;
  const origin = model.model.originOffset;

  const afterA = applyN8nQuickEditPatch(unpositionedJson, {
    kind: "moveNode",
    nodeId: "A",
    stageX: nodeAModel.x + 20,
    stageY: nodeAModel.y,
    originOffset: origin,
  });
  assert.equal(afterA.ok, true);
  if (!afterA.ok) return;
  const afterAB = applyN8nQuickEditPatch(afterA.nextText, {
    kind: "moveNode",
    nodeId: "B",
    stageX: nodeBModel.x + 20,
    stageY: nodeBModel.y,
    originOffset: origin,
  });
  assert.equal(afterAB.ok, true);
  if (!afterAB.ok) return;

  const afterBOnly = applyN8nQuickEditPatch(unpositionedJson, {
    kind: "moveNode",
    nodeId: "B",
    stageX: nodeBModel.x + 20,
    stageY: nodeBModel.y,
    originOffset: origin,
  });
  assert.equal(afterBOnly.ok, true);
  if (!afterBOnly.ok) return;

  const posBQueued = (JSON.parse(afterAB.nextText).nodes as Array<{ id: string; position?: [number, number] }>).find((n) => n.id === "B")?.position;
  const posBOnly = (JSON.parse(afterBOnly.nextText).nodes as Array<{ id: string; position?: [number, number] }>).find((n) => n.id === "B")?.position;
  assert.deepEqual(posBQueued, [336, 56]);
  assert.deepEqual(posBOnly, [336, 56]);
});
