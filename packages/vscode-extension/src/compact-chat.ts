import { hideSecrets, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { stripVibeFileBlocks, tr, uiLanguage } from "@vibecode/studio-ui";
import type { UndoEntry } from "./agents/change-apply.ts";
import { scrubHarnessOutput } from "./agents/harness-tools.ts";
import { noteHoldsSecret } from "./agents/project-memory.ts";
import {
  mergeUndo,
  UNDO_LIMITS,
  type SavedUndo,
  type SavedUndoEntry,
  type UndoStore,
} from "./agents/undo-store.ts";
import { isSecretFile, normalizeRelPath } from "./agents/workspace-copy.ts";

export const MIN_MESSAGES_TO_COMPACT = 6;
export const KEEP_RECENT_TAIL_MESSAGES = 4;
export const MAX_COMPACT_SOURCE_CHARS = 48_000;
export const MAX_COMPACT_SUMMARY_CHARS = 4_000;

export interface CompactableMessage {
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly files?: readonly { readonly path: string; readonly content: string }[];
  readonly changes?: readonly { readonly path: string; readonly kind?: string; readonly content?: string }[];
  applied?: readonly string[];
  mergedPaths?: readonly string[];
  arbiterMergedPaths?: readonly string[];
  savedUndo?: SavedUndo;
  readonly meeting?: { readonly state?: string; readonly [key: string]: unknown };
  readonly compactedCount?: number;
  readonly [key: string]: unknown;
}

export interface CompactableChatSession<M extends CompactableMessage = CompactableMessage> {
  messages: M[];
  readonly isBusy: boolean;
  readonly status: string;
  readonly pendingMeeting?: M;
  readonly resolvePlan?: unknown;
  readonly clarify?: unknown;
  readonly asking?: number;
  agentSession: { readonly engine: string; readonly id: string } | null;
  readonly undo: Map<M, readonly UndoEntry[]>;
  readonly savedUndo: Map<M, SavedUndo>;
  appliedPaths(message: M): ReadonlySet<string>;
}

export interface CompactChatPlan<M extends CompactableMessage = CompactableMessage> {
  /** Messages archived into the summary (excluded from future prompt context). */
  readonly toSummarize: readonly M[];
  /** Pinned active waiting Spec Meeting message, if it sat inside the older prefix. */
  readonly pinnedMeeting?: M;
  /** Recent tail messages kept verbatim (always includes any unapplied file proposals in the tail). */
  readonly keptTail: readonly M[];
  /** Combined in-memory and disk Undo metadata preserved so UndoStore.prune() never drops active blobs. */
  readonly mergedInMemoryUndo: readonly UndoEntry[];
  readonly mergedSavedUndo: SavedUndo | null;
  readonly preservedAppliedPaths: readonly string[];
  /** Total archived messages including prior compactions. */
  readonly compactedCount: number;
  /** True when an older message outside keptTail still has unapplied proposed files (requires user confirmation). */
  readonly hasUnappliedOlderProposals: boolean;
}

export type PlanCompactOutcome<M extends CompactableMessage = CompactableMessage> =
  | { readonly ok: true; readonly plan: CompactChatPlan<M> }
  | { readonly ok: false; readonly reason: "busy" | "too-short" | "undo-limit"; readonly message: string };

/**
 * Merges disk-persisted `SavedUndo` records chronologically (keeping the first `beforeHash`/`beforeBytes`
 * and latest `afterHash` per path) so `UndoStore.prune()` continues referencing every needed blob hash.
 * If a path was already marked `skipped` before any baseline was captured for it, it stays permanently
 * in `skipped` and later intermediate baselines for that path are ignored.
 * Returns `null` when `undos` is empty or when merged metadata exceeds `UNDO_LIMITS.listChars`
 * (callers that need to distinguish empty vs overflow should use `mergeSavedUndosDetailed()`).
 */
export function mergeSavedUndosDetailed(undos: readonly SavedUndo[]): {
  readonly savedUndo: SavedUndo | null;
  readonly overflow: boolean;
} {
  if (undos.length === 0) return { savedUndo: null, overflow: false };
  const byPath = new Map<string, SavedUndoEntry>();
  const permanentlySkipped = new Set<string>();
  const otherSkipped = new Set<string>();

  for (const undo of undos) {
    for (const s of undo.skipped) {
      if (!byPath.has(s)) {
        permanentlySkipped.add(s);
      } else {
        otherSkipped.add(s);
      }
    }
    for (const entry of undo.entries) {
      if (permanentlySkipped.has(entry.path)) continue;
      const first = byPath.get(entry.path);
      if (first) {
        byPath.set(entry.path, {
          path: entry.path,
          beforeHash: first.beforeHash,
          beforeBytes: first.beforeBytes,
          afterHash: entry.afterHash,
        });
      } else {
        byPath.set(entry.path, entry);
      }
    }
  }

  const entries = [...byPath.values()];
  const skipped = [...new Set([...permanentlySkipped, ...otherSkipped])].filter((p) => !byPath.has(p));
  if (entries.length === 0 && skipped.length === 0) {
    return { savedUndo: null, overflow: false };
  }
  const combined: SavedUndo = { entries, skipped };
  try {
    if (JSON.stringify(combined).length > UNDO_LIMITS.listChars) {
      return { savedUndo: null, overflow: true };
    }
  } catch {
    return { savedUndo: null, overflow: true };
  }
  return { savedUndo: combined, overflow: false };
}

export function mergeSavedUndos(undos: readonly SavedUndo[]): SavedUndo | null {
  return mergeSavedUndosDetailed(undos).savedUndo;
}

export function scrubCompactText(rawText: string): string {
  if (!rawText) return "";
  const withoutVibeFiles = stripVibeFileBlocks(rawText);
  const scrubbed = hideSecrets(scrubHarnessOutput(withoutVibeFiles));
  const cleanLines = scrubbed
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim()) return "";
      return noteHoldsSecret(line) ? "[secret redacted]" : line;
    });
  return cleanLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function safeNonSecretPaths(paths: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const raw of paths) {
    const clean = normalizeRelPath(raw);
    if (!clean || isSecretFile(raw) || isSecretFile(clean)) continue;
    seen.add(clean);
  }
  return [...seen];
}

