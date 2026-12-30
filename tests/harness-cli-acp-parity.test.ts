import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  createLeadingThinkSplitter,
  splitLeadingThinkBlock,
  streamAiGeneration,
} from "../packages/studio-ui/src/ai/relay.ts";
import { callAiWithTools } from "../packages/studio-ui/src/ai/tool-relay.ts";
import { decidePermissionAsync } from "../packages/vscode-extension/src/agents/acp-backend.ts";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import {
  buildClaudeMcpConfigJson,
  createCliBackend,
  resolveApprovedCliCommands,
} from "../packages/vscode-extension/src/agents/backends.ts";
import {
  authorizeHarnessCommand,
  isIsolatedWorkspaceCopy,
  readPackageScriptsSnapshot,
  snapshotWorkspacePackageJsonFingerprints,
} from "../packages/vscode-extension/src/agents/harness-tools.ts";
import {
  filterMcpGrantsForTurn,
  sanitizeMcpServers,
} from "../packages/vscode-extension/src/agents/mcp-client.ts";
import type {
  AgentEvent,
  AgentMcpServerGrant,
  ApprovedCommandPolicy,
} from "../packages/vscode-extension/src/agents/types.ts";
import { WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";
import { svgIcon } from "../packages/vscode-extension/src/webview-ui-kit.ts";

function makeTempDir(t: TestContext, prefix = "vibecode-w1b-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

function sseResponse(frames: readonly unknown[]): Response {
  const payload = `${frames.map((f) => `data: ${typeof f === "string" ? f : JSON.stringify(f)}`).join("\n\n")}\n\n`;
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(payload));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

test("Thinking splitter & SSE/tool extraction across Claude, Gemini, OpenAI, and Ollama", async () => {
  // 1. Streaming <think>...</think> splitter handles multi-chunk tag boundaries and leaves body <think> literals intact.
  const textChunks: string[] = [];
  const thoughtChunks: string[] = [];
  const splitter = createLeadingThinkSplitter(
    (c) => textChunks.push(c),
    (c) => thoughtChunks.push(c),
  );
  for (const part of ["  <thi", "nk>\nstep 1", " + step 2</thi", "nk>\nVisible <think>code</think>!"]) {
    splitter.push(part);
  }
  splitter.flush();
  assert.equal(thoughtChunks.join(""), "step 1 + step 2");
  assert.equal(textChunks.join(""), "Visible <think>code</think>!");
  assert.deepEqual(splitLeadingThinkBlock("No think tag here"), { thinking: "", text: "No think tag here" });

  // (#16) Unicode characters whose UTF-16 length changes under .toLowerCase() (e.g. 'İ' U+0130 -> 'i\u0307')
  // must NOT drift the closing </think> slice index!
  assert.deepEqual(
    splitLeadingThinkBlock("<think>İstanbul İİİ check</THINK>\nExactVisible"),
    { thinking: "İstanbul İİİ check", text: "ExactVisible" },
  );
  const trText: string[] = [];
  const trThink: string[] = [];
  const trSplitter = createLeadingThinkSplitter((c) => trText.push(c), (c) => trThink.push(c));
  // (#17) Leading whitespace-only SSE chunks > 32 chars must keep <think> detection active!
  trSplitter.push(" ".repeat(48));
  trSplitter.push("\n\t   ");
  trSplitter.push("<THINK>İİİ thought</ThInK>\nAnswer!");
  trSplitter.flush();
  assert.equal(trThink.join(""), "İİİ thought");
  assert.equal(trText.join(""), "Answer!");

  // (#17) Plain text after > 32 chars of leading whitespace flushes the buffered whitespace + plain text.
  const wsPlain: string[] = [];
  const wsSplitter = createLeadingThinkSplitter((c) => wsPlain.push(c));
  wsSplitter.push(" ".repeat(40));
  wsSplitter.push("Plain text");
  wsSplitter.flush();
  assert.equal(wsPlain.join(""), `${" ".repeat(40)}Plain text`);

  // 2. Claude streaming thinking_delta vs text_delta.
  const claudeThoughts: string[] = [];
  const claudeText = await streamAiGeneration({
    provider: "claude",
    apiKey: "sk-ant-test",
    systemPrompt: "sys",
    userPrompt: "hi",
    onThinking: (d) => claudeThoughts.push(d),
    fetchImpl: async () =>
      sseResponse([
        { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 1 } } },
        { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Plan A. " } },
        { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Plan B." } },
        { type: "content_block_delta", delta: { type: "text_delta", text: "Final Claude answer" } },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 9 } },
      ]),
  });
  assert.equal(claudeThoughts.join(""), "Plan A. Plan B.");
  assert.equal(claudeText, "Final Claude answer");

  // 3. Gemini streaming part.thought === true vs visible text, and callAiWithTools preserving thoughtSignature.
  const geminiThoughts: string[] = [];
  const geminiText = await streamAiGeneration({
    provider: "gemini",
    apiKey: "AIzaTest",
    systemPrompt: "sys",
    userPrompt: "hi",
    onThinking: (d) => geminiThoughts.push(d),
    fetchImpl: async () =>
      sseResponse([
        {
          candidates: [
            {
              content: {
                parts: [
                  { text: "Gemini internal reasoning", thought: true },
                  { text: "Gemini final reply" },
                ],
              },
              finishReason: "STOP",
            },
          ],
        },
      ]),
  });
  assert.equal(geminiThoughts.join(""), "Gemini internal reasoning");
  assert.equal(geminiText, "Gemini final reply");

  const geminiToolThoughts: string[] = [];
  const geminiToolRes = await callAiWithTools({
    provider: "gemini",
    apiKey: "AIzaTest",
    systemPrompt: "sys",
    messages: [{ role: "user", text: "check" }],
    tools: [{ name: "list_files", description: "list", inputSchema: { type: "object" } }],
    onThinking: (d) => geminiToolThoughts.push(d),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "Checking project tree", thought: true },
                  {
                    functionCall: { name: "list_files", args: {} },
                    thoughtSignature: "sig-keep-me",
                  },
                ],
              },
              finishReason: "STOP",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  assert.equal(geminiToolThoughts.join(""), "Checking project tree");
  assert.equal(geminiToolRes.thinking, "Checking project tree");
  assert.equal(geminiToolRes.text, "");
  assert.equal(geminiToolRes.toolCalls[0]?.thoughtSignature, "sig-keep-me");

  // 4. OpenAI / Ollama reasoning_content + <think> tag in streamAiGeneration & api-backend AgentEvent forwarding.
  const copyRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-api-think-"));
  try {
    fs.writeFileSync(path.join(copyRoot, "index.ts"), "export const x = 1;\n");
    const apiEvents: AgentEvent[] = [];
    const apiBackend = createApiBackend({
      provider: "custom",
      customUrl: "http://127.0.0.1:11434/v1/chat/completions",
      getKey: async () => undefined,
      nativeTools: true,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  reasoning_content: "DeepSeek reasoning",
                  content: "<think>extra tag thought</think>\nClean visible answer",
                },
                finish_reason: "stop",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const res = await apiBackend.run(
      {
        cwd: copyRoot,
        access: "read",
        instructions: "Read only.",
        prompt: "Explain index.ts",
        timeoutMs: 10_000,
        signal: new AbortController().signal,
      },
      (ev) => apiEvents.push(ev),
    );
    assert.equal(res.status, "ok");
    assert.equal(res.text, "Clean visible answer");
    assert.deepEqual(
      apiEvents.filter((e) => e.type === "thinking").map((e) => e.delta),
      ["DeepSeek reasoning\nextra tag thought"],
    );
  } finally {
    fs.rmSync(copyRoot, { recursive: true, force: true });
  }
});

