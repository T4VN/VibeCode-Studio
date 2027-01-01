import { DEPLOY_PROVIDERS, DEPLOY_PROVIDER_IDS } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { escapeHtml, svgIcon } from "../../webview-ui-kit.ts";
import { button, iconButton, logo, markLine, notice } from "./parts.ts";
import type { ChatRow, StudioView } from "./view.ts";

/** With a project: making it, checking it, and putting it online. */

function chatRow(row: ChatRow, busy: boolean): string {
  if (row.role === "user") return `<div class="you">${row.html}</div>`;
  const open = row.files.filter((file) => !file.applied);
  // The rest went in by itself, so it has to be said why these did not.
  const waits = open.length > 0 && open.every((file) => file.risky);
  const files = row.files.length
    ? `<div class="files"><strong>${waits ? tr`Chờ bạn bấm Áp dụng: ${open.length} tệp` : open.length ? tr`Thay đổi đề xuất: ${row.files.length} tệp` : tr`Đã áp dụng ${row.files.length} tệp`}</strong><ul>${row.files
        .map((file) => `<li>${file.applied ? svgIcon("check", 14) : '<span class="dot still"></span>'} ${escapeHtml(file.path)}</li>`)
        .join("")}</ul>${waits ? `<span class="muted">${tr("Tệp loại này có thể tự chạy lệnh trên máy, chứa bí mật hoặc đổi cách AI làm việc, nên app không bao giờ tự áp dụng.")}</span>` : ""}${
        open.length
          ? `<div class="row">${busy ? "" : button("apply", tr("Áp dụng"), "main", { index: row.index })}${button("diff", tr("Xem khác biệt"), "quiet", { index: row.index })}</div>`
          : ""
      }</div>`
    : "";
  return `<div class="ai-says ${row.role}">${row.html}${files}</div>`;
}

export function chatPart(view: StudioView): string {
  const { chat } = view;
  const waits =
    chat.asks === "plan"
      ? `<div class="files"><strong>${tr("Kế hoạch đang chờ bạn duyệt")}</strong><div class="row">${button("planYes", tr("Duyệt và làm"), "main")}${button("planNo", tr("Không làm"), "quiet")}</div></div>`
      : chat.asks === "other"
        ? `<div class="files"><strong>${tr("AI đang chờ bạn trả lời")}</strong><div class="row">${button("fullChat", tr("Mở chat đầy đủ để trả lời"), "main")}</div></div>`
        : "";
  const work = chat.busy && !chat.asks
    ? `<div class="work" role="status">${(chat.steps.length ? chat.steps : [tr("Đang làm")])
        .map((step, i, all) => `<div class="${i === all.length - 1 ? "now" : ""}">${i === all.length - 1 ? '<span class="dot"></span>' : svgIcon("check", 14)}<span>${escapeHtml(step)}</span></div>`)
        .join("")}</div>${chat.streamHtml ? `<div class="ai-says">${chat.streamHtml}</div>` : ""}`
    : "";
  const queued = chat.queued.map(({ id, text }) => `<div class="you wait">${tr("Chờ gửi:")} ${escapeHtml(text)}<div class="row">${chat.busy ? "" : button("sendQueued", tr("Gửi"), "line", { value: id })}${button("removeQueued", tr("Bỏ"), "quiet", { value: id })}</div></div>`).join("");
  const undo = chat.undoIndex !== null && !chat.busy ? `<div>${button("undo", tr("Hoàn tác thay đổi vừa rồi"), "quiet link", { index: chat.undoIndex }, "undo")}</div>` : "";
  const hello = chat.rows.length || chat.busy || chat.unsent ? "" : `<div class="ai-says">${escapeHtml(chat.hint)}</div>`;
  const unsent = chat.unsent
    ? `<div class="you wait">${tr("Chờ gửi:")} ${escapeHtml(chat.unsent.text)}</div><div class="files"><strong>${chat.unsent.why === "ai" ? tr("Chưa kết nối AI") : tr("Thư mục này chưa được tin cậy")}</strong><span class="muted">${
        chat.unsent.why === "ai" ? tr("Kết nối xong, app tự gửi tin này.") : tr("Tin cậy thư mục xong, app tự gửi tin này.")
      }</span><div class="row">${chat.unsent.why === "ai" ? button("connect", tr("Kết nối AI"), "main") : button("trust", tr("Xem lựa chọn"), "main")}${button("editUnsent", tr("Sửa lại tin"), "quiet")}</div></div>`
    : "";
  const noAi = view.aiReady || chat.unsent ? "" : `<div class="files"><strong>${tr("Chưa kết nối AI")}</strong><span class="muted">${tr("Kết nối khi bạn muốn sửa bằng lời. Xem thử, kiểm thử và lên mạng vẫn dùng được.")}</span><div class="row">${button("connect", tr("Kết nối AI"))}</div></div>`;
  return hello + chat.rows.map((row) => chatRow(row, chat.busy)).join("") + work + waits + queued + undo + unsent + noAi;
}

