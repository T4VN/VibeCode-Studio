import { svgIcon } from "../webview-ui-kit.ts";
import { scriptJson } from "./parts.ts";
import type { SidebarWebviewState } from "./types.ts";

/** First part of the page's one script: it opens the function that the last part closes. */
export function comboPopoverScript(state: SidebarWebviewState, en: boolean): string {
  return `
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

`;
}
