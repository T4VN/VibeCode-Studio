import * as vscode from "vscode";
import { setUiLanguageSource } from "@vibecode/studio-ui";

export type UiLanguage = "vi" | "en";
export type UiLanguageSetting = "auto" | "vi" | "en";

/**
 * Resolves the active Vibecode UI language ("vi" | "en").
 * - Explicit "vi" or "en" always wins.
 * - "auto" (or omitted): "vi" when the editor runs in Vietnamese; otherwise "en".
 *   Vibecode Studio itself always runs in English, so there the language of the computer decides.
 */
export function resolveUiLanguage(
  cfgLanguage?: string,
  vscodeEnvLanguage?: string,
  appName?: string,
  systemLanguage?: string,
): UiLanguage {
  if (cfgLanguage === "vi" || cfgLanguage === "en") {
    return cfgLanguage;
  }
  const isVietnamese = (language?: string) => /^vi\b/i.test((language ?? "").trim());
  const isVibecodeStudio = (appName ?? "").toLowerCase().includes("vibecode");
  return isVietnamese(vscodeEnvLanguage) || (isVibecodeStudio && isVietnamese(systemLanguage)) ? "vi" : "en";
}

/** The first language in the settings of the computer. The editor passes it on to its extensions. */
function readSystemLanguage(): string | undefined {
  try {
    const { osLocale } = JSON.parse(process.env.VSCODE_NLS_CONFIG ?? "{}") as { osLocale?: unknown };
    return typeof osLocale === "string" ? osLocale : undefined;
  } catch {
    return undefined;
  }
}

export function readUiLanguageSetting(): UiLanguageSetting {
  const raw = vscode.workspace.getConfiguration("vibecode").get<string>("uiLanguage");
  return raw === "vi" || raw === "en" ? raw : "auto";
}

export function currentUiLanguage(): UiLanguage {
  const setting = readUiLanguageSetting();
  const env = vscode.env as { language?: string; appName?: string } | undefined;
  return resolveUiLanguage(setting, env?.language, env?.appName, readSystemLanguage());
}

/** Saves the user's interface language globally (and in workspace if a project override exists). */
export async function saveUiLanguage(value: UiLanguageSetting): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  await cfg.update("uiLanguage", value, vscode.ConfigurationTarget.Global);
  const inProject = cfg.inspect?.("uiLanguage")?.workspaceValue;
  if (inProject !== undefined && inProject !== value) {
    await cfg.update("uiLanguage", value, vscode.ConfigurationTarget.Workspace);
  }
}

setUiLanguageSource(currentUiLanguage);
