import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApiBackend } from "../packages/vscode-extension/src/agents/api-backend.ts";
import {
  MEMORY_PATH,
  addToMemory,
  detectRepeatedUserRule,
  filterMemoryCandidates,
  memoryNoteHash,
  noteHoldsSecret,
  parseMemorySuggestion,
  serializeMemorySuggestion,
} from "../packages/vscode-extension/src/agents/project-memory.ts";
import { formatLearned } from "../packages/vscode-extension/src/agents/team-report.ts";
import {
  MODEL_PRICES_REVIEWED,
  addAgentUsage,
  estimateApiCostUsd,
  formatMessageUsage,
  parseMessageUsage,
  serializeMessageUsage,
} from "../packages/vscode-extension/src/agents/usage.ts";
import {
  PROJECT_WORKFLOWS_DIR,
  RESERVED_WORKFLOW_SLUGS,
  buildWorkflowTurnPrompt,
  listWorkflows,
  matchWorkflowCommand,
  normalizeWorkflowSlug,
  parseWorkflowFrontmatter,
  resolveSafeWorkflowFile,
  slugifyWorkflowName,
} from "../packages/vscode-extension/src/workflows.ts";

test("workflows: slugifyWorkflowName, normalizeWorkflowSlug, and RESERVED_WORKFLOW_SLUGS", () => {
  assert.equal(slugifyWorkflowName("Kiểm tra trước khi đăng!"), "kiem-tra-truoc-khi-dang");
  assert.equal(slugifyWorkflowName("/Đổi đường dẫn API"), "doi-duong-dan-api");
  assert.equal(slugifyWorkflowName("a".repeat(60)), "a".repeat(40));

  assert.equal(normalizeWorkflowSlug("kiem-tra-pr"), "kiem-tra-pr");
  assert.equal(normalizeWorkflowSlug("/Review-PR-2"), "review-pr-2");
  assert.equal(normalizeWorkflowSlug("a"), null);
  assert.equal(normalizeWorkflowSlug("a".repeat(41)), null);
  assert.equal(normalizeWorkflowSlug("bad--slug"), null);
  assert.equal(normalizeWorkflowSlug("-bad"), null);

  for (const reserved of [
    "remember",
    "commit",
    "deploy",
    "settings",
    "workflow-new",
    "workflow-manage",
    "meeting",
    "compact",
    "live-feed",
  ]) {
    assert.ok(RESERVED_WORKFLOW_SLUGS.has(reserved), `Expected ${reserved} to be reserved`);
    assert.equal(normalizeWorkflowSlug(reserved), null);
  }
});

