import * as vscode from "vscode";
import { setUiLanguageSource } from "@vibecode/studio-ui";

export type UiLanguage = "vi" | "en";
export type UiLanguageSetting = "auto" | "vi" | "en";

/**
 * Resolves the active Vibecode UI language ("vi" | "en").
 * - Explicit "vi" or "en" always wins.
 * - "auto" (or omitted): defaults to "vi" when the editor locale starts with "vi"
 *   or when running inside the standalone Vibecode Studio desktop app; otherwise "en".
 */
export function resolveUiLanguage(
  cfgLanguage?: string,
  vscodeEnvLanguage?: string,
  appName?: string,
): UiLanguage {
  if (cfgLanguage === "vi" || cfgLanguage === "en") {
    return cfgLanguage;
  }
  const envLang = (vscodeEnvLanguage ?? "").trim().toLowerCase();
  const hostApp = (appName ?? "").trim().toLowerCase();
  if (envLang.startsWith("vi") || hostApp.includes("vibecode")) {
    return "vi";
  }
  return "en";
}

export function readUiLanguageSetting(): UiLanguageSetting {
  const raw = vscode.workspace.getConfiguration("vibecode").get<string>("uiLanguage");
  return raw === "vi" || raw === "en" ? raw : "auto";
}

export function currentUiLanguage(): UiLanguage {
  const setting = readUiLanguageSetting();
  const env = vscode.env as { language?: string; appName?: string } | undefined;
  return resolveUiLanguage(setting, env?.language, env?.appName);
}

setUiLanguageSource(currentUiLanguage);
