import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { isStudioApp } from "./layout.ts";

/** What a new user starts in. People who have had the app for longer keep what they know. */
export const START_KEY = "vibecode.startIn.v1";

export type StartIn = "studio" | "editor";

/** The setting decides. Someone who opens the app for the first time gets Studio, and who had it before is asked. */
export function startsIn(setting: unknown, remembered: unknown, isFirstLaunch: boolean): StartIn | "ask" {
  for (const choice of [setting, remembered]) if (choice === "studio" || choice === "editor") return choice;
  return isFirstLaunch ? "studio" : "ask";
}

/** Null without a choice. Only the app itself starts in one of them. */
export const readStartIn = (state: vscode.Memento): StartIn | null => {
  if (!isStudioApp()) return null;
  const choice = startsIn(vscode.workspace.getConfiguration("vibecode").inspect<string>("startIn")?.globalValue, state.get(START_KEY), false);
  return choice === "ask" ? "editor" : choice;
};

export async function saveStartIn(state: vscode.Memento, choice: StartIn): Promise<void> {
  await state.update(START_KEY, choice);
  await vscode.workspace.getConfiguration("vibecode").update("startIn", choice, vscode.ConfigurationTarget.Global);
}

/** Once, for someone who used the app before there was Studio. Until they answer, everything is as they know it. */
export async function askForStudio(state: vscode.Memento, open: () => Promise<void>): Promise<void> {
  if (vscode.window.state?.focused === false) {
    await new Promise<void>((resolve) => {
      const focus = vscode.window.onDidChangeWindowState((e) => {
        if (!e.focused) return;
        focus.dispose();
        resolve();
      });
    });
  }
  // Another window can have asked by now.
  if (state.get(START_KEY)) return;
  await state.update(START_KEY, "editor");
  const studio = tr("Dùng giao diện mới");
  const answer = await vscode.window.showInformationMessage(
    tr("Vibecode Studio có giao diện mới"),
    { modal: true, detail: tr("Studio gom mọi việc vào một cửa sổ: nói điều bạn muốn, xem trang, kiểm thử rồi đưa lên mạng. Chat, cài đặt và API key của bạn giữ nguyên. Các công cụ cũ nằm trong mục Công cụ nâng cao. Bạn đổi lại được trong Cài đặt.") },
    studio,
    tr("Giữ giao diện cũ"),
  );
  if (!answer) return;
  await saveStartIn(state, answer === studio ? "studio" : "editor");
  if (answer === studio) await open();
}
