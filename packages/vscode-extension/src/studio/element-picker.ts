import { tr } from "@vibecode/studio-ui";
import { randomUUID } from "node:crypto";
import type { Attachment } from "../attachments.ts";
import { hideNamedSecrets } from "../terminal-failure.ts";
import type { StudioView } from "./ui/view.ts";

/** Pointing at a place on the page: the script in the page, and what the AI gets to know about the place. */

const MAX_TEXT = 200;
const MAX_HTML = 2_048;
/** The page sends more, so that a key is not cut in two before it can be found. */
const MAX_SENT = 8_192;
const MAX_NAME = 60;

/**
 * Runs in the page of the user before its own scripts. It does nothing until Studio asks.
 * `parent` is how the address of Studio starts. Another site that shows this page in a frame gets no answer.
 */
export const pickerScript = (parent = "vscode-webview://"): string => `(() => {
  document.currentScript?.remove();
  if (window === window.parent) return;
  let code = "", studio = "", on = false, chosen = null, box = null, pressed = null;
  const tell = (type, more) => window.parent.postMessage({ vb: 1, code, type, ...more }, studio);

  const BLOCKS = "h1,h2,h3,h4,h5,h6,p,a,button,li,td,th,label,input,textarea,select,img,svg,video,section,article,header,footer,nav,aside,form,figure,ul,ol,table,[role=button]";
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
  const hasText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
  const stops = () => [...document.body.querySelectorAll("*")].filter((el) => !el.closest("svg")?.contains(el.parentElement) && (el.matches(BLOCKS) || hasText(el)) && !el.matches("script,style,noscript,template,option") && seen(el));
  const placeOf = (el) => (el instanceof Element && (el.closest("button,[role=button],select") || el.closest("svg"))) || (el instanceof Element && el !== document.documentElement ? el : document.body);

  function mark(el) {
    chosen = el;
    if (!el?.isConnected) { box?.remove(); box = null; chosen = null; return; }
    if (!box) {
      box = document.createElement("div");
      box.popover = "manual";
      box.setAttribute("aria-hidden", "true");
      document.documentElement.append(box);
      box.style.cssText = "all:initial;position:fixed;inset:auto;box-sizing:border-box;pointer-events:none;z-index:2147483647;border-radius:4px;outline:3px solid #23955f;box-shadow:0 0 0 5px #fff;background:rgba(35,149,95,.12)";
      box.showPopover?.();
    }
    const r = el.getBoundingClientRect();
    for (const side of ["left", "top", "width", "height"]) box.style[side] = r[side] + "px";
  }

  function pathOf(el) {
    const parts = [];
    for (; el && el !== document.documentElement && parts.length < 8; el = el.parentElement) {
      if (el.id) { parts.unshift("#" + CSS.escape(el.id)); break; }
      const same = [...(el.parentElement?.children ?? [])].filter((other) => other.localName === el.localName);
      parts.unshift(CSS.escape(el.localName) + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(el) + 1) + ")" : ""));
    }
    return parts.join(" > ");
  }

  /** A copy without anything that somebody has typed. */
  function cleanCopy(el) {
    const copy = el.cloneNode(true);
    for (const one of [copy, ...copy.querySelectorAll("*")]) {
      if (one.matches("script,style,noscript,template")) { if (one !== copy) one.remove(); else one.textContent = ""; continue; }
      if (one.matches("textarea,[contenteditable]:not([contenteditable=false])")) one.textContent = "";
      if (one.localName === "input" && !/^(?:button|submit|reset)$/i.test(one.type)) one.removeAttribute("value");
      for (const { name, value } of [...one.attributes]) if (value.length > 300) one.setAttribute(name, value.slice(0, 40) + "...");
    }
    return copy;
  }

  function choose(el) {
    on = false;
    mark(el);
    const copy = cleanCopy(el);
    const typed = el.matches("input,textarea,select,[contenteditable]:not([contenteditable=false])") || el.querySelector("textarea,[contenteditable]:not([contenteditable=false])");
    const words = typed ? (/^(?:button|submit|reset)$/i.test(el.type) && el.value) || copy.textContent : el.innerText ?? el.textContent;
    tell("picked", { element: {
      tag: el.localName, role: el.getAttribute("role") ?? "", kind: el.localName === "input" ? el.type : "",
      name: el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("placeholder") || "",
      text: (words ?? "").replace(/\\s+/g, " ").trim().slice(0, ${MAX_SENT}), plain: !el.querySelector(${JSON.stringify("h1,h2,h3,h4,h5,h6,p,div,section,article,ul,ol,img,svg,button,input,table,form")}),
      html: copy.outerHTML.slice(0, ${MAX_SENT}), path: pathOf(el), page: location.pathname,
    } });
  }

  addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.origin.startsWith(${JSON.stringify(parent)}) || e.data?.vb !== 1) return;
    e.stopImmediatePropagation();
    ({ code } = e.data);
    studio = e.origin;
    on = e.data.type === "pick";
    mark(null);
    if (on) tell("ready");
  }, true);

  // The page must not notice what happens while the user chooses.
  const quiet = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const mouse = (e) => {
    // The click that ends the choice belongs to it, too.
    if (!on && !(pressed && e.type !== "pointerdown")) return;
    quiet(e);
    if (e.type === "pointerdown") pressed = placeOf(e.target);
    // A button that is switched off gets no click.
    else if (on && pressed && (e.type === "click" || (e.type === "pointerup" && pressed.matches(":disabled")))) choose(pressed);
    if (e.type === "click") pressed = null;
    else if (e.type === "pointerup") setTimeout(() => (pressed = null), 50);
  };
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "dragstart"]) addEventListener(type, mouse, { capture: true, passive: false });
  addEventListener("pointermove", (e) => on && mark(placeOf(e.target)), true);
  for (const type of ["keydown", "keypress", "keyup"]) addEventListener(type, (e) => {
    if (!on) return;
    if (!["Tab", "Enter", " ", "Escape"].includes(e.key)) return;
    quiet(e);
    if (type !== "keydown") return;
    if (e.key === "Escape") { on = false; mark(null); return tell("cancel"); }
    if (e.key !== "Tab") return chosen && choose(chosen);
    const all = stops(), at = all.indexOf(chosen);
    if (!all.length) return;
    const next = all[at < 0 ? (e.shiftKey ? all.length - 1 : 0) : (at + (e.shiftKey ? all.length - 1 : 1)) % all.length];
    next.scrollIntoView({ block: "nearest" });
    mark(next);
  }, true);
  for (const type of ["scroll", "resize"]) addEventListener(type, () => chosen && mark(chosen), true);
})();`;

