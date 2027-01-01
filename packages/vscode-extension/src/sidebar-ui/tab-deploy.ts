import { DEPLOY_PROVIDERS, DEPLOY_PROVIDER_IDS, type DeployProviderId } from "@vibecode/deployers";
import { escapeHtml, svgIcon } from "../webview-ui-kit.ts";
import type { SidebarWebviewState } from "./types.ts";

const DEPLOY_NOTES_VI: Readonly<Record<DeployProviderId, string>> = {
  cloudflare: "Miễn phí: web, cơ sở dữ liệu, lưu tệp và lịch chạy tự động.",
  vercel: "Miễn phí cho dự án cá nhân. Lịch chạy mỗi ngày một lần.",
  netlify: "Gói miễn phí có giới hạn băng thông, kèm hàm chạy theo lịch.",
  "github-pages": "Miễn phí cho web tĩnh. Lịch chạy bằng GitHub Actions.",
};

const DEPLOY_NOTES_EN: Readonly<Record<DeployProviderId, string>> = {
  cloudflare: "Free tier: Workers, Pages, D1 database, R2 storage, and scheduled Cron.",
  vercel: "Free Hobby tier for personal projects. Daily Cron jobs included.",
  netlify: "Free tier with bandwidth quota and Scheduled Functions.",
  "github-pages": "Free static hosting with GitHub Actions scheduled workflows.",
};

export function renderDeployTab(state: SidebarWebviewState, en: boolean): string {
  const deployNotes = en ? DEPLOY_NOTES_EN : DEPLOY_NOTES_VI;
  const deploySpec = DEPLOY_PROVIDERS[state.deployProvider] ?? DEPLOY_PROVIDERS.cloudflare;
  const ecoRows = state.ecosystem
    .map(
      (ext) => `<div class="vb-eco-row">
        <div style="min-width:0;flex:1 1 130px;">
          <div class="vb-eco-name">${escapeHtml(ext.label)}</div>
          <div class="vb-eco-id">${escapeHtml(ext.id)}</div>
        </div>
        ${
          ext.installed
            ? `<span class="vb-pill vb-pill-ok">${en ? "Installed" : "Đã cài"}</span>`
            : `<button type="button" class="vb-pill vb-pill-warn vb-pill-action" data-action="installSingleExt" data-ext-id="${escapeHtml(ext.id)}">${en ? "Install" : "Cài"}</button>`
        }
      </div>`,
    )
    .join("");
  return `<div class="vb-card">
              <div class="vb-card-title">${en ? "Publish Website" : "Đưa web lên mạng"}</div>
              <div>
                <label for="vb-deploy-provider">${en ? "Platform" : "Nền tảng"}</label>
                <select id="vb-deploy-provider">
                  ${DEPLOY_PROVIDER_IDS.map(
                    (id) =>
                      `<option value="${id}" ${id === deploySpec.id ? "selected" : ""}>${escapeHtml(DEPLOY_PROVIDERS[id].label)}</option>`,
                  ).join("")}
                </select>
              </div>
              <div class="vb-hero-sub">
                <code>${escapeHtml(deploySpec.domainHint)}</code> · ${en ? "Config" : "Cấu hình"}: <code>${escapeHtml(deploySpec.configHint)}</code>
                <br />${escapeHtml(deployNotes[deploySpec.id])}
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="deployLogin">${svgIcon("key", 14)}<span>${en ? "Sign in" : "Đăng nhập"}</span></button>
                <button type="button" class="vb-btn" data-action="deployInitConfig">${svgIcon("plus", 14)}<span>${en ? "Init Config" : "Tạo cấu hình"}</span></button>
                <button type="button" class="vb-btn" data-action="deployDev">${svgIcon("play", 14)}<span>${en ? "Run Locally" : "Chạy trên máy"}</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="deployProd">${svgIcon("cloud", 14)}<span>${en ? "Deploy" : "Đưa lên mạng"}</span></button>
              </div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="livePreview">${svgIcon("globe", 14)}<span>${en ? "Live Preview" : "Xem thử"}</span></button>
                <button type="button" class="vb-btn" data-action="scaffoldCf">${svgIcon("layers", 14)}<span>${en ? "Scaffold Starter" : "Tạo khung dự án"}</span></button>
              </div>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">${en ? "Debug & Git" : "Chạy thử và Git"}</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn vb-btn-primary" data-action="autoDebug">${svgIcon("bug", 14)}<span>${en ? "Configure F5" : "Thiết lập F5"}</span></button>
                <button type="button" class="vb-btn" data-action="startDebug">${svgIcon("play", 14)}<span>${en ? "Run (F5)" : "Chạy (F5)"}</span></button>
              </div>
              <button type="button" class="vb-btn" data-action="generateCommitMessage">${svgIcon("git", 14)}<span>${en ? "Generate Commit Message with AI" : "Viết lời commit bằng AI"}</span></button>
            </div>
            <div class="vb-card">
              <div class="vb-card-title">${en ? "Security Audit" : "Kiểm tra bảo mật"}</div>
              <div class="vb-grid-2">
                <button type="button" class="vb-btn" data-action="strixLocalSast">${svgIcon("check", 14)}<span>${en ? "Quick Scan (No AI)" : "Quét nhanh, không AI"}</span></button>
                <button type="button" class="vb-btn vb-btn-primary" data-action="strixCliScan">${svgIcon("bug", 14)}<span>${en ? "Deep Strix Scan" : "Quét sâu bằng Strix"}</span></button>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-top:2px;">
              <span class="vb-card-title">${en ? "Recommended Extensions" : "Extension gợi ý"}</span>
              <button type="button" class="vb-btn-sm" data-action="installPack">${en ? "Install Missing" : "Cài phần còn thiếu"}</button>
            </div>
            ${ecoRows}`;
}
