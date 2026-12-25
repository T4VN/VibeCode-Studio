import {
  DEPLOY_PROVIDERS,
  DEPLOY_PROVIDER_IDS,
  type DeployProviderId,
} from "@vibecode/deployers";
import {
  DEFAULT_AI_MODELS,
  SITE_CATEGORY_NAMES,
  type AiProviderId,
  type IdePersona,
  type SiteCategory,
  type VirtualFile,
} from "@vibecode/studio-ui";
import type { AgentSettings, CliDailyUsage } from "./agents/agent-controller.ts";
import { CLI_INFO, type CliStatus } from "./agents/cli-locator.ts";
import { CUSTOM_ROLE_STAGE_LABELS, PRESET_CUSTOM_ROLES } from "./agents/custom-roles.ts";
import { autoModelLabel, type AgentModel } from "./agents/models.ts";
import type { Schedule } from "./agents/schedule.ts";
import { TEAM_TEMPLATES } from "./agents/team-templates.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  CLI_AGENT_IDS,
  isAgentId,
  isCliAgentId,
  type AgentId,
  type ApiAgentId,
  type CliAgentId,
} from "./agents/types.ts";
import type { FileChange } from "./agents/workspace-copy.ts";
import type { OnboardingViewState } from "./onboarding.ts";
import {
  escapeHtml,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  svgIcon,
  pageColorsCss,
} from "./webview-ui-kit.ts";

/** One agent answers, a team works on one request, or the team works on alone for a while. */
export type RunMode = "chat" | "team" | "autopilot";

interface MenuChoice {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
}

export const NO_FILE_LABEL = "chưa mở tệp";

const RUN_MODE_CHOICES: readonly (MenuChoice & { readonly value: RunMode })[] = [
  { value: "chat", label: "Chat", hint: "Một AI trả lời câu hỏi của bạn." },
  { value: "team", label: "Team", hint: "Nhiều AI cùng lập kế hoạch, viết code và rà soát. Tốn nhiều hạn mức hoặc tiền API hơn." },
  { value: "autopilot", label: "Autopilot", hint: "Cả đội tự làm một mục tiêu dài cho tới khi hết giờ bạn chọn." },
];

const PERSONA_CHOICES: readonly (MenuChoice & { readonly value: IdePersona })[] = [
  { value: "dev", label: "Vibe", hint: "Trả lời gọn, đi thẳng vào việc." },
  { value: "teach", label: "Teach", hint: "Giải thích từng bước, hợp với người mới học." },
];

/** A button that opens its choices above it. Choosing one posts `action` with the value. */
function renderMenu(action: string, icon: string, name: string, choices: readonly MenuChoice[], current: string): string {
  const id = `vb-menu-${action}`;
  const items = choices
    .map(
      ({ value, label, hint }) =>
        `<button type="button" class="vb-menu-item" role="menuitemradio" aria-checked="${value === current}" data-action="${action}" data-value="${value}"><span class="vb-menu-check">${value === current ? svgIcon("check", 13) : ""}</span><span><b>${label}</b><small>${hint}</small></span></button>`,
    )
    .join("");
  return `<button type="button" class="vb-mode-btn" popovertarget="${id}" aria-haspopup="menu" title="${name}">${icon}<span>${choices.find((c) => c.value === current)?.label ?? ""} ▾</span></button><div id="${id}" class="vb-menu" role="menu" aria-label="${name}" popover>${items}</div>`;
}

export type SidebarTabId = "vibe" | "spec" | "deploy" | "settings";

export interface SidebarChatMessage {
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly files?: readonly VirtualFile[];
  /** Paths in `files` or `changes` that the user already applied. */
  readonly applied?: readonly string[];
  /** Result of a Team run. These are applied with conflict checks and can be undone. */
  readonly changes?: readonly FileChange[];
  readonly action?: "openFolder";
}

export interface SidebarEcosystemRow {
  readonly id: string;
  readonly label: string;
  readonly pack: string;
  readonly installed: boolean;
}

export interface SidebarWebviewState {
  readonly activeTab: SidebarTabId;
  readonly persona: IdePersona;
  readonly provider: AiProviderId;
  readonly model: string;
  readonly customBaseUrl: string;
  readonly userLabel: string | null;
  readonly configuredProviders: readonly AiProviderId[];
  readonly activeFilePath: string | null;
  readonly gitSummary: string;
  readonly diagnosticCount: number;
  readonly messages: readonly SidebarChatMessage[];
  readonly ecosystem: readonly SidebarEcosystemRow[];
  readonly isBusy: boolean;
  readonly strixOptIn?: boolean;
  readonly agentSettings: AgentSettings;
  /** What the accounts and API keys offer. No entry: not known. */
  readonly agentModels: Readonly<Partial<Record<AgentId, readonly AgentModel[]>>>;
  readonly cliStatuses: readonly CliStatus[];
  readonly cliUsage?: Readonly<Record<CliAgentId, CliDailyUsage>>;
  readonly runMode: RunMode;
  readonly schedules: readonly Schedule[];
  readonly progress: readonly string[];
  readonly awaitingPlan: boolean;
  readonly hasWorkspaceFolder: boolean;
  readonly undoableMessages: readonly number[];
  /** Kind of website the Vietnam law and SEO rules are on for, or null. */
  readonly siteRules: SiteCategory | null;
  readonly deployProvider: DeployProviderId;
  readonly onboarding?: OnboardingViewState;
}

