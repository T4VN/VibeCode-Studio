import type { TeamOutcome, TeamPlan } from "./orchestrator.ts";

export function formatTeamPlan(plan: TeamPlan): string {
  return [
    `**Plan:** ${plan.summary}`,
    plan.steps
      .map((s) => `- ${s.title}${s.files.length ? ` (${s.files.map((f) => `\`${f}\``).join(", ")})` : ""}`)
      .join("\n"),
    ...(plan.lanes
      ? [
          `**Two coders at the same time:**\n\n${plan.lanes
            .map((lane, i) => `- Coder ${i + 1}: ${lane.map((s) => plan.steps[s].title).join("; ")}`)
            .join("\n")}`,
        ]
      : []),
    ...(plan.doneWhen.length
      ? [`**Done when:**\n\n${plan.doneWhen.map((d) => `- ${d}`).join("\n")}`]
      : []),
  ].join("\n\n");
}

export function formatTeamOutcome(outcome: TeamOutcome): string {
  const parts: string[] = [];
  if (outcome.status === "cancelled") {
    if (outcome.changes.length === 0) return "Run stopped. Nothing was changed.";
    parts.push("**Run stopped.** These changes are unfinished and were not fully checked.");
  } else if (outcome.changes.length === 0) {
    return "The coder finished without changing any file.";
  } else {
    parts.push("**Changes are ready.** Your project stays as it is until you apply them.");
  }
  if (outcome.error) parts.push(`**A later step failed:** ${outcome.error}`);
  parts.push(
    outcome.checks.length > 0
      ? `**Checks:**\n\n${outcome.checks.map((c) => `- ${c.passed ? "Passed" : "FAILED"}: \`${c.command}\``).join("\n")}`
      : "**Checks:** none were run.",
  );
  const failed = outcome.checks.find((c) => !c.passed);
  if (failed?.output) parts.push(`\`\`\`text\n${failed.output.slice(-1_500).replaceAll("```", "'''")}\n\`\`\``);
  if (outcome.reviewSummary) parts.push(`**Review:** ${outcome.reviewSummary}`);
  if (outcome.issues.length > 0) {
    parts.push(
      outcome.issues
        .map((i) => `- ${i.severity === "high" ? "**Problem**" : "Note"} \`${i.file || "general"}\`: ${i.message}`)
        .join("\n"),
    );
  }
  parts.push(`Agent calls used: ${outcome.agentCalls}`);
  return parts.join("\n\n");
}
