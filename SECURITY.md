# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Vibecode Studio**, please do **not** open a public GitHub issue. Report it privately to `security@t4vn.com` with reproduction steps and affected components.

## Why Open-Sourcing Vibecode Studio Does Not Compromise `account.t4vn.com`

1. **Zero Secrets in Repository:** `VibeCode-Studio` (MIT) contains no client secrets, signing keys, or database credentials. All `oauth_clients` (`vibecode-web`, `vibecode-app`) are OIDC public clients (`is_public = 1`).
2. **OIDC PKCE `S256` & HTTPS-Only Web Redirects (`vibecode.t4vn.com`):** `vibecode-web` strictly restricts registered `redirect_uris` on `account.t4vn.com` to Account 1 HTTPS origins (`https://vibecode.t4vn.com/`, `https://t4vn.com/`, `https://www.t4vn.com/`). Account 1 trusts **zero** `sdk.io.vn` domains, and `http://localhost` / `http://127.0.0.1` web redirects are rejected with `400 Unregistered redirect_uri`.
3. **2-Account Isolation (`t4vn.com` vs `sdk.io.vn`):**
   - **Account 1 (`https://vibecode.t4vn.com`):** Serves the Web Studio UI (`npm run deploy:studio`, `cf deploy --mode studio`, `runWorkerFirst: false`) with 1st-party `account.t4vn.com` SSO.
   - **Account 2 (`https://api.sdk.io.vn` + `*.sdk.io.vn`):** Serves the Publish API and end-user static sites (`npm run deploy:sdk`, `cf deploy --mode sdk-host`, D1 `DB`, KV `SITES_KV`, R2 `SITES_R2`), verifying `Authorization: Bearer` RS256 JWTs via `https://account.t4vn.com/.well-known/jwks.json`.
4. **Strict Audience Isolation:** `apps/web` (`verifyT4vnJwt`) accepts only web audiences (`vibecode-web` / `t4vn-web`) and rejects `vibecode-app` tokens on the `*.sdk.io.vn` hosting API. `/api/auth/token` locks `client_id` to `vibecode-web`.
5. **Strict `Origin` CSRF Guard & CORS:** Mutating `/api/*` requests (`POST`, `DELETE`) carrying an `Origin` header are rejected with `403` unless the `Origin` hostname matches the request host, `STUDIO_HOSTS` (`vibecode.t4vn.com`, `t4vn.com`, `www.t4vn.com`), or localhost (only when the Worker itself is running on localhost).
6. **Isolated Localhost Dev Mock Login:** Contributors running `npm run dev` locally use `DEV_AUTH_MOCK` (which is hard-blocked on any non-local hostname) instead of connecting to production `account.t4vn.com`.

## Additional Security Guarantees

1. **Zero-Backend BYOK AI Relay:** User AI API keys (OpenAI, Gemini, Claude, Custom) are never transmitted to or stored on Vibecode Studio servers (`apps/web`). Web stores keys in memory or browser storage with one-click wipe; Desktop stores keys in an OS-restricted local vault (`0600` on Unix).
2. **Origin & Preview Isolation:** Live Preview runs inside `<iframe sandbox="allow-scripts">` without `allow-same-origin`. Account 1 (`account.t4vn.com` / `vibecode.t4vn.com`) is physically and origin-isolated from Account 2 (`api.sdk.io.vn` / `*.sdk.io.vn`).
3. **Secret Leak Guardrails:** Both `@vibecode/deployers` (`scanFilesForLeakedSecrets`) and `apps/web` moderation block publishing bundles containing `sk-proj-`, `sk-ant-`, `AIzaSy`, or private key headers.
4. **Subscription CLIs (Desktop only):** Claude Code, Codex and Antigravity run as separate official programs that hold their own sign-in; Vibecode never reads or stores their tokens and never disables their permission checks. Team mode works in a temporary copy without `.env` and key files. A Team role that uses an API key or a custom server sends project files to that provider, straight from the user's computer. That copy is not a sandbox: check commands the user approves run agent-written code with the user's own permissions. Autopilot and scheduled runs use only the check commands the user approved, skip them when an agent rewrote the `package.json` scripts, and wait for the user to apply the result. Notes in `.vibecode/memory.md` are sent to every agent, so a cloned project can contain text that tries to steer them. Feedback is sent to `account.t4vn.com` with the T4VN session, without code or chat.
