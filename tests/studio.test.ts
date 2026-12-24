import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { handleWebRequest } from "../apps/web/src/index.ts";
import { clearApiRateLimits } from "../apps/web/src/api/router.ts";
import { moderateSiteFiles } from "../apps/web/src/guardrails/moderation.ts";
import {
  resolveSiteTtlHours,
  studioSecurityHeaders,
  type Env,
} from "../apps/web/src/config/env.ts";
import { clearJwksCache } from "../apps/web/src/auth/verify-t4vn.ts";
import {
  clearInMemoryHostingStore,
  listSitesByOwner,
  publishSite,
  purgeExpiredSites,
  serveUserSiteRequest,
} from "../apps/web/src/hosting/multisite.ts";
import { deployToSdkCloud } from "../packages/deployers/src/sdk-cloud.ts";
import { scanFilesForLeakedSecrets } from "../packages/deployers/src/security.ts";
import { buildCfVicodeProjectBundle } from "../packages/deployers/src/cloudflare.ts";
import { deployToVercel } from "../packages/deployers/src/vercel.ts";
import { generateVpsDeployBundle } from "../packages/deployers/src/vps-ssh.ts";
import {
  ByokKeyStore,
  parseVibeFilesFromResponse,
  streamAiGeneration,
  testAiProviderConnection,
} from "../packages/studio-ui/src/ai/relay.ts";
import { T4vnSsoClient } from "../packages/studio-ui/src/auth/t4vn-sso.ts";
import {
  auditWorkspaceCompliance,
  buildVibeSystemPrompt,
  STARTER_TEMPLATES,
} from "../packages/studio-ui/src/rules/cf-vicode-rules.ts";
import {
  buildStrixCliCommand,
  buildStrixSecurityPromptAddon,
  buildWorkspaceSecurityContext,
  formatStrixSastMarkdownReport,
  isSecurityScanIntent,
  runLocalStrixSastScan,
} from "../packages/studio-ui/src/rules/strix-security.ts";
import { createZipArchive, extractZipArchive } from "../packages/studio-ui/src/fs/adapter.ts";
import {
  buildSandboxedPreviewHtml,
  mountPreviewIframe,
  PREVIEW_NAV_SCRIPT,
  PREVIEW_NAV_SCRIPT_CSP_HASH,
} from "../packages/studio-ui/src/preview/sandbox.ts";
import {
  buildIdeSystemPrompt,
  buildNestedFileTree,
  CURATED_VSCODE_EXTENSIONS,
  detectLanguageFromPath,
  detectProjectTasks,
  generateVscodeDebugAndTasks,
} from "../packages/studio-ui/src/ide/ide-agent.ts";

// The account service is a separate private repo. Its test only runs when it is checked out next to this one.
const accountRepo = new URL("../../T4VN.Website.HomePage/worker/account/", import.meta.url);
const skipAccountTest = existsSync(accountRepo) ? false : "the account.t4vn.com repo is not checked out";

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createSqliteD1Adapter(db: DatabaseSync): D1Database {
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmtApi = {
      bind(...args: unknown[]) {
        params = args;
        return stmtApi;
      },
      async first<T = unknown>(): Promise<T | null> {
        const stmt = db.prepare(sql);
        const row = stmt.get(...(params as never[])) as T | undefined;
        return row ?? null;
      },
      async all<T = unknown>() {
        const stmt = db.prepare(sql);
        const results = stmt.all(...(params as never[])) as T[];
        return { results, success: true };
      },
      async run() {
        const stmt = db.prepare(sql);
        stmt.run(...(params as never[]));
        return { success: true };
      },
    };
    return stmtApi;
  };

  return {
    prepare,
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
  } as unknown as D1Database;
}

async function createRsaTestIssuer() {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const publicJwk = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  publicJwk.kid = "test-kid-1";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";

  const jwksFetcher: typeof fetch = async () =>
    Response.json({ keys: [publicJwk] });

  const signRs256 = async (payload: Record<string, unknown>, kid = "test-kid-1") => {
    const encoder = new TextEncoder();
    const headerPart = base64UrlEncode(
      encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid })),
    );
    const payloadPart = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
    const input = `${headerPart}.${payloadPart}`;
    const sig = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      keyPair.privateKey,
      encoder.encode(input),
    );
    return `${input}.${base64UrlEncode(new Uint8Array(sig))}`;
  };

  return { jwksFetcher, signRs256 };
}

function createTestEnv(sqliteDb: DatabaseSync): Env {
  const memoryKv = new Map<string, string>();
  const memoryR2 = new Map<string, { body: string; contentType: string }>();

  const kv = {
    async get(key: string) {
      return memoryKv.get(key) ?? null;
    },
    async put(key: string, value: string) {
      memoryKv.set(key, value);
    },
    async delete(key: string) {
      memoryKv.delete(key);
    },
  } as unknown as KVNamespace;

  const r2 = {
    async put(key: string, value: string, opts?: { httpMetadata?: { contentType?: string } }) {
      memoryR2.set(key, {
        body: value,
        contentType: opts?.httpMetadata?.contentType ?? "application/octet-stream",
      });
    },
    async get(key: string) {
      const item = memoryR2.get(key);
      if (!item) return null;
      return {
        body: item.body,
        writeHttpMetadata(headers: Headers) {
          headers.set("Content-Type", item.contentType);
        },
      };
    },
  } as unknown as R2Bucket;

  return {
    DB: createSqliteD1Adapter(sqliteDb),
    SITES_KV: kv,
    SITES_R2: r2,
    ACCOUNT_ISSUER: "https://account.t4vn.com",
    OAUTH_CLIENT_ID: "vibecode-web",
    STUDIO_HOSTS: "t4vn.com,www.t4vn.com,vibecode.t4vn.com,studio.sdk.io.vn",
    WILDCARD_ROOT_DOMAIN: "sdk.io.vn",
    DEV_AUTH_MOCK: "1",
  };
}

