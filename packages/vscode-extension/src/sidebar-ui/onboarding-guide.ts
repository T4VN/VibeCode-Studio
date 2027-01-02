import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import type { SidebarWebviewState } from "./types.ts";

export function renderOnboardingGuide(state: SidebarWebviewState, en: boolean): string {
  const ob = state.onboarding;
  if (!ob?.visible) return "";

  const activeStep = Math.max(0, Math.min(3, Math.trunc(ob.activeStep)));
  const stepItems = en
    ? ([
        { label: "1. Connect AI", done: ob.aiReady },
        { label: "2. Open Folder", done: ob.folderReady },
        { label: "3. Build App", done: ob.promptTried },
        { label: "4. Preview & Deploy", done: false },
      ] as const)
    : ([
        { label: "1. Kết nối AI", done: ob.aiReady },
        { label: "2. Mở thư mục", done: ob.folderReady },
        { label: "3. Tạo web/app", done: ob.promptTried },
        { label: "4. Xem & Đưa lên mạng", done: false },
      ] as const);
  const doneCount = stepItems.filter((s) => s.done).length;
  const progressPct = Math.max(8, Math.round((doneCount / 4) * 100));

  const pillsHtml = stepItems
    .map(
      (item, idx) =>
        `<button type="button" class="vb-onboard-pill ${activeStep === idx ? "active" : ""} ${item.done ? "done" : ""}" data-action="setOnboardingStep" data-step="${idx}">
          <span>${escapeHtml(item.label)}</span>
          ${item.done ? `<span class="vb-onboard-check">${svgIcon("check", 11)}</span>` : ""}
        </button>`,
    )
    .join("");

  let bodyHtml = "";
  if (activeStep === 0) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 1: Connect your AI assistant</span>
        ${
          ob.aiReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>AI ready!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Not connected</span>'
        }
      </div>
      <div class="vb-hero-sub">Sign in with your existing Claude, ChatGPT, or Google CLI subscription, or enter your own API key.</div>
      <div class="vb-onboard-actions">
        ${
          state.activeTab !== "settings"
            ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="onboardingGoSettings"><span>Open AI Settings</span>${svgIcon("arrowRight", 11)}</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Next: Step 2</span>${svgIcon("arrowRight", 11)}</button>`
            : `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="configureKey">Enter API Key</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Next: Step 2</span>${svgIcon("arrowRight", 11)}</button>`
        }
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 1: Kết nối trợ lý AI</span>
        ${
          ob.aiReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã kết nối AI sẵn sàng!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Chưa kết nối AI</span>'
        }
      </div>
      <div class="vb-hero-sub">Bạn có thể đăng nhập tài khoản Claude / ChatGPT / Google có sẵn (bấm Cài rồi Đăng nhập bên dưới), hoặc dùng API Key miễn phí.</div>
      <div class="vb-onboard-actions">
        ${
          state.activeTab !== "settings"
            ? `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="onboardingGoSettings"><span>Mở phần Kết nối AI</span>${svgIcon("arrowRight", 11)}</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Sang Bước 2</span>${svgIcon("arrowRight", 11)}</button>`
            : `<button type="button" class="vb-btn-sm vb-btn-primary" data-action="configureKey">Nhập API Key nhanh</button><button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="1"><span>Sang Bước 2</span>${svgIcon("arrowRight", 11)}</button>`
        }
      </div>`;
  } else if (activeStep === 1) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 2: Choose a project folder</span>
        ${
          ob.folderReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Folder open!</span></span>`
            : '<span class="vb-pill vb-pill-warn">No folder selected</span>'
        }
      </div>
      <div class="vb-hero-sub">Each website or app lives in a folder on your computer. Create a new empty folder and open it.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">Open / Create Folder</button>
        <button type="button" class="vb-btn-sm" data-action="createFromTemplate">Start from a template</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="2"><span>Next: Step 3</span>${svgIcon("arrowRight", 11)}</button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 2: Chọn thư mục lưu dự án</span>
        ${
          ob.folderReady
            ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã mở thư mục dự án!</span></span>`
            : '<span class="vb-pill vb-pill-warn">Chưa chọn thư mục</span>'
        }
      </div>
      <div class="vb-hero-sub">Mỗi trang web hoặc công cụ sẽ nằm trong 1 thư mục trên máy tính của bạn. Bạn có thể tạo một thư mục trống mới rồi chọn nó.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="openFolder">Chọn / Tạo Thư mục</button>
        <button type="button" class="vb-btn-sm" data-action="createFromTemplate">Bắt đầu từ mẫu</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="2"><span>Sang Bước 3</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;
  } else if (activeStep === 2) {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 3: Describe what you want in plain language</span>
        ${ob.promptTried ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>First prompt sent!</span></span>` : ""}
      </div>
      <div class="vb-hero-sub">Type your request in the chat box below (or try the sample prompt). When AI finishes, click <b>Apply</b> to write files to your folder.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-quick-prompt="Build a modern personal portfolio website (clean HTML, CSS, and vanilla JS with Light/Dark mode and responsive layout).">Try Building a Portfolio Site</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="3"><span>Next: Step 4</span>${svgIcon("arrowRight", 11)}</button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 3: Ra lệnh bằng tiếng Việt tự nhiên</span>
        ${ob.promptTried ? `<span class="vb-pill vb-pill-ok">${svgIcon("check", 11)}<span>Đã thử gửi lệnh!</span></span>` : ""}
      </div>
      <div class="vb-hero-sub">Chỉ cần gõ yêu cầu bằng tiếng Việt vào ô chat dưới cùng (hoặc bấm thử mẫu bên dưới). Khi AI làm xong, bấm nút <b>Áp dụng</b> để lưu vào thư mục.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-quick-prompt="Tạo trang web giới thiệu cá nhân hiện đại (HTML, CSS, JS thuần, có giao diện Sáng/Tối, đẹp trên cả điện thoại và máy tính).">Thử tạo Website Profile cá nhân</button>
        <button type="button" class="vb-btn-sm" data-action="setOnboardingStep" data-step="3"><span>Sang Bước 4</span>${svgIcon("arrowRight", 11)}</button>
      </div>`;
  } else {
    bodyHtml = en
      ? `<div class="vb-onboard-step-title">
        <span>Step 4: Preview &amp; Deploy for Free</span>
      </div>
      <div class="vb-hero-sub">Click Live Preview to view your site in the browser, or publish for free to Cloudflare, Vercel, or Netlify.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="livePreview">Preview in Browser</button>
        <button type="button" class="vb-btn-sm" data-action="onboardingGoDeploy">Open Deploy Tab</button>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${svgIcon("check", 11)}<span>Finish Guide</span></button>
      </div>`
      : `<div class="vb-onboard-step-title">
        <span>Bước 4: Xem thử kết quả &amp; Đưa lên mạng miễn phí</span>
      </div>
      <div class="vb-hero-sub">Bấm Xem thử để mở trang web vừa tạo trên trình duyệt, hoặc đưa lên mạng miễn phí (Cloudflare, Vercel, Netlify). Ngoài ra 2 nút bên trái giúp bạn tạo quy trình tự động n8n &amp; chạy lịch 24/7.</div>
      <div class="vb-onboard-actions">
        <button type="button" class="vb-btn-sm vb-btn-primary" data-action="livePreview">Xem thử trên trình duyệt</button>
        <button type="button" class="vb-btn-sm" data-action="onboardingGoDeploy">Mở mục Đưa lên mạng</button>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${svgIcon("check", 11)}<span>Hoàn tất hướng dẫn</span></button>
      </div>`;
  }

  return `<div class="vb-onboard-card">
      <div class="vb-onboard-head">
        <span class="vb-onboard-title">
          <span style="color:var(--vb-accent-text);display:inline-flex;">${svgIcon("graduation", 14)}</span>
          <span>${en ? `Beginner Quick-Start Guide (${doneCount}/4)` : `Hướng dẫn nhanh cho người mới (${doneCount}/4)`}</span>
        </span>
        <button type="button" class="vb-btn-sm" data-action="dismissOnboarding">${en ? "Hide guide" : "Ẩn hướng dẫn"}</button>
      </div>
      <div class="vb-onboard-bar">
        <div class="vb-onboard-fill" style="width:${progressPct}%;"></div>
      </div>
      <div class="vb-onboard-steps">${pillsHtml}</div>
      <div class="vb-onboard-body">${bodyHtml}</div>
    </div>`;
}
