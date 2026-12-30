import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { buildStarterFiles, isStarterId, listStarters, sanitizeProjectSlug, type Starter, type StarterId } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { createProjectFiles, describeCreatedFiles } from "./diff-apply.ts";
import { readSiteRules, saveSiteRules } from "./site-rules.ts";
import { currentUiLanguage } from "./i18n.ts";

const PENDING_KEY = "vibecode.pendingStarter";
/** After that the user has gone on to something else. */
const PENDING_MS = 60 * 60_000;
const NOT_CODE = new Set([".git", ".gitignore", ".gitattributes", ".vibecode", ".vscode", ".ds_store", "desktop.ini", "license", "readme.md"]);

interface PendingStarter {
  readonly id: StarterId;
  readonly folder: string;
  readonly at: number;
}

/** Nothing in it that the user has made. */
export function isEmptyFolder(dir: string): boolean {
  try {
    return fs.readdirSync(dir).every((name) => NOT_CODE.has(name.toLowerCase()));
  } catch {
    return false;
  }
}

const openFolder = (): string | undefined => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

/** Makes a project from a template. Opening a folder starts the extension again, so the wish is kept until then. */
export class ProjectStarters {
  readonly #state: vscode.Memento;
  #working = false;

  constructor(state: vscode.Memento) {
    this.#state = state;
  }

  async create(wanted: unknown): Promise<void> {
    const id = isStarterId(wanted) ? wanted : await this.#pick();
    const starter = listStarters().find((s) => s.id === id);
    if (!starter) return;
    const folder = openFolder() ?? (await this.#chooseFolder(starter));
    if (!folder) return;
    if (this.#working) throw new Error(tr("App đang tạo một dự án khác. Hãy đợi xong rồi thử lại."));
    await this.#state.update(PENDING_KEY, { id: starter.id, folder, at: Date.now() } satisfies PendingStarter);
    if (openFolder()) await this.resume();
    else await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(folder), false);
  }

  /** Also called when the app starts, and when the user begins to trust the folder. */
  async resume(): Promise<void> {
    const pending = this.#state.get<PendingStarter>(PENDING_KEY);
    const folder = openFolder();
    if (!pending || this.#working) return;
    if (!isStarterId(pending.id) || !(Date.now() - pending.at < PENDING_MS)) return void (await this.#state.update(PENDING_KEY, undefined));
    // Another window can be open with the folder it is for.
    if (!folder || path.relative(folder, pending.folder) !== "") return;
    const starter = listStarters().find((s) => s.id === pending.id)!;
    if (vscode.workspace.isTrusted === false) {
      // A notification hides after a few seconds, and then the empty project would look like a failure.
      const answer = await vscode.window.showInformationMessage(tr`Hãy tin cậy thư mục này để tạo "${starter.title}".`, { modal: true }, tr("Xem lựa chọn"));
      if (answer) await vscode.commands.executeCommand("workbench.trust.manage");
      return;
    }
    this.#working = true;
    try {
      await this.#write(starter, folder);
    } finally {
      this.#working = false;
      await this.#state.update(PENDING_KEY, undefined);
    }
  }

  async #write(starter: Starter, folder: string): Promise<void> {
    const result = await createProjectFiles(buildStarterFiles(starter.id, path.basename(folder), currentUiLanguage()));
    if (!result) return;
    await vscode.commands.executeCommand("vibecode.sidebarView.focus");
    const preview = tr("Xem thử");
    const shopRules = tr("Bật quy tắc cửa hàng");
    // Not waited for: the message can stay open as long as the user likes.
    void Promise.resolve(
      vscode.window.showInformationMessage(
        `${tr`Đã tạo "${starter.title}".`} ${describeCreatedFiles(result)}`,
        preview,
        ...(starter.id === "online-shop" && !readSiteRules() ? [shopRules] : []),
      ),
    ).then(async (answer) => {
      if (answer === preview) await vscode.commands.executeCommand("vibecode.livePreview");
      if (answer === shopRules) await saveSiteRules("ecommerce");
    });
  }

  async #pick(): Promise<StarterId | undefined> {
    const all = listStarters();
    const groups: readonly { readonly category: "basic" | "team" | "fde"; readonly heading: string }[] = [
      { category: "basic", heading: tr("Mẫu cơ bản") },
      { category: "team", heading: tr("Không gian nhóm tự chủ") },
      { category: "fde", heading: tr("Mẫu thực chiến FDE") },
    ];
    const separatorKind = vscode.QuickPickItemKind?.Separator ?? -1;
    const items: Array<vscode.QuickPickItem & { readonly id?: StarterId }> = [];
    for (const group of groups) {
      const matching = all.filter((s) => (s.category ?? "basic") === group.category);
      if (matching.length === 0) continue;
      items.push({ label: group.heading, kind: separatorKind });
      for (const { id, title, hint } of matching) {
        items.push({ id, label: title, detail: hint });
      }
    }
    const picked = await vscode.window.showQuickPick(items, { title: tr("Tạo ứng dụng mới") });
    return picked?.id;
  }

  /** The folder itself when it is empty, or else a new one inside it. */
  async #chooseFolder(starter: Starter): Promise<string | undefined> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: tr("Chọn nơi lưu dự án"),
    });
    const parent = picked?.[0]?.fsPath;
    if (!parent || isEmptyFolder(parent)) return parent;
    const taken = (name: string): boolean => fs.existsSync(path.join(parent, sanitizeProjectSlug(name)));
    const name = await vscode.window.showInputBox({
      title: tr("Đặt tên thư mục cho dự án mới"),
      prompt: tr`Thư mục mới nằm trong ${parent}`,
      value: starter.folderName,
      validateInput: (text) => (!text.trim() ? tr("Hãy nhập tên thư mục.") : taken(text) ? tr("Đã có thư mục tên này.") : undefined),
    });
    if (!name?.trim()) return undefined;
    const folder = path.join(parent, sanitizeProjectSlug(name));
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(folder));
    return folder;
  }
}
