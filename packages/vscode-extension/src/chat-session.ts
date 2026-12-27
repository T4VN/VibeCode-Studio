import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Attachment } from "./attachments.ts";
import type { AppliedChanges } from "./agents/change-apply.ts";
import type { AgentId } from "./agents/types.ts";
import { parseSavedUndo, type SavedUndo } from "./agents/undo-store.ts";
import type { ClarifyQuestion } from "./clarify.ts";
import type { FileChange } from "./agents/workspace-copy.ts";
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

  /** Restored files can be applied again. The others keep their mark, also without anything left to undo. */
  markUndone(message: SidebarChatMessage, restored: readonly string[]): void {
    const shown = this.shownMessages()[this.messages.indexOf(message)];
    message.applied = shown?.applied?.filter((file) => !restored.includes(file));
  }

  forgetUndo(message: SidebarChatMessage): void {
    this.undo.delete(message);
    this.savedUndo.delete(message);
  }

  get isBusy(): boolean {
    return this.abort !== null;
  }

  get status(): ChatStatus {
    if (this.resolvePlan || this.clarify || this.asking > 0) return "asks";
    if (this.isBusy) return "running";
    if (this.failed) return "failed";
    return this.unread ? "new" : "seen";
  }

  /** The last answer proposes files that are not in the project yet. */
  get hasProposal(): boolean {
    const last = this.shownMessages().findLast((m) => m.role === "assistant");
    const applied = new Set(last?.applied);
    return [...(last?.files ?? []), ...(last?.changes ?? [])].some((file) => !applied.has(file.path));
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
      const paths = [...(this.undo.get(m) ?? []), ...(saved?.entries ?? [])].map((entry) => entry.path);
      return {
        ...message,
        applied: [...new Set([...(m.applied ?? []), ...paths, ...(saved?.skipped ?? [])])],
        ...(saved ? { savedUndo: saved } : {}),
      };
    });
  }
}

export function serializeChatHistoryForStorage(messages: readonly SidebarChatMessage[]): SidebarChatMessage[] {
  const recent = messages
    .filter((m) => Boolean(m.text || m.files?.length || m.changes?.length))
    .slice(-MAX_SAVED_CHAT_MESSAGES)
    .map((m): SidebarChatMessage => {
      const proposed = [...(m.files ?? []), ...(m.changes ?? [])];
      const fits = proposed.reduce((sum, f) => sum + (f.content?.length ?? 0), 0) <= MAX_SAVED_FILES_CHARS;
      const saved = {
        role: m.role,
        text: m.text.slice(0, MAX_SAVED_MSG_TEXT_CHARS),
        ...(m.action ? { action: m.action } : {}),
        // Only the names: what was in them stays out of the storage.
        ...(m.attached?.length ? { attached: m.attached } : {}),
        ...(m.savedUndo ? { savedUndo: m.savedUndo } : {}),
      };
      if (proposed.length === 0) return saved;
      if (!fits) return { ...saved, filesNotSaved: true };
      return {
        ...saved,
        ...(m.files?.length ? { files: m.files } : {}),
        ...(m.changes?.length ? { changes: m.changes } : {}),
        ...(m.applied?.length ? { applied: m.applied } : {}),
      };
    });

  const tooBig = () => Buffer.byteLength(JSON.stringify(recent), "utf8") > MAX_CHAT_STORAGE_BYTES;
  while (recent.length > 1 && tooBig()) recent.shift();
  if (recent.length === 1 && tooBig()) {
    const { files, changes, applied, ...rest } = recent[0];
    recent[0] = files || changes ? { ...rest, filesNotSaved: true } : rest;
  }
  return recent;
}

export function deserializeChatHistory(raw: unknown): SidebarChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const restored: SidebarChatMessage[] = [];
  for (const item of raw.slice(-MAX_SAVED_CHAT_MESSAGES)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role;
    if (role !== "user" && role !== "assistant" && role !== "system") continue;
    if (typeof rec.text !== "string") continue;
    const files = Array.isArray(rec.files)
      ? rec.files
          .filter(
            (f): f is { path: string; content: string } =>
              Boolean(f && typeof f === "object" && typeof (f as { path?: unknown }).path === "string" && typeof (f as { content?: unknown }).content === "string"),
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
          }))
      : undefined;
    const action = rec.action === "openFolder" || rec.action === "runPlan" ? rec.action : undefined;
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((p): p is string => typeof p === "string") : []);
    const applied = strings(rec.applied);
    const attached = strings(rec.attached);
    const savedUndo = parseSavedUndo(rec.savedUndo);
    restored.push({
      role,
      text: rec.text,
      ...(files?.length ? { files } : {}),
      ...(changes?.length ? { changes } : {}),
      ...(applied.length ? { applied } : {}),
      ...(attached.length ? { attached } : {}),
      ...(savedUndo ? { savedUndo } : {}),
      ...(rec.filesNotSaved === true ? { filesNotSaved: true } : {}),
      ...(action ? { action } : {}),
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

function readSavedChat(raw: unknown): ConstructorParameters<typeof ChatSession>[0] {
  const rec = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    ...(typeof rec.id === "string" ? { id: rec.id } : {}),
    title: typeof rec.title === "string" ? rec.title.slice(0, 80) : "",
    ...(typeof rec.updatedAt === "number" ? { updatedAt: rec.updatedAt } : {}),
    openedAt: typeof rec.openedAt === "number" ? rec.openedAt : null,
    unread: rec.unread === true,
    messages: deserializeChatHistory(rec.messages),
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
  const current = new ChatSession({ ...readSavedChat(saved.current), messages: deserializeChatHistory(store?.get(CHAT_HISTORY_KEY)) });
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
