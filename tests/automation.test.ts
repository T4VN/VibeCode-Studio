import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import {
  CLOUDFLARE_CRON_TEMPLATES,
  buildCustomCronPrompt,
  extractCrons,
} from "../packages/vscode-extension/src/automation/cron-templates.ts";
import {
  buildN8nDebugPrompt,
  buildN8nGeneratorPrompt,
  getLatestFailedN8nExecution,
  getN8nWorkflow,
  listN8nWorkflows,
  N8nHttpError,
  n8nLinkKey,
  pushN8nWorkflow,
  readN8nKey,
  serializeN8nKey,
  setN8nWorkflowActive,
  updateN8nWorkflow,
  validateN8nBaseUrl,
  validateN8nWorkflowJson,
} from "../packages/vscode-extension/src/automation/n8n-client.ts";
import {
  buildN8nPreviewHtml,
  parseN8nWorkflowGraph,
} from "../packages/vscode-extension/src/automation/n8n-preview-graph.ts";
import {
  buildN8nDockerRunCommand,
  buildN8nDockerStopCommand,
  buildN8nGlobalInstallCommand,
  buildN8nStartCommand,
  buildN8nStartEnv,
  buildNodeInstallCommand,
  checkN8nServerHealth,
  detectN8nLocalEnv,
  hostPortOf,
  isDataInVolume,
  isExposedPortBinding,
  isNodeVersionSupportedForN8n,
  parseNodeMajorMinor,
  portOfUrl,
} from "../packages/vscode-extension/src/automation/n8n-runtime.ts";

test("validateN8nBaseUrl allows localhost http and remote https, rejects remote http and bad schemes", () => {
  assert.deepEqual(validateN8nBaseUrl("http://localhost:5678/"), {
    ok: true,
    url: "http://localhost:5678",
  });
  assert.deepEqual(validateN8nBaseUrl("http://127.0.0.1:5678"), {
    ok: true,
    url: "http://127.0.0.1:5678",
  });
  assert.deepEqual(validateN8nBaseUrl("https://n8n.t4vn.com/"), {
    ok: true,
    url: "https://n8n.t4vn.com",
  });
  assert.equal(validateN8nBaseUrl("http://n8n.example.com").ok, false);
  assert.equal(validateN8nBaseUrl("javascript:alert(1)").ok, false);
});

test("validateN8nWorkflowJson validates nodes and connections", () => {
  assert.equal(validateN8nWorkflowJson("{not json").ok, false);
  assert.equal(validateN8nWorkflowJson('{"name":"x"}').ok, false);
  const valid = validateN8nWorkflowJson(
    JSON.stringify({ name: "Gold Price", nodes: [{ id: "1", type: "n8n-nodes-base.scheduleTrigger" }], connections: {} }),
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.payload.name, "Gold Price");
    assert.equal(valid.payload.nodes.length, 1);
  }
});

test("n8n REST helpers send X-N8N-API-KEY and parse workflow responses", async () => {
  const calls: Array<{ url: string; method: string; key: string | null }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, method: init?.method ?? "GET", key: headers["X-N8N-API-KEY"] ?? null });
    if (url.endsWith("/api/v1/workflows?limit=25")) {
      return Response.json({ data: [{ id: "w1", name: "Daily Blog", active: true }] });
    }
    if (url.endsWith("/api/v1/workflows")) {
      return Response.json({ id: "w2", name: "Gold Tracker", active: false });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;

  const list = await listN8nWorkflows("http://localhost:5678", "n8n-test-key", mockFetch);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Daily Blog");

  const pushed = await pushN8nWorkflow(
    "http://localhost:5678",
    "n8n-test-key",
    { name: "Gold Tracker", nodes: [], connections: {}, settings: {} },
    mockFetch,
  );
  assert.equal(pushed.id, "w2");

  await setN8nWorkflowActive("http://localhost:5678", "n8n-test-key", "w2", true, mockFetch);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.key === "n8n-test-key"));
  assert.match(calls[2].url, /\/api\/v1\/workflows\/w2\/activate$/);
});

