import type { DeployFile } from "@vibecode/deployers";

export const MAX_SITE_FILES = 30;
export const MAX_SITE_FILE_BYTES = 1 * 1024 * 1024; // 1MB
export const MAX_SITE_TOTAL_BYTES = 3 * 1024 * 1024; // 3MB

const RESERVED_SUBDOMAINS = new Set([
  "studio",
  "www",
  "api",
  "admin",
  "root",
  "auth",
  "account",
  "login",
  "oauth",
  "mail",
  "smtp",
  "cdn",
  "static",
  "assets",
  "t4vn",
  "vibecode",
  "cloudflare",
  "vcb",
  "vietcombank",
  "techcombank",
  "bidv",
  "agribank",
  "mbbank",
  "vpbank",
  "acb",
  "sacombank",
  "momo",
  "zalopay",
  "vnpay",
  "chinhphu",
  "congan",
  "bocongan",
  "boct",
  "gov",
]);

const LEAKED_SECRET_PATTERNS: readonly RegExp[] = [
  /sk-proj-[A-Za-z0-9_-]{12,}/,
  /sk-ant-[A-Za-z0-9_-]{12,}/,
  /AIzaSy[A-Za-z0-9_-]{15,}/,
];

const BLOCKED_ABUSE_PATTERNS: readonly RegExp[] = [
  /\b(nhà cái|cá độ|nổ hũ|tài xỉu|lô đề|casino trực tuyến)\b/i,
  /\b(verify-bank|cap-nhat-cccd|trung-thuong-ngan-hang)\b/i,
];

export type SubdomainValidationResult =
  | { ok: true; subdomain: string }
  | { ok: false; error: string };

export function validateSubdomain(raw: string): SubdomainValidationResult {
  const subdomain = raw.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])?$/.test(subdomain)) {
    return {
      ok: false,
      error: "Subdomain must be 3-32 lowercase alphanumeric characters or hyphens.",
    };
  }
  if (RESERVED_SUBDOMAINS.has(subdomain)) {
    return {
      ok: false,
      error: `Subdomain "${subdomain}" is reserved and cannot be used.`,
    };
  }
  return { ok: true, subdomain };
}

export type SiteModerationResult =
  | { ok: true; totalBytes: number }
  | { ok: false; error: string };

export function moderateSiteFiles(files: readonly DeployFile[]): SiteModerationResult {
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, error: "At least one file is required to publish." };
  }
  if (files.length > MAX_SITE_FILES) {
    return { ok: false, error: `Site exceeds maximum of ${MAX_SITE_FILES} files.` };
  }

  const encoder = new TextEncoder();
  let totalBytes = 0;

  for (const file of files) {
    const rawPath = file.path ?? "";
    if (
      !rawPath ||
      rawPath.includes("..") ||
      rawPath.includes("\\") ||
      /[\x00-\x1f]/.test(rawPath) ||
      /%2e%2e/i.test(rawPath) ||
      /^[a-zA-Z]:/.test(rawPath) ||
      /(?:^|\/)(?:\.git(?:\/|$)|\.env(?:\.|$)|\.dev\.vars$)/i.test(rawPath.replace(/^\/+/, ""))
    ) {
      return { ok: false, error: `Invalid file path "${file.path}".` };
    }
    const byteLength = encoder.encode(file.content ?? "").byteLength;
    if (byteLength > MAX_SITE_FILE_BYTES) {
      return {
        ok: false,
        error: `File "${file.path}" exceeds 1MB limit (${byteLength} bytes).`,
      };
    }
    totalBytes += byteLength;
    if (totalBytes > MAX_SITE_TOTAL_BYTES) {
      return { ok: false, error: "Total site bundle exceeds 3MB limit." };
    }

    for (const pattern of LEAKED_SECRET_PATTERNS) {
      if (pattern.test(file.content)) {
        return {
          ok: false,
          error: `Blocked publish: potential API key detected in "${file.path}".`,
        };
      }
    }

    for (const pattern of BLOCKED_ABUSE_PATTERNS) {
      if (pattern.test(file.content)) {
        return {
          ok: false,
          error: `Blocked publish: prohibited phishing/gambling content detected in "${file.path}".`,
        };
      }
    }
  }

  return { ok: true, totalBytes };
}

export function appendAttributionBannerHtml(
  html: string,
  subdomain: string,
  studioUrl = "https://t4vn.com",
): string {
  if (html.includes('data-vibecode-attribution="true"')) {
    return html;
  }
  const safeStudioUrl = studioUrl.replace(/"/g, "&quot;");
  const safeSubdomain = subdomain.replace(/[<>"&]/g, "");
  const banner = `<footer data-vibecode-attribution="true" style="margin-top:2rem;padding:.75rem 1rem;border-top:1px solid #e5e7eb;font-family:system-ui,sans-serif;font-size:.8125rem;color:#4b5563;text-align:center;background:#f9fafb;">Tạo bởi <a href="${safeStudioUrl}" rel="noopener noreferrer" style="color:#155a97;font-weight:600;">Vibecode Studio (${safeStudioUrl})</a> — <a href="${safeStudioUrl}/?report=${encodeURIComponent(safeSubdomain)}" rel="noopener noreferrer" style="color:#b91c1c;">Báo cáo vi phạm</a></footer>`;
  const bodyCloseIdx = html.lastIndexOf("</body>");
  return bodyCloseIdx >= 0
    ? `${html.slice(0, bodyCloseIdx)}${banner}${html.slice(bodyCloseIdx)}`
    : `${html}${banner}`;
}

export function injectAttributionBanner(
  response: Response,
  subdomain: string,
  studioUrl = "https://t4vn.com",
): Response {
  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("Content-Length");

  const transform = new TransformStream<Uint8Array, Uint8Array>();
  const writer = transform.writable.getWriter();

  (async () => {
    const encoder = new TextEncoder();
    const html = await response.text();
    const updated = appendAttributionBannerHtml(html, subdomain, studioUrl);
    await writer.write(encoder.encode(updated));
    await writer.close();
  })().catch(() => {
    writer.abort().catch(() => {});
  });

  return new Response(transform.readable, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
