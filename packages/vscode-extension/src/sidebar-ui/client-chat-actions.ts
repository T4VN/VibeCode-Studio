import { tr } from "@vibecode/studio-ui";
import { listCommands } from "../command-list.ts";
import { svgIcon } from "../webview-ui-kit.ts";
import { noFileLabel, scriptJson } from "./parts.ts";
import type { SidebarWebviewState } from "./types.ts";

/** Last part: clicks, messages from the app, and the message box. */
export function chatActionsScript(state: SidebarWebviewState, en: boolean): string {
  return `      const choices = [...document.querySelectorAll(".vb-clarify input")];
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
      document.getElementById("start-in")?.addEventListener("change", (e) => post({ type: "setStartIn", value: e.target.value }));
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
  `;
}