test("n8n: the API key only goes to the address it was saved for", async () => {
  const stored = serializeN8nKey({ url: "https://n8n.example.com", apiKey: "k1" });
  assert.equal(readN8nKey(stored, "https://n8n.example.com"), "k1");
  assert.equal(readN8nKey(stored, "https://other.example.com"), null);
  assert.equal(readN8nKey("key-from-an-older-version", "https://n8n.example.com"), null);
  assert.equal(readN8nKey(undefined, "https://n8n.example.com"), null);

  assert.equal(validateN8nBaseUrl("https://n8n.example.com/?a=1").ok, false);
  assert.equal(validateN8nBaseUrl("http://localhost:5678/#x").ok, false);

  const modes: unknown[] = [];
  const redirecting = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    modes.push(init?.redirect);
    return new Response(null, { status: 302, headers: { location: "https://other.example.com/" } });
  }) as typeof fetch;
  await assert.rejects(listN8nWorkflows("https://n8n.example.com", "k1", redirecting), /chuyển hướng/);
  assert.deepEqual(modes, ["manual"]);

  const refuse = (status: number, message: string) => (async () => Response.json({ message }, { status })) as typeof fetch;
  await assert.rejects(listN8nWorkflows("https://n8n.example.com", "k1", refuse(401, "Unauthorized")), /không nhận API key/);
  const noAccount = 'Cannot publish workflow: 1 node have configuration issues:\n\nNode "Cập nhật":\n  - Missing required credential: githubApi';
  await assert.rejects(listN8nWorkflows("https://n8n.example.com", "k1", refuse(400, noAccount)), /bước Cập nhật cần tài khoản/);
});

test("n8n on this computer: own port, only reachable from here, container data is checked", () => {
  const env = buildN8nStartEnv(5680, null);
  const zone = process.env.GENERIC_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.deepEqual(env, { N8N_LISTEN_ADDRESS: "127.0.0.1", N8N_PORT: "5680", N8N_SECURE_COOKIE: "false", GENERIC_TIMEZONE: zone });
  assert.ok(buildN8nDockerRunCommand("linux").includes(` -e N8N_SECURE_COOKIE=false -e GENERIC_TIMEZONE=${zone} `));
  assert.ok(buildN8nStartEnv(5678, path.join("tools", "n8n")).PATH.startsWith(`tools${path.delimiter}`));
  assert.equal(portOfUrl("http://localhost:5680"), 5680);
  assert.equal(portOfUrl("http://localhost"), 80);
  assert.match(buildN8nDockerRunCommand("linux", true, 5680), / -p 127\.0\.0\.1:5680:5678 /);
  assert.equal(hostPortOf('{"5678/tcp":[{"HostIp":"127.0.0.1","HostPort":"5680"}]}'), 5680);
  assert.equal(hostPortOf("null"), null);
  const mount = (type: string, name: string) => JSON.stringify([{ Type: type, Name: name, Destination: "/home/node/.n8n" }]);
  assert.equal(isDataInVolume(mount("volume", "vibecode_n8n_data")), true);
  assert.equal(isDataInVolume(mount("volume", "other")), false);
  assert.equal(isDataInVolume(mount("bind", "")), false);
  assert.equal(isDataInVolume("[]"), false);
});

const NEWS_ID = "news-digest-d1";
const FEED = { items: [{ url: "https://news.example.com/1", title: "One" }] };

/** Runs the worker of a template, without its types. */
async function loadTemplate(t: TestContext, id: string): Promise<Record<string, any>> {
  const files = CLOUDFLARE_CRON_TEMPLATES.find((x) => x.id === id)!.files;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-cron-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of files.filter((x) => x.path.endsWith(".ts") && x.path.includes("/src/"))) {
    fs.writeFileSync(path.join(dir, path.basename(f.path)), stripTypeScriptTypes(f.content).replaceAll('.js"', '.ts"'));
  }
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  const main = fs.readdirSync(dir).find((f) => f.endsWith(".ts") && f !== "index.ts") ?? "index.ts";
  return import(pathToFileURL(path.join(dir, main)).href) as Promise<Record<string, any>>;
}

