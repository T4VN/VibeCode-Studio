import { tr } from "@vibecode/studio-ui";
import { escapeHtml, svgIcon } from "../../webview-ui-kit.ts";
import { suggestions } from "../studio-state.ts";
import { button, notice } from "./parts.ts";
import type { AiRow, StudioView } from "./view.ts";

/** Before there is a project: the wish, the AI, and the name. */

export function homeScreen(view: StudioView): string {
  const recent = view.recent
    .map(({ path, name }) => `<li><button type="button" class="recent" data-a="openRecent" data-path="${escapeHtml(path)}"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(path)}</span></button></li>`)
    .join("");
  return `<div class="col wide">
<h1 class="big">${tr("Bạn muốn làm gì?")}</h1>
<div class="card pad">
<label class="sr" for="idea">${tr("Ý tưởng của bạn")}</label>
<textarea id="idea" rows="3" maxlength="4000" data-enter="start" autofocus placeholder="${escapeHtml(tr("Ví dụ: trang bán cà phê có giỏ hàng, khách nhập email để đặt món"))}">${escapeHtml(view.idea)}</textarea>
<div class="row spread">${button("openFolder", tr("Mở dự án có sẵn"), "quiet", { from: "idea" })}${button("start", tr("Bắt đầu"), "main", { from: "idea" }, "arrowRight")}</div>
</div>
<p id="need-idea" class="note warn" role="status" hidden>${tr("Gõ một câu về thứ bạn muốn làm, hoặc chọn một gợi ý.")}</p>
<div class="row">${suggestions().map((s) => `<button type="button" class="b line chip" data-fill="${escapeHtml(s.idea)}">${escapeHtml(s.label)}</button>`).join("")}</div>
${recent ? `<section><h2 class="small">${tr("Dự án gần đây")}</h2><ul class="list">${recent}</ul></section>` : ""}
${view.hasFolder ? `<div>${button("backToProject", tr("Quay lại dự án đang mở"), "quiet", {}, "arrowLeft")}</div>` : ""}
</div>`;
}

const AI_STATE: Readonly<Record<AiRow["state"], () => { readonly action: string; readonly label: string; readonly note: string }>> = {
  checking: () => ({ action: "", label: tr("Đang kiểm tra"), note: "" }),
  missing: () => ({ action: "aiInstall", label: tr("Cài"), note: tr("Chưa cài trên máy này") }),
  "signed-out": () => ({ action: "aiLogin", label: tr("Đăng nhập"), note: tr("Chưa đăng nhập") }),
  "signed-in": () => ({ action: "aiUse", label: tr("Dùng"), note: tr("Đã đăng nhập") }),
  ready: () => ({ action: "aiUse", label: tr("Dùng"), note: "" }),
  unknown: () => ({ action: "aiCheck", label: tr("Kiểm tra lại"), note: tr("Chưa rõ đã đăng nhập chưa") }),
};

/** A key of the user's own, tried before it is kept. */
function keyRow({ key }: StudioView): string {
  const about = `<div class="grow"><strong>${tr("Gemini bằng API key")}</strong><span class="muted">${tr("Key lưu trong kho khóa của máy, chỉ gửi tới Google.")}</span></div>`;
  if (!key.open) return `<div class="ai">${about}${button("aiKey", tr("Nhập API key"))}</div>`;
  return `<div class="ai">${about}${button("getKey", tr("Lấy key"), "line", {}, "globe")}
<div class="field full"><label for="key">${tr("API key của Gemini")}</label><input id="key" type="password" maxlength="400" autocomplete="off" spellcheck="false" data-enter="tryKey" autofocus>
${key.error ? notice(key.error, "bad") : ""}
<div class="row">${key.busy ? notice(tr("Đang thử key với Google")) : button("tryKey", tr("Thử và dùng key"), "main", { from: "key" })}</div></div></div>`;
}