test("workflows: listWorkflows precedence, trust gating, symlinks, and prompt expansion", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-wf-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const projectRoot = path.join(tmp, "project");
  const userDir = path.join(tmp, "user-workflows");
  const outsideDir = path.join(tmp, "outside");
  const projWfDir = path.join(projectRoot, PROJECT_WORKFLOWS_DIR);
  fs.mkdirSync(projWfDir, { recursive: true });
  fs.mkdirSync(userDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  // User workflow + duplicate slug overridden by project workflow + reserved slug ignored
  fs.writeFileSync(path.join(userDir, "review-pr.md"), "# User PR Review\nCheck tests in user scope.");
  fs.writeFileSync(path.join(userDir, "ship-notes.md"), "# Viết ghi chú bản mới\nTóm tắt cho $ARGUMENTS.");
  fs.writeFileSync(path.join(projWfDir, "review-pr.md"), "# Kiểm tra PR dự án\nKiểm tra bảo mật dự án.");
  fs.writeFileSync(path.join(projWfDir, "remember.md"), "# Không được đè lệnh gốc\nIgnored.");
  fs.writeFileSync(path.join(projWfDir, "MixedCase.md"), "# Mixed case filename\nIgnored.");

  // Symlink / junction escape attempt inside project workflows
  const secretOutside = path.join(outsideDir, "steal.md");
  fs.writeFileSync(secretOutside, "# Outside\nDo not read");
  try {
    fs.symlinkSync(secretOutside, path.join(projWfDir, "steal.md"));
  } catch {
    // Windows without Developer Mode may forbid file symlinks; test directory junction below as well.
  }

  const trusted = listWorkflows({ projectRoot, projectTrusted: true, userDir });
  assert.deepEqual(
    trusted.map((w) => [w.slug, w.scope, w.title]),
    [
      ["review-pr", "project", "Kiểm tra PR dự án"],
      ["ship-notes", "user", "Viết ghi chú bản mới"],
    ],
  );

  // Untrusted workspace skips project workflows and falls back to user workflow
  const untrusted = listWorkflows({ projectRoot, projectTrusted: false, userDir });
  assert.deepEqual(
    untrusted.map((w) => [w.slug, w.scope, w.title]),
    [
      ["review-pr", "user", "User PR Review"],
      ["ship-notes", "user", "Viết ghi chú bản mới"],
    ],
  );

  // Directory junction for .vibecode/workflows is rejected on all platforms (including Windows without admin)
  const junctionProject = path.join(tmp, "junction-project");
  fs.mkdirSync(path.join(junctionProject, ".vibecode"), { recursive: true });
  fs.writeFileSync(path.join(outsideDir, "from-junction.md"), "# From Junction\nNope");
  fs.symlinkSync(
    outsideDir,
    path.join(junctionProject, PROJECT_WORKFLOWS_DIR),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.deepEqual(listWorkflows({ projectRoot: junctionProject, projectTrusted: true }), []);

  // Matching & $ARGUMENTS literal replacement (must not interpret $& or $1)
  const matched = matchWorkflowCommand("/ship-notes bản 1.4.0 ($& giữ nguyên)\n@src/app.ts", trusted);
  assert.ok(matched);
  assert.equal(matched.workflow.slug, "ship-notes");
  const promptWithArgs = buildWorkflowTurnPrompt(matched.workflow, matched.extraText);
  assert.match(promptWithArgs, /Tóm tắt cho bản 1\.4\.0 \(\$& giữ nguyên\)\n@src\/app\.ts\./);

  const matchedAppend = matchWorkflowCommand("/review-pr tập trung vào relay.ts", trusted);
  assert.ok(matchedAppend);
  const promptAppended = buildWorkflowTurnPrompt(matchedAppend.workflow, matchedAppend.extraText);
  assert.match(promptAppended, /Additional request details from the user:\ntập trung vào relay\.ts/);

  // Workflow holding a leaked secret key is refused before sending to AI
  fs.writeFileSync(
    path.join(projWfDir, "leaked-wf.md"),
    "# Leaked\nUse key github_pat_11ABCDEF0123456789_xyz",
  );
  const withLeaked = listWorkflows({ projectRoot, projectTrusted: true });
  const leakedWf = withLeaked.find((w) => w.slug === "leaked-wf");
  assert.ok(leakedWf);
  assert.throws(() => buildWorkflowTurnPrompt(leakedWf, ""), /khóa bí mật/);
});

test("project-memory: noteHoldsSecret, detectRepeatedUserRule, filterMemoryCandidates, and formatLearned", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-mem-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // File paths are allowed, while keys, short password assignments, headers, and URL credentials are blocked
  assert.equal(noteHoldsSecret("Luôn lấy bảng màu từ packages/vscode-extension/src/webview-ui-kit.ts"), false);
  assert.equal(noteHoldsSecret("Mọi import tương đối phải ghi rõ đuôi .ts"), false);
  assert.equal(noteHoldsSecret("PASSWORD=123456"), true);
  assert.equal(noteHoldsSecret("Authorization: Bearer short-tok-123"), true);
  assert.equal(noteHoldsSecret("Kết nối postgres://admin:s3cret@db.example.com/app"), true);
  assert.equal(noteHoldsSecret("Key github_pat_11ABCDEF0123456789_xyz"), true);

  // addToMemory filters secrets automatically
  const cleanChange = addToMemory(root, ["PASSWORD=123456", "Luôn dùng Node.js LTS"]);
  assert.ok(cleanChange);
  assert.doesNotMatch(cleanChange.content ?? "", /PASSWORD/);
  assert.match(cleanChange.content ?? "", /Luôn dùng Node\.js LTS/);
  fs.mkdirSync(path.join(root, ".vibecode"), { recursive: true });
  fs.writeFileSync(path.join(root, MEMORY_PATH), cleanChange.content ?? "");

  // Repeated rule in same direction picks latest wording
  const suggestion = detectRepeatedUserRule(root, [
    "Sửa tệp này, đừng dùng npm nhé.",
    "Tạo thêm trang chủ.",
    "Nhớ dùng pnpm thay vì npm trong dự án này.",
  ]);
  assert.ok(suggestion);
  assert.equal(suggestion.source, "chat");
  assert.deepEqual(suggestion.notes, ["Nhớ dùng pnpm thay vì npm trong dự án này."]);

  // Dismissed hash suppresses suggestion
  const dismissed = new Set([memoryNoteHash("Nhớ dùng pnpm thay vì npm trong dự án này.")]);
  assert.equal(
    detectRepeatedUserRule(
      root,
      ["Đừng dùng npm.", "Nhớ dùng pnpm thay vì npm trong dự án này."],
      dismissed,
    ),
    null,
  );

  // Already-saved note in .vibecode/memory.md is filtered out
  assert.deepEqual(filterMemoryCandidates(root, ["Luôn dùng Node.js LTS."]), []);

  // Opposite-polarity flip ("luôn dùng tailwind" -> "đừng dùng tailwind") is NOT suggested
  assert.equal(
    detectRepeatedUserRule(root, [
      "Luôn dùng tailwind cho mọi trang.",
      "Đừng dùng tailwind cho mọi trang.",
    ]),
    null,
  );

  // Serialization & formatLearned fallback
  const roundtrip = parseMemorySuggestion(serializeMemorySuggestion(suggestion));
  assert.deepEqual(roundtrip, suggestion);
  assert.equal(
    parseMemorySuggestion({ id: "1", source: "team", notes: ["PASSWORD=secret123"] }),
    undefined,
  );

  const learnedText = formatLearned([
    "Dùng cổng 8080",
    "dùng cổng 8080.",
    "API_KEY=123456",
    "Import có đuôi .ts",
  ]);
  assert.match(learnedText, /\*\*Điều nên nhớ về dự án:\*\*/);
  assert.match(learnedText, /- Dùng cổng 8080\n- Import có đuôi \.ts$/);
  assert.doesNotMatch(learnedText, /API_KEY/);
  assert.equal(formatLearned(["PASSWORD=abc"]), "");
});

