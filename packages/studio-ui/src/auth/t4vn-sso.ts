import type { DesktopBridge, StudioEdition, T4vnUserSession } from "../types.ts";

export interface T4vnSsoConfig {
  readonly edition: StudioEdition;
  readonly accountOrigin: string;
  readonly apiBaseUrl: string;
  readonly clientId: string;
  readonly desktopBridge?: DesktopBridge;
  readonly fetchImpl?: typeof fetch;
}

interface AccountUserPayload {
  sub?: string;
  id?: string;
  handle?: string;
  email?: string;
  name?: string;
  picture?: string;
  avatar_url?: string;
  plan?: string;
}

interface AccountTokenPayload {
  access_token?: string;
  expires_in?: number;
  plan?: string;
  plan_name?: string;
  user?: AccountUserPayload;
}

interface PkcePendingState {
  state: string;
  verifier: string;
  redirectUri: string;
}

const PKCE_SESSION_KEY = "vibecode_pkce_pending";

function isLocalhostHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function isT4vnFirstPartyOrigin(hostname: string): boolean {
  return hostname === "t4vn.com" || hostname.endsWith(".t4vn.com");
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const verifier = base64UrlEncode(verifierBytes);

  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = base64UrlEncode(stateBytes);

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge, state };
}

export class T4vnSsoClient {
  readonly #edition: StudioEdition;
  readonly #accountOrigin: string;
  readonly #apiBaseUrl: string;
  readonly #clientId: string;
  readonly #desktopBridge?: DesktopBridge;
  readonly #fetch: typeof fetch;

  // Access token is kept strictly in private closure memory (never localStorage/sessionStorage).
  #accessToken: string | null = null;
  #session: T4vnUserSession | null = null;

  constructor(config: T4vnSsoConfig) {
    this.#edition = config.edition;
    this.#accountOrigin = config.accountOrigin.replace(/\/+$/, "");
    this.#apiBaseUrl = config.apiBaseUrl.replace(/\/+$/, "");
    this.#clientId = config.clientId;
    this.#desktopBridge = config.desktopBridge;
    this.#fetch = config.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  getAccessToken(): string | null {
    return this.#accessToken;
  }

  getSession(): T4vnUserSession | null {
    return this.#session;
  }

  isLocalDevAllowed(): boolean {
    if (typeof window === "undefined") return false;
    return isLocalhostHost(window.location.hostname);
  }

  async restoreSession(): Promise<T4vnUserSession | null> {
    if (this.#edition === "web" && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (code && state) {
        const completed = await this.completeWebOidcCallback(code, state);
        url.searchParams.delete("code");
        url.searchParams.delete("state");
        window.history.replaceState({}, "", url.toString());
        if (completed) return completed;
      }

      if (isT4vnFirstPartyOrigin(window.location.hostname)) {
        const cookieSession = await this.tryFirstPartyCookieSession();
        if (cookieSession) return cookieSession;
      }
    }

