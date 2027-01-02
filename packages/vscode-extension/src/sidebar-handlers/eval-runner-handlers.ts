import {
  type AiProviderId,
  type AiUsage,
  DEFAULT_AI_MODELS,
  streamAiGeneration,
  tr,
} from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { apiAgentOf, labelOf, readAgentSettings } from "../agents/agent-controller.ts";
import { describeFailure } from "../agents/api-backend.ts";
import { type AgentId, isCliAgentId } from "../agents/types.ts";
import { estimateApiCostUsd } from "../agents/usage.ts";
import {
  EvalHistoryStore,
  type EvalJudgeFn,
  type EvalRunReport,
  parseLlmJudgeResponse,
} from "../evals/eval-runner.ts";
import { FdeWorkbenchPanel, runEvalSuiteFromWorkspace } from "../fde/fde-workbench.ts";
import type { AppParts } from "./app-parts.ts";
import { getConfig } from "./workspace-context.ts";

/** Runs the AI evals of the project. */
export class EvalRunner {
  readonly #app: AppParts;
  #fdeWorkbenchPanel: FdeWorkbenchPanel | null = null;
  #evalHistory: EvalHistoryStore | null = null;

  constructor(app: AppParts) {
    this.#app = app;
  }

  setFdeWorkbench(panel: FdeWorkbenchPanel, evalHistory: EvalHistoryStore): void {
    this.#fdeWorkbenchPanel = panel;
    this.#evalHistory = evalHistory;
  }

  async run(
    root: string,
    suiteRel: string,
    signal?: AbortSignal,
    opts?: { readonly unattended?: boolean },
  ): Promise<EvalRunReport> {
    if (vscode.workspace.isTrusted === false) {
      throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy."));
    }
    const cfg = getConfig();
    const apiKey = (await this.#app.secrets.getKey(cfg.provider)) ?? "";
    const agentSettings = readAgentSettings();
    const { engine } = agentSettings;
    const hasApi = Boolean(apiKey) || cfg.provider === "custom";
    const primaryAgent: AgentId = engine !== "api" ? engine : apiAgentOf(cfg.provider);
    const initialTried = new Set<AgentId>();
    let activeAgent: AgentId = primaryAgent;
    if (engine === "api" && !hasApi) {
      initialTried.add(primaryAgent);
      const standIn = await this.#app.agents.nextFallback(initialTried);
      if (!standIn) {
        throw new Error(tr`Chưa có API key cho ${cfg.provider}.`);
      }
      activeAgent = standIn;
    }

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    const callModel = async (
      systemPrompt: string,
      userPrompt: string,
      sig: AbortSignal,
    ): Promise<{ output: string; latencyMs: number; costUsd?: number }> => {
      const started = Date.now();
      const callTried = new Set<AgentId>(initialTried);
      let candidate: AgentId = activeAgent;
      for (;;) {
        if (isCliAgentId(candidate)) {
          const res = await this.#app.agents.writeText(candidate, systemPrompt, userPrompt, sig);
          if (!res || res.status === "cancelled") {
            sig.throwIfAborted();
            throw new Error(tr("Đã dừng kiểm tra."));
          }
          if (res.status === "ok") {
            activeAgent = candidate;
            totalInputTokens += res.usage?.inputTokens ?? 0;
            totalOutputTokens += res.usage?.outputTokens ?? 0;
            const cliCost = typeof res.costUsd === "number" && Number.isFinite(res.costUsd) ? res.costUsd : undefined;
            return {
              output: res.text,
              latencyMs: Math.max(1, Date.now() - started),
              ...(cliCost !== undefined ? { costUsd: cliCost } : {}),
            };
          }
          callTried.add(candidate);
          this.#app.agents.noteFailure(candidate, res.errorKind, res.errorMessage);
          const replaceable = (res.errorKind ?? "other") !== "other" && !sig.aborted;
          const next = replaceable ? await this.#app.agents.nextFallback(callTried) : null;
          if (!next) {
            throw new Error(res.errorMessage ?? tr("AI trả lời trống."));
          }
          candidate = next;
          continue;
        }

        const targetProvider = candidate.slice(4) as AiProviderId;
        const targetKey = targetProvider === cfg.provider ? apiKey : ((await this.#app.secrets.getKey(targetProvider)) ?? "");
        const targetModel =
          targetProvider === cfg.provider
            ? cfg.model
            : (agentSettings.models[candidate] || DEFAULT_AI_MODELS[targetProvider]);
        try {
          let usage: AiUsage | undefined;
          const output = await streamAiGeneration({
            provider: targetProvider,
            apiKey: targetKey || "ollama",
            model: targetModel,
            customEndpoint: cfg.customBaseUrl,
            customBaseUrl: cfg.customBaseUrl,
            systemPrompt,
            userPrompt,
            signal: sig,
            onUsage: (u) => {
              usage = u;
            },
          });
          activeAgent = candidate;
          totalInputTokens += usage?.inputTokens ?? 0;
          totalOutputTokens += usage?.outputTokens ?? 0;
          const estimated = usage ? estimateApiCostUsd(targetProvider, targetModel, usage) : null;
          const costUsd = estimated !== null ? estimated : undefined;
          return {
            output,
            latencyMs: Math.max(1, Date.now() - started),
            ...(costUsd !== undefined ? { costUsd } : {}),
          };
        } catch (err) {
          callTried.add(candidate);
          const reason = describeFailure(err, labelOf(candidate), targetProvider, cfg.customBaseUrl);
          this.#app.agents.noteFailure(candidate, reason.kind, reason.message);
          const next =
            sig.aborted || reason.kind === "other"
              ? null
              : await this.#app.agents.nextFallback(callTried);
          if (!next) throw err;
          candidate = next;
        }
      }
    };

    const evalSig = signal ?? new AbortController().signal;
    const judgeFn: EvalJudgeFn = async (rubric, output) => {
      const judgeRes = await callModel(
        'You are an objective evaluation judge. Grade the assistant output strictly against the rubric and respond ONLY with a JSON object: {"pass": boolean, "score": number, "reason": string} where score is 0 to 1.',
        `Rubric:\n${rubric}\n\nAssistant output:\n${output}`,
        evalSig,
      );
      return parseLlmJudgeResponse(judgeRes.output);
    };

    const evalHistory = this.#evalHistory ?? new EvalHistoryStore(this.#app.workspaceState);
    return runEvalSuiteFromWorkspace(
      root,
      suiteRel,
      evalHistory,
      (prompt, _vars, sig) => callModel("Answer the prompt accurately and concisely.", prompt, sig),
      signal,
      {
        judgeFn,
        traceStore: this.#app.traceStore,
        inputTokens: () => totalInputTokens,
        outputTokens: () => totalOutputTokens,
        unattended: opts?.unattended,
      },
    );
  }
}
