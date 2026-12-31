import { tr } from "@vibecode/studio-ui";
import { createHash, randomBytes } from "node:crypto";
import * as http from "node:http";
import * as vscode from "vscode";
import type { T4vnUserSession } from "@vibecode/studio-ui";
import { currentUiLanguage } from "./i18n.ts";

interface PendingPkceAuth {
  origin: string;
  state: string;
  verifier: string;
  redirectUri: string;
  resolve: (session: T4vnUserSession) => void;
  reject: (err: Error) => void;
  server?: http.Server;
  timer?: ReturnType<typeof setTimeout>;
  /** What every caller waits for while this sign-in is open. */
  session?: Promise<T4vnUserSession>;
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
    this.refreshStatusBar();
    this.#statusBar.show();
  }

  /** Throws unless the address is encrypted, or on this computer for development. */
  getAccountOrigin(): string {
    const cfg = vscode.workspace.getConfiguration("vibecode");
    const origin = (cfg.get<string>("accountOrigin") || "https://account.t4vn.com").replace(/\/+$/, "");
    const url = URL.canParse(origin) ? new URL(origin) : null;
    const isLocal = url !== null && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url?.protocol !== "https:" && !(url?.protocol === "http:" && isLocal)) {
      throw new Error(tr("Cài đặt vibecode.accountOrigin phải bắt đầu bằng https://."));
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

  refreshStatusBar(): void {
    const en = currentUiLanguage() === "en";
    if (this.#session) {
      const label = this.#session.email || this.#session.name || this.#session.sub;
      this.#statusBar.text = `$(account) ${label}`;
      this.#statusBar.tooltip = en
        ? `Signed in to T4VN. Click to sign out (${this.#sessionOrigin})`
        : `Đã đăng nhập T4VN. Bấm để đăng xuất (${this.#sessionOrigin})`;
      this.#statusBar.command = "vibecode.logout";
    } else {
      this.#statusBar.text = en ? "$(sign-in) Sign in to T4VN" : "$(sign-in) Đăng nhập T4VN";
      this.#statusBar.tooltip = en
        ? "Sign in with your T4VN account"
        : "Đăng nhập bằng tài khoản T4VN";
      this.#statusBar.command = "vibecode.login";
    }
  }

  async login(): Promise<T4vnUserSession> {
    const origin = this.getAccountOrigin();
    const open = this.#pending;
    if (open?.session && open.origin === origin) {
      // The user may have closed the page: show it again, for the same sign-in.
      this.startTimer(open);
      await this.openAuthorizeUrl(open);
      return open.session;
    }
    this.failPending(new Error(tr("Địa chỉ máy chủ tài khoản đã đổi. Hãy đăng nhập lại.")));

    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash("sha256").update(verifier).digest());
    const state = base64Url(randomBytes(16));
    const loopbackRedirect = "http://127.0.0.1:49155/callback";

    const session = new Promise<T4vnUserSession>((resolve, reject) => {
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
            res.end(`<h3>${tr("Đăng nhập không hợp lệ. Hãy quay lại Vibecode và thử lại.")}</h3>`);
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            `<h3>${tr("Đã đăng nhập. Bạn có thể đóng tab này và quay lại Vibecode.")}</h3>`,
          );
          await this.completeCodeExchange(pending, code);
        } catch (err) {
          this.failPending(err instanceof Error ? err : new Error(String(err)), pending);
        }
      });

      pending.server = server;
      this.startTimer(pending);

      server.on("error", () => {
        // If port 49155 is busy, fall back to VS Code UriHandler callback.
        const scheme = vscode.env.uriScheme || "vscode";
        pending.redirectUri = `${scheme}://t4vn.vibecode-studio/auth-callback`;
        void this.openAuthorizeUrl(pending);
      });

      server.listen(49155, "127.0.0.1", () => {
        void this.openAuthorizeUrl(pending);
      });
    });
    if (this.#pending) this.#pending.session = session;
    return session;
  }

  private startTimer(pending: PendingPkceAuth): void {
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      this.failPending(new Error(tr("Đăng nhập T4VN quá 120 giây. Hãy thử lại.")));
    }, 120_000);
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
    // The link of a system notification only brings the window to the front.
    const pending = this.#pending;
    if (!pending || uri.path === "/open") return;
    const params = new URLSearchParams(uri.query);
    const code = params.get("code");
    const state = params.get("state");
    if (!code || state !== pending.state) {
      this.failPending(new Error(tr("Đăng nhập không hợp lệ. Hãy thử lại.")));
      return;
    }
    try {
      await this.completeCodeExchange(pending, code);
    } catch (err) {
      this.failPending(err instanceof Error ? err : new Error(String(err)), pending);
    }
  }

  private async completeCodeExchange(pending: PendingPkceAuth, code: string): Promise<void> {
    if (this.#pending !== pending) return;

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.#clientId,
      code,
      code_verifier: pending.verifier,
      redirect_uri: pending.redirectUri,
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
      throw new Error(tr`T4VN từ chối đăng nhập (${res.status}).`);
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
      throw new Error(tr("T4VN trả lời thiếu thông tin đăng nhập."));
    }

    const claims = decodeJwtClaims(payload.access_token);
    const sub =
      payload.user?.sub ??
      payload.user?.id ??
      (typeof claims?.sub === "string" ? claims.sub : "");

    if (!sub) {
      throw new Error(tr("Không đọc được thông tin tài khoản T4VN."));
    }

    // Another sign-in can have taken its place while the server was answering.
    if (this.#pending !== pending) return;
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
    this.refreshStatusBar();
    this.#onDidChangeEmitter.fire(this.#session);
    pending.resolve(this.#session);
  }

  logout(): void {
    this.#accessToken = null;
    this.#session = null;
    this.#sessionOrigin = null;
    this.refreshStatusBar();
    this.#onDidChangeEmitter.fire(null);
  }

  /** Does nothing for a sign-in that another one has replaced. */
  private failPending(err: Error, pending = this.#pending): void {
    if (!pending || pending !== this.#pending) return;
    this.cleanupPending();
    pending.reject(err);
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
