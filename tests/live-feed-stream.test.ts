import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { runLocalStrixSastScan } from "@vibecode/studio-ui";

const postedMessages: unknown[] = [];
const diffCalls: unknown[][] = [];
const existingFsPaths = new Set<string>();

const makeUri = (scheme: string, uriPath: string) => ({
  scheme,
  path: uriPath,
  fsPath: uriPath,
  toString: () => `${scheme}:${uriPath}`,
});

const vscodeMock: Record<string, unknown> = {
  env: { appName: "Vibecode Studio", language: "vi" },
  ViewColumn: { Active: -1, Beside: -2, One: 1 },
  EventEmitter: class {
    event = () => ({ dispose() {} });
    fire() {}
    dispose() {}
  },
  Uri: {
    file: (p: string) => makeUri("file", p.replaceAll("\\", "/")),
    from: ({ scheme, path: p }: { scheme: string; path: string }) => makeUri(scheme, p),
    joinPath: (base: { path: string }, ...parts: string[]) =>
      makeUri("file", [base.path.replace(/\/+$/, ""), ...parts].join("/")),
  },
  commands: {
    executeCommand: async (...args: unknown[]) => {
      diffCalls.push(args);
    },
  },
  workspace: {
    fs: {
      stat: async (u: { path: string }) => {
        if (!existingFsPaths.has(u.path)) throw new Error("ENOENT");
        return {};
      },
    },
    getConfiguration: () => ({ get: (_k: string, fb: unknown) => fb }),
  },
  window: {
    createWebviewPanel: () => {
      const panel = {
        title: "",
        webview: {
          html: "",
          postMessage: async (msg: unknown) => {
            postedMessages.push(msg);
            return true;
          },
          onDidReceiveMessage: () => ({ dispose() {} }),
        },
        reveal() {},
        onDidDispose: () => ({ dispose() {} }),
        dispose() {},
      };
      return panel;
    },
  },
};

Object.assign(globalThis, { liveFeedVscodeMock: vscodeMock });
registerHooks({
  resolve: (name, ctx, next) =>
    name === "vscode"
      ? {
          url: `data:text/javascript,${encodeURIComponent(
            [
              `export default globalThis.liveFeedVscodeMock;`,
              ...Object.keys(vscodeMock).map((k) => `export const ${k} = globalThis.liveFeedVscodeMock.${k};`),
            ].join("\n"),
          )}`,
          shortCircuit: true,
        }
      : next(name, ctx),
});

const {
  buildLiveFeedHtml,
  LiveFeedPanel,
  LiveFeedSessionBuffer,
  LiveFeedStreamFilter,
  MAX_FEED_BYTES_PER_CHAT,
  MAX_FEED_ITEMS_PER_CHAT,
  openReadOnlyCopyDiff,
  scrubFeedText,
  VIBECODE_COPY_PREVIEW_SCHEME,
  VibecodeCopyPreviewProvider,
} = await import("../packages/vscode-extension/src/live-feed.ts");

test("LiveFeedStreamFilter strips split <vibe-file> bodies into file-touch chips, blocks secrets & suppresses outputSchema JSON", () => {
  const coderFilter = new LiveFeedStreamFilter({
    stage: "coder",
    lane: "lane-1",
    roleLabel: "Coder 1",
    backendLabel: "Claude Code",
  });

  const collected = [];
  collected.push(...coderFilter.pushEvent({ type: "thinking", delta: "Inspecting layout structure..." }));
  collected.push(...coderFilter.pushEvent({ type: "tool", name: "read_file", target: "src/App.tsx", status: "ok" }));
  collected.push(...coderFilter.pushEvent({ type: "tool", name: "read_file", target: ".env.local", status: "ok" }));

  // Stream <vibe-file> across tiny split chunk boundaries, including a secret .env file that must never emit a chip
  const chunks = [
    "Updating header component now.\n<vi",
    "be-fi",
    'le path="src/Header.tsx">export const Header = () => <header>BIG CODE BODY</header>;</vib',
    "e-file>\n<vibe-file path=\".env\">SECRET_KEY=123</vibe-file>All done!",
  ];
  for (const delta of chunks) {
    collected.push(...coderFilter.pushEvent({ type: "text", delta }));
  }
  collected.push(...coderFilter.flush());

  assert.ok(collected.some((i) => i.kind === "thinking" && i.text.includes("Inspecting layout")));
  assert.ok(collected.some((i) => i.kind === "tool" && i.targetPath === "src/App.tsx"));
  const blockedTool = collected.find((i) => i.kind === "tool" && i.text.includes("secret file blocked"));
  assert.ok(blockedTool && blockedTool.status === "denied");

  const fileChips = collected.filter((i) => i.kind === "file-touch");
  assert.equal(fileChips.length, 1);
  assert.equal(fileChips[0].targetPath, "src/Header.tsx");

  const proseJoined = collected
    .filter((i) => i.kind === "text")
    .map((i) => i.text)
    .join("");
  assert.match(proseJoined, /Updating header component now\./);
  assert.match(proseJoined, /All done!/);
  assert.doesNotMatch(proseJoined, /BIG CODE BODY|SECRET_KEY/);

  // Structured outputSchema roles suppress raw JSON text chunks while keeping thinking & tools
  const plannerFilter = new LiveFeedStreamFilter({
    stage: "planner",
    lane: "shared",
    roleLabel: "Planner",
    backendLabel: "Gemini",
    hasOutputSchema: true,
  });
  assert.equal(plannerFilter.pushEvent({ type: "thinking", delta: "Checking files" }).length, 1);
  assert.equal(plannerFilter.pushEvent({ type: "text", delta: '{"steps":[{"title":"Edit"}]}' }).length, 0);
  assert.equal(plannerFilter.flush().length, 0);
});

