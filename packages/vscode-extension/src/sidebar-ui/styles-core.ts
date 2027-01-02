/** The look of the page: the base, the chat and the message box. */
export const SIDEBAR_CORE_STYLES = `
    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(161,161,170,0.22); border-radius: 999px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(161,161,170,0.4); }
    body {
      margin: 0;
      padding: 0;
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif);
      font-size: var(--vscode-font-size, 13px);
      color: var(--vb-text);
      background: var(--vb-bg);
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: clip;
    }
    .vb-icon-btn {
      width: 26px;
      height: 26px;
      min-width: 26px;
      min-height: 26px;
      flex-shrink: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-icon-btn:hover { background: var(--vb-hover); color: var(--vb-bright); }
    .vb-tabs {
      display: flex;
      gap: 2px;
      padding: 8px 6px;
      border-bottom: 1px solid var(--vb-border);
    }
    .vb-tab {
      flex: 1 1 0;
      min-width: 0;
      min-height: 28px;
      padding: 6px 4px;
      background: transparent;
      border: 0;
      border-radius: 999px;
      color: var(--vb-muted);
      cursor: pointer;
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    .vb-tab svg { flex-shrink: 0; }
    .vb-tab:hover { background: var(--vb-hover); color: var(--vb-bright); }
    .vb-tab.active { background: var(--vb-accent); color: var(--vb-on-accent); }
    .vb-group > summary, .vb-row-more > summary { cursor: pointer; list-style: none; }
    .vb-group > summary {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: 2px 8px;
      min-height: 32px;
    }
    .vb-group > summary::after {
      content: "";
      grid-area: 1 / 2 / 3 / 3;
      width: 7px;
      height: 7px;
      margin-right: 4px;
      border: solid var(--vb-muted);
      border-width: 0 1.5px 1.5px 0;
      transform: rotate(45deg);
    }
    .vb-group[open] > summary::after { transform: rotate(225deg); }
    .vb-group-title { font-size: 13px; font-weight: 600; color: var(--vb-bright); }
    .vb-group small { grid-column: 1; font-size: 12px; color: var(--vb-muted); overflow-wrap: break-word; word-break: normal; }
    .vb-group-body { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    .vb-task-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .vb-task-head small { font-size: 12px; color: var(--vb-muted); }
    .vb-task-bar { appearance: none; width: 100%; height: 4px; border: 0; border-radius: 999px; overflow: hidden; background: var(--vb-border); }
    .vb-task-bar::-webkit-progress-bar { background: var(--vb-border); }
    .vb-task-bar::-webkit-progress-value { background: var(--vb-accent); }
    .vb-task { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px 8px; padding: 4px 0; }
    .vb-task + .vb-task { border-top: 1px solid var(--vb-border); padding-top: 8px; }
    .vb-task-box {
      flex: none;
      width: 18px;
      height: 18px;
      margin-top: 1px;
      padding: 0;
      border: 1px solid var(--vb-border-strong);
      border-radius: 5px;
      background: transparent;
      color: var(--vb-on-accent);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-task-box[aria-checked="true"] { background: var(--vb-accent); border-color: var(--vb-accent-line); }
    .vb-task-text { flex: 1 1 130px; min-width: 0; font-size: 13px; line-height: 1.5; overflow-wrap: break-word; word-break: normal; }
    .vb-task[data-done] .vb-task-text { color: var(--vb-muted); text-decoration: line-through; }
    .vb-task-text code { font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; color: var(--vb-accent-text); }
    .vb-task-files { display: flex; flex-wrap: wrap; gap: 6px; }
    .vb-quick-card small { display: block; font-size: 12px; color: var(--vb-muted); }
    .vb-row-more { display: contents; }
    .vb-row-more[open] > summary { display: none; }
    .vb-save-bar {
      display: flex;
      flex: none;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      border-top: 1px solid var(--vb-accent-border);
      background: var(--vb-accent-soft);
      font-size: 13px;
      color: var(--vb-bright);
    }
    .vb-save-bar[hidden] { display: none; }
    .vb-save-bar > span { flex: 1; }
    .vb-more { border-top: 1px solid var(--vb-border); padding-top: 8px; }
    .vb-more > summary { cursor: pointer; font-size: 13px; color: var(--vb-accent-text); }
    .vb-more[open] > * + * { margin-top: 8px; }
    .vb-content {
      flex: 1;
      overflow-y: auto;
      padding: 12px 12px 32px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .vb-steps-card {
      padding: 9px 11px;
      border-radius: 14px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12.5px;
      color: var(--vb-muted);
    }
    .vb-step { display: flex; align-items: center; gap: 7px; }
    .vb-step.done { color: var(--vb-text); }
    .vb-step-dot { font-size: 12px; color: var(--vb-muted); }
    .vb-step-dot.ok { color: var(--vb-ok); font-weight: 700; }
    .vb-hero {
      padding: 12px;
      border-radius: 14px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vb-hero-title { font-weight: 600; font-size: 13px; color: var(--vb-bright); }
    .vb-hero-sub { font-size: 12.5px; color: var(--vb-muted); line-height: 1.48; }
    .vb-hero-sub code { color: var(--vb-accent-text); font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
    .vb-quick-list { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .vb-quick-card {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface);
      color: var(--vb-text);
      cursor: pointer;
      font-size: 13px;
      text-align: left;
    }
    .vb-quick-card:hover { border-color: var(--vb-accent-border); color: var(--vb-bright); }
    .vb-msg { font-size: 13px; line-height: 1.55; }
    .vb-msg-user {
      align-self: flex-end;
      max-width: 88%;
      padding: 8px 11px;
      border-radius: 12px;
      background: var(--vb-surface);
      border: 1px solid var(--vb-border-strong);
      color: var(--vb-bright);
      position: relative;
      padding-right: 34px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vb-msg-user .vb-rewind { position: absolute; top: 5px; right: 5px; }
    .vb-chats-btn { position: relative; margin-left: 2px; }
    .vb-dot {
      position: absolute;
      top: 3px;
      right: 3px;
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: currentColor;
    }
    .vb-status { display: inline-flex; flex: none; }
    .vb-status-seen { color: var(--vb-muted); }
    .vb-status-new { color: var(--vb-accent-text); }
    .vb-status-running { color: var(--vb-text); }
    .vb-status-asks { color: var(--vb-warn); }
    .vb-status-failed { color: var(--vb-danger); }
    .vb-menu-item[aria-current] { background: var(--vb-accent-soft); }
    .vb-status-running svg { animation: vb-turn 1.4s linear infinite; }
    @keyframes vb-turn { to { transform: rotate(360deg); } }
    .vb-chat-tabs {
      display: flex;
      gap: 6px;
      flex: 1;
      min-width: 0;
      padding: 7px 10px 0;
      scroll-padding: 0 10px;
      overflow-x: auto;
      scrollbar-width: none;
      border-right: 1px solid var(--vb-border);
    }
    .vb-chat-bar {
      display: flex;
      flex: none;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 0;
      background: var(--vb-rail);
    }
    a.vb-btn, a.vb-btn-sm { text-decoration: none; }
    .vb-page-bar {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: space-between;
      padding: 7px 12px;
      border-bottom: 1px solid var(--vb-border);
      color: var(--vb-bright);
    }
    /* The open chat joins the page below it, like the chosen item of the activity bar. */
    .vb-chat-tab {
      position: relative;
      display: flex;
      flex: 0 0 auto;
      align-items: center;
      min-height: 38px;
      max-width: min(168px, 80%);
      border-radius: 12px 12px 0 0;
    }
    .vb-chat-tab:not([data-current]):hover { background: var(--vb-hover); }
    .vb-chat-tab[data-current] { background: var(--vb-bg); }
    .vb-chat-tab[data-current] b { color: var(--vb-accent-text); font-weight: 600; }
    .vb-chat-tab[data-current]::before, .vb-chat-tab[data-current]::after {
      content: "";
      position: absolute;
      bottom: 0;
      width: 10px;
      height: 10px;
      pointer-events: none;
    }
    .vb-chat-tab[data-current]::before { right: 100%; background: radial-gradient(circle at 0 0, transparent 9.5px, var(--vb-bg) 10px); }
    .vb-chat-tab[data-current]::after { left: 100%; background: radial-gradient(circle at 100% 0, transparent 9.5px, var(--vb-bg) 10px); }
    .vb-chat-tab-open {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 6px;
      min-width: 0;
      padding: 4px 8px;
      background: none;
      border: 0;
      color: var(--vb-text);
      cursor: pointer;
      font: inherit;
      text-align: left;
    }
    .vb-chat-tab-open > span:last-child { display: grid; min-width: 0; line-height: 1.3; }
    .vb-chat-tab b { overflow: hidden; font-size: 12px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
    .vb-chat-tab small { font-size: 11px; white-space: nowrap; }
    .vb-chat-tab .vb-pill-x { margin: 0 4px 0 2px; }
    .vb-chat-row { display: flex; align-items: center; gap: 2px; }
    .vb-chat-row .vb-menu-item { flex: 1; min-width: 0; }
    .vb-chat-name { min-width: 0; }
    .vb-chat-name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-msg-assistant, .vb-msg-system {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vb-edit-card {
      border-radius: 14px;
      border: 1px solid var(--vb-accent-border);
      background: var(--vb-surface-soft);
      overflow: hidden;
    }
    .vb-edit-head {
      padding: 7px 10px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 12.5px;
      background: var(--vb-accent-soft);
      border-bottom: 1px solid var(--vb-border);
    }
    .vb-accent-tag {
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      flex-shrink: 0;
      font-size: 12px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--vb-accent-soft);
      color: var(--vb-accent-strong);
    }
    .vb-edit-body {
      padding: 7px 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vb-plain-body { white-space: pre-wrap; word-break: break-word; line-height: 1.5; font-size: 13px; }
    .vb-md-p { margin: 0 0 6px; line-height: 1.52; font-size: 13px; }
    .vb-md-p:last-child { margin-bottom: 0; }
    .vb-md-h, .vb-md-h4 { margin: 6px 0 4px; font-size: 13px; font-weight: 600; color: var(--vb-bright); }
    .vb-md-list { margin: 4px 0 6px; padding-left: 16px; font-size: 13px; line-height: 1.5; }
    .vb-md-inline, .vb-inline-code {
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--vb-surface);
      color: var(--vb-accent-text);
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px;
    }
    .vb-md-codeblock {
      margin: 6px 0;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--vb-border);
      background: var(--vb-code);
    }
    .vb-md-codehead {
      padding: 4px 8px;
      font-size: 12px;
      text-transform: uppercase;
      color: var(--vb-muted);
      background: var(--vb-hover);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .vb-md-copy, .vb-copy-btn {
      min-height: 24px;
      min-width: 24px;
      padding: 2px 6px;
      border-radius: 4px;
      background: transparent;
      border: 0;
      color: var(--vb-accent-text);
      cursor: pointer;
      font-size: 12px;
      font-weight: 600;
    }
    .vb-md-codeblock pre {
      margin: 0;
      padding: 8px;
      overflow-x: auto;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px;
      line-height: 1.45;
    }
    .vb-file-card {
      padding: 6px 8px;
      border-radius: 7px;
      background: var(--vb-field);
      border-left: 3px solid var(--vb-ok);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    /* In a narrow panel the buttons go below, so that the file name stays readable. */
    .vb-file-info { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; flex: 1 1 170px; }
    .vb-file-badge, .vb-ftype {
      font-size: 11px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--vb-border-strong);
      flex-shrink: 0;
    }
    .vb-file-path {
      display: flex;
      flex-direction: column;
      min-width: 0;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px;
      line-height: 1.3;
    }
    .vb-file-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--vb-bright);
    }
    .vb-file-dir {
      color: var(--vb-muted);
      font-size: 11px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-file-tag { flex-shrink: 0; white-space: nowrap; }
    .vb-file-actions { display: flex; flex-wrap: wrap; gap: 4px; flex-shrink: 0; max-width: 100%; }
    .vb-btn, .vb-btn-sm {
      min-width: 26px;
      min-height: 26px;
      max-width: 100%;
      border: 1px solid var(--vb-border);
      border-radius: 6px;
      background: var(--vb-surface);
      color: var(--vb-text);
      cursor: pointer;
      font-size: 13px;
      padding: 7px 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-align: center;
    }
    .vb-btn svg, .vb-btn-sm svg, .vb-quick-card svg, .vb-onboard-check { flex-shrink: 0; }
    .vb-btn:hover, .vb-btn-sm:hover { border-color: var(--vb-border-strong); color: var(--vb-bright); }
    .vb-btn-sm { padding: 4px 8px; font-size: 12px; white-space: nowrap; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; }
    .vb-btn-primary {
      background: var(--vb-accent);
      border-color: var(--vb-accent-line);
      color: var(--vb-on-accent);
      font-weight: 600;
    }
    .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); color: var(--vb-on-accent); }
    .vb-card {
      padding: 10px;
      border-radius: 14px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .vb-card-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--vb-muted);
    }
    .vb-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .vb-grid-2 > * { min-width: 0; }
    .vb-eco-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      padding: 7px 9px;
      border-radius: 12px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      gap: 8px;
      min-width: 0;
    }
    .vb-eco-name { font-size: 13px; font-weight: 600; color: var(--vb-bright); overflow-wrap: break-word; word-break: normal; }
    .vb-eco-id { font-size: 12px; color: var(--vb-muted); overflow-wrap: break-word; word-break: normal; }
    .vb-pill {
      font-size: 12px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
      flex-shrink: 0;
      white-space: nowrap;
      max-width: 100%;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .vb-pill-ok { background: var(--vb-ok-soft); color: var(--vb-ok); }
    .vb-pill-warn { background: var(--vb-accent-soft); color: var(--vb-accent-strong); }
    .vb-pill-action {
      min-height: 24px;
      min-width: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 0;
      cursor: pointer;
    }
    .vb-composer-wrap { padding: 4px 10px 8px; }
    .vb-git-line {
      display: flex;
      align-items: center;
      gap: 5px;
      min-height: 30px;
      padding: 6px 2px 0 8px;
      font-size: 12px;
      color: var(--vb-muted);
    }
    .vb-git-line svg { flex: none; }
    .vb-git-line .vb-pill-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-git-line .vb-mode-btn { flex: none; margin-left: auto; }
    .vb-pill-x {
      min-width: 26px;
      min-height: 26px;
      margin: -2px -5px -2px 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      font-size: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-pill-x:hover { color: var(--vb-bright); }
    .vb-pill-text { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .vb-notice { display: flex; align-items: center; gap: 8px; margin: 0 10px 8px; padding: 7px 9px; border-radius: 9px; border: 1px solid var(--vb-border); background: var(--vb-surface); font-size: 12.5px; }
    .vb-notice-error { border-color: var(--vb-danger-border); background: var(--vb-danger-soft); }
    .vb-notice-text { flex: 1; min-width: 0; }
    .vb-notice-text > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-notice-text small { color: var(--vb-muted); }
    .vb-notice .vb-btn-sm { flex: none; }
    .vb-clarify { display: flex; flex-direction: column; gap: 10px; }
    .vb-clarify fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    .vb-clarify legend { padding: 0 0 5px; color: var(--vb-bright); }
    .vb-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .vb-chips label { padding: 4px 10px; border: 1px solid var(--vb-border); border-radius: 999px; background: var(--vb-surface); cursor: pointer; font-size: 12.5px; }
    .vb-chips input { position: absolute; opacity: 0; }
    .vb-chips label:has(:checked) { border-color: var(--vb-accent-text); color: var(--vb-accent-text); }
    .vb-chips label:has(:focus-visible) { outline: 2px solid var(--vb-accent-text); outline-offset: 1px; }
    .vb-queue { display: flex; flex-direction: column; gap: 4px; }
    .vb-queue .vb-ctx-pill .vb-pill-text { flex: 1; }
    .vb-mentions {
      position: absolute;
      left: 0;
      right: 0;
      bottom: calc(100% + 4px);
      max-height: 40vh;
      overflow-y: auto;
      padding: 4px;
      border: 1px solid var(--vb-border);
      border-radius: 10px;
      background: var(--vscode-menu-background, var(--vscode-editorWidget-background, var(--vb-surface)));
      box-shadow: 0 8px 24px var(--vb-shadow);
      z-index: 2;
    }
    .vb-mention {
      min-height: 26px;
      padding: 5px 8px;
      border-radius: 6px;
      font-size: 12px;
      color: var(--vb-text);
      cursor: pointer;
      overflow-wrap: anywhere;
    }
    .vb-command { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
    .vb-command small { flex: 1 1 100%; color: var(--vb-muted); }
    .vb-command kbd { margin-left: auto; font-family: inherit; font-size: 11px; color: var(--vb-muted); }
    .vb-command-group { padding: 8px 8px 2px; font-size: 11px; font-weight: 600; color: var(--vb-muted); }
    .vb-mention[aria-selected="true"], .vb-mention:hover { background: var(--vb-accent-soft); color: var(--vb-bright); }
    .vb-composer.vb-drop { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); }
    .vb-composer {
      position: relative;
      border-radius: 13px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-surface);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      box-shadow: 0 8px 24px var(--vb-shadow);
    }
    .vb-composer:focus-within {
      border-color: var(--vb-accent-border);
      box-shadow: 0 0 0 2px var(--vb-accent-soft), 0 8px 24px var(--vb-shadow);
    }
    .vb-ctx-row { display: flex; flex-wrap: wrap; gap: 4px; }
    .vb-ctx-line { flex-wrap: nowrap; }
    .vb-ctx-line:not(:has(> :not([hidden]))) { display: none; }
    .vb-ctx-line .vb-ctx-pill { flex: none; white-space: nowrap; }
    .vb-ctx-line .vb-ctx-shrink { flex: 0 1 auto; min-width: 0; }
    .vb-ctx-line svg { flex: none; }
    .vb-ctx-pill[hidden] { display: none; }
    .vb-ctx-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 24px;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 12px;
      color: var(--vb-muted);
      border: 1px solid var(--vb-border);
      background: var(--vb-hover);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-composer textarea {
      width: 100%;
      border: 0;
      outline: none;
      resize: none;
      background: transparent;
      color: var(--vb-bright);
      font-family: inherit;
      font-size: 13px;
      line-height: 1.46;
    }
    .vb-composer textarea:focus-visible { outline: none; }
    .vb-composer-foot {
      display: flex;
      align-items: center;
      gap: 3px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .vb-composer-end { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 3px; min-width: 0; margin-left: auto; }
    .vb-composer-end .vb-send-btn { margin-left: 3px; }
    .vb-mode-btn { white-space: nowrap; }
    .vb-mode-btn svg { flex-shrink: 0; }
    .vb-model-badge { min-width: 0; max-width: 100%; flex: 0 1 auto; }
    .vb-model-badge span { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .vb-mode-btn {
      min-height: 28px;
      min-width: 28px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      padding: 3px 6px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
`;
