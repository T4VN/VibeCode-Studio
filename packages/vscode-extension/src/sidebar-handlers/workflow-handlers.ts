import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { applyChanges } from "../agents/change-apply.ts";
import {
  MEMORY_PATH,
  addToMemory,
  createMemory,
  memoryNoteHash,
  noteHoldsSecret,
} from "../agents/project-memory.ts";
import { ChatSession } from "../chat-session.ts";
import {
  type LoadedWorkflow,
  type WorkflowScope,
  listWorkflows,
  normalizeWorkflowSlug,
  resolveSafeWorkflowFile,
  slugifyWorkflowName,
} from "../workflows.ts";
import type { AppParts } from "./app-parts.ts";
import { DISMISSED_MEMORY_KEY, MAX_DISMISSED_MEMORY, agentRoot } from "./workspace-context.ts";

/** The workflows and the notes of the project. */
export class WorkflowHandlers {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  loadWorkflows(): LoadedWorkflow[] {
    const projectRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
    return listWorkflows({
      projectRoot,
      projectTrusted: vscode.workspace.isTrusted !== false,
      userDir: this.#app.userWorkflowsDir,
    });
  }

  async createWorkflow(): Promise<void> {
    const projectRoot =
      vscode.workspace.isTrusted !== false
        ? (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null)
        : null;
    const userDir = this.#app.userWorkflowsDir;
    let scope: WorkflowScope = projectRoot ? "project" : "user";
    if (projectRoot && userDir) {
      const pickedScope = await vscode.window.showQuickPick(
        [
          { label: tr("Dự án này (.vibecode/workflows)"), scope: "project" as const },
          { label: tr("Máy này (dùng cho mọi dự án)"), scope: "user" as const },
        ],
        { ignoreFocusOut: true, placeHolder: tr("Lưu quy trình này cho đâu?") },
      );
      if (!pickedScope) return;
      scope = pickedScope.scope;
    } else if (!projectRoot && !userDir) {
      throw new Error(tr("Hãy mở một thư mục trước."));
    }

    const title = (
      await vscode.window.showInputBox({
        ignoreFocusOut: true,
        prompt: tr("Tiêu đề ngắn cho quy trình (hiện trong danh sách /)"),
        placeHolder: tr("Ví dụ: Kiểm tra bảo mật và test trước khi đăng"),
      })
    )?.trim();
    if (!title) return;

    const suggested = slugifyWorkflowName(title) || "quy-trinh";
    const rawSlug = await vscode.window.showInputBox({
      ignoreFocusOut: true,
      value: suggested,
      prompt: tr("Tên lệnh (gõ sau dấu /, ví dụ: kiem-tra-pr)"),
      validateInput: (val) =>
        normalizeWorkflowSlug(val)
          ? undefined
          : tr("Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2 đến 40 ký tự), không trùng lệnh có sẵn."),
    });
    if (!rawSlug) return;
    const slug = normalizeWorkflowSlug(rawSlug);
    if (!slug) return;

    const targetFile = resolveSafeWorkflowFile(
      {
        projectRoot,
        projectTrusted: vscode.workspace.isTrusted !== false,
        userDir: userDir,
      },
      scope,
      slug,
    );
    const targetDir = path.dirname(targetFile);
    if (fs.existsSync(targetFile)) {
      const answer = await vscode.window.showWarningMessage(
        tr`Đã có quy trình "/${slug}". Ghi đè tệp hiện tại?`,
        { modal: true },
        tr("Ghi đè"),
      );
      if (answer !== tr("Ghi đè")) return;
    }
    const lastUserText = this.#app.chats.current.messages
      .findLast((m) => m.role === "user" && !m.text.trim().startsWith("/"))
      ?.text.trim();
    const safeStarter =
      lastUserText &&
      lastUserText.length >= 20 &&
      !noteHoldsSecret(lastUserText) &&
      scanFilesForLeakedSecrets([{ path: targetFile, content: lastUserText }]).length === 0
        ? lastUserText
        : undefined;
    const starterBody =
      safeStarter ??
      tr("Viết yêu cầu chi tiết cho AI tại đây. Dùng $ARGUMENTS ở chỗ muốn chèn phần gõ thêm sau lệnh.");
    await fs.promises.mkdir(targetDir, { recursive: true });
    await fs.promises.writeFile(targetFile, `# ${title}\n\n${starterBody}\n`, "utf8");
    await this.#app.page.refresh();
    await vscode.window.showTextDocument(vscode.Uri.file(targetFile));
    void vscode.window.showInformationMessage(
      tr`Đã tạo quy trình "/${slug}". Hãy viết nội dung rồi lưu tệp.`,
    );
  }