test("LiveFeedSessionBuffer scrubs split-chunk secrets and enforces <= 200 items & <= 256 KiB ring buffer", () => {
  assert.doesNotMatch(
    scrubFeedText("Key sk-proj-abcdefghijklmnopqrstuvwxyz123456\nDB_PASSWORD=mySuperSecretPassword123"),
    /sk-proj-|mySuperSecretPassword123/,
  );

  const buf = new LiveFeedSessionBuffer("chat-1", "Feature Run");
  // Split an OpenAI secret key across two consecutive thinking deltas: coalescing must scrub it!
  buf.append({
    stage: "coder",
    lane: "lane-1",
    roleLabel: "Coder 1",
    backendLabel: "OpenAI",
    kind: "thinking",
    text: "Using key sk-proj-",
  });
  buf.append({
    stage: "coder",
    lane: "lane-1",
    roleLabel: "Coder 1",
    backendLabel: "OpenAI",
    kind: "thinking",
    text: "abcdefghijklmnopqrstuvwxyz123456 in test",
  });
  assert.equal(buf.items.length, 1, "coalesced consecutive thinking deltas");
  assert.doesNotMatch(buf.items[0].text, /sk-proj-abcdef/);

  // Insert protected milestones + 240 tool items -> must stay <= 200 items and keep milestones
  buf.append({
    stage: "planner",
    lane: "shared",
    roleLabel: "Planner",
    backendLabel: "Claude",
    kind: "stage-start",
    text: "Planning started",
  });
  buf.append({
    stage: "planner",
    lane: "shared",
    roleLabel: "You -> @all",
    backendLabel: "User",
    kind: "steer",
    text: "Keep VND currency",
  });
  for (let i = 0; i < 240; i++) {
    buf.append({
      stage: "coder",
      lane: i % 2 === 0 ? "lane-1" : "lane-2",
      roleLabel: `Coder ${(i % 2) + 1}`,
      backendLabel: "Codex",
      kind: "tool",
      text: `read_file: src/mod-${i}.ts`,
    });
  }
  assert.ok(buf.items.length <= MAX_FEED_ITEMS_PER_CHAT);
  assert.ok(buf.hiddenCount > 0);
  assert.match(buf.items[0].text, /Đã ẩn \d+ bước cũ/);
  assert.ok(buf.items.some((i) => i.kind === "stage-start" && i.text === "Planning started"));
  assert.ok(buf.items.some((i) => i.kind === "steer" && i.text === "Keep VND currency"));

  // Byte cap check (<= 256 KiB)
  const bigChunk = "x".repeat(10_000);
  for (let i = 0; i < 40; i++) {
    buf.append({
      stage: "reviewer",
      lane: "shared",
      roleLabel: `Reviewer-${i}`,
      backendLabel: "Gemini",
      kind: "text",
      text: bigChunk,
    });
  }
  assert.ok(buf.totalBytes <= MAX_FEED_BYTES_PER_CHAT);
  assert.ok(buf.items.length <= MAX_FEED_ITEMS_PER_CHAT);
});

