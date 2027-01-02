import { DEPLOY_PROVIDERS, DEPLOY_PROVIDER_IDS } from "@vibecode/deployers";
import { tr, uiLanguage } from "@vibecode/studio-ui";
import { escapeHtml } from "../../webview-ui-kit.ts";
import { button, markLine, notice } from "./parts.ts";
import type { StudioView } from "./view.ts";

/** The last step: what to know before, one button for what is missing, and where the page is afterwards. */

/** Why the step is needed, and the button for it. */
function stepOf({ live }: StudioView, label: string): readonly [string, string] {
  switch (live.step) {
    case "node":
      return [tr`${label} cần Node.js trên máy này. Cài xong, hãy mở lại app.`, button("getNode", tr("Tải Node.js"), "main", {}, "globe")];
    case "tool":
      return [tr("Máy chưa có công cụ cf của Cloudflare. App hỏi lại trước khi cài."), button("deployTool", tr("Cài công cụ"), "main")];
    case "config":
      return [tr`${label} cần một tệp cấu hình trước.`, button("deployConfig", tr("Tạo cấu hình"), "main")];
    case "git":
      return [tr("GitHub nhận trang qua Git, mà máy này chưa có Git."), button("getGit", tr("Tải Git"), "main", {}, "globe")];
    case "github":
      return [tr("Dự án chưa có trên GitHub. Trình soạn thảo sẽ hỏi tài khoản, tên và ai được xem. GitHub Pages bản miễn phí cần kho công khai."), button("toGithub", tr("Đưa dự án lên GitHub"), "main")];
    case "commit":
      return [tr`Còn ${live.changed} tệp chưa lưu vào Git. GitHub chỉ nhận phần đã lưu (commit).`, button("toGit", tr("Mở phần Git"), "main") + button("deploy", tr("Đưa phần đã lưu"))];
    case "login":
      return [tr`Bạn chưa đăng nhập ${label}.`, button("deployLogin", tr`Đăng nhập ${label}`, "main")];
    case "deploy":
      return ["", button("deploy", live.outcome || live.online?.provider === live.provider ? tr("Đưa lên lại") : tr("Đưa lên mạng"), "main") + (live.provider === "github-pages" ? "" : button("deployLogin", tr`Đăng nhập ${label}`, "quiet"))];
  }
}

function resultPart({ live }: StudioView, label: string): string {
  const see = button("terminal", tr("Xem terminal"));
  if (live.busy === "running") return `<div class="stack">${notice(tr("Lệnh đang chạy trong terminal bên dưới. Nếu nó hỏi, hãy trả lời ở đó."))}<div class="row">${see}${button("stopDeploy", tr("Dừng"), "quiet", {}, "stop")}</div></div>`;
  const { outcome, online } = live;
  const card = (title: string, text: string, buttons: string): string => `<section class="card pad stack" role="status"><h2>${escapeHtml(title)}</h2>${text}<div class="row">${buttons}</div></section>`;
  const say = (text: string): string => `<p class="muted">${escapeHtml(text)}</p>`;
  const next = button("goBuild", tr("Sửa tiếp")) + button("goHome", tr("Làm dự án khác"), "quiet");
  if (online && (outcome ? outcome.state === "done" : online.provider === live.provider)) {
    const when = new Date(online.at).toLocaleString(uiLanguage(), { dateStyle: "short", timeStyle: "short" });
    return card(
      outcome ? tr("Trang đã lên mạng") : tr("Bản đang trên mạng"),
      `<p class="address">${escapeHtml(online.url)}</p>${say(tr`Đưa lên ${online.label} lúc ${when}.`)}`,
      button("openOnline", tr("Xem trang"), outcome ? "main" : "line", {}, "globe") + button("copyOnline", tr("Chép địa chỉ")) + next,
    );
  }
  switch (outcome?.state) {
    case "building":
      return card(
        outcome.nothingNew ? tr("GitHub đã có bản này rồi") : tr("GitHub đang dựng trang"),
        say(tr("Trang chưa chắc đã lên mạng. Hãy xem kết quả và địa chỉ ở trang Actions. Lần đầu, vào Settings của kho, mục Pages, chọn nguồn là GitHub Actions.")),
        button("openActions", tr("Mở trang Actions"), "main", {}, "globe") + next,
      );
    case "unsure":
      return card(
        tr("Chưa xác nhận được trang đã lên mạng"),
        say(outcome.ended ? tr`Lệnh đã xong nhưng app không thấy địa chỉ nào của ${label}. Hãy xem trong terminal.` : tr("App không đọc được kết quả của lệnh. Hãy xem trong terminal.")),
        see + next,
      );
    case "failed":
      return card(tr("Chưa đưa lên được"), say(tr("Lệnh báo lỗi. Xem lý do trong terminal, sửa rồi thử lại.")), see + next);
    default:
      return "";
  }
}

export function liveScreen(view: StudioView): string {
  const { live, check, tests } = view;
  const { label, domainHint } = DEPLOY_PROVIDERS[live.provider];
  const providers = DEPLOY_PROVIDER_IDS.map((id) => `<option value="${id}"${id === live.provider ? " selected" : ""}>${escapeHtml(DEPLOY_PROVIDERS[id].label)}</option>`).join("");
  const tested = tests.overall === "passed" && !check.stale;
  const lines = [
    tested
      ? markLine("ok", tr("Đã thử trang, không thấy lỗi"))
      : tests.overall === "problems" && !check.stale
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
  const [why, buttons] = stepOf(view, label);
  // The name is part of the address, so it can only be chosen before the config is there.
  const name =
    live.step === "config" && live.provider === "cloudflare"
      ? `<div class="field"><label for="site-name">${tr("Tên trang")}</label><input id="site-name" type="text" maxlength="60" value="${escapeHtml(live.siteName)}" data-typed="siteName" data-enter="deployConfig"><p class="muted">${tr("Tên này nằm trong địa chỉ trang.")}</p></div>`
      : "";
  return `<div class="col">
<h1>${tr("Đưa trang lên mạng")}</h1>
<div class="card pad stack">
<div class="field"><label for="provider">${tr("Nơi đặt trang")}</label><select id="provider" data-change="provider"${live.busy ? " disabled" : ""}>${providers}</select>
<p class="muted">${escapeHtml(tr`Địa chỉ có dạng ${domainHint}. Địa chỉ đầy đủ có sau khi đưa lên xong.`)}</p></div>
${name}
<ul class="marks">${lines.join("")}</ul>
${live.busy ? "" : `${why ? notice(why) : ""}<div class="row">${buttons}${tested ? "" : button("goVerify", tr("Kiểm thử trước"), "quiet")}</div>`}${live.busy === "preparing" ? notice(tr("Đang chuẩn bị")) : ""}
</div>
${resultPart(view, label)}
</div>`;
}
