import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOUDFLARE_CRON_TEMPLATES,
  buildCustomCronPrompt,
  extractCrons,
} from "../packages/vscode-extension/src/automation/cron-templates.ts";
import {
  buildN8nGeneratorPrompt,
  listN8nWorkflows,
  pushN8nWorkflow,
  setN8nWorkflowActive,
  validateN8nBaseUrl,
  validateN8nWorkflowJson,
} from "../packages/vscode-extension/src/automation/n8n-client.ts";
import {
  buildN8nDockerRunCommand,
  buildN8nDockerStopCommand,
  buildN8nGlobalInstallCommand,
  buildN8nStartCommand,
  buildNodeInstallCommand,
  checkN8nServerHealth,
  detectN8nLocalEnv,
  isExposedPortBinding,
  isNodeVersionSupportedForN8n,
  parseNodeMajorMinor,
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

test("Cloudflare Cron templates and wrangler parser work cleanly without hardcoded secrets", () => {
  assert.equal(CLOUDFLARE_CRON_TEMPLATES.length, 3);
  for (const tpl of CLOUDFLARE_CRON_TEMPLATES) {
    assert.ok(tpl.files.length >= 2);
    for (const f of tpl.files) {
      assert.doesNotMatch(f.path, /\.\./);
    }
  }
  assert.deepEqual(extractCrons('[triggers]\ncrons = ["0 */1 * * *", "0 1 * * *"]\n'), [
    "0 */1 * * *",
    "0 1 * * *",
  ]);
  assert.deepEqual(extractCrons('{"triggers":{"crons":["*/15 * * * *"]}}'), [
    "*/15 * * * *",
  ]);
  assert.match(buildN8nGeneratorPrompt("Giá vàng"), /\.n8n\.json/);
  assert.deepEqual(extractCrons('triggers: [\n  // triggers.scheduled({ schedule: "9 9 * * *" }),\n  triggers.scheduled({ schedule: "0 1 * * MON" }),\n],'), ["0 1 * * MON"]);
  assert.deepEqual(extractCrons("triggers: { crons: ['5 4 * * *'] }"), ["5 4 * * *"]);
  for (const template of CLOUDFLARE_CRON_TEMPLATES) {
    const file = (name: string) => template.files.find((f) => f.path.endsWith(name))?.content ?? "";
    assert.match(file("src/index.ts"), /export default \{\s*async scheduled\(/, template.id);
    assert.deepEqual(extractCrons(file("cloudflare.config.ts")), [template.schedule]);
    assert.match(file("README.md"), /cf deploy --secrets-file \.env/);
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
