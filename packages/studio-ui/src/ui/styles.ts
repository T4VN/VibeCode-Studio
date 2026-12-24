export const STUDIO_CSS = `
.vsc-web-shell {
  --vsc-bg: #191919;
  --vsc-sidebar: #202020;
  --vsc-ai-bg: #1c1c1f;
  --vsc-activitybar: #1c1c1c;
  --vsc-titlebar: #1e1e1e;
  --vsc-statusbar: #191919;
  --vsc-tab-active: #191919;
  --vsc-tab-inactive: #1e1e1e;
  --vsc-surface: #26262b;
  --vsc-surface-soft: #212126;
  --vsc-border: rgba(255, 255, 255, 0.08);
  --vsc-border-strong: rgba(255, 255, 255, 0.13);
  --vsc-accent: #6d55e8;
  --vsc-accent-hover: #5e47db;
  --vsc-accent-text: #a394ff;
  --vsc-accent-soft: rgba(163, 148, 255, 0.16);
  --vsc-accent-border: rgba(163, 148, 255, 0.42);
  --vsc-text: #d4d4d8;
  --vsc-text-bright: #f4f4f5;
  --vsc-muted: #8e8e93;
  --vsc-hover: rgba(255, 255, 255, 0.055);
  --vsc-active-item: rgba(255, 255, 255, 0.085);
  --vsc-input-bg: #161618;
  --vsc-ok: #3fb950;
  --vsc-warn: #d29922;
  --vsc-err: #f85149;
  --vsc-font: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, system-ui, sans-serif;
  --vsc-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  font-family: var(--vsc-font);
  background: var(--vsc-bg);
  color: var(--vsc-text);
  width: 100%;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

.vsc-web-shell.light {
  --vsc-bg: #ffffff;
  --vsc-sidebar: #f6f6f7;
  --vsc-ai-bg: #f8f8fa;
  --vsc-activitybar: #efefef;
  --vsc-titlebar: #f2f2f4;
  --vsc-statusbar: #f6f6f7;
  --vsc-tab-active: #ffffff;
  --vsc-tab-inactive: #f2f2f4;
  --vsc-surface: #ffffff;
  --vsc-surface-soft: #f3f3f6;
  --vsc-border: rgba(15, 23, 42, 0.09);
  --vsc-border-strong: rgba(15, 23, 42, 0.16);
  --vsc-accent: #5e47db;
  --vsc-accent-hover: #4a35bd;
  --vsc-accent-text: #5e47db;
  --vsc-accent-soft: rgba(94, 71, 219, 0.12);
  --vsc-accent-border: rgba(94, 71, 219, 0.36);
  --vsc-text: #27272a;
  --vsc-text-bright: #09090b;
  --vsc-muted: #71717a;
  --vsc-hover: rgba(15, 23, 42, 0.05);
  --vsc-active-item: rgba(15, 23, 42, 0.075);
  --vsc-input-bg: #ffffff;
}

.vsc-web-shell ::-webkit-scrollbar { width: 6px; height: 6px; }
.vsc-web-shell ::-webkit-scrollbar-track { background: transparent; }
.vsc-web-shell ::-webkit-scrollbar-thumb { background: rgba(161, 161, 170, 0.2); border-radius: 999px; }
.vsc-web-shell ::-webkit-scrollbar-thumb:hover { background: rgba(161, 161, 170, 0.38); }

* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow-x: hidden; }

/* Unified Minimal Top Bar + Integrated Tab Strip (38px - Obsidian / Antidian style) */
.vsc-titlebar {
  height: 38px;
  flex: 0 0 38px;
  background: var(--vsc-titlebar);
  border-bottom: 1px solid var(--vsc-border);
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  padding: 0;
  font-size: .78rem;
  user-select: none;
}

.vsc-title-left {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 0 8px;
  flex: 0 0 auto;
  border-right: 1px solid var(--vsc-border);
  min-width: 0;
}

.vsc-top-tabs-zone {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  padding-right: 6px;
}

.vsc-tabs {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: flex-end;
  overflow-x: auto;
  padding: 4px 6px 0;
  gap: 2px;
}
.vsc-tabs::-webkit-scrollbar { height: 0; }

.vsc-tab {
  height: 33px;
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  padding: 0 .72rem;
  font-size: .77rem;
  font-weight: 500;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 7px 7px 0 0;
  background: transparent;
  color: var(--vsc-muted);
  cursor: pointer;
  white-space: nowrap;
  transition: color .12s ease, background .12s ease;
}
.vsc-tab:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-tab.active {
  background: var(--vsc-tab-active);
  color: var(--vsc-text-bright);
  border-color: var(--vsc-border);
  position: relative;
}
.vsc-tab.active::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--vsc-tab-active);
}
.vsc-tab-close {
  border: 0;
  background: transparent;
  color: inherit;
  opacity: .55;
  cursor: pointer;
  padding: 0 2px;
  font-size: .9rem;
  line-height: 1;
  border-radius: 4px;
}
.vsc-tab-close:hover { opacity: 1; background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-tab-add {
  align-self: center;
  margin-left: 2px;
}

.vsc-top-center-tools {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: 0 0 auto;
}

.vsc-title-right {
  display: flex;
  align-items: center;
  gap: .38rem;
  padding: 0 10px;
  flex: 0 0 auto;
  border-left: 1px solid var(--vsc-border);
  min-width: 0;
}

.vsc-menu-wrap { position: relative; display: inline-flex; align-items: center; }
.vsc-menu-btn {
  font-family: var(--vsc-font);
  font-size: .74rem;
  padding: .2rem .42rem;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--vsc-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.vsc-menu-btn:hover, .vsc-menu-btn.open { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-menu-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  min-width: 220px;
  background: var(--vsc-surface);
  border: 1px solid var(--vsc-border-strong);
  border-radius: 8px;
  padding: 4px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, .55);
  z-index: 80;
}
.vsc-menu-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: .38rem .6rem;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--vsc-text);
  font-family: var(--vsc-font);
  font-size: .75rem;
  text-align: left;
  cursor: pointer;
}
.vsc-menu-item:hover { background: var(--vsc-accent); color: #fff; }
.vsc-menu-kbd { font-size: .68rem; opacity: .7; }

/* Common Controls */
.vsc-segmented {
  display: inline-flex;
  align-items: center;
  background: var(--vsc-surface-soft);
  border: 1px solid var(--vsc-border);
  border-radius: 7px;
  padding: 2px;
  gap: 2px;
}
.vsc-seg-btn {
  display: inline-flex;
  align-items: center;
  gap: .3rem;
  border: 0;
  border-radius: 5px;
  padding: .2rem .52rem;
  font-family: var(--vsc-font);
  font-size: .72rem;
  font-weight: 500;
  background: transparent;
  color: var(--vsc-muted);
  cursor: pointer;
  white-space: nowrap;
  transition: background .12s ease, color .12s ease;
}
.vsc-seg-btn:hover { color: var(--vsc-text-bright); }
.vsc-seg-btn.active {
  background: var(--vsc-surface);
  color: var(--vsc-text-bright);
  box-shadow: 0 1px 2px rgba(0, 0, 0, .28);
}
.vsc-seg-btn.accent-active {
  background: var(--vsc-accent);
  color: #fff;
}

.vsc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .32rem;
  font-family: var(--vsc-font);
  font-size: .73rem;
  font-weight: 500;
  padding: .26rem .58rem;
  border-radius: 6px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-surface);
  color: var(--vsc-text);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color .12s ease, background .12s ease, color .12s ease;
}
.vsc-btn:hover:not(:disabled) { background: var(--vsc-hover); border-color: var(--vsc-border-strong); color: var(--vsc-text-bright); }
.vsc-btn:disabled { opacity: .42; cursor: not-allowed; }
.vsc-btn-primary {
  background: var(--vsc-accent);
  border-color: var(--vsc-accent);
  color: #fff;
  font-weight: 600;
}
.vsc-btn-primary:hover:not(:disabled) { background: var(--vsc-accent-hover); border-color: var(--vsc-accent-hover); color: #fff; }
.vsc-btn-sm { font-size: .71rem; padding: .18rem .46rem; border-radius: 5px; }

.vsc-btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-muted);
  cursor: pointer;
  transition: background .12s ease, color .12s ease;
}
.vsc-btn-icon:hover, .vsc-btn-icon.active { background: var(--vsc-hover); color: var(--vsc-text-bright); }

/* 3-Column Workbench */
.vsc-workbench { flex: 1 1 auto; display: flex; min-height: 0; min-width: 0; }

/* Slim Monochrome Left Ribbon (38px - Obsidian style) */
.vsc-activity {
  width: 38px;
  flex: 0 0 38px;
  background: var(--vsc-activitybar);
  border-right: 1px solid var(--vsc-border);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 6px 0;
}
.vsc-activity-group { display: flex; flex-direction: column; width: 100%; align-items: center; gap: 4px; }
.vsc-act-btn {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  transition: background .12s ease, color .12s ease;
}
.vsc-act-btn:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-act-btn.active { background: var(--vsc-active-item); color: var(--vsc-text-bright); }
.vsc-act-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--vsc-accent);
}
.vsc-act-dot.ok { background: var(--vsc-ok); }

/* Primary Vault / File Sidebar (230px) */
.vsc-sidebar {
  width: 230px;
  flex: 0 0 230px;
  background: var(--vsc-sidebar);
  border-right: 1px solid var(--vsc-border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.vsc-sidebar.collapsed { display: none; }

.vsc-vault-toolbar {
  height: 34px;
  flex: 0 0 34px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border-bottom: 1px solid transparent;
}
.vsc-side-header {
  height: 34px;
  flex: 0 0 34px;
  padding: 0 .75rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: .72rem;
  font-weight: 600;
  color: var(--vsc-muted);
  border-bottom: 1px solid var(--vsc-border);
}
.vsc-side-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: .25rem .55rem .65rem;
  font-size: .8rem;
}
.vsc-side-section-title {
  font-size: .68rem;
  font-weight: 600;
  color: var(--vsc-muted);
  padding: .55rem .45rem .22rem;
  letter-spacing: .02em;
}
.vsc-tree-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .3rem;
  padding: .32rem .5rem;
  margin-bottom: 1px;
  border-radius: 6px;
  cursor: pointer;
  font-size: .8rem;
  color: var(--vsc-text);
  transition: background .1s ease, color .1s ease;
}
.vsc-tree-node:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-tree-node.active {
  background: var(--vsc-active-item);
  color: var(--vsc-text-bright);
  font-weight: 500;
}
.vsc-tree-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: .4rem;
}
.vsc-tree-chevron { color: var(--vsc-muted); display: inline-flex; align-items: center; }
.vsc-tree-tools { display: none; gap: 2px; }
.vsc-tree-node:hover .vsc-tree-tools { display: flex; }

/* Pinned Bottom Vault Bar (demo-vault + ? + settings) */
.vsc-vault-footer {
  height: 36px;
  flex: 0 0 36px;
  padding: 0 8px;
  border-top: 1px solid var(--vsc-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: .76rem;
  color: var(--vsc-muted);
}
.vsc-vault-Switch {
  flex: 1 1 auto;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-text);
  font-family: var(--vsc-font);
  font-size: .76rem;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
}
.vsc-vault-Switch:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-vault-Switch span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* File Type Badge (subtle monochrome/tinted) */
.vb-file-badge {
  font-size: .61rem;
  font-weight: 600;
  padding: .06rem .3rem;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--vb-badge-color) 32%, transparent);
  color: var(--vb-badge-color);
  background: color-mix(in srgb, var(--vb-badge-color) 10%, transparent);
  letter-spacing: .02em;
  flex: 0 0 auto;
}

/* Center Canvas */
.vsc-center {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--vsc-bg);
}

/* Center Breadcrumb & View Switcher Sub-Header (← → Weekly plan ... Rendered | Split | Raw) */
.vsc-subbar {
  min-height: 36px;
  flex: 0 0 auto;
  padding: 4px 12px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
  border-bottom: 1px solid var(--vsc-border);
  background: var(--vsc-bg);
}
.vsc-subbar-left {
  display: flex;
  align-items: center;
  gap: .35rem;
  min-width: 0;
  flex: 1 1 auto;
}
.vsc-crumb-title {
  font-size: .78rem;
  color: var(--vsc-muted);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 4px;
}
.vsc-route-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
}
.vsc-route-pill {
  border: 0;
  background: transparent;
  color: var(--vsc-muted);
  font-family: var(--vsc-mono);
  font-size: .7rem;
  padding: 2px 6px;
  border-radius: 5px;
  cursor: pointer;
}
.vsc-route-pill:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-route-pill.active { background: var(--vsc-active-item); color: var(--vsc-text-bright); }

.vsc-subbar-right {
  display: flex;
  align-items: center;
  gap: .4rem;
  flex-wrap: wrap;
}

.vsc-main-split { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; }
.vsc-editor-col {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}
.vsc-editor-col.hidden { display: none; }
.vsc-split-sash {
  width: 3px;
  flex: 0 0 3px;
  background: var(--vsc-border);
  cursor: col-resize;
  transition: background .12s ease;
}
.vsc-split-sash:hover, .vsc-split-sash.dragging { background: var(--vsc-accent); }
.vsc-split-sash.hidden { display: none; }

.vsc-monaco-host { flex: 1 1 auto; min-height: 0; min-width: 0; position: relative; display: flex; }
.vsc-fallback-editor {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  border: 0;
  resize: none;
  padding: 1rem 1.25rem;
  background: var(--vsc-bg);
  color: var(--vsc-text-bright);
  font-family: var(--vsc-mono);
  font-size: 13px;
  line-height: 1.6;
  outline: none;
}

/* Rendered Preview Canvas */
.vsc-preview-col {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--vsc-bg);
}
.vsc-preview-col.hidden { display: none; }
.vsc-preview-stage {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  justify-content: center;
  padding: 0;
  background: var(--vsc-bg);
  overflow: auto;
}
.vsc-preview-stage.mobile-stage {
  padding: 12px;
  background: #141416;
}
.vsc-preview-box {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: #fff;
  overflow: hidden;
  border: 0;
}
.vsc-preview-box.mobile {
  width: 390px;
  max-width: 100%;
  border-radius: 12px;
  border: 1px solid var(--vsc-border-strong);
  box-shadow: 0 16px 40px rgba(0, 0, 0, .45);
}

/* Settings & Cards */
.vsc-settings-view { flex: 1 1 auto; overflow-y: auto; padding: 1.5rem 1.75rem; max-width: 720px; }
.vsc-card {
  background: var(--vsc-surface-soft);
  border: 1px solid var(--vsc-border);
  border-radius: 10px;
  padding: .85rem 1rem;
  margin-bottom: .75rem;
}
.vsc-field { display: flex; flex-direction: column; gap: .28rem; margin-bottom: .65rem; font-size: .77rem; }
.vsc-input, .vsc-select, .vsc-textarea {
  font-family: var(--vsc-font);
  font-size: .77rem;
  padding: .38rem .58rem;
  border-radius: 7px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-input-bg);
  color: var(--vsc-text-bright);
  outline: none;
  max-width: 100%;
}
.vsc-input:focus, .vsc-select:focus, .vsc-textarea:focus { border-color: var(--vsc-accent); }

/* Bottom Panel */
.vsc-bottom-panel {
  height: 165px;
  flex: 0 0 165px;
  border-top: 1px solid var(--vsc-border);
  background: var(--vsc-bg);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.vsc-bottom-panel.collapsed { display: none; }
.vsc-panel-tabs {
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 .65rem;
  border-bottom: 1px solid var(--vsc-border);
  background: var(--vsc-sidebar);
}
.vsc-panel-tab {
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--vsc-muted);
  font-family: var(--vsc-font);
  font-size: .71rem;
  font-weight: 600;
  padding: .35rem .55rem;
  cursor: pointer;
}
.vsc-panel-tab.active { color: var(--vsc-text-bright); border-bottom-color: var(--vsc-accent-text); }
.vsc-panel-body { flex: 1 1 auto; overflow-y: auto; padding: .5rem .75rem; font-size: .75rem; line-height: 1.48; }

/* Right AI Agent Column (390px - Antidian / Cursor Agent style) */
.vsc-ai-pane {
  width: 390px;
  flex: 0 0 390px;
  background: var(--vsc-ai-bg);
  border-left: 1px solid var(--vsc-border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.vsc-ai-pane.collapsed { display: none; }

.vsc-ai-header {
  height: 36px;
  flex: 0 0 36px;
  padding: 0 10px;
  border-bottom: 1px solid var(--vsc-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.vsc-ai-task-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: .77rem;
  font-weight: 500;
  color: var(--vsc-text-bright);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vsc-ai-log {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.vsc-hero-card {
  padding: 14px;
  border-radius: 12px;
  background: var(--vsc-surface-soft);
  border: 1px solid var(--vsc-border);
}
.vsc-starter-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: .5rem;
  padding: .52rem .7rem;
  border-radius: 8px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-surface);
  color: var(--vsc-text);
  font-family: var(--vsc-font);
  font-size: .76rem;
  text-align: left;
  cursor: pointer;
  transition: border-color .12s ease, color .12s ease;
}
.vsc-starter-btn:hover { border-color: var(--vsc-accent-border); color: var(--vsc-text-bright); }

/* User Bubble & Clean Flowing Assistant Turn */
.vsc-ai-msg {
  font-size: .8rem;
  line-height: 1.56;
  word-break: break-word;
}
.vsc-ai-msg.user {
  align-self: flex-end;
  max-width: 88%;
  padding: .5rem .78rem;
  border-radius: 12px;
  background: var(--vsc-surface);
  border: 1px solid var(--vsc-border-strong);
  color: var(--vsc-text-bright);
}
.vsc-ai-msg.ai {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--vsc-text);
}

/* Violet-Bordered AI Action / Applied Edit Card */
.vsc-agent-edit-card {
  border-radius: 10px;
  border: 1px solid var(--vsc-accent-border);
  background: var(--vsc-surface-soft);
  overflow: hidden;
}
.vsc-agent-edit-head {
  padding: 7px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: .74rem;
  background: rgba(163, 148, 255, 0.08);
  border-bottom: 1px solid var(--vsc-border);
}
.vsc-agent-badge {
  font-size: .67rem;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--vsc-accent-soft);
  color: var(--vsc-accent-text);
}
.vsc-agent-edit-body {
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.vsc-agent-diff-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 7px;
  background: rgba(0, 0, 0, 0.18);
  border-left: 3px solid var(--vsc-ok);
  font-size: .75rem;
}
.vsc-diff-stat-add { color: var(--vsc-ok); font-weight: 600; font-family: var(--vsc-mono); font-size: .71rem; }
.vsc-diff-stat-del { color: var(--vsc-err); font-weight: 600; font-family: var(--vsc-mono); font-size: .71rem; }

/* Agent Step Checklist Card (✔ Read... / ✔ Update...) */
.vsc-agent-steps {
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-surface-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: .75rem;
  color: var(--vsc-muted);
}
.vsc-agent-step {
  display: flex;
  align-items: center;
  gap: 7px;
}
.vsc-agent-step.done { color: var(--vsc-text); }
.vsc-agent-step .step-icon { color: var(--vsc-muted); display: inline-flex; }
.vsc-agent-step.done .step-icon { color: var(--vsc-ok); }

/* Rich Markdown */
.vb-md-p { margin: 0 0 .45rem; }
.vb-md-p:last-child { margin-bottom: 0; }
.vb-md-h { margin: .45rem 0 .25rem; font-size: .82rem; color: var(--vsc-text-bright); }
.vb-md-list { margin: .25rem 0 .45rem; padding-left: 1.15rem; }
.vb-md-inline {
  font-family: var(--vsc-mono);
  font-size: .73rem;
  padding: .08rem .32rem;
  border-radius: 4px;
  background: var(--vsc-surface);
  color: var(--vsc-accent-text);
  text-decoration: underline;
  text-decoration-color: rgba(163, 148, 255, 0.45);
  text-underline-offset: 2px;
}
.vb-md-codeblock {
  margin: .45rem 0;
  border: 1px solid var(--vsc-border);
  border-radius: 8px;
  background: var(--vsc-input-bg);
  overflow: hidden;
}
.vb-md-codehead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: .28rem .55rem;
  background: rgba(255, 255, 255, 0.03);
  border-bottom: 1px solid var(--vsc-border);
  font-size: .68rem;
  color: var(--vsc-muted);
}
.vb-md-copy {
  border: 0;
  background: transparent;
  color: var(--vsc-accent-text);
  font-size: .68rem;
  font-weight: 600;
  cursor: pointer;
}
.vb-md-codeblock pre { margin: 0; padding: .55rem; overflow-x: auto; font-family: var(--vsc-mono); font-size: .72rem; }

/* Floating Violet-Glow Recent Changes & Undo Bar above Composer */
.vsc-changes-dock {
  margin: 0 12px 8px;
  padding: 8px 10px;
  border-radius: 11px;
  border: 1px solid var(--vsc-accent-border);
  background: var(--vsc-surface-soft);
  box-shadow: 0 0 0 1px rgba(163, 148, 255, 0.12), 0 8px 22px rgba(0, 0, 0, .28);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.vsc-changes-dock-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: .74rem;
}
.vsc-changes-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.vsc-change-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-surface);
  color: var(--vsc-text);
  font-size: .7rem;
  cursor: pointer;
}
.vsc-change-chip:hover { border-color: var(--vsc-accent-border); color: var(--vsc-text-bright); }

/* Rounded Floating Composer (Ask anything, @ to mention, / for actions) */
.vsc-composer-wrap { padding: 0 12px 10px; }
.vsc-composer-card {
  background: var(--vsc-surface);
  border: 1px solid var(--vsc-border-strong);
  border-radius: 13px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .22);
  transition: border-color .15s ease;
}
.vsc-composer-card:focus-within { border-color: var(--vsc-accent-border); }
.vsc-ctx-pills { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.vsc-ctx-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: .7rem;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--vsc-border);
  background: rgba(255, 255, 255, 0.03);
  color: var(--vsc-muted);
  cursor: pointer;
}
.vsc-ctx-pill.active {
  border-color: var(--vsc-border-strong);
  color: var(--vsc-text-bright);
  background: rgba(255, 255, 255, 0.06);
}
.vsc-composer-textarea {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--vsc-text-bright);
  font-family: var(--vsc-font);
  font-size: .8rem;
  line-height: 1.48;
  resize: none;
  outline: none;
  padding: 2px 0;
}
.vsc-composer-textarea::placeholder { color: var(--vsc-muted); }
.vsc-composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.vsc-composer-foot-left, .vsc-composer-foot-right {
  display: flex;
  align-items: center;
  gap: 4px;
}
.vsc-ghost-select {
  appearance: none;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-muted);
  font-family: var(--vsc-font);
  font-size: .73rem;
  font-weight: 500;
  padding: 3px 6px;
  cursor: pointer;
  outline: none;
}
.vsc-ghost-select:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }
.vsc-ghost-select option { background: var(--vsc-surface); color: var(--vsc-text-bright); }

.vsc-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-muted);
  font-family: var(--vsc-font);
  font-size: .73rem;
  font-weight: 500;
  padding: 3px 7px;
  cursor: pointer;
}
.vsc-mode-pill:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }

.vsc-send-circle {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  border: 0;
  background: var(--vsc-accent);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background .12s ease, transform .1s ease;
}
.vsc-send-circle:hover { background: var(--vsc-accent-hover); }
.vsc-send-circle.stop { background: var(--vsc-err); }

.vsc-color-swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--vsc-border-strong);
  border-radius: 5px;
  background: transparent;
  cursor: pointer;
}

.vsc-site-row {
  display: flex;
  flex-direction: column;
  gap: .32rem;
  padding: .5rem .55rem;
  border-radius: 7px;
  border: 1px solid var(--vsc-border);
  background: var(--vsc-input-bg);
  margin-bottom: .45rem;
}
.vsc-site-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .35rem;
}
.vsc-site-row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: .25rem;
}

/* Quiet Minimal Bottom Status Footer (24px) */
.vsc-statusbar {
  height: 24px;
  flex: 0 0 24px;
  background: var(--vsc-statusbar);
  border-top: 1px solid var(--vsc-border);
  color: var(--vsc-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  font-size: .7rem;
  overflow: hidden;
}
.vsc-status-group { display: flex; align-items: center; gap: .65rem; white-space: nowrap; }
.vsc-status-btn {
  display: inline-flex;
  align-items: center;
  gap: .28rem;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--vsc-muted);
  font-family: var(--vsc-font);
  font-size: .7rem;
  cursor: pointer;
  padding: 0 .3rem;
  height: 20px;
}
.vsc-status-btn:hover { background: var(--vsc-hover); color: var(--vsc-text-bright); }

/* Overlays */
.vsc-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, .58);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 56px;
  z-index: 90;
}
.vsc-palette {
  width: 100%;
  max-width: 560px;
  background: var(--vsc-surface);
  border: 1px solid var(--vsc-border-strong);
  border-radius: 10px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, .65);
  overflow: hidden;
}
.vsc-palette-list { max-height: 280px; overflow-y: auto; padding: 4px; }
.vsc-palette-item {
  width: 100%;
  display: flex;
  justify-content: space-between;
  padding: .42rem .65rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--vsc-text);
  font-size: .78rem;
  text-align: left;
  cursor: pointer;
}
.vsc-palette-item:hover, .vsc-palette-item.active { background: var(--vsc-accent); color: #fff; }

.vsc-gate {
  position: fixed;
  inset: 0;
  background: rgba(10, 10, 12, .75);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: 100;
}
.vsc-modal {
  width: 100%;
  max-width: 450px;
  background: var(--vsc-surface);
  border: 1px solid var(--vsc-border-strong);
  border-radius: 12px;
  padding: 1.35rem;
  box-shadow: 0 24px 60px rgba(0, 0, 0, .65);
}

:is(button, input, select, textarea, a, [tabindex]):focus-visible {
  outline: 1.5px solid var(--vsc-accent-text);
  outline-offset: -1px;
}

@media (max-width: 960px) {
  .vsc-web-shell { height: auto; min-height: 100vh; max-width: 100vw; overflow-x: hidden; overflow-y: visible; }
  .vsc-titlebar { height: auto; flex: 0 0 auto; min-height: 38px; flex-wrap: wrap; max-width: 100vw; overflow-x: hidden; padding: 4px 6px; gap: 4px; }
  .vsc-title-left, .vsc-title-right { border: 0; padding: 0 2px; flex-wrap: wrap; max-width: 100%; }
  .vsc-top-tabs-zone { order: 3; flex: 1 1 100%; max-width: 100%; border-top: 1px solid var(--vsc-border); }
  #vs-logout-btn span, #vsc-open-signin-btn span { max-width: 105px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; }
  .vsc-workbench { flex-direction: column; max-width: 100%; }
  .vsc-activity { width: 100%; height: 38px; flex: 0 0 38px; flex-direction: row; border-right: 0; border-bottom: 1px solid var(--vsc-border); padding: 0 6px; }
  .vsc-activity-group { flex-direction: row; width: auto; }
  .vsc-sidebar { width: 100%; flex: 0 0 auto; max-height: 240px; border-right: 0; border-bottom: 1px solid var(--vsc-border); }
  .vsc-main-split { flex-direction: column; min-height: 440px; }
  .vsc-split-sash { display: none; }
  .vsc-preview-col { min-height: 380px; flex: 1 1 380px; }
  .vsc-preview-stage, .vsc-preview-box, #vs-preview-host, #vs-preview-host iframe { min-height: 360px; flex: 1 1 360px; }
  .vsc-ai-pane { width: 100%; flex: 0 0 auto; border-left: 0; border-top: 1px solid var(--vsc-border); }
}

@media (max-width: 480px) {
  .vsc-menu-wrap { display: none; }
  .vsc-title-right { gap: 4px; }
}
`;
