import { type AiProviderId, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { type AgentSettings, readAgentSettings } from "../agents/agent-controller.ts";
import type { ChatEvent } from "../chat-service.ts";
import {
  TeamBoardPanel,
  type TeamBoardPatch,
  type TeamBoardViewState,
  applyTeamBoardPatch,
} from "../team-board.ts";
import type { AppParts } from "./app-parts.ts";
import { getConfig } from "./workspace-context.ts";

/** Keeps the settings of the AI team and the Role Board the same. */
export class TeamBoardSync {
  readonly #app: AppParts;
  panel: TeamBoardPanel | null = null;
  #teamBoardWrites: Promise<void> = Promise.resolve();
  #pendingBoardWrites = 0;
  configuredProviders: readonly AiProviderId[] = [];

  constructor(app: AppParts) {
    this.#app = app;
  }

  /** Lights the stage of the board that works now. */
  onChatEvent(event: ChatEvent): void {
    if (event.type === "finished") this.panel?.setLiveStatus(null);
    if (event.type !== "feed") return;
    const { item, paused } = event;
    this.panel?.setLiveStatus({
      activeStage: item.stage,
      activeLanes: item.lane === "lane-1" ? ["lane-1"] : item.lane === "lane-2" ? ["lane-2"] : undefined,
      paused,
    });
  }

  setPanel(panel: TeamBoardPanel): void {
    this.panel = panel;
  }

  get isWriting(): boolean {
    return this.#pendingBoardWrites > 0;
  }

  state(): TeamBoardViewState {
    const cfg = getConfig();
    return {
      provider: cfg.provider,
      model: cfg.model,
      configuredProviders: this.configuredProviders,
      cliStatuses: this.#app.agents.statuses,
      agentSettings: readAgentSettings(),
      agentModels: this.#app.agents.models,
      showMeetingLabels: true,
    };
  }

  async open(): Promise<void> {
    this.configuredProviders = await this.#app.secrets.getConfiguredProviders();
    if (!this.#app.agents.statuses.length) this.#app.page.refreshAgents();
    this.panel?.open();
  }

  enqueueTeamWrite(work: () => Promise<void>, fromBoard = false): Promise<void> {
    this.#pendingBoardWrites++;
    const settled = this.#teamBoardWrites.then(work).then(
      async () => {
        this.#pendingBoardWrites--;
        if (this.#pendingBoardWrites === 0) {
          this.panel?.refresh(fromBoard);
          await this.#app.page.refresh();
        }
      },
      (err: unknown) => {
        this.#pendingBoardWrites--;
        if (fromBoard && this.panel?.isOpen) {
          this.panel.showError(
            tr("Chưa lưu được cài đặt đội AI. Kiểm tra tệp settings.json rồi thử lại."),
          );
          return;
        }
        throw err;
      },
    );
    this.#teamBoardWrites = settled.catch(() => {});
    return settled;
  }

  async #writeAgentSettingsDiff(before: AgentSettings, after: AgentSettings): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const pairs: [string, unknown, unknown][] = [
      ["agents.planner", before.roles.planner, after.roles.planner],
      ["agents.coder", before.roles.coder, after.roles.coder],
      ["agents.secondaryCoder", before.secondaryCoder, after.secondaryCoder],
      ["agents.reviewer", before.roles.reviewer, after.roles.reviewer],
      ["agents.roleModels", before.roleModels, after.roleModels],
      ["agents.parallelCoders", before.parallelCoders, after.parallelCoders],
      ["agents.crossAudit", before.crossAudit, after.crossAudit],
      ["agents.decisionGate", before.decisionGate, after.decisionGate],
      ["agents.uiCheck", before.uiCheck, after.uiCheck],
      ["agents.template", before.template, after.template],
      ["agents.fallback", before.fallback, after.fallback],
      ["agents.customRoles", before.customRoles, after.customRoles],
    ];
    for (const [key, prevVal, nextVal] of pairs) {
      if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
        await cfg.update(key, nextVal, vscode.ConfigurationTarget.Global);
      }
    }
  }

  async applyPresetTeam(preset: "opusDualAudit" | "claudeAgyTeam", notify = true): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    if (preset === "opusDualAudit") {
      for (const [key, value] of [
        ["engine", "antigravity"],
        ["agents.planner", "claude-code"],
        ["agents.coder", "antigravity"],
        ["agents.secondaryCoder", "codex"],
        ["agents.reviewer", "claude-code"],
        ["agents.roleModels", { planner: "opus", reviewer: "opus" }],
        ["agents.parallelCoders", true],
        ["agents.crossAudit", true],
        ["agents.decisionGate", true],
      ] as const) {
        await cfg.update(key, value, vscode.ConfigurationTarget.Global);
      }
      this.#app.chats.runMode = "team";
      if (!notify) return;
      await this.#app.agents.refreshStatuses(["claude-code", "antigravity", "codex"]);
      const byId = new Map(this.#app.agents.statuses.map((s) => [s.id, s]));
      const missing: string[] = [];
      for (const [id, label] of [
        ["claude-code", "Claude Code"],
        ["antigravity", "Antigravity"],
        ["codex", "Codex"],
      ] as const) {
        const st = byId.get(id);
        if (!st?.path) missing.push(tr`${label} (bấm Cài)`);
        else if (st.auth !== "signed-in") missing.push(tr`${label} (bấm Đăng nhập)`);
      }
      void vscode.window.showInformationMessage(
        missing.length === 0
          ? tr("Đội đã sẵn sàng: Opus quản lý, Antigravity và Codex viết code.")
          : tr`Đã lưu đội Opus, Antigravity và Codex. Việc còn lại trong Cài đặt: ${missing.join(", ")}.`,
      );
      return;
    }

    for (const [key, value] of [
      ["engine", "antigravity"],
      ["agents.planner", "claude-code"],
      ["agents.coder", "antigravity"],
      ["agents.secondaryCoder", ""],
      ["agents.reviewer", "claude-code"],
      ["agents.roleModels", {}],
      ["agents.template", "ui"],
    ] as const) {
      await cfg.update(key, value, vscode.ConfigurationTarget.Global);
    }
    this.#app.chats.runMode = "team";
    if (!notify) return;
    await this.#app.agents.refreshStatuses(["claude-code", "antigravity"]);
    const byId = new Map(this.#app.agents.statuses.map((s) => [s.id, s]));
    const missing: string[] = [];
    for (const [id, label] of [
      ["claude-code", "Claude Code"],
      ["antigravity", "Antigravity"],
    ] as const) {
      const st = byId.get(id);
      if (!st?.path) missing.push(tr`${label} (bấm Cài)`);
      else if (st.auth !== "signed-in") missing.push(tr`${label} (bấm Đăng nhập)`);
    }
    void vscode.window.showInformationMessage(
      missing.length === 0
        ? tr("Đội đã sẵn sàng: Claude quản lý, Antigravity viết code.")
        : tr`Đã lưu đội Claude và Antigravity. Việc còn lại trong Cài đặt: ${missing.join(", ")}.`,
    );
  }

  async applyPatch(patch: TeamBoardPatch): Promise<void> {
    if (patch.type === "close") return;
    await this.enqueueTeamWrite(async () => {
      if (patch.type === "applyPreset") {
        await this.applyPresetTeam(patch.preset, false);
        return;
      }
      const before = readAgentSettings();
      const after = applyTeamBoardPatch(before, patch);
      await this.#writeAgentSettingsDiff(before, after);
    }, true);
  }
}
