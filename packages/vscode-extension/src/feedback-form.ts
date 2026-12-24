import { randomBytes } from "node:crypto";
import { escapeHtml } from "./webview-ui-kit.ts";

/** The feedback form and its request, which uses the same API as the contact page of t4vn.com. */

const MAX_TEXT = 3_000;
const KINDS = ["General feedback", "Bug report", "Feature request"] as const;
const FEATURES = ["Vibecode Studio", "Chat", "Team and Autopilot", "Specs", "Debug and deploy", "Installation and updates", "Other"] as const;
const SATISFACTION = ["Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"] as const;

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
  const select = (id: string, label: string, choices: readonly string[]) =>
    `<label for="${id}">${label}</label>
    <select id="${id}">${choices.map((c) => `<option>${escapeHtml(c)}</option>`).join("")}</select>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
<title>Give Feedback</title>
<style nonce="${nonce}">
  body { max-width: 560px; margin: 0 auto; padding: 24px 16px; font-family: var(--vscode-font-family); font-size: 13px; color: var(--vscode-foreground); }
  h1 { font-size: 20px; margin: 0 0 16px; }
  label, legend { display: block; margin: 14px 0 6px; font-weight: 600; padding: 0; }
  select, textarea, input[type="email"] { box-sizing: border-box; width: 100%; padding: 7px 8px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 4px; }
  textarea { min-height: 110px; resize: vertical; }
  fieldset { border: 0; margin: 14px 0 0; padding: 0; }
  legend { margin-top: 0; }
  .levels { display: flex; flex-wrap: wrap; gap: 6px; }
  .levels label { flex: 1 1 90px; margin: 0; padding: 8px 6px; font-weight: 400; text-align: center; border: 1px solid var(--vscode-panel-border); border-radius: 4px; cursor: pointer; }
  .levels input { display: block; margin: 0 auto 4px; accent-color: var(--vscode-focusBorder); }
  .levels label:has(:checked) { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
  :focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .note { margin: 14px 0; color: var(--vscode-descriptionForeground); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  button { padding: 6px 14px; font: inherit; border: 0; border-radius: 4px; cursor: pointer; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button[type="submit"] { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button:disabled { opacity: .6; cursor: default; }
</style>
</head>
<body>
<h1>Give Feedback</h1>
<form id="form">
  ${select("kind", "What kind of feedback?", KINDS)}
  ${select("feature", "Which part is it about?", FEATURES)}
  <fieldset>
    <legend>How satisfied are you?</legend>
    <div class="levels">${SATISFACTION.map((s) => `<label><input type="radio" name="satisfaction" value="${s}" required />${s}</label>`).join("")}</div>
  </fieldset>
  <label for="text">Your feedback (optional)</label>
  <textarea id="text" maxlength="${MAX_TEXT}"></textarea>
  <label for="email">Email for a reply (optional)</label>
  <input id="email" type="email" maxlength="200" />
  <p class="note">Sent to T4VN with your T4VN account name, and &ldquo;${escapeHtml(app)}&rdquo;. Your code, chat and files are not included. Do not write passwords or keys here.</p>
  <p id="status" role="status"></p>
  <div class="actions">
    <button type="button" id="cancel">Cancel</button>
    <button type="submit" id="submit">Submit Feedback</button>
  </div>
</form>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  byId("cancel").addEventListener("click", () => vscode.postMessage({ type: "cancel" }));
  byId("form").addEventListener("submit", (e) => {
    e.preventDefault();
    byId("submit").disabled = true;
    byId("status").textContent = "Sending…";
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