test("RS256 account.t4vn.com JWKS auth, strict JWT claims, & DEV_AUTH_MOCK enforcement", async () => {
  clearJwksCache();
  clearInMemoryHostingStore();
  const sqlite = new DatabaseSync(":memory:");
  const migrationSql = readFileSync(
    new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url),
    "utf8",
  );
  sqlite.exec(migrationSql);

  const env = createTestEnv(sqlite);
  const { jwksFetcher, signRs256 } = await createRsaTestIssuer();
  const now = Math.floor(Date.now() / 1000);

  const validToken = await signRs256({
    sub: "user-a",
    email: "a@t4vn.com",
    iss: "https://account.t4vn.com",
    aud: "vibecode-web",
    exp: now + 3600,
  });

  const okRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      headers: { Authorization: `Bearer ${validToken}` },
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(okRes.status, 200);

  // Strict JWT claim enforcement: missing iss, missing exp, wrong aud (including vibecode-app), expired, wrong iss, tampered
  const invalidPayloads: Array<Record<string, unknown>> = [
    { sub: "user-a", aud: "vibecode-web", exp: now + 3600 }, // missing iss
    { sub: "user-a", iss: "https://account.t4vn.com", aud: "vibecode-web" }, // missing exp
    { sub: "user-a", iss: "https://account.t4vn.com", aud: "9pi-web", exp: now + 3600 }, // wrong aud
    { sub: "user-a", iss: "https://account.t4vn.com", aud: "vibecode-app", exp: now + 3600 }, // desktop client rejected on web
    { sub: "user-a", iss: "https://account.t4vn.com", aud: "vibecode-web", exp: now - 10 }, // expired
    { sub: "user-a", iss: "https://evil.example.com", aud: "vibecode-web", exp: now + 3600 }, // wrong iss
  ];

  for (const badPayload of invalidPayloads) {
    const badTok = await signRs256(badPayload);
    const badRes = await handleWebRequest(
      new Request("https://studio.sdk.io.vn/api/sites", {
        headers: { Authorization: `Bearer ${badTok}` },
      }),
      env,
      undefined,
      jwksFetcher,
    );
    assert.equal(badRes.status, 401);
  }

  // vibecode-app token is rejected (401) by POST /api/sites, while vibecode-web succeeds (200)
  const appTok = await signRs256({
    sub: "user-a",
    iss: "https://account.t4vn.com",
    aud: "vibecode-app",
    exp: now + 3600,
  });
  const appSiteRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${appTok}`,
        Origin: "https://studio.sdk.io.vn",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "app-aud-test",
        projectName: "App Aud Test",
        files: [{ path: "index.html", content: "<h1>Nope</h1>" }],
      }),
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(appSiteRes.status, 401);

  // Cross-origin POST /api/sites with Origin: https://evil.example is rejected (403)
  const evilOriginRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${validToken}`,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "origin-test",
        projectName: "Origin Test",
        files: [{ path: "index.html", content: "<h1>Origin</h1>" }],
      }),
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(evilOriginRes.status, 403);

  // Same-origin / allowed STUDIO_HOSTS Origin: https://studio.sdk.io.vn succeeds (200)
  const validOriginRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${validToken}`,
        Origin: "https://studio.sdk.io.vn",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "origin-ok-test",
        projectName: "Origin OK",
        files: [{ path: "index.html", content: "<h1>Origin OK</h1>" }],
      }),
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(validOriginRes.status, 200);

  const tamperedToken = `${validToken.slice(0, -4)}AAAA`;
  const tamperedRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      headers: { Authorization: `Bearer ${tamperedToken}` },
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(tamperedRes.status, 401);

  // DEV_AUTH_MOCK must be hard-blocked on https://studio.sdk.io.vn even if DEV_AUTH_MOCK="true"
  const prodMockRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/auth/dev-mock", { method: "POST" }),
    { ...env, DEV_AUTH_MOCK: "true" },
    undefined,
    jwksFetcher,
  );
  assert.equal(prodMockRes.status, 403);
});

test("Edition Hosting Guard & Multisite Publish, Ownership Isolation, and Edge Serving", async () => {
  clearJwksCache();
  clearInMemoryHostingStore();
  const sqlite = new DatabaseSync(":memory:");
  const migrationSql = readFileSync(
    new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url),
    "utf8",
  );
  sqlite.exec(migrationSql);

  const env = createTestEnv(sqlite);
  const { jwksFetcher, signRs256 } = await createRsaTestIssuer();
  const now = Math.floor(Date.now() / 1000);

  const tokenA = await signRs256({
    sub: "user-a",
    email: "a@t4vn.com",
    iss: "https://account.t4vn.com",
    aud: "vibecode-web",
    exp: now + 3600,
  });
  const tokenB = await signRs256({
    sub: "user-b",
    email: "b@t4vn.com",
    iss: "https://account.t4vn.com",
    aud: "vibecode-web",
    exp: now + 3600,
  });

  // Desktop edition MUST be rejected by deployToSdkCloud
  const desktopReject = await deployToSdkCloud({
    edition: "desktop",
    projectName: "My App",
    subdomain: "my-portfolio",
    files: [{ path: "index.html", content: "<h1>Hi</h1>" }],
  });
  assert.equal(desktopReject.ok, false);

  // Web edition succeeds against apps/web POST /api/sites
  const studioFetch: typeof fetch = (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    return handleWebRequest(req, env, undefined, jwksFetcher);
  };

  const webPublish = await deployToSdkCloud(
    {
      edition: "web",
      apiBaseUrl: "https://studio.sdk.io.vn",
      accessToken: tokenA,
      projectName: "My Portfolio",
      subdomain: "my-portfolio",
      files: [
        {
          path: "index.html",
          content: "<!DOCTYPE html><html><body><h1>Portfolio A</h1></body></html>",
        },
        {
          path: "style.css",
          content: "body { color: #111; }",
        },
      ],
    },
    studioFetch,
  );
  assert.equal(webPublish.ok, true);
  assert.equal(webPublish.url, "https://my-portfolio.sdk.io.vn");

  // HTML response gets attribution banner injected
  const htmlRes = await handleWebRequest(
    new Request("https://my-portfolio.sdk.io.vn/"),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(htmlRes.status, 200);
  const htmlBody = await htmlRes.text();
  assert.match(htmlBody, /Portfolio A/);
  assert.match(htmlBody, /Tạo bởi/);
  assert.match(htmlBody, /Vibecode Studio/);

  // CSS response is NOT corrupted with attribution banner
  const cssRes = await handleWebRequest(
    new Request("https://my-portfolio.sdk.io.vn/style.css"),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(cssRes.status, 200);
  const cssBody = await cssRes.text();
  assert.equal(cssBody, "body { color: #111; }");

  // User B attempting to overwrite User A's subdomain gets 403
  const hijackRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenB}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "my-portfolio",
        projectName: "Hijacked",
        files: [{ path: "index.html", content: "<h1>Evil</h1>" }],
      }),
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(hijackRes.status, 403);

  // Reserved subdomains get 400
  for (const reserved of ["vcb", "admin", "studio", "chinhphu"]) {
    const res = await handleWebRequest(
      new Request("https://studio.sdk.io.vn/api/sites", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subdomain: reserved,
          projectName: "Test",
          files: [{ path: "index.html", content: "<h1>Test</h1>" }],
        }),
      }),
      env,
      undefined,
      jwksFetcher,
    );
    assert.equal(res.status, 400, `Expected 400 for reserved subdomain ${reserved}`);
  }

  // Leaked sk-ant-... API key gets 400 rejected
  const leakedRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "safe-site-123",
        projectName: "Leaked",
        files: [
          {
            path: "app.js",
            content: 'const key = "sk-ant-api03-secretvalue123456";',
          },
        ],
      }),
    }),
    env,
    undefined,
    jwksFetcher,
  );
  assert.equal(leakedRes.status, 400);
});

test("Cross-Repo account.t4vn.com <-> VibeCode-Studio OIDC PKCE & Cookie SSO E2E", { skip: skipAccountTest }, async () => {
  await import(new URL("test/html-loader.mjs", accountRepo).href);
  const { default: accountWorker } = await import(new URL("src/index.js", accountRepo).href);
  const { createTestEnv: createAccountTestEnv } = await import(new URL("test/helpers.js", accountRepo).href);
  clearJwksCache();
  clearInMemoryHostingStore();
  const accountEnv = await createAccountTestEnv({
    ALLOW_LOCAL_DEV: "true",
    DEV_AUTH_MOCK: "true",
  });

  // 1. Sign in via POST http://127.0.0.1:8787/auth/dev/mock on real account worker
  const mockLoginRes = await accountWorker.fetch(
    new Request("http://127.0.0.1:8787/auth/dev/mock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        email: "alice@t4vn.com",
        name: "Alice Dev",
        email_verified: true,
        return_to: "http://127.0.0.1:5173/",
      }),
    }),
    accountEnv,
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(mockLoginRes.status, 200);
  const setCookie = mockLoginRes.headers.get("Set-Cookie") ?? "";
  const cookiePair = setCookie.split(";")[0];
  assert.match(cookiePair, /^t4vn_sso=/);

  // 2. Test T4vnSsoClient.tryFirstPartyCookieSession() against real GET /api/session?app=vibecode-web
  const accountFetch: typeof fetch = (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const headers = new Headers(req.headers);
    if (!headers.has("Cookie")) {
      headers.set("Cookie", cookiePair);
    }
    return accountWorker.fetch(new Request(req.url.replace("https://account.t4vn.com", "http://127.0.0.1:8787"), {
      method: req.method,
      headers,
      body: req.body,
    }), accountEnv);
  };

  const ssoClient = new T4vnSsoClient({
    edition: "web",
    accountOrigin: "https://account.t4vn.com",
    apiBaseUrl: "",
    clientId: "vibecode-web",
    fetchImpl: accountFetch,
  });
  const cookieSession = await ssoClient.tryFirstPartyCookieSession();
  assert.ok(cookieSession);
  assert.equal(cookieSession.email, "alice@t4vn.com");
  assert.ok(cookieSession.sub.length > 0);

  // 3. Test full OIDC PKCE S256 (/oauth/authorize -> /oauth/token) for vibecode-web & vibecode-app
  async function runPkceFlow(clientId: string, redirectUri: string) {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = base64UrlEncode(new Uint8Array(digest));

    const authUrl = new URL("http://127.0.0.1:8787/oauth/authorize");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", "pkce-state-1");

    const authRes = await accountWorker.fetch(
      new Request(authUrl.toString(), { headers: { Cookie: cookiePair } }),
      accountEnv,
    );
    assert.equal(authRes.status, 302);
    const location = authRes.headers.get("Location") ?? "";
    const code = new URL(location).searchParams.get("code");
    assert.ok(code, `Expected authorization code for ${clientId}`);

    const tokenParams = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    const tokenRes = await accountWorker.fetch(
      new Request("http://127.0.0.1:8787/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenParams.toString(),
      }),
      accountEnv,
    );
    assert.equal(tokenRes.status, 200);
    const tokenJson = (await tokenRes.json()) as { access_token: string };
    assert.ok(tokenJson.access_token);
    return tokenJson.access_token;
  }

  const webAccessToken = await runPkceFlow("vibecode-web", "https://vibecode.t4vn.com/");
  const appAccessToken = await runPkceFlow("vibecode-app", "http://127.0.0.1:49155/callback");
  assert.ok(appAccessToken.length > 0);

  // 4. Use real RS256 access_token + real /.well-known/jwks.json to publish on apps/web
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url), "utf8"),
  );
  const studioEnv = createTestEnv(sqlite);
  // account.t4vn.com uses ISSUER https://account.t4vn.com in createTestEnv
  const realJwksFetcher: typeof fetch = (input) => {
    const u = typeof input === "string" ? input : input.url;
    return accountWorker.fetch(
      new Request(u.replace("https://account.t4vn.com", "http://127.0.0.1:8787")),
      accountEnv,
    );
  };

  const pubRes = await handleWebRequest(
    new Request("https://studio.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${webAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "alice-real-e2e",
        projectName: "Alice E2E",
        files: [{ path: "index.html", content: "<h1>Alice Real E2E</h1>" }],
      }),
    }),
    studioEnv,
    undefined,
    realJwksFetcher,
  );
  assert.equal(pubRes.status, 200);
  const pubJson = (await pubRes.json()) as { ok: boolean; url: string };
  assert.equal(pubJson.ok, true);
  assert.equal(pubJson.url, "https://alice-real-e2e.sdk.io.vn");
});

test("Zero-Backend BYOK SSE streaming (OpenAI, Gemini, Claude) & Key Wipe", async () => {
  const sseStream = (chunks: string[]) =>
    new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        for (const c of chunks) {
          controller.enqueue(enc.encode(c));
        }
        controller.close();
      },
    });

  // OpenAI
  let openAiText = "";
  await streamAiGeneration({
    provider: "openai",
    apiKey: "sk-test-openai",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { openAiText += c; },
    fetchImpl: async () =>
      new Response(
        sseStream([
          'data: {"choices":[{"delta":{"content":"Xin "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"chào"}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
        { status: 200 },
      ),
  });
  assert.equal(openAiText, "Xin chào");

  // Gemini
  let geminiText = "";
  await streamAiGeneration({
    provider: "gemini",
    apiKey: "gemini-test-key",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { geminiText += c; },
    fetchImpl: async () =>
      new Response(
        sseStream([
          'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
        ]),
        { status: 200 },
      ),
  });
  assert.equal(geminiText, "Hello Gemini");

  // Claude (must send anthropic-dangerous-direct-browser-access: "true")
  let claudeHeaderSeen = "";
  let claudeText = "";
  await streamAiGeneration({
    provider: "claude",
    apiKey: "sk-ant-test",
    systemPrompt: "sys",
    userPrompt: "hi",
    onToken: (c) => { claudeText += c; },
    fetchImpl: async (_input, init) => {
      const headers = new Headers(init?.headers);
      claudeHeaderSeen = headers.get("anthropic-dangerous-direct-browser-access") ?? "";
      return new Response(
        sseStream([
          'data: {"type":"content_block_delta","delta":{"text":"Claude OK"}}\n\n',
        ]),
        { status: 200 },
      );
    },
  });
  // The end of an answer, cut-offs and errors are reported for every provider.
  const finishOf = async (provider: "openai" | "gemini" | "claude", frame: object) => {
    let reason = "";
    const text = await streamAiGeneration({
      provider,
      apiKey: "k",
      systemPrompt: "s",
      userPrompt: "u",
      onFinish: (r) => { reason = r; },
      // No line break at the end: the last frame must still be read.
      fetchImpl: async () => new Response(sseStream([`data: ${JSON.stringify(frame)}`]), { status: 200 }),
    });
    return [text, reason];
  };
  assert.deepEqual(
    await finishOf("openai", { choices: [{ delta: { content: "x" }, finish_reason: "length" }] }),
    ["x", "length"],
  );
  assert.deepEqual(
    await finishOf("gemini", { candidates: [{ content: { parts: [{ text: "x" }] }, finishReason: "MAX_TOKENS" }] }),
    ["x", "length"],
  );
  assert.deepEqual(
    await finishOf("claude", { type: "message_delta", delta: { stop_reason: "max_tokens" } }),
    ["", "length"],
  );
  await assert.rejects(finishOf("claude", { type: "error", error: { message: "Overloaded" } }), /Overloaded/);
  let released = false;
  const staysOpen = new ReadableStream<Uint8Array>({
    start: (c) => c.enqueue(new TextEncoder().encode('data: {"error":{"message":"busy"}}\n\n')),
    cancel: () => { released = true; },
  });
  await assert.rejects(
    streamAiGeneration({
      provider: "custom", systemPrompt: "s", userPrompt: "u", fetchImpl: async () => new Response(staysOpen),
    }),
    /busy/,
  );
  assert.ok(released, "a response that stays open after an error is closed");
  await assert.rejects(
    streamAiGeneration({
      provider: "claude", apiKey: "k", systemPrompt: "s", userPrompt: "u",
      fetchImpl: async () => Response.json({ error: { message: "model: gone" } }, { status: 404 }),
    }),
    /404.*model: gone/,
  );

  assert.equal(claudeHeaderSeen, "true");
  assert.equal(claudeText, "Claude OK");

  // ByokKeyStore & wipeAllKeys
  const store = new ByokKeyStore();
  await store.setKey("openai", "sk-mem-1", "memory");
  await store.setKey("gemini", "gem-mem-2", "memory");
  assert.equal((await store.getKey("openai"))?.key, "sk-mem-1");
  await store.wipeAllKeys();
  assert.equal((await store.getKey("openai"))?.key, null);
  assert.equal((await store.getKey("gemini"))?.key, null);
});

test("Deployers (CF bundle, Vercel, VPS) & Sandboxed Preview isolation", async () => {
  const cfBundle = buildCfVicodeProjectBundle("demo-app", [
    { path: "index.html", content: "<h1>Demo</h1>" },
  ]);
  assert.ok(cfBundle.some((f) => f.path === "cloudflare.config.ts"));
  assert.ok(cfBundle.some((f) => f.path === "src/public/index.html"));

  const vercelRes = await deployToVercel(
    {
      edition: "web",
      projectName: "demo-vercel",
      providerToken: "vercel-tok",
      files: [{ path: "index.html", content: "<h1>Vercel</h1>" }],
    },
    async () => Response.json({ url: "demo-vercel.vercel.app" }, { status: 200 }),
  );
  assert.equal(vercelRes.ok, true);
  assert.equal(vercelRes.url, "https://demo-vercel.vercel.app");

  const vpsRes = await generateVpsDeployBundle({
    edition: "desktop",
    projectName: "demo-vps",
    files: [{ path: "index.html", content: "<h1>VPS</h1>" }],
  });
  assert.equal(vpsRes.ok, true);
  assert.ok(vpsRes.artifacts?.some((a) => a.path === "deploy.sh"));

  const previewHtml = buildSandboxedPreviewHtml(
    [{ path: "index.html", content: "<html><body><h1>Preview</h1></body></html>" }],
    "/",
  );
  assert.match(previewHtml, /vibecode:navigate/);

  // Verify mountPreviewIframe sets sandbox="allow-scripts" WITHOUT allow-same-origin
  const attrs: Record<string, string> = {};
  const mockIframe = {
    style: {} as Record<string, string>,
    srcdoc: "",
    contentWindow: {},
    setAttribute(k: string, v: string) {
      attrs[k] = v;
    },
    remove() {},
  };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => mockIframe,
  };
  (globalThis as unknown as { window: unknown }).window = {
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    const mounted = mountPreviewIframe({ innerHTML: "", appendChild() {} } as unknown as HTMLElement);
    assert.equal(attrs.sandbox, "allow-scripts");
    assert.doesNotMatch(attrs.sandbox, /allow-same-origin/);
    mounted.destroy();
  } finally {
    (globalThis as unknown as { document: unknown }).document = prevDoc;
    (globalThis as unknown as { window: unknown }).window = prevWin;
  }
});

test("Zero-Backend BYOK parser, CF-ViCode STARTER_TEMPLATES audit >= 95, and PKZIP export", () => {
  const parsed = parseVibeFilesFromResponse(`
