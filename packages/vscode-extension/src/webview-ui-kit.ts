export type UiIconName =
  | "sparkle"
  | "pointer"
  | "layers"
  | "play"
  | "bug"
  | "cloud"
  | "key"
  | "settings"
  | "graduation"
  | "code"
  | "git"
  | "alert"
  | "send"
  | "check"
  | "copy"
  | "globe"
  | "plus"
  | "puzzle"
  | "user"
  | "arrowUp"
  | "stop"
  | "refresh"
  | "folder"
  | "help"
  | "history"
  | "undo"
  | "paperclip"
  | "shield"
  | "trash"
  | "image"
  | "close"
  | "minus"
  | "chevronDown"
  | "chevronRight"
  | "arrowLeft"
  | "arrowRight"
  | "arrowDown"
  | "grip"
  | "bolt"
  | "pause"
  | "activity"
  | "sun"
  | "menu";

const ICON_PATHS: Record<UiIconName, string> = {
  pointer: '<path d="M4 4l7 17 2.5-7.5L21 11z"/>',
  sparkle:
    '<path d="M12 3l1.8 4.6L18.5 9.5l-4.7 1.9L12 16l-1.8-4.6L5.5 9.5l4.7-1.9L12 3z"/><path d="M5 17l.8 2 .2.2 2 .8-2 .8-.2.2-.8 2-.8-2-.2-.2-2-.8 2-.8.2-.2.8-2z"/>',
  layers:
    '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  bug: '<rect x="8" y="6" width="8" height="12" rx="4"/><path d="M19 8l-3 2M5 8l3 2M19 16l-3-2M5 16l3-2M12 2v4M4 12h4M16 12h4"/>',
  cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  graduation:
    '<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  git: '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  puzzle: '<path d="M19.4 13H17a1 1 0 0 1-1-1V9.5a2 2 0 1 0-4 0V12a1 1 0 0 1-1 1H8.5a2 2 0 1 1 0-4H11a1 1 0 0 0 1-1V4.6a2 2 0 0 1 2-2h2.4a2 2 0 0 1 2 2V7a1 1 0 0 0 1 1h.4a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  arrowUp: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15.5 14"/>',
  undo: '<polyline points="9 14 4 9 9 4"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  paperclip: '<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  trash: '<polyline points="3 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>',
  arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  arrowRight: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  arrowDown: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
  grip: '<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>',
  bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};

export {
  escapeHtml,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  stripVibeFileBlocks,
} from "@vibecode/studio-ui";

/** The guide on the website, in the language of the page that links to it. */
export const guideUrl = (en: boolean): string => `https://vibecode.t4vn.com/${en ? "en/" : ""}guide`;

