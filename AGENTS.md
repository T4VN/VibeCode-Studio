# Vibecode Studio - AI Agent Architecture & Security Rules

**Vibecode Studio** (`T4VN/vibecode-studio`, MIT License) is a **Code-OSS / VSCodium Desktop IDE + VS Code Extension (`t4vn.vibecode-studio`)** for Windows, macOS, and Linux. The former Web Studio and `*.sdk.io.vn` hosting were removed; their last version is the git tag `web-studio-last`.

---

## 1. Monorepo Structure (NPM Workspaces + Node.js LTS)

- **Runtime & Tooling:** Node.js LTS (do **not** use Bun), NPM Workspaces, TypeScript (`allowImportingTsExtensions: true`), and for the user's Cloudflare projects the global **`cf` CLI** (`cf dev`, `cf build`, `cf deploy`) with `cloudflare.config.ts` + `@cloudflare/vite-plugin`. Never use `npx wrangler`.
- **Import Rules:** Relative TypeScript imports inside any package/app must include `.ts` extensions. Cross-package imports use bare package names (`@vibecode/studio-ui`, `@vibecode/deployers`).

```text
vibecode-studio/
├── AGENTS.md                  # Architecture, security, and legal compliance rules
├── GEMINI.md / CLAUDE.md / .cursorrules
├── package.json               # Root NPM Workspaces config
├── tsconfig.base.json         # Shared strict TS config (ES2024, Bundler)
├── LICENSE                    # MIT License (Copyright (c) 2026 T4VN)
├── SECURITY.md
├── README.md / README.vi.md   # Bilingual documentation (EN / VI), keep both in step
├── packages/
│   ├── studio-ui/             # @vibecode/studio-ui - AI relay, security scan rules, & VS Code debug/extension helpers
│   ├── vscode-extension/      # t4vn.vibecode-studio - Pure VS Code Extension (Dev/Teach/Debug/Deploy) living in VS Code Extension Host
│   └── deployers/             # @vibecode/deployers - shared by the app
│       └── src/
│           ├── cloudflare.ts  # Starter project for the user's own Cloudflare account
│           ├── providers.ts   # Cloudflare, Vercel, Netlify and GitHub Pages: setup files and commands
│           ├── cron.ts        # Schedule files for each platform (cron-schedule.ts checks the times)
│           ├── security.ts    # Secret key scanner
│           └── texts.ts       # tr(): texts for the user in Vietnamese or English (texts-en.ts)
└── apps/
    └── desktop/               # @vibecode/desktop - Code-OSS / VSCodium Distro Assembler (Win / macOS / Linux)
        ├── product.overrides.json     # MIT VSCodium branding, Open VSX gallery, telemetry stripped
        ├── extensions-manifest.json   # Built-in t4vn.vibecode-studio + Open VSX packs
        ├── default-settings.json      # Dev & Teach defaults; the build applies its workbench colours to the app
        └── scripts/                   # assemble-distro, fetch-openvsx, package-windows, package-macos, package-linux & release-feed
```

---

## 2. Desktop IDE

