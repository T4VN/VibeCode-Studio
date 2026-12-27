import { tr } from "@vibecode/studio-ui";
import type { AutopilotOutcome, AutopilotStop } from "./autopilot.ts";
import { noteHoldsSecret } from "./project-memory.ts";
import type { UiCheckReport, UiFinding } from "./ui-check.ts";
import { DECISION_NAMES, type TeamDecision, type TeamOutcome, type TeamPlan } from "./orchestrator.ts";

function formatDecisionSummary(decision: TeamDecision): string {
  const reuse =
    decision.reuseExisting.length > 0
      ? tr`Dùng lại: ${[...new Set(decision.reuseExisting.map((r) => `\`${r.path}\``))].join(", ")}`
      : tr("Dùng lại: không có");
  const conflictStatus =
    decision.conflicts.length === 0
      ? tr("Xung đột: không có")
      : tr`Xung đột: ${decision.conflicts.length} (${decision.resolution === "override" ? tr("bạn đã cho ghi đè") : tr("giữ tương thích")})`;
  return tr`**Kiểm tra trước khi làm:** ${tr(DECISION_NAMES[decision.classification])} · ${reuse} · ${conflictStatus}`;
}

const VIEWPORT_NAMES: Readonly<Record<UiFinding["viewport"], string>> = {
  mobile: "điện thoại",
  desktop: "máy tính",
  both: "điện thoại và máy tính",
};

/** Says what was found, never that the page looks right. */
export function formatUiCheck(report: UiCheckReport): string {
  if (report.status === "not-run") return tr`**UI Check:** chưa kiểm tra. ${report.reason ?? ""}`.trim();
  const problems = report.findings.filter((f) => f.level === "must-fix").length;
  const where = tr`${report.pages.length} trang, cỡ điện thoại và máy tính, ${report.browser ?? tr("trình duyệt ẩn")}`;
  const head = problems
    ? tr`**UI Check:** ${problems} lỗi cần sửa (${where}). AI chưa sửa các lỗi này.`
    : tr`**UI Check:** không thấy lỗi khi mở trang (${where}). Hãy tự xem lại giao diện.`;
  const skipped = report.skipped.length
    ? tr` Chưa kiểm tra được: ${report.skipped.map((p) => `\`${p}\``).join(", ")}.`
    : "";
  const list = report.findings.map((f) => {
    // The text comes from the page, so it must not turn into formatting or a link of our own.
    const message = f.message.replaceAll("`", "'").replaceAll("**", "* *").replaceAll("](", "] (");
    return `- ${f.level === "must-fix" ? tr("**Lỗi**") : tr("Ghi chú")} \`${f.page}\` (${tr(VIEWPORT_NAMES[f.viewport])}): ${message}`;
  });
  return `${head}${skipped}${list.length ? `\n\n${list.join("\n")}` : ""}`;
}

export function formatTeamPlan(plan: TeamPlan, decision?: TeamDecision | null): string {
  return [
    ...(decision ? [formatDecisionSummary(decision)] : []),
    tr`**Kế hoạch:** ${plan.summary}`,
    plan.steps
      .map((s) => `- ${s.title}${s.files.length ? ` (${s.files.map((f) => `\`${f}\``).join(", ")})` : ""}`)
      .join("\n"),
    ...(plan.lanes
      ? [
          tr`**Hai người viết code cùng lúc:**\n\n${plan.lanes
            .map((lane, i) => tr`- Người ${i + 1}: ${lane.map((s) => plan.steps[s].title).join("; ")}`)
            .join("\n")}`,
        ]
      : []),
    ...(plan.pages.length ? [tr`**Trang sẽ mở để kiểm tra:** /, ${plan.pages.join(", ")}`] : []),
    ...(plan.doneWhen.length
      ? [tr`**Xong khi:**\n\n${plan.doneWhen.map((d) => `- ${d}`).join("\n")}`]
      : []),
  ].join("\n\n");
}

