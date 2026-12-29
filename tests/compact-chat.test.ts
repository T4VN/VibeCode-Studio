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
  compactChatSession,
  KEEP_RECENT_TAIL_MESSAGES,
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