export function svgIcon(name: UiIconName, size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

/** Vibecode Studio's own green, for dark themes first and then for light ones. */
const APP_COLORS_CSS = `
    :root {
      color-scheme: light dark;
      --vb-bg: var(--vscode-sideBar-background, #202020);
      --vb-rail: #272b2a;
      --vb-surface: #252826;
      --vb-surface-soft: #202321;
      --vb-field: #161717;
      --vb-code: #141716;
      --vb-hover: rgba(255, 255, 255, 0.06);
      --vb-border: #2b2f30;
      --vb-border-strong: #3a4244;
      --vb-accent: #1d7d4f;
      --vb-accent-hover: #176841;
      --vb-accent-line: var(--vb-accent);
      --vb-on-accent: #ffffff;
      --vb-accent-text: #4cc38a;
      --vb-accent-strong: #4cc38a;
      --vb-accent-soft: rgba(29, 125, 79, 0.2);
      --vb-accent-border: rgba(76, 195, 138, 0.42);
      --vb-text: var(--vscode-foreground, #d3dad6);
      --vb-bright: #f2f5f3;
      --vb-muted: #a1a1aa;
      --vb-ok: #3fb950;
      --vb-ok-soft: rgba(63, 185, 80, 0.16);
      --vb-warn: #e3b341;
      --vb-danger: #ff7b72;
      --vb-danger-soft: rgba(248, 81, 73, 0.14);
      --vb-danger-border: rgba(248, 81, 73, 0.45);
      --vb-focus: #38a872;
      --vb-shadow: rgba(0, 0, 0, 0.28);
      --vb-backdrop: rgba(0, 0, 0, 0.52);
    }
    body.vscode-light, body.vscode-high-contrast-light {
      --vb-bg: var(--vscode-sideBar-background, #ffffff);
      --vb-rail: #d3dfd9;
      --vb-surface: #ffffff;
      --vb-surface-soft: #f3f8f5;
      --vb-field: #ffffff;
      --vb-code: #f3f8f5;
      --vb-hover: rgba(24, 111, 71, 0.08);
      --vb-border: #c9ded3;
      --vb-border-strong: #b4d1c2;
      --vb-accent: #186f47;
      --vb-accent-hover: #135939;
      --vb-accent-text: #186f47;
      --vb-accent-strong: #135939;
      --vb-accent-soft: rgba(24, 111, 71, 0.12);
      --vb-accent-border: rgba(24, 111, 71, 0.34);
      --vb-text: #2f3834;
      --vb-bright: #14241c;
      --vb-muted: #52635b;
      --vb-ok: #116329;
      --vb-ok-soft: rgba(17, 99, 41, 0.11);
      --vb-warn: #7d5700;
      --vb-danger: #c4291c;
      --vb-danger-soft: rgba(196, 41, 28, 0.10);
      --vb-danger-border: rgba(196, 41, 28, 0.42);
      --vb-focus: #186f47;
      --vb-shadow: rgba(20, 64, 43, 0.12);
      --vb-backdrop: rgba(16, 36, 26, 0.36);
    }`;

/** The same rules for both sets of colours. */
const SHARED_CSS = `
    :where(button, input, select, textarea, summary, [tabindex="0"]):focus-visible {
      outline: 2px solid var(--vb-focus);
      outline-offset: 2px;
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }`;

/** In VS Code and other editors, every colour comes from the theme the user picked there. */
const THEME_COLORS_CSS = `
    :root {
      color-scheme: light dark;
      --vb-bg: var(--vscode-sideBar-background);
      --vb-rail: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
      --vb-surface: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      --vb-surface-soft: color-mix(in srgb, var(--vscode-foreground) 5%, transparent);
      --vb-field: var(--vscode-input-background);
      --vb-code: var(--vscode-textCodeBlock-background, var(--vb-surface-soft));
      --vb-hover: var(--vscode-toolbar-hoverBackground, var(--vb-surface-soft));
      --vb-border: var(--vscode-contrastBorder, color-mix(in srgb, var(--vscode-foreground) 14%, transparent));
      --vb-border-strong: var(--vscode-contrastBorder, color-mix(in srgb, var(--vscode-foreground) 26%, transparent));
      --vb-accent: var(--vscode-button-background);
      --vb-accent-hover: var(--vscode-button-hoverBackground, var(--vb-accent));
      --vb-accent-line: var(--vscode-button-border, var(--vb-accent));
      --vb-on-accent: var(--vscode-button-foreground);
      --vb-accent-text: var(--vscode-textLink-foreground);
      --vb-accent-border: var(--vscode-focusBorder);
      --vb-accent-soft: color-mix(in srgb, var(--vb-accent) 12%, transparent);
      --vb-accent-strong: var(--vscode-textLink-foreground);
      --vb-text: var(--vscode-foreground);
      --vb-bright: var(--vscode-foreground);
      --vb-muted: var(--vscode-descriptionForeground);
      --vb-ok: var(--vscode-testing-iconPassed);
      --vb-ok-soft: color-mix(in srgb, var(--vb-ok) 16%, transparent);
      --vb-warn: var(--vscode-editorWarning-foreground);
      --vb-danger: var(--vscode-errorForeground);
      --vb-danger-soft: color-mix(in srgb, var(--vb-danger) 14%, transparent);
      --vb-danger-border: color-mix(in srgb, var(--vb-danger) 45%, transparent);
      --vb-focus: var(--vscode-focusBorder);
      --vb-shadow: var(--vscode-widget-shadow, transparent);
      --vb-backdrop: color-mix(in srgb, var(--vscode-foreground) 32%, transparent);
    }`;

let inVibecodeStudio = false;

/** Called once on start with `vscode.env.appName`. */
export function setHostApp(appName: string): void {
  inVibecodeStudio = appName === "Vibecode Studio";
}

/** The colours of our pages. Put it at the start of a page's style. */
export function pageColorsCss(): string {
  return (inVibecodeStudio ? APP_COLORS_CSS : THEME_COLORS_CSS) + SHARED_CSS;
}
