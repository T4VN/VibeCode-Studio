import { FLOW_FIELDS, type FlowAction, type FlowField } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { escapeHtml, svgIcon } from "../../webview-ui-kit.ts";
import { FLOW_ACTIONS, FLOW_KEYS, FLOW_ROLES, MAX_FLOW_STEPS, describeRole } from "../../ui-testing/flow-file.ts";
import type { FlowForm, FormStep } from "../studio-flows.ts";
import { button, markLine, notice } from "./parts.ts";
import type { StudioView, TestRow, TestState } from "./view.ts";

/** Trying the page: the check that every page gets, and the tests of this project. */

const stateWord = (state: TestState): string =>
  ({
    untried: tr("Chưa thử"), running: tr("Đang thử"), passed: tr("Đạt"), failed: tr("Chưa đạt"), "not-run": tr("Không thử được"), stale: tr("Cần thử lại"), broken: tr("Tệp bị lỗi"),
  })[state];

const stateSign = (state: TestState): string =>
  state === "passed" ? svgIcon("check", 18) : state === "running" ? '<span class="dot"></span>' : state === "untried" || state === "stale" ? '<span class="dot still"></span>' : svgIcon("alert", 18);

const stateKind: Readonly<Record<TestState, string>> = { passed: "ok", failed: "bad", "not-run": "warn", broken: "warn", running: "wait", untried: "wait", stale: "wait" };

const testRow = ({ slug, title, state }: TestRow, isOpen: boolean): string =>
  `<li><button type="button" class="test mark ${stateKind[state]}" data-a="openTest" data-slug="${escapeHtml(slug)}" aria-expanded="${isOpen}"><span class="sign">${stateSign(state)}</span><span class="grow">${escapeHtml(title)}</span><span class="muted">${stateWord(state)}</span></button></li>`;

const phoneNote = (phone: boolean): string => (phone ? tr("Thử ở cỡ điện thoại") : tr("Thử ở cỡ máy tính"));

function detailPart(view: StudioView): string {
  const test = view.tests.open;
  if (!test) return "";
  const after = test.failedStep >= 0;
  const steps = test.steps
    .map((step, i) => {
      const mark = test.state === "passed" || (after && i < test.failedStep) ? "ok" : after && i === test.failedStep ? "bad" : "none";
      const word = mark === "ok" ? tr("Đạt") : mark === "bad" ? tr("Chưa đạt") : "";
      return `<li class="mark ${mark}"><span class="sign">${mark === "ok" ? svgIcon("check", 16) : mark === "bad" ? svgIcon("alert", 16) : i + 1}${word ? `<span class="sr">${word}: </span>` : ""}</span><span>${escapeHtml(step)}</span></li>`;
    })
    .join("");
  const line = (label: string, text: string): string => (text ? `<p><strong>${label}</strong> ${escapeHtml(text)}</p>` : "");
  const list = (label: string, texts: readonly string[]): string => (texts.length ? `<div><strong>${label}</strong><ul class="plain">${texts.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul></div>` : "");
  const edits = view.check.state === "running" ? "" : `<div class="row">${test.state === "broken" ? "" : button("editTest", tr("Sửa kịch bản"), "line", { slug: test.slug })}${button("testFile", tr("Mở tệp"), "quiet", { slug: test.slug })}${button("deleteTest", tr("Xóa"), "quiet", { slug: test.slug })}</div>`;
  return `<section class="card pad stack" aria-label="${escapeHtml(tr("Chi tiết kịch bản"))}"><div><h2>${escapeHtml(test.title)}</h2><p class="muted">${stateWord(test.state)}${test.state === "broken" ? "" : `. ${phoneNote(test.phone)}`}</p></div>
${test.reason ? notice(test.reason, test.state === "failed" ? "bad" : "warn") : ""}
${steps ? `<ol class="marks">${steps}</ol>` : ""}
${test.state === "failed" ? `<div class="stack small">${line(tr("Mong đợi:"), test.expected)}${line(tr("Thấy được:"), test.seen)}${list(tr("Lỗi của trang:"), test.errors)}</div>` : ""}
${list(tr("Ghi chú:"), test.notes)}
${test.picture ? `<figure><img class="shot" alt="${escapeHtml(tr("Ảnh trang ở bước cuối"))}" src="${escapeHtml(test.picture)}"><figcaption class="muted">${tr("Ảnh trang ở bước cuối. Ảnh chỉ nằm trên máy này.")}</figcaption></figure>` : ""}
${edits}</section>`;
}

function pagePart({ check }: StudioView): string {
  const lines = check.findings.map((f) => markLine(f.mustFix ? "bad" : "warn", `${f.message} (${f.where})`));
  const pages = check.pages.map((page) => markLine("ok", tr`Đã mở trang ${page} ở hai cỡ màn hình`));
  const body =
    lines.length || pages.length
      ? `<ul class="marks">${lines.join("")}${pages.join("")}</ul>`
      : `<p class="muted">${check.state === "running" ? tr("Đang xem") : check.state === "not-run" ? escapeHtml(check.reason) : tr("Kết quả sẽ hiện ở đây sau khi thử.")}</p>`;
  return `<section class="card pad" aria-label="${escapeHtml(tr("Lỗi chung của trang"))}"><h2>${tr("Lỗi chung của trang")}</h2>${body}</section>`;
}

