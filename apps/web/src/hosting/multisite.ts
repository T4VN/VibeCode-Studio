import type { DeployFile } from "@vibecode/deployers";
import {
  isLocalHostname,
  resolveMaxSitesPerUser,
  resolveSiteTtlHours,
  type Env,
} from "../config/env.ts";
import { appendAttributionBannerHtml } from "../guardrails/moderation.ts";

export interface SiteRecord {
  id: string;
  owner_id: string;
  subdomain: string;
  project_name: string;
  current_revision: number;
  status: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export function computeSiteExpiresAt(
  env: Env,
  nowMs = Date.now(),
): { ttlHours: number; expiresAt: string | null; kvExpirationTtlSeconds: number | undefined } {
  const ttlHours = resolveSiteTtlHours(env);
  if (ttlHours <= 0) {
    return { ttlHours: 0, expiresAt: null, kvExpirationTtlSeconds: undefined };
  }
  const expiresAt = new Date(nowMs + ttlHours * 3600 * 1000).toISOString();
  const kvExpirationTtlSeconds = Math.max(60, Math.ceil(ttlHours * 3600));
  return { ttlHours, expiresAt, kvExpirationTtlSeconds };
}

export function isSiteExpired(
  site: Pick<SiteRecord, "status" | "expires_at">,
  env: Env,
  nowMs = Date.now(),
): boolean {
  if (site.status === "expired") return true;
  if (resolveSiteTtlHours(env) <= 0) return false;
  if (!site.expires_at) return false;
  const expMs = Date.parse(site.expires_at);
  return Number.isFinite(expMs) && expMs <= nowMs;
}

interface MemoryBlob {
  content: string;
  contentType: string;
}

const memorySites = new Map<string, SiteRecord>();
const memoryBlobs = new Map<string, MemoryBlob>();
const memoryReports: Array<{ id: string; subdomain: string; reason: string; created_at: string }> = [];

type CachedRouteEntry =
  | { status: "active"; revision: number; expiresAtMs: number | null; cachedUntilMs: number }
  | { status: "expired" | "not-found"; cachedUntilMs: number };

const MAX_ROUTE_CACHE_ENTRIES = 512;
const ACTIVE_ROUTE_CACHE_TTL_MS = 30_000;
const NEGATIVE_ROUTE_CACHE_TTL_MS = 60_000;
const routeMemoryCache = new Map<string, CachedRouteEntry>();

function setRouteMemoryCache(subdomain: string, entry: CachedRouteEntry): void {
  if (routeMemoryCache.size >= MAX_ROUTE_CACHE_ENTRIES && !routeMemoryCache.has(subdomain)) {
    const oldestKey = routeMemoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      routeMemoryCache.delete(oldestKey);
    }
  }
  routeMemoryCache.set(subdomain, entry);
}

function getDefaultEdgeCache(): Cache | null {
  return (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null;
}

function buildEdgeCacheKey(subdomain: string, pathname: string): Request {
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return new Request(`https://${subdomain}.edge-cache.internal${cleanPath}`, { method: "GET" });
}

async function purgeEdgeCacheForSubdomain(subdomain: string): Promise<void> {
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  await Promise.all([
    edgeCache.delete(buildEdgeCacheKey(subdomain, "/")),
    edgeCache.delete(buildEdgeCacheKey(subdomain, "/index.html")),
  ]);
}

export function clearInMemoryHostingStore(): void {
  memorySites.clear();
  memoryBlobs.clear();
  memoryReports.length = 0;
  routeMemoryCache.clear();
}

export function normalizeAssetPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^\/+/g, "")
    .replace(/^\.\//g, "");
}

