import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { readAgentSettings } from "../agents/agent-controller.ts";
import type { RoundtableEntry } from "../agents/meeting.ts";
import { type SteerRoleKey, type SteerTargetInput, normalizeSteerTarget } from "../agents/steering-queue.ts";
import type { ChatEvent } from "../chat-service.ts";
import {
  type LiveFeedActionMessage,
  LiveFeedPanel,
  openReadOnlyCopyDiff,
  scrubFeedText,
} from "../live-feed.ts";
import type { AppParts } from "./app-parts.ts";
import { agentRoot } from "./workspace-context.ts";

/** What the user does on the Live Feed: steer, pause, discuss, and look at a copy. */
export class LiveFeedActions {
  readonly #app: AppParts;
  panel: LiveFeedPanel | null = null;
  readonly #copySnapshots = new Map<string, Map<string, string>>();
  readonly #roundtableHistory = new Map<string, RoundtableEntry[]>();

  constructor(app: AppParts) {
    this.#app = app;
  }

  /** Shows on the Live Feed what the AIs of a chat do. */
  onChatEvent(event: ChatEvent): void {
    if (event.type === "forgotten") {
      this.panel?.deleteChat(event.chat.id);
      this.#copySnapshots.delete(event.chat.id);
      this.#roundtableHistory.delete(event.chat.id);
    } else if (event.type === "copied") {
      this.#recordCopySnapshot(event.chat.id, event.path, event.content);
    } else if (event.type === "started" || event.type === "feed" || event.type === "finished") {
      const { chat } = event;
      if (event.type === "feed") this.panel?.recordItem(chat.id, event.item, chat.title);
      this.panel?.setRunMeta(chat.id, {
        title: chat.title || "Chat",
        stage: event.type === "feed" ? event.item.stage : event.type === "finished" ? "done" : event.spec ? "meeting" : "planner",
        running: event.type !== "finished",
        paused: event.type === "feed" && event.paused,
      });
    }
  }

  setPanel(panel: LiveFeedPanel): void {
    this.panel = panel;
  }

  open(chatId?: string): void {
    this.panel?.open(chatId ?? this.#app.chats.current.id);
  }

  #recordCopySnapshot(chatId: string, relPath: string, content: string): void {
    let map = this.#copySnapshots.get(chatId);
    if (!map) {
      map = new Map();
      this.#copySnapshots.set(chatId, map);
    }
    if (!map.has(relPath) && map.size >= 32) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(relPath, content);
    this.panel?.copyPreviews.setSnapshot(chatId, relPath, content);
  }

