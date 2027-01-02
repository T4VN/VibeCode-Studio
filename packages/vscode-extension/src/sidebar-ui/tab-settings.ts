import { SITE_CATEGORY_NAMES, SITE_REGION_NAMES, tr } from "@vibecode/studio-ui";
import { CLI_INFO } from "../agents/cli-locator.ts";
import type { Schedule } from "../agents/schedule.ts";
import { API_AGENT_IDS, type AgentId, CLI_AGENT_IDS, isAcpAgentId } from "../agents/types.ts";
import type { UiLanguageSetting } from "../i18n.ts";
import type { MachineTool } from "../machine-check.ts";
import { escapeHtml, guideUrl, svgIcon } from "../webview-ui-kit.ts";
import { agentName, isConnected, modelChoices } from "./model-menu.ts";
import { formatTokens, settingsGroup } from "./parts.ts";
import type { SidebarWebviewState } from "./types.ts";

function renderMachine(tools: readonly MachineTool[] | null | undefined): string {
  const missing = (tools ?? []).filter((tool) => tool.state !== "ready");
  const note = !tools
    ? tr("Đang kiểm tra")
    : missing.length === 0
      ? tr("Đã có đủ công cụ để làm web")
      : tr`Nên cài hoặc cập nhật: ${missing.map((tool) => tool.label).join(", ")}`;
  const states = { ready: tr("Đã có"), outdated: tr("Bản cũ"), missing: tr("Chưa có") };
  return settingsGroup(
    "machine",
    tr("Kiểm tra máy"),
    note,
    `${(tools ?? [])
      .map(
        (tool) => `<div class="vb-eco-row">
        <div style="min-width:0;flex:1 1 150px;">
          <div class="vb-eco-name">${tool.label}</div>
          <div class="vb-eco-id">${escapeHtml(tool.found ? `${tool.found}. ${tool.purpose}` : tool.purpose)}</div>
          ${tool.command && tool.state !== "ready" ? `<code>${tool.command}</code>` : ""}
        </div>
        <span class="vb-pill ${tool.state === "ready" ? "vb-pill-ok" : "vb-pill-warn"}">${states[tool.state]}</span>
        ${tool.state === "ready" ? "" : tool.url ? `<a class="vb-btn-sm" href="${tool.url}">${tr("Trang tải chính thức")}</a>` : `<button type="button" class="vb-btn-sm" data-copy-code="${escapeHtml(tool.command ?? "")}">${tr("Chép lệnh")}</button>`}
      </div>`,
      )
      .join("")}
      <button type="button" class="vb-btn-sm" data-action="checkMachine">${tr("Kiểm tra lại")}</button>`,
  );
}

function summarizeSidebarTeam(state: SidebarWebviewState, en: boolean): string {
  const { engine, roles, secondaryCoder, roleModels, parallelCoders, crossAudit, customRoles } = state.agentSettings;
  const chatAgent: AgentId = engine === "api" ? `api-${state.provider}` : engine;
  const describeSlot = (agent: AgentId | "", pinnedModel?: string): string => {
    if (!agent && !pinnedModel) return en ? "Same as chat AI" : "Giống AI trả lời";
    const resolved = agent || chatAgent;
    const modelName = pinnedModel
      ? (state.agentModels[resolved]?.find((m) => m.id === pinnedModel)?.name ?? pinnedModel)
      : "";
    return modelName ? `${agentName(resolved)} (${modelName})` : agentName(resolved);
  };
  const planText = describeSlot(roles.planner, roleModels.planner);
  const coder1Text = describeSlot(roles.coder, roleModels.coder);
  const hasLane2 = (parallelCoders || crossAudit) && Boolean(secondaryCoder || roleModels.secondaryCoder);
  const coderText = hasLane2
    ? `${coder1Text} + ${describeSlot(secondaryCoder || roles.coder || chatAgent, roleModels.secondaryCoder)}`
    : coder1Text;
  const reviewText = describeSlot(roles.reviewer, roleModels.reviewer);
  const activeCustom = customRoles.filter((r) => r.enabled).length;
  const extra =
    activeCustom > 0
      ? en
        ? `+${activeCustom} ${activeCustom === 1 ? "specialist" : "specialists"}`
        : `+${activeCustom} vai chuyên gia`
      : "";
  return [
    `${en ? "Plan" : "Lập kế hoạch"}: ${planText}`,
    `${en ? "Code" : "Viết code"}: ${coderText}`,
    `${en ? "Review" : "Rà soát"}: ${reviewText}`,
    extra,
  ]
    .filter(Boolean)
    .join(" · ");
}

