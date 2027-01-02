import fs from "node:fs";
import path from "node:path";
import { DEFAULT_AI_MODELS, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { readPostApplyConfig } from "../post-apply-check.ts";
import { selectMcpServersForTurn } from "../workflows.ts";
import { AgentPool } from "./agent-pool.ts";
import { acpArgs, configuredPath, providerOf, readAgentSettings } from "./agent-settings.ts";
import { createApiBackend } from "./api-backend.ts";
import { createCliBackend } from "./backends.ts";
import { locateCli } from "./cli-locator.ts";
import type { HarnessApprovalFn } from "./harness-tools.ts";
import { type McpSecretStore, readMcpToken, sanitizeMcpServers } from "./mcp-client.ts";
import type { TeamMember } from "./orchestrator.ts";
import { RunTraceCollector, type RunTraceMode, type RunTraceStore } from "./run-trace.ts";
import {
  type AgentBackend,
  type AgentId,
  type AgentMcpServerGrant,
  type AgentRunRequest,
  type ApprovedCommandPolicy,
  type CommandLoopMode,
  isCliAgentId,
} from "./types.ts";
import { WorkspaceCopy } from "./workspace-copy.ts";

export interface MemberRunOptions {
  readonly traceMode?: RunTraceMode | "none";
  readonly unattended?: boolean;
  readonly copy?: WorkspaceCopy;
  readonly copySignal?: AbortSignal;
  readonly activePowerMcpIds?: readonly string[];
  readonly forceCommandLoopOff?: boolean;
}

/** What an AI at work needs from the app. */
export interface MemberDeps {
  readonly workspaceState?: vscode.Memento;
  readonly secrets?: McpSecretStore;
  readonly traceStore?: RunTraceStore;
}

export function createMember(
  pool: AgentPool,
  deps: MemberDeps,
  id: AgentId,
  roleModelOverride?: string,
  runOpts?: MemberRunOptions,
): TeamMember {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  const pinned = roleModelOverride?.trim() || undefined;
  const model = pinned ?? (cfg.get<Record<string, string>>("agents.models")?.[id]?.trim() || undefined);
  const effort = readAgentSettings().effort || undefined;
  const traceMode = runOpts?.traceMode ?? "team";
  const unattended = Boolean(runOpts?.unattended);
  const approvalFn: HarnessApprovalFn = async (req) => {
    const allowBtn = tr("Cho phép 1 lần");
    const denyBtn = tr("Từ chối");
    const answer = await askInTurn(() =>
      vscode.window.showWarningMessage(req.title, { modal: true, detail: req.detail }, allowBtn, denyBtn),
    );
    return answer === allowBtn;
  };
  const resolveGrants = async (req: AgentRunRequest) => {
    const liveCfg = vscode.workspace.getConfiguration("vibecode");
    const fdeEnabled = liveCfg.get<boolean>("fde.enabled", false);
    const allowWebFetch = req.allowWebFetch ?? liveCfg.get<boolean>("agents.allowWebFetch", false);
    const rawMode = liveCfg.get<string>("agents.commandLoopMode", "off");
    const loopMode: CommandLoopMode =
      runOpts?.forceCommandLoopOff || req.access !== "edit"
        ? "off"
        : rawMode === "ask" || rawMode === "approved-scripts"
          ? rawMode
          : "off";
    const savedChecks = readPostApplyConfig(deps.workspaceState);
    const commandPolicy: ApprovedCommandPolicy = req.commandPolicy ?? {
      mode: loopMode,
      approvedCommands: savedChecks?.commands ?? [],
      approvedScripts: savedChecks?.approvedScripts ?? "",
      ...(typeof savedChecks?.approvedManifests === "string"
        ? { approvedManifests: savedChecks.approvedManifests }
        : {}),
    };
    const activePowerMcpIds = runOpts?.activePowerMcpIds ?? [];
    let mcpServers: readonly AgentMcpServerGrant[];
    if (req.mcpServers !== undefined) {
      mcpServers = req.mcpServers;
    } else if (fdeEnabled) {
      const allServers = sanitizeMcpServers(liveCfg.get<unknown>("mcp.servers"));
      const selected = selectMcpServersForTurn(allServers, activePowerMcpIds);
      const resolved: AgentMcpServerGrant[] = [];
      for (const s of selected) {
        const token = deps.secrets ? await readMcpToken(deps.secrets, s.id, s.url) : undefined;
        resolved.push({ config: s, token });
      }
      mcpServers = resolved;
    } else {
      mcpServers = [];
    }
    const revalidateMcpServer = async (serverId: string) => {
      const currentCfg = vscode.workspace.getConfiguration("vibecode");
      if (!currentCfg.get<boolean>("fde.enabled", false)) return null;
      const allServers = sanitizeMcpServers(currentCfg.get<unknown>("mcp.servers"));
      const allowed = selectMcpServersForTurn(allServers, activePowerMcpIds);
      const srv = allowed.find((s) => s.id === serverId);
      if (!srv) return null;
      const token = deps.secrets ? await readMcpToken(deps.secrets, srv.id, srv.url) : undefined;
      return { server: srv, token };
    };
    return {
      liveCfg,
      fdeEnabled,
      allowWebFetch,
      commandPolicy,
      activePowerMcpIds,
      mcpServers,
      revalidateMcpServer,
    };
  };
  if (isCliAgentId(id)) {
    // Used by Chat (#chatWith), Team, Autopilot, Custom Roles and Fallbacks so every CLI run updates daily usage once.
    const raw = createCliBackend(id, () => locateCli(id, configuredPath(id)), acpArgs(id));
    const backend: AgentBackend = {
      ...raw,
      run: async (req, onEvent) => {
        const { fdeEnabled, allowWebFetch, commandPolicy, mcpServers, revalidateMcpServer } =
          await resolveGrants(req);
        const enrichedReq: AgentRunRequest = {
          ...req,
          allowWebFetch,
          commandPolicy,
          mcpServers,
          revalidateMcpServer: req.revalidateMcpServer ?? revalidateMcpServer,
          requestApproval: unattended ? undefined : (req.requestApproval ?? approvalFn),
        };
        const trace =
          fdeEnabled && traceMode !== "none" && deps.traceStore
            ? new RunTraceCollector(traceMode, req.prompt)
            : undefined;
        let lastStepAt = Date.now();
        let pendingTool: { name: string; target?: string } | null = null;
        const flushPending = (now: number) => {
          if (!pendingTool || !trace) return;
          trace.addSpan({
            tool: pendingTool.name,
            ...(pendingTool.target ? { target: pendingTool.target } : {}),
            durationMs: Math.max(0, now - lastStepAt),
            status: "ok",
          });
          pendingTool = null;
        };
        const result = await raw.run(enrichedReq, (event) => {
          const now = Date.now();
          if (event.type === "tool") {
            flushPending(now);
            lastStepAt = now;
            pendingTool = { name: event.name, target: event.target };
          }
          onEvent(event);
        });
        flushPending(Date.now());
        if (trace && deps.traceStore) {
          if (result.usage) {
            trace.addUsage(result.usage.inputTokens, result.usage.outputTokens, result.costUsd ?? 0);
          }
          try {
            await deps.traceStore.save(
              trace.finish(result.status === "ok" ? "ok" : result.status === "cancelled" ? "cancelled" : "failed"),
            );
          } catch {
            // Never discard a settled AgentResult or skip noteFailure when trace storage fails.
          }
        }
        pool.recordCliRun(id, result);
        pool.noteFailure(id, result.errorKind, result.errorMessage);
        return result;
      },
    };
    return { backend, model, effort };
  }
  const provider = providerOf(id);
  // The model in Settings belongs to the provider selected there.
  const selected = cfg.get<string>("provider") === provider ? cfg.get<string>("model")?.trim() : "";
  const backend: AgentBackend = {
    id,
    label: `${provider} API`,
    isolateReads: false,
    run: async (req, onEvent) => {
      const {
        liveCfg,
        fdeEnabled,
        allowWebFetch,
        commandPolicy,
        mcpServers,
        revalidateMcpServer,
      } = await resolveGrants(req);
      const nativeTools = liveCfg.get<boolean>("agents.nativeTools", true);
      const trace =
        fdeEnabled && traceMode !== "none" && deps.traceStore
          ? new RunTraceCollector(traceMode, req.prompt)
          : undefined;
      const raw = createApiBackend({
        provider,
        getKey: () => pool.getKey(provider),
        customUrl: liveCfg.get<string>("customBaseUrl"),
        nativeTools,
        commandPolicy,
        allowWebFetch,
        mcpServers,
        revalidateMcpServer: req.revalidateMcpServer ?? revalidateMcpServer,
        hasPriorCopyChanges: runOpts?.copy
          ? async (cwd: string) =>
              path.resolve(cwd) !== path.resolve(runOpts.copy!.dir) ||
              (await runOpts.copy!.changes()).length > 0
          : undefined,
        onTaintedFailure: runOpts?.copy
          ? async ({ cwd, restoredFiles, hadPriorChanges }) => {
              const activeCopy = runOpts.copy!;
              const isFork = path.resolve(cwd) !== path.resolve(activeCopy.dir);
              if (!isFork) {
                activeCopy.installed = null;
              }
              for (const skipped of ["node_modules", ".git", ".hg", ".svn"]) {
                await fs.promises.rm(path.join(cwd, skipped), { recursive: true, force: true }).catch(() => {});
              }
              const depsClean = !fs.existsSync(path.join(cwd, "node_modules"));
              if (restoredFiles) return depsClean;
              if (!isFork && !hadPriorChanges) {
                await activeCopy.sync(runOpts.copySignal);
                return depsClean && (await activeCopy.changes()).length === 0;
              }
              return false;
            }
          : undefined,
        requestApproval: unattended ? undefined : (req.requestApproval ?? approvalFn),
        onTraceSpan: (span) => trace?.addSpan(span),
      });
      const result = await raw.run({ ...req, commandPolicy }, onEvent);
      if (trace && deps.traceStore) {
        if (result.usage) trace.addUsage(result.usage.inputTokens, result.usage.outputTokens, result.costUsd ?? 0);
        try {
          await deps.traceStore.save(
            trace.finish(result.status === "ok" ? "ok" : result.status === "cancelled" ? "cancelled" : "failed"),
          );
        } catch {
          // Never discard a settled AgentResult or skip noteFailure when trace storage fails.
        }
      }
      pool.noteFailure(id, result.errorKind, result.errorMessage);
      return result;
    },
  };
  return {
    backend,
    model: model || selected || DEFAULT_AI_MODELS[provider],
    effort,
  };
}