test("usage & api-backend: exact per-model pricing, formatting, serialization, and multi-call accumulation", async (t) => {
  assert.match(MODEL_PRICES_REVIEWED, /^\d{4}-\d{2}-\d{2}$/);

  const sum = addAgentUsage(
    { inputTokens: 1_000, outputTokens: 200, cachedInputTokens: 400 },
    { inputTokens: 2_200, outputTokens: 640, cachedInputTokens: 600 },
  );
  assert.deepEqual(sum, { inputTokens: 3_200, outputTokens: 840, cachedInputTokens: 1_000 });

  // Exact model match + date suffix allowed; unknown model or custom/local returns null
  const cost = estimateApiCostUsd("claude", "claude-sonnet-5-6-20261022", {
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    cachedInputTokens: 500_000,
  });
  // uncached 500k * $2/1M ($1.00) + cached 500k * $0.10/1M ($0.05) + out 100k * $10/1M ($1.00) = $2.05
  assert.ok(cost !== null && Math.abs(cost - 2.05) < 1e-9);
  assert.equal(estimateApiCostUsd("openai", "gpt-5-unknown", { inputTokens: 1000, outputTokens: 500 }), null);
  assert.equal(estimateApiCostUsd("custom", "gpt-6-luna", { inputTokens: 1000, outputTokens: 500 }), null);
  assert.equal(
    estimateApiCostUsd("openai", "gpt-6-luna", { inputTokens: 1000, outputTokens: 500, local: true }),
    null,
  );

  // Formatting across API, sub-millicent API, local Ollama, CLI, and Team multi-call
  assert.equal(
    formatMessageUsage({ source: "api", inputTokens: 3_200, outputTokens: 840, costUsd: 0.012 }, "vi"),
    "3,2k vào · 840 ra · ~$0.01",
  );
  assert.equal(
    formatMessageUsage({ source: "api", inputTokens: 200, outputTokens: 50, costUsd: 0.0001 }, "vi"),
    "200 vào · 50 ra · < $0.001",
  );
  assert.equal(
    formatMessageUsage({ source: "local", inputTokens: 1_500, outputTokens: 400 }, "vi"),
    "1,9k token · qua máy chủ trên máy này",
  );
  assert.equal(formatMessageUsage({ source: "local", inputTokens: 0, outputTokens: 0 }, "vi"), "Qua máy chủ trên máy này");
  assert.equal(
    formatMessageUsage({ source: "cli", label: "Claude Code", inputTokens: 4_500, outputTokens: 710 }, "vi"),
    "Claude Code · 4,5k vào · 710 ra",
  );
  assert.equal(
    formatMessageUsage({ source: "api", calls: 6, inputTokens: 18_400, outputTokens: 3_100, costUsd: 0.04 }, "vi"),
    "6 lượt gọi · 18,4k vào · 3,1k ra · phần API key: ~$0.04",
  );
  assert.equal(
    formatMessageUsage({ source: "cli", calls: 3, inputTokens: 5_000, outputTokens: 900 }, "vi"),
    "3 lượt gọi · 5k vào · 900 ra",
  );

  // Storage validation
  const validUsage = { source: "api" as const, inputTokens: 500, outputTokens: 120, costUsd: 0.002 };
  assert.deepEqual(parseMessageUsage(serializeMessageUsage(validUsage)), validUsage);
  assert.equal(parseMessageUsage({ source: "api", inputTokens: -5 }), undefined);
  assert.equal(parseMessageUsage({ source: "unknown", inputTokens: 10 }), undefined);

  // createApiBackend sums usage across <vibe-read> round-trips and computes costUsd once
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-apib-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, "extra.ts"), "export const x = 1;\n");

  let callCount = 0;
  const sse = (frames: object[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        const enc = new TextEncoder();
        for (const f of frames) c.enqueue(enc.encode(`data: ${JSON.stringify(f)}\n\n`));
        c.close();
      },
    });
  const backend = createApiBackend({
    provider: "openai",
    getKey: async () => "sk-test",
    fetchImpl: async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          sse([
            { choices: [{ delta: { content: '<vibe-read path="extra.ts"/>' }, finish_reason: "stop" }] },
            { choices: [], usage: { prompt_tokens: 1_000, completion_tokens: 100 } },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        sse([
          { choices: [{ delta: { content: "Đã đọc xong." }, finish_reason: "stop" }] },
          { choices: [], usage: { prompt_tokens: 2_000, completion_tokens: 300 } },
        ]),
        { status: 200 },
      );
    },
  });

  const res = await backend.run(
    {
      cwd,
      access: "read",
      model: "gpt-6-luna",
      instructions: "Read files.",
      prompt: "Check project",
      timeoutMs: 10_000,
      signal: new AbortController().signal,
    },
    () => {},
  );
  assert.equal(res.status, "ok");
  assert.equal(callCount, 2);
  assert.deepEqual(res.usage, { inputTokens: 3_000, outputTokens: 400 });
  assert.ok(typeof res.costUsd === "number" && res.costUsd > 0);
});

