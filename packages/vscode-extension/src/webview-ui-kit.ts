export type UiIconName =
  | "sparkle"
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
  | "help";

const ICON_PATHS: Record<UiIconName, string> = {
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
};

export {
  escapeHtml,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  stripVibeFileBlocks,
} from "@vibecode/studio-ui";

export function svgIcon(name: UiIconName, size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

/** Colours of our pages, for dark themes first and then for light ones. Put it at the start of a page's style. */
export const PAGE_COLORS_CSS = `
    :root {
      color-scheme: light dark;
      --vb-bg: var(--vscode-sideBar-background, #1c1c1f);
      --vb-surface: #26262b;
      --vb-surface-soft: #212126;
      --vb-field: #161618;
      --vb-code: #141416;
      --vb-hover: rgba(255, 255, 255, 0.06);
      --vb-border: rgba(255, 255, 255, 0.085);
      --vb-border-strong: rgba(255, 255, 255, 0.14);
      --vb-accent: #6d55e8;
      --vb-accent-hover: #5e47db;
      --vb-accent-text: #a394ff;
      --vb-accent-border: rgba(143, 124, 255, 0.45);
      --vb-accent-soft: rgba(109, 85, 232, 0.12);
      --vb-accent-strong: rgba(109, 85, 232, 0.22);
      --vb-text: var(--vscode-foreground, #d4d4d8);
      --vb-bright: #f4f4f5;
      --vb-muted: var(--vscode-descriptionForeground, #8e8e93);
      --vb-ok: #3fb950;
      --vb-ok-soft: rgba(63, 185, 80, 0.16);
      --vb-danger: #f85149;
      --vb-shadow: rgba(0, 0, 0, 0.22);
    }
    body.vscode-light, body.vscode-high-contrast-light {
      --vb-surface: #ffffff;
      --vb-surface-soft: #f6f4fe;
      --vb-field: #ffffff;
      --vb-code: #f6f4fe;
      --vb-hover: rgba(94, 71, 219, 0.08);
      --vb-border: #e4dffa;
      --vb-border-strong: #cdc5f2;
      --vb-accent: #5e47db;
      --vb-accent-hover: #4a35bd;
      --vb-accent-text: #5e47db;
      --vb-accent-border: rgba(94, 71, 219, 0.45);
      --vb-accent-soft: rgba(94, 71, 219, 0.08);
      --vb-accent-strong: rgba(94, 71, 219, 0.14);
      --vb-text: #3b3b3b;
      --vb-bright: #1f1b33;
      --vb-muted: #66637a;
      --vb-ok: #1a7f37;
      --vb-ok-soft: rgba(26, 127, 55, 0.12);
      --vb-danger: #c4291c;
      --vb-shadow: rgba(94, 71, 219, 0.12);
    }`;
