export const BOARD_STYLES = `
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--vscode-editor-background, var(--vb-bg));
    color: var(--vb-text);
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
    font-size: 13px;
    line-height: 1.45;
  }
  .board-backdrop {
    min-height: 100vh;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    background: radial-gradient(ellipse 460px 180px at 50% 0%, var(--vb-accent-soft), transparent);
  }
  .board-shell {
    width: 100%;
    max-width: none;
    flex: 1;
    background: transparent;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    padding: 14px 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .tb-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--vb-border);
  }
  .tb-title-group { display: flex; flex-direction: column; gap: 2px; }
  .tb-title { margin: 0; font-size: 17px; font-weight: 700; color: var(--vb-bright); }
  .tb-sub { font-size: 12.5px; color: var(--vb-muted); }
  .tb-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .tb-status {
    font-size: 12px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--vb-ok-soft);
    color: var(--vb-ok);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .tb-status[hidden], .tb-error[hidden] { display: none; }
  .tb-error {
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--vb-danger-soft);
    border: 1px solid var(--vb-danger-border);
    color: var(--vb-danger);
    font-size: 12.5px;
  }
  .tb-btn, .vb-btn-primary {
    min-height: 30px;
    padding: 5px 12px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface-soft);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  .tb-btn svg, .vb-btn-primary svg, .tb-chip svg, .tb-btn-xs svg, .tb-seg-btn svg { flex-shrink: 0; }
  .tb-inspector-links .tb-btn { white-space: normal; text-align: left; }
  .tb-btn:hover { background: var(--vb-hover); border-color: var(--vb-accent-border); }
  .vb-btn-primary {
    background: var(--vb-accent);
    border-color: var(--vb-accent-line);
    color: var(--vb-on-accent);
    font-weight: 600;
  }
  .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
  .tb-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
  }
  .tb-toolbar-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-tray {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
  }
  .tb-tray-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-tray-label { font-size: 12px; font-weight: 600; color: var(--vb-bright); margin-right: 4px; white-space: nowrap; }
  .tb-chip {
    min-height: 27px;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12px;
    cursor: grab;
    touch-action: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .tb-chip:hover { border-color: var(--vb-accent-border); background: var(--vb-hover); }
  .tb-chip.is-added { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-accent-text); }
  .tb-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    flex: 1;
  }
  @media (max-width: 899px) {
    .tb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 519px) {
    .tb-grid { grid-template-columns: 1fr; }
  }
  .tb-col {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 11px;
    border-radius: 11px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
    min-width: 0;
  }
  .tb-col-title { font-size: 13px; font-weight: 700; color: var(--vb-bright); }
  .tb-seat {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px 9px;
    border-radius: 9px;
    background: var(--vb-surface);
    border: 1px dashed var(--vb-border-strong);
  }
  .tb-seat.is-dim { opacity: 0.58; }
  .tb-seat-head { display: flex; flex-direction: column; gap: 1px; }
  .tb-seat-label { font-size: 12px; font-weight: 600; color: var(--vb-bright); }
  .tb-meeting-tag { font-size: 11.5px; color: var(--vb-accent-text); white-space: nowrap; }
  .tb-select, .tb-input, .tb-textarea {
    width: 100%;
    min-height: 30px;
    padding: 4px 7px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
  }
  .tb-textarea { resize: vertical; min-height: 68px; }
  .tb-native-select { display: none; }
  .tb-combo { position: relative; width: 100%; }
  .tb-combo.is-inline { width: auto; min-width: 210px; max-width: 100%; }
  .tb-combo-btn {
    width: 100%;
    min-height: 32px;
    padding: 5px 10px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-align: left;
    cursor: pointer;
  }
  .tb-combo-btn:hover { border-color: var(--vb-accent-border); }
  .tb-combo-label { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb-combo-caret { flex: none; color: var(--vb-muted); display: inline-flex; align-items: center; }
  .tb-combo-pop {
    margin: 0;
    padding: 0;
    flex-direction: column;
    border: 1px solid var(--vb-border-strong);
    border-radius: 10px;
    background: var(--vb-surface);
    color: var(--vb-text);
    box-shadow: 0 12px 32px var(--vb-shadow);
    width: min(360px, calc(100vw - 24px));
    max-height: min(360px, 65vh);
    overflow: hidden;
    overscroll-behavior: contain;
  }
  .tb-combo-pop:popover-open, .tb-combo-pop[open] { display: flex; flex-direction: column; position: fixed; }
  .tb-combo-search-wrap {
    padding: 8px;
    border-bottom: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
  }
  .tb-combo-search {
    width: 100%;
    min-height: 30px;
    padding: 5px 9px;
    border-radius: 7px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-field);
    color: var(--vb-bright);
    font: inherit;
    font-size: 12.5px;
  }
  .tb-combo-list {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tb-combo-sep { height: 1px; margin: 4px 6px; background: var(--vb-border); }
  .tb-combo-opt {
    width: 100%;
    min-height: 30px;
    padding: 5px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--vb-text);
    font: inherit;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    cursor: pointer;
  }
  .tb-combo-opt[hidden], .tb-combo-sep[hidden], .tb-combo-empty[hidden] { display: none; }
  .tb-combo-opt:hover, .tb-combo-opt.is-active { background: var(--vb-hover); color: var(--vb-bright); }
  .tb-combo-opt[aria-selected="true"] {
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    font-weight: 600;
  }
  .tb-combo-check { width: 14px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--vb-accent-text); font-weight: 700; }
  .tb-combo-opt-text { min-width: 0; flex: 1; overflow-wrap: break-word; word-break: normal; }
  .tb-combo-empty { padding: 12px; text-align: center; font-size: 12px; color: var(--vb-muted); }
  .tb-toggle {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 12px;
    color: var(--vb-text);
    cursor: pointer;
  }
  .tb-toggle input { margin-top: 2px; accent-color: var(--vb-accent); }
  .tb-dropzone {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: 9px;
    border: 1px dashed var(--vb-border-strong);
    background: var(--vb-surface);
    min-height: 74px;
  }
  .tb-seat.is-drop-target, .tb-dropzone.is-drop-target, .tb-fallback-bar.is-drop-target {
    border-style: solid;
    border-color: var(--vb-accent-border);
    background: var(--vb-accent-soft);
  }
  .tb-zone-label {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--vb-muted);
  }
  .tb-empty-zone { font-size: 11.5px; color: var(--vb-muted); padding: 6px 2px; }
  .tb-role-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 7px 8px;
    border-radius: 8px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
  }
  .tb-role-card.is-off { opacity: 0.6; }
  .tb-role-head { display: flex; align-items: flex-start; gap: 6px; }
  .tb-grip {
    cursor: grab;
    touch-action: none;
    color: var(--vb-muted);
    user-select: none;
    padding: 0 2px;
    display: inline-flex;
    align-items: center;
  }
  .tb-role-meta { min-width: 0; flex: 1; }
  .tb-role-name { font-size: 12.5px; font-weight: 600; color: var(--vb-bright); overflow-wrap: break-word; word-break: normal; }
  .tb-role-sub { font-size: 11.5px; color: var(--vb-muted); }
  .tb-badge { color: var(--vb-accent-text); font-weight: 600; white-space: nowrap; }
  .tb-role-note { font-size: 11.5px; color: var(--vb-muted); overflow-wrap: break-word; word-break: normal; }
  .tb-role-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
  .tb-btn-xs {
    min-height: 28px;
    min-width: 28px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface);
    color: var(--vb-text);
    font: inherit;
    font-size: 11.5px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    white-space: nowrap;
  }
  .tb-btn-remove { margin-left: auto; }
  .tb-btn-remove:hover:not(:disabled) {
    border-color: var(--vb-danger-border);
    color: var(--vb-danger);
    background: var(--vb-danger-soft);
  }
  .tb-btn-xs:hover:not(:disabled) { border-color: var(--vb-accent-border); color: var(--vb-bright); }
  .tb-btn-xs:disabled { opacity: 0.4; cursor: default; }
  .tb-fallback-bar {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--vb-surface-soft);
    border: 1px dashed var(--vb-border-strong);
  }
  .tb-fallback-list { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tb-fallback-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border-radius: 8px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    font-size: 12px;
  }
  .tb-muted { font-size: 12px; color: var(--vb-muted); }
  .tb-ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 9999;
    pointer-events: none;
    padding: 5px 10px;
    border-radius: 999px;
    background: var(--vb-accent);
    color: var(--vb-on-accent);
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 8px 20px var(--vb-shadow);
  }
  dialog.tb-dialog {
    width: min(440px, calc(100vw - 32px));
    padding: 16px 18px;
    border-radius: 12px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    box-shadow: 0 16px 40px var(--vb-shadow);
  }
  dialog.tb-dialog::backdrop { background: var(--vb-backdrop); }
  .tb-dialog-form { display: flex; flex-direction: column; gap: 10px; }
  .tb-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .tb-mode-switch {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 8px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface-soft);
    gap: 2px;
  }
  .tb-seg-btn {
    min-height: 26px;
    padding: 4px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--vb-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .tb-seg-btn:hover { color: var(--vb-bright); background: var(--vb-hover); }
  .tb-seg-btn.is-on {
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    box-shadow: inset 0 0 0 1px var(--vb-accent-border);
  }
  .tb-btn.is-live-btn {
    border-color: var(--vb-accent-border);
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
  }
  .tb-live-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 9px;
    border: 1px solid var(--vb-accent-border);
    background: var(--vb-accent-soft);
    color: var(--vb-bright);
    font-size: 12.5px;
  }
  .tb-live-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--vb-accent);
    animation: vbFlowPulse 1.6s ease-in-out infinite;
  }
  .tb-live-dot.is-paused { background: var(--vb-warn); animation: none; }
  .tb-live-link { margin-left: auto; }
  .tb-flow-layout {
    display: flex;
    align-items: stretch;
    gap: 12px;
    min-height: 440px;
    flex: 1;
  }
  .tb-flow-main {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .tb-flow-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 9px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
  }
  .tb-flow-hint { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--vb-muted); }
  .tb-flow-zoom { display: inline-flex; align-items: center; gap: 4px; }
  .tb-btn-xs.is-zoom-on {
    border-color: var(--vb-accent-border);
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    font-weight: 600;
  }
  .tb-flow-viewport {
    position: relative;
    flex: 1;
    min-height: 390px;
    overflow: auto;
    border-radius: 11px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
    cursor: grab;
  }
  .tb-flow-viewport.is-panning { cursor: grabbing; user-select: none; }
  .tb-flow-canvas {
    position: relative;
    width: 1580px;
    height: 410px;
    transform-origin: 0 0;
  }
  .tb-flow-wires {
    position: absolute;
    inset: 0;
    width: 1580px;
    height: 410px;
    pointer-events: none;
  }
  .tb-flow-wire {
    fill: none;
    stroke: var(--vb-border-strong);
    stroke-width: 2;
  }
  .tb-flow-wire.is-dashed { stroke-dasharray: 6 5; }
  .tb-flow-wire.is-feedback { stroke: var(--vb-muted); opacity: 0.65; }
  .tb-flow-wire.is-done-wire { stroke: var(--vb-ok); }
  .tb-flow-wire.is-live-wire {
    stroke: var(--vb-accent);
    stroke-width: 2.6;
    stroke-dasharray: 8 5;
    animation: vbWireFlow 1.2s linear infinite;
  }
  .tb-flow-tether {
    stroke: var(--vb-border-strong);
    stroke-width: 1.4;
    stroke-dasharray: 3 4;
  }
  .tb-flow-node {
    position: absolute;
    min-height: 92px;
    padding: 9px 10px;
    border-radius: 11px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    font: inherit;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 4px;
    box-shadow: 0 4px 14px var(--vb-shadow);
  }
  .tb-flow-node:hover, .tb-flow-node.is-selected {
    border-color: var(--vb-accent-border);
    background: var(--vb-hover);
  }
  .tb-flow-node.is-selected {
    box-shadow: 0 0 0 2px var(--vb-accent-border), 0 6px 18px var(--vb-shadow);
  }
  .tb-flow-node.is-drop-target, .tb-subnode.is-drop-target, .tb-subnode-stack.is-drop-target {
    border-style: solid;
    border-color: var(--vb-accent);
    background: var(--vb-accent-soft);
  }
  .tb-flow-node.is-ghost-branch {
    min-height: 84px;
    border-style: dashed;
    background: var(--vb-surface-soft);
    opacity: 0.78;
  }
  .tb-flow-node.is-live-running {
    border: 2px solid var(--vb-accent);
    background: var(--vb-accent-soft);
    animation: vbFlowPulse 1.8s ease-in-out infinite;
  }
  .tb-flow-node.is-live-paused {
    border: 2px solid var(--vb-warn);
  }
  .tb-flow-node.is-live-done {
    border-color: var(--vb-ok);
  }
  .tb-flow-node.is-live-warn {
    border-color: var(--vb-warn);
  }
  .tb-flow-node-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    width: 100%;
  }
  .tb-flow-icon { color: var(--vb-accent-text); display: inline-flex; align-items: center; }
  .tb-flow-step { font-size: 10.5px; color: var(--vb-muted); font-weight: 600; white-space: nowrap; flex-shrink: 0; }
  .tb-flow-pill {
    font-size: 10.5px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    font-weight: 600;
    max-width: 124px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tb-flow-title { font-size: 12.5px; font-weight: 700; color: var(--vb-bright); line-height: 1.25; }
  .tb-flow-meta {
    font-size: 11px;
    color: var(--vb-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    width: 100%;
  }
  .tb-subnode-stack {
    position: absolute;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 4px;
    border-radius: 9px;
  }
  .tb-subnode {
    min-height: 26px;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px dashed var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-text);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
  }
  .tb-subnode:hover { border-color: var(--vb-accent-border); color: var(--vb-bright); }
  .tb-subnode.tb-subnode-model { position: absolute; }
  .tb-subnode.is-off { opacity: 0.58; }
  .tb-subnode-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .tb-subnode-tag { font-size: 10px; color: var(--vb-accent-text); font-weight: 600; flex: none; white-space: nowrap; }
  .tb-shield { color: var(--vb-accent-text); display: inline-flex; align-items: center; flex: none; }
  .tb-flow-fb-chain {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 7px 10px;
    border-radius: 9px;
    background: var(--vb-surface-soft);
    border: 1px dashed var(--vb-border-strong);
    font-size: 12px;
  }
  .tb-flow-fb-node {
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    color: var(--vb-bright);
    white-space: nowrap;
  }
  .tb-flow-fb-arrow { color: var(--vb-muted); display: inline-flex; align-items: center; }
  .tb-flow-fb-ask {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--vb-accent-soft);
    color: var(--vb-accent-text);
    font-weight: 600;
    white-space: nowrap;
  }
  .tb-inspector {
    width: 320px;
    flex: none;
    padding: 12px;
    border-radius: 11px;
    border: 1px solid var(--vb-border-strong);
    background: var(--vb-surface);
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-shadow: -6px 0 20px var(--vb-shadow);
  }
  .tb-inspector[hidden], .tb-inspector-section[hidden] { display: none; }
  .tb-inspector-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--vb-border);
  }
  .tb-inspector-section { display: flex; flex-direction: column; gap: 10px; }
  .tb-inspector-links { display: flex; flex-direction: column; gap: 6px; }
  :focus-visible { outline: 2px solid var(--vb-accent); outline-offset: 2px; }
  @keyframes vbFlowPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.78; }
  }
  @keyframes vbWireFlow {
    from { stroke-dashoffset: 26; }
    to { stroke-dashoffset: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tb-live-dot, .tb-flow-node.is-live-running, .tb-flow-wire.is-live-wire {
      animation: none !important;
      transition: none !important;
    }
  }
`;
