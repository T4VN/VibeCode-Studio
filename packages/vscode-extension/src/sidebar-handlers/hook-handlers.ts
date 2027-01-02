import fs from "node:fs";
import path from "node:path";
import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { createProjectFiles, sanitizeRelativeWorkspacePath } from "../diff-apply.ts";
import {
  APPROVED_HOOK_COMMANDS_KEY,
  type ApprovedHookCommandsRecord,
  HOOKS_FILE_PATH,
  HookManager,
} from "../hooks.ts";
import { currentUiLanguage } from "../i18n.ts";
import { readPostApplyConfig } from "../post-apply-check.ts";
import { buildFixPrompt, describeTerminalFailure } from "../terminal-failure.ts";
import { buildWorkflowTurnPrompt } from "../workflows.ts";
import type { AppParts } from "./app-parts.ts";
import { agentRoot } from "./workspace-context.ts";

/** Commands and questions that start on their own when a file is saved or before a commit. */
export class HookHandlers {
  readonly #app: AppParts;
  readonly manager: HookManager;

  constructor(app: AppParts) {
    this.#app = app;
    this.manager = new HookManager({
      isHooksEnabled: () => vscode.workspace.getConfiguration("vibecode").get<boolean>("hooks.enabled", false),
      isWorkspaceTrusted: () => vscode.workspace.isTrusted !== false,
      isUnattendedActive: () => this.#app.turns.unattendedRuns > 0,
      getPostApplyApproved: () => {
        const saved = readPostApplyConfig(this.#app.workspaceState);
        return saved ? { commands: saved.commands, approvedScripts: saved.approvedScripts } : null;
      },
      getHookApproved: () => this.readApprovedHooks(),
      saveHookApproved: async (record) => {
        await this.#app.workspaceState?.update(APPROVED_HOOK_COMMANDS_KEY, record);
      },
      disableHooksSetting: async () => {
        await vscode.workspace
          .getConfiguration("vibecode")
          .update("hooks.enabled", false, vscode.ConfigurationTarget.Global);
      },
      requestCommandApproval: async (prompt) => {
        const allowBtn = tr("Cho phép và chạy");
        const skipBtn = tr("Bỏ qua");
        const disableBtn = tr("Tắt Hooks");
        const detail = [
          prompt.scriptsDrifted
            ? tr("Các lệnh trong package.json vừa thay đổi nên cần bạn xác nhận lại:")
            : tr("Hook này muốn chạy các lệnh sau trong thư mục dự án:"),
          "",
          ...prompt.commands.map((c) => `• ${c}`),
        ].join("\n");
        const picked = await vscode.window.showWarningMessage(
          tr`Duyệt lệnh Hook "${prompt.hookName}"?`,
          { modal: true, detail },
          allowBtn,
          skipBtn,
          disableBtn,
        );
        if (picked === allowBtn) return "allow";
        if (picked === disableBtn) return "disable";
        return "cancel";
      },
      onNoticeChanged: () => {
        void this.#app.page.refresh();
      },
      runSafePrompt: async (req) => {
        let promptText = req.prompt ?? "";
        if (req.workflowSlug) {
          const wf = this.#app.workflows.loadWorkflows().find((w) => w.slug === req.workflowSlug);
          if (wf) {
            promptText = buildWorkflowTurnPrompt(wf, req.filePath ? `@${req.filePath}` : "");
          }
        }
        if (!promptText.trim()) return;
        const withFile =
          req.filePath && !promptText.includes(req.filePath)
            ? `${promptText}\n\n@${req.filePath}`
            : promptText;
        const shown = req.filePath
          ? tr`[Hook ${req.hookName}] Xem ${req.filePath}`
          : tr`[Hook ${req.hookName}] ${req.workflowSlug ? `/${req.workflowSlug}` : promptText.slice(0, 80)}`;
        await this.#app.turns.runPrompt(withFile, "vibe", shown, {
          permission: "ask",
          forceCommandLoopOff: true,
        });
      },
    });
  }

  dispose(): void {
    for (const ctrl of this.#app.chats.roundtableAborts.values()) ctrl.abort();
    this.#app.chats.roundtableAborts.clear();
    for (const ctrl of this.#app.chats.compactingChats.values()) ctrl.abort();
    this.#app.chats.compactingChats.clear();
    this.manager.dispose();
  }

  beginSaveSuppression(): () => void {
    return this.manager.beginSaveSuppression();
  }

  readApprovedHooks(): ApprovedHookCommandsRecord | null {
    const raw = this.#app.workspaceState?.get<unknown>(APPROVED_HOOK_COMMANDS_KEY);
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as { commands?: unknown; approvedScripts?: unknown };
    if (!Array.isArray(rec.commands) || typeof rec.approvedScripts !== "string") return null;
    const commands = rec.commands.filter((c): c is string => typeof c === "string" && c.trim().length > 0);
    return { commands, approvedScripts: rec.approvedScripts };
  }

  handleSaved(doc: vscode.TextDocument): void {
    if (doc.uri.scheme !== "file") return;
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder || !root || folder.uri.fsPath !== root) return;
    const rel = sanitizeRelativeWorkspacePath(vscode.workspace.asRelativePath(doc.uri, false));
    if (!rel) return;
    this.manager.handleFileSaved(root, rel);
  }

  async manageHooks(): Promise<void> {
    const root = agentRoot();
    const fullPath = path.join(root, ...HOOKS_FILE_PATH.split("/"));
    if (!fs.existsSync(fullPath)) {
      const starter = `${JSON.stringify(
        {
          hooks: [
            {
              id: "typecheck-on-save",
              name: currentUiLanguage() === "en" ? "Check types on save" : "Kiểm tra kiểu khi lưu tệp",
              enabled: true,
              event: "onSave",
              glob: "src/**/*.{ts,tsx}",
              debounceMs: 1500,
              cooldownMs: 5000,
              action: {
                kind: "check",
                commands: ["npm run typecheck"],
              },
            },
          ],
        },
        null,
        2,
      )}\n`;
      const releaseSuppression = this.beginSaveSuppression();
      try {
        await createProjectFiles([{ path: HOOKS_FILE_PATH, content: starter }], "keep");
      } finally {
        releaseSuppression();
      }
    }
    if (fs.existsSync(fullPath)) {
      await vscode.window.showTextDocument(vscode.Uri.file(fullPath));
    }
    const cfg = vscode.workspace.getConfiguration("vibecode");
    if (!cfg.get<boolean>("hooks.enabled", false)) {
      const turnOn = tr("Bật Hooks cho Vibecode");
      const picked = await vscode.window.showInformationMessage(
        tr("Đã mở .vibecode/hooks.json. Hiện Event Hooks đang tắt — bạn có muốn bật ngay không?"),
        turnOn,
      );
      if (picked === turnOn) {
        await cfg.update("hooks.enabled", true, vscode.ConfigurationTarget.Global);
        await this.#app.page.refresh();
      }
    }
  }

  async runBeforeCommitHooks(silentWhenEmpty = false): Promise<boolean> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root || vscode.workspace.isTrusted === false) return true;
    if (!vscode.workspace.getConfiguration("vibecode").get<boolean>("hooks.enabled", false)) {
      if (!silentWhenEmpty) {
        await this.manageHooks();
      }
      return true;
    }
    const outcome = await this.manager.handleBeforeCommit(root);
    if (!outcome.ran) {
      if (!silentWhenEmpty) {
        void vscode.window.showInformationMessage(
          tr("Chưa có lệnh onBeforeCommit nào đang bật trong .vibecode/hooks.json."),
        );
      }
      return true;
    }
    if (outcome.passed) {
      if (!silentWhenEmpty) {
        void vscode.window.showInformationMessage(tr("Kiểm tra trước khi commit đã đạt."));
      }
      return true;
    }
    const fixBtn = tr("Nhờ AI sửa lỗi");
    const continueBtn = tr("Vẫn tiếp tục");
    const picked = await vscode.window.showWarningMessage(
      tr("Kiểm tra trước khi commit chưa đạt."),
      { modal: true, detail: outcome.failure ? describeTerminalFailure(outcome.failure) : undefined },
      ...(silentWhenEmpty ? [fixBtn, continueBtn] : [fixBtn]),
    );
    if (picked === fixBtn && outcome.failure) {
      this.manager.dismissNotice();
      await this.#app.turns.runPrompt(buildFixPrompt(outcome.failure), "vibe", describeTerminalFailure(outcome.failure), {
        permission: "ask",
        forceCommandLoopOff: true,
      });
      return false;
    }
    return picked === continueBtn;
  }
}
