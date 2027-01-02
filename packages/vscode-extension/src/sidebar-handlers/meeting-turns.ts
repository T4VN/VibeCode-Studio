import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { readAgentSettings } from "../agents/agent-controller.ts";
import {
  type MeetingDecisions,
  type MeetingOpinion,
  type MeetingRecord,
  type MeetingRoleId,
  summarizeMeetingText,
} from "../agents/meeting.ts";
import { describeAttachments, readMentions } from "../attachments.ts";
import type { Turn } from "../chat-service.ts";
import type { SidebarChatMessage } from "../sidebar-webview.ts";
import { SPEC_PARTS } from "../specs.ts";
import type { AppParts } from "./app-parts.ts";
import { agentRoot } from "./workspace-context.ts";

/** Answers a message with a meeting about a spec. */
export class MeetingTurns {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  async runMeetingRound(
    turn: Turn,
    opts: {
      readonly round: number;
      readonly requestText: string;
      readonly previous?: { readonly record: MeetingRecord; readonly decisions: MeetingDecisions };
      readonly previousMessage?: SidebarChatMessage;
      readonly existingOpinions?: Readonly<Partial<Record<MeetingRoleId, MeetingOpinion>>>;
    },
  ): Promise<void> {
    const root = agentRoot();
    await this.#app.asks.offerSignedInAi(turn);
    const { engine } = readAgentSettings();
    const sent = describeAttachments(turn.attachments, readMentions(root, turn.prompt), root);
    const activeMeta = this.#app.specs.activeSpecMeta(root);
    const specSlug =
      opts.previous?.record.specSlug ??
      opts.previousMessage?.meeting?.specSlug ??
      turn.specSlug ??
      activeMeta.slug;
    const specKind =
      opts.previous?.record.specKind ??
      opts.previousMessage?.meeting?.specKind ??
      turn.specKind ??
      activeMeta.kind;
    const outcome = await this.#app.agents.meeting({
      engine,
      root,
      prompt: opts.requestText,
      specSlug,
      specKind,
      activePowerMcpIds: turn.activePowerMcpIds,
      round: opts.round,
      previous: opts.previous,
      existingOpinions: opts.existingOpinions,
      attachmentsText: [sent.text, turn.powersPrompt].filter(Boolean).join("\n\n") || undefined,
      images: sent.images.length ? sent.images : undefined,
      signal: turn.signal,
      onProgress: (line) => this.#app.chats.showProgress(turn.chat, line),
      onFeedItem: turn.onFeedItem,
    });
    if (!outcome) {
      turn.chat.push({ role: "system", text: tr("Đã dừng trả lời.") });
      return;
    }
    switch (outcome.status) {
      case "cancelled":
        turn.chat.push({ role: "system", text: tr("Đã dừng trả lời.") });
        return;
      case "copy-modified":
      case "too-few-opinions":
        throw new Error(outcome.message);
      case "ready":
      case "chair-failed": {
        const nextRecord = outcome.record;
        if (opts.previousMessage) {
          const prevIdx = turn.chat.messages.indexOf(opts.previousMessage);
          const prevMsg = prevIdx >= 0 ? turn.chat.messages[prevIdx] : undefined;
          if (prevMsg?.meeting && prevIdx >= 0) {
            const prevDecisions = opts.previous?.decisions ?? prevMsg.meeting.decisions;
            const closedRecord: MeetingRecord = {
              ...prevMsg.meeting,
              state: "closed",
              ...(prevDecisions ? { decisions: prevDecisions } : {}),
            };
            turn.chat.messages[prevIdx] = {
              ...prevMsg,
              meeting: closedRecord,
              text: summarizeMeetingText(closedRecord, prevDecisions),
            };
          }
        }
        const usage = this.#app.reports.buildMultiCallUsage(nextRecord.calls, outcome.usage, outcome.costUsd);
        turn.chat.push({
          role: "assistant",
          text: summarizeMeetingText(nextRecord),
          meeting: nextRecord,
          ...(usage ? { usage } : {}),
        });
        return;
      }
    }
  }

  async runWriteMeetingSpec(
    turn: Turn,
    targetMsg: SidebarChatMessage,
    record: MeetingRecord,
    decisions: MeetingDecisions,
  ): Promise<void> {
    const root = agentRoot();
    await this.#app.asks.offerSignedInAi(turn);
    this.#app.chats.showProgress(turn.chat, tr("Đang viết 3 tệp đặc tả theo quyết định của bạn"));
    const { engine } = readAgentSettings();
    const targetIdx = turn.chat.messages.indexOf(targetMsg);
    let scanIdx = targetIdx >= 0 ? targetIdx : turn.chat.messages.length;
    while (scanIdx > 0 && turn.chat.messages[scanIdx - 1]?.role !== "user") {
      scanIdx -= 1;
    }
    const origUser = scanIdx > 0 ? turn.chat.messages[scanIdx - 1] : undefined;
    const attached = origUser?.sent?.length ? describeAttachments(origUser.sent, [], root) : null;
    const activeMeta = this.#app.specs.activeSpecMeta(root);
    const specSlug = record.specSlug ?? turn.specSlug ?? activeMeta.slug;
    const specKind = record.specKind ?? turn.specKind ?? activeMeta.kind;
    const out = await this.#app.agents.writeMeetingSpec({
      engine,
      root,
      record,
      decisions,
      specSlug,
      specKind,
      activePowerMcpIds: turn.activePowerMcpIds,
      images: attached?.images.length ? attached.images : undefined,
      attachmentsText: [attached?.text, turn.powersPrompt].filter(Boolean).join("\n\n") || undefined,
      signal: turn.signal,
      onProgress: (line) => this.#app.chats.showProgress(turn.chat, line),
      onText: this.#app.chats.showStream(turn.chat),
      onFeedItem: turn.onFeedItem,
    });
    if (!out) {
      turn.chat.push({ role: "system", text: tr("Đã dừng trả lời.") });
      return;
    }
    const usage = this.#app.reports.buildMultiCallUsage(1, out.usage, out.costUsd);
    if (out.cutOff) {
      turn.chat.push({
        role: "assistant",
        text: out.text,
        ...(usage ? { usage } : {}),
      });
      turn.chat.push({
        role: "system",
        text: tr("Câu trả lời bị cắt vì vượt giới hạn của model. Tệp chưa viết xong sẽ không có nút áp dụng."),
      });
      return;
    }
    if (out.files.length === 0) {
      turn.chat.push({
        role: "assistant",
        text: out.text || tr("AI chưa xuất ra tệp đặc tả hợp lệ trong .vibecode/specs/."),
        ...(usage ? { usage } : {}),
      });
      if (out.dropped.length > 0) {
        turn.chat.push({
          role: "system",
          text: tr`Đã bỏ qua tệp ngoài thư mục đặc tả: ${out.dropped.join(", ")}`,
        });
      }
      return;
    }
    const completeDraft = out.files.length >= SPEC_PARTS.length;
    if (targetIdx >= 0) {
      const nextRecord: MeetingRecord = {
        ...record,
        state: completeDraft ? "written" : "waiting",
        decisions,
      };
      turn.chat.messages[targetIdx] = {
        ...targetMsg,
        meeting: nextRecord,
        text: summarizeMeetingText(nextRecord, decisions),
      };
    }
    const rootForMeetingBases = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const fileBases = this.#app.turns.pickFileBases(turn.baseline, turn.turnStartInventory, out.files, rootForMeetingBases);
    turn.chat.push({
      role: "assistant",
      text: out.text,
      files: out.files,
      ...(fileBases ? { fileBases } : {}),
      ...(usage ? { usage } : {}),
    });
    if (!completeDraft) {
      turn.chat.push({
        role: "system",
        text: tr("AI chưa viết đủ cả 3 tệp đặc tả. Cuộc họp vẫn mở để bạn bấm viết lại nếu cần."),
      });
    }
    if (out.dropped.length > 0) {
      turn.chat.push({
        role: "system",
        text: tr`Đã bỏ qua tệp ngoài thư mục đặc tả: ${out.dropped.join(", ")}`,
      });
    }
  }
}
