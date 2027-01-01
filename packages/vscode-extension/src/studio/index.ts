import * as vscode from "vscode";
import type { LivePreview } from "../live-preview.ts";
import { ONBOARDING_COMPLETED_KEY } from "../onboarding.ts";
import type { AppParts } from "../sidebar-handlers/app-parts.ts";
import { StudioLayout, isStudioApp } from "./layout.ts";
import { START_KEY, askForStudio, startsIn } from "./start-in.ts";
import { STUDIO_VIEW_TYPE, StudioPanel } from "./studio-panel.ts";

const FIRST_LAUNCH_KEY = "vibecode.firstLaunchFocused";

export interface Studio extends vscode.Disposable {
  open(): Promise<void>;
  /** True when Studio is what this window starts with. */
  start(): Promise<boolean>;
  languageChanged(): Promise<void>;
}

/** Adds Studio to the app: its page, its command, and the way back from the full editor. */
export function createStudio(app: AppParts, context: vscode.ExtensionContext, site: LivePreview): Studio {
  const layout = new StudioLayout();
  const panel = new StudioPanel(app, layout, site, context.globalState);
  app.studio = panel;
  const open = (): Promise<void> => panel.open();
  const subscriptions = [
    layout,
    panel,
    vscode.commands.registerCommand("vibecode.openStudio", open),
    // Two Escapes leave Zen Mode, which would take Studio apart while someone only closes a menu in it.
    vscode.commands.registerCommand("vibecode.studioEscape", () => undefined),
    vscode.window.registerWebviewPanelSerializer?.(STUDIO_VIEW_TYPE, { deserializeWebviewPanel: (old: vscode.WebviewPanel) => panel.revive(old) }),
    vscode.workspace.onDidGrantWorkspaceTrust?.(() => void panel.trusted()),
  ];
  return {
    open,
    languageChanged: () => panel.languageChanged(),
    async start() {
      // Another editor belongs to its user: there Studio only opens when they ask for it.
      if (!isStudioApp()) return false;
      const setting = vscode.workspace.getConfiguration("vibecode").inspect<string>("startIn")?.globalValue;
      const choice = startsIn(setting, context.globalState.get(START_KEY), !context.globalState.get<boolean>(FIRST_LAUNCH_KEY));
      if (choice === "ask") {
        if (!panel.hasWork) {
          void askForStudio(context.globalState, open).catch((err: unknown) => console.error(err));
          return false;
        }
      } else await context.globalState.update(START_KEY, choice);
      // A project that Studio has just made also opens in Studio.
      if (choice !== "studio" && !panel.hasWork) return false;
      await context.globalState.update(FIRST_LAUNCH_KEY, true);
      await context.globalState.update(ONBOARDING_COMPLETED_KEY, true);
      if (!panel.isAway || panel.hasWork) await panel.open();
      return true;
    },
    dispose: () => subscriptions.forEach((s) => s?.dispose()),
  };
}
