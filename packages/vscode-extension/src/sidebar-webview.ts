import {
  DEPLOY_PROVIDERS,
  DEPLOY_PROVIDER_IDS,
  type DeployProviderId,
} from "@vibecode/deployers";
import {
  DEFAULT_AI_MODELS,
  SITE_CATEGORY_NAMES,
  SITE_REGION_NAMES,
  type AiProviderId,
  type IdePersona,
  type SiteCategory,
  type SiteRegion,
  type VirtualFile,
  tr,
} from "@vibecode/studio-ui";
import type { AgentSettings, ChatPermission, CliDailyUsage } from "./agents/agent-controller.ts";
import { CLI_INFO, type CliStatus } from "./agents/cli-locator.ts";
import {
  MEETING_ROLE_IDS,
  type MeetingRecord,
  type MeetingRoleId,
  type SpecRunMode,
} from "./agents/meeting.ts";
import { autoModelLabel, groupModels, type AgentModel, type ModelFamily, type ModelLevel } from "./agents/models.ts";
import type { MemorySuggestion } from "./agents/project-memory.ts";
import type { Schedule } from "./agents/schedule.ts";
import { formatUiCheck } from "./agents/team-report.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  CLI_AGENT_IDS,
  isAcpAgentId,
  isCliAgentId,
  type AgentId,
  type ApiAgentId,
  type CliAgentId,
} from "./agents/types.ts";
import { formatMessageUsage, MODEL_PRICES_REVIEWED, type MessageUsage } from "./agents/usage.ts";
import type { ProposedFileBase } from "./agents/workspace-copy.ts";
import { listStarters } from "@vibecode/deployers";
import type { ClarifyQuestion } from "./clarify.ts";
import type { MachineTool } from "./machine-check.ts";
import { DEFAULT_TEAM_LIMITS } from "./agents/orchestrator.ts";
import type { PostApplyReport, TeamVerifiedStamp } from "./post-apply-check.ts";
import { describeTerminalFailure, type TerminalFailure } from "./terminal-failure.ts";
import type { SavedUndo } from "./agents/undo-store.ts";
import type { FileChange } from "./agents/workspace-copy.ts";
import type { Attachment } from "./attachments.ts";
import type { ChatStatus } from "./chat-session.ts";
import { listCommands } from "./command-list.ts";
import type { HookEventType, HookNoticeState } from "./hooks.ts";
import type { UiLanguage, UiLanguageSetting } from "./i18n.ts";
import type { OnboardingViewState } from "./onboarding.ts";
import { taskKey, type SpecKind, type SpecPart, type SpecState, type SpecSummary, type SpecTask } from "./specs.ts";
import type { WorkflowScope, WorkflowSummary } from "./workflows.ts";
import {
  escapeHtml,
  guideUrl,
  renderFileTypeBadge,
  renderRichChatMarkdown,
  svgIcon,
  pageColorsCss,
  type UiIconName,
} from "./webview-ui-kit.ts";

/** One agent answers, a team works on one request, or the team works on alone for a while. */
export type RunMode = "chat" | "team" | "autopilot";

interface MenuChoice {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
  /** On the button, where there is little room. */
  readonly short?: string;
}

export const noFileLabel = (en: boolean): string => (en ? "no file open" : "chưa mở tệp");

/** The name first: files of one long folder must not look the same when the row is narrow. */
function renderFilePath(path: string): string {
  const cut = path.lastIndexOf("/") + 1;
  const folder = cut > 0 ? `<span class="vb-file-dir">${escapeHtml(path.slice(0, cut - 1))}</span>` : "";
  return `<span class="vb-file-path" title="${escapeHtml(path)}"><span class="vb-file-name">${escapeHtml(path.slice(cut))}</span>${folder}</span>`;
}

function getRunModeChoices(en: boolean): readonly (MenuChoice & { readonly value: RunMode })[] {
  return en
    ? [
        { value: "chat", label: "Chat", hint: "One AI answers your prompt directly." },
        {
          value: "team",
          label: "Team",
          hint: "Multiple AIs plan, code in parallel, and review. Uses more quota or API credits.",
        },
        {
          value: "autopilot",
          label: "Autopilot",
          hint: "The team works autonomously toward a goal within your time budget.",
        },
      ]
    : [
        { value: "chat", label: "Chat", hint: "Một AI trả lời câu hỏi của bạn." },
        {
          value: "team",
          label: "Team",
          hint: "Nhiều AI cùng lập kế hoạch, viết code và rà soát. Tốn nhiều hạn mức hoặc tiền API hơn.",
        },
        {
          value: "autopilot",
          label: "Autopilot",
          hint: "Cả đội tự làm một mục tiêu dài cho tới khi hết giờ bạn chọn.",
        },
      ];
}

function getSpecModeChoices(en: boolean): readonly (MenuChoice & { readonly value: SpecRunMode })[] {
  return en
    ? [
        { value: "solo", label: "Solo", hint: "One AI writes the spec right away." },
        {
          value: "meeting",
          label: "Meeting",
          hint: "Three AIs weigh in and debate; you decide before the spec is written.",
        },
      ]
    : [
        { value: "solo", label: "Solo", hint: "Một AI viết đặc tả ngay." },
        {
          value: "meeting",
          label: "Meeting",
          hint: "Ba AI góp ý và phản biện, bạn chốt rồi mới viết đặc tả.",
        },
      ];
}

function getPersonaChoices(en: boolean): readonly (MenuChoice & { readonly value: IdePersona })[] {
  return en
    ? [
        { value: "dev", label: "Vibe", hint: "Concise, production-ready answers." },
        { value: "teach", label: "Teach", hint: "Step-by-step explanations for learners." },
        { value: "fde", label: "FDE", hint: "MCP tools, Golden Dataset evals, traces & handover." },
      ]
    : [
        { value: "dev", label: "Vibe", hint: "Trả lời gọn, đi thẳng vào việc." },
        { value: "teach", label: "Teach", hint: "Giải thích từng bước, hợp với người mới học." },
        { value: "fde", label: "FDE", hint: "Công cụ MCP, kiểm thử Eval, nhật ký chạy và bàn giao." },
      ];
}

function getPermissionChoices(en: boolean): readonly (MenuChoice & { readonly value: ChatPermission })[] {
  return en
    ? [
        { value: "plan", label: "Plan only", short: "Plan", hint: "The AI looks at the project and writes a plan. It proposes no files." },
        { value: "ask", label: "Ask me", short: "Ask", hint: "You look at each proposed file and apply it yourself." },
        { value: "accept", label: "Accept edits", short: "Accept", hint: "Proposed files are applied at once. You can undo them. Files with secrets still wait for you." },
      ]
    : [
        { value: "plan", label: "Plan only", short: "Plan", hint: "AI xem dự án rồi viết kế hoạch, không đề xuất tệp nào." },
        { value: "ask", label: "Ask me", short: "Ask", hint: "Bạn xem từng tệp AI đề xuất rồi tự bấm áp dụng." },
        { value: "accept", label: "Accept edits", short: "Accept", hint: "Tệp AI đề xuất được áp dụng ngay và hoàn tác được. Tệp chứa khóa bí mật vẫn chờ bạn." },
      ];
}

function getEffortChoices(en: boolean): readonly MenuChoice[] {
  return en
    ? [
        { value: "", label: "Auto", hint: "Each AI decides how long to think." },
        { value: "low", label: "Low", hint: "Fast, for small tasks." },
        { value: "medium", label: "Medium", hint: "Balanced." },
        { value: "high", label: "High", hint: "Slower, for harder tasks." },
        { value: "max", label: "Max", hint: "The longest thinking. Uses the most quota." },
      ]
    : [
        { value: "", label: "Tự động", hint: "Mỗi AI tự quyết định nghĩ bao lâu." },
        { value: "low", label: "Thấp", hint: "Nhanh, cho việc nhỏ." },
        { value: "medium", label: "Vừa", hint: "Cân bằng." },
        { value: "high", label: "Cao", hint: "Chậm hơn, cho việc khó." },
        { value: "max", label: "Tối đa", hint: "Nghĩ lâu nhất và tốn nhiều hạn mức nhất." },
      ];
}

/**
 * Collapses raw `<vibe-file path="...">...</vibe-file>` XML blocks (including unclosed mid-stream
 * blocks and partial trailing tags) into friendly single-line file-write indicators during live streaming.
 */
