import { handleApiRequest } from "./api/router.ts";
import { classifyHost, isLocalHostname, studioSecurityHeaders, type Env } from "./config/env.ts";
import { purgeExpiredSites, serveUserSiteRequest } from "./hosting/multisite.ts";

function extractLocalPreviewSiteFromReferer(request: Request): string | null {
  const referer = request.headers.get("Referer");
  if (!referer) return null;
  try {
    const refUrl = new URL(referer);
    const sub = refUrl.searchParams.get("__site")?.trim().toLowerCase();
    return sub || null;
  } catch {
    return null;
  }
}

export async function handleWebRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
  jwksFetcher: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const hostKind = classifyHost(url, env);

  if (hostKind.kind === "user-site") {
    return serveUserSiteRequest(request, env, hostKind.subdomain, Date.now(), ctx);
  }

  if (
    isLocalHostname(url.hostname) &&
    hostKind.kind === "studio" &&
    env.HOST_ROLE !== "studio-only" &&
    !url.searchParams.get("__site") &&
    url.pathname !== "/" &&
    !url.pathname.startsWith("/api/") &&
    !url.pathname.startsWith("/src/") &&
    !url.pathname.startsWith("/@") &&
    !url.pathname.startsWith("/node_modules/")
  ) {
    const refererSubdomain = extractLocalPreviewSiteFromReferer(request);
    if (refererSubdomain) {
      return serveUserSiteRequest(request, env, refererSubdomain, Date.now(), ctx);
    }
  }

  if (hostKind.kind === "api-host") {
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, jwksFetcher);
    }
    return Response.json({ error: "Not Found" }, { status: 404 });
  }

  if (env.HOST_ROLE === "sdk-only") {
    return Response.redirect("https://vibecode.t4vn.com/", 302);
  }

  if (url.pathname.startsWith("/api/")) {
    return handleApiRequest(request, env, jwksFetcher);
  }

  if (env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    const contentType = headers.get("Content-Type") ?? "";
    if (contentType.toLowerCase().includes("text/html")) {
      for (const [k, v] of Object.entries(studioSecurityHeaders())) {
        headers.set(k, v);
      }
    }
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  }

  return new Response("VibeCode Studio Web Worker", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      ...studioSecurityHeaders(),
    },
  });
}

export async function scheduled(
  _controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  ctx.waitUntil(purgeExpiredSites(env));
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleWebRequest(request, env, ctx);
  },
  scheduled,
};
