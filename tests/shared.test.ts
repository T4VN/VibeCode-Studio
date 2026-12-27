import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildCfVicodeProjectBundle } from "../packages/deployers/src/cloudflare.ts";
import { scanFilesForLeakedSecrets } from "../packages/deployers/src/security.ts";
import {
  DEFAULT_AI_MODELS,
  parseVibeFilesFromResponse,
  streamAiGeneration,
  testAiProviderConnection,
} from "../packages/studio-ui/src/ai/relay.ts";
import {
  CURATED_VSCODE_EXTENSIONS,
  buildIdeSystemPrompt,
  detectProjectTasks,
  generateVscodeDebugAndTasks,
} from "../packages/studio-ui/src/ide/ide-agent.ts";
import {
  buildStrixCliCommand,
  buildStrixSecurityPromptAddon,
  buildWorkspaceSecurityContext,
  formatStrixSastMarkdownReport,
  isSecurityScanIntent,
  runLocalStrixSastScan,
} from "../packages/studio-ui/src/rules/strix-security.ts";

test("Zero-Backend BYOK SSE streaming (OpenAI, Gemini, Claude)", async () => {
  assert.deepEqual(DEFAULT_AI_MODELS, {
    gemini: "gemini-3.5-flash-lite",
    openai: "gpt-6-luna",
    claude: "claude-sonnet-5-6",
    custom: "qwen2.5-coder:7b",
  });
  const sseStream = (chunks: string[]) =>
    new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        for (const c of chunks) {
          controller.enqueue(enc.encode(c));
        }
        controller.close();
      },
    });

  // OpenAI
  let openAiText = "";
  await streamAiGeneration({
    provider: "openai",
    apiKey: "sk-test-openai",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { openAiText += c; },
    fetchImpl: async () =>
      new Response(
        sseStream([
          'data: {"choices":[{"delta":{"content":"Xin "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"chào"}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
        { status: 200 },
      ),
  });
  assert.equal(openAiText, "Xin chào");

  // Gemini
  let geminiText = "";
  await streamAiGeneration({
    provider: "gemini",
    apiKey: "gemini-test-key",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { geminiText += c; },
    fetchImpl: async () =>
      new Response(
        sseStream([
          'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
        ]),
        { status: 200 },
      ),
  });
  assert.equal(geminiText, "Hello Gemini");

  // Claude (must send anthropic-dangerous-direct-browser-access: "true")
  let claudeHeaderSeen = "";
  let claudeText = "";
  await streamAiGeneration({
    provider: "claude",
    apiKey: "sk-ant-test",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { claudeText += c; },
    fetchImpl: async (_input, init) => {
      const headers = new Headers(init?.headers);
      claudeHeaderSeen = headers.get("anthropic-dangerous-direct-browser-access") ?? "";
      return new Response(
        sseStream([
          'data: {"type":"content_block_delta","delta":{"text":"Claude OK"}}\n\n',
        ]),
        { status: 200 },
      );
    },
  });
  // The end of an answer, cut-offs and errors are reported for every provider.
  const finishOf = async (provider: "openai" | "gemini" | "claude", frame: object) => {
    let reason = "";
    const text = await streamAiGeneration({
      provider,
      apiKey: "k",
      systemPrompt: "s",
      userPrompt: "u",
      onFinish: (r) => { reason = r; },
      // No line break at the end: the last frame must still be read.
      fetchImpl: async () => new Response(sseStream([`data: ${JSON.stringify(frame)}`]), { status: 200 }),
    });
    return [text, reason];
  };
  assert.deepEqual(
    await finishOf("openai", { choices: [{ delta: { content: "x" }, finish_reason: "length" }] }),
    ["x", "length"],
  );
  assert.deepEqual(
    await finishOf("gemini", { candidates: [{ content: { parts: [{ text: "x" }] }, finishReason: "MAX_TOKENS" }] }),
    ["x", "length"],
  );
  assert.deepEqual(
    await finishOf("claude", { type: "message_delta", delta: { stop_reason: "max_tokens" } }),
    ["", "length"],
  );
  await assert.rejects(finishOf("claude", { type: "error", error: { message: "Overloaded" } }), /Overloaded/);
  let released = false;
  const staysOpen = new ReadableStream<Uint8Array>({
    start: (c) => c.enqueue(new TextEncoder().encode('data: {"error":{"message":"busy"}}\n\n')),
    cancel: () => { released = true; },
  });
  await assert.rejects(
    streamAiGeneration({
      provider: "custom", systemPrompt: "s", userPrompt: "u", fetchImpl: async () => new Response(staysOpen),
    }),
    /busy/,
  );
  assert.ok(released, "a response that stays open after an error is closed");
  await assert.rejects(
    streamAiGeneration({
      provider: "claude", apiKey: "k", systemPrompt: "s", userPrompt: "u",
      fetchImpl: async () => Response.json({ error: { message: "model: gone" } }, { status: 404 }),
    }),
    /404.*model: gone/,
  );

  assert.equal(claudeHeaderSeen, "true");
  assert.equal(claudeText, "Claude OK");
});

