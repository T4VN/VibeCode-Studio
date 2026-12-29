import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { IdePersona } from "@vibecode/studio-ui";
import { currentUiLanguage, saveUiLanguage, type UiLanguage } from "./i18n.ts";
import { guideUrl, pageColorsCss, svgIcon } from "./webview-ui-kit.ts";

export type OnboardingTrack = "beginner" | "pro" | "fde";

export const ONBOARDING_COMPLETED_KEY = "vibecode.onboardingV2Completed";
export const ONBOARDING_TRACK_KEY = "vibecode.onboardingTrack";
export const ONBOARDING_GUIDE_VISIBLE_KEY = "vibecode.onboardingGuideVisible";
export const ONBOARDING_STEP_KEY = "vibecode.onboardingStep";

export interface OnboardingViewState {
  readonly visible: boolean;
  readonly track: OnboardingTrack;
  readonly activeStep: number; // 0..3
  readonly aiReady: boolean; // at least 1 CLI is signed-in OR at least 1 BYOK API key is saved
  readonly folderReady: boolean; // hasWorkspaceFolder
  readonly promptTried: boolean; // user has sent at least 1 message in chat
}

export function clampOnboardingStep(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.max(0, Math.min(3, Math.trunc(step)));
}

export function computeRecommendedOnboardingStep(
  s: Pick<OnboardingViewState, "aiReady" | "folderReady" | "promptTried">,
): number {
  if (!s.aiReady) return 0;
  if (!s.folderReady) return 1;
  if (!s.promptTried) return 2;
  return 3;
}

const VIBECODE_LOGO_SVG = `<svg width="48" height="48" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="vsLogoBg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0B241A"/>
      <stop offset="100%" stop-color="#1B6043"/>
    </linearGradient>
    <linearGradient id="vsLogoBranch" x1="20" y1="10" x2="44" y2="54" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#A9EEC8"/>
      <stop offset="100%" stop-color="#29A86B"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#vsLogoBg)"/>
  <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" stroke="#7ED6A7" stroke-opacity="0.35" stroke-width="1.5"/>
  <g stroke="url(#vsLogoBranch)" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M31 53C31 45 33 40 33 33C33 26 30 21 32 12"/>
    <path d="M31 46.5C29 39 16 40 14 27"/>
    <path d="M20.5 37C23 32 22 27 21 21"/>
    <path d="M33.4 37C36.5 32 49 34 50.5 22"/>
    <path d="M42.5 32C41 27 42.5 22 41.5 16"/>
  </g>
</svg>`;

export function onboardingPanelTitle(lang: UiLanguage = "vi"): string {
  return lang === "en" ? "Welcome to Vibecode Studio" : "Chào mừng đến Vibecode Studio";
}

