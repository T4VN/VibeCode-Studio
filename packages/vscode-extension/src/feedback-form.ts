import { tr, uiLanguage } from "@vibecode/studio-ui";
import { randomBytes } from "node:crypto";
import { escapeHtml, pageColorsCss } from "./webview-ui-kit.ts";

/** The feedback form and its request, which uses the same API as the contact page of t4vn.com. */

const MAX_TEXT = 3_000;
const KINDS = ["General feedback", "Bug report", "Feature request"] as const;
const FEATURES = ["Vibecode Studio", "Chat", "Team and Autopilot", "Specs", "Debug and deploy", "Installation and updates", "Other"] as const;
const SATISFACTION = ["Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"] as const;

/** What the form shows. T4VN receives the English answers above. */
const NAMES: Readonly<Record<(typeof KINDS)[number] | (typeof FEATURES)[number] | (typeof SATISFACTION)[number], string>> = {
  "General feedback": "Góp ý chung",
  "Bug report": "Báo lỗi",
  "Feature request": "Đề xuất tính năng",
  "Vibecode Studio": "Vibecode Studio",
  Chat: "Chat",
  "Team and Autopilot": "Team và Autopilot",
  Specs: "Đặc tả",
  "Debug and deploy": "Debug và đăng web",
  "Installation and updates": "Cài đặt và cập nhật",
  Other: "Khác",
  "Very dissatisfied": "Rất không hài lòng",
  Dissatisfied: "Không hài lòng",
  Neutral: "Bình thường",
  Satisfied: "Hài lòng",
  "Very satisfied": "Rất hài lòng",
};

export interface Feedback {
  readonly kind: string;
  readonly feature: string;
  readonly satisfaction: string;
  readonly text: string;
  readonly email: string;
}

/** Null when a required answer is missing. Everything comes from a web page, so it is checked here. */
export function readFeedback(msg: Record<string, unknown>): Feedback | null {
  const oneOf = (value: unknown, allowed: readonly string[]) => allowed.find((a) => a === value);
  const kind = oneOf(msg.kind, KINDS);
  const feature = oneOf(msg.feature, FEATURES);
  const satisfaction = oneOf(msg.satisfaction, SATISFACTION);
  if (!kind || !feature || !satisfaction) return null;
  return {
    kind,
    feature,
    satisfaction,
    text: String(msg.text ?? "").trim().slice(0, MAX_TEXT),
    email: String(msg.email ?? "").trim(),
  };
}

export function formatFeedback(feedback: Feedback, app: string): string {
  return [
    `App: ${app}`,
    `Kind: ${feedback.kind}`,
    `Feature: ${feedback.feature}`,
    `Satisfaction: ${feedback.satisfaction}`,
    ...(feedback.text ? ["", feedback.text] : []),
  ].join("\n");
}

export type SendResult = "sent" | "not-accepted" | "bad-email" | "busy" | "failed";

