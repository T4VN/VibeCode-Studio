import { tr } from "@vibecode/studio-ui";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import type { Attachment } from "./attachments.ts";
import type { AppliedChanges } from "./agents/change-apply.ts";
import { sanitizeMeetingRecord, type SpecRunMode } from "./agents/meeting.ts";
import { parseMemorySuggestion, serializeMemorySuggestion } from "./agents/project-memory.ts";
import type { AgentId } from "./agents/types.ts";
import { parseSavedUndo, type SavedUndo } from "./agents/undo-store.ts";
import { parseMessageUsage, serializeMessageUsage } from "./agents/usage.ts";
import type { ClarifyQuestion } from "./clarify.ts";
import { isSecretFile, type FileChange, type ProposedFileBase } from "./agents/workspace-copy.ts";
import { parsePostApplyReport, serializePostApplyReport } from "./post-apply-check.ts";
import type { SpecKind } from "./specs.ts";
import type { RunMode, SidebarChatMessage } from "./sidebar-webview.ts";

/** The chat on screen. It was the only one before 1.2.0, so its place and form stay the same. */
export const CHAT_HISTORY_KEY = "vibecode.chatHistory.v1";
/** The other chats, and the name of the one on screen. */
export const CHAT_LIST_KEY = "vibecode.chats.v1";
const MAX_SAVED_CHAT_MESSAGES = 40;
const MAX_CHAT_STORAGE_BYTES = 240 * 1024;
const MAX_SAVED_MSG_TEXT_CHARS = 32_000;
/** Proposed files of one message are saved whole or not at all: applying a cut one would destroy the real file. */
const MAX_SAVED_FILES_CHARS = 120_000;
const MAX_SAVED_BASE_BYTES = 120 * 1024;
export const MAX_SAVED_CHATS = 30;
/** The editor writes everything an extension has stored each time a part of it changes. */
const MAX_CHAT_LIST_BYTES = 2 * 1024 * 1024;

/** A message that waits until the running answer is finished. */
export interface QueuedMessage {
  readonly id: string;
  readonly text: string;
  readonly attachments: readonly Attachment[];
  readonly mode: RunMode;
  readonly spec: boolean;
  readonly specMode?: SpecRunMode;
  readonly specSlug?: string;
  readonly specKind?: SpecKind;
}

/** What a chat is doing, for the list of chats. */
export type ChatStatus = "asks" | "running" | "failed" | "new" | "seen";

const turnInProgress = new AsyncLocalStorage<(asking: boolean) => void>();

/** Everything that `work` asks with `askInTurn` is a question of this chat. */
export function inTurnOf<T>(onAsk: (asking: boolean) => void, work: () => Promise<T>): Promise<T> {
  return turnInProgress.run(onAsk, work);
}

/** Opens a dialog, and lets the chat list show which chat waits for its answer. */
export async function askInTurn<T>(open: () => PromiseLike<T>): Promise<T> {
  const onAsk = turnInProgress.getStore();
  onAsk?.(true);
  try {
    return await open();
  } finally {
    onAsk?.(false);
  }
}

/** One conversation and the work that goes on in it. Several can work at the same time. */
export class ChatSession {
  readonly id: string;
  title: string;
  updatedAt: number;
  messages: SidebarChatMessage[];
  /** Set while an answer is being made. */
  abort: AbortController | null = null;
  progress: string[] = [];
  /** The answer so far, for a page that is built while it is still coming in. */
  streamText = "";
  /** Quick choices that wait for the user, and what gives them back. Null when they are skipped. */
  clarify: { readonly questions: readonly ClarifyQuestion[]; readonly answer: (picks: readonly unknown[] | null) => void } | null = null;
  resolvePlan: ((answer: "approve" | "revise" | "cancel") => void) | null = null;
  /** When its tab was opened, or null for a chat that is only in the list. */
  openedAt: number | null;
  /** Finished while another chat was on screen. */
  unread = false;
  /** The last answer ended with a problem. */
  failed = false;
  /** Dialogs of this chat that are open now. */
  asking = 0;
  queue: QueuedMessage[] = [];
  /** Chosen for the message that is being written. */
  attachments: Attachment[] = [];
  /** The conversation that the agent itself keeps, so that it does not need the history again. */
  agentSession: { readonly engine: AgentId; readonly id: string } | null = null;
  readonly undo = new Map<SidebarChatMessage, AppliedChanges["undo"]>();
  /** The same on disk, for after a restart. */
  readonly savedUndo = new Map<SidebarChatMessage, SavedUndo>();