function renderOnboardingGuide(state: SidebarWebviewState): string {
  const ob = state.onboarding;
  if (!ob?.visible) return "";

  const activeStep = Math.max(0, Math.min(3, Math.trunc(ob.activeStep)));
  const stepItems = [
    { label: "1. Kết nối AI", done: ob.aiReady },
    { label: "2. Mở thư mục", done: ob.folderReady },
    { label: "3. Tạo web/app", done: ob.promptTried },
    { label: "4. Xem & Đưa lên mạng", done: false },
  ] as const;
  const doneCount = stepItems.filter((s) => s.done).length;
  const progressPct = Math.max(8, Math.round((doneCount / 4) * 100));

  const pillsHtml = stepItems
    .map(
      (item, idx) =>
        `<button type="button" class="vb-onboard-pill ${activeStep === idx ? "active" : ""} ${item.done ? "done" : ""}" data-action="setOnboardingStep" data-step="${idx}">
          <span>${escapeHtml(item.label)}</span>
          ${item.done ? '<span class="vb-onboard-check">✓</span>' : ""}
        </button>`,
    )
    .join("");

  let bodyHtml = "";
  if (activeStep === 0) {
    bodyHtml = `<div class="vb-onboard-step-title">
        <span>Bước 1: Kết nối trợ lý AI</span>
        ${
          ob.aiReady
            ? '<span class="vb-pill vb-pill-ok">✓ Đã kết nối AI sẵn sàng!</span>'
            : '<span class="vb-pill vb-pill-warn">Chưa kết nối AI</span>'
        }
      </div>
      <div class="vb-hero-sub">Bạn có thể đăng nhập tài khoản Claude / ChatGPT / Google có sẵn (bấm Cài rồi Đăng nhập bên dưới), hoặc dùng API Key miễn phí.</div>
      <div class="vb-onboard-actions">
        ${
          state.activeTab !== "settings"
            ? '<button type="button" class="vb-btn-sm vb-btn-primary" data-action="onboardingGoSettings">Mở phần Kết nối AI →</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1">Sang Bước 2 →</button>'
            : '<button type="button" class="vb-btn-sm vb-btn-primary" data-action="configureKey">Nhập API Key nhanh</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1">Sang Bước 2 →</button>'
        }
      </div>`;
  } else if (activeStep === 1) {
    bodyHtml = `<div class="vb-onboard-step-title">
        <span>Bước 2: Chọn thư mục lưu dự án</span>
        ${
          ob.folderReady
            ? '<span class="vb-pill vb-pill-ok">✓ Đã mở thư mục dự án!</span>'
            : '<span class="vb-pill vb-pill-warn">Chưa chọn thư mục</span>'
        }
      </div>
      <div class="vb-hero-sub">Mỗi trang web hoặc công cụ sẽ nằm trong 1 thư mục trên máy tính của bạn. Bạn có thể tạo một thư mục trống mới rồi chọn nó.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">Chọn / Tạo Thư mục</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="2">Sang Bước 3 →</button>
      </div>`;
  } else if (activeStep === 2) {
    bodyHtml = `<div class="vb-onboard-step-title">
        <span>Bước 3: Ra lệnh bằng tiếng Việt tự nhiên</span>
        ${ob.promptTried ? '<span class="vb-pill vb-pill-ok">✓ Đã thử gửi lệnh!</span>' : ""}
      </div>
      <div class="vb-hero-sub">Chỉ cần gõ yêu cầu bằng tiếng Việt vào ô chat dưới cùng (hoặc bấm thử mẫu bên dưới). Khi AI làm xong, bấm nút ✓ Áp dụng để lưu vào thư mục.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-quick-prompt="Tạo trang web giới thiệu cá nhân hiện đại (HTML, CSS, JS thuần, có giao diện Sáng/Tối, đẹp trên cả điện thoại và máy tính).">Thử tạo Website Profile cá nhân</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="3">Sang Bước 4 →</button>
      </div>`;
  } else {
    bodyHtml = `<div class="vb-onboard-step-title">
        <span>Bước 4: Xem thử kết quả &amp; Đưa lên mạng miễn phí</span>
      </div>
      <div class="vb-hero-sub">Bấm Xem thử để mở trang web vừa tạo trên trình duyệt, hoặc đưa lên mạng miễn phí (Cloudflare, Vercel, Netlify). Ngoài ra 2 nút bên trái giúp bạn tạo quy trình tự động n8n &amp; chạy lịch 24/7.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="livePreview">Xem thử trên trình duyệt</button>
        <button type="button" class="vb-btn-sm" data-action="onboardingGoDeploy">Mở mục Đưa lên mạng</button>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">Hoàn tất hướng dẫn ✓</button>
      </div>`;
  }

  return `<div class="vb-onboard-card">
      <div class="vb-onboard-head">
        <span class="vb-onboard-title">
          <span style="color:var(--vb-accent-text);display:inline-flex;">${svgIcon("graduation", 14)}</span>
          <span>Hướng dẫn nhanh cho người mới (${doneCount}/4)</span>
        </span>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">Ẩn hướng dẫn</button>
      </div>
      <div class="vb-onboard-bar">
        <div class="vb-onboard-fill" style="width:${progressPct}%;"></div>
      </div>
      <div class="vb-onboard-steps">${pillsHtml}</div>
      <div class="vb-onboard-body">${bodyHtml}</div>
    </div>`;
}

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(Math.trunc(tokens));
}

/** JSON that cannot end the script it is written into. */
const scriptJson = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

function modelBadge({ agentSettings: { engine, models }, provider, model, agentModels }: SidebarWebviewState): string {
  if (engine === "api") return `${provider} · ${model}`;
  const id = models[engine];
  const name = id && (agentModels[engine]?.find((m) => m.id === id)?.name ?? id);
  return [CLI_INFO[engine].label, name].filter(Boolean).join(" · ");
}

type Choice = readonly [value: string, label: string];

const apiProviderOf = (id: ApiAgentId): AiProviderId => id.slice("api-".length) as AiProviderId;
const agentName = (id: AgentId): string => (isCliAgentId(id) ? CLI_INFO[id].label : API_AGENT_LABELS[id]);

/** Signed in, or with an API key that is saved. A local server counts once it has answered with its models. */
function isConnected(id: AgentId, state: SidebarWebviewState): boolean {
  if (state.agentModels[id]?.length) return true;
  return isCliAgentId(id)
    ? state.cliStatuses.some((s) => s.id === id && Boolean(s.path) && s.auth === "signed-in")
    : state.configuredProviders.includes(apiProviderOf(id));
}

/** What was chosen before stays visible, with the reason why it is not offered to others. */
function missingNote(id: AgentId, state: SidebarWebviewState): string {
  const checking = isCliAgentId(id) && !state.cliStatuses.some((s) => s.id === id);
  if (checking) return "";
  return isConnected(id, state) ? " (không có trong danh sách)" : " (chưa kết nối)";
}

const modelOfApi = (id: ApiAgentId, state: SidebarWebviewState): string =>
  state.agentSettings.models[id] ||
  (apiProviderOf(id) === state.provider ? state.model : DEFAULT_AI_MODELS[apiProviderOf(id)]);

/** One list with every model of every connected AI. A value is "agent|model", without a model the AI decides. */
function modelChoices(state: SidebarWebviewState, current: AgentId | null, currentModel: string, forChat: boolean): { selected: string; groups: Choice[][] } {
  const groups = [...CLI_AGENT_IDS, ...API_AGENT_IDS].filter((id) => isConnected(id, state)).map((id): Choice[] => {
    const models = state.agentModels[id];
    const named = (models ?? []).map((m): Choice => [`${id}|${m.id}`, `${agentName(id)} · ${m.name}`]);
    if (!isCliAgentId(id)) return named.length ? named : [[`${id}|${modelOfApi(id, state)}`, `${agentName(id)} · ${modelOfApi(id, state)}`]];
    const chatModel = forChat ? "" : state.agentSettings.models[id];
    const auto = chatModel
      ? `${agentName(id)} · Như ô chat (${models?.find((m) => m.id === chatModel)?.name ?? chatModel})`
      : autoModelLabel(agentName(id), models);
    return [[`${id}|`, auto], ...named];
  });
  if (!current) return { selected: "", groups };
  const model = currentModel || (isCliAgentId(current) ? "" : modelOfApi(current, state));
  const selected = `${current}|${model}`;
  if (!groups.flat().some(([value]) => value === selected)) {
    groups.unshift([[selected, [agentName(current), model].filter(Boolean).join(" · ") + missingNote(current, state)]]);
  }
  return { selected, groups };
}