export function connectScreen(view: StudioView): string {
  const rows = view.ais
    .map((ai) => {
      const { action, label, note } = AI_STATE[ai.state]();
      const end = action ? button(action, label, ai.state === "signed-in" || ai.state === "ready" ? "main" : "line", { ai: ai.id }) + (ai.state === "unknown" ? button("aiLogin", tr("Đăng nhập"), "quiet", { ai: ai.id }) : "") : `<span class="muted" role="status">${label}</span>`;
      return `<div class="ai"><div class="grow"><strong>${escapeHtml(ai.name)}</strong><span class="muted">${escapeHtml([ai.hint, note].filter(Boolean).join(". "))}</span></div>${end}</div>`;
    })
    .join("");
  const kept = view.idea ? `<div class="kept">${svgIcon("check", 18)}<span>${tr("Đã giữ yêu cầu của bạn:")} <strong>${escapeHtml(view.idea)}</strong></span></div>` : "";
  return `<div class="col wide">
${kept}
<div><h1>${tr("Chọn AI sẽ làm việc này")}</h1><p class="muted">${tr("Chỉ cần làm một lần. Kết nối xong, app tự đi tiếp.")}</p></div>
<div class="card">${rows}
${keyRow(view)}
<div class="ai"><div class="grow"><strong>${tr("AI khác")}</strong><span class="muted">${tr("OpenAI hoặc Claude bằng API key, Ollama, OpenCode, Kiro, Copilot và AI của riêng bạn")}</span></div>${button("settings", tr("Mở Cài đặt"))}</div>
</div>
<div class="row spread">${view.hasFolder ? button("backToProject", tr("Quay lại"), "quiet", {}, "arrowLeft") : button("goHome", tr("Quay lại"), "quiet", {}, "arrowLeft")}
${view.hasFolder ? "" : button("useTemplate", tr("Dùng mẫu, chưa cần AI"), "quiet link")}</div>
</div>`;
}

export function nameScreen(view: StudioView): string {
  const options = view.starters
    .map((s) => `<option value="${s.id}"${s.id === view.starter ? " selected" : ""}>${escapeHtml(s.title)}</option>`)
    .join("");
  const starter = view.starters.find((s) => s.id === view.starter);
  const template = view.withAi
    ? `<p class="muted">${tr("Tạo xong, AI làm ngay theo yêu cầu của bạn.")} <button type="button" class="inline" data-a="useTemplate">${tr("Bắt đầu từ mẫu có sẵn")}</button></p>`
    : `<div class="field"><label for="starter">${tr("Mẫu có sẵn")}</label><select id="starter" data-change="starter">${options}</select><p class="muted">${escapeHtml(starter?.hint ?? "")}</p></div>`;
  return `<div class="col">
<h1>${tr("Đặt tên cho dự án")}</h1>
<div class="field"><label for="pname">${tr("Tên dự án")}</label><input id="pname" type="text" maxlength="60" value="${escapeHtml(view.name)}" data-typed="name" data-enter="create" autofocus>
<p class="muted">${tr("App tự tạo thư mục:")} <span class="path">${escapeHtml(view.folder)}</span> <button type="button" class="inline" data-a="otherPlace">${tr("Đổi chỗ")}</button></p></div>
${template}
<label class="check" for="auto"><input id="auto" type="checkbox" data-change="auto"${view.auto ? " checked" : ""}><span><strong>${tr("Tự áp dụng thay đổi của AI")}</strong><span class="muted">${tr("AI sửa tệp trong dự án này mà không chờ bạn bấm. Bạn vẫn hoàn tác được. Tệp có thể tự chạy lệnh trên máy luôn chờ bạn bấm.")}</span></span></label>
<div class="row">${view.creating ? notice(tr("Đang tạo dự án")) : button("create", view.withAi ? tr("Tạo dự án") : tr("Tạo từ mẫu"), "main", { from: "pname" })}${button("goHome", tr("Quay lại"), "quiet")}</div>
</div>`;
}