  constructor(from: { id?: string; title?: string; updatedAt?: number; openedAt?: number | null; unread?: boolean; messages?: SidebarChatMessage[] } = {}) {
    this.id = from.id || randomUUID();
    this.title = from.title ?? "";
    this.updatedAt = from.updatedAt ?? Date.now();
    this.openedAt = from.openedAt === undefined ? Date.now() : from.openedAt;
    this.unread = from.unread ?? false;
    this.messages = from.messages ?? [];
    for (const message of this.messages) if (message.savedUndo) this.savedUndo.set(message, message.savedUndo);
  }

  canUndo(message: SidebarChatMessage): boolean {
    return this.undo.has(message) || this.savedUndo.has(message);
  }

  /** Every path currently applied for `message`, uniting `message.applied` with in-memory and disk undo state. */
  appliedPaths(message: SidebarChatMessage): ReadonlySet<string> {
    if (!this.canUndo(message)) return new Set(message.applied ?? []);
    const saved = this.savedUndo.get(message);
    const paths = [...(this.undo.get(message) ?? []), ...(saved?.entries ?? [])].map((entry) => entry.path);
    return new Set([...(message.applied ?? []), ...paths, ...(saved?.skipped ?? [])]);
  }

  /** Restored files can be applied again. The others keep their mark, also without anything left to undo. */
  markUndone(message: SidebarChatMessage, restored: readonly string[]): void {
    const shown = this.shownMessages()[this.messages.indexOf(message)];
    message.applied = shown?.applied?.filter((file) => !restored.includes(file));
    if (message.mergedPaths) {
      const remainingMerged = message.mergedPaths.filter((file) => !restored.includes(file));
      message.mergedPaths = remainingMerged.length > 0 ? remainingMerged : undefined;
    }
  }

  forgetUndo(message: SidebarChatMessage, keepApplied = false): void {
    if (keepApplied) {
      const paths = [...this.appliedPaths(message)];
      if (paths.length > 0) message.applied = paths;
    }
    this.undo.delete(message);
    this.savedUndo.delete(message);
  }

  /** The latest message with a meeting record, only while it is still waiting for the user's decision. */
  get pendingMeeting(): SidebarChatMessage | undefined {
    const last = this.messages.findLast((m) => Boolean(m.meeting));
    return last?.meeting?.state === "waiting" ? last : undefined;
  }

  get isBusy(): boolean {
    return this.abort !== null;
  }

  get status(): ChatStatus {
    if (this.resolvePlan || this.clarify || this.asking > 0) return "asks";
    if (this.isBusy) return "running";
    if (this.pendingMeeting) return "asks";
    if (this.failed) return "failed";
    return this.unread ? "new" : "seen";
  }

  /** The last answer proposes files that are not in the project yet. */
  get hasProposal(): boolean {
    const last = this.messages.findLast((m) => m.role === "assistant");
    if (!last) return false;
    const applied = this.appliedPaths(last);
    return [...(last.files ?? []), ...(last.changes ?? [])].some((file) => !applied.has(file.path));
  }

  push(message: SidebarChatMessage): void {
    this.messages.push(message);
    this.updatedAt = Date.now();
    if (!this.title && message.role === "user") this.title = message.text.replace(/\s+/g, " ").trim().slice(0, 80);
  }