function renderAgentSettings(state: SidebarWebviewState): string {
  const {
    engine,
    roles,
    secondaryCoder,
    roleModels,
    parallelCoders,
    crossAudit,
    decisionGate,
    uiCheck,
    template,
    fallback,
    customRoles,
  } = state.agentSettings;
  const agentLabel = (id: AgentId | "") => (id ? agentName(id) : "Giống AI trả lời");
  /** Agents without a model of their own: they use the one of the chat. */
  const connectedAgents = (...alsoShow: string[]): Choice[] =>
    [...CLI_AGENT_IDS, ...API_AGENT_IDS]
      .filter((id) => isConnected(id, state) || alsoShow.includes(id))
      .map((id) => {
        const model = isCliAgentId(id) ? state.agentSettings.models[id] : modelOfApi(id, state);
        const name = state.agentModels[id]?.find((m) => m.id === model)?.name ?? model;
        return [id, [agentName(id), name].filter(Boolean).join(" · ") + (isConnected(id, state) ? "" : missingNote(id, state))];
      });
  const options = (selected: string, choices: readonly (readonly [string, string])[]) =>
    choices
      .map(
        ([value, label]) =>
          `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`,
      )
      .join("");
  const rows = CLI_AGENT_IDS.map((id) => {
    const status = state.cliStatuses.find((s) => s.id === id);
    const usage = state.cliUsage?.[id];
    const button = (action: string, label: string, primary = false) =>
      `<button type="button" class="vb-btn-sm ${primary ? "vb-btn-primary" : ""}" data-action="${action}" data-cli="${id}">${label}</button>`;
    const ver = status?.version ?? "Không rõ phiên bản";
    const signedIn = Boolean(status?.path) && status?.auth === "signed-in";
    const detail = !status
      ? "Đang kiểm tra…"
      : !status.path
        ? "Chưa cài"
        : status.auth === "signed-in"
          ? status.account
            ? `${ver} · Đã đăng nhập: ${status.account}`
            : `${ver} · Đã đăng nhập`
          : status.auth === "signed-out"
            ? `${ver} · Chưa đăng nhập`
            : `${ver} · Chưa rõ đã đăng nhập`;
    const runs = usage?.runs ?? 0;
    const totalTokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
    const dailyText =
      totalTokens > 0
        ? `Hôm nay trong Vibecode: ${runs} lượt · ${formatTokens(totalTokens)} tokens`
        : `Hôm nay trong Vibecode: ${runs} lượt`;
    const usageLine = signedIn
      ? [status?.quotaSummary, dailyText].filter(Boolean).join(" · ")
      : "";
    const quotaWarning =
      signedIn && usage?.lastQuotaError
        ? `⚠ Lần gần nhất báo hết lượt: ${usage.lastQuotaError}`
        : "";
    const planPill =
      signedIn && status?.plan
        ? `<span class="vb-pill vb-pill-warn">${escapeHtml(status.plan)}</span>`
        : "";
    const actions = !status
      ? ""
      : !status.path
        ? button("cliInstall", "Cài", true) + button("cliCheck", "Kiểm tra")
        : signedIn
          ? button("cliUsage", "Mức dùng") +
            button("cliLogin", "Đổi tài khoản") +
            button("cliInstall", "Cập nhật") +
            button("cliCheck", "Kiểm tra")
          : button("cliLogin", "Đăng nhập", true) +
            button("cliInstall", "Cập nhật") +
            button("cliCheck", "Kiểm tra");
    return `<div class="vb-eco-row" style="flex-direction:column;align-items:stretch;gap:6px;">
        <div style="min-width:0;display:flex;flex-direction:column;gap:2px;">
          <div class="vb-eco-name" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span>${escapeHtml(CLI_INFO[id].label)}</span>
            ${planPill}
          </div>
          <div class="vb-eco-id" style="line-height:1.4;">${escapeHtml(detail)}</div>
          ${usageLine ? `<div class="vb-eco-id" style="line-height:1.4;">${escapeHtml(usageLine)}</div>` : ""}
          ${quotaWarning ? `<div class="vb-eco-id" style="color:var(--vb-danger);line-height:1.4;">${escapeHtml(quotaWarning)}</div>` : ""}
        </div>
        ${actions ? `<div class="vb-file-actions" style="flex-wrap:wrap;">${actions}</div>` : ""}
      </div>`;
  }).join("");
  const engineAgent: AgentId = engine === "api" ? `api-${state.provider}` : engine;
  const anyConnected = [...CLI_AGENT_IDS, ...API_AGENT_IDS].some((id) => isConnected(id, state));
  const modelSelect = (id: string, agent: AgentId | null, model: string, forChat: boolean, sameAs?: string): string => {
    const { selected, groups } = modelChoices(state, agent, model, forChat);
    const all = sameAs ? [[["", sameAs] as const], ...groups] : groups;
    return `<select id="${id}">${all.map((group) => options(selected, group)).join("<hr>")}</select>`;
  };
  const roleSelect = (role: "planner" | "coder" | "reviewer", label: string) => {
    const model = roleModels[role] ?? "";
    return `<div><label for="vb-role-${role}">${label}</label>${modelSelect(`vb-role-${role}`, roles[role] || (model ? engineAgent : null), model, false, "Giống AI trả lời")}</div>`;
  };
  return `<div class="vb-card">
      <div class="vb-card-title">Dùng gói bạn đang có</div>
      <div class="vb-hero-sub">Dùng gói Claude, ChatGPT hoặc Google sẵn có. Vibecode không đọc token đăng nhập của bạn.</div>
      ${rows}
      <div>
        <label for="vb-engine">AI trả lời</label>
        ${modelSelect("vb-engine", engineAgent, engine === "api" ? state.model : (state.agentSettings.models[engine] ?? ""), true)}
        ${anyConnected || CLI_AGENT_IDS.some((id) => !state.cliStatuses.some((s) => s.id === id)) ? "" : `<div class="vb-hero-sub">Chưa có AI nào kết nối. Hãy đăng nhập ở trên, hoặc nhập API key ở cuối trang.</div>`}
      </div>
      <div class="vb-card-title">Đội AI (chế độ Team và Autopilot)</div>
      <div class="vb-hero-sub">Chọn một đội dựng sẵn, hoặc tự phân vai bên dưới.</div>
      <button type="button" class="vb-btn" data-action="presetOpusDualAudit">${svgIcon("sparkle", 13)}<span>Opus quản lý, Antigravity và Codex viết code</span></button>
      <button type="button" class="vb-btn" data-action="presetClaudeAgyTeam">${svgIcon("sparkle", 13)}<span>Claude quản lý, Antigravity viết code</span></button>
      <details class="vb-more" data-keep="team">
        <summary>Tự phân vai và quy tắc của đội</summary>
      ${roleSelect("planner", "Lập kế hoạch")}
      ${roleSelect("coder", "Viết code")}
      <div>
        <label for="vb-role-secondary-coder">Người viết code thứ hai</label>
        ${modelSelect("vb-role-secondary-coder", secondaryCoder || (roleModels.secondaryCoder ? roles.coder || engineAgent : null), roleModels.secondaryCoder ?? "", false, "Giống người viết code chính")}
      </div>
      ${roleSelect("reviewer", "Rà soát")}
      <div>
        <label for="vb-parallel">Cho hai người viết code cùng lúc</label>
        <select id="vb-parallel">${options(parallelCoders ? "on" : "off", [["on", "Khi kế hoạch cho phép"], ["off", "Không"]])}</select>
      </div>
      <div>
        <label for="vb-decision-gate">Kiểm tra xung đột trước khi viết</label>
        <select id="vb-decision-gate">${options(decisionGate ? "on" : "off", [["on", "Bật: tìm xung đột và dùng lại code có sẵn"], ["off", "Tắt"]])}</select>
      </div>
      <div>
        <label for="vb-cross-audit">Hai người viết code kiểm tra chéo</label>
        <select id="vb-cross-audit">${options(crossAudit ? "on" : "off", [["on", "Bật"], ["off", "Tắt"]])}</select>
      </div>
      <div>
        <label for="vb-ui-check">UI Check: mở thử web khi làm xong</label>
        <select id="vb-ui-check">${options(uiCheck ? "on" : "off", [["off", "Tắt"], ["on", "Bật: báo lỗi trang bằng trình duyệt ẩn"]])}</select>
      </div>
      <div>
        <label for="vb-template">Kiểu công việc</label>
        <select id="vb-template">${options(template, Object.entries(TEAM_TEMPLATES).map(([id, t]) => [id, t.label]))}</select>
      </div>
      </details>
      <details class="vb-more" data-keep="custom-roles">
        <summary>Thêm vai trò riêng cho đội</summary>
        <div class="vb-hero-sub">Thêm chuyên gia có sẵn hoặc tự tạo vai mới.</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;">
          ${PRESET_CUSTOM_ROLES.map((p) => {
            const added = customRoles.some((r) => r.id === p.id);
            return `<button type="button" class="vb-btn-sm ${added ? "vb-btn-primary" : ""}" data-action="addPresetRole" data-preset="${escapeHtml(p.id)}">${added ? "✓" : "+"} ${escapeHtml(p.name)}</button>`;
          }).join("")}
        </div>
        ${customRoles
          .map(
            (r, idx) => `<div class="vb-eco-row" style="align-items:flex-start;flex-direction:column;gap:5px;opacity:${r.enabled ? "1" : "0.6"};">
              <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;width:100%;gap:6px;">
                <div style="min-width:0;flex:1 1 145px;">
                  <div class="vb-eco-name">${escapeHtml(r.name)}${r.enabled ? "" : " (đang tắt)"}</div>
                  <div class="vb-eco-id">${escapeHtml(CUSTOM_ROLE_STAGE_LABELS[r.stage])} · ${r.access === "edit" ? "Được sửa tệp" : "Chỉ đọc"} · ${escapeHtml(agentLabel(r.agent))}</div>
                </div>
                <div class="vb-file-actions" style="flex-wrap:wrap;">
                  <button type="button" class="vb-btn-sm" data-action="toggleCustomRole" data-role-id="${escapeHtml(r.id)}">${r.enabled ? "Tắt" : "Bật"}</button>
                  <button type="button" class="vb-btn-sm" data-action="moveCustomRole" data-role-id="${escapeHtml(r.id)}" data-dir="up" aria-label="Chuyển vai trò ${escapeHtml(r.name)} lên" title="Chuyển lên" ${idx === 0 ? "disabled" : ""}>↑</button>
                  <button type="button" class="vb-btn-sm" data-action="moveCustomRole" data-role-id="${escapeHtml(r.id)}" data-dir="down" aria-label="Chuyển vai trò ${escapeHtml(r.name)} xuống" title="Chuyển xuống" ${idx === customRoles.length - 1 ? "disabled" : ""}>↓</button>
                  <button type="button" class="vb-btn-sm" data-edit-role="${escapeHtml(r.id)}">Sửa</button>
                  <button type="button" class="vb-btn-sm" data-action="removeCustomRole" data-role-id="${escapeHtml(r.id)}" aria-label="Xóa vai trò ${escapeHtml(r.name)}" title="Xóa vai trò">✕</button>
                </div>
              </div>
              ${r.instructions ? `<div class="vb-eco-id" style="white-space:normal;line-height:1.35;">${escapeHtml(r.instructions.slice(0, 140))}${r.instructions.length > 140 ? "…" : ""}</div>` : ""}
            </div>`,
          )
          .join("")}
        <button type="button" class="vb-btn" id="vb-open-custom-role">${svgIcon("plus", 13)}<span>Tạo vai trò mới</span></button>
        <div id="vb-custom-role-form" hidden style="border:1px solid var(--vb-accent-border);border-radius:8px;padding:8px;background:var(--vb-surface-soft);display:flex;flex-direction:column;gap:6px;">
          <input type="hidden" id="vb-cr-id" value="" />
          <div>
            <label for="vb-cr-name">Tên vai trò</label>
            <input id="vb-cr-name" placeholder="Ví dụ: Người viết nội dung" />
          </div>
          <div>
            <label for="vb-cr-agent">AI dùng cho vai này</label>
            <select id="vb-cr-agent">${options("", [["", "Giống AI trả lời"], ...connectedAgents(...customRoles.map((r) => r.agent))])}</select>
          </div>
          <div>
            <label for="vb-cr-stage">Khi nào làm việc</label>
            <select id="vb-cr-stage">
              <option value="before-plan">Trước khi lập kế hoạch</option>
              <option value="after-code">Sau khi viết code</option>
              <option value="review" selected>Cùng lúc rà soát</option>
            </select>
          </div>
          <div>
            <label for="vb-cr-access">Quyền</label>
            <select id="vb-cr-access">
              <option value="read">Chỉ đọc</option>
              <option value="edit">Được sửa tệp (chỉ sau khi viết code)</option>
            </select>
          </div>
          <div>
            <label for="vb-cr-instructions">Hướng dẫn</label>
            <textarea id="vb-cr-instructions" rows="3" placeholder="Vai này cần chú ý điều gì?" style="width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--vb-border-strong);background:var(--vb-field);color:var(--vb-bright);font-family:inherit;font-size:13px;resize:vertical;"></textarea>
          </div>
          <div class="vb-grid-2">
            <button type="button" class="vb-btn vb-btn-primary" id="vb-cr-save">Lưu vai trò</button>
            <button type="button" class="vb-btn" id="vb-cr-cancel">Hủy</button>
          </div>
        </div>
      </details>
      <details class="vb-more" data-keep="fallback">
        <summary>AI dự phòng khi hết lượt</summary>
      ${[0, 1]
        .map(
          (i) => `<div>
        <label for="vb-fallback-${i}">${i === 0 ? "Khi AI hết lượt thì dùng" : "Sau đó dùng"}</label>
        <select id="vb-fallback-${i}">${options(fallback[i] ?? "", [["", i === 0 ? "Không ai, hỏi tôi" : "Không ai"], ...connectedAgents(fallback[i] ?? "")])}</select>
      </div>`,
        )
        .join("")}
      <div class="vb-hero-sub">AI dự phòng cũng xem được dự án và tự bắt đầu mà không hỏi lại.</div>
      </details>
      <div class="vb-hero-sub">Vai dùng API key sẽ tính phí vào key đó, tối đa 5 yêu cầu mỗi lượt gọi.</div>
      <button type="button" class="vb-btn vb-btn-primary" data-action="saveAgents">Lưu lựa chọn AI</button>
    </div>`;
}

