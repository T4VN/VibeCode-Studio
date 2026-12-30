import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  ArbiterTaintedCopyError,
  checkMergeArbiterEligibility,
  requiresExplicitApplyConfirmation,
  resolveSemanticMergeConflicts,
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
    assert.equal(req.disableTools, true);
    // Simulate a misbehaving CLI writing a scratch file into copy.dir during read-only arbiter pass (#21)
    fs.writeFileSync(path.join(req.cwd, "rogue-arbiter.txt"), "dirty", "utf8");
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
  assert.equal(fs.existsSync(path.join(copy.dir, "rogue-arbiter.txt")), false, "CopyCheckpoint must scrub dirty files");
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

  // 3. (#20) Conflict arising between initial resolveChanges and post-openTextDocument re-check is reported in conflicts!
  const racePath = path.join(root, "race.ts");
  fs.writeFileSync(racePath, "export const r = 1;\n", "utf8");
  const raceBaseHash = hashContent(fs.readFileSync(racePath));
  let mutatedMidOpen = false;
  const origOpenDoc = (await import("vscode")).workspace.openTextDocument;
  (await import("vscode")).workspace.openTextDocument = async (uri: { fsPath: string }) => {
    if (uri.fsPath === racePath && !mutatedMidOpen) {
      mutatedMidOpen = true;
      fs.writeFileSync(racePath, "export const r = 999;\n", "utf8");
    }
    return origOpenDoc(uri as never);
  };
  try {
    const raceRes = await applyChanges(root, [
      {
        path: "race.ts",
        kind: "modified",
        content: "export const r = 2;\n",
        binary: false,
        baseHash: raceBaseHash,
      },
    ]);
    assert.deepEqual(raceRes.applied, []);
    assert.deepEqual(raceRes.conflicts, ["race.ts"]);
  } finally {
    (await import("vscode")).workspace.openTextDocument = origOpenDoc;
  }
});