  /** Applied files get their marks from what can still be undone. */
  shownMessages(): SidebarChatMessage[] {
    return this.messages.map((m) => {
      const saved = this.savedUndo.get(m);
      const { savedUndo: _old, ...message } = m;
      if (!this.canUndo(m)) return message;
      return {
        ...message,
        applied: [...this.appliedPaths(m)],
        ...(saved ? { savedUndo: saved } : {}),
      };
    });
  }
}

export function serializeChatHistoryForStorage(messages: readonly SidebarChatMessage[]): SidebarChatMessage[] {
  const eligible = messages.filter((m) => Boolean(m.text || m.files?.length || m.changes?.length || m.meeting));
  const lastMeeting = eligible.findLast((m) => Boolean(m.meeting));
  const pinnedRaw = lastMeeting?.meeting?.state === "waiting" ? lastMeeting : undefined;

  let window = eligible.slice(-MAX_SAVED_CHAT_MESSAGES);
  if (pinnedRaw && !window.includes(pinnedRaw) && window.length > 0) {
    window = [pinnedRaw, ...window.slice(1)];
  }

  let pinnedSaved: SidebarChatMessage | undefined;
  const recent = window.map((m): SidebarChatMessage => {
    const proposed = [...(m.files ?? []), ...(m.changes ?? [])];
    const proposedChars = proposed.reduce((sum, f) => sum + (f.content?.length ?? 0), 0);
    const fits = proposedChars <= MAX_SAVED_FILES_CHARS;
    const proposedBytes = proposed.reduce(
      (sum, f) => sum + (typeof f.content === "string" ? Buffer.byteLength(JSON.stringify(f.content), "utf8") : 0),
      0,
    );
    let remainingBaseBytes = Math.max(0, MAX_SAVED_BASE_BYTES - proposedBytes);
    const canKeepBaseText = (filePath: string, text: string | null | undefined): text is string => {
      if (typeof text !== "string") return false;
      const textBytes = Buffer.byteLength(JSON.stringify(text), "utf8");
      if (textBytes > remainingBaseBytes) return false;
      if (isSecretFile(filePath)) return false;
      if (scanFilesForLeakedSecrets([{ path: filePath, content: text }]).length > 0) return false;
      remainingBaseBytes -= textBytes;
      return true;
    };
    const sanitizedChanges = m.changes?.map((c): FileChange => {
      if (typeof c.baseContent !== "string") return c;
      if (canKeepBaseText(c.path, c.baseContent)) return c;
      const { baseContent: _drop, ...rest } = c;
      return rest;
    });
    const sanitizedFileBases = m.fileBases
      ? Object.fromEntries(
          Object.entries(m.fileBases).map(([p, base]): [string, ProposedFileBase] => [
            p,
            canKeepBaseText(p, base.baseContent)
              ? { baseHash: base.baseHash, baseContent: base.baseContent }
              : { baseHash: base.baseHash },
          ]),
        )
      : undefined;
    const postApply = serializePostApplyReport(m.postApply);
    const memorySuggestion = serializeMemorySuggestion(m.memorySuggestion);
    const usage = serializeMessageUsage(m.usage);
    const meeting = m.meeting ? sanitizeMeetingRecord(m.meeting) : undefined;
    const compactedCount =
      typeof m.compactedCount === "number" &&
      Number.isInteger(m.compactedCount) &&
      m.compactedCount > 0
        ? m.compactedCount
        : undefined;
    const arbiterMergedPaths = Array.isArray(m.arbiterMergedPaths)
      ? m.arbiterMergedPaths.filter((p): p is string => typeof p === "string")
      : [];
    const saved: SidebarChatMessage = {
      role: m.role,
      text: m.text.slice(0, MAX_SAVED_MSG_TEXT_CHARS),
      ...(m.action ? { action: m.action } : {}),
      // Only the names: what was in them stays out of the storage.
      ...(m.attached?.length ? { attached: m.attached } : {}),
      ...(m.applied?.length ? { applied: m.applied } : {}),
      ...(m.mergedPaths?.length ? { mergedPaths: m.mergedPaths } : {}),
      ...(arbiterMergedPaths.length ? { arbiterMergedPaths } : {}),
      ...(compactedCount ? { compactedCount } : {}),
      ...(m.filesNotSaved ? { filesNotSaved: true } : {}),
      ...(m.savedUndo ? { savedUndo: m.savedUndo } : {}),
      ...(postApply ? { postApply } : {}),
      ...(memorySuggestion ? { memorySuggestion } : {}),
      ...(usage ? { usage } : {}),
      ...(meeting ? { meeting } : {}),
    };
    const out: SidebarChatMessage =
      proposed.length === 0
        ? saved
        : !fits
          ? { ...saved, filesNotSaved: true }
          : {
              ...saved,
              ...(m.files?.length ? { files: m.files } : {}),
              ...(sanitizedFileBases && Object.keys(sanitizedFileBases).length ? { fileBases: sanitizedFileBases } : {}),
              ...(sanitizedChanges?.length ? { changes: sanitizedChanges } : {}),
            };
    if (m === pinnedRaw) pinnedSaved = out;
    return out;
  });

  const stripBaselines = (msg: SidebarChatMessage): SidebarChatMessage => {
    const { fileBases, changes, ...rest } = msg;
    const strippedChanges = changes?.map((c): FileChange => {
      if (c.baseContent === undefined) return c;
      const { baseContent: _bc, ...cRest } = c;
      return cRest;
    });
    const hashOnlyBases = fileBases
      ? Object.fromEntries(
          Object.entries(fileBases).map(([p, b]): [string, ProposedFileBase] => [p, { baseHash: b.baseHash }]),
        )
      : undefined;
    return {
      ...rest,
      ...(hashOnlyBases && Object.keys(hashOnlyBases).length ? { fileBases: hashOnlyBases } : {}),
      ...(strippedChanges ? { changes: strippedChanges } : {}),
    };
  };

  const tooBig = () => Buffer.byteLength(JSON.stringify(recent), "utf8") > MAX_CHAT_STORAGE_BYTES;
  // Drop optional baseline text (oldest to newest), preserving baseHash before ever dropping proposed files or messages.
  if (tooBig()) {
    for (let i = 0; i < recent.length && tooBig(); i++) {
      const msg = recent[i];
      const hasBaseText =
        Object.values(msg.fileBases ?? {}).some((b) => b.baseContent !== undefined) ||
        Boolean(msg.changes?.some((c) => c.baseContent !== undefined));
      if (!hasBaseText) continue;
      const next = stripBaselines(msg);
      if (msg === pinnedSaved) pinnedSaved = next;
      recent[i] = next;
    }
  }
  while (recent.length > 1 && tooBig()) {
    // Keep the active waiting meeting card alive while dropping the oldest regular messages first.
    const dropIdx = pinnedSaved && recent[0] === pinnedSaved ? 1 : 0;
    const candidate = recent[dropIdx];
    if (recent.length === 2 && pinnedSaved && recent.includes(pinnedSaved) && (candidate.files || candidate.changes)) {
      const { files: _f, changes: _c, fileBases: _fb, ...rest } = candidate;
      recent[dropIdx] = { ...rest, filesNotSaved: true };
      if (!tooBig()) break;
    }
    recent.splice(dropIdx, 1);
  }
  if (recent.length === 1 && tooBig()) {
    const { files, changes, fileBases: _fb, ...rest } = recent[0];
    recent[0] = files || changes ? { ...rest, filesNotSaved: true } : rest;
  }
  return recent;
}

