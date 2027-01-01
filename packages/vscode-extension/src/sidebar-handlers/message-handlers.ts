import { DEPLOY_PROVIDERS, isDeployProviderId } from "@vibecode/deployers";
import { runLocalStrixSastScan, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { readAgentSettings, saveEngine } from "../agents/agent-controller.ts";
import { applyChanges } from "../agents/change-apply.ts";
import {
  type CustomRoleConfig,
  PRESET_CUSTOM_ROLES,
  createCustomRoleId,
  sanitizeCustomRoles,
} from "../agents/custom-roles.ts";
import { type MeetingRecord, sanitizeMeetingDecisions, summarizeMeetingText } from "../agents/meeting.ts";
import { MEMORY_PATH, addToMemory, noteHoldsSecret } from "../agents/project-memory.ts";
import { isTeamTemplateId } from "../agents/team-templates.ts";
import { isAgentId } from "../agents/types.ts";
import { MAX_RUNNING_CHATS } from "../chat-service.ts";
import { getConfiguredDeployProvider, initDeployConfigForProvider } from "../deploy-debug.ts";
import { createProjectFiles, describeCreatedFiles, previewFileDiffInVscode } from "../diff-apply.ts";
import { readPostApplyConfig } from "../post-apply-check.ts";
import { templateFiles } from "../specs.ts";
import type { AppParts } from "./app-parts.ts";
import { agentRoot, readFilesForStrix, strixLimitNote } from "./workspace-context.ts";

/** What the longer messages of the page ask for. The short ones are answered where they come in. */
export class SidebarMessages {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  async runPostApplyChecks(msg: Record<string, unknown>): Promise<void> {
    const root = agentRoot();
    const idx = Number(msg.msgIndex);
    const target = this.#app.chats.current.messages[idx];
    if (!target) return;
    const saved = readPostApplyConfig(this.#app.workspaceState);
    if (!saved) {
      await this.#app.chats.changes.configureChecks(idx);
      return;
    }
    void this.#app.chats.changes.startChecks(root, this.#app.chats.current, target, saved);
  }

  async saveMemorySuggestion(msg: Record<string, unknown>): Promise<void> {
    const target = this.#app.chats.current.messages[Number(msg.msgIndex)];
    if (!target?.memorySuggestion) return;
    const rawNotes = Array.isArray(msg.notes)
      ? msg.notes
          .filter((n): n is string => typeof n === "string")
          .map((n) => n.trim())
          .filter(Boolean)
      : [];
    if (rawNotes.some((n) => noteHoldsSecret(n))) {
      void vscode.window.showWarningMessage(
        tr("Ghi chú có dấu hiệu chứa khóa bí mật nên app chưa lưu. Hãy xóa phần nhạy cảm rồi thử lại."),
      );
      return;
    }
    const root = agentRoot();
    if (rawNotes.length > 0) {
      const change = addToMemory(root, rawNotes);
      if (!change) {
        void vscode.window.showInformationMessage(tr("Ghi chú dự án đã có ý này."));
      } else {
        const releaseSuppression = this.#app.hooks.beginSaveSuppression();
        let applied: readonly string[];
        try {
          ({ applied } = await applyChanges(root, [change]));
        } finally {
          releaseSuppression();
        }
        if (applied.length === 0) {
          void vscode.window.showWarningMessage(
            tr`Chưa lưu được. Nếu ${MEMORY_PATH} đang sửa dở, hãy lưu tệp rồi thử lại.`,
          );
          return;
        }
        void vscode.window.showInformationMessage(
          tr`Đã thêm vào ${MEMORY_PATH}. Từ giờ mọi AI đều đọc ghi chú này.`,
        );
      }
    }
    delete target.memorySuggestion;
    await this.#app.chats.save();
    await this.#app.page.refresh();
  }

  async meetingClose(msg: Record<string, unknown>): Promise<void> {
    const target = this.#app.chats.current.messages[Number(msg.msgIndex)];
    if (!target?.meeting || (target.meeting.state !== "waiting" && target.meeting.state !== "chair-failed")) {
      return;
    }
    const closedRecord: MeetingRecord = { ...target.meeting, state: "closed" };
    this.#app.chats.current.messages[Number(msg.msgIndex)] = {
      ...target,
      meeting: closedRecord,
      text: summarizeMeetingText(closedRecord),
    };
    await this.#app.chats.save();
    await this.#app.page.refresh();
  }

  async continueMeeting(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    const chat = this.#app.chats.current;
    const idx = Number(msg.msgIndex);
    const target = chat.messages[idx];
    const record = target?.meeting;
    if (!record) return;
    if (type === "meetingRetryChair" ? record.state !== "chair-failed" : record.state !== "waiting") {
      return;
    }
    if (chat.isBusy || this.#app.chats.compactingChats.has(chat.id)) {
      void vscode.window.showWarningMessage(
        tr("Vibecode đang làm việc. Hãy dừng lượt đang chạy trước."),
      );
      return;
    }
    if (this.#app.chats.all.filter((c) => c.isBusy).length >= MAX_RUNNING_CHATS) {
      void vscode.window.showWarningMessage(
        tr`Đang có ${MAX_RUNNING_CHATS} cuộc trò chuyện cùng chạy. Hãy đợi hoặc dừng bớt một cuộc.`,
      );
      return;
    }
    const recordSpecMeta = {
      ...(record.specSlug ? { specSlug: record.specSlug } : {}),
      ...(record.specKind ? { specKind: record.specKind } : {}),
    };
    if (type === "meetingWriteSpec") {
      const decisions = sanitizeMeetingDecisions(msg.meetingDecisions, record.summary);
      await this.#app.chats.run(
        chat,
        { text: tr("Chốt thành đặc tả."), spec: true, specMode: "meeting", ...recordSpecMeta },
        (turn) =>
          this.#app.meetings.runWriteMeetingSpec(
            this.#app.powers.enrichTurnWithPowers(turn, record.request),
            target,
            record,
            decisions,
          ),
      );
      return;
    }
    if (type === "meetingMoreRound") {
      const decisions = sanitizeMeetingDecisions(msg.meetingDecisions, record.summary);
      if (decisions.note) this.#app.chats.draft = "";
      const shownText = decisions.note
        ? `${tr("Họp thêm một vòng.")}\n\n${decisions.note}`
        : tr("Họp thêm một vòng.");
      await this.#app.chats.run(
        chat,
        { text: shownText, spec: true, specMode: "meeting", ...recordSpecMeta },
        (turn) =>
          this.#app.meetings.runMeetingRound(
            this.#app.powers.enrichTurnWithPowers(turn, [record.request, decisions.note].filter(Boolean).join("\n")),
            {
              round: record.round + 1,
              requestText: record.request,
              previous: { record, decisions },
              previousMessage: target,
            },
          ),
      );
      return;
    }
    await this.#app.chats.run(
      chat,
      { text: tr("Thử lại tổng hợp."), spec: true, specMode: "meeting", ...recordSpecMeta },
      (turn) =>
        this.#app.meetings.runMeetingRound(this.#app.powers.enrichTurnWithPowers(turn, record.request), {
          round: record.round,
          requestText: record.request,
          existingOpinions: record.opinions,
          previousMessage: target,
        }),
    );
  }

  async saveAgents(msg: Record<string, unknown>): Promise<void> {
    const role = (value: unknown) => (isAgentId(value) ? value : "");
    const model = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 80) : "");
    await this.#app.team.enqueueTeamWrite(async () => {
      const cfg = vscode.workspace.getConfiguration("vibecode");
      if (msg.engine !== undefined && isAgentId(msg.engine)) {
        await saveEngine(msg.engine, model(msg.engineModel));
      }
      if (
        msg.plannerModel !== undefined ||
        msg.coderModel !== undefined ||
        msg.secondaryCoderModel !== undefined ||
        msg.reviewerModel !== undefined
      ) {
        const roleModels = Object.fromEntries(
          Object.entries({
            ...readAgentSettings().roleModels,
            ...(msg.plannerModel === undefined ? {} : { planner: model(msg.plannerModel) }),
            ...(msg.coderModel === undefined ? {} : { coder: model(msg.coderModel) }),
            ...(msg.secondaryCoderModel === undefined
              ? {}
              : { secondaryCoder: model(msg.secondaryCoderModel) }),
            ...(msg.reviewerModel === undefined ? {} : { reviewer: model(msg.reviewerModel) }),
          }).filter(([, value]) => value),
        );
        await cfg.update("agents.roleModels", roleModels, vscode.ConfigurationTarget.Global);
      }
      const updates: [string, unknown][] = [];
      if (msg.planner !== undefined) updates.push(["agents.planner", role(msg.planner)]);
      if (msg.coder !== undefined) updates.push(["agents.coder", role(msg.coder)]);
      if (msg.secondaryCoder !== undefined) {
        updates.push(["agents.secondaryCoder", role(msg.secondaryCoder)]);
      }
      if (msg.reviewer !== undefined) updates.push(["agents.reviewer", role(msg.reviewer)]);
      if (msg.parallel !== undefined) {
        updates.push(["agents.parallelCoders", msg.parallel !== false]);
      }
      if (msg.crossAudit !== undefined) {
        updates.push(["agents.crossAudit", msg.crossAudit !== false]);
      }
      if (msg.decisionGate !== undefined) {
        updates.push(["agents.decisionGate", msg.decisionGate !== false]);
      }
      if (msg.uiCheck !== undefined) updates.push(["agents.uiCheck", msg.uiCheck === true]);
      if (msg.template !== undefined) {
        updates.push([
          "agents.template",
          isTeamTemplateId(msg.template) ? msg.template : "standard",
        ]);
      }
      if (msg.fallback !== undefined) {
        updates.push([
          "agents.fallback",
          Array.isArray(msg.fallback) ? [...new Set(msg.fallback.filter(isAgentId))] : [],
        ]);
      }
      for (const [key, value] of updates) {
        await cfg.update(key, value, vscode.ConfigurationTarget.Global);
      }
    });
    void vscode.window.showInformationMessage(tr("Đã lưu lựa chọn AI."));
  }

  async addPresetRole(msg: Record<string, unknown>): Promise<void> {
    const preset = PRESET_CUSTOM_ROLES.find((p) => p.id === msg.preset);
    if (!preset) return;
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const current = sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles"));
    const existingIdx = current.findIndex((r) => r.id === preset.id);
    const next: CustomRoleConfig[] =
      existingIdx >= 0
        ? current.map((r, i) => (i === existingIdx ? { ...r, enabled: true } : r))
        : [...current, { ...preset }];
    await cfg.update("agents.customRoles", sanitizeCustomRoles(next), vscode.ConfigurationTarget.Global);
    await this.#app.page.refresh();
  }

  async saveCustomRole(msg: Record<string, unknown>): Promise<void> {
    const rawRole = typeof msg.role === "object" && msg.role !== null ? (msg.role as Record<string, unknown>) : null;
    if (!rawRole) return;
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const current = sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles"));
    const existingId = typeof rawRole.id === "string" ? rawRole.id.trim() : "";
    const existingIdx = existingId ? current.findIndex((r) => r.id === existingId) : -1;
    const parsed = sanitizeCustomRoles([
      {
        ...rawRole,
        id:
          existingIdx >= 0
            ? current[existingIdx].id
            : createCustomRoleId(String(rawRole.name ?? ""), new Set(current.map((r) => r.id))),
        enabled: existingIdx >= 0 ? current[existingIdx].enabled : rawRole.enabled !== false,
      },
    ]);
    if (parsed.length === 0) return;
    const updated =
      existingIdx >= 0
        ? current.map((r, i) => (i === existingIdx ? parsed[0] : r))
        : [...current, parsed[0]];
    await cfg.update("agents.customRoles", sanitizeCustomRoles(updated), vscode.ConfigurationTarget.Global);
    await this.#app.page.refresh();
  }

  async moveCustomRole(msg: Record<string, unknown>): Promise<void> {
    const roleId = typeof msg.roleId === "string" ? msg.roleId : "";
    const dir = msg.dir === "up" ? -1 : msg.dir === "down" ? 1 : 0;
    if (!roleId || dir === 0) return;
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const current = [...sanitizeCustomRoles(cfg.get<unknown>("agents.customRoles"))];
    const idx = current.findIndex((r) => r.id === roleId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= current.length) return;
    [current[idx], current[targetIdx]] = [current[targetIdx], current[idx]];
    await cfg.update("agents.customRoles", current, vscode.ConfigurationTarget.Global);
    await this.#app.page.refresh();
  }

  async strixLocalSast(msg: Record<string, unknown>): Promise<void> {
    const scan = await readFilesForStrix();
    const { files } = scan;
    const report = runLocalStrixSastScan(files);
    const top = report.findings
      .slice(0, 15)
      .map((f) => `- [${f.severity.toUpperCase()} ${f.cwe}] ${f.file}:${f.line} - ${f.message}`)
      .join("\n");
    const summary = [
      report.findings.length === 0
        ? tr`Quét bảo mật nhanh: ${report.score}/100. Không thấy lỗi nào trong ${files.length} tệp.`
        : tr`Quét bảo mật nhanh: ${report.score}/100, quét ${files.length} tệp, có ${report.findings.length} điểm cần xem:\n${top}`,
      strixLimitNote(scan),
    ].filter(Boolean).join("\n\n");
    this.#app.page.activeTab = "vibe";
    this.#app.chats.current.push({ role: "system", text: summary });
    await this.#app.chats.save();
    await this.#app.page.refresh();
  }

  async changeQueue(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    const chat = this.#app.chats.current;
    const queued = chat.queue.find((q) => q.id === msg.value);
    if (!queued) return;
    if (type === "removeQueued") {
      chat.queue = chat.queue.filter((q) => q !== queued);
      await this.#app.page.refresh();
      return;
    }
    if (chat.isBusy || this.#app.chats.compactingChats.has(chat.id)) return;
    if (this.#app.chats.all.filter((c) => c.isBusy).length >= MAX_RUNNING_CHATS) {
      void vscode.window.showWarningMessage(
        tr`Đang có ${MAX_RUNNING_CHATS} cuộc trò chuyện cùng chạy. Hãy đợi hoặc dừng bớt một cuộc.`,
      );
      return;
    }
    chat.queue = chat.queue.filter((q) => q !== queued);
    await this.#app.chats.run(
      chat,
      { ...queued, meetingDecisions: msg.meetingDecisions },
      (turn) => this.#app.turns.answer(turn),
    );
  }

  async openFolder(msg: Record<string, unknown>): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: tr("Mở thư mục"),
    });
    if (picked?.[0]) {
      await vscode.commands.executeCommand("vscode.openFolder", picked[0], false);
    }
  }

  async diffFile(msg: Record<string, unknown>): Promise<void> {
    const mIdx = Number(msg.msgIndex);
    const fIdx = Number(msg.fileIndex);
    const target = this.#app.chats.current.messages[mIdx];
    const change = target?.changes?.[fIdx];
    const file = change
      ? { path: change.path, content: change.content ?? "" }
      : target?.files?.[fIdx];
    if (file) {
      const base = change
        ? { baseHash: change.baseHash, baseContent: change.baseContent }
        : target?.fileBases?.[file.path];
      await previewFileDiffInVscode(this.#app.proposedProvider, file.path, file.content, base);
    }
  }

  async applyFile(msg: Record<string, unknown>): Promise<void> {
    const mIdx = Number(msg.msgIndex);
    const fIdx = Number(msg.fileIndex);
    const target = this.#app.chats.current.messages[mIdx];
    const change = target?.changes?.[fIdx];
    if (change) {
      await this.#app.chats.changes.applyChanges(this.#app.chats.current, target, [change]);
      return;
    }
    const file = target?.files?.[fIdx];
    if (file) await this.#app.chats.changes.applyFiles(this.#app.chats.current, target, [file]);
  }

  async deployInitConfig(msg: Record<string, unknown>): Promise<void> {
    const provider = isDeployProviderId(msg.provider)
      ? msg.provider
      : getConfiguredDeployProvider();
    const spec = DEPLOY_PROVIDERS[provider];
    const result = await initDeployConfigForProvider(provider, typeof msg.name === "string" ? msg.name : "");
    if (!result) return;
    const install = result.missing.length ? tr` Hãy cài thêm: npm install -D ${result.missing.join(" ")}` : "";
    const plugin = result.viteConfig
      ? tr` Trong ${result.viteConfig}, hãy thêm cloudflare() của "@cloudflare/vite-plugin" vào plugins, hoặc nhờ AI thêm giúp.`
      : "";
    void vscode.window.showInformationMessage(
      tr`Cấu hình ${spec.label}: ${describeCreatedFiles(result)}${install}${plugin}`,
    );
  }

  async specTemplates(msg: Record<string, unknown>): Promise<void> {
    const root = agentRoot();
    const files = templateFiles();
    const releaseSuppression = this.#app.hooks.beginSaveSuppression();
    let result: Awaited<ReturnType<typeof createProjectFiles>>;
    try {
      result = await createProjectFiles(files, "keep");
    } finally {
      releaseSuppression();
    }
    if (!result) return;
    for (const file of [...files].reverse()) {
      await vscode.window.showTextDocument(vscode.Uri.joinPath(vscode.Uri.file(root), ...file.path.split("/")), { preview: false });
    }
    void vscode.window.showInformationMessage(tr("Hãy sửa ba tệp mẫu này. Đặc tả mới và AI sẽ viết theo mẫu của bạn."));
  }

  async saveSettings(msg: Record<string, unknown>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    if (msg.provider) {
      await cfg.update("provider", String(msg.provider), vscode.ConfigurationTarget.Global);
    }
    if (msg.model) {
      await cfg.update("model", String(msg.model), vscode.ConfigurationTarget.Global);
    }
    if (msg.customBaseUrl) {
      await cfg.update(
        "customBaseUrl",
        String(msg.customBaseUrl),
        vscode.ConfigurationTarget.Global,
      );
    }
    void vscode.window.showInformationMessage(tr("Đã lưu cài đặt AI."));
    await this.#app.page.refresh();
    void this.#app.page.refreshApiModels();
  }
}
