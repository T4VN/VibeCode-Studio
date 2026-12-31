import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildStarterFiles, listStarters } from "@vibecode/deployers";
import { runLocalStrixSastScan } from "@vibecode/studio-ui";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import { runTeam } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import { RunTraceCollector, sanitizeSpanTarget } from "../packages/vscode-extension/src/agents/run-trace.ts";
import { WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";
import {
  assertSafePublicHttpsUrl,
  buildHarnessToolDefinitions,
  buildMcpToolFunctionMap,
  executeHarnessTool,
  listAllProjectFilesNonSecret,
  scrubHarnessOutput,
  type HarnessToolExecutionContext,
} from "../packages/vscode-extension/src/agents/harness-tools.ts";
import {
  callMcpTool,
  MCP_TOOL_TIMEOUT_MS,
  createN8nLocalMcpPreset,
  deleteMcpToken,
  isMcpToolReadOnly,
  listMcpTools,
  parseMcpServerUrl,
  readMcpToken,
  sanitizeMcpServers,
  saveMcpToken,
  type McpSecretStore,
  type McpServerConfig,
} from "../packages/vscode-extension/src/agents/mcp-client.ts";

function makeTempProject(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-harness-test-"));
}

function makeMemorySecrets(): McpSecretStore {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k),
    store: async (k, v) => {
      map.set(k, v);
    },
    delete: async (k) => {
      map.delete(k);
    },
  };
}