export function buildOnboardingPanelHtml(
  currentTrack?: OnboardingTrack | null,
  lang: UiLanguage = "vi",
): string {
  const en = lang === "en";
  const nonce = randomBytes(16).toString("hex");
  const checkSvg = svgIcon("check", 15);
  const active = (track: OnboardingTrack) => (currentTrack === track ? " is-active" : "");
  const modeTab = (track: OnboardingTrack, icon: string, name: string): string =>
    `<button type="button" class="mode-tab" aria-pressed="${currentTrack === track}">${icon}${name}<span class="mode-now">${en ? "In use" : "Đang dùng"}</span><svg class="mode-fillet" viewBox="0 0 15 15" aria-hidden="true"><path d="M-1 0H0.5A14 14 0 0 0 14.5 14.5V15H-1Z"/><path d="M0.5 0A14 14 0 0 0 14.5 14.5"/></svg></button>`;
  const pageTitle = onboardingPanelTitle(lang);

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:;" />
<title>${pageTitle}</title>
<style nonce="${nonce}">${pageColorsCss()}
  *, *::before, *::after {
    box-sizing: border-box;
  }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background-color: var(--vscode-editor-background, var(--vb-bg));
    color: var(--vb-bright);
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
    font-size: 13px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .onboard-shell {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 40px 24px;
    background: radial-gradient(ellipse 420px 180px at 50% 0%, var(--vb-accent-soft), transparent);
  }
  .onboard-container {
    width: 100%;
    max-width: 1020px;
    margin: 0 auto;
  }
  .lang-bar {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 10px;
  }
  .lang-switch {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: 999px;
    border: 1px solid var(--vb-border);
    background: var(--vb-surface-soft);
  }
  .lang-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 4px 0 6px;
    color: var(--vb-muted);
  }
  .lang-pill {
    min-height: 26px;
    padding: 3px 10px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--vb-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .lang-pill:hover { color: var(--vb-bright); }
  .lang-pill.is-on {
    background: var(--vb-accent);
    color: var(--vb-on-accent);
    font-weight: 600;
  }
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    margin-bottom: 28px;
  }
  .hero-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 14px;
    filter: drop-shadow(0 8px 20px var(--vb-shadow));
  }
  .hero-badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    margin-bottom: 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--vb-accent-text);
    background: var(--vb-accent-soft);
    border: 1px solid var(--vb-accent-border);
    white-space: nowrap;
  }
  .hero-title {
    margin: 0 0 8px;
    font-size: 24px;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.015em;
    color: var(--vb-bright);
  }
  .hero-sub {
    margin: 0;
    max-width: 540px;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--vb-muted);
  }
  .track-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
    gap: 16px;
  }
  /* A folder with its name on a tab, like the steps on the website. */
  .track-card {
    --card: var(--vb-surface-soft);
    --line: var(--vb-border);
    display: flex;
    flex-direction: column;
    min-width: 0;
    cursor: pointer;
    filter: drop-shadow(0 8px 18px var(--vb-shadow));
  }
  .track-card:hover { --line: var(--vb-border-strong); }
  .track-card.is-active { --card: var(--vb-surface); --line: var(--vb-accent-line); }
  .mode-tab {
    position: relative;
    z-index: 1;
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 9px;
    min-height: 42px;
    max-width: calc(100% - 18px);
    margin: 0 0 -1px;
    padding: 8px 18px 8px 14px;
    border: 1px solid var(--line);
    border-bottom: 0;
    border-radius: 14px 14px 0 0;
    background: var(--card);
    color: var(--vb-muted);
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .mode-tab svg:not(.mode-fillet), .cta svg { flex-shrink: 0; }
  .mode-tab:hover { color: var(--vb-bright); }
  .mode-tab:focus-visible { outline: 2px solid var(--vb-focus); outline-offset: -4px; }
  .is-active .mode-tab { color: var(--vb-accent-text); }
  .mode-now {
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: var(--vb-on-accent);
    background: var(--vb-accent);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .track-card:not(.is-active) .mode-now { display: none; }
  .mode-fillet { position: absolute; left: 100%; bottom: 0; width: 15px; height: 15px; overflow: visible; pointer-events: none; }
  .mode-fillet path:first-child { fill: var(--card); }
  .mode-fillet path:last-child { fill: none; stroke: var(--line); }
  .card-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    padding: 20px 22px 22px;
    border: 1px solid var(--line);
    border-radius: 0 14px 14px 14px;
    background: var(--card);
  }
  .card-top {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    margin-bottom: 10px;
  }
  .track-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: var(--vb-accent-text);
    background: var(--vb-accent-soft);
    border: 1px solid var(--vb-accent-border);
    white-space: nowrap;
  }
  .card-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    color: var(--vb-bright);
  }
  .card-desc {
    margin: 0 0 16px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--vb-muted);
  }
  .feature-list {
    list-style: none;
    margin: 0 0 20px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
  }
  .feature-item {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--vb-text);
  }
  .feature-check {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-top: 2px;
    color: var(--vb-accent-text);
    flex-shrink: 0;
  }
  .cta {
    width: 100%;
    min-height: 36px;
    padding: 10px 14px;
    border-radius: 8px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    text-align: center;
  }
  .cta:focus-visible {
    outline: 2px solid var(--vb-focus);
    outline-offset: 2px;
  }
  .cta {
    background: var(--vb-accent-soft);
    border: 1px solid var(--vb-accent-border);
    color: var(--vb-bright);
  }
  .cta:hover, .is-active .cta {
    background: var(--vb-accent);
    border-color: var(--vb-accent-line);
    color: var(--vb-on-accent);
  }
  .is-active .cta:hover {
    background: var(--vb-accent-hover);
    border-color: var(--vb-accent-hover);
  }
  .onboard-footer {
    margin-top: 22px;
    padding-top: 16px;
    border-top: 1px solid var(--vb-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .footer-note a { color: var(--vb-accent-text); }
  .footer-note {
    margin: 0;
    font-size: 13px;
    color: var(--vb-muted);
  }
  .help-key {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    margin: 0 2px;
    border-radius: 4px;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    color: var(--vb-accent-text);
    background: var(--vb-surface);
    border: 1px solid var(--vb-accent-border);
  }
  .skip-btn {
    min-height: 30px;
    padding: 6px 12px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--vb-muted);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: color 140ms ease, background 140ms ease, border-color 140ms ease;
  }
  .skip-btn:hover {
    color: var(--vb-bright);
    background: var(--vb-surface);
    border-color: var(--vb-border);
  }
  .skip-btn:focus-visible {
    outline: 2px solid var(--vb-focus);
    outline-offset: 2px;
  }
  @media (max-height: 760px) {
    .onboard-shell {
      padding: 18px 20px;
      align-items: flex-start;
    }
    .lang-bar {
      margin-bottom: 6px;
    }
    .hero {
      margin-bottom: 14px;
    }
    .hero-logo {
      margin-bottom: 8px;
      transform: scale(0.86);
    }
    .hero-badge {
      margin-bottom: 6px;
    }
    .hero-title {
      font-size: 20px;
      margin-bottom: 4px;
    }
    .hero-sub {
      font-size: 12.5px;
      line-height: 1.4;
    }
    .mode-tab {
      min-height: 36px;
      padding: 6px 14px 6px 12px;
    }
    .card-body {
      padding: 14px 16px 16px;
    }
    .card-desc {
      margin-bottom: 10px;
    }
    .feature-list {
      margin-bottom: 12px;
      gap: 6px;
    }
    .onboard-footer {
      margin-top: 12px;
      padding-top: 10px;
    }
  }
  @media (max-width: 900px) {
    .track-grid {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 560px) {
    .onboard-shell {
      padding: 24px 16px;
      justify-content: flex-start;
    }
    .hero {
      margin-bottom: 20px;
    }
    .hero-title {
      font-size: 20px;
    }
    .card-body {
      padding: 18px;
    }
  }
</style>
</head>
<body>
  <main class="onboard-shell">
    <div class="onboard-container">
      <div class="lang-bar">
        <div class="lang-switch" role="group" aria-label="${en ? "Interface language" : "Ngôn ngữ giao diện"}">
          <span class="lang-icon" aria-hidden="true">${svgIcon("globe", 13)}</span>
          <button type="button" class="lang-pill${!en ? " is-on" : ""}" data-ui-lang="vi" aria-pressed="${!en}">Tiếng Việt</button>
          <button type="button" class="lang-pill${en ? " is-on" : ""}" data-ui-lang="en" aria-pressed="${en}">English</button>
        </div>
      </div>
      <header class="hero">
        <div class="hero-logo">${VIBECODE_LOGO_SVG}</div>
        <div class="hero-badge">VIBECODE STUDIO · SETUP</div>
        <h1 class="hero-title">${en ? "Welcome to Vibecode Studio" : "Chào mừng đến với Vibecode Studio"}</h1>
        <p class="hero-sub">${
          en
            ? "Choose the workflow that fits you so Vibecode tailors the interface, AI assistant, and guided setup from day one."
            : "Chọn phong cách làm việc phù hợp với bạn để Vibecode tối ưu giao diện, trợ lý AI và lộ trình hướng dẫn ngay từ đầu."
        }</p>
      </header>

      <section class="track-grid" aria-label="${en ? "Choose your workspace mode" : "Chọn chế độ làm việc"}">
        <article class="track-card${active("beginner")}" data-track="beginner">
          ${modeTab("beginner", svgIcon("graduation", 17), "Teach")}
          <div class="card-body">
          <div class="card-top">
            <h2 class="card-title">${en ? "Guided · Step-by-Step" : "Có hướng dẫn · Giải thích từng bước"}</h2>
            <span class="track-pill">${en ? "Teach · Clear &amp; Guided" : "Teach · Dễ hiểu"}</span>
          </div>
          <p class="card-desc">${
            en
              ? "Best if you are new to coding, non-technical, or want clear step-by-step explanations (BA, PM, founders, creators...)."
              : "Phù hợp khi bạn mới bắt đầu, không chuyên code, hoặc muốn AI giải thích rõ từng bước (BA, PM, chủ sản phẩm, kinh doanh...)."
          }</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Clear step-by-step explanations with review before applying (Teach Mode)"
                  : "AI giải thích dễ hiểu từng bước, duyệt trước khi áp dụng (Teach Mode)"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Interactive 4-step quick-start guide pinned in the sidebar"
                  : "Bảng hướng dẫn tương tác 4 bước gắn trực tiếp trên giao diện"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Build websites, specs, n8n workflows &amp; 24/7 scheduled jobs without terminal commands"
                  : "Tạo web, đặc tả, quy trình n8n &amp; lịch chạy 24/7 không cần gõ lệnh"
              }</span>
            </li>
          </ul>
          <button type="button" class="cta" data-select="beginner"><span>${
            en ? "Start in Teach Mode" : "Bắt đầu với chế độ Teach"
          }</span>${svgIcon("arrowRight", 14)}</button>
          </div>
        </article>

        <article class="track-card${active("pro")}" data-track="pro">
          ${modeTab("pro", svgIcon("sparkle", 17), "Vibe")}
          <div class="card-body">
          <div class="card-top">
            <h2 class="card-title">${en ? "Fast · Full Control" : "Tốc độ cao · Chủ động quy trình"}</h2>
            <span class="track-pill">${en ? "Vibe · Pro Workflow" : "Vibe · Chuyên sâu"}</span>
          </div>
          <p class="card-desc">${
            en
              ? "For Developers, BAs, PMs, QA, FDEs, or anyone comfortable with software workflows who wants direct, concise output."
              : "Dành cho Developer, BA, PM, QA, FDE hoặc bất kỳ ai đã quen quy trình sản phẩm và muốn AI đi thẳng vào việc."
          }</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Concise diffs, F5 Auto-Debug, Spec Meetings &amp; security checks"
                  : "Diff gọn nhanh, F5 Auto-Debug, họp Đặc tả (Spec Meeting) &amp; quét bảo mật"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Multi-Agent AI Role Board: orchestration, parallel coding &amp; cross-audit"
                  : "Đội AI đa vai (AI Role Board): điều phối, code song song &amp; phản biện chéo"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "n8n automation, 24/7 schedules &amp; 1-click multi-cloud deploy"
                  : "Tự động hóa n8n, lịch chạy 24/7 &amp; deploy 1-Click lên nhiều nền tảng"
              }</span>
            </li>
          </ul>
          <button type="button" class="cta" data-select="pro"><span>${
            en ? "Start in Vibe Mode" : "Vào thẳng chế độ Vibe"
          }</span>${svgIcon("arrowRight", 14)}</button>
          </div>
        </article>

        <article class="track-card${active("fde")}" data-track="fde">
          ${modeTab("fde", svgIcon("layers", 17), "FDE")}
          <div class="card-body">
          <div class="card-top">
            <h2 class="card-title">${en ? "Assistant for FDEs" : "Trợ lý thực chiến cho FDE"}</h2>
            <span class="track-pill">Team · MCP · Eval</span>
          </div>
          <p class="card-desc">${
            en
              ? "For Forward Deployed Engineers (FDEs), Solutions Architects &amp; delivery teams shipping live customer systems."
              : "Dành cho Forward Deployed Engineer (FDE), Solution Architect &amp; đội triển khai cần biến bài toán khách hàng thành bản chạy thật."
          }</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Controlled AI Harness (patch/grep) + whitelisted MCP servers"
                  : "AI Harness (sửa/tìm cục bộ) + máy chủ MCP có kiểm soát quyền"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Local AI Eval Runner (Promptfoo-compatible) &amp; Run Traces"
                  : "Kiểm thử AI cục bộ (tương thích Promptfoo) &amp; Nhật ký Run Trace"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "FDE Starter Packs, Handover Runbook &amp; 1-click deploy"
                  : "Mẫu dự án FDE, xuất tài liệu bàn giao &amp; deploy 1-Click"
              }</span>
            </li>
          </ul>
          <button type="button" class="cta" data-select="fde"><span>${
            en ? "Open FDE Workbench" : "Mở FDE Workbench"
          }</span>${svgIcon("arrowRight", 14)}</button>
          </div>
        </article>
      </section>

      <footer class="onboard-footer">
        <p class="footer-note">${
          en
            ? 'You can reopen this screen anytime via the <kbd class="help-key">?</kbd> button at the top of the Vibecode sidebar.'
            : 'Bạn luôn có thể mở lại màn hình này bằng nút <kbd class="help-key">?</kbd> ở góc trên khung Vibecode.'
        } <a href="${guideUrl(en)}">${en ? "Read the guide on the website" : "Xem hướng dẫn trên website"}</a></p>
        <button type="button" class="skip-btn" id="skip-btn">${en ? "Not now" : "Để sau"}</button>
      </footer>
    </div>
  </main>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let submitted = false;
    const choose = (track) => {
      if (submitted) return;
      submitted = true;
      vscode.postMessage({ type: "selectTrack", track });
    };
    const show = (track) =>
      document.querySelectorAll("[data-track]").forEach((card) => {
        const on = card.dataset.track === track;
        card.classList.toggle("is-active", on);
        card.querySelector(".mode-tab").setAttribute("aria-pressed", String(on));
      });

    document.querySelectorAll("[data-ui-lang]").forEach((btn) =>
      btn.addEventListener("click", () => {
        if (!submitted) vscode.postMessage({ type: "setUiLanguage", value: btn.dataset.uiLang });
      }),
    );

    // The button starts. The rest of the card only changes the mode, and the page stays open.
    document.querySelectorAll("[data-track]").forEach((card) =>
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-select]")) return choose(card.dataset.track);
        if (!submitted && !card.classList.contains("is-active")) vscode.postMessage({ type: "setMode", track: card.dataset.track });
      }),
    );

    // The choice was not saved, so let the user try again.
    window.addEventListener("message", (e) => {
      if (e.data?.type === "retry") submitted = false;
      if (e.data?.type === "mode") show(e.data.track);
    });
    // The mode can have changed while this tab was in the background.
    vscode.postMessage({ type: "ready" });

    const skipBtn = document.getElementById("skip-btn");
    if (skipBtn) {
      skipBtn.addEventListener("click", () => {
        if (submitted) return;
        submitted = true;
        vscode.postMessage({ type: "dismiss" });
      });
    }
  </script>