function hasActiveTurnBlock<M extends CompactableMessage>(chat: CompactableChatSession<M>): boolean {
  if (chat.isBusy) return true;
  if (chat.resolvePlan || chat.clarify || (typeof chat.asking === "number" && chat.asking > 0)) {
    return true;
  }
  // Passive `pendingMeeting` (`status === "asks"` solely because of a waiting Meeting card) is allowed
  // because `pinnedMeeting` preserves that waiting card intact.
  if (chat.status === "asks" && !chat.pendingMeeting) {
    return true;
  }
  return false;
}

export function planChatCompaction<M extends CompactableMessage>(
  chat: CompactableChatSession<M>,
  undoStore?: Pick<UndoStore, "save" | "load"> | null,
): PlanCompactOutcome<M> {
  if (hasActiveTurnBlock(chat)) {
    return {
      ok: false,
      reason: "busy",
      message: tr("Hãy đợi lượt trả lời hiện tại xong rồi mới nén cuộc trò chuyện."),
    };
  }
  if (chat.messages.length < MIN_MESSAGES_TO_COMPACT) {
    return {
      ok: false,
      reason: "too-short",
      message: tr("Cuộc trò chuyện này còn ngắn, chưa cần nén."),
    };
  }

  const splitAt = Math.max(0, chat.messages.length - KEEP_RECENT_TAIL_MESSAGES);
  const olderPrefix = chat.messages.slice(0, splitAt);
  const keptTail = chat.messages.slice(splitAt);

  const activeWaitingMeeting =
    chat.pendingMeeting ??
    olderPrefix.findLast((m) => m.meeting?.state === "waiting");
  const pinnedMeeting =
    activeWaitingMeeting && olderPrefix.includes(activeWaitingMeeting)
      ? activeWaitingMeeting
      : undefined;

  const toSummarize = pinnedMeeting
    ? olderPrefix.filter((m) => m !== pinnedMeeting)
    : olderPrefix;

  if (toSummarize.length < 2) {
    return {
      ok: false,
      reason: "too-short",
      message: tr("Cuộc trò chuyện này còn ngắn, chưa cần nén."),
    };
  }

  let mergedInMemoryUndo: UndoEntry[] = [];
  const lostInitialBaseline = new Set<string>();
  const savedUndoList: SavedUndo[] = [];
  const appliedUnion = new Set<string>();
  let hasUnappliedOlderProposals = false;
  let compactedCount = 0;

  for (const msg of toSummarize) {
    compactedCount += typeof msg.compactedCount === "number" && msg.compactedCount > 0 ? msg.compactedCount : 1;

    const appliedForMsg = chat.appliedPaths(msg);
    for (const p of safeNonSecretPaths(appliedForMsg)) {
      appliedUnion.add(p);
    }

    const memUndo = chat.undo.get(msg);
    const diskUndo = chat.savedUndo.get(msg);
    const existingByPath = new Map(mergedInMemoryUndo.map((e) => [e.path, e]));
    const currentMemPaths = new Set((memUndo ?? []).map((e) => e.path));
    if (diskUndo) {
      for (const skippedPath of diskUndo.skipped) {
        if (!existingByPath.has(skippedPath) && !currentMemPaths.has(skippedPath)) {
          lostInitialBaseline.add(skippedPath);
        }
      }
    }
    if (memUndo && memUndo.length > 0) {
      const eligibleMem = memUndo.filter((e) => !lostInitialBaseline.has(e.path));
      if (eligibleMem.length > 0) {
        mergedInMemoryUndo = mergeUndo(mergedInMemoryUndo, eligibleMem);
      }
      if (!diskUndo && undoStore) {
        const freshlySaved = undoStore.save(memUndo);
        if (freshlySaved) {
          savedUndoList.push(freshlySaved);
        } else {
          // Persist unavailable baseline markers so later smaller edits to these paths
          // cannot substitute an intermediate baseline into the saved summary after reload.
          savedUndoList.push({ entries: [], skipped: memUndo.map((e) => e.path) });
        }
      }
    } else if (diskUndo) {
      if (undoStore?.load) {
        const loaded = undoStore.load(diskUndo);
        for (const lostPath of loaded.lost) {
          if (!existingByPath.has(lostPath)) lostInitialBaseline.add(lostPath);
        }
        const loadedPaths = new Set(loaded.entries.map((e) => e.path));
        const refreshedFromMetadata: UndoEntry[] = [];
        for (const metaEntry of diskUndo.entries) {
          if (loadedPaths.has(metaEntry.path) || lostInitialBaseline.has(metaEntry.path)) continue;
          const earlier = existingByPath.get(metaEntry.path);
          if (earlier) {
            refreshedFromMetadata.push({
              path: metaEntry.path,
              before: earlier.before,
              afterHash: metaEntry.afterHash,
            });
          }
        }
        const eligibleLoaded = [
          ...loaded.entries.filter((e) => !lostInitialBaseline.has(e.path)),
          ...refreshedFromMetadata,
        ];
        if (eligibleLoaded.length > 0) {
          mergedInMemoryUndo = mergeUndo(mergedInMemoryUndo, eligibleLoaded);
        }
      } else {
        const refreshedFromMetadata: UndoEntry[] = [];
        for (const entry of diskUndo.entries) {
          const earlier = existingByPath.get(entry.path);
          if (!earlier) {
            lostInitialBaseline.add(entry.path);
          } else if (!lostInitialBaseline.has(entry.path)) {
            refreshedFromMetadata.push({
              path: entry.path,
              before: earlier.before,
              afterHash: entry.afterHash,
            });
          }
        }
        if (refreshedFromMetadata.length > 0) {
          mergedInMemoryUndo = mergeUndo(mergedInMemoryUndo, refreshedFromMetadata);
        }
      }
    }

    if (diskUndo) {
      savedUndoList.push(diskUndo);
    }

    const proposed = [...(msg.files ?? []), ...(msg.changes ?? [])];
    if (proposed.some((f) => !appliedForMsg.has(f.path))) {
      hasUnappliedOlderProposals = true;
    }
  }

  const mergedSavedOutcome = mergeSavedUndosDetailed(savedUndoList);
  if (mergedSavedOutcome.overflow) {
    return {
      ok: false,
      reason: "undo-limit",
      message: tr("Không thể nén vì lịch sử Hoàn tác của các lượt cũ vượt quá giới hạn lưu trữ."),
    };
  }
  const mergedSavedUndo = mergedSavedOutcome.savedUndo;

  return {
    ok: true,
    plan: {
      toSummarize,
      ...(pinnedMeeting ? { pinnedMeeting } : {}),
      keptTail,
      mergedInMemoryUndo,
      mergedSavedUndo,
      preservedAppliedPaths: [...appliedUnion],
      compactedCount,
      hasUnappliedOlderProposals,
    },
  };
}

