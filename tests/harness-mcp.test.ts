import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import {
  assertSafePublicHttpsUrl,
  buildHarnessToolDefinitions,
  executeHarnessTool,
  listAllProjectFilesNonSecret,
  scrubHarnessOutput,
  type HarnessToolExecutionContext,
} from "../packages/vscode-extension/src/agents/harness-tools.ts";
import {
  callMcpTool,
  createN8nLocalMcpPreset,
  isMcpToolReadOnly,
  listMcpTools,
  parseMcpServerUrl,
  readMcpToken,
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

    // Symlink escape check (skip if OS disallows symlinks for non-admin).
    const outsideFile = path.join(os.tmpdir(), `outside-${Date.now()}.txt`);
    fs.writeFileSync(outsideFile, "secret");
    try {
      fs.symlinkSync(outsideFile, path.join(dir, "link.txt"));
      const symRead = await executeHarnessTool(ctx, "read_file", { path: "link.txt" });
      assert.equal(symRead.isError, true);
    } catch {
      // Symlink creation may require Developer Mode on Windows.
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
    "https://printer.local/",
  ];
  for (const url of blockedUrls) {
    await assert.rejects(() => assertSafePublicHttpsUrl(url, async () => [{ address: "93.184.216.34" }]));
  }
  // DNS resolving to private IP is blocked.
  await assert.rejects(() =>
    assertSafePublicHttpsUrl("https://rebind.example.com", async () => [{ address: "10.20.30.40" }]),
  );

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
  await saveMcpToken(secrets, "srv1", "https://mcp.example.com/a", "tok-123");
  assert.equal(await readMcpToken(secrets, "srv1", "https://mcp.example.com/b"), "tok-123");
  assert.equal(await readMcpToken(secrets, "srv1", "https://other.example.com/a"), undefined);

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
