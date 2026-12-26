import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import type { T4vnVscodeAuth } from "./auth.ts";
import {
  buildFeedbackHtml,
  formatFeedback,
  readFeedback,
  sendFeedback,
  type SendResult,
} from "./feedback-form.ts";
import { currentUiLanguage } from "./i18n.ts";

const CONTACT_PAGES = { vi: "https://t4vn.com/vi/contact/", en: "https://t4vn.com/contact/" } as const;

const PROBLEMS: Readonly<Record<Exclude<SendResult, "sent" | "not-accepted">, string>> = {
  "bad-email": "Địa chỉ email không đúng.",
  busy: "Bạn gửi quá nhiều lần. Hãy thử lại sau.",
  failed: "Chưa gửi được. Hãy kiểm tra mạng rồi thử lại.",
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
    const panel = vscode.window.createWebviewPanel("vibecode.feedback", tr("Gửi góp ý"), vscode.ViewColumn.Active, {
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
    if (!feedback) return tr("Hãy trả lời ba câu đầu tiên.");
    const message = formatFeedback(feedback, this.#app);
    const lang = currentUiLanguage();

    if (!this.#auth.getAccessToken()) {
      const answer = await vscode.window.showInformationMessage(
        tr("Đăng nhập T4VN để gửi góp ý ngay tại đây, hoặc dùng trang liên hệ trên trình duyệt."),
        tr("Đăng nhập"),
        tr("Mở trang liên hệ"),
      );
      if (!isOpen()) return null;
      if (answer === tr("Mở trang liên hệ")) return this.#openContactPage(message, lang);
      if (answer !== tr("Đăng nhập")) return tr("Chưa gửi.");
      try {
        await this.#auth.login();
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
      if (!isOpen()) return null;
    }
    const token = this.#auth.getAccessToken();
    if (!token) return tr("Chưa gửi. Hãy đăng nhập lại.");

    const result = await sendFeedback({
      origin: this.#auth.getAccountOrigin(),
      token,
      email: feedback.email,
      message,
      lang,
    });
    if (result === "sent") {
      void vscode.window.showInformationMessage(tr("Cảm ơn bạn! Góp ý đã được gửi."));
      return null;
    }
    if (result !== "not-accepted") return tr(PROBLEMS[result]);
    const answer = await vscode.window.showWarningMessage(
      tr("T4VN chưa nhận góp ý từ app. Gửi qua trang liên hệ? Nội dung sẽ được chép sẵn cho bạn."),
      tr("Mở trang liên hệ"),
    );
    return answer && isOpen() ? this.#openContactPage(message, lang) : tr("Chưa gửi.");
  }

  async #openContactPage(message: string, lang: "vi" | "en"): Promise<string> {
    await vscode.env.clipboard.writeText(message);
    await vscode.env.openExternal(vscode.Uri.parse(CONTACT_PAGES[lang]));
    return tr("Đã chép nội dung. Hãy dán vào trang liên hệ rồi gửi.");
  }

  dispose(): void {
    this.#panel?.dispose();
  }
}
