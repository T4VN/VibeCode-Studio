import { createHash, randomBytes } from "node:crypto";
import * as http from "node:http";
import * as vscode from "vscode";
import type { T4vnUserSession } from "@vibecode/studio-ui";

interface PendingPkceAuth {
  origin: string;
  state: string;
  verifier: string;
  redirectUri: string;
  resolve: (session: T4vnUserSession) => void;
  reject: (err: Error) => void;
  server?: http.Server;
  timer?: ReturnType<typeof setTimeout>;
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(normalized, "base64").toString("utf8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export class T4vnVscodeAuth implements vscode.UriHandler, vscode.Disposable {
  readonly #clientId = "vibecode-app";
  readonly #statusBar: vscode.StatusBarItem;
  readonly #onDidChangeEmitter = new vscode.EventEmitter<T4vnUserSession | null>();

  // Access token is kept strictly in RAM (never persisted to disk or SecretStorage).
  #accessToken: string | null = null;
  #session: T4vnUserSession | null = null;
  /** The server that issued the token. No other one may get it. */
  #sessionOrigin: string | null = null;
  #pending: PendingPkceAuth | null = null;

  readonly onDidChangeSession = this.#onDidChangeEmitter.event;

  constructor() {
    this.#statusBar = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      90,
    );
    this.#statusBar.command = "vibecode.login";
    this.updateStatusBar();
    this.#statusBar.show();
  }

