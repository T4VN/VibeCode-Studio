import { tr } from "@vibecode/studio-ui";
import type { HookNoticeState } from "../hooks.ts";
import { type TerminalFailure, describeTerminalFailure } from "../terminal-failure.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import type { SidebarHookNotice } from "./types.ts";

function renderHookNotice(notice: HookNoticeState | SidebarHookNotice | null | undefined): string {
  if (!notice || notice.status === "passed") return "";
  const rawName = ("title" in notice && notice.title) || ("hookName" in notice && notice.hookName) || notice.hookId;
  const rawDetail =
    ("detail" in notice && notice.detail) ||
    (notice.status === "running"
      ? notice.activeCommand
      : notice.status === "failed"
        ? notice.failure?.preview || (notice.failure ? describeTerminalFailure(notice.failure) : notice.activeCommand)
        : notice.pendingPrompt?.filePath || notice.pendingPrompt?.workflowSlug || notice.pendingPrompt?.text) ||
    "";
  const hookIdAttr = escapeHtml(notice.hookId);
  if (notice.status === "running") {
    return `<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(tr`Đang chạy Hook "${rawName}"…`)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
  }
  if (notice.status === "failed") {
    const headline = notice.activeCommand
      ? tr`Hook "${rawName}" báo lỗi khi chạy ${notice.activeCommand}.`
      : tr`Hook "${rawName}" báo lỗi.`;
    return `<div class="vb-notice vb-notice-error" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(headline)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixHookFailure" data-hook-id="${hookIdAttr}">${tr("Nhờ AI sửa")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
  }
  return `<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(tr`Hook "${rawName}" sẵn sàng rà soát.`)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runHookPrompt" data-hook-id="${hookIdAttr}">${tr("Chạy rà soát")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
}

/** Also sent alone, so that the page is not built again while the user writes. */
export function renderNotices(
  failure: TerminalFailure | null | undefined,
  missingLibraries = 0,
  hookNotice?: HookNoticeState | SidebarHookNotice | null,
): string {
  const hookHtml = renderHookNotice(hookNotice);
  if (!failure && !missingLibraries) return hookHtml;
  // One at a time between terminal failure and missing libraries; hook notice renders alongside if active.
  if (!failure) {
    return `${hookHtml}<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${tr`Dự án có ${missingLibraries} thư viện chưa cài.`}</b></div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="installLibraries">${tr("Cài thư viện")}</button>
      <button type="button" class="vb-btn-sm" data-action="installLater">${tr("Để sau")}</button>
    </div>`;
  }
  return `${hookHtml}<div class="vb-notice vb-notice-error" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(describeTerminalFailure(failure))}</b>${failure.preview ? `<small>${escapeHtml(failure.preview)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixTerminalError" data-value="${failure.id}">${tr("Nhờ AI sửa")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissTerminalError" aria-label="${tr("Ẩn thông báo lỗi này")}">${svgIcon("close", 12)}</button>
    </div>`;
}