export function guessContentType(path: string, explicit?: string): string {
  if (explicit) {
    return explicit;
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (lower.endsWith(".xml")) return "application/xml; charset=utf-8";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

export function buildPublishedSiteUrl(
  subdomain: string,
  env: Env,
  requestUrl?: string,
): string {
  if (requestUrl) {
    const parsed = new URL(requestUrl);
    if (isLocalHostname(parsed.hostname)) {
      return `${parsed.origin}/?__site=${encodeURIComponent(subdomain)}`;
    }
  }
  const rootDomain = (env.WILDCARD_ROOT_DOMAIN ?? "sdk.io.vn").trim().toLowerCase();
  return `https://${subdomain}.${rootDomain}`;
}

export async function getSiteBySubdomain(
  env: Env,
  subdomain: string,
): Promise<SiteRecord | null> {
  if (env.DB) {
    const row = await env.DB.prepare(
      "SELECT id, owner_id, subdomain, project_name, current_revision, status, expires_at, created_at, updated_at FROM sites WHERE subdomain = ? LIMIT 1",
    )
      .bind(subdomain)
      .first<SiteRecord>();
    return row ?? null;
  }
  return memorySites.get(subdomain) ?? null;
}

export async function listSitesByOwner(
  env: Env,
  ownerId: string,
  nowMs = Date.now(),
): Promise<SiteRecord[]> {
  if (env.DB) {
    const res = await env.DB.prepare(
      "SELECT id, owner_id, subdomain, project_name, current_revision, status, expires_at, created_at, updated_at FROM sites WHERE owner_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 50",
    )
      .bind(ownerId)
      .all<SiteRecord>();
    return (res.results ?? []).filter((s) => !isSiteExpired(s, env, nowMs));
  }

  return Array.from(memorySites.values()).filter(
    (s) => s.owner_id === ownerId && s.status === "active" && !isSiteExpired(s, env, nowMs),
  );
}

export type PublishSiteOutcome =
  | {
      ok: true;
      subdomain: string;
      revision: number;
      url: string;
      expiresAt: string | null;
      ttlHours: number;
    }
  | { ok: false; status: number; error: string };

async function clearSiteBlobs(env: Env, subdomain: string, revision?: number): Promise<void> {
  const memPrefix = revision !== undefined ? `${subdomain}/${revision}/` : `${subdomain}/`;
  for (const key of Array.from(memoryBlobs.keys())) {
    if (key.startsWith(memPrefix)) {
      memoryBlobs.delete(key);
    }
  }
  if (env.SITES_R2?.list && env.SITES_R2?.delete) {
    const r2Prefix = revision !== undefined ? `sites/${subdomain}/rev/${revision}/` : `sites/${subdomain}/`;
    let cursor: string | undefined;
    do {
      const listed = await env.SITES_R2.list({ prefix: r2Prefix, cursor });
      const keys = listed.objects.map((o) => o.key);
      if (keys.length > 0) {
        await env.SITES_R2.delete(keys);
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  }
}

export async function publishSite(
  env: Env,
  input: {
    ownerId: string;
    ownerEmail?: string;
    subdomain: string;
    projectName: string;
    files: readonly DeployFile[];
    totalBytes: number;
    requestUrl?: string;
  },
  nowMs = Date.now(),
): Promise<PublishSiteOutcome> {
  const existing = await getSiteBySubdomain(env, input.subdomain);
  const existingExpired = existing ? isSiteExpired(existing, env, nowMs) : false;
  if (existing && existing.owner_id !== input.ownerId && !existingExpired) {
    return {
      ok: false,
      status: 403,
      error: `Forbidden: subdomain "${input.subdomain}" is already owned by another user.`,
    };
  }

  const maxSites = resolveMaxSitesPerUser(env);
  const isNewOrReclaimed = !existing || existing.owner_id !== input.ownerId || existingExpired;
  if (maxSites > 0 && isNewOrReclaimed) {
    const ownedActive = await listSitesByOwner(env, input.ownerId, nowMs);
    if (ownedActive.length >= maxSites) {
      return {
        ok: false,
        status: 429,
        error: `Site quota exceeded: maximum ${maxSites} active sites per account.`,
      };
    }
  }

  if (existingExpired) {
    await clearSiteBlobs(env, input.subdomain);
  }

  const nowIso = new Date(nowMs).toISOString();
  const { ttlHours, expiresAt, kvExpirationTtlSeconds } = computeSiteExpiresAt(env, nowMs);
  const siteId = existing?.id ?? crypto.randomUUID();
  const revision = existing && !existingExpired ? existing.current_revision + 1 : 1;

  // Store asset blobs in R2 (or in-memory fallback locally), pre-baking attribution HTML once
  for (const file of input.files) {
    const cleanPath = normalizeAssetPath(file.path);
    const contentType = guessContentType(cleanPath, file.contentType);
    const lowerPath = cleanPath.toLowerCase();
    const isHtml =
      contentType.toLowerCase().includes("text/html") ||
      lowerPath.endsWith(".html") ||
      lowerPath.endsWith(".htm");
    const storedContent = isHtml
      ? appendAttributionBannerHtml(file.content, input.subdomain)
      : file.content;
    if (env.SITES_R2) {
      await env.SITES_R2.put(`sites/${input.subdomain}/rev/${revision}/${cleanPath}`, storedContent, {
        httpMetadata: {
          contentType,
          cacheControl: "public, max-age=300",
        },
      });
    } else {
      memoryBlobs.set(`${input.subdomain}/${revision}/${cleanPath}`, {
        content: storedContent,
        contentType,
      });
    }
  }

  if (existing && !existingExpired && existing.current_revision !== revision) {
    await clearSiteBlobs(env, input.subdomain, existing.current_revision);
  }

  // Single KV write per publish to preserve Free Tier 1,000 writes/day
  if (env.SITES_KV) {
    await env.SITES_KV.put(
      `route:${input.subdomain}`,
      JSON.stringify({
        revision,
        ownerId: input.ownerId,
        projectName: input.projectName,
        status: "active",
        expiresAt,
      }),
      kvExpirationTtlSeconds ? { expirationTtl: kvExpirationTtlSeconds } : undefined,
    );
  }

  if (env.DB) {
    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO users_profile (id, email, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET email = COALESCE(excluded.email, users_profile.email), updated_at = excluded.updated_at`,
      ).bind(input.ownerId, input.ownerEmail ?? null, nowIso),
    ];

    if (existing) {
      if (existingExpired) {
        statements.push(
          env.DB.prepare("DELETE FROM site_revisions WHERE site_id = ?").bind(siteId),
        );
      }
      statements.push(
        env.DB.prepare(
          "UPDATE sites SET owner_id = ?, project_name = ?, current_revision = ?, status = 'active', expires_at = ?, updated_at = ? WHERE id = ?",
        ).bind(input.ownerId, input.projectName, revision, expiresAt, nowIso, siteId),
      );
    } else {
      statements.push(
        env.DB.prepare(
          "INSERT INTO sites (id, owner_id, subdomain, project_name, current_revision, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)",
        ).bind(
          siteId,
          input.ownerId,
          input.subdomain,
          input.projectName,
          revision,
          expiresAt,
          nowIso,
          nowIso,
        ),
      );
    }

    statements.push(
      env.DB.prepare(
        "INSERT INTO site_revisions (id, site_id, revision, file_count, total_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), siteId, revision, input.files.length, input.totalBytes, nowIso),
    );

    await env.DB.batch(statements);
  } else {
    memorySites.set(input.subdomain, {
      id: siteId,
      owner_id: input.ownerId,
      subdomain: input.subdomain,
      project_name: input.projectName,
      current_revision: revision,
      status: "active",
      expires_at: expiresAt,
      created_at: existing && !existingExpired ? existing.created_at : nowIso,
      updated_at: nowIso,
    });
  }

  routeMemoryCache.delete(input.subdomain);
  await purgeEdgeCacheForSubdomain(input.subdomain);

  return {
    ok: true,
    subdomain: input.subdomain,
    revision,
    url: buildPublishedSiteUrl(input.subdomain, env, input.requestUrl),
    expiresAt,
    ttlHours,
  };
}

export async function deleteSite(
  env: Env,
  ownerId: string,
  subdomain: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const existing = await getSiteBySubdomain(env, subdomain);
  if (!existing) {
    return { ok: false, status: 404, error: `Site "${subdomain}" not found.` };
  }
  if (existing.owner_id !== ownerId) {
    return { ok: false, status: 403, error: "Forbidden: you do not own this site." };
  }

  if (env.SITES_KV) {
    await env.SITES_KV.delete(`route:${subdomain}`);
  }
  if (env.DB) {
    await env.DB.prepare("DELETE FROM sites WHERE id = ?").bind(existing.id).run();
  } else {
    memorySites.delete(subdomain);
  }

  routeMemoryCache.delete(subdomain);
  await purgeEdgeCacheForSubdomain(subdomain);

  return { ok: true };
}

type RouteResolution =
  | { status: "active"; revision: number; expiresAtMs: number | null }
  | { status: "expired" }
  | { status: "not-found" };

async function resolveActiveRevision(
  env: Env,
  subdomain: string,
  nowMs = Date.now(),
): Promise<RouteResolution> {
  const memEntry = routeMemoryCache.get(subdomain);
  if (memEntry) {
    if (memEntry.status === "active") {
      if (memEntry.expiresAtMs !== null && memEntry.expiresAtMs <= nowMs) {
        setRouteMemoryCache(subdomain, {
          status: "expired",
          cachedUntilMs: nowMs + NEGATIVE_ROUTE_CACHE_TTL_MS,
        });
        return { status: "expired" };
      }
      if (nowMs < memEntry.cachedUntilMs) {
        return {
          status: "active",
          revision: memEntry.revision,
          expiresAtMs: memEntry.expiresAtMs,
        };
      }
    } else if (nowMs < memEntry.cachedUntilMs) {
      return { status: memEntry.status };
    }
  }

  if (env.SITES_KV) {
    const cached = await env.SITES_KV.get(`route:${subdomain}`);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as {
          revision?: number;
          status?: string;
          expiresAt?: string | null;
        };
        if (
          isSiteExpired(
            { status: parsed.status ?? "active", expires_at: parsed.expiresAt ?? null },
            env,
            nowMs,
          )
        ) {
          setRouteMemoryCache(subdomain, {
            status: "expired",
            cachedUntilMs: nowMs + NEGATIVE_ROUTE_CACHE_TTL_MS,
          });
          return { status: "expired" };
        }
        if (parsed.status !== "suspended" && typeof parsed.revision === "number") {
          const parsedExpMs = parsed.expiresAt ? Date.parse(parsed.expiresAt) : NaN;
          const expiresAtMs =
            resolveSiteTtlHours(env) > 0 && Number.isFinite(parsedExpMs) ? parsedExpMs : null;
          setRouteMemoryCache(subdomain, {
            status: "active",
            revision: parsed.revision,
            expiresAtMs,
            cachedUntilMs: nowMs + ACTIVE_ROUTE_CACHE_TTL_MS,
          });
          return { status: "active", revision: parsed.revision, expiresAtMs };
        }
      } catch {
        // Fall through to D1
      }
    }
  }

  const site = await getSiteBySubdomain(env, subdomain);
  if (!site) {
    setRouteMemoryCache(subdomain, {
      status: "not-found",
      cachedUntilMs: nowMs + NEGATIVE_ROUTE_CACHE_TTL_MS,
    });
    return { status: "not-found" };
  }
  if (isSiteExpired(site, env, nowMs)) {
    setRouteMemoryCache(subdomain, {
      status: "expired",
      cachedUntilMs: nowMs + NEGATIVE_ROUTE_CACHE_TTL_MS,
    });
    return { status: "expired" };
  }
  if (site.status !== "active") {
    setRouteMemoryCache(subdomain, {
      status: "not-found",
      cachedUntilMs: nowMs + NEGATIVE_ROUTE_CACHE_TTL_MS,
    });
    return { status: "not-found" };
  }
  const siteExpMs = site.expires_at ? Date.parse(site.expires_at) : NaN;
  const expiresAtMs =
    resolveSiteTtlHours(env) > 0 && Number.isFinite(siteExpMs) ? siteExpMs : null;
  setRouteMemoryCache(subdomain, {
    status: "active",
    revision: site.current_revision,
    expiresAtMs,
    cachedUntilMs: nowMs + ACTIVE_ROUTE_CACHE_TTL_MS,
  });
  return { status: "active", revision: site.current_revision, expiresAtMs };
}

async function fetchSiteBlob(
  env: Env,
  subdomain: string,
  revision: number,
  assetPath: string,
): Promise<Response | null> {
  if (env.SITES_R2) {
    const obj = await env.SITES_R2.get(`sites/${subdomain}/rev/${revision}/${assetPath}`);
    if (!obj) {
      return null;
    }
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", guessContentType(assetPath));
    }
    return new Response(obj.body, { status: 200, headers });
  }

  const mem = memoryBlobs.get(`${subdomain}/${revision}/${assetPath}`);
  if (!mem) {
    return null;
  }
  return new Response(mem.content, {
    status: 200,
    headers: {
      "Content-Type": mem.contentType,
      "Cache-Control": "public, max-age=300",
    },
  });
}

function buildExpiredSiteHtml(subdomain: string, ttlHours: number): string {
  const safeSub = subdomain.replace(/[^a-z0-9-]/gi, "");
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Site Expired (410 Gone) — ${safeSub}</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#0f172a; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { max-width:520px; background:#1e293b; border:1px solid #334155; border-radius:12px; padding:28px; box-shadow:0 20px 40px rgba(0,0,0,0.4); }
    h1 { margin:0 0 12px; font-size:20px; color:#f8fafc; }
    p { margin:0 0 12px; line-height:1.6; font-size:14px; color:#cbd5e1; }
    a { display:inline-block; margin-top:8px; padding:10px 16px; border-radius:8px; background:#2563eb; color:#fff; text-decoration:none; font-weight:600; font-size:14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>410 Gone — Website đã hết hạn (${ttlHours}h)</h1>
    <p>Trang <strong>${safeSub}</strong> đã tự động hết hạn sau ${ttlHours} giờ lưu trữ miễn phí để bảo vệ tài nguyên chung.</p>
    <p>This preview site has expired after ${ttlHours}h. Republish anytime from CF-ViCode / Vibecode Studio.</p>
    <a href="https://vibecode.t4vn.com">Mở Vibecode Studio (CF-ViCode)</a>
  </div>
</body>
</html>`;
}

function withDefensiveSiteHeaders(res: Response, extra?: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Content-Security-Policy", "frame-ancestors 'self'");
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export async function serveUserSiteRequest(
  request: Request,
  env: Env,
  subdomain: string,
  nowMs = Date.now(),
  ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const useEdgeCache =
    (method === "GET" || method === "HEAD") && !isLocalHostname(url.hostname);
  const edgeCache = useEdgeCache ? getDefaultEdgeCache() : null;
  const cacheKey = edgeCache ? buildEdgeCacheKey(subdomain, url.pathname) : null;

  if (edgeCache && cacheKey) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      const expHeader = cached.headers.get("X-Vibecode-Expires-At");
      const expMs = expHeader ? Date.parse(expHeader) : NaN;
      if (!expHeader || (Number.isFinite(expMs) && expMs > nowMs)) {
        return cached;
      }
    }
  }

  const rawPath = url.pathname.replace(/^\/+|\/+$/g, "");
  const route = await resolveActiveRevision(env, subdomain, nowMs);

  if (route.status === "expired") {
    const ttlHours = resolveSiteTtlHours(env);
    const isHtmlPath = !rawPath || rawPath.endsWith(".html") || !rawPath.includes(".");
    return withDefensiveSiteHeaders(
      new Response(
        isHtmlPath
          ? buildExpiredSiteHtml(subdomain, ttlHours)
          : `Site "${subdomain}" expired after ${ttlHours}h (410 Gone).`,
        {
          status: 410,
          headers: {
            "Content-Type": isHtmlPath ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        },
      ),
    );
  }

  if (route.status === "not-found") {
    const notFoundRes = withDefensiveSiteHeaders(
      new Response(`Site "${subdomain}" not found.`, {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=30, s-maxage=60",
        },
      }),
    );
    if (edgeCache && cacheKey && method === "GET") {
      const putPromise = edgeCache.put(cacheKey, notFoundRes.clone());
      if (ctx) ctx.waitUntil(putPromise);
      else await putPromise;
    }
    return notFoundRes;
  }

  const lastSeg = rawPath.split("/").pop() ?? "";
  const candidates = !rawPath
    ? ["index.html"]
    : !lastSeg.includes(".")
      ? [`${rawPath}.html`, `${rawPath}/index.html`, rawPath]
      : [rawPath];

  for (const candidate of candidates) {
    const res = await fetchSiteBlob(env, subdomain, route.revision, candidate);
    if (res) {
      const remainingSec =
        route.expiresAtMs !== null
          ? Math.max(0, Math.floor((route.expiresAtMs - nowMs) / 1000))
          : 300;
      const sMaxAge = Math.min(300, remainingSec);
      const extraHeaders: Record<string, string> = {
        "Cache-Control": `public, max-age=60, s-maxage=${sMaxAge}`,
      };
      if (route.expiresAtMs !== null) {
        extraHeaders["X-Vibecode-Expires-At"] = new Date(route.expiresAtMs).toISOString();
      }
      const outRes = withDefensiveSiteHeaders(res, extraHeaders);
      if (edgeCache && cacheKey && method === "GET" && sMaxAge > 0) {
        const putPromise = edgeCache.put(cacheKey, outRes.clone());
        if (ctx) ctx.waitUntil(putPromise);
        else await putPromise;
      }
      return outRes;
    }
  }

  const missingAssetRes = withDefensiveSiteHeaders(
    new Response("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=30, s-maxage=60",
      },
    }),
  );
  if (edgeCache && cacheKey && method === "GET") {
    const putPromise = edgeCache.put(cacheKey, missingAssetRes.clone());
    if (ctx) ctx.waitUntil(putPromise);
    else await putPromise;
  }
  return missingAssetRes;
}

export async function purgeExpiredSites(
  env: Env,
  nowMs = Date.now(),
): Promise<{ purged: number; tombstonesDeleted: number }> {
  const nowIso = new Date(nowMs).toISOString();
  const sevenDaysAgoMs = nowMs - 7 * 24 * 3600 * 1000;
  const sevenDaysAgoIso = new Date(sevenDaysAgoMs).toISOString();
  const ttlActive = resolveSiteTtlHours(env) > 0;
  let purged = 0;
  let tombstonesDeleted = 0;

  if (env.DB) {
    const expiredRes = await env.DB.prepare(
      "SELECT id, subdomain, expires_at FROM sites WHERE status != 'expired' AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 200",
    )
      .bind(nowIso)
      .all<{ id: string; subdomain: string; expires_at: string | null }>();

    const oldRes = await env.DB.prepare(
      "SELECT id FROM sites WHERE status = 'expired' AND updated_at <= ? LIMIT 200",
    )
      .bind(sevenDaysAgoIso)
      .all<{ id: string }>();

    const dbStatements: D1PreparedStatement[] = [];
    for (const row of expiredRes.results ?? []) {
      const autoEvictedByKvTtl = row.expires_at !== null && ttlActive;
      if (env.SITES_KV && !autoEvictedByKvTtl) {
        await env.SITES_KV.delete(`route:${row.subdomain}`);
      }
      routeMemoryCache.delete(row.subdomain);
      await clearSiteBlobs(env, row.subdomain);
      dbStatements.push(
        env.DB.prepare("DELETE FROM site_revisions WHERE site_id = ?").bind(row.id),
        env.DB.prepare("UPDATE sites SET status = 'expired', updated_at = ? WHERE id = ?").bind(
          nowIso,
          row.id,
        ),
      );
      purged += 1;
    }

    for (const row of oldRes.results ?? []) {
      dbStatements.push(env.DB.prepare("DELETE FROM sites WHERE id = ?").bind(row.id));
      tombstonesDeleted += 1;
    }

    if (dbStatements.length > 0) {
      await env.DB.batch(dbStatements);
    }
  } else {
    for (const [sub, site] of Array.from(memorySites.entries())) {
      if (site.status !== "expired" && isSiteExpired(site, env, nowMs)) {
        const autoEvictedByKvTtl = site.expires_at !== null && ttlActive;
        if (env.SITES_KV && !autoEvictedByKvTtl) {
          await env.SITES_KV.delete(`route:${sub}`);
        }
        routeMemoryCache.delete(sub);
        await clearSiteBlobs(env, sub);
        site.status = "expired";
        site.updated_at = nowIso;
        purged += 1;
      } else if (site.status === "expired") {
        const updMs = Date.parse(site.updated_at);
        if (Number.isFinite(updMs) && updMs <= sevenDaysAgoMs) {
          memorySites.delete(sub);
          tombstonesDeleted += 1;
        }
      }
    }
  }

  return { purged, tombstonesDeleted };
}

export async function recordAbuseReport(
  env: Env,
  subdomain: string,
  reason: string,
  reporterIp: string | null,
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  if (env.DB) {
    await env.DB.prepare(
      "INSERT INTO abuse_reports (id, subdomain, reason, reporter_ip, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(id, subdomain, reason, reporterIp, nowIso)
      .run();
  } else {
    memoryReports.push({ id, subdomain, reason, created_at: nowIso });
  }

  return { id };
}
