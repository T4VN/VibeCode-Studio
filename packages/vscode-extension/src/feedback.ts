import * as vscode from "vscode";
import type { T4vnVscodeAuth } from "./auth.ts";
import {
  buildFeedbackHtml,
  formatFeedback,
  readFeedback,
  sendFeedback,
  type SendResult,
} from "./feedback-form.ts";

const CONTACT_PAGES = { vi: "https://t4vn.com/vi/contact/", en: "https://t4vn.com/contact/" } as const;

const PROBLEMS: Readonly<Record<Exclude<SendResult, "sent" | "not-accepted">, string>> = {
  "bad-email": "This email address is not valid.",
  busy: "Too many messages in a short time. Please try again later.",
  failed: "Could not send it. Check your connection and try again.",
};

/** Shows the form in an editor tab, so that it keeps what was typed. */
export class FeedbackForm implements vscode.Disposable {
  readonly #auth: T4vnVscodeAuth;
  readonly #app: string;
  #panel: vscode.WebviewPanel | null = null;

  constructor(auth: T4vnVscodeAuth, version: string) {
    this.#auth = auth;
    this.#app = `Vibecode Studio ${version} (${process.platform})`;
  }

  open(): void {
    if (this.#panel) {
      this.#panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("vibecode.feedback", "Give Feedback", vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [],
    });
    this.#panel = panel;
    panel.onDidDispose(() => (this.#panel = null));
    panel.webview.onDidReceiveMessage(async (msg: Record<string, unknown>) => {
      if (msg.type === "cancel") panel.dispose();
      else if (msg.type === "submit") {
        const status = await this.#submit(msg, () => this.#panel === panel).catch((err: unknown) => (err instanceof Error ? err.message : String(err)));
        if (status === null) panel.dispose();
        else if (this.#panel === panel) void panel.webview.postMessage({ status });
      }
    });
    panel.webview.html = buildFeedbackHtml(this.#app);
  }

  /** What to tell the user, or null when the form is done. Closing the form cancels it. */
  async #submit(msg: Record<string, unknown>, isOpen: () => boolean): Promise<string | null> {
    const feedback = readFeedback(msg);
    if (!feedback) return "Please answer the first three questions.";
    const message = formatFeedback(feedback, this.#app);
    const lang = vscode.env.language.startsWith("vi") ? "vi" : "en";

    if (!this.#auth.getAccessToken()) {
      const answer = await vscode.window.showInformationMessage(
        "Sign in to T4VN to send feedback from here, or use the contact page in your browser.",
        "Sign In",
        "Open Contact Page",
      );
      if (!isOpen()) return null;
      if (answer === "Open Contact Page") return this.#openContactPage(message, lang);
      if (answer !== "Sign In") return "Not sent.";
      try {
        await this.#auth.login();
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
      if (!isOpen()) return null;
    }
    const token = this.#auth.getAccessToken();
    if (!token) return "Not sent. Please sign in again.";

    const result = await sendFeedback({
      origin: this.#auth.getAccountOrigin(),
      token,
      email: feedback.email,
      message,
      lang,
    });
    if (result === "sent") {
      void vscode.window.showInformationMessage("Thank you! Your feedback was sent.");
      return null;
    }
    if (result !== "not-accepted") return PROBLEMS[result];
    const answer = await vscode.window.showWarningMessage(
      "T4VN did not accept feedback from the app. Send it on the contact page instead? Your text is copied to the clipboard.",
      "Open Contact Page",
    );
    return answer && isOpen() ? this.#openContactPage(message, lang) : "Not sent.";
  }

  async #openContactPage(message: string, lang: "vi" | "en"): Promise<string> {
    await vscode.env.clipboard.writeText(message);
    await vscode.env.openExternal(vscode.Uri.parse(CONTACT_PAGES[lang]));
    return "Your text is copied. Paste it into the message on the contact page and send it there.";
  }

  dispose(): void {
    this.#panel?.dispose();
  }
}