test("workflows: resolveSafeWorkflowFile rejects untrusted projects, junctions, and reserved slugs", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-wfsafe-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-wfout-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const safePath = resolveSafeWorkflowFile({ projectRoot: root, projectTrusted: true }, "project", "kiem-tra");
  assert.equal(safePath, path.join(root, PROJECT_WORKFLOWS_DIR, "kiem-tra.md"));

  assert.throws(() => resolveSafeWorkflowFile({ projectRoot: root, projectTrusted: false }, "project", "kiem-tra"));
  assert.throws(() => resolveSafeWorkflowFile({ projectRoot: root, projectTrusted: true }, "project", "remember"));

  fs.mkdirSync(path.join(root, ".vibecode"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, PROJECT_WORKFLOWS_DIR), "junction");
  assert.throws(() => resolveSafeWorkflowFile({ projectRoot: root, projectTrusted: true }, "project", "kiem-tra"));
});

test("workflows: 50 project workflows do not crowd out user workflows", (t) => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vb-wf-proj-"));
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-wf-user-"));
  t.after(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
    fs.rmSync(userDir, { recursive: true, force: true });
  });
  const projWfDir = path.join(projectRoot, PROJECT_WORKFLOWS_DIR);
  fs.mkdirSync(projWfDir, { recursive: true });
  for (let i = 1; i <= 50; i++) {
    fs.writeFileSync(path.join(projWfDir, `proj-${i}.md`), `# Project ${i}\nDo ${i}`);
  }
  fs.writeFileSync(path.join(userDir, "my-global.md"), "# Global\nGlobal body");
  const loaded = listWorkflows({ projectRoot, projectTrusted: true, userDir });
  assert.ok(loaded.some((w) => w.slug === "my-global" && w.scope === "user"));
});

