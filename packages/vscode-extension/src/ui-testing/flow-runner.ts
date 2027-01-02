import type { FlowStep, UiFlow } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import { Browser, type Tab, findBrowser } from "../agents/browser.ts";
import { VIEWPORTS, hostOf, isLocal } from "../agents/ui-check.ts";
import { describeRole, upperFirst } from "./flow-file.ts";

/**
 * Does the steps of a test in the hidden browser, the way a person would: find the element by what it is and
 * what it is called, wait until it can be used, and click with the mouse. No AI takes part in it.
 */

export type FlowState = "passed" | "failed" | "not-run";

export interface FlowResult {
  /** "not-run": the page or the browser did not work, so nothing is known about the site. */
  readonly state: FlowState;
  /** Why it did not pass, in one line. */
  readonly reason: string;
  /** The step in `stepsOf()` that did not pass, or -1. */
  readonly failedStep: number;
  readonly expected: string;
  readonly seen: string;
  /** Errors of the page itself. Only kept when the test did not pass. */
  readonly errors: readonly string[];
  /** What was different from a real visit, such as blocked addresses. */
  readonly notes: readonly string[];
  /** The file with the picture of the last step, or "". */
  readonly picture: string;
  readonly ms: number;
}

export interface FlowLimits {
  readonly stepMs: number;
  readonly flowMs: number;
}
export const FLOW_LIMITS: FlowLimits = { stepMs: 10_000, flowMs: 60_000 };

export interface FlowRunRequest {
  readonly origin: string;
  readonly flows: readonly { readonly slug: string; readonly flow: UiFlow }[];
  readonly browserPath?: string;
  /** A folder outside the project. Null keeps no pictures. */
  readonly pictures: string | null;
  readonly signal: AbortSignal;
  /** Called with null when a test starts. */
  readonly onResult: (slug: string, result: FlowResult | null) => void;
  readonly limits?: Partial<FlowLimits>;
}

/** Every test starts with opening its page, and that can go wrong like any other step. */
export const stepsOf = (flow: UiFlow): readonly FlowStep[] => [{ action: "goto", path: flow.startPath }, ...flow.steps];

const KEPT_RUNS = 3;
const MAX_SEEN_CHARS = 120;
/** Text that must not be there has to stay away this long. It may only come a moment later. */
const GONE_MS = 500;
const QUIET_MS = 200;
const POLL_MS = 80;

/** The step did not do what it should. This is about the site. */
class StepFailed extends Error {
  readonly expected: string;
  readonly seen: string;
  constructor(reason: string, expected: string, seen = "") {
    super(reason);
    this.expected = expected;
    this.seen = seen;
  }
}
/** Nothing can be said about the site. */
class NotRun extends Error {}

