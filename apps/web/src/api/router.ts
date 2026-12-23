import type { DeployFile } from "@vibecode/deployers";
import {
  authenticateBearerRequest,
  createDevMockToken,
  handleTokenProxy,
} from "../auth/verify-t4vn.ts";
import {
  isAllowedStudioOrigin,
  isLocalHostname,
  resolveSiteTtlHours,
  type Env,
} from "../config/env.ts";
import { moderateSiteFiles, validateSubdomain } from "../guardrails/moderation.ts";
import {
  buildPublishedSiteUrl,
  deleteSite,
  listSitesByOwner,
  publishSite,
  recordAbuseReport,
} from "../hosting/multisite.ts";

const apiRateLimits = new Map<string, number[]>();

export function clearApiRateLimits(): void {
  apiRateLimits.clear();
}

export function checkApiRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now(),
): boolean {
  const cutoff = nowMs - windowMs;
  const history = (apiRateLimits.get(key) ?? []).filter((t) => t > cutoff);
  if (history.length >= maxRequests) {
    apiRateLimits.set(key, history);
    return false;
  }
  history.push(nowMs);
  apiRateLimits.set(key, history);
  return true;
}

function applyCorsHeaders(
  response: Response,
  originHeader: string | null,
  allowedOrigin: boolean,
): Response {
  if (!originHeader || !allowedOrigin) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", originHeader);
  headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
  headers.set("Access-Control-Max-Age", "600");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function routeApiRequest(
  request: Request,
  env: Env,
  jwksFetcher: typeof fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  if (method === "GET" && pathname === "/api/health") {
    return Response.json({
      status: "ok",
      service: "vibecode-studio-web",
      hostRole: env.HOST_ROLE ?? "hybrid",
      siteTtlHours: resolveSiteTtlHours(env),
      timestamp: new Date().toISOString(),
    });
  }

  if (method === "GET" && pathname === "/api/auth/config") {
    return Response.json(
      {
        issuer: env.ACCOUNT_ISSUER ?? "https://account.t4vn.com",
        clientId: env.OAUTH_CLIENT_ID ?? "vibecode-web",
        devMockEnabled: env.DEV_AUTH_MOCK === "1" && isLocalHostname(url.hostname),
        siteTtlHours: resolveSiteTtlHours(env),
      },
      {
        headers: {
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
        },
      },
    );
  }

  if (method === "POST" && pathname === "/api/auth/token") {
    return handleTokenProxy(request, env, jwksFetcher);
  }

  if (method === "POST" && pathname === "/api/auth/dev-mock") {
    if (env.DEV_AUTH_MOCK !== "1" || !isLocalHostname(url.hostname)) {
      return Response.json(
        { error: "DEV_AUTH_MOCK is disabled outside localhost." },
        { status: 403 },
      );
    }

    let body: { email?: string; sub?: string; name?: string } = {};
    try {
      body = (await request.json()) as { email?: string; sub?: string; name?: string };
    } catch {
      // Allow empty body with defaults
    }

    const email = body.email?.trim() || "dev@localhost";
    const sub = body.sub?.trim() || "dev-local-user";
    const name = body.name?.trim() || "Local Developer";
    const accessToken = createDevMockToken({ sub, email, name });

    return Response.json({
      access_token: accessToken,
      token_type: "Bearer",
      user: { sub, email, name },
    });
  }

  if (pathname === "/api/sites" && method === "GET") {
    const claims = await authenticateBearerRequest(request, env, jwksFetcher);
    if (!claims) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const sites = (await listSitesByOwner(env, claims.sub)).map((site) => ({
      ...site,
      url: buildPublishedSiteUrl(site.subdomain, env, request.url),
    }));
    return Response.json({ sites, ttlHours: resolveSiteTtlHours(env) });
  }

  if (pathname === "/api/sites" && method === "POST") {
    const claims = await authenticateBearerRequest(request, env, jwksFetcher);
    if (!claims) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!checkApiRateLimit(`sites:${claims.sub}`, 20, 10 * 60 * 1000)) {
      return Response.json(
        { error: "Rate limit exceeded: max 20 publishes per 10 minutes." },
        { status: 429 },
      );
    }

    let body: { subdomain?: string; projectName?: string; files?: DeployFile[] };
    try {
      body = (await request.json()) as {
        subdomain?: string;
        projectName?: string;
        files?: DeployFile[];
      };
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const subCheck = validateSubdomain(body.subdomain ?? "");
    if (!subCheck.ok) {
      return Response.json({ error: subCheck.error }, { status: 400 });
    }

    const files = Array.isArray(body.files) ? body.files : [];
    const modCheck = moderateSiteFiles(files);
    if (!modCheck.ok) {
      return Response.json({ error: modCheck.error }, { status: 400 });
    }

    const projectName = (body.projectName ?? subCheck.subdomain).trim() || subCheck.subdomain;
    const outcome = await publishSite(env, {
      ownerId: claims.sub,
      ownerEmail: claims.email,
      subdomain: subCheck.subdomain,
      projectName,
      files,
      totalBytes: modCheck.totalBytes,
      requestUrl: request.url,
    });

    if (!outcome.ok) {
      return Response.json({ error: outcome.error }, { status: outcome.status });
    }

    return Response.json({
      ok: true,
      subdomain: outcome.subdomain,
      url: outcome.url,
      revision: outcome.revision,
      expiresAt: outcome.expiresAt,
      ttlHours: outcome.ttlHours,
    });
  }

  if (pathname.startsWith("/api/sites/") && method === "DELETE") {
    const claims = await authenticateBearerRequest(request, env, jwksFetcher);
    if (!claims) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rawSubdomain = decodeURIComponent(pathname.slice("/api/sites/".length));
    const subCheck = validateSubdomain(rawSubdomain);
    if (!subCheck.ok) {
      return Response.json({ error: subCheck.error }, { status: 400 });
    }

    const result = await deleteSite(env, claims.sub, subCheck.subdomain);
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ ok: true, deleted: subCheck.subdomain });
  }

  if (pathname === "/api/report" && method === "POST") {
    const reporterIp = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!checkApiRateLimit(`report:${reporterIp}`, 10, 10 * 60 * 1000)) {
      return Response.json(
        { error: "Rate limit exceeded: max 10 abuse reports per 10 minutes." },
        { status: 429 },
      );
    }

    let body: { subdomain?: string; reason?: string };
    try {
      body = (await request.json()) as { subdomain?: string; reason?: string };
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const subdomain = (body.subdomain ?? "").trim().toLowerCase();
    const reason = (body.reason ?? "").trim();
    if (!subdomain || !reason) {
      return Response.json(
        { error: "Both subdomain and reason are required." },
        { status: 400 },
      );
    }
    if (subdomain.length > 64 || reason.length > 1000) {
      return Response.json(
        { error: "Subdomain (<=64) or reason (<=1000) exceeds length limit." },
        { status: 400 },
      );
    }

    const recorded = await recordAbuseReport(env, subdomain, reason, reporterIp === "unknown" ? null : reporterIp);
    return Response.json({ ok: true, reportId: recorded.id });
  }

  return Response.json({ error: "API endpoint not found" }, { status: 404 });
}

export async function handleApiRequest(
  request: Request,
  env: Env,
  jwksFetcher: typeof fetch = fetch,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const originHeader = request.headers.get("Origin")?.trim() || null;
  const originAllowed = originHeader
    ? isAllowedStudioOrigin(originHeader, request.url, env)
    : false;

  if (method === "OPTIONS") {
    if (originHeader && !originAllowed) {
      return Response.json({ error: "Cross-origin request forbidden." }, { status: 403 });
    }
    return applyCorsHeaders(new Response(null, { status: 204 }), originHeader, originAllowed);
  }

  if ((method === "POST" || method === "DELETE") && originHeader && !originAllowed) {
    return Response.json({ error: "Cross-origin request forbidden." }, { status: 403 });
  }

  const response = await routeApiRequest(request, env, jwksFetcher);
  return applyCorsHeaders(response, originHeader, originAllowed);
}
