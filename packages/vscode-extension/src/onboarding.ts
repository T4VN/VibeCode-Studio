import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { PAGE_COLORS_CSS, svgIcon } from "./webview-ui-kit.ts";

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
      <stop offset="0%" stop-color="#150E2C"/>
      <stop offset="100%" stop-color="#2E1F6B"/>
    </linearGradient>
    <linearGradient id="vsLogoBranch" x1="20" y1="10" x2="44" y2="54" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#C9BEFF"/>
      <stop offset="100%" stop-color="#7C65F2"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#vsLogoBg)"/>
  <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" stroke="#B9ABFF" stroke-opacity="0.35" stroke-width="1.5"/>
  <g stroke="url(#vsLogoBranch)" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M31 53C31 45 33 40 33 33C33 26 30 21 32 12"/>
    <path d="M31 46.5C29 39 16 40 14 27"/>
    <path d="M20.5 37C23 32 22 27 21 21"/>
    <path d="M33.4 37C36.5 32 49 34 50.5 22"/>
    <path d="M42.5 32C41 27 42.5 22 41.5 16"/>
  </g>
</svg>`;

export function buildOnboardingPanelHtml(currentTrack?: OnboardingTrack | null): string {
  const nonce = randomBytes(16).toString("hex");
  const checkSvg = svgIcon("check", 15);
  const graduationSvg = svgIcon("graduation", 20);
  const codeSvg = svgIcon("code", 20);
  const beginnerActive = currentTrack === "beginner" ? " is-active" : "";
  const proActive = currentTrack === "pro" ? " is-active" : "";

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:;" />
<title>Welcome to Vibecode Studio</title>
<style nonce="${nonce}">${PAGE_COLORS_CSS}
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
    background: radial-gradient(ellipse 420px 180px at 50% 0%, rgba(109, 85, 232, 0.16), transparent);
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
    filter: drop-shadow(0 8px 20px rgba(109, 85, 232, 0.24));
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
    background: rgba(109, 85, 232, 0.14);
    border: 1px solid rgba(143, 124, 255, 0.28);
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
    grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
    gap: 16px;
  }
  .track-card {
    display: flex;
    flex-direction: column;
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
    box-shadow: 0 0 0 1px rgba(143, 124, 255, 0.2), 0 10px 24px var(--vb-shadow);
  }
  .track-card:focus-visible {
    outline: 2px solid var(--vb-accent-text);
    outline-offset: 2px;
    border-color: var(--vb-accent-border);
  }
  .card-top {
    display: flex;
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
    background: rgba(109, 85, 232, 0.16);
    border: 1px solid rgba(143, 124, 255, 0.26);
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
    background: rgba(109, 85, 232, 0.12);
    border: 1px solid rgba(143, 124, 255, 0.22);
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
    outline: 2px solid var(--vb-accent-text);
    outline-offset: 2px;
  }
  .cta-primary {
    background: var(--vb-accent);
    border: 1px solid var(--vb-accent);
    color: #ffffff;
  }
  .cta-primary:hover {
    background: var(--vb-accent-hover);
    border-color: var(--vb-accent-hover);
  }
  .cta-pro {
    background: rgba(109, 85, 232, 0.08);
    border: 1px solid rgba(143, 124, 255, 0.3);
    color: var(--vb-bright);
  }
  .track-card:hover .cta-pro,
  .track-card:focus-visible .cta-pro {
    background: var(--vb-accent);
    border-color: var(--vb-accent);
    color: #ffffff;
  }
  .cta-pro:hover {
    background: var(--vb-accent-hover);
    border-color: var(--vb-accent-hover);
    color: #ffffff;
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
    border: 1px solid rgba(143, 124, 255, 0.25);
  }
  .skip-btn {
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
    outline: 2px solid var(--vb-accent-text);
    outline-offset: 2px;
  }
</style>
</head>
<body>
  <main class="onboard-shell">
    <div class="onboard-container">
      <header class="hero">
        <div class="hero-logo">${VIBECODE_LOGO_SVG}</div>
        <div class="hero-badge">VIBECODE STUDIO · SETUP</div>
        <h1 class="hero-title">Chào mừng đến với Vibecode Studio</h1>
        <p class="hero-sub">Chọn phong cách làm việc phù hợp với bạn để Vibecode tối ưu giao diện, trợ lý AI và lộ trình hướng dẫn ngay từ đầu.</p>
      </header>

      <section class="track-grid" aria-label="Chọn chế độ làm việc">
        <article class="track-card${beginnerActive}" data-track="beginner" tabindex="0">
          <div class="card-top">
            <span class="icon-box">${graduationSvg}</span>
            <span class="track-pill">Guided · Cầm tay chỉ việc</span>
          </div>
          <h2 class="card-title">Người mới · Chưa biết code</h2>
          <p class="card-desc">Dành cho người làm sản phẩm, kinh doanh, sáng tạo nội dung hoặc mới làm quen AI.</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>AI giải thích dễ hiểu từng bước bằng tiếng Việt (Teach Mode)</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>Bảng hướng dẫn tương tác 4 bước gắn trực tiếp trên giao diện</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>Tạo web, quy trình n8n &amp; lịch chạy tự động 24/7 không cần gõ lệnh</span>
            </li>
          </ul>
          <button type="button" class="cta cta-primary" data-select="beginner">Bắt đầu với Hướng dẫn từng bước →</button>
        </article>

        <article class="track-card${proActive}" data-track="pro" tabindex="0">
          <div class="card-top">
            <span class="icon-box">${codeSvg}</span>
            <span class="track-pill">Pro · Tốc độ tối đa</span>
          </div>
          <h2 class="card-title">Đã biết code · Developer</h2>
          <p class="card-desc">Dành cho lập trình viên, kỹ sư phần mềm muốn kiểm soát sâu kiến trúc và mã nguồn.</p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>Diff gọn nhanh, F5 Auto-Debug, Vibecode Specs &amp; Strix Security</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>Multi-Agent Team: Opus điều phối + Agy &amp; Codex song song + Cross-Audit</span>
            </li>
            <li class="feature-item">
              <span class="feature-check">${checkSvg}</span>
              <span>Deploy 1-Click đa nền tảng (Cloudflare, Vercel, Netlify, GitHub Pages)</span>
            </li>
          </ul>
          <button type="button" class="cta cta-pro" data-select="pro">Vào thẳng chế độ Developer →</button>
        </article>
      </section>

      <footer class="onboard-footer">
        <p class="footer-note">Bạn luôn có thể mở lại màn hình này bằng nút <kbd class="help-key">?</kbd> ở góc trên khung Vibecode.</p>
        <button type="button" class="skip-btn" id="skip-btn">Để sau</button>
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

    if (this.#panel) {
      this.#panel.reveal(vscode.ViewColumn.One);
      this.#panel.webview.html = buildOnboardingPanelHtml(currentTrack);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "vibecode.onboarding",
      "Chào mừng đến Vibecode Studio",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        localResourceRoots: [],
      },
    );
    this.#panel = panel;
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
          void vscode.window.showErrorMessage(`Chưa lưu được lựa chọn: ${err instanceof Error ? err.message : String(err)}`);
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
    panel.webview.html = buildOnboardingPanelHtml(currentTrack);
  }

  /** The app is closing, not the user. */
  dispose(): void {
    this.#closing = true;
    this.#panel?.dispose();
  }
}
