import type { AutopilotOutcome, AutopilotStop } from "./autopilot.ts";
import type { UiCheckReport, UiFinding } from "./ui-check.ts";
import { DECISION_NAMES, type TeamDecision, type TeamOutcome, type TeamPlan } from "./orchestrator.ts";

function formatDecisionSummary(decision: TeamDecision): string {
  const reuse =
    decision.reuseExisting.length > 0
      ? `Dùng lại: ${[...new Set(decision.reuseExisting.map((r) => `\`${r.path}\``))].join(", ")}`
      : "Dùng lại: không có";
  const conflictStatus =
    decision.conflicts.length === 0
      ? "Xung đột: không có"
      : `Xung đột: ${decision.conflicts.length} (${decision.resolution === "override" ? "bạn đã cho ghi đè" : "giữ tương thích"})`;
  return `**Kiểm tra trước khi làm:** ${DECISION_NAMES[decision.classification]} · ${reuse} · ${conflictStatus}`;
}

const VIEWPORT_NAMES: Readonly<Record<UiFinding["viewport"], string>> = {
  mobile: "điện thoại",
  desktop: "máy tính",
  both: "điện thoại và máy tính",
};

/** Says what was found, never that the page looks right. */
export function formatUiCheck(report: UiCheckReport): string {
  if (report.status === "not-run") return `**UI Check:** chưa kiểm tra. ${report.reason ?? ""}`.trim();
  const problems = report.findings.filter((f) => f.level === "must-fix").length;
  const where = `${report.pages.length} trang, cỡ điện thoại và máy tính, ${report.browser ?? "trình duyệt ẩn"}`;
  const head = problems
    ? `**UI Check:** ${problems} lỗi cần sửa (${where}). AI chưa sửa các lỗi này.`
    : `**UI Check:** không thấy lỗi khi mở trang (${where}). Hãy tự xem lại giao diện.`;
  const skipped = report.skipped.length
    ? ` Chưa kiểm tra được: ${report.skipped.map((p) => `\`${p}\``).join(", ")}.`
    : "";
  const list = report.findings.map((f) => {
    // The text comes from the page, so it must not turn into formatting or a link of our own.
    const message = f.message.replaceAll("`", "'").replaceAll("**", "* *").replaceAll("](", "] (");
    return `- ${f.level === "must-fix" ? "**Lỗi**" : "Ghi chú"} \`${f.page}\` (${VIEWPORT_NAMES[f.viewport]}): ${message}`;
  });
  return `${head}${skipped}${list.length ? `\n\n${list.join("\n")}` : ""}`;
}

export function formatTeamPlan(plan: TeamPlan, decision?: TeamDecision | null): string {
  return [
    ...(decision ? [formatDecisionSummary(decision)] : []),
    `**Kế hoạch:** ${plan.summary}`,
    plan.steps
      .map((s) => `- ${s.title}${s.files.length ? ` (${s.files.map((f) => `\`${f}\``).join(", ")})` : ""}`)
      .join("\n"),
    ...(plan.lanes
      ? [
          `**Hai người viết code cùng lúc:**\n\n${plan.lanes
            .map((lane, i) => `- Người ${i + 1}: ${lane.map((s) => plan.steps[s].title).join("; ")}`)
            .join("\n")}`,
        ]
      : []),
    ...(plan.pages.length ? [`**Trang sẽ mở để kiểm tra:** /, ${plan.pages.join(", ")}`] : []),
    ...(plan.doneWhen.length
      ? [`**Xong khi:**\n\n${plan.doneWhen.map((d) => `- ${d}`).join("\n")}`]
      : []),
  ].join("\n\n");
}

export function formatTeamOutcome(outcome: TeamOutcome): string {
  const parts: string[] = [];
  if (outcome.status === "cancelled") {
    if (outcome.changes.length === 0) return "Đã dừng. Không có gì thay đổi.";
    parts.push("**Đã dừng.** Các thay đổi này còn dở và chưa được kiểm tra hết.");
  } else if (outcome.changes.length === 0) {
    return "AI đã làm xong nhưng không sửa tệp nào.";
  } else {
    parts.push("**Thay đổi đã sẵn sàng.** Dự án giữ nguyên cho tới khi bạn bấm áp dụng.");
  }
  if (outcome.decision) parts.push(formatDecisionSummary(outcome.decision));
  if (outcome.error) parts.push(`**Một bước sau đó bị lỗi:** ${outcome.error}`);
  if (outcome.warnings?.length) {
    parts.push(`**Bước phụ đã bỏ qua:**\n\n${outcome.warnings.map((w) => `- ${w}`).join("\n")}`);
  }
  parts.push(
    outcome.checks.length > 0
      ? `**Kiểm tra:**\n\n${outcome.checks.map((c) => `- ${c.passed ? "Đạt" : "KHÔNG ĐẠT"}: \`${c.command}\``).join("\n")}`
      : "**Kiểm tra:** chưa chạy lệnh nào.",
  );
  const failed = outcome.checks.find((c) => !c.passed);
  if (failed?.output) parts.push(`\`\`\`text\n${failed.output.slice(-1_500).replaceAll("```", "'''")}\n\`\`\``);
  if (outcome.uiCheck) parts.push(formatUiCheck(outcome.uiCheck));
  if (outcome.reviewSummary) parts.push(`**Rà soát:** ${outcome.reviewSummary}`);
  if (outcome.issues.length > 0) {
    parts.push(
      outcome.issues
        .map((i) => `- ${i.severity === "high" ? "**Lỗi**" : "Ghi chú"} \`${i.file || "chung"}\`: ${i.message}`)
        .join("\n"),
    );
  }
  parts.push(`Số lượt gọi AI: ${outcome.agentCalls}`);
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
  const head = `**Autopilot đã dừng:** ${STOP_REASONS[outcome.stop]}.${outcome.error ? ` ${outcome.error}` : ""}`;
  const rounds = outcome.rounds.length
    ? `**Đã làm trong ${outcome.rounds.length} vòng:**\n\n${outcome.rounds.map((r) => `- ${r}`).join("\n")}`
    : "";
  const total = `Số lượt gọi AI: ${outcome.agentCalls}`;
  if (!outcome.result) return [head, "Không có gì thay đổi.", total].join("\n\n");
  const interrupted = outcome.rounds.length > 0 && !["finished", "rounds", "no-progress"].includes(outcome.stop);
  return [
    head,
    rounds,
    interrupted ? "Chưa gồm vòng đang chạy dở." : "",
    formatTeamOutcome({ ...outcome.result, agentCalls: outcome.agentCalls }),
  ]
    .filter(Boolean)
    .join("\n\n");
}