</body>
</html>`;
}

/** Vibe, Teach, or FDE — application-scoped so workspace settings cannot hijack the user's mode. */
export async function savePersona(persona: IdePersona): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  await cfg.update("persona", persona, vscode.ConfigurationTarget.Global);
}

export async function saveFdeEnabled(enabled: boolean): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  await Promise.resolve(cfg.update("fde.enabled", enabled, vscode.ConfigurationTarget.Global)).catch(() => undefined);
}

export const trackOfPersona = (persona: string | undefined): OnboardingTrack =>
  persona === "teach" ? "beginner" : persona === "fde" ? "fde" : "pro";

const personaOf = (track: OnboardingTrack): IdePersona =>
  track === "beginner" ? "teach" : track === "fde" ? "fde" : "dev";

const currentTrack = (context?: vscode.ExtensionContext): OnboardingTrack => {
  const p = vscode.workspace.getConfiguration("vibecode").get<string>("persona");
  if (p === "teach") return "beginner";
  if (p === "fde") return "fde";
  if (p === "dev") return "pro";
  if (context?.globalState?.get<string>(ONBOARDING_TRACK_KEY) === "fde") return "fde";
  return "pro";
};

export async function applyOnboardingTrack(
  context: vscode.ExtensionContext,
  track: OnboardingTrack,
): Promise<void> {
  await savePersona(personaOf(track));
  await context.globalState?.update(ONBOARDING_COMPLETED_KEY, true);
  await context.globalState?.update(ONBOARDING_TRACK_KEY, track);
  await context.globalState?.update(ONBOARDING_GUIDE_VISIBLE_KEY, track === "beginner");
  await context.globalState?.update(ONBOARDING_STEP_KEY, 0);
  await saveFdeEnabled(track === "fde");
  if (track === "fde") {
    await Promise.resolve(vscode.commands.executeCommand("vibecode.openFdeWorkbench")).catch(() => undefined);
  }
  await vscode.commands.executeCommand("vibecode.sidebarView.focus");
}

const ONBOARDING_VIEW_TYPE = "vibecode.onboarding";
const ONBOARDING_PANEL_TITLES = new Set([
  "Chào mừng đến Vibecode Studio",
  "Welcome to Vibecode Studio",
]);

function isOnboardingWebviewTab(tab: vscode.Tab): boolean {
  if (!tab.input || typeof tab.input !== "object" || !("viewType" in tab.input)) {
    return false;
  }
  const viewType = (tab.input as { viewType?: unknown }).viewType;
  return typeof viewType === "string" && viewType.includes(ONBOARDING_VIEW_TYPE);
}

function hasTabFileUri(tab: vscode.Tab): boolean {
  return Boolean(tab.input && typeof tab.input === "object" && "uri" in tab.input);
}

export class OnboardingPanel implements vscode.Disposable {
  readonly #context: vscode.ExtensionContext;
  readonly #onChanged: (() => void) | undefined;
  #panel: vscode.WebviewPanel | null = null;
  #closing = false;
  #onChosen: ((track: OnboardingTrack) => void) | undefined;

  constructor(context: vscode.ExtensionContext, onChanged?: () => void) {
    this.#context = context;
    this.#onChanged = onChanged;
  }

  open(onChosen?: (track: OnboardingTrack) => void): void {
    this.#onChosen = onChosen;
    const lang = currentUiLanguage();
    const title = onboardingPanelTitle(lang);

    if (this.#panel) {
      this.#panel.title = title;
      this.#panel.reveal(vscode.ViewColumn.One);
      this.#panel.webview.html = buildOnboardingPanelHtml(currentTrack(this.#context), lang);
      void this.#closeRedundantWelcomeTabs();
      return;
    }

    const preExistingOnboardingTabs = new Set(
      this.#collectAllTabs().filter(isOnboardingWebviewTab),
    );
    const panel = vscode.window.createWebviewPanel(
      ONBOARDING_VIEW_TYPE,
      title,
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        localResourceRoots: [],
      },
    );
    this.#attachPanel(panel, lang);
    void this.#closeRedundantWelcomeTabs(preExistingOnboardingTabs);
  }

  /** Call it when a setting changed. Only another language draws the page again. */
  refresh(): void {
    if (!this.#panel) return;
    void this.#panel.webview.postMessage({ type: "mode", track: currentTrack(this.#context) });
    const lang = currentUiLanguage();
    const title = onboardingPanelTitle(lang);
    if (this.#panel.title === title) return;
    this.#panel.title = title;
    this.#panel.webview.html = buildOnboardingPanelHtml(currentTrack(this.#context), lang);
  }

  revive(panel: vscode.WebviewPanel, onChosen?: (track: OnboardingTrack) => void): void {
    if (
      this.#context.globalState?.get<boolean>(ONBOARDING_COMPLETED_KEY) ||
      (this.#panel !== null && this.#panel !== panel)
    ) {
      panel.dispose();
      return;
    }
    this.#onChosen = onChosen;
    const lang = currentUiLanguage();
    panel.title = onboardingPanelTitle(lang);
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [],
    };
    if (this.#panel !== panel) {
      this.#attachPanel(panel, lang);
    } else {
      panel.webview.html = buildOnboardingPanelHtml(currentTrack(this.#context), lang);
    }
    void this.#closeRedundantWelcomeTabs();
  }

  #attachPanel(
    panel: vscode.WebviewPanel,
    lang: UiLanguage,
  ): void {
    this.#panel = panel;
    if (this.#context.extensionUri && typeof vscode.Uri?.joinPath === "function") {
      panel.iconPath = vscode.Uri.joinPath(this.#context.extensionUri, "media", "logo.svg");
    }
    panel.onDidDispose(() => {
      // Closing the tab is an answer too. Without this it would open again at every start.
      if (!this.#closing) void this.#context.globalState?.update(ONBOARDING_COMPLETED_KEY, true);
      if (this.#panel === panel) {
        this.#panel = null;
      }
    });
    panel.webview.onDidReceiveMessage(async (msg: Record<string, unknown>) => {
      if (msg.type === "selectTrack" && (msg.track === "beginner" || msg.track === "pro" || msg.track === "fde")) {
        const track: OnboardingTrack = msg.track;
        try {
          await applyOnboardingTrack(this.#context, track);
        } catch (err) {
          const prefix =
            currentUiLanguage() === "en" ? "Could not save selection" : "Chưa lưu được lựa chọn";
          void vscode.window.showErrorMessage(
            `${prefix}: ${err instanceof Error ? err.message : String(err)}`,
          );
          void panel.webview.postMessage({ type: "retry" });
          return;
        }
        if (this.#panel === panel) {
          this.#onChosen?.(track);
          panel.dispose();
        }
      } else if (msg.type === "setMode" && (msg.track === "beginner" || msg.track === "pro" || msg.track === "fde")) {
        await savePersona(personaOf(msg.track));
        await this.#context.globalState?.update(ONBOARDING_TRACK_KEY, msg.track);
        await saveFdeEnabled(msg.track === "fde");
        this.refresh();
        this.#onChanged?.();
      } else if (msg.type === "setUiLanguage" && (msg.value === "vi" || msg.value === "en" || msg.value === "auto")) {
        await saveUiLanguage(msg.value);
        this.refresh();
        this.#onChanged?.();
      } else if (msg.type === "ready") {
        void panel.webview.postMessage({ type: "mode", track: currentTrack(this.#context) });
      } else if (msg.type === "dismiss") {
        await this.#context.globalState?.update(ONBOARDING_COMPLETED_KEY, true);
        if (this.#panel === panel) {
          panel.dispose();
        }
      }
    });
    panel.webview.html = buildOnboardingPanelHtml(currentTrack(this.#context), lang);
  }

  #collectAllTabs(): vscode.Tab[] {
    const groups = vscode.window.tabGroups?.all;
    if (!Array.isArray(groups)) return [];
    const all: vscode.Tab[] = [];
    for (const group of groups) {
      if (Array.isArray(group?.tabs)) {
        all.push(...group.tabs);
      }
    }
    return all;
  }

  async #closeRedundantWelcomeTabs(
    preExistingOnboardingTabs?: ReadonlySet<vscode.Tab>,
  ): Promise<void> {
    try {
      const tabGroups = vscode.window.tabGroups;
      if (!tabGroups || typeof tabGroups.close !== "function") return;

      const allTabs = this.#collectAllTabs();
      if (allTabs.length === 0) return;

      const candidateActiveOnboardingTabs = allTabs.filter(
        (tab) => isOnboardingWebviewTab(tab) && !preExistingOnboardingTabs?.has(tab),
      );
      let keptOnboardingTab: vscode.Tab | null = null;
      if (this.#panel && candidateActiveOnboardingTabs.length > 0) {
        keptOnboardingTab =
          candidateActiveOnboardingTabs.find(
            (tab) =>
              tab.isActive &&
              (this.#panel?.viewColumn === undefined ||
                tab.group?.viewColumn === this.#panel.viewColumn),
          ) ??
          candidateActiveOnboardingTabs.find((tab) => tab.isActive) ??
          candidateActiveOnboardingTabs.find((tab) => ONBOARDING_PANEL_TITLES.has(tab.label)) ??
          candidateActiveOnboardingTabs[0] ??
          null;
      }

      const tabsToClose = allTabs.filter((tab) => {
        if (tab === keptOnboardingTab) return false;
        if (isOnboardingWebviewTab(tab)) return true;
        if ((tab.label === "Welcome" || tab.label === "Get Started") && !hasTabFileUri(tab)) {
          return true;
        }
        return false;
      });

      if (tabsToClose.length > 0) {
        await tabGroups.close(tabsToClose, true);
      }
    } catch {
      // Never throw if tab groups are unavailable or already closing.
    }
  }

  /** The app is closing, not the user. */
  dispose(): void {
    this.#closing = true;
    this.#panel?.dispose();
  }
}
