/** The look of menus, popovers, the guide and the cards. It comes after the base and may override it. */
export const SIDEBAR_TAB_STYLES = `    .vb-menu {
      position: fixed;
      inset: auto;
      margin: 0;
      flex-direction: column;
      width: min(280px, calc(100vw - 16px));
      max-height: calc(100vh - 60px);
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 4px;
      border: 1px solid var(--vb-border);
      border-radius: 10px;
      background: var(--vscode-menu-background, var(--vscode-editorWidget-background, var(--vb-surface)));
      color: var(--vb-bright);
      box-shadow: 0 8px 24px var(--vb-shadow);
    }
    .vb-menu:popover-open, .vb-menu[open] {
      display: flex;
      flex-direction: column;
    }
    .vb-menu > * { flex-shrink: 0; }
    .vb-menu-default:not([hidden]) {
      display: flex;
      flex-direction: column;
    }
    .vb-menu-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
      padding: 8px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .vb-menu-item:not(.vb-menu-row) > span:last-child { min-width: 0; flex: 1 1 auto; }
    .vb-menu-item:hover { background: var(--vb-hover); }
    .vb-menu-item:focus-visible { background: var(--vb-hover); outline: 2px solid var(--vb-focus); outline-offset: -2px; }
    .vb-menu-item b { display: block; font-size: 13px; font-weight: 600; overflow-wrap: break-word; word-break: normal; }
    .vb-menu-item small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.4; color: var(--vb-muted); overflow-wrap: break-word; word-break: normal; }
    .vb-menu-row { align-items: center; padding: 6px 8px; }
    .vb-menu-row b { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-menu-row small { flex: 0 0 auto; max-width: 48%; min-width: 0; margin: 0 0 0 auto; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-menu-row small:empty { display: none; }
    .vb-menu-next { flex: none; color: var(--vb-muted); display: inline-flex; align-items: center; }
    #vb-menu-model, .vb-submenu { width: max-content; min-width: 132px; max-width: min(230px, calc(100vw - 16px)); }
    .vb-menu-row[aria-expanded="true"] { background: var(--vb-hover); }
    .vb-menu-title { padding: 6px 8px 4px 28px; font-size: 12px; color: var(--vb-muted); }
    .vb-menu-line { margin: 4px 8px; border: 0; border-top: 1px solid var(--vb-border); }
    .vb-menu-search-wrap { padding: 4px 4px 6px; border-bottom: 1px solid var(--vb-border); margin-bottom: 4px; }
    .vb-menu-search, .vb-combo-search {
      width: 100%;
      min-height: 28px;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-field);
      color: var(--vb-bright);
      font: inherit;
      font-size: 12.5px;
    }
    .vb-menu-search-results { max-height: min(260px, 48vh); overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 2px; }
    .vb-menu-search-results[hidden], .vb-menu-default[hidden], .vb-menu-empty[hidden] { display: none; }
    .vb-menu-empty, .vb-combo-empty { padding: 10px 8px; text-align: center; font-size: 12px; color: var(--vb-muted); }
    .vb-native-select { display: none; }
    .vb-combo { position: relative; width: 100%; }
    .vb-combo-btn {
      width: 100%;
      min-height: 30px;
      padding: 5px 9px;
      border-radius: 7px;
      border: 1px solid var(--vb-border);
      background: var(--vb-field);
      color: var(--vb-bright);
      font: inherit;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
      cursor: pointer;
    }
    .vb-combo-btn:hover { border-color: var(--vb-accent-border); }
    .vb-combo-label { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-combo-caret { flex: none; color: var(--vb-muted); display: inline-flex; align-items: center; }
    .vb-combo-pop {
      margin: 0;
      padding: 0;
      flex-direction: column;
      border: 1px solid var(--vb-border-strong);
      border-radius: 10px;
      background: var(--vb-surface);
      color: var(--vb-text);
      box-shadow: 0 10px 28px var(--vb-shadow);
      width: min(320px, calc(100vw - 16px));
      max-height: min(340px, 60vh);
      overflow: hidden;
      overscroll-behavior: contain;
    }
    .vb-combo-pop:popover-open, .vb-combo-pop[open] { display: flex; flex-direction: column; position: fixed; }
    .vb-combo-search-wrap { padding: 7px; border-bottom: 1px solid var(--vb-border); background: var(--vb-surface-soft); }
    .vb-combo-list { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 5px; display: flex; flex-direction: column; gap: 2px; }
    .vb-combo-sep { height: 1px; margin: 4px 6px; background: var(--vb-border); }
    .vb-combo-opt {
      width: 100%;
      min-height: 28px;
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
    .vb-combo-opt[hidden], .vb-combo-sep[hidden], .vb-combo-empty[hidden] { display: none; }
    .vb-combo-opt:hover, .vb-combo-opt.is-active { background: var(--vb-hover); color: var(--vb-bright); }
    .vb-combo-opt[aria-selected="true"] { background: var(--vb-accent-soft); color: var(--vb-accent-text); font-weight: 600; }
    .vb-combo-check { width: 14px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--vb-accent-text); font-weight: 700; }
    .vb-combo-opt-text { min-width: 0; flex: 1; overflow-wrap: break-word; word-break: normal; }
    .vb-lang-pills {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
      padding: 3px;
      border-radius: 8px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface-soft);
    }
    .vb-lang-pill {
      min-height: 28px;
      padding: 4px 6px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--vb-muted);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vb-lang-pill:hover { color: var(--vb-bright); }
    .vb-lang-pill.is-on {
      background: var(--vb-accent);
      color: var(--vb-on-accent);
      font-weight: 600;
    }
    .vb-model-badge small { font-size: inherit; color: var(--vb-muted); }
    .vb-menu-check { flex: 0 0 14px; padding-top: 2px; color: var(--vb-accent-text); }
    .vb-mode-btn:hover { background: var(--vb-hover); color: var(--vb-bright); }
    .vb-send-btn {
      width: 28px;
      height: 28px;
      min-width: 28px;
      min-height: 28px;
      flex-shrink: 0;
      border-radius: 999px;
      border: 0;
      background: var(--vb-accent);
      color: var(--vb-on-accent);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .vb-send-btn:hover { background: var(--vb-accent-hover); }
    .vb-stop-btn { border: 1px solid var(--vb-danger-border); background: var(--vb-danger-soft); color: var(--vb-danger); }
    .vb-stop-btn:hover { background: var(--vb-danger-soft); border-color: var(--vb-danger); }
    input, select {
      width: 100%;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-field);
      color: var(--vb-bright);
      font-family: inherit;
      font-size: 13px;
    }
    [hidden] { display: none !important; }
    label { font-size: 12px; color: var(--vb-muted); display: block; margin-bottom: 3px; }
    .vb-onboard-card {
      padding: 11px;
      border-radius: 14px;
      background: var(--vb-accent-soft);
      border: 1px solid var(--vb-accent-border);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vb-onboard-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .vb-onboard-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--vb-bright);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1 1 140px;
    }
    .vb-onboard-bar {
      height: 5px;
      border-radius: 999px;
      background: var(--vb-border-strong);
      overflow: hidden;
    }
    .vb-onboard-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--vb-accent);
      transition: width 0.2s ease;
    }
    .vb-onboard-steps {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px;
    }
    .vb-onboard-pill {
      min-height: 26px;
      min-width: 0;
      padding: 5px 7px;
      border-radius: 7px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface-soft);
      color: var(--vb-muted);
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }
    .vb-onboard-pill:hover {
      border-color: var(--vb-border-strong);
      color: var(--vb-bright);
    }
    .vb-onboard-pill.active {
      border-color: var(--vb-accent-border);
      background: var(--vb-accent-soft);
      color: var(--vb-bright);
      font-weight: 600;
    }
    .vb-onboard-pill.done .vb-onboard-check {
      color: var(--vb-ok);
      font-weight: 700;
      display: inline-flex;
      align-items: center;
    }
    .vb-onboard-body {
      padding: 9px 10px;
      border-radius: 8px;
      background: var(--vb-surface-soft);
      border: 1px solid var(--vb-border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vb-onboard-step-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--vb-bright);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .vb-onboard-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .vb-meeting-card {
      border-color: var(--vb-accent-border);
      gap: 9px;
    }
    .vb-meeting-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .vb-meeting-meta {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .vb-meeting-section {
      display: flex;
      flex-direction: column;
      gap: 7px;
      border-top: 1px solid var(--vb-border);
      padding-top: 8px;
    }
    .vb-meeting-topic {
      margin: 0;
      padding: 8px;
      border-radius: 9px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface);
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .vb-meeting-topic legend {
      padding: 0 4px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--vb-bright);
    }
    .vb-meeting-opt {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 0;
      padding: 5px 7px;
      border-radius: 7px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface-soft);
      color: var(--vb-text);
      font-size: 12.5px;
      cursor: pointer;
    }
    .vb-meeting-opt:has(:checked) {
      border-color: var(--vb-accent-border);
      background: var(--vb-accent-soft);
      color: var(--vb-bright);
    }
    .vb-meeting-opt-row {
      display: flex;
      align-items: flex-start;
      gap: 7px;
    }
    .vb-meeting-opt-row input {
      width: auto;
      margin-top: 2px;
      padding: 0;
      accent-color: var(--vb-accent);
    }
    .vb-meeting-reasons {
      padding-left: 20px;
      font-size: 11.5px;
      color: var(--vb-muted);
      line-height: 1.4;
    }
    .vb-meeting-q {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .vb-meeting-roles {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vb-meeting-role-box {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .vb-meeting-op-rec {
      font-size: 12.5px;
      color: var(--vb-text);
      line-height: 1.45;
    }
    .vb-meeting-hint {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 8px;
      border-radius: 8px;
      background: var(--vb-accent-soft);
      border: 1px solid var(--vb-accent-border);
      font-size: 12px;
      color: var(--vb-text);
    }
    .vb-post-apply {
      gap: 7px;
    }
    .vb-post-apply-error {
      border-color: var(--vb-danger-border);
      background: var(--vb-danger-soft);
    }
    .vb-post-apply-title {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--vb-bright);
      overflow-wrap: break-word;
      word-break: normal;
    }
    .vb-post-apply-preview {
      margin: 0;
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid var(--vb-border);
      background: var(--vb-code);
      color: var(--vb-text);
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11.5px;
      line-height: 1.4;
      max-height: 140px;
      overflow: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .vb-post-apply-ui {
      font-size: 12.5px;
    }
    .vb-memory-suggest {
      gap: 7px;
    }
    .vb-memory-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .vb-memory-input {
      width: 100%;
      min-height: 44px;
      padding: 6px 8px;
      border: 1px solid var(--vb-border-strong);
      border-radius: 7px;
      background: var(--vb-field);
      color: var(--vb-bright);
      font: inherit;
      font-size: 12.5px;
      line-height: 1.4;
      resize: vertical;
    }
    .vb-msg-usage {
      font-size: 11.5px;
      color: var(--vb-muted);
      line-height: 1.4;
    }
    .vb-spec-bar { padding: 8px 10px; gap: 6px; flex-wrap: wrap; }
    .vb-spec-bar-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
    .vb-spec-switch-btn {
      flex: 1 1 175px;
      min-width: 0;
      min-height: 30px;
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-field);
      color: var(--vb-bright);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-align: left;
    }
    .vb-spec-switch-btn:hover { border-color: var(--vb-accent-border); }
    .vb-spec-switch-btn svg { flex: none; }
    .vb-spec-switch-title { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vb-spec-switch-count { flex: none; font-weight: 500; color: var(--vb-muted); font-size: 11.5px; }
    .vb-spec-search {
      width: 100%;
      min-height: 28px;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--vb-border-strong);
      background: var(--vb-field);
      color: var(--vb-bright);
      font: inherit;
      font-size: 12.5px;
    }
    .vb-spec-menu-list { max-height: min(240px, 44vh); overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
    .vb-spec-menu-opt[hidden] { display: none; }
    .vb-powers-row { gap: 4px; }
    .vb-power-pill {
      border-color: var(--vb-accent-border);
      background: var(--vb-accent-soft);
      color: var(--vb-bright);
    }
    .vb-power-suggest {
      border-style: dashed;
      background: transparent;
      color: var(--vb-muted);
      cursor: pointer;
      font: inherit;
    }
    .vb-power-suggest:hover {
      border-color: var(--vb-accent-border);
      color: var(--vb-bright);
      background: var(--vb-accent-soft);
    }
    .vb-steps-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .vb-steps-list { display: flex; flex-direction: column; gap: 5px; }
    .vb-live-bar {
      padding: 8px 10px;
      display: flex;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border-color: var(--vb-accent-border);
      background: var(--vb-accent-soft);
    }
    .vb-live-bar-info {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1 1 140px;
      flex-wrap: wrap;
    }
    .vb-live-stage {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--vb-bright);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vb-live-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--vb-accent);
      flex: none;
      animation: vb-pulse 1.5s ease-in-out infinite;
    }
    .vb-live-dot.is-paused {
      background: var(--vb-warn);
      animation: none;
    }
    @keyframes vb-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.85); }
    }
    .vb-compact-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .vb-compact-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      align-self: flex-start;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid var(--vb-border);
      background: var(--vb-surface-soft);
      color: var(--vb-muted);
      font-size: 11.5px;
      white-space: nowrap;
      max-width: 100%;
    }
    .vb-arbiter-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    @media (max-width: 295px) {
      .vb-tabs { padding: 6px 5px; gap: 3px; }
      .vb-tab {
        flex-direction: column;
        gap: 2px;
        padding: 5px 2px;
        border-radius: 9px;
        font-size: 11px;
        line-height: 1.2;
      }
      .vb-grid-2, .vb-onboard-steps { grid-template-columns: 1fr; }
      .vb-content { padding: 10px 8px 28px; }
      .vb-composer-wrap { padding: 4px 8px 6px; }
    }
`;