test("News template: a message that was refused is sent again, in the form the service wants", async (t) => {
  const { runNewsDigestCron, buildNotification } = await loadTemplate(t, NEWS_ID);
  assert.deepEqual(buildNotification("https://discord.com/api/webhooks/1/x", "hi"), { content: "hi" });
  assert.deepEqual(buildNotification("https://api.telegram.org/bot1/sendMessage?chat_id=7", "hi"), { chat_id: "7", text: "hi" });
  assert.deepEqual(buildNotification("https://hooks.slack.com/x", "hi"), { text: "hi" });

  const db = new DatabaseSync(":memory:");
  const prepare = (sql: string) => {
    let args: any[] = [];
    const statement = {
      bind: (...values: any[]) => { args = values; return statement; },
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
      all: async () => ({ results: db.prepare(sql).all(...args) }),
    };
    return statement;
  };
  const DB = { prepare, batch: async (list: { run(): Promise<unknown> }[]) => { for (const s of list) await s.run(); } };
  const env = { DB, NEWS_FEED_URL: "https://feed.example.com/", NOTIFY_WEBHOOK_URL: "https://discord.com/api/webhooks/1/x" };
  const sent: string[] = [];
  let status = 500;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).includes("discord")) return Response.json(FEED);
    sent.push(String(init?.body));
    return new Response(null, { status });
  });
  await assert.rejects(runNewsDigestCron(env), /Notification HTTP 500/);
  status = 204;
  await runNewsDigestCron(env);
  await runNewsDigestCron(env);
  assert.equal(sent.length, 2, "Sent again once, and not a third time");
  assert.equal(sent[0], sent[1]);
  assert.match(sent[1], /"content":"- One: https:\/\/news\.example\.com\/1/);
});