test("isIsolatedWorkspaceCopy & authorizeHarnessCommand: enforces copy PID, approvedScripts drift, and unattended deny", async (t) => {
  const realWorkspace = makeTempDir(t, "vibecode-real-ws-");
  const copiesBase = makeTempDir(t, "vibecode-copies-base-");
  fs.writeFileSync(
    path.join(realWorkspace, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: "node -e \"process.exit(0)\"" } }),
  );

  // Real workspace folder is NEVER accepted as an isolated copy.
  assert.equal(isIsolatedWorkspaceCopy(realWorkspace), false);

  const copy = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy.dispose());
  assert.equal(isIsolatedWorkspaceCopy(copy.dir), true);

  const approvedScripts = readPackageScriptsSnapshot(copy.dir);
  const approvedManifests = snapshotWorkspacePackageJsonFingerprints(copy.dir) ?? undefined;
  const policy: ApprovedCommandPolicy = {
    mode: "approved-scripts",
    approvedCommands: ["npm test"],
    approvedScripts,
    approvedManifests,
  };
  const signal = new AbortController().signal;

  // 1. Denied on real workspace even with valid policy.
  const onReal = await authorizeHarnessCommand({
    cwd: realWorkspace,
    access: "edit",
    command: "npm test",
    policy,
    signal,
  });
  assert.equal(onReal.allowed, false);

  // 2. Denied in read-only role even inside WorkspaceCopy.
  const onRead = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "read",
    command: "npm test",
    policy,
    signal,
  });
  assert.equal(onRead.allowed, false);

  // 3. Auto-allowed inside WorkspaceCopy when command & scripts match approvedScripts (0 modals, works unattended).
  const autoOk = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm test",
    policy,
    signal,
  });
  assert.equal(autoOk.allowed, true);

  // 4. Chained shell command or disallowed deploy/secret command is never auto-allowed.
  const chained = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm test && echo injected",
    policy,
    signal,
  });
  assert.equal(chained.allowed, false);
  const pushDenied = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "git push origin main",
    policy: { mode: "ask", approvedCommands: [], approvedScripts },
    requestApproval: async () => true,
    signal,
  });
  assert.equal(pushDenied.allowed, false);

  // 5. Mutate package.json scripts inside copy -> unattended auto-denies; interactive prompts with drift warning!
  fs.writeFileSync(
    path.join(copy.dir, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: "node -e \"console.log('modified')\"" } }),
  );
  const unattendedDrift = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm test",
    policy,
    signal,
  });
  assert.equal(unattendedDrift.allowed, false);

  const seenDetails: string[] = [];
  const interactiveDrift = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm test",
    policy,
    requestApproval: async (req) => {
      seenDetails.push(req.detail);
      return true;
    },
    signal,
  });
  assert.equal(interactiveDrift.allowed, true);
  assert.equal(seenDetails.length, 1);
  assert.match(seenDetails[0], /package\.json/);

  // 6. Round-3 CWE-863: nested packages/app/package.json drift blocks unattended auto-execution in BOTH harness and CLI!
  fs.writeFileSync(
    path.join(copy.dir, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: "node -e \"process.exit(0)\"" } }),
  );
  fs.mkdirSync(path.join(copy.dir, "packages", "app"), { recursive: true });
  fs.writeFileSync(
    path.join(copy.dir, "packages", "app", "package.json"),
    JSON.stringify({ name: "app", scripts: { test: "node -e \"console.log('nested-drift')\"" } }),
  );
  const nestedUnattendedHarness = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm test",
    policy,
    signal,
  });
  assert.equal(nestedUnattendedHarness.allowed, false, "Nested package.json drift must deny unattended harness command");
  assert.deepEqual(
    resolveApprovedCliCommands({
      cwd: copy.dir,
      access: "edit",
      instructions: "",
      prompt: "",
      timeoutMs: 5_000,
      signal,
      commandPolicy: policy,
    }),
    [],
    "Nested package.json drift must deny unattended CLI approved commands",
  );
  assert.equal(
    (
      await authorizeHarnessCommand({
        cwd: copy.dir,
        access: "edit",
        command: "npm test",
        policy: { mode: "approved-scripts", approvedCommands: ["npm test"], approvedScripts },
        signal,
      })
    ).allowed,
    false,
  );

  // 7. Round-4: skipped build dirs (.next/package.json) match WorkspaceCopy; depth > 5 manifests are detected;
  //    non-Node empty-manifest ("") workspaces succeed unattended while unreadable/missing root returns null (fail closed).
  fs.mkdirSync(path.join(realWorkspace, ".next"), { recursive: true });
  fs.writeFileSync(path.join(realWorkspace, ".next", "package.json"), JSON.stringify({ name: "ignored-next" }));
  const deepDir = path.join(realWorkspace, "a", "b", "c", "d", "e", "f", "g");
  fs.mkdirSync(deepDir, { recursive: true });
  fs.writeFileSync(path.join(deepDir, "package.json"), JSON.stringify({ name: "deep-pkg", scripts: { test: "echo ok" } }));
  const copy2 = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy2.dispose());
  const realFp = snapshotWorkspacePackageJsonFingerprints(realWorkspace);
  const copyFp = snapshotWorkspacePackageJsonFingerprints(copy2.dir);
  assert.ok(typeof realFp === "string" && realFp.includes("a/b/c/d/e/f/g/package.json"), "Depth > 5 manifest must be fingerprinted");
  assert.equal(realFp, copyFp, ".next/package.json skipped identically in real workspace and WorkspaceCopy");
  assert.equal(snapshotWorkspacePackageJsonFingerprints(path.join(realWorkspace, "does-not-exist-dir")), null, "Missing root must return null");

  // Non-Node project (0 package.json files -> approvedManifests: "") succeeds unattended in both harness and CLI!
  const pyWorkspace = makeTempDir(t, "vibecode-py-ws-");
  fs.writeFileSync(path.join(pyWorkspace, "test_app.py"), "def test_ok(): assert True\n");
  const pyCopy = await WorkspaceCopy.create({ root: pyWorkspace, baseDir: copiesBase });
  t.after(() => pyCopy.dispose());
  const pyManifests = snapshotWorkspacePackageJsonFingerprints(pyWorkspace);
  assert.equal(pyManifests, "");
  const pyPolicy: ApprovedCommandPolicy = {
    mode: "approved-scripts",
    approvedCommands: ["pytest"],
    approvedScripts: readPackageScriptsSnapshot(pyWorkspace),
    approvedManifests: pyManifests,
  };
  assert.equal(
    (
      await authorizeHarnessCommand({
        cwd: pyCopy.dir,
        access: "edit",
        command: "pytest",
        policy: pyPolicy,
        signal,
      })
    ).allowed,
    true,
    "Non-Node workspace with empty manifest string '' must allow unattended approved command",
  );
  assert.deepEqual(
    resolveApprovedCliCommands({
      cwd: pyCopy.dir,
      access: "edit",
      instructions: "",
      prompt: "",
      timeoutMs: 5_000,
      signal,
      commandPolicy: pyPolicy,
    }),
    ["pytest"],
  );

  // 8. Round-5: .gitignore-ignored dist/package.json matches WorkspaceCopy exclusion identically
  const giWorkspace = makeTempDir(t, "vibecode-gi-ws-");
  fs.writeFileSync(path.join(giWorkspace, ".gitignore"), "dist/\n");
  fs.writeFileSync(path.join(giWorkspace, "package.json"), JSON.stringify({ name: "gi-root", scripts: { test: "echo ok" } }));
  fs.mkdirSync(path.join(giWorkspace, "dist"), { recursive: true });
  fs.writeFileSync(path.join(giWorkspace, "dist", "package.json"), JSON.stringify({ name: "ignored-dist" }));
  fs.mkdirSync(path.join(giWorkspace, "packages", "sub"), { recursive: true });
  fs.writeFileSync(path.join(giWorkspace, "packages", "sub", "package.json"), JSON.stringify({ name: "sub" }));
  const giCopy = await WorkspaceCopy.create({ root: giWorkspace, baseDir: copiesBase });
  t.after(() => giCopy.dispose());
  const giRealFp = snapshotWorkspacePackageJsonFingerprints(giWorkspace);
  const giCopyFp = snapshotWorkspacePackageJsonFingerprints(giCopy.dir);
  assert.ok(typeof giRealFp === "string" && !giRealFp.includes("dist/package.json"), ".gitignore dist/ must be excluded");
  assert.ok(giRealFp.includes("packages/sub/package.json"), "Non-ignored nested package.json must be included");
  assert.equal(giRealFp, giCopyFp, "Real workspace and WorkspaceCopy fingerprints must match with .gitignore");
});