/** Text of a page can be anything. Only a short piece of it goes on. */
export const pageText = (raw: unknown, max = MAX_SEEN_CHARS): string => {
  const text = String(raw ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
};
const sameName = (raw: unknown): string => String(raw ?? "").replace(/\u200b/g, "").replace(/\s+/g, " ").trim().normalize("NFC");

/** What the browser calls fields of these kinds. For a person they are text boxes too. */
const ROLES: Readonly<Record<string, readonly string[]>> = { textbox: ["textbox", "Date", "DateTime", "InputTime", "ColorWell"] };
const KEYS: Readonly<Record<string, { readonly key: string; readonly code: number; readonly text?: string }>> = {
  Enter: { key: "Enter", code: 13, text: "\r" }, Tab: { key: "Tab", code: 9 }, Escape: { key: "Escape", code: 27 }, Space: { key: " ", code: 32, text: " " },
  Backspace: { key: "Backspace", code: 8 }, Delete: { key: "Delete", code: 46 }, ArrowUp: { key: "ArrowUp", code: 38 }, ArrowDown: { key: "ArrowDown", code: 40 },
  ArrowLeft: { key: "ArrowLeft", code: 37 }, ArrowRight: { key: "ArrowRight", code: 39 }, Home: { key: "Home", code: 36 }, End: { key: "End", code: 35 },
  PageUp: { key: "PageUp", code: 33 }, PageDown: { key: "PageDown", code: 34 },
};

/** Runs in the page with the element as `this`: where to click, or why that is not possible yet. */
const PLACE = `async function () {
  const box = () => { const r = [...this.getClientRects()].find((b) => b.width > 0 && b.height > 0); return r && [r.left, r.top, r.width, r.height].map(Math.round); };
  if (!this.isConnected) return { why: "gone" };
  if (this.matches(":disabled") || this.closest('[aria-disabled="true"]')) return { why: "disabled" };
  const labels = [...(this.labels ?? [])];
  const from = box() ? this : labels.find((l) => l.getClientRects().length);
  if (!from) return { why: "hidden" };
  from.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const at = () => { const r = [...from.getClientRects()].find((b) => b.width > 0 && b.height > 0); return r ? [r.left, r.top, r.width, r.height].map(Math.round) : []; };
  const before = at();
  await new Promise((done) => setTimeout(done, 50));
  const now = at();
  if (!now.length || now.join() !== before.join()) return { why: "moving" };
  const x = now[0] + now[2] / 2, y = now[1] + now[3] / 2;
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
  const mine = (el) => { for (let e = el; e; e = e.parentNode ?? e.host) if (e === this || labels.includes(e)) return true; return false; };
  if (!mine(hit)) return { why: "covered", by: hit ? (hit.getAttribute("aria-label") || hit.textContent || hit.tagName).slice(0, 200) : "" };
  return { x, y };
}`;

/** Puts the cursor into a field and selects what is in it. Dates and the like are set at once: typing depends on the language. */
const INTO_FIELD = `function (value) {
  if (!this.isConnected) return { why: "gone" };
  if (this.matches(":disabled") || this.closest('[aria-disabled="true"]')) return { why: "disabled" };
  const field = this.tagName === "INPUT" || this.tagName === "TEXTAREA";
  if (!field && !this.isContentEditable) return { why: "no-field" };
  if (field && this.readOnly) return { why: "read-only" };
  this.scrollIntoView({ block: "center", behavior: "instant" });
  this.focus();
  if (field && /^(date|time|datetime-local|month|week|color|range)$/.test(this.type)) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(this, value);
    if (this.value !== value) return { why: "bad-value" };
    this.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    this.dispatchEvent(new Event("change", { bubbles: true }));
    return { done: true };
  }
  if (field) this.select();
  else getSelection().selectAllChildren(this);
  if (!value) document.execCommand("delete");
  return { done: !value };
}`;

const PICK_OPTION = `function (label) {
  if (!this.isConnected) return { why: "gone" };
  if (this.tagName !== "SELECT") return { why: "no-select" };
  if (this.disabled) return { why: "disabled" };
  const tidy = (t) => t.replace(/\\s+/g, " ").trim().normalize("NFC");
  const found = [...this.options].filter((o) => tidy(o.label) === label && !o.disabled);
  if (found.length !== 1) return { why: "options", count: found.length, seen: [...this.options].slice(0, 8).map((o) => tidy(o.label).slice(0, 60)) };
  this.focus();
  if (!found[0].selected) {
    found[0].selected = true;
    this.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return { done: true };
}`;

const IS_CHECKED = `function () { return "checked" in this && this.tagName === "INPUT" ? this.checked : this.getAttribute("aria-checked") === "true"; }`;
const VALUE_OF = `function () {
  if (this.tagName === "INPUT" && /^(checkbox|radio)$/.test(this.type)) return String(this.checked);
  if (this.hasAttribute("aria-checked") && !("value" in this && this.tagName === "INPUT")) return String(this.getAttribute("aria-checked") === "true");
  if (this.tagName === "SELECT") return this.selectedOptions[0]?.label ?? "";
  return "value" in this ? String(this.value) : this.textContent;
}`;

/** Whether a text can be seen: the smallest element that holds all of it, also when it is made of several parts. */
const SEES_TEXT = `(wanted) => {
  if (document.readyState !== "complete" || !document.body) return null;
  const tidy = (t) => t.replace(/\\u200b/g, "").replace(/\\s+/g, " ").trim().normalize("NFC").toLowerCase();
  const want = tidy(wanted);
  const skip = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/;
  const textOf = (el) => el.tagName === "INPUT"
    ? (/^(button|submit|reset)$/.test(el.type) ? el.value : "")
    : [...el.childNodes].map((n) => n.nodeType === 3 ? n.data : n.nodeType === 1 && !skip.test(n.tagName) ? textOf(n) : "").join("");
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible"; };
  const look = (el) => {
    if (skip.test(el.tagName)) return false;
    const inside = [...el.children, ...(el.shadowRoot?.children ?? [])];
    let below = false;
    for (const child of inside) { const found = look(child); if (found === true) return true; below ||= found !== false; }
    if (below) return null;
    return tidy(textOf(el)).includes(want) ? (shown(el) ? true : null) : false;
  };
  return look(document.body) === true;
}`;

/** What the page says right now, for someone who looked for another text. */
const WHAT_IT_SAYS = `() => [...document.querySelectorAll('[role="alert"],[role="status"],h1,h2')].filter((e) => e.getClientRects().length).map((e) => e.textContent.replace(/\\s+/g, " ").trim()).filter(Boolean).slice(0, 5)`;

interface RemoteValue { readonly value?: unknown; readonly description?: string; readonly objectId?: string }
type Params = Record<string, unknown>;
type Answer = { readonly done?: boolean; readonly why?: string; readonly x?: number; readonly y?: number; readonly by?: string; readonly count?: number; readonly seen?: readonly string[] };

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const end = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end, { once: true });
    if (signal.aborted) end();
  });

