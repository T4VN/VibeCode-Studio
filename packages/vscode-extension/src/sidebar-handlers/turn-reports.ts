import type { AiProviderId, AiUsage } from "@vibecode/studio-ui";
import { labelOf } from "../agents/agent-controller.ts";
import { type TeamOutcome, isCopySetupCommand } from "../agents/orchestrator.ts";
import { type MemorySuggestion, filterMemoryCandidates } from "../agents/project-memory.ts";
import { findSite } from "../agents/site-server.ts";
import { formatLearned } from "../agents/team-report.ts";
import { type AgentId, type AgentUsage, isCliAgentId } from "../agents/types.ts";
import { type MessageUsage, estimateApiCostUsd } from "../agents/usage.ts";
import type { TeamVerifiedStamp } from "../post-apply-check.ts";
import type { AppParts } from "./app-parts.ts";
import { isSuggestMemoryEnabled, readRootScripts } from "./workspace-context.ts";

/** What stands below an answer: what it cost, what was checked, and what is worth keeping. */
export class TurnReports {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  buildDirectApiUsage(provider: AiProviderId, model: string, raw: AiUsage | undefined): MessageUsage | undefined {
    if (!raw) return undefined;
    if (raw.local) {
      const hasTokens = raw.inputTokens > 0 || raw.outputTokens > 0;
      return {
        source: "local",
        ...(hasTokens
          ? {
              inputTokens: raw.inputTokens,
              outputTokens: raw.outputTokens,
              ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
            }
          : {}),
      };
    }
    const cost = estimateApiCostUsd(provider, model, raw);
    return {
      source: "api",
      inputTokens: raw.inputTokens,
      outputTokens: raw.outputTokens,
      ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
      ...(cost !== null ? { costUsd: cost } : {}),
    };
  }

  buildAgentResultUsage(
    agent: AgentId,
    raw: AgentUsage | undefined,
    costUsd: number | undefined,
  ): MessageUsage | undefined {
    if (raw?.local) {
      const hasTokens = raw.inputTokens > 0 || raw.outputTokens > 0;
      return {
        source: "local",
        ...(hasTokens
          ? {
              inputTokens: raw.inputTokens,
              outputTokens: raw.outputTokens,
              ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
            }
          : {}),
      };
    }
    if (isCliAgentId(agent)) {
      const status = this.#app.agents.statuses.find((s) => s.id === agent);
      const quota = status?.quotaSummary?.trim() || undefined;
      const hasTokens = Boolean(raw && (raw.inputTokens > 0 || raw.outputTokens > 0));
      if (!hasTokens && !quota) return undefined;
      return {
        source: "cli",
        label: labelOf(agent),
        ...(hasTokens && raw
          ? {
              inputTokens: raw.inputTokens,
              outputTokens: raw.outputTokens,
              ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
            }
          : {}),
        ...(quota ? { quota } : {}),
      };
    }
    if (!raw) return undefined;
    return {
      source: "api",
      inputTokens: raw.inputTokens,
      outputTokens: raw.outputTokens,
      ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
      ...(typeof costUsd === "number" ? { costUsd } : {}),
    };
  }

  buildMultiCallUsage(
    calls: number,
    raw: AgentUsage | undefined,
    costUsd: number | undefined,
  ): MessageUsage | undefined {
    if (calls <= 0 && !raw && costUsd === undefined) return undefined;
    return {
      source: raw?.local ? "local" : "api",
      ...(calls > 0 ? { calls } : {}),
      ...(raw
        ? {
            inputTokens: raw.inputTokens,
            outputTokens: raw.outputTokens,
            ...(raw.cachedInputTokens ? { cachedInputTokens: raw.cachedInputTokens } : {}),
          }
        : {}),
      ...(typeof costUsd === "number" ? { costUsd } : {}),
    };
  }

  learnedForOutcome(
    root: string,
    learned: readonly string[],
  ): { readonly suggestion?: MemorySuggestion; readonly fallbackText: string } {
    if (!isSuggestMemoryEnabled()) {
      return { fallbackText: formatLearned(learned) };
    }
    const filtered = filterMemoryCandidates(root, learned, this.#app.workflows.readDismissedMemory());
    if (filtered.length === 0) return { fallbackText: "" };
    const notes = filtered.slice(-5);
    const more = filtered.length > 5 ? filtered.length - 5 : undefined;
    return {
      suggestion: {
        id: crypto.randomUUID().slice(0, 12),
        source: "team",
        notes,
        ...(more ? { more } : {}),
      },
      fallbackText: "",
    };
  }

  buildTeamVerifiedStamp(outcome: TeamOutcome | null | undefined, root: string): TeamVerifiedStamp | undefined {
    if (!outcome || outcome.changes.length === 0) return undefined;
    const passedCommands = outcome.checks
      .filter((c) => c.passed && !isCopySetupCommand(c.command))
      .map((c) => c.command);
    const uiChecked = Boolean(outcome.uiCheck && outcome.uiCheck.status !== "not-run");
    return passedCommands.length > 0 || uiChecked
      ? {
          passedCommands,
          uiChecked,
          approvedScripts: outcome.checkedScripts ?? readRootScripts(root),
          site: outcome.checkedSite !== undefined ? outcome.checkedSite : findSite(root),
        }
      : undefined;
  }
}
