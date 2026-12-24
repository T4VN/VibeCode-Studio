# Vibecode Studio

**English** | [Tiếng Việt](README.md)

**Vibecode Studio** (`T4VN/vibecode-studio`, **MIT** License) is a **Local-First Hybrid** Vibe-Coding platform running as both a **Web Studio** (`https://vibecode.t4vn.com` / `https://t4vn.com`) and a **Code-OSS / VSCodium Desktop IDE + VS Code Extension (`t4vn.vibecode-ai`)** for **Windows, macOS, and Linux**.

**User guide with screenshots (Vietnamese):** [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## Architecture & Highlights

- **Central T4VN SSO (`https://account.t4vn.com`):**
  - No local password database.
  - **RS256 JWKS** verification on the Edge Worker (`apps/web`); browser `access_token` is kept strictly in closure memory.
  - Desktop IDE uses **OIDC PKCE (`S256`)** via loopback `http://127.0.0.1:49155/callback`.
  - **Open-Source Safety ([SECURITY.md](SECURITY.md)):** Zero secrets in the repo; `vibecode-web` restricts `redirect_uris` to HTTPS only; `apps/web` rejects `vibecode-app` tokens (audience isolation), enforces strict `Origin` CSRF checks on `POST`/`DELETE`, and provides an isolated localhost-only `Dev Mock Login` for contributors.
- **Zero-Backend BYOK AI Relay:**
  - Direct client-side `fetch()` streaming to **OpenAI**, **Google Gemini**, **Anthropic Claude** (`anthropic-dangerous-direct-browser-access: true`), and **Custom OpenAI-compatible** endpoints.
  - API keys are never sent to the backend or stored in D1. Web provides one-click **Wipe API Key**; Desktop stores keys in an OS-restricted local vault (`0600` on Unix).
- **Built-in CF-ViCode Ruleset (VN Legal 2025-2026 & SEO 95-100):**
  - Embeds and audits Vietnam legal compliance (PDPL 91/2025 & Decree 356/2025, E-Commerce 122/2025, AI Law 134/2025, Decree 147/2024) and Google PageSpeed 95-100 best practices.
- **2-Account Cloudflare Split & Web vs. Desktop Hosting Boundary:**
  - **Account 1 (`t4vn.com` - Web Studio UI at `https://vibecode.t4vn.com`):** Deployed via `npm run deploy:studio` (`cf deploy --mode studio`, Static Assets with `runWorkerFirst: false`) using 1st-party SSO with `account.t4vn.com` (zero `sdk.io.vn` trust).
  - **Account 2 (`sdk.io.vn` - End-User Multisite & Publish API at `https://api.sdk.io.vn` + `*.sdk.io.vn`):** Deployed via `npm run deploy:sdk` (`cf deploy --mode sdk-host` with D1 `DB`, KV `SITES_KV`, R2 `SITES_R2`), verifying `Authorization: Bearer` RS256 JWTs via `account.t4vn.com/.well-known/jwks.json`. By default, `*.sdk.io.vn` sites expire after **48 hours** (`SITE_TTL_HOURS=48`, returning `410 Gone`, reclaimed on re-publish after expiry, and purged every 6 hours from KV/R2 via Cron; set `SITE_TTL_HOURS=0` to disable expiration).
  - **Desktop IDE (Win/Mac/Linux - Code-OSS + `t4vn.vibecode-ai`):** Standard VS Code extension (`t4vn.vibecode-ai`) running inside the VS Code Extension Host, symbiotic with Open VSX extensions (GitLens, Error Lens, Live Server, Python, Rust Analyzer, CodeLLDB, C#), with **Teach (Beginner)** & **Dev (Pro)** personas, `+ New Chat`, `■ Stop`, `Test Connection`, `AI Git Commit` (`scm/title`), one-click `.vscode/launch.json` + `tasks.json` (`F5`), native `WorkspaceEdit` Diff (`Ctrl+Z`), Integrated Terminal, and local `cf dev`/`cf deploy` (never `*.sdk.io.vn`).
- **Beginner-to-Pro Web Studio Experience:**
  - 1-click **Simple** ↔ **IDE Pro** mode toggle, **Visual Edit** (click-to-edit preview text + brand accent picker), 5 SEO-100 starter templates (`showcase-vi`, `portfolio-vi`, `ecommerce-vi`, `ai-tool-vi`, `game-vi`), `.ZIP`/file import, **Checkpoints** (`Undo` + auto-saved draft), iframe **Console** log capture + 1-click AI fix, `Test AI Connection`, `+ New Chat`, `■ Stop`, and full `*.sdk.io.vn` site management (`Copy`, `Renew`, `Delete`).

## Monorepo Layout

- `packages/studio-ui` (`@vibecode/studio-ui`): Shared Web Studio UI, BYOK AI relay, sandboxed preview, FS adapter, T4VN SSO client, CF-ViCode rules, and VS Code debug/task generator.
- `packages/vscode-extension` (`t4vn.vibecode-ai`): Pure VS Code extension (Dev/Teach/Debug/Deploy) packaged as `.vsix`. Can run on your own Claude, ChatGPT or Google plan through the official CLIs, with a Team mode (Planner → Coder → Reviewer) that also works with API keys and Ollama. Includes shared project memory (`.vibecode/memory.md`), team templates, backup agents, long Autopilot runs, and schedules while the app is open.
- `packages/deployers` (`@vibecode/deployers`): Multi-target deployers (`sdk-cloud`, `cloudflare`, `vercel`, `vps-ssh`) and secret leak scanner.
- `apps/web` (`@vibecode/web`): Edge Router Worker (`vibecode.t4vn.com` vs `api.sdk.io.vn` + `*.sdk.io.vn`), RS256 JWKS auth, D1/KV/R2 multisite hosting, and abuse/phishing guardrails.
- `apps/desktop` (`@vibecode/desktop`): Code-OSS / VSCodium Desktop IDE distro assembler with Open VSX packs + `t4vn.vibecode-ai` (Windows / macOS / Linux). Release guide (Vietnamese): [docs/desktop-release.md](docs/desktop-release.md).

## Development

```bash
npm install
npm run typecheck
npm run build:ext     # Needed before the tests
npm run test
npm run dev           # Start Web Studio (vscode.dev)
npm run build:desktop # Assemble standalone Vibecode.exe / Vibecode.app
npm run start:desktop # Launch Vibecode Studio Desktop
```

## License

Released under the [MIT License](LICENSE) - Copyright (c) 2026 T4VN.