test("Cloudflare Cron templates and wrangler parser work cleanly without hardcoded secrets", () => {
  assert.equal(CLOUDFLARE_CRON_TEMPLATES.length, 3);
  for (const tpl of CLOUDFLARE_CRON_TEMPLATES) {
    assert.ok(tpl.files.length >= 2);
    for (const f of tpl.files) {
      assert.doesNotMatch(f.path, /\.\./);
    }
    // A first run in `cf dev` has no migrations behind it, so the job makes its own tables.
    assert.match(tpl.files.find((f) => f.path.endsWith("src/index.ts"))!.content, /CREATE TABLE IF NOT EXISTS[\s\S]*TABLES\.map/);
    assert.doesNotMatch(tpl.files.find((f) => f.path.endsWith("README.md"))!.content, /migrations|npx/);
  }
  assert.deepEqual(extractCrons('[triggers]\ncrons = ["0 */1 * * *", "0 1 * * *"]\n'), [
    "0 */1 * * *",
    "0 1 * * *",
  ]);
  assert.deepEqual(extractCrons('{"triggers":{"crons":["*/15 * * * *"]}}'), [
    "*/15 * * * *",
  ]);
  assert.match(buildN8nGeneratorPrompt("Giá vàng mỗi ngày, gửi đơn"), /workflows\/gia-vang-moi-ngay-gui-don\.n8n\.json/);
  assert.match(buildN8nGeneratorPrompt("x", "Asia/Ho_Chi_Minh"), /"timezone": "Asia\/Ho_Chi_Minh"/);
  assert.match(buildN8nGeneratorPrompt("x"), /NEVER use \$env/);
  assert.deepEqual(extractCrons('triggers: [\n  // triggers.scheduled({ schedule: "9 9 * * *" }),\n  triggers.scheduled({ schedule: "0 1 * * MON" }),\n],'), ["0 1 * * MON"]);
  assert.deepEqual(extractCrons("triggers: { crons: ['5 4 * * *'] }"), ["5 4 * * *"]);
  for (const template of CLOUDFLARE_CRON_TEMPLATES) {
    const file = (name: string) => template.files.find((f) => f.path.endsWith(name))?.content ?? "";
    assert.match(file("src/index.ts"), /export default \{\s*async scheduled\(/, template.id);
    assert.deepEqual(extractCrons(file("cloudflare.config.ts")), [template.schedule]);
    assert.match(file("README.md"), /cf deploy --secrets-file \.env/);
    assert.doesNotMatch(file("README.md"), /npx cf/);
    assert.doesNotMatch(template.files.map((f) => f.content).join(), /wrangler/);
  }
  assert.match(buildCustomCronPrompt("0 * * * *", "Fetch rates"), /0 \* \* \* \*/);
});

test("n8n local runtime helpers: Node version support, cross-platform install/start/Docker commands & health probe", async () => {
  assert.deepEqual(parseNodeMajorMinor("v22.14.0"), { major: 22, minor: 14 });
  assert.deepEqual(parseNodeMajorMinor("18.17.0\n"), { major: 18, minor: 17 });
  assert.equal(parseNodeMajorMinor("not-a-version"), null);

  assert.equal(isNodeVersionSupportedForN8n("v16.20.0"), false);
  assert.equal(isNodeVersionSupportedForN8n("v18.16.0"), false);
  assert.equal(isNodeVersionSupportedForN8n("v22.14.0"), false);
  assert.equal(isNodeVersionSupportedForN8n("v24.0.0"), true);
  assert.equal(isNodeVersionSupportedForN8n("invalid"), false);

  const winNode = buildNodeInstallCommand("win32");
  assert.equal(
    winNode.command,
    "winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements",
  );
  assert.equal(winNode.fallbackUrl, "https://nodejs.org/");

  const macNode = buildNodeInstallCommand("darwin");
  assert.equal(macNode.command, "brew install node");
  assert.equal(macNode.fallbackUrl, "https://nodejs.org/");

  const linuxNode = buildNodeInstallCommand("linux");
  assert.match(linuxNode.command, /nodesource\.com\/setup_24\.x/);
  assert.equal(linuxNode.fallbackUrl, "https://nodejs.org/");

  assert.equal(buildN8nGlobalInstallCommand(), "npm install -g n8n");
  assert.equal(buildN8nStartCommand(true), "n8n start");
  assert.equal(buildN8nStartCommand(false), "npx --yes n8n");

  const defaultDockerCmd = buildN8nDockerRunCommand();
  assert.match(defaultDockerCmd, /docker\.n8n\.io\/n8nio\/n8n/);
  assert.match(defaultDockerCmd, /vibecode_n8n_data:\/home\/node\/\.n8n/);
  for (const platform of ["win32", "linux"] as const) {
    assert.match(buildN8nDockerRunCommand(platform), / -p 127\.0\.0\.1:5678:5678 /);
    assert.match(buildN8nDockerRunCommand(platform, true), /^docker rm -f vibecode-n8n; docker run -d .*vibecode_n8n_data/);
  }
  assert.equal(isExposedPortBinding('{"5678/tcp":[{"HostIp":"","HostPort":"5678"}]}'), true);
  assert.equal(isExposedPortBinding('{"5678/tcp":[{"HostIp":"0.0.0.0","HostPort":"5678"}]}'), true);
  assert.equal(isExposedPortBinding('{"5678/tcp":[{"HostIp":"127.0.0.1","HostPort":"5678"}]}'), false);
  assert.equal(isExposedPortBinding("Error: no such object"), false);
  assert.match(buildN8nDockerRunCommand("win32"), /\$LASTEXITCODE/);
  assert.match(buildN8nDockerRunCommand("linux"), /\|\| docker run -d/);
  assert.match(buildN8nDockerRunCommand("darwin"), /\|\| docker run -d/);
  assert.equal(buildN8nDockerStopCommand(), "docker stop vibecode-n8n");

  const healthy = await checkN8nServerHealth(
    "http://localhost:5678",
    (async (url: RequestInfo | URL) => {
      assert.equal(String(url), "http://localhost:5678/healthz");
      return new Response("ok", { status: 200 });
    }) as typeof fetch,
  );
  assert.equal(healthy, true);

  const unhealthy = await checkN8nServerHealth(
    "http://localhost:5678",
    (async () => new Response("err", { status: 503 })) as typeof fetch,
  );
  assert.equal(unhealthy, false);

  const envStatus = await detectN8nLocalEnv(
    "http://localhost:5678",
    (async () => new Response("ok", { status: 200 })) as typeof fetch,
  );
  assert.equal(envStatus.serverRunning, true);
  assert.equal(typeof envStatus.nodeSupported, "boolean");
  assert.equal(typeof envStatus.dockerAvailable, "boolean");
});

test("n8n workflow graph parser & visual preview HTML: layout, branches, AI sub-nodes, secret masking & XSS safety", () => {
  const workflowJson = JSON.stringify({
    name: "Order <script>alert(1)</script> Flow",
    settings: { timezone: "Asia/Ho_Chi_Minh" },
    nodes: [
      {
        id: "t1",
        name: "Webhook Trigger",
        type: "n8n-nodes-base.webhook",
        position: [100, 200],
        parameters: { path: "orders", apiKey: "super-secret-value" },
      },
      {
        id: "c1",
        name: "Check Total",
        type: "n8n-nodes-base.if",
        position: [360, 200],
        parameters: { value1: "={{$json.total}}" },
      },
      {
        id: "a1",
        name: "AI Summary",
        type: "@n8n/n8n-nodes-langchain.agent",
        position: [620, 140],
        credentials: { openAiApi: { id: "1", name: "OpenAI" } },
        notes: "Summarize <b>order</b>",
      },
      {
        id: "m1",
        name: "OpenAI Model",
        type: "@n8n/n8n-nodes-langchain.lmChatOpenAi",
        position: [620, 320],
        disabled: true,
      },
    ],
    connections: {
      "Webhook Trigger": { main: [[{ node: "Check Total", type: "main", index: 0 }]] },
      "Check Total": { main: [[{ node: "AI Summary", type: "main", index: 0 }], []] },
      "OpenAI Model": { ai_languageModel: [[{ node: "AI Summary", type: "ai_languageModel", index: 0 }]] },
    },
  });

  const parsed = parseN8nWorkflowGraph(workflowJson);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.graph.nodes.length, 4);
  assert.equal(parsed.graph.edges.length, 3);
  assert.deepEqual(parsed.graph.credentialNames, ["openAiApi"]);
  assert.equal(parsed.graph.timezone, "Asia/Ho_Chi_Minh");

  const trigger = parsed.graph.nodes.find((n) => n.id === "t1")!;
  assert.equal(trigger.category, "trigger");
  assert.deepEqual(trigger.paramsPreview, [
    { key: "path", value: "orders" },
    { key: "apiKey", value: "••••••" },
  ]);

  const aiEdge = parsed.graph.edges.find((e) => e.isSubNode)!;
  assert.equal(aiEdge.label, "languageModel");
  const ifEdge = parsed.graph.edges.find((e) => e.sourceId === "c1")!;
  assert.equal(ifEdge.label, "true");

  const html = buildN8nPreviewHtml({ fileLabel: "workflows/order.n8n.json", rawText: workflowJson });
  assert.match(html, /Asia\/Ho_Chi_Minh/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /super-secret-value/);
  assert.match(html, /data-action="pushToN8n"/);

  // Fallback auto-layout when positions are missing or [0, 0]
  const noPosJson = JSON.stringify({
    name: "Auto Layout",
    nodes: [
      { id: "1", name: "Start", type: "n8n-nodes-base.manualTrigger" },
      { id: "2", name: "Settings", type: "n8n-nodes-base.set" },
    ],
    connections: { Start: { main: [[{ node: "Settings", type: "main", index: 0 }]] } },
  });
  const autoParsed = parseN8nWorkflowGraph(noPosJson);
  assert.equal(autoParsed.ok, true);
  if (!autoParsed.ok) return;
  assert.ok(autoParsed.graph.nodes[1].x > autoParsed.graph.nodes[0].x);

  // Invalid JSON renders clean error card with openJson button
  const errHtml = buildN8nPreviewHtml({ fileLabel: "workflows/bad.n8n.json", rawText: "{not-json" });
  assert.match(errHtml, /data-action="openJson"/);

  // Linked workflow renders Update + AI Fix + clickable credentials shortcut
  const linkedHtml = buildN8nPreviewHtml({
    fileLabel: "workflows/order.n8n.json",
    rawText: workflowJson,
    linkedWorkflow: { id: "99", name: "Order Flow" },
  });
  assert.match(linkedHtml, /Cập nhật n8n/);
  assert.match(linkedHtml, /data-action="debugWorkflow"/);
  assert.match(linkedHtml, /data-action="openCredentials"/);
});

test("n8n Phase 1 closed loop: PUT update, GET pull, failed execution redaction & debug prompt", async () => {
  assert.equal(n8nLinkKey("http://localhost:5678/", "workflows\\btc.n8n.json"), "http://localhost:5678::workflows/btc.n8n.json");

  const payload = { name: "BTC Alert", nodes: [], connections: {}, settings: { timezone: "Asia/Ho_Chi_Minh" } };
  const putSeen: Array<{ url: string; method?: string; redirect?: RequestRedirect }> = [];
  const updated = await updateN8nWorkflow("http://localhost:5678", "k1", "42", payload, (async (url, init) => {
    putSeen.push({ url: String(url), method: init?.method, redirect: init?.redirect });
    return Response.json({ id: "42", name: "BTC Alert", active: true });
  }) as typeof fetch);
  assert.equal(updated.id, "42");
  assert.equal(putSeen[0].method, "PUT");
  assert.equal(putSeen[0].redirect, "manual");
  assert.match(putSeen[0].url, /\/api\/v1\/workflows\/42$/);

  await assert.rejects(
    updateN8nWorkflow("http://localhost:5678", "k1", "999", payload, (async () => new Response("not found", { status: 404 })) as typeof fetch),
    (err: unknown) => err instanceof N8nHttpError && err.status === 404,
  );

  const pulled = await getN8nWorkflow("http://localhost:5678", "k1", "42", (async () =>
    Response.json({
      id: "42",
      name: "BTC Alert",
      active: false,
      versionId: "v-internal",
      nodes: [{ id: "1", name: "Cron", type: "n8n-nodes-base.scheduleTrigger" }],
      connections: {},
      settings: { timezone: "Asia/Ho_Chi_Minh" },
    })) as typeof fetch);
  assert.equal(pulled.payload.name, "BTC Alert");
  assert.equal("versionId" in pulled.payload, false);

  const execErr = await getLatestFailedN8nExecution("http://localhost:5678", "k1", "42", (async () =>
    Response.json({
      data: [
        {
          id: "77",
          startedAt: "2026-12-28T01:00:00Z",
          data: {
            resultData: {
              lastNodeExecuted: "Send Telegram",
              error: {
                message: "Bad Request: chat not found Bearer super-secret-jwt Authorization: Basic abc",
                description: "Token 123456789:AAH-example-bot-token-0123456789012345 and sk-proj-abcdefghijklmnop1234",
                httpCode: 400,
              },
            },
          },
        },
      ],
    })) as typeof fetch);
  assert.ok(execErr);
  assert.equal(execErr.executionId, "77");
  assert.equal(execErr.nodeName, "Send Telegram");
  assert.equal(execErr.httpCode, "400");
  assert.doesNotMatch(execErr.message, /super-secret-jwt|Basic abc/);
  assert.doesNotMatch(execErr.description ?? "", /AAH-example-bot-token|sk-proj-/);

  const prompt = buildN8nDebugPrompt({
    workflowName: "BTC Alert",
    workflowId: "42",
    filePath: "workflows/btc.n8n.json",
    error: execErr,
    workflowJson: '{"token":"123456789:AAH-example-bot-token-0123456789012345"}',
  });
  assert.match(prompt, /<vibe-file path="workflows\/btc\.n8n\.json">/);
  assert.match(prompt, /Send Telegram/);
  assert.doesNotMatch(prompt, /AAH-example-bot-token/);
});