function renderAgentSettings(state: SidebarWebviewState, en: boolean): { engine: string; groups: string } {
  const { engine } = state.agentSettings;
  const options = (selected: string, choices: readonly (readonly [string, string])[]) =>
    choices
      .map(
        ([value, label]) =>
          `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`,
      )
      .join("");
  // An agent of the user's own is there once its program is named in the settings.
  const shown = CLI_AGENT_IDS.filter((id) => id !== "acp" || state.cliStatuses.some((s) => s.id === id && s.path));
  const row = (id: (typeof CLI_AGENT_IDS)[number]): string => {
    const status = state.cliStatuses.find((s) => s.id === id);
    const usage = state.cliUsage?.[id];
    const button = (action: string, label: string, primary = false) =>
      `<button type="button" class="vb-btn-sm ${primary ? "vb-btn-primary" : ""}" data-action="${action}" data-cli="${id}">${label}</button>`;
    const ver = status?.version ?? (en ? "Unknown version" : "Không rõ phiên bản");
    const signedIn = Boolean(status?.path) && status?.auth === "signed-in";
    const detail = !status
      ? en
        ? "Checking…"
        : "Đang kiểm tra…"
      : !status.path
        ? en
          ? "Not installed"
          : "Chưa cài"
        : status.auth === "signed-in"
          ? status.account
            ? `${ver} · ${en ? "Signed in" : "Đã đăng nhập"}: ${status.account}`
            : `${ver} · ${en ? "Signed in" : "Đã đăng nhập"}`
          : status.auth === "signed-out"
            ? `${ver} · ${en ? "Signed out" : "Chưa đăng nhập"}`
            : `${ver} · ${en ? "Sign-in status unknown" : "Chưa rõ đã đăng nhập"}`;
    const runs = usage?.runs ?? 0;
    const totalTokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
    const dailyText = en
      ? totalTokens > 0
        ? `Today in Vibecode: ${runs} ${runs === 1 ? "run" : "runs"} · ${formatTokens(totalTokens)} tokens`
        : `Today in Vibecode: ${runs} ${runs === 1 ? "run" : "runs"}`
      : totalTokens > 0
        ? `Hôm nay trong Vibecode: ${runs} lượt · ${formatTokens(totalTokens)} tokens`
        : `Hôm nay trong Vibecode: ${runs} lượt`;
    const usageLine = signedIn
      ? [status?.quotaSummary, dailyText].filter(Boolean).join(" · ")
      : "";
    const quotaWarning =
      signedIn && usage?.lastQuotaError
        ? en
          ? `Last quota notice: ${usage.lastQuotaError}`
          : `Lần gần nhất báo hết lượt: ${usage.lastQuotaError}`
        : "";
    const planPill =
      signedIn && status?.plan
        ? `<span class="vb-pill vb-pill-warn">${escapeHtml(status.plan)}</span>`
        : "";
    const actions = !status
      ? ""
      : !status.path
        ? button("cliInstall", en ? "Install" : "Cài", true) + button("cliCheck", en ? "Check" : "Kiểm tra")
        : signedIn
          ? id === "acp"
            ? button("cliCheck", en ? "Check" : "Kiểm tra")
            : button("cliUsage", en ? "Usage" : "Mức dùng") +
              `<details class="vb-row-more"><summary class="vb-btn-sm">${en ? "More" : "Khác"}</summary><div class="vb-file-actions" style="flex-wrap:wrap;">${
                button("cliLogin", en ? "Switch Account" : "Đổi tài khoản") +
                button("cliInstall", en ? "Update" : "Cập nhật") +
                button("cliCheck", en ? "Check" : "Kiểm tra")
              }</div></details>`
          : id === "acp"
            ? button("cliCheck", en ? "Check" : "Kiểm tra")
            : button("cliLogin", en ? "Sign in" : "Đăng nhập", true) +
              button("cliInstall", en ? "Update" : "Cập nhật") +
              button("cliCheck", en ? "Check" : "Kiểm tra");
    return `<div class="vb-eco-row" style="flex-direction:column;align-items:stretch;gap:6px;">
        <div style="min-width:0;display:flex;flex-direction:column;gap:2px;">
          <div class="vb-eco-name" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span>${escapeHtml(CLI_INFO[id].label)}</span>
            ${planPill}
            ${isAcpAgentId(id) ? `<span class="vb-pill vb-pill-warn">${en ? "experimental" : "thử nghiệm"}</span>` : ""}
          </div>
          <div class="vb-eco-id" style="line-height:1.4;">${escapeHtml(detail)}</div>
          ${usageLine ? `<div class="vb-eco-id" style="line-height:1.4;">${escapeHtml(usageLine)}</div>` : ""}
          ${quotaWarning ? `<div class="vb-eco-id" style="color:var(--vb-danger);line-height:1.4;display:flex;align-items:flex-start;gap:5px;"><span style="display:inline-flex;flex-shrink:0;margin-top:2px;">${svgIcon("alert", 12)}</span><span>${escapeHtml(quotaWarning)}</span></div>` : ""}
        </div>
        ${actions ? `<div class="vb-file-actions" style="flex-wrap:wrap;">${actions}</div>` : ""}
      </div>`;
  };
  // The ones that are not on this computer yet stay folded once there is an AI to work with.
  const connectedClis = shown.filter((id) => isConnected(id, state));
  const missing = connectedClis.length ? shown.filter((id) => state.cliStatuses.some((s) => s.id === id && !s.path)) : [];
  const rows = shown.filter((id) => !missing.includes(id)).map(row).join("");
  const engineAgent: AgentId = engine === "api" ? `api-${state.provider}` : engine;
  const anyConnected = [...CLI_AGENT_IDS, ...API_AGENT_IDS].some((id) => isConnected(id, state));
  const modelSelect = (id: string, agent: AgentId | null, model: string, forChat: boolean, sameAs?: string): string => {
    const { selected, groups } = modelChoices(state, agent, model, forChat, en);
    const all = sameAs ? [[["", sameAs] as const], ...groups] : groups;
    return `<select id="${id}" data-searchable="true">${all.map((group) => options(selected, group)).join("<hr>")}</select>`;
  };
  const checking = shown.some((id) => !state.cliStatuses.some((s) => s.id === id));
  const teamSummary = summarizeSidebarTeam(state, en);
  const accounts = `<div class="vb-hero-sub">${
        en
          ? "Use your Claude, ChatGPT, Google, or GitHub Copilot CLI plans directly. Vibecode never reads your sign-in tokens."
          : "Dùng gói Claude, ChatGPT, Google hoặc GitHub Copilot sẵn có. Vibecode không đọc token đăng nhập của bạn."
      }</div>
      ${rows}
      <details class="vb-more" data-keep="more-ais" ${missing.length ? "" : "open"}>
        <summary>${en ? "Add another AI" : "Thêm AI khác"}</summary>
        ${missing.map(row).join("")}
        <button type="button" class="vb-btn" data-action="openAcpSettings">${svgIcon("plus", 13)}<span>${en ? "Connect another AI with ACP" : "Kết nối AI khác qua ACP"}</span></button>
      </details>`;
  const engineCard = `<div>
        <label for="vb-engine">${en ? "Primary Chat AI" : "AI trả lời"}</label>
        ${modelSelect("vb-engine", engineAgent, engine === "api" ? state.model : (state.agentSettings.models[engine] ?? ""), true)}
        ${anyConnected || CLI_AGENT_IDS.some((id) => !state.cliStatuses.some((s) => s.id === id)) ? "" : `<div class="vb-hero-sub">${en ? "No AI connected yet. Sign in or enter an API key below." : "Chưa có AI nào kết nối. Hãy đăng nhập hoặc nhập API key ở bên dưới."}</div>`}
      </div>`;
  const team = `<div class="vb-hero-sub">${escapeHtml(teamSummary)}</div>
      <button type="button" class="vb-btn" data-action="presetOpusDualAudit">${svgIcon("sparkle", 13)}<span>${en ? "Opus leads, Antigravity & Codex code" : "Opus quản lý, Antigravity và Codex viết code"}</span></button>
      <button type="button" class="vb-btn" data-action="presetClaudeAgyTeam">${svgIcon("sparkle", 13)}<span>${en ? "Claude leads, Antigravity codes" : "Claude quản lý, Antigravity viết code"}</span></button>
      <button type="button" class="vb-btn vb-btn-primary" data-action="openTeamBoard">${svgIcon("layers", 13)}<span>${en ? "Customize AI Team" : "Tùy chỉnh đội AI"}</span>${svgIcon("arrowRight", 12)}</button>`;
  return {
    engine: engineCard,
    groups:
      settingsGroup(
        "accounts",
        en ? "Use Your Existing Subscriptions" : "Dùng gói bạn đang có",
        connectedClis.map((id) => CLI_INFO[id].label).join(", ") ||
          (checking ? (en ? "Checking…" : "Đang kiểm tra…") : en ? "Not signed in" : "Chưa đăng nhập"),
        accounts,
        !anyConnected && !checking,
      ) +
      renderApiKeyGroup(state, en) +
      settingsGroup(
        "ai-team",
        en ? "AI Team (Team, Autopilot & Meeting)" : "Đội AI (Team, Autopilot và Meeting)",
        teamSummary,
        team,
      ),
  };
}

