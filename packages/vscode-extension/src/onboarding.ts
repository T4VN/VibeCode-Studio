import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { currentUiLanguage, type UiLanguage } from "./i18n.ts";
import { guideUrl, pageColorsCss, svgIcon } from "./webview-ui-kit.ts";

export type OnboardingTrack = "beginner" | "pro";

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
  const graduationSvg = svgIcon("graduation", 20);
  const codeSvg = svgIcon("code", 20);
  const beginnerActive = currentTrack === "beginner" ? " is-active" : "";
  const proActive = currentTrack === "pro" ? " is-active" : "";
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
    background-color: var(--vscode-editor-background, #191919);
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
    max-width: 760px;
    margin: 0 auto;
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
  .track-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 22px;
    border-radius: 12px;
    background: var(--vb-surface-soft);
    border: 1px solid var(--vb-border);
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease, transform 140ms ease, box-shadow 140ms ease;
    position: relative;
  }
  .track-card:hover {
    background: var(--vb-surface);
    border-color: var(--vb-accent-border);
    transform: translateY(-1px);
    box-shadow: 0 12px 28px var(--vb-shadow);
  }
  .track-card.is-active {
    border-color: var(--vb-accent-border);
    box-shadow: 0 0 0 1px var(--vb-accent-strong), 0 10px 24px var(--vb-shadow);
  }
  .track-card:focus-visible {
    outline: 2px solid var(--vb-focus);
    outline-offset: 2px;
    border-color: var(--vb-accent-border);
  }
  .card-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 16px;
  }
  .icon-box {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--vb-accent-text);
    background: var(--vb-accent-soft);
    border: 1px solid var(--vb-accent-border);
    flex-shrink: 0;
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
  }
  .card-title {
    margin: 0 0 6px;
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
    text-align: center;
  }
  .cta:focus-visible {
    outline: 2px solid var(--vb-focus);
    outline-offset: 2px;
  }
  .cta-primary {
    background: var(--vb-accent);
    border: 1px solid var(--vb-accent-line);
    color: var(--vb-on-accent);
  }
  .cta-primary:hover {
    background: var(--vb-accent-hover);
    border-color: var(--vb-accent-hover);
  }
  .cta-pro {
    background: var(--vb-accent-soft);
    border: 1px solid var(--vb-accent-border);
    color: var(--vb-bright);
  }
  .track-card:hover .cta-pro,
  .track-card:focus-visible .cta-pro {
    background: var(--vb-accent);
    border-color: var(--vb-accent-line);
    color: var(--vb-on-accent);
  }
  .cta-pro:hover {
    background: var(--vb-accent-hover);
    border-color: var(--vb-accent-hover);
    color: var(--vb-on-accent);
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
    .track-card {
      padding: 18px;
    }
  }
</style>
</head>
<body>
  <main class="onboard-shell">
    <div class="onboard-container">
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
        <article class="track-card${beginnerActive}" data-track="beginner" tabindex="0">
          <div class="card-top">
            <span class="icon-box">${graduationSvg}</span>
            <span class="track-pill">${en ? "Guided · Step-by-Step" : "Guided · Cầm tay chỉ việc"}</span>
          </div>
          <h2 class="card-title">${en ? "Beginner · New to Coding" : "Người mới · Chưa biết code"}</h2>
          <p class="card-desc">${
            en
              ? "For product builders, founders, creators, or anyone getting started with AI."
              : "Dành cho người làm sản phẩm, kinh doanh, sáng tạo nội dung hoặc mới làm quen AI."
          }</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Clear step-by-step explanations in Teach Mode"
                  : "AI giải thích dễ hiểu từng bước bằng tiếng Việt (Teach Mode)"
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
                  ? "Build websites, n8n workflows &amp; 24/7 scheduled jobs without terminal commands"
                  : "Tạo web, quy trình n8n &amp; lịch chạy tự động 24/7 không cần gõ lệnh"
              }</span>
            </li>
          </ul>
          <button type="button" class="cta cta-primary" data-select="beginner">${
            en ? "Start with Step-by-Step Guide →" : "Bắt đầu với Hướng dẫn từng bước →"
          }</button>
        </article>

        <article class="track-card${proActive}" data-track="pro" tabindex="0">
          <div class="card-top">
            <span class="icon-box">${codeSvg}</span>
            <span class="track-pill">${en ? "Pro · Full Speed" : "Pro · Tốc độ tối đa"}</span>
          </div>
          <h2 class="card-title">${en ? "Experienced · Developer" : "Đã biết code · Developer"}</h2>
          <p class="card-desc">${
            en
              ? "For software engineers who want full control over architecture and source code."
              : "Dành cho lập trình viên, kỹ sư phần mềm muốn kiểm soát sâu kiến trúc và mã nguồn."
          }</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Fast inline diffs, F5 Auto-Debug, Vibecode Specs &amp; Security check"
                  : "Diff gọn nhanh, F5 Auto-Debug, Vibecode Specs &amp; Check bảo mật"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "Multi-Agent Team: Opus orchestration + parallel Agy &amp; Codex + Cross-Audit"
                  : "Multi-Agent Team: Opus điều phối + Agy &amp; Codex song song + Cross-Audit"
              }</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>${
                en
                  ? "1-Click multi-cloud deploy (Cloudflare, Vercel, Netlify, GitHub Pages)"
                  : "Deploy 1-Click đa nền tảng (Cloudflare, Vercel, Netlify, GitHub Pages)"
              }</span>
            </li>
          </ul>
          <button type="button" class="cta cta-pro" data-select="pro">${
            en ? "Enter Developer Mode →" : "Vào thẳng chế độ Developer →"
          }</button>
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
      if (submitted || (track !== "beginner" && track !== "pro")) return;
      submitted = true;
      vscode.postMessage({ type: "selectTrack", track });
    };

    document.addEventListener("click", (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const btn = target.closest("[data-select]");
      if (btn) {
        e.preventDefault();
        choose(btn.getAttribute("data-select"));
        return;
      }
      const card = target.closest("[data-track]");
      if (card) {
        choose(card.getAttribute("data-track"));
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.matches("button")) return;
      const card = target.closest("[data-track]");
      if (card) {
        e.preventDefault();
        choose(card.getAttribute("data-track"));
      }
    });

    // The choice was not saved, so let the user try again.
    window.addEventListener("message", (e) => {
      if (e.data?.type === "retry") submitted = false;
    });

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