  async manageWorkflows(): Promise<void> {
    const workflows = this.loadWorkflows();
    if (workflows.length === 0) {
      const answer = await vscode.window.showInformationMessage(
        tr("Chưa có quy trình riêng nào. Tạo quy trình mới?"),
        tr("Tạo quy trình"),
      );
      if (answer === tr("Tạo quy trình")) await this.createWorkflow();
      return;
    }
    type PickItem = { label: string; description?: string; wf?: LoadedWorkflow };
    const items: PickItem[] = [
      { label: tr("+ Tạo quy trình riêng mới...") },
      ...workflows.map((wf) => ({
        label: `/${wf.slug}`,
        description: `${wf.title} · ${wf.scope === "project" ? tr("dự án này") : tr("máy này")}`,
        wf,
      })),
    ];
    const picked = await vscode.window.showQuickPick(items, {
      ignoreFocusOut: true,
      placeHolder: tr("Quản lý quy trình riêng"),
    });
    if (!picked) return;
    if (!picked.wf) {
      await this.createWorkflow();
      return;
    }
    const wf = picked.wf;
    const action = await vscode.window.showQuickPick(
      [
        { label: tr("Mở tệp để sửa"), id: "edit" as const },
        { label: tr("Xóa quy trình"), id: "delete" as const },
      ],
      { ignoreFocusOut: true, placeHolder: tr`Chọn thao tác cho quy trình "/${wf.slug}"` },
    );
    if (!action) return;
    if (action.id === "edit") {
      await vscode.window.showTextDocument(vscode.Uri.file(wf.filePath));
      return;
    }
    const confirm = await vscode.window.showWarningMessage(
      tr`Xóa quy trình "/${wf.slug}"?`,
      { modal: true },
      tr("Xóa"),
    );
    if (confirm !== tr("Xóa")) return;
    const safePath = resolveSafeWorkflowFile(
      {
        projectRoot: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null,
        projectTrusted: vscode.workspace.isTrusted !== false,
        userDir: this.#app.userWorkflowsDir,
      },
      wf.scope,
      wf.slug,
    );
    const stat = fs.lstatSync(wf.filePath, { throwIfNoEntry: false });
    if (
      !stat ||
      stat.isSymbolicLink() ||
      !stat.isFile() ||
      path.dirname(path.resolve(wf.filePath)) !== path.dirname(path.resolve(safePath))
    ) {
      throw new Error(tr("Đường dẫn quy trình không hợp lệ hoặc đi qua liên kết."));
    }
    await fs.promises.rm(wf.filePath, { force: true });
    await this.#app.page.refresh();
    void vscode.window.showInformationMessage(tr`Đã xóa quy trình "/${wf.slug}".`);
  }

  async openMemory(): Promise<void> {
    const root = agentRoot();
    const change = createMemory(root);
    if (change) {
      const releaseSuppression = this.#app.hooks.beginSaveSuppression();
      try {
        await applyChanges(root, [change]);
      } finally {
        releaseSuppression();
      }
    }
    await vscode.window.showTextDocument(
      vscode.Uri.joinPath(vscode.Uri.file(root), ...MEMORY_PATH.split("/")),
    );
  }

  async remember(chat: ChatSession, note: string): Promise<void> {
    if (noteHoldsSecret(note)) {
      chat.push({
        role: "system",
        text: tr("Ghi chú có dấu hiệu chứa khóa bí mật nên app chưa lưu. Hãy xóa phần nhạy cảm rồi thử lại."),
      });
      return;
    }
    const root = agentRoot();
    const change = addToMemory(root, [note]);
    if (!change) {
      chat.push({ role: "system", text: tr("Ghi chú dự án đã có ý này.") });
      return;
    }
    const releaseSuppression = this.#app.hooks.beginSaveSuppression();
    let applied: readonly string[];
    try {
      ({ applied } = await applyChanges(root, [change]));
    } finally {
      releaseSuppression();
    }
    chat.push({
      role: "system",
      text: applied.length
        ? tr`Đã thêm vào ${MEMORY_PATH}. Từ giờ mọi AI đều đọc ghi chú này.`
        : tr`Chưa lưu được. Nếu ${MEMORY_PATH} đang sửa dở, hãy lưu tệp rồi thử lại.`,
    });
  }

  readDismissedMemory(): Set<string> {
    const raw = this.#app.workspaceState?.get<unknown>(DISMISSED_MEMORY_KEY);
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.filter((item): item is string => typeof item === "string" && item.length > 0));
  }

  async addDismissedMemory(notes: readonly string[]): Promise<void> {
    if (!this.#app.workspaceState) return;
    const current = [...this.readDismissedMemory()];
    for (const note of notes) {
      const h = memoryNoteHash(note);
      if (h && !current.includes(h)) current.push(h);
    }
    await this.#app.workspaceState.update(DISMISSED_MEMORY_KEY, current.slice(-MAX_DISMISSED_MEMORY));
  }
}