export function deserializeChatHistory(raw: unknown): SidebarChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const allItems = raw.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
  const lastMeetingRaw = allItems.findLast((rec) => Boolean(rec.meeting && typeof rec.meeting === "object"));
  const pinnedRaw =
    lastMeetingRaw && (lastMeetingRaw.meeting as { state?: unknown }).state === "waiting"
      ? lastMeetingRaw
      : undefined;
  let window = allItems.slice(-MAX_SAVED_CHAT_MESSAGES);
  if (pinnedRaw && !window.includes(pinnedRaw) && window.length > 0) {
    window = [pinnedRaw, ...window.slice(1)];
  }

  const restored: SidebarChatMessage[] = [];
  for (const rec of window) {
    const role = rec.role;
    if (role !== "user" && role !== "assistant" && role !== "system") continue;
    if (typeof rec.text !== "string") continue;
    const files = Array.isArray(rec.files)
      ? rec.files
          .filter(
            (f): f is { path: string; content: string } =>
              Boolean(
                f &&
                  typeof f === "object" &&
                  typeof (f as { path?: unknown }).path === "string" &&
                  typeof (f as { content?: unknown }).content === "string",
              ),
          )
          .map((f) => ({ path: f.path, content: f.content }))
      : undefined;
    const changes = Array.isArray(rec.changes)
      ? rec.changes
          .filter((c): c is FileChange => {
            if (!c || typeof c !== "object") return false;
            const cr = c as Record<string, unknown>;
            return (
              typeof cr.path === "string" &&
              (cr.kind === "added" || cr.kind === "modified" || cr.kind === "deleted") &&
              (cr.content === null || typeof cr.content === "string") &&
              typeof cr.binary === "boolean" &&
              (cr.baseHash === null || typeof cr.baseHash === "string")
            );
          })
          .map((c) => ({
            path: c.path,
            kind: c.kind,
            content: c.content,
            binary: c.binary,
            baseHash: c.baseHash,
            ...(typeof (c as { baseContent?: unknown }).baseContent === "string"
              ? { baseContent: (c as { baseContent: string }).baseContent }
              : {}),
          }))
      : undefined;
    const fileBases =
      rec.fileBases && typeof rec.fileBases === "object" && !Array.isArray(rec.fileBases)
        ? Object.fromEntries(
            Object.entries(rec.fileBases as Record<string, unknown>).flatMap(([k, v]): [string, ProposedFileBase][] => {
              if (!v || typeof v !== "object") return [];
              const bv = v as Record<string, unknown>;
              if (bv.baseHash !== null && typeof bv.baseHash !== "string") return [];
              return [[
                k,
                {
                  baseHash: bv.baseHash as string | null,
                  ...(typeof bv.baseContent === "string" ? { baseContent: bv.baseContent } : {}),
                },
              ]];
            }),
          )
        : undefined;
    const action = rec.action === "openFolder" || rec.action === "runPlan" ? rec.action : undefined;
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((p): p is string => typeof p === "string") : []);
    const applied = strings(rec.applied);
    const mergedPaths = strings(rec.mergedPaths);
    const arbiterMergedPaths = strings(rec.arbiterMergedPaths);
    const compactedCount =
      typeof rec.compactedCount === "number" &&
      Number.isInteger(rec.compactedCount) &&
      rec.compactedCount > 0
        ? rec.compactedCount
        : undefined;
    const attached = strings(rec.attached);
    const savedUndo = parseSavedUndo(rec.savedUndo);
    const postApply = parsePostApplyReport(rec.postApply);
    const memorySuggestion = parseMemorySuggestion(rec.memorySuggestion);
    const usage = parseMessageUsage(rec.usage);
    const meeting = rec.meeting !== undefined ? sanitizeMeetingRecord(rec.meeting) : undefined;
    restored.push({
      role,
      text: rec.text,
      ...(files?.length ? { files } : {}),
      ...(fileBases && Object.keys(fileBases).length ? { fileBases } : {}),
      ...(changes?.length ? { changes } : {}),
      ...(applied.length ? { applied } : {}),
      ...(mergedPaths.length ? { mergedPaths } : {}),
      ...(arbiterMergedPaths.length ? { arbiterMergedPaths } : {}),
      ...(compactedCount ? { compactedCount } : {}),
      ...(attached.length ? { attached } : {}),
      ...(savedUndo ? { savedUndo } : {}),
      ...(rec.filesNotSaved === true ? { filesNotSaved: true } : {}),
      ...(action ? { action } : {}),
      ...(postApply ? { postApply } : {}),
      ...(memorySuggestion ? { memorySuggestion } : {}),
      ...(usage ? { usage } : {}),
      ...(meeting ? { meeting } : {}),
    });
  }
  return restored;
}

