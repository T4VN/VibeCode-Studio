import { tr } from "@vibecode/studio-ui";
import { type UiIconName, escapeHtml, svgIcon } from "../../webview-ui-kit.ts";
import type { Growth } from "../studio-state.ts";

export type ButtonKind = "main" | "line" | "quiet" | "quiet link";

/** A button that sends `action` to the extension. `data` goes along with it. */
export function button(action: string, label: string, kind: ButtonKind = "line", data: Readonly<Record<string, string | number>> = {}, icon?: UiIconName): string {
  const extra = Object.entries(data)
    .map(([key, value]) => ` data-${key}="${escapeHtml(String(value))}"`)
    .join("");
  return `<button type="button" class="b ${kind}" data-a="${action}"${extra}>${icon ? svgIcon(icon, 18) : ""}<span>${escapeHtml(label)}</span></button>`;
}

/** The same with only a picture. Its name is for screen readers and the tooltip. */
export function iconButton(action: string, label: string, icon: UiIconName, attrs = ""): string {
  const name = escapeHtml(label);
  return `<button type="button" class="b quiet icon" data-a="${action}" aria-label="${name}" title="${name}"${attrs}>${svgIcon(icon, 18)}</button>`;
}

export const notice = (text: string, kind: "warn" | "bad" | "info" = "info"): string => `<p class="note ${kind}" role="status">${escapeHtml(text)}</p>`;

/** The cactus: one stem while the page is being made, more arms when it runs and when it was checked, a flower online. */
export function cactus(size: number, growth: Growth, blooms = false): string {
  const arm = (from: Growth): string => (growth >= from ? "on" : "off");
  const flower = blooms ? '<g class="flower"><circle cx="32" cy="9.5" r="3.4"/><circle cx="14" cy="24" r="2.6"/><circle cx="50.5" cy="19" r="2.6"/></g>' : "";
  return `<svg class="cactus" width="${size}" height="${size}" viewBox="8 6 48 50" fill="none" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<path class="on" d="M31 53C31 45 33 40 33 33C33 26 30 21 32 12"/><path class="${arm(2)}" d="M31 46.5C29 39 16 40 14 27"/><path class="${arm(2)}" d="M20.5 37C23 32 22 27 21 21"/><path class="${arm(3)}" d="M33.4 37C36.5 32 49 34 50.5 22"/><path class="${arm(3)}" d="M42.5 32C41 27 42.5 22 41.5 16"/>${flower}</svg>`;
}

/** One line of a list with a mark in front. The mark also has a word, for those who do not see it. */
export function markLine(mark: "ok" | "warn" | "bad" | "wait", text: string): string {
  const icon = mark === "ok" ? svgIcon("check", 18) : mark === "wait" ? '<span class="dot"></span>' : svgIcon("alert", 18);
  const word = mark === "ok" ? tr("Đạt") : mark === "wait" ? tr("Đang xem") : tr("Cần xem");
  return `<li class="mark ${mark}"><span class="sign">${icon}<span class="sr">${word}: </span></span><span>${escapeHtml(text)}</span></li>`;
}