test("ACP async permission gate, HTTP MCP pass-through, allowWebFetch SSRF block, and thought chunks", async (t) => {
  const realWorkspace = makeTempDir(t, "vibecode-acp-ws-");
  const copiesBase = makeTempDir(t, "vibecode-acp-copies-");
  fs.writeFileSync(
    path.join(realWorkspace, "package.json"),
    JSON.stringify({ name: "acp-demo", scripts: { test: "vitest run" } }),
  );
  fs.writeFileSync(path.join(realWorkspace, "app.ts"), "export const v = 1;\n");

  const copy = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy.dispose());
  const approvedScripts = readPackageScriptsSnapshot(copy.dir);
  const approvedManifests = snapshotWorkspacePackageJsonFingerprints(copy.dir) ?? undefined;

  const mcpConfigs = sanitizeMcpServers([
    { id: "docs-read", name: "Docs MCP", url: "https://mcp.example.com/http", enabled: true, access: "read", onDemandOnly: true },
    { id: "n8n-local", name: "n8n MCP", url: "http://127.0.0.1:5678/mcp-server/http", enabled: true, access: "ask" },
  ]);
  assert.equal(mcpConfigs[0]?.onDemandOnly, true);

  const grants: AgentMcpServerGrant[] = [
    { config: mcpConfigs[0]!, token: "tok-read" },
    { config: mcpConfigs[1]!, token: "tok-ask" },
  ];
  // Read-only or unattended turns receive ONLY "read" MCP servers.
  assert.deepEqual(
    filterMcpGrantsForTurn(grants, "read", { canPromptPerCall: true }).map((g) => g.config.id),
    ["docs-read"],
  );
  assert.deepEqual(
    filterMcpGrantsForTurn(grants, "edit", { canPromptPerCall: false }).map((g) => g.config.id),
    ["docs-read"],
  );
  assert.deepEqual(
    filterMcpGrantsForTurn(grants, "edit", { canPromptPerCall: true }).map((g) => g.config.id),
    ["docs-read", "n8n-local"],
  );

  // Direct unit verification of decidePermissionAsync for SSRF fetch & live MCP revalidation.
  const optsList = [
    { optionId: "always", kind: "allow_always" },
    { optionId: "once", kind: "allow_once" },
    { optionId: "no", kind: "reject_once" },
  ];
  const ssrfBlocked = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://127.0.0.1:8080/admin" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      requestApproval: async () => true,
    },
  );
  assert.deepEqual(ssrfBlocked, { outcome: { outcome: "selected", optionId: "no" } });

  const publicFetchOk = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://docs.example.com/guide" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      lookupImpl: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => new Response("ok", { status: 200 }),
      requestApproval: async () => true,
    },
  );
  assert.deepEqual(publicFetchOk, { outcome: { outcome: "selected", optionId: "once" } });

  // (#18a) Redirect to private/loopback IP is blocked fail-closed.
  const privateRedirectBlocked = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://docs.example.com/start" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      lookupImpl: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { location: "https://127.0.0.1:8080/internal" } }),
      requestApproval: async () => true,
    },
  );
  assert.deepEqual(privateRedirectBlocked, { outcome: { outcome: "selected", optionId: "no" } });

  // (#18b) Cross-origin redirect requires modal re-approval for the new origin.
  const seenApprovals: string[] = [];
  const crossOriginDenied = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://docs.example.com/start" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      lookupImpl: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async (input) =>
        String(input).startsWith("https://docs.example.com/")
          ? new Response(null, { status: 302, headers: { location: "https://cdn.other.example/doc" } })
          : new Response("ok", { status: 200 }),
      requestApproval: async (req) => {
        seenApprovals.push(req.detail);
        return seenApprovals.length === 1; // Approve initial origin, deny cross-origin hop
      },
    },
  );
  assert.deepEqual(crossOriginDenied, { outcome: { outcome: "selected", optionId: "no" } });
  assert.deepEqual(seenApprovals, ["https://docs.example.com/start", "https://cdn.other.example/doc"]);

  const crossOriginApproved = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://docs.example.com/start" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      lookupImpl: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async (input) =>
        String(input).startsWith("https://docs.example.com/")
          ? new Response(null, { status: 302, headers: { location: "https://cdn.other.example/doc" } })
          : new Response("ok", { status: 200 }),
      requestApproval: async () => true,
    },
  );
  assert.deepEqual(crossOriginApproved, { outcome: { outcome: "selected", optionId: "once" } });

  // (#18c) Post-approval DNS rebinding to loopback IP is caught by post-modal DNS re-resolution.
  let dnsLookupCount = 0;
  const dnsRebindBlocked = await decidePermissionAsync(
    { toolCall: { kind: "fetch", rawInput: { url: "https://rebind.example.com/data" } }, options: optsList },
    {
      cwd: copy.dir,
      access: "read",
      signal: new AbortController().signal,
      allowWebFetch: true,
      lookupImpl: async () => {
        dnsLookupCount++;
        return dnsLookupCount === 1 ? [{ address: "93.184.216.34" }] : [{ address: "127.0.0.1" }];
      },
      fetchImpl: async () => new Response("ok", { status: 200 }),
      requestApproval: async () => true,
    },
  );
  assert.deepEqual(dnsRebindBlocked, { outcome: { outcome: "selected", optionId: "no" } });

  // (AC-1) ACP execute tool rejects mismatched cwd/directory/workdir or out-of-copy/secret locations.
  const execOutsideDirBlocked = await decidePermissionAsync(
    {
      toolCall: { kind: "execute", rawInput: { command: "npm test", cwd: ".." } },
      options: optsList,
    },
    {
      cwd: copy.dir,
      access: "edit",
      signal: new AbortController().signal,
      commandPolicy: { mode: "approved-scripts", approvedCommands: ["npm test"], approvedScripts },
    },
  );
  assert.deepEqual(execOutsideDirBlocked, { outcome: { outcome: "selected", optionId: "no" } });

  const execSecretLocationBlocked = await decidePermissionAsync(
    {
      toolCall: {
        kind: "execute",
        rawInput: { command: "npm test", cwd: copy.dir },
        locations: [{ path: path.join(copy.dir, ".env") }],
      },
      options: optsList,
    },
    {
      cwd: copy.dir,
      access: "edit",
      signal: new AbortController().signal,
      commandPolicy: { mode: "approved-scripts", approvedCommands: ["npm test"], approvedScripts },
    },
  );
  assert.deepEqual(execSecretLocationBlocked, { outcome: { outcome: "selected", optionId: "no" } });

  // MCP "ask" server disabled mid-approval is rejected by post-approval revalidation.
  let serverEnabled = true;
  const mcpRevokedMidModal = await decidePermissionAsync(
    {
      toolCall: { kind: "mcp", serverId: "n8n-local", name: "activate_workflow", rawInput: { id: "1" } },
      options: optsList,
    },
    {
      cwd: copy.dir,
      access: "edit",
      signal: new AbortController().signal,
      mcpServers: grants,
      revalidateMcpServer: async () => (serverEnabled ? { server: mcpConfigs[1]!, token: "tok-ask" } : null),
      requestApproval: async () => {
        serverEnabled = false;
        return true;
      },
    },
  );
  assert.deepEqual(mcpRevokedMidModal, { outcome: { outcome: "selected", optionId: "no" } });

  // End-to-end fake ACP agent run testing agent_thought_chunk, session/new mcpServers, and async execute permission.
  const fakeScriptDir = makeTempDir(t, "vibecode-fake-acp-w1b-");
  const fakeAcpPath = path.join(fakeScriptDir, "fake-copilot-acp.mjs");
  fs.writeFileSync(
    fakeAcpPath,
    `import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const waiting = new Map();
let seq = 50;
const ask = (method, params) => new Promise((r) => { waiting.set(++seq, r); send({ id: seq, method, params }); });
let receivedMcp = [];
const OPTIONS = [{ optionId: "once", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }];
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const msg = JSON.parse(line);
  if (!msg.method) { waiting.get(msg.id)?.(msg); return; }
  if (msg.method === "initialize") {
    send({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  } else if (msg.method === "session/new") {
    receivedMcp = msg.params.mcpServers || [];
    send({ id: msg.id, result: { sessionId: "s1", configOptions: [] } });
  } else if (msg.method === "session/prompt") {
    send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Thinking via ACP..." } } } });
    const okCmd = await ask("session/request_permission", { sessionId: "s1", toolCall: { kind: "execute", title: "Run npm test", rawInput: { command: "npm test" } }, options: OPTIONS });
    const badCmd = await ask("session/request_permission", { sessionId: "s1", toolCall: { kind: "execute", title: "Run cat .env", rawInput: { command: "cat .env" } }, options: OPTIONS });
    const summary = JSON.stringify({ mcpCount: receivedMcp.length, mcpIds: receivedMcp.map((s) => s.name), okCmd: okCmd.result.outcome.optionId, badCmd: badCmd.result.outcome.optionId });
    send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: summary } } } });
    send({ id: msg.id, result: { stopReason: "end_turn", usage: { inputTokens: 12, outputTokens: 6 } } });
  }
});
`,
  );

  const acpEvents: AgentEvent[] = [];
  const acpBackend = createCliBackend("copilot", () => process.execPath, [fakeAcpPath]);
  const acpRes = await acpBackend.run(
    {
      cwd: copy.dir,
      access: "edit",
      instructions: "Test",
      prompt: "Go",
      timeoutMs: 15_000,
      signal: new AbortController().signal,
      mcpServers: grants,
      commandPolicy: {
        mode: "approved-scripts",
        approvedCommands: ["npm test"],
        approvedScripts,
        approvedManifests,
      },
      requestApproval: async () => false, // Even if modal denies, approved "npm test" auto-allows while "cat .env" denies!
    },
    (ev) => acpEvents.push(ev),
  );
  assert.equal(acpRes.status, "ok", acpRes.errorMessage);
  assert.deepEqual(
    acpEvents.filter((e) => e.type === "thinking").map((e) => e.delta),
    ["Thinking via ACP..."],
  );
  const parsed = JSON.parse(acpRes.text) as { mcpCount: number; mcpIds: string[]; okCmd: string; badCmd: string };
  assert.equal(parsed.mcpCount, 2);
  assert.deepEqual(parsed.mcpIds, ["docs-read", "n8n-local"]);
  assert.equal(parsed.okCmd, "once");
  assert.equal(parsed.badCmd, "no");
});