test("Cloudflare starter bundle keeps files in place and skips path traversal", () => {
  const bundle = buildCfVicodeProjectBundle("Demo App", [
    { path: "index.html", content: "<h1>Demo</h1>" },
    { path: "../outside.txt", content: "x" },
  ]);
  const paths = bundle.map((f) => f.path);
  assert.ok(paths.includes("cloudflare.config.ts"));
  assert.ok(paths.includes("src/public/index.html"));
  assert.equal(paths.some((p) => p.includes("outside")), false);
  assert.match(bundle.find((f) => f.path === "package.json")?.content ?? "", /"name": "demo-app"/);
});

test("AI answer parser reads files and rejects path traversal", () => {
  const parsed = parseVibeFilesFromResponse(`
<vibe-file path="index.html"><h1>Xin chào</h1></vibe-file>
<vibe-file path="../etc/passwd">blocked</vibe-file>
<vibe-file path="styles.css">body{margin:0;}</vibe-file>
  `);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].path, "index.html");
  assert.equal(parsed[1].path, "styles.css");
});

test("AI connection tester reports success and errors", async () => {
  const okRes = await testAiProviderConnection({
    provider: "openai",
    apiKey: "sk-test",
    model: "gpt-6-luna",
    fetchImpl: async () =>
      new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n', {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.model, "gpt-6-luna");

  const errRes = await testAiProviderConnection({
    provider: "openai",
    apiKey: "sk-bad",
    fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
  });
  assert.equal(errRes.ok, false);
  assert.match(errRes.message, /401/);
});

test("Desktop IDE helpers: detectProjectTasks, buildIdeSystemPrompt, generateVscodeDebugAndTasks", () => {
  const tasks = detectProjectTasks([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { build: "tsc", test: "node --test" } }),
    },
    { path: "Cargo.toml", content: '[package]\nname = "demo"\n' },
    { path: "App.csproj", content: "<Project />" },
  ]);
  const cmds = tasks.map((t) => t.command);
  assert.ok(cmds.includes("npm run build"));
  assert.ok(cmds.some((c) => c === "npm test" || c === "npm run test"));
  assert.ok(cmds.includes("cargo check"));
  assert.ok(cmds.includes("dotnet build"));

  const vibePrompt = buildIdeSystemPrompt({
    mode: "vibe",
    workspaceName: "rust-cli",
    fileList: ["src/main.rs", "Cargo.toml"],
    activeFile: { path: "src/main.rs", content: "fn main() {}" },
  });
  assert.match(vibePrompt, /Vibe Coding Mode/i);
  assert.match(vibePrompt, /rust-cli/);
  assert.match(vibePrompt, /```rust\nfn main/);

  const specPrompt = buildIdeSystemPrompt({
    mode: "spec",
    persona: "teach",
    workspaceName: "dotnet-api",
    fileList: ["Program.cs", "App.csproj"],
    activeFile: { path: "Program.cs", content: "Console.WriteLine();" },
    diagnostics: [{ file: "Program.cs", line: 1, severity: "Error", message: "Missing semicolon" }],
    gitSummary: "Branch main, 1 uncommitted file(s)",
  });
  assert.match(specPrompt, /Vibecode Spec-Driven Mode/i);
  assert.match(specPrompt, /\.vibecode\/specs\//);
  assert.match(specPrompt, /Teach/i);
  assert.match(specPrompt, /Missing semicolon/);
  assert.doesNotMatch(specPrompt, /first give the complete, working files/);

  const teach = { mode: "vibe", persona: "teach", workspaceName: "web", fileList: [] } as const;
  assert.match(buildIdeSystemPrompt(teach), /first give the complete, working files/);
  assert.doesNotMatch(buildIdeSystemPrompt({ ...teach, planOnly: true }), /first give the complete, working files/);

  const devPrompt = buildIdeSystemPrompt({
    mode: "vibe",
    persona: "dev",
    workspaceName: "dotnet-api",
    fileList: ["Program.cs"],
  });
  assert.match(devPrompt, /Dev/i);

  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "debug-git" && e.id === "eamodio.gitlens"));
  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "deploy-cloud" && e.id === "ritwickdey.LiveServer"));
  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "teach-lang" && e.id === "ms-python.python"));

  const cfBlueprint = generateVscodeDebugAndTasks([
    { path: "cloudflare.config.ts", content: "export default {};" },
  ]);
  assert.equal(cfBlueprint.detectedStack, "cloudflare-workers");

  const nodeBlueprint = generateVscodeDebugAndTasks([
    { path: "package.json", content: '{"name":"app"}' },
  ]);
  assert.equal(nodeBlueprint.detectedStack, "node-typescript");

  const pyBlueprint = generateVscodeDebugAndTasks([
    { path: "main.py", content: "print('hi')" },
  ]);
  assert.equal(pyBlueprint.detectedStack, "python");
  assert.equal(pyBlueprint.requiredExtensionId, "ms-python.python");

  const rsBlueprint = generateVscodeDebugAndTasks([
    { path: "Cargo.toml", content: '[package]\nname="app"' },
  ]);
  assert.equal(rsBlueprint.detectedStack, "rust");
  assert.equal(rsBlueprint.requiredExtensionId, "vadimcn.vscode-lldb");

  const csBlueprint = generateVscodeDebugAndTasks([
    { path: "MyWeb.csproj", content: "<Project />" },
  ]);
  assert.equal(csBlueprint.detectedStack, "dotnet");
  assert.equal(csBlueprint.requiredExtensionId, "muhammad-sammy.csharp");
  assert.equal(
    (csBlueprint.launchJson.configurations as Array<{ program?: string }>)[0]?.program,
    "${workspaceFolder}/bin/Debug/net10.0/MyWeb.dll",
  );

  const csCustomAssemblyBlueprint = generateVscodeDebugAndTasks([
    {
      path: "src/Api/MyApi.csproj",
      content:
        "<Project><PropertyGroup><TargetFramework>net9.0</TargetFramework><AssemblyName>T4VN.CustomApi</AssemblyName></PropertyGroup></Project>",
    },
  ]);
  assert.equal(
    (csCustomAssemblyBlueprint.launchJson.configurations as Array<{ program?: string }>)[0]?.program,
    "${workspaceFolder}/src/Api/bin/Debug/net9.0/T4VN.CustomApi.dll",
  );

  const slnOnlyBlueprint = generateVscodeDebugAndTasks([
    { path: "Demo.sln", content: "" },
  ]);
  assert.equal(
    (slnOnlyBlueprint.launchJson.configurations as Array<{ program?: string }>)[0]?.program,
    "${workspaceFolder}/bin/Debug/net10.0/app.dll",
  );
});

test("Secret scanner finds common keys", () => {
  for (const [label, secretSample] of [
    ["github_pat", "github_pat_11ABCDEF0123456789_xyz"],
    ["slack", "xoxb-123456789012-123456789012-abcdef"],
    ["aws", "AKIAIOSFODNN7EXAMPLE"],
    ["pem", "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj"],
  ]) {
    const findings = scanFilesForLeakedSecrets([{ path: "leak.txt", content: secretSample }]);
    assert.ok(findings.length > 0, `Expected secret scanner to catch ${label}`);
  }
});

test("Source files never use any", () => {
  const collectTsFiles = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collectTsFiles(full, out);
      else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
    }
    return out;
  };
  const srcRoots = [
    ...readdirSync("packages", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join("packages", d.name, "src")),
    ...readdirSync("apps", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join("apps", d.name, "src")),
  ];
  for (const srcRoot of srcRoots) {
    if (!existsSync(srcRoot)) continue;
    for (const filePath of collectTsFiles(srcRoot)) {
      const text = readFileSync(filePath, "utf8");
      assert.equal(
        /:\s*any\b|\bas\s+any\b/.test(text),
        false,
        `Found forbidden 'any' in ${filePath}`,
      );
    }
  }
});

test("Strix Security integration: 0-token local SAST, opt-in prompt and CLI command builder", () => {
  const cleanReport = runLocalStrixSastScan([{ path: "app.js", content: "export const add = (a, b) => a + b;" }]);
  assert.equal(cleanReport.score, 100);
  assert.equal(cleanReport.findings.length, 0);

  // Vulnerable sample files trigger exact CWE findings without calling any LLM
  const vulnReport = runLocalStrixSastScan([
    {
      path: "app.js",
      content: 'el.innerHTML = userInput;\neval(code);\ndb.prepare(`SELECT * FROM users WHERE id = ${id}`);',
    },
    {
      path: "index.html",
      content: '<a href="https://example.com" target="_blank">Out</a><a href="javascript:alert(1)">X</a>',
    },
  ]);
  assert.ok(vulnReport.score < 60);
  const cwes = new Set(vulnReport.findings.map((f) => f.cwe));
  assert.ok(cwes.has("CWE-79"), "Expected DOM/URI XSS CWE-79");
  assert.ok(cwes.has("CWE-95"), "Expected eval CWE-95");
  assert.ok(cwes.has("CWE-89"), "Expected SQLi CWE-89");
  assert.ok(cwes.has("CWE-1022"), "Expected tabnabbing CWE-1022");

  // Raw HTML in the usual frameworks, and the older rules in their files too
  for (const [path, content] of [
    ["a.jsx", "<p dangerouslySetInnerHTML={{ __html: bio }} />"], ["a.vue", '<p v-html="bio"></p>'],
    ["a.svelte", "{@html bio}"], ["b.vue", "el.innerHTML = bio;"], ["a.cjs", "eval(code)"],
  ]) {
    assert.equal(runLocalStrixSastScan([{ path, content }]).findings.length, 1, path);
  }
  assert.equal(runLocalStrixSastScan([{ path: "a.jsx", content: '<a target="_blank"' }]).findings.length, 0);

  const optedInAddon = buildStrixSecurityPromptAddon(vulnReport);
  assert.ok(optedInAddon.includes("STRIX WHITE-BOX SECURITY MODE"));
  assert.ok(optedInAddon.includes("CWE-89"));

  // Strix CLI command builder for the terminal
  assert.equal(
    buildStrixCliCommand({ diffOnly: true, maxBudget: 5 }),
    "strix -n -t ./ --scope-mode diff --diff-base origin/main --max-budget 5",
  );

  // Standalone security scan intent detection, 0-key Markdown report, and multi-file folder context
  assert.equal(isSecurityScanIntent("/strix"), true);
  assert.equal(isSecurityScanIntent("giúp tôi quét security cho folder này"), true);
  assert.equal(isSecurityScanIntent("quét secuirity với strix"), true);
  assert.equal(isSecurityScanIntent("đổi màu nút sang xanh dương"), false);

  const md = formatStrixSastMarkdownReport(vulnReport, 2, "my-dragged-folder");
  assert.match(md, /my-dragged-folder/);
  assert.match(md, /CWE-89/);

  // A key that the cut would split is hidden before.
  const cutKey = buildWorkspaceSecurityContext([{ path: "src/App.vue", content: `${"x".repeat(3_950)} ${"postgres"}://app:${"S3cret".repeat(6)}@db.example.com` }]);
  assert.doesNotMatch(cutKey, /S3cret/);
  const ctxSnap = buildWorkspaceSecurityContext(
    [
      { path: "readme.md", content: "docs" },
      { path: "src/ui/footer.ts", content: "export const footer = 'ok';" },
      { path: "src/auth.ts", content: "export const verify = () => true;" },
      { path: "src/App.jsx", content: "app" },
      { path: "src/Page.vue", content: "page" },
      { path: "src/Card.svelte", content: "card" },
      { path: "src/index.astro", content: "astro" },
    ],
    vulnReport,
  );
  for (const file of ["src/App.jsx", "src/Page.vue", "src/Card.svelte", "src/index.astro"]) {
    assert.ok(ctxSnap.includes(file), file);
  }
  assert.equal(ctxSnap.includes("readme.md"), false);
  assert.ok(ctxSnap.indexOf("src/auth.ts") < ctxSnap.indexOf("src/ui/footer.ts"));
});