export function verifyScreen(view: StudioView): string {
  const { check, tests, preview } = view;
  if (tests.form) return formScreen(tests.form);
  if (tests.drafts.length) return draftScreen(view);
  const canRun = preview.state === "running" || preview.state === "blocked";
  const running = check.state === "running";
  const failed = tests.items.filter((t) => t.state === "failed").length;
  const bad = check.findings.filter((f) => f.mustFix).length + failed;
  const passed = tests.items.filter((t) => t.state === "passed").length;
  const old = check.stale && !running;
  const title = old ? tr("Cần thử lại") : {
    idle: tr("Trang có chạy đúng không?"),
    running: tr("Đang thử trang của bạn"),
    passed: tests.items.length ? tr("Mọi thứ đều đạt") : tr("Không thấy lỗi nào"),
    problems: tr`Có ${bad} lỗi cần sửa`,
    "not-run": check.state === "not-run" ? tr("Chưa thử được") : tr("Chưa thử được hết"),
  }[tests.overall];
  const sub = old ? tr("Dự án đã đổi sau lần thử này nên kết quả cũ không còn đúng.") : {
    idle: tr("App mở trang bằng trình duyệt ẩn, tìm lỗi chung rồi làm từng kịch bản như một người dùng. Không dùng AI."),
    running: check.progress || tr("Trình duyệt chạy ẩn, chuột của bạn vẫn dùng bình thường."),
    passed: tests.items.length ? tr`Đạt ${passed} kịch bản và không thấy lỗi chung nào.` : tr("App không biết trang có đúng ý bạn không. Hãy thêm kịch bản để thử đúng điều bạn cần."),
    problems: tr("Bấm một kịch bản chưa đạt để xem hỏng ở bước nào."),
    "not-run": check.state === "not-run" ? check.reason : tr("Mục không thử được thì không tính là đạt. Bấm vào để xem lý do."),
  }[tests.overall];
  const fix = failed > 0 && !check.stale && !view.chat.busy ? button("fixTests", tr("Nhờ AI sửa"), "main") : "";
  const buttons = running
    ? button("stopCheck", tr("Dừng"))
    : !canRun
      ? button("goBuild", tr("Chạy thử trang trước"), "main")
      : tests.overall === "passed" && !check.stale
        ? button("goLive", tr("Đưa lên mạng"), "main", {}, "arrowRight") + button("runCheck", tr("Thử lại"))
        : fix + button("runCheck", tests.overall === "idle" ? tr("Bắt đầu thử") : tr("Thử lại"), fix ? "line" : "main");
  const rows = tests.items.length
    ? `<ul class="tests">${tests.items.map((item) => testRow(item, tests.open?.slug === item.slug)).join("")}</ul>`
    : `<p class="muted">${tr("Dự án chưa có kịch bản nào. Mỗi kịch bản là một điều trang phải làm đúng, ví dụ: bấm Đặt hàng thì thấy lời cảm ơn.")}</p>`;
  const more = running
    ? ""
    : tests.suggesting
      ? `<div class="row"><span class="dot"></span><span role="status">${tr("AI đang đọc trang và viết kịch bản")}</span>${button("stopSuggest", tr("Dừng"), "quiet")}</div>`
      : `<div class="row">${button("suggestTests", tr("Đề xuất điều cần kiểm thử"), "line", {}, "sparkle")}${button("newTest", tr("Tự viết"), "quiet", {}, "plus")}</div><p class="muted">${tr("Nút đề xuất gửi code của trang cho AI bạn đang chọn và dùng một lượt AI. Bạn xem lại rồi mới lưu.")}</p>`;
  const extra = tests.items.length && !running
    ? `<div class="row"><button type="button" class="b quiet" data-a="testAgain" aria-pressed="${tests.again}">${svgIcon(tests.again ? "check" : "refresh", 16)}<span>${tests.again ? tr("Tự thử lại sau khi sửa: đang bật") : tr("Tự thử lại sau khi sửa: đang tắt")}</span></button>${button("exportTests", tr("Xuất cho Playwright"), "quiet", {}, "code")}</div>${tests.again ? `<p class="muted">${tr("App thử lại ngay sau khi bạn bấm Áp dụng. Thay đổi tự áp dụng vẫn chờ bạn bấm Thử lại.")}</p>` : ""}`
    : "";
  return `<div class="two">
<div class="stack"><div><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(sub)}</p></div>
<div class="row">${buttons}</div>
<section class="card pad stack" aria-label="${escapeHtml(tr("Điều cần kiểm thử"))}"><h2>${tr("Điều cần kiểm thử")}</h2>${rows}${more}${extra}</section></div>
<div class="stack">${detailPart(view)}${pagePart(view)}</div></div>`;
}