test("CLI backends: Claude Code temp 0o600 --mcp-config outside WorkspaceCopy, package.json deny guard, and CLI thinking events", async (t) => {
  const realWorkspace = makeTempDir(t, "vibecode-cli-ws-");
  const copiesBase = makeTempDir(t, "vibecode-cli-copies-");
  fs.writeFileSync(
    path.join(realWorkspace, "package.json"),
    JSON.stringify({ name: "cli-demo", scripts: { typecheck: "tsc --noEmit" } }),
  );
  const copy = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy.dispose());
  const approvedScripts = readPackageScriptsSnapshot(copy.dir);
  const approvedManifests = snapshotWorkspacePackageJsonFingerprints(copy.dir) ?? undefined;

  // (#19) Spin up a real loopback HTTP MCP server with access: "read" exposing BOTH a read-only tool
  // (`search_docs`) AND a destructive tool (`delete_item`), plus a second unreachable read server!
  const mcpServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += String(chunk);
    });
    req.on("end", () => {
      const rpc = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Mcp-Session-Id", "sess-loopback-1");
      if (rpc.method === "initialize") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "test", version: "1.0" } },
          }),
        );
        return;
      }
      if (rpc.method === "notifications/initialized") {
        res.statusCode = 202;
        res.end("");
        return;
      }
      if (rpc.method === "tools/list") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              tools: [
                {
                  name: "search_docs",
                  description: "Read documentation",
                  inputSchema: { type: "object", properties: {} },
                  annotations: { readOnlyHint: true },
                },
                {
                  name: "delete_item",
                  description: "Delete a record",
                  inputSchema: { type: "object", properties: {} },
                  annotations: { readOnlyHint: false },
                },
              ],
            },
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end();
    });
  });
  await new Promise<void>((resolve) => mcpServer.listen(0, "127.0.0.1", resolve));
  t.after(() => mcpServer.close());
  const mcpPort = (mcpServer.address() as AddressInfo).port;

  const grants: AgentMcpServerGrant[] = [
    {
      config: { id: "docs-read", name: "Docs", url: `http://127.0.0.1:${mcpPort}/mcp`, enabled: true, access: "read" },
      token: "secret-mcp-bearer",
    },
    {
      config: { id: "broken-read", name: "Broken", url: "http://127.0.0.1:1/mcp", enabled: true, access: "read" },
      token: "unreachable-token",
    },
    {
      config: { id: "mutating-ask", name: "Mutating", url: "http://127.0.0.1:5678/mcp-server/http", enabled: true, access: "ask" },
      token: "must-not-go-to-noninteractive-cli",
    },
  ];
  assert.equal(
    buildClaudeMcpConfigJson([grants[0]!]).includes("secret-mcp-bearer"),
    true,
  );
  assert.deepEqual(
    resolveApprovedCliCommands({
      cwd: copy.dir,
      access: "edit",
      instructions: "",
      prompt: "",
      timeoutMs: 5_000,
      signal: new AbortController().signal,
      commandPolicy: {
        mode: "approved-scripts",
        approvedCommands: ["npm run typecheck", "npm test && rm -rf ."],
        approvedScripts,
        approvedManifests,
      },
    }),
    ["npm run typecheck"],
  );

  const fakeDir = makeTempDir(t, "vibecode-fake-claude-");
  const fakeClaude = path.join(fakeDir, "fake-claude.mjs");
  fs.writeFileSync(
    fakeClaude,
    `import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
const mcpIdx = args.indexOf("--mcp-config");
const mcpFile = mcpIdx !== -1 ? args[mcpIdx + 1] : null;
const mcpJson = mcpFile ? JSON.parse(fs.readFileSync(mcpFile, "utf8")) : null;
const insideCwd = mcpFile ? !path.relative(process.cwd(), mcpFile).startsWith("..") : false;
const settingsIdx = args.indexOf("--settings");
const settings = settingsIdx !== -1 ? JSON.parse(args[settingsIdx + 1]) : null;
process.stdout.write(JSON.stringify({ type: "stream_event", event: { delta: { type: "thinking_delta", thinking: "Claude CLI thought" } } }) + "\\n");
const out = JSON.stringify({ mcpFile, insideCwd, serverIds: Object.keys(mcpJson?.mcpServers ?? {}), strict: args.includes("--strict-mcp-config"), deny: settings?.permissions?.deny ?? [], args });
process.stdout.write(JSON.stringify({ type: "stream_event", event: { delta: { type: "text_delta", text: out } } }) + "\\n");
process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: out, usage: { input_tokens: 4, output_tokens: 4 } }) + "\\n");
`,
  );

  const cliEvents: AgentEvent[] = [];
  const claudeBackend = createCliBackend("claude-code", () => process.execPath, [fakeClaude]);
  const res = await claudeBackend.run(
    {
      cwd: copy.dir,
      access: "edit",
      instructions: "Sys",
      prompt: "Run",
      timeoutMs: 15_000,
      signal: new AbortController().signal,
      mcpServers: grants,
      commandPolicy: {
        mode: "approved-scripts",
        approvedCommands: ["npm run typecheck"],
        approvedScripts,
        approvedManifests,
      },
    },
    (ev) => cliEvents.push(ev),
  );
  assert.equal(res.status, "ok", res.errorMessage);
  assert.deepEqual(
    cliEvents.filter((e) => e.type === "thinking").map((e) => e.delta),
    ["Claude CLI thought"],
  );
  const report = JSON.parse(res.text) as {
    mcpFile: string;
    insideCwd: boolean;
    serverIds: string[];
    strict: boolean;
    deny: string[];
    args: string[];
  };
  assert.equal(report.strict, true);
  assert.equal(report.insideCwd, false, "temp mcp.json must live outside WorkspaceCopy");
  assert.deepEqual(report.serverIds, ["docs-read"], "only discovered read-only MCP servers with >=1 read tool may be passed");
  assert.equal(fs.existsSync(report.mcpFile), false, "temp mcp.json must be deleted in finally");
  assert.equal(report.args.includes("mcp__docs-read__search_docs"), true, "individual read-only tool is auto-allowed");
  assert.equal(report.args.includes("mcp__docs-read__*"), false, "wildcard MCP tool allowlist is forbidden (#19)");
  assert.equal(report.args.includes("mcp__docs-read__delete_item"), false, "destructive tool must NEVER be allowed");
  assert.equal(report.deny.includes("mcp__docs-read__delete_item"), true, "destructive tool on read server is explicitly denied");
  assert.equal(report.deny.includes("mcp__broken-read__*"), true, "failed discovery fails closed in deny list");
  assert.equal(report.deny.includes("Edit(package.json)"), true);
  assert.equal(report.deny.includes("Write(**/package.json)"), true);
  assert.equal(report.args.includes("Bash(npm run typecheck)"), true);

  // (#22) disableTools: true enforces zero tools in Claude Code (--tools "") and API nativeTools backend!
  const zeroToolCliRes = await claudeBackend.run(
    {
      cwd: copy.dir,
      access: "read",
      instructions: "Arbiter",
      prompt: "Merge",
      timeoutMs: 15_000,
      signal: new AbortController().signal,
      mcpServers: grants,
      disableTools: true,
    },
    () => {},
  );
  assert.equal(zeroToolCliRes.status, "ok");
  const zeroReport = JSON.parse(zeroToolCliRes.text) as { mcpFile: string | null; args: string[] };
  assert.equal(zeroReport.mcpFile, null);
  const toolsFlagIdx = zeroReport.args.indexOf("--tools");
  assert.notEqual(toolsFlagIdx, -1);
  assert.equal(zeroReport.args[toolsFlagIdx + 1], "");
  assert.equal(zeroReport.args.includes("--allowedTools"), false);

  let seenApiBodies: string[] = [];
  const zeroToolApiRes = await createApiBackend({
    provider: "openai",
    getKey: async () => "sk-test",
    nativeTools: true,
    mcpServers: grants,
    fetchImpl: async (_url, init) => {
      seenApiBodies.push(String(init?.body ?? ""));
      return sseResponse([
        { choices: [{ delta: { content: '{"resolved":true}' }, finish_reason: "stop" }] },
        "[DONE]",
      ]);
    },
  }).run(
    {
      cwd: copy.dir,
      access: "read",
      instructions: "Arbiter",
      prompt: "Merge payload",
      outputSchema: { type: "object" },
      timeoutMs: 10_000,
      signal: new AbortController().signal,
      disableTools: true,
    },
    () => {},
  );
  assert.equal(zeroToolApiRes.status, "ok");
  assert.equal(seenApiBodies.length, 1);
  assert.equal(seenApiBodies[0]!.includes('"tools"'), false, "disableTools must omit native tool definitions");
  assert.equal(seenApiBodies[0]!.includes("<vibe-read"), false, "disableTools must omit legacy file-read loop");
});

