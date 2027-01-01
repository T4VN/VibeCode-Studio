import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { runLocalStrixSastScan } from "@vibecode/studio-ui";
import type { UndoEntry } from "../packages/vscode-extension/src/agents/change-apply.ts";
import { UndoStore, type SavedUndo } from "../packages/vscode-extension/src/agents/undo-store.ts";
import { hashContent } from "../packages/vscode-extension/src/agents/workspace-copy.ts";
import {
  buildCompactionSourceDigest,
  compactChatSession,
  KEEP_RECENT_TAIL_MESSAGES,
  MAX_COMPACT_SOURCE_CHARS,
  planChatCompaction,
  type CompactableChatSession,
  type CompactableMessage,
} from "../packages/vscode-extension/src/compact-chat.ts";

interface TestMsg extends CompactableMessage {
  id: string;
}

function createFakeChat(messages: TestMsg[]): CompactableChatSession<TestMsg> & {
  isBusy: boolean;
  status: string;
  pendingMeeting?: TestMsg;
  asking: number;
} {
  const undo = new Map<TestMsg, readonly UndoEntry[]>();
  const savedUndo = new Map<TestMsg, SavedUndo>();
  for (const m of messages) {
    if (m.savedUndo) savedUndo.set(m, m.savedUndo);
  }
  return {
    messages,
    isBusy: false,
    status: "seen",
    asking: 0,
    agentSession: { engine: "claude-code", id: "sess-abc-123" },
    undo,
    savedUndo,
    get pendingMeeting() {
      const last = this.messages.findLast((m) => Boolean(m.meeting));
      return last?.meeting?.state === "waiting" ? last : undefined;
    },
    appliedPaths(msg: TestMsg): ReadonlySet<string> {
      const disk = this.savedUndo.get(msg);
      const mem = this.undo.get(msg) ?? [];
      return new Set([
        ...(msg.applied ?? []),
        ...mem.map((e) => e.path),
        ...(disk?.entries.map((e) => e.path) ?? []),
        ...(disk?.skipped ?? []),
      ]);
    },
  };
}

test("/compact compacts 14 messages to 1 summary + 4 tail, resets agentSession & pins waiting Spec Meeting", async () => {
  const waitingMeetingMsg: TestMsg = {
    id: "m-meet",
    role: "assistant",
    text: "Spec Meeting synthesis waiting for user decision",
    meeting: { state: "waiting", round: 1 },
  };

  const msgs: TestMsg[] = [];
  for (let i = 1; i <= 13; i++) {
    if (i === 3) msgs.push(waitingMeetingMsg);
    msgs.push({
      id: `m-${i}`,
      role: i % 2 === 1 ? "user" : "assistant",
      text: i % 2 === 1 ? `User instruction #${i}` : `Assistant reply #${i}`,
    });
  }
  assert.equal(msgs.length, 14);

  const chat = createFakeChat(msgs);
  // Even when status === "asks" solely due to passive pendingMeeting, /compact is allowed and pins the meeting card!
  chat.status = "asks";

  const out = await compactChatSession({
    chat,
    lang: "en",
    createSummaryMessage: ({ text, compactedCount, applied, savedUndo }) => ({
      id: "summary-1",
      role: "assistant",
      text,
      compactedCount,
      ...(applied ? { applied } : {}),
      ...(savedUndo ? { savedUndo } : {}),
    }),
    summarizeFn: async () =>
      "**1. Goal**\n- Build booking flow\n**2. Decisions & Architecture**\n- Keep D1\n**3. Modified Files**\n- `src/booking.ts`\n**4. Next Steps**\n- Add tests",
  });

  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.usedFallback, false);
  // 14 total - 4 tail - 1 pinned waiting meeting = 9 archived messages
  assert.equal(out.compactedCount, 9);
  assert.equal(chat.agentSession, null, "resets CLI/ACP resume session");
  assert.equal(chat.messages.length, 1 + 1 + KEEP_RECENT_TAIL_MESSAGES);
  assert.equal(chat.messages[0].id, "summary-1");
  assert.equal(chat.messages[0].compactedCount, 9);
  assert.equal(chat.messages[1], waitingMeetingMsg, "waiting Spec Meeting preserved intact");
  assert.equal(chat.messages.at(-1)?.id, "m-13");
});