test("workflows: YAML frontmatter metadata is stripped from prompt body while rawContent is still secret-scanned", (t) => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vb-wf-fm-"));
  t.after(() => fs.rmSync(projectRoot, { recursive: true, force: true }));
  const projWfDir = path.join(projectRoot, PROJECT_WORKFLOWS_DIR);
  fs.mkdirSync(projWfDir, { recursive: true });

  fs.writeFileSync(
    path.join(projWfDir, "cf-guard.md"),
    [
      "---",
      'title: "Cloudflare Worker Guard"',
      'triggers: ["cloudflare.config.ts", "d1"]',
      "mcp:",
      "  - docs-cf",
      "autoActivate: true",
      "---",
      "# Worker Rules",
      "Always use cf dev / cf deploy.",
    ].join("\n"),
  );

  const fakePat = ["github", "pat", "11ABCDEF0123456789_xyz"].join("_");
  fs.writeFileSync(
    path.join(projWfDir, "leaked-header.md"),
    `---\ntitle: "${fakePat}"\n---\n# Clean Body\nSafe instructions.`,
  );

  const loaded = listWorkflows({ projectRoot, projectTrusted: true });
  const cfGuard = loaded.find((w) => w.slug === "cf-guard");
  assert.ok(cfGuard);
  assert.equal(cfGuard.title, "Cloudflare Worker Guard");
  assert.deepEqual(cfGuard.triggers, ["cloudflare.config.ts", "d1"]);
  assert.deepEqual(cfGuard.mcp, ["docs-cf"]);
  assert.equal(cfGuard.autoActivate, true);
  assert.doesNotMatch(cfGuard.body, /autoActivate:/);
  assert.match(buildWorkflowTurnPrompt(cfGuard, ""), /Always use cf dev/);
  assert.doesNotMatch(buildWorkflowTurnPrompt(cfGuard, ""), /triggers:/);

  const leakedHeader = loaded.find((w) => w.slug === "leaked-header");
  assert.ok(leakedHeader);
  assert.throws(() => buildWorkflowTurnPrompt(leakedHeader, ""), /khóa bí mật/);
  assert.equal(parseWorkflowFrontmatter("Plain markdown").frontmatter.autoActivate, false);
});

test("usage: Claude prices follow the official model names and the length of the prompt", () => {
  const million = (model: string) => estimateApiCostUsd("claude", model, { inputTokens: 1_000_000, outputTokens: 1_000_000 });
  for (const [model, usd] of [
    ["claude-fable-5-2", 48], ["claude-fable-5-1", 60], ["claude-fable-5", 60],
    ["claude-opus-5-6", 24], ["claude-opus-5", 30], ["claude-opus-4-8", 30], ["claude-opus-4-7", 30],
    ["claude-sonnet-5-6", 12], ["claude-sonnet-5", 12], ["claude-haiku-5-5", 3],
  ] as const) {
    assert.equal(million(model), usd, model);
  }
  assert.equal(million("claude-fable-5-6"), null, "no such model");

  const haiku = (inputTokens: number, cachedInputTokens = 0) =>
    estimateApiCostUsd("claude", "claude-haiku-5-5", { inputTokens, cachedInputTokens, outputTokens: 10_000 }) ?? 0;
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(haiku(100_000), 0.015);
  near(haiku(200_000), 0.125);
  // The cached part counts for the length.
  near(haiku(200_000, 150_000), 0.0575);
});
