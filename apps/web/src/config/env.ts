import { PREVIEW_NAV_SCRIPT_CSP_HASH } from "@vibecode/studio-ui";

export interface Env {
  ASSETS?: Fetcher;
  DB?: D1Database;
  SITES_KV?: KVNamespace;
  SITES_R2?: R2Bucket;

  HOST_ROLE?: "studio-only" | "sdk-only" | "hybrid" | string;
  ACCOUNT_ISSUER?: string;
  OAUTH_CLIENT_ID?: string;
  SDK_API_ORIGIN?: string;
  STUDIO_HOSTS?: string;
  API_HOSTS?: string;
  WILDCARD_ROOT_DOMAIN?: string;
  DEV_AUTH_MOCK?: string;
  SITE_TTL_HOURS?: string;
  MAX_SITES_PER_USER?: string;
}

export const DEFAULT_SITE_TTL_HOURS = 48;
export const DEFAULT_MAX_SITES_PER_USER = 3;

export function resolveSiteTtlHours(env: Env): number {
  const raw = env.SITE_TTL_HOURS?.trim();
  if (!raw) return DEFAULT_SITE_TTL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_SITE_TTL_HOURS;
  if (parsed === 0) return 0;
  return parsed;
}

export function resolveMaxSitesPerUser(env: Env): number {
  const raw = env.MAX_SITES_PER_USER?.trim();
  if (!raw) return DEFAULT_MAX_SITES_PER_USER;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) return DEFAULT_MAX_SITES_PER_USER;
  return parsed;
}

export type HostClassification =
  | { kind: "studio" }
  | { kind: "api-host" }
  | { kind: "user-site"; subdomain: string };

export const DEFAULT_STUDIO_HOSTS = [
  "vibecode.t4vn.com",
  "t4vn.com",
  "www.t4vn.com",
];

export const DEFAULT_API_HOSTS = ["api.sdk.io.vn"];

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1";
}

export function getStudioHostSet(env: Env): Set<string> {
  return new Set(
    (env.STUDIO_HOSTS ?? DEFAULT_STUDIO_HOSTS.join(","))
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function getApiHostSet(env: Env): Set<string> {
  return new Set(
    (env.API_HOSTS ?? DEFAULT_API_HOSTS.join(","))
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAllowedStudioOrigin(
  originHeader: string,
  requestUrl: string,
  env: Env,
): boolean {
  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  const originHostname = originUrl.hostname.toLowerCase();
  const requestHostname = new URL(requestUrl).hostname.toLowerCase();

  if (isLocalHostname(originHostname)) {
    return isLocalHostname(requestHostname);
  }

  if (originUrl.protocol !== "https:") {
    return false;
  }

  if (originHostname === requestHostname && !originHostname.endsWith(".sdk.io.vn")) {
    return true;
  }

  return getStudioHostSet(env).has(originHostname);
}

export function classifyHost(requestUrl: string | URL, env: Env): HostClassification {
  const url = typeof requestUrl === "string" ? new URL(requestUrl) : requestUrl;
  const hostname = url.hostname.toLowerCase();

  if (isLocalHostname(hostname)) {
    if (env.HOST_ROLE !== "studio-only") {
      const previewSub = url.searchParams.get("__site")?.trim().toLowerCase();
      if (previewSub) {
        return { kind: "user-site", subdomain: previewSub };
      }
    }
    return { kind: "studio" };
  }

  if (env.HOST_ROLE === "studio-only") {
    return { kind: "studio" };
  }

  if (getApiHostSet(env).has(hostname)) {
    return { kind: "api-host" };
  }

  if (getStudioHostSet(env).has(hostname)) {
    return { kind: "studio" };
  }

  const rootDomain = (env.WILDCARD_ROOT_DOMAIN ?? "sdk.io.vn").trim().toLowerCase();
  const suffix = `.${rootDomain}`;
  if (hostname.endsWith(suffix)) {
    const sub = hostname.slice(0, -suffix.length);
    if (sub && !sub.includes(".") && sub !== "studio" && sub !== "www" && sub !== "api") {
      return { kind: "user-site", subdomain: sub };
    }
  }

  return { kind: "studio" };
}

export function studioSecurityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self' ${PREVIEW_NAV_SCRIPT_CSP_HASH}`,
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data: blob:",
      "connect-src 'self' https://api.sdk.io.vn https://account.t4vn.com https://api.openai.com https://generativelanguage.googleapis.com https://api.anthropic.com https://openrouter.ai https://api.vercel.com http://localhost:* http://127.0.0.1:*",
      "frame-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}
