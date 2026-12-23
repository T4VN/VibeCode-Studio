import type { VirtualFile } from "../types.ts";
import { renderStudioLogo } from "./brand.ts";
import { escapeHtml } from "./markdown.ts";

export function formatRemainingTtlBadge(expiresAt?: string | null): string {
  if (!expiresAt) return "";
  const ms = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "Hết hạn";
  const totalMinutes = Math.ceil(ms / 60000);
  if (totalMinutes < 60) return `Còn ${totalMinutes}p`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `Còn ${hours}h${mins}p` : `Còn ${hours}h`;
}

export function extractBrandAccentFromFiles(
  files: ReadonlyArray<{ path: string; content: string }>,
): string {
  const cssFile = files.find((f) => f.path === "styles.css" || f.path.endsWith("/styles.css"));
  const match = cssFile?.content.match(/--accent:\s*(#[0-9a-fA-F]{6})/i);
  return match ? match[1] : "#2f81f7";
}

export function renderMenuDropdown(
  id: string,
  label: string,
  openMenu: string | null,
  items: ReadonlyArray<{ label: string; kbd: string; action: string }>,
): string {
  return `<div class="vsc-menu-wrap">
      <button type="button" class="vsc-menu-btn ${openMenu === id ? "open" : ""}" data-menu="${id}">${escapeHtml(label)}</button>
      ${
        openMenu === id
          ? `<div class="vsc-menu-dropdown">
              ${items
                .map(
                  (it) => `<button type="button" class="vsc-menu-item" data-menu-action="${it.action}">
                    <span>${escapeHtml(it.label)}</span>
                    ${it.kbd ? `<span class="vsc-menu-kbd">${escapeHtml(it.kbd)}</span>` : ""}
                  </button>`,
                )
                .join("")}
            </div>`
          : ""
      }
    </div>`;
}

export function renderCommandPaletteOverlay(
  mode: "files" | "commands",
  query: string,
  files: readonly VirtualFile[],
  activeIndex: number,
): string {
  const q = query.trim().toLowerCase();
  const commands = [
    { label: "> View: Toggle Sidebar", action: "toggle-sidebar" },
    { label: "> View: Toggle Bottom Panel", action: "toggle-bottom" },
    { label: "> View: Toggle AI Assistant", action: "toggle-ai" },
    { label: "> Preferences: Toggle Dark / Light Modern", action: "toggle-theme" },
    { label: "> Preferences: Open Settings (AI & Editor)", action: "open-settings" },
    { label: "> Deploy: Publish to *.sdk.io.vn", action: "open-deploy" },
    { label: "> Audit: SEO & Pháp lý VN", action: "open-audit" },
  ];

  const itemsHtml =
    mode === "files"
      ? files
          .filter((f) => !q || f.path.toLowerCase().includes(q))
          .slice(0, 20)
          .map(
            (f, idx) => `<button type="button" class="vsc-palette-item ${idx === activeIndex ? "active" : ""}" data-palette-file="${escapeHtml(f.path)}">
              <span>${escapeHtml(f.path)}</span>
            </button>`,
          )
          .join("")
      : commands
          .filter((c) => !q || c.label.toLowerCase().includes(q))
          .map(
            (c, idx) => `<button type="button" class="vsc-palette-item ${idx === activeIndex ? "active" : ""}" data-palette-cmd="${c.action}">
              <span>${escapeHtml(c.label)}</span>
            </button>`,
          )
          .join("");

  return `<div class="vsc-overlay">
    <div class="vsc-palette">
      <div style="padding:.5rem;border-bottom:1px solid var(--vsc-border);">
        <input class="vsc-input" id="vsc-palette-input" value="${escapeHtml(query)}" placeholder="${mode === "files" ? "Go to file..." : "Type a command..."}" style="width:100%;" />
      </div>
      <div class="vsc-palette-list">${itemsHtml || `<div style="padding:.5rem;color:var(--vsc-muted);font-size:.78rem;">No matches.</div>`}</div>
    </div>
  </div>`;
}

export function renderSignInModalOverlay(accountOrigin: string, allowDevMock: boolean): string {
  return `<div class="vsc-gate" role="dialog" aria-modal="true" aria-labelledby="vs-gate-title">
    <div class="vsc-modal">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.75rem;">
        <div style="display:flex;align-items:center;gap:.65rem;">
          ${renderStudioLogo(34)}
          <div>
            <h2 id="vs-gate-title" style="margin:0;font-size:1.05rem;color:var(--vsc-text-bright);">Vibecode Studio Pro</h2>
            <div style="font-size:.75rem;color:var(--vsc-muted);">AI Web IDE trên Cloudflare Free Tier</div>
          </div>
        </div>
        <button type="button" class="vsc-btn-icon" id="vsc-close-signin-btn" aria-label="Close dialog" title="Close">&times;</button>
      </div>
      <ul style="margin:0 0 1rem;padding-left:1.2rem;color:var(--vsc-muted);font-size:.81rem;line-height:1.55;">
        <li>Xác thực tập trung qua <strong>${escapeHtml(accountOrigin)}</strong></li>
        <li>API Key AI lưu cục bộ trên trình duyệt (Zero-Backend BYOK)</li>
        <li>Monaco Editor, Live Preview &amp; Chuẩn SEO / Pháp lý VN 2025-2026</li>
      </ul>
      <div style="display:flex;flex-direction:column;gap:.5rem;">
        <button type="button" class="vsc-btn vsc-btn-primary" id="vs-sso-login-btn" style="padding:.48rem;">Đăng nhập bằng tài khoản T4VN</button>
        ${
          allowDevMock
            ? `<button type="button" class="vsc-btn" id="vs-dev-mock-btn" style="padding:.44rem;">Dùng thử nhanh trên máy (Local Dev)</button>`
            : ""
        }
      </div>
    </div>
  </div>`;
}