type ElementKind = "text" | "button" | "block" | "page";

const TEXT_TAGS = /^(?:h[1-6]|p|a|li|label|td|th|strong|em|b|i|small|figcaption|blockquote|dt|dd|legend|summary)$/;

function wordFor(tag: string, kind: ElementKind, isField: boolean): string {
  if (kind === "page") return tr("cả trang");
  if (kind === "button") return tr("nút");
  if (isField) return tr("ô");
  if (tag === "a") return tr("liên kết");
  if (/^h[1-6]$/.test(tag)) return tr("tiêu đề");
  if (/^(?:img|svg|picture|video|canvas)$/.test(tag)) return tr("hình");
  return kind === "text" ? tr("đoạn chữ") : tr("khối");
}

/**
 * What the page says about the place, as something to send along. Null when it says nothing usable.
 * All of it is from the page, so nothing of it is trusted: it is hidden, cut and only ever shown or sent as text.
 */
export function readPicked(raw: unknown): Attachment | null {
  if (typeof raw !== "object" || raw === null) return null;
  const from = raw as Record<string, unknown>;
  const field = (name: string, max: number): string => {
    const value = typeof from[name] === "string" ? from[name].slice(0, MAX_SENT) : "";
    return hideNamedSecrets(value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")).slice(0, max).trim();
  };
  const tag = field("tag", 40).toLowerCase();
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null;
  const line = (name: string, max: number): string => field(name, MAX_SENT).replace(/\s+/g, " ").slice(0, max).trim();
  const [role, kindOfInput, label, text] = [line("role", 40), line("kind", 20), line("name", MAX_TEXT), line("text", MAX_TEXT)];
  const isButton = tag === "button" || role === "button" || (tag === "input" && /^(?:button|submit|reset)$/.test(kindOfInput));
  const isField = !isButton && /^(?:input|textarea|select)$/.test(tag);
  const look: ElementKind = tag === "body" ? "page" : isButton ? "button" : !isField && text && (from.plain === true || (TEXT_TAGS.test(tag) && tag !== "li")) ? "text" : "block";
  const shown = text || label;
  const word = wordFor(tag, look, isField);
  const name = look === "page" ? word : shown ? `${word} "${shown.length > MAX_NAME ? `${shown.slice(0, MAX_NAME).trimEnd()}...` : shown}"` : `${word} <${tag}>`;
  const content = [
    `Page: ${line("page", 300)}`,
    `Element: <${tag}>${role ? ` role=${JSON.stringify(role)}` : ""}${label ? ` name=${JSON.stringify(label)}` : ""}`,
    `CSS path: ${line("path", 500)}`,
    text ? `Text: ${text}` : "",
    `HTML:\n${field("html", MAX_HTML)}`,
  ].filter(Boolean).join("\n");
  return { id: randomUUID(), kind: "element", name, look, content };
}

/** What people often want there. A click only writes it into the message: the user sends it. */
export function suggestionsFor(look: ElementKind): NonNullable<StudioView["target"]>["suggestions"] {
  const bigger = { label: tr("To hơn"), text: tr("Làm to hơn") };
  return look === "text"
    ? [bigger, { label: tr("Viết câu khác"), text: tr("Đổi câu này thành: ") }]
    : look === "button"
      ? [bigger, { label: tr("Đổi màu"), text: tr("Đổi màu thành ") }]
      : look === "block"
        ? [{ label: tr("Bỏ phần này"), text: tr("Bỏ phần này") }]
        : [];
}