const DEPLOY_NOTES: Readonly<Record<DeployProviderId, string>> = {
  cloudflare: "Miễn phí: web, cơ sở dữ liệu, lưu tệp và lịch chạy tự động.",
  vercel: "Miễn phí cho dự án cá nhân. Lịch chạy mỗi ngày một lần.",
  netlify: "Gói miễn phí có giới hạn băng thông, kèm hàm chạy theo lịch.",
  "github-pages": "Miễn phí cho web tĩnh. Lịch chạy bằng GitHub Actions.",
};

const REPEAT_LABELS: Readonly<Record<Schedule["repeat"], string>> = {
  once: "Một lần",
  daily: "Mỗi ngày",
  weekdays: "Thứ Hai đến thứ Sáu",
  weekly: "Mỗi tuần",
};

function renderProjectCard(schedules: readonly Schedule[], siteRules: SiteCategory | null): string {
  const siteOptions = Object.entries(SITE_CATEGORY_NAMES)
    .map(([id, label]) => `<option value="${id}" ${id === siteRules ? "selected" : ""}>${escapeHtml(label)}</option>`)
    .join("");
  const rows = schedules
    .map(
      (s) => `<div class="vb-eco-row">
        <div style="min-width:0;flex:1 1 135px;">
          <div class="vb-eco-name">${escapeHtml(s.goal)}</div>
          <div class="vb-eco-id">${REPEAT_LABELS[s.repeat]} · lần tới ${escapeHtml(new Date(s.nextRun).toLocaleString("vi"))} · tối đa ${s.budgetMinutes} phút</div>
        </div>
        <button type="button" class="vb-btn-sm" data-action="removeSchedule" data-schedule="${escapeHtml(s.id)}">Xóa</button>
      </div>`,
    )
    .join("");
  return `<div class="vb-card">
      <div class="vb-card-title">Dự án này</div>
      <div class="vb-hero-sub">Ghi chú mà mọi AI đều đọc. Thêm nhanh bằng <code>/remember …</code> trong ô chat.</div>
      <button type="button" class="vb-btn" data-action="openMemory">Mở ghi chú dự án</button>
      <div>
        <label for="site-rules">Quy tắc website: luật Việt Nam và SEO</label>
        <select id="site-rules"><option value="">Tắt</option>${siteOptions}</select>
      </div>
      <div class="vb-hero-sub">Khi bật, AI làm theo các quy tắc này. Việc kiểm tra không gọi AI và không thay cho tư vấn pháp lý.</div>
      <button type="button" class="vb-btn" data-action="checkWebsite">Kiểm tra website</button>
      <div class="vb-hero-sub">Lịch Autopilot chỉ chạy khi Vibecode đang mở dự án này. Bạn tự bấm áp dụng kết quả.</div>
      ${rows}
      <button type="button" class="vb-btn" data-action="addSchedule">Đặt lịch chạy</button>
    </div>`;
}