test("VibecodeCopyPreviewProvider & openReadOnlyCopyDiff serve read-only diffs and block secret files/keys", async () => {
  diffCalls.length = 0;
  existingFsPaths.clear();
  existingFsPaths.add("/workspace/src/app.ts");

  const provider = new VibecodeCopyPreviewProvider();
  assert.equal(provider.setSnapshot("c1", ".env", "A=1"), null);
  assert.equal(provider.setSnapshot("c1", "../escape.ts", "x"), null);
  assert.equal(
    provider.setSnapshot("c1", "src/config.ts", 'const k = "sk-proj-abcdefghijklmnopqrstuvwxyz123456";'),
    null,
  );

  const rootUri = makeUri("file", "/workspace");
  const openedExisting = await openReadOnlyCopyDiff({
    provider,
    workspaceRootUri: rootUri as any,
    chatId: "c1",
    relPath: "src/app.ts",
    copyContent: "export const v = 2;\n",
  });
  assert.equal(openedExisting, true);
  assert.equal(diffCalls.length, 1);
  assert.equal(diffCalls[0][0], "vscode.diff");
  assert.equal((diffCalls[0][1] as { scheme: string }).scheme, "file");
  assert.equal((diffCalls[0][2] as { scheme: string }).scheme, VIBECODE_COPY_PREVIEW_SCHEME);
  assert.equal(provider.provideTextDocumentContent(diffCalls[0][2] as any), "export const v = 2;\n");

  const openedNew = await openReadOnlyCopyDiff({
    provider,
    workspaceRootUri: rootUri as any,
    chatId: "c1",
    relPath: "src/new-file.ts",
    copyContent: "export const fresh = true;\n",
  });
  assert.equal(openedNew, true);
  assert.equal((diffCalls[1][1] as { scheme: string }).scheme, VIBECODE_COPY_PREVIEW_SCHEME, "new file uses empty virtual baseline");
  provider.dispose();
});

test("buildLiveFeedHtml & LiveFeedPanel: 2-lane grid, 100% SVG icons (0 emojis), <= 1 primary button, valid script & 100ms batching", async () => {
  const sampleItems = [
    {
      id: "1",
      at: 1,
      stage: "coder" as const,
      lane: "lane-1" as const,
      roleLabel: "Coder 1",
      backendLabel: "Claude Code",
      kind: "file-touch" as const,
      text: "src/ui.ts",
      targetPath: "src/ui.ts",
    },
    {
      id: "2",
      at: 2,
      stage: "coder" as const,
      lane: "lane-2" as const,
      roleLabel: "Coder 2",
      backendLabel: "Codex",
      kind: "thinking" as const,
      text: "Writing API handler",
    },
    {
      id: "3",
      at: 3,
      stage: "planner" as const,
      lane: "shared" as const,
      roleLabel: "Tech",
      backendLabel: "Gemini",
      kind: "roundtable" as const,
      text: "Use Cloudflare D1 with parameterized queries.",
    },
  ];

  for (const lang of ["vi", "en"] as const) {
    const html = buildLiveFeedHtml(
      {
        activeChatId: "c1",
        chats: [
          { id: "c1", title: "Main Feature", running: true, paused: false },
          { id: "c2", title: "Bugfix", running: false, paused: true },
        ],
        stage: "coder",
        running: true,
        paused: false,
        roundInfo: "Round 1/2",
        calls: 4,
        items: sampleItems,
      },
      lang,
    );
    assert.match(html, /id="lf-lane-1"/);
    assert.match(html, /id="lf-lane-2"/);
    assert.match(html, /data-action="promoteToSteer"/);
    assert.match(html, /id="lf-interrupt-btn"/);
    assert.doesNotMatch(html, /[\u{1F300}-\u{1FAFF}]/u, "zero raw emojis");
    const primaries = html.match(/class="[^"]*\bvb-btn-primary\b[^"]*"/g) ?? [];
    assert.equal(primaries.length, 1, "at most 1 primary CTA on Live Feed");
    const scriptMatch = /<script[^>]*>([\s\S]*?)<\/script>/.exec(html);
    assert.ok(scriptMatch);
    assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));
  }

  // Strix SAST dogfood check on live-feed.ts itself
  const srcPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/vscode-extension/src/live-feed.ts");
  const strix = runLocalStrixSastScan([{ path: "packages/vscode-extension/src/live-feed.ts", content: fs.readFileSync(srcPath, "utf8") }]);
  assert.deepEqual(strix.findings, []);

  // 100ms batching check
  postedMessages.length = 0;
  const panel = new LiveFeedPanel();
  panel.open("c1");
  for (let i = 0; i < 8; i++) {
    panel.recordItem("c1", {
      stage: "coder",
      lane: "lane-1",
      roleLabel: "Coder 1",
      backendLabel: "Claude",
      kind: "thinking",
      text: `chunk-${i} `,
    });
  }
  assert.equal(postedMessages.length, 0, "batched before 100ms flush");
  panel.flushNow();
  assert.equal(postedMessages.length, 1, "8 rapid deltas coalesced into 1 postMessage");
  panel.dispose();
});
