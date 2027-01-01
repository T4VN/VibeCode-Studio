import { DEFAULT_AI_MODELS } from "@vibecode/studio-ui";
import { API_AGENT_IDS } from "../agents/types.ts";
import { apiProviderOf, scriptJson } from "./parts.ts";
import type { SidebarWebviewState } from "./types.ts";

/** Second part: unsaved settings, drafts of cards, and the menus. */
export function formsAndMenusScript(state: SidebarWebviewState, en: boolean): string {
  return `      // The models of the API key belong to the provider that is chosen above them.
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

`;
}
