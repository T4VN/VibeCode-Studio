import { tr } from "@vibecode/studio-ui";
import type { TeamOutcome } from "./orchestrator.ts";
import type { AgentUsage } from "./types.ts";
import { addAgentUsage } from "./usage.ts";
import { normalizeRelPath } from "./workspace-copy.ts";

/**
 * Works on a long goal without the user: the team runs again and again in one temporary copy, and
 * each round plans the next part. The project itself is only changed later, by the user.
 */

export type AutopilotStop = "finished" | "time" | "rounds" | "no-progress" | "agent" | "failed" | "user";

export interface AutopilotRequest {
  readonly goal: string;
  readonly budgetMs: number;
  readonly maxRounds?: number;
  readonly signal: AbortSignal;
  readonly onProgress: (line: string) => void;
  /** Runs the team once. The note is for the planner, who may return a plan without steps to finish. */
  readonly runRound: (plannerNote: string, signal: AbortSignal) => Promise<TeamOutcome>;
}

export interface AutopilotOutcome {
  readonly stop: AutopilotStop;
  readonly rounds: readonly string[];
  /** The last complete round. Only when there is none, what an interrupted round left behind. */
  readonly result: TeamOutcome | null;
  readonly learned: readonly string[];
  readonly agentCalls: number;
  readonly usage?: AgentUsage;
  readonly costUsd?: number;
  readonly error?: string;
}

export const MAX_AUTOPILOT_ROUNDS = 12;

function openProblems(outcome: TeamOutcome): string {
  return [
    ...outcome.checks.filter((c) => !c.passed).map((c) => `- \`${c.command}\` fails: ${c.output.slice(-1_000)}`),
    ...outcome.issues.filter((i) => i.severity === "high").map((i) => `- ${i.file}: ${i.message}`),
  ].join("\n");
}

const fingerprint = (outcome: TeamOutcome | null): string =>
  JSON.stringify((outcome?.changes ?? []).map((c) => [c.path, c.kind, c.content]));

const MAX_TIMEOUT_MS = 2_147_483_647;

export async function runAutopilot(req: AutopilotRequest): Promise<AutopilotOutcome> {
  const rawMaxRounds = req.maxRounds ?? MAX_AUTOPILOT_ROUNDS;
  const unlimitedRounds = rawMaxRounds <= 0 || !Number.isFinite(rawMaxRounds);
  const maxRounds = unlimitedRounds ? Number.POSITIVE_INFINITY : Math.floor(rawMaxRounds);
  const deadline =
    req.budgetMs > 0 && Number.isFinite(req.budgetMs)
      ? AbortSignal.timeout(Math.min(Math.floor(req.budgetMs), MAX_TIMEOUT_MS))
      : null;
  const signal = deadline ? AbortSignal.any([req.signal, deadline]) : req.signal;
  const rounds: string[] = [];
  const learned: string[] = [];
  const cumulativeArbiterPaths = new Set<string>();
  let last: TeamOutcome | null = null;
  let agentCalls = 0;
  let totalUsage: AgentUsage | undefined;
  let totalCostUsd: number | undefined;
  let sawNonLocal = false;
  const withAccumulatedArbiterPaths = (res: TeamOutcome | null): TeamOutcome | null => {
    if (!res || cumulativeArbiterPaths.size === 0) return res;
    const present = new Set(res.changes.map((c) => normalizeRelPath(c.path)));
    const union = [
      ...new Set([
        ...(res.arbiterMergedPaths ?? []),
        ...[...cumulativeArbiterPaths].filter((p) => present.has(p)),
      ]),
    ];
    return union.length > 0 ? { ...res, arbiterMergedPaths: union } : res;
  };
  const end = (stop: AutopilotStop, partial: TeamOutcome | null = null, error?: string): AutopilotOutcome => {
    const finalUsage =
      sawNonLocal && totalUsage?.local
        ? (({ local: _local, ...rest }) => rest)(totalUsage)
        : totalUsage;
    return {
      stop,
      rounds,
      result: withAccumulatedArbiterPaths(last ?? partial),
      learned,
      agentCalls,
      ...(finalUsage ? { usage: finalUsage } : {}),
      ...(totalCostUsd !== undefined ? { costUsd: totalCostUsd } : {}),
      error,
    };
  };
  const interrupted = (): AutopilotStop => (req.signal.aborted ? "user" : deadline?.aborted ? "time" : "agent");

  for (let round = 1; unlimitedRounds || round <= maxRounds; round++) {
    if (signal.aborted) return end(interrupted());
    req.onProgress(
      unlimitedRounds
        ? tr`Autopilot · vòng ${round} (không giới hạn)`
        : tr`Autopilot · vòng ${round}, tối đa ${maxRounds}`,
    );
    const problems = last ? openProblems(last) : "";
    const note = [
      "Nobody is watching this run, so do not ask questions. Plan only the next part of the goal that fits in one round.",
      rounds.length > 0
        ? `Already done in this folder:\n${rounds.map((r, i) => `${i + 1}. ${r}`).join("\n")}`
        : "Nothing is done yet.",
      problems ? `Still broken, fix this first:\n${problems}` : "",
      "When the whole goal is reached, return an empty list of steps. Do not add work the goal does not ask for.",
    ]
      .filter(Boolean)
      .join("\n\n");

    let outcome: TeamOutcome;
    try {
      outcome = await req.runRound(note, signal);
    } catch (err) {
      if (signal.aborted) return end(interrupted());
      return end("failed", null, err instanceof Error ? err.message : String(err));
    }
    agentCalls += outcome.agentCalls;
    for (const p of outcome.arbiterMergedPaths ?? []) {
      const clean = normalizeRelPath(p);
      if (clean) cumulativeArbiterPaths.add(clean);
    }
    if (!outcome.usage?.local) sawNonLocal = true;
    if (outcome.usage) totalUsage = addAgentUsage(totalUsage, outcome.usage);
    if (typeof outcome.costUsd === "number" && Number.isFinite(outcome.costUsd) && outcome.costUsd >= 0) {
      totalCostUsd = (totalCostUsd ?? 0) + outcome.costUsd;
    }
    if (outcome.status === "cancelled") return end(interrupted(), outcome);
    if (outcome.error) return end(signal.aborted ? interrupted() : "failed", outcome, outcome.error);
    if (!outcome.plan || outcome.plan.steps.length === 0) return end("finished");
    learned.push(...outcome.learned);
    if (outcome.circuitBreakerTripped) {
      if (outcome.changes.length > 0) {
        last = outcome;
        rounds.push(outcome.plan.summary);
      }
      return end("no-progress", outcome);
    }
    const stuck = fingerprint(outcome) === fingerprint(last);
    last = outcome;
    if (stuck) return end("no-progress");
    rounds.push(outcome.plan.summary);
  }
  return end("rounds");
}
