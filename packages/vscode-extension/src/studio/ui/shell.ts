import { tr } from "@vibecode/studio-ui";
import { randomBytes } from "node:crypto";
import { escapeHtml, pageColorsCss, svgIcon } from "../../webview-ui-kit.ts";
import { isProjectScreen } from "../studio-state.ts";
import { button, iconButton, logo } from "./parts.ts";
import { autoPart, barPart, chatPart, stagePart, targetPart } from "./project-screens.ts";
import { liveScreen } from "./live-screen.ts";
import { verifyScreen } from "./test-screens.ts";
import { studioClientScript } from "./client-script.ts";
import { connectScreen, homeScreen, nameScreen } from "./start-screens.ts";
import { STUDIO_CSS } from "./styles.ts";
import type { StudioView } from "./view.ts";

function headPart(view: StudioView): string {
  const inProject = isProjectScreen(view.screen);
  const step = (screen: string, label: string): string =>
    `<button type="button" data-a="go" data-screen="${screen}"${view.screen === screen ? ' aria-current="step"' : ""}>${label}</button>`;
  const steps = inProject
    ? `<nav class="steps" aria-label="${escapeHtml(tr("Các bước"))}">${step("build", tr("Làm"))}${step("verify", tr("Kiểm thử"))}${step("live", tr("Lên mạng"))}</nav>`
    : "";
  const code = view.screen === "build" ? `<button type="button" class="b quiet" data-a="toggleCode" aria-pressed="${view.code.open}">${svgIcon("code", 18)}<span>${tr("Xem code")}</span></button>` : "";
  return `<div class="brand">${logo(30)}<span>${escapeHtml(inProject ? view.projectName : "Vibecode Studio")}</span></div>${steps}
<div class="end">${code}${iconButton("theme", tr("Đổi nền sáng hoặc tối"), "sun")}<button type="button" class="b quiet icon" id="tools-open" aria-expanded="false" aria-controls="p-tools" aria-label="${escapeHtml(tr("Công cụ nâng cao"))}" title="${escapeHtml(tr("Công cụ nâng cao"))}">${svgIcon("menu", 18)}</button></div>`;
}

const toolsPart = (view: StudioView): string => {
  const tool = (title: string, hint: string, buttons: string): string => `<section><strong>${escapeHtml(title)}</strong><span class="muted">${escapeHtml(hint)}</span><div class="row">${buttons}</div></section>`;
  const open = (id: string, label: string): string => button("tool", label, "line", { tool: id });
  return `<div class="row spread"><h2>${tr("Công cụ nâng cao")}</h2><button type="button" class="b quiet icon" id="tools-close" aria-label="${escapeHtml(tr("Đóng"))}">${svgIcon("close", 18)}</button></div>
${view.hasFolder ? button("goHome", tr("Làm dự án khác"), "line", {}, "plus") : ""}
${tool(tr("Đội AI"), tr("Nhiều AI cùng lập kế hoạch, viết code và rà soát"), open("team", tr("Bàn phân vai AI")) + open("feed", tr("Bảng trực tiếp AI")) + open("chat", tr("Chat đầy đủ")))}
${tool(tr("Đặc tả"), tr("Yêu cầu và tiêu chí nghiệm thu"), open("spec", tr("Mở đặc tả")))}
${tool(tr("Tự động hóa"), tr("Quy trình n8n và lịch chạy"), open("n8n", "n8n") + open("cron", tr("Lịch chạy")))}
${tool(tr("Kết nối và đánh giá AI"), tr("Máy chủ MCP, bộ câu hỏi chuẩn, nhật ký chạy"), open("fde", "FDE Workbench"))}
${tool(tr("Trình soạn thảo đầy đủ"), tr("Tệp, Git, terminal và extension"), open("editor", tr("Mở trình soạn thảo")))}
${tool(tr("Cài đặt"), tr("AI, ngôn ngữ và các lựa chọn khác"), open("settings", tr("Mở Cài đặt")))}`;
};

