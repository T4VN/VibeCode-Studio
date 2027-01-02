/** The script of the page. It draws nothing by itself: it puts parts on screen and sends what the user does. */
export const studioClientScript = (facts: object): string => `(() => {
  "use strict";
  const host = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  const post = (type, more) => host.postMessage({ ...more, type });
  const shown = new Map();
  const site = byId("site"), box = byId("frame-box"), message = byId("msg"), tools = byId("p-tools");
  let size = "desk", src = "", follow = false;
  let picking = false, loaded = false, code = "", noAnswer, target = "", suggested = "";

  function put(id, html) {
    if (shown.get(id) === html) return;
    shown.set(id, html);
    const place = byId(id);
    // What the user has typed and where they are stays.
    const typed = new Map([...place.querySelectorAll("input,textarea")].filter((el) => el.id && el.value !== el.defaultValue).map((el) => [el.id, el.value]));
    const active = place.contains(document.activeElement) ? document.activeElement : null;
    const back = active && { id: active.id, action: active.dataset.a, from: active.selectionStart, to: active.selectionEnd };
    const atEnd = place.scrollHeight - place.scrollTop - place.clientHeight < 60;
    place.innerHTML = html;
    for (const [name, value] of typed) { const el = byId(name); if (el) el.value = value; }
    if (id === "p-chat" && (atEnd || follow)) { place.scrollTop = place.scrollHeight; follow = false; }
    const again = back && ((back.id && byId(back.id)) || (back.action && place.querySelector('[data-a="' + back.action + '"]')));
    if (again) {
      again.focus();
      if (again.setSelectionRange && back.from != null && again.tagName !== "SELECT") again.setSelectionRange(back.from, back.to);
    } else place.querySelector("[autofocus]")?.focus();
  }

  function showSize() {
    box.classList.toggle("phone", size === "phone");
    for (const b of document.querySelectorAll("[data-size]")) b.setAttribute("aria-pressed", String(b.dataset.size === size));
  }

  // The page in the frame has a script of ours that waits for this. Only that page gets it.
  const toSite = (type) => { if (src) site.contentWindow?.postMessage({ vb: 1, code, type }, new URL(src).origin); };
  function ask() {
    clearTimeout(noAnswer);
    code = [...crypto.getRandomValues(new Uint32Array(4))].join("-");
    toSite("pick");
    site.focus();
    // A page can forbid scripts that are not its own. That stays as it is.
    noAnswer = setTimeout(() => { pick(false); post("cannotPick"); }, 2000);
  }
  function showPick() {
    byId("pick")?.setAttribute("aria-pressed", String(picking));
    byId("pick-hint").hidden = !picking;
  }
  function pick(on, done) {
    clearTimeout(noAnswer);
    picking = on;
    showPick();
    if (!on && !done) return toSite("stop");
    // While it loads there is nobody to answer. Then the end of that asks.
    if (on && loaded) ask();
  }
  site.addEventListener("load", () => { loaded = Boolean(src); if (picking && loaded) ask(); });

  function apply(facts) {
    const back = facts.screen === "build" && document.body.dataset.screen !== "build";
    document.body.dataset.screen = facts.screen;
    // A hidden chat forgets where it was.
    if (back) byId("p-chat").scrollTop = byId("p-chat").scrollHeight;
    byId("stop").hidden = !facts.busy;
    box.hidden = !facts.showFrame;
    if (picking && !facts.showFrame) pick(false);
    if (facts.src !== src) { loaded = false; site.src = (src = facts.src) || "about:blank"; }
    if (target && !facts.target && !picking) toSite("stop");
    target = facts.target;
    showSize();
    showPick();
  }

  function openTools(open) {
    tools.hidden = !open;
    byId("tools-open")?.setAttribute("aria-expanded", String(open));
    (open ? byId("tools-close") : byId("tools-open"))?.focus();
  }

  const grow = () => { message.style.height = "auto"; message.style.height = Math.min(message.scrollHeight, 180) + "px"; };

  // Steps are added and moved by the extension, so it gets everything that is typed in the form each time.
  const fields = (el) => {
    const form = el.closest("#flow-form");
    return form ? { fields: Object.fromEntries([...form.querySelectorAll("[name]")].map((f) => [f.name, f.value])) } : {};
  };

  // What is typed goes out a moment later, but always before the button that needs it.
  let wait, typed = null;
  function sendTyped() {
    clearTimeout(wait);
    if (typed) post("typed", typed);
    typed = null;
  }

  function act(el) {
    sendTyped();
    const { a, from, ...data } = el.dataset;
    const value = from ? byId(from)?.value ?? "" : undefined;
    if (a === "start" && !value.trim()) { byId("need-idea").hidden = false; byId("idea").focus(); return; }
    if (a === "reload") { loaded = false; site.src = src; return; }
    if (tools.contains(el)) openTools(false);
    post(a, { ...data, ...(value === undefined ? {} : { value }), ...fields(el) });
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("button");
    if (!el) return;
    if (el.id === "tools-open") openTools(tools.hidden);
    else if (el.id === "tools-close") openTools(false);
    else if (el.id === "stop") post("stop");
    else if (el.id === "pick") pick(!picking);
    else if (el.dataset.suggest !== undefined) {
      // What the user wrote stays. Only another suggestion takes the place of one.
      const old = message.value === suggested ? "" : message.value.trimEnd();
      suggested = (old && old + " ") + el.dataset.suggest;
      message.value = suggested;
      grow(); message.focus(); message.setSelectionRange(message.value.length, message.value.length);
    }
    else if (el.dataset.size) { size = el.dataset.size; showSize(); }
    else if (el.dataset.fill !== undefined) { const idea = byId("idea"); idea.value = el.dataset.fill; byId("need-idea").hidden = true; idea.focus(); }
    else if (el.dataset.a) act(el);
  });
  document.addEventListener("input", (e) => {
    if (e.target === message) return grow();
    if (e.target.id === "idea") byId("need-idea").hidden = true;
    const what = e.target.dataset.typed;
    if (!what) return;
    clearTimeout(wait);
    typed = { what, value: e.target.value };
    wait = setTimeout(sendTyped, 200);
  });
  document.addEventListener("change", (e) => {
    if (e.target.dataset.change) post("change", { what: e.target.dataset.change, value: e.target.type === "checkbox" ? String(e.target.checked) : e.target.value, ...fields(e.target) });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picking) { e.stopPropagation(); return pick(false); }
    if (e.key === "Escape" && !tools.hidden) { e.stopPropagation(); return openTools(false); }
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    if (e.target === message) { e.preventDefault(); byId("composer").requestSubmit(); return; }
    const action = e.target.dataset?.enter;
    if (action) { e.preventDefault(); document.querySelector('#p-page [data-a="' + action + '"]')?.click(); }
  });
  byId("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!message.value.trim()) return;
    // Wherever the user was reading, their own message is what they want to see now.
    follow = true;
    post("send", { value: message.value });
  });

  addEventListener("message", (e) => {
    if (e.source === site.contentWindow && src && e.origin === new URL(src).origin) {
      const m = e.data;
      if (!picking || m?.vb !== 1 || m.code !== code) return;
      if (m.type === "ready") clearTimeout(noAnswer);
      else if (m.type === "cancel") { pick(false); byId("pick")?.focus(); }
      else if (m.type === "picked") { pick(false, true); post("picked", { element: m.element }); message.focus(); }
      return;
    }
    // The site in the frame, and anything in it, can send messages here too.
    if (e.origin !== window.origin) return;
    const m = e.data;
    if (m?.type === "parts") { for (const [id, html] of Object.entries(m.parts)) put(id, html); apply(m.facts); }
    else if (m?.type === "message") { message.value = m.text; grow(); if (m.text) message.focus(); }
  });
  apply(${JSON.stringify(facts).replaceAll("<", "\\u003c")});
  byId("p-chat").scrollTop = byId("p-chat").scrollHeight;
  document.querySelector("#p-page [autofocus]")?.focus();
  post("ready");
})();`;
