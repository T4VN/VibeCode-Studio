# Vibecode Studio - AI Agent Architecture & Security Rules

**Vibecode Studio** (`T4VN/vibecode-studio`, MIT License) is a **Local-First Hybrid** Vibe-Coding platform operating as both a **Web Studio** (`https://vibecode.t4vn.com` / `https://t4vn.com`) and a **Code-OSS / VSCodium Desktop IDE + VS Code Extension (`t4vn.vibecode-ai`)** for Windows, macOS, and Linux.

---

## 1. Monorepo Structure (NPM Workspaces + Node.js LTS)

- **Runtime & Tooling:** Node.js LTS (do **not** use Bun), NPM Workspaces, TypeScript (`allowImportingTsExtensions: true`), and global **`cf` CLI** (`cf dev`, `cf build`, `cf deploy`) with `cloudflare.config.ts` + `@cloudflare/vite-plugin`. Never use `npx wrangler`.
- **Import Rules:** Relative TypeScript imports inside any package/app must include `.ts` extensions. Cross-package imports use bare package names (`@vibecode/studio-ui`, `@vibecode/deployers`).

```text
vibecode-studio/
├── AGENTS.md                  # Architecture, security, and legal compliance rules
├── GEMINI.md / CLAUDE.md / .cursorrules
├── package.json               # Root NPM Workspaces config
├── tsconfig.base.json         # Shared strict TS config (ES2024, Bundler)
├── LICENSE                    # MIT License (Copyright (c) 2026 T4VN)
├── SECURITY.md
├── README.md / README.en.md   # Bilingual documentation (VI / EN)
├── packages/
│   ├── studio-ui/             # @vibecode/studio-ui - Web Studio UI, AI relay, rules, & shared VS Code debug/extension helpers
│   ├── vscode-extension/      # t4vn.vibecode-ai - Pure VS Code Extension (Dev/Teach/Debug/Deploy) living in VS Code Extension Host
│   └── deployers/             # @vibecode/deployers - multi-target deployment adapters
│       └── src/
│           ├── sdk-cloud.ts   # Web-only: publish static bundles to <sub >.sdk.io.vn
│           ├── cloudflare.ts  # Deploy full-stack cf-vicode / static to user's Cloudflare
│           ├── vercel.ts      # Deploy via Vercel API
│           └── vps-ssh.ts     # Generate Docker / Nginx / SSH deploy bundle
└── apps/
    ├── web/                   # @vibecode/web - Edge Router Worker + Multisite Hosting
    │   ├── cloudflare.config.ts
    │   ├── vite.config.ts
    │   └── src/
    │       ├── index.ts       # Studio UI vs *.sdk.io.vn router
    │       ├── api/           # Auth token proxy, Sites CRUD, Abuse report
    │       ├── auth/          # RS256 JWKS verification against account.t4vn.com
    │       ├── guardrails/    # Subdomain blocklist, secret/phishing scan, HTMLRewriter
    │       ├── hosting/       # R2 blobs + KV route cache + D1 metadata
    │       └── migrations/    # D1 SQL schema (users_profile, sites, site_revisions, abuse_reports)
    └── desktop/               # @vibecode/desktop - Code-OSS / VSCodium Distro Assembler (Win / macOS / Linux)
        ├── product.overrides.json     # MIT VSCodium branding, Open VSX gallery, telemetry stripped
        ├── extensions-manifest.json   # Built-in t4vn.vibecode-ai + Open VSX packs
        ├── default-settings.json      # Dev & Teach defaults; the build applies its workbench colours to the app
        └── scripts/                   # assemble-distro, fetch-openvsx, package-windows, package-macos & release-feed
```

---

## 2. Two-Account Deployment Split & Web vs. Desktop Hosting Boundary

- **Cloudflare Account 1 (`t4vn.com` - Web Studio UI at `https://vibecode.t4vn.com`):**
  - Deployed via `npm run deploy:studio` (`cf deploy --mode studio` in `apps/web`, `HOST_ROLE="studio-only"`, Static Assets with `runWorkerFirst: false`).
  - Uses 1st-party SSO with `https://account.t4vn.com`. Account 1 trusts **zero** `sdk.io.vn` domains.