const SCREENS = { home: homeScreen, connect: connectScreen, name: nameScreen, verify: verifyScreen, live: liveScreen } as const;

/** The parts of the page by the id of their place. Only what changed is put on screen. */
export function studioParts(view: StudioView): Record<string, string> {
  const project = view.screen === "build";
  const said = view.notice
    ? `<div class="said" role="status"><span>${escapeHtml(view.notice.text)}</span>${view.notice.action ? button(view.notice.action, view.notice.label ?? "", "line") : ""}${iconButton("hideNotice", tr("Ẩn"), "close")}</div>`
    : "";
  return {
    "p-head": headPart(view),
    "p-said": said,
    "p-page": view.screen === "build" ? "" : SCREENS[view.screen](view),
    "p-chat": project ? chatPart(view) : "",
    "p-auto": project ? autoPart(view) : "",
    "p-target": project ? targetPart(view) : "",
    "p-bar": project ? barPart(view) : "",
    "p-stage": project ? stagePart(view) : "",
    "p-tools": toolsPart(view),
  };
}

/** What the page has to know besides its parts. */
export const studioFacts = (view: StudioView) => ({
  screen: view.screen,
  busy: view.chat.busy,
  src: view.preview.state === "running" ? `${view.preview.frame}/` : "",
  target: view.target?.id ?? "",
  showFrame: view.screen === "build" && view.preview.state === "running" && !view.code.open,
});

/** The page itself. The hint for pointing is below the frame: above it, the page would jump away from the mouse. It is built once: a new one would load the site in it again. */
export function buildStudioHtml(view: StudioView, lang: "vi" | "en"): string {
  const nonce = randomBytes(16).toString("hex");
  const parts = studioParts(view);
  const put = (id: string): string => parts[id];
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:; frame-src http://127.0.0.1:* http://localhost:*;" />
<title>Vibecode Studio</title>
<style>${pageColorsCss()}${STUDIO_CSS}</style>
</head>
<body data-screen="${view.screen}">
<header id="p-head">${put("p-head")}</header>
<div id="p-said">${put("p-said")}</div>
<main id="p-page">${put("p-page")}</main>
<div id="build">
<section class="card talk" aria-label="${escapeHtml(tr("Trò chuyện"))}"><div id="p-chat" tabindex="-1">${put("p-chat")}</div>
<div id="p-auto">${put("p-auto")}</div>
<div id="p-target" role="status">${put("p-target")}</div>
<form id="composer"><label class="sr" for="msg">${tr("Nhắn cho AI")}</label><textarea id="msg" rows="1" maxlength="20000" placeholder="${escapeHtml(tr("Muốn sửa gì tiếp?"))}"></textarea>
<button type="button" class="b line icon" id="stop" hidden aria-label="${escapeHtml(tr("Dừng"))}" title="${escapeHtml(tr("Dừng"))}">${svgIcon("stop", 18)}</button><button type="submit" class="b main icon" aria-label="${escapeHtml(tr("Gửi"))}" title="${escapeHtml(tr("Gửi"))}">${svgIcon("arrowUp", 18)}</button></form></section>
<section class="see" aria-label="${escapeHtml(tr("Xem thử"))}"><div id="p-bar">${put("p-bar")}</div><div id="p-stage">${put("p-stage")}</div>
<div id="frame-box" hidden><iframe id="site" title="${escapeHtml(tr("Trang của bạn"))}" sandbox="allow-scripts allow-forms allow-same-origin allow-modals"></iframe></div>
<p id="pick-hint" class="note" role="status" hidden>${tr("Bấm vào chỗ cần sửa trên trang. Bàn phím: Tab để chuyển chỗ, Enter để chọn, Esc để thoát.")}</p></section>
</div>
<aside id="p-tools" hidden aria-label="${escapeHtml(tr("Công cụ nâng cao"))}">${put("p-tools")}</aside>
<script nonce="${nonce}">${studioClientScript(studioFacts(view))}</script>
</body>
</html>`;
}