export function formatTeamOutcome(outcome: TeamOutcome): string {
  const parts: string[] = [];
  if (outcome.status === "cancelled") {
    if (outcome.changes.length === 0) return tr("Đã dừng. Không có gì thay đổi.");
    parts.push(tr("**Đã dừng.** Các thay đổi này còn dở và chưa được kiểm tra hết."));
  } else if (outcome.changes.length === 0) {
    return tr("AI đã làm xong nhưng không sửa tệp nào.");
  } else {
    parts.push(tr("**Thay đổi đã sẵn sàng.** Dự án giữ nguyên cho tới khi bạn bấm áp dụng."));
  }
  if (outcome.decision) parts.push(formatDecisionSummary(outcome.decision));
  if (outcome.error) parts.push(tr`**Một bước sau đó bị lỗi:** ${outcome.error}`);
  if (outcome.warnings?.length) {
    parts.push(tr`**Bước phụ đã bỏ qua:**\n\n${outcome.warnings.map((w) => `- ${w}`).join("\n")}`);
  }
  parts.push(
    outcome.checks.length > 0
      ? tr`**Kiểm tra:**\n\n${outcome.checks.map((c) => `- ${c.passed ? tr("Đạt") : tr("KHÔNG ĐẠT")}: \`${c.command}\``).join("\n")}`
      : tr("**Kiểm tra:** chưa chạy lệnh nào."),
  );
  const failed = outcome.checks.find((c) => !c.passed);
  if (failed?.output) parts.push(`\`\`\`text\n${failed.output.slice(-1_500).replaceAll("```", "'''")}\n\`\`\``);
  if (outcome.uiCheck) parts.push(formatUiCheck(outcome.uiCheck));
  if (outcome.reviewSummary) parts.push(tr`**Rà soát:** ${outcome.reviewSummary}`);
  if (outcome.issues.length > 0) {
    parts.push(
      outcome.issues
        .map((i) => `- ${i.severity === "high" ? tr("**Lỗi**") : tr("Ghi chú")} \`${i.file || "chung"}\`: ${i.message}`)
        .join("\n"),
    );
  }
  parts.push(tr`Số lượt gọi AI: ${outcome.agentCalls}`);
  return parts.join("\n\n");
}

const STOP_REASONS: Readonly<Record<AutopilotStop, string>> = {
  finished: "Đã đạt mục tiêu",
  time: "Đã hết thời gian bạn cho phép",
  rounds: "Đã đủ số vòng cho một lần chạy",
  "no-progress": "Vòng cuối không thay đổi gì thêm",
  agent: "Một AI không chạy tiếp được và không còn AI dự phòng",
  failed: "Một bước bị lỗi",
  user: "Bạn đã dừng",
};

export function formatAutopilotOutcome(outcome: AutopilotOutcome): string {
  const head = tr`**Autopilot đã dừng:** ${tr(STOP_REASONS[outcome.stop])}.${outcome.error ? ` ${outcome.error}` : ""}`;
  const rounds = outcome.rounds.length
    ? tr`**Đã làm trong ${outcome.rounds.length} vòng:**\n\n${outcome.rounds.map((r) => `- ${r}`).join("\n")}`
    : "";
  const total = tr`Số lượt gọi AI: ${outcome.agentCalls}`;
  if (!outcome.result) return [head, tr("Không có gì thay đổi."), total].join("\n\n");
  const interrupted = outcome.rounds.length > 0 && !["finished", "rounds", "no-progress"].includes(outcome.stop);
  return [
    head,
    rounds,
    interrupted ? tr("Chưa gồm vòng đang chạy dở.") : "",
    formatTeamOutcome({ ...outcome.result, agentCalls: outcome.agentCalls }),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Plain-text fallback for Reviewer `learned` notes when `vibecode.suggestMemory` is turned off. */
export function formatLearned(notes: readonly string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of notes) {
    const note = raw.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!note || noteHoldsSecret(note)) continue;
    const norm = note.toLowerCase().replace(/[\s.]+/g, " ").trim();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    clean.push(note);
  }
  if (clean.length === 0) return "";
  return `${tr("**Điều nên nhớ về dự án:**")}\n\n${clean.map((n) => `- ${n}`).join("\n")}`;
}