  async handleAction(chatId: string, action: LiveFeedActionMessage): Promise<void> {
    const targetChat = this.#app.chats.all.find((c) => c.id === chatId) ?? this.#app.chats.current;
    const queue = this.#app.chats.steeringQueues.get(targetChat.id);
    switch (action.type) {
      case "selectChat":
        return;
      case "openTeamBoard":
        await this.#app.team.open();
        return;
      case "stopRun":
        targetChat.abort?.abort();
        this.#app.chats.roundtableAborts.get(targetChat.id)?.abort();
        this.#app.chats.compactingChats.get(targetChat.id)?.abort();
        return;
      case "togglePause": {
        if (!queue || !targetChat.isBusy) return;
        if (queue.isPaused || queue.isPauseRequested) {
          queue.resume();
          this.panel?.setRunMeta(targetChat.id, { paused: false });
        } else {
          queue.pauseAfterStep();
          this.panel?.setRunMeta(targetChat.id, { paused: true });
        }
        await this.#app.page.refresh();
        return;
      }
      case "openCopyDiff": {
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!folder || !this.panel) return;
        const snap = this.#copySnapshots.get(targetChat.id)?.get(action.path);
        if (snap === undefined) {
          void vscode.window.showInformationMessage(tr("Bản xem trước của tệp này không còn trong bộ nhớ tạm."));
          return;
        }
        await openReadOnlyCopyDiff({
          provider: this.panel.copyPreviews,
          workspaceRootUri: folder,
          chatId: targetChat.id,
          relPath: action.path,
          copyContent: snap,
        });
        return;
      }
      case "interruptRole": {
        if (!queue || !targetChat.isBusy) return;
        const target = normalizeSteerTarget(action.target as SteerTargetInput);
        if (target === "all") return;
        const ok = queue.interruptRole(target as SteerRoleKey, action.text);
        this.panel?.recordItem(
          targetChat.id,
          {
            stage: "coder",
            lane: target === "coder-2" ? "lane-2" : target === "coder-1" ? "lane-1" : "shared",
            roleLabel: tr("Bạn"),
            backendLabel: ok ? tr("Ngắt và làm lại vai") : tr("Đã đạt giới hạn ngắt vai"),
            kind: ok ? "steer" : "warning",
            text: action.text,
          },
          targetChat.title,
        );
        return;
      }
      case "promoteToSteer": {
        if (queue && targetChat.isBusy) {
          const note = queue.steer(action.text, "all");
          if (note) {
            this.panel?.recordItem(
              targetChat.id,
              {
                stage: "planner",
                lane: "shared",
                roleLabel: tr("Bạn"),
                backendLabel: tr("Chỉ đạo chung"),
                kind: "steer",
                text: note.text,
              },
              targetChat.title,
            );
          }
        } else {
          this.#app.chats.draft = action.text;
          await this.#app.page.refresh();
        }
        return;
      }
      case "steerOrDiscuss": {
        const text = action.text.trim();
        if (!text) return;
        const isPausedTeamRun = Boolean(queue && (queue.isPaused || queue.isPauseRequested));
        const isLiveSteer = Boolean(
          queue && targetChat.isBusy && !isPausedTeamRun && targetChat.status !== "asks",
        );
        if (isLiveSteer && queue) {
          const note = queue.steer(text, action.target as SteerTargetInput);
          if (note) {
            this.panel?.recordItem(
              targetChat.id,
              {
                stage: "coder",
                lane:
                  note.target === "coder-2"
                    ? "lane-2"
                    : note.target === "coder-1"
                      ? "lane-1"
                      : "shared",
                roleLabel: tr("Bạn"),
                backendLabel: `@${note.target}`,
                kind: "steer",
                text: note.text,
              },
              targetChat.title,
            );
          }
          return;
        }
        if (
          this.#app.chats.roundtableAborts.has(targetChat.id) ||
          (targetChat.isBusy && !isPausedTeamRun) ||
          this.#app.chats.compactingChats.has(targetChat.id)
        ) {
          void vscode.window.showWarningMessage(
            tr("Vibecode đang làm việc. Hãy dừng lượt đang chạy trước."),
          );
          return;
        }
        const root = agentRoot();
        const history = this.#roundtableHistory.get(targetChat.id) ?? [];
        const formattedMsg =
          action.target && action.target !== "all" && !text.startsWith("@")
            ? `@${action.target} ${text}`
            : text;
        this.panel?.recordItem(
          targetChat.id,
          {
            stage: "meeting",
            lane: "shared",
            roleLabel: tr("Bạn"),
            backendLabel: tr("Bàn tròn"),
            kind: "roundtable",
            text: formattedMsg,
          },
          targetChat.title,
        );
        const stop = new AbortController();
        this.#app.chats.roundtableAborts.set(targetChat.id, stop);
        this.panel?.setRunMeta(targetChat.id, { discussing: true });
        try {
          const outcome = await this.#app.agents.roundtable({
            engine: readAgentSettings().engine,
            root,
            message: formattedMsg,
            history,
            activeRunContext: targetChat.messages.at(-1)?.text.slice(0, 2_000),
            signal: stop.signal,
            onFeedItem: (item) => {
              this.panel?.recordItem(targetChat.id, item, targetChat.title);
            },
          });
          if (outcome && !stop.signal.aborted && this.#app.chats.all.includes(targetChat)) {
            const updated: RoundtableEntry[] = [
              ...history,
              { speaker: "user" as const, text: formattedMsg },
              ...outcome.replies.map((r): RoundtableEntry => ({ speaker: r.role, text: r.text })),
            ].slice(-12);
            this.#roundtableHistory.set(targetChat.id, updated);
          }
        } catch (err) {
          const isAbort =
            stop.signal.aborted ||
            (err instanceof Error && (err.name === "AbortError" || /aborted/i.test(err.message)));
          if (!isAbort && this.#app.chats.all.includes(targetChat)) {
            const rawMsg = err instanceof Error ? err.message : String(err);
            this.panel?.recordItem(
              targetChat.id,
              {
                stage: "meeting",
                lane: "shared",
                roleLabel: "Vibecode",
                backendLabel: tr("Bàn tròn"),
                kind: "warning",
                status: "error",
                text: scrubFeedText(rawMsg).slice(0, 500) || "Error",
              },
              targetChat.title,
            );
          }
        } finally {
          if (this.#app.chats.roundtableAborts.get(targetChat.id) === stop) {
            this.#app.chats.roundtableAborts.delete(targetChat.id);
          }
          if (!this.#app.chats.roundtableAborts.has(targetChat.id) && this.#app.chats.all.includes(targetChat)) {
            this.panel?.setRunMeta(targetChat.id, { discussing: false });
          }
        }
        return;
      }
    }
  }
}