- **Cloudflare Account 2 (`sdk.io.vn` - End-User Multisite & Publish API at `https://api.sdk.io.vn` + `*.sdk.io.vn`):**
  - Deployed via `npm run deploy:sdk` (`cf deploy --mode sdk-host` in `apps/web`, `HOST_ROLE="sdk-only"`, with D1 `DB`, KV `SITES_KV`, R2 `SITES_R2`).
  - Verifies `Authorization: Bearer` RS256 JWTs against `https://account.t4vn.com/.well-known/jwks.json` and enforces strict CORS allowing only `https://vibecode.t4vn.com`, `https://t4vn.com`, and `https://www.t4vn.com`.
- **Web Studio (`edition: "web"`):**
  - Hosts static HTML/CSS/JS bundles on `<subdomain>.sdk.io.vn` via Account 2 (`api.sdk.io.vn`), supports `.zip` export & `.zip`/file import, BYO cloud deployers (Cloudflare, Vercel, VPS bundle), and full `*.sdk.io.vn` site management (`Copy`, `Gia hạn` TTL reset, `Xóa`).
  - **Beginner-to-Pro UX:** `Dễ dùng (Simple)` ↔ `IDE Pro` toggle, `Visual Edit` (click-to-edit text + brand accent picker), 5 SEO-100 starter templates (`showcase-vi`, `portfolio-vi`, `ecommerce-vi`, `ai-tool-vi`, `game-vi`), Version Checkpoints + `Hoàn tác` + `localStorage` auto-save draft, `CONSOLE` iframe log capture + 1-click `Nhờ AI sửa lỗi`, `Test Kết nối AI`, `+ New Chat`, and `■ Dừng` (`AbortController`).
  - **Configurable Multisite Retention (`SITE_TTL_HOURS`, default `48`):** Free `*.sdk.io.vn` previews expire after `48` hours by default (`SITE_TTL_HOURS=48` in `cloudflare.config.ts` / `.dev.vars`), return `HTTP 410 Gone` when expired, allow subdomain reclamation by another user after expiry, and are cleaned up every 6 hours via `scheduled` Cron (`0 */6 * * *`) purging KV, R2 blobs, and old D1 revisions. Set `SITE_TTL_HOURS="0"` to disable expiration.
- **Desktop IDE (`t4vn.vibecode-ai` + Code-OSS / VSCodium Distro, Windows / macOS / Linux):**
  - Built on **Option B**: `packages/vscode-extension` (`t4vn.vibecode-ai`) is a pure, standards-compliant VS Code extension living inside the **VS Code Extension Host** (symbiotic with Open VSX extensions like `eamodio.gitlens`, `usernamehw.errorlens`, `ritwickdey.LiveServer`, `ms-python.python`, `rust-lang.rust-analyzer`, `vadimcn.vscode-lldb`, `muhammad-sammy.csharp`, etc.).
  - `apps/desktop` assembles a **100% standalone Kiro-style `Vibecode Studio`** (`Vibecode.exe` / `Vibecode.app` / `vibecode`) from clean MIT **VSCodium / Code-OSS** via `npm run build:desktop` and `npm run start:desktop`, strips telemetry & upstream Authenticode signatures, isolates user data under `.vibecode` (`%APPDATA%\Vibecode`), points `extensionsGallery` to **Open VSX**, bundles `t4vn.vibecode-ai`, and supports **Beginner (`Teach`)** vs **Pro (`Dev`)** personas, `+ New Chat`, `■ Stop` (`AbortController`), `Test Connection`, `AI Git Commit` (`scm/title`), native VS Code Diff (`WorkspaceEdit` + `Ctrl+Z`), `@problems` CodeActions, `F5` `.vscode/launch.json` + `.vscode/tasks.json` generation, and local `cf dev`/`cf deploy` via VS Code Integrated Terminal.
  - **Distribution:** GitHub Releases only (no Microsoft Store / Mac App Store) via `.github/workflows/release-desktop.yml`: Windows Inno Setup `.exe`, macOS `.dmg` signed with Developer ID + notarized. Apps self-update from the `desktop-updates` branch feed (`updateUrl` in `product.overrides.json`); never let it fall back to VSCodium's feed or reuse VSCodium's Windows AppIds. See `docs/desktop-release.md`.
  - **Does NOT publish to `*.sdk.io.vn`** (`deployToSdkCloud` rejects non-`"web"` editions).

---

## 3. Mandatory Central T4VN SSO (`account.t4vn.com`) & Security

