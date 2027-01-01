import path from "node:path";
import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import type { ChatRequest } from "./agent-runs.ts";
import { ProjectTooLargeError, WorkspaceCopy, removeStaleCopies } from "./workspace-copy.ts";

/** The copy that an agent reads in one chat. It stays for the next message. */
interface ChatCopy {
  readonly copy: WorkspaceCopy;
  /** What Codex remembers belongs to this folder. */
  codexSession?: string;
  busy: boolean;
}

/** They take as much disk space as the project. */
const MAX_CHAT_COPIES = 4;

/** The copies of the project that the AIs work in. Each chat keeps its own for the next message. */
export class ChatCopies {
  readonly #copiesDir: string | null;
  /** The one used last is at the end. */
  readonly #held = new Map<string, ChatCopy>();

  constructor(storageDir: string | null) {
    this.#copiesDir = storageDir ? path.join(storageDir, "agent-copies") : null;
    if (this.#copiesDir) void removeStaleCopies(this.#copiesDir).catch(() => 0);
  }

  async create(root: string, signal: AbortSignal, unattended = false): Promise<WorkspaceCopy | null> {
    if (!this.#copiesDir) throw new Error(tr("Vibecode không có chỗ lưu bản sao tạm."));
    const options = { root, baseDir: this.#copiesDir, signal };
    try {
      return await WorkspaceCopy.create(options);
    } catch (err) {
      if (!(err instanceof ProjectTooLargeError)) throw err;
      if (unattended) throw new Error(tr`${err.message} Dự án quá lớn để sao chép khi chưa hỏi bạn. Hãy mở một thư mục con.`);
      const answer = await askInTurn(() => vscode.window.showWarningMessage(
        tr("Dự án này khá lớn."),
        {
          modal: true,
          detail: tr`${err.message} AI làm việc trong một bản sao tạm, nên ổ đĩa cần còn trống chừng đó. Muốn tốn ít hơn, hãy hủy rồi mở một thư mục con.`,
        },
        tr("Vẫn sao chép"),
      ));
      return answer === tr("Vẫn sao chép") ? WorkspaceCopy.create({ ...options, allowLarge: true }) : null;
    }
  }

  async open({ chatId, root, signal }: Pick<ChatRequest, "chatId" | "root" | "signal">): Promise<ChatCopy | null> {
    const held = this.#held.get(chatId);
    if (held?.copy.root === root) {
      this.#held.delete(chatId);
      this.#held.set(chatId, held);
      held.busy = true;
      try {
        await held.copy.sync(signal);
        return held;
      } catch {
        held.busy = false; // A new copy can still work.
      }
    }
    await this.close(chatId);
    signal.throwIfAborted();
    await this.#closeIdle(MAX_CHAT_COPIES - 1);
    const copy = await this.create(root, signal);
    if (!copy) return null;
    const opened: ChatCopy = { copy, busy: true };
    this.#held.set(chatId, opened);
    await this.#closeIdle(MAX_CHAT_COPIES); // Other chats can have started at the same time.
    return opened;
  }

  /** The oldest go first. */
  async #closeIdle(keep: number): Promise<void> {
    const idle = [...this.#held].filter(([, c]) => !c.busy).map(([id]) => id);
    for (const id of idle.slice(0, Math.max(0, this.#held.size - keep))) await this.close(id);
  }

  /** Call it when a chat is closed. A copy in use goes away after the answer. */
  async close(chatId: string): Promise<void> {
    const held = this.#held.get(chatId);
    this.#held.delete(chatId);
    // What cannot be deleted now goes with the next start.
    if (held && !held.busy) await held.copy.dispose().catch(() => {});
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.#held.keys()].map((id) => this.close(id)));
  }

  /** After an answer. A copy of a chat that was closed meanwhile goes away. */
  async release(chatId: string, used: ChatCopy): Promise<void> {
    used.busy = false;
    if (this.#held.get(chatId) !== used) await used.copy.dispose().catch(() => {});
  }
}