export function buildSidebarHtml(state: SidebarWebviewState): string {
  const tabBtn = (
    id: SidebarTabId,
    icon: "sparkle" | "layers" | "play" | "settings",
    label: string,
  ) =>
    `<button type="button" class="vb-tab ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
      ${svgIcon(icon, 13)}
      <span>${label}</span>
    </button>`;

  const hasConversation = state.messages.some((m) => m.role === "user" || m.role === "assistant");
  const firstUserMsg = state.messages.find((m) => m.role === "user")?.text ?? "";
  const taskTitle = firstUserMsg
    ? firstUserMsg.length > 30
      ? `${firstUserMsg.slice(0, 30)}…`
      : firstUserMsg
    : state.activeTab === "spec"
      ? "Viết đặc tả"
      : "Trợ lý Vibecode";

  const chatHtml = state.messages
    .map((msg, msgIdx) => {
      if (msg.role === "user") {
        return `<div class="vb-msg vb-msg-user"><div class="vb-plain-body">${escapeHtml(msg.text)}</div></div>`;
      }

      const cards = msg.changes
        ? msg.changes.map((c) => ({
            path: c.path,
            tag: msg.applied?.includes(c.path) ? "Đã áp dụng" : c.binary ? "tệp nhị phân" : { added: "tệp mới", modified: "đã sửa", deleted: "sẽ xóa" }[c.kind],
            canApply: !c.binary && !msg.applied?.includes(c.path),
          }))
        : (msg.files ?? []).map((f) => ({
            path: f.path,
            tag: msg.applied?.includes(f.path) ? "Đã áp dụng" : "",
            canApply: !msg.applied?.includes(f.path),
          }));
      const fileCount = cards.length;
      const editCardHtml =
        fileCount > 0
          ? `<div class="vb-edit-card">
              <div class="vb-edit-head">
                <span style="display:inline-flex;align-items:center;gap:5px;font-weight:600;color:var(--vb-bright);">
                  ${svgIcon("sparkle", 12)}
                  <span>Thay đổi đề xuất (${fileCount} tệp)</span>
                </span>
                ${
                  fileCount > 1 && cards.some((f) => f.canApply)
                    ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyAll" data-msg="${msgIdx}">Áp dụng tất cả (${fileCount})</button>`
                    : `<span class="vb-accent-tag">${msg.applied?.length ? "Đã áp dụng" : "Sẵn sàng"}</span>`
                }
              </div>
              <div class="vb-edit-body">
                ${cards
                  .map(
                    (f, fileIdx) => `<div class="vb-file-card">
                      <div class="vb-file-info">
                        ${renderFileTypeBadge(f.path)}
                        <span class="vb-file-path">${escapeHtml(f.path)}</span>
                        ${f.tag ? `<span class="vb-eco-id">${f.tag}</span>` : ""}
                      </div>
                      <div class="vb-file-actions">
                        <button type="button" class="vb-btn-sm" data-action="diffFile" data-msg="${msgIdx}" data-file="${fileIdx}">Xem khác biệt</button>
                        ${f.canApply ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyFile" data-msg="${msgIdx}" data-file="${fileIdx}">✓ Áp dụng</button>` : ""}
                      </div>
                    </div>`,
                  )
                  .join("")}
                ${
                  state.undoableMessages.includes(msgIdx)
                    ? `<button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">Hoàn tác</button>`
                    : ""
                }
              </div>
            </div>`
          : "";

      const bodyHtml =
        msg.role === "assistant"
          ? renderRichChatMarkdown(msg.text)
          : `<div class="vb-plain-body">${escapeHtml(msg.text)}</div>`;

      return `<div class="vb-msg vb-msg-${msg.role}">
        ${editCardHtml}
        <div class="vb-msg-body">${bodyHtml}</div>
        ${
          msg.action === "openFolder"
            ? `<div class="vb-file-actions" style="margin-top:6px;">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">${svgIcon("folder", 12)}<span>Mở thư mục</span></button>
              </div>`
            : ""
        }
        ${
          state.awaitingPlan && msgIdx === state.messages.length - 1
            ? `<div class="vb-file-actions">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="planApprove">Duyệt kế hoạch</button>
                <button type="button" class="vb-btn-sm" data-action="planRevise">Yêu cầu sửa</button>
                <button type="button" class="vb-btn-sm" data-action="planCancel">Hủy</button>
              </div>`
            : ""
        }
      </div>`;
    })
    .join("");

  const heroWelcome = `<div class="vb-hero">
      <div class="vb-hero-title">Bạn muốn làm gì?</div>
      <div class="vb-hero-sub">${
        state.persona === "teach"
          ? "Đang ở chế độ Teach: AI giải thích từng bước."
          : "Mô tả bằng tiếng Việt vào ô bên dưới, hoặc chọn một việc."
      }</div>
      <div class="vb-quick-list">
        <button type="button" class="vb-quick-card" data-quick-prompt="Giải thích và nhận xét tệp đang mở.">
          ${svgIcon("code", 13)}
          <span>Giải thích tệp đang mở</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="Sửa mọi lỗi đang được báo trong dự án.">
          ${svgIcon("bug", 13)}
          <span>Sửa lỗi trong dự án</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="Viết unit test đầy đủ cho tệp đang mở.">
          ${svgIcon("check", 13)}
          <span>Viết test cho tệp đang mở</span>
        </button>
      </div>
    </div>`;

  const ecoRows = state.ecosystem
    .map(
      (ext) => `<div class="vb-eco-row">
        <div style="min-width:0;flex:1 1 130px;">
          <div class="vb-eco-name">${escapeHtml(ext.label)}</div>
          <div class="vb-eco-id">${escapeHtml(ext.id)}</div>
        </div>
        ${
          ext.installed
            ? `<span class="vb-pill vb-pill-ok">Đã cài</span>`
            : `<button type="button" class="vb-pill vb-pill-warn vb-pill-action" data-action="installSingleExt" data-ext-id="${escapeHtml(ext.id)}">Cài</button>`
        }
      </div>`,
    )
    .join("");

  const isChatTab = state.activeTab === "vibe" || state.activeTab === "spec";
  const deploySpec = DEPLOY_PROVIDERS[state.deployProvider] ?? DEPLOY_PROVIDERS.cloudflare;
  const noFolderBanner = !state.hasWorkspaceFolder
    ? `<div class="vb-card" style="border-color:var(--vb-accent-border);background:var(--vb-accent-soft);">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
          <div style="min-width:0;flex:1 1 130px;">
            <div class="vb-eco-name">Chưa mở dự án</div>
            <div class="vb-eco-id">Mở thư mục để AI đọc và sửa được tệp.</div>
          </div>
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder" style="flex-shrink:0;">${svgIcon("folder", 12)}<span>Mở thư mục</span></button>
        </div>
      </div>`
    : "";
  const nonce = crypto.randomUUID().replaceAll("-", "");

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data: https:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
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
    }
    .vb-header {
      height: 36px;
      padding: 0 10px;
      border-bottom: 1px solid var(--vb-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .vb-brand {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
      font-size: 13px;
      color: var(--vb-bright);
      min-width: 0;
    }
    .vb-brand-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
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
    .vb-more { border-top: 1px solid var(--vb-border); padding-top: 8px; }
    .vb-more > summary { cursor: pointer; font-size: 13px; color: var(--vb-accent-text); }
    .vb-more[open] > * + * { margin-top: 8px; }
    .vb-content {
      flex: 1;
      overflow-y: auto;
      padding: 12px;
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
    }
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
    .vb-file-info { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 170px; }
    .vb-file-badge, .vb-ftype {
      font-size: 11px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--vb-border-strong);
      flex-shrink: 0;
    }
    .vb-file-path {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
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
    .vb-btn:hover, .vb-btn-sm:hover { border-color: var(--vb-border-strong); color: var(--vb-bright); }
    .vb-btn-sm { padding: 4px 8px; font-size: 12px; }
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
    .vb-eco-name { font-size: 13px; font-weight: 600; color: var(--vb-bright); overflow-wrap: anywhere; }
    .vb-eco-id { font-size: 12px; color: var(--vb-muted); overflow-wrap: anywhere; }
    .vb-pill {
      font-size: 12px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
      flex-shrink: 0;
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
    .vb-composer-wrap { padding: 4px 10px 10px; }
    .vb-composer {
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
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .vb-composer-tools {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-left: auto;
      flex-wrap: wrap;
      min-width: 0;
      max-width: 100%;
    }
    .vb-mode-btn { white-space: nowrap; }
    .vb-model-badge { min-width: 0; max-width: 100%; flex: 0 1 auto; }
    .vb-model-badge span { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .vb-mode-btn {
      min-height: 24px;
      min-width: 24px;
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
    .vb-menu {
      position: fixed;
      inset: auto;
      margin: 0;
      width: min(280px, calc(100vw - 16px));
      padding: 4px;
      border: 1px solid var(--vb-border);
      border-radius: 10px;
      background: var(--vscode-menu-background, var(--vscode-editorWidget-background, var(--vb-surface)));
      color: var(--vb-bright);
      box-shadow: 0 8px 24px var(--vb-shadow);
    }
    .vb-menu-item {
      display: flex;
      gap: 6px;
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
    .vb-menu-item:hover { background: var(--vb-hover); }
    .vb-menu-item:focus-visible { background: var(--vb-hover); outline: 2px solid var(--vb-focus); outline-offset: -2px; }
    .vb-menu-item b { display: block; font-size: 13px; font-weight: 600; }
    .vb-menu-item small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.4; color: var(--vb-muted); }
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
      .vb-content { padding: 10px 8px; }
      .vb-composer-wrap { padding: 4px 8px 8px; }
    }
  </style>
</head>
<body>
  <div class="vb-header">
    <div class="vb-brand">
      <span style="color:var(--vb-accent-text);display:inline-flex;">${svgIcon("sparkle", 13)}</span>
      <span class="vb-brand-title">${escapeHtml(taskTitle)}</span>
    </div>
    <div style="display:flex;align-items:center;gap:4px;">
      ${
        isChatTab
          ? `<button type="button" class="vb-icon-btn" data-action="clearChat" aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${svgIcon("plus", 14)}</button>`
          : ""
      }
      <button type="button" class="vb-icon-btn" data-action="openOnboarding" aria-label="Mở lại hướng dẫn ban đầu" title="Mở lại hướng dẫn ban đầu">${svgIcon("help", 14)}</button>
    </div>
  </div>

  <div class="vb-tabs">
    ${tabBtn("vibe", "sparkle", "Trợ lý")}
    ${tabBtn("spec", "layers", "Đặc tả")}
    ${tabBtn("deploy", "play", "Đăng web")}
    ${tabBtn("settings", "settings", "Cài đặt")}
  </div>

  <div class="vb-content vb-chat-stream">
    ${renderOnboardingGuide(state)}
    ${
      isChatTab
        ? `${noFolderBanner}
          ${
            state.activeTab === "spec"
              ? `<button type="button" class="vb-btn" data-action="newSpec">${svgIcon("plus", 14)}<span>Tạo đặc tả mới</span></button>`
              : ""
          }
          ${hasConversation ? chatHtml : `${heroWelcome}${chatHtml}`}
          <div class="vb-steps-card" id="vb-progress" ${state.progress.length > 0 && !state.awaitingPlan ? "" : "hidden"}>${state.progress.map((line) => `<div class="vb-step">${escapeHtml(line)}</div>`).join("")}</div>`
        : state.activeTab === "deploy"
          ? `<div class="vb-card">
              <div class="vb-card-title">Đưa web lên mạng</div>
              <div>
                <label for="vb-deploy-provider">Nền tảng</label>
                <select id="vb-deploy-provider">
                  ${DEPLOY_PROVIDER_IDS.map(
                    (id) =>
                      `<option value="${id}" ${id === deploySpec.id ? "selected" : ""}>${escapeHtml(DEPLOY_PROVIDERS[id].label)}</option>`,
                  ).join("")}
                </select>
              </div>
              <div class="vb-hero-sub">
                <code>${escapeHtml(deploySpec.domainHint)}</code> · Cấu hình: <code>${escapeHtml(deploySpec.configHint)}</code>
                <br />${escapeHtml(DEPLOY_NOTES[deploySpec.id])}
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="deployLogin">${svgIcon("key", 14)}<span>Đăng nhập</span></button>
                <button type="button" class="vb-btn" data-action="deployInitConfig">${svgIcon("plus", 14)}<span>Tạo cấu hình</span></button>
                <button type="button" class="vb-btn" data-action="deployDev">${svgIcon("play", 14)}<span>Chạy trên máy</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="deployProd">${svgIcon("cloud", 14)}<span>Đưa lên mạng</span></button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="livePreview">${svgIcon("globe", 14)}<span>Xem thử</span></button>
                <button type="button" class="vb-btn" data-action="scaffoldCf">${svgIcon("layers", 14)}<span>Tạo khung dự án</span></button>
              </div>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">Chạy thử và Git</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="autoDebug">${svgIcon("bug", 14)}<span>Thiết lập F5</span></button>
                <button type="button" class="vb-btn" data-action="startDebug">${svgIcon("play", 14)}<span>Chạy (F5)</span></button>
              </div>
              <button type="button" class="vb-btn" data-action="generateCommitMessage">${svgIcon("git", 14)}<span>Viết lời commit bằng AI</span></button>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">Kiểm tra bảo mật</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="strixLocalSast">${svgIcon("check", 14)}<span>Quét nhanh, không AI</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="strixCliScan">${svgIcon("bug", 14)}<span>Quét sâu bằng Strix</span></button>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-top:2px;">
              <span class="vb-card-title">Extension gợi ý</span>
              <button type="button" class="vb-btn-sm" data-action="installPack">Cài phần còn thiếu</button>
            </div>
            ${ecoRows}`
          : `<div class="vb-card">
              <div class="vb-card-title">Tài khoản T4VN</div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
                <span style="font-size:13px;min-width:0;overflow-wrap:anywhere;">${escapeHtml(state.userLabel ?? "Chưa đăng nhập")}</span>
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="${state.userLabel ? "logout" : "login"}" style="flex-shrink:0;">${state.userLabel ? "Đăng xuất" : "Đăng nhập"}</button>
              </div>
              <button type="button" class="vb-btn" data-action="giveFeedback">Gửi góp ý</button>
            </div>
            ${renderAgentSettings(state)}
            ${renderProjectCard(state.schedules, state.siteRules)}
            <div class="vb-card">
              <div class="vb-card-title">Dùng API key của bạn</div>
              <div>
                <label for="vb-provider">Nhà cung cấp AI</label>
                <select id="vb-provider">
                  <option value="gemini" ${state.provider === "gemini" ? "selected" : ""}>Google Gemini</option>
                  <option value="openai" ${state.provider === "openai" ? "selected" : ""}>OpenAI</option>
                  <option value="claude" ${state.provider === "claude" ? "selected" : ""}>Anthropic Claude</option>
                  <option value="custom" ${state.provider === "custom" ? "selected" : ""}>Ollama hoặc máy chủ riêng</option>
                </select>
              </div>
              <div>
                <label for="vb-model">Tên model</label>
                <select id="vb-model" data-model="${escapeHtml(state.model)}"></select>
                <input id="vb-other-model" aria-label="Tên model khác" placeholder="Tên model, rồi nhấn Enter" maxlength="80" hidden />
              </div>
              <div>
                <label for="vb-baseurl">Địa chỉ Ollama hoặc máy chủ riêng</label>
                <input id="vb-baseurl" value="${escapeHtml(state.customBaseUrl)}" />
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="saveSettings">Lưu</button>
                <button type="button" class="vb-btn" data-action="configureKey">${svgIcon("key", 14)}<span>Nhập API key</span></button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="testConnection">${svgIcon("refresh", 14)}<span>Thử kết nối</span></button>
                <button type="button" class="vb-btn" data-action="wipeKeys">Xóa mọi key</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;">
                <span style="font-size:12px;color:var(--vb-muted);">Đã lưu key:</span>
                ${
                  state.configuredProviders.length > 0
                    ? state.configuredProviders
                        .map((p) => `<span class="vb-pill vb-pill-ok">${escapeHtml(p)}</span>`)
                        .join("")
                    : '<span class="vb-pill vb-pill-warn">chưa có</span>'
                }
              </div>
            </div>`
    }
  </div>

  ${
    isChatTab
      ? `<div class="vb-composer-wrap">
          <form class="vb-composer" id="vb-chat-form">
            <div class="vb-ctx-row">
              <span class="vb-ctx-pill">${svgIcon("code", 11)} <span id="vb-file">${escapeHtml(state.activeFilePath ?? NO_FILE_LABEL)}</span></span>
              <span class="vb-ctx-pill">${svgIcon("git", 11)} <span id="vb-git">${escapeHtml(state.gitSummary.split(": ")[0] ?? "")}</span></span>
              <span class="vb-ctx-pill">${svgIcon("alert", 11)} ${state.diagnosticCount} lỗi, cảnh báo</span>
              <button type="button" class="vb-ctx-pill" data-action="toggleStrixOptIn" title="Thêm bước kiểm tra bảo mật vào câu trả lời. Khi bật sẽ tốn thêm token." style="cursor:pointer;${state.strixOptIn ? "border-color:var(--vb-accent-border);color:var(--vb-bright);background:var(--vb-accent-soft);" : ""}">${state.strixOptIn ? "☑" : "☐"} Strix Scan</button>
            </div>
            <textarea id="vb-prompt" rows="2" aria-label="${state.activeTab === "spec" ? "Mô tả tính năng cần viết đặc tả" : "Nhập yêu cầu cho trợ lý AI"}" placeholder="${state.activeTab === "spec" ? "Mô tả tính năng, AI sẽ viết yêu cầu, thiết kế và việc cần làm" : "Bạn muốn làm gì?"}"></textarea>
            <div class="vb-composer-foot">
              <button type="button" class="vb-mode-btn vb-model-badge" data-action="pickModel" title="Đổi AI và model"><span>${escapeHtml(modelBadge(state))} ▾</span></button>
              <div class="vb-composer-tools">
                ${
                  state.activeTab === "vibe"
                    ? renderMenu("setRunMode", svgIcon("layers", 12), "Cách làm việc", RUN_MODE_CHOICES, state.runMode)
                    : ""
                }
                ${renderMenu("setPersona", svgIcon(state.persona === "teach" ? "graduation" : "sparkle", 12), "Cách trả lời", PERSONA_CHOICES, state.persona)}
                ${
                  state.isBusy
                    ? `<button type="button" class="vb-btn-sm" data-action="stopGeneration" aria-label="Dừng tạo câu trả lời" title="Dừng" style="border-color:var(--vb-danger-border);background:var(--vb-danger-soft);color:var(--vb-danger);">${svgIcon("stop", 12)}<span>Dừng</span></button>`
                    : `<button type="submit" class="vb-send-btn" aria-label="Gửi tin nhắn" title="Gửi">${svgIcon("arrowUp", 14)}</button>`
                }
              </div>
            </div>
          </form>
        </div>`
      : ""
  }

  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const post = (msg) => vscode && vscode.postMessage(msg);
      const saved = () => vscode?.getState() || {};
      const save = (patch) => vscode?.setState({ ...saved(), ...patch });

      // Folded parts stay the way they were left when the page is rebuilt.
      document.querySelectorAll("details[data-keep]").forEach((el) => {
        el.open = Boolean(saved().open?.[el.dataset.keep]);
        el.addEventListener("toggle", () => save({ open: { ...saved().open, [el.dataset.keep]: el.open } }));
      });

      // The page is rebuilt when a background check ends, so settings that are not saved yet are kept.
      const settings = [...document.querySelectorAll('[id^="vb-"]:is(select, input)')].filter(
        (el) => !el.id.startsWith("vb-cr-") && !["vb-deploy-provider", "vb-other-model"].includes(el.id),
      );
      settings.forEach((el) => {
        const value = saved().settings?.[el.id];
        // An AI can have been disconnected since then.
        if (value === undefined || (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === value))) return;
        el.value = value;
      });
      const keepSettings = () =>
        save({ settings: Object.fromEntries(settings.map((el) => [el.id, el.value])) });
      const forgetSettings = (ids) => {
        const kept = Object.entries(saved().settings || {}).filter(([id]) => !ids.includes(id));
        save({ settings: Object.fromEntries(kept) });
      };

      // The models of the API key belong to the provider that is chosen above them.
      const modelLists = ${scriptJson(Object.fromEntries(API_AGENT_IDS.map((id) => [apiProviderOf(id), state.agentModels[id]])))};
      const providerDefaults = ${scriptJson(DEFAULT_AI_MODELS)};
      const providerEl = document.getElementById("vb-provider");
      const modelEl = document.getElementById("vb-model");
      const otherEl = document.getElementById("vb-other-model");
      const OTHER = "|other";
      const fillModels = (value) => {
        const known = modelLists[providerEl.value] || [];
        const listed = known.some((m) => m.id === value);
        modelEl.replaceChildren(
          ...(listed ? [] : [new Option(value, value)]),
          ...known.map((m) => new Option(m.name, m.id)),
          new Option("Nhập tên khác…", OTHER),
        );
        modelEl.value = value;
        modelEl.dataset.model = value;
      };
      if (modelEl) {
        fillModels(saved().settings?.["vb-model"] ?? modelEl.dataset.model);
        providerEl.addEventListener("change", () => fillModels(providerDefaults[providerEl.value]));
        modelEl.addEventListener("change", () => {
          const other = modelEl.value === OTHER;
          otherEl.hidden = !other;
          if (!other) {
            modelEl.dataset.model = modelEl.value;
            return;
          }
          modelEl.value = modelEl.dataset.model;
          otherEl.value = "";
          otherEl.focus();
        });
        otherEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter") otherEl.blur();
        });
        otherEl.addEventListener("blur", () => {
          const name = otherEl.value.trim();
          otherEl.hidden = true;
          if (!name) return;
          fillModels(name);
          keepSettings();
        });
      }

      const customRolesData = ${scriptJson(state.agentSettings.customRoles)};
      const crForm = document.getElementById("vb-custom-role-form");
      const crId = document.getElementById("vb-cr-id");
      const crName = document.getElementById("vb-cr-name");
      const crAgent = document.getElementById("vb-cr-agent");
      const crStage = document.getElementById("vb-cr-stage");
      const crAccess = document.getElementById("vb-cr-access");
      const crInstructions = document.getElementById("vb-cr-instructions");
      const syncCrAccess = () => {
        if (!crStage || !crAccess) return;
        const canEdit = crStage.value === "after-code";
        if (!canEdit) crAccess.value = "read";
        crAccess.disabled = !canEdit;
      };
      const openCrForm = (role) => {
        if (!crForm) return;
        crId.value = role?.id || "";
        crName.value = role?.name || "";
        crAgent.value = role?.agent || "";
        crStage.value = role?.stage || "review";
        crAccess.value = role?.stage === "after-code" && role?.access === "edit" ? "edit" : "read";
        crInstructions.value = role?.instructions || "";
        syncCrAccess();
        crForm.hidden = false;
      };
      const readCrForm = () => ({
        id: crId?.value || "",
        name: crName?.value || "",
        agent: crAgent?.value || "",
        stage: crStage?.value || "review",
        access: crAccess?.value || "read",
        instructions: crInstructions?.value || "",
      });
      const startCrForm = (role) => {
        openCrForm(role);
        crName?.focus();
        save({ roleDraft: readCrForm() });
      };
      // A role that is still being written survives when the page is rebuilt.
      if (saved().roleDraft) openCrForm(saved().roleDraft);
      crStage?.addEventListener("change", syncCrAccess);
      ["input", "change"].forEach((name) =>
        crForm?.addEventListener(name, () => save({ roleDraft: readCrForm() })),
      );
      document.getElementById("vb-open-custom-role")?.addEventListener("click", () => startCrForm(null));
      document.getElementById("vb-cr-cancel")?.addEventListener("click", () => {
        if (crForm) crForm.hidden = true;
        save({ roleDraft: null });
      });
      document.querySelectorAll("[data-edit-role]").forEach((el) => {
        el.addEventListener("click", () => {
          const found = customRolesData.find((r) => r.id === el.dataset.editRole);
          if (found) startCrForm(found);
        });
      });
      document.getElementById("vb-cr-save")?.addEventListener("click", () => {
        const name = crName?.value?.trim() || "";
        if (!name) {
          crName?.focus();
          return;
        }
        save({ roleDraft: null });
        post({
          type: "saveCustomRole",
          role: {
            id: crId?.value || "",
            name,
            agent: crAgent?.value || "",
            stage: crStage?.value || "review",
            access: crStage?.value === "after-code" ? crAccess?.value || "read" : "read",
            instructions: crInstructions?.value?.trim() || "",
            enabled: true,
          },
        });
      });

      document.querySelectorAll(".vb-menu").forEach((menu) => {
        const items = [...menu.querySelectorAll(".vb-menu-item")];
        menu.addEventListener("toggle", (e) => {
          if (e.newState !== "open") return;
          const button = document.querySelector('[popovertarget="' + menu.id + '"]').getBoundingClientRect();
          menu.style.left = Math.max(8, Math.min(button.left, innerWidth - menu.offsetWidth - 8)) + "px";
          menu.style.top = Math.max(8, button.top - menu.offsetHeight - 6) + "px";
          (items.find((i) => i.ariaChecked === "true") || items[0]).focus();
        });
        menu.addEventListener("keydown", (e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
        });
        menu.addEventListener("click", () => menu.hidePopover());
      });

      document.querySelectorAll("[data-tab]").forEach((el) => {
        el.addEventListener("click", () => {
          save({ settings: {} });
          post({ type: "switchTab", tab: el.dataset.tab });
        });
      });
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
          const action = el.dataset.action;
          if (action === "saveSettings") {
            post({
              type: "saveSettings",
              provider: document.getElementById("vb-provider")?.value,
              model: document.getElementById("vb-model")?.value,
              customBaseUrl: document.getElementById("vb-baseurl")?.value,
            });
            forgetSettings(["vb-provider", "vb-model", "vb-baseurl"]);
            return;
          }
          if (action === "saveAgents") {
            const value = (id) => document.getElementById(id)?.value;
            const picked = (id, name) => {
              const [agent, model = ""] = (value(id) || "").split("|");
              return { [name]: agent, [name + "Model"]: model };
            };
            post({
              type: "saveAgents",
              ...picked("vb-engine", "engine"),
              ...picked("vb-role-planner", "planner"),
              ...picked("vb-role-coder", "coder"),
              ...picked("vb-role-secondary-coder", "secondaryCoder"),
              ...picked("vb-role-reviewer", "reviewer"),
              uiCheck: value("vb-ui-check") === "on",
              parallel: value("vb-parallel") === "on",
              crossAudit: value("vb-cross-audit") !== "off",
              decisionGate: value("vb-decision-gate") !== "off",
              template: value("vb-template"),
              fallback: [value("vb-fallback-0"), value("vb-fallback-1")].filter(Boolean),
            });
            forgetSettings([...settings].map((s) => s.id).filter((id) => !["vb-provider", "vb-model", "vb-baseurl"].includes(id)));
            return;
          }
          if (action === "presetOpusDualAudit") {
            forgetSettings([...settings].map((s) => s.id).filter((id) => !["vb-provider", "vb-model", "vb-baseurl"].includes(id)));
            post({ type: "presetOpusDualAudit" });
            return;
          }
          if (action === "presetClaudeAgyTeam") {
            forgetSettings([...settings].map((s) => s.id).filter((id) => !["vb-provider", "vb-model", "vb-baseurl"].includes(id)));
            post({ type: "presetClaudeAgyTeam" });
            return;
          }
          post({
            type: action,
            cli: el.dataset.cli,
            extId: el.dataset.extId,
            schedule: el.dataset.schedule,
            preset: el.dataset.preset,
            value: el.dataset.value,
            roleId: el.dataset.roleId,
            dir: el.dataset.dir,
            step: el.dataset.step !== undefined ? Number(el.dataset.step) : undefined,
            msgIndex: el.dataset.msg !== undefined ? Number(el.dataset.msg) : undefined,
            fileIndex: el.dataset.file !== undefined ? Number(el.dataset.file) : undefined,
          });
        });
      });
      document.getElementById("site-rules")?.addEventListener("change", (e) => post({ type: "saveSiteRules", value: e.target.value }));
      document.getElementById("vb-deploy-provider")?.addEventListener("change", (e) => post({ type: "setDeployProvider", provider: e.target.value }));
      document.querySelectorAll("[data-quick-prompt]").forEach((el) => {
        el.addEventListener("click", () => {
          const prompt = el.dataset.quickPrompt;
          if (prompt) post({ type: "sendPrompt", prompt });
        });
      });
      document.querySelectorAll("[data-copy-code]").forEach((el) => {
        el.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(el.dataset.copyCode || "");
          } catch {}
        });
      });

      // After the listeners above, which can change the models too.
      settings.forEach((el) => {
        el.addEventListener("change", keepSettings);
        el.addEventListener("input", keepSettings);
      });

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (msg && (msg.type === "gitSummary" || msg.type === "activeFile")) {
          const label = document.getElementById(msg.type === "gitSummary" ? "vb-git" : "vb-file");
          if (label) label.textContent = msg.text;
          return;
        }
        if (msg && msg.type === "agentProgress") {
          const box = document.getElementById("vb-progress");
          if (!box) return;
          box.hidden = false;
          box.replaceChildren(
            ...msg.lines.map((line) => {
              const row = document.createElement("div");
              row.className = "vb-step";
              row.textContent = line;
              return row;
            }),
          );
          if (chat) chat.scrollTop = chat.scrollHeight;
          return;
        }
        if (!msg || msg.type !== "streamChunk") return;
        const stream = document.querySelector(".vb-chat-stream");
        if (!stream) return;
        const hero = stream.querySelector(".vb-hero");
        if (hero) hero.remove();
        let body = stream.querySelector('.vb-msg-assistant[data-streaming="true"] .vb-msg-body');
        if (!body) {
          const wrap = document.createElement("div");
          wrap.className = "vb-msg vb-msg-assistant";
          wrap.dataset.streaming = "true";
          body = document.createElement("div");
          body.className = "vb-msg-body";
          wrap.appendChild(body);
          stream.appendChild(wrap);
        }
        body.textContent = String(msg.text || "");
        stream.scrollTop = stream.scrollHeight;
      });

      const chat = document.querySelector(".vb-chat-stream");
      if (chat) {
        // The page is rebuilt on every state change, which puts the chat back at its start.
        const shown = chat.querySelectorAll(".vb-msg");
        const place = (document.querySelector(".vb-tab.active")?.dataset.tab || "") + shown.length;
        if (document.querySelector('[data-action="stopGeneration"]')) chat.scrollTop = chat.scrollHeight;
        else if (saved().place === place) chat.scrollTop = saved().scroll || 0;
        else shown[shown.length - 1]?.scrollIntoView({ block: "start" });
        save({ place, scroll: chat.scrollTop });
        chat.addEventListener("scroll", () => save({ scroll: chat.scrollTop }));
      }

      const form = document.getElementById("vb-chat-form");
      const input = document.getElementById("vb-prompt");
      if (form && input) {
        // The page is rebuilt on every state change, so an unsent message has to be kept.
        input.value = saved().draft || "";
        input.addEventListener("input", () => save({ draft: input.value }));
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            form.requestSubmit();
          }
        });
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const prompt = input.value?.trim() || "";
          if (!prompt) return;
          input.value = "";
          save({ draft: "" });
          post({ type: "sendPrompt", prompt });
        });
      }
    })();
  </script>
</body>
</html>`;
}