/** What an AI suggested. Nothing of it is in the project yet. */
function draftScreen({ tests }: StudioView): string {
  const cards = tests.drafts.map(
    ({ id, title, phone, steps }) => `<section class="card pad stack"><div><h2>${escapeHtml(title)}</h2><p class="muted">${phoneNote(phone)}</p></div><ol class="numbered">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
<div class="row">${button("editDraft", tr("Sửa"), "line", { id })}${button("dropDraft", tr("Bỏ kịch bản này"), "quiet", { id })}</div></section>`,
  );
  return `<div class="col wide"><div><h1>${tr("AI đề xuất các kịch bản này")}</h1><p class="muted">${tr("Hãy bỏ hoặc sửa điều không đúng ý bạn. Chưa có gì được lưu.")}</p></div>
${cards.join("\n")}
<div class="row">${button("saveDrafts", tr`Lưu ${tests.drafts.length} kịch bản`, "main")}${button("dropDraft", tr("Bỏ tất cả"), "quiet", { id: "" })}</div></div>`;
}

const actionWord = (action: FlowAction): string =>
  ({
    goto: tr("Mở trang"), click: tr("Bấm"), fill: tr("Điền chữ"), select: tr("Chọn trong danh sách"), check: tr("Đánh dấu ô"), press: tr("Nhấn phím"),
    expectText: tr("Phải thấy chữ"), expectNoText: tr("Không được thấy chữ"), expectValue: tr("Ô phải có giá trị"),
  })[action];

const fieldWord = (field: FlowField): string => ({ role: tr("Loại"), name: tr("Tên trên trang"), value: tr("Giá trị"), text: tr("Chữ"), path: tr("Trang"), key: tr("Phím") })[field];

const choice = (value: string, label: string, chosen: string): string => `<option value="${escapeHtml(value)}"${value === chosen ? " selected" : ""}>${escapeHtml(label)}</option>`;

function stepRow(step: FormStep, number: number): string {
  const id = (field: string): string => `s-${step.id}-${field}`;
  const fields = FLOW_FIELDS[step.action].map((field) => {
    const options = field === "role" ? FLOW_ROLES : field === "key" ? FLOW_KEYS : null;
    const input = options
      ? `<select id="${id(field)}" name="${step.id}.${field}">${options.map((o) => choice(o, field === "role" ? `${describeRole(o)} (${o})` : o, step[field])).join("")}</select>`
      : `<input id="${id(field)}" name="${step.id}.${field}" value="${escapeHtml(step[field])}" autocomplete="off" spellcheck="false">`;
    return `<div class="field"><label for="${id(field)}">${fieldWord(field)}</label>${input}</div>`;
  });
  return `<fieldset class="card pad step"><legend>${tr`Bước ${number}`}</legend>
<div class="field"><label for="${id("action")}">${tr("Việc cần làm")}</label><select id="${id("action")}" name="${step.id}.action" data-change="stepAction">${FLOW_ACTIONS.map((a) => choice(a, actionWord(a), step.action)).join("")}</select></div>
${fields.join("\n")}
<div class="row">${number > 1 ? button("stepUp", tr("Đưa lên trên"), "quiet", { id: step.id }) : ""}${button("removeStep", tr("Xóa bước"), "quiet", { id: step.id })}</div></fieldset>`;
}

function formScreen(form: FlowForm): string {
  return `<div class="col wide" id="flow-form"><div><h1>${form.slug || form.draft ? tr("Sửa kịch bản") : tr("Kịch bản mới")}</h1><p class="muted">${tr("App tìm nút và ô theo đúng tên hiện trên trang, và làm các bước từ trên xuống.")}</p></div>
<div class="field"><label for="f-title">${tr("Điều trang phải làm đúng")}</label><input id="f-title" name="title" value="${escapeHtml(form.title)}" maxlength="120" autocomplete="off"></div>
<div class="pair"><div class="field"><label for="f-view">${tr("Cỡ màn hình")}</label><select id="f-view" name="viewport">${choice("desktop", tr("Cỡ máy tính"), form.viewport)}${choice("mobile", tr("Cỡ điện thoại"), form.viewport)}</select></div>
<div class="field"><label for="f-start">${tr("Bắt đầu từ trang")}</label><input id="f-start" name="startPath" value="${escapeHtml(form.startPath)}" autocomplete="off" spellcheck="false"></div></div>
${form.steps.map((step, i) => stepRow(step, i + 1)).join("\n")}
${form.steps.length < MAX_FLOW_STEPS ? `<div>${button("addStep", tr("Thêm bước"), "line", {}, "plus")}</div>` : ""}
${form.error ? notice(form.error, "bad") : ""}
<div class="row">${button("saveTest", form.draft ? tr("Xong") : tr("Lưu kịch bản"), "main")}${button("closeForm", tr("Không lưu"), "quiet")}</div></div>`;
}
