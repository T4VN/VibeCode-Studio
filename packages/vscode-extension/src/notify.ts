import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { childEnv } from "./agents/cli-process.ts";
import { findOnPath } from "./agents/cli-locator.ts";

/**
 * A message of the operating system, for when the user is in another program. The editor has no
 * way to show one, so the tools that come with each system are used. The texts are given as
 * variables or arguments, never as part of a command.
 */

const WINDOWS_POWERSHELL_AUMID =
  "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

const WINDOWS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
  "[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]",
  "$id = $env:VIBECODE_APP_ID",
  "$appName = if ($env:VIBECODE_APP_NAME) { $env:VIBECODE_APP_NAME } else { 'Vibecode Studio' }",
  "$icon = $env:VIBECODE_ICON",
  "$hasIcon = [bool]($icon -and (Test-Path -LiteralPath $icon))",
  "$registered = $false",
  "if ($id) {",
  "  try {",
  "    $regPath = 'HKCU:\\Software\\Classes\\AppUserModelId\\' + $id",
  "    if (-not (Test-Path -LiteralPath $regPath)) { New-Item -Path $regPath -Force | Out-Null }",
  "    New-ItemProperty -LiteralPath $regPath -Name 'DisplayName' -Value $appName -PropertyType String -Force | Out-Null",
  "    New-ItemProperty -LiteralPath $regPath -Name 'ShowInSettings' -Value 1 -PropertyType DWord -Force | Out-Null",
  "    if ($hasIcon) { New-ItemProperty -LiteralPath $regPath -Name 'IconUri' -Value $icon -PropertyType String -Force | Out-Null }",
  "    $registered = $true",
  "  } catch { $registered = $false }",
  "}",
  "if (-not $registered) {",
  "  $apps = Get-StartApps",
  "  if (-not ($id -and ($apps | Where-Object { $_.AppID -eq $id }))) {",
  "    $fb = $env:VIBECODE_FALLBACK_ID",
  "    if ($fb -and ($apps | Where-Object { $_.AppID -eq $fb })) { $id = $fb }",
  `    else { $id = '${WINDOWS_POWERSHELL_AUMID}' }`,
  "  }",
  "}",
  "$xml = [Windows.Data.Xml.Dom.XmlDocument]::new()",
  "$xml.LoadXml(\"<toast activationType='protocol'><visual><binding template='ToastGeneric'><text/><text/></binding></visual></toast>\")",
  "$xml.DocumentElement.SetAttribute('launch', $env:VIBECODE_LINK)",
  "$texts = $xml.GetElementsByTagName('text')",
  "[void]$texts.Item(0).AppendChild($xml.CreateTextNode($env:VIBECODE_TITLE))",
  "[void]$texts.Item(1).AppendChild($xml.CreateTextNode($env:VIBECODE_BODY))",
  "if ($hasIcon) {",
  "  $binding = $xml.GetElementsByTagName('binding').Item(0)",
  "  $img = $xml.CreateElement('image')",
  "  $img.SetAttribute('placement', 'appLogoOverride')",
  "  $img.SetAttribute('src', ([System.Uri]::new($icon)).AbsoluteUri)",
  "  [void]$binding.AppendChild($img)",
  "}",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($xml))",
].join("; ");

export interface NotifyAppInfo {
  readonly id: string;
  readonly displayName?: string;
  readonly fallbackId?: string;
  readonly iconPath?: string;
  readonly linuxDesktopEntry?: string;
  readonly macBundleId?: string;
  readonly link: string;
}

export interface NotifyCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

interface HostNotifyMeta {
  readonly fallbackId?: string;
  readonly linuxDesktopEntry: string;
  readonly macBundleId: string;
}

const HOST_NOTIFY_META: Readonly<Record<string, HostNotifyMeta>> = {
  "Vibecode Studio": {
    fallbackId: "T4VN.VibecodeStudio",
    linuxDesktopEntry: "com.t4vn.vibecode",
    macBundleId: "com.t4vn.vibecode",
  },
  "Visual Studio Code": {
    fallbackId: "Microsoft.VisualStudioCode",
    linuxDesktopEntry: "code",
    macBundleId: "com.microsoft.VSCode",
  },
  "Visual Studio Code - Insiders": {
    fallbackId: "Microsoft.VisualStudioCodeInsiders",
    linuxDesktopEntry: "code-insiders",
    macBundleId: "com.microsoft.VSCodeInsiders",
  },
  VSCodium: {
    fallbackId: "VSCodium.VSCodium",
    linuxDesktopEntry: "codium",
    macBundleId: "com.vscodium",
  },
  Cursor: {
    linuxDesktopEntry: "cursor",
    macBundleId: "com.todesktop.230313mzl4w4u92",
  },
  Windsurf: {
    linuxDesktopEntry: "windsurf",
    macBundleId: "com.exafunction.windsurf",
  },
};