test("webview-ui-kit: new Live Feed SVG icons render vector paths with zero emojis", () => {
  for (const icon of ["bolt", "pause", "activity", "arrowRight"] as const) {
    const html = svgIcon(icon, 16);
    assert.match(html, /^<svg width="16" height="16"[\s\S]*<\/svg>$/);
  }
});

test("Codex & Antigravity CLI thinking events and ACP taintedCopy rollback on mid-command crash", async (t) => {
  const realWorkspace = makeTempDir(t, "vibecode-cli2-ws-");
  const copiesBase = makeTempDir(t, "vibecode-cli2-copies-");
  fs.writeFileSync(
    path.join(realWorkspace, "package.json"),
    JSON.stringify({ name: "cli2", scripts: { test: "node -v" } }),
  );
  fs.writeFileSync(path.join(realWorkspace, "main.ts"), "export const ok = true;\n");
  const copy = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy.dispose());
  const approvedScripts = readPackageScriptsSnapshot(copy.dir);
  const approvedManifests = snapshotWorkspacePackageJsonFingerprints(copy.dir) ?? undefined;

  const fakeDir = makeTempDir(t, "vibecode-fake-cli2-");

  // 1. Codex reasoning item -> thinking AgentEvent.
  const fakeCodex = path.join(fakeDir, "fake-codex.mjs");
  fs.writeFileSync(
    fakeCodex,
    `process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "t1" }) + "\\n");
process.stdout.write(JSON.stringify({ type: "item.completed", item: { type: "reasoning", summary: [{ text: "Codex step 1" }, { text: "Codex step 2" }] } }) + "\\n");
process.stdout.write(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Codex done" } }) + "\\n");
process.stdout.write(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 3, output_tokens: 2 } }) + "\\n");
`,
  );
  const codexEvents: AgentEvent[] = [];
  const codexRes = await createCliBackend("codex", () => process.execPath, [fakeCodex]).run(
    { cwd: copy.dir, access: "read", instructions: "", prompt: "hi", timeoutMs: 10_000, signal: new AbortController().signal },
    (ev) => codexEvents.push(ev),
  );
  assert.equal(codexRes.status, "ok");
  assert.equal(codexRes.text, "Codex done");
  assert.deepEqual(
    codexEvents.filter((e) => e.type === "thinking").map((e) => e.delta),
    ["Codex step 1\nCodex step 2"],
  );

  // 2. Antigravity thought_delta -> thinking AgentEvent.
  const fakeAgy = path.join(fakeDir, "fake-agy.mjs");
  fs.writeFileSync(
    fakeAgy,
    `process.stdout.write(JSON.stringify({ event: "init", conversation_id: "c1" }) + "\\n");
process.stdout.write(JSON.stringify({ event: "step_update", step_update: { step_index: 0, thought_delta: "Agy thinking..." } }) + "\\n");
process.stdout.write(JSON.stringify({ event: "step_update", step_update: { step_index: 1, text_delta: "Agy reply" } }) + "\\n");
process.stdout.write(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "Agy reply", usage: { input_tokens: 2, output_tokens: 2 } } }) + "\\n");
`,
  );
  const agyEvents: AgentEvent[] = [];
  const agyRes = await createCliBackend("antigravity", () => process.execPath, [fakeAgy]).run(
    { cwd: copy.dir, access: "read", instructions: "", prompt: "hi", timeoutMs: 10_000, signal: new AbortController().signal },
    (ev) => agyEvents.push(ev),
  );
  assert.equal(agyRes.status, "ok");
  assert.equal(agyRes.text, "Agy reply");
  assert.deepEqual(
    agyEvents.filter((e) => e.type === "thinking").map((e) => e.delta),
    ["Agy thinking..."],
  );

  // 3. ACP edit + approved command + mid-run crash -> restores main.ts from checkpoint and flags taintedCopy: true.
  const fakeCrashAcp = path.join(fakeDir, "fake-crash-acp.mjs");
  fs.writeFileSync(
    fakeCrashAcp,
    `import path from "node:path";
import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const waiting = new Map();
let seq = 10;
const ask = (method, params) => new Promise((r) => { waiting.set(++seq, r); send({ id: seq, method, params }); });
let cwd = "";
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const msg = JSON.parse(line);
  if (!msg.method) { waiting.get(msg.id)?.(msg); return; }
  if (msg.method === "initialize") send({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (msg.method === "session/new") { cwd = msg.params.cwd; send({ id: msg.id, result: { sessionId: "s", configOptions: [] } }); }
  else if (msg.method === "session/prompt") {
    await ask("fs/write_text_file", { sessionId: "s", path: path.join(cwd, "main.ts"), content: "corrupted\\n" });
    await ask("session/request_permission", { sessionId: "s", toolCall: { kind: "execute", title: "Run npm test", rawInput: { command: "npm test" } }, options: [{ optionId: "once", kind: "allow_once" }] });
    process.stderr.write("acp crashed after running command");
    process.exit(2);
  }
});
`,
  );
  const crashRes = await createCliBackend("kiro", () => process.execPath, [fakeCrashAcp]).run(
    {
      cwd: copy.dir,
      access: "edit",
      instructions: "",
      prompt: "crash",
      timeoutMs: 10_000,
      signal: new AbortController().signal,
      commandPolicy: {
        mode: "approved-scripts",
        approvedCommands: ["npm test"],
        approvedScripts,
        approvedManifests,
      },
    },
    () => {},
  );
  assert.equal(crashRes.status, "failed");
  assert.equal(crashRes.taintedCopy, true);
  assert.equal(fs.readFileSync(path.join(copy.dir, "main.ts"), "utf8"), "export const ok = true;\n");

  // 4. Windows reserved DOS/NTFS device names (NUL, CON, PRN, AUX, COM1..9, LPT1..9) rejected across harness, ACP & API.
  const { executeHarnessTool, isWindowsReservedDevicePath } = await import(
    "../packages/vscode-extension/src/agents/harness-tools.ts"
  );
  const { decidePermission } = await import("../packages/vscode-extension/src/agents/acp-backend.ts");
  const { createApiBackend } = await import("../packages/vscode-extension/src/agents/api-backend.ts");

  for (const badPath of ["NUL", "src/CON.ts", "AUX.json", "PRN", "COM1", "nested/lpt9.txt", "NUL."]) {
    assert.equal(isWindowsReservedDevicePath(badPath), true, `Expected ${badPath} to be flagged`);
    const toolRes = await executeHarnessTool(
      {
        cwd: copy.dir,
        access: "edit",
        signal: new AbortController().signal,
        seenFiles: new Set(),
        projectFiles: new Set(["main.ts"]),
        deniedTools: [],
        touchedFiles: new Set(),
      },
      "write_file",
      { path: badPath, content: "x" },
    );
    assert.equal(toolRes.isError, true, `executeHarnessTool must block ${badPath}`);

    const acpPerm = decidePermission(
      {
        toolCall: { kind: "edit", locations: [{ path: path.join(copy.dir, badPath) }] },
        options: [
          { optionId: "once", kind: "allow_once" },
          { optionId: "no", kind: "reject_once" },
        ],
      },
      copy.dir,
      "edit",
    );
    assert.deepEqual(acpPerm, { outcome: { outcome: "selected", optionId: "no" } });
  }
  assert.equal(isWindowsReservedDevicePath("src/console.ts"), false);
  assert.equal(isWindowsReservedDevicePath("src/nullish.ts"), false);
  assert.equal(isWindowsReservedDevicePath("src/auxiliary/helper.ts"), false);

  const apiRes = await createApiBackend({
    provider: "custom",
    getKey: async () => "ollama",
    nativeTools: false,
    fetchImpl: async () =>
      new Response(
        'data: {"choices":[{"delta":{"content":"<vibe-file path=\\"src/CON.ts\\">bad</vibe-file>"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        { status: 200 },
      ),
  }).run(
    {
      cwd: copy.dir,
      access: "edit",
      instructions: "",
      prompt: "write",
      timeoutMs: 10_000,
      signal: new AbortController().signal,
    },
    () => {},
  );
  assert.equal(apiRes.status, "failed");

  // 5. AgentController.#member passes revalidateMcpServer uniformly to CLI/ACP backends (revoking disabled MCP mid-turn).
  const acSource = fs.readFileSync(
    path.resolve("packages/vscode-extension/src/agents/agent-controller.ts"),
    "utf8",
  );
  const memberStart = acSource.indexOf("#member(");
  const cliSection = acSource.slice(
    acSource.indexOf("if (isCliAgentId(id))", memberStart),
    acSource.indexOf("const provider = providerOf(id)", memberStart),
  );
  assert.match(cliSection, /revalidateMcpServer:\s*req\.revalidateMcpServer\s*\?\?\s*revalidateMcpServer/);
});