/**
 * Builds the scrubbed transcript digest sent to the read-only summarizer model (`<= 48,000` chars).
 * Never reads raw attached file contents (`sent`) or `<vibe-file>` code blocks.
 */
export function buildCompactionSourceDigest<M extends CompactableMessage>(
  messages: readonly M[],
): string {
  const blocks: string[] = [];
  let usedChars = 0;

  // Walk newest-first so within the 48k cap the most recent archived decisions always fit, then reverse.
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const cleanText = scrubCompactText(msg.text).slice(0, 4_000);
    const applied = safeNonSecretPaths(msg.applied ?? []);
    const roleTag = msg.role === "user" ? "USER" : msg.role === "system" ? "SUMMARY" : "ASSISTANT";
    const appliedNote = applied.length > 0 ? `\nApplied files: ${applied.join(", ")}` : "";
    let entry = `[${roleTag}]\n${cleanText || "(no prose)"}${appliedNote}`;
    if (entry.length > MAX_COMPACT_SOURCE_CHARS) {
      entry = `${entry.slice(0, MAX_COMPACT_SOURCE_CHARS - 16)}\n...(truncated)`;
    }

    if (usedChars + entry.length > MAX_COMPACT_SOURCE_CHARS) {
      if (blocks.length > 0) break;
      entry = entry.slice(0, MAX_COMPACT_SOURCE_CHARS);
    }
    blocks.push(entry);
    usedChars += entry.length + 2;
  }

  blocks.reverse();
  return blocks.join("\n\n");
}