interface SavedChat {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly openedAt?: number | null;
  readonly unread?: boolean;
  readonly messages: readonly SidebarChatMessage[];
}

/** Every turn ends with an answer or a reason. Without one the window closed while the AI was working, and nobody has said so. */
function closeCutTurn(messages: SidebarChatMessage[]): SidebarChatMessage[] {
  if (messages.at(-1)?.role !== "user") return messages;
  return [...messages, { role: "system", text: tr("Cửa sổ đã đóng khi AI đang làm nên tin này chưa xong. Hãy nhắn lại nếu bạn vẫn muốn làm.") }];
}

function readSavedChat(raw: unknown): ConstructorParameters<typeof ChatSession>[0] {
  const rec = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    ...(typeof rec.id === "string" ? { id: rec.id } : {}),
    title: typeof rec.title === "string" ? rec.title.slice(0, 80) : "",
    ...(typeof rec.updatedAt === "number" ? { updatedAt: rec.updatedAt } : {}),
    openedAt: typeof rec.openedAt === "number" ? rec.openedAt : null,
    unread: rec.unread === true,
    messages: closeCutTurn(deserializeChatHistory(rec.messages)),
  };
}

interface ChatStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

/** The chat that was on screen comes first. */
export function loadChats(store: ChatStore | undefined): ChatSession[] {
  const raw = store?.get(CHAT_LIST_KEY);
  const saved = typeof raw === "object" && raw !== null ? (raw as { current?: unknown; others?: unknown }) : {};
  const current = new ChatSession({ ...readSavedChat(saved.current), messages: closeCutTurn(deserializeChatHistory(store?.get(CHAT_HISTORY_KEY))) });
  current.openedAt ??= Date.now();
  if (!current.title) current.title = current.messages.find((m) => m.role === "user")?.text.slice(0, 80) ?? "";
  const others = (Array.isArray(saved.others) ? saved.others : [])
    .map((chat) => new ChatSession(readSavedChat(chat)))
    .filter((chat) => chat.messages.length > 0 && chat.id !== current.id);
  return [current, ...others];
}

