import path from "node:path";
import { type VirtualFile, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { readAgentSettings } from "./agents/agent-controller.ts";
import { type UndoEntry, applyChanges, undoChanges } from "./agents/change-apply.ts";
import { findSite } from "./agents/site-server.ts";
import { mergeUndo } from "./agents/undo-store.ts";
import { type FileChange, hashFile } from "./agents/workspace-copy.ts";
import type { ChatService, ChatServiceDeps } from "./chat-service.ts";
import { ChatSession } from "./chat-session.ts";
import { discoverEvalSuites } from "./evals/eval-runner.ts";
import {
  type PostApplyConfig,
  pickPostApplyChecks,
  readPostApplyConfig,
  runPostApplyCheck,
  savePostApplyConfig,
  shouldSkipRedundantTeamChecks,
  suggestPostApplyChecks,
} from "./post-apply-check.ts";
import { agentRoot, isPostApplyCheckEnabled, readRootScripts } from "./sidebar-handlers/workspace-context.ts";
import type { SidebarChatMessage } from "./sidebar-ui/types.ts";

interface ActivePostApplyRun {
  readonly abort: AbortController;
  readonly chat: ChatSession;
  readonly message: SidebarChatMessage;
  stopReason?: string;
  done?: Promise<void>;
}

/** Puts proposed files into the project, takes them back, and runs the checks after it. */
export class ChatChanges {
  readonly #chats: ChatService;
  readonly #deps: ChatServiceDeps;
  readonly #postApplyRuns = new Map<string, ActivePostApplyRun>();
  readonly #postApplyRootOps = new Map<string, Promise<void>>();
  readonly #latestPostApplyRun = new WeakMap<SidebarChatMessage, ActivePostApplyRun>();

  constructor(chats: ChatService, deps: ChatServiceDeps) {
    this.#chats = chats;
    this.#deps = deps;
  }

  stopAllChecks(): void {
    for (const [root, run] of this.#postApplyRuns) {
      run.stopReason = tr("Đã dừng kiểm tra.");
      run.abort.abort();
      this.#postApplyRuns.delete(root);
    }
  }

  #runPostApplyOp(root: string, fn: () => Promise<void>): Promise<void> {
    const prev = this.#postApplyRootOps.get(root) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    const tracked = next.finally(() => {
      if (this.#postApplyRootOps.get(root) === tracked) {
        this.#postApplyRootOps.delete(root);
      }
    });
    this.#postApplyRootOps.set(root, tracked);
    return next;
  }

  async #stopPostApplyNow(root: string, reason?: string): Promise<void> {
    const existing = this.#postApplyRuns.get(root);
    if (!existing) return;
    if (reason) existing.stopReason = reason;
    existing.abort.abort();
    await (existing.done ?? Promise.resolve()).catch(() => {});
    if (this.#postApplyRuns.get(root) === existing) {
      this.#postApplyRuns.delete(root);
    }
  }

  async stopChecksForRoot(root: string, reason?: string): Promise<void> {
    await this.#runPostApplyOp(root, () => this.#stopPostApplyNow(root, reason));
  }

  stopChecksForChat(chat: ChatSession, targetMsg?: SidebarChatMessage): void {
    for (const [root, run] of this.#postApplyRuns) {
      if (run.chat === chat && (!targetMsg || run.message === targetMsg)) {
        run.stopReason = tr("Đã dừng kiểm tra.");
        run.abort.abort();
        this.#postApplyRuns.delete(root);
      }
    }
  }

  /** What a message can undo, and the files whose old version is gone. After a restart it comes from the disk. */
  #undoOf(chat: ChatSession, message: SidebarChatMessage): { readonly entries: readonly UndoEntry[]; readonly lost: readonly string[] } {
    const saved = chat.savedUndo.get(message);
    const held = chat.undo.get(message);
    const { entries, lost } = held ? { entries: held, lost: saved?.skipped ?? [] } : saved ? this.#deps.undoStore.load(saved) : { entries: [], lost: [] };
    return { entries, lost: lost.filter((file) => !entries.some((entry) => entry.path === file)) };
  }

  #keepUndo(chat: ChatSession, message: SidebarChatMessage, entries: readonly UndoEntry[], lost: readonly string[]): void {
    chat.undo.set(message, entries);
    const saved = this.#deps.undoStore.save(entries, lost);
    if (saved) chat.savedUndo.set(message, saved);
    else chat.savedUndo.delete(message);
  }

  /** False when the files were left as they are. */
  async undo(chat: ChatSession, message: SidebarChatMessage): Promise<boolean> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root || !chat.canUndo(message)) return false;
    this.#chats.compactingChats.get(chat.id)?.abort();
    this.stopChecksForChat(chat, message);
    const { entries, lost } = this.#undoOf(chat, message);
    if (entries.length === 0) {
      // A button that can do nothing goes away, and no longer stops "go back and restore files".
      chat.forgetUndo(message, true);
      await this.#chats.save();
      await this.#chats.changed();
      void vscode.window.showWarningMessage(tr`Không còn bản lưu cũ của ${lost.join(", ")} để hoàn tác.`);
      return false;
    }
    if (lost.length > 0) {
      const answer = await vscode.window.showWarningMessage(
        tr("Có tệp không khôi phục được."),
        {
          modal: true,
          detail: tr`App không giữ bản cũ của các tệp sau, vì chúng chứa khóa bí mật, quá lớn hoặc bản lưu đã bị xóa:\n${lost.join("\n")}`,
        },
        tr("Khôi phục phần còn lại"),
      );
      if (answer !== tr("Khôi phục phần còn lại")) return false;
    }
    await this.stopChecksForRoot(root, tr("Đã dừng vì có thay đổi mới."));
    const releaseSuppression = this.#deps.suppressSaves();
    let left: Awaited<ReturnType<typeof undoChanges>>;
    try {
      left = await undoChanges(root, entries);
    } finally {
      releaseSuppression();
    }
    if (!left) return false;
    chat.markUndone(message, entries.filter((entry) => !left.includes(entry)).map((entry) => entry.path));
    if (left.length > 0) {
      this.#keepUndo(chat, message, left, lost);
      void vscode.window.showWarningMessage(
        tr`Chưa khôi phục vì các đường dẫn này giờ trỏ ra ngoài dự án: ${left.map((e) => e.path).join(", ")}. Bạn có thể thử lại sau.`,
      );
    } else {
      chat.forgetUndo(message);
      if (chat.appliedPaths(message).size === 0) delete message.postApply;
    }
    await this.#chats.save();
    if (left.length < entries.length) {
      void vscode.window.showInformationMessage(tr`Đã khôi phục ${entries.length - left.length} tệp.`);
    }
    await this.#chats.changed();
    return left.length === 0;
  }

  #allMessageChangesApplied(chat: ChatSession, msg: SidebarChatMessage): boolean {
    const applied = chat.appliedPaths(msg);
    const requiredPaths = msg.changes
      ? msg.changes.filter((c) => !c.binary).map((c) => c.path)
      : (msg.files ?? []).map((f) => f.path);
    return requiredPaths.length > 0 && requiredPaths.every((p) => applied.has(p));
  }

  #appliedFilesUnchanged(root: string, chat: ChatSession, msg: SidebarChatMessage): boolean {
    const requiredPaths = msg.changes
      ? msg.changes.filter((c) => !c.binary).map((c) => c.path)
      : (msg.files ?? []).map((f) => f.path);
    if (requiredPaths.length === 0) return false;
    const { entries, lost } = this.#undoOf(chat, msg);
    if (lost.length > 0) return false;
    const byPath = new Map(entries.map((e) => [e.path, e]));
    return requiredPaths.every((p) => {
      const entry = byPath.get(p);
      return Boolean(entry && entry.afterHash !== null && hashFile(path.join(root, p)) === entry.afterHash);
    });
  }

  /** Files that Chat proposes. Use the turn-start baseline when available so concurrent tabs merge safely. */
  async applyFiles(
    chat: ChatSession,
    msg: SidebarChatMessage,
    files: readonly VirtualFile[],
    byUser = true,
  ): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) throw new Error(tr("Hãy mở một thư mục trước."));
    // When an answer has the same file twice, the last one counts.
    const changes = [...new Map(files.map((f) => [f.path, f])).values()].map(({ path: file, content }): FileChange => {
      const recorded = msg.fileBases?.[file];
      const baseHash = recorded ? recorded.baseHash : hashFile(path.join(root, file));
      const baseContent = recorded?.baseContent;
      return {
        path: file,
        kind: baseHash === null ? "added" : "modified",
        content,
        baseHash,
        ...(typeof baseContent === "string" ? { baseContent } : {}),
        binary: false,
      };
    });
    await this.applyChanges(chat, msg, changes, byUser);
  }

  async applyChanges(
    chat: ChatSession,
    msg: SidebarChatMessage,
    selected: readonly FileChange[],
    byUser = true,
  ): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) throw new Error(tr("Hãy mở một thư mục trước."));
    this.#chats.compactingChats.get(chat.id)?.abort();
    if (selected.length > 0) {
      await this.stopChecksForRoot(root, tr("Đã dừng vì có thay đổi mới."));
    }
    const arbiterPaths = (msg as { arbiterMergedPaths?: readonly string[] }).arbiterMergedPaths;
    const releaseSuppression = this.#deps.suppressSaves();
    let result: Awaited<ReturnType<typeof applyChanges>>;
    try {
      result = await applyChanges(root, selected, {
        ...(arbiterPaths?.length ? { arbiterMergedPaths: arbiterPaths } : {}),
        autoAccept: !byUser,
      });
    } finally {
      releaseSuppression();
    }
    if (result.undo.length > 0) {
      const { entries, lost } = this.#undoOf(chat, msg);
      this.#keepUndo(chat, msg, mergeUndo(entries, result.undo), lost);
    }
    if (result.conflicts.length > 0) {
      void vscode.window.showWarningMessage(
        tr`Chưa áp dụng vì bạn vừa sửa hoặc tệp đã có sẵn: ${result.conflicts.join(", ")}. Hãy bấm Xem khác biệt để tự gộp.`,
      );
    }
    if (result.unsaved.length > 0) {
      void vscode.window.showWarningMessage(
        tr`Đã sửa nhưng chưa lưu: ${result.unsaved.join(", ")}. Bạn hãy tự lưu các tệp này.`,
      );
    }
    if (result.applied.length > 0) {
      const mergedCount = result.merged?.length ?? 0;
      if (result.merged?.length) {
        msg.mergedPaths = [...new Set([...(msg.mergedPaths ?? []), ...result.merged])];
      }
      void vscode.window.showInformationMessage(
        mergedCount > 0
          ? tr`Đã áp dụng ${result.applied.length} tệp (tự gộp an toàn ${mergedCount} tệp có thay đổi từ tab khác).`
          : tr`Đã áp dụng ${result.applied.length} tệp.`,
      );
    }

    let postApplyToStart: PostApplyConfig | null = null;
    let standingConfig: PostApplyConfig | undefined;
    if (
      result.applied.length > 0 &&
      isPostApplyCheckEnabled() &&
      vscode.workspace.isTrusted !== false
    ) {
      const fdeOn = vscode.workspace.getConfiguration("vibecode").get<boolean>("fde.enabled", false);
      const rawSavedConfig = readPostApplyConfig(this.#deps.workspaceState);
      standingConfig = rawSavedConfig ?? undefined;
      const savedConfig: PostApplyConfig | null = !rawSavedConfig
        ? null
        : fdeOn
          ? rawSavedConfig
          : rawSavedConfig.commands.length === 0 && rawSavedConfig.site === null
            ? null
            : {
                commands: rawSavedConfig.commands,
                site: rawSavedConfig.site,
                approvedScripts: rawSavedConfig.approvedScripts,
              };
      const allClean =
        this.#allMessageChangesApplied(chat, msg) &&
        result.conflicts.length === 0 &&
        result.unsaved.length === 0;
      const appliedPathsNow = chat.appliedPaths(msg);
      const hasMergedApplied =
        Boolean(result.merged?.length) ||
        Boolean(msg.mergedPaths?.some((p) => appliedPathsNow.has(p)));
      if (!savedConfig) {
        if (!msg.changes && !msg.verifiedByTeam && !rawSavedConfig) {
          const hasSomethingToOffer =
            suggestPostApplyChecks(root).length > 0 ||
            (fdeOn && discoverEvalSuites(root).length > 0) ||
            (readAgentSettings().uiCheck && findSite(root) !== null);
          if (hasSomethingToOffer) {
            msg.postApply = { state: "unconfigured", checks: [] };
          }
        }
      } else if (msg.verifiedByTeam && !hasMergedApplied) {
        if (allClean && this.#appliedFilesUnchanged(root, chat, msg)) {
          const filtered = shouldSkipRedundantTeamChecks(savedConfig, msg.verifiedByTeam, true, {
            currentScripts: readRootScripts(root),
            currentSite: findSite(root),
          });
          if (filtered.skipAll) {
            delete msg.postApply;
          } else if (byUser) {
            postApplyToStart = {
              ...savedConfig,
              commands: filtered.commands,
              site: filtered.site,
            };
          } else {
            msg.postApply = { state: "ready", checks: [] };
          }
        } else {
          msg.postApply = { state: "ready", checks: [] };
        }
      } else if (byUser && allClean) {
        postApplyToStart = savedConfig;
      } else {
        msg.postApply = { state: "ready", checks: [] };
      }
    }

    await this.#chats.save();
    await this.#chats.changed();
    if (postApplyToStart) {
      void this.startChecks(root, chat, msg, postApplyToStart, standingConfig);
    }
  }

  async startChecks(
    root: string,
    chat: ChatSession,
    msg: SidebarChatMessage,
    config: PostApplyConfig,
    standingConfig?: PostApplyConfig,
  ): Promise<void> {
    const fdeOn = vscode.workspace.getConfiguration("vibecode").get<boolean>("fde.enabled", false);
    const effectiveConfig: PostApplyConfig = fdeOn
      ? config
      : { commands: config.commands, site: config.site, approvedScripts: config.approvedScripts };
    if (
      effectiveConfig.commands.length === 0 &&
      effectiveConfig.site === null &&
      (!effectiveConfig.evalSuites || effectiveConfig.evalSuites.length === 0)
    ) {
      delete msg.postApply;
      await this.#chats.save();
      await this.#chats.changed();
      return;
    }
    let runEntry!: ActivePostApplyRun;
    let abort!: AbortController;
    await this.#runPostApplyOp(root, async () => {
      await this.#stopPostApplyNow(root, tr("Đã dừng vì có thay đổi mới."));
      abort = new AbortController();
      runEntry = { abort, chat, message: msg };
      this.#postApplyRuns.set(root, runEntry);
      this.#latestPostApplyRun.set(msg, runEntry);
      msg.postApply = {
        state: "running",
        activeStep:
          effectiveConfig.commands[0] ??
          (effectiveConfig.site
            ? "UI Check"
            : effectiveConfig.evalSuites?.[0]
              ? `AI Eval: ${effectiveConfig.evalSuites[0]}`
              : "UI Check"),
        checks: [],
      };
      await this.#chats.changed();

      const execute = async (): Promise<void> => {
        try {
          this.#deps.suppressSavesFor(2_000);
          const existingOrigin = await this.#deps.previewOrigin(root);
          const report = await runPostApplyCheck({
            root,
            config: effectiveConfig,
            signal: abort.signal,
            appliedFiles: [...chat.appliedPaths(msg)],
            existingOrigin,
            runEvalSuite: fdeOn
              ? async (suiteRel, evalSignal) => {
                  const rep = await this.#deps.runEvalSuite(root, suiteRel, evalSignal);
                  return {
                    passed: rep.passed,
                    total: rep.total,
                    regressions: rep.regressions.length,
                    p95LatencyMs: rep.p95LatencyMs,
                    costUsd: rep.totalCostUsd,
                  };
                }
              : undefined,
            isEvalSuiteEnabled: (suiteRel) => {
              if (!vscode.workspace.getConfiguration("vibecode").get<boolean>("fde.enabled", false)) {
                return false;
              }
              const liveCfg = readPostApplyConfig(this.#deps.workspaceState);
              return Boolean(liveCfg?.evalSuites?.includes(suiteRel));
            },
            onUpdate: (partial) => {
              if (this.#postApplyRuns.get(root) !== runEntry || this.#latestPostApplyRun.get(msg) !== runEntry) return;
              msg.postApply = partial;
              void this.#chats.changed();
            },
            onApproveConfig: async (updated) => {
              const latest = readPostApplyConfig(this.#deps.workspaceState);
              if (standingConfig !== undefined && latest === null) return;
              const base = latest ?? standingConfig ?? config;
              await savePostApplyConfig(this.#deps.workspaceState, {
                ...base,
                approvedScripts: updated.approvedScripts,
                ...(typeof updated.approvedManifests === "string"
                  ? { approvedManifests: updated.approvedManifests }
                  : {}),
                ...(config.site !== null || updated.site !== null ? { site: updated.site } : {}),
              });
            },
          });
          if (this.#latestPostApplyRun.get(msg) !== runEntry || !chat.messages.includes(msg)) return;
          if (abort.signal.aborted && runEntry.stopReason) {
            msg.postApply = { ...report, state: "done", reason: runEntry.stopReason };
          } else if (msg.postApply !== undefined) {
            msg.postApply = report;
          }
          await this.#chats.save();
          await this.#chats.changed();
        } finally {
          if (this.#postApplyRuns.get(root) === runEntry) {
            this.#postApplyRuns.delete(root);
          }
        }
      };
      runEntry.done = execute();
    });
    await runEntry.done;
  }

  async configureChecks(msgIndex?: number): Promise<void> {
    const root = agentRoot();
    const current = readPostApplyConfig(this.#deps.workspaceState);
    const picked = await pickPostApplyChecks(root, current);
    if (picked === null) return;
    const isEmpty =
      picked.commands.length === 0 &&
      picked.site === null &&
      (!picked.evalSuites || picked.evalSuites.length === 0);
    await savePostApplyConfig(this.#deps.workspaceState, isEmpty ? null : picked);
    if (isEmpty) {
      await this.stopChecksForRoot(root, tr("Đã dừng kiểm tra."));
    }

    if (msgIndex !== undefined) {
      const chat = this.#chats.current;
      const target = chat.messages[msgIndex];
      if (!target) {
        await this.#chats.changed();
        return;
      }
      if (isEmpty) {
        if (
          suggestPostApplyChecks(root).length === 0 &&
          findSite(root) === null &&
          discoverEvalSuites(root).length === 0
        ) {
          void vscode.window.showInformationMessage(
            tr("Dự án này chưa có lệnh kiểm tra tự động hoặc trang web để mở."),
          );
        }
        delete target.postApply;
        await this.#chats.save();
        await this.#chats.changed();
        return;
      }
      if (this.#allMessageChangesApplied(chat, target)) {
        void this.startChecks(root, chat, target, picked);
        return;
      }
      target.postApply = { state: "ready", checks: [] };
      await this.#chats.save();
      await this.#chats.changed();
      return;
    }

    if (
      isEmpty &&
      suggestPostApplyChecks(root).length === 0 &&
      findSite(root) === null &&
      discoverEvalSuites(root).length === 0
    ) {
      void vscode.window.showInformationMessage(
        tr("Dự án này chưa có lệnh kiểm tra tự động hoặc trang web để mở."),
      );
    } else {
      void vscode.window.showInformationMessage(tr("Đã lưu lệnh kiểm tra sau khi áp dụng."));
    }
    await this.#chats.changed();
  }
}