test("/compact preserves UndoStore disk blobs across UndoStore.prune() and restores original pre-chat files", async (t: TestContext) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-compact-undo-"));
  t.after(() => fs.rmSync(storageDir, { recursive: true, force: true }));
  const undoStore = new UndoStore(storageDir);

  const v0A = Buffer.from("export const a = 'original-v0';\n", "utf8");
  const v1A = Buffer.from("export const a = 'after-edit-1';\n", "utf8");
  const v2A = Buffer.from("export const a = 'after-edit-2';\n", "utf8");
  const v1B = Buffer.from("export const b = 'new-file';\n", "utf8");

  const entryTurn2: UndoEntry[] = [
    { path: "src/a.ts", before: v0A, afterHash: hashContent(v1A) },
  ];
  const entryTurn4: UndoEntry[] = [
    { path: "src/a.ts", before: v1A, afterHash: hashContent(v2A) },
    { path: "src/b.ts", before: null, afterHash: hashContent(v1B) },
  ];

  const saved2 = undoStore.save(entryTurn2)!;
  const saved4 = undoStore.save(entryTurn4)!;
  assert.ok(saved2 && saved4);

  const msgs: TestMsg[] = [
    { id: "1", role: "user", text: "Edit a.ts" },
    { id: "2", role: "assistant", text: "Edited a.ts once", applied: ["src/a.ts"], savedUndo: saved2 },
    { id: "3", role: "user", text: "Edit a.ts again and add b.ts" },
    { id: "4", role: "assistant", text: "Edited a.ts & added b.ts", applied: ["src/a.ts", "src/b.ts"], savedUndo: saved4 },
    { id: "5", role: "user", text: "Tail 1" },
    { id: "6", role: "assistant", text: "Tail 2" },
    { id: "7", role: "user", text: "Tail 3" },
    { id: "8", role: "assistant", text: "Tail 4" },
  ];

  const chat = createFakeChat(msgs);
  chat.undo.set(msgs[1], entryTurn2);
  chat.undo.set(msgs[3], entryTurn4);

  const out = await compactChatSession({
    chat,
    undoStore,
    createSummaryMessage: ({ text, compactedCount, applied, savedUndo }) => ({
      id: "sum-undo",
      role: "assistant",
      text,
      compactedCount,
      ...(applied ? { applied } : {}),
      ...(savedUndo ? { savedUndo } : {}),
    }),
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.usedFallback, true, "0-token deterministic fallback works offline");

  // Run UndoStore.prune() on the compacted chat -> must NOT delete v0A's blob on disk!
  undoStore.prune([{ updatedAt: Date.now(), messages: chat.messages, savedUndo: chat.savedUndo }]);

  const mergedDiskUndo = chat.savedUndo.get(out.summaryMessage);
  assert.ok(mergedDiskUndo);
  const loaded = undoStore.load(mergedDiskUndo);
  assert.deepEqual(loaded.lost, []);
  const restoredA = loaded.entries.find((e) => e.path === "src/a.ts");
  const restoredB = loaded.entries.find((e) => e.path === "src/b.ts");
  assert.ok(restoredA && restoredA.before);
  assert.equal(Buffer.from(restoredA.before).toString("utf8"), v0A.toString("utf8"), "chronological first before-state preserved");
  assert.equal(restoredA.afterHash, hashContent(v2A), "chronological last afterHash preserved");
  assert.ok(restoredB && restoredB.before === null, "added file keeps null before-state for clean deletion on Undo");
});

test("/compact enforces busy/short/unapplied guards and 2-way secret scrubbing", async () => {
  const shortChat = createFakeChat([
    { id: "1", role: "user", text: "Hi" },
    { id: "2", role: "assistant", text: "Hello" },
  ]);
  const shortPlan = planChatCompaction(shortChat);
  assert.equal(shortPlan.ok, false);
  if (!shortPlan.ok) assert.equal(shortPlan.reason, "too-short");

  const msgs: TestMsg[] = [
    {
      id: "1",
      role: "user",
      text: "My key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456\nDB_PASSWORD=topSecretValue999",
    },
    {
      id: "2",
      role: "assistant",
      text: 'Proposal:\n<vibe-file path="src/secret-code.ts">const HUGE = 1;</vibe-file>',
      files: [{ path: "src/secret-code.ts", content: "const HUGE = 1;" }],
      applied: [".env", "src/clean.ts"],
    },
    { id: "3", role: "user", text: "Turn 3" },
    { id: "4", role: "assistant", text: "Turn 4" },
    { id: "5", role: "user", text: "Turn 5" },
    { id: "6", role: "assistant", text: "Turn 6" },
    { id: "7", role: "user", text: "Turn 7" },
    { id: "8", role: "assistant", text: "Turn 8" },
  ];

  const busyChat = createFakeChat([...msgs]);
  busyChat.isBusy = true;
  assert.equal(planChatCompaction(busyChat).ok, false);

  const chat = createFakeChat([...msgs]);
  // Unapplied proposal in message #2 requires user confirmation; declining leaves chat intact
  const cancelled = await compactChatSession({
    chat,
    confirmCloseUnapplied: async () => false,
    createSummaryMessage: ({ text, compactedCount }) => ({ id: "s", role: "assistant", text, compactedCount }),
  });
  assert.equal(cancelled.ok, false);
  assert.equal(chat.messages.length, 8);

  // Confirming proceeds; verify prompt sent to AI has 0 secrets and 0 <vibe-file> bodies, and AI output is re-scrubbed
  let capturedPrompt = "";
  const ok = await compactChatSession({
    chat,
    lang: "vi",
    confirmCloseUnapplied: async () => true,
    createSummaryMessage: ({ text, compactedCount, applied }) => ({
      id: "s",
      role: "assistant",
      text,
      compactedCount,
      ...(applied ? { applied } : {}),
    }),
    summarizeFn: async (prompt) => {
      capturedPrompt = prompt;
      // Simulate misbehaving model trying to leak a token in its summary
      return "Tóm tắt sạch.\nAPI_TOKEN=superSecretLeak123456\nsk-proj-abcdefghijklmnopqrstuvwxyz123456";
    },
  });
  assert.equal(ok.ok, true);
  assert.doesNotMatch(capturedPrompt, /sk-ant-|topSecretValue999|const HUGE = 1|\.env/);
  assert.match(capturedPrompt, /src\/clean\.ts/);
  assert.doesNotMatch(chat.messages[0].text, /superSecretLeak123456|sk-proj-abcdef/);

  const srcPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/vscode-extension/src/compact-chat.ts");
  assert.deepEqual(
    runLocalStrixSastScan([{ path: "packages/vscode-extension/src/compact-chat.ts", content: fs.readFileSync(srcPath, "utf8") }]).findings,
    [],
  );
});

