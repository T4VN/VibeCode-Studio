import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { type UiLanguage, currentUiLanguage } from "./i18n.ts";
import { boardClientScript } from "./team-board/board-client-script.ts";
import {
  TEAM_BOARD_VIEW_MODE_KEY,
  type TeamBoardLiveStatus,
  type TeamBoardPatch,
  type TeamBoardViewMode,
  type TeamBoardViewState,
  teamBoardPanelTitle,
} from "./team-board/board-state.ts";
import { BOARD_STYLES } from "./team-board/board-styles.ts";
import { renderTeamBoardRootHtml } from "./team-board/render-column-board.ts";
import { escapeHtml, pageColorsCss } from "./webview-ui-kit.ts";
export {
  type LiveFeedStageId,
  type TeamBoardViewMode,
  TEAM_BOARD_VIEW_MODE_KEY,
  type TeamBoardLiveStatus,
  type TeamBoardViewState,
  type TeamBoardSlotId,
  type TeamBoardPatch,
  type RoleChoice,
  isBoardAgentConnected,
  buildRoleModelChoices,
  teamBoardPanelTitle,
  summarizeTeamSettings,
  applyTeamBoardPatch,
} from "./team-board/board-state.ts";

export function buildTeamBoardHtml(state: TeamBoardViewState, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const nonce = randomBytes(16).toString("hex");
  const title = teamBoardPanelTitle(lang);

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;" />
<title>${escapeHtml(title)}</title>
<style>${pageColorsCss()}${BOARD_STYLES}</style>
</head>
<body>
  <div id="vb-board-root">${renderTeamBoardRootHtml(state, lang)}</div>

  <script nonce="${nonce}">${boardClientScript(state, en)}</script>
</body>
</html>`;
}

const TEAM_BOARD_VIEW_TYPE = "vibecode.teamBoard";

export class TeamBoardPanel implements vscode.Disposable {
  readonly #context: vscode.ExtensionContext;
  readonly #getState: () => TeamBoardViewState;
  readonly #onPatch: (patch: TeamBoardPatch) => Promise<void>;
  #panel: vscode.WebviewPanel | null = null;
  #lang: UiLanguage = "vi";
  #viewModeOverride: TeamBoardViewMode | null = null;
  #liveRun: TeamBoardLiveStatus | null = null;

  constructor(
    context: vscode.ExtensionContext,
    getState: () => TeamBoardViewState,
    onPatch: (patch: TeamBoardPatch) => Promise<void>,
  ) {
    this.#context = context;
    this.#getState = getState;
    this.#onPatch = onPatch;
  }

  get isOpen(): boolean {
    return this.#panel !== null;
  }

  get viewMode(): TeamBoardViewMode {
    if (this.#viewModeOverride) return this.#viewModeOverride;
    const saved = this.#context.globalState?.get<string>(TEAM_BOARD_VIEW_MODE_KEY);
    return saved === "flow" ? "flow" : "board";
  }

  /** Updates live pipeline execution highlighting in real time while a Team or Meeting run executes. */
  setLiveStatus(liveRun: TeamBoardLiveStatus | null): void {
    this.#liveRun = liveRun;
    if (this.#panel) this.refresh(false);
  }

  #effectiveState(): TeamBoardViewState {
    const raw = this.#getState();
    return {
      ...raw,
      viewMode: raw.viewMode ?? this.viewMode,
      liveRun: raw.liveRun !== undefined ? raw.liveRun : this.#liveRun,
    };
  }

  open(): void {
    const lang = currentUiLanguage();
    const title = teamBoardPanelTitle(lang);
    if (this.#panel) {
      this.#lang = lang;
      this.#panel.title = title;
      this.#panel.reveal(vscode.ViewColumn.One);
      this.#panel.webview.html = buildTeamBoardHtml(this.#effectiveState(), lang);
      return;
    }
    const panel = vscode.window.createWebviewPanel(TEAM_BOARD_VIEW_TYPE, title, vscode.ViewColumn.One, {
      enableScripts: true,
      localResourceRoots: [],
    });
    this.#panel = panel;
    this.#lang = lang;
    if (this.#context.extensionUri && typeof vscode.Uri?.joinPath === "function") {
      panel.iconPath = vscode.Uri.joinPath(this.#context.extensionUri, "media", "logo.svg");
    }
    panel.onDidDispose(() => {
      if (this.#panel === panel) this.#panel = null;
    });
    if (typeof panel.onDidChangeViewState === "function") {
      panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.visible && this.#panel === panel) {
          this.refresh(false);
        }
      });
    }
    panel.webview.onDidReceiveMessage((msg: unknown) => {
      if (!msg || typeof msg !== "object") return;
      const rec = msg as { type?: unknown; viewMode?: unknown };
      if (rec.type === "setViewMode") {
        const nextMode: TeamBoardViewMode = rec.viewMode === "flow" ? "flow" : "board";
        this.#viewModeOverride = nextMode;
        void this.#context.globalState?.update(TEAM_BOARD_VIEW_MODE_KEY, nextMode);
        this.refresh(false);
        return;
      }
      if (rec.type === "openLiveFeed") {
        void vscode.commands?.executeCommand?.("vibecode.openLiveFeed");
        return;
      }
      const patch = msg as TeamBoardPatch;
      if (patch.type === "close") {
        panel.dispose();
        return;
      }
      void this.#onPatch(patch);
    });
    panel.webview.html = buildTeamBoardHtml(this.#effectiveState(), lang);
  }

  /** Updates the board in place when idle, or rebuilds full HTML when the language changed. */
  refresh(saved = false): void {
    if (!this.#panel) return;
    const lang = currentUiLanguage();
    const title = teamBoardPanelTitle(lang);
    const state = this.#effectiveState();
    if (lang !== this.#lang || this.#panel.title !== title) {
      this.#lang = lang;
      this.#panel.title = title;
      this.#panel.webview.html = buildTeamBoardHtml(state, lang);
      return;
    }
    void this.#panel.webview.postMessage({
      type: "updateBoard",
      bodyHtml: renderTeamBoardRootHtml(state, lang),
      customRoles: state.agentSettings.customRoles,
      fallback: state.agentSettings.fallback,
      saved,
    });
  }

  showError(message: string): void {
    if (!this.#panel) return;
    this.refresh(false);
    void this.#panel.webview.postMessage({ type: "error", message });
  }

  dispose(): void {
    this.#panel?.dispose();
    this.#panel = null;
  }
}
