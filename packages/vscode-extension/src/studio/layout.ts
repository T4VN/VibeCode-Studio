import * as vscode from "vscode";
import { tr } from "@vibecode/studio-ui";

/** Only our own app is arranged by Studio. In another editor it is a tab like any other. */
export const isStudioApp = (): boolean => vscode.env.appName === "Vibecode Studio";

/** Hides the editor around Studio with its own Zen Mode, which leaves the settings of the user alone. */
export class StudioLayout implements vscode.Disposable {
  readonly #back: vscode.StatusBarItem | null;

  constructor() {
    // Zen Mode hides the status bar too, so this is on screen exactly when it is needed.
    this.#back = isStudioApp() ? vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10_000) : null;
    if (this.#back) this.#back.command = "vibecode.openStudio";
    this.refresh();
  }

  /** Call it when the language changed. */
  refresh(): void {
    if (!this.#back) return;
    this.#back.text = `$(arrow-left) ${tr("Về Studio")}`;
    this.#back.tooltip = tr("Ẩn trình soạn thảo và mở lại Vibecode Studio");
    this.#back.show();
  }

  async enter(): Promise<void> {
    if (!isStudioApp()) return;
    // There is only a switch. Leaving first makes sure that it ends up on.
    await vscode.commands.executeCommand("workbench.action.exitZenMode");
    await vscode.commands.executeCommand("workbench.action.toggleZenMode");
  }

  async leave(): Promise<void> {
    if (isStudioApp()) await vscode.commands.executeCommand("workbench.action.exitZenMode");
  }

  dispose(): void {
    this.#back?.dispose();
  }
}