function renderApiKeyGroup(state: SidebarWebviewState, en: boolean): string {
  return settingsGroup(
    "api-key",
    en ? "Use Your Own API Key (BYOK)" : "Dùng API key của bạn",
    state.configuredProviders.length > 0
      ? `${en ? "Saved keys:" : "Đã lưu key:"} ${state.configuredProviders.join(", ")}`
      : en ? "Gemini, OpenAI, Claude or Ollama" : "Gemini, OpenAI, Claude hoặc Ollama",
    `<div>
        <label for="vb-provider">${en ? "AI provider" : "Nhà cung cấp AI"}</label>
        <select id="vb-provider">
          <option value="gemini" ${state.provider === "gemini" ? "selected" : ""}>Google Gemini</option>
          <option value="openai" ${state.provider === "openai" ? "selected" : ""}>OpenAI</option>
          <option value="claude" ${state.provider === "claude" ? "selected" : ""}>Anthropic Claude</option>
          <option value="custom" ${state.provider === "custom" ? "selected" : ""}>${en ? "Ollama or custom server" : "Ollama hoặc máy chủ riêng"}</option>
        </select>
      </div>
      <div>
        <label for="vb-model">${en ? "Model ID" : "Tên model"}</label>
        <select id="vb-model" data-searchable="true" data-model="${escapeHtml(state.model)}"></select>
        <input id="vb-other-model" aria-label="${en ? "Custom model ID" : "Tên model khác"}" placeholder="${en ? "Model ID, then press Enter" : "Tên model, rồi nhấn Enter"}" maxlength="80" hidden />
      </div>
      <div>
        <label for="vb-baseurl">${en ? "Ollama or custom server URL" : "Địa chỉ Ollama hoặc máy chủ riêng"}</label>
        <input id="vb-baseurl" value="${escapeHtml(state.customBaseUrl)}" />
      </div>
      <div class="vb-grid-2">
        <button type="button" class="vb-btn vb-btn-primary" data-action="saveSettings">${en ? "Save" : "Lưu"}</button>
        <button type="button" class="vb-btn" data-action="configureKey">${svgIcon("key", 14)}<span>${en ? "Enter API Key" : "Nhập API key"}</span></button>
      </div>
      <div class="vb-grid-2">
        <button type="button" class="vb-btn" data-action="testConnection">${svgIcon("refresh", 14)}<span>${en ? "Test Connection" : "Thử kết nối"}</span></button>
        <button type="button" class="vb-btn" data-action="wipeKeys">${en ? "Clear All Keys" : "Xóa mọi key"}</button>
      </div>`);
}