    return this.#session;
  }

  async tryFirstPartyCookieSession(): Promise<T4vnUserSession | null> {
    try {
      const res = await this.#fetch(
        `${this.#accountOrigin}/api/session?app=${encodeURIComponent(this.#clientId)}`,
        { credentials: "include" },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        authenticated?: boolean;
        access_token?: string;
        plan?: string;
        plan_name?: string;
        user?: AccountUserPayload;
      };
      const sub = data.user?.sub ?? data.user?.id;
      if (!data.authenticated || !sub) return null;
      if (data.access_token) {
        this.#accessToken = data.access_token;
      }
      this.#session = {
        sub,
        email: data.user?.email,
        name: data.user?.name ?? data.user?.handle,
        avatarUrl: data.user?.picture ?? data.user?.avatar_url,
        plan: data.plan ?? data.user?.plan ?? "free",
        authMode: "cookie",
      };
      return this.#session;
    } catch {
      return null;
    }
  }

  async startLogin(): Promise<T4vnUserSession | null> {
    if (this.#edition === "desktop") {
      if (!this.#desktopBridge) {
        throw new Error("DesktopBridge is required for Desktop OIDC login.");
      }
      const { verifier, challenge, state } = await generatePkcePair();
      const redirectUri = "http://127.0.0.1:49155/callback";
      const authorizeUrl = this.buildAuthorizeUrl(redirectUri, state, challenge);
      const callback = await this.#desktopBridge.startOidcLogin(authorizeUrl);
      if (callback.state !== state) {
        throw new Error("OIDC state mismatch.");
      }
      return await this.exchangeOidcCodeDirect(callback.code, verifier, redirectUri);
    }

    const { verifier, challenge, state } = await generatePkcePair();
    const redirectUri = `${window.location.origin}/`;
    const pending: PkcePendingState = { state, verifier, redirectUri };
    sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(pending));
    window.location.assign(this.buildAuthorizeUrl(redirectUri, state, challenge));
    return null;
  }

  async completeWebOidcCallback(code: string, state: string): Promise<T4vnUserSession | null> {
    const raw = sessionStorage.getItem(PKCE_SESSION_KEY);
    sessionStorage.removeItem(PKCE_SESSION_KEY);
    if (!raw) return null;

    const pending = JSON.parse(raw) as PkcePendingState;
    if (pending.state !== state) {
      throw new Error("OIDC state mismatch.");
    }

    const res = await this.#fetch(`${this.#apiBaseUrl}/api/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        client_id: this.#clientId,
        code,
        code_verifier: pending.verifier,
        redirect_uri: pending.redirectUri,
      }),
    });
    if (!res.ok) {
      throw new Error(`Token exchange failed (${res.status}).`);
    }
    const payload = (await res.json()) as AccountTokenPayload;
    return this.applyTokenPayload(payload, "oidc");
  }

  async devMockLogin(email = "dev@localhost.local"): Promise<T4vnUserSession> {
    if (!this.isLocalDevAllowed()) {
      throw new Error("Dev Mock Login is strictly restricted to localhost / 127.0.0.1.");
    }
    if (this.#edition === "desktop") {
      this.#accessToken = null;
      this.#session = {
        sub: "desktop-dev-local",
        email,
        name: "Desktop Developer",
        plan: "free",
        authMode: "dev-mock",
      };
      return this.#session;
    }
    const res = await this.#fetch(`${this.#apiBaseUrl}/api/auth/dev-mock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) {
      throw new Error(`Dev mock login failed (${res.status}).`);
    }
    const payload = (await res.json()) as AccountTokenPayload;
    const session = this.applyTokenPayload(payload, "dev-mock");
    if (!session) {
      throw new Error("Dev mock login returned no session.");
    }
    return session;
  }

  logout(): void {
    this.#accessToken = null;
    this.#session = null;
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(PKCE_SESSION_KEY);
    }
  }

  private buildAuthorizeUrl(redirectUri: string, state: string, challenge: string): string {
    const url = new URL(`${this.#accountOrigin}/oauth/authorize`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.#clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  private async exchangeOidcCodeDirect(
    code: string,
    verifier: string,
    redirectUri: string,
  ): Promise<T4vnUserSession> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.#clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    const res = await this.#fetch(`${this.#accountOrigin}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`Desktop OIDC token exchange failed (${res.status}).`);
    }
    const payload = (await res.json()) as AccountTokenPayload;
    const session = this.applyTokenPayload(payload, "oidc");
    if (!session) {
      throw new Error("OIDC token exchange returned no user session.");
    }
    return session;
  }

  private applyTokenPayload(
    payload: AccountTokenPayload,
    authMode: "oidc" | "dev-mock",
  ): T4vnUserSession | null {
    if (!payload.access_token) return null;
    this.#accessToken = payload.access_token;
    const claims = decodeJwtPayload(payload.access_token);
    const sub = payload.user?.sub ?? payload.user?.id ?? (typeof claims?.sub === "string" ? claims.sub : "");
    if (!sub) return null;

    this.#session = {
      sub,
      email: payload.user?.email ?? (typeof claims?.email === "string" ? claims.email : undefined),
      name:
        payload.user?.name ??
        payload.user?.handle ??
        (typeof claims?.name === "string" ? claims.name : undefined),
      avatarUrl:
        payload.user?.picture ??
        payload.user?.avatar_url ??
        (typeof claims?.picture === "string" ? claims.picture : undefined),
      plan: payload.plan ?? payload.user?.plan ?? (typeof claims?.plan === "string" ? claims.plan : undefined),
      authMode,
      expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 : undefined,
    };
    return this.#session;
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const padded = parts[1].replaceAll("-", "+").replaceAll("_", "/");
    const json = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), "="));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}
