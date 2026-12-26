import {
  SITE_CATEGORY_NAMES,
  buildSiteRulesPrompt,
  checkSite,
  isSiteCategory,
  isSiteRegion,
  type SiteCategory,
  type SiteRegion,
  type SiteReport,
  type VirtualFile,
  tr,
} from "@vibecode/studio-ui";
import * as vscode from "vscode";

const SETTING = "siteRules";
const REGION_SETTING = "siteRegion";
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 1024 * 1024;
const SKIPPED = "**/{node_modules,.git,dist,build,out,coverage,.next,.nuxt,.cloudflare,.wrangler,.vibecode,vendor}/**";

/** The kind of website the rules are turned on for in this project, or null when they are off. */
export function readSiteRules(): SiteCategory | null {
  const value = vscode.workspace.getConfiguration("vibecode").get<unknown>(SETTING);
  return isSiteCategory(value) ? value : null;
}

/** Where the visitors of this website are. */
export function readSiteRegion(): SiteRegion {
  const value = vscode.workspace.getConfiguration("vibecode").get<unknown>(REGION_SETTING);
  return isSiteRegion(value) ? value : "all";
}

export async function saveSiteRegion(value: unknown): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) throw new Error(tr("Hãy mở một thư mục trước."));
  if (!isSiteRegion(value)) return;
  await vscode.workspace.getConfiguration("vibecode").update(REGION_SETTING, value, vscode.ConfigurationTarget.Workspace);
}

/** Saved with the project, so that everyone who works on it gets the same rules. */
export async function saveSiteRules(value: unknown): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) throw new Error(tr("Hãy mở một thư mục trước."));
  await vscode.workspace
    .getConfiguration("vibecode")
    .update(SETTING, isSiteCategory(value) ? value : undefined, vscode.ConfigurationTarget.Workspace);
}

export async function askSiteCategory(): Promise<SiteCategory | null> {
  const picked = await vscode.window.showQuickPick(
    Object.entries(SITE_CATEGORY_NAMES).map(([id, label]) => ({ label: tr(label), id })),
    { title: tr("Kiểm tra website"), placeHolder: tr("Đây là loại website nào?") },
  );
  return isSiteCategory(picked?.id) ? picked.id : null;
}

export function readSiteRulesPrompt(): string {
  const category = readSiteRules();
  return category ? buildSiteRulesPrompt(category, readSiteRegion()) : "";
}

export async function checkOpenSite(category: SiteCategory): Promise<SiteReport> {
  const uris = await vscode.workspace.findFiles(
    "**/*.{html,htm,md,mdx,js,ts,jsx,tsx,vue,svelte,astro,php,cshtml,txt,xml}",
    SKIPPED,
    MAX_FILES,
  );
  const files = await Promise.all(
    uris.map(async (uri): Promise<VirtualFile> => {
      const path = vscode.workspace.asRelativePath(uri, false);
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        return { path, content: bytes.byteLength > MAX_FILE_BYTES ? "" : new TextDecoder().decode(bytes) };
      } catch {
        return { path, content: "" };
      }
    }),
  );
  return { ...checkSite(files, category, readSiteRegion()), incomplete: uris.length === MAX_FILES };
}