1. **No Local Password Database:**
   - All authentication is delegated to `https://account.t4vn.com`.
   - `apps/web` verifies Bearer JWTs using **RS256 JWKS** (`crypto.subtle.importKey("jwk", ...)`) fetched from `https://account.t4vn.com/.well-known/jwks.json` with 5-minute caching and `kid`-miss refresh.
   - Browser `access_token` is held **only in closure memory** (never `localStorage` or `sessionStorage`).
   - Desktop uses **OIDC PKCE `S256`** with loopback callback (`http://127.0.0.1:49155/callback`) or custom URI scheme (`com.t4vn.vibecode:/oauth/callback`).
   - `DEV_AUTH_MOCK` is strictly gated on `localhost` / `127.0.0.1` and hard-blocked on all other hostnames.
2. **Zero-Backend BYOK AI Relay:**
   - OpenAI, Google Gemini, Anthropic Claude (`anthropic-dangerous-direct-browser-access: "true"`), and Custom OpenAI-compatible endpoints are called directly from the client.
   - API keys are never sent to `apps/web` or stored in D1.
   - Web provides a one-click **"Xóa API Key"** wipe; Desktop stores keys in an OS-restricted local vault (`0600` file permissions on Unix).
   - **Desktop subscription CLIs (`packages/vscode-extension/src/agents/`):** Claude Code, Codex and Antigravity run as the user's own installed CLI. Desktop only, never on Web. The CLI signs in by itself: never read, store or log its tokens. Never pass flags that skip permissions or sandboxes (`--dangerously-skip-permissions`, `bypassPermissions`, `danger-full-access`, `--yolo`). Team mode edits only a temporary copy, and the real project changes only when the user clicks Apply. API keys and Ollama can fill Team roles through `api-backend.ts`: never send secret files, and never write a cut-off answer. Autopilot and schedules approve their own plans, so they must keep to the temporary copy, never show a question, never accept changed `package.json` scripts, and never commit, push or deploy. Only agents in the user's own `vibecode.agents.fallback` list may take over without asking. See `docs/design/agent-cli-multi-agent.md`.
   - Strict CSP `connect-src` allows only `'self'`, `https://account.t4vn.com`, and official AI/deploy endpoints.
- **Origin, Sandbox & Phishing Guardrails:**
   - Live Preview uses `<iframe sandbox="allow-scripts">` **without** `allow-same-origin`.
   - `account.t4vn.com` trusts **zero** `sdk.io.vn` domains - Web Studio runs on `https://vibecode.t4vn.com` (Account 1) while user sites run on `*.sdk.io.vn` (Account 2).
   - `scanFilesForLeakedSecrets()` and `apps/web` moderation reject bundles containing `sk-proj-`, `sk-ant-`, `AIzaSy`, or private keys, and block reserved/phishing subdomains.
   - Attribution banner (`Tạo bởi Vibecode Studio (https://t4vn.com) - Báo cáo vi phạm`) is injected **only** on `Content-Type: text/html`.

---

## 4. CF-ViCode Vietnam Legal (2025-2026) & SEO 95-100 Compliance

`@vibecode/studio-ui` (`src/rules/cf-vicode-rules.ts`) embeds CF-ViCode's rules into the AI System Prompt and workspace compliance auditor:
- **Google PageSpeed 95-100 & Technical SEO:** System Font Stack, explicit `img`/`svg` dimensions, `fetchpriority="high"` vs `loading="lazy"`, zero render-blocking scripts, `<title>` (50-60 chars), `<meta name="description">`, single `<h1>`, JSON-LD Schema, `/robots.txt`, `/sitemap.xml`.
- **Vietnam Legal Compliance (2025-2026):**
  - **Personal Data Protection (Luật 91/2025/QH15 & NĐ 356/2025):** Unchecked consent checkbox, self-service view/delete data, `/privacy` & `/terms`.
  - **E-Commerce (Luật TMĐT 122/2025):** `/payment-policy`, `/shipping-policy`, `/refund-policy`, VND pricing, Bộ Công Thương notice slot.
  - **AI Disclosure (Luật AI 134/2025):** Clear AI-generated / virtual assistant label.
  - **Gaming (NĐ 147/2024):** Age rating badge (`00+`/`12+`/`18+`), 180-minute health warning, under-18 timer.
