import { tr } from "@vibecode/studio-ui";
import { MEETING_ROLE_IDS, type MeetingRecord, type MeetingRoleId } from "../agents/meeting.ts";
import { DEFAULT_TEAM_LIMITS } from "../agents/orchestrator.ts";
import type { MemorySuggestion } from "../agents/project-memory.ts";
import { formatUiCheck } from "../agents/team-report.ts";
import { MODEL_PRICES_REVIEWED, type MessageUsage, formatMessageUsage } from "../agents/usage.ts";
import type { UiLanguage } from "../i18n.ts";
import type { PostApplyReport } from "../post-apply-check.ts";
import { describeTerminalFailure } from "../terminal-failure.ts";
import { escapeHtml, renderRichChatMarkdown, svgIcon } from "../webview-ui-kit.ts";

const MEETING_ROLE_NAMES_EN: Readonly<Record<MeetingRoleId, string>> = {
  product: "Product",
  tech: "Engineering",
  risk: "Risk",
};

const MEETING_ROLE_NAMES_VI: Readonly<Record<MeetingRoleId, string>> = {
  product: "Sản phẩm",
  tech: "Kỹ thuật",
  risk: "Rủi ro",
};

function renderMeetingOpinions(meeting: MeetingRecord, msgIdx: number, openByDefault: boolean, en: boolean): string {
  const roleNames = en ? MEETING_ROLE_NAMES_EN : MEETING_ROLE_NAMES_VI;
  const rows = MEETING_ROLE_IDS.filter((role) => Boolean(meeting.opinions[role]))
    .map((role) => {
      const op = meeting.opinions[role]!;
      const parts: string[] = [];
      if (op.recommendation) parts.push(`<div class="vb-meeting-op-rec">${escapeHtml(op.recommendation)}</div>`);
      if (op.reuse.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Reuse:" : "Dùng lại:"}</b> ${escapeHtml(op.reuse.join("; "))}</div>`,
        );
      }
      if (op.concerns.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Concerns:" : "Lưu ý:"}</b> ${escapeHtml(op.concerns.join("; "))}</div>`,
        );
      }
      if (op.questions.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Questions:" : "Câu hỏi:"}</b> ${escapeHtml(op.questions.join("; "))}</div>`,
        );
      }
      return `<div class="vb-meeting-role-box"><div class="vb-eco-name">${escapeHtml(roleNames[role])}</div>${parts.join("")}</div>`;
    })
    .join("");
  if (!rows) return "";
  return `<details class="vb-more" data-keep="meeting-opinions-${msgIdx}" ${openByDefault ? "open" : ""}>
      <summary>${en ? "Each role's notes" : "Góp ý của từng vai"}</summary>
      <div class="vb-meeting-roles">${rows}</div>
    </details>`;
}