/** One clean tab and what happens in it. */
class Visit {
  readonly #origin: string;
  readonly #signal: AbortSignal;
  readonly #stepMs: number;
  readonly errors = new Set<string>();
  readonly notes = new Set<string>();
  readonly #open = new Map<unknown, string>();
  #tab!: Tab;
  #loading = false;
  #status: number | null = null;
  #quietSince = Date.now();

  constructor(origin: string, signal: AbortSignal, stepMs: number) {
    this.#origin = origin;
    this.#signal = signal;
    this.#stepMs = stepMs;
  }

  async start(browser: Browser, viewport: UiFlow["viewport"]): Promise<void> {
    this.#tab = await browser.openTab((method, params, tab) => this.#heard(method, params, tab), true);
    const { width, height } = VIEWPORTS[viewport];
    await Promise.all([
      this.#tab.send("Page.enable"),
      this.#tab.send("Runtime.enable"),
      this.#tab.send("Network.enable"),
      this.#tab.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }),
      this.#tab.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
      // Movement only costs time and can hide what is under it.
      this.#tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }),
    ]);
  }

  async close(): Promise<void> {
    await this.#tab?.close();
  }

  #tidy(text: string): string {
    return pageText(text.replaceAll(`${this.#origin}/`, "/"), 300);
  }

  #heard(method: string, params: Params, tab: Tab): void {
    const main = params.frameId === tab.frameId;
    if (method === "Page.javascriptDialogOpening") {
      const leaving = params.type === "beforeunload";
      if (!leaving) this.notes.add(tr`Trang hiện hộp thoại: "${pageText(params.message)}". App đã đóng nó.`);
      void tab.send("Page.handleJavaScriptDialog", { accept: leaving }).catch(() => {});
    } else if (method === "Fetch.requestPaused") {
      const { url } = params.request as { url: string };
      const { requestId, resourceType } = params;
      if (isLocal(url)) return void tab.send("Fetch.continueRequest", { requestId }).catch(() => {});
      this.notes.add(tr`App đã chặn địa chỉ ngoài máy: ${pageText(hostOf(url))}`);
      // An empty answer to a link leaves the page as it is, where an error would take it away.
      const stay = resourceType === "Document" && main;
      void tab.send(stay ? "Fetch.fulfillRequest" : "Fetch.failRequest", { requestId, ...(stay ? { responseCode: 204 } : { errorReason: "BlockedByClient" }) }).catch(() => {});
    } else if (main && (method === "Page.frameStartedLoading" || (method === "Page.frameRequestedNavigation" && params.disposition === "currentTab"))) {
      this.#loading = true;
    } else if (main && method === "Page.frameStoppedLoading") {
      this.#loading = false;
      this.#quietSince = Date.now();
    } else if (method === "Network.requestWillBeSent") {
      // These stay open for as long as the page does.
      if (params.type !== "EventSource" && params.type !== "WebSocket") this.#open.set(params.requestId, (params.request as { url: string }).url);
    } else if (method === "Network.responseReceived") {
      const { url, status, mimeType } = params.response as { url: string; status: number; mimeType?: string };
      if (params.type === "Document" && main) this.#status = status;
      else if (status >= 400 && !/\/favicon\.ico(\?|$)/.test(url)) this.errors.add(tr`Không tải được ${this.#tidy(url)} (mã ${status})`);
      if (mimeType === "text/event-stream") this.#ended(params.requestId);
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") this.#ended(params.requestId);
    else if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails as { text: string; exception?: RemoteValue };
      this.errors.add(this.#tidy((details.exception?.description ?? String(details.exception?.value ?? details.text)).split("\n").slice(0, 2).join(" ")));
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      this.errors.add(this.#tidy((params.args as RemoteValue[]).map((a) => String(a.value ?? a.description ?? "")).join(" ").split("\n")[0]));
    }
  }

  #ended(requestId: unknown): void {
    if (this.#open.delete(requestId)) this.#quietSince = Date.now();
  }

  /** After a step: a new page has to be there first, or the next step would look at the old one. */
  async #settle(until: number): Promise<void> {
    await sleep(50, this.#signal);
    let moved = false;
    while (!this.#signal.aborted && Date.now() < until) {
      if (this.#loading) moved = true;
      // A page is often drawn before its script listens to clicks.
      else if (!moved || (this.#open.size === 0 && Date.now() - this.#quietSince >= QUIET_MS) || Date.now() - this.#quietSince > 3_000) return;
      await sleep(25, this.#signal);
    }
  }

  async #call(objectId: string, code: string, ...args: unknown[]): Promise<unknown> {
    const { result, exceptionDetails } = await this.#tab.send("Runtime.callFunctionOn", {
      objectId, functionDeclaration: code, arguments: args.map((value) => ({ value })), returnByValue: true, awaitPromise: true,
    }, this.#stepMs);
    if (exceptionDetails) throw new Error("page");
    return (result as RemoteValue).value;
  }

  async #ask(code: string, ...args: unknown[]): Promise<unknown> {
    const { result, exceptionDetails } = await this.#tab.send("Runtime.evaluate", { expression: `(${code})(${args.map((a) => JSON.stringify(a)).join(",")})`, returnByValue: true }, this.#stepMs);
    if (exceptionDetails) throw new Error("page");
    return (result as RemoteValue).value;
  }

  /** Everything of this kind that a person can find. */
  async #all(role: string): Promise<{ readonly name: string; readonly id: unknown }[]> {
    const { result } = await this.#tab.send("Runtime.evaluate", { expression: "document" }, this.#stepMs);
    const { objectId } = result as RemoteValue;
    const lists = await Promise.all((ROLES[role] ?? [role]).map((r) => this.#tab.send("Accessibility.queryAXTree", { objectId, role: r }, this.#stepMs)));
    return lists
      .flatMap(({ nodes }) => nodes as { ignored?: boolean; name?: { value?: string }; backendDOMNodeId?: number }[])
      .filter((node) => !node.ignored && node.backendDOMNodeId)
      .map((node) => ({ name: sameName(node.name?.value), id: node.backendDOMNodeId }));
  }

  /** Tries until it works or the time of this step is over. The last reason is the one that counts. */
  async #until<T>(attempt: () => Promise<T | StepFailed>): Promise<T> {
    const end = Date.now() + this.#stepMs;
    let why: StepFailed | null = null;
    for (;;) {
      if (this.#signal.aborted) throw new NotRun("");
      try {
        const got = await attempt();
        if (!(got instanceof StepFailed)) return got;
        why = got;
      } catch (err) {
        if (err instanceof StepFailed || err instanceof NotRun) throw err;
        // A page that is just changing cannot answer. A browser that is gone never will.
        if (!this.#tab.alive()) throw new NotRun(tr("Trình duyệt ẩn đã dừng giữa chừng."));
      }
      if (Date.now() >= end) throw why ?? new NotRun(tr("Trang không trả lời."));
      await sleep(POLL_MS, this.#signal);
    }
  }

  /** The one element with this name. None or several is an answer too, but never a guess. */
  async #find({ role = "", name = "" }: FlowStep): Promise<string | StepFailed> {
    const all = await this.#all(role);
    const exact = all.filter((el) => el.name === sameName(name));
    // The browser names a button as it looks, so `text-transform: uppercase` changes the letters.
    const found = exact.length > 0 ? exact : all.filter((el) => el.name.toLowerCase() === sameName(name).toLowerCase());
    const thing = describeRole(role);
    const expected = tr`Có đúng một ${thing} tên "${name}"`;
    if (found.length > 1) return new StepFailed(tr`Có ${found.length} ${thing} cùng tên "${name}" nên app không biết chọn cái nào. Hãy đặt tên riêng cho từng cái.`, expected, tr`${found.length} ${thing} cùng tên`);
    if (found.length === 0) {
      const names = [...new Set(all.map((el) => pageText(el.name, 60)).filter(Boolean))].slice(0, 8);
      return new StepFailed(tr`Không thấy ${thing} tên "${name}".`, expected, names.length ? tr`Trang đang có: ${names.map((n) => `"${n}"`).join(", ")}` : tr`Trang không có ${thing} nào có tên`);
    }
    const { object } = await this.#tab.send("DOM.resolveNode", { backendNodeId: found[0].id }, this.#stepMs);
    return (object as RemoteValue).objectId!;
  }

  #blockedBy(step: FlowStep, { why, by }: Answer): StepFailed {
    const thing = `${describeRole(step.role ?? "")} "${step.name ?? ""}"`;
    const reasons: Readonly<Record<string, string>> = {
      disabled: tr`${thing} đang bị khóa nên không dùng được.`,
      hidden: tr`${thing} không hiện trên trang.`,
      moving: tr`${thing} không đứng yên.`,
      covered: tr`${thing} bị phần khác che mất.`,
      "no-field": tr`${thing} không phải ô để điền.`,
      "read-only": tr`${thing} chỉ cho đọc.`,
      "bad-value": tr`${thing} không nhận giá trị này.`,
      "no-select": tr`${thing} không phải danh sách chọn có sẵn của trình duyệt.`,
    };
    return new StepFailed(reasons[why ?? ""] ?? tr`${thing} vừa biến mất.`, tr`Dùng được ${thing}`, why === "covered" && by ? tr`Phần che: "${pageText(by, 60)}"` : "");
  }

  async #click(step: FlowStep): Promise<void> {
    const { x, y } = await this.#until(async () => {
      const element = await this.#find(step);
      if (element instanceof StepFailed) return element;
      const place = (await this.#call(element, PLACE)) as Answer;
      return place.why ? this.#blockedBy(step, place) : place;
    });
    const mouse = (type: string, more: Params = {}): Promise<Params> => this.#tab.send("Input.dispatchMouseEvent", { type, x, y, ...more }, this.#stepMs);
    await mouse("mouseMoved");
    await mouse("mousePressed", { button: "left", buttons: 1, clickCount: 1 });
    await mouse("mouseReleased", { button: "left", clickCount: 1 });
  }

  async #checked(step: FlowStep): Promise<boolean | StepFailed> {
    const element = await this.#find(step);
    return element instanceof StepFailed ? element : Boolean(await this.#call(element, IS_CHECKED));
  }

  async #openPage(target: string): Promise<void> {
    const expected = tr`Trang ${target} mở được`;
    this.#status = null;
    this.#loading = true;
    const { errorText } = await this.#tab.send("Page.navigate", { url: `${this.#origin}${target}` }, this.#stepMs).catch((): Params => ({ errorText: "timeout" }));
    const end = Date.now() + this.#stepMs;
    while (!errorText && this.#loading && Date.now() < end) {
      if (this.#signal.aborted) throw new NotRun("");
      await sleep(25, this.#signal);
    }
    if (this.#status !== null && this.#status >= 400) throw new StepFailed(tr`Trang ${target} trả về mã ${this.#status}.`, expected, tr`Mã ${this.#status}`);
    // The server is down or too slow. That says nothing about what the page does.
    if (errorText || this.#loading) throw new NotRun(tr`Trang ${target} không mở được. Máy chủ của dự án có thể đã dừng hoặc quá chậm.`);
  }

  async do(step: FlowStep): Promise<void> {
    const { text = "", value = "" } = step;
    switch (step.action) {
      case "goto":
        await this.#openPage(step.path ?? "/");
        break;
      case "click":
        await this.#click(step);
        break;
      case "check": {
        if ((await this.#until(() => this.#checked(step))) === true) break;
        await this.#click(step);
        await this.#until(async () => {
          const now = await this.#checked(step);
          return now === false ? new StepFailed(tr`Đã bấm nhưng ${describeRole(step.role ?? "")} "${step.name ?? ""}" vẫn chưa được đánh dấu.`, tr("Được đánh dấu"), tr("Chưa được đánh dấu")) : now;
        });
        break;
      }
      case "fill":
      case "select": {
        const code = step.action === "fill" ? INTO_FIELD : PICK_OPTION;
        const { done } = await this.#until(async () => {
          const element = await this.#find(step);
          if (element instanceof StepFailed) return element;
          const answer = (await this.#call(element, code, value)) as Answer;
          if (answer.why === "options") return new StepFailed(answer.count ? tr`Danh sách có ${answer.count} lựa chọn "${value}".` : tr`Danh sách không có lựa chọn "${value}".`, tr`Có đúng một lựa chọn "${value}"`, (answer.seen ?? []).map((s) => `"${pageText(s, 60)}"`).join(", "));
          return answer.why ? this.#blockedBy(step, answer) : answer;
        });
        if (!done) await this.#tab.send("Input.insertText", { text: value }, this.#stepMs);
        break;
      }
      case "press": {
        const { key, code, text: typed } = KEYS[step.key ?? ""];
        const event = { key, code: step.key, windowsVirtualKeyCode: code };
        await this.#tab.send("Input.dispatchKeyEvent", { type: typed ? "keyDown" : "rawKeyDown", ...event, ...(typed ? { text: typed } : {}) }, this.#stepMs);
        await this.#tab.send("Input.dispatchKeyEvent", { type: "keyUp", ...event }, this.#stepMs);
        break;
      }
      case "expectText":
        await this.#until(async () => {
          if (await this.#ask(SEES_TEXT, text)) return true;
          const says = ((await this.#ask(WHAT_IT_SAYS)) as string[]).map((t) => `"${pageText(t, 60)}"`);
          return new StepFailed(tr`Không thấy chữ "${text}" trên trang.`, tr`Thấy chữ "${text}"`, says.length ? tr`Trang đang ghi: ${says.join(", ")}` : "");
        });
        return;
      case "expectNoText": {
        let goneAt = 0;
        await this.#until(async () => {
          const sees = await this.#ask(SEES_TEXT, text);
          if (sees === false) {
            goneAt ||= Date.now();
            if (Date.now() - goneAt >= GONE_MS) return true;
          } else goneAt = 0;
          return new StepFailed(tr`Vẫn thấy chữ "${text}" trên trang.`, tr`Không thấy chữ "${text}"`, tr`Chữ này vẫn hiện`);
        });
        return;
      }
      case "expectValue":
        await this.#until(async () => {
          const element = await this.#find(step);
          if (element instanceof StepFailed) return element;
          const now = String(await this.#call(element, VALUE_OF));
          return sameName(now) === sameName(value) ? true : new StepFailed(tr`${describeRole(step.role ?? "")} "${step.name ?? ""}" có giá trị khác.`, `"${value}"`, `"${pageText(now)}"`);
        });
        return;
    }
    await this.#settle(Date.now() + this.#stepMs);
  }

  async picture(file: string): Promise<boolean> {
    try {
      const { data } = await this.#tab.send("Page.captureScreenshot", { format: "jpeg", quality: 70 }, 5_000);
      await fs.promises.writeFile(file, Buffer.from(String(data), "base64"));
      return true;
    } catch {
      return false; // A test without a picture is still a test.
    }
  }
}

