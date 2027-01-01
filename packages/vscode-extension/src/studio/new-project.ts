import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isStarterId } from "@vibecode/deployers";
import type * as vscode from "vscode";
import { type PendingProject, freeFolderName, isFresh } from "./studio-state.ts";

const PENDING_KEY = "vibecode.pendingRequest.v1";

const ask = (command: string, args: readonly string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile(command, [...args], { timeout: 3_000, windowsHide: true }, (err, stdout) => resolve(err ? "" : stdout));
  });

/** The user's own Documents folder, also when OneDrive or the user has moved it. */
async function documentsFolder(): Promise<string> {
  const usual = path.join(os.homedir(), "Documents");
  if (process.platform === "win32") {
    // With its full path: a file of that name somewhere else must not run instead.
    const reg = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe");
    const out = await ask(reg, ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders", "/v", "Personal"]);
    const moved = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out)?.[1].replace(/%([^%]+)%/g, (all, name: string) => process.env[name] ?? all);
    // The console can garble letters that are not English. Then the folder is not there.
    return moved && path.isAbsolute(moved) && fs.existsSync(moved) ? moved : usual;
  }
  if (process.platform === "linux") {
    const moved = (await ask("xdg-user-dir", ["DOCUMENTS"])).trim();
    return path.isAbsolute(moved) ? moved : usual;
  }
  return usual;
}

/** Where new projects go, unless the user picks another place. */
export const projectsHome = async (): Promise<string> => path.join(await documentsFolder(), "Vibecode");

/** Where a project with this name would be. Nothing is made yet. */
export const folderFor = (home: string, name: string): string =>
  path.join(home, freeFolderName(name, (folder) => fs.existsSync(path.join(home, folder))));

/** Fails when the folder is there already, so a project is never put into another one. */
export function makeFolder(folder: string): void {
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  fs.mkdirSync(folder);
}

/** Keeps what to do in a folder until the extension runs there. */
export class PendingProjects {
  readonly #state: vscode.Memento;

  constructor(state: vscode.Memento) {
    this.#state = state;
  }

  keep(project: PendingProject): Thenable<void> {
    return this.#state.update(PENDING_KEY, project);
  }

  /** What waits for this folder, or null. Another window can be open with the folder that it is for. */
  peek(folder: string | undefined): PendingProject | null {
    const raw = this.#state.get<Partial<PendingProject>>(PENDING_KEY);
    if (!raw || !folder || typeof raw.folder !== "string" || typeof raw.at !== "number") return null;
    if (path.relative(folder, raw.folder) !== "") return null;
    const pending: PendingProject = {
      idea: String(raw.idea ?? ""),
      name: String(raw.name ?? ""),
      folder: raw.folder,
      starter: isStarterId(raw.starter) ? raw.starter : null,
      send: raw.send === true,
      at: raw.at,
    };
    return isFresh(pending) ? pending : null;
  }

  /** Call it before the work starts: whatever happens then, it is never done twice. */
  forget(): Thenable<void> {
    return this.#state.update(PENDING_KEY, undefined);
  }
}