/** Sends as the signed-in user. Without a session the API wants a browser and a captcha. */
export async function sendFeedback(
  opts: { readonly origin: string; readonly token: string; readonly email: string; readonly message: string; readonly lang: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  try {
    const res = await fetchImpl(`${opts.origin}/api/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.token}` },
      body: JSON.stringify({ topic: "feedback", email: opts.email, message: opts.message, lang: opts.lang }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return "sent";
    if (res.status === 401 || res.status === 403) return "not-accepted";
    if (res.status === 429) return "busy";
    const body = (await res.json().catch(() => null)) as { fields?: unknown } | null;
    return Array.isArray(body?.fields) && body.fields.includes("email") ? "bad-email" : "failed";
  } catch {
    return "failed";
  }
}

export function buildFeedbackHtml(app: string): string {
  const nonce = randomBytes(16).toString("base64");
  const select = (id: string, label: string, choices: readonly (keyof typeof NAMES)[]) =>
    `<label for="${id}">${label}</label>
    <select id="${id}">${choices.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(tr(NAMES[c]))}</option>`).join("")}</select>`;
  return `<!DOCTYPE html>
<html lang="${uiLanguage()}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
<title>${tr("Gửi góp ý")}</title>
<style nonce="${nonce}">${pageColorsCss()}
  body { max-width: 560px; margin: 0 auto; padding: 24px 16px; font-family: var(--vscode-font-family, sans-serif); font-size: 13px; background: var(--vscode-editor-background, var(--vb-bg)); color: var(--vb-text); }
  h1 { font-size: 20px; margin: 0 0 16px; color: var(--vb-bright); }
  label, legend { display: block; margin: 14px 0 6px; font-weight: 600; padding: 0; color: var(--vb-bright); }
  select, textarea, input[type="email"] { box-sizing: border-box; width: 100%; padding: 7px 8px; font: inherit; color: var(--vb-bright); background: var(--vb-field); border: 1px solid var(--vb-border-strong); border-radius: 6px; }
  textarea { min-height: 110px; resize: vertical; }
  fieldset { border: 0; margin: 14px 0 0; padding: 0; }
  legend { margin-top: 0; }
  .levels { display: flex; flex-wrap: wrap; gap: 6px; }
  .levels label { flex: 1 1 90px; margin: 0; padding: 8px 6px; font-weight: 400; text-align: center; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); color: var(--vb-text); border-radius: 6px; cursor: pointer; }
  .levels input { display: block; margin: 0 auto 4px; accent-color: var(--vb-accent); }
  .levels label:has(:checked) { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); }
  .note { margin: 14px 0; color: var(--vb-muted); line-height: 1.45; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  button { padding: 6px 14px; font: inherit; font-weight: 500; border: 1px solid var(--vb-border-strong); border-radius: 6px; cursor: pointer; color: var(--vb-bright); background: var(--vb-surface-soft); }
  button:hover:not(:disabled) { border-color: var(--vb-accent-border); }
  button[type="submit"] { color: var(--vb-on-accent); background: var(--vb-accent); border-color: var(--vb-accent-line); }
  button[type="submit"]:hover:not(:disabled) { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
  button:disabled { opacity: .6; cursor: default; }
</style>
</head>
<body>
<h1>${tr("Gửi góp ý")}</h1>
<form id="form">
  ${select("kind", tr("Bạn muốn gửi gì?"), KINDS)}
  ${select("feature", tr("Về phần nào?"), FEATURES)}
  <fieldset>
    <legend>${tr("Bạn hài lòng đến đâu?")}</legend>
    <div class="levels">${SATISFACTION.map((s) => `<label><input type="radio" name="satisfaction" value="${s}" required />${tr(NAMES[s])}</label>`).join("")}</div>
  </fieldset>
  <label for="text">${tr("Nội dung (không bắt buộc)")}</label>
  <textarea id="text" maxlength="${MAX_TEXT}"></textarea>
  <label for="email">${tr("Email để nhận trả lời (không bắt buộc)")}</label>
  <input id="email" type="email" maxlength="200" />
  <p class="note">${tr("Góp ý được gửi tới T4VN kèm tên tài khoản T4VN của bạn và &ldquo;")}${escapeHtml(app)}${tr("&rdquo;. Code, đoạn chat và tệp của bạn không được gửi kèm. Đừng ghi mật khẩu hoặc key vào đây.")}</p>
  <p id="status" role="status"></p>
  <div class="actions">
    <button type="button" id="cancel">${tr("Hủy")}</button>
    <button type="submit" id="submit">${tr("Gửi")}</button>
  </div>
</form>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  byId("cancel").addEventListener("click", () => vscode.postMessage({ type: "cancel" }));
  byId("form").addEventListener("submit", (e) => {
    e.preventDefault();
    byId("submit").disabled = true;
    byId("status").textContent = "${tr("Đang gửi…")}";
    vscode.postMessage({
      type: "submit",
      kind: byId("kind").value,
      feature: byId("feature").value,
      satisfaction: document.querySelector('input[name="satisfaction"]:checked')?.value,
      text: byId("text").value,
      email: byId("email").value,
    });
  });
  window.addEventListener("message", (e) => {
    byId("submit").disabled = false;
    byId("status").textContent = String(e.data?.status ?? "");
  });
</script>
</body>
</html>`;
}