test("Round-3 /compact: permanently keeps earlier skipped paths and aborts cleanly on SavedUndo listChars overflow", async () => {
  const { mergeSavedUndos, mergeSavedUndosDetailed } = await import(
    "../packages/vscode-extension/src/compact-chat.ts"
  );
  // Major A: path in `skipped` on turn 1 stays skipped even if turn 2 has an intermediate baseline for it
  const merged = mergeSavedUndos([
    { entries: [{ path: "other.ts", beforeHash: "h0", beforeBytes: 10, afterHash: "h1" }], skipped: ["big.bin"] },
    { entries: [{ path: "big.bin", beforeHash: "h1", beforeBytes: 20, afterHash: "h2" }], skipped: [] },
  ]);
  assert.ok(merged);
  assert.deepEqual(merged.entries.map((e) => e.path), ["other.ts"]);
  assert.deepEqual(merged.skipped, ["big.bin"]);

  // Major B: overflow returns overflow: true and planChatCompaction aborts with reason "undo-limit" instead of dropping Undo
  const hugeEntries = Array.from({ length: 1_500 }, (_, i) => ({
    path: `src/nested/very-long-directory-name/file-${i}.ts`,
    beforeHash: "a".repeat(64),
    beforeBytes: 1024,
    afterHash: "b".repeat(64),
  }));
  const detailed = mergeSavedUndosDetailed([{ entries: hugeEntries, skipped: [] }]);
  assert.equal(detailed.overflow, true);
  assert.equal(detailed.savedUndo, null);

  const msgs: TestMsg[] = Array.from({ length: 7 }, (_, i) => ({
    id: `m-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    text: `Turn ${i}`,
  }));
  const chat = createFakeChat(msgs);
  chat.savedUndo.set(msgs[1]!, { entries: hugeEntries, skipped: [] });
  const planned = planChatCompaction(chat);
  assert.equal(planned.ok, false);
  if (!planned.ok) assert.equal(planned.reason, "undo-limit");
  assert.equal(chat.messages.length, 7);
  assert.ok(chat.savedUndo.has(msgs[1]!), "Original savedUndo must remain untouched on undo-limit abort");

  // Round-4 Major #3: diskUndo.skipped must block later intermediate RAM baselines even when turn 1 also had RAM undo for other files
  const msgsR4: TestMsg[] = Array.from({ length: 7 }, (_, i) => ({
    id: `r4-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    text: `Turn ${i}`,
  }));
  const chatR4 = createFakeChat(msgsR4);
  chatR4.undo.set(msgsR4[1]!, [{ path: "small.ts", before: Buffer.from("v0"), afterHash: hashContent(Buffer.from("v1")) }]);
  chatR4.savedUndo.set(msgsR4[1]!, {
    entries: [{ path: "small.ts", beforeHash: hashContent(Buffer.from("v0")), beforeBytes: 2, afterHash: hashContent(Buffer.from("v1")) }],
    skipped: ["large.bin"],
  });
  // Later turn has RAM undo for large.bin (an intermediate baseline after the skipped edit)
  chatR4.undo.set(msgsR4[2]!, [{ path: "large.bin", before: Buffer.from("intermediate"), afterHash: hashContent(Buffer.from("v2")) }]);
  const planR4 = planChatCompaction(chatR4);
  assert.equal(planR4.ok, true);
  if (!planR4.ok) return;
  assert.deepEqual(
    planR4.plan.mergedInMemoryUndo.map((e) => e.path),
    ["small.ts"],
    "Later RAM intermediate baseline for a previously skipped path must be excluded",
  );
  assert.deepEqual(planR4.plan.mergedSavedUndo?.skipped, ["large.bin"]);

  // Round-5: when UndoStore.save() returns null for turn 1 (e.g. >5 MiB), savedUndo marks path skipped
  // so turn 2's smaller saved edit to the same path cannot substitute an intermediate baseline after reload,
  // while RAM undo keeps the valid original baseline in memory.
  const msgsR5: TestMsg[] = Array.from({ length: 7 }, (_, i) => ({
    id: `r5-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    text: `Turn ${i}`,
  }));
  const chatR5 = createFakeChat(msgsR5);
  chatR5.undo.set(msgsR5[1]!, [{ path: "huge.dat", before: Buffer.from("orig-huge"), afterHash: hashContent(Buffer.from("v1")) }]);
  chatR5.undo.set(msgsR5[2]!, [{ path: "huge.dat", before: Buffer.from("v1"), afterHash: hashContent(Buffer.from("v2")) }]);
  chatR5.savedUndo.set(msgsR5[2]!, {
    entries: [{ path: "huge.dat", beforeHash: hashContent(Buffer.from("v1")), beforeBytes: 2, afterHash: hashContent(Buffer.from("v2")) }],
    skipped: [],
  });
  const planR5 = planChatCompaction(chatR5, {
    save: () => null,
    load: () => ({ entries: [], lost: [] }),
  });
  assert.equal(planR5.ok, true);
  if (!planR5.ok) return;
  assert.equal(planR5.plan.mergedInMemoryUndo.length, 1);
  assert.equal(Buffer.from(planR5.plan.mergedInMemoryUndo[0]!.before!).toString("utf8"), "orig-huge");
  assert.deepEqual(planR5.plan.mergedSavedUndo?.entries, []);
  assert.deepEqual(planR5.plan.mergedSavedUndo?.skipped, ["huge.dat"]);
});

test("/compact chronological disk+RAM Undo merge (#27), forgotten savedUndo authority (#28), 48k single-entry cap (#29), and mid-summarizer mutation guard (#30)", async (t: TestContext) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-compact-r1-"));
  t.after(() => fs.rmSync(storageDir, { recursive: true, force: true }));
  const undoStore = new UndoStore(storageDir);

  // (#27) Turn 2 has disk-only Undo (simulated post-restart: chat.undo has NO entry for msgs[1]),
  // while Turn 4 has in-memory Undo in chat.undo for the same file src/a.ts + new src/c.ts!
  const v0 = Buffer.from("export const a = 'disk-v0';\n", "utf8");
  const v1 = Buffer.from("export const a = 'after-disk-turn2';\n", "utf8");
  const v2 = Buffer.from("export const a = 'after-ram-turn4';\n", "utf8");
  const vc = Buffer.from("export const c = 1;\n", "utf8");
  const diskSavedTurn2 = undoStore.save([{ path: "src/a.ts", before: v0, afterHash: hashContent(v1) }])!;
  const forgottenDiskUndo = undoStore.save([{ path: "src/forgotten.ts", before: Buffer.from("old"), afterHash: "h" }])!;

  const msgs: TestMsg[] = [
    { id: "1", role: "user", text: "Turn 1" },
    { id: "2", role: "assistant", text: "Turn 2 (disk only)", applied: ["src/a.ts"], savedUndo: diskSavedTurn2 },
    // (#28) Message 3 carries stale msg.savedUndo property, but chat.savedUndo.delete(msg3) already forgot it!
    { id: "3", role: "assistant", text: "Turn 3 (forgotten undo)", savedUndo: forgottenDiskUndo },
    { id: "4", role: "assistant", text: "Turn 4 (in-memory only)", applied: ["src/a.ts", "src/c.ts"] },
    { id: "5", role: "user", text: "Tail 1" },
    { id: "6", role: "assistant", text: "Tail 2" },
    { id: "7", role: "user", text: "Tail 3" },
    { id: "8", role: "assistant", text: "Tail 4" },
  ];
  const chat = createFakeChat(msgs);
  // Simulate forgetUndo() having deleted msgs[2] from chat.savedUndo while msg.savedUndo property remained
  chat.savedUndo.delete(msgs[2]!);
  // Simulate post-restart Turn 2 (no RAM entry for msgs[1]) + current-session Turn 4 (RAM entry only for msgs[3])
  chat.undo.set(msgs[3]!, [
    { path: "src/a.ts", before: v1, afterHash: hashContent(v2) },
    { path: "src/c.ts", before: null, afterHash: hashContent(vc) },
  ]);

  const out = await compactChatSession({
    chat,
    undoStore,
    createSummaryMessage: ({ text, compactedCount, applied, savedUndo }) => ({
      id: "sum-r1",
      role: "system",
      text,
      compactedCount,
      ...(applied ? { applied } : {}),
      ...(savedUndo ? { savedUndo } : {}),
    }),
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;

  const memMerged = chat.undo.get(out.summaryMessage) ?? [];
  const memA = memMerged.find((e) => e.path === "src/a.ts");
  const memC = memMerged.find((e) => e.path === "src/c.ts");
  assert.ok(memA?.before);
  assert.equal(Buffer.from(memA.before).toString("utf8"), "export const a = 'disk-v0';\n", "must retain older disk-only before state in RAM");
  assert.equal(memA.afterHash, hashContent(v2), "must retain latest RAM afterHash");
  assert.ok(memC && memC.before === null);

  const diskMerged = chat.savedUndo.get(out.summaryMessage);
  assert.ok(diskMerged);
  assert.equal(
    diskMerged.entries.some((e) => e.path === "src/forgotten.ts"),
    false,
    "forgotten msg.savedUndo must NOT be revived (#28)",
  );

  // (#29) Single message with massive applied-files list never exceeds MAX_COMPACT_SOURCE_CHARS (48,000)
  const hugeApplied = Array.from({ length: 4_000 }, (_, idx) => `packages/module-${idx}/src/deeply/nested/component-${idx}.tsx`);
  const digest = buildCompactionSourceDigest([
    { id: "huge", role: "assistant", text: "Applied many files", applied: hugeApplied },
  ]);
  assert.ok(digest.length <= MAX_COMPACT_SOURCE_CHARS, `Expected <= ${MAX_COMPACT_SOURCE_CHARS}, got ${digest.length}`);

  // (#30) Intervening chat mutation while summarizeFn awaits aborts compaction cleanly without clobbering new messages
  const raceMsgs: TestMsg[] = Array.from({ length: 8 }, (_, idx) => ({
    id: `r-${idx}`,
    role: idx % 2 === 0 ? "user" : "assistant",
    text: `Msg ${idx}`,
  }));
  const raceChat = createFakeChat(raceMsgs);
  const raceOut = await compactChatSession({
    chat: raceChat,
    createSummaryMessage: ({ text, compactedCount }) => ({ id: "race-sum", role: "system", text, compactedCount }),
    summarizeFn: async () => {
      raceChat.messages.push({ id: "intervening-user", role: "user", text: "New message mid-compact!" });
      return "Stale summary";
    },
  });
  assert.equal(raceOut.ok, false);
  if (!raceOut.ok) assert.equal(raceOut.reason, "busy");
  assert.equal(raceChat.messages.at(-1)?.id, "intervening-user");
  assert.equal(raceChat.messages.length, 9);
});

test("Round-2 (#13, #14, #15, #17): missing intermediate before-blob afterHash refresh, Undo-map stale-plan rejection, compacted summary Undo button, and paused-Team roundtable consultation", async (t: TestContext) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-compact-r2-"));
  t.after(() => fs.rmSync(storageDir, { recursive: true, force: true }));
  const undoStore = new UndoStore(storageDir);

  // 1. (R2-#13) Two disk-only turns modify src/a.ts (v0 -> v1, then v1 -> v2).
  // Delete ONLY the redundant intermediate v1 before-blob on disk:
  // mergedInMemoryUndo must keep the earliest readable baseline v0 AND update afterHash to hash(v2)!
  const v0 = Buffer.from("export const a = 'v0-initial';\n", "utf8");
  const v1 = Buffer.from("export const a = 'v1-intermediate';\n", "utf8");
  const v2 = Buffer.from("export const a = 'v2-final';\n", "utf8");
  const savedTurn2 = undoStore.save([{ path: "src/a.ts", before: v0, afterHash: hashContent(v1) }])!;
  const savedTurn4 = undoStore.save([{ path: "src/a.ts", before: v1, afterHash: hashContent(v2) }])!;
  const v1BlobHash = savedTurn4.entries[0]!.beforeHash!;
  fs.rmSync(path.join(storageDir, "undo-files", v1BlobHash), { force: true });

  const r13Msgs: TestMsg[] = [
    { id: "1", role: "user", text: "Turn 1" },
    { id: "2", role: "assistant", text: "Turn 2", applied: ["src/a.ts"], savedUndo: savedTurn2 },
    { id: "3", role: "user", text: "Turn 3" },
    { id: "4", role: "assistant", text: "Turn 4", applied: ["src/a.ts"], savedUndo: savedTurn4 },
    { id: "5", role: "user", text: "Tail 1" },
    { id: "6", role: "assistant", text: "Tail 2" },
    { id: "7", role: "user", text: "Tail 3" },
    { id: "8", role: "assistant", text: "Tail 4" },
  ];
  const r13Chat = createFakeChat(r13Msgs);
  const r13Out = await compactChatSession({
    chat: r13Chat,
    undoStore,
    createSummaryMessage: ({ text, compactedCount, applied, savedUndo }) => ({
      id: "sum-r13",
      role: "system",
      text,
      compactedCount,
      ...(applied ? { applied } : {}),
      ...(savedUndo ? { savedUndo } : {}),
    }),
  });
  assert.equal(r13Out.ok, true);
  if (!r13Out.ok) return;
  const r13Mem = r13Chat.undo.get(r13Out.summaryMessage) ?? [];
  const r13Disk = r13Chat.savedUndo.get(r13Out.summaryMessage);
  assert.equal(r13Mem.length, 1);
  assert.equal(Buffer.from(r13Mem[0]!.before!).toString("utf8"), v0.toString("utf8"));
  assert.equal(r13Mem[0]!.afterHash, hashContent(v2), "R2-#13: in-memory afterHash must refresh to v2 from disk metadata");
  assert.equal(r13Disk?.entries[0]?.afterHash, hashContent(v2));

  // 2. (R2-#14) Mutating chat.undo or chat.savedUndo (Apply or Undo) during summarizeFn without replacing message objects rejects stale plan!
  const makeUndoRaceChat = () => {
    const m: TestMsg[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `u-${idx}`,
      role: idx % 2 === 0 ? "user" : "assistant",
      text: `Turn ${idx}`,
      ...(idx === 1 ? { applied: ["src/first.ts"] } : {}),
    }));
    const c = createFakeChat(m);
    const e1: UndoEntry[] = [{ path: "src/first.ts", before: v0, afterHash: hashContent(v1) }];
    c.undo.set(m[1]!, e1);
    c.savedUndo.set(m[1]!, undoStore.save(e1)!);
    return { chat: c, msgs: m };
  };

  // 2a. Concurrent Apply adds a second file's Undo record mid-summarization -> rejected as busy, new Undo record preserved
  const applyRace = makeUndoRaceChat();
  const applyRaceOut = await compactChatSession({
    chat: applyRace.chat,
    undoStore,
    createSummaryMessage: ({ text, compactedCount }) => ({ id: "s-apply", role: "system", text, compactedCount }),
    summarizeFn: async () => {
      const updatedEntries: UndoEntry[] = [
        ...(applyRace.chat.undo.get(applyRace.msgs[1]!) ?? []),
        { path: "src/second.ts", before: null, afterHash: hashContent(v2) },
      ];
      applyRace.chat.undo.set(applyRace.msgs[1]!, updatedEntries);
      applyRace.chat.savedUndo.set(applyRace.msgs[1]!, undoStore.save(updatedEntries)!);
      return "Summary after concurrent Apply";
    },
  });
  assert.equal(applyRaceOut.ok, false);
  if (!applyRaceOut.ok) assert.equal(applyRaceOut.reason, "busy");
  assert.equal(
    applyRace.chat.undo.get(applyRace.msgs[1]!)?.some((e) => e.path === "src/second.ts"),
    true,
    "R2-#14: concurrent Apply Undo records must never be overwritten by stale compaction",
  );

  // 2b. Concurrent Undo removes Undo records mid-summarization -> rejected as busy, undone records NOT revived
  const undoRace = makeUndoRaceChat();
  const undoRaceOut = await compactChatSession({
    chat: undoRace.chat,
    undoStore,
    createSummaryMessage: ({ text, compactedCount }) => ({ id: "s-undo", role: "system", text, compactedCount }),
    summarizeFn: async () => {
      undoRace.chat.undo.delete(undoRace.msgs[1]!);
      undoRace.chat.savedUndo.delete(undoRace.msgs[1]!);
      delete undoRace.msgs[1]!.applied;
      return "Summary after concurrent Undo";
    },
  });
  assert.equal(undoRaceOut.ok, false);
  if (!undoRaceOut.ok) assert.equal(undoRaceOut.reason, "busy");
  assert.equal(undoRace.chat.undo.size, 0, "R2-#14: concurrent Undo must never be revived by stale compaction");
  assert.equal(undoRace.chat.savedUndo.size, 0);

  // 3. (R2-#17 & R2-#15) Sidebar compacted-summary Undo button + paused-Team Roundtable consultation
  const { registerHooks } = await import("node:module");
  const http = await import("node:http");
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-r2-pause-ws-"));
  t.after(() => fs.rmSync(wsDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(wsDir, "package.json"), JSON.stringify({ name: "pause-demo" }));
  fs.writeFileSync(path.join(wsDir, "index.js"), "console.log('hi');\n");

  let mockEndpoint = "http://127.0.0.1:9/v1/chat/completions";
  const warningsShown: string[] = [];
  const createdPanels: Array<{
    viewType: string;
    posted: unknown[];
    webview: { html: string; postMessage: (m: unknown) => Promise<boolean>; onDidReceiveMessage: (cb: (m: unknown) => void) => { dispose(): void } };
    sendFromWebview: (m: unknown) => void;
  }> = [];
  const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
  const webviewViewProviders = new Map<string, { resolveWebviewView: (v: unknown) => void }>();

  const mockKey = "__vbCompactR2Vscode";
  (globalThis as Record<string, unknown>)[mockKey] = {
    ViewColumn: { One: 1, Two: 2, Beside: -2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    ProgressLocation: { Notification: 15 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    CodeActionKind: { QuickFix: { value: "quickfix" } },
    EventEmitter: class {
      #ls: Array<(e: unknown) => void> = [];
      event = (fn: (e: unknown) => void) => {
        this.#ls.push(fn);
        return { dispose() {} };
      };
      fire(e?: unknown) {
        for (const fn of this.#ls) fn(e);
      }
      dispose() {}
    },
    Uri: {
      file: (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => `file:///${fsPath.replaceAll("\\", "/")}` }),
      parse: (s: string) => ({ scheme: s.split(":")[0] ?? "https", path: s, fsPath: s, toString: () => s }),
      joinPath: (base: { path?: string; fsPath?: string }, ...parts: string[]) => {
        const p = [base.fsPath ?? base.path ?? "", ...parts].join("/");
        return { scheme: "file", fsPath: p, path: p, toString: () => p };
      },
    },
    env: { appName: "Vibecode Studio", language: "en", openExternal: async () => true },
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ name: "pause-demo", uri: { scheme: "file", fsPath: wsDir, path: wsDir.replaceAll("\\", "/") } }],
      textDocuments: [],
      getConfiguration: (section?: string) => ({
        inspect: () => undefined,
        get: (key: string, fallback?: unknown) => {
          const full = section ? `${section}.${key}` : key;
          if (full === "vibecode.uiLanguage") return "en";
          if (full === "vibecode.provider") return "custom";
          if (full === "vibecode.model") return "local-model";
          if (full === "vibecode.customBaseUrl") return mockEndpoint;
          if (full === "vibecode.engine") return "api";
          if (full === "vibecode.agents.decisionGate") return true;
          if (full === "vibecode.agents.parallelCoders") return false;
          if (full === "vibecode.agents.crossAudit") return false;
          if (full === "vibecode.agents.uiCheck") return false;
          if (full === "vibecode.agents.nativeTools") return false;
          return fallback;
        },
        update: async () => undefined,
      }),
      asRelativePath: (u: { fsPath?: string } | string) => {
        const fp = typeof u === "string" ? u : (u.fsPath ?? "");
        return path.relative(wsDir, fp).replaceAll("\\", "/");
      },
      getWorkspaceFolder: () => ({ uri: { fsPath: wsDir } }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      onDidSaveTextDocument: () => ({ dispose() {} }),
      onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
      registerTextDocumentContentProvider: () => ({ dispose() {} }),
    },
    window: {
      activeTextEditor: undefined,
      tabGroups: { all: [] },
      terminals: [],
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {}, text: "" }),
      registerWebviewViewProvider: (id: string, provider: { resolveWebviewView: (v: unknown) => void }) => {
        webviewViewProviders.set(id, provider);
        return { dispose() {} };
      },
      registerUriHandler: () => ({ dispose() {} }),
      onDidChangeActiveTextEditor: () => ({ dispose() {} }),
      onDidCloseTerminal: () => ({ dispose() {} }),
      showWarningMessage: async (msg: string) => {
        warningsShown.push(msg);
        return undefined;
      },
      showInformationMessage: async () => undefined,
      showErrorMessage: async () => undefined,
      showQuickPick: async () => undefined,
      withProgress: async (_opts: unknown, task: (p: unknown, tok: { onCancellationRequested: () => void }) => unknown) =>
        await task({ report() {} }, { onCancellationRequested() {} }),
      createWebviewPanel: (viewType: string) => {
        const listeners: Array<(m: unknown) => void> = [];
        const posted: unknown[] = [];
        const panel = {
          viewType,
          posted,
          webview: {
            html: "",
            postMessage: async (m: unknown) => {
              posted.push(m);
              return true;
            },
            onDidReceiveMessage: (cb: (m: unknown) => void) => {
              listeners.push(cb);
              return { dispose() {} };
            },
          },
          reveal() {},
          onDidDispose: () => ({ dispose() {} }),
          dispose() {},
          sendFromWebview: (m: unknown) => {
            for (const cb of listeners) cb(m);
          },
        };
        createdPanels.push(panel);
        return panel;
      },
    },
    commands: {
      registerCommand: (id: string, fn: (...args: unknown[]) => unknown) => {
        registeredCommands.set(id, fn);
        return { dispose() {} };
      },
      executeCommand: async (id: string, ...args: unknown[]) => await registeredCommands.get(id)?.(...args),
    },
    languages: {
      getDiagnostics: () => [],
      registerCodeActionsProvider: () => ({ dispose() {} }),
    },
    authentication: {
      registerAuthenticationProvider: () => ({ dispose() {} }),
      getSession: async () => undefined,
    },
    extensions: { all: [], getExtension: () => undefined, onDidChange: () => ({ dispose() {} }) },
    tasks: { onDidEndTaskProcess: () => ({ dispose() {} }) },
    debug: { startDebugging: async () => true },
  };

  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vscode") {
        return {
          url: `data:text/javascript,const m = globalThis.${mockKey}; export default m; export const { ViewColumn, ConfigurationTarget, ProgressLocation, StatusBarAlignment, CodeActionKind, EventEmitter, Uri, env, workspace, window, commands, languages, authentication, extensions, tasks, debug } = m;`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });

  try {
    const { buildSidebarHtml } = await import(
      `../packages/vscode-extension/src/sidebar-webview.ts?r2=${Date.now()}`
    );
    const { readAgentSettings } = await import(
      `../packages/vscode-extension/src/agents/agent-controller.ts?r2=${Date.now()}`
    );

    // (R2-#17) Compacted summary message WITHOUT file cards or filesNotSaved renders Undo button when undoableMessages contains its index!
    const baseSidebarState = {
      activeTab: "vibe" as const,
      persona: "dev" as const,
      runMode: "chat" as const,
      provider: "gemini" as const,
      model: "gemini-2.5-flash",
      customBaseUrl: "",
      configuredProviders: ["gemini" as const],
      agentSettings: readAgentSettings(),
      cliStatuses: [],
      agentModels: {},
      userLabel: null,
      activeFilePath: null,
      gitSummary: "main",
      diagnosticCount: 0,
      ecosystem: [],
      strixOptIn: false,
      chats: [],
      messages: [
        {
          role: "system" as const,
          text: "### Compacted Chat Summary (6 earlier messages)",
          compactedCount: 6,
          applied: ["src/a.ts"],
        },
      ],
      isBusy: false,
      schedules: [],
      progress: [],
      awaitingPlan: false,
      spec: null,
      hasWorkspaceFolder: true,
      siteRules: null,
      siteRegion: "vn" as const,
      deployProvider: "cloudflare" as const,
      undoableMessages: [0],
      uiLanguage: "en" as const,
      uiLanguageSetting: "en" as const,
    };
    const htmlWithUndoEn = buildSidebarHtml(baseSidebarState);
    assert.match(
      htmlWithUndoEn,
      /class="vb-compact-row"[\s\S]*?data-action="undoChanges"\s+data-msg="0">\s*Undo\s*<\/button>/,
      "R2-#17: Compacted summary with undoable index must render Undo control in EN",
    );
    const htmlWithUndoVi = buildSidebarHtml({ ...baseSidebarState, uiLanguage: "vi", uiLanguageSetting: "vi" });
    assert.match(
      htmlWithUndoVi,
      /class="vb-compact-row"[\s\S]*?data-action="undoChanges"\s+data-msg="0">\s*Hoàn tác\s*<\/button>/,
      "R2-#17: Compacted summary with undoable index must render Hoàn tác control in VI",
    );
    // The summary is written in Markdown, so it is shown formatted. Other system messages stay plain.
    const md = "### Summary <b>x</b>\n\n**1. Goal**\n- Build a `cart`";
    const htmlSummary = buildSidebarHtml({ ...baseSidebarState, messages: [{ role: "system", text: md, compactedCount: 6 }] });
    assert.match(htmlSummary, /<h4 class="vb-md-h">Summary &lt;b&gt;x&lt;\/b&gt;<\/h4>/);
    assert.match(htmlSummary, /<strong>1\. Goal<\/strong>[\s\S]*?<li>Build a <code class="vb-md-inline">cart<\/code><\/li>/);
    const htmlPlain = buildSidebarHtml({ ...baseSidebarState, messages: [{ role: "system", text: md }] });
    assert.match(htmlPlain, /<div class="vb-plain-body">### Summary/);

    const htmlWithoutUndo = buildSidebarHtml({ ...baseSidebarState, undoableMessages: [] });
    assert.doesNotMatch(htmlWithoutUndo, /data-action="undoChanges"/);

    // (R2-#15) Start a local mock OpenAI/Ollama SSE server and verify Roundtable consultation works while a Team run is paused (and aborts cleanly on stopRun without unhandled AbortError)!
    let roundtableRequests = 0;
    let releaseFirstStep!: () => void;
    const firstStepGate = new Promise<void>((resolve) => {
      releaseFirstStep = resolve;
    });
    let notifyFirstStepStarted!: () => void;
    const firstStepStarted = new Promise<void>((resolve) => {
      notifyFirstStepStarted = resolve;
    });
    let notifySlowRoundtableStarted!: () => void;
    const slowRoundtableStarted = new Promise<void>((resolve) => {
      notifySlowRoundtableStarted = resolve;
    });
    let slowRoundtableClosed = false;
    let stepCalls = 0;

    const srv = http.createServer(async (req, res) => {
      let rawBody = "";
      for await (const chunk of req) rawBody += chunk;
      const isSlowAbortRoundtable = /slow-abort-roundtable/i.test(rawBody);
      const isRoundtable = /index order_id/i.test(rawBody);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      if (isSlowAbortRoundtable) {
        roundtableRequests += 1;
        res.on("close", () => {
          slowRoundtableClosed = true;
        });
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Inspecting schema..." } }] })}\n\n`,
        );
        notifySlowRoundtableStarted();
        return;
      }
      if (isRoundtable) {
        roundtableRequests += 1;
        const payload = JSON.stringify({
          choices: [{ delta: { content: "Add a composite index on (tenant_id, order_id)." }, finish_reason: "stop" }],
        });
        res.end(`data: ${payload}\n\ndata: [DONE]\n\n`);
        return;
      }
      stepCalls += 1;
      if (stepCalls === 1) {
        notifyFirstStepStarted();
        await firstStepGate;
        const gateJson = JSON.stringify({ reusable: [], conflict: null });
        const chunk = JSON.stringify({
          choices: [{ delta: { content: gateJson }, finish_reason: "stop" }],
        });
        res.end(`data: ${chunk}\n\ndata: [DONE]\n\n`);
        return;
      }
      const planJson = JSON.stringify({
        summary: "Update index.js",
        steps: [{ title: "Update log", files: ["index.js"], details: "Keep simple" }],
        checks: [],
      });
      const chunk = JSON.stringify({
        choices: [{ delta: { content: planJson }, finish_reason: "stop" }],
      });
      res.end(`data: ${chunk}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    t.after(() => {
      srv.closeAllConnections?.();
      srv.close();
    });
    const port = (srv.address() as { port: number }).port;
    mockEndpoint = `http://127.0.0.1:${port}/v1/chat/completions`;

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    t.after(() => {
      process.off("unhandledRejection", onUnhandled);
    });

    const extMod = await import(`../packages/vscode-extension/src/extension.ts?r2=${Date.now()}`);
    const subscriptions: Array<{ dispose?: () => void }> = [];
    const makeMem = () => {
      const m = new Map<string, unknown>();
      return {
        get: (k: string, fb?: unknown) => (m.has(k) ? m.get(k) : fb),
        update: async (k: string, v: unknown) => {
          m.set(k, v);
        },
      };
    };
    await extMod.activate({
      subscriptions,
      extensionUri: { path: "/ext", fsPath: "/ext" },
      globalStorageUri: { fsPath: path.join(storageDir, "global") },
      storageUri: { fsPath: path.join(storageDir, "ws-store") },
      globalState: makeMem(),
      workspaceState: makeMem(),
      secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined },
      extension: { packageJSON: { version: "1.6.0" } },
    } as never);
    t.after(() => {
      for (const d of subscriptions) d.dispose?.();
    });

    const sidebarListeners: Array<(m: unknown) => void> = [];
    const sidebarWebview = {
      options: {},
      html: "",
      postMessage: async () => true,
      onDidReceiveMessage: (cb: (m: unknown) => void) => {
        sidebarListeners.push(cb);
        return { dispose() {} };
      },
    };
    webviewViewProviders.get("vibecode.sidebarView")!.resolveWebviewView({
      webview: sidebarWebview,
    });
    const sendSidebar = (m: unknown) => {
      for (const cb of sidebarListeners) cb(m);
    };

    const pollUntil = async (desc: string, pred: () => boolean, onFail?: () => string, timeoutMs = 4_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (pred()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.fail(`Timed out waiting for: ${desc}${onFail ? ` (${onFail()})` : ""}`);
    };

    // Switch to Team mode, open Live Feed, and start a Team prompt
    sendSidebar({ type: "setRunMode", value: "team" });
    await new Promise((r) => setTimeout(r, 30));
    await registeredCommands.get("vibecode.openLiveFeed")?.();
    const liveFeedPanel = createdPanels.find((p) => p.viewType === "vibecode.liveFeed")!;
    assert.ok(liveFeedPanel);

    sendSidebar({ type: "sendPrompt", prompt: "Optimize order lookup" });
    await firstStepStarted;

    // Request "Pause after this step" while Decision Gate is running, then release Decision Gate.
    // Even before Decision Gate's post-step NTFS scan finishes (queue.isPauseRequested === true), or once parked (queue.isPaused === true), Roundtable consultation MUST succeed!
    liveFeedPanel.sendFromWebview({ type: "togglePause" });
    releaseFirstStep();
    await pollUntil("Live Feed pause metaPatch", () =>
      liveFeedPanel.posted.some(
        (m) => Boolean(m && typeof m === "object" && (m as { type?: string; paused?: boolean }).type === "metaPatch" && (m as { paused?: boolean }).paused === true),
      ),
    );

    warningsShown.length = 0;
    liveFeedPanel.sendFromWebview({
      type: "steerOrDiscuss",
      target: "tech",
      text: "Should we index order_id?",
    });

    const hasCompletedRoundtableReply = () =>
      liveFeedPanel.posted.some((m) => {
        if (!m || typeof m !== "object") return false;
        const msg = m as { type?: string; items?: Array<{ kind?: string; status?: string; text?: string }> };
        return (
          msg.type === "feedPatch" &&
          Array.isArray(msg.items) &&
          msg.items.some(
            (it) =>
              it.kind === "roundtable" &&
              it.status === "ok" &&
              typeof it.text === "string" &&
              /Add a composite index/i.test(it.text),
          )
        );
      });

    await pollUntil("completed Roundtable reply item recorded in Live Feed", hasCompletedRoundtableReply);
    // The reply is shown as finished just before the turn ends. A second question is accepted only after that.
    const discussingStates = () =>
      liveFeedPanel.posted
        .map((m) => m as { type?: string; discussing?: boolean })
        .filter((m) => m?.type === "metaPatch")
        .map((m) => m.discussing);
    // A quick turn can start and end between two updates, so "true" is not always among the states.
    await pollUntil("Roundtable turn ended", () => discussingStates().at(-1) === false);
    assert.equal(roundtableRequests, 1, "R2-#15: Roundtable consultation must execute while Team run is paused");
    assert.equal(warningsShown.length, 0, "Paused Team run must not show busy warning on Roundtable consultation");

    // Start a second slow Roundtable turn and abort it mid-flight via stopRun — verify 0 unhandled AbortError rejections and wait for full Team run settlement!
    liveFeedPanel.sendFromWebview({
      type: "steerOrDiscuss",
      target: "tech",
      text: "slow-abort-roundtable",
    });
    await slowRoundtableStarted;
    liveFeedPanel.sendFromWebview({ type: "stopRun" });

    await pollUntil(
      "aborted Roundtable stream closed and stopped Team run settled",
      () =>
        slowRoundtableClosed &&
        !sidebarWebview.html.includes('class="vb-send-btn vb-stop-btn"') &&
        liveFeedPanel.posted.some(
          (m) =>
            Boolean(
              m &&
                typeof m === "object" &&
                (m as { type?: string; running?: boolean }).type === "metaPatch" &&
                (m as { running?: boolean }).running === false,
            ),
        ),
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(unhandledRejections.length, 0, "stopRun during in-flight Roundtable must produce 0 unhandled rejections");
  } finally {
    hook.deregister();
    delete (globalThis as Record<string, unknown>)[mockKey];
  }
});