  /** Throws unless the address is encrypted, or on this computer for development. */
  getAccountOrigin(): string {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const origin = (cfg.get<string>("accountOrigin") || "https://account.t4vn.com").replace(/\/+$/, "");
    const url = URL.canParse(origin) ? new URL(origin) : null;
    const isLocal = url !== null && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url?.protocol !== "https:" && !(url?.protocol === "http:" && isLocal)) {
      throw new Error("The setting vibecode.accountOrigin must start with https://.");
    }
    return origin;
  }

  getSession(): T4vnUserSession | null {
    return this.#session;
  }

  /** Null when signed out, and when the account server was changed since the sign-in. */
  getAccessToken(): string | null {
    return this.#accessToken && this.getAccountOrigin() === this.#sessionOrigin ? this.#accessToken : null;
  }

  private updateStatusBar(): void {
    if (this.#session) {
      const label = this.#session.email || this.#session.name || this.#session.sub;
      this.#statusBar.text = `$(account) ${label}`;
      this.#statusBar.tooltip = `Signed in to T4VN (${this.#sessionOrigin})`;
      this.#statusBar.command = "vibecode.logout";
    } else {
      this.#statusBar.text = "$(sign-in) T4VN Sign In";
      this.#statusBar.tooltip = "Sign in with T4VN Account (OIDC PKCE)";
      this.#statusBar.command = "vibecode.login";
    }
  }

  async login(): Promise<T4vnUserSession> {
    const origin = this.getAccountOrigin();
    this.cleanupPending();

    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash("sha256").update(verifier).digest());
    const state = base64Url(randomBytes(16));
    const loopbackRedirect = "http://127.0.0.1:49155/callback";

    return new Promise<T4vnUserSession>((resolve, reject) => {
      const pending: PendingPkceAuth = {
        origin,
        state,
        verifier,
        redirectUri: loopbackRedirect,
        resolve,
        reject,
      };
      this.#pending = pending;

      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || "/", "http://127.0.0.1:49155");
          if (reqUrl.pathname !== "/callback") {
            res.writeHead(404);
            res.end("Not Found");
            return;
          }
          const code = reqUrl.searchParams.get("code");
          const cbState = reqUrl.searchParams.get("state");
          if (!code || cbState !== pending.state) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end("<h3>OIDC state mismatch or missing authorization code.</h3>");
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            "<h3>Signed in to Vibecode AI! You can close this browser tab and return to VS Code.</h3>",
          );
          await this.completeCodeExchange(code, pending.verifier, pending.redirectUri);
        } catch (err) {
          this.failPending(err instanceof Error ? err : new Error(String(err)));
        }
      });

      pending.server = server;
      pending.timer = setTimeout(() => {
        this.failPending(new Error("T4VN sign-in timed out after 120 seconds."));
      }, 120_000);

      server.on("error", () => {
        // If port 49155 is busy, fall back to VS Code UriHandler callback.
        const scheme = vscode.env.uriScheme || "vscode";
        pending.redirectUri = `${scheme}://t4vn.vibecode-ai/auth-callback`;
        void this.openAuthorizeUrl(pending);
      });

      server.listen(49155, "127.0.0.1", () => {
        void this.openAuthorizeUrl(pending);
      });
    });
  }

  private async openAuthorizeUrl(pending: PendingPkceAuth): Promise<void> {
    const authUrl = new URL(`${pending.origin}/oauth/authorize`);
    authUrl.searchParams.set("client_id", this.#clientId);
    authUrl.searchParams.set("redirect_uri", pending.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid profile email");
    authUrl.searchParams.set("code_challenge", base64Url(createHash("sha256").update(pending.verifier).digest()));
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", pending.state);

    await vscode.env.openExternal(vscode.Uri.parse(authUrl.toString()));
  }

  async handleUri(uri: vscode.Uri): Promise<void> {
    if (!this.#pending) return;
    const params = new URLSearchParams(uri.query);
    const code = params.get("code");
    const state = params.get("state");
    if (!code || state !== this.#pending.state) {
      this.failPending(new Error("OIDC URI callback state mismatch or missing code."));
      return;
    }
    await this.completeCodeExchange(code, this.#pending.verifier, this.#pending.redirectUri);
  }

  private async completeCodeExchange(
    code: string,
    verifier: string,
    redirectUri: string,
  ): Promise<void> {
    const pending = this.#pending;
    if (!pending) return;

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.#clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });

    const res = await fetch(`${pending.origin}/oauth/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      throw new Error(`T4VN token exchange failed (${res.status}).`);
    }

    const payload = (await res.json()) as {
      access_token?: string;
      plan?: string;
      user?: {
        id?: string;
        sub?: string;
        email?: string;
        name?: string;
        handle?: string;
        picture?: string;
        plan?: string;
      };
    };

    if (!payload.access_token) {
      throw new Error("T4VN token response missing access_token.");
    }

    const claims = decodeJwtClaims(payload.access_token);
    const sub =
      payload.user?.sub ??
      payload.user?.id ??
      (typeof claims?.sub === "string" ? claims.sub : "");

    if (!sub) {
      throw new Error("Unable to resolve user identity from T4VN token.");
    }

    this.#accessToken = payload.access_token;
    this.#sessionOrigin = pending.origin;
    this.#session = {
      sub,
      email: payload.user?.email ?? (typeof claims?.email === "string" ? claims.email : undefined),
      name:
        payload.user?.name ??
        payload.user?.handle ??
        (typeof claims?.name === "string" ? claims.name : undefined),
      avatarUrl: payload.user?.picture,
      plan: payload.plan ?? payload.user?.plan ?? "free",
      authMode: "oidc",
    };

    this.cleanupPending();
    this.updateStatusBar();
    this.#onDidChangeEmitter.fire(this.#session);
    pending.resolve(this.#session);
  }

  logout(): void {
    this.#accessToken = null;
    this.#session = null;
    this.#sessionOrigin = null;
    this.updateStatusBar();
    this.#onDidChangeEmitter.fire(null);
  }

  private failPending(err: Error): void {
    const pending = this.#pending;
    this.cleanupPending();
    pending?.reject(err);
  }

  private cleanupPending(): void {
    if (!this.#pending) return;
    if (this.#pending.timer) {
      clearTimeout(this.#pending.timer);
    }
    try {
      this.#pending.server?.close();
    } catch {
      // ignore
    }
    this.#pending = null;
  }

  dispose(): void {
    this.cleanupPending();
    this.#statusBar.dispose();
    this.#onDidChangeEmitter.dispose();
  }
}
