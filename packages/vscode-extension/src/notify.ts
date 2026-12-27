import { execFile } from "node:child_process";
import path from "node:path";
import * as vscode from "vscode";
import { childEnv } from "./agents/cli-process.ts";
import { findOnPath } from "./agents/cli-locator.ts";

/**
 * A message of the operating system, for when the user is in another program. The editor has no
 * way to show one, so the tools that come with each system are used. The texts are given as
 * variables or arguments, never as part of a command.
 */

// Windows shows a message only for programs it knows. PowerShell is always one of them.
const WINDOWS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
  "$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "$texts = $xml.GetElementsByTagName('text')",
  "[void]$texts.Item(0).AppendChild($xml.CreateTextNode($env:VIBECODE_TITLE))",
  "[void]$texts.Item(1).AppendChild($xml.CreateTextNode($env:VIBECODE_BODY))",
  "$xml.DocumentElement.SetAttribute('activationType', 'protocol')",
  "$xml.DocumentElement.SetAttribute('launch', $env:VIBECODE_LINK)",
  "$id = $env:VIBECODE_APP_ID",
  "if (-not (Get-StartApps | Where-Object { $_.AppID -eq $id })) { $id = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe' }",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($xml))",
].join("; ");

export interface NotifyCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export function buildNotifyCommand(
  platform: NodeJS.Platform,
  title: string,
  body: string,
  app: { readonly id: string; readonly link: string },
  find: (binary: string) => string | null = findOnPath,
): NotifyCommand | null {
  if (platform === "win32") {
    return {
      file: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      args: ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
      env: { VIBECODE_TITLE: title, VIBECODE_BODY: body, VIBECODE_LINK: app.link, VIBECODE_APP_ID: app.id },
    };
  }
  if (platform === "darwin") {
    return {
      file: "/usr/bin/osascript",
      args: ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body],
      env: {},
    };
  }
  const file = find("notify-send");
  return file ? { file, args: ["--", title, body], env: {} } : null;
}

/** Does nothing while the user is looking at the editor. */
export function notifyUser(body: string): void {
  const wanted = vscode.workspace.getConfiguration("vibecode").get<boolean>("notifications") ?? true;
  // `state` is missing only in tests. In a remote window this code runs on another computer.
  if (!wanted || vscode.window.state?.focused !== false || vscode.env.remoteName) return;
  const command = buildNotifyCommand(process.platform, vscode.env.appName, body.slice(0, 200), {
    id: vscode.env.appName === "Vibecode Studio" ? "T4VN.VibecodeStudio" : "Microsoft.VisualStudioCode",
    link: `${vscode.env.uriScheme}://t4vn.vibecode-studio/open`,
  });
  if (!command) return;
  execFile(command.file, [...command.args], { env: { ...childEnv(), ...command.env }, windowsHide: true, timeout: 20_000 }, () => {
    // Without the message the result is still in the chat.
  });
}
