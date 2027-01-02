import fs from "node:fs";
import path from "node:path";
import type * as vscode from "vscode";
import { locateNodeBinary } from "../automation/n8n-runtime.ts";

const FOLDERS_KEY = "vibecode.autoApplyFolders.v1";
const MAX_FOLDERS = 200;

interface AppProject {
  readonly folder: string;
  /** When the folder was made. Another folder that gets the same place later is not this project. */
  readonly born: number;
  readonly autoApply: boolean;
}

const isAppProject = (raw: unknown): raw is AppProject => {
  const entry = raw as Partial<AppProject> | null;
  return typeof entry?.folder === "string" && typeof entry.born === "number" && typeof entry.autoApply === "boolean";
};

function bornAt(folder: string): number | null {
  try {
    return fs.statSync(folder).birthtimeMs;
  } catch {
    return null;
  }
}

/**
 * The projects that Studio has made, and whether changes of the AI go into them without a click.
 * It is kept with the app and never in the project, so no project can give itself this.
 */
export class AppProjects {
  readonly #state: vscode.Memento | undefined;

  constructor(state: vscode.Memento | undefined) {
    this.#state = state;
  }

  #all(): AppProject[] {
    const raw = this.#state?.get<unknown>(FOLDERS_KEY);
    return Array.isArray(raw) ? raw.filter(isAppProject) : [];
  }

  #find(folder: string | undefined): AppProject | undefined {
    if (!folder) return undefined;
    const known = this.#all().find((entry) => path.relative(entry.folder, folder) === "");
    return known && bornAt(folder) === known.born ? known : undefined;
  }

  isOurs(folder: string | undefined): boolean {
    return this.#find(folder) !== undefined;
  }

  autoApplies(folder: string | undefined): boolean {
    return this.#find(folder)?.autoApply === true;
  }

  /** Call it right after the folder was made. */
  async add(folder: string, autoApply: boolean): Promise<void> {
    const born = bornAt(folder);
    if (born === null) return;
    const others = this.#all().filter((entry) => path.relative(entry.folder, folder) !== "");
    await this.#state?.update(FOLDERS_KEY, [...others, { folder, born, autoApply }].slice(-MAX_FOLDERS));
  }

  /** Does nothing for a project that Studio has not made. */
  async setAutoApply(folder: string | undefined, autoApply: boolean): Promise<void> {
    if (folder && this.isOurs(folder)) await this.add(folder, autoApply);
  }

  /** For the AI: what such a project needs to open right away. Empty for every other project. */
  prompt(folder: string | undefined, hasNode = locateNodeBinary() !== "node"): string {
    if (!this.isOurs(folder)) return "";
    return [
      "This project was made by Vibecode Studio for someone who may not write code. Make complete pages that work right away.",
      "Unless the user asks for a framework or the project has one, use plain HTML, CSS and JavaScript. The start page is index.html in the project folder and opens without a build step.",
      "Give every file that the page needs. Where the user gave no content, use samples and say what to replace.",
      ...(hasNode ? [] : ["Node.js is not installed on this computer: do not use npm, packages, a framework or a build step."]),
    ].join("\n");
  }
}