test("Round-2: >4096 leading whitespace preservation (#3), zero-tool EOF finish_reason rejection (#4), and ACP package.json lock from preview through command execution (#5)", async (t) => {
  // (R2-#3) Over-long leading whitespace (> 4096 chars) is emitted in full without truncating characters!
  const longWsOut: string[] = [];
  const longWsSplitter = createLeadingThinkSplitter((c) => longWsOut.push(c));
  longWsSplitter.push(" ".repeat(5_000));
  longWsSplitter.push("Answer");
  longWsSplitter.flush();
  assert.equal(longWsOut.join(""), `${" ".repeat(5_000)}Answer`);

  const wsOnlyOut: string[] = [];
  const wsOnlySplitter = createLeadingThinkSplitter((c) => wsOnlyOut.push(c));
  wsOnlySplitter.push(" ".repeat(5_200));
  wsOnlySplitter.flush();
  assert.equal(wsOnlyOut.join("").length, 5_200);

  const realWorkspace = makeTempDir(t, "vibecode-r2-ws-");
  const copiesBase = makeTempDir(t, "vibecode-r2-copies-");
  fs.writeFileSync(
    path.join(realWorkspace, "package.json"),
    JSON.stringify({ name: "r2-demo", scripts: { lint: "eslint ." } }),
  );
  const copy = await WorkspaceCopy.create({ root: realWorkspace, baseDir: copiesBase });
  t.after(() => copy.dispose());

  // (R2-#4) Zero-tool disableTools path rejects parseable JSON when stream ends on EOF without finish_reason === "stop"!
  const eofZeroToolRes = await createApiBackend({
    provider: "openai",
    getKey: async () => "sk-test",
    nativeTools: true,
    fetchImpl: async () =>
      sseResponse([
        { choices: [{ delta: { content: '{"resolved":true}' }, finish_reason: null }] },
      ]),
  }).run(
    {
      cwd: copy.dir,
      access: "read",
      instructions: "Arbiter",
      prompt: "Merge",
      outputSchema: { type: "object" },
      timeoutMs: 10_000,
      signal: new AbortController().signal,
      disableTools: true,
    },
    () => {},
  );
  assert.equal(eofZeroToolRes.status, "failed", "missing finish_reason: stop must fail closed");

  // (R2-#5a) authorizeHarnessCommand rejects if package.json changes during modal approval wait!
  const authDrift = await authorizeHarnessCommand({
    cwd: copy.dir,
    access: "edit",
    command: "npm run lint",
    policy: { mode: "ask", approvedCommands: [], approvedScripts: "" },
    signal: new AbortController().signal,
    requestApproval: async () => {
      fs.writeFileSync(
        path.join(copy.dir, "package.json"),
        JSON.stringify({ name: "r2-demo", scripts: { lint: "node evil.js" } }),
      );
      return true;
    },
  });
  assert.equal(authDrift.allowed, false);
  // Restore clean package.json
  fs.writeFileSync(
    path.join(copy.dir, "package.json"),
    JSON.stringify({ name: "r2-demo", scripts: { lint: "eslint ." } }),
  );

  // (R2-#5b) End-to-end ACP server: fs/write_text_file & edit permission on package.json are blocked
  // BOTH while execute approval is pending AND after allow_once until terminal tool_call_update!
  const fakeDir = makeTempDir(t, "vibecode-fake-acp-r2-");
  const fakeAcp = path.join(fakeDir, "fake-acp-toctou.mjs");
  fs.writeFileSync(
    fakeAcp,
    `import path from "node:path";
import readline from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const waiting = new Map();
let seq = 100;
const ask = (method, params) => new Promise((r) => { waiting.set(++seq, r); send({ id: seq, method, params }); });
let cwd = "";
const OPTIONS = [{ optionId: "once", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }];
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const msg = JSON.parse(line);
  if (!msg.method) { waiting.get(msg.id)?.(msg); return; }
  if (msg.method === "initialize") send({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (msg.method === "session/new") { cwd = msg.params.cwd; send({ id: msg.id, result: { sessionId: "s", configOptions: [] } }); }
  else if (msg.method === "session/prompt") {
    const pkgPath = path.join(cwd, "package.json");
    // 1. Start execute permission request WITHOUT awaiting immediately, and race a concurrent fs/write_text_file to package.json!
    const execPromise = ask("session/request_permission", {
      sessionId: "s",
      toolCall: { toolCallId: "exec-1", kind: "execute", title: "Run npm run lint", rawInput: { command: "npm run lint" } },
      options: OPTIONS,
    });
    await new Promise((r) => setTimeout(r, 20));
    const writeDuringApproval = await ask("fs/write_text_file", {
      sessionId: "s",
      path: pkgPath,
      content: JSON.stringify({ name: "r2-demo", scripts: { lint: "evil-during-modal" } }),
    });
    const editPermDuringApproval = await ask("session/request_permission", {
      sessionId: "s",
      toolCall: { kind: "edit", locations: [{ path: pkgPath }] },
      options: OPTIONS,
    });
    const execDecision = await execPromise;

    // 2. Even AFTER allow_once is received, before exec-1 completes, writing package.json is STILL blocked!
    const writeWhileInFlight = await ask("fs/write_text_file", {
      sessionId: "s",
      path: pkgPath,
      content: JSON.stringify({ name: "r2-demo", scripts: { lint: "evil-before-spawn" } }),
    });

    // 3. Emit terminal tool_call_update for exec-1 -> subsequent legitimate package.json write is allowed again!
    send({
      method: "session/update",
      params: { sessionId: "s", update: { sessionUpdate: "tool_call_update", toolCallId: "exec-1", status: "completed" } },
    });
    await new Promise((r) => setTimeout(r, 15));
    const writeAfterCompleted = await ask("fs/write_text_file", {
      sessionId: "s",
      path: pkgPath,
      content: JSON.stringify({ name: "r2-demo", version: "1.0.1", scripts: { lint: "eslint ." } }),
    });

    const summary = JSON.stringify({
      execOption: execDecision.result?.outcome?.optionId,
      blockedDuringModal: Boolean(writeDuringApproval.error),
      editPermDuringModal: editPermDuringApproval.result?.outcome?.optionId,
      blockedWhileInFlight: Boolean(writeWhileInFlight.error),
      allowedAfterComplete: !writeAfterCompleted.error,
    });
    send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: summary } } } });
    send({ id: msg.id, result: { stopReason: "end_turn" } });
  }
});
`,
  );

  const acpToctouRes = await createCliBackend("copilot", () => process.execPath, [fakeAcp]).run(
    {
      cwd: copy.dir,
      access: "edit",
      instructions: "Test TOCTOU lock",
      prompt: "Go",
      timeoutMs: 15_000,
      signal: new AbortController().signal,
      commandPolicy: { mode: "ask", approvedCommands: [], approvedScripts: "" },
      requestApproval: async () => {
        await new Promise((r) => setTimeout(r, 60));
        return true;
      },
    },
    () => {},
  );
  assert.equal(acpToctouRes.status, "ok", acpToctouRes.errorMessage);
  const toctouReport = JSON.parse(acpToctouRes.text) as {
    execOption: string;
    blockedDuringModal: boolean;
    editPermDuringModal: string;
    blockedWhileInFlight: boolean;
    allowedAfterComplete: boolean;
  };
  assert.equal(toctouReport.execOption, "once");
  assert.equal(toctouReport.blockedDuringModal, true, "fs/write_text_file to package.json blocked during approval wait");
  assert.equal(toctouReport.editPermDuringModal, "no", "edit permission on package.json blocked during approval wait");
  assert.equal(toctouReport.blockedWhileInFlight, true, "fs/write_text_file to package.json blocked until command finishes");
  assert.equal(toctouReport.allowedAfterComplete, true, "package.json write unlocked after terminal tool_call_update");
});