/** Only in projects that Studio has made. */
export const autoPart = ({ auto }: StudioView): string =>
  auto === null
    ? ""
    : `<button type="button" class="b quiet" data-a="auto" aria-pressed="${auto}">${svgIcon(auto ? "check" : "shield", 16)}<span>${auto ? tr("Tự áp dụng thay đổi của AI: đang bật") : tr("Tự áp dụng thay đổi của AI: đang tắt")}</span></button>`;

export function barPart(view: StudioView): string {
  const runs = view.preview.state === "running";
  const size = (id: string, label: string, icon: string): string =>
    `<button type="button" class="b line icon" data-size="${id}" aria-pressed="false" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></button>`;
  const sizes = runs && !view.code.open
    ? size("desk", tr("Cỡ máy tính"), '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M9 21h6"/>') +
      size("phone", tr("Cỡ điện thoại"), '<rect x="7" y="3" width="10" height="18" rx="2.5"/>') +
      iconButton("reload", tr("Tải lại trang"), "refresh") +
      iconButton("browser", tr("Mở trong trình duyệt"), "globe")
    : "";
  return `<div class="row">${sizes}</div>${runs ? button("goVerify", tr("Kiểm tra xem chạy đúng chưa"), "main", {}, "arrowRight") : ""}`;
}

/** What is in the place of the page while there is none. Empty while the page is on screen. */
export function stagePart(view: StudioView): string {
  const { code, preview } = view;
  if (code.open) {
    const list = code.files.map((file) => `<button type="button" class="file" data-a="openCode" data-file="${escapeHtml(file)}"${file === code.file ? ' aria-current="true"' : ""}>${escapeHtml(file)}</button>`).join("");
    const body = code.file
      ? code.text === null
        ? `<p class="muted pad">${tr("Tệp này quá lớn hoặc không phải chữ nên không hiện ở đây.")}</p>`
        : `<pre tabindex="0">${escapeHtml(code.text)}</pre>`
      : `<p class="muted pad">${code.files.length ? tr("Chọn một tệp để đọc.") : tr("Dự án chưa có tệp nào.")}</p>`;
    return `<div class="card code"><nav aria-label="${escapeHtml(tr("Tệp của dự án"))}">${list}</nav><div class="grow"><div class="row spread head"><strong class="path">${escapeHtml(code.file)}</strong>${code.file ? button("editFile", tr("Mở trong trình soạn thảo"), "quiet", { file: code.file }) : ""}</div>${body}</div></div>`;
  }
  if (preview.state === "running") return "";
  const [title, text, actions] =
    preview.state === "starting"
      ? [tr("Đang mở trang"), preview.detail ? tr`Đang chạy ${preview.detail}. Lần đầu có thể lâu hơn.` : "", ""]
      : preview.state === "ask"
        ? [tr("Chạy thử dự án?"), tr`App sẽ chạy lệnh ${preview.detail} trên máy này để mở trang.`, button("runPreview", tr("Chạy thử"), "main", {}, "play")]
        : preview.state === "blocked"
          ? [tr("Trang này không cho hiện trong Studio"), tr("Trang tự chặn việc hiện trong khung của trang khác. App giữ nguyên lớp bảo vệ đó."), button("browser", tr("Mở trong trình duyệt"), "main") + button("goVerify", tr("Kiểm thử"))]
          : preview.state === "failed"
            ? [tr("Chưa mở được trang"), preview.detail, (view.chat.busy ? "" : button("fixPreview", tr("Nhờ AI sửa"), "main")) + button("runPreview", tr("Thử lại")) + button("terminal", tr("Xem chi tiết"), "quiet")]
            : [
                view.chat.busy ? tr("AI đang làm trang") : tr("Chưa có trang để xem"),
                view.chat.busy ? tr("Trang sẽ hiện ở đây ngay khi chạy được.") : tr("Nhắn cho AI biết bạn muốn làm gì, hoặc bắt đầu từ một mẫu."),
                view.chat.busy ? "" : button("template", tr("Chọn mẫu có sẵn")),
              ];
  return `<div class="card stage">${logo(84)}<h2>${escapeHtml(title)}</h2>${text ? `<p class="muted">${escapeHtml(text)}</p>` : ""}${actions ? `<div class="row center">${actions}</div>` : ""}</div>`;
}