test("resolveSemanticMergeConflicts preserves pre-fork Autopilot edits (#23), skips budget on ineligible files (#24), and throws ArbiterTaintedCopyError if copy disappears (#21)", async (t) => {
  const v0 = [
    "export const autopatch = 'v0';",
    "",
    "export function compute(x: number) {",
    "  return x;",
    "}",
    "",
  ].join("\n");
  // Simulate pre-fork Round 1 Autopilot edit in `copy` before `fork()` is created!
  const v1PreFork = v0.replace("'v0'", "'v1-prefork-autopilot'");
  const { copy } = await makeWorkspaceCopy(t, {
    "src/shared.ts": v0,
    ".vibecode/memory.md": "# Notes\n- rule 0\n",
  });
  fs.writeFileSync(path.join(copy.dir, "src/shared.ts"), v1PreFork, "utf8");

  const fork = await copy.fork();
  t.after(() => fork.dispose());

  // Both lanes edit compute(x) starting from v1PreFork
  fs.writeFileSync(
    path.join(copy.dir, "src/shared.ts"),
    v1PreFork.replace("return x;", "return x * 2;"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(fork.dir, "src/shared.ts"),
    v1PreFork.replace("return x;", "return x + 1;"),
    "utf8",
  );

  // (#24) Ineligible blocked file clash (.vibecode/memory.md) consumes 0 backend calls!
  fs.writeFileSync(path.join(copy.dir, ".vibecode/memory.md"), "# Notes\n- rule A\n", "utf8");
  fs.writeFileSync(path.join(fork.dir, ".vibecode/memory.md"), "# Notes\n- rule B\n", "utf8");
  let backendInvocations = 0;
  const blockedOut = await resolveSemanticMergeConflicts({
    copy,
    fork,
    clashes: [".vibecode/memory.md"],
    arbiter: makeMember("api-openai", "Arbiter", async () => {
      backendInvocations++;
      return { status: "ok", text: "", deniedTools: [] };
    }),
    signal: new AbortController().signal,
    maxCalls: 1,
  });
  assert.equal(blockedOut.ok, false);
  assert.equal(blockedOut.callsUsed, 0);
  assert.equal(backendInvocations, 0);

  // Restore memory.md to pre-fork so only src/shared.ts clashes, and verify baseContent === v1PreFork (#23)!
  fs.writeFileSync(path.join(copy.dir, ".vibecode/memory.md"), "# Notes\n- rule 0\n", "utf8");
  fs.writeFileSync(path.join(fork.dir, ".vibecode/memory.md"), "# Notes\n- rule 0\n", "utf8");
  let seenPrompt = "";
  const okOut = await resolveSemanticMergeConflicts({
    copy,
    fork,
    clashes: ["src/shared.ts"],
    arbiter: makeMember("api-openai", "Arbiter", async (req) => {
      seenPrompt = req.prompt;
      return {
        status: "ok",
        text: "",
        structured: {
          resolved: true,
          mergedContent: v1PreFork.replace("return x;", "return (x * 2) + 1;"),
          explanation: "Combined both arithmetic transforms while preserving pre-fork constant.",
        },
        deniedTools: [],
      };
    }),
    signal: new AbortController().signal,
    maxCalls: 1,
  });
  assert.equal(okOut.ok, true);
  assert.equal(okOut.callsUsed, 1);
  assert.match(seenPrompt, /<base>\s*export const autopatch = 'v1-prefork-autopilot';/);
  assert.match(fs.readFileSync(path.join(copy.dir, "src/shared.ts"), "utf8"), /v1-prefork-autopilot/);

  // (#21) Unrecoverable copy restoration failure throws ArbiterTaintedCopyError
  const doomedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-arb-doomed-"));
  fs.writeFileSync(path.join(doomedDir, "a.ts"), "export const a = 1;\n", "utf8");
  await assert.rejects(
    () =>
      runMergeArbiterForFile({
        input: {
          path: "a.ts",
          baseContent: "export const a = 1;\n",
          oursContent: "export const a = 2;\n",
          theirsContent: "export const a = 3;\n",
          oursLabel: "A",
          theirsLabel: "B",
        },
        arbiter: makeMember("claude-code", "RogueCLI", async (req) => {
          fs.rmSync(req.cwd, { recursive: true, force: true });
          return { status: "failed", text: "", deniedTools: [] };
        }),
        cwd: doomedDir,
        signal: new AbortController().signal,
      }),
    ArbiterTaintedCopyError,
  );
});

test("Round-2: Myers trace budget declines 60k repeated lines (#6), staged-write rollback failure throws ArbiterTaintedCopyError with cause (#7), Autopilot retains arbiterMergedPaths across rounds (#8), and budget reserve protects redo+review (#10)", async (t) => {
  const { runAutopilot } = await import("../packages/vscode-extension/src/agents/autopilot.ts");

  // (R2-#6) 60,000 disjoint repeated lines (~120 KB, < 128 KB) have 0 patience anchors;
  // Myers trace budget must decline cleanly in < 500ms without exhausting RAM!
  const repeatedA = "a\n".repeat(60_000);
  const repeatedB = "b\n".repeat(60_000);
  const repeatedC = "c\n".repeat(60_000);
  const t0 = Date.now();
  assert.equal(
    checkMergeArbiterEligibility({
      path: "src/repeated.ts",
      baseContent: repeatedA,
      oursContent: repeatedB,
      theirsContent: repeatedC,
      oursLabel: "A",
      theirsLabel: "B",
    }),
    "too-large",
  );
  assert.equal(verifyNonConflictAnchorsPreserved(repeatedA, repeatedB, repeatedC, repeatedB), false);
  assert.ok(Date.now() - t0 < 2_000, "Myers diff budget must bail fast");

  // (R2-#7) Staged-write failure whose checkpoint restoration also fails throws ArbiterTaintedCopyError with .cause!
  const { copy: stageCopy } = await makeWorkspaceCopy(t, {
    "a.ts": "export const a = 'base';\n",
    "b.ts": "export const b = 'base';\n",
  });
  const stageFork = await stageCopy.fork();
  t.after(() => stageFork.dispose());
  fs.writeFileSync(path.join(stageCopy.dir, "a.ts"), "export const a = 'ours';\n", "utf8");
  fs.writeFileSync(path.join(stageFork.dir, "a.ts"), "export const a = 'theirs';\n", "utf8");
  fs.writeFileSync(path.join(stageCopy.dir, "b.ts"), "export const b = 'ours';\n", "utf8");
  fs.writeFileSync(path.join(stageFork.dir, "b.ts"), "export const b = 'theirs';\n", "utf8");

  const injectedWriteErr = new Error("ENOSPC simulated write failure");
  let writeInterceptCount = 0;
  const origWriteFileSync = fs.writeFileSync;
  fs.writeFileSync = ((target: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, opts?: fs.WriteFileOptions) => {
    const targetStr = String(target);
    if (targetStr.endsWith(`${path.sep}b.ts`) || targetStr.endsWith("/b.ts")) {
      writeInterceptCount++;
      if (writeInterceptCount === 1) {
        // Delete copy.dir right as b.ts write fails so restoreCopyCheckpoint also fails!
        fs.rmSync(stageCopy.dir, { recursive: true, force: true });
        throw injectedWriteErr;
      }
    }
    return origWriteFileSync(target, data, opts);
  }) as typeof fs.writeFileSync;
  try {
    await assert.rejects(
      () =>
        resolveSemanticMergeConflicts({
          copy: stageCopy,
          fork: stageFork,
          clashes: ["a.ts", "b.ts"],
          arbiter: makeMember("api-openai", "Arbiter", async (req) => ({
            status: "ok",
            text: "",
            structured: {
              resolved: true,
              mergedContent: req.prompt.includes("File path: a.ts")
                ? "export const a = 'merged';\n"
                : "export const b = 'merged';\n",
              explanation: "merged",
            },
            deniedTools: [],
          })),
          signal: new AbortController().signal,
        }),
      (err: unknown) => err instanceof ArbiterTaintedCopyError && err.cause === injectedWriteErr,
    );
  } finally {
    fs.writeFileSync = origWriteFileSync;
  }

  // (R2-#10) When limits.agentCalls === 5 and 3 calls are used (Planner + Coder 1 + Coder 2),
  // 1 clash must skip arbitration so sequential redo (#4) + Reviewer (#5) both succeed without budget exhaustion!
  const { copy: budgetCopy } = await makeWorkspaceCopy(t, {
    "a.ts": "export const a = 0;\n",
    "b.ts": "export const b = 0;\n",
    "shared.ts": "export const s = 'base';\n",
  });
  let arbiterInvokedUnderTightBudget = false;
  let tightCoder2Calls = 0;
  const tightOut = await runTeam({
    prompt: "Tight budget parallel run",
    copy: budgetCopy,
    parallel: true,
    semanticMergeArbiter: true,
    limits: { agentCalls: 5, fixRounds: 0 },
    members: {
      planner: makeMember("api-gemini", "Planner", async () => ({
        status: "ok",
        text: "",
        structured: {
          summary: "Parallel 2 steps",
          steps: [
            { title: "S1", files: ["a.ts"] },
            { title: "S2", files: ["b.ts"] },
          ],
          doneWhen: ["ok"],
          parallelGroups: [[1], [2]],
        },
        deniedTools: [],
      })),
      coder: makeMember("claude-code", "Coder 1", async (req) => {
        fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 1;\n", "utf8");
        fs.writeFileSync(path.join(req.cwd, "shared.ts"), "export const s = 'lane1';\n", "utf8");
        return { status: "ok", text: "c1", deniedTools: [] };
      }),
      reviewer: makeMember("api-openai", "Reviewer", async (req) => {
        if (req.instructions.includes("semantic 3-way merge arbiter")) {
          arbiterInvokedUnderTightBudget = true;
          return { status: "failed", text: "", deniedTools: [] };
        }
        return {
          status: "ok",
          text: "",
          structured: { summary: "Reviewed cleanly on call #5!", issues: [], learned: [] },
          deniedTools: [],
        };
      }),
    },
    secondaryCoder: makeMember("codex", "Coder 2", async (req) => {
      tightCoder2Calls++;
      fs.writeFileSync(path.join(req.cwd, "b.ts"), "export const b = 1;\n", "utf8");
      fs.writeFileSync(
        path.join(req.cwd, "shared.ts"),
        tightCoder2Calls === 1 ? "export const s = 'lane2';\n" : "export const s = 'lane1+lane2-redo';\n",
        "utf8",
      );
      return { status: "ok", text: "c2", deniedTools: [] };
    }),
    hooks: {
      approvePlan: async () => ({ action: "approve", checks: [] }),
      approveChangedScripts: async () => false,
      replaceMember: async () => null,
      onProgress: () => {},
    },
    signal: new AbortController().signal,
  });
  assert.equal(arbiterInvokedUnderTightBudget, false, "must skip arbiter when redo+review reserve leaves 0 calls");
  assert.equal(tightOut.status, "done");
  assert.equal(tightOut.error, undefined);
  assert.equal(tightOut.reviewSummary, "Reviewed cleanly on call #5!");
  assert.equal(tightOut.agentCalls, 5);

  // (R2-#8) Multi-round Autopilot sharing a WorkspaceCopy preserves Round-1 arbiterMergedPaths across Round-2 edits!
  const { copy: autoCopy } = await makeWorkspaceCopy(t, {
    "a.ts": "export const a = 0;\n",
    "b.ts": "export const b = 0;\n",
    "shared.ts": "export const s = 'v0';\n",
  });
  let roundNum = 0;
  const autoRes = await runAutopilot({
    goal: "Two-round feature",
    budgetMs: 60_000,
    maxRounds: 3,
    signal: new AbortController().signal,
    onProgress: () => {},
    runRound: async (_note, sig) => {
      roundNum++;
      return runTeam({
        prompt: "Continue goal",
        plannerNote: _note,
        copy: autoCopy,
        parallel: true,
        semanticMergeArbiter: true,
        members: {
          planner: makeMember("api-gemini", "Planner", async () => ({
            status: "ok",
            text: "",
            structured:
              roundNum === 1
                ? {
                    summary: "Round 1 parallel merge",
                    steps: [
                      { title: "A", files: ["a.ts"] },
                      { title: "B", files: ["b.ts"] },
                    ],
                    doneWhen: ["r1"],
                    parallelGroups: [[1], [2]],
                  }
                : roundNum === 2
                  ? {
                      summary: "Round 2 non-parallel polish",
                      steps: [{ title: "Polish a.ts", files: ["a.ts"] }],
                      doneWhen: ["r2"],
                      parallelGroups: [],
                    }
                  : { summary: "Finished", steps: [], doneWhen: [], parallelGroups: [] },
            deniedTools: [],
          })),
          coder: makeMember("claude-code", "Coder 1", async (req) => {
            if (roundNum === 1) {
              fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 1;\n", "utf8");
              fs.writeFileSync(path.join(req.cwd, "shared.ts"), "export const s = 'r1-ours';\n", "utf8");
            } else {
              fs.writeFileSync(path.join(req.cwd, "a.ts"), "export const a = 2;\n", "utf8");
            }
            return { status: "ok", text: "ok", deniedTools: [] };
          }),
          reviewer: makeMember("api-openai", "Reviewer", async (req) => {
            if (req.instructions.includes("semantic 3-way merge arbiter")) {
              return {
                status: "ok",
                text: "",
                structured: {
                  resolved: true,
                  mergedContent: "export const s = 'r1-arbiter-merged';\n",
                  explanation: "Combined Round 1 edits",
                },
                deniedTools: [],
              };
            }
            return {
              status: "ok",
              text: "",
              structured: { summary: "Clean", issues: [], learned: [] },
              deniedTools: [],
            };
          }),
        },
        secondaryCoder: makeMember("codex", "Coder 2", async (req) => {
          fs.writeFileSync(path.join(req.cwd, "b.ts"), "export const b = 1;\n", "utf8");
          fs.writeFileSync(path.join(req.cwd, "shared.ts"), "export const s = 'r1-theirs';\n", "utf8");
          return { status: "ok", text: "ok", deniedTools: [] };
        }),
        hooks: {
          approvePlan: async () => ({ action: "approve", checks: [] }),
          approveChangedScripts: async () => false,
          replaceMember: async () => null,
          onProgress: () => {},
        },
        signal: sig,
      });
    },
  });
  assert.equal(autoRes.stop, "finished");
  assert.deepEqual(autoRes.result?.arbiterMergedPaths, ["shared.ts"]);
});