const notRun = (reason: string, notes: readonly string[] = [], ms = 0): FlowResult => ({ state: "not-run", reason, failedStep: -1, expected: "", seen: "", errors: [], notes, picture: "", ms });

/** A new folder for the pictures of this run. Those of older runs go away. */
async function pictureFolder(home: string | null): Promise<string | null> {
  if (!home) return null;
  try {
    await fs.promises.mkdir(home, { recursive: true });
    const old = (await fs.promises.readdir(home)).filter((name) => /^\d{13}$/.test(name)).sort();
    for (const name of old.slice(0, Math.max(0, old.length - KEPT_RUNS + 1))) await fs.promises.rm(path.join(home, name), { recursive: true, force: true });
    const folder = path.join(home, String(Date.now()));
    await fs.promises.mkdir(folder);
    return folder;
  } catch {
    return null;
  }
}

/** One test after the other. Never throws: what stands in the way ends up in the results. */
export async function runFlows(req: FlowRunRequest): Promise<void> {
  const limits = { ...FLOW_LIMITS, ...req.limits };
  const left = [...req.flows];
  const noneLeft = (reason: string): void => left.splice(0).forEach(({ slug }) => req.onResult(slug, notRun(reason)));
  const origin = req.origin.replace(/\/+$/, "");
  if (!/^https?:/.test(origin) || !isLocal(origin)) return noneLeft(tr("Kiểm thử chỉ mở trang chạy ngay trên máy này."));
  const found = findBrowser(req.browserPath);
  if (!found) return noneLeft(tr("Không thấy Edge, Chrome hoặc Chromium trên máy."));
  let browser: Browser | null = null;
  try {
    browser = await Browser.launch(found, req.signal);
    const folder = await pictureFolder(req.pictures);
    while (left.length > 0) {
      if (req.signal.aborted) return noneLeft(tr("Bạn đã dừng."));
      const { slug, flow } = left[0];
      req.onResult(slug, null);
      const result = await runOne(browser, origin, flow, folder && path.join(folder, `${slug}.jpg`), req.signal, limits);
      left.shift();
      req.onResult(slug, result);
    }
  } catch (err) {
    noneLeft(req.signal.aborted ? tr("Bạn đã dừng.") : err instanceof Error ? err.message : String(err));
  } finally {
    await browser?.close();
  }
}