export function verifyScreen(view: StudioView): string {
  const { check, preview } = view;
  const canRun = preview.state === "running" || preview.state === "blocked";
  const bad = check.findings.filter((f) => f.mustFix).length;
  const title = {
    idle: tr("Trang có chạy đúng không?"),
    running: tr("Đang thử trang của bạn"),
    passed: tr("Không thấy lỗi nào"),
    problems: tr`Có ${bad} lỗi cần sửa`,
    "not-run": tr("Chưa thử được"),
  }[check.state];
  const sub = {
    idle: tr("App mở trang bằng trình duyệt ẩn, ở cỡ điện thoại và máy tính, rồi tìm lỗi. Không dùng AI."),
    running: check.progress || tr("Trình duyệt chạy ẩn, chuột của bạn vẫn dùng bình thường."),
    passed: tr("App không biết trang có đúng ý bạn không. Hãy tự bấm thử thêm."),
    problems: tr("Xem danh sách bên cạnh để biết lỗi nằm ở đâu."),
    "not-run": check.reason,
  }[check.state];
  const buttons =
    check.state === "running"
      ? button("stopCheck", tr("Dừng"))
      : !canRun
        ? button("goBuild", tr("Chạy thử trang trước"), "main")
        : check.state === "passed" && !check.stale
          ? button("goLive", tr("Đưa lên mạng"), "main", {}, "arrowRight") + button("runCheck", tr("Thử lại"))
          : button("runCheck", check.state === "idle" ? tr("Bắt đầu thử") : tr("Thử lại"), "main");
  const lines = check.findings.map((f) => markLine(f.mustFix ? "bad" : "warn", `${f.message} (${f.where})`));
  const pages = check.pages.map((page) => markLine("ok", tr`Đã mở trang ${page} ở hai cỡ màn hình`));
  return `<div class="two">
<section class="stack"><div><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(sub)}</p></div>
${check.stale && check.state !== "running" ? notice(tr("Dự án đã đổi sau lần thử này. Hãy thử lại."), "warn") : ""}
<div class="row">${buttons}</div></section>
<section class="card pad" aria-label="${escapeHtml(tr("Kết quả"))}"><h2>${tr("Kết quả")}</h2>${
    lines.length || pages.length ? `<ul class="marks">${lines.join("")}${pages.join("")}</ul>` : `<p class="muted">${check.state === "running" ? tr("Đang xem") : tr("Kết quả sẽ hiện ở đây sau khi thử.")}</p>`
  }</section></div>`;
}

export function liveScreen(view: StudioView): string {
  const { live, check } = view;
  const { label, domainHint } = DEPLOY_PROVIDERS[live.provider];
  const providers = DEPLOY_PROVIDER_IDS.map((id) => `<option value="${id}"${id === live.provider ? " selected" : ""}>${escapeHtml(DEPLOY_PROVIDERS[id].label)}</option>`).join("");
  const lines = [
    check.state === "passed" && !check.stale
      ? markLine("ok", tr("Đã thử trang, không thấy lỗi"))
      : check.state === "problems" && !check.stale
        ? markLine("warn", tr("Lần thử gần nhất còn lỗi. Bạn vẫn đưa lên được."))
        : markLine("warn", tr("Chưa thử bản hiện tại. Bạn vẫn đưa lên được.")),
    live.secrets === null
      ? markLine("wait", tr("Đang tìm khóa bí mật trong mã nguồn"))
      : live.secrets.found
        ? markLine("bad", tr`Có ${live.secrets.found} chỗ có thể là khóa bí mật. App sẽ hỏi lại trước khi đưa lên.`)
        : live.secrets.unread
          ? markLine("warn", tr("Chưa thấy khóa bí mật, nhưng có tệp chưa đọc được"))
          : markLine("ok", tr("Không thấy khóa bí mật trong mã nguồn")),
    ...(live.rules ? [markLine(live.rules.open ? "warn" : "ok", live.rules.open ? tr`Đã kiểm theo quy tắc website: ${live.rules.open} điểm cần xem` : tr("Đã kiểm theo quy tắc website"))] : []),
  ];
  const main = live.busy
    ? notice(tr("Đang chuẩn bị"))
    : live.needsConfig
      ? button("deployConfig", tr("Tạo cấu hình"), "main")
      : button("deploy", live.started ? tr("Đưa lên lại") : tr("Đưa lên mạng"), "main");
  return `<div class="col">
<h1>${tr("Đưa trang lên mạng")}</h1>
<div class="card pad stack">
<div class="field"><label for="provider">${tr("Nơi đặt trang")}</label><select id="provider" data-change="provider">${providers}</select>
<p class="muted">${escapeHtml(tr`Địa chỉ có dạng ${domainHint}. Địa chỉ đầy đủ có sau khi đưa lên xong.`)}</p></div>
<ul class="marks">${lines.join("")}</ul>
${live.needsConfig ? notice(tr`${label} cần một tệp cấu hình trước.`) : ""}
<div class="row">${main}${button("deployLogin", tr`Đăng nhập ${label}`, "quiet")}</div>
</div>
${live.started ? notice(tr("Lệnh đang chạy trong terminal bên dưới. Hãy xem ở đó để biết kết quả và địa chỉ trang.")) : ""}
</div>`;
}