let notifyIconPath = "";

export function setNotifyIconPath(iconPath: string): void {
  notifyIconPath = iconPath;
}

export function resolveNotifyApp(appName: string, uriScheme: string, iconPath?: string): NotifyAppInfo {
  const isVibecodeDesktop = appName === "Vibecode Studio";
  const host = HOST_NOTIFY_META[appName];
  const resolvedIcon = (iconPath ?? notifyIconPath).trim();
  return {
    id: isVibecodeDesktop ? "T4VN.VibecodeStudio" : "T4VN.VibecodeStudio.Extension",
    displayName: "Vibecode Studio",
    ...(host?.fallbackId ? { fallbackId: host.fallbackId } : {}),
    ...(resolvedIcon ? { iconPath: resolvedIcon } : {}),
    ...(host?.linuxDesktopEntry ? { linuxDesktopEntry: host.linuxDesktopEntry } : {}),
    ...(host?.macBundleId ? { macBundleId: host.macBundleId } : {}),
    link: `${uriScheme || "vibecode"}://t4vn.vibecode-studio/open`,
  };
}

function sanitizeAppId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, "");
  return cleaned || "T4VN.VibecodeStudio";
}

function findMacNotifier(find: (binary: string) => string | null): string | null {
  const direct = find("terminal-notifier");
  if (direct) return direct;
  if (find === findOnPath) {
    for (const candidate of ["/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier"]) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

export function buildNotifyCommand(
  platform: NodeJS.Platform,
  title: string,
  body: string,
  app: NotifyAppInfo,
  find: (binary: string) => string | null = findOnPath,
): NotifyCommand | null {
  if (platform === "win32") {
    const env: Record<string, string> = {
      VIBECODE_TITLE: title,
      VIBECODE_BODY: body,
      VIBECODE_LINK: app.link,
      VIBECODE_APP_ID: sanitizeAppId(app.id),
      VIBECODE_APP_NAME: app.displayName || "Vibecode Studio",
    };
    if (app.iconPath) env.VIBECODE_ICON = app.iconPath;
    if (app.fallbackId) env.VIBECODE_FALLBACK_ID = app.fallbackId;
    return {
      file: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      args: ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
      env,
    };
  }
  if (platform === "darwin") {
    const notifier = findMacNotifier(find);
    if (notifier) {
      const args = ["-title", title, "-message", body, "-open", app.link];
      if (app.macBundleId) {
        args.push("-sender", app.macBundleId);
      } else if (app.iconPath) {
        args.push("-appIcon", app.iconPath);
      }
      return { file: notifier, args, env: {} };
    }
    return {
      file: "/usr/bin/osascript",
      args: ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body],
      env: {},
    };
  }
  const file = find("notify-send");
  if (!file) return null;
  const args: string[] = [];
  if (app.displayName) args.push("--app-name", app.displayName);
  const icon = app.iconPath || (app.linuxDesktopEntry === "com.t4vn.vibecode" ? "vibecode" : "");
  if (icon) args.push("--icon", icon);
  if (app.linuxDesktopEntry) args.push("--hint", `string:desktop-entry:${app.linuxDesktopEntry}`);
  args.push("--", title, body);
  return { file, args, env: {} };
}

/** Does nothing while the user is looking at the editor. */
export function notifyUser(body: string): void {
  const wanted = vscode.workspace.getConfiguration("vibecode").get<boolean>("notifications") ?? true;
  // `state` is missing only in tests. In a remote window this code runs on another computer.
  if (!wanted || vscode.window.state?.focused !== false || vscode.env.remoteName) return;
  const app = resolveNotifyApp(vscode.env.appName, vscode.env.uriScheme);
  const command = buildNotifyCommand(process.platform, vscode.env.appName || "Vibecode Studio", body.slice(0, 200), app);
  if (!command) return;
  execFile(command.file, [...command.args], { env: { ...childEnv(), ...command.env }, windowsHide: true, timeout: 20_000 }, () => {
    // Without the message the result is still in the chat.
  });
}