async function runOne(browser: Browser, origin: string, flow: UiFlow, picture: string | null, stop: AbortSignal, limits: FlowLimits): Promise<FlowResult> {
  const began = Date.now();
  const overall = AbortSignal.timeout(limits.flowMs);
  const signal = AbortSignal.any([stop, overall]);
  const visit = new Visit(origin, signal, limits.stepMs);
  const steps = stepsOf(flow);
  let at = 0;
  try {
    await visit.start(browser, flow.viewport);
    for (; at < steps.length; at++) {
      if (signal.aborted) throw new NotRun("");
      await visit.do(steps[at]);
    }
    const shot = picture && (await visit.picture(picture)) ? picture : "";
    return { state: "passed", reason: "", failedStep: -1, expected: "", seen: "", errors: [], notes: [...visit.notes].slice(0, 5), picture: shot, ms: Date.now() - began };
  } catch (err) {
    const notes = [...visit.notes].slice(0, 5);
    if (stop.aborted) return notRun(tr("Bạn đã dừng."), notes, Date.now() - began);
    if (signal.aborted) return notRun(tr`Đã hết ${Math.round(limits.flowMs / 1_000)} giây dành cho kịch bản này.`, notes, Date.now() - began);
    if (!(err instanceof StepFailed)) return notRun(err instanceof Error ? err.message : String(err), notes, Date.now() - began);
    const shot = picture && (await visit.picture(picture)) ? picture : "";
    return { state: "failed", reason: upperFirst(err.message), failedStep: at, expected: err.expected, seen: err.seen, errors: [...visit.errors].slice(0, 5), notes, picture: shot, ms: Date.now() - began };
  } finally {
    await visit.close().catch(() => {});
  }
}