export function buildCompactionPrompt(sourceDigest: string, lang: "vi" | "en" = uiLanguage()): string {
  const languageRule =
    lang === "en"
      ? "Write the summary in concise English."
      : "Viết bản tóm tắt ngắn gọn bằng tiếng Việt.";
  return [
    "Summarize the archived conversation turns below so future coding turns retain every key fact without token bloat.",
    languageRule,
    "Do NOT output any <vibe-file> blocks, code dumps, or secrets. Keep total length under 2,500 characters.",
    "Use exactly these 4 short bulleted sections:",
    lang === "en"
      ? "1. Goal\n2. Decisions & Architecture\n3. Modified Files\n4. Next Steps"
      : "1. Mục tiêu\n2. Quyết định & Kiến trúc\n3. Tệp đã sửa\n4. Việc tiếp theo",
    "",
    "<archived-conversation>",
    sourceDigest,
    "</archived-conversation>",
  ].join("\n");
}

/**
 * Deterministic 0-token local fallback summary when no AI model is connected, offline, or out of quota.
 */
export function buildDeterministicFallbackSummary<M extends CompactableMessage>(
  plan: Pick<CompactChatPlan<M>, "toSummarize" | "preservedAppliedPaths" | "compactedCount">,
  lang: "vi" | "en" = uiLanguage(),
): string {
  const en = lang === "en";
  const userTurns = plan.toSummarize
    .filter((m) => m.role === "user")
    .map((m) => scrubCompactText(m.text).replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const assistantNotes = plan.toSummarize
    .filter((m) => m.role !== "user")
    .map((m) => scrubCompactText(m.text).split("\n")[0]?.trim() ?? "")
    .filter(Boolean);

  const firstGoal = (userTurns[0] ?? (en ? "(general coding session)" : "(phiên làm việc chung)")).slice(0, 260);
  const recentRequests = userTurns.slice(-3).map((u) => `- ${u.slice(0, 220)}`);
  const recentOutcomes = assistantNotes.slice(-3).map((a) => `- ${a.slice(0, 220)}`);
  const modifiedLines =
    plan.preservedAppliedPaths.length > 0
      ? plan.preservedAppliedPaths.slice(0, 25).map((p) => `- \`${p}\``)
      : [en ? "- None applied in archived turns" : "- Chưa có tệp nào được áp dụng ở phần tin cũ"];

  const sections = en
    ? [
        `### Compacted Chat Summary (${plan.compactedCount} earlier messages)`,
        `**1. Goal**\n- ${firstGoal}`,
        `**2. Decisions & Architecture**\n${(recentOutcomes.length > 0 ? recentOutcomes : ["- Preserved from archived turns"]).join("\n")}`,
        `**3. Modified Files**\n${modifiedLines.join("\n")}`,
        `**4. Recent Requests**\n${(recentRequests.length > 0 ? recentRequests : ["- Continue from latest messages below"]).join("\n")}`,
      ]
    : [
        `### Tóm tắt đoạn hội thoại trước (${plan.compactedCount} tin nhắn đã nén)`,
        `**1. Mục tiêu**\n- ${firstGoal}`,
        `**2. Quyết định & Kiến trúc**\n${(recentOutcomes.length > 0 ? recentOutcomes : ["- Đã lưu ngữ cảnh các lượt trước"]).join("\n")}`,
        `**3. Tệp đã sửa**\n${modifiedLines.join("\n")}`,
        `**4. Yêu cầu gần đây**\n${(recentRequests.length > 0 ? recentRequests : ["- Tiếp tục từ các tin nhắn bên dưới"]).join("\n")}`,
      ];

  return scrubCompactText(sections.join("\n\n")).slice(0, MAX_COMPACT_SUMMARY_CHARS);
}

function finalizeSummaryOutput<M extends CompactableMessage>(
  rawCandidate: string,
  plan: CompactChatPlan<M>,
  lang: "vi" | "en",
): string {
  const cleaned = scrubCompactText(rawCandidate).slice(0, MAX_COMPACT_SUMMARY_CHARS);
  if (!cleaned) {
    return buildDeterministicFallbackSummary(plan, lang);
  }
  if (scanFilesForLeakedSecrets([{ path: "compact-summary.md", content: cleaned }]).length > 0) {
    return buildDeterministicFallbackSummary(plan, lang);
  }
  const header =
    lang === "en"
      ? `### Compacted Chat Summary (${plan.compactedCount} earlier messages)\n\n`
      : `### Tóm tắt đoạn hội thoại trước (${plan.compactedCount} tin nhắn đã nén)\n\n`;
  if (cleaned.startsWith("### ")) return cleaned;
  return `${header}${cleaned}`.slice(0, MAX_COMPACT_SUMMARY_CHARS);
}

export type ExecuteCompactOutcome<M extends CompactableMessage = CompactableMessage> =
  | {
      readonly ok: true;
      readonly summaryMessage: M;
      readonly compactedCount: number;
      readonly usedFallback: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: "busy" | "too-short" | "cancelled" | "undo-limit";
      readonly message?: string;
    };

function snapshotMessageUndoState<M extends CompactableMessage>(
  chat: CompactableChatSession<M>,
  msg: M,
): string {
  const mem = chat.undo.get(msg);
  const memSig = mem
    ? mem.map((e) => `${e.path}:${e.before ? e.before.byteLength : "null"}:${e.afterHash ?? "null"}`).join("|")
    : "none";
  const disk = chat.savedUndo.get(msg);
  const diskSig = disk ? JSON.stringify(disk) : "none";
  const appliedSig = [...chat.appliedPaths(msg)].sort().join("|");
  return `${memSig}::${diskSig}::${appliedSig}`;
}

/**
 * Executes `/compact` safely on `chat`:
 * - Confirms before archiving unapplied file proposals
 * - Scrubs secrets 2-way (before sending to optional AI summarizer & after receiving summary)
 * - Falls back deterministically (0 tokens) when offline or quota-exhausted
 * - Preserves pinned `pendingMeeting`, in-memory `chat.undo`, and disk `chat.savedUndo` for `UndoStore.prune()`
 * - Resets `chat.agentSession = null` so CLI/ACP/API backends start fresh from the compact context
 */
export async function compactChatSession<M extends CompactableMessage>(opts: {
  readonly chat: CompactableChatSession<M>;
  readonly createSummaryMessage: (fields: {
    readonly text: string;
    readonly compactedCount: number;
    readonly applied?: readonly string[];
    readonly savedUndo?: SavedUndo;
  }) => M;
  readonly undoStore?: Pick<UndoStore, "save" | "load"> | null;
  readonly confirmCloseUnapplied?: () => Promise<boolean>;
  readonly summarizeFn?: (prompt: string, signal?: AbortSignal) => Promise<string>;
  readonly signal?: AbortSignal;
  readonly lang?: "vi" | "en";
}): Promise<ExecuteCompactOutcome<M>> {
  const initialMessages = [...opts.chat.messages];
  const initialUndoSize = opts.chat.undo.size;
  const initialSavedUndoSize = opts.chat.savedUndo.size;
  const initialUndoSnapshots = initialMessages.map((m) => ({
    memRef: opts.chat.undo.get(m),
    diskRef: opts.chat.savedUndo.get(m),
    sig: snapshotMessageUndoState(opts.chat, m),
  }));
  const chatStateUnchanged = (): boolean =>
    opts.chat.messages.length === initialMessages.length &&
    opts.chat.undo.size === initialUndoSize &&
    opts.chat.savedUndo.size === initialSavedUndoSize &&
    opts.chat.messages.every((m, idx) => {
      if (m !== initialMessages[idx]) return false;
      const snap = initialUndoSnapshots[idx]!;
      if (opts.chat.undo.get(m) !== snap.memRef) return false;
      if (opts.chat.savedUndo.get(m) !== snap.diskRef) return false;
      return snapshotMessageUndoState(opts.chat, m) === snap.sig;
    });

  const planned = planChatCompaction(opts.chat, opts.undoStore);
  if (!planned.ok) return planned;

  const { plan } = planned;
  const activeLang = opts.lang ?? uiLanguage();

  if (plan.hasUnappliedOlderProposals) {
    if (!opts.confirmCloseUnapplied) {
      return { ok: false, reason: "cancelled" };
    }
    const confirmed = await opts.confirmCloseUnapplied();
    if (!confirmed || opts.signal?.aborted) {
      return { ok: false, reason: "cancelled" };
    }
  }

  // Re-check busy, message-list identity, and Undo map state in case Apply/Undo mutated the chat while awaiting confirmation.
  if (hasActiveTurnBlock(opts.chat) || !chatStateUnchanged()) {
    return {
      ok: false,
      reason: "busy",
      message: tr("Hãy đợi lượt trả lời hiện tại xong rồi mới nén cuộc trò chuyện."),
    };
  }

  let summaryText = "";
  let usedFallback = true;
  if (opts.summarizeFn) {
    try {
      const digest = buildCompactionSourceDigest(plan.toSummarize);
      const prompt = buildCompactionPrompt(digest, activeLang);
      const aiRaw = await opts.summarizeFn(prompt, opts.signal);
      if (opts.signal?.aborted) {
        return { ok: false, reason: "cancelled" };
      }
      if (aiRaw && aiRaw.trim()) {
        summaryText = finalizeSummaryOutput(aiRaw, plan, activeLang);
        usedFallback = false;
      }
    } catch {
      if (opts.signal?.aborted) {
        return { ok: false, reason: "cancelled" };
      }
      usedFallback = true;
    }
  }
  if (opts.signal?.aborted) {
    return { ok: false, reason: "cancelled" };
  }
  if (hasActiveTurnBlock(opts.chat) || !chatStateUnchanged()) {
    return {
      ok: false,
      reason: "busy",
      message: tr("Hãy đợi lượt trả lời hiện tại xong rồi mới nén cuộc trò chuyện."),
    };
  }
  if (!summaryText) {
    summaryText = buildDeterministicFallbackSummary(plan, activeLang);
    usedFallback = true;
  }

  const summaryMessage = opts.createSummaryMessage({
    text: summaryText,
    compactedCount: plan.compactedCount,
    ...(plan.preservedAppliedPaths.length > 0 ? { applied: plan.preservedAppliedPaths } : {}),
    ...(plan.mergedSavedUndo ? { savedUndo: plan.mergedSavedUndo } : {}),
  });

  for (const oldMsg of plan.toSummarize) {
    opts.chat.undo.delete(oldMsg);
    opts.chat.savedUndo.delete(oldMsg);
  }

  if (plan.mergedInMemoryUndo.length > 0) {
    opts.chat.undo.set(summaryMessage, plan.mergedInMemoryUndo);
  }
  if (plan.mergedSavedUndo) {
    opts.chat.savedUndo.set(summaryMessage, plan.mergedSavedUndo);
  }

  opts.chat.messages = [
    summaryMessage,
    ...(plan.pinnedMeeting ? [plan.pinnedMeeting] : []),
    ...plan.keptTail,
  ];
  opts.chat.agentSession = null;

  return {
    ok: true,
    summaryMessage,
    compactedCount: plan.compactedCount,
    usedFallback,
  };
}
