import { svgIcon } from "../webview-ui-kit.ts";
import type { TeamBoardViewState } from "./board-state.ts";

function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function boardClientScript(state: TeamBoardViewState, en: boolean): string {
  const { fallback, customRoles } = state.agentSettings;
  return `
    (() => {
      const vscode = window.__vbVscodeApi || (window.__vbVscodeApi = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null);
      const post = (patch) => vscode && vscode.postMessage(patch);
      const CHECK_SVG = ${scriptJson(svgIcon("check", 12))};
      let rolesById = new Map(${scriptJson(customRoles.map((r) => [r.id, r]))});
      const stages = ["before-plan", "after-code", "review"];
      let currentFallback = ${scriptJson([...fallback])};
      let pendingFallback = null;
      let dragging = null;
      let pendingUpdate = null;
      let activeComboPop = null;
      let statusTimer = 0;
      let activeInspectorStage = null;
      let lastInspectorTriggerKey = null;
      let flowZoomMode = "1";
      const INSPECTOR_TITLES = ${scriptJson(
        en
          ? {
              meeting: "Spec Meeting",
              "decision-gate": "Decision Gate & Before Plan",
              planner: "Planner Seat",
              coder: "Coder 1 (Primary)",
              secondaryCoder: "Coder 2 (Parallel)",
              "after-code": "3-Way Merge & After-Code",
              checks: "Automated Checks",
              reviewer: "Cross-Audit & Reviewer",
              done: "Review Diff & Apply",
            }
          : {
              meeting: "Họp đặc tả",
              "decision-gate": "Cổng quyết định & Trước kế hoạch",
              planner: "Ghế Lập kế hoạch",
              coder: "Viết code 1 (Chính)",
              secondaryCoder: "Viết code 2 (Song song)",
              "after-code": "Gộp 3 chiều & Sau viết code",
              checks: "Chạy kiểm tra",
              reviewer: "Kiểm tra chéo & Rà soát",
              done: "Xem Diff & Áp dụng",
            },
      )};
      const scrollComboOptIntoView = (listEl, optEl) => {
        if (!listEl || !optEl || optEl.hidden) return;
        const top = optEl.offsetParent === listEl ? optEl.offsetTop : optEl.offsetTop - listEl.offsetTop;
        const bottom = top + optEl.offsetHeight;
        if (top < listEl.scrollTop) listEl.scrollTop = top;
        else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
      };
      const isInsideOpenPopover = (t) =>
        t instanceof Element && Boolean(t.closest(":popover-open, [popover][open]"));
      const closeOpenPopovers = () => {
        const openList = [
          ...document.querySelectorAll(":popover-open"),
          ...document.querySelectorAll("[popover][open]"),
        ];
        if (!openList.length && !activeComboPop) return;
        openList.forEach((p) => {
          try {
            p.hidePopover();
          } catch {
            p.removeAttribute("open");
          }
        });
        if (activeComboPop) {
          const prev = activeComboPop;
          activeComboPop = null;
          try {
            prev.hidePopover();
          } catch {
            prev.removeAttribute("open");
          }
          applyPendingUpdate();
        }
      };
      const sendFallback = (nextList) => {
        currentFallback = [...nextList];
        pendingFallback = [...nextList];
        post({ type: "setFallback", fallback: currentFallback });
      };

      const rootEl = document.getElementById("vb-board-root");
      let dialog = null;
      let stageSelect = null;
      let accessSelect = null;

      const syncAccessLock = () => {
        if (!stageSelect || !accessSelect) return;
        const allowEdit = stageSelect.value === "after-code";
        const editOpt = accessSelect.querySelector('option[value="edit"]');
        if (editOpt) editOpt.disabled = !allowEdit;
        if (!allowEdit) accessSelect.value = "read";
      };

      const showSavedStatus = () => {
        const statusEl = document.getElementById("vb-board-status");
        const errorEl = document.getElementById("vb-board-error");
        if (errorEl) errorEl.hidden = true;
        if (statusEl) {
          statusEl.hidden = false;
          clearTimeout(statusTimer);
          statusTimer = setTimeout(() => (statusEl.hidden = true), 2000);
        }
      };

      const applyPendingUpdate = () => {
        if (!pendingUpdate || dragging || dialog?.open || activeComboPop) return;
        const next = pendingUpdate;
        pendingUpdate = null;
        if (rootEl && typeof next.bodyHtml === "string") {
          rootEl.innerHTML = next.bodyHtml;
          if (Array.isArray(next.customRoles)) {
            rolesById = new Map(next.customRoles.map((r) => [r.id, r]));
          }
          if (Array.isArray(next.fallback)) {
            if (pendingFallback === null) {
              currentFallback = [...next.fallback];
            } else if (JSON.stringify(next.fallback) === JSON.stringify(pendingFallback)) {
              currentFallback = [...next.fallback];
              pendingFallback = null;
            }
          }
          bindBoardDom();
          if (next.saved) showSavedStatus();
        }
      };

      const syncComboFromSelect = (sel) => {
        if (!sel || typeof sel._syncCombo !== "function") return;
        sel._syncCombo();
      };

      const openRoleDialog = (role) => {
        if (!dialog || !stageSelect || !accessSelect) return;
        document.getElementById("vb-cr-id").value = role?.id || "";
        document.getElementById("vb-cr-name").value = role?.name || "";
        const crAgentEl = document.getElementById("vb-cr-agent");
        if (crAgentEl) {
          crAgentEl.value = role?.agent || "";
          syncComboFromSelect(crAgentEl);
        }
        stageSelect.value = role?.stage || "review";
        syncAccessLock();
        accessSelect.value = role?.stage === "after-code" && role?.access === "edit" ? "edit" : "read";
        document.getElementById("vb-cr-instructions").value = role?.instructions || "";
        dialog.showModal();
      };

      const moveRoleByKeyOrBtn = (roleId, dir) => {
        const card = document.querySelector('[data-role-card="' + roleId + '"]');
        if (!card) return;
        const stage = card.dataset.roleStage;
        const idx = Number(card.dataset.roleIndex || "0");
        const stageIdx = stages.indexOf(stage);
        if (dir === "prev-stage" && stageIdx > 0) {
          post({ type: "moveCustomRole", roleId, stage: stages[stageIdx - 1], index: 999 });
        } else if (dir === "next-stage" && stageIdx < stages.length - 1) {
          post({ type: "moveCustomRole", roleId, stage: stages[stageIdx + 1], index: 999 });
        } else if (dir === "up" && idx > 0) {
          post({ type: "moveCustomRole", roleId, stage, index: idx - 1 });
        } else if (dir === "down") {
          post({ type: "moveCustomRole", roleId, stage, index: idx + 1 });
        }
      };

      const clearHighlights = () =>
        document.querySelectorAll(".is-drop-target").forEach((el) => el.classList.remove("is-drop-target"));

      const findDropTarget = (kind, x, y) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return null;
        if (kind === "agent") return el.closest("[data-slot-drop], [data-fallback-drop]");
        if (kind === "role" || kind === "preset") return el.closest("[data-stage-drop]");
        if (kind === "fallback") return el.closest("[data-fallback-item], [data-fallback-drop]");
        return null;
      };

      const startPointerDrag = (sourceEl, payload, label) => {
        sourceEl.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          const startX = e.clientX;
          const startY = e.clientY;
          let moved = false;
          let ghost = null;
          sourceEl.setPointerCapture(e.pointerId);

          const onMove = (ev) => {
            if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
            if (!moved) {
              moved = true;
              dragging = payload;
              ghost = document.createElement("div");
              ghost.className = "tb-ghost";
              ghost.textContent = label;
              document.body.appendChild(ghost);
            }
            ghost.style.transform = "translate3d(" + (ev.clientX + 10) + "px, " + (ev.clientY + 10) + "px, 0)";
            clearHighlights();
            const target = findDropTarget(payload.kind, ev.clientX, ev.clientY);
            if (target) target.classList.add("is-drop-target");
          };

          const finish = (ev, cancelled) => {
            sourceEl.removeEventListener("pointermove", onMove);
            sourceEl.removeEventListener("pointerup", onUp);
            sourceEl.removeEventListener("pointercancel", onCancel);
            if (ghost) ghost.remove();
            clearHighlights();
            const active = dragging;
            dragging = null;
            if (moved && sourceEl.dataset.preset) sourceEl.dataset.justDragged = "1";
            if (!cancelled && active) {
              const target = findDropTarget(active.kind, ev.clientX, ev.clientY);
              if (target) {
                if (active.kind === "agent" && target.dataset.slotDrop) {
                  post({ type: "assignSlot", slot: target.dataset.slotDrop, agent: active.agent, model: active.model });
                } else if (active.kind === "agent" && target.dataset.fallbackDrop) {
                  if (!currentFallback.includes(active.agent)) {
                    currentFallback = [...currentFallback, active.agent];
                    post({ type: "setFallback", fallback: currentFallback });
                  }
                } else if (active.kind === "preset" && target.dataset.stageDrop) {
                  post({ type: "addPresetRole", presetId: active.presetId, stage: target.dataset.stageDrop });
                } else if (active.kind === "role" && target.dataset.stageDrop) {
                  const cards = [...target.querySelectorAll("[data-role-card]")].filter((c) => c.dataset.roleCard !== active.roleId);
                  let index = cards.length;
                  for (let i = 0; i < cards.length; i++) {
                    const box = cards[i].getBoundingClientRect();
                    if (ev.clientY < box.top + box.height / 2) {
                      index = i;
                      break;
                    }
                  }
                  post({ type: "moveCustomRole", roleId: active.roleId, stage: target.dataset.stageDrop, index });
                } else if (active.kind === "fallback") {
                  const item = target.closest("[data-fallback-item]");
                  if (item && item.dataset.fallbackItem !== active.agent) {
                    const without = currentFallback.filter((id) => id !== active.agent);
                    const toIdx = Number(item.dataset.fallbackIndex || "0");
                    without.splice(toIdx, 0, active.agent);
                    sendFallback(without);
                  }
                }
              }
            }
            applyPendingUpdate();
          };

          const onUp = (ev) => finish(ev, false);
          const onCancel = (ev) => finish(ev, true);
          sourceEl.addEventListener("pointermove", onMove);
          sourceEl.addEventListener("pointerup", onUp);
          sourceEl.addEventListener("pointercancel", onCancel);
        });
      };

      const bindBoardDom = () => {
        dialog = document.getElementById("vb-role-dialog");
        stageSelect = document.getElementById("vb-cr-stage");
        accessSelect = document.getElementById("vb-cr-access");
        stageSelect?.addEventListener("change", syncAccessLock);

        document.getElementById("vb-open-custom-role")?.addEventListener("click", () => openRoleDialog(null));
        document.querySelectorAll("[data-edit-role]").forEach((btn) => {
          btn.addEventListener("click", () => openRoleDialog(rolesById.get(btn.dataset.editRole)));
        });
        document.getElementById("vb-cr-cancel")?.addEventListener("click", () => dialog?.close());
        dialog?.addEventListener("close", applyPendingUpdate);
        document.getElementById("vb-role-form")?.addEventListener("submit", (e) => {
          e.preventDefault();
          const name = document.getElementById("vb-cr-name").value.trim();
          if (!name) return;
          syncAccessLock();
          dialog?.close();
          post({
            type: "saveCustomRole",
            role: {
              id: document.getElementById("vb-cr-id").value || undefined,
              name,
              agent: document.getElementById("vb-cr-agent").value,
              stage: stageSelect.value,
              access: stageSelect.value === "after-code" ? accessSelect.value : "read",
              instructions: document.getElementById("vb-cr-instructions").value.trim(),
            },
          });
        });

        document.getElementById("vb-board-done")?.addEventListener("click", () => post({ type: "close" }));
        document.getElementById("vb-board-reset")?.addEventListener("click", () => post({ type: "resetDefaults" }));
        document.querySelectorAll("button[data-view-mode]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const mode = btn.dataset.viewMode;
            if (mode === "board" || mode === "flow") {
              if (mode === "board") activeInspectorStage = null;
              post({ type: "setViewMode", viewMode: mode });
            }
          });
        });
        document.querySelectorAll('[data-action="openLiveFeed"]').forEach((btn) => {
          btn.addEventListener("click", () => post({ type: "openLiveFeed" }));
        });
        document.querySelectorAll("[data-flow-enable-parallel]").forEach((btn) => {
          btn.addEventListener("click", () => post({ type: "setToggle", key: "parallelCoders", value: true }));
        });
        document.querySelectorAll("[data-flow-add-role]").forEach((btn) => {
          btn.addEventListener("click", () => {
            openRoleDialog({ stage: btn.dataset.flowAddRole || "review", access: "read" });
          });
        });

        const inspectorEl = document.getElementById("vb-flow-inspector");
        const inspectorTitleEl = document.getElementById("vb-inspector-title");
        const applyInspectorState = (focusPanel) => {
          if (!inspectorEl) return;
          if (!activeInspectorStage) {
            inspectorEl.hidden = true;
            document.querySelectorAll(".tb-flow-node.is-selected").forEach((n) => n.classList.remove("is-selected"));
            return;
          }
          inspectorEl.hidden = false;
          if (inspectorTitleEl && INSPECTOR_TITLES[activeInspectorStage]) {
            inspectorTitleEl.textContent = INSPECTOR_TITLES[activeInspectorStage];
          }
          inspectorEl.querySelectorAll("[data-inspector-panel]").forEach((sec) => {
            sec.hidden = sec.dataset.inspectorPanel !== activeInspectorStage;
          });
          document.querySelectorAll(".tb-flow-node").forEach((n) => {
            n.classList.toggle("is-selected", n.dataset.flowInspect === activeInspectorStage);
          });
          if (focusPanel) {
            const visibleSec = inspectorEl.querySelector(
              '[data-inspector-panel="' + activeInspectorStage + '"]',
            );
            const focusTarget =
              visibleSec?.querySelector("button, input, select, textarea") ||
              document.getElementById("vb-inspector-close");
            focusTarget?.focus({ preventScroll: true });
          }
        };
        const closeFlowInspector = (restoreFocus) => {
          if (!activeInspectorStage) return false;
          const prevKey = lastInspectorTriggerKey || activeInspectorStage;
          activeInspectorStage = null;
          applyInspectorState(false);
          if (restoreFocus && prevKey) {
            const trigger = document.querySelector('.tb-flow-node[data-flow-inspect="' + prevKey + '"]');
            trigger?.focus({ preventScroll: true });
          }
          return true;
        };
        window.__vbCloseFlowInspector = closeFlowInspector;

        document.querySelectorAll("[data-flow-inspect]").forEach((nodeBtn) => {
          nodeBtn.addEventListener("click", () => {
            const key = nodeBtn.dataset.flowInspect;
            if (!key) return;
            lastInspectorTriggerKey = key;
            activeInspectorStage = key;
            applyInspectorState(true);
          });
        });
        document.querySelectorAll("[data-flow-jump]").forEach((jumpBtn) => {
          jumpBtn.addEventListener("click", () => {
            const key = jumpBtn.dataset.flowJump;
            if (!key) return;
            activeInspectorStage = key;
            applyInspectorState(true);
          });
        });
        document.getElementById("vb-inspector-close")?.addEventListener("click", () => closeFlowInspector(true));
        applyInspectorState(false);

        const flowViewport = document.getElementById("vb-flow-viewport");
        const flowCanvas = document.getElementById("vb-flow-canvas");
        const applyFlowZoom = (mode) => {
          flowZoomMode = mode;
          if (!flowViewport || !flowCanvas) return;
          let scale = 1;
          if (mode === "0.75") scale = 0.75;
          else if (mode === "fit") {
            const avail = Math.max(320, flowViewport.clientWidth - 16);
            scale = Math.max(0.5, Math.min(1, avail / 1580));
          }
          flowCanvas.style.transform = "scale(" + scale.toFixed(3) + ")";
          document.querySelectorAll("[data-flow-zoom]").forEach((b) => {
            b.classList.toggle("is-zoom-on", b.dataset.flowZoom === mode);
          });
        };
        document.querySelectorAll("[data-flow-zoom]").forEach((btn) => {
          btn.addEventListener("click", () => applyFlowZoom(btn.dataset.flowZoom || "1"));
        });
        if (flowViewport && flowCanvas) {
          applyFlowZoom(flowZoomMode);
          const flowNodes = () => [...flowCanvas.querySelectorAll(".tb-flow-node")];
          flowCanvas.addEventListener("keydown", (ev) => {
            if (ev.altKey || (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft")) return;
            const nodes = flowNodes();
            const cur = ev.target instanceof Element ? ev.target.closest(".tb-flow-node") : null;
            const idx = cur ? nodes.indexOf(cur) : -1;
            if (idx < 0) return;
            ev.preventDefault();
            const next = ev.key === "ArrowRight" ? Math.min(nodes.length - 1, idx + 1) : Math.max(0, idx - 1);
            nodes[next]?.focus();
          });
          flowViewport.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0) return;
            if (ev.target instanceof Element && ev.target.closest("button, a, input, select")) return;
            const startX = ev.clientX;
            const startY = ev.clientY;
            const initLeft = flowViewport.scrollLeft;
            const initTop = flowViewport.scrollTop;
            flowViewport.classList.add("is-panning");
            flowViewport.setPointerCapture(ev.pointerId);
            const onPanMove = (mv) => {
              flowViewport.scrollLeft = initLeft - (mv.clientX - startX);
              flowViewport.scrollTop = initTop - (mv.clientY - startY);
            };
            const onPanEnd = () => {
              flowViewport.classList.remove("is-panning");
              flowViewport.removeEventListener("pointermove", onPanMove);
              flowViewport.removeEventListener("pointerup", onPanEnd);
              flowViewport.removeEventListener("pointercancel", onPanEnd);
            };
            flowViewport.addEventListener("pointermove", onPanMove);
            flowViewport.addEventListener("pointerup", onPanEnd);
            flowViewport.addEventListener("pointercancel", onPanEnd);
          });
        }

        const normText = (s) =>
          String(s || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replaceAll("\\u0111", "d");

        const placeComboPop = (btn, pop) => {
          const r = btn.getBoundingClientRect();
          const popW = Math.min(360, window.innerWidth - 24);
          pop.style.width = Math.max(popW, Math.round(r.width)) + "px";
          const left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8));
          const spaceBelow = Math.max(0, window.innerHeight - r.bottom - 12);
          const spaceAbove = Math.max(0, r.top - 12);
          const openBelow = spaceBelow >= 180 || spaceBelow >= spaceAbove;
          const availH = openBelow ? spaceBelow : spaceAbove;
          const maxH = Math.max(96, Math.min(360, Math.floor(availH), Math.max(96, window.innerHeight - 16)));
          pop.style.maxHeight = maxH + "px";
          const actualH = Math.min(maxH, pop.offsetHeight || pop.scrollHeight || maxH);
          const rawTop = openBelow ? r.bottom + 4 : r.top - actualH - 4;
          const top = Math.max(8, Math.min(Math.round(rawTop), Math.max(8, window.innerHeight - actualH - 8)));
          pop.style.left = Math.round(left) + "px";
          pop.style.top = top + "px";
        };

        document.querySelectorAll("[data-combo-for]").forEach((wrap) => {
          const selectId = wrap.dataset.comboFor;
          const slot = wrap.dataset.comboSlot;
          const sel = document.getElementById(selectId);
          const btn = wrap.querySelector("[data-combo-trigger]");
          const pop = document.getElementById(selectId + "-pop");
          const search = pop?.querySelector(".tb-combo-search");
          const list = pop?.querySelector(".tb-combo-list");
          const empty = pop?.querySelector(".tb-combo-empty");
          if (!sel || !btn || !pop || !search || !list) return;

          const visibleOpts = () => [...list.querySelectorAll(".tb-combo-opt")].filter((o) => !o.hidden);
          const setActiveOpt = (opt) => {
            list.querySelectorAll(".tb-combo-opt.is-active").forEach((o) => o.classList.remove("is-active"));
            if (opt) {
              opt.classList.add("is-active");
              scrollComboOptIntoView(list, opt);
            }
          };

          const filterList = (query) => {
            const tokens = normText(query).trim().split(/\\s+/).filter(Boolean);
            const items = [...list.children];
            let matchCount = 0;
            for (const el of items) {
              if (el.classList.contains("tb-combo-opt")) {
                const hay = normText(el.textContent);
                const ok = tokens.every((t) => hay.includes(t));
                el.hidden = !ok;
                if (ok) matchCount++;
              }
            }
            // Show separators only when visible options exist both before and after them.
            let seenOptBefore = false;
            for (let i = 0; i < items.length; i++) {
              const el = items[i];
              if (el.classList.contains("tb-combo-opt") && !el.hidden) {
                seenOptBefore = true;
              } else if (el.classList.contains("tb-combo-sep")) {
                const hasOptAfter = items.slice(i + 1).some((n) => n.classList.contains("tb-combo-opt") && !n.hidden);
                el.hidden = !seenOptBefore || !hasOptAfter;
              }
            }
            if (empty) empty.hidden = matchCount > 0;
            const vis = visibleOpts();
            setActiveOpt(vis.find((o) => o.getAttribute("aria-selected") === "true") || vis[0] || null);
          };

          const syncFromSelect = () => {
            const val = sel.value || "";
            const opt = [...list.querySelectorAll(".tb-combo-opt")].find((o) => (o.dataset.comboValue || "") === val);
            const label =
              opt?.querySelector(".tb-combo-opt-text")?.textContent?.trim() ||
              sel.selectedOptions?.[0]?.textContent?.trim() ||
              "";
            sel.title = label;
            btn.title = label;
            const lbl = btn.querySelector(".tb-combo-label");
            if (lbl) lbl.textContent = label;
            list.querySelectorAll(".tb-combo-opt").forEach((o) => {
              const on = o === opt;
              o.setAttribute("aria-selected", on ? "true" : "false");
              const chk = o.querySelector(".tb-combo-check");
              if (chk) chk.innerHTML = on ? CHECK_SVG : "";
            });
          };
          sel._syncCombo = syncFromSelect;

          const commitOption = (opt) => {
            const value = opt.dataset.comboValue || "";
            const label = opt.querySelector(".tb-combo-opt-text")?.textContent?.trim() || "";
            sel.value = value;
            syncFromSelect();
            try { pop.hidePopover(); } catch {}
            if (slot) {
              const [agent = "", model = ""] = value.split("|");
              post({ type: "assignSlot", slot, agent, model });
            } else {
              sel.dispatchEvent(new Event("change", { bubbles: true }));
            }
          };

          btn.addEventListener("click", () => {
            if (activeComboPop && activeComboPop !== pop) {
              try { activeComboPop.hidePopover(); } catch {}
            }
            if (pop.matches(":popover-open")) {
              try { pop.hidePopover(); } catch {}
              return;
            }
            search.value = "";
            filterList("");
            try {
              pop.showPopover();
            } catch {
              pop.setAttribute("open", "");
            }
            activeComboPop = pop;
            btn.setAttribute("aria-expanded", "true");
            placeComboPop(btn, pop);
            search.focus({ preventScroll: true });
            const current = list.querySelector('.tb-combo-opt[aria-selected="true"]');
            if (current && !current.hidden) scrollComboOptIntoView(list, current);
          });

          const seatLabel = wrap.closest(".tb-seat, div")?.querySelector('label[for="' + selectId + '"]');
          if (seatLabel) seatLabel.addEventListener("click", (e) => { e.preventDefault(); btn.click(); });

          search.addEventListener("input", () => filterList(search.value));
          search.addEventListener("keydown", (e) => {
            const vis = visibleOpts();
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!vis.length) return;
              const cur = list.querySelector(".tb-combo-opt.is-active");
              const idx = Math.max(0, vis.indexOf(cur));
              const nextIdx = e.key === "ArrowDown" ? (idx + 1) % vis.length : (idx - 1 + vis.length) % vis.length;
              setActiveOpt(vis[nextIdx]);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const target = list.querySelector(".tb-combo-opt.is-active:not([hidden])") || vis[0];
              if (target) commitOption(target);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              btn.setAttribute("aria-expanded", "false");
              if (activeComboPop === pop) activeComboPop = null;
              try {
                pop.hidePopover();
              } catch {
                pop.removeAttribute("open");
              }
              btn.focus();
              applyPendingUpdate();
            }
          });

          list.addEventListener("click", (e) => {
            const opt = e.target.closest(".tb-combo-opt");
            if (opt) commitOption(opt);
          });

          pop.addEventListener("toggle", (e) => {
            if (e.newState === "closed") {
              btn.setAttribute("aria-expanded", "false");
              if (activeComboPop === pop) {
                activeComboPop = null;
                applyPendingUpdate();
              }
            }
          });
        });

        document.querySelectorAll("[data-slot-select]").forEach((sel) => {
          sel.addEventListener("change", () => {
            sel.title = sel.selectedOptions?.[0]?.textContent?.trim() || "";
            const [agent = "", model = ""] = (sel.value || "").split("|");
            post({ type: "assignSlot", slot: sel.dataset.slotSelect, agent, model });
          });
        });

        document.querySelectorAll("[data-toggle-key]").forEach((box) => {
          box.addEventListener("change", () => {
            post({ type: "setToggle", key: box.dataset.toggleKey, value: box.checked });
          });
        });

        document.getElementById("vb-template")?.addEventListener("change", (e) => {
          post({ type: "setTemplate", template: e.target.value });
        });

        document.querySelectorAll('[data-action="presetOpusDualAudit"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "applyPreset", preset: "opusDualAudit" })),
        );
        document.querySelectorAll('[data-action="presetClaudeAgyTeam"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "applyPreset", preset: "claudeAgyTeam" })),
        );
        document.querySelectorAll('[data-action="addPresetRole"]').forEach((btn) =>
          btn.addEventListener("click", () => {
            if (btn.dataset.justDragged === "1") {
              btn.dataset.justDragged = "";
              return;
            }
            post({ type: "addPresetRole", presetId: btn.dataset.preset });
          }),
        );
        document.querySelectorAll('[data-action="toggleCustomRole"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "toggleCustomRole", roleId: btn.dataset.roleId })),
        );
        document.querySelectorAll('[data-action="removeCustomRole"]').forEach((btn) =>
          btn.addEventListener("click", () => post({ type: "removeCustomRole", roleId: btn.dataset.roleId })),
        );

        document.querySelectorAll("[data-role-move]").forEach((btn) =>
          btn.addEventListener("click", () => moveRoleByKeyOrBtn(btn.dataset.roleId, btn.dataset.roleMove)),
        );
        document.querySelectorAll("[data-role-card]").forEach((card) => {
          card.addEventListener("keydown", (e) => {
            if (!e.altKey) return;
            const map = { ArrowLeft: "prev-stage", ArrowRight: "next-stage", ArrowUp: "up", ArrowDown: "down" };
            const dir = map[e.key];
            if (!dir) return;
            e.preventDefault();
            moveRoleByKeyOrBtn(card.dataset.roleCard, dir);
          });
        });

        document.getElementById("vb-fallback-add")?.addEventListener("change", (e) => {
          const id = e.target.value;
          if (!id) return;
          e.target.value = "";
          if (!currentFallback.includes(id)) {
            sendFallback([...currentFallback, id]);
          }
        });
        document.querySelectorAll("[data-fallback-remove]").forEach((btn) =>
          btn.addEventListener("click", () => {
            sendFallback(currentFallback.filter((id) => id !== btn.dataset.fallbackRemove));
          }),
        );
        document.querySelectorAll("[data-fallback-move]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const id = btn.dataset.agent;
            const delta = Number(btn.dataset.fallbackMove);
            const idx = currentFallback.indexOf(id);
            const nextIdx = idx + delta;
            if (idx < 0 || nextIdx < 0 || nextIdx >= currentFallback.length) return;
            const copy = [...currentFallback];
            [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
            sendFallback(copy);
          }),
        );

        document.querySelectorAll("[data-drag-agent]").forEach((chip) => {
          startPointerDrag(
            chip,
            { kind: "agent", agent: chip.dataset.dragAgent, model: chip.dataset.dragModel || "" },
            chip.textContent.trim(),
          );
        });
        document.querySelectorAll("[data-drag-preset]").forEach((chip) => {
          startPointerDrag(chip, { kind: "preset", presetId: chip.dataset.dragPreset }, chip.textContent.trim());
        });
        document.querySelectorAll("[data-drag-role]").forEach((grip) => {
          const id = grip.dataset.dragRole;
          const role = rolesById.get(id);
          startPointerDrag(grip, { kind: "role", roleId: id }, role ? role.name : id);
        });
        document.querySelectorAll("[data-drag-fallback]").forEach((grip) => {
          const id = grip.dataset.dragFallback;
          startPointerDrag(grip, { kind: "fallback", agent: id }, id);
        });
      };

      bindBoardDom();

      window.addEventListener(
        "scroll",
        (e) => {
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

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !dialog?.open) {
          if (activeComboPop) {
            e.preventDefault();
            const prevBtn = document.querySelector('[aria-controls="' + activeComboPop.id + '"]');
            closeOpenPopovers();
            prevBtn?.focus();
            return;
          }
          e.preventDefault();
          if (typeof window.__vbCloseFlowInspector === "function" && window.__vbCloseFlowInspector(true)) {
            return;
          }
          post({ type: "close" });
        }
      });

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg) return;
        const errorEl = document.getElementById("vb-board-error");
        if (msg.type === "saved") {
          showSavedStatus();
        } else if (msg.type === "error" && errorEl) {
          errorEl.textContent = msg.message || "";
          errorEl.hidden = !msg.message;
        } else if (msg.type === "updateBoard" && typeof msg.bodyHtml === "string") {
          if (dragging || dialog?.open || activeComboPop) {
            pendingUpdate = msg;
          } else {
            pendingUpdate = msg;
            applyPendingUpdate();
          }
        }
      });
    })();
  `;
}