export function renderMeetingCard(meeting: MeetingRecord, msgIdx: number, isBusy: boolean, en: boolean): string {
  const roleNames = en ? MEETING_ROLE_NAMES_EN : MEETING_ROLE_NAMES_VI;
  const callsText = en
    ? `${meeting.calls} AI ${meeting.calls === 1 ? "call" : "calls"}`
    : `${meeting.calls} lượt gọi AI`;
  const missingText = meeting.missing.length
    ? en
      ? `Absent: ${meeting.missing.map((r) => roleNames[r]).join(", ")}`
      : `Vắng: ${meeting.missing.map((r) => roleNames[r]).join(", ")}`
    : "";
  const metaLine = [callsText, missingText].filter(Boolean).join(" · ");
  const titleText = en ? "Meeting summary" : "Kết quả cuộc họp";
  const disabledAttr = isBusy ? "disabled" : "";

  if (meeting.state === "closed") {
    return `<details class="vb-card vb-group vb-meeting-card" data-keep="meeting-closed-${msgIdx}" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="closed">
      <summary><span class="vb-group-title">${titleText}</span><small>${escapeHtml(metaLine)} · ${en ? "Closed" : "Đã đóng"}</small></summary>
      <div class="vb-group-body">${renderMeetingOpinions(meeting, msgIdx, false, en)}</div>
    </details>`;
  }

  if (meeting.state === "chair-failed") {
    return `<div class="vb-card vb-meeting-card" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="chair-failed">
      <div class="vb-meeting-head">
        <span class="vb-group-title">${titleText}</span>
        <small class="vb-eco-id">${escapeHtml(metaLine)}</small>
      </div>
      <div class="vb-hero-sub">${en ? "Could not summarize the meeting notes." : "Chưa tổng hợp được kết quả cuộc họp."}</div>
      ${renderMeetingOpinions(meeting, msgIdx, true, en)}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="meetingRetryChair" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Retry summary" : "Thử lại tổng hợp"}</button>
        <button type="button" class="vb-btn-sm" data-action="meetingClose" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Discard meeting" : "Bỏ cuộc họp"}</button>
      </div>
    </div>`;
  }

  const readOnly = meeting.state !== "waiting";
  const summary = meeting.summary;
  const agreed = summary?.agreed ?? [];
  const agreedAfter = summary?.agreedAfterDebate ?? [];
  const agreedTotal = agreed.length + agreedAfter.length;
  const topics = summary?.topics ?? [];
  const questions = summary?.questionsForUser ?? [];

  const agreedHtml =
    agreedTotal > 0
      ? `<details class="vb-more" data-keep="meeting-agreed-${msgIdx}" ${!readOnly && topics.length === 0 ? "open" : ""}>
          <summary>${en ? `Agreed (${agreedTotal})` : `Đã thống nhất (${agreedTotal})`}</summary>
          <ul class="vb-md-list">
            ${agreed.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
            ${agreedAfter
              .map(
                (line) =>
                  `<li>${escapeHtml(line)} <span class="vb-accent-tag">${en ? "Agreed after debate" : "Thống nhất sau phản biện"}</span></li>`,
              )
              .join("")}
          </ul>
        </details>`
      : "";

  const topicsHtml =
    topics.length > 0
      ? `<div class="vb-meeting-section">
          <div class="vb-card-title">${en ? "Needs your decision" : "Cần bạn chọn"}</div>
          ${topics
            .map((topic) => {
              const picked = meeting.decisions?.picks[topic.id];
              const opts = topic.options
                .map((opt) => {
                  const reasons = opt.backedBy.map((r) => {
                    const reason = meeting.replies[r]?.stances.find(
                      (s) => s.topicId === topic.id && s.optionId === opt.id,
                    )?.reason;
                    return reason ? `${roleNames[r]}: ${reason}` : roleNames[r];
                  });
                  return `<label class="vb-meeting-opt">
                    <span class="vb-meeting-opt-row">
                      <input type="radio" name="vb-meet-${msgIdx}-${escapeHtml(topic.id)}" data-meeting-pick="${escapeHtml(topic.id)}" value="${escapeHtml(opt.id)}" ${picked === opt.id ? "checked" : ""} ${readOnly ? "disabled" : ""} />
                      <span>${escapeHtml(opt.text)}</span>
                    </span>
                    ${reasons.length ? `<small class="vb-meeting-reasons">${escapeHtml(reasons.join(" · "))}</small>` : ""}
                  </label>`;
                })
                .join("");
              return `<fieldset class="vb-meeting-topic" data-topic-id="${escapeHtml(topic.id)}"><legend>${escapeHtml(topic.question)}</legend>${opts}</fieldset>`;
            })
            .join("")}
        </div>`
      : "";

  const questionsHtml =
    questions.length > 0
      ? `<div class="vb-meeting-section">
          <div class="vb-card-title">${en ? "Questions for you" : "Câu hỏi cho bạn"}</div>
          <div class="vb-hero-sub">${en ? "Leave blank to keep under Open Questions; AI will not guess." : "Bỏ trống sẽ ghi vào Câu hỏi còn mở, AI không tự điền."}</div>
          ${questions
            .map((q, qIdx) => {
              const ans = meeting.decisions?.answers[String(qIdx)] ?? "";
              return `<div class="vb-meeting-q">
                <label for="vb-meet-q-${msgIdx}-${qIdx}">${escapeHtml(q)}</label>
                <input type="text" id="vb-meet-q-${msgIdx}-${qIdx}" data-meeting-answer="${qIdx}" maxlength="400" value="${escapeHtml(ans)}" ${readOnly ? "readonly disabled" : ""} />
              </div>`;
            })
            .join("")}
        </div>`
      : "";

  const noteHtml =
    readOnly && meeting.decisions?.note
      ? `<div class="vb-eco-id"><b>${en ? "Your note:" : "Ghi chú thêm:"}</b> ${escapeHtml(meeting.decisions.note)}</div>`
      : "";

  const sameModelHtml =
    !readOnly && meeting.sameModel
      ? `<div class="vb-meeting-hint">
          <span>${en ? "All three roles use the same AI, so their views may overlap." : "Cả ba vai đang dùng cùng một AI nên góc nhìn có thể giống nhau."}</span>
          <button type="button" class="vb-btn-sm" data-action="openTeamBoard">${en ? "Change roles" : "Đổi phân vai"}</button>
        </div>`
      : "";

  const statusBadge =
    meeting.state === "written"
      ? `<span class="vb-pill vb-pill-ok">${en ? "Spec written" : "Đã chốt đặc tả"}</span>`
      : "";

  const footerActions = !readOnly
    ? `<div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="meetingWriteSpec" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Write spec" : "Chốt thành đặc tả"}</button>
        <button type="button" class="vb-btn-sm" data-action="meetingMoreRound" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Meet another round (4 to 7 AI calls)" : "Họp thêm (4 đến 7 lượt AI)"}</button>
        <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span></button>
        <button type="button" class="vb-btn-sm" data-action="meetingClose" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Discard meeting" : "Bỏ cuộc họp"}</button>
      </div>`
    : `<div class="vb-file-actions">
        <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;

  return `<div class="vb-card vb-meeting-card" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="${meeting.state}">
      <div class="vb-meeting-head">
        <span class="vb-group-title">${titleText}${meeting.round > 1 ? ` #${meeting.round}` : ""}</span>
        <span class="vb-meeting-meta"><small class="vb-eco-id">${escapeHtml(metaLine)}</small>${statusBadge}</span>
      </div>
      ${agreedHtml}
      ${topicsHtml}
      ${questionsHtml}
      ${noteHtml}
      ${renderMeetingOpinions(meeting, msgIdx, false, en)}
      ${sameModelHtml}
      ${footerActions}
    </div>`;
}

export function renderPostApplyCard(report: PostApplyReport | undefined, msgIdx: number, en: boolean): string {
  if (!report) return "";
  const es = report.evalSummary;
  const evalCostPart =
    es && es.costUsd > 0
      ? es.costUsd < 0.0005
        ? " · < $0.001"
        : es.costUsd < 0.01
          ? ` · ~$${es.costUsd.toFixed(3)}`
          : ` · ~$${es.costUsd.toFixed(2)}`
      : "";
  const evalBlock = es
    ? `<div class="vb-hero-sub">${escapeHtml(
        en
          ? `AI Eval (${es.suites} ${es.suites === 1 ? "suite" : "suites"}): ${es.passed}/${es.total} passed · P95 ${Math.round(es.p95LatencyMs)}ms · regressions: ${es.regressions}${evalCostPart}`
          : `AI Eval (${es.suites} bộ): đạt ${es.passed}/${es.total} · P95 ${Math.round(es.p95LatencyMs)}ms · hồi quy: ${es.regressions}${evalCostPart}`,
      )}</div>`
    : "";
  const changedNote = report.changedByChecks?.length
    ? `<div class="vb-hero-sub">${escapeHtml(
        en
          ? `The checks also changed: ${report.changedByChecks.join(", ")}`
          : `Lệnh kiểm tra đã sửa thêm: ${report.changedByChecks.join(", ")}`,
      )}</div>`
    : "";
  const uiBlock = report.uiCheck
    ? `<div class="vb-post-apply-ui">${renderRichChatMarkdown(formatUiCheck(report.uiCheck))}</div>`
    : "";
  const changeBtn = `<button type="button" class="vb-btn-sm" data-action="pickPostApplyChecks" data-msg="${msgIdx}">${en ? "Change checks" : "Đổi lệnh"}</button>`;
  const runBtn = `<button type="button" class="vb-btn-sm" data-action="runPostApplyChecks" data-msg="${msgIdx}">${en ? "Run checks" : "Chạy kiểm tra"}</button>`;
  const fdeLabel = en ? "Open FDE Workbench" : "Mở FDE Workbench";

  if (report.state === "unconfigured") {
    return `<div class="vb-card vb-post-apply" data-post-apply="unconfigured">
        <div class="vb-post-apply-title">${en ? "Run checks automatically after applying files?" : "Tự kiểm tra sau khi áp dụng tệp?"}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="pickPostApplyChecks" data-msg="${msgIdx}">${en ? "Choose checks" : "Chọn lệnh kiểm tra"}</button>
          <button type="button" class="vb-btn-sm" data-action="disablePostApplyCheck" data-msg="${msgIdx}">${en ? "Off" : "Tắt"}</button>
        </div>
      </div>`;
  }

  if (report.state === "ready") {
    return `<div class="vb-card vb-post-apply" data-post-apply="ready">
        <div class="vb-post-apply-title">${en ? "Files applied. Run the checks?" : "Đã áp dụng tệp. Chạy kiểm tra?"}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runPostApplyChecks" data-msg="${msgIdx}">${en ? "Run checks" : "Chạy kiểm tra"}</button>
          ${changeBtn}
        </div>
      </div>`;
  }

  if (report.state === "running") {
    const step = report.activeStep ?? "";
    return `<div class="vb-card vb-post-apply" data-post-apply="running">
        <div class="vb-post-apply-title">${escapeHtml(en ? `Checking after apply: ${step}` : `Đang kiểm tra sau khi áp dụng: ${step}`)}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm" data-action="stopPostApplyCheck" data-msg="${msgIdx}">${en ? "Stop check" : "Dừng kiểm tra"}</button>
        </div>
      </div>`;
  }

  if (report.state === "skipped") {
    const reason =
      report.reason ||
      (en
        ? "Checks were skipped because the scripts in package.json changed."
        : "Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi.");
    return `<div class="vb-card vb-post-apply" data-post-apply="skipped">
        <div class="vb-post-apply-title">${escapeHtml(reason)}</div>
        <div class="vb-file-actions">${runBtn}${changeBtn}</div>
      </div>`;
  }

  if (report.failure) {
    return `<div class="vb-card vb-post-apply vb-post-apply-error" data-post-apply="failed">
        <div class="vb-post-apply-title">${escapeHtml(describeTerminalFailure(report.failure))}</div>
        ${report.failure.preview ? `<pre class="vb-post-apply-preview">${escapeHtml(report.failure.preview)}</pre>` : ""}
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixPostApplyError" data-msg="${msgIdx}">${tr("Nhờ AI sửa")}</button>
          ${runBtn}
          ${changeBtn}
        </div>
      </div>`;
  }

  const unfinished = report.checks.find(
    (c) => c.result === "timeout" || c.result === "not-started" || c.result === "stopped",
  );
  if (unfinished || report.reason) {
    const timeoutMinutes = Math.max(1, Math.round(DEFAULT_TEAM_LIMITS.checkTimeoutMs / 60_000));
    const headline =
      unfinished?.result === "timeout"
        ? en
          ? `Not finished after ${timeoutMinutes} ${timeoutMinutes === 1 ? "minute" : "minutes"}: ${unfinished.command}`
          : `Chưa xong sau ${timeoutMinutes} phút: ${unfinished.command}`
        : unfinished?.result === "not-started"
          ? en
            ? `Could not run the command: ${unfinished.command}`
            : `Không chạy được lệnh: ${unfinished.command}`
          : report.reason || (en ? "Checks stopped." : "Đã dừng kiểm tra.");
    return `<div class="vb-card vb-post-apply" data-post-apply="${unfinished?.result ?? "stopped"}">
        <div class="vb-post-apply-title">${escapeHtml(headline)}</div>
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">${runBtn}${changeBtn}</div>
      </div>`;
  }

  const failedChecks = report.checks.filter((c) => c.result === "failed");
  if ((es && (es.total === 0 || es.passed < es.total)) || failedChecks.length > 0 || report.evalError) {
    const failedNames = failedChecks.map((c) => c.command).join(", ");
    const failedHeadline =
      es && (es.total === 0 || es.passed < es.total)
        ? en
          ? `Post-apply AI Eval failed${failedNames ? ` (${failedNames})` : ""}: ${es.passed}/${es.total} passed (${es.regressions} ${es.regressions === 1 ? "regression" : "regressions"}).`
          : `AI Eval sau khi áp dụng chưa đạt${failedNames ? ` (${failedNames})` : ""}: đạt ${es.passed}/${es.total} (hồi quy: ${es.regressions}).`
        : en
          ? `Post-apply check failed: ${failedNames || "AI Eval"}`
          : `Kiểm tra sau khi áp dụng chưa đạt: ${failedNames || "AI Eval"}`;
    const evalErrHtml = report.evalError
      ? `<pre class="vb-post-apply-preview">${escapeHtml(report.evalError)}</pre>`
      : "";
    return `<div class="vb-card vb-post-apply vb-post-apply-error" data-post-apply="failed">
        <div class="vb-post-apply-title">${escapeHtml(failedHeadline)}</div>
        ${evalErrHtml}
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFdeWorkbench">${fdeLabel}</button>
          ${runBtn}
          ${changeBtn}
        </div>
      </div>`;
  }

  const total = report.checks.length;
  const passed = report.checks.filter((c) => c.result === "passed").length;
  const commandSummary =
    total > 0
      ? `<div class="vb-post-apply-title">${escapeHtml(
          en
            ? `Post-apply check: ${passed}/${total} ${total === 1 ? "command" : "commands"} passed.`
            : `Kiểm tra sau khi áp dụng: đạt ${passed}/${total} lệnh.`,
        )}</div>`
      : "";
  if (!commandSummary && !evalBlock && !uiBlock && !changedNote) return "";
  const fdeBtn = es
    ? `<button type="button" class="vb-btn-sm" data-action="openFdeWorkbench">${fdeLabel}</button>`
    : "";
  return `<div class="vb-card vb-post-apply" data-post-apply="passed">
      ${commandSummary}
      ${evalBlock}
      ${changedNote}
      ${uiBlock}
      <div class="vb-file-actions">${fdeBtn}${changeBtn}</div>
    </div>`;
}

export function renderMemorySuggestionCard(
  suggestion: MemorySuggestion | undefined,
  msgIdx: number,
  suggestMemory: boolean | undefined,
  en: boolean,
): string {
  if (!suggestion || !suggestion.notes.length || suggestMemory === false) return "";
  const more = suggestion.more ?? 0;
  return `<div class="vb-card vb-memory-suggest" data-memory-id="${escapeHtml(suggestion.id)}" data-memory-msg="${msgIdx}">
      <div class="vb-group-title">${en ? "Save to project notes?" : "Lưu vào ghi chú dự án?"}</div>
      <div class="vb-hero-sub">${en ? "Edit the wording if needed. Every AI will read this note in later turns." : "Sửa lại cho gọn nếu cần. Từ lượt sau mọi AI đều đọc ghi chú này."}</div>
      <div class="vb-memory-list">
        ${suggestion.notes
          .slice(0, 5)
          .map(
            (note, idx) =>
              `<textarea class="vb-memory-input" data-memory-note="${idx}" rows="2" maxlength="200" aria-label="${en ? `Suggested note ${idx + 1}` : `Ghi chú gợi ý ${idx + 1}`}">${escapeHtml(note)}</textarea>`,
          )
          .join("")}
      </div>
      ${more > 0 ? `<div class="vb-hero-sub">${escapeHtml(en ? `${more} more ${more === 1 ? "note" : "notes"} not shown.` : `Còn ${more} câu chưa hiện.`)}</div>` : ""}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="saveMemorySuggestion" data-msg="${msgIdx}" data-value="${escapeHtml(suggestion.id)}">${en ? "Save to notes" : "Lưu vào ghi chú"}</button>
        <button type="button" class="vb-btn-sm" data-action="dismissMemorySuggestion" data-msg="${msgIdx}" data-value="${escapeHtml(suggestion.id)}">${en ? "Skip" : "Bỏ qua"}</button>
      </div>
    </div>`;
}

export function renderMessageUsageFooter(
  usage: MessageUsage | undefined,
  showUsage: boolean | undefined,
  lang: UiLanguage,
  en: boolean,
): string {
  if (!usage || showUsage === false) return "";
  const line = formatMessageUsage(usage, lang);
  if (!line) return "";
  const tip =
    typeof usage.costUsd === "number"
      ? en
        ? `Estimate from public prices as of ${MODEL_PRICES_REVIEWED}, not an actual bill.`
        : `Ước tính theo bảng giá công khai ngày ${MODEL_PRICES_REVIEWED}, không phải hóa đơn thực tế.`
      : "";
  return `<div class="vb-msg-usage"${tip ? ` title="${escapeHtml(tip)}"` : ""}>${escapeHtml(line)}</div>`;
}
