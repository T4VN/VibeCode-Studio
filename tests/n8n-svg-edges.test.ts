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

const { buildN8nPreviewHtml, buildN8nPreviewHydrateModel } = await import(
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

  // Round-3: initial serializedModel includes usedRawPositions & originOffset, and moveNode always sends originOffset
  assert.match(html, /"usedRawPositions":true/);
  assert.match(html, /"originOffset":\{"x":/);
  const moveNodeBlocks = [...html.matchAll(/kind:\s*"moveNode"[\s\S]{0,220}originOffset:\s*origin/g)];
  assert.equal(moveNodeBlocks.length, 2, "Both pointer-drag and keyboard Alt+Arrow moveNode handlers must include originOffset unconditionally");
});