const REPEAT_LABELS_VI: Readonly<Record<Schedule["repeat"], string>> = {
  once: "Một lần",
  daily: "Mỗi ngày",
  weekdays: "Thứ Hai đến thứ Sáu",
  weekly: "Mỗi tuần",
};

const REPEAT_LABELS_EN: Readonly<Record<Schedule["repeat"], string>> = {
  once: "Once",
  daily: "Daily",
  weekdays: "Weekdays",
  weekly: "Weekly",
};

function renderProjectCard(state: SidebarWebviewState, en: boolean): string {
  const { schedules, siteRules, siteRegion } = state;
  const postApplyOn = state.postApplyCheck !== false;
  const suggestMemoryOn = state.suggestMemory !== false;
  const siteOptions = Object.entries(SITE_CATEGORY_NAMES)
    .map(([id, label]) => `<option value="${id}" ${id === siteRules ? "selected" : ""}>${escapeHtml(tr(label))}</option>`)
    .join("");
  const regionOptions = Object.entries(SITE_REGION_NAMES)
    .map(([id, label]) => `<option value="${id}" ${id === siteRegion ? "selected" : ""}>${escapeHtml(tr(label))}</option>`)
    .join("");
  const repeatLabels = en ? REPEAT_LABELS_EN : REPEAT_LABELS_VI;
  const locale = en ? "en" : "vi";
  const rows = schedules
    .map((s) => {
      const maxR = (s as { readonly maxRounds?: number }).maxRounds;
      const budgetLabel =
        typeof s.budgetMinutes === "number" && s.budgetMinutes <= 0
          ? typeof maxR === "number" && maxR > 0
            ? en
              ? `no time limit (max ${maxR} rounds)`
              : `không giới hạn giờ (tối đa ${maxR} vòng)`
            : en
              ? "no time limit"
              : "không giới hạn"
          : en
            ? `max ${s.budgetMinutes} min`
            : `tối đa ${s.budgetMinutes} phút`;
      return `<div class="vb-eco-row">
        <div style="min-width:0;flex:1 1 135px;">
          <div class="vb-eco-name">${escapeHtml(s.goal)}</div>
          <div class="vb-eco-id">${repeatLabels[s.repeat]} · ${en ? "next" : "lần tới"} ${escapeHtml(new Date(s.nextRun).toLocaleString(locale))} · ${budgetLabel}</div>
        </div>
        <button type="button" class="vb-btn-sm" data-action="removeSchedule" data-schedule="${escapeHtml(s.id)}">${en ? "Remove" : "Xóa"}</button>
      </div>`;
    })
    .join("");
  return settingsGroup(
    "project",
    en ? "This Project" : "Dự án này",
    [
      en ? "Notes, checks, website rules, schedules" : "Ghi chú, kiểm tra, quy tắc website, lịch chạy",
      schedules.length ? (en ? `${schedules.length} planned` : `${schedules.length} lịch đã đặt`) : "",
    ].filter(Boolean).join(" · "),
    `<div class="vb-hero-sub">${en ? "Shared project notes read by every AI. Add quickly with <code>/remember …</code> in chat." : "Ghi chú mà mọi AI đều đọc. Thêm nhanh bằng <code>/remember …</code> trong ô chat."}</div>
      <button type="button" class="vb-btn" data-action="openMemory">${en ? "Open Project Notes" : "Mở ghi chú dự án"}</button>
      <div>
        <label for="suggest-memory">${en ? "Offer to save repeated conventions to project notes" : "Đề nghị lưu quy ước lặp lại vào ghi chú dự án"}</label>
        <select id="suggest-memory">
          <option value="on" ${suggestMemoryOn ? "selected" : ""}>${en ? "On" : "Bật"}</option>
          <option value="off" ${!suggestMemoryOn ? "selected" : ""}>${en ? "Off" : "Tắt"}</option>
        </select>
      </div>
      <div>
        <label for="post-apply-check">${en ? "Post-apply check" : "Kiểm tra sau khi áp dụng"}</label>
        <select id="post-apply-check">
          <option value="on" ${postApplyOn ? "selected" : ""}>${en ? "On" : "Bật"}</option>
          <option value="off" ${!postApplyOn ? "selected" : ""}>${en ? "Off" : "Tắt"}</option>
        </select>
      </div>
      <div class="vb-hero-sub">${escapeHtml(state.postApplySummary || (en ? "No post-apply checks chosen for this project yet." : "Chưa chọn lệnh kiểm tra nào cho dự án này."))}</div>
      <button type="button" class="vb-btn" data-action="pickPostApplyChecks">${en ? "Choose checks" : "Chọn lệnh kiểm tra"}</button>
      <div>
        <label for="site-rules">${en ? "Website rules: law, policies & SEO" : "Quy tắc website: luật, chính sách và SEO"}</label>
        <select id="site-rules" data-searchable="true"><option value="">${en ? "Off" : "Tắt"}</option>${siteOptions}</select>
      </div>
      <div>
        <label for="site-region">${en ? "Visitors" : "Khách truy cập"}</label>
        <select id="site-region">${regionOptions}</select>
      </div>
      <div class="vb-hero-sub">${en ? "When enabled, AI follows these site rules. Local audit runs offline and is not legal advice." : "Khi bật, AI làm theo các quy tắc này. Việc kiểm tra không gọi AI và không thay cho tư vấn pháp lý."}</div>
      <button type="button" class="vb-btn" data-action="checkWebsite">${en ? "Check Website" : "Kiểm tra website"}</button>
      <div class="vb-hero-sub">${en ? "Scheduled Autopilot runs execute while Vibecode has this project open. You review changes before applying." : "Lịch Autopilot chỉ chạy khi Vibecode đang mở dự án này. Bạn tự bấm áp dụng kết quả."}</div>
      ${rows}
      <button type="button" class="vb-btn" data-action="addSchedule">${en ? "Schedule Run" : "Đặt lịch chạy"}</button>
      <button type="button" class="vb-btn" data-action="openFdeWorkbench">${en ? "FDE Workbench (MCP · Eval · Trace)" : "FDE Workbench (MCP · Eval · Trace)"}</button>`,
  );
}

