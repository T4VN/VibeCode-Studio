export const ICON_NAMES = [
  "sparkle",
  "layers",
  "play",
  "bug",
  "cloudUpload",
  "key",
  "shieldCheck",
  "folder",
  "folderOpen",
  "fileCode",
  "search",
  "gitBranch",
  "gitCompare",
  "settings",
  "user",
  "terminal",
  "globe",
  "splitHorizontal",
  "panelBottom",
  "sidebarLeft",
  "sidebarRight",
  "send",
  "check",
  "alertTriangle",
  "xCircle",
  "plus",
  "trash",
  "refresh",
  "download",
  "externalLink",
  "graduationCap",
  "code",
  "chevronRight",
  "chevronDown",
  "copy",
  "smartphone",
  "monitor",
  "puzzle",
  "history",
  "eye",
  "edit",
  "stop",
  "upload",
  "rotateCcw",
  "arrowLeft",
  "arrowRight",
  "bookOpen",
  "moreVertical",
  "helpCircle",
  "chevronsUpDown",
  "fileText",
  "circle",
  "checkCircle",
  "arrowRightSmall",
  "lock",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const ICON_PATHS: Record<IconName, string> = {
  sparkle:
    '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M19 15l.9 2.1 2.1.9-2.1.9L19 21l-.9-2.1-2.1-.9 2.1-.9L19 15z"/>',
  layers:
    '<path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5L12 21l9-4.5"/>',
  play: '<polygon points="6,4 20,12 6,20"/>',
  bug: '<path d="M8 7a4 4 0 0 1 8 0v8a4 4 0 0 1-8 0V7z"/><path d="M9 3l1.5 2M15 3l-1.5 2M4 10h4M16 10h4M3 14h5M16 14h5M5 18l3-2M19 18l-3-2"/>',
  cloudUpload:
    '<path d="M16.5 17H18a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.7 7.5 4.2 4.2 0 0 0 6 15.7"/><path d="M12 12v8"/><path d="M9 15l3-3 3 3"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l9-9M17 5l2 2M14 8l2 2"/>',
  shieldCheck:
    '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z"/>',
  folderOpen:
    '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2H5l-2 8V6z"/><path d="M3 18l2-8h16l-2 8H3z"/>',
  fileCode:
    '<path d="M6 3h8l5 5v13H6V3z"/><path d="M14 3v5h5"/><path d="M10 13l-2 2 2 2M14 13l2 2-2 2"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.2-4.2"/>',
  gitBranch:
    '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="9" r="2.2"/><path d="M6 8.2v7.6M8.2 6h5a4.8 4.8 0 0 1 4.8 4.8"/>',
  gitCompare:
    '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M6 8.2V17a2 2 0 0 0 2 2h3M18 15.8V7a2 2 0 0 0-2-2h-3"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1l2.1-2.1M17 7l2.1-2.1"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  splitHorizontal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  panelBottom: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18"/>',
  sidebarLeft: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  sidebarRight: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  send: '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  check: '<path d="M5 12l4.5 4.5L19 7"/>',
  alertTriangle:
    '<path d="M12 4L3 19h18L12 4z"/><path d="M12 10v4M12 17h.01"/>',
  xCircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  refresh: '<path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/>',
  download: '<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  externalLink: '<path d="M14 4h6v6M10 14L20 4M19 13v6H5V5h6"/>',
  graduationCap:
    '<path d="M2 10l10-5 10 5-10 5-10-5z"/><path d="M6 12.5v4.5c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5"/><path d="M22 10v6"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  smartphone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  puzzle:
    '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  history:
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.8"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  upload:
    '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 20h16"/>',
  rotateCcw:
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14"/><path d="M12 5l7 7-7 7"/>',
  arrowRightSmall: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  bookOpen:
    '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2V4z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7V4z"/>',
  moreVertical:
    '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
  helpCircle:
    '<circle cx="12" cy="12" r="9"/><path d="M9.4 9a2.8 2.8 0 0 1 5.2 1.2c0 1.8-2.6 2.3-2.6 3.8"/><circle cx="12" cy="17.2" r=".6"/>',
  chevronsUpDown: '<path d="M8 9l4-4 4 4"/><path d="M8 15l4 4 4-4"/>',
  fileText:
    '<path d="M6 3h8l5 5v13H6V3z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.8-4.8"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};

export function renderIcon(name: IconName, size = 16): string {
  const path = ICON_PATHS[name] ?? ICON_PATHS.code;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export function renderFileTypeBadge(filePath: string): string {
  const ext = (filePath.split(".").pop() ?? "txt").toUpperCase();
  const label = ext.length > 4 ? ext.slice(0, 4) : ext;
  const palette: Record<string, string> = {
    HTML: "#e34c26",
    CSS: "#264de4",
    TS: "#3178c6",
    JS: "#f0db4f",
    JSON: "#eab308",
    MD: "#60a5fa",
    SVG: "#fb923c",
    XML: "#34d399",
  };
  const color = palette[label] ?? "#94a3b8";
  return `<span class="vb-file-badge" style="--vb-badge-color:${color};">${label}</span>`;
}
