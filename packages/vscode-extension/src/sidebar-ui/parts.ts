/** Small pieces that several parts of the page share. */
import type { AiProviderId } from "@vibecode/studio-ui";
import type { ApiAgentId } from "../agents/types.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";

export interface MenuChoice {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
  /** On the button, where there is little room. */
  readonly short?: string;
}

export const noFileLabel = (en: boolean): string => (en ? "no file open" : "chưa mở tệp");

/** The name first: files of one long folder must not look the same when the row is narrow. */
export function renderFilePath(path: string): string {
  const cut = path.lastIndexOf("/") + 1;
  const folder = cut > 0 ? `<span class="vb-file-dir">${escapeHtml(path.slice(0, cut - 1))}</span>` : "";
  return `<span class="vb-file-path" title="${escapeHtml(path)}"><span class="vb-file-name">${escapeHtml(path.slice(cut))}</span>${folder}</span>`;
}

/** A button that opens its choices above it. Choosing one posts `action` with the value. */
export function renderMenu(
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

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(Math.trunc(tokens));
}

/** JSON that cannot end the script it is written into. */
export const scriptJson = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

export type Choice = readonly [value: string, label: string];

export const apiProviderOf = (id: ApiAgentId): AiProviderId => id.slice("api-".length) as AiProviderId;

/** A folded part of the settings page. The note says how it is set, so it need not be opened to know. */
export const settingsGroup = (key: string, title: string, note: string, body: string, open = false): string =>
  `<details class="vb-card vb-group" data-keep="${key}" ${open ? "open" : ""}>
      <summary><span class="vb-group-title">${title}</span><small>${escapeHtml(note)}</small></summary>
      <div class="vb-group-body">${body}</div>
    </details>`;