export function renderSettingsTab(state: SidebarWebviewState, en: boolean): string {
  const langSetting: UiLanguageSetting =
    state.uiLanguageSetting === "vi" || state.uiLanguageSetting === "en"
      ? state.uiLanguageSetting
      : "auto";
  const agentSettings = renderAgentSettings(state, en);
  return `<div class="vb-card">
              ${agentSettings.engine}
              <div>
                <label id="vb-ui-language-label">${en ? "Interface language" : "Ngôn ngữ giao diện"}</label>
                <div id="vb-ui-language" class="vb-lang-pills" role="group" aria-labelledby="vb-ui-language-label">
                  <button type="button" class="vb-lang-pill${langSetting === "vi" ? " is-on" : ""}" data-ui-lang-pick="vi" aria-pressed="${langSetting === "vi"}">Tiếng Việt</button>
                  <button type="button" class="vb-lang-pill${langSetting === "en" ? " is-on" : ""}" data-ui-lang-pick="en" aria-pressed="${langSetting === "en"}">English</button>
                  <button type="button" class="vb-lang-pill${langSetting === "auto" ? " is-on" : ""}" data-ui-lang-pick="auto" aria-pressed="${langSetting === "auto"}" title="${en ? "Auto (English)" : "Tự động (Tiếng Việt)"}">${en ? "Auto" : "Tự động"}</button>
                </div>
              </div>
              ${state.startIn ? `<div>
                <label for="start-in">${en ? "Open the app with" : "Mở app bằng"}</label>
                <select id="start-in">
                  <option value="studio" ${state.startIn === "studio" ? "selected" : ""}>${en ? "Studio, one window for everything" : "Studio, một cửa sổ cho mọi việc"}</option>
                  <option value="editor" ${state.startIn === "editor" ? "selected" : ""}>${en ? "The full editor" : "Trình soạn thảo đầy đủ"}</option>
                </select>
              </div>
              ` : ""}<div>
                <label for="show-usage">${en ? "Show tokens, estimated cost or quota below answers" : "Hiện số token, chi phí ước tính hoặc hạn mức dưới câu trả lời"}</label>
                <select id="show-usage">
                  <option value="on" ${state.showUsage !== false ? "selected" : ""}>${en ? "On" : "Bật"}</option>
                  <option value="off" ${state.showUsage === false ? "selected" : ""}>${en ? "Off" : "Tắt"}</option>
                </select>
              </div>
            </div>
            ${agentSettings.groups}
            ${renderProjectCard(state, en)}
            ${renderMachine(state.machine)}
            <div class="vb-card">
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
                <div style="min-width:0;overflow-wrap:anywhere;"><div class="vb-group-title">${en ? "T4VN Account" : "Tài khoản T4VN"}</div><small style="font-size:12px;color:var(--vb-muted);">${escapeHtml(state.userLabel ?? (en ? "Not signed in" : "Chưa đăng nhập"))}</small></div>
                <button type="button" class="vb-btn-sm" data-action="${state.userLabel ? "logout" : "login"}" style="flex-shrink:0;">${state.userLabel ? (en ? "Sign out" : "Đăng xuất") : en ? "Sign in" : "Đăng nhập"}</button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="showCommands">${en ? "All commands" : "Tất cả lệnh"}</button>
                <a class="vb-btn" href="${guideUrl(en)}">${svgIcon("help", 13)}<span>${en ? "Guide" : "Hướng dẫn"}</span></a>
                <button type="button" class="vb-btn" data-action="giveFeedback">${en ? "Feedback" : "Góp ý"}</button>
              </div>
            </div>`;
}
