import { DEFAULT_AI_MODELS, tr } from "@vibecode/studio-ui";
import { CLI_INFO } from "../agents/cli-locator.ts";
import { type ModelFamily, type ModelLevel, autoModelLabel, groupModels } from "../agents/models.ts";
import {
  API_AGENT_IDS,
  API_AGENT_LABELS,
  type AgentId,
  type ApiAgentId,
  CLI_AGENT_IDS,
  isCliAgentId,
} from "../agents/types.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import { type Choice, type MenuChoice, apiProviderOf } from "./parts.ts";
import type { SidebarWebviewState } from "./types.ts";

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
export function renderModelMenu(state: SidebarWebviewState, en: boolean): string {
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
export const agentName = (id: AgentId): string => (isCliAgentId(id) ? CLI_INFO[id].label : API_AGENT_LABELS[id]);

/** Signed in, or with an API key that is saved. A local server counts once it has answered with its models. */
export function isConnected(id: AgentId, state: SidebarWebviewState): boolean {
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
export function modelChoices(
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
