import { tr } from "@vibecode/studio-ui";
import { type SpecKind, type SpecPart, type SpecTask, taskKey } from "../specs.ts";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import type { SidebarSpecItem, SidebarWebviewState } from "./types.ts";

function specKindLabel(kind: SpecKind): string {
  if (kind === "bugfix") return tr("Sửa lỗi");
  if (kind === "quick") return tr("Nhanh");
  return tr("Tính năng");
}

function specProgressCounts(item: SidebarSpecItem): { readonly done: number; readonly total: number } {
  const done =
    "doneTasks" in item && typeof item.doneTasks === "number"
      ? item.doneTasks
      : "tasksDone" in item && typeof item.tasksDone === "number"
        ? item.tasksDone
        : 0;
  const total =
    "totalTasks" in item && typeof item.totalTasks === "number"
      ? item.totalTasks
      : "tasksTotal" in item && typeof item.tasksTotal === "number"
        ? item.tasksTotal
        : 0;
  return { done, total };
}

/** The task list of the spec, with a button that gives one task to the AI. */
export function renderSpec(state: SidebarWebviewState, en: boolean): string {
  const { spec } = state;
  const row = (task: SpecTask) => {
    const key = escapeHtml(taskKey(task));
    return `<div class="vb-task"${task.done ? " data-done" : ""}>
        <button type="button" class="vb-task-box" role="checkbox" aria-checked="${task.done}" data-action="specToggle" data-value="${key}" aria-label="${escapeHtml(task.text)}" title="${task.done ? (en ? "Mark as not done" : "Đánh dấu chưa xong") : en ? "Mark as done" : "Đánh dấu đã xong"}">${task.done ? svgIcon("check", 11) : ""}</button>
        <span class="vb-task-text"${task.details ? ` title="${escapeHtml(task.details)}"` : ""}>${escapeHtml(task.text).replace(/`([^`]+)`/g, "<code>$1</code>")}</span>
        ${task.done ? "" : `<button type="button" class="vb-btn-sm" data-action="specTask" data-value="${key}" title="${en ? "Give only this task to the AI, with the requirements it must meet" : "Giao riêng việc này cho AI, kèm các yêu cầu cần đạt"}">${svgIcon("play", 11)}<span>${en ? "Do this" : "Làm việc này"}</span></button>`}
      </div>`;
  };
  const open = spec?.tasks.filter((t) => !t.done) ?? [];
  const done = spec?.tasks.filter((t) => t.done) ?? [];
  const rawSpecs = state.specs ?? [];
  const activeSlug = state.activeSpecSlug || rawSpecs[0]?.slug || "default";
  const fallbackSpecs: readonly SidebarSpecItem[] =
    rawSpecs.length > 0
      ? rawSpecs
      : spec
        ? [
            {
              slug: activeSlug,
              title: activeSlug === "default" ? tr("Đặc tả chung") : activeSlug,
              kind: "feature",
              doneTasks: done.length,
              totalTasks: spec.tasks.length,
              updatedAtMs: 0,
            },
          ]
        : [];
  const activeItem =
    fallbackSpecs.find((s) => s.slug === activeSlug) ??
    fallbackSpecs[0] ??
    null;
  const activeTitle = activeItem
    ? activeItem.title || (activeItem.slug === "default" ? tr("Đặc tả chung") : activeItem.slug)
    : tr("Đặc tả chung");
  const activeCounts = activeItem ? specProgressCounts(activeItem) : { done: done.length, total: spec?.tasks.length ?? 0 };
  const switcherHtml =
    fallbackSpecs.length > 0
      ? `<div class="vb-card vb-spec-bar">
          <div class="vb-spec-bar-row">
            <button type="button" class="vb-spec-switch-btn" popovertarget="vb-menu-specs" aria-haspopup="menu" aria-label="${escapeHtml(tr("Chọn bộ đặc tả"))}" title="${escapeHtml(activeTitle)}">
              ${svgIcon("layers", 13)}
              <span class="vb-spec-switch-title">${escapeHtml(activeTitle)}</span>
              ${activeItem ? `<span class="vb-pill">${escapeHtml(specKindLabel(activeItem.kind))}</span>` : ""}
              ${activeCounts.total > 0 ? `<small class="vb-spec-switch-count">${activeCounts.done}/${activeCounts.total}</small>` : ""}
              ${svgIcon("chevronDown", 11)}
            </button>
            <button type="button" class="vb-btn-sm" data-action="createSpec" title="${escapeHtml(tr("Tạo đặc tả mới"))}">${svgIcon("plus", 12)}<span>${tr("Đặc tả mới")}</span></button>
          </div>
          <div id="vb-menu-specs" class="vb-menu" role="menu" aria-label="${escapeHtml(tr("Chọn bộ đặc tả"))}" popover>
            <div class="vb-menu-search-wrap vb-spec-search-wrap">
              <input type="search" id="vb-spec-search" class="vb-spec-search" placeholder="${escapeHtml(tr("Tìm đặc tả…"))}" aria-label="${escapeHtml(tr("Tìm đặc tả"))}" autocomplete="off" />
            </div>
            <div class="vb-spec-menu-list">
              ${fallbackSpecs
                .map((item) => {
                  const isCurrent = item.slug === (activeItem?.slug ?? activeSlug);
                  const title = item.title || (item.slug === "default" ? tr("Đặc tả chung") : item.slug);
                  const counts = specProgressCounts(item);
                  const kindText = specKindLabel(item.kind);
                  const meta = counts.total > 0 ? `${kindText} · ${counts.done}/${counts.total}` : kindText;
                  return `<button type="button" class="vb-menu-item vb-menu-row vb-spec-menu-opt" role="menuitemradio" aria-checked="${isCurrent}" ${isCurrent ? 'aria-current="true"' : ""} data-action="switchSpec" data-slug="${escapeHtml(item.slug)}" data-search="${escapeHtml(`${title} ${item.slug} ${kindText}`)}"><span class="vb-menu-check">${isCurrent ? svgIcon("check", 13) : ""}</span><b>${escapeHtml(title)}</b><small>${escapeHtml(meta)}</small></button>`;
                })
                .join("")}
            </div>
            <div class="vb-menu-empty vb-spec-menu-empty" hidden>${tr("Không tìm thấy đặc tả phù hợp")}</div>
            <hr class="vb-menu-line">
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="feature"><span class="vb-menu-check">${svgIcon("plus", 13)}</span><b>${tr("Đặc tả tính năng mới")}</b><small>${tr("Tính năng")}</small></button>
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="bugfix"><span class="vb-menu-check">${svgIcon("bug", 13)}</span><b>${tr("Đặc tả sửa lỗi")}</b><small>${tr("Sửa lỗi")}</small></button>
            <button type="button" class="vb-menu-item vb-menu-row" role="menuitem" data-action="createSpec" data-kind="quick"><span class="vb-menu-check">${svgIcon("bolt", 13)}</span><b>${tr("Đặc tả nhanh")}</b><small>${tr("Nhanh")}</small></button>
          </div>
        </div>`
      : "";
  const names: Record<SpecPart, string> = en
    ? { requirements: "Requirements", design: "Design", tasks: "Tasks" }
    : { requirements: "Yêu cầu", design: "Thiết kế", tasks: "Việc cần làm" };
  const create = `<button type="button" class="vb-btn" data-action="newSpec">${svgIcon("plus", 14)}<span>${en ? "Create New Spec" : "Tạo đặc tả mới"}</span></button>`;
  const list = spec
    ? `<div class="vb-card">
        <div class="vb-task-head"><span class="vb-group-title">${names.tasks}</span>${spec.tasks.length ? `<small>${en ? `${done.length} of ${spec.tasks.length} done` : `Xong ${done.length}/${spec.tasks.length}`}</small>` : ""}</div>
        ${spec.tasks.length ? `<progress class="vb-task-bar" max="${spec.tasks.length}" value="${done.length}" aria-label="${en ? "Finished tasks" : "Việc đã xong"}"></progress>` : `<div class="vb-hero-sub">${en ? "No tasks yet. Describe the feature in the box below and the AI writes them, or open Tasks and write your own." : "Chưa có việc nào. Mô tả tính năng ở ô bên dưới để AI viết, hoặc mở Việc cần làm để tự viết."}</div>`}
        ${open.map(row).join("")}
        ${done.length ? `<details class="vb-group" data-keep="spec-done"><summary><span class="vb-hero-sub">${en ? "Done" : "Đã xong"} (${done.length})</span></summary><div class="vb-group-body">${done.map(row).join("")}</div></details>` : ""}
        <div class="vb-task-files">${spec.parts.map((part) => `<button type="button" class="vb-btn-sm" data-action="specOpen" data-value="${part}">${svgIcon("code", 11)}<span>${names[part]}</span></button>`).join("")}</div>
      </div>`
    : `<div class="vb-card">
        <div class="vb-group-title">${en ? "Agree on it before the code" : "Thống nhất trước khi viết code"}</div>
        <div class="vb-hero-sub">${en ? "Describe the feature in the box below. The AI writes the requirements with acceptance criteria, the design and the tasks. Then give it one task at a time." : "Mô tả tính năng ở ô bên dưới. AI viết yêu cầu kèm tiêu chí nghiệm thu, thiết kế và danh sách việc. Sau đó bạn giao từng việc một."}</div>
        ${create}
      </div>`;
  const tool = (action: string, icon: string, name: string, hint: string) =>
    `<button type="button" class="vb-quick-card" data-action="${action}">${svgIcon(icon as Parameters<typeof svgIcon>[0], 13)}<span>${name}<small>${hint}</small></span></button>`;
  return `${switcherHtml}${list}
    <details class="vb-group vb-card" data-keep="spec-tools"><summary><span class="vb-group-title">${en ? "More tools" : "Công cụ khác"}</span><small>${en ? "From a Git branch, release notes, templates" : "Từ nhánh Git, ghi chú phát hành, mẫu riêng"}</small></summary>
      <div class="vb-group-body">
        ${tool("specFromBranch", "git", en ? "Write a spec from a branch" : "Viết đặc tả từ nhánh Git", en ? "For code that exists already" : "Cho phần code đã làm rồi")}
        ${tool("releaseNotes", "sparkle", en ? "Write release notes" : "Viết ghi chú phát hành", en ? "What is new for users, from the commits" : "Có gì mới cho người dùng, lấy từ các commit")}
        ${tool("specTemplates", "layers", en ? "Use your own templates" : "Dùng mẫu của riêng bạn", en ? "New specs follow your headings" : "Đặc tả mới viết theo đề mục của bạn")}
        ${spec ? tool("newSpec", "plus", en ? "Create New Spec" : "Tạo đặc tả mới", en ? "Add another feature, bugfix, or quick spec" : "Thêm bộ đặc tả tính năng, sửa lỗi hoặc nhanh") : ""}
      </div>
    </details>`;
}