/** Keeps the newest chats that fit. */
export async function saveChats(store: ChatStore | undefined, chats: readonly ChatSession[], current: ChatSession): Promise<void> {
  if (!store) return;
  const messages = serializeChatHistoryForStorage(current.shownMessages());
  let room = MAX_CHAT_LIST_BYTES;
  const others: SavedChat[] = [];
  for (const chat of [...chats].filter((c) => c !== current && c.messages.length > 0).sort((a, b) => b.updatedAt - a.updatedAt)) {
    const saved = { id: chat.id, title: chat.title, updatedAt: chat.updatedAt, openedAt: chat.openedAt, ...(chat.unread ? { unread: true } : {}), messages: serializeChatHistoryForStorage(chat.shownMessages()) };
    room -= Buffer.byteLength(JSON.stringify(saved), "utf8");
    if (room < 0 || others.length >= MAX_SAVED_CHATS - 1) break;
    others.push(saved);
  }
  // Both at once: the editor then writes them together, so messages never end up under the name of another chat.
  await Promise.all([
    store.update(CHAT_HISTORY_KEY, messages.length > 0 ? messages : undefined),
    store.update(
      CHAT_LIST_KEY,
      messages.length > 0 || others.length > 0
        ? { current: { id: current.id, title: current.title, updatedAt: current.updatedAt, openedAt: current.openedAt }, others }
        : undefined,
    ),
  ]);
}