<vibe-file path="index.html"><h1>Xin chào</h1></vibe-file>
<vibe-file path="../etc/passwd">blocked</vibe-file>
<vibe-file path="styles.css">body{margin:0;}</vibe-file>
  `);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].path, "index.html");
  assert.equal(parsed[1].path, "styles.css");

  for (const tpl of STARTER_TEMPLATES) {
    const report = auditWorkspaceCompliance(tpl.files, tpl.category);
    assert.ok(
      report.score >= 95,
      `Expected starter template ${tpl.id} score >= 95, got ${report.score}`,
    );
  }

  const zipBytes = createZipArchive([
    { path: "index.html", content: "<h1>Hello Zip</h1>" },
  ]);
  assert.equal(zipBytes[0], 0x50); // P
  assert.equal(zipBytes[1], 0x4b); // K
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);
});

test("2-Account Split: Account 1 (studio-only) & Account 2 (sdk-only) CORS + Role Isolation", async () => {
  clearJwksCache();
  clearInMemoryHostingStore();
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url), "utf8"),
  );
  const baseEnv = createTestEnv(sqlite);
  const { jwksFetcher, signRs256 } = await createRsaTestIssuer();
  const now = Math.floor(Date.now() / 1000);

  // 1. Account 1 (studio-only on https://vibecode.t4vn.com)
  const studioOnlyEnv: Env = {
    ...baseEnv,
    HOST_ROLE: "studio-only",
    STUDIO_HOSTS: "vibecode.t4vn.com,t4vn.com,www.t4vn.com",
    SDK_API_ORIGIN: "https://api.sdk.io.vn",
  };
  const studioRes = await handleWebRequest(
    new Request("https://vibecode.t4vn.com/"),
    studioOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(studioRes.status, 200);
  const csp = studioRes.headers.get("Content-Security-Policy") ?? "";
  assert.match(csp, /https:\/\/api\.sdk\.io\.vn/);

  // Account 1 does not serve user sites even if requested on a subdomain
  const studioNoUserSite = await handleWebRequest(
    new Request("https://my-portfolio.sdk.io.vn/"),
    studioOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(studioNoUserSite.status, 200);
  assert.equal(await studioNoUserSite.text(), "VibeCode Studio Web Worker");

  // 2. Account 2 (sdk-only on api.sdk.io.vn + *.sdk.io.vn + bare sdk.io.vn)
  const sdkOnlyEnv: Env = {
    ...baseEnv,
    HOST_ROLE: "sdk-only",
    STUDIO_HOSTS: "vibecode.t4vn.com,t4vn.com,www.t4vn.com",
    API_HOSTS: "api.sdk.io.vn",
    WILDCARD_ROOT_DOMAIN: "sdk.io.vn",
  };

  // OPTIONS preflight from allowed Studio origin -> 204 + Access-Control-Allow-Origin
  const preflightOk = await handleWebRequest(
    new Request("https://api.sdk.io.vn/api/sites", {
      method: "OPTIONS",
      headers: { Origin: "https://vibecode.t4vn.com" },
    }),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(preflightOk.status, 204);
  assert.equal(
    preflightOk.headers.get("Access-Control-Allow-Origin"),
    "https://vibecode.t4vn.com",
  );

  // OPTIONS preflight from user subdomain -> 403, no allow header
  const preflightEvil = await handleWebRequest(
    new Request("https://api.sdk.io.vn/api/sites", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.sdk.io.vn" },
    }),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(preflightEvil.status, 403);
  assert.equal(preflightEvil.headers.get("Access-Control-Allow-Origin"), null);

  // Cross-origin POST https://api.sdk.io.vn/api/sites from vibecode.t4vn.com
  const token = await signRs256({
    sub: "user-split-1",
    email: "split@t4vn.com",
    iss: "https://account.t4vn.com",
    aud: "vibecode-web",
    exp: now + 3600,
  });

  const publishRes = await handleWebRequest(
    new Request("https://api.sdk.io.vn/api/sites", {
      method: "POST",
      headers: {
        Origin: "https://vibecode.t4vn.com",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "my-portfolio",
        projectName: "My Portfolio",
        files: [
          {
            path: "index.html",
            content: "<!DOCTYPE html><html><body><h1>Split Portfolio</h1></body></html>",
          },
        ],
      }),
    }),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(publishRes.status, 200);
  assert.equal(
    publishRes.headers.get("Access-Control-Allow-Origin"),
    "https://vibecode.t4vn.com",
  );
  const publishJson = (await publishRes.json()) as { ok: boolean; url: string };
  assert.equal(publishJson.ok, true);
  assert.equal(publishJson.url, "https://my-portfolio.sdk.io.vn");

  // GET https://my-portfolio.sdk.io.vn/ serves published site with attribution banner
  const siteRes = await handleWebRequest(
    new Request("https://my-portfolio.sdk.io.vn/"),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(siteRes.status, 200);
  const siteHtml = await siteRes.text();
  assert.match(siteHtml, /Split Portfolio/);
  assert.match(siteHtml, /Vibecode Studio/);

  // GET https://api.sdk.io.vn/ (non-/api/) returns 404 JSON
  const apiRootRes = await handleWebRequest(
    new Request("https://api.sdk.io.vn/"),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(apiRootRes.status, 404);

  // GET https://sdk.io.vn/ redirects 302 to https://vibecode.t4vn.com/
  const bareRedirect = await handleWebRequest(
    new Request("https://sdk.io.vn/"),
    sdkOnlyEnv,
    undefined,
    jwksFetcher,
  );
  assert.equal(bareRedirect.status, 302);
  assert.equal(bareRedirect.headers.get("Location"), "https://vibecode.t4vn.com/");
});

test("Desktop IDE helpers: detectLanguageFromPath, buildNestedFileTree, detectProjectTasks, buildIdeSystemPrompt", () => {
  assert.equal(detectLanguageFromPath("src/main.rs"), "rust");
  assert.equal(detectLanguageFromPath("Program.cs"), "csharp");
  assert.equal(detectLanguageFromPath("app/worker.py"), "python");
  assert.equal(detectLanguageFromPath("src/index.ts"), "typescript");
  assert.equal(detectLanguageFromPath("cmd/server.go"), "go");

  const tree = buildNestedFileTree([
    { path: "README.md", content: "# Doc" },
    { path: "src/index.ts", content: "export {};" },
    { path: "src/utils/math.ts", content: "export const a = 1;" },
  ]);
  // Folders first alphabetically
  assert.equal(tree[0].name, "src");
  assert.equal(tree[0].kind, "folder");
  assert.equal(tree[1].name, "README.md");
  assert.equal(tree[1].kind, "file");

  const tasks = detectProjectTasks([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { build: "tsc", test: "node --test" } }),
    },
    { path: "Cargo.toml", content: '[package]\nname = "demo"\n' },
    { path: "App.csproj", content: "<Project />" },
  ]);
  const cmds = tasks.map((t) => t.command);
  assert.ok(cmds.includes("npm run build"));
  assert.ok(cmds.some((c) => c === "npm test" || c === "npm run test"));
  assert.ok(cmds.includes("cargo check"));
  assert.ok(cmds.includes("dotnet build"));

  const vibePrompt = buildIdeSystemPrompt({
    mode: "vibe",
    workspaceName: "rust-cli",
    fileList: ["src/main.rs", "Cargo.toml"],
    activeFile: { path: "src/main.rs", content: "fn main() {}" },
  });
  assert.match(vibePrompt, /Vibe Coding Mode/i);
  assert.match(vibePrompt, /rust-cli/);
  assert.doesNotMatch(vibePrompt, /Luật 91\/2025/);

  const csp = studioSecurityHeaders()["Content-Security-Policy"] ?? "";
  assert.match(csp, /worker-src 'self' blob:/);

  const specPrompt = buildIdeSystemPrompt({
    mode: "spec",
    persona: "teach",
    workspaceName: "dotnet-api",
    fileList: ["Program.cs", "App.csproj"],
    activeFile: { path: "Program.cs", content: "Console.WriteLine();" },
    diagnostics: [{ file: "Program.cs", line: 1, severity: "Error", message: "Missing semicolon" }],
    gitSummary: "Branch main, 1 uncommitted file(s)",
  });
  assert.match(specPrompt, /Kiro Spec-Driven Mode/i);
  assert.match(specPrompt, /\.vibecode\/specs\//);
  assert.match(specPrompt, /Teach/i);
  assert.match(specPrompt, /Missing semicolon/);

  const devPrompt = buildIdeSystemPrompt({
    mode: "vibe",
    persona: "dev",
    workspaceName: "dotnet-api",
    fileList: ["Program.cs"],
  });
  assert.match(devPrompt, /Dev/i);

  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "debug-git" && e.id === "eamodio.gitlens"));
  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "deploy-cloud" && e.id === "ritwickdey.LiveServer"));
  assert.ok(CURATED_VSCODE_EXTENSIONS.some((e) => e.pack === "teach-lang" && e.id === "ms-python.python"));

  const cfBlueprint = generateVscodeDebugAndTasks([
    { path: "cloudflare.config.ts", content: "export default {};" },
  ]);
  assert.equal(cfBlueprint.detectedStack, "cloudflare-workers");

  const nodeBlueprint = generateVscodeDebugAndTasks([
    { path: "package.json", content: '{"name":"app"}' },
  ]);
  assert.equal(nodeBlueprint.detectedStack, "node-typescript");

  const pyBlueprint = generateVscodeDebugAndTasks([
    { path: "main.py", content: "print('hi')" },
  ]);
  assert.equal(pyBlueprint.detectedStack, "python");
  assert.equal(pyBlueprint.requiredExtensionId, "ms-python.python");

  const rsBlueprint = generateVscodeDebugAndTasks([
    { path: "Cargo.toml", content: '[package]\nname="app"' },
  ]);
  assert.equal(rsBlueprint.detectedStack, "rust");
  assert.equal(rsBlueprint.requiredExtensionId, "vadimcn.vscode-lldb");

  const csBlueprint = generateVscodeDebugAndTasks([
    { path: "App.csproj", content: "<Project />" },
  ]);
  assert.equal(csBlueprint.detectedStack, "dotnet");
  assert.equal(csBlueprint.requiredExtensionId, "muhammad-sammy.csharp");
});

test("buildVibeSystemPrompt includes Vietnamese pedagogical instructions in teach persona", () => {
  const teachPrompt = buildVibeSystemPrompt({
    siteCategory: "showcase",
    targetMode: "static-sdk",
    locale: "vi",
    persona: "teach",
  });
  assert.match(teachPrompt, /Teach/i);
  assert.match(teachPrompt, /từng bước|giải thích/i);
});

test("Configurable 48h multisite TTL, 410 Gone expiration, subdomain reclamation, and scheduled purge", async () => {
  clearInMemoryHostingStore();

  // 1. resolveSiteTtlHours defaults, custom, and disabled ("0")
  assert.equal(resolveSiteTtlHours({}), 48);
  assert.equal(resolveSiteTtlHours({ SITE_TTL_HOURS: "72" }), 72);
  assert.equal(resolveSiteTtlHours({ SITE_TTL_HOURS: "0" }), 0);
  assert.equal(resolveSiteTtlHours({ SITE_TTL_HOURS: "-5" }), 48);

  const env: Env = {
    HOST_ROLE: "hybrid",
    WILDCARD_ROOT_DOMAIN: "sdk.io.vn",
    DEV_AUTH_MOCK: "1",
  };

  // 2. GET /api/auth/config returns siteTtlHours: 48
  const cfgRes = await handleWebRequest(new Request("http://localhost:5173/api/auth/config"), env);
  assert.equal(cfgRes.status, 200);
  const cfgJson = (await cfgRes.json()) as { siteTtlHours: number };
  assert.equal(cfgJson.siteTtlHours, 48);

  // 3. Obtain dev mock token and POST /api/sites
  const mockRes = await handleWebRequest(
    new Request("http://localhost:5173/api/auth/dev-mock", { method: "POST" }),
    env,
  );
  const { access_token: token } = (await mockRes.json()) as { access_token: string };

  const pubRes = await handleWebRequest(
    new Request("http://localhost:5173/api/sites", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subdomain: "ttl-demo",
        projectName: "TTL Demo",
        files: [{ path: "index.html", content: "<h1>TTL Live</h1>" }],
      }),
    }),
    env,
  );
  assert.equal(pubRes.status, 200);
  const pubJson = (await pubRes.json()) as {
    ok: boolean;
    ttlHours: number;
    expiresAt: string | null;
  };
  assert.equal(pubJson.ok, true);
  assert.equal(pubJson.ttlHours, 48);
  assert.ok(pubJson.expiresAt);
  const diffHours = (Date.parse(pubJson.expiresAt) - Date.now()) / (3600 * 1000);
  assert.ok(diffHours > 47.9 && diffHours <= 48.1, `Expected ~48h ahead, got ${diffHours}`);

  // Serves 200 OK while active
  const liveRes = await serveUserSiteRequest(
    new Request("https://ttl-demo.sdk.io.vn/"),
    env,
    "ttl-demo",
  );
  assert.equal(liveRes.status, 200);

  // 4. Custom SITE_TTL_HOURS="0" -> expiresAt === null (never expires)
  const foreverOut = await publishSite(
    { ...env, SITE_TTL_HOURS: "0" },
    {
      ownerId: "user-forever",
      subdomain: "forever-site",
      projectName: "Forever",
      files: [{ path: "index.html", content: "<h1>Forever</h1>" }],
      totalBytes: 16,
    },
  );
  assert.equal(foreverOut.ok, true);
  if (foreverOut.ok) {
    assert.equal(foreverOut.expiresAt, null);
    assert.equal(foreverOut.ttlHours, 0);
  }

  // 5. Expiration behavior (> 48h in the future)
  const futureMs = Date.now() + 49 * 3600 * 1000;
  const expiredRes = await serveUserSiteRequest(
    new Request("https://ttl-demo.sdk.io.vn/"),
    env,
    "ttl-demo",
    futureMs,
  );
  assert.equal(expiredRes.status, 410);
  assert.match(await expiredRes.text(), /410 Gone|hết hạn/i);

  const activeList = await listSitesByOwner(env, "dev-local-user", futureMs);
  assert.equal(activeList.length, 0);

  // Another user ("user-b") can reclaim the expired subdomain without 403
  const reclaimOut = await publishSite(
    env,
    {
      ownerId: "user-b",
      subdomain: "ttl-demo",
      projectName: "Reclaimed",
      files: [{ path: "index.html", content: "<h1>Reclaimed</h1>" }],
      totalBytes: 18,
    },
    futureMs,
  );
  assert.equal(reclaimOut.ok, true);
  if (reclaimOut.ok) {
    assert.equal(reclaimOut.revision, 1);
  }

  // 6. Scheduled purge with D1 + KV + R2 mocks (honoring expirationTtl & asserting 0 KV delete calls)
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url), "utf8"));
  const t0 = 1_700_000_000_000;
  let simNowMs = t0;
  const kvStore = new Map<string, { value: string; expiresAtMs: number | null }>();
  let kvDeleteCount = 0;
  const r2Store = new Map<string, string>();
  const dbEnv: Env = {
    ...env,
    DB: createSqliteD1Adapter(db),
    SITES_KV: {
      async get(k: string) {
        const entry = kvStore.get(k);
        if (!entry) return null;
        if (entry.expiresAtMs !== null && simNowMs >= entry.expiresAtMs) {
          kvStore.delete(k);
          return null;
        }
        return entry.value;
      },
      async put(k: string, v: string, opts?: { expirationTtl?: number }) {
        kvStore.set(k, {
          value: v,
          expiresAtMs: opts?.expirationTtl ? simNowMs + opts.expirationTtl * 1000 : null,
        });
      },
      async delete(k: string) {
        kvDeleteCount += 1;
        kvStore.delete(k);
      },
    } as unknown as KVNamespace,
    SITES_R2: {
      async put(k: string, v: string) {
        r2Store.set(k, v);
      },
      async get(k: string) {
        const val = r2Store.get(k);
        return val ? { body: val, writeHttpMetadata() {} } : null;
      },
      async list({ prefix }: { prefix?: string }) {
        const objects = Array.from(r2Store.keys())
          .filter((k) => !prefix || k.startsWith(prefix))
          .map((key) => ({ key }));
        return { objects, truncated: false };
      },
      async delete(keys: string | string[]) {
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          r2Store.delete(k);
        }
      },
    } as unknown as R2Bucket,
  };

  await publishSite(
    dbEnv,
    {
      ownerId: "user-a",
      subdomain: "purge-me",
      projectName: "Purge Me",
      files: [{ path: "index.html", content: "<h1>Bye</h1>" }],
      totalBytes: 12,
    },
    t0,
  );
  assert.ok(kvStore.has("route:purge-me"));
  assert.ok(r2Store.has("sites/purge-me/rev/1/index.html"));

  simNowMs = t0 + 49 * 3600 * 1000;
  const purgeRes = await purgeExpiredSites(dbEnv, simNowMs);
  assert.equal(purgeRes.purged, 1);
  assert.equal(kvDeleteCount, 0, "Expected 0 KV delete() calls on TTL-expired sites");
  assert.equal(await dbEnv.SITES_KV!.get("route:purge-me"), null);
  assert.equal(r2Store.has("sites/purge-me/rev/1/index.html"), false);
  const row = db.prepare("SELECT status FROM sites WHERE subdomain = ?").get("purge-me") as {
    status: string;
  };
  assert.equal(row.status, "expired");
});

function buildTestZipWithDeflateAndTraversal(): Uint8Array {
  const crc32 = (bytes: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let b = 0; b < 8; b++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const rawHello = Buffer.from("<h1>Deflate OK</h1>", "utf8");
  const compressedHello = deflateRawSync(rawHello);
  const entries = [
    { name: "hello.html", method: 8, data: compressedHello, uncompressedSize: rawHello.length, crc: crc32(rawHello) },
    { name: "../evil.txt", method: 0, data: Buffer.from("pwned"), uncompressedSize: 5, crc: crc32(Buffer.from("pwned")) },
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = Buffer.from(e.name, "utf8");
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(e.method, 8);
    lfh.writeUInt32LE(e.crc, 14);
    lfh.writeUInt32LE(e.data.length, 18);
    lfh.writeUInt32LE(e.uncompressedSize, 22);
    lfh.writeUInt16LE(nameBytes.length, 26);
    localParts.push(lfh, nameBytes, e.data);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(e.method, 10);
    cdh.writeUInt32LE(e.crc, 16);
    cdh.writeUInt32LE(e.data.length, 20);
    cdh.writeUInt32LE(e.uncompressedSize, 24);
    cdh.writeUInt16LE(nameBytes.length, 28);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBytes);

    offset += 30 + nameBytes.length + e.data.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

test("CSP hash, 5 SEO-100 starter templates, ZIP round-trip/deflate/traversal, and AI connection tester", async () => {
  // 1. Exact SHA-256 verification of PREVIEW_NAV_SCRIPT
  const expectedHash = `'sha256-${createHash("sha256").update(PREVIEW_NAV_SCRIPT, "utf8").digest("base64")}'`;
  assert.equal(PREVIEW_NAV_SCRIPT_CSP_HASH, expectedHash);

  // 2. All 5 starter templates score 100/100 with 0 errors and 0 warnings
  assert.equal(STARTER_TEMPLATES.length, 5);
  for (const id of ["showcase-vi", "portfolio-vi", "ecommerce-vi", "ai-tool-vi", "game-vi"]) {
    const tpl = STARTER_TEMPLATES.find((t) => t.id === id);
    assert.ok(tpl, `Missing template ${id}`);
    const report = auditWorkspaceCompliance(tpl.files, tpl.category);
    assert.equal(report.score, 100, `${id} scored ${report.score}`);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
  }

  // 3. createZipArchive -> extractZipArchive round-trip + Deflate + traversal blocking
  const roundTripFiles = [
    { path: "index.html", content: "<h1>Hello</h1>" },
    { path: "css/styles.css", content: "body { margin: 0; }" },
  ];
  const zipBytes = createZipArchive(roundTripFiles);
  const extracted = await extractZipArchive(zipBytes);
  assert.equal(extracted.length, 2);
  assert.equal(extracted.find((f) => f.path === "index.html")?.content, "<h1>Hello</h1>");
  assert.equal(extracted.find((f) => f.path === "css/styles.css")?.content, "body { margin: 0; }");

  const deflatedZip = buildTestZipWithDeflateAndTraversal();
  const extractedDeflate = await extractZipArchive(deflatedZip);
  assert.equal(extractedDeflate.length, 1);
  assert.equal(extractedDeflate[0].path, "hello.html");
  assert.equal(extractedDeflate[0].content, "<h1>Deflate OK</h1>");

  // 4. testAiProviderConnection mock fetchImpl success & error cases
  const okRes = await testAiProviderConnection({
    provider: "openai",
    apiKey: "sk-test",
    model: "gpt-4.1-mini",
    fetchImpl: async () =>
      new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n', {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.model, "gpt-4.1-mini");

  const errRes = await testAiProviderConnection({
    provider: "openai",
    apiKey: "sk-bad",
    fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
  });
  assert.equal(errRes.ok, false);
  assert.match(errRes.message, /401/);
});

test("4-pillar hardening: site quota, API rate limiting, path traversal, secret scanner, defensive headers, and zero-any", async () => {
  clearInMemoryHostingStore();
  clearApiRateLimits();

  const quotaEnv: Env = {
    HOST_ROLE: "hybrid",
    WILDCARD_ROOT_DOMAIN: "sdk.io.vn",
    DEV_AUTH_MOCK: "1",
    MAX_SITES_PER_USER: "2",
  };

  // 1. MAX_SITES_PER_USER quota ("2")
  const mockRes = await handleWebRequest(
    new Request("http://localhost:5173/api/auth/dev-mock", { method: "POST" }),
    quotaEnv,
  );
  const { access_token: token } = (await mockRes.json()) as { access_token: string };

  const publish = (subdomain: string) =>
    handleWebRequest(
      new Request("http://localhost:5173/api/sites", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subdomain,
          projectName: subdomain,
          files: [{ path: "index.html", content: `<h1>${subdomain}</h1>` }],
        }),
      }),
      quotaEnv,
    );

  assert.equal((await publish("quota-site-1")).status, 200);
  assert.equal((await publish("quota-site-2")).status, 200);
  assert.equal((await publish("quota-site-3")).status, 429);
  assert.equal((await publish("quota-site-1")).status, 200); // Updating owned site allowed

  // 2. API Rate Limiting & Payload Caps (/api/report)
  const longReasonRes = await handleWebRequest(
    new Request("http://localhost:5173/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
      body: JSON.stringify({ subdomain: "quota-site-1", reason: "x".repeat(1001) }),
    }),
    quotaEnv,
  );
  assert.equal(longReasonRes.status, 400);

  for (let i = 0; i < 10; i++) {
    const r = await handleWebRequest(
      new Request("http://localhost:5173/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ subdomain: "quota-site-1", reason: `report-${i}` }),
      }),
      quotaEnv,
    );
    assert.equal(r.status, 200);
  }
  const rateLimitedReport = await handleWebRequest(
    new Request("http://localhost:5173/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
      body: JSON.stringify({ subdomain: "quota-site-1", reason: "report-11" }),
    }),
    quotaEnv,
  );
  assert.equal(rateLimitedReport.status, 429);
  clearApiRateLimits();

  // 3. Path Traversal & Dotfile Blocking
  for (const badPath of [
    "..\\secret.txt",
    "foo\0bar.html",
    "%2e%2e/passwd",
    "C:/windows/win.ini",
    ".git/config",
    ".env",
    ".dev.vars",
  ]) {
    const mod = moderateSiteFiles([{ path: badPath, content: "x" }]);
    assert.equal(mod.ok, false, `Expected ${badPath} to be rejected`);
  }

  // 4. Expanded Secret Scanner
  for (const [label, secretSample] of [
    ["github_pat", "github_pat_11ABCDEF0123456789_xyz"],
    ["slack", "xoxb-123456789012-123456789012-abcdef"],
    ["aws", "AKIAIOSFODNN7EXAMPLE"],
    ["pem", "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj"],
  ]) {
    const findings = scanFilesForLeakedSecrets([{ path: "leak.txt", content: secretSample }]);
    assert.ok(findings.length > 0, `Expected secret scanner to catch ${label}`);
  }

  // 5. Published Site Defensive Headers (active 200 + expired 410)
  const activeRes = await serveUserSiteRequest(
    new Request("https://quota-site-1.sdk.io.vn/"),
    quotaEnv,
    "quota-site-1",
  );
  assert.equal(activeRes.status, 200);
  assert.equal(activeRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(activeRes.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(activeRes.headers.get("Content-Security-Policy"), "frame-ancestors 'self'");

  const expiredRes = await serveUserSiteRequest(
    new Request("https://quota-site-1.sdk.io.vn/"),
    quotaEnv,
    "quota-site-1",
    Date.now() + 49 * 3600 * 1000,
  );
  assert.equal(expiredRes.status, 410);
  assert.equal(expiredRes.headers.get("X-Robots-Tag"), "noindex");

  // 6. Clean Code Zero-any check across packages/**/src/**/*.ts and apps/**/src/**/*.ts
  const collectTsFiles = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collectTsFiles(full, out);
      else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
    }
    return out;
  };
  const srcRoots = [
    ...readdirSync("packages", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join("packages", d.name, "src")),
    ...readdirSync("apps", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join("apps", d.name, "src")),
  ];
  for (const srcRoot of srcRoots) {
    if (!existsSync(srcRoot)) continue;
    for (const filePath of collectTsFiles(srcRoot)) {
      const text = readFileSync(filePath, "utf8");
      assert.equal(
        /:\s*any\b|\bas\s+any\b/.test(text),
        false,
        `Found forbidden 'any' in ${filePath}`,
      );
    }
  }
});

test("Cloudflare Free-Tier quota optimizations: route RAM cache, negative bot cache, old-revision R2 cleanup, zero-KV-delete cron, and public/_headers CSP parity", async () => {
  clearInMemoryHostingStore();

  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../apps/web/src/migrations/0001_init.sql", import.meta.url), "utf8"));
  const baseD1 = createSqliteD1Adapter(db);
  let d1SelectCount = 0;
  const countingDb = {
    prepare(sql: string) {
      if (sql.trim().toUpperCase().startsWith("SELECT")) {
        d1SelectCount += 1;
      }
      return baseD1.prepare(sql);
    },
    batch: baseD1.batch,
  } as unknown as D1Database;

  let kvGetCount = 0;
  let kvDeleteCount = 0;
  let r2GetCount = 0;
  let simNowMs = 1_700_000_000_000;
  const kvStore = new Map<string, { value: string; expiresAtMs: number | null }>();
  const r2Store = new Map<string, string>();

  const optEnv: Env = {
    HOST_ROLE: "hybrid",
    WILDCARD_ROOT_DOMAIN: "sdk.io.vn",
    DB: countingDb,
    SITES_KV: {
      async get(k: string) {
        kvGetCount += 1;
        const entry = kvStore.get(k);
        if (!entry) return null;
        if (entry.expiresAtMs !== null && simNowMs >= entry.expiresAtMs) {
          kvStore.delete(k);
          return null;
        }
        return entry.value;
      },
      async put(k: string, v: string, opts?: { expirationTtl?: number }) {
        kvStore.set(k, {
          value: v,
          expiresAtMs: opts?.expirationTtl ? simNowMs + opts.expirationTtl * 1000 : null,
        });
      },
      async delete(k: string) {
        kvDeleteCount += 1;
        kvStore.delete(k);
      },
    } as unknown as KVNamespace,
    SITES_R2: {
      async put(k: string, v: string) {
        r2Store.set(k, v);
      },
      async get(k: string) {
        r2GetCount += 1;
        const val = r2Store.get(k);
        return val ? { body: val, writeHttpMetadata() {} } : null;
      },
      async list({ prefix }: { prefix?: string }) {
        const objects = Array.from(r2Store.keys())
          .filter((k) => !prefix || k.startsWith(prefix))
          .map((key) => ({ key }));
        return { objects, truncated: false };
      },
      async delete(keys: string | string[]) {
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          r2Store.delete(k);
        }
      },
    } as unknown as R2Bucket,
  };

  // Publish rev 1 with index.html, styles.css, privacy.html
  await publishSite(
    optEnv,
    {
      ownerId: "user-opt",
      subdomain: "opt-site",
      projectName: "Opt Site",
      files: [
        { path: "index.html", content: "<html><body><h1>Opt</h1></body></html>" },
        { path: "styles.css", content: "body { color: #fff; }" },
        { path: "privacy.html", content: "<html><body><h1>Privacy</h1></body></html>" },
      ],
      totalBytes: 100,
    },
    simNowMs,
  );

  // 1. Repeated serveUserSiteRequest calls hit SITES_KV.get only 1 time & /privacy hits R2.get only 1 time
  kvGetCount = 0;
  r2GetCount = 0;
  const r1 = await serveUserSiteRequest(
    new Request("http://localhost:5173/?__site=opt-site"),
    optEnv,
    "opt-site",
    simNowMs + 1000,
  );
  assert.equal(r1.status, 200);
  assert.match(await r1.text(), /data-vibecode-attribution="true"/);

  const r2Css = await serveUserSiteRequest(
    new Request("http://localhost:5173/styles.css?__site=opt-site"),
    optEnv,
    "opt-site",
    simNowMs + 2000,
  );
  assert.equal(r2Css.status, 200);

  const r2CallsBeforePrivacy = r2GetCount;
  const r3Privacy = await serveUserSiteRequest(
    new Request("http://localhost:5173/privacy?__site=opt-site"),
    optEnv,
    "opt-site",
    simNowMs + 3000,
  );
  assert.equal(r3Privacy.status, 200);
  assert.equal(kvGetCount, 1, "Expected only 1 KV read across 3 requests due to RAM micro-cache");
  assert.equal(r2GetCount - r2CallsBeforePrivacy, 1, "Expected /privacy to hit privacy.html on 1st R2 GET");

  // 2. Repeated bot requests to nonexistent-bot.sdk.io.vn hit KV.get + D1 SELECT only 1 time
  kvGetCount = 0;
  d1SelectCount = 0;
  for (let i = 0; i < 4; i++) {
    const botRes = await serveUserSiteRequest(
      new Request("https://nonexistent-bot.sdk.io.vn/"),
      optEnv,
      "nonexistent-bot",
      simNowMs + 4000 + i * 100,
    );
    assert.equal(botRes.status, 404);
  }
  assert.equal(kvGetCount, 1, "Expected negative cache to avoid repeat KV reads");
  assert.equal(d1SelectCount, 1, "Expected negative cache to avoid repeat D1 SELECTs");

  // 3. Re-publishing rev 1 -> rev 2 immediately deletes rev 1 blobs from R2
  await publishSite(
    optEnv,
    {
      ownerId: "user-opt",
      subdomain: "opt-site",
      projectName: "Opt Site",
      files: [{ path: "index.html", content: "<html><body><h1>Rev 2</h1></body></html>" }],
      totalBytes: 42,
    },
    simNowMs + 10_000,
  );
  assert.equal(r2Store.has("sites/opt-site/rev/1/index.html"), false);
  assert.equal(r2Store.has("sites/opt-site/rev/1/styles.css"), false);
  assert.equal(r2Store.has("sites/opt-site/rev/2/index.html"), true);

  // 4. purgeExpiredSites triggers 0 SITES_KV.delete calls on TTL-expired sites
  simNowMs += 49 * 3600 * 1000;
  const purgeOut = await purgeExpiredSites(optEnv, simNowMs);
  assert.equal(purgeOut.purged, 1);
  assert.equal(kvDeleteCount, 0);

  // 5. apps/web/public/_headers exists and contains exact PREVIEW_NAV_SCRIPT_CSP_HASH
  const headersContent = readFileSync(
    new URL("../apps/web/public/_headers", import.meta.url),
    "utf8",
  );
  assert.ok(headersContent.includes(PREVIEW_NAV_SCRIPT_CSP_HASH));
  assert.ok(headersContent.includes("Cache-Control: public, max-age=31536000, immutable"));
});

test("Strix Security integration: 0-token local SAST, opt-in prompt gating, CLI command builder, and cf-vicode multi-agent SKILL.md roots", () => {
  // 1. Clean starter templates pass 0-token Strix SAST with 100/100
  for (const tpl of STARTER_TEMPLATES) {
    const cleanReport = runLocalStrixSastScan(tpl.files);
    assert.equal(cleanReport.score, 100, `Expected ${tpl.id} to score 100 on Strix SAST`);
    assert.equal(cleanReport.findings.length, 0);
  }

  // 2. Vulnerable sample files trigger exact CWE findings without calling any LLM
  const vulnReport = runLocalStrixSastScan([
    {
      path: "app.js",
      content: 'el.innerHTML = userInput;\neval(code);\ndb.prepare(`SELECT * FROM users WHERE id = ${id}`);',
    },
    {
      path: "index.html",
      content: '<a href="https://example.com" target="_blank">Out</a><a href="javascript:alert(1)">X</a>',
    },
  ]);
  assert.ok(vulnReport.score < 60);
  const cwes = new Set(vulnReport.findings.map((f) => f.cwe));
  assert.ok(cwes.has("CWE-79"), "Expected DOM/URI XSS CWE-79");
  assert.ok(cwes.has("CWE-95"), "Expected eval CWE-95");
  assert.ok(cwes.has("CWE-89"), "Expected SQLi CWE-89");
  assert.ok(cwes.has("CWE-1022"), "Expected tabnabbing CWE-1022");

  // 3. Default Vibe prompt does NOT include Strix add-on (0 extra tokens unless opted in)
  const defaultPrompt = buildVibeSystemPrompt({
    siteCategory: "showcase",
    targetMode: "static-sdk",
    locale: "vi",
  });
  assert.equal(defaultPrompt.includes("STRIX WHITE-BOX SECURITY MODE"), false);

  const optedInAddon = buildStrixSecurityPromptAddon(vulnReport);
  assert.ok(optedInAddon.includes("STRIX WHITE-BOX SECURITY MODE"));
  assert.ok(optedInAddon.includes("CWE-89"));

  // 4. Strix CLI command builder for Desktop Terminal & cf-vicode
  assert.equal(
    buildStrixCliCommand({ diffOnly: true, maxBudget: 5 }),
    "strix -n -t ./ --scope-mode diff --diff-base origin/main --max-budget 5",
  );

  // 5. cf-vicode multi-agent Strix skill directories exist, when that repo is checked out next to this one
  const hasCfVicode = existsSync(new URL("../../cf-vicode/", import.meta.url));
  for (const rel of [
    "../../cf-vicode/.agents/skills/penetration-testing-with-strix/SKILL.md",
    "../../cf-vicode/.claude/skills/find-security-vulnerabilities-in-code/SKILL.md",
    "../../cf-vicode/.gemini/skills/fix-security-vulnerabilities-with-strix/SKILL.md",
    "../../cf-vicode/.github/copilot-instructions.md",
  ]) {
    if (!hasCfVicode) break;
    assert.equal(existsSync(new URL(rel, import.meta.url)), true, `Missing ${rel}`);
  }

  // 6. Standalone security scan intent detection, 0-key Markdown report, and multi-file folder context
  assert.equal(isSecurityScanIntent("/strix"), true);
  assert.equal(isSecurityScanIntent("giúp tôi quét security cho folder này"), true);
  assert.equal(isSecurityScanIntent("quét secuirity với strix"), true);
  assert.equal(isSecurityScanIntent("đổi màu nút sang xanh dương"), false);

  const md = formatStrixSastMarkdownReport(vulnReport, 2, "my-dragged-folder");
  assert.match(md, /my-dragged-folder/);
  assert.match(md, /CWE-89/);

  const ctxSnap = buildWorkspaceSecurityContext(
    [
      { path: "readme.md", content: "docs" },
      { path: "src/ui/footer.ts", content: "export const footer = 'ok';" },
      { path: "src/auth.ts", content: "export const verify = () => true;" },
    ],
    vulnReport,
  );
  assert.equal(ctxSnap.includes("readme.md"), false);
  assert.ok(ctxSnap.indexOf("src/auth.ts") < ctxSnap.indexOf("src/ui/footer.ts"));
});
