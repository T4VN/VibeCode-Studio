import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  checkMergeArbiterEligibility,
  requiresExplicitApplyConfirmation,
  runMergeArbiterForFile,
  verifyNonConflictAnchorsPreserved,
} from "../packages/vscode-extension/src/agents/merge-arbiter.ts";
import { runTeam, type TeamMember } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import type { AgentBackend, AgentId, AgentResult, AgentRunRequest } from "../packages/vscode-extension/src/agents/types.ts";
import { hashContent, WorkspaceCopy, type FileChange } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

async function makeWorkspaceCopy(
  t: TestContext,
  files: Record<string, string>,
): Promise<{ readonly root: string; readonly copy: WorkspaceCopy }> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-arb-ws-"));
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-arb-copies-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  const copy = await WorkspaceCopy.create({ root, baseDir });
  t.after(async () => {
    await copy.dispose();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    fs.rmSync(baseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return { root, copy };
}

function makeMember(
  id: AgentId,
  label: string,
  handler: (req: AgentRunRequest) => Promise<AgentResult>,
): TeamMember {
  const backend: AgentBackend = {
    id,
    label,
    isolateReads: false,
    run: (req) => handler(req),
  };
  return { backend };
}

test("Merge Arbiter eligibility & requiresExplicitApplyConfirmation enforce secret, alwaysAsks, size, and binary gates", () => {
  for (const blockedPath of [
    ".env",
    ".env.production",
    ".dev.vars",
    "AGENTS.md",
    "nested/CLAUDE.md",
    ".vibecode/memory.md",
    ".vibecode/hooks.json",
    ".vibecode/workflows/deploy.md",
    ".vibecode/evals/rag.eval.json",
    ".vibecode/specs/checkout/tasks.md",
    ".vscode/tasks.json",
    ".github/workflows/ci.yml",
  ]) {
    assert.equal(
      checkMergeArbiterEligibility({
        path: blockedPath,
        baseContent: "a\n",
        oursContent: "b\n",
        theirsContent: "c\n",
        oursLabel: "A",
        theirsLabel: "B",
      }),
      "blocked-file",
      blockedPath,
    );
    assert.equal(requiresExplicitApplyConfirmation(blockedPath), true, blockedPath);
  }

  assert.equal(requiresExplicitApplyConfirmation("src/shared.ts"), false);
  assert.equal(requiresExplicitApplyConfirmation("src\\shared.ts", ["src/shared.ts"]), true);

  assert.equal(
    checkMergeArbiterEligibility({
      path: "src/big.ts",
      baseContent: "x".repeat(130 * 1024),
      oursContent: "a",
      theirsContent: "b",
      oursLabel: "A",
      theirsLabel: "B",
    }),
    "too-large",
  );

  assert.equal(
    checkMergeArbiterEligibility({
      path: "src/config.ts",
      baseContent: "export const k = '';\n",
      oursContent: `export const k = "sk-ant-${"a1B2c3D4".repeat(6)}";\n`,
      theirsContent: "export const k = 'none';\n",
      oursLabel: "A",
      theirsLabel: "B",
    }),
    "secret-detected",
  );
});

test("verifyNonConflictAnchorsPreserved & runMergeArbiterForFile accept valid conflict resolution and reject anchor tampering or markers", async (t) => {
  const base = [
    "import { log } from './log.ts';",
    "",
    "export function header() {",
    "  return 'v0';",
    "}",
    "",
    "export function formatTitle(name: string) {",
    "  return name.trim();",
    "}",
    "",
    "export function footer() {",
    "  return 'end0';",
    "}",
    "",
  ].join("\n");

  // Coder 1 updates non-conflicting header() AND conflicting formatTitle()
  const ours = base
    .replace("return 'v0';", "return 'v1-from-ours';")
    .replace("return name.trim();", "return name.trim().toUpperCase();");

  // Coder 2 updates conflicting formatTitle() AND non-conflicting footer()
  const theirs = base
    .replace("return name.trim();", "return `[${name.trim()}]`;")
    .replace("return 'end0';", "return 'end2-from-theirs';");

  // Valid merge combines formatTitle() while keeping Coder 1's header() and Coder 2's footer() verbatim!
  const validMerged = base
    .replace("return 'v0';", "return 'v1-from-ours';")
    .replace("return name.trim();", "return `[${name.trim().toUpperCase()}]`;")
    .replace("return 'end0';", "return 'end2-from-theirs';");

  assert.equal(verifyNonConflictAnchorsPreserved(base, ours, theirs, validMerged), true);

  // Tampering with Coder 2's non-conflicting footer() or untouched import is rejected!
  const tamperedFooter = validMerged.replace("return 'end2-from-theirs';", "return 'hallucinated';");
  assert.equal(verifyNonConflictAnchorsPreserved(base, ours, theirs, tamperedFooter), false);
  const tamperedImport = validMerged.replace("./log.ts", "./other.ts");
  assert.equal(verifyNonConflictAnchorsPreserved(base, ours, theirs, tamperedImport), false);

  const { copy } = await makeWorkspaceCopy(t, { "src/title.ts": base });
  const okArbiter = makeMember("api-openai", "Arbiter", async (req) => {
    assert.equal(req.access, "read");
    assert.equal(req.commandPolicy?.mode, "off");
    return {
      status: "ok",
      text: "",
      structured: {
        resolved: true,
        mergedContent: validMerged,
        explanation: "Combined uppercase normalization with bracket wrapping.",
      },
      deniedTools: [],
    };
  });

  const mergedRes = await runMergeArbiterForFile({
    input: {
      path: "src/title.ts",
      baseContent: base,
      oursContent: ours,
      theirsContent: theirs,
      oursLabel: "Coder 1",
      theirsLabel: "Coder 2",
    },
    arbiter: okArbiter,
    cwd: copy.dir,
    signal: new AbortController().signal,
  });
  assert.equal(mergedRes.ok, true);
  if (mergedRes.ok) {
    assert.equal(mergedRes.content, validMerged);
  }

  // Leftover conflict markers are rejected.
  const markerArbiter = makeMember("api-openai", "MarkerArbiter", async () => ({
    status: "ok",
    text: "",
    structured: {
      resolved: true,
      mergedContent: `<<<<<<< ours\n${ours}\n=======\n${theirs}\n>>>>>>> theirs\n`,
      explanation: "left markers",
    },
    deniedTools: [],
  }));
  const markerRes = await runMergeArbiterForFile({
    input: {
      path: "src/title.ts",
      baseContent: base,
      oursContent: ours,
      theirsContent: theirs,
      oursLabel: "Coder 1",
      theirsLabel: "Coder 2",
    },
    arbiter: markerArbiter,
    cwd: copy.dir,
    signal: new AbortController().signal,
  });
  assert.equal(markerRes.ok, false);
  if (!markerRes.ok) assert.equal(markerRes.reason, "conflict-markers");
});

test("runTeam parallel coders: semanticMergeArbiter resolves overlapping shared file edit and tags arbiterMergedPaths", async (t) => {
  const sharedBase = [
    "export function greet(user: string) {",
    "  return user;",
    "}",
    "",
  ].join("\n");

  const { copy } = await makeWorkspaceCopy(t, {
    "a.ts": "export const a = 1;\n",
    "b.ts": "export const b = 1;\n",
    "shared.ts": sharedBase,
  });

  let coder2Calls = 0;
  const planner = makeMember("api-gemini", "Planner", async () => ({
    status: "ok",
    text: "",
    structured: {
      summary: "Parallel feature",
      steps: [
        { title: "Step 1", files: ["a.ts"] },
        { title: "Step 2", files: ["b.ts"] },
      ],
      doneWhen: ["both done"],
      parallelGroups: [[1], [2]],
    },
    deniedTools: [],
  }));
  const coder1 = makeMember("claude-code", "Coder 1", async (req) => {
    fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 2;\n", "utf8");
    fs.writeFileSync(
      path.join(req.cwd, "shared.ts"),
      sharedBase.replace("return user;", "return user.trim();"),
      "utf8",
    );
    return { status: "ok", text: "Done lane 1", deniedTools: [] };
  });
  const coder2 = makeMember("codex", "Coder 2", async (req) => {
    coder2Calls++;
    fs.writeFileSync(path.join(req.cwd, "b.ts"), "export const b = 2;\n", "utf8");
    fs.writeFileSync(
      path.join(req.cwd, "shared.ts"),
      sharedBase.replace("return user;", "return `Hello, ${user}`;"),
      "utf8",
    );
    return { status: "ok", text: "Done lane 2", deniedTools: [] };
  });
  const reviewer = makeMember("api-openai", "Reviewer & Arbiter", async (req) => {
    if (req.instructions.includes("semantic 3-way merge arbiter")) {
      return {
        status: "ok",
        text: "",
        structured: {
          resolved: true,
          mergedContent: sharedBase.replace("return user;", "return `Hello, ${user.trim()}`;"),
          explanation: "Trimmed user inside greeting template.",
        },
        deniedTools: [],
      };
    }
    return {
      status: "ok",
      text: "",
      structured: { summary: "All good", issues: [], learned: [] },
      deniedTools: [],
    };
  });

  const outcome = await runTeam({
    prompt: "Build both lanes",
    copy,
    parallel: true,
    semanticMergeArbiter: true,
    members: { planner, coder: coder1, reviewer },
    secondaryCoder: coder2,
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: [] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
    },
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "done");
  assert.equal(coder2Calls, 1, "Coder 2 must NOT be re-run sequentially when Merge Arbiter succeeds");
  assert.deepEqual(outcome.arbiterMergedPaths, ["shared.ts"]);
  const sharedChange = outcome.changes.find((c) => c.path === "shared.ts");
  assert.match(sharedChange?.content ?? "", /Hello, \$\{user\.trim\(\)\}/);
});

test("change-apply: autoAccept withholds arbiterMergedPaths & alwaysAsks, and 3-way conflict returns arbiterProposals without overwriting disk", async (t) => {
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          shortCircuit: true,
          url:
            "data:text/javascript," +
            encodeURIComponent(`
              import fs from "node:fs";
              export const Uri = { file: (fsPath) => ({ scheme: "file", fsPath }) };
              export class Range { constructor(s, e) { this.s = s; this.e = e; } }
              export class WorkspaceEdit {
                constructor() { this.ops = []; }
                replace(uri, _range, text) { this.ops.push({ kind: "replace", path: uri.fsPath, text }); }
                createFile(uri, opts) { this.ops.push({ kind: "create", path: uri.fsPath, bytes: opts.contents }); }
                deleteFile(uri) { this.ops.push({ kind: "delete", path: uri.fsPath }); }
              }
              export const workspace = {
                textDocuments: [],
                openTextDocument: async (uri) => ({
                  uri,
                  isDirty: false,
                  getText: () => fs.readFileSync(uri.fsPath, "utf8"),
                  positionAt: (n) => n,
                  save: async () => true,
                }),
                applyEdit: async (edit) => {
                  for (const op of edit.ops) {
                    if (op.kind === "replace") fs.writeFileSync(op.path, op.text, "utf8");
                    else if (op.kind === "create") fs.writeFileSync(op.path, Buffer.from(op.bytes));
                    else if (op.kind === "delete") fs.rmSync(op.path, { force: true });
                  }
                  return true;
                },
              };
              export const window = { showWarningMessage: async () => undefined };
            `),
        };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());

  const { applyChanges } = await import("../packages/vscode-extension/src/agents/change-apply.ts");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-ca-arb-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const baseText = "export const title = 'base';\n";
  fs.writeFileSync(path.join(root, "normal.ts"), "export const n = 1;\n", "utf8");
  fs.writeFileSync(path.join(root, "arbiter.ts"), baseText, "utf8");
  const normalHash = hashContent(fs.readFileSync(path.join(root, "normal.ts")));
  const arbiterHash = hashContent(fs.readFileSync(path.join(root, "arbiter.ts")));

  const changes: FileChange[] = [
    { path: "normal.ts", kind: "modified", content: "export const n = 2;\n", binary: false, baseHash: normalHash },
    { path: "arbiter.ts", kind: "modified", content: "export const title = 'ai';\n", binary: false, baseHash: arbiterHash },
  ];

  // 1. autoAccept writes normal.ts but withholds arbiter.ts into pendingConfirmation!
  const autoRes = await applyChanges(root, changes, {
    autoAccept: true,
    arbiterMergedPaths: ["arbiter.ts"],
  });
  assert.deepEqual(autoRes.applied, ["normal.ts"]);
  assert.deepEqual(autoRes.pendingConfirmation, ["arbiter.ts"]);
  assert.equal(fs.readFileSync(path.join(root, "arbiter.ts"), "utf8"), baseText);

  // 2. Simulate conflicting concurrent edit on disk -> applyChanges keeps disk intact and returns arbiterProposals!
  fs.writeFileSync(path.join(root, "arbiter.ts"), "export const title = 'disk-edit';\n", "utf8");
  const conflictRes = await applyChanges(
    root,
    [
      {
        path: "arbiter.ts",
        kind: "modified",
        content: "export const title = 'ai-edit';\n",
        baseContent: baseText,
        binary: false,
        baseHash: arbiterHash,
      },
    ],
    {
      mergeArbiter: async () => ({
        ok: true,
        content: "export const title = 'disk-edit + ai-edit';\n",
        explanation: "Combined both title edits.",
      }),
    },
  );
  assert.deepEqual(conflictRes.applied, []);
  assert.deepEqual(conflictRes.conflicts, ["arbiter.ts"]);
  assert.equal(conflictRes.arbiterProposals?.length, 1);
  assert.equal(conflictRes.arbiterProposals?.[0]?.content, "export const title = 'disk-edit + ai-edit';\n");
  assert.equal(fs.readFileSync(path.join(root, "arbiter.ts"), "utf8"), "export const title = 'disk-edit';\n");
});