export function formatLiveStreamPreview(rawText: string, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  const writing = (p: string) =>
    en ? `[Writing file: ${p}...]` : `[Đang viết tệp: ${p}...]`;
  const preparing = en ? "[Writing file...]" : "[Đang viết tệp...]";

  return String(rawText || "")
    .replace(
      /<vibe-file\s+path=["']([^"']+)["']\s*>[\s\S]*?<\/vibe-file>/gi,
      (_m, p: string) => `\n${writing(String(p).trim())}\n`,
    )
    .replace(
      /<vibe-file\s+path=["']([^"']+)["']\s*>[\s\S]*$/i,
      (_m, p: string) => `\n${writing(String(p).trim())}\n`,
    )
    .replace(/<vibe-(?:file|read|delete)\b[^>]*$/i, `\n${preparing}`)
    .replace(/<\/?vibe-[a-z-]*$/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A button that opens its choices above it. Choosing one posts `action` with the value. */
function renderMenu(
  action: string,
  icon: string,
  name: string,
  choices: readonly MenuChoice[],
  current: string,
  extraHtml = "",
): string {
  const id = `vb-menu-${action}`;
  const items = choices
    .map(
      ({ value, label, hint }) =>
        `<button type="button" class="vb-menu-item" role="menuitemradio" aria-checked="${value === current}" data-action="${action}" data-value="${value}"><span class="vb-menu-check">${value === current ? svgIcon("check", 13) : ""}</span><span><b>${label}</b><small>${hint}</small></span></button>`,
    )
    .join("");
  const chosen = choices.find((c) => c.value === current);
  return `<button type="button" class="vb-mode-btn" popovertarget="${id}" aria-haspopup="menu" aria-label="${name}: ${chosen?.label ?? ""}" title="${name}: ${chosen?.label ?? ""}">${icon}<span>${chosen?.short ?? chosen?.label ?? ""}</span>${svgIcon("chevronDown", 11)}</button><div id="${id}" class="vb-menu" role="menu" aria-label="${name}" popover>${items}${extraHtml}</div>`;
}

/** What goes along with a message, all behind the + button. */
function renderAddMenu(strixOptIn: boolean, en: boolean): string {
  const name = en ? "Add to the message" : "Thêm vào tin nhắn";
  const item = (attrs: string, icon: string, label: string, hint: string) =>
    `<button type="button" class="vb-menu-item" ${attrs}><span class="vb-menu-check">${icon}</span><span><b>${label}</b><small>${hint}</small></span></button>`;
  return `<button type="button" class="vb-icon-btn" popovertarget="vb-menu-add" aria-haspopup="menu" aria-label="${name}" title="${name}">${svgIcon("plus", 16)}</button>
    <div id="vb-menu-add" class="vb-menu" role="menu" aria-label="${name}" popover>
      ${item('role="menuitem" data-action="pickAttachments"', svgIcon("paperclip", 14), en ? "Images or files" : "Ảnh hoặc tệp", en ? "Or paste with Ctrl+V, or drop them here" : "Hoặc dán bằng Ctrl+V, kéo thả vào đây")}
      ${item('role="menuitem" id="vb-add-mention"', '<b aria-hidden="true">@</b>', en ? "File or folder of the project" : "Tệp, thư mục trong dự án", en ? "Or type @ in the box" : "Hoặc gõ @ trong ô chat")}
      ${item('role="menuitem" id="vb-commands"', '<b aria-hidden="true">/</b>', en ? "All commands" : "Tất cả lệnh", en ? "Or type / in the empty box" : "Hoặc gõ / khi ô đang trống")}
      ${item(`role="menuitemcheckbox" aria-checked="${strixOptIn}" data-action="toggleStrixOptIn"`, svgIcon(strixOptIn ? "check" : "shield", 14), en ? "Security check" : "Check bảo mật", en ? "The AI also checks the security of the code. Uses extra tokens" : "AI kiểm tra thêm bảo mật của code. Tốn thêm token")}
    </div>`;
}

export type SidebarTabId = "vibe" | "spec" | "deploy" | "settings";

export interface SidebarChatMessage {
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly files?: readonly VirtualFile[];
  /** Baseline hashes/text captured at turn start for safe 3-way merging across tabs. */
  readonly fileBases?: Readonly<Record<string, ProposedFileBase>>;
  /** Paths in `files` or `changes` that the user already applied. */
  applied?: readonly string[];
  /** Paths that 3-way merged with concurrent edits during an earlier or current Apply. */
  mergedPaths?: readonly string[];
  /** Result of a Team run. These are applied with conflict checks and can be undone. */
  readonly changes?: readonly FileChange[];
  /** The proposed files were too big to keep after a restart. */
  readonly filesNotSaved?: boolean;
  /** What Undo needs after a restart. */
  readonly savedUndo?: SavedUndo;
  readonly action?: "openFolder" | "runPlan";
  /** Names of what was sent along. */
  readonly attached?: readonly string[];
  /** The same things with their content, until the editor is closed. */
  readonly sent?: readonly Attachment[];
  /** [Part 1] Post-apply verification status & report shown below the message. */
  postApply?: PostApplyReport;
  /** [Part 1] Commands and UI Check already verified by a Team/Autopilot run (RAM only). */
  readonly verifiedByTeam?: TeamVerifiedStamp;
  /** [Part 2] Suggested project notes for .vibecode/memory.md awaiting user confirmation. */
  memorySuggestion?: MemorySuggestion;
  /** [Part 2] Token count, estimated API cost, or CLI-reported quota summary. */
  readonly usage?: MessageUsage;
  /** [Part 3] Multi-role specification meeting record and decision state. */
  meeting?: MeetingRecord;
  /** [v1.6.0 - /compact] Number of older chat messages summarized into this message. */
  readonly compactedCount?: number;
  /** [v1.6.0 - Merge Arbiter] Relative paths resolved by AI Semantic Merge Arbiter (always requires manual diff review). */
  arbiterMergedPaths?: readonly string[];
}

export type SidebarSpecItem =
  | SpecSummary
  | {
      readonly slug: string;
      readonly title: string;
      readonly kind: SpecKind;
      readonly hasRequirements?: boolean;
      readonly hasDesign?: boolean;
      readonly hasTasks?: boolean;
      readonly tasksDone?: number;
      readonly tasksTotal?: number;
      readonly totalTasks?: number;
      readonly doneTasks?: number;
      readonly parts?: readonly SpecPart[];
      readonly updatedAtMs: number;
    };

export interface SidebarHookNotice {
  readonly id?: string;
  readonly hookId: string;
  readonly title?: string;
  readonly hookName?: string;
  readonly event?: HookEventType;
  readonly status: "running" | "passed" | "failed" | "prompt-ready";
  readonly detail?: string;
  readonly activeCommand?: string;
  readonly failure?: TerminalFailure;
  readonly pendingPrompt?: {
    readonly text?: string;
    readonly workflowSlug?: string;
    readonly filePath?: string;
  };
}

export interface SidebarChatEntry {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly openedAt: number | null;
  readonly status: ChatStatus;
  readonly unread: boolean;
  readonly hasProposal: boolean;
}

export interface SidebarEcosystemRow {
  readonly id: string;
  readonly label: string;
  readonly pack: string;
  readonly installed: boolean;
}

export interface SidebarWebviewState {
  readonly chatId?: string;
  readonly openCommands?: boolean;
  /** Text to put into the message box in place of what is there. */
  readonly draft?: string | null;
  /** All chats, the newest first. */
  readonly chats?: readonly SidebarChatEntry[];
  readonly attachments?: readonly Pick<Attachment, "id" | "kind" | "name">[];
  readonly queue?: readonly { readonly id: string; readonly text: string; readonly files: number }[];
  /** The part of the answer that is there already. */
  readonly streamText?: string;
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
  /** Only for the Specs tab. Null when the project has no spec. */
  readonly spec?: SpecState | null;
  readonly hasWorkspaceFolder: boolean;
  readonly undoableMessages: readonly number[];
  /** A command that failed in a terminal, until the user deals with it. */
  readonly terminalFailure?: TerminalFailure | null;
  /** Libraries of package.json that are not installed. */
  readonly missingLibraries?: number;
  readonly isEmptyProject?: boolean;
  /** Quick choices about a short request, before the AI starts. */
  readonly clarify?: readonly ClarifyQuestion[];
  /** Null until the first look at this computer is done. */
  readonly machine?: readonly MachineTool[] | null;
  /** Kind of website the Vietnam law and SEO rules are on for, or null. */
  readonly siteRules: SiteCategory | null;
  readonly siteRegion: SiteRegion;
  readonly deployProvider: DeployProviderId;
  readonly onboarding?: OnboardingViewState;
  readonly uiLanguage?: UiLanguage;
  readonly uiLanguageSetting?: UiLanguageSetting;
  readonly postApplyCheck?: boolean;
  readonly postApplySummary?: string;
  readonly workflows?: readonly WorkflowSummary[];
  readonly suggestMemory?: boolean;
  readonly showUsage?: boolean;
  readonly specMode?: SpecRunMode;
  readonly specs?: readonly SidebarSpecItem[];
  readonly activeSpecSlug?: string;
  readonly activePowers?: readonly {
    readonly slug: string;
    readonly title: string;
    readonly scope: WorkflowScope;
    readonly reason: "explicit" | "pinned" | "auto-trigger";
  }[];
  readonly suggestedPowers?: readonly { readonly slug: string; readonly title: string }[];
  readonly hookNotice?: HookNoticeState | SidebarHookNotice | null;
  readonly liveFeedSummary?: {
    readonly stageLabel: string;
    readonly activeCount: number;
    readonly paused: boolean;
  } | null;
}

function specKindLabel(kind: SpecKind): string {
  if (kind === "bugfix") return tr("Sửa lỗi");
  if (kind === "quick") return tr("Nhanh");
  return tr("Tính năng");
}

function specProgressCounts(item: SidebarSpecItem): { readonly done: number; readonly total: number } {
  const done =
    "doneTasks" in item && typeof item.doneTasks === "number"
      ? item.doneTasks
      : "tasksDone" in item && typeof item.tasksDone === "number"
        ? item.tasksDone
        : 0;
  const total =
    "totalTasks" in item && typeof item.totalTasks === "number"
      ? item.totalTasks
      : "tasksTotal" in item && typeof item.tasksTotal === "number"
        ? item.tasksTotal
        : 0;
  return { done, total };
}

/** The task list of the spec, with a button that gives one task to the AI. */
function renderSpec(state: SidebarWebviewState, en: boolean): string {
  const { spec } = state;
  const row = (task: SpecTask) => {
    const key = escapeHtml(taskKey(task));
    return `<div class="vb-task"${task.done ? " data-done" : ""}>
        <button type="button" class="vb-task-box" role="checkbox" aria-checked="${task.done}" data-action="specToggle" data-value="${key}" aria-label="${escapeHtml(task.text)}" title="${task.done ? (en ? "Mark as not done" : "Đánh dấu chưa xong") : en ? "Mark as done" : "Đánh dấu đã xong"}">${task.done ? svgIcon("check", 11) : ""}</button>
        <span class="vb-task-text"${task.details ? ` title="${escapeHtml(task.details)}"` : ""}>${escapeHtml(task.text).replace(/`([^`]+)`/g, "<code>$1</code>")}</span>
        ${task.done ? "" : `<button type="button" class="vb-btn-sm" data-action="specTask" data-value="${key}" title="${en ? "Give only this task to the AI, with the requirements it must meet" : "Giao riêng việc này cho AI, kèm các yêu cầu cần đạt"}">${svgIcon("play", 11)}<span>${en ? "Do this" : "Làm việc này"}</span></button>`}
      </div>`;
  };
  const open = spec?.tasks.filter((t) => !t.done) ?? [];
  const done = spec?.tasks.filter((t) => t.done) ?? [];
  const rawSpecs = state.specs ?? [];
  const activeSlug = state.activeSpecSlug || rawSpecs[0]?.slug || "default";
  const fallbackSpecs: readonly SidebarSpecItem[] =
    rawSpecs.length > 0
      ? rawSpecs
      : spec
        ? [
            {
              slug: activeSlug,
              title: activeSlug === "default" ? tr("Đặc tả chung") : activeSlug,
              kind: "feature",
              doneTasks: done.length,
              totalTasks: spec.tasks.length,
              updatedAtMs: 0,
            },
          ]
        : [];
  const activeItem =
    fallbackSpecs.find((s) => s.slug === activeSlug) ??
    fallbackSpecs[0] ??
    null;
  const activeTitle = activeItem
    ? activeItem.title || (activeItem.slug === "default" ? tr("Đặc tả chung") : activeItem.slug)
    : tr("Đặc tả chung");
  const activeCounts = activeItem ? specProgressCounts(activeItem) : { done: done.length, total: spec?.tasks.length ?? 0 };
  const switcherHtml =
    fallbackSpecs.length > 0
      ? `<div class="vb-card vb-spec-bar">
          <div class="vb-spec-bar-row">
            <button type="button" class="vb-spec-switch-btn" popovertarget="vb-menu-specs" aria-haspopup="menu" aria-label="${escapeHtml(tr("Chọn bộ đặc tả"))}" title="${escapeHtml(activeTitle)}">
              ${svgIcon("layers", 13)}
              <span class="vb-spec-switch-title">${escapeHtml(activeTitle)}</span>
              ${activeItem ? `<span class="vb-pill">${escapeHtml(specKindLabel(activeItem.kind))}</span>` : ""}
              ${activeCounts.total > 0 ? `<small class="vb-spec-switch-count">${activeCounts.done}/${activeCounts.total}</small>` : ""}
              ${svgIcon("chevronDown", 11)}
            </button>
            <button type="button" class="vb-btn-sm" data-action="createSpec" title="${escapeHtml(tr("Tạo đặc tả mới"))}">${svgIcon("plus", 12)}<span>${tr("Đặc tả mới")}</span></button>
          </div>
          <div id="vb-menu-specs" class="vb-menu" role="menu" aria-label="${escapeHtml(tr("Chọn bộ đặc tả"))}" popover>
            <div class="vb-menu-search-wrap vb-spec-search-wrap">
              <input type="search" id="vb-spec-search" class="vb-spec-search" placeholder="${escapeHtml(tr("Tìm đặc tả…"))}" aria-label="${escapeHtml(tr("Tìm đặc tả"))}" autocomplete="off" />
            </div>
            <div class="vb-spec-menu-list">
              ${fallbackSpecs
                .map((item) => {
                  const isCurrent = item.slug === (activeItem?.slug ?? activeSlug);
                  const title = item.title || (item.slug === "default" ? tr("Đặc tả chung") : item.slug);
                  const counts = specProgressCounts(item);
                  const kindText = specKindLabel(item.kind);
                  const meta = counts.total > 0 ? `${kindText} · ${counts.done}/${counts.total}` : kindText;
                  return `<button type="button" class="vb-menu-item vb-menu-row vb-spec-menu-opt" role="menuitemradio" aria-checked="${isCurrent}" ${isCurrent ? 'aria-current="true"' : ""} data-action="switchSpec" data-slug="${escapeHtml(item.slug)}" data-search="${escapeHtml(`${title} ${item.slug} ${kindText}`)}"><span class="vb-menu-check">${isCurrent ? svgIcon("check", 13) : ""}</span><b>${escapeHtml(title)}</b><small>${escapeHtml(meta)}</small></button>`;
                })
                .join("")}
            </div>
            <div class="vb-menu-empty vb-spec-menu-empty" hidden>${tr("Không tìm thấy đặc tả phù hợp")}</div>
            <hr class="vb-menu-line">
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="feature"><span class="vb-menu-check">${svgIcon("plus", 13)}</span><b>${tr("Đặc tả tính năng mới")}</b><small>${tr("Tính năng")}</small></button>
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="bugfix"><span class="vb-menu-check">${svgIcon("bug", 13)}</span><b>${tr("Đặc tả sửa lỗi")}</b><small>${tr("Sửa lỗi")}</small></button>
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="quick"><span class="vb-menu-check">${svgIcon("bolt", 13)}</span><b>${tr("Đặc tả nhanh")}</b><small>${tr("Nhanh")}</small></button>
          </div>
        </div>`
      : "";
  const names: Record<SpecPart, string> = en
    ? { requirements: "Requirements", design: "Design", tasks: "Tasks" }
    : { requirements: "Yêu cầu", design: "Thiết kế", tasks: "Việc cần làm" };
  const create = `<button type="button" class="vb-btn" data-action="newSpec">${svgIcon("plus", 14)}<span>${en ? "Create New Spec" : "Tạo đặc tả mới"}</span></button>`;
  const list = spec
    ? `<div class="vb-card">
        <div class="vb-task-head"><span class="vb-group-title">${names.tasks}</span>${spec.tasks.length ? `<small>${en ? `${done.length} of ${spec.tasks.length} done` : `Xong ${done.length}/${spec.tasks.length}`}</small>` : ""}</div>
        ${spec.tasks.length ? `<progress class="vb-task-bar" max="${spec.tasks.length}" value="${done.length}" aria-label="${en ? "Finished tasks" : "Việc đã xong"}"></progress>` : `<div class="vb-hero-sub">${en ? "No tasks yet. Describe the feature in the box below and the AI writes them, or open Tasks and write your own." : "Chưa có việc nào. Mô tả tính năng ở ô bên dưới để AI viết, hoặc mở Việc cần làm để tự viết."}</div>`}
        ${open.map(row).join("")}
        ${done.length ? `<details class="vb-group" data-keep="spec-done"><summary><span class="vb-hero-sub">${en ? "Done" : "Đã xong"} (${done.length})</span></summary><div class="vb-group-body">${done.map(row).join("")}</div></details>` : ""}
        <div class="vb-task-files">${spec.parts.map((part) => `<button type="button" class="vb-btn-sm" data-action="specOpen" data-value="${part}">${svgIcon("code", 11)}<span>${names[part]}</span></button>`).join("")}</div>
      </div>`
    : `<div class="vb-card">
        <div class="vb-group-title">${en ? "Agree on it before the code" : "Thống nhất trước khi viết code"}</div>
        <div class="vb-hero-sub">${en ? "Describe the feature in the box below. The AI writes the requirements with acceptance criteria, the design and the tasks. Then give it one task at a time." : "Mô tả tính năng ở ô bên dưới. AI viết yêu cầu kèm tiêu chí nghiệm thu, thiết kế và danh sách việc. Sau đó bạn giao từng việc một."}</div>
        ${create}
      </div>`;
  const tool = (action: string, icon: string, name: string, hint: string) =>
    `<button type="button" class="vb-quick-card" data-action="${action}">${svgIcon(icon as Parameters<typeof svgIcon>[0], 13)}<span>${name}<small>${hint}</small></span></button>`;
  return `${switcherHtml}${list}
    <details class="vb-group vb-card" data-keep="spec-tools"><summary><span class="vb-group-title">${en ? "More tools" : "Công cụ khác"}</span><small>${en ? "From a Git branch, release notes, templates" : "Từ nhánh Git, ghi chú phát hành, mẫu riêng"}</small></summary>
      <div class="vb-group-body">
        ${tool("specFromBranch", "git", en ? "Write a spec from a branch" : "Viết đặc tả từ nhánh Git", en ? "For code that exists already" : "Cho phần code đã làm rồi")}
        ${tool("releaseNotes", "sparkle", en ? "Write release notes" : "Viết ghi chú phát hành", en ? "What is new for users, from the commits" : "Có gì mới cho người dùng, lấy từ các commit")}
        ${tool("specTemplates", "layers", en ? "Use your own templates" : "Dùng mẫu của riêng bạn", en ? "New specs follow your headings" : "Đặc tả mới viết theo đề mục của bạn")}
        ${spec ? tool("newSpec", "plus", en ? "Create New Spec" : "Tạo đặc tả mới", en ? "Add another feature, bugfix, or quick spec" : "Thêm bộ đặc tả tính năng, sửa lỗi hoặc nhanh") : ""}
      </div>
    </details>`;
}

function renderHookNotice(notice: HookNoticeState | SidebarHookNotice | null | undefined): string {
  if (!notice || notice.status === "passed") return "";
  const rawName = ("title" in notice && notice.title) || ("hookName" in notice && notice.hookName) || notice.hookId;
  const rawDetail =
    ("detail" in notice && notice.detail) ||
    (notice.status === "running"
      ? notice.activeCommand
      : notice.status === "failed"
        ? notice.failure?.preview || (notice.failure ? describeTerminalFailure(notice.failure) : notice.activeCommand)
        : notice.pendingPrompt?.filePath || notice.pendingPrompt?.workflowSlug || notice.pendingPrompt?.text) ||
    "";
  const hookIdAttr = escapeHtml(notice.hookId);
  if (notice.status === "running") {
    return `<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(tr`Đang chạy Hook "${rawName}"…`)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
  }
  if (notice.status === "failed") {
    const headline = notice.activeCommand
      ? tr`Hook "${rawName}" báo lỗi khi chạy ${notice.activeCommand}.`
      : tr`Hook "${rawName}" báo lỗi.`;
    return `<div class="vb-notice vb-notice-error" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(headline)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixHookFailure" data-hook-id="${hookIdAttr}">${tr("Nhờ AI sửa")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
  }
  return `<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(tr`Hook "${rawName}" sẵn sàng rà soát.`)}</b>${rawDetail ? `<small>${escapeHtml(rawDetail)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runHookPrompt" data-hook-id="${hookIdAttr}">${tr("Chạy rà soát")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissHookNotice" aria-label="${escapeHtml(tr("Ẩn thông báo Hook"))}">${svgIcon("close", 12)}</button>
    </div>`;
}

/** Also sent alone, so that the page is not built again while the user writes. */
export function renderNotices(
  failure: TerminalFailure | null | undefined,
  missingLibraries = 0,
  hookNotice?: HookNoticeState | SidebarHookNotice | null,
): string {
  const hookHtml = renderHookNotice(hookNotice);
  if (!failure && !missingLibraries) return hookHtml;
  // One at a time between terminal failure and missing libraries; hook notice renders alongside if active.
  if (!failure) {
    return `${hookHtml}<div class="vb-notice" role="status">
      <div class="vb-notice-text"><b>${tr`Dự án có ${missingLibraries} thư viện chưa cài.`}</b></div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="installLibraries">${tr("Cài thư viện")}</button>
      <button type="button" class="vb-btn-sm" data-action="installLater">${tr("Để sau")}</button>
    </div>`;
  }
  return `${hookHtml}<div class="vb-notice vb-notice-error" role="status">
      <div class="vb-notice-text"><b>${escapeHtml(describeTerminalFailure(failure))}</b>${failure.preview ? `<small>${escapeHtml(failure.preview)}</small>` : ""}</div>
      <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixTerminalError" data-value="${failure.id}">${tr("Nhờ AI sửa")}</button>
      <button type="button" class="vb-pill-x" data-action="dismissTerminalError" aria-label="${tr("Ẩn thông báo lỗi này")}">${svgIcon("close", 12)}</button>
    </div>`;
}

function renderClarify(questions: readonly ClarifyQuestion[] | undefined): string {
  if (!questions?.length) return "";
  return `<div class="vb-card vb-clarify">
      <div class="vb-group-title">${tr("Chọn nhanh vài ý để AI làm đúng hơn")}</div>
      ${questions
        .map(
          ({ question, options }, i) => `<fieldset><legend>${escapeHtml(question)}</legend><div class="vb-chips">${options
            .map((option, n) => `<label><input type="radio" name="vb-clarify-${i}" value="${n}" />${escapeHtml(option)}</label>`)
            .join("")}</div></fieldset>`,
        )
        .join("")}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="clarifyContinue">${tr("Tiếp tục")}</button>
        <button type="button" class="vb-btn-sm" data-action="clarifySkip">${tr("Bỏ qua")}</button>
      </div>
    </div>`;
}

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

function renderOnboardingGuide(state: SidebarWebviewState, en: boolean): string {
  const ob = state.onboarding;
  if (!ob?.visible) return "";

  const activeStep = Math.max(0, Math.min(3, Math.trunc(ob.activeStep)));
  const stepItems = en
    ? ([
        { label: "1. Connect AI", done: ob.aiReady },
        { label: "2. Open Folder", done: ob.folderReady },
        { label: "3. Build App", done: ob.promptTried },
        { label: "4. Preview & Deploy", done: false },
      ] as const)
    : ([
        { label: "1. Kết nối AI", done: ob.aiReady },
        { label: "2. Mở thư mục", done: ob.folderReady },
        { label: "3. Tạo web/app", done: ob.promptTried },
        { label: "4. Xem & Đưa lên mạng", done: false },
      ] as const);
  const doneCount = stepItems.filter((s) => s.done).length;
  const progressPct = Math.max(8, Math.round((doneCount / 4) * 100));

  const pillsHtml = stepItems
    .map(
      (item, idx) =>
        `<button type="button" class="vb-onboard-pill ${activeStep === idx ? "active" : ""} ${item.done ? "done" : ""}" data-action="setOnboardingStep" data-step="${idx}">
          <span>${escapeHtml(item.label)}</span>
          ${item.done ? `<span class="vb-onboard-check">${svgIcon("check", 11)}</span>` : ""}
        </button>`,
    )
    .join("");

  let bodyHtml = "";
  if (activeStep === 0) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 1: Connect your AI assistant</span>
        ${
          ob.aiReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>AI ready!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Not connected</span>'
        }
      </div>
      <div class="vb-hero-sub">Sign in with your existing Claude, ChatGPT, or Google CLI subscription, or enter your own API key.</div>
      <div class="vb-onboard-actions">
        ${
          state.activeTab !== "settings"
            ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="onboardingGoSettings"><span>Open AI Settings</span>${svgIcon("arrowRight", 11)}</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Next: Step 2</span>${svgIcon("arrowRight", 11)}</button>`
            : `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="configureKey">Enter API Key</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Next: Step 2</span>${svgIcon("arrowRight", 11)}</button>`
        }
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 1: Kết nối trợ lý AI</span>
        ${
          ob.aiReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã kết nối AI sẵn sàng!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Chưa kết nối AI</span>'
        }
      </div>
      <div class="vb-hero-sub">Bạn có thể đăng nhập tài khoản Claude / ChatGPT / Google có sẵn (bấm Cài rồi Đăng nhập bên dưới), hoặc dùng API Key miễn phí.</div>
      <div class="vb-onboard-actions">
        ${
          state.activeTab !== "settings"
            ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="onboardingGoSettings"><span>Mở phần Kết nối AI</span>${svgIcon("arrowRight", 11)}</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Sang Bước 2</span>${svgIcon("arrowRight", 11)}</button>`
            : `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="configureKey">Nhập API Key nhanh</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Sang Bước 2</span>${svgIcon("arrowRight", 11)}</button>`
        }
      </div>`;
  } else if (activeStep === 1) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 2: Choose a project folder</span>
        ${
          ob.folderReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Folder open!</span></span>`
            : '<span class="vb-pill vb-pill-warn">No folder selected</span>'
        }
      </div>
      <div class="vb-hero-sub">Each website or app lives in a folder on your computer. Create a new empty folder and open it.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">Open / Create Folder</button>
        <button type="button" class="vb-btn-sm" data-action="createFromTemplate">Start from a template</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="2"><span>Next: Step 3</span>${svgIcon("arrowRight", 11)}</button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 2: Chọn thư mục lưu dự án</span>
        ${
          ob.folderReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã mở thư mục dự án!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Chưa chọn thư mục</span>'
        }
      </div>
      <div class="vb-hero-sub">Mỗi trang web hoặc công cụ sẽ nằm trong 1 thư mục trên máy tính của bạn. Bạn có thể tạo một thư mục trống mới rồi chọn nó.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">Chọn / Tạo Thư mục</button>
        <button type="button" class="vb-btn-sm" data-action="createFromTemplate">Bắt đầu từ mẫu</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="2"><span>Sang Bước 3</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;
  } else if (activeStep === 2) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 3: Describe what you want in plain language</span>
        ${ob.promptTried ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>First prompt sent!</span></span>` : ""}
      </div>
      <div class="vb-hero-sub">Type your request in the chat box below (or try the sample prompt). When AI finishes, click <b>Apply</b> to write files to your folder.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-quick-prompt="Build a modern personal portfolio website (clean HTML, CSS, and vanilla JS with Light/Dark mode and responsive layout).">Try Building a Portfolio Site</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="3"><span>Next: Step 4</span>${svgIcon("arrowRight", 11)}</button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 3: Ra lệnh bằng tiếng Việt tự nhiên</span>
        ${ob.promptTried ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã thử gửi lệnh!</span></span>` : ""}
      </div>
      <div class="vb-hero-sub">Chỉ cần gõ yêu cầu bằng tiếng Việt vào ô chat dưới cùng (hoặc bấm thử mẫu bên dưới). Khi AI làm xong, bấm nút <b>Áp dụng</b> để lưu vào thư mục.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-quick-prompt="Tạo trang web giới thiệu cá nhân hiện đại (HTML, CSS, JS thuần, có giao diện Sáng/Tối, đẹp trên cả điện thoại và máy tính).">Thử tạo Website Profile cá nhân</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="3"><span>Sang Bước 4</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;
  } else {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 4: Preview &amp; Deploy for Free</span>
      </div>
      <div class="vb-hero-sub">Click Live Preview to view your site in the browser, or publish for free to Cloudflare, Vercel, or Netlify.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="livePreview">Preview in Browser</button>
        <button type="button" class="vb-btn-sm" data-action="onboardingGoDeploy">Open Deploy Tab</button>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${svgIcon("check", 11)}<span>Finish Guide</span></button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 4: Xem thử kết quả &amp; Đưa lên mạng miễn phí</span>
      </div>
      <div class="vb-hero-sub">Bấm Xem thử để mở trang web vừa tạo trên trình duyệt, hoặc đưa lên mạng miễn phí (Cloudflare, Vercel, Netlify). Ngoài ra 2 nút bên trái giúp bạn tạo quy trình tự động n8n &amp; chạy lịch 24/7.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="livePreview">Xem thử trên trình duyệt</button>
        <button type="button" class="vb-btn-sm" data-action="onboardingGoDeploy">Mở mục Đưa lên mạng</button>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${svgIcon("check", 11)}<span>Hoàn tất hướng dẫn</span></button>
      </div>`;
  }

  return `<div class="vb-onboard-card">
      <div class="vb-onboard-head">
        <span class="vb-onboard-title">
          <span style="color:var(--vb-accent-text);display:inline-flex;">${svgIcon("graduation", 14)}</span>
          <span>${en ? `Beginner Quick-Start Guide (${doneCount}/4)` : `Hướng dẫn nhanh cho người mới (${doneCount}/4)`}</span>
        </span>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${en ? "Hide guide" : "Ẩn hướng dẫn"}</button>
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

/** Who answers now, with which model. Without a model the AI decides. */
function modelInUse(state: SidebarWebviewState): { agent: AgentId; model: string; family?: ModelFamily; level?: ModelLevel } {
  const { engine } = state.agentSettings;
  const agent: AgentId = engine === "api" ? (API_AGENT_IDS.find((id) => apiProviderOf(id) === state.provider) ?? "api-gemini") : engine;
  const model = isCliAgentId(agent) ? (state.agentSettings.models[agent] ?? "") : modelOfApi(agent, state);
  const family = groupModels(state.agentModels[agent] ?? []).find((f) => f.models.some((m) => m.id === model));
  return { agent, model, family, level: family?.models.find((m) => m.id === model)?.level };
}

const levelLabel = (level: ModelLevel, en: boolean): string =>
  ({
    none: en ? "Off" : "Không nghĩ",
    minimal: en ? "Minimal" : "Rất thấp",
    low: en ? "Low" : "Thấp",
    medium: en ? "Medium" : "Vừa",
    high: en ? "High" : "Cao",
    xhigh: en ? "Extra high" : "Rất cao",
    max: en ? "Max" : "Tối đa",
  })[level];

/** So many models of the AI in use are shown at once. The others are one step away. */
const FIRST_MODELS = 5;

/** The AI, its model and how long it thinks, in one button. Each step opens beside the one before. */
function renderModelMenu(state: SidebarWebviewState, en: boolean): string {
  const using = modelInUse(state);
  const effort = state.agentSettings.effort ?? "";
  const effortLabel = getEffortChoices(en).find((c) => c.value === effort)?.label ?? "";
  const levelNow = using.level ? levelLabel(using.level, en) : effortLabel;
  const check = (on: boolean) => `<span class="vb-menu-check">${on ? svgIcon("check", 13) : ""}</span>`;
  const pick = (action: string, value: string, name: string, on: boolean): string =>
    `<button type="button" class="vb-menu-item vb-menu-row" role="menuitemradio" aria-checked="${on}" data-action="${action}" data-value="${escapeHtml(value)}">${check(on)}<b>${escapeHtml(name)}</b></button>`;
  /** A row with a menu of its own beside it. It sits inside the parent, so that the parent stays open. */
  const open = (id: string, name: string, note: string, on: boolean, body: string, title = ""): string =>
    `<button type="button" class="vb-menu-item vb-menu-row" role="menuitem" aria-haspopup="menu" aria-expanded="false" ${on ? 'aria-current="true"' : ""} data-menu-open="${escapeHtml(id)}">${check(on)}<b>${escapeHtml(name)}</b><small>${escapeHtml(note)}</small><span class="vb-menu-next" aria-hidden="true">${svgIcon("chevronRight", 12)}</span></button><div class="vb-menu vb-submenu" role="menu" aria-label="${escapeHtml(name)}" popover>${title ? `<div class="vb-menu-title">${escapeHtml(title)}</div>` : ""}${body}</div>`;
  const levelTitle = en ? "Thinking level" : "Mức suy nghĩ";

  /** Every model opens its thinking levels: its own ones, or the general ones of the app. */
  const generalLevels = (agent: AgentId, model: string, name: string, on: boolean): string => {
    const id = `${agent}|${model}`;
    const body = getEffortChoices(en).map((c) => pick("setModel", `${id}|${c.value}`, c.label, on && c.value === effort)).join("");
    return open(id, name, on ? effortLabel : "", on, body, levelTitle);
  };

  /** One row per model. */
  const rowsOf = (agent: AgentId): { row: string; on: boolean }[] => {
    const models = state.agentModels[agent] ?? [];
    const here = agent === using.agent;
    const rowOf = (family: ModelFamily, name: string): { row: string; on: boolean; note: string } => {
      const [{ id: first, level }] = family.models;
      const on = here && family.models.some((m) => m.id === using.model);
      if (!level) return { row: generalLevels(agent, first, name, on), on, note: effortLabel };
      const body = family.models.map((m) => pick("setModel", `${agent}|${m.id}`, levelLabel(m.level!, en), here && m.id === using.model)).join("");
      const note = on && using.level ? levelLabel(using.level, en) : "";
      return { row: open(`${agent}|${first}`, name, note, on, body, levelTitle), on, note };
    };
    // "Orchestrator (Neon)" and "Orchestrator (Carbon)" are one row that opens both.
    const byBase = new Map<string, { family: ModelFamily; variant: string }[]>();
    for (const family of groupModels(models)) {
      const [, base = family.name, variant = ""] = /^(.+) \(([^()]+)\)$/.exec(family.name) ?? [];
      byBase.set(base, [...(byBase.get(base) ?? []), { family, variant }]);
    }
    const rows = [...byBase].flatMap(([base, kinds]): { row: string; on: boolean }[] => {
      if (kinds.length === 1 || kinds.some((k) => !k.variant)) return kinds.map((k) => rowOf(k.family, k.family.name));
      const id = `${agent}|(${base})`;
      const inner = kinds.map((k) => ({ ...rowOf(k.family, k.variant), variant: k.variant }));
      const used = inner.find((k) => k.on);
      return [{ row: open(id, base, used ? `${used.variant} · ${used.note}` : "", Boolean(used), inner.map((k) => k.row).join("")), on: Boolean(used) }];
    });
    if (isCliAgentId(agent)) {
      const on = here && !using.model;
      const own = models.find((m) => m.isDefault)?.name ?? "";
      rows.unshift({ row: generalLevels(agent, "", (en ? "Let it choose" : "Để AI tự chọn") + (own ? ` (${own})` : ""), on), on });
    }
    // Typed by hand, or no longer offered: still what is in use.
    const chosen = here ? using.model : isCliAgentId(agent) ? "" : models.length ? "" : modelOfApi(agent, state);
    if (chosen && !models.some((m) => m.id === chosen)) rows.unshift({ row: generalLevels(agent, chosen, chosen, here), on: here });
    return rows;
  };

  const connected = [...CLI_AGENT_IDS, ...API_AGENT_IDS].filter((id) => isConnected(id, state));
  const all = connected.includes(using.agent) || using.model ? rowsOf(using.agent) : [];
  // What is in use is always among the first. One single row more is not worth a page.
  const first = all.length <= FIRST_MODELS + 1 ? all : all.filter((r, i) => i < FIRST_MODELS || r.on);
  const rest = all.filter((r) => !first.includes(r));
  const others = connected.filter((id) => id !== using.agent);
  const line = '<hr class="vb-menu-line">';
  const root = [
    `<div class="vb-menu-title">${escapeHtml(agentName(using.agent))}</div>`,
    ...first.map((r) => r.row),
    rest.length ? open("more", en ? "More models" : "Model khác", String(rest.length), false, rest.map((r) => r.row).join("")) : "",
    others.length ? line : "",
    others.length ? `<div class="vb-menu-title">${en ? "Other AIs" : "AI khác"}</div>` + others.map((id) => open(`ai-${id}`, agentName(id), "", false, rowsOf(id).map((r) => r.row).join(""))).join("") : "",
    !state.cliStatuses.length ? `${line}<div class="vb-menu-title" role="status">${en ? "Looking for your AIs..." : "Đang tìm các AI của bạn..."}</div>` : connected.length ? "" : `${line}<button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-tab="settings">${check(false)}<b>${en ? "Connect an AI" : "Kết nối một AI"}</b></button>`,
  ].join("");

  const hasSearch = connected.length > 0 && all.length + others.length >= 4;
  const searchHeader = hasSearch
    ? `<div class="vb-menu-search-wrap"><input type="search" class="vb-menu-search" placeholder="${en ? "Search model…" : "Tìm model…"}" aria-label="${en ? "Search model" : "Tìm model"}" autocomplete="off" /></div>`
    : "";
  const bodyHtml = hasSearch
    ? `${searchHeader}<div class="vb-menu-default">${root}</div><div class="vb-menu-search-results" hidden></div><div class="vb-menu-empty" hidden>${en ? "No matching models" : "Không tìm thấy model phù hợp"}</div>`
    : root;

  // Until the menu has loaded the names, only the id is known, such as "opus".
  const name = using.family?.name ?? using.model.replace(/^[a-z]+$/, (id) => id[0].toUpperCase() + id.slice(1));
  const level = using.level || effort ? levelNow : "";
  const title = `${en ? "AI, model and thinking level" : "AI, model và mức suy nghĩ"}: ${[agentName(using.agent), name, level].filter(Boolean).join(" · ")}`;
  return `<button type="button" class="vb-mode-btn vb-model-badge" popovertarget="vb-menu-model" aria-haspopup="menu" aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}"><span>${escapeHtml(name || agentName(using.agent))}${level ? ` <small>${escapeHtml(level)}</small>` : ""}</span>${svgIcon("chevronDown", 11)}</button><div id="vb-menu-model" class="vb-menu" ${state.cliStatuses.length ? "" : "data-loading"} role="menu" aria-label="${en ? "AI, model and thinking level" : "AI, model và mức suy nghĩ"}" popover>${bodyHtml}</div>`;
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
function missingNote(id: AgentId, state: SidebarWebviewState, en = false): string {
  const checking = isCliAgentId(id) && !state.cliStatuses.some((s) => s.id === id);
  if (checking) return "";
  if (en) {
    return isConnected(id, state) ? " (not listed)" : " (not connected)";
  }
  return isConnected(id, state) ? tr(" (không có trong danh sách)") : tr(" (chưa kết nối)");
}

const modelOfApi = (id: ApiAgentId, state: SidebarWebviewState): string =>
  state.agentSettings.models[id] ||
  (apiProviderOf(id) === state.provider ? state.model : DEFAULT_AI_MODELS[apiProviderOf(id)]);

/** One list with every model of every connected AI. A value is "agent|model", without a model the AI decides. */
function modelChoices(
  state: SidebarWebviewState,
  current: AgentId | null,
  currentModel: string,
  forChat: boolean,
  en = false,
): { selected: string; groups: Choice[][] } {
  const groups = [...CLI_AGENT_IDS, ...API_AGENT_IDS].filter((id) => isConnected(id, state)).map((id): Choice[] => {
    const models = state.agentModels[id];
    const named = (models ?? []).map((m): Choice => [`${id}|${m.id}`, `${agentName(id)} · ${m.name}`]);
    if (!isCliAgentId(id)) return named.length ? named : [[`${id}|${modelOfApi(id, state)}`, `${agentName(id)} · ${modelOfApi(id, state)}`]];
    const chatModel = forChat ? "" : state.agentSettings.models[id];
    const ownDefault = models?.find((m) => m.isDefault)?.name;
    const auto = chatModel
      ? en
        ? `${agentName(id)} · Same as chat (${models?.find((m) => m.id === chatModel)?.name ?? chatModel})`
        : `${agentName(id)} · Như ô chat (${models?.find((m) => m.id === chatModel)?.name ?? chatModel})`
      : en
        ? `Let ${agentName(id)} choose${ownDefault ? ` (currently ${ownDefault})` : ""}`
        : autoModelLabel(agentName(id), models);
    return [[`${id}|`, auto], ...named];
  });
  if (!current) return { selected: "", groups };
  const model = currentModel || (isCliAgentId(current) ? "" : modelOfApi(current, state));
  const selected = `${current}|${model}`;
  if (!groups.flat().some(([value]) => value === selected)) {
    groups.unshift([[selected, [agentName(current), model].filter(Boolean).join(" · ") + missingNote(current, state, en)]]);
  }
  return { selected, groups };
}

/** A folded part of the settings page. The note says how it is set, so it need not be opened to know. */
const settingsGroup = (key: string, title: string, note: string, body: string, open = false): string =>
  `<details class="vb-card vb-group" data-keep="${key}" ${open ? "open" : ""}>
      <summary><span class="vb-group-title">${title}</span><small>${escapeHtml(note)}</small></summary>
      <div class="vb-group-body">${body}</div>
    </details>`;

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

const DEPLOY_NOTES_VI: Readonly<Record<DeployProviderId, string>> = {
  cloudflare: "Miễn phí: web, cơ sở dữ liệu, lưu tệp và lịch chạy tự động.",
  vercel: "Miễn phí cho dự án cá nhân. Lịch chạy mỗi ngày một lần.",
  netlify: "Gói miễn phí có giới hạn băng thông, kèm hàm chạy theo lịch.",
  "github-pages": "Miễn phí cho web tĩnh. Lịch chạy bằng GitHub Actions.",
};

const DEPLOY_NOTES_EN: Readonly<Record<DeployProviderId, string>> = {
  cloudflare: "Free tier: Workers, Pages, D1 database, R2 storage, and scheduled Cron.",
  vercel: "Free Hobby tier for personal projects. Daily Cron jobs included.",
  netlify: "Free tier with bandwidth quota and Scheduled Functions.",
  "github-pages": "Free static hosting with GitHub Actions scheduled workflows.",
};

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

const MEETING_ROLE_NAMES_EN: Readonly<Record<MeetingRoleId, string>> = {
  product: "Product",
  tech: "Engineering",
  risk: "Risk",
};

const MEETING_ROLE_NAMES_VI: Readonly<Record<MeetingRoleId, string>> = {
  product: "Sản phẩm",
  tech: "Kỹ thuật",
  risk: "Rủi ro",
};

function renderMeetingOpinions(meeting: MeetingRecord, msgIdx: number, openByDefault: boolean, en: boolean): string {
  const roleNames = en ? MEETING_ROLE_NAMES_EN : MEETING_ROLE_NAMES_VI;
  const rows = MEETING_ROLE_IDS.filter((role) => Boolean(meeting.opinions[role]))
    .map((role) => {
      const op = meeting.opinions[role]!;
      const parts: string[] = [];
      if (op.recommendation) parts.push(`<div class="vb-meeting-op-rec">${escapeHtml(op.recommendation)}</div>`);
      if (op.reuse.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Reuse:" : "Dùng lại:"}</b> ${escapeHtml(op.reuse.join("; "))}</div>`,
        );
      }
      if (op.concerns.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Concerns:" : "Lưu ý:"}</b> ${escapeHtml(op.concerns.join("; "))}</div>`,
        );
      }
      if (op.questions.length) {
        parts.push(
          `<div class="vb-eco-id"><b>${en ? "Questions:" : "Câu hỏi:"}</b> ${escapeHtml(op.questions.join("; "))}</div>`,
        );
      }
      return `<div class="vb-meeting-role-box"><div class="vb-eco-name">${escapeHtml(roleNames[role])}</div>${parts.join("")}</div>`;
    })
    .join("");
  if (!rows) return "";
  return `<details class="vb-more" data-keep="meeting-opinions-${msgIdx}" ${openByDefault ? "open" : ""}>
      <summary>${en ? "Each role's notes" : "Góp ý của từng vai"}</summary>
      <div class="vb-meeting-roles">${rows}</div>
    </details>`;
}

function renderMeetingCard(meeting: MeetingRecord, msgIdx: number, isBusy: boolean, en: boolean): string {
  const roleNames = en ? MEETING_ROLE_NAMES_EN : MEETING_ROLE_NAMES_VI;
  const callsText = en
    ? `${meeting.calls} AI ${meeting.calls === 1 ? "call" : "calls"}`
    : `${meeting.calls} lượt gọi AI`;
  const missingText = meeting.missing.length
    ? en
      ? `Absent: ${meeting.missing.map((r) => roleNames[r]).join(", ")}`
      : `Vắng: ${meeting.missing.map((r) => roleNames[r]).join(", ")}`
    : "";
  const metaLine = [callsText, missingText].filter(Boolean).join(" · ");
  const titleText = en ? "Meeting summary" : "Kết quả cuộc họp";
  const disabledAttr = isBusy ? "disabled" : "";

  if (meeting.state === "closed") {
    return `<details class="vb-card vb-group vb-meeting-card" data-keep="meeting-closed-${msgIdx}" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="closed">
      <summary><span class="vb-group-title">${titleText}</span><small>${escapeHtml(metaLine)} · ${en ? "Closed" : "Đã đóng"}</small></summary>
      <div class="vb-group-body">${renderMeetingOpinions(meeting, msgIdx, false, en)}</div>
    </details>`;
  }

  if (meeting.state === "chair-failed") {
    return `<div class="vb-card vb-meeting-card" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="chair-failed">
      <div class="vb-meeting-head">
        <span class="vb-group-title">${titleText}</span>
        <small class="vb-eco-id">${escapeHtml(metaLine)}</small>
      </div>
      <div class="vb-hero-sub">${en ? "Could not summarize the meeting notes." : "Chưa tổng hợp được kết quả cuộc họp."}</div>
      ${renderMeetingOpinions(meeting, msgIdx, true, en)}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="meetingRetryChair" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Retry summary" : "Thử lại tổng hợp"}</button>
        <button type="button" class="vb-btn-sm" data-action="meetingClose" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Discard meeting" : "Bỏ cuộc họp"}</button>
      </div>
    </div>`;
  }

  const readOnly = meeting.state !== "waiting";
  const summary = meeting.summary;
  const agreed = summary?.agreed ?? [];
  const agreedAfter = summary?.agreedAfterDebate ?? [];
  const agreedTotal = agreed.length + agreedAfter.length;
  const topics = summary?.topics ?? [];
  const questions = summary?.questionsForUser ?? [];

  const agreedHtml =
    agreedTotal > 0
      ? `<details class="vb-more" data-keep="meeting-agreed-${msgIdx}" ${!readOnly && topics.length === 0 ? "open" : ""}>
          <summary>${en ? `Agreed (${agreedTotal})` : `Đã thống nhất (${agreedTotal})`}</summary>
          <ul class="vb-md-list">
            ${agreed.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
            ${agreedAfter
              .map(
                (line) =>
                  `<li>${escapeHtml(line)} <span class="vb-accent-tag">${en ? "Agreed after debate" : "Thống nhất sau phản biện"}</span></li>`,
              )
              .join("")}
          </ul>
        </details>`
      : "";

  const topicsHtml =
    topics.length > 0
      ? `<div class="vb-meeting-section">
          <div class="vb-card-title">${en ? "Needs your decision" : "Cần bạn chọn"}</div>
          ${topics
            .map((topic) => {
              const picked = meeting.decisions?.picks[topic.id];
              const opts = topic.options
                .map((opt) => {
                  const reasons = opt.backedBy.map((r) => {
                    const reason = meeting.replies[r]?.stances.find(
                      (s) => s.topicId === topic.id && s.optionId === opt.id,
                    )?.reason;
                    return reason ? `${roleNames[r]}: ${reason}` : roleNames[r];
                  });
                  return `<label class="vb-meeting-opt">
                    <span class="vb-meeting-opt-row">
                      <input type="radio" name="vb-meet-${msgIdx}-${escapeHtml(topic.id)}" data-meeting-pick="${escapeHtml(topic.id)}" value="${escapeHtml(opt.id)}" ${picked === opt.id ? "checked" : ""} ${readOnly ? "disabled" : ""} />
                      <span>${escapeHtml(opt.text)}</span>
                    </span>
                    ${reasons.length ? `<small class="vb-meeting-reasons">${escapeHtml(reasons.join(" · "))}</small>` : ""}
                  </label>`;
                })
                .join("");
              return `<fieldset class="vb-meeting-topic" data-topic-id="${escapeHtml(topic.id)}"><legend>${escapeHtml(topic.question)}</legend>${opts}</fieldset>`;
            })
            .join("")}
        </div>`
      : "";

  const questionsHtml =
    questions.length > 0
      ? `<div class="vb-meeting-section">
          <div class="vb-card-title">${en ? "Questions for you" : "Câu hỏi cho bạn"}</div>
          <div class="vb-hero-sub">${en ? "Leave blank to keep under Open Questions; AI will not guess." : "Bỏ trống sẽ ghi vào Câu hỏi còn mở, AI không tự điền."}</div>
          ${questions
            .map((q, qIdx) => {
              const ans = meeting.decisions?.answers[String(qIdx)] ?? "";
              return `<div class="vb-meeting-q">
                <label for="vb-meet-q-${msgIdx}-${qIdx}">${escapeHtml(q)}</label>
                <input type="text" id="vb-meet-q-${msgIdx}-${qIdx}" data-meeting-answer="${qIdx}" maxlength="400" value="${escapeHtml(ans)}" ${readOnly ? "readonly disabled" : ""} />
              </div>`;
            })
            .join("")}
        </div>`
      : "";

  const noteHtml =
    readOnly && meeting.decisions?.note
      ? `<div class="vb-eco-id"><b>${en ? "Your note:" : "Ghi chú thêm:"}</b> ${escapeHtml(meeting.decisions.note)}</div>`
      : "";

  const sameModelHtml =
    !readOnly && meeting.sameModel
      ? `<div class="vb-meeting-hint">
          <span>${en ? "All three roles use the same AI, so their views may overlap." : "Cả ba vai đang dùng cùng một AI nên góc nhìn có thể giống nhau."}</span>
          <button type="button" class="vb-btn-sm" data-action="openTeamBoard">${en ? "Change roles" : "Đổi phân vai"}</button>
        </div>`
      : "";

  const statusBadge =
    meeting.state === "written"
      ? `<span class="vb-pill vb-pill-ok">${en ? "Spec written" : "Đã chốt đặc tả"}</span>`
      : "";

  const footerActions = !readOnly
    ? `<div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="meetingWriteSpec" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Write spec" : "Chốt thành đặc tả"}</button>
        <button type="button" class="vb-btn-sm" data-action="meetingMoreRound" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Meet another round (4 to 7 AI calls)" : "Họp thêm (4 đến 7 lượt AI)"}</button>
        <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span></button>
        <button type="button" class="vb-btn-sm" data-action="meetingClose" data-msg="${msgIdx}" ${disabledAttr}>${en ? "Discard meeting" : "Bỏ cuộc họp"}</button>
      </div>`
    : `<div class="vb-file-actions">
        <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;

  return `<div class="vb-card vb-meeting-card" data-meeting-msg="${msgIdx}" data-meeting-round="${meeting.round}" data-meeting-state="${meeting.state}">
      <div class="vb-meeting-head">
        <span class="vb-group-title">${titleText}${meeting.round > 1 ? ` #${meeting.round}` : ""}</span>
        <span class="vb-meeting-meta"><small class="vb-eco-id">${escapeHtml(metaLine)}</small>${statusBadge}</span>
      </div>
      ${agreedHtml}
      ${topicsHtml}
      ${questionsHtml}
      ${noteHtml}
      ${renderMeetingOpinions(meeting, msgIdx, false, en)}
      ${sameModelHtml}
      ${footerActions}
    </div>`;
}

function renderPostApplyCard(report: PostApplyReport | undefined, msgIdx: number, en: boolean): string {
  if (!report) return "";
  const es = report.evalSummary;
  const evalCostPart =
    es && es.costUsd > 0
      ? es.costUsd < 0.0005
        ? " · < $0.001"
        : es.costUsd < 0.01
          ? ` · ~$${es.costUsd.toFixed(3)}`
          : ` · ~$${es.costUsd.toFixed(2)}`
      : "";
  const evalBlock = es
    ? `<div class="vb-hero-sub">${escapeHtml(
        en
          ? `AI Eval (${es.suites} ${es.suites === 1 ? "suite" : "suites"}): ${es.passed}/${es.total} passed · P95 ${Math.round(es.p95LatencyMs)}ms · regressions: ${es.regressions}${evalCostPart}`
          : `AI Eval (${es.suites} bộ): đạt ${es.passed}/${es.total} · P95 ${Math.round(es.p95LatencyMs)}ms · hồi quy: ${es.regressions}${evalCostPart}`,
      )}</div>`
    : "";
  const changedNote = report.changedByChecks?.length
    ? `<div class="vb-hero-sub">${escapeHtml(
        en
          ? `The checks also changed: ${report.changedByChecks.join(", ")}`
          : `Lệnh kiểm tra đã sửa thêm: ${report.changedByChecks.join(", ")}`,
      )}</div>`
    : "";
  const uiBlock = report.uiCheck
    ? `<div class="vb-post-apply-ui">${renderRichChatMarkdown(formatUiCheck(report.uiCheck))}</div>`
    : "";
  const changeBtn = `<button type="button" class="vb-btn-sm" data-action="pickPostApplyChecks" data-msg="${msgIdx}">${en ? "Change checks" : "Đổi lệnh"}</button>`;
  const runBtn = `<button type="button" class="vb-btn-sm" data-action="runPostApplyChecks" data-msg="${msgIdx}">${en ? "Run checks" : "Chạy kiểm tra"}</button>`;
  const fdeLabel = en ? "Open FDE Workbench" : "Mở FDE Workbench";

  if (report.state === "unconfigured") {
    return `<div class="vb-card vb-post-apply" data-post-apply="unconfigured">
        <div class="vb-post-apply-title">${en ? "Run checks automatically after applying files?" : "Tự kiểm tra sau khi áp dụng tệp?"}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="pickPostApplyChecks" data-msg="${msgIdx}">${en ? "Choose checks" : "Chọn lệnh kiểm tra"}</button>
          <button type="button" class="vb-btn-sm" data-action="disablePostApplyCheck" data-msg="${msgIdx}">${en ? "Off" : "Tắt"}</button>
        </div>
      </div>`;
  }

  if (report.state === "ready") {
    return `<div class="vb-card vb-post-apply" data-post-apply="ready">
        <div class="vb-post-apply-title">${en ? "Files applied. Run the checks?" : "Đã áp dụng tệp. Chạy kiểm tra?"}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runPostApplyChecks" data-msg="${msgIdx}">${en ? "Run checks" : "Chạy kiểm tra"}</button>
          ${changeBtn}
        </div>
      </div>`;
  }

  if (report.state === "running") {
    const step = report.activeStep ?? "";
    return `<div class="vb-card vb-post-apply" data-post-apply="running">
        <div class="vb-post-apply-title">${escapeHtml(en ? `Checking after apply: ${step}` : `Đang kiểm tra sau khi áp dụng: ${step}`)}</div>
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm" data-action="stopPostApplyCheck" data-msg="${msgIdx}">${en ? "Stop check" : "Dừng kiểm tra"}</button>
        </div>
      </div>`;
  }

  if (report.state === "skipped") {
    const reason =
      report.reason ||
      (en
        ? "Checks were skipped because the scripts in package.json changed."
        : "Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi.");
    return `<div class="vb-card vb-post-apply" data-post-apply="skipped">
        <div class="vb-post-apply-title">${escapeHtml(reason)}</div>
        <div class="vb-file-actions">${runBtn}${changeBtn}</div>
      </div>`;
  }

  if (report.failure) {
    return `<div class="vb-card vb-post-apply vb-post-apply-error" data-post-apply="failed">
        <div class="vb-post-apply-title">${escapeHtml(describeTerminalFailure(report.failure))}</div>
        ${report.failure.preview ? `<pre class="vb-post-apply-preview">${escapeHtml(report.failure.preview)}</pre>` : ""}
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="fixPostApplyError" data-msg="${msgIdx}">${tr("Nhờ AI sửa")}</button>
          ${runBtn}
          ${changeBtn}
        </div>
      </div>`;
  }

  const unfinished = report.checks.find(
    (c) => c.result === "timeout" || c.result === "not-started" || c.result === "stopped",
  );
  if (unfinished || report.reason) {
    const timeoutMinutes = Math.max(1, Math.round(DEFAULT_TEAM_LIMITS.checkTimeoutMs / 60_000));
    const headline =
      unfinished?.result === "timeout"
        ? en
          ? `Not finished after ${timeoutMinutes} ${timeoutMinutes === 1 ? "minute" : "minutes"}: ${unfinished.command}`
          : `Chưa xong sau ${timeoutMinutes} phút: ${unfinished.command}`
        : unfinished?.result === "not-started"
          ? en
            ? `Could not run the command: ${unfinished.command}`
            : `Không chạy được lệnh: ${unfinished.command}`
          : report.reason || (en ? "Checks stopped." : "Đã dừng kiểm tra.");
    return `<div class="vb-card vb-post-apply" data-post-apply="${unfinished?.result ?? "stopped"}">
        <div class="vb-post-apply-title">${escapeHtml(headline)}</div>
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">${runBtn}${changeBtn}</div>
      </div>`;
  }

  const failedChecks = report.checks.filter((c) => c.result === "failed");
  if ((es && (es.total === 0 || es.passed < es.total)) || failedChecks.length > 0 || report.evalError) {
    const failedNames = failedChecks.map((c) => c.command).join(", ");
    const failedHeadline =
      es && (es.total === 0 || es.passed < es.total)
        ? en
          ? `Post-apply AI Eval failed${failedNames ? ` (${failedNames})` : ""}: ${es.passed}/${es.total} passed (${es.regressions} ${es.regressions === 1 ? "regression" : "regressions"}).`
          : `AI Eval sau khi áp dụng chưa đạt${failedNames ? ` (${failedNames})` : ""}: đạt ${es.passed}/${es.total} (hồi quy: ${es.regressions}).`
        : en
          ? `Post-apply check failed: ${failedNames || "AI Eval"}`
          : `Kiểm tra sau khi áp dụng chưa đạt: ${failedNames || "AI Eval"}`;
    const evalErrHtml = report.evalError
      ? `<pre class="vb-post-apply-preview">${escapeHtml(report.evalError)}</pre>`
      : "";
    return `<div class="vb-card vb-post-apply vb-post-apply-error" data-post-apply="failed">
        <div class="vb-post-apply-title">${escapeHtml(failedHeadline)}</div>
        ${evalErrHtml}
        ${evalBlock}
        ${changedNote}
        ${uiBlock}
        <div class="vb-file-actions">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFdeWorkbench">${fdeLabel}</button>
          ${runBtn}
          ${changeBtn}
        </div>
      </div>`;
  }

  const total = report.checks.length;
  const passed = report.checks.filter((c) => c.result === "passed").length;
  const commandSummary =
    total > 0
      ? `<div class="vb-post-apply-title">${escapeHtml(
          en
            ? `Post-apply check: ${passed}/${total} ${total === 1 ? "command" : "commands"} passed.`
            : `Kiểm tra sau khi áp dụng: đạt ${passed}/${total} lệnh.`,
        )}</div>`
      : "";
  if (!commandSummary && !evalBlock && !uiBlock && !changedNote) return "";
  const fdeBtn = es
    ? `<button type="button" class="vb-btn-sm" data-action="openFdeWorkbench">${fdeLabel}</button>`
    : "";
  return `<div class="vb-card vb-post-apply" data-post-apply="passed">
      ${commandSummary}
      ${evalBlock}
      ${changedNote}
      ${uiBlock}
      <div class="vb-file-actions">${fdeBtn}${changeBtn}</div>
    </div>`;
}

function renderMemorySuggestionCard(
  suggestion: MemorySuggestion | undefined,
  msgIdx: number,
  suggestMemory: boolean | undefined,
  en: boolean,
): string {
  if (!suggestion || !suggestion.notes.length || suggestMemory === false) return "";
  const more = suggestion.more ?? 0;
  return `<div class="vb-card vb-memory-suggest" data-memory-id="${escapeHtml(suggestion.id)}" data-memory-msg="${msgIdx}">
      <div class="vb-group-title">${en ? "Save to project notes?" : "Lưu vào ghi chú dự án?"}</div>
      <div class="vb-hero-sub">${en ? "Edit the wording if needed. Every AI will read this note in later turns." : "Sửa lại cho gọn nếu cần. Từ lượt sau mọi AI đều đọc ghi chú này."}</div>
      <div class="vb-memory-list">
        ${suggestion.notes
          .slice(0, 5)
          .map(
            (note, idx) =>
              `<textarea class="vb-memory-input" data-memory-note="${idx}" rows="2" maxlength="200" aria-label="${en ? `Suggested note ${idx + 1}` : `Ghi chú gợi ý ${idx + 1}`}">${escapeHtml(note)}</textarea>`,
          )
          .join("")}
      </div>
      ${more > 0 ? `<div class="vb-hero-sub">${escapeHtml(en ? `${more} more ${more === 1 ? "note" : "notes"} not shown.` : `Còn ${more} câu chưa hiện.`)}</div>` : ""}
      <div class="vb-file-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="saveMemorySuggestion" data-msg="${msgIdx}" data-value="${escapeHtml(suggestion.id)}">${en ? "Save to notes" : "Lưu vào ghi chú"}</button>
        <button type="button" class="vb-btn-sm" data-action="dismissMemorySuggestion" data-msg="${msgIdx}" data-value="${escapeHtml(suggestion.id)}">${en ? "Skip" : "Bỏ qua"}</button>
      </div>
    </div>`;
}

function renderMessageUsageFooter(
  usage: MessageUsage | undefined,
  showUsage: boolean | undefined,
  lang: UiLanguage,
  en: boolean,
): string {
  if (!usage || showUsage === false) return "";
  const line = formatMessageUsage(usage, lang);
  if (!line) return "";
  const tip =
    typeof usage.costUsd === "number"
      ? en
        ? `Estimate from public prices as of ${MODEL_PRICES_REVIEWED}, not an actual bill.`
        : `Ước tính theo bảng giá công khai ngày ${MODEL_PRICES_REVIEWED}, không phải hóa đơn thực tế.`
      : "";
  return `<div class="vb-msg-usage"${tip ? ` title="${escapeHtml(tip)}"` : ""}>${escapeHtml(line)}</div>`;
}

const CHAT_STATUS_ORDER = ["asks", "failed", "new", "running"] as const satisfies readonly ChatStatus[];
const CHAT_STATUS_ICONS = { asks: "help", running: "refresh", failed: "alert", new: "check", seen: "check" } as const satisfies Record<ChatStatus, UiIconName>;
const CHAT_STATUS_LABELS: Record<"vi" | "en", Record<ChatStatus, string>> = {
  vi: { asks: "Đang hỏi bạn", running: "Đang chạy", failed: "Chưa làm xong", new: "Xong, chưa xem", seen: "Đã xem" },
  en: { asks: "Asking you", running: "Running", failed: "Not finished", new: "Done, not seen", seen: "Seen" },
};

/** The open chats as tabs, each with what it is doing, and the list of all chats. */
function renderChatList(state: SidebarWebviewState, en: boolean): string {
  const chats = state.chats ?? [];
  const name = en ? "Chats" : "Các cuộc trò chuyện";
  const labels = CHAT_STATUS_LABELS[en ? "en" : "vi"];
  const titleOf = (chat: SidebarChatEntry) => escapeHtml(chat.title || (en ? "New chat" : "Chat mới"));
  const iconOf = (chat: SidebarChatEntry) => `<span class="vb-status vb-status-${chat.status}">${svgIcon(CHAT_STATUS_ICONS[chat.status], 13)}</span>`;
  const items = chats
    .map((chat) => {
      const title = titleOf(chat);
      const current = chat.id === state.chatId;
      const time = new Date(chat.updatedAt).toLocaleString(en ? "en" : "vi", { dateStyle: "short", timeStyle: "short" });
      return `<div class="vb-chat-row">
        <button type="button" class="vb-menu-item" data-action="openChat" data-value="${escapeHtml(chat.id)}" ${current ? 'aria-current="true"' : ""}>${iconOf(chat)}<span class="vb-chat-name"><b>${title}</b><small><span class="vb-status-${chat.status}">${labels[chat.status]}</span>${chat.hasProposal && chat.status !== "running" ? ` · ${en ? "files not applied" : "chưa áp dụng tệp"}` : ""} · ${escapeHtml(time)}</small></span></button>
        <button type="button" class="vb-icon-btn" data-action="deleteChat" data-value="${escapeHtml(chat.id)}" aria-label="${en ? `Delete chat ${title}` : `Xóa cuộc trò chuyện ${title}`}" title="${en ? "Delete" : "Xóa"}">${svgIcon("trash", 13)}</button>
      </div>`;
    })
    .join("");
  // The chats that go on behind this one, the ones that need the user first.
  const active = CHAT_STATUS_ORDER.flatMap((status) =>
    chats.filter((chat) => chat.id !== state.chatId && chat.status === status && (status !== "failed" || chat.unread)),
  );
  const summary = CHAT_STATUS_ORDER.map((status) => ({ status, count: active.filter((chat) => chat.status === status).length }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `${count} ${labels[status].toLowerCase()}`)
    .join(", ");
  const open = chats.filter((chat) => chat.openedAt !== null).sort((a, b) => a.openedAt! - b.openedAt!);
  const tabs = open
    .map((chat) => {
      const title = titleOf(chat);
      const label = labels[chat.status];
      const canClose = chat.status !== "running" && chat.status !== "asks" && (open.length > 1 || chat.title !== "");
      return `<div class="vb-chat-tab" ${chat.id === state.chatId ? "data-current" : ""}><button type="button" class="vb-chat-tab-open" data-action="openChat" data-value="${escapeHtml(chat.id)}" ${chat.id === state.chatId ? 'aria-current="true"' : ""} title="${title} (${label})">${iconOf(chat)}<span><b>${title}</b>${chat.title ? `<small class="vb-status-${chat.status}">${label}</small>` : ""}</span></button>${canClose ? `<button type="button" class="vb-pill-x" data-action="closeChat" data-value="${escapeHtml(chat.id)}" aria-label="${en ? `Close tab ${title}` : `Đóng tab ${title}`}" title="${en ? "Close tab, the chat stays in the list" : "Đóng tab, cuộc trò chuyện vẫn còn trong danh sách"}">${svgIcon("close", 11)}</button>` : ""}</div>`;
    })
    .join("");
  const newChat = en ? "New conversation" : "Cuộc trò chuyện mới";
  const history = summary ? `${name}: ${summary}` : name;
  return `<div class="vb-chat-bar">
    <nav class="vb-chat-tabs" aria-label="${en ? "Open chats" : "Các cuộc đang mở"}">${tabs}</nav>
    <button type="button" class="vb-icon-btn vb-chats-btn" popovertarget="vb-menu-chats" aria-haspopup="dialog" aria-label="${history}" title="${history}">${svgIcon("history", 14)}${active.length ? `<span class="vb-dot vb-status-${active[0].status}"></span>` : ""}</button>
    <div id="vb-menu-chats" class="vb-menu" role="dialog" aria-label="${name}" popover>${items}</div>
    <button type="button" class="vb-icon-btn" data-action="clearChat" aria-label="${newChat}" title="${newChat}">${svgIcon("plus", 14)}</button>
  </div>`;
}

export function buildSidebarHtml(state: SidebarWebviewState): string {
  const lang: UiLanguage = state.uiLanguage === "en" ? "en" : "vi";
  const en = lang === "en";
  const langSetting: UiLanguageSetting =
    state.uiLanguageSetting === "vi" || state.uiLanguageSetting === "en"
      ? state.uiLanguageSetting
      : "auto";
  const runModeChoices = getRunModeChoices(en);
  const personaChoices = getPersonaChoices(en);
  const deployNotes = en ? DEPLOY_NOTES_EN : DEPLOY_NOTES_VI;
  const tabBtn = (
    id: SidebarTabId,
    icon: "sparkle" | "layers" | "play",
    label: string,
  ) =>
    `<button type="button" class="vb-tab ${state.activeTab === id ? "active" : ""}" data-tab="${id}">
      ${svgIcon(icon, 13)}
      <span>${label}</span>
    </button>`;

  const agentSettings = state.activeTab === "settings" ? renderAgentSettings(state, en) : { engine: "", groups: "" };
  const hasConversation = state.messages.some((m) => m.role === "user" || m.role === "assistant");

  const chatHtml = state.messages
    .map((msg, msgIdx) => {
      if (msg.role === "user") {
        const rewind = en ? "Go back to before this message" : "Quay lại trước tin nhắn này";
        return `<div class="vb-msg vb-msg-user"><div class="vb-plain-body">${escapeHtml(msg.text)}</div>${
          msg.attached?.length
            ? `<div class="vb-ctx-row">${msg.attached.map((file) => `<span class="vb-ctx-pill">${svgIcon("paperclip", 11)} ${escapeHtml(file)}</span>`).join("")}</div>`
            : ""
        }${
          state.isBusy
            ? ""
            : `<button type="button" class="vb-icon-btn vb-rewind" data-action="rewind" data-msg="${msgIdx}" aria-label="${rewind}" title="${rewind}">${svgIcon("undo", 12)}</button>`
        }</div>`;
      }

      const cards = msg.changes
        ? msg.changes.map((c) => ({
            path: c.path,
            tag: msg.applied?.includes(c.path) ? tr("Đã áp dụng") : c.binary ? tr("tệp nhị phân") : { added: tr("tệp mới"), modified: tr("đã sửa"), deleted: tr("sẽ xóa") }[c.kind],
            canApply: !c.binary && !msg.applied?.includes(c.path),
          }))
        : (msg.files ?? []).map((f) => ({
            path: f.path,
            tag: msg.applied?.includes(f.path) ? tr("Đã áp dụng") : "",
            canApply: !msg.applied?.includes(f.path),
          }));
      const fileCount = cards.length;
      const editCardHtml =
        fileCount > 0
          ? `<div class="vb-edit-card">
              <div class="vb-edit-head">
                <span style="display:inline-flex;align-items:center;gap:5px;font-weight:600;color:var(--vb-bright);">
                  ${svgIcon("sparkle", 12)}
                  <span>${en ? `Proposed changes (${fileCount} ${fileCount === 1 ? "file" : "files"})` : `Thay đổi đề xuất (${fileCount} tệp)`}</span>
                </span>
                ${
                  fileCount > 1 && cards.some((f) => f.canApply)
                    ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyAll" data-msg="${msgIdx}">${en ? `Apply all (${fileCount})` : `Áp dụng tất cả (${fileCount})`}</button>`
                    : `<span class="vb-accent-tag">${msg.applied?.length ? (en ? "Applied" : "Đã áp dụng") : en ? "Ready" : "Sẵn sàng"}</span>`
                }
              </div>
              <div class="vb-edit-body">
                ${cards
                  .map(
                    (f, fileIdx) => {
                      const isArbiterMerged = Boolean(msg.arbiterMergedPaths?.includes(f.path));
                      return `<div class="vb-file-card">
                      <div class="vb-file-info">
                        ${renderFileTypeBadge(f.path)}
                        ${renderFilePath(f.path)}
                        ${f.tag ? `<span class="vb-eco-id vb-file-tag">${f.tag}</span>` : ""}
                        ${
                          isArbiterMerged
                            ? `<span class="vb-pill vb-pill-warn vb-arbiter-badge" title="${escapeHtml(tr("Tệp này có xung đột đã được AI Trọng tài gộp ngữ nghĩa. Hãy bấm Xem khác biệt trước khi Áp dụng."))}">${svgIcon("alert", 11)}<span>${tr("Đã gộp bằng AI — hãy xem Diff")}</span></span>`
                            : ""
                        }
                      </div>
                      <div class="vb-file-actions">
                        <button type="button" class="vb-btn-sm" data-action="diffFile" data-msg="${msgIdx}" data-file="${fileIdx}">${en ? "View diff" : "Xem khác biệt"}</button>
                        ${f.canApply ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="applyFile" data-msg="${msgIdx}" data-file="${fileIdx}">${svgIcon("check", 12)}<span>${en ? "Apply" : "Áp dụng"}</span></button>` : ""}
                      </div>
                    </div>`;
                    },
                  )
                  .join("")}
                ${
                  state.undoableMessages.includes(msgIdx) || msg.changes || msg.verifiedByTeam
                    ? `<div class="vb-file-actions">
                        ${state.undoableMessages.includes(msgIdx) ? `<button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>` : ""}
                        ${msg.changes || msg.verifiedByTeam ? `<button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>` : ""}
                      </div>`
                    : ""
                }
              </div>
            </div>`
          : "";

      const isCompactedSummary = typeof msg.compactedCount === "number" && msg.compactedCount > 0;
      const bodyHtml =
        msg.role === "assistant" || isCompactedSummary
          ? renderRichChatMarkdown(msg.text)
          : `<div class="vb-plain-body">${escapeHtml(msg.text)}</div>`;
      const showCompactedUndo =
        isCompactedSummary &&
        state.undoableMessages.includes(msgIdx) &&
        !editCardHtml &&
        !msg.filesNotSaved;
      const compactedHtml = isCompactedSummary
        ? `<div class="vb-compact-row"><div class="vb-compact-badge">${svgIcon("history", 12)}<span>${escapeHtml(tr`Đã tóm tắt ${msg.compactedCount} tin nhắn trước đó`)}</span></div>${
            showCompactedUndo
              ? `<button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>`
              : ""
          }</div>`
        : "";
      const meetingHtml = msg.meeting ? renderMeetingCard(msg.meeting, msgIdx, state.isBusy, en) : "";
      const postApplyHtml = renderPostApplyCard(msg.postApply, msgIdx, en);
      const memoryHtml = renderMemorySuggestionCard(msg.memorySuggestion, msgIdx, state.suggestMemory, en);
      const usageHtml = renderMessageUsageFooter(msg.usage, state.showUsage, lang, en);

      return `<div class="vb-msg vb-msg-${msg.role}">
        ${compactedHtml}
        ${msg.meeting ? "" : `<div class="vb-msg-body">${bodyHtml}</div>`}
        ${meetingHtml}
        ${editCardHtml}
        ${
          msg.filesNotSaved && state.undoableMessages.includes(msgIdx)
            ? `<div class="vb-edit-card"><div class="vb-edit-head">
                <span>${tr`Đã áp dụng ${msg.applied?.length ?? 0} tệp ở phiên trước`}</span>
                <button type="button" class="vb-btn-sm" data-action="undoChanges" data-msg="${msgIdx}">${en ? "Undo" : "Hoàn tác"}</button>
              </div></div>`
            : msg.filesNotSaved
            ? `<div class="vb-hero-sub">${en ? "The proposed files were too big to keep after a restart. Ask the AI to make them again." : "Các tệp đề xuất quá lớn nên không giữ lại được sau khi mở lại. Hãy nhờ AI làm lại."}</div>`
            : ""
        }
        ${
          msg.action === "openFolder"
            ? `<div class="vb-file-actions" style="margin-top:6px;">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">${svgIcon("folder", 12)}<span>${en ? "Open Folder" : "Mở thư mục"}</span></button>
              </div>`
            : ""
        }
        ${
          msg.action === "runPlan" && !state.isBusy && msgIdx === state.messages.length - 1
            ? `<div class="vb-file-actions">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="runPlan">${en ? "Do this plan" : "Làm theo kế hoạch này"}</button>
              </div>`
            : ""
        }
        ${
          state.awaitingPlan && msgIdx === state.messages.length - 1
            ? `<div class="vb-file-actions">
                <button type="button" class="vb-btn-sm vb-btn-primary" data-action="planApprove">${en ? "Approve plan" : "Duyệt kế hoạch"}</button>
                <button type="button" class="vb-btn-sm" data-action="planRevise">${en ? "Request revision" : "Yêu cầu sửa"}</button>
                <button type="button" class="vb-btn-sm" data-action="planCancel">${en ? "Cancel" : "Hủy"}</button>
              </div>`
            : ""
        }
        ${postApplyHtml}
        ${memoryHtml}
        ${usageHtml}
      </div>`;
    })
    .join("");

  const heroWelcome = `<div class="vb-hero">
      <div class="vb-hero-title">${en ? "What would you like to build?" : "Bạn muốn làm gì?"}</div>
      <div class="vb-hero-sub">${
        state.isEmptyProject
          ? en
            ? "Pick a template that works at once, or describe your idea below."
            : "Chọn một mẫu chạy được ngay, hoặc mô tả ý tưởng ở ô bên dưới."
          : state.persona === "teach"
            ? en
              ? "Teach Mode active: AI explains concepts step by step."
              : "Đang ở chế độ Teach: AI giải thích từng bước."
            : state.persona === "fde"
              ? en
                ? "FDE Mode active: AI prioritizes evals, security hygiene, and operational handover."
                : "Đang ở chế độ FDE: AI ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành."
              : en
                ? "Describe your task below, or pick a quick action."
                : "Mô tả bằng tiếng Việt vào ô bên dưới, hoặc chọn một việc."
      }</div>
      ${
        state.isEmptyProject
          ? (() => {
              const allStarters = listStarters();
              const primaryCat = state.persona === "fde" ? "fde" : "basic";
              const primaryStarters = allStarters.filter((s) => s.category === primaryCat);
              const teamStarters = allStarters.filter((s) => s.category === "team");
              const starterIcon = (id: string): UiIconName =>
                id === "react-vite" ? "code" : id === "landing" ? "globe" : id.startsWith("team-") ? "cloud" : "layers";
              const renderStarterCards = (items: typeof allStarters) =>
                items
                  .map(
                    ({ id, title, hint }) =>
                      `<button type="button" class="vb-quick-card" data-action="createFromTemplate" data-value="${id}">${svgIcon(starterIcon(id), 13)}<span>${title}<small>${hint}</small></span></button>`,
                  )
                  .join("");
              return `<div class="vb-group-title">${state.persona === "fde" ? tr("Mẫu dự án FDE & AI") : tr("Tạo ứng dụng mới")}</div>
      <div class="vb-quick-list">${renderStarterCards(primaryStarters)}</div>${
        teamStarters.length > 0
          ? `<div class="vb-group-title" style="margin-top:4px;">${tr("Không gian nhóm tự chủ (Cloudflare + D1)")}</div>
      <div class="vb-quick-list">${renderStarterCards(teamStarters)}</div>`
          : ""
      }`;
            })()
          : `<div class="vb-quick-list">
        ${
          state.persona === "fde"
            ? `<button type="button" class="vb-quick-card" data-action="openFdeWorkbench">
          ${svgIcon("layers", 13)}
          <span>${en ? "Open FDE Workbench (MCP · Eval · Trace)" : "Mở FDE Workbench (MCP · Eval · Trace)"}</span>
        </button>`
            : ""
        }
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Explain and review the currently open file." : "Giải thích và nhận xét tệp đang mở."}">
          ${svgIcon("code", 13)}
          <span>${en ? "Explain open file" : "Giải thích tệp đang mở"}</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Fix all reported diagnostics in this project." : "Sửa mọi lỗi đang được báo trong dự án."}">
          ${svgIcon("bug", 13)}
          <span>${en ? "Fix project errors" : "Sửa lỗi trong dự án"}</span>
        </button>
        <button type="button" class="vb-quick-card" data-quick-prompt="${en ? "Write comprehensive unit tests for the currently open file." : "Viết unit test đầy đủ cho tệp đang mở."}">
          ${svgIcon("check", 13)}
          <span>${en ? "Write tests for open file" : "Viết test cho tệp đang mở"}</span>
        </button>
      </div>`
      }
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
            ? `<span class="vb-pill vb-pill-ok">${en ? "Installed" : "Đã cài"}</span>`
            : `<button type="button" class="vb-pill vb-pill-warn vb-pill-action" data-action="installSingleExt" data-ext-id="${escapeHtml(ext.id)}">${en ? "Install" : "Cài"}</button>`
        }
      </div>`,
    )
    .join("");

  const isChatTab = state.activeTab === "vibe" || state.activeTab === "spec";
  const chatList = renderChatList(state, en);
  const deploySpec = DEPLOY_PROVIDERS[state.deployProvider] ?? DEPLOY_PROVIDERS.cloudflare;
  const noFolderBanner = !state.hasWorkspaceFolder
    ? `<div class="vb-card" style="border-color:var(--vb-accent-border);background:var(--vb-accent-soft);">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
          <div style="min-width:0;flex:1 1 130px;">
            <div class="vb-eco-name">${en ? "No project open" : "Chưa mở dự án"}</div>
            <div class="vb-eco-id">${en ? "Open a folder so AI can read and edit files." : "Mở thư mục để AI đọc và sửa được tệp."}</div>
          </div>
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder" style="flex-shrink:0;">${svgIcon("folder", 12)}<span>${en ? "Open Folder" : "Mở thư mục"}</span></button>
        </div>
      </div>`
    : "";
  const nonce = crypto.randomUUID().replaceAll("-", "");

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;" />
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
    .vb-menu {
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
  </style>
</head>
<body>
  <div class="vb-tabs">
    ${tabBtn("vibe", "sparkle", en ? "Assistant" : "Trợ lý")}
    ${tabBtn("spec", "layers", en ? "Specs" : "Đặc tả")}
    ${tabBtn("deploy", "play", en ? "Deploy" : "Đăng web")}
  </div>

  ${
    isChatTab
      ? chatList
      : state.activeTab === "settings"
        ? `<div class="vb-page-bar"><b>${en ? "Settings" : "Cài đặt"}</b><button type="button" class="vb-btn-sm" data-tab="vibe">${en ? "Back to chat" : "Về khung chat"}</button></div>`
        : ""
  }
  <div class="vb-content vb-chat-stream">
    ${renderOnboardingGuide(state, en)}
    ${
      isChatTab
        ? `${noFolderBanner}
          ${
            state.activeTab === "spec"
              ? renderSpec(state, en)
              : ""
          }
          ${hasConversation || state.activeTab === "spec" ? chatHtml : `${heroWelcome}${chatHtml}`}
          ${
            state.liveFeedSummary
              ? `<div class="vb-card vb-live-bar">
                  <div class="vb-live-bar-info">
                    <span class="vb-live-dot${state.liveFeedSummary.paused ? " is-paused" : ""}" aria-hidden="true"></span>
                    <span class="vb-live-stage">${escapeHtml(state.liveFeedSummary.stageLabel)}</span>
                    ${state.liveFeedSummary.activeCount > 0 ? `<span class="vb-pill">${escapeHtml(tr`${state.liveFeedSummary.activeCount} vai đang chạy`)}</span>` : ""}
                    ${state.liveFeedSummary.paused ? `<span class="vb-pill vb-pill-warn">${tr("Tạm dừng")}</span>` : ""}
                  </div>
                  <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Mở bảng trực tiếp")}</span>${svgIcon("arrowRight", 11)}</button>
                </div>`
              : ""
          }
          <div class="vb-steps-card" id="vb-progress" ${state.progress.length > 0 && !state.awaitingPlan && !state.clarify?.length ? "" : "hidden"}>
            <div class="vb-steps-head">
              <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--vb-bright);"><span class="vb-live-dot" aria-hidden="true"></span><span>${tr("Tiến độ thực hiện")}</span></span>
              <button type="button" class="vb-btn-sm" data-action="openLiveFeed">${svgIcon("activity", 12)}<span>${tr("Xem diễn biến đội AI")}</span>${svgIcon("arrowRight", 11)}</button>
            </div>
            <div class="vb-steps-list" id="vb-progress-lines">${state.progress.map((line) => `<div class="vb-step">${escapeHtml(line)}</div>`).join("")}</div>
          </div>
          ${renderClarify(state.clarify)}
          ${state.isBusy && state.streamText ? `<div class="vb-msg vb-msg-assistant" data-streaming="true"><div class="vb-msg-body">${escapeHtml(state.streamText)}</div></div>` : ""}`
        : state.activeTab === "deploy"
          ? `<div class="vb-card">
              <div class="vb-card-title">${en ? "Publish Website" : "Đưa web lên mạng"}</div>
              <div>
                <label for="vb-deploy-provider">${en ? "Platform" : "Nền tảng"}</label>
                <select id="vb-deploy-provider">
                  ${DEPLOY_PROVIDER_IDS.map(
                    (id) =>
                      `<option value="${id}" ${id === deploySpec.id ? "selected" : ""}>${escapeHtml(DEPLOY_PROVIDERS[id].label)}</option>`,
                  ).join("")}
                </select>
              </div>
              <div class="vb-hero-sub">
                <code>${escapeHtml(deploySpec.domainHint)}</code> · ${en ? "Config" : "Cấu hình"}: <code>${escapeHtml(deploySpec.configHint)}</code>
                <br />${escapeHtml(deployNotes[deploySpec.id])}
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="deployLogin">${svgIcon("key", 14)}<span>${en ? "Sign in" : "Đăng nhập"}</span></button>
                <button type="button" class="vb-btn" data-action="deployInitConfig">${svgIcon("plus", 14)}<span>${en ? "Init Config" : "Tạo cấu hình"}</span></button>
                <button type="button" class="vb-btn" data-action="deployDev">${svgIcon("play", 14)}<span>${en ? "Run Locally" : "Chạy trên máy"}</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="deployProd">${svgIcon("cloud", 14)}<span>${en ? "Deploy" : "Đưa lên mạng"}</span></button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="livePreview">${svgIcon("globe", 14)}<span>${en ? "Live Preview" : "Xem thử"}</span></button>
                <button type="button" class="vb-btn" data-action="scaffoldCf">${svgIcon("layers", 14)}<span>${en ? "Scaffold Starter" : "Tạo khung dự án"}</span></button>
              </div>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">${en ? "Debug & Git" : "Chạy thử và Git"}</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="autoDebug">${svgIcon("bug", 14)}<span>${en ? "Configure F5" : "Thiết lập F5"}</span></button>
                <button type="button" class="vb-btn" data-action="startDebug">${svgIcon("play", 14)}<span>${en ? "Run (F5)" : "Chạy (F5)"}</span></button>
              </div>
              <button type="button" class="vb-btn" data-action="generateCommitMessage">${svgIcon("git", 14)}<span>${en ? "Generate Commit Message with AI" : "Viết lời commit bằng AI"}</span></button>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">${en ? "Security Audit" : "Kiểm tra bảo mật"}</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="strixLocalSast">${svgIcon("check", 14)}<span>${en ? "Quick Scan (No AI)" : "Quét nhanh, không AI"}</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="strixCliScan">${svgIcon("bug", 14)}<span>${en ? "Deep Strix Scan" : "Quét sâu bằng Strix"}</span></button>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-top:2px;">
              <span class="vb-card-title">${en ? "Recommended Extensions" : "Extension gợi ý"}</span>
              <button type="button" class="vb-btn-sm" data-action="installPack">${en ? "Install Missing" : "Cài phần còn thiếu"}</button>
            </div>
            ${ecoRows}`
          : `<div class="vb-card">
              ${agentSettings.engine}
              <div>
                <label id="vb-ui-language-label">${en ? "Interface language" : "Ngôn ngữ giao diện"}</label>
                <div id="vb-ui-language" class="vb-lang-pills" role="group" aria-labelledby="vb-ui-language-label">
                  <button type="button" class="vb-lang-pill${langSetting === "vi" ? " is-on" : ""}" data-ui-lang-pick="vi" aria-pressed="${langSetting === "vi"}">Tiếng Việt</button>
                  <button type="button" class="vb-lang-pill${langSetting === "en" ? " is-on" : ""}" data-ui-lang-pick="en" aria-pressed="${langSetting === "en"}">English</button>
                  <button type="button" class="vb-lang-pill${langSetting === "auto" ? " is-on" : ""}" data-ui-lang-pick="auto" aria-pressed="${langSetting === "auto"}" title="${en ? "Auto (English)" : "Tự động (Tiếng Việt)"}">${en ? "Auto" : "Tự động"}</button>
                </div>
              </div>
              <div>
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
            </div>`
    }
  </div>

  <div id="vb-notices">${renderNotices(state.terminalFailure, state.missingLibraries, state.hookNotice)}</div>
  ${
    isChatTab
      ? `<div class="vb-composer-wrap">
          <form class="vb-composer" id="vb-chat-form">
            <div class="vb-mentions" id="vb-mentions" role="listbox" aria-label="${en ? "Files or commands" : "Tệp hoặc lệnh"}" hidden></div>
            ${
              state.queue?.length
                ? `<div class="vb-queue" role="group" aria-label="${en ? "Waiting messages" : "Tin nhắn đang chờ"}">${state.queue
                    .map(
                      (q) => `<div class="vb-ctx-pill"><span class="vb-pill-text" title="${escapeHtml(q.text)}">${en ? "Next" : "Chờ gửi"}: ${escapeHtml(q.text)}${q.files ? ` (+${q.files})` : ""}</span>${state.isBusy ? "" : `<button type="button" class="vb-btn-sm" data-action="sendQueued" data-value="${q.id}">${en ? "Send" : "Gửi"}</button>`}<button type="button" class="vb-pill-x" data-action="removeQueued" data-value="${q.id}" aria-label="${en ? "Remove waiting message" : "Bỏ tin nhắn đang chờ"}">${svgIcon("close", 11)}</button></div>`,
                    )
                    .join("")}</div>`
                : ""
            }
            <div class="vb-ctx-row" id="vb-attachments" hidden></div>
            <div class="vb-ctx-row vb-ctx-line">
              <span class="vb-ctx-pill vb-ctx-shrink" ${state.activeFilePath ? "" : "hidden"}>${svgIcon("code", 11)} <span id="vb-file" class="vb-pill-text">${escapeHtml(state.activeFilePath ?? noFileLabel(en))}</span></span>
              ${state.diagnosticCount > 0 ? `<span class="vb-ctx-pill">${svgIcon("alert", 11)} ${en ? `${state.diagnosticCount} ${state.diagnosticCount === 1 ? "problem" : "problems"}` : `${state.diagnosticCount} lỗi, cảnh báo`}</span>` : ""}
              ${state.strixOptIn ? `<span class="vb-ctx-pill">${svgIcon("shield", 11)} ${en ? "Security check" : "Check bảo mật"}<button type="button" class="vb-pill-x" data-action="toggleStrixOptIn" aria-label="${en ? "Turn off the security check" : "Tắt check bảo mật"}">${svgIcon("close", 11)}</button></span>` : ""}
            </div>
            ${
              (state.activePowers?.length ?? 0) > 0 || (state.suggestedPowers?.length ?? 0) > 0
                ? `<div class="vb-ctx-row vb-powers-row">${(state.activePowers ?? [])
                    .map(
                      (p) =>
                        `<span class="vb-ctx-pill vb-power-pill" title="${escapeHtml(tr`Đang dùng ngữ cảnh: ${p.title}`)}">${svgIcon("bolt", 11)}<span class="vb-pill-text">${escapeHtml(p.title)}</span>${
                          p.reason !== "pinned"
                            ? `<button type="button" class="vb-pill-x" data-action="pinPower" data-slug="${escapeHtml(p.slug)}" title="${escapeHtml(tr("Ghim ngữ cảnh này cho cuộc trò chuyện"))}" aria-label="${escapeHtml(tr`Ghim ngữ cảnh ${p.title}`)}">${svgIcon("check", 10)}</button>`
                            : ""
                        }<button type="button" class="vb-pill-x" data-action="dismissPower" data-slug="${escapeHtml(p.slug)}" aria-label="${escapeHtml(tr`Tắt ngữ cảnh ${p.title}`)}">${svgIcon("close", 11)}</button></span>`,
                    )
                    .join("")}${(state.suggestedPowers ?? [])
                    .map(
                      (s) =>
                        `<button type="button" class="vb-ctx-pill vb-power-suggest" data-action="enableSuggestedPower" data-slug="${escapeHtml(s.slug)}" title="${escapeHtml(tr`Bật ngữ cảnh: ${s.title}`)}">${svgIcon("plus", 11)}<span class="vb-pill-text">${escapeHtml(s.title)}</span></button>`,
                    )
                    .join("")}</div>`
                : ""
            }
            <textarea id="vb-prompt" rows="2" aria-label="${state.activeTab === "spec" ? (en ? "Describe the feature to write specs for" : "Mô tả tính năng cần viết đặc tả") : en ? "Enter prompt for AI assistant" : "Nhập yêu cầu cho trợ lý AI"}" placeholder="${state.activeTab === "spec" ? (en ? "Describe the feature; AI will draft requirements, design, and tasks" : "Mô tả tính năng, AI sẽ viết yêu cầu, thiết kế và việc cần làm") : en ? "Ask anything, @ to mention, / for actions" : "Hỏi gì cũng được, @ nhắc tệp, / xem lệnh"}"></textarea>
            <div class="vb-composer-foot">
              ${renderAddMenu(Boolean(state.strixOptIn), en)}
              ${renderModelMenu(state, en)}
              <div class="vb-composer-end">
                ${
                  state.activeTab === "vibe"
                    ? renderMenu(
                        "setRunMode",
                        svgIcon("layers", 12),
                        en ? "Execution mode" : "Cách làm việc",
                        runModeChoices,
                        state.runMode,
                        `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openTeamBoard"><span class="vb-menu-check">${svgIcon("settings", 13)}</span><span><b>${en ? "Customize AI Team…" : "Tùy chỉnh đội AI…"}</b></span></button>`,
                      )
                    : state.activeTab === "spec"
                      ? renderMenu(
                          "setSpecMode",
                          svgIcon("layers", 12),
                          en ? "Spec mode" : "Chế độ đặc tả",
                          getSpecModeChoices(en),
                          state.specMode === "meeting" ? "meeting" : "solo",
                          `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openTeamBoard"><span class="vb-menu-check">${svgIcon("settings", 13)}</span><span><b>${en ? "Customize AI Team…" : "Tùy chỉnh đội AI…"}</b></span></button>`,
                        )
                      : ""
                }
                ${
                  (state.activeTab === "spec" ? state.specMode !== "meeting" : state.runMode === "chat")
                    ? renderMenu("setPermission", svgIcon("shield", 12), en ? "What the AI may do with files" : "Quyền sửa tệp của AI", getPermissionChoices(en), state.agentSettings.chatPermission ?? "ask")
                    : ""
                }
                ${
                  state.isBusy
                    ? `<button type="button" class="vb-send-btn vb-stop-btn" data-action="stopGeneration" aria-label="${en ? "Stop generating response" : "Dừng tạo câu trả lời"}" title="${en ? "Stop" : "Dừng"}">${svgIcon("stop", 14)}</button>`
                    : ""
                }
                <button type="submit" class="vb-send-btn" ${state.isBusy ? "hidden" : ""} aria-label="${en ? "Send message" : "Gửi tin nhắn"}" title="${state.isBusy ? (en ? "Send when this answer is done" : "Gửi khi câu trả lời này xong") : en ? "Send" : "Gửi"}">${svgIcon("arrowUp", 14)}</button>
              </div>
            </div>
          </form>
          <div class="vb-git-line">
            ${svgIcon("git", 11)} <span id="vb-git" class="vb-pill-text" title="${escapeHtml(state.gitSummary.split(": ")[0] ?? "")}">${escapeHtml(state.gitSummary.split(": ")[0] ?? "")}</span>
            ${renderMenu(
              "setPersona",
              svgIcon(state.persona === "teach" ? "graduation" : state.persona === "fde" ? "layers" : "sparkle", 12),
              en ? "Response style" : "Cách trả lời",
              personaChoices,
              state.persona,
              `<hr class="vb-menu-line"><button type="button" class="vb-menu-item" role="menuitem" data-action="openFdeWorkbench"><span class="vb-menu-check">${svgIcon("layers", 13)}</span><span><b>${en ? "Open FDE Workbench…" : "Mở FDE Workbench…"}</b></span></button>`,
            )}
          </div>
        </div>`
      : state.activeTab === "settings"
        ? `<div class="vb-save-bar" id="vb-save-bar" hidden><span>${en ? "Changes not saved" : "Có thay đổi chưa lưu"}</span><button type="button" class="vb-btn-sm" data-action="discardAgents">${en ? "Undo" : "Bỏ"}</button><button type="button" class="vb-btn-sm vb-btn-primary" data-action="saveAgents">${en ? "Save AI Selection" : "Lưu lựa chọn AI"}</button></div>`
        : ""
  }

  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const post = (msg) => vscode && vscode.postMessage(msg);
      const CHECK_SVG_12 = ${scriptJson(svgIcon("check", 12))};
      const CHECK_SVG_13 = ${scriptJson(svgIcon("check", 13))};
      const CARET_SVG = ${scriptJson(svgIcon("chevronDown", 11))};
      const chatId = ${scriptJson(state.chatId ?? "")};
      document.querySelector(".vb-chat-tab[data-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      const saved = () => vscode?.getState() || {};
      const save = (patch) => vscode?.setState({ ...saved(), ...patch });

      // Folded parts stay the way they were left when the page is rebuilt.
      document.querySelectorAll("details[data-keep]").forEach((el) => {
        el.open = saved().open?.[el.dataset.keep] ?? el.open;
        // Not on "toggle": that also comes for a part that the page itself opens.
        el.querySelector("summary").addEventListener("click", () => save({ open: { ...saved().open, [el.dataset.keep]: !el.open } }));
      });

      // The page is rebuilt when a background check ends, so settings that are not saved yet are kept.
      const settings = [...document.querySelectorAll('[id^="vb-"]:is(select, input)')].filter(
        (el) => !el.id.startsWith("vb-cr-") && !["vb-deploy-provider", "vb-other-model", "vb-spec-search"].includes(el.id),
      );
      const apiFields = ["vb-provider", "vb-model", "vb-baseurl"];
      const saveBar = document.getElementById("vb-save-bar");
      const agentFields = settings.filter((el) => !apiFields.includes(el.id)).map((el) => ({ el, before: el.value }));
      const showSaveBar = () => {
        if (saveBar) saveBar.hidden = !agentFields.some(({ el, before }) => el.value !== before);
      };
      settings.forEach((el) => {
        const value = saved().settings?.[el.id];
        // An AI can have been disconnected since then.
        if (value === undefined || (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === value))) return;
        el.value = value;
      });
      showSaveBar();
      const keepSettings = () => {
        save({ settings: Object.fromEntries(settings.map((el) => [el.id, el.value])) });
        showSaveBar();
      };
      const forgetSettings = (ids) => {
        const kept = Object.entries(saved().settings || {}).filter(([id]) => !ids.includes(id));
        save({ settings: Object.fromEntries(kept) });
      };

      const scrollComboOptIntoView = (listEl, optEl) => {
        if (!listEl || !optEl || optEl.hidden) return;
        const top = optEl.offsetParent === listEl ? optEl.offsetTop : optEl.offsetTop - listEl.offsetTop;
        const bottom = top + optEl.offsetHeight;
        if (top < listEl.scrollTop) listEl.scrollTop = top;
        else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
      };
      const isInsideOpenPopover = (t) =>
        t instanceof Element && Boolean(t.closest(":popover-open, [popover][open]"));
      let restoringScroll = true;
      let programmaticScrollLocks = 0;
      const releaseProgrammaticScroll = () => {
        const dec = () => setTimeout(() => { programmaticScrollLocks = Math.max(0, programmaticScrollLocks - 1); }, 60);
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(dec);
        else dec();
      };
      const runProgrammaticScroll = (fn) => {
        programmaticScrollLocks++;
        try {
          fn();
        } finally {
          releaseProgrammaticScroll();
        }
      };
      const scrollProgrammatically = (el, top) => {
        if (!el) return;
        runProgrammaticScroll(() => {
          el.scrollTop = top;
        });
      };
      const closeOpenPopovers = () => {
        const openList = [
          ...document.querySelectorAll(":popover-open"),
          ...document.querySelectorAll("[popover][open]"),
        ];
        if (!openList.length) return;
        save({ menu: null });
        openList.forEach((p) => {
          try {
            p.hidePopover();
          } catch {
            p.removeAttribute("open");
          }
        });
      };
      window.addEventListener(
        "scroll",
        (e) => {
          if (restoringScroll || programmaticScrollLocks > 0) return;
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener(
        "wheel",
        (e) => {
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener(
        "touchmove",
        (e) => {
          if (!isInsideOpenPopover(e.target)) closeOpenPopovers();
        },
        { capture: true, passive: true },
      );
      window.addEventListener("resize", closeOpenPopovers);
      window.addEventListener("blur", closeOpenPopovers);

      const enhanceSearchableSelect = (sel) => {
        if (!sel || sel.dataset.comboEnhanced === "1") return;
        sel.dataset.comboEnhanced = "1";
        const wrap = document.createElement("div");
        wrap.className = "vb-combo";
        sel.parentNode.insertBefore(wrap, sel);
        wrap.appendChild(sel);
        sel.classList.add("vb-native-select");
        sel.tabIndex = -1;
        sel.setAttribute("aria-hidden", "true");

        const popId = (sel.id || "vb-combo-" + Math.random().toString(36).slice(2, 7)) + "-pop";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "vb-combo-btn";
        btn.setAttribute("role", "combobox");
        btn.setAttribute("aria-haspopup", "listbox");
        btn.setAttribute("aria-expanded", "false");
        btn.setAttribute("aria-controls", popId);
        btn.innerHTML = '<span class="vb-combo-label"></span><span class="vb-combo-caret" aria-hidden="true">' + CARET_SVG + "</span>";
        wrap.appendChild(btn);

        const pop = document.createElement("div");
        pop.id = popId;
        pop.className = "vb-combo-pop";
        pop.setAttribute("popover", "");
        pop.innerHTML =
          '<div class="vb-combo-search-wrap"><input type="search" class="vb-combo-search" placeholder="' +
          ${scriptJson(en ? "Search…" : "Tìm kiếm…")} +
          '" aria-label="' +
          ${scriptJson(en ? "Search options" : "Tìm kiếm lựa chọn")} +
          '" autocomplete="off" /></div>' +
          '<div class="vb-combo-list" role="listbox"></div>' +
          '<div class="vb-combo-empty" hidden>' +
          ${scriptJson(en ? "No matching options" : "Không có mục phù hợp")} +
          "</div>";
        wrap.appendChild(pop);

        const search = pop.querySelector(".vb-combo-search");
        const list = pop.querySelector(".vb-combo-list");
        const empty = pop.querySelector(".vb-combo-empty");
        const norm = (s) =>
          String(s || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\\u0300-\\u036f]/g, "")
            .replaceAll("\\u0111", "d");

        const syncTrigger = () => {
          const text = sel.selectedOptions?.[0]?.textContent?.trim() || "";
          btn.title = text;
          btn.querySelector(".vb-combo-label").textContent = text;
          const val = sel.value;
          list.querySelectorAll(".vb-combo-opt").forEach((o) => {
            const on = (o.dataset.comboValue || "") === val;
            o.setAttribute("aria-selected", on ? "true" : "false");
            const chk = o.querySelector(".vb-combo-check");
            if (chk) chk.innerHTML = on ? CHECK_SVG_12 : "";
          });
        };

        const rebuildList = () => {
          list.textContent = "";
          for (const node of [...sel.children]) {
            if (node.tagName === "HR") {
              const sep = document.createElement("div");
              sep.className = "vb-combo-sep";
              sep.setAttribute("role", "separator");
              list.appendChild(sep);
            } else if (node.tagName === "OPTION") {
              const optBtn = document.createElement("button");
              optBtn.type = "button";
              optBtn.className = "vb-combo-opt";
              optBtn.setAttribute("role", "option");
              optBtn.dataset.comboValue = node.value;
              const on = node.value === sel.value;
              optBtn.setAttribute("aria-selected", on ? "true" : "false");
              const chk = document.createElement("span");
              chk.className = "vb-combo-check";
              chk.setAttribute("aria-hidden", "true");
              chk.innerHTML = on ? CHECK_SVG_12 : "";
              const txt = document.createElement("span");
              txt.className = "vb-combo-opt-text";
              txt.textContent = node.textContent || "";
              optBtn.append(chk, txt);
              list.appendChild(optBtn);
            }
          }
          syncTrigger();
        };

        sel._syncCombo = rebuildList;
        rebuildList();

        const visibleOpts = () => [...list.querySelectorAll(".vb-combo-opt")].filter((o) => !o.hidden);
        const setActive = (opt) => {
          list.querySelectorAll(".vb-combo-opt.is-active").forEach((o) => o.classList.remove("is-active"));
          if (opt) {
            opt.classList.add("is-active");
            scrollComboOptIntoView(list, opt);
          }
        };

        const filter = (query) => {
          const tokens = norm(query).trim().split(/\\s+/).filter(Boolean);
          const items = [...list.children];
          let count = 0;
          for (const el of items) {
            if (el.classList.contains("vb-combo-opt")) {
              const hay = norm(el.textContent);
              const ok = tokens.every((t) => hay.includes(t));
              el.hidden = !ok;
              if (ok) count++;
            }
          }
          let seenBefore = false;
          for (let i = 0; i < items.length; i++) {
            const el = items[i];
            if (el.classList.contains("vb-combo-opt") && !el.hidden) seenBefore = true;
            else if (el.classList.contains("vb-combo-sep")) {
              const hasAfter = items.slice(i + 1).some((n) => n.classList.contains("vb-combo-opt") && !n.hidden);
              el.hidden = !seenBefore || !hasAfter;
            }
          }
          empty.hidden = count > 0;
          const vis = visibleOpts();
          setActive(vis.find((o) => o.getAttribute("aria-selected") === "true") || vis[0] || null);
        };

        const commit = (opt) => {
          sel.value = opt.dataset.comboValue || "";
          syncTrigger();
          try { pop.hidePopover(); } catch {}
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        };

        btn.addEventListener("click", () => {
          if (pop.matches(":popover-open")) {
            try { pop.hidePopover(); } catch {}
            return;
          }
          search.value = "";
          filter("");
          try { pop.showPopover(); } catch { pop.setAttribute("open", ""); }
          btn.setAttribute("aria-expanded", "true");
          const r = btn.getBoundingClientRect();
          pop.style.width = Math.max(Math.min(320, innerWidth - 16), Math.round(r.width)) + "px";
          const left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8));
          const below = Math.max(0, innerHeight - r.bottom - 12);
          const above = Math.max(0, r.top - 12);
          const naturalH = Math.min(340, pop.scrollHeight || 280);
          const openBelow = below >= Math.min(naturalH, 160) || below >= above;
          const maxH = Math.max(96, Math.min(340, openBelow ? below : above));
          pop.style.maxHeight = Math.round(maxH) + "px";
          const usedH = Math.min(naturalH, maxH);
          const top = openBelow
            ? Math.max(8, Math.min(r.bottom + 4, innerHeight - usedH - 8))
            : Math.max(8, r.top - usedH - 4);
          pop.style.left = Math.round(left) + "px";
          pop.style.top = Math.round(top) + "px";
          search.focus({ preventScroll: true });
          const cur = list.querySelector('.vb-combo-opt[aria-selected="true"]');
          if (cur && !cur.hidden) scrollComboOptIntoView(list, cur);
        });

        const lblFor = sel.id ? document.querySelector('label[for="' + sel.id + '"]') : null;
        if (lblFor) lblFor.addEventListener("click", (e) => { e.preventDefault(); btn.click(); });

        search.addEventListener("input", () => filter(search.value));
        search.addEventListener("keydown", (e) => {
          const vis = visibleOpts();
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!vis.length) return;
            const cur = list.querySelector(".vb-combo-opt.is-active");
            const idx = Math.max(0, vis.indexOf(cur));
            setActive(vis[e.key === "ArrowDown" ? (idx + 1) % vis.length : (idx - 1 + vis.length) % vis.length]);
          } else if (e.key === "Enter") {
            e.preventDefault();
            const target = list.querySelector(".vb-combo-opt.is-active:not([hidden])") || vis[0];
            if (target) commit(target);
          } else if (e.key === "Escape") {
            e.preventDefault();
            try { pop.hidePopover(); } catch {}
            btn.focus();
          }
        });
        list.addEventListener("click", (e) => {
          const opt = e.target.closest(".vb-combo-opt");
          if (opt) commit(opt);
        });
        pop.addEventListener("toggle", (e) => {
          if (e.newState === "closed") btn.setAttribute("aria-expanded", "false");
        });
      };
      document.querySelectorAll('select[data-searchable="true"]').forEach(enhanceSearchableSelect);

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
          new Option(${scriptJson(en ? "Enter custom model…" : "Nhập tên khác…")}, OTHER),
        );
        modelEl.value = value;
        modelEl.dataset.model = value;
        modelEl._syncCombo?.();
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
          modelEl._syncCombo?.();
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

      const waitingMeetingCards = [...document.querySelectorAll('.vb-meeting-card[data-meeting-state="waiting"]')];
      const activeMeetingCard = waitingMeetingCards.at(-1) || null;
      const meetingDraftKey = (card) =>
        chatId + ":m:" + (card.dataset.meetingMsg || "") + ":" + (card.dataset.meetingRound || "");
      const readMeetingDecisions = (card = activeMeetingCard, extraNote = "") => {
        if (!card) return undefined;
        const picks = {};
        card.querySelectorAll("input[data-meeting-pick]:checked").forEach((el) => {
          picks[el.dataset.meetingPick] = el.value;
        });
        const answers = {};
        card.querySelectorAll("input[data-meeting-answer]").forEach((el) => {
          const val = el.value.trim();
          if (val) answers[el.dataset.meetingAnswer] = val;
        });
        const note = extraNote.trim();
        return note ? { picks, answers, note } : { picks, answers };
      };
      const saveMeetingDraft = (card) => {
        const key = meetingDraftKey(card);
        const rawAnswers = {};
        card.querySelectorAll("input[data-meeting-answer]").forEach((el) => {
          rawAnswers[el.dataset.meetingAnswer] = el.value;
        });
        const picks = {};
        card.querySelectorAll("input[data-meeting-pick]:checked").forEach((el) => {
          picks[el.dataset.meetingPick] = el.value;
        });
        const others = Object.entries(saved().meetingDrafts || {}).filter(([k]) => k !== key).slice(-9);
        save({ meetingDrafts: Object.fromEntries([...others, [key, { picks, answers: rawAnswers }]]) });
      };
      const forgetMeetingDraft = (card) => {
        if (!card) return;
        const key = meetingDraftKey(card);
        const rest = Object.entries(saved().meetingDrafts || {}).filter(([k]) => k !== key);
        save({ meetingDrafts: Object.fromEntries(rest) });
      };
      waitingMeetingCards.forEach((card) => {
        const draft = saved().meetingDrafts?.[meetingDraftKey(card)];
        if (draft) {
          if (draft.picks) {
            card.querySelectorAll("input[data-meeting-pick]").forEach((el) => {
              const chosenPick = draft.picks[el.dataset.meetingPick];
              if (chosenPick !== undefined) el.checked = el.value === chosenPick;
            });
          }
          if (draft.answers) {
            card.querySelectorAll("input[data-meeting-answer]").forEach((el) => {
              const ans = draft.answers[el.dataset.meetingAnswer];
              if (typeof ans === "string") el.value = ans;
            });
          }
        }
        card.addEventListener("change", () => saveMeetingDraft(card));
        card.addEventListener("input", () => saveMeetingDraft(card));
      });

      const memoryDraftKey = (id) => chatId + ":mem:" + id;
      const forgetMemoryDraft = (id) => {
        const key = memoryDraftKey(id);
        const rest = Object.entries(saved().memoryDrafts || {}).filter(([k]) => k !== key);
        save({ memoryDrafts: Object.fromEntries(rest) });
      };
      document.querySelectorAll(".vb-memory-suggest").forEach((card) => {
        const id = card.dataset.memoryId || "";
        const inputs = [...card.querySelectorAll(".vb-memory-input")];
        const draft = saved().memoryDrafts?.[memoryDraftKey(id)];
        if (Array.isArray(draft) && draft.length === inputs.length) {
          inputs.forEach((el, idx) => {
            if (typeof draft[idx] === "string") el.value = draft[idx];
          });
        }
        card.addEventListener("input", () => {
          const key = memoryDraftKey(id);
          const others = Object.entries(saved().memoryDrafts || {}).filter(([k]) => k !== key).slice(-9);
          save({ memoryDrafts: Object.fromEntries([...others, [key, inputs.map((el) => el.value)]]) });
        });
      });

      document.querySelectorAll(".vb-menu:not(.vb-submenu)").forEach((menu) => {
        const itemsOf = (panel) =>
          [...panel.querySelectorAll(".vb-menu-item:not([hidden])")].filter(
            (item) => !item.hidden && item.closest(".vb-menu") === panel && !item.closest("[hidden]"),
          );
        const focusIn = (panel) => {
          const shown = itemsOf(panel);
          (shown.find((item) => item.matches('[role="menuitemradio"][aria-checked="true"], [aria-current]')) || shown[0])?.focus({ preventScroll: true });
        };
        const openRows = () => [...menu.querySelectorAll('[data-menu-open][aria-expanded="true"]')];
        // The panel is drawn again when an AI answers with its models. The menu opens again where it was.
        const keep = () => save({ menu: menu.matches(":popover-open") ? { id: menu.id, way: openRows().map((row) => row.dataset.menuOpen), at: Date.now() } : null });
        const wasOpen = () => saved().menu?.id === menu.id && Date.now() - saved().menu.at < 30_000;
        const hasSubs = Boolean(menu.querySelector(".vb-submenu"));
        let stillOpen;
        menu.addEventListener("beforetoggle", (e) => {
          clearInterval(stillOpen);
          if (e.newState !== "open") save({ menu: null });
          else stillOpen = setInterval(keep, 10_000); // Someone can read a list for longer than wasOpen() looks back.
        });
        const menuSearch = menu.querySelector(".vb-menu-search");
        const menuDefault = menu.querySelector(".vb-menu-default");
        const menuResults = menu.querySelector(".vb-menu-search-results");
        const menuEmpty = menu.querySelector(".vb-menu-empty");
        const collectFlatModels = () => {
          if (!menuDefault) return [];
          const out = [];
          menuDefault.querySelectorAll("[data-menu-open]").forEach((row) => {
            const sub = row.nextElementSibling;
            const id = row.dataset.menuOpen || "";
            if (id.startsWith("ai-") && sub) {
              const aiLabel = row.querySelector("b")?.textContent?.trim() || "";
              sub.querySelectorAll("[data-menu-open]").forEach((mRow) => {
                const mName = mRow.querySelector("b")?.textContent?.trim() || "";
                const mSub = mRow.nextElementSibling;
                const checked = mSub?.querySelector('[role="menuitemradio"][aria-checked="true"]') || mSub?.querySelector('[role="menuitemradio"]');
                const val = checked?.dataset?.value || mRow.dataset.menuOpen + "|";
                out.push({ label: aiLabel ? aiLabel + " · " + mName : mName, value: val, on: mRow.getAttribute("aria-current") === "true" });
              });
            } else if (!id.startsWith("ai-") && id !== "more" && sub && sub.querySelector('[data-action="setModel"]')) {
              const mName = row.querySelector("b")?.textContent?.trim() || "";
              const checked = sub.querySelector('[role="menuitemradio"][aria-checked="true"]') || sub.querySelector('[role="menuitemradio"]');
              const val = checked?.dataset?.value || id + "|";
              out.push({ label: mName, value: val, on: row.getAttribute("aria-current") === "true" });
            }
          });
          return out;
        };
        const normMenuText = (s) =>
          String(s || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\\u0300-\\u036f]/g, "")
            .replaceAll("\\u0111", "d");
        const filterMenuSearch = (q) => {
          if (!menuDefault || !menuResults || !menuEmpty) return;
          const clean = normMenuText(q).trim();
          if (!clean) {
            menuDefault.hidden = false;
            menuResults.hidden = true;
            menuEmpty.hidden = true;
            return;
          }
          menuDefault.hidden = true;
          const tokens = clean.split(/\\s+/).filter(Boolean);
          const matches = collectFlatModels().filter((m) => {
            const hay = normMenuText(m.label);
            return tokens.every((t) => hay.includes(t));
          });
          menuResults.textContent = "";
          for (const m of matches) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "vb-menu-item vb-menu-row";
            b.setAttribute("role", "menuitemradio");
            b.setAttribute("aria-checked", m.on ? "true" : "false");
            b.dataset.action = "setModel";
            b.dataset.value = m.value;
            b.innerHTML = '<span class="vb-menu-check" aria-hidden="true">' + (m.on ? CHECK_SVG_13 : "") + "</span><b></b>";
            b.querySelector("b").textContent = m.label;
            b.addEventListener("click", () => {
              post({ type: "setModel", value: m.value });
            });
            menuResults.appendChild(b);
          }
          menuResults.hidden = matches.length === 0;
          menuEmpty.hidden = matches.length > 0;
        };
        if (menuSearch) {
          menuSearch.closest(".vb-menu-search-wrap")?.addEventListener("click", (e) => e.stopPropagation());
          menuSearch.addEventListener("input", () => filterMenuSearch(menuSearch.value));
          menuSearch.addEventListener("keydown", (e) => {
            if (e.key === "ArrowDown" && menuResults && !menuResults.hidden) {
              e.preventDefault();
              e.stopPropagation();
              menuResults.querySelector(".vb-menu-item:not([hidden])")?.focus();
            } else if (e.key === "Enter" && menuResults && !menuResults.hidden) {
              e.preventDefault();
              e.stopPropagation();
              menuResults.querySelector(".vb-menu-item:not([hidden])")?.click();
            }
          });
        }
        const specSearch = menu.querySelector(".vb-spec-search");
        const specOpts = [...menu.querySelectorAll(".vb-spec-menu-opt")];
        const specEmpty = menu.querySelector(".vb-spec-menu-empty");
        const filterSpecSearch = (q) => {
          if (!specOpts.length) return;
          const tokens = normMenuText(q).trim().split(/\\s+/).filter(Boolean);
          let count = 0;
          for (const opt of specOpts) {
            const hay = normMenuText(opt.dataset.search || opt.textContent);
            const ok = tokens.every((t) => hay.includes(t));
            opt.hidden = !ok;
            if (ok) count++;
          }
          if (specEmpty) specEmpty.hidden = count > 0;
        };
        if (specSearch) {
          specSearch.closest(".vb-spec-search-wrap")?.addEventListener("click", (e) => e.stopPropagation());
          specSearch.addEventListener("input", () => filterSpecSearch(specSearch.value));
          specSearch.addEventListener("keydown", (e) => {
            if (e.key === "ArrowDown") {
              const first = specOpts.find((o) => !o.hidden) || itemsOf(menu)[0];
              if (first) {
                e.preventDefault();
                e.stopPropagation();
                first.focus();
              }
            } else if (e.key === "Enter") {
              const first = specOpts.find((o) => !o.hidden);
              if (first) {
                e.preventDefault();
                e.stopPropagation();
                first.click();
              }
            }
          });
        }
        menu.addEventListener("toggle", (e) => {
          if (e.newState !== "open") return keep();
          if (menuSearch) {
            menuSearch.value = "";
            filterMenuSearch("");
          }
          if (specSearch) {
            specSearch.value = "";
            filterSpecSearch("");
          }
          if (menu.dataset.loading !== undefined) post({ type: "loadModels" });
          const button = document.querySelector('[popovertarget="' + menu.id + '"]').getBoundingClientRect();
          // Steps that open to the side need the room there.
          menu.style.left = Math.max(8, Math.min(button.left, innerWidth - menu.offsetWidth - (hasSubs ? 160 : 8))) + "px";
          // The one in the header opens downwards.
          const above = button.top > innerHeight / 2;
          menu.style.top = (above ? Math.max(8, button.top - menu.offsetHeight - 6) : button.bottom + 6) + "px";
          if (menuSearch) menuSearch.focus({ preventScroll: true });
          else if (specSearch) specSearch.focus({ preventScroll: true });
          else focusIn(menu);
          if (wasOpen()) saved().menu.way.forEach((id) => [...menu.querySelectorAll("[data-menu-open]")].filter((row) => row.dataset.menuOpen === id).forEach((row) => openSub(row)));
          keep();
        });
        const openSub = (row, focus) => {
          const sub = row.nextElementSibling;
          if (!sub.matches(":popover-open")) sub.showPopover(); // Its neighbours close by themselves.
          const parent = row.closest(".vb-menu").getBoundingClientRect();
          const line = row.getBoundingClientRect();
          const { offsetWidth: width, offsetHeight: height } = sub;
          const fit = (top) => Math.max(8, Math.min(top, innerHeight - height - 8));
          const right = parent.right + 2;
          const left = parent.left - width - 2;
          if (right + width <= innerWidth - 4) [sub.style.left, sub.style.top] = [right + "px", fit(line.top - 5) + "px"];
          else if (left >= 4) [sub.style.left, sub.style.top] = [left + "px", fit(line.top - 5) + "px"];
          else {
            // A narrow panel: over the parent, with the row that opened it still in sight.
            sub.style.left = Math.max(8, innerWidth - width - 4) + "px";
            sub.style.top = (line.top - height - 2 >= 8 ? line.top - height - 2 : fit(line.bottom + 2)) + "px";
          }
          if (focus) focusIn(sub);
        };
        let wait;
        menu.querySelectorAll(".vb-submenu").forEach((sub) =>
          sub.addEventListener("toggle", (e) => {
            sub.previousElementSibling.setAttribute("aria-expanded", String(e.newState === "open"));
            if (menu.matches(":popover-open")) keep();
          }),
        );
        if (hasSubs) menu.querySelectorAll(".vb-menu-item").forEach((item) => {
          // A short wait: the mouse crosses other rows on its way to the open menu.
          item.addEventListener("mouseenter", () => {
            clearTimeout(wait);
            wait = setTimeout(() => {
              if (!menu.matches(":popover-open")) return;
              if (item.dataset.menuOpen !== undefined) return openSub(item);
              itemsOf(item.closest(".vb-menu")).filter((row) => row.getAttribute("aria-expanded") === "true").forEach((row) => row.nextElementSibling.hidePopover());
            }, 150);
          });
          if (item.dataset.menuOpen === undefined) return;
          item.addEventListener("click", (e) => {
            e.stopPropagation(); // A click on a choice closes the menu. This one only opens the next step.
            clearTimeout(wait);
            openSub(item, e.detail === 0); // From the keyboard, the focus goes along.
          });
        });
        menu.addEventListener("keydown", (e) => {
          const here = document.activeElement;
          const panel = here?.closest(".vb-menu") || menu;
          if (e.key === "ArrowRight" && here?.dataset?.menuOpen !== undefined) {
            e.preventDefault();
            return openSub(here, true);
          }
          if (e.key === "ArrowLeft" && panel !== menu) {
            e.preventDefault();
            panel.hidePopover();
            return panel.previousElementSibling?.focus();
          }
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          const shown = itemsOf(panel);
          if (!shown.length) return;
          shown[(shown.indexOf(here) + step + shown.length) % shown.length].focus();
        });
        window.addEventListener("resize", () => menu.matches(":popover-open") && menu.hidePopover()); // Its place was measured for the old size.
        // Every menu: the list of chats is also drawn again, each time an AI finishes.
        if (wasOpen()) menu.showPopover();
        menu.addEventListener("click", () => {
          save({ menu: null }); // At once: the page may be drawn again before the menu says that it closed.
          menu.hidePopover();
        });
      });

      const choices = [...document.querySelectorAll(".vb-clarify input")];
      const choiceKey = chatId + [...document.querySelectorAll(".vb-clarify legend")].map((el) => el.textContent).join("|");
      choices.forEach((el, i) => {
        if (saved().choices?.key === choiceKey) el.checked = saved().choices.checked.includes(i);
        el.addEventListener("change", () => save({ choices: { key: choiceKey, checked: choices.flatMap((c, n) => (c.checked ? [n] : [])) } }));
      });

      document.querySelectorAll("[data-tab]").forEach((el) => {
        el.addEventListener("click", () => {
          closeOpenPopovers();
          save({ settings: {} });
          post({ type: "switchTab", tab: el.dataset.tab });
        });
      });
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
          const action = el.dataset.action;
          if (action === "discardAgents") {
            agentFields.forEach((field) => {
              field.el.value = field.before;
              field.el._syncCombo?.();
            });
            forgetSettings(agentFields.map(({ el }) => el.id));
            showSaveBar();
            return;
          }
          if (action === "clarifyContinue") {
            const picks = [...document.querySelectorAll(".vb-clarify fieldset")].map((set) => {
              const picked = set.querySelector("input:checked");
              return picked ? Number(picked.value) : null;
            });
            post({ type: action, picks });
            return;
          }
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
            const [engine = "", engineModel = ""] = (document.getElementById("vb-engine")?.value || "").split("|");
            post({ type: "saveAgents", engine, engineModel });
            forgetSettings(["vb-engine"]);
            return;
          }
          if (action === "meetingWriteSpec") {
            const card = el.closest(".vb-meeting-card");
            post({
              type: "meetingWriteSpec",
              msgIndex: Number(el.dataset.msg),
              meetingDecisions: readMeetingDecisions(card),
            });
            return;
          }
          if (action === "meetingMoreRound") {
            const card = el.closest(".vb-meeting-card");
            const extra = document.getElementById("vb-prompt")?.value?.trim() || "";
            post({
              type: "meetingMoreRound",
              msgIndex: Number(el.dataset.msg),
              meetingDecisions: readMeetingDecisions(card, extra),
            });
            return;
          }
          if (action === "meetingClose") {
            forgetMeetingDraft(el.closest(".vb-meeting-card"));
            post({ type: "meetingClose", msgIndex: Number(el.dataset.msg) });
            return;
          }
          if (action === "sendQueued") {
            const decisions = readMeetingDecisions(activeMeetingCard);
            post({
              type: "sendQueued",
              value: el.dataset.value,
              ...(decisions ? { meetingDecisions: decisions } : {}),
            });
            return;
          }
          if (action === "saveMemorySuggestion") {
            const card = el.closest(".vb-memory-suggest");
            const notes = [...(card?.querySelectorAll(".vb-memory-input") || [])]
              .map((inp) => inp.value.trim())
              .filter(Boolean);
            forgetMemoryDraft(el.dataset.value || "");
            post({
              type: "saveMemorySuggestion",
              msgIndex: Number(el.dataset.msg),
              id: el.dataset.value,
              notes,
            });
            return;
          }
          if (action === "dismissMemorySuggestion") {
            forgetMemoryDraft(el.dataset.value || "");
            post({
              type: "dismissMemorySuggestion",
              msgIndex: Number(el.dataset.msg),
              id: el.dataset.value,
            });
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
            ...(el.dataset.slug !== undefined ? { slug: el.dataset.slug } : {}),
            ...(el.dataset.kind !== undefined ? { kind: el.dataset.kind } : {}),
            ...(el.dataset.hookId !== undefined ? { hookId: el.dataset.hookId } : {}),
            step: el.dataset.step !== undefined ? Number(el.dataset.step) : undefined,
            msgIndex: el.dataset.msg !== undefined ? Number(el.dataset.msg) : undefined,
            fileIndex: el.dataset.file !== undefined ? Number(el.dataset.file) : undefined,
          });
        });
      });
      document.getElementById("site-region")?.addEventListener("change", (e) => post({ type: "saveSiteRegion", value: e.target.value }));
      document.getElementById("site-rules")?.addEventListener("change", (e) => post({ type: "saveSiteRules", value: e.target.value }));
      document.getElementById("post-apply-check")?.addEventListener("change", (e) => post({ type: "setPostApplyCheck", value: e.target.value === "on" }));
      document.getElementById("suggest-memory")?.addEventListener("change", (e) => post({ type: "setSuggestMemory", value: e.target.value === "on" }));
      document.getElementById("show-usage")?.addEventListener("change", (e) => post({ type: "setShowUsage", value: e.target.value === "on" }));
      document.getElementById("vb-deploy-provider")?.addEventListener("change", (e) => post({ type: "setDeployProvider", provider: e.target.value }));
      document.querySelectorAll("[data-ui-lang-pick]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const val = btn.dataset.uiLangPick;
          if (val) post({ type: "setUiLanguage", value: val });
        }),
      );
      document.querySelectorAll("[data-quick-prompt]").forEach((el) => {
        el.addEventListener("click", () => {
          const prompt = el.dataset.quickPrompt;
          const decisions = readMeetingDecisions(activeMeetingCard);
          if (prompt) post({ type: "sendPrompt", prompt, ...(decisions ? { meetingDecisions: decisions } : {}) });
        });
      });
      document.querySelectorAll("[data-copy-code]").forEach((el) => {
        const label = el.textContent;
        let timer = 0;
        el.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(el.dataset.copyCode || "");
          } catch {
            return;
          }
          clearTimeout(timer);
          el.textContent = ${scriptJson(tr("Đã chép"))};
          timer = setTimeout(() => {
            el.textContent = label;
          }, 1500);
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
          if (label && msg.type !== "gitSummary") label.parentElement.hidden = label.textContent === ${scriptJson(noFileLabel(en))};
          return;
        }
        if (msg && msg.type === "openModelMenu") {
          document.getElementById("vb-menu-model")?.showPopover();
          return;
        }
        if (msg && msg.type === "openPart") {
          const part = document.querySelector('details[data-keep="' + msg.part + '"]');
          if (!part) return;
          part.open = true;
          save({ open: { ...saved().open, [msg.part]: true } });
          runProgrammaticScroll(() => part.scrollIntoView({ block: "start" }));
          return;
        }
        if (msg && msg.type === "attachments") {
          showAttachments(msg.items);
          return;
        }
        if (msg && msg.type === "notices") {
          const box = document.getElementById("vb-notices");
          box.innerHTML = msg.html;
          box.querySelectorAll("[data-action]").forEach((el) =>
            el.addEventListener("click", () =>
              post({
                type: el.dataset.action,
                value: el.dataset.value,
                ...(el.dataset.hookId !== undefined ? { hookId: el.dataset.hookId } : {}),
              }),
            ),
          );
          return;
        }
        if (msg && msg.type === "fileNames") {
          showMentions(msg.query, msg.names);
          return;
        }
        if (msg && msg.type === "agentProgress") {
          const box = document.getElementById("vb-progress");
          if (!box) return;
          const list = document.getElementById("vb-progress-lines") || box;
          box.hidden = !Array.isArray(msg.lines) || msg.lines.length === 0;
          list.replaceChildren(
            ...(msg.lines || []).map((line) => {
              const row = document.createElement("div");
              row.className = "vb-step";
              row.textContent = line;
              return row;
            }),
          );
          if (chat) scrollProgrammatically(chat, chat.scrollHeight);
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
        body.textContent = msg.text;
        scrollProgrammatically(stream, stream.scrollHeight);
      });

      const chat = document.querySelector(".vb-chat-stream");
      if (chat) {
        // The page is rebuilt on every state change, which puts the chat back at its start.
        const shown = chat.querySelectorAll(".vb-msg");
        const place = (document.querySelector(".vb-tab.active")?.dataset.tab || "") + chatId + shown.length;
        if (document.querySelector('[data-action="stopGeneration"]')) scrollProgrammatically(chat, chat.scrollHeight);
        else if (saved().place === place) scrollProgrammatically(chat, saved().scroll || 0);
        else runProgrammaticScroll(() => shown[shown.length - 1]?.scrollIntoView({ block: "start" }));
        save({ place, scroll: chat.scrollTop });
        chat.addEventListener("scroll", () => save({ scroll: chat.scrollTop }));
      }
      const finishScrollRestore = () => setTimeout(() => { restoringScroll = false; }, 50);
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(finishScrollRestore);
      else finishScrollRestore();

      const form = document.getElementById("vb-chat-form");
      const input = document.getElementById("vb-prompt");
      const attachmentBox = document.getElementById("vb-attachments");
      let attached = 0;
      // One button: it stops the answer, and sends as soon as there is something to send.
      const stopButton = form?.querySelector('[data-action="stopGeneration"]');
      const showSend = () => {
        if (!stopButton || !input) return;
        const waits = Boolean(input.value.trim() || attached);
        stopButton.hidden = waits;
        form.querySelector('[type="submit"]').hidden = !waits;
      };
      function showAttachments(items) {
        if (!attachmentBox) return;
        attached = items.length;
        attachmentBox.hidden = attached === 0;
        showSend();
        attachmentBox.replaceChildren(
          ...items.map((item) => {
            const pill = document.createElement("span");
            pill.className = "vb-ctx-pill";
            pill.innerHTML = item.kind === "image" ? ${scriptJson(svgIcon("image", 11))} : ${scriptJson(svgIcon("paperclip", 11))};
            const name = document.createElement("span");
            name.className = "vb-pill-text";
            name.textContent = name.title = item.name;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "vb-pill-x";
            remove.innerHTML = ${scriptJson(svgIcon("close", 11))};
            remove.ariaLabel = ${scriptJson(en ? "Remove" : "Bỏ")} + " " + item.name;
            remove.addEventListener("click", () => post({ type: "removeAttachment", value: item.id }));
            pill.append(name, remove);
            return pill;
          }),
        );
      }

      // The list of project files that opens after "@".
      const mentionBox = document.getElementById("vb-mentions");
      let mention = null;
      let chosen = 0;
      let searchTimer = 0;
      const mentionAt = () => {
        const before = input.value.slice(0, input.selectionStart);
        const found = /(?:^|[\\s(])@(?:"([^"\\n]*)|([^\\s"@]*))$/.exec(before);
        return found && { from: before.lastIndexOf("@"), query: found[1] ?? found[2] };
      };
      const options = () => [...mentionBox.querySelectorAll('[role="option"]')];
      const closeMentions = () => {
        mention = null;
        mentionBox.hidden = true;
        input.removeAttribute("aria-activedescendant");
      };
      const chooseMention = (index) => {
        chosen = index;
        options().forEach((el, i) => {
          el.ariaSelected = String(i === index);
          if (i === index) runProgrammaticScroll(() => el.scrollIntoView({ block: "nearest" }));
        });
        input.setAttribute("aria-activedescendant", "vb-mention-" + index);
      };
      const insertMention = (name) => {
        const text = "@" + (name.includes(" ") ? '"' + name + '"' : name) + " ";
        input.setRangeText(text, mention.from, input.selectionStart, "end");
        closeMentions();
        input.dispatchEvent(new Event("input"));
        input.focus();
      };
      function showMentions(query, names) {
        // Typing went on while the search was under way.
        if (!mention || mention.query !== query) return;
        if (names.length === 0) {
          mentionBox.hidden = true;
          return;
        }
        mentionBox.replaceChildren(
          ...names.map((name, i) => {
            const row = document.createElement("div");
            row.className = "vb-mention";
            row.id = "vb-mention-" + i;
            row.setAttribute("role", "option");
            row.textContent = name;
            // Before the click takes the focus away from the box.
            row.addEventListener("mousedown", (e) => {
              e.preventDefault();
              insertMention(name);
            });
            return row;
          }),
        );
        mentionBox.hidden = false;
        chooseMention(0);
      }
      // The list of everything the app can do, which opens after "/" in an empty box.
      const commandGroups = ${scriptJson(listCommands(state.workflows ?? []))};
      const workflowSlugs = new Set(${scriptJson(["remember", ...(state.workflows ?? []).map((w) => w.slug.toLowerCase())])});
      const plain = (text) => text.toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replaceAll("\\u0111", "d");
      const runCommand = (item) => {
        closeMentions();
        input.value = item.insert || "";
        input.focus();
        input.dispatchEvent(new Event("input"));
        if (!item.insert) post({ type: "runCommand", value: item.id });
      };
      const showCommands = (query) => {
        const words = plain(query).split(/\\s+/).filter(Boolean);
        const rows = commandGroups.flatMap((group) => {
          const items = group.items.filter((item) => {
            const text = plain([item.id, item.name, item.hint, group.title].join(" "));
            return words.every((word) => text.includes(word));
          });
          if (!items.length) return [];
          const title = document.createElement("div");
          title.className = "vb-command-group";
          title.setAttribute("role", "presentation");
          title.textContent = group.title;
          return [
            title,
            ...items.map((item) => {
              const row = document.createElement("div");
              row.className = "vb-mention vb-command";
              row.setAttribute("role", "option");
              for (const [tag, text] of [["span", item.name], ["kbd", item.keys], ["small", item.hint]]) {
                if (text) row.appendChild(document.createElement(tag)).textContent = text;
              }
              row.pick = () => runCommand(item);
              row.addEventListener("mousedown", (e) => {
                e.preventDefault();
                row.pick();
              });
              return row;
            }),
          ];
        });
        if (!rows.length) return closeMentions();
        mention = { command: true };
        mentionBox.replaceChildren(...rows);
        options().forEach((row, i) => (row.id = "vb-mention-" + i));
        mentionBox.hidden = false;
        // A hint or a group can match too, but the name is what people look for.
        const names = options().map((row) => plain(row.firstChild.textContent));
        const wanted = words.join(" ");
        const best = [names.indexOf(wanted), names.findIndex((name) => name.startsWith(wanted)), names.findIndex((name) => name.includes(wanted))].find((i) => i >= 0) ?? 0;
        chooseMention(best);
        if (best === 0) scrollProgrammatically(mentionBox, 0);
      };
      const openCommands = () => {
        if (!input) return;
        input.focus();
        // What is being written stays: the list does not need the box then.
        if (input.value) return showCommands("");
        input.value = "/";
        input.dispatchEvent(new Event("input"));
      };
      const addMenu = document.getElementById("vb-menu-add");
      const fromAddMenu = (id, run) =>
        document.getElementById(id)?.addEventListener("click", () => {
          addMenu.hidePopover();
          run();
        });
      fromAddMenu("vb-commands", openCommands);
      fromAddMenu("vb-add-mention", () => {
        input.focus();
        const before = input.value.slice(0, input.selectionStart);
        input.setRangeText((/[^\\s(]$/.test(before) ? " " : "") + "@", input.selectionStart, input.selectionEnd, "end");
        input.dispatchEvent(new Event("input"));
      });
      const findMentions = () => {
        clearTimeout(searchTimer);
        const command = /^\\/([^\\n/]*)$/.exec(input.value);
        const withArgs = command && /^([^\\s]+)\\s/.exec(command[1]);
        // After "/remember " or "/<known-workflow-slug> " comes free text and @file mentions.
        if (command && !(withArgs && workflowSlugs.has(withArgs[1].toLowerCase()))) return showCommands(command[1]);
        mention = mentionAt();
        if (!mention) return closeMentions();
        searchTimer = setTimeout(() => mention && post({ type: "searchFiles", query: mention.query }), 120);
      };

      let reading = null;
      const sendFiles = (files) => {
        const mine = (reading = readFiles(files).then(() => {
          if (reading === mine) reading = null;
        }));
      };
      const readFiles = async (files) => {
        const read = (file) =>
          new Promise((resolve) => {
            // Larger ones are refused anyway.
            if (file.size > 4 * 1024 * 1024) return resolve({ name: file.name });
            const reader = new FileReader();
            reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1] || "" });
            reader.onerror = () => resolve({ name: file.name });
            reader.readAsDataURL(file);
          });
        post({ type: "attachData", files: await Promise.all([...files].slice(0, 11).map(read)) });
      };

      if (form && input) {
        showAttachments(${scriptJson(state.attachments ?? [])});
        // The page is rebuilt on every state change, so an unsent message has to be kept, one for each chat.
        const keepDraft = () => {
          const others = Object.entries(saved().drafts || {}).filter(([id, text]) => id !== chatId && text);
          save({ drafts: Object.fromEntries([...others.slice(-20), [chatId, input.value]]) });
          showSend();
        };
        input.value = ${scriptJson(state.draft ?? null)} ?? (saved().drafts?.[chatId] || "");
        keepDraft();
        if (saved().typing) input.focus();
        input.addEventListener("focus", () => {
          save({ typing: true });
          findMentions();
        });
        input.addEventListener("blur", () => {
          save({ typing: false });
          closeMentions();
        });
        input.addEventListener("input", () => {
          keepDraft();
          findMentions();
        });
        input.addEventListener("paste", (e) => {
          // Word and Excel put a picture of the text next to the text.
          if (!e.clipboardData?.files.length || e.clipboardData.getData("text/plain")) return;
          e.preventDefault();
          sendFiles(e.clipboardData.files);
        });
        const canDrop = (e) => ["Files", "text/uri-list", "application/vnd.code.uri-list"].some((type) => e.dataTransfer?.types.includes(type));
        document.addEventListener("dragover", (e) => {
          if (!canDrop(e)) return;
          e.preventDefault();
          form.classList.add("vb-drop");
        });
        document.addEventListener("dragleave", (e) => {
          if (!e.relatedTarget) form.classList.remove("vb-drop");
        });
        document.addEventListener("drop", (e) => {
          if (!canDrop(e)) return;
          e.preventDefault();
          form.classList.remove("vb-drop");
          const list = e.dataTransfer.getData("application/vnd.code.uri-list") || e.dataTransfer.getData("text/uri-list");
          const uris = list.split(/\\r?\\n/).filter((uri) => /^(file|vscode-remote):/.test(uri));
          if (uris.length) post({ type: "attachUris", uris });
          else if (e.dataTransfer.files.length) sendFiles(e.dataTransfer.files);
        });
        input.addEventListener("keydown", (e) => {
          if (mention && !mentionBox.hidden && !e.isComposing && e.keyCode !== 229) {
            const count = options().length;
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step) chooseMention((chosen + step + count) % count);
            else if (e.key === "Enter" || e.key === "Tab") mention.command ? options()[chosen].pick() : insertMention(options()[chosen].textContent);
            else if (e.key === "Escape") closeMentions();
            if (step || ["Enter", "Tab", "Escape"].includes(e.key)) {
              e.preventDefault();
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            form.requestSubmit();
          }
        });
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          // Files that were just pasted belong to this message.
          if (reading) return void reading.then(() => form.requestSubmit());
          const prompt = input.value?.trim() || "";
          if (!prompt && !attached) return;
          const decisions = readMeetingDecisions(activeMeetingCard);
          input.value = "";
          keepDraft();
          save({ sentAt: Date.now() });
          post({ type: "sendPrompt", prompt, ...(decisions ? { meetingDecisions: decisions } : {}) });
        });
        // The second click of a double click on Send would land on Stop.
        form.addEventListener("click", (e) => {
          if (stopButton?.contains(e.target) && Date.now() - (saved().sentAt || 0) < 600) e.stopPropagation();
        }, true);
        if (${Boolean(state.openCommands)}) openCommands();
        // The page was built again while a list was open.
        else if (saved().typing) findMentions();
      }
    })();
  </script>
</body>
</html>`;
}