- **Desktop IDE (`t4vn.vibecode-studio` + Code-OSS / VSCodium Distro, Windows / macOS / Linux):**
  - Built on **Option B**: `packages/vscode-extension` (`t4vn.vibecode-studio`) is a pure, standards-compliant VS Code extension living inside the **VS Code Extension Host** (symbiotic with Open VSX extensions like `eamodio.gitlens`, `usernamehw.errorlens`, `ritwickdey.LiveServer`, `ms-python.python`, `rust-lang.rust-analyzer`, `vadimcn.vscode-lldb`, `muhammad-sammy.csharp`, etc.).
  - `apps/desktop` assembles a **100% standalone `Vibecode Studio`** (`Vibecode.exe` / `Vibecode.app` / `vibecode`) from clean MIT **VSCodium / Code-OSS** via `npm run build:desktop` and `npm run start:desktop`, strips telemetry & upstream Authenticode signatures, isolates user data under `.vibecode` and `.vibecode-shared` (`%APPDATA%\Vibecode`), points `extensionsGallery` to **Open VSX**, bundles `t4vn.vibecode-studio`, and supports **Beginner (`Teach`)** vs **Pro (`Dev`)** personas, several chats that can work at the same time (`chat-session.ts`, shown as tabs with a status; dialogs of a run go through `askInTurn()` and active Spec `Meeting` cards expose `pendingMeeting` so that the tab says "Asking you"), **AI Role Board** (`team-board.ts`, right-pane `WebviewPanel` with Pointer Events drag-and-drop + keyboard controls), **Spec `Solo / Meeting`** mode (`agents/meeting.ts`), custom `/workflow-name` Markdown commands (`workflows.ts`), post-apply verification (`post-apply-check.ts`), smart project-note suggestions (`project-memory.ts`), token/cost/quota footers (`agents/usage.ts`), `■ Stop` (`AbortController`), `Test Connection`, `AI Git Commit` (`scm/title`), native VS Code Diff (`WorkspaceEdit` + `Ctrl+Z` + persistent `UndoStore`), `@problems` CodeActions, `F5` `.vscode/launch.json` + `.vscode/tasks.json` generation, and local `cf dev`/`cf deploy` via VS Code Integrated Terminal.
  - **App look:** the build turns on the editor's Modern UI and adds `apps/desktop/branding/workbench.css` (shapes and spacing) to its style sheet. Colours go in `default-settings.json`, for both the dark and the light theme. Our own pages take theirs from `pageColorsCss()` in `webview-ui-kit.ts`: green in Vibecode Studio, the user's own theme in VS Code and other editors. Never hard-code a colour in a page, or it becomes unreadable in the other theme.
  - **Panel texts, command names, setting descriptions, dialogs, notifications and error messages** are written in Vietnamese (prompts for the AI stay in English): short, plain words, one main button per card. Every text also needs English, for `vibecode.uiLanguage`: write it as ``tr`...` `` or `tr("...")` where it is shown, not in a constant, and add its English version to `packages/deployers/src/texts-en.ts`. There `{0} {0|file|files}` gives "1 file" and "2 files". Command names go in both `package.nls.json` and `package.nls.vi.json`; the app follows the language of the computer (Vietnamese, otherwise English). Keep `docs/huong-dan-su-dung.md` in step with button names.
  - **Bundled packs (`extensions-manifest.json`):** a bundled extension cannot be updated or repaired by the user. Leave out those that download their own platform package (CodeLLDB) or open a welcome page on first start (GitLens); users install them from the Deploy tab. After changing the list, open the assembled app with a new profile.
  - **Distribution:** GitHub Releases only (no Microsoft Store / Mac App Store) via `.github/workflows/release-desktop.yml`, which makes a draft release; publishing it by hand runs `publish-update-feed.yml`: Windows Inno Setup `.exe`, macOS `.dmg` signed with Developer ID + notarized, for Apple silicon only (no Intel build). Linux `.deb` for x64, without self-update. The other apps self-update from the `desktop-updates` branch feed (`updateUrl` in `product.overrides.json`); never let it fall back to VSCodium's feed or reuse VSCodium's Windows AppIds. See `docs/desktop-release.md`.

---

## 3. Mandatory Central T4VN SSO (`account.t4vn.com`) & Security

1. **No Local Password Database:**
   - All authentication is delegated to `https://account.t4vn.com`.
   - Desktop uses **OIDC PKCE `S256`** with loopback callback (`http://127.0.0.1:49155/callback`) or custom URI scheme (`com.t4vn.vibecode:/oauth/callback`).