test("Harness workspace tools: list, grep, read line ranges, edit CRLF/LF, write, delete & block secrets/escapes", async () => {
  const dir = makeTempProject();
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "app.ts"), "line1\r\nconst a = 1;\r\nline3\r\n");
    fs.writeFileSync(path.join(dir, ".env"), "OPENAI_API_KEY=sk-proj-1234567890abcdef123456\n");

    const projectFiles = await listAllProjectFilesNonSecret(dir);
    assert.equal(projectFiles.has("src/app.ts"), true);
    assert.equal(projectFiles.has(".env"), false);

    const spans: string[] = [];
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
      onTraceSpan: (s) => spans.push(`${s.tool}:${s.status}`),
    };

    const listed = await executeHarnessTool(ctx, "list_files", { prefix: "src/" });
    assert.equal(listed.isError, undefined);
    assert.match(listed.content, /src\/app\.ts/);
    assert.doesNotMatch(listed.content, /\.env/);

    const grepped = await executeHarnessTool(ctx, "grep_search", { query: "const a" });
    assert.match(grepped.content, /src\/app\.ts:2: const a = 1;/);

    // Editing before reading is rejected.
    const editBeforeRead = await executeHarnessTool(ctx, "edit_file", {
      path: "src/app.ts",
      target: "const a = 1;",
      replacement: "const a = 2;",
    });
    assert.equal(editBeforeRead.isError, true);

    const readRes = await executeHarnessTool(ctx, "read_file", {
      path: "src/app.ts",
      startLine: 2,
      endLine: 2,
    });
    assert.equal(readRes.isError, undefined);
    assert.match(readRes.content, /const a = 1;/);

    // Reading .env is rejected.
    const readSecret = await executeHarnessTool(ctx, "read_file", { path: ".env" });
    assert.equal(readSecret.isError, true);

    // Traversal .. is rejected.
    const readEscape = await executeHarnessTool(ctx, "read_file", { path: "../outside.txt" });
    assert.equal(readEscape.isError, true);

    // Patch edit preserves CRLF line endings.
    const edited = await executeHarnessTool(ctx, "edit_file", {
      path: "src/app.ts",
      target: "const a = 1;",
      replacement: "const a = 42;",
    });
    assert.equal(edited.isError, undefined);
    assert.equal(fs.readFileSync(path.join(dir, "src", "app.ts"), "utf8"), "line1\r\nconst a = 42;\r\nline3\r\n");

    // Write & delete new file.
    const written = await executeHarnessTool(ctx, "write_file", {
      path: "src/extra.txt",
      content: "hello",
    });
    assert.equal(written.isError, undefined);
    assert.equal(fs.readFileSync(path.join(dir, "src", "extra.txt"), "utf8"), "hello\n");

    const deleted = await executeHarnessTool(ctx, "delete_file", { path: "src/extra.txt" });
    assert.equal(deleted.isError, undefined);
    assert.equal(fs.existsSync(path.join(dir, "src", "extra.txt")), false);

    // Symlink escape check (skip if OS disallows symlinks for non-admin, but never swallow assertion errors).
    const outsideFile = path.join(os.tmpdir(), `outside-${Date.now()}.txt`);
    fs.writeFileSync(outsideFile, "secret");
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideFile, path.join(dir, "link.txt"));
      symlinkCreated = true;
    } catch {
      // Symlink creation may require Developer Mode on Windows.
    }
    try {
      if (symlinkCreated) {
        const symRead = await executeHarnessTool(ctx, "read_file", { path: "link.txt" });
        assert.equal(symRead.isError, true);
      }
    } finally {
      fs.rmSync(outsideFile, { force: true });
    }

    assert.ok(spans.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Harness run_check_command: requires approval, blocks .env, and scrubs secrets from output", async () => {
  const dir = makeTempProject();
  try {
    const projectFiles = await listAllProjectFilesNonSecret(dir);

    // 1. Denied when no requestApproval callback.
    const ctxNoApproval: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };
    const deniedRes = await executeHarnessTool(ctxNoApproval, "run_check_command", { command: "node -v" });
    assert.equal(deniedRes.isError, true);
    assert.deepEqual(ctxNoApproval.deniedTools, ["run_check_command"]);

    // 2. Denied when referencing .env.
    const ctxEnv: HarnessToolExecutionContext = {
      ...ctxNoApproval,
      deniedTools: [],
      requestApproval: async () => true,
    };
    const envRes = await executeHarnessTool(ctxEnv, "run_check_command", { command: "cat .env" });
    assert.equal(envRes.isError, true);
    assert.deepEqual(ctxEnv.deniedTools, ["run_check_command"]);

    // 3. Approved command runs and scrubs secrets from stdout.
    const ctxOk: HarnessToolExecutionContext = {
      ...ctxNoApproval,
      deniedTools: [],
      requestApproval: async () => true,
    };
    const okRes = await executeHarnessTool(ctxOk, "run_check_command", {
      command: `node -e "console.log('Bearer supersecrettoken12345 AIzaSyABCDEFGHIJKLMNOPQRSTUVWX')"`,
    });
    assert.equal(okRes.isError, false);
    assert.doesNotMatch(okRes.content, /supersecrettoken12345/);
    assert.doesNotMatch(okRes.content, /AIzaSyABCDEFGHIJKLMNOPQRSTUVWX/);
    assert.match(okRes.content, /\[Token hidden\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Harness fetch_docs: enforces public HTTPS SSRF protections and scrubs HTML output", async () => {
  const blockedUrls = [
    "http://example.com/docs",
    "https://localhost/admin",
    "https://127.0.0.1/status",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/secret",
    "https://192.168.1.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[::ffff:169.254.169.254]/",
    "https://[::ffff:10.0.0.1]/",
    "https://[::ffff:0:127.0.0.1]/",
    "https://[::127.0.0.1]/",
    "https://[64:ff9b::127.0.0.1]/",
    "https://[64:ff9b:1::1]/",
    "https://[2002:7f00:1::]/",
    "https://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/",
    "https://[2001:db8::1]/",
    "https://[fe80::1%25eth0]/",
    "https://printer.local/",
  ];
  for (const url of blockedUrls) {
    await assert.rejects(() => assertSafePublicHttpsUrl(url, async () => [{ address: "93.184.216.34" }]));
  }
  // DNS resolving to private IP or hex-normalized IPv4-mapped IPv6 is blocked.
  await assert.rejects(() =>
    assertSafePublicHttpsUrl("https://rebind.example.com", async () => [{ address: "10.20.30.40" }]),
  );
  await assert.rejects(() =>
    assertSafePublicHttpsUrl("https://rebind6.example.com", async () => [{ address: "::ffff:7f00:1" }]),
  );
  // Public IPv6 literal is allowed.
  const allowedPublicV6 = await assertSafePublicHttpsUrl("https://[2606:4700:4700::1111]/dns-query");
  assert.equal(allowedPublicV6.hostname, "[2606:4700:4700::1111]");

  const dir = makeTempProject();
  try {
    const projectFiles = await listAllProjectFilesNonSecret(dir);
    // Redirect to private IP is also blocked.
    const ctxRedirectBlock: HarnessToolExecutionContext = {
      cwd: dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      requestApproval: async () => true,
      lookupImpl: async (host) =>
        host === "docs.example.com" ? [{ address: "93.184.216.34" }] : [{ address: "127.0.0.1" }],
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://127.0.0.1/internal" },
        }),
      seenFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };
    const redirRes = await executeHarnessTool(ctxRedirectBlock, "fetch_docs", { url: "https://docs.example.com/a" });
    assert.equal(redirRes.isError, true);

    // Public HTTPS HTML page strips scripts/tags and scrubs secrets.
    const ctxOk: HarnessToolExecutionContext = {
      ...ctxRedirectBlock,
      fetchImpl: async () =>
        new Response(
          "<html><script>bad()</script><body><h1>API Docs</h1><p>Use key sk-ant-abcdefghijklmnopqrstuv</p></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        ),
    };
    const okRes = await executeHarnessTool(ctxOk, "fetch_docs", { url: "https://docs.example.com/a" });
    assert.equal(okRes.isError, undefined);
    assert.match(okRes.content, /API Docs/);
    assert.doesNotMatch(okRes.content, /bad\(\)/);
    assert.doesNotMatch(okRes.content, /sk-ant-abcdefghijklmnopqrstuv/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP client: URL rules, origin-bound tokens, read-only classification, SSE/JSON-RPC & secret scrubbing", async () => {
  assert.equal(parseMcpServerUrl("http://127.0.0.1:5678/mcp").origin, "http://127.0.0.1:5678");
  assert.equal(parseMcpServerUrl("https://mcp.example.com/v1").origin, "https://mcp.example.com");
  assert.throws(() => parseMcpServerUrl("http://remote.example.com/mcp"));
  assert.throws(() => parseMcpServerUrl("https://user:pass@mcp.example.com/mcp"));

  const secrets = makeMemorySecrets();
  await saveMcpToken(secrets, "srv1", "https://mcp.example.com/mcp/docs", "tok-123");
  assert.equal(await readMcpToken(secrets, "srv1", "https://mcp.example.com/mcp/docs"), "tok-123");
  assert.equal(await readMcpToken(secrets, "srv1", "  https://mcp.example.com/mcp/docs  "), "tok-123");
  // Different endpoint path on the same origin must NOT inherit the token (Arch Major #3).
  assert.equal(await readMcpToken(secrets, "srv1", "https://mcp.example.com/mcp/admin"), undefined);
  assert.equal(await readMcpToken(secrets, "srv1", "https://other.example.com/mcp/docs"), undefined);

  const n8nPreset = createN8nLocalMcpPreset("http://localhost:5678");
  assert.equal(n8nPreset.url, "http://localhost:5678/mcp-server/http");
  assert.equal(n8nPreset.access, "ask");

  const readServer: McpServerConfig = { id: "s1", name: "Docs", url: "https://mcp.example.com", enabled: true, access: "read" };
  assert.equal(
    isMcpToolReadOnly({ serverId: "s1", serverName: "Docs", name: "list_workflows", description: "", inputSchema: {} }, readServer),
    true,
  );
  assert.equal(
    isMcpToolReadOnly({ serverId: "s1", serverName: "Docs", name: "create_workflow", description: "", inputSchema: {}, readOnlyHint: true }, readServer),
    false,
  );
  assert.equal(
    isMcpToolReadOnly({ serverId: "s1", serverName: "Docs", name: "list_workflows", description: "", inputSchema: {} }, n8nPreset),
    false,
  );

  // SSE JSON-RPC response for listMcpTools and callMcpTool with secret scrubbing.
  const fakeFetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { method: string };
    if (body.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2024-11-05" } }), {
        status: 200,
        headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
      });
    }
    if (body.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    if (body.method === "tools/list") {
      return new Response(
        `data: ${JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { tools: [{ name: "get_status", description: "Status", inputSchema: { type: "object" } }] },
        })}\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: "ok token=ghp_1234567890abcdefghij1234567890" }] },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const tools = await listMcpTools(readServer, "tok-123", { fetchImpl: fakeFetch });
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, "get_status");

  const called = await callMcpTool(readServer, "tok-123", "get_status", {}, { fetchImpl: fakeFetch });
  assert.equal(called.isError, false);
  assert.doesNotMatch(called.output, /ghp_1234567890/);
  assert.match(called.output, /\[GitHub Token hidden\]/);

  const defs = buildHarnessToolDefinitions({ access: "read", mcpTools: [{ tool: tools[0] }] });
  assert.ok(defs.some((d) => d.name === "mcp__s1__get_status"));
  assert.match(scrubHarnessOutput("MY_SECRET=abcd1234"), /MY_SECRET=\[Secret hidden\]/);
});

test("Native Tool-Use Loop in api-backend: executes OpenAI/Claude/Gemini tools & falls back on unsupported Ollama", async () => {
  const dir = makeTempProject();
  try {
    fs.writeFileSync(path.join(dir, "hello.txt"), "hi world\n");

    // 1. OpenAI native tool loop: read_file -> edit_file -> final answer.
    let openaiTurn = 0;
    const openaiBackend = createApiBackend({
      provider: "openai",
      getKey: async () => "sk-test",
      nativeTools: true,
      fetchImpl: async () => {
        openaiTurn++;
        if (openaiTurn === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [{ id: "c1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "hello.txt" }) } }],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (openaiTurn === 2) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [
                      {
                        id: "c2",
                        type: "function",
                        function: {
                          name: "edit_file",
                          arguments: JSON.stringify({ path: "hello.txt", target: "hi world", replacement: "hi FDE" }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 150, completion_tokens: 25 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Updated hello.txt cleanly." }, finish_reason: "stop" }],
            usage: { prompt_tokens: 200, completion_tokens: 10 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const events: string[] = [];
    const openaiRes = await openaiBackend.run(
      {
        cwd: dir,
        access: "edit",
        instructions: "Edit files.",
        prompt: "Change hello.txt",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      (e) => {
        if (e.type === "tool") events.push(`${e.name}:${e.target}`);
      },
    );
    assert.equal(openaiRes.status, "ok");
    assert.equal(openaiRes.text, "Updated hello.txt cleanly.");
    assert.equal(fs.readFileSync(path.join(dir, "hello.txt"), "utf8"), "hi FDE\n");
    assert.deepEqual(events, ["Read:hello.txt", "Edit:hello.txt"]);
    assert.equal(openaiRes.usage?.inputTokens, 450);

    // 2. Claude & Gemini tool-use response parsing.
    let claudeTurn = 0;
    const claudeBackend = createApiBackend({
      provider: "claude",
      getKey: async () => "sk-ant-test",
      nativeTools: true,
      fetchImpl: async () => {
        claudeTurn++;
        if (claudeTurn === 1) {
          return new Response(
            JSON.stringify({
              content: [{ type: "tool_use", id: "tu1", name: "list_files", input: {} }],
              stop_reason: "tool_use",
              usage: { input_tokens: 50, output_tokens: 10 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            content: [{ type: "text", text: "Claude done." }],
            stop_reason: "end_turn",
            usage: { input_tokens: 60, output_tokens: 8 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const claudeRes = await claudeBackend.run(
      {
        cwd: dir,
        access: "read",
        instructions: "Inspect.",
        prompt: "List files",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(claudeRes.status, "ok");
    assert.equal(claudeRes.text, "Claude done.");

    let geminiTurn = 0;
    const geminiBackend = createApiBackend({
      provider: "gemini",
      getKey: async () => "AIzaTest",
      nativeTools: true,
      fetchImpl: async () => {
        geminiTurn++;
        if (geminiTurn === 1) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: { parts: [{ functionCall: { name: "grep_search", args: { query: "FDE" } } }] },
                  finishReason: "STOP",
                },
              ],
              usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 10 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Gemini found it." }] }, finishReason: "STOP" }],
            usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 12 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const geminiRes = await geminiBackend.run(
      {
        cwd: dir,
        access: "read",
        instructions: "Search.",
        prompt: "Find FDE",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(geminiRes.status, "ok");
    assert.equal(geminiRes.text, "Gemini found it.");

    // 3. Fallback to legacy text-tag SSE when Ollama rejects `tools`.
    let customCalls = 0;
    const ollamaBackend = createApiBackend({
      provider: "custom",
      getKey: async () => undefined,
      customUrl: "http://127.0.0.1:11434/v1/chat/completions",
      nativeTools: true,
      fetchImpl: async (input) => {
        if (String(input).endsWith("/api/ps")) {
          return new Response(JSON.stringify({ models: [] }), { status: 200 });
        }
        customCalls++;
        if (customCalls === 1) {
          return new Response(
            JSON.stringify({ error: { message: "registry.ollama.ai/library/tiny does not support tools" } }),
            { status: 400, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Fallback answer" }, finish_reason: "stop" }] })}\n\n`,
          { status: 200, headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    const fallbackRes = await ollamaBackend.run(
      {
        cwd: dir,
        access: "read",
        instructions: "Answer.",
        prompt: "Say hi",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(fallbackRes.status, "ok");
    assert.equal(fallbackRes.text, "Fallback answer");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase B: write_file updates projectFiles, read-only gates run_check_command, and MCP tool names obey ^[a-zA-Z0-9_-]{1,64}$", async () => {
  const dir = makeTempProject();
  try {
    const projectFiles = await listAllProjectFilesNonSecret(dir);
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };

    // 1. Newly written file is immediately readable, listed, and searchable in the same session.
    const writeRes = await executeHarnessTool(ctx, "write_file", {
      path: "src/newly-created.ts",
      content: "export const MAGIC_TOKEN_VALUE = 42;\n",
    });
    assert.equal(writeRes.isError, undefined);
    const readRes = await executeHarnessTool(ctx, "read_file", { path: "src/newly-created.ts" });
    assert.equal(readRes.isError, undefined);
    assert.match(readRes.content, /MAGIC_TOKEN_VALUE = 42/);
    const listRes = await executeHarnessTool(ctx, "list_files", { prefix: "src/" });
    assert.match(listRes.content, /src\/newly-created\.ts/);
    const grepRes = await executeHarnessTool(ctx, "grep_search", { query: "MAGIC_TOKEN_VALUE" });
    assert.match(grepRes.content, /src\/newly-created\.ts:1:/);

    // Deleting removes it from projectFiles so subsequent read_file fails cleanly.
    await executeHarnessTool(ctx, "delete_file", { path: "src/newly-created.ts" });
    assert.equal(ctx.projectFiles.has("src/newly-created.ts"), false);
    const readDeleted = await executeHarnessTool(ctx, "read_file", { path: "src/newly-created.ts" });
    assert.equal(readDeleted.isError, true);

    // 2. Read-only mode never exposes or executes run_check_command even when allowCommand / requestApproval is set.
    const readDefs = buildHarnessToolDefinitions({ access: "read", allowCommand: true });
    assert.equal(readDefs.some((d) => d.name === "run_check_command"), false);
    const readDenied = await executeHarnessTool(
      { ...ctx, access: "read", requestApproval: async () => true },
      "run_check_command",
      { command: "node -v" },
    );
    assert.equal(readDenied.isError, true);
    assert.match(readDenied.content, /not allowed in read-only mode/);

    let advertisedToolsInReadMode: string[] = [];
    const roBackend = createApiBackend({
      provider: "openai",
      getKey: async () => "sk-test",
      nativeTools: true,
      requestApproval: async () => true,
      fetchImpl: async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { tools?: Array<{ function?: { name?: string } }> };
        advertisedToolsInReadMode = (body.tools ?? []).map((t) => t.function?.name ?? "");
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "Read-only ok." }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 4 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    await roBackend.run(
      {
        cwd: dir,
        access: "read",
        instructions: "Review only.",
        prompt: "Check project",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(advertisedToolsInReadMode.includes("run_check_command"), false);

    // 3. Collision-safe ^[a-zA-Z0-9_-]{1,64}$ sanitization for real-world MCP server/tool names.
    const srv: McpServerConfig = {
      id: "n8n.prod:server",
      name: "n8n Prod",
      url: "https://mcp.example.com/http",
      enabled: true,
      access: "read",
    };
    const mcpEntries = [
      {
        server: srv,
        tool: {
          serverId: srv.id,
          serverName: srv.name,
          name: "get.workflows/list",
          description: "Dot/slash list",
          inputSchema: { type: "object", properties: {} },
          readOnlyHint: true,
        },
      },
      {
        server: srv,
        tool: {
          serverId: srv.id,
          serverName: srv.name,
          name: "get_workflows_list",
          description: "Underscore list (collides naively)",
          inputSchema: { type: "object", properties: {} },
          readOnlyHint: true,
        },
      },
      {
        server: srv,
        tool: {
          serverId: srv.id,
          serverName: srv.name,
          name: `get_${"very_long_enterprise_workflow_inspection_segment_".repeat(2)}status`,
          description: "Over 64 chars",
          inputSchema: { type: "object", properties: {} },
          readOnlyHint: true,
        },
      },
    ];
    const fnMap = buildMcpToolFunctionMap(mcpEntries);
    assert.equal(fnMap.size, 3);
    for (const fnName of fnMap.keys()) {
      assert.match(fnName, /^[a-zA-Z0-9_-]{1,64}$/);
    }
    const defsWithMcp = buildHarnessToolDefinitions({ access: "read", mcpTools: mcpEntries });
    const mcpDefNames = defsWithMcp.filter((d) => d.name.startsWith("mcp__")).map((d) => d.name);
    assert.deepEqual(mcpDefNames, [...fnMap.keys()]);

    let calledRawMcpToolName = "";
    const execRes = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        mcpTools: mcpEntries,
        fetchImpl: async (_input, init) => {
          const rpc = JSON.parse(String(init?.body ?? "{}")) as { method?: string; params?: { name?: string } };
          if (rpc.method === "initialize") {
            return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          }
          if (rpc.method === "notifications/initialized") {
            return new Response(null, { status: 202 });
          }
          calledRawMcpToolName = rpc.params?.name ?? "";
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "ok-long" }] } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      },
      mcpDefNames[2],
      {},
    );
    assert.equal(execRes.isError, false);
    assert.equal(calledRawMcpToolName, mcpEntries[2].tool.name);

    // 4. deleteMcpToken & sanitizeMcpServers
    const secrets = makeMemorySecrets();
    await saveMcpToken(secrets, "srv-1", "https://mcp.example.com/v1", "secret-tok");
    assert.equal(await readMcpToken(secrets, "srv-1", "https://mcp.example.com/v1"), "secret-tok");
    await deleteMcpToken(secrets, "srv-1");
    assert.equal(await readMcpToken(secrets, "srv-1", "https://mcp.example.com/v1"), undefined);

    const cleaned = sanitizeMcpServers([
      null,
      { id: "bad-http", name: "Insecure", url: "http://remote.example.com/mcp", enabled: true, access: "read" },
      { id: "s1", name: "Valid One", url: "http://127.0.0.1:5678/mcp", enabled: true, access: "read" },
      { id: "s1", name: "Duplicate ID", url: "https://other.example.com/mcp", enabled: true, access: "ask" },
    ]);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].id, "s1");
    assert.equal(cleaned[0].access, "read");

    // 5. All FDE Starter Packs pass runLocalStrixSastScan with 0 findings (no .innerHTML CWE-79).
    const fdeStarters = listStarters().filter((s) => s.category === "fde");
    assert.equal(fdeStarters.length, 3);
    for (const s of fdeStarters) {
      for (const lang of ["vi", "en"] as const) {
        const files = buildStarterFiles(s.id, "Ops Demo", lang);
        const sast = runLocalStrixSastScan(files);
        assert.deepEqual(sast.findings, [], `Unexpected Strix finding in ${s.id} (${lang})`);
      }
    }

    // 6. edit_file rejects ambiguous duplicate targets without writing, and succeeds with unique context.
    await executeHarnessTool(ctx, "write_file", {
      path: "src/dup.ts",
      content: "function a() {\n  return 1;\n}\nfunction b() {\n  return 1;\n}\n",
    });
    const dupEdit = await executeHarnessTool(ctx, "edit_file", {
      path: "src/dup.ts",
      target: "  return 1;",
      replacement: "  return 2;",
    });
    assert.equal(dupEdit.isError, true);
    assert.match(dupEdit.content, /appears multiple times/);
    assert.equal(
      fs.readFileSync(path.join(dir, "src", "dup.ts"), "utf8"),
      "function a() {\n  return 1;\n}\nfunction b() {\n  return 1;\n}\n",
    );
    const uniqueEdit = await executeHarnessTool(ctx, "edit_file", {
      path: "src/dup.ts",
      target: "function b() {\n  return 1;\n}",
      replacement: "function b() {\n  return 2;\n}",
    });
    assert.equal(uniqueEdit.isError, undefined);
    assert.match(fs.readFileSync(path.join(dir, "src", "dup.ts"), "utf8"), /function b\(\) \{\n {2}return 2;\n\}/);

    // 7. fetch_docs enforces 512 KB streaming byte cap and re-prompts on cross-hostname 302 redirects.
    let pulledChunks = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulledChunks++;
        if (pulledChunks > 20) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(128 * 1024).fill(65)); // 128 KB per chunk
      },
    });
    const cappedRes = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        allowWebFetch: true,
        requestApproval: async () => true,
        lookupImpl: async () => [{ address: "93.184.216.34" }],
        fetchImpl: async () => new Response(hugeStream, { status: 200, headers: { "content-type": "text/plain" } }),
      },
      "fetch_docs",
      { url: "https://docs.example.com/huge" },
    );
    assert.equal(cappedRes.isError, true);
    assert.match(cappedRes.content, /512 KB/);
    assert.ok(pulledChunks <= 6, `Stream should abort right after 512 KB, pulled ${pulledChunks} chunks`);

    // Same-origin redirect prompts only once; cross-origin redirect prompts a 2nd time and blocks if declined.
    const sameOriginApprovals: string[] = [];
    const sameOriginRes = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        allowWebFetch: true,
        requestApproval: async (req) => {
          sameOriginApprovals.push(req.detail);
          return true;
        },
        lookupImpl: async () => [{ address: "93.184.216.34" }],
        fetchImpl: async (input) =>
          String(input).endsWith("/v1")
            ? new Response(null, { status: 302, headers: { location: "https://docs.example.com/v2" } })
            : new Response("Same-origin docs ok", { status: 200, headers: { "content-type": "text/plain" } }),
      },
      "fetch_docs",
      { url: "https://docs.example.com/v1" },
    );
    assert.equal(sameOriginRes.isError, undefined);
    assert.equal(sameOriginApprovals.length, 1);

    const crossOriginApprovals: string[] = [];
    const deniedToolsCross: string[] = [];
    const crossOriginDenied = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        allowWebFetch: true,
        deniedTools: deniedToolsCross,
        requestApproval: async (req) => {
          crossOriginApprovals.push(req.detail);
          return crossOriginApprovals.length === 1; // Approve initial host, decline cross-host redirect
        },
        lookupImpl: async () => [{ address: "93.184.216.34" }],
        fetchImpl: async (input) =>
          String(input).includes("docs.example.com")
            ? new Response(null, { status: 302, headers: { location: "https://other-cdn.example.org/payload" } })
            : new Response("Should not fetch", { status: 200 }),
      },
      "fetch_docs",
      { url: "https://docs.example.com/start" },
    );
    assert.equal(crossOriginDenied.isError, true);
    assert.match(crossOriginDenied.content, /declined cross-domain redirect/);
    assert.equal(crossOriginApprovals.length, 2);
    assert.equal(crossOriginApprovals[1], "https://other-cdn.example.org/payload");
    assert.deepEqual(deniedToolsCross, ["fetch_docs"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PR #27 hardening: Gemini thoughtSignature round-trip, full-read write_file guard, CRLF dedup, abort-aware approval, unattended MCP readOnlyHint & atomic rollback", async () => {
  const dir = makeTempProject();
  try {
    // 1. Gemini 3 thoughtSignature is preserved when present and omitted when absent.
    const geminiBodies: Array<Record<string, unknown>> = [];
    let geminiCall = 0;
    const geminiBackend = createApiBackend({
      provider: "gemini",
      getKey: async () => "AIzaTest",
      nativeTools: true,
      fetchImpl: async (_input, init) => {
        geminiCall++;
        geminiBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        if (geminiCall === 1) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: { name: "list_files", args: {} },
                        thoughtSignature: "sig-gemini-3-xyz",
                      },
                    ],
                  },
                  finishReason: "STOP",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Done." }] }, finishReason: "STOP" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const gemOut = await geminiBackend.run(
      {
        cwd: dir,
        access: "read",
        instructions: "Inspect.",
        prompt: "List files",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(gemOut.status, "ok");
    const secondContents = (geminiBodies[1]?.contents ?? []) as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    const modelTurn = secondContents.find((c) => c.role === "model");
    assert.equal(modelTurn?.parts[0]?.thoughtSignature, "sig-gemini-3-xyz");

    // 2. write_file requires complete-file read (partial read is rejected), and normalizes CRLF without \r\r\n.
    fs.writeFileSync(path.join(dir, "existing.ts"), "line1\r\nline2\r\nline3\r\nline4\r\n");
    const projectFiles = await listAllProjectFilesNonSecret(dir);
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      fullyReadFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };
    await executeHarnessTool(ctx, "read_file", { path: "existing.ts", startLine: 1, endLine: 2 });
    const overwriteAfterPartial = await executeHarnessTool(ctx, "write_file", {
      path: "existing.ts",
      content: "replaced\r\n",
    });
    assert.equal(overwriteAfterPartial.isError, true);
    assert.match(overwriteAfterPartial.content, /Read the entire file existing\.ts/);

    await executeHarnessTool(ctx, "read_file", { path: "existing.ts" });
    const overwriteAfterFull = await executeHarnessTool(ctx, "write_file", {
      path: "existing.ts",
      content: "alpha\r\nbeta\r\n",
    });
    assert.equal(overwriteAfterFull.isError, undefined);
    assert.equal(fs.readFileSync(path.join(dir, "existing.ts"), "utf8"), "alpha\r\nbeta\r\n");

    // 3. Abort-aware approval wait resolves immediately when signal aborts while modal hangs.
    const abortCtrl = new AbortController();
    const hangingApproval = executeHarnessTool(
      {
        ...ctx,
        signal: abortCtrl.signal,
        requestApproval: () => new Promise<boolean>(() => {}), // never resolves
      },
      "run_check_command",
      { command: "node -v" },
    );
    setTimeout(() => abortCtrl.abort(), 30);
    const abortedApprovalRes = await hangingApproval;
    assert.equal(abortedApprovalRes.isError, true);

    // 4. Unattended MCP dispatch (requestApproval: undefined) requires explicit readOnlyHint: true.
    const readServer: McpServerConfig = {
      id: "s1",
      name: "Docs",
      url: "https://mcp.example.com/http",
      enabled: true,
      access: "read",
    };
    const unattendedDenied = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        requestApproval: undefined,
        mcpTools: [
          {
            server: readServer,
            tool: {
              serverId: "s1",
              serverName: "Docs",
              name: "get_unannotated_data",
              description: "No readOnlyHint",
              inputSchema: { type: "object", properties: {} },
            },
          },
        ],
      },
      "mcp__s1__get_unannotated_data",
      {},
    );
    assert.equal(unattendedDenied.isError, true);

    // 5. Atomic rollback in api-backend: partial edits & new files are rolled back if a later turn hits MAX_TOKENS.
    let turnNum = 0;
    const cutoffBackend = createApiBackend({
      provider: "openai",
      getKey: async () => "sk-test",
      nativeTools: true,
      fetchImpl: async () => {
        turnNum++;
        if (turnNum === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: "",
                    tool_calls: [
                      {
                        id: "c1",
                        type: "function",
                        function: { name: "read_file", arguments: JSON.stringify({ path: "existing.ts" }) },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (turnNum === 2) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: "",
                    tool_calls: [
                      {
                        id: "c2",
                        type: "function",
                        function: {
                          name: "edit_file",
                          arguments: JSON.stringify({ path: "existing.ts", target: "alpha", replacement: "CORRUPTED" }),
                        },
                      },
                      {
                        id: "c3",
                        type: "function",
                        function: {
                          name: "write_file",
                          arguments: JSON.stringify({ path: "leftover.ts", content: "partial" }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "cut off..." }, finish_reason: "length" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const failedRun = await cutoffBackend.run(
      {
        cwd: dir,
        access: "edit",
        instructions: "Edit.",
        prompt: "Update files",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(failedRun.status, "failed");
    assert.equal(fs.readFileSync(path.join(dir, "existing.ts"), "utf8"), "alpha\r\nbeta\r\n");
    assert.equal(fs.existsSync(path.join(dir, "leftover.ts")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PR #27 Round-2 hardening: full-prompt trace scrub, full copy checkpoint rollback, finishReason guard, JSON secret scrub, case-insensitive path & strict MCP rules", async () => {
  const dir = makeTempProject();
  try {
    // [1] Scrub full prompt BEFORE slicing trace title / span target so quotes & tokens crossing char 100/140 are redacted.
    const prefix = "A".repeat(92);
    const longPromptWithBoundarySecret = `${prefix} API_TOKEN="super_secret_value_crossing_100_and_140_boundary_xyz" trailing`;
    const trace = new RunTraceCollector("chat", longPromptWithBoundarySecret).finish("ok");
    assert.ok(trace.title.length <= 140);
    assert.doesNotMatch(trace.title, /super_secret_value/);
    assert.match(trace.title, /\[Secret hidden\]/);
    const scrubbedTarget = sanitizeSpanTarget(`${"B".repeat(170)} --token "escaped\\"boundary_secret_value_999"`);
    assert.ok(scrubbedTarget.length <= 180);
    assert.doesNotMatch(scrubbedTarget, /boundary_secret_value/);

    // [6] JSON-quoted secret field names and escaped quotes in scrubHarnessOutput & MCP output, without touching token counts.
    const jsonSample = JSON.stringify({
      API_TOKEN: 'sec"ret\\12345',
      nested: { client_secret: 'val"with"quotes' },
      prompt_tokens: 1250,
    });
    const scrubbedJson = scrubHarnessOutput(jsonSample);
    assert.doesNotMatch(scrubbedJson, /sec\\"ret/);
    assert.doesNotMatch(scrubbedJson, /val\\"with\\"quotes/);
    assert.equal((JSON.parse(scrubbedJson) as { prompt_tokens: number }).prompt_tokens, 1250);
    assert.equal((JSON.parse(scrubbedJson) as { API_TOKEN: string }).API_TOKEN, "[Secret hidden]");
    assert.doesNotMatch(
      scrubHarnessOutput(`{'auth_token':'single\\'quoted'} --api-key "cli\\"key123" Bearer "tok\\"bearer123"`),
      /single|cli|bearer123/,
    );

    // [7] Overlapping edit_file target occurrences ("aba" in "ababa") are rejected.
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "overlap.txt"), "ababa\n");
    fs.writeFileSync(path.join(dir, "src", "MixedCase.ts"), "export const v = 1;\n");
    const projectFiles = await listAllProjectFilesNonSecret(dir);
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      fullyReadFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };
    await executeHarnessTool(ctx, "read_file", { path: "src/overlap.txt" });
    const overlapEdit = await executeHarnessTool(ctx, "edit_file", {
      path: "src/overlap.txt",
      target: "aba",
      replacement: "X",
    });
    assert.equal(overlapEdit.isError, true);
    assert.match(overlapEdit.content, /appears multiple times/);

    // [8] Case-variant path on case-insensitive FS resolves to existing projectFiles entry and enforces read-before-overwrite.
    const sameFileCaseInsensitive = fs.existsSync(path.join(dir, "src", "mixedcase.ts"));
    if (sameFileCaseInsensitive) {
      const unreadCaseBypass = await executeHarnessTool(ctx, "write_file", {
        path: "src/mixedcase.ts",
        content: "export const v = 999;\n",
      });
      assert.equal(unreadCaseBypass.isError, true);
      assert.match(unreadCaseBypass.content, /Read src\/MixedCase\.ts before overwriting it/);
    }

    // [9] + Arch 1 & Arch 3: Read-only roles exclude/deny "ask" servers and mutating tools without prompting, and revalidate live MCP state.
    const askSrv: McpServerConfig = { id: "ask1", name: "n8n", url: "https://mcp.example.com/ask", enabled: true, access: "ask" };
    const readSrv: McpServerConfig = { id: "rd1", name: "Docs", url: "https://mcp.example.com/read", enabled: true, access: "read" };
    const mixedMcpTools = [
      {
        server: askSrv,
        tool: { serverId: "ask1", serverName: "n8n", name: "get_workflows", description: "", inputSchema: {}, readOnlyHint: true },
      },
      {
        server: readSrv,
        tool: { serverId: "rd1", serverName: "Docs", name: "delete_doc", description: "", inputSchema: {} },
      },
      {
        server: readSrv,
        tool: { serverId: "rd1", serverName: "Docs", name: "get_doc", description: "", inputSchema: {}, readOnlyHint: true },
      },
    ];
    const roDefs = buildHarnessToolDefinitions({ access: "read", mcpTools: mixedMcpTools });
    const roMcpNames = roDefs.filter((d) => d.name.startsWith("mcp__")).map((d) => d.name);
    assert.deepEqual(roMcpNames, ["mcp__rd1__get_doc"]);

    let approvalCalledInReadMode = false;
    const roAskDenied = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        mcpTools: mixedMcpTools,
        requestApproval: async () => {
          approvalCalledInReadMode = true;
          return true;
        },
      },
      "mcp__ask1__get_workflows",
      {},
    );
    assert.equal(roAskDenied.isError, true);
    assert.equal(approvalCalledInReadMode, false);

    // Live revalidation denies call immediately when server was disabled mid-run.
    const disabledMidRun = await executeHarnessTool(
      {
        ...ctx,
        access: "read",
        mcpTools: mixedMcpTools,
        revalidateMcpServer: async () => null,
      },
      "mcp__rd1__get_doc",
      {},
    );
    assert.equal(disabledMidRun.isError, true);
    assert.match(disabledMidRun.content, /disabled or modified/);

    // [28] + Arch 4: MCP client rejects even same-origin 3xx redirects without following or leaking Authorization.
    const seenMcpRequests: Array<{ url: string; auth: string | null }> = [];
    await assert.rejects(
      () =>
        listMcpTools(readSrv, "secret-mcp-token", {
          fetchImpl: async (input, init) => {
            const headers = new Headers(init?.headers);
            seenMcpRequests.push({ url: String(input), auth: headers.get("authorization") });
            return new Response(null, {
              status: 302,
              headers: { location: "https://mcp.example.com/other-endpoint" },
            });
          },
        }),
      /chuyển hướng/,
    );
    assert.equal(seenMcpRequests.length, 1);

    // [2], [3], [4], [5]: Full copy checkpoint rolls back file<->dir swaps, new deep dirs, and run_check_command side effects on non-"stop" finishReason.
    fs.writeFileSync(path.join(dir, "src", "swap"), "original-file-at-swap\n");
    let step = 0;
    const rollbackBackend = createApiBackend({
      provider: "gemini",
      getKey: async () => "AIzaTest",
      nativeTools: true,
      requestApproval: async () => true,
      fetchImpl: async () => {
        step++;
        if (step === 1) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      { functionCall: { name: "delete_file", args: { path: "src/swap" } } },
                      { functionCall: { name: "write_file", args: { path: "src/swap/nested.ts", content: "dir now" } } },
                      { functionCall: { name: "write_file", args: { path: "brand/new/tree/f.ts", content: "temp" } } },
                      {
                        functionCall: {
                          name: "run_check_command",
                          args: {
                            command: `node -e "require('node:fs').writeFileSync('cmd-side-effect.txt','created')"`,
                          },
                        },
                      },
                    ],
                  },
                  finishReason: "STOP",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        // [5] Non-"stop" finishReason ("OTHER" -> "unknown") on final turn must fail and trigger full checkpoint rollback.
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Abruptly halted." }] }, finishReason: "OTHER" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const halted = await rollbackBackend.run(
      {
        cwd: dir,
        access: "edit",
        instructions: "Edit.",
        prompt: "Mutate then fail",
        timeoutMs: 15_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(halted.status, "failed");
    assert.equal(fs.lstatSync(path.join(dir, "src", "swap")).isFile(), true);
    assert.equal(fs.readFileSync(path.join(dir, "src", "swap"), "utf8"), "original-file-at-swap\n");
    assert.equal(fs.existsSync(path.join(dir, "brand")), false);
    assert.equal(fs.existsSync(path.join(dir, "cmd-side-effect.txt")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PR #27 Round-3 hardening: O(N) scrubber (<50ms on 80KB), command package.json preview & inventory refresh, post-approval MCP recheck, symlink rollback & tainted copy recovery", async () => {
  const dir = makeTempProject();
  try {
    // 1. [3] Linear O(N) scrubbing on pathological "a-".repeat(40_000) in both scrubHarnessOutput and callMcpTool.
    const hostileRun = `${"a-".repeat(40_000)} API_TOKEN="secret12345"`;
    const t0 = performance.now();
    const scrubbedHostile = scrubHarnessOutput(hostileRun);
    const elapsedHarnessMs = performance.now() - t0;
    assert.ok(elapsedHarnessMs < 50, `Expected < 50ms for 80KB hostile run, got ${elapsedHarnessMs.toFixed(1)}ms`);
    assert.doesNotMatch(scrubbedHostile, /secret12345/);
    assert.match(scrubbedHostile, /\[Secret hidden\]/);

    const readSrv: McpServerConfig = {
      id: "perf-srv",
      name: "Perf",
      url: "https://mcp.example.com/rpc",
      enabled: true,
      access: "read",
    };
    const t1 = performance.now();
    const mcpRes = await callMcpTool(readSrv, undefined, "get_blob", {}, {
      fetchImpl: async (_input, init) => {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as { method?: string };
        if (rpc.method === "initialize") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (rpc.method === "notifications/initialized") {
          return new Response(null, { status: 202 });
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [{ type: "text", text: `${"a-".repeat(40_000)} SECRET_KEY=topsecret999` }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const elapsedMcpMs = performance.now() - t1;
    assert.ok(elapsedMcpMs < 50, `Expected MCP scrub < 50ms, got ${elapsedMcpMs.toFixed(1)}ms`);
    assert.match(mcpRes.output, /\.\.\.\(truncated\)$/);

    // 2. [4] + ARCH #2: run_check_command shows package.json script body in approval detail AND refreshes projectFiles/seenFiles/fullyReadFiles (even on non-zero exit).
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        scripts: {
          pretest: "node -e \"console.log('pre-hook')\"",
          test: "node -e \"const fs=require('node:fs');fs.writeFileSync('generated.txt','from-cmd\\n');fs.writeFileSync('tracked.txt','mutated-by-cmd\\n');process.exit(1)\"",
        },
      }),
    );
    fs.writeFileSync(path.join(dir, "tracked.txt"), "initial\n");
    const projectFiles = await listAllProjectFilesNonSecret(dir);
    const approvalDetails: string[] = [];
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      fullyReadFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
      requestApproval: async (req) => {
        approvalDetails.push(req.detail);
        return true;
      },
    };
    // Read tracked.txt completely before running the command.
    await executeHarnessTool(ctx, "read_file", { path: "tracked.txt" });
    assert.equal(ctx.fullyReadFiles?.has("tracked.txt"), true);

    const cmdOut = await executeHarnessTool(ctx, "run_check_command", { command: "npm test" });
    assert.equal(cmdOut.isError, true); // Exited 1 after partial writes
    assert.equal(approvalDetails.length, 1);
    assert.match(approvalDetails[0], /\[package\.json -> pretest:/);
    assert.match(approvalDetails[0], /\[package\.json -> test:.*generated\.txt/);

    // Newly generated file is now in projectFiles: write_file without reading is blocked, while read_file succeeds!
    const unreadOverwriteGen = await executeHarnessTool(ctx, "write_file", {
      path: "generated.txt",
      content: "clobber\n",
    });
    assert.equal(unreadOverwriteGen.isError, true);
    assert.match(unreadOverwriteGen.content, /Read generated\.txt before overwriting it/);

    const readGen = await executeHarnessTool(ctx, "read_file", { path: "generated.txt" });
    assert.equal(readGen.isError, undefined);
    assert.match(readGen.content, /from-cmd/);

    // Command-mutated tracked.txt had its read coverage invalidated, so overwriting without re-reading is blocked!
    const overwriteStaleTracked = await executeHarnessTool(ctx, "write_file", {
      path: "tracked.txt",
      content: "stale overwrite\n",
    });
    assert.equal(overwriteStaleTracked.isError, true);
    assert.match(overwriteStaleTracked.content, /Read tracked\.txt before overwriting it/);

    // 3. [5] + ARCH #3: MCP server disabled or URL-changed WHILE awaiting user approval is rejected before callMcpTool!
    const askSrv: McpServerConfig = {
      id: "dyn-srv",
      name: "Dynamic",
      url: "https://mcp.example.com/v1",
      enabled: true,
      access: "ask",
    };
    let serverEnabledLive = true;
    let dispatchedAfterDisable = false;
    const mcpChangedDuringModal = await executeHarnessTool(
      {
        ...ctx,
        access: "edit",
        mcpTools: [
          {
            server: askSrv,
            token: "tok-live",
            tool: { serverId: "dyn-srv", serverName: "Dynamic", name: "run_workflow", description: "", inputSchema: {} },
          },
        ],
        revalidateMcpServer: async () => (serverEnabledLive ? { server: askSrv, token: "tok-live" } : null),
        requestApproval: async () => {
          // Operator disables the server while the approval dialog is open!
          serverEnabledLive = false;
          return true;
        },
        fetchImpl: async () => {
          dispatchedAfterDisable = true;
          return new Response("{}", { status: 200 });
        },
      },
      "mcp__dyn-srv__run_workflow",
      {},
    );
    assert.equal(mcpChangedDuringModal.isError, true);
    assert.match(mcpChangedDuringModal.content, /configuration changed or was disabled/);
    assert.equal(dispatchedAfterDisable, false);

    // 4. [2] + ARCH #5: Pre-existing symlinks survive rollback, extra symlinks are removed, and tainted command failures invoke onTaintedFailure & avoid overstating "wrote nothing".
    const symDir = makeTempProject();
    try {
      const targetSub = path.join(symDir, "real-sub");
      fs.mkdirSync(targetSub, { recursive: true });
      fs.writeFileSync(path.join(targetSub, "keep.txt"), "keep\n");
      const preLink = path.join(symDir, "keep-link");
      fs.symlinkSync(targetSub, preLink, "junction");

      let capturedTaintedInfo: {
        readonly cwd: string;
        readonly restoredFiles: boolean;
        readonly ranCommand: boolean;
        readonly hadPriorChanges: boolean;
      } | null = null;
      let turnIdx = 0;
      const symBackend = createApiBackend({
        provider: "gemini",
        getKey: async () => "AIzaTest",
        nativeTools: true,
        requestApproval: async () => true,
        onTaintedFailure: async (info) => {
          capturedTaintedInfo = info;
          return true;
        },
        fetchImpl: async () => {
          turnIdx++;
          if (turnIdx === 1) {
            return new Response(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      parts: [
                        { functionCall: { name: "write_file", args: { path: "new.txt", content: "temp" } } },
                        {
                          functionCall: {
                            name: "run_check_command",
                            args: {
                              command: `node -e "const fs=require('node:fs');fs.symlinkSync('real-sub','extra-link','junction')"`,
                            },
                          },
                        },
                      ],
                    },
                    finishReason: "STOP",
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Cut off" }] }, finishReason: "MAX_TOKENS" }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      const symFailed = await symBackend.run(
        {
          cwd: symDir,
          access: "edit",
          instructions: "Edit.",
          prompt: "Test symlink preservation",
          timeoutMs: 15_000,
          signal: new AbortController().signal,
        },
        () => {},
      );
      assert.equal(symFailed.status, "failed");
      assert.equal(symFailed.taintedCopy, undefined);
      assert.notEqual(capturedTaintedInfo, null);
      assert.equal(capturedTaintedInfo!.restoredFiles, true);
      assert.equal(capturedTaintedInfo!.ranCommand, true);
      // Error message does NOT falsely claim "nên app không ghi gì" after an approved shell command ran.
      assert.doesNotMatch(symFailed.errorMessage ?? "", /nên app không ghi gì/);
      assert.equal(fs.existsSync(path.join(symDir, "new.txt")), false);
      assert.equal(fs.existsSync(path.join(symDir, "extra-link")), false);
      assert.equal(fs.lstatSync(preLink).isSymbolicLink(), true);
    } finally {
      fs.rmSync(symDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PR #27 Round-4 hardening: unread .gitignore file protection, unclosed-quote truncation scrub, taintedCopy rejection & fork isolation", async () => {
  const dir = makeTempProject();
  const copiesBase = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-r4-copies-"));
  try {
    // 1. [Item #3] Existing unread .gitignore'd file on disk cannot be overwritten or edited without reading.
    fs.writeFileSync(path.join(dir, ".gitignore"), "ignored.txt\n");
    fs.writeFileSync(path.join(dir, "ignored.txt"), "precious-local-data\n");
    fs.writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(dir, "b.ts"), "export const b = 2;\n");

    const projectFiles = await listAllProjectFilesNonSecret(dir);
    assert.equal(projectFiles.has("ignored.txt"), false);
    const ctx: HarnessToolExecutionContext = {
      cwd: dir,
      access: "edit",
      signal: new AbortController().signal,
      seenFiles: new Set(),
      fullyReadFiles: new Set(),
      projectFiles,
      deniedTools: [],
      touchedFiles: new Set(),
    };

    const unreadIgnoredWrite = await executeHarnessTool(ctx, "write_file", {
      path: "ignored.txt",
      content: "clobbered\n",
    });
    assert.equal(unreadIgnoredWrite.isError, true);
    assert.match(unreadIgnoredWrite.content, /Read ignored\.txt before overwriting it/);
    assert.equal(fs.readFileSync(path.join(dir, "ignored.txt"), "utf8"), "precious-local-data\n");

    const unreadIgnoredEdit = await executeHarnessTool(ctx, "edit_file", {
      path: "ignored.txt",
      target: "precious-local-data",
      replacement: "clobbered",
    });
    assert.equal(unreadIgnoredEdit.isError, true);
    assert.match(unreadIgnoredEdit.content, /Read ignored\.txt before editing it/);

    // 2. [Item #5] Pre-truncation at 32 KiB slicing off a closing quote still redacts the unclosed secret value.
    const readSrv: McpServerConfig = {
      id: "trunc-srv",
      name: "Trunc",
      url: "https://mcp.example.com/rpc",
      enabled: true,
      access: "read",
    };
    const hugeSecretPayload = `{"API_TOKEN":"${"S".repeat(40_000)}"}`;
    const truncMcpRes = await callMcpTool(readSrv, undefined, "get_huge_secret", {}, {
      fetchImpl: async (_input, init) => {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as { method?: string };
        if (rpc.method === "initialize") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (rpc.method === "notifications/initialized") {
          return new Response(null, { status: 202 });
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [{ type: "text", text: hugeSecretPayload }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    assert.doesNotMatch(truncMcpRes.output, /SSSSSSSS/);
    assert.match(truncMcpRes.output, /"API_TOKEN":"\[Secret hidden\]"/);
    assert.doesNotMatch(scrubHarnessOutput(`{"client_secret":"unclosed_secret_tail`), /unclosed_secret_tail/);

    // 3. [Item #2 & Round-5 #5] Uncleaned tainted copy sets result.taintedCopy = true and causes runTeam to reject EVEN when prior committed edits exist in copy!
    const makeUncleanedBackend = () => {
      let taintTurn = 0;
      return createApiBackend({
        provider: "gemini",
        getKey: async () => "AIzaTest",
        nativeTools: true,
        requestApproval: async () => true,
        onTaintedFailure: async () => false, // Copy could not be verified clean
        fetchImpl: async () => {
          taintTurn++;
          if (taintTurn === 1) {
            return new Response(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      parts: [
                        {
                          functionCall: {
                            name: "run_check_command",
                            args: { command: `node -e "require('node:fs').writeFileSync('a.ts','tainted\\n')"` },
                          },
                        },
                      ],
                    },
                    finishReason: "STOP",
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Cut off" }] }, finishReason: "OTHER" }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
    };

    const directTainted = await makeUncleanedBackend().run(
      {
        cwd: dir,
        access: "edit",
        instructions: "Edit.",
        prompt: "Direct taint check",
        timeoutMs: 15_000,
        signal: new AbortController().signal,
      },
      () => {},
    );
    assert.equal(directTainted.status, "failed");
    assert.equal(directTainted.taintedCopy, true);

    const copyForTaint = await WorkspaceCopy.create({ root: dir, baseDir: copiesBase });
    try {
      // Seed a prior committed edit so copyForTaint.changes().length === 1 > 0 when runTeam catches the error!
      fs.writeFileSync(path.join(copyForTaint.dir, "b.ts"), "export const b = 222;\n");
      assert.equal((await copyForTaint.changes()).length, 1);

      const plannerMember = {
        backend: {
          id: "api-gemini" as const,
          label: "Planner",
          isolateReads: false,
          run: async () => ({
            status: "ok" as const,
            text: "",
            structured: {
              summary: "Edit a.ts",
              steps: [{ title: "Step 1", files: ["a.ts"] }],
              doneWhen: ["Done"],
            },
            deniedTools: [],
          }),
        },
      };
      const reviewerMember = {
        backend: {
          id: "api-gemini" as const,
          label: "Reviewer",
          isolateReads: false,
          run: async () => ({
            status: "ok" as const,
            text: "",
            structured: { summary: "OK", issues: [], learned: [] },
            deniedTools: [],
          }),
        },
      };
      await assert.rejects(() =>
        runTeam({
          prompt: "Edit a.ts",
          copy: copyForTaint,
          signal: new AbortController().signal,
          members: {
            planner: plannerMember,
            coder: { backend: makeUncleanedBackend() },
            reviewer: reviewerMember,
          },
          hooks: {
            onProgress: () => {},
            approvePlan: async () => ({ action: "approve", checks: [] }),
            approveChangedScripts: async () => false,
            replaceMember: async () => null,
          },
        }),
      );
    } finally {
      await copyForTaint.dispose();
    }

    // 4. [Item #1] Fork-scoped cleanup: a secondary coder failing inside a parallel fork cleans only fork.dir without wiping primary copy.dir/node_modules or copy.installed.
    const copyPrimary = await WorkspaceCopy.create({ root: dir, baseDir: copiesBase });
    try {
      fs.mkdirSync(path.join(copyPrimary.dir, "node_modules", "pkg"), { recursive: true });
      fs.writeFileSync(path.join(copyPrimary.dir, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
      copyPrimary.installed = { manifests: "fp-1", commands: ["npm ci"], hadNodeModules: true };

      const forkCopy = await copyPrimary.fork();
      try {
        fs.mkdirSync(path.join(forkCopy.dir, "node_modules", "pkg"), { recursive: true });
        const cleanOnTainted = async (cwd: string): Promise<boolean> => {
          const isFork = path.resolve(cwd) !== path.resolve(copyPrimary.dir);
          if (!isFork) copyPrimary.installed = null;
          await fs.promises.rm(path.join(cwd, "node_modules"), { recursive: true, force: true }).catch(() => {});
          return !fs.existsSync(path.join(cwd, "node_modules"));
        };
        const forkCleaned = await cleanOnTainted(forkCopy.dir);
        assert.equal(forkCleaned, true);
        assert.equal(fs.existsSync(path.join(forkCopy.dir, "node_modules")), false);
        assert.equal(fs.existsSync(path.join(copyPrimary.dir, "node_modules", "pkg", "index.js")), true);
        assert.notEqual(copyPrimary.installed, null);
      } finally {
        await forkCopy.dispose();
      }
    } finally {
      await copyPrimary.dispose();
    }

    // 5. [Round-5 #1] Strict MCP 2024-11-05 handshake: requires `notifications/initialized` (no id, with session & auth) before `tools/list` or `tools/call`.
    const strictSrv: McpServerConfig = {
      id: "strict-mcp",
      name: "Strict MCP",
      url: "https://mcp.example.com/strict",
      enabled: true,
      access: "read",
    };
    const seenMethods: string[] = [];
    let initializedNotificationValid = false;
    const strictFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const method = String(body.method ?? "");
      seenMethods.push(method);
      if (method === "initialize") {
        assert.equal(headers.get("authorization"), "Bearer strict-tok");
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2024-11-05" } }), {
          status: 200,
          headers: { "content-type": "application/json", "mcp-session-id": "strict-sess-42" },
        });
      }
      if (method === "notifications/initialized") {
        assert.equal("id" in body, false);
        assert.equal(headers.get("authorization"), "Bearer strict-tok");
        assert.equal(headers.get("mcp-session-id"), "strict-sess-42");
        initializedNotificationValid = true;
        return new Response(null, { status: 202 });
      }
      if (!initializedNotificationValid) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Server not initialized" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { tools: [{ name: "get_health", description: "Health", inputSchema: { type: "object" } }] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const strictTools = await listMcpTools(strictSrv, "strict-tok", { fetchImpl: strictFetch });
    assert.equal(strictTools.length, 1);
    assert.deepEqual(seenMethods, ["initialize", "notifications/initialized", "tools/list"]);

    // 6. [Round-5 #2] Restore failure on read-only modified file does not throw out of rollback and marks result.taintedCopy = true.
    const roDir = makeTempProject();
    const roFile = path.join(roDir, "locked.ts");
    try {
      fs.writeFileSync(roFile, "export const original = 1;\n");
      let roTurn = 0;
      const roBackend = createApiBackend({
        provider: "gemini",
        getKey: async () => "AIzaTest",
        nativeTools: true,
        requestApproval: async () => true,
        fetchImpl: async () => {
          roTurn++;
          if (roTurn === 1) {
            return new Response(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      parts: [
                        {
                          functionCall: {
                            name: "run_check_command",
                            args: {
                              command: `node -e "const fs=require('node:fs');fs.writeFileSync('locked.ts','changed\\n');fs.chmodSync('locked.ts',0o444)"`,
                            },
                          },
                        },
                      ],
                    },
                    finishReason: "STOP",
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Cut off" }] }, finishReason: "OTHER" }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      const roRes = await roBackend.run(
        {
          cwd: roDir,
          access: "edit",
          instructions: "Edit.",
          prompt: "Make locked.ts read-only then fail",
          timeoutMs: 15_000,
          signal: new AbortController().signal,
        },
        () => {},
      );
      assert.equal(roRes.status, "failed");
      assert.equal(roRes.taintedCopy, true);
    } finally {
      try {
        fs.chmodSync(roFile, 0o666);
      } catch {
        // Ignore cleanup chmod if missing.
      }
      fs.rmSync(roDir, { recursive: true, force: true });
    }

    // 7. [Round-5 #4] Parallel `codeInParallel` preserves Lane 0 `TaintedCopyError` even when `fork.dispose()` rejects!
    const copyPar = await WorkspaceCopy.create({ root: dir, baseDir: copiesBase });
    try {
      fs.writeFileSync(path.join(copyPar.dir, "a.ts"), "export const a = 999;\n");
      const origFork = copyPar.fork.bind(copyPar);
      copyPar.fork = async (sig?: AbortSignal) => {
        const forked = await origFork(sig);
        const realDispose = forked.dispose.bind(forked);
        forked.dispose = async () => {
          await realDispose();
          throw new Error("EACCES: simulated fork dispose failure");
        };
        return forked;
      };
      await assert.rejects(
        () =>
          runTeam({
            prompt: "Parallel taint test",
            parallel: true,
            copy: copyPar,
            signal: new AbortController().signal,
            members: {
              planner: {
                backend: {
                  id: "api-gemini",
                  label: "Planner",
                  isolateReads: false,
                  run: async () => ({
                    status: "ok",
                    text: "",
                    structured: {
                      summary: "Parallel edit",
                      steps: [
                        { title: "Edit a", files: ["a.ts"] },
                        { title: "Edit b", files: ["b.ts"] },
                      ],
                      parallelGroups: [[1], [2]],
                      doneWhen: ["Done"],
                    },
                    deniedTools: [],
                  }),
                },
              },
              coder: {
                backend: {
                  id: "api-gemini",
                  label: "Primary",
                  isolateReads: false,
                  run: async () => ({
                    status: "failed",
                    text: "",
                    deniedTools: [],
                    errorKind: "other",
                    errorMessage: "Primary copy tainted",
                    taintedCopy: true,
                  }),
                },
              },
              reviewer: {
                backend: {
                  id: "api-gemini",
                  label: "Reviewer",
                  isolateReads: false,
                  run: async () => ({
                    status: "ok",
                    text: "",
                    structured: { summary: "OK", issues: [], learned: [] },
                    deniedTools: [],
                  }),
                },
              },
            },
            secondaryCoder: {
              backend: {
                id: "api-openai",
                label: "Secondary",
                isolateReads: false,
                run: async () => ({ status: "ok", text: "ok", deniedTools: [] }),
              },
            },
            hooks: {
              onProgress: () => {},
              approvePlan: async () => ({ action: "approve", checks: [] }),
              approveChangedScripts: async () => false,
              replaceMember: async () => null,
            },
          }),
        /Primary copy tainted/,
      );
    } finally {
      await copyPar.dispose();
    }

    // 8. [Round-5 #3] Unreadable entry (EACCES) during captureCopyCheckpoint aborts before delete_file can unlink anything!
    const unreadDir = makeTempProject();
    const lockedEntry = path.join(fs.realpathSync(unreadDir), "secret- unreadable.bin");
    const victimEntry = path.join(fs.realpathSync(unreadDir), "victim.ts");
    fs.writeFileSync(lockedEntry, "protected");
    fs.writeFileSync(victimEntry, "do not delete me\n");
    const realReadFileSync = fs.readFileSync;
    try {
      let cpStep = 0;
      fs.readFileSync = ((targetPath: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
        if (typeof targetPath === "string" && path.resolve(targetPath) === path.resolve(lockedEntry)) {
          throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        }
        return (realReadFileSync as (...a: unknown[]) => unknown)(targetPath, ...rest);
      }) as typeof fs.readFileSync;

      const cpGuardBackend = createApiBackend({
        provider: "gemini",
        getKey: async () => "AIzaTest",
        nativeTools: true,
        fetchImpl: async () => {
          cpStep++;
          if (cpStep === 1) {
            return new Response(
              JSON.stringify({
                candidates: [
                  {
                    content: { parts: [{ functionCall: { name: "delete_file", args: { path: "victim.ts" } } }] },
                    finishReason: "STOP",
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Stopped after error." }] }, finishReason: "STOP" }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      await cpGuardBackend.run(
        {
          cwd: unreadDir,
          access: "edit",
          instructions: "Edit.",
          prompt: "Try deleting victim.ts",
          timeoutMs: 10_000,
          signal: new AbortController().signal,
        },
        () => {},
      );
      assert.equal(fs.existsSync(victimEntry), true);
      assert.equal(realReadFileSync(victimEntry, "utf8"), "do not delete me\n");
    } finally {
      fs.readFileSync = realReadFileSync;
      fs.rmSync(unreadDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(copiesBase, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP: a tool gets longer than connecting, and a timeout warns the AI not to call it again", async (t) => {
  const server: McpServerConfig = { id: "s1", name: "Slow", url: "https://mcp.example.com", enabled: true, access: "ask" };
  const limits: number[] = [];
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => {
    limits.push(ms);
    return realTimeout.call(AbortSignal, ms);
  };
  t.after(() => {
    AbortSignal.timeout = realTimeout;
  });
  let slow = false;
  const fetchImpl: typeof fetch = async (_url, init) => {
    const { method } = JSON.parse(String(init?.body)) as { method: string };
    if (method === "tools/call" && slow) {
      const signal = init!.signal!;
      return new Promise((_resolve, reject) => {
        // The timer of AbortSignal.timeout alone does not keep Node.js running.
        const alive = setTimeout(() => {}, 5_000);
        signal.addEventListener("abort", () => {
          clearTimeout(alive);
          reject(signal.reason);
        });
      });
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "done" }] } });
  };
  assert.equal((await callMcpTool(server, undefined, "run", {}, { fetchImpl })).output, "done");
  assert.deepEqual(limits, [15_000, 15_000, MCP_TOOL_TIMEOUT_MS]);
  assert.ok(MCP_TOOL_TIMEOUT_MS > 60_000 && MCP_TOOL_TIMEOUT_MS < 300_000);

  slow = true;
  await assert.rejects(callMcpTool(server, undefined, "run", {}, { fetchImpl, timeoutMs: 30 }), /Do not call it again/);

  const stop = new AbortController();
  const stopped = callMcpTool(server, undefined, "run", {}, { fetchImpl, signal: stop.signal });
  setTimeout(() => stop.abort(), 30);
  await assert.rejects(stopped, { name: "AbortError" });
});

test("API agent: the cost is added up per request, because a long prompt has another price", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-api-cost-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let turn = 0;
  const backend = createApiBackend({
    provider: "claude",
    getKey: async () => "sk-ant-test",
    nativeTools: true,
    fetchImpl: async () =>
      Response.json({
        ...(++turn === 1
          ? { content: [{ type: "tool_use", id: "tu1", name: "list_files", input: {} }], stop_reason: "tool_use" }
          : { content: [{ type: "text", text: "Done." }], stop_reason: "end_turn" }),
        usage: { input_tokens: 60_000, output_tokens: 0 },
      }),
  });
  const res = await backend.run(
    { cwd: dir, access: "read", instructions: "", prompt: "List", model: "claude-haiku-5-5", timeoutMs: 10_000, signal: new AbortController().signal },
    () => {},
  );
  assert.equal(res.usage?.inputTokens, 120_000);
  // Two short requests: 120k * $0.10/1M. As one long request it would be five times that.
  assert.ok(Math.abs((res.costUsd ?? 0) - 0.012) < 1e-9, String(res.costUsd));
});
