import { isSecurityScanIntent, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { apiAgentOf, readAgentSettings } from "../agents/agent-controller.ts";
import type { Turn } from "../chat-service.ts";
import { ChatSession } from "../chat-session.ts";
import {
  CLARIFY_INSTRUCTIONS,
  CLARIFY_TIMEOUT_MS,
  type ClarifyQuestion,
  addAnswers,
  isShortRequest,
  parseClarifyQuestions,
} from "../clarify.ts";
import type { AppParts } from "./app-parts.ts";
import { getConfig } from "./workspace-context.ts";

/** What is asked before an AI starts: which AI to use, and short choices about a short request. */
export class FirstQuestions {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  /** Someone who is signed in to an AI should not need a key for the one that is set at first. */
  async offerSignedInAi({ chat, prompt, mode, spec, signal }: Turn): Promise<void> {
    if (readAgentSettings().engine !== "api" || (mode !== "chat" && !spec)) return;
    const { provider } = getConfig();
    if (provider === "custom" || (await this.#app.secrets.getKey(provider))) return;
    // The security check works without an AI, and the user's own list of stand-ins comes first.
    if (this.#app.page.strixOptIn || isSecurityScanIntent(prompt) || (await this.#app.agents.nextFallback(new Set([apiAgentOf(provider)])))) return;
    this.#app.chats.showProgress(chat, tr("Đang tìm các AI của bạn"));
    await this.#app.agents.offerSignedIn(apiAgentOf(provider), signal);
    signal.throwIfAborted();
    chat.progress = [];
  }

  /** The request with the user's quick choices, when it is short and starts a project. */
  async clarify(turn: Turn): Promise<string> {
    const { chat, prompt, signal } = turn;
    const wanted =
      this.#app.page.emptyProject && vscode.workspace.isTrusted !== false && !turn.spec && turn.mode !== "autopilot" && turn.attachments.length === 0 && isShortRequest(prompt) &&
      !chat.messages.some((m) => m.role === "assistant") && chat.messages.at(-1)?.text === prompt &&
      vscode.workspace.getConfiguration("vibecode").get<boolean>("clarifyShortPrompts") !== false;
    if (!wanted) return prompt;
    this.#app.chats.showProgress(chat, tr("Đang xem có cần hỏi thêm gì không"));
    const { text } = await this.#app.turns.writeText(CLARIFY_INSTRUCTIONS, prompt, AbortSignal.any([signal, AbortSignal.timeout(CLARIFY_TIMEOUT_MS)]));
    const questions = parseClarifyQuestions(text ?? "");
    const picks = questions.length ? await this.#askQuestions(chat, questions, signal) : null;
    signal.throwIfAborted();
    chat.progress = [];
    const full = picks ? addAnswers(prompt, questions, picks) : prompt;
    // The choices stay in the chat, for the user and for the next message.
    chat.messages[chat.messages.length - 1] = { ...chat.messages.at(-1)!, text: full };
    await this.#app.page.refresh();
    return full;
  }

  #askQuestions(chat: ChatSession, questions: readonly ClarifyQuestion[], signal: AbortSignal): Promise<readonly unknown[] | null> {
    if (signal.aborted) return Promise.resolve(null);
    this.#app.chats.tellUser(chat, tr`AI đang hỏi bạn: ${chat.title}`);
    return new Promise((resolve) => {
      const answer = (picks: readonly unknown[] | null) => {
        signal.removeEventListener("abort", onAbort);
        chat.clarify = null;
        resolve(picks);
      };
      const onAbort = () => answer(null);
      signal.addEventListener("abort", onAbort, { once: true });
      chat.clarify = { questions, answer };
      void this.#app.page.refresh();
    });
  }
}