2. **Zero-Backend BYOK AI Relay:**
   - OpenAI, Google Gemini, Anthropic Claude (`anthropic-dangerous-direct-browser-access: "true"`), and Custom OpenAI-compatible endpoints are called directly from the client.
   - API keys are sent only to their own provider, never to a T4VN server. They are stored with VS Code `SecretStorage`.
   - **Desktop subscription CLIs (`packages/vscode-extension/src/agents/`):** Claude Code, Codex and Antigravity run as the user's own installed CLI. Grok Build, OpenCode and the user's own agent (`acp-backend.ts`, experimental) speak the Agent Client Protocol: they always work in a temporary copy, get no terminal, and a permission is only given once, for one action inside the copy. The CLI signs in by itself: never read, store or log its tokens. Usage and quota shown under answers (`vibecode.showUsage`, `usage.ts`) come only from SSE stream metadata (with per-model `MODEL_PRICES` and `MODEL_PRICES_REVIEWED`) or what the CLI itself prints, never from reading internal CLI auth files. Model lists come from the CLI or the provider itself (`models.ts`), without an AI request; offer only AIs that are connected. Never pass flags that skip permissions or sandboxes (`--dangerously-skip-permissions`, `bypassPermissions`, `danger-full-access`, `--yolo`). In Chat the AI only proposes files; the user applies them, or lets the app do it with "Accept edits" (`vibecode.chatPermission`, an application setting that a project cannot change). Both ways go through `applyChanges()`, so they are checked for secrets and can be undone, and files matched by `alwaysAsks()` always wait for a click. Attached files (`attachments.ts`) are refused when they hold secrets, and only their names are stored. Custom `/workflow-name` Markdown files (`workflows.ts`) are symlink-checked, skipped in untrusted workspaces for project scope, scanned for leaked secrets before sending, and never run shell commands or raise `vibecode.chatPermission`. Smart memory suggestions (`vibecode.suggestMemory`, `project-memory.ts`) use local detection only (0 extra AI calls), filter secrets via `noteHoldsSecret()`, and never write `.vibecode/memory.md` without the user's confirmation. Team mode edits only a temporary copy, and the real project changes only when the user clicks Apply; Spec `Meeting` mode (`meeting.ts`) runs read-only in a temporary copy, checks that the copy stays untouched, restricts spec output via `filterMeetingSpecFiles()` to `.vibecode/specs/{requirements,design,tasks}.md`, and always waits for Apply. On the AI Role Board (`team-board.ts`), custom specialist roles outside `after-code` are strictly locked to `read` access. API keys and Ollama can fill Team and Meeting roles through `api-backend.ts`: never send secret files, and never write a cut-off answer. Autopilot and schedules approve their own plans, so they must keep to the temporary copy, never show a question, never accept changed `package.json` scripts, and never commit, push or deploy. Post-Apply Check (`vibecode.postApplyCheck`, `post-apply-check.ts`) stores approved commands only in `workspaceState` with `approvedScripts` and `SiteSource` snapshots, re-asks in a modal when scripts or the site command drift, and waits for a manual click after `Accept edits`. Only agents in the user's own `vibecode.agents.fallback` list may take over without asking. UI Check (`vibecode.agents.uiCheck`, off by default) opens only pages on this computer in a hidden browser with an empty profile and the browser sandbox on. It only reports to the user, never to an agent. See `docs/design/ui-check.md` and `docs/design/agent-cli-multi-agent.md`.
   - `scanFilesForLeakedSecrets()` must run before agent changes are applied. Every deploy goes through `confirmDeploy()`, which scans the project and its built files first.
   - `isSecretFile()` and `SECRET_FILE_GLOBS` (`workspace-copy.ts`) say which files no AI may see; keep both in step, and check every new text that goes to an AI against them. Files of `alwaysAsks()` (`isSecretFile()`, `canRunByItself()`, `.vibecode/memory.md`, `.vibecode/workflows/**`, root or nested `AGENTS.md` / `CLAUDE.md` / `CLAUDE.local.md` / `GEMINI.md`, `.cursorrules` / `.windsurfrules` / `.clinerules`, `.github/copilot-instructions.md`) are never applied without a click, regardless of path spelling (`normalizeRelPath()`).
   - Ready-made files go through `createProjectFiles()`: it asks before it replaces a file and never replaces `package.json`.

---

## 4. Website Rules (Law, Policy Pages & SEO)

- Opt-in per project through `vibecode.siteRules` (`packages/studio-ui/src/rules/site-rules.ts`). `vibecode.siteRegion` (Vietnam, other countries, or both) decides which laws are mentioned. Off by default: a project that has not turned them on must get no extra prompt text.
- `buildSiteRulesPrompt()` must reach every agent (Chat, Team, Autopilot, Spec Meeting). `checkSite()` runs locally and never calls AI.
- When a law changes, check the official text, then update the rule, its date in `SITE_RULES_REVIEWED` and the user guide together. Never present a result as legal advice or as proof of compliance, and never let an agent invent the owner's details or data practices.