export async function applyOnboardingTrack(
  context: vscode.ExtensionContext,
  track: OnboardingTrack,
): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("vibecode");
  const persona = track === "beginner" ? "teach" : "dev";
  await cfg.update("persona", persona, vscode.ConfigurationTarget.Global);
  // A value in the project wins over the user's own, so the choice would have no effect.
  const inProject = cfg.inspect?.("persona")?.workspaceValue;
  if (inProject !== undefined && inProject !== persona) {
    await cfg.update("persona", persona, vscode.ConfigurationTarget.Workspace);
  }
  await context.globalState?.update(ONBOARDING_COMPLETED_KEY, true);
  await context.globalState?.update(ONBOARDING_TRACK_KEY, track);
  await context.globalState?.update(ONBOARDING_GUIDE_VISIBLE_KEY, track === "beginner");
  await context.globalState?.update(ONBOARDING_STEP_KEY, 0);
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
  #panel: vscode.WebviewPanel | null = null;
  #closing = false;
  #onChosen: ((track: OnboardingTrack) => void) | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.#context = context;
  }

  open(onChosen?: (track: OnboardingTrack) => void): void {
    this.#onChosen = onChosen;
    const currentTrack =
      this.#context.globalState?.get<OnboardingTrack>(ONBOARDING_TRACK_KEY) ?? null;

    const lang = currentUiLanguage();
    const title = onboardingPanelTitle(lang);

    if (this.#panel) {
      this.#panel.title = title;
      this.#panel.reveal(vscode.ViewColumn.One);
      this.#panel.webview.html = buildOnboardingPanelHtml(currentTrack, lang);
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
    this.#attachPanel(panel, currentTrack, lang);
    void this.#closeRedundantWelcomeTabs(preExistingOnboardingTabs);
  }

  refreshLanguage(): void {
    if (!this.#panel) return;
    const lang = currentUiLanguage();
    const currentTrack =
      this.#context.globalState?.get<OnboardingTrack>(ONBOARDING_TRACK_KEY) ?? null;
    this.#panel.title = onboardingPanelTitle(lang);
    this.#panel.webview.html = buildOnboardingPanelHtml(currentTrack, lang);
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
    const currentTrack =
      this.#context.globalState?.get<OnboardingTrack>(ONBOARDING_TRACK_KEY) ?? null;
    panel.title = onboardingPanelTitle(lang);
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [],
    };
    if (this.#panel !== panel) {
      this.#attachPanel(panel, currentTrack, lang);
    } else {
      panel.webview.html = buildOnboardingPanelHtml(currentTrack, lang);
    }
    void this.#closeRedundantWelcomeTabs();
  }

  #attachPanel(
    panel: vscode.WebviewPanel,
    currentTrack: OnboardingTrack | null,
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
      if (msg.type === "selectTrack" && (msg.track === "beginner" || msg.track === "pro")) {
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
      } else if (msg.type === "dismiss") {
        await this.#context.globalState?.update(ONBOARDING_COMPLETED_KEY, true);
        if (this.#panel === panel) {
          panel.dispose();
        }
      }
    });
    panel.webview.html = buildOnboardingPanelHtml(currentTrack, lang);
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
