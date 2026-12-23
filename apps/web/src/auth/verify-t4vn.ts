import { isLocalHostname, type Env } from "../config/env.ts";

export interface T4vnUserClaims {
  sub: string;
  email?: string;
  name?: string;
  role?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
}

interface JwkWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwksResponse {
  keys: JwkWithKid[];
}

const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

interface JwksCacheEntry {
  keys: JwkWithKid[];
  fetchedAt: number;
}

const jwksCache = new Map<string, JwksCacheEntry>();

function base64UrlDecode(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function clearJwksCache(): void {
  jwksCache.clear();
}

async function fetchJwks(
  issuer: string,
  forceRefresh: boolean,
  jwksFetcher: typeof fetch,
): Promise<JwkWithKid[]> {
  const now = Date.now();
  const cached = jwksCache.get(issuer);
  if (!forceRefresh && cached && now - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const jwksUrl = `${issuer.replace(/\/+$/g, "")}/.well-known/jwks.json`;
  const res = await jwksFetcher(jwksUrl, {
    headers: { Accept: "application/json" },
    cf: { cacheTtl: 3600, cacheEverything: true },
  } as RequestInit);
  if (!res.ok) {
    throw new Error(`Failed to fetch JWKS (${res.status}) from ${jwksUrl}`);
  }
  const data = (await res.json()) as JwksResponse;
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(issuer, { keys, fetchedAt: now });
  return keys;
}

export async function verifyT4vnJwt(
  token: string,
  env: Env,
  jwksFetcher: typeof fetch = fetch,
): Promise<T4vnUserClaims | null> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [headerPart, payloadPart, sigPart] = parts;
  const decoder = new TextDecoder();

  let header: { alg?: string; kid?: string };
  let payload: T4vnUserClaims;
  let signatureBytes: Uint8Array;

  try {
    header = JSON.parse(decoder.decode(base64UrlDecode(headerPart))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== "RS256") {
      return null;
    }
    payload = JSON.parse(decoder.decode(base64UrlDecode(payloadPart))) as T4vnUserClaims;
    signatureBytes = base64UrlDecode(sigPart);
  } catch {
    return null;
  }

  if (!payload.sub || typeof payload.sub !== "string") {
    return null;
  }

  const issuer = (env.ACCOUNT_ISSUER ?? "https://account.t4vn.com").replace(/\/+$/g, "");
  if (typeof payload.iss !== "string" || payload.iss.replace(/\/+$/g, "") !== issuer) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.nbf === "number" && nowSec < payload.nbf) {
    return null;
  }
  if (typeof payload.exp !== "number" || nowSec >= payload.exp) {
    return null;
  }

  const allowedAudiences = new Set([
    env.OAUTH_CLIENT_ID ?? "vibecode-web",
    "vibecode-web",
    "t4vn-web",
  ]);
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!audList.some((aud) => typeof aud === "string" && allowedAudiences.has(aud))) {
    return null;
  }

  let keys: JwkWithKid[];
  try {
    keys = await fetchJwks(issuer, false, jwksFetcher);
  } catch {
    return null;
  }

  let jwk = header.kid
    ? keys.find((k) => k.kid === header.kid)
    : keys.find((k) => k.kty === "RSA");

  // Refresh JWKS once on kid cache miss (key rotation support)
  if (!jwk && header.kid) {
    try {
      keys = await fetchJwks(issuer, true, jwksFetcher);
      jwk = keys.find((k) => k.kid === header.kid);
    } catch {
      return null;
    }
  }

  if (!jwk) {
    return null;
  }

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const sigBuf = new Uint8Array(new ArrayBuffer(signatureBytes.length));
    sigBuf.set(signatureBytes);

    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      sigBuf,
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    );
    return valid ? payload : null;
  } catch {
    return null;
  }
}

const DEV_MOCK_PREFIX = "dev-mock.";

export function createDevMockToken(claims: { sub: string; email?: string; name?: string }): string {
  const payload = {
    sub: claims.sub,
    email: claims.email ?? "dev@localhost",
    name: claims.name ?? "Local Developer",
    exp: Math.floor(Date.now() / 1000) + 86400,
  };
  return `${DEV_MOCK_PREFIX}${base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)))}`;
}

export function verifyDevMockToken(
  token: string,
  requestUrl: string | URL,
  env: Env,
): T4vnUserClaims | null {
  const url = typeof requestUrl === "string" ? new URL(requestUrl) : requestUrl;
  // Hard-block DEV_AUTH_MOCK on any non-local hostname
  if (env.DEV_AUTH_MOCK !== "1" || !isLocalHostname(url.hostname)) {
    return null;
  }
  if (!token.startsWith(DEV_MOCK_PREFIX)) {
    return null;
  }
  try {
    const raw = base64UrlDecode(token.slice(DEV_MOCK_PREFIX.length));
    const parsed = JSON.parse(new TextDecoder().decode(raw)) as T4vnUserClaims;
    if (!parsed.sub) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function authenticateBearerRequest(
  request: Request,
  env: Env,
  jwksFetcher: typeof fetch = fetch,
): Promise<T4vnUserClaims | null> {
  const authHeader = request.headers.get("Authorization")?.trim() ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return null;
  }

  const devClaims = verifyDevMockToken(token, request.url, env);
  if (devClaims) {
    return devClaims;
  }

  return verifyT4vnJwt(token, env, jwksFetcher);
}

export async function handleTokenProxy(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  let body: Record<string, string>;
  try {
    body = (await request.json()) as Record<string, string>;
  } catch {
    return Response.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const issuer = (env.ACCOUNT_ISSUER ?? "https://account.t4vn.com").replace(/\/+$/g, "");
  const clientId = env.OAUTH_CLIENT_ID ?? "vibecode-web";

  const params = new URLSearchParams();
  params.set("grant_type", body.grant_type || "authorization_code");
  params.set("client_id", clientId);
  if (body.code) params.set("code", body.code);
  if (body.redirect_uri) params.set("redirect_uri", body.redirect_uri);
  if (body.code_verifier) params.set("code_verifier", body.code_verifier);
  if (body.refresh_token) params.set("refresh_token", body.refresh_token);

  const upstream = await fetchImpl(`${issuer}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: params.toString(),
  });

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
    },
  });
}
