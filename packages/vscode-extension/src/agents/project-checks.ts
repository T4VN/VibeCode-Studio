/** The check commands of a project: which ones there are, and which the user picks. */
import fs from "node:fs";
import path from "node:path";
import { detectProjectTasks, tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { configuredBrowserPath, readAgentSettings } from "./agent-settings.ts";
import { findBrowser } from "./browser.ts";
import { scriptsOf } from "./orchestrator.ts";
import { type SiteSource, findSite } from "./site-server.ts";
import type { FileChange } from "./workspace-copy.ts";

export const sameChanges = (a: readonly FileChange[], b: readonly FileChange[]): boolean => {
  const key = (list: readonly FileChange[]): string => JSON.stringify(list.map((c) => [c.path, c.kind, c.content]));
  return key(a) === key(b);
};

function readPackageJson(dir: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, "package.json"), "utf8");
  } catch {
    return null;
  }
}

export const readScripts = (dir: string): string => scriptsOf(readPackageJson(dir));

interface PickedChecks {
  readonly setupCommands: string[];
  readonly checks: string[];
  /** Set when the user wants UI Check. */
  readonly site: SiteSource | null;
}

export interface SuggestedCheck {
  readonly command: string;
  readonly source: string;
  /** True when the command only installs dependencies inside WorkspaceCopy before checks/dev server. */
  readonly setup?: boolean;
}

/** Null when the user closed the list. */
export async function pickChecks(dir: string): Promise<PickedChecks | null> {
  const site = readAgentSettings().uiCheck ? findSite(dir) : null;
  const items: { label: string; description: string; picked: boolean; setup?: boolean; site?: SiteSource }[] =
    suggestChecks(dir, site?.kind === "dev").map((c) => ({
      label: c.command,
      description: c.source,
      picked: true,
      setup: c.setup,
    }));
  if (site) {
    const browser = findBrowser(configuredBrowserPath());
    items.push({
      label: `UI Check: ${site.kind === "dev" ? site.command : tr("mở index.html")}`,
      description: browser ? tr`mở web bằng ${browser.name} ẩn` : tr("chưa thấy Edge hoặc Chrome trên máy"),
      picked: browser !== null,
      site,
    });
  }
  if (items.length === 0) return { setupCommands: [], checks: [], site: null };
  const picked = await askInTurn(() => vscode.window.showQuickPick(
    items,
    {
      canPickMany: true,
      ignoreFocusOut: true,
      title: tr("Lệnh kiểm tra kết quả"),
      placeHolder: tr("Các lệnh chạy trên máy bạn, gồm cả code AI vừa viết. Bỏ chọn lệnh bạn không muốn."),
    },
  ));
  return picked
    ? {
        setupCommands: picked.filter((p) => !p.site && p.setup).map((p) => p.label),
        checks: picked.filter((p) => !p.site && !p.setup).map((p) => p.label),
        site: picked.find((p) => p.site)?.site ?? null,
      }
    : null;
}

function hasPackages(packageJson: string): boolean {
  try {
    const pkg = JSON.parse(packageJson) as { dependencies?: object; devDependencies?: object };
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
  } catch {
    return false;
  }
}

/** The commands offered to check what a team made. The user picks from them. */
export function suggestChecks(dir: string, runsDevServer: boolean): SuggestedCheck[] {
  const names = fs.readdirSync(dir);
  const packageJson = readPackageJson(dir) ?? "";
  const tasks: SuggestedCheck[] = detectProjectTasks(
    names.map((name) => ({ path: name, content: name === "package.json" ? packageJson : "" })),
  )
    .filter((t) => /(^|[\s:-])(test|tests|check|typecheck|lint|vet|pytest)( \.\/\.\.\.)?$/i.test(t.command))
    .filter((t) => !/no test specified/.test(t.source))
    .map((t) => ({ command: t.command, source: t.source }));
  if (tasks.length === 0 && !runsDevServer) return [];
  // The copy has no node_modules, so npm-based checks need an install first.
  const installs: readonly (readonly [string, string])[] = [
    ["package-lock.json", "npm ci"],
    ["pnpm-lock.yaml", "pnpm install --frozen-lockfile"],
    ["yarn.lock", "yarn install --frozen-lockfile"],
  ];
  const install = installs.find(([lock]) => names.includes(lock));
  if (!names.includes("package.json")) return tasks;
  const needsPackages = runsDevServer || tasks.some((t) => t.command.startsWith("npm "));
  if (!needsPackages) return tasks;
  if (install) {
    return [{ command: install[1], source: tr`${install[0]} (cài thư viện trong bản sao tạm)`, setup: true }, ...tasks];
  }
  if (!runsDevServer && !hasPackages(packageJson)) return tasks;
  // A new lock file must not end up in the changes.
  return [{ command: "npm install --no-package-lock", source: tr("package.json (cài thư viện trong bản sao tạm)"), setup: true }, ...tasks];
}
