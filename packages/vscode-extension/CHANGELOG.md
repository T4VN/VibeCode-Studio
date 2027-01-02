# Changelog

All notable changes to the **Vibecode Studio** (`t4vn.vibecode-studio`) VS Code extension are documented in this file.

## [2.0.0] - 2027-01-01

### Added
- **Studio (`vibecode.openStudio`):** One window from an idea to a page online, in three steps: **Build**, **Test** and **Deploy**. The desktop app opens with it. In VS Code, Cursor and Windsurf it opens with the command **Vibecode: Open Studio**.
- **Connect an AI in Studio:** Choose a CLI you are signed in to, install or sign in to one, or enter a Gemini API key that is tried before it is saved. A project can also start from a template without an AI.
- **Point at what to change:** Click a place on the running page and it goes along with your message. Works with the keyboard too.
- **Page tests:** Steps in `.vibecode/ui-flows/*.yaml` that the app does in a hidden browser without an AI, with a picture of the last step. The AI can suggest tests and fix what failed, but cannot change the tests. They can be exported for Playwright.
- **Deploy step by step:** Studio shows one button for what is still missing (tool, configuration, sign-in, GitHub repository, commit). It says that the page is online only when the command succeeded and printed an address of the chosen provider.

### Changed
- **After an update from 1.x** the desktop app asks once whether to use the new interface. Chats, settings and API keys stay. It can be changed under **Settings > Open the app with** (`vibecode.startIn`).

### Fixed
- **After an update,** the editor no longer opens the release notes of VS Code, which have nothing to do with this app.
- **Chat:** Words in *italics* are shown that way, not with stars around them. The AI no longer asks you to click Apply when its changes were applied by themselves.
- **Studio in a folder that is not trusted yet:** It now says so with a button to the choices, instead of an error and **Ask AI to fix**. After you trust the folder Studio comes back by itself.
- **A project that needs Node.js on a computer without it:** The preview says so with a button to get it, instead of "npm install failed". It works right after the install, without opening the app again.
- **Preview in Studio:** While packages are installed it shows that command, not the one that comes after it.
- **Closing or reloading the window while the AI works:** The chat now says that the message was not finished, instead of showing it without any answer.
- **Coming back to Build in Studio:** The chat shows the latest message, not the first one.
- **Applying a repair in Studio:** The old error of the page goes away, so the project can be run again.
- **Vercel:** The `.vibecode` folder with notes and tests is left out of what goes online.

## [1.6.3] - 2027-01-01

### Fixed
- **Roundtable in the AI Live Feed:** Each answer was listed twice, the second time under an internal name such as "product". It is now listed once, under the name of the role.
- **AI Live Feed header:** Two empty labels and the **Stop**, **Pause** and **Interrupt** buttons stayed visible while nothing was running. They now show only when they can be used. A roundtable can still be stopped.
- **Roles at work:** The card in the chat counted roles that had already finished, for example "4 roles running" while one was working.
- **`/compact`:** The summary shows headings and lists instead of raw Markdown characters.

### Changed
- **Microsoft Store package:** The `.msix` can be installed on Windows 10 version 1903 (build 18362) or later, instead of version 2004.

## [1.6.2] - 2026-12-31

### Fixed
- **Event Hooks on Windows:** A `check` command with double quotes did not run but still counted as passed, so an `onBeforeCommit` hook could let broken code through. It now runs like the other check commands.
- **MCP tools:** A tool may now take 4 minutes instead of 15 seconds (connecting keeps 15 seconds). After a timeout the AI is told that the tool may still have finished, so that it does not repeat the action.
- **Claude cost estimates:** Added Fable 5.2, 5.1 and 5, Opus 5, 4.8 and 4.7, and Sonnet 5, removed a model that does not exist, and added the higher Haiku 5.5 price for prompts over 100,000 tokens. Costs are now added up per request.
- **n8n:** The list shows all workflows (up to 2,000) instead of the first 25, and a server that does not answer gives an error after 30 seconds. Trying a failed upload again does not create a second workflow (n8n 2.45.0 or later).
- **T4VN sign-in:** Clicking sign in again while the page is open continues the same sign-in instead of leaving the first one waiting forever. A sign-in that the server refuses through the app link now shows its error right away.
- **Microsoft Store package:** The `.msix` writes to the real AppData folder. Tools installed from its terminal work in other programs, and settings are shared with the `.exe` version.

## [1.6.1] - 2026-12-30

### Added
- **Parallel Microsoft Store `.msix` Packaging Pipeline (`apps/desktop/scripts/package-msix.mjs`):** Added `npm run package:msix --workspace=@vibecode/desktop`, `apps/desktop/windows/AppxManifest.xml.template` (`Windows.FullTrustApplication`, `runFullTrust`, `vibecode.exe` execution alias, `vibecode:` protocol), and 4 generated Microsoft Store PNG assets in `apps/desktop/windows/msix-assets/` (`StoreLogo.png`, `Square44x44Logo.png`, `Square150x150Logo.png`, `Wide310x150Logo.png`). Store `.msix` packages strip `updateUrl` from the staged `product.json` (while preserving `quality`) so updates stay managed by Microsoft Store, and `.github/workflows/release-desktop.yml` builds `.msix` alongside `.exe` with optional `MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER`, and `MSIX_PUBLISHER_DISPLAY_NAME` secrets.
- **Opt-In SignPath Foundation OSS Windows Signing & Installer Readiness:** Added `## Code Signing Policy` to `SECURITY.md`, opt-in `HAS_SIGNPATH_SIGNING` Authenticode signing and verification (`signpath/github-action-submit-signing-request@v3`, `Get-AuthenticodeSignature` `Valid` check) to `.github/workflows/release-desktop.yml`, and explicit `UninstallDisplayName={#AppName}` to `apps/desktop/windows/installer.iss` for Microsoft Store Win32 `.exe` readiness.

## [1.6.0] - 2026-12-29

### Added
- **AI Live Feed, Mid-Run Steering & Read-Only Roundtable (`vibecode.openLiveFeed`, `/live-feed`):** Right-pane **AI Live Feed** (`live-feed.ts`) streams real-time reasoning (`thinking`) and tool events across Claude, Gemini (preserving `thoughtSignature`), OpenAI/Custom/Ollama (`reasoning_content` + leading `<think>` blocks), Claude Code, Codex, Antigravity, and ACP CLIs (`agent_thought_chunk`) in a 2-lane `Coder 1` // `Coder 2` layout. Includes lock-free read-only copy Diff previews (`vibecode-copy-preview:`), mid-run `SteeringQueue` (`steer`, `pauseAfterStep` / `resume`, per-role `interruptRole` with `CopyCheckpoint` rollback), and read-only **Roundtable** discussions (`@product`, `@tech`, `@risk`, max 1 reply per addressed seat per user message).
- **Level-1 `Flow ↔ Board` Mode on AI Role Board (`team-board.ts`):** Switch between **Column Board** and **Flow Diagram** (`Bảng cột | Sơ đồ luồng`) on the exact same `vibecode.agents.*` configuration. Renders an interactive horizontal SVG Cubic Bezier pipeline (`Spec Meeting → Decision Gate → Planner → Coder 1/2 → Merge & After-Code → Checks → Reviewer → Diff & Apply`) with `75% | 100% | Fit` zoom, Pointer Events panning, dashed AI/model & specialist sub-nodes, a `320px` slide-in Stage Inspector (`Escape` closes Inspector first), and live active-stage pulsing honoring `prefers-reduced-motion: reduce`.
- **Multi-Spec Workspaces (`vibecode.switchSpec`, `.vibecode/specs/<slug>/`):** Manage multiple feature, bugfix, and quick specs (`.vibecode/specs/<slug>/{spec.json,requirements.md,design.md,tasks.md}`) alongside legacy flat `"default"` specs, with a searchable spec switcher, per-kind `.vibecode/spec-templates/<kind>/` overrides, and Git branch slug suggestions.
- **Vibecode Powers & On-Demand MCP (`workflows.ts`, `onDemandOnly`):** Optional zero-dependency YAML frontmatter (`title`, `triggers`, `mcp`, `autoActivate`) on `.vibecode/workflows/*.md` and user workflows surfaces contextual active/suggested Power chips above the chat box and activates `onDemandOnly` MCP servers only on matching turns.
- **Safe Local Event Hooks (`vibecode.hooks.enabled`, `vibecode.manageHooks`, `vibecode.runBeforeCommitHooks`):** Opt-in `.vibecode/hooks.json` automation for `onSave`, `onTaskDone`, and `onBeforeCommit` supporting 0-token `check` commands (reusing `approvedScripts` + `package.json` drift modals) and proposal-only `prompt` actions (0-token 1-click `prompt-ready` notice on `onSave`, locked to `permission: "ask"` and `commandLoopMode: "off"`).
- **CLI & ACP Harness Parity, Circuit-Breaker, `/compact` & Semantic Merge Arbiter:** Added application-scoped `vibecode.agents.commandLoopMode` (`"off" | "ask" | "approved-scripts"`), controlled MCP & `allowWebFetch` parity across subscription CLIs and ACP agents inside isolated `WorkspaceCopy` directories; identical-error signature **Circuit-Breaker** (`computeFailureSignature`) in `orchestrator.ts` `fixRounds`; `/compact` (`vibecode.compactChat`) conversation compaction preserving pinned `pendingMeeting` cards, unapplied proposals, and 100% of `UndoStore` / `SavedUndo` blobs; and opt-in read-only **AI Semantic Merge Arbiter** (`vibecode.agents.semanticMergeArbiter`) with mathematical non-conflict anchor verification (`verifyNonConflictAnchorsPreserved`).
- **Interactive n8n Visual Quick-Edit, Credential Check & 3 Self-Hosted Team Space Starters:** Drag-and-drop Pointer Events + `Alt + Arrow` node arrangement with negative-origin coordinate stability (`originOffset`), step enable/disable toggling, and inline `Settings`/`Set` parameter editing via `WorkspaceEdit` (`Ctrl+Z`); proactive `GET /api/v1/credentials` `{ id, name, type }` readiness pills; and 3 bilingual customer-owned **Cloudflare Workers + D1** (`cf dev` / `cf build` / `cf deploy`) **Self-Hosted Team Space** templates (`team-content-planner`, `team-mood-board`, `team-event-hub`) with bundled `.n8n.json` workflows and `.eval.json` suites.

### Changed
- **Handover Runbook v2 (`fde/handover.ts`):** `docs/HANDOVER.md` now statically extracts scheduled Cron jobs across Cloudflare (`cloudflare.config.ts`, `workers/*`), Vercel (`vercel.json`, `vercel.cron.*.json`), Netlify (`netlify/functions/*`), and GitHub Actions (`.github/workflows/*`), alongside Multi-Spec task completion rollups and Business Discovery summaries.
- **FDE Workbench Controls (`fde/fde-workbench.ts`):** Added in-copy check command loop mode selector (`Off` / `Ask` / `Approved scripts`), per-server `On-Demand` (`onDemandOnly`) MCP toggle, and 1-click launchers for the 3 **Self-Hosted Team Space** starters.
- **Slash `/` Command Menu:** Added `/compact`, `/live-feed`, **Switch or Create Spec**, **Manage Event Hooks**, and **Run Pre-Commit Hooks**.

### Security
- **Application-Scoped Capability Gates & Expanded `alwaysAsks()`:** `vibecode.hooks.enabled`, `vibecode.agents.commandLoopMode`, and `vibecode.agents.semanticMergeArbiter` all enforce `"scope": "application"` and default off (`false` / `"off"`). `alwaysAsks()` now protects `.vibecode/{memory.md,hooks.json,workflows/**,evals/**,specs/**,spec-templates/**}`, and files in `arbiterMergedPaths` always require explicit user Diff confirmation even under **Accept edits**.
- **CLI/ACP Isolation, Powers MCP Intersection & Non-Conflict Anchor Verification:** Project Powers never activate in untrusted workspaces and can only reference `serverId`s already enabled in application-scoped `vibecode.mcp.servers` (`claude-code` receives read-only MCP via a `0o600` temp file outside `WorkspaceCopy` with `--strict-mcp-config`, while ACP receives HTTP-only MCP and SSRF-checked `fetch`). `authorizeHarnessCommand()` verifies `isIsolatedWorkspaceCopy()` (`../vibecode-copy.json` matching `process.pid`) and `scriptsOf(package.json) === approvedScripts`. `verifyNonConflictAnchorsPreserved()` rejects any Merge Arbiter output that alters non-conflicting code spans or touches `isSecretFile()` / `alwaysAsks()` files.
- **Live Feed, `/compact`, Hooks & n8n Quick-Edit Secret Hygiene:** `LiveFeedPanel` caps per-chat RAM at `200` items / `256 KiB`, strips `<vibe-file>` bodies and raw `outputSchema` JSON, scrubs stream chunks via `O(N)` `scrubHarnessOutput()` + `hideSecrets()` + `noteHoldsSecret()`, and serves Diff previews strictly through read-only `vibecode-copy-preview:` snapshots. `/compact` scrubs secrets two ways before and after summarization. Hooks and Powers use linear-time non-regex glob/frontmatter parsers immune to ReDoS. `n8n` Quick-Edit masks sensitive parameter names as `••••••`, blocks `$env` expressions and leaked secrets before writing or pushing (`PUT`), and whitelists only `{ id, name, type }` from `/api/v1/credentials`.

## [1.5.0] - 2026-12-28

### Added
- **FDE Workbench (`vibecode.openFdeWorkbench`):** Dedicated workbench panel for Forward Deployed Engineers (FDEs) and delivery teams combining Native Tool-Use Harness toggles, whitelisted MCP server management (including a 1-click `+ n8n Local MCP` preset), Local AI Eval suites, Local Run Traces, 3 FDE Starter Packs, and Handover Runbook generation.
- **Native Tool-Use Loop & Controlled MCP Client (`vibecode.agents.nativeTools`, `vibecode.mcp.servers`):** API-key and Ollama backends (`api-backend.ts`, `tool-relay.ts`) now execute a multi-turn tool-calling harness (`read_file`, `edit_file`, `write_file`, `delete_file`, `list_files`, `grep_search`, `run_check_command`, and opt-in `fetch_docs`) inside isolated workspace copies, plus JSON-RPC 2.0 Streamable HTTP MCP tools mapped safely under `^[a-zA-Z0-9_-]{1,64}$`.
- **Local AI Eval Runner (`vibecode.runEvals`, `.vibecode/evals/*.eval.json`):** Run Golden Dataset evaluations locally (`equals`, `contains`, `not-contains`, `icontains`, `regex`, `is-json`, `json-schema`, `max-length`, `latency`, `cost`, and `llm-rubric` LLM-as-a-Judge), track pass rate, P95 latency, cost, and regressions against prior runs, export suites to Promptfoo-compatible YAML (`promptfooconfig.yaml`), and select Eval suites directly inside **Post-Apply Checks**.
- **Local Run Traces (`workspaceState`):** Automatically records secret-scrubbed spans, durations, token counts, estimated cost, and status across Chat, Team, Autopilot, Spec Meeting, CLI, API-key, and Eval runs inside VS Code `workspaceState` (`vibecode.runTraces.v1`, capped 25-run ring buffer, keeping Git clean with zero telemetry) for offline inspection in **FDE Workbench**.
- **Handover Runbook Generator (`vibecode.generateHandover`):** Generates `docs/HANDOVER.md` from your project structure, `package.json` scripts, `.env.example` variable names, Cloudflare / deploy configs, `.n8n.json` workflows, and `.vibecode/evals/` suites without calling AI or reading secret values.
- **3 FDE Starter Packs & Unified 3-Mode Persona (`Teach` / `Vibe` / `FDE`):** Added **Internal Docs RAG Chatbot**, **Hybrid Automation (Web + n8n + Cron)**, and **Internal Ops Portal** templates (each bundled with a Golden Dataset `.eval.json`), plus unified application-scoped `vibecode.persona` (`"teach" | "dev" | "fde"`) synced across Welcome, chat footer, sidebar header, status bar, and `/` commands.
- **GitHub Copilot CLI Support (Experimental, ACP):** Connect your existing **GitHub Copilot** subscription under **Use Your Existing Subscriptions** via `copilot --acp --stdio` inside isolated temporary workspace copies (with `vibecode.agents.copilotPath` override and `--allow-all*` permission-bypass flags blocked).
- **Embedded n8n Editor, Visual Graph & AI Fix:** Open local **n8n** directly inside a Vibecode editor tab, inspect `.n8n.json` node/edge topology diagrams, update existing workflows via `PUT`, pull remote workflows back to Git, and click **AI Fix** on failed execution logs.
- **Extended, Custom & Unlimited Autopilot Durations:** Autopilot and Scheduled runs now offer presets from **15 minutes** up to **8 hours**, **Custom duration...** (`1m`–`168h`, e.g. `45`, `90m`, `1.5h`, `6h`), and **No time limit** with an optional maximum round cap (`1`–`500`).

### Changed
- **Post-Apply AI Eval Cards:** Post-apply cards now display suite count, passed/total cases, P95 latency, regressions, and estimated cost for AI Eval checks, and highlight failed Eval runs as error cards with direct **Open FDE Workbench** and **Run checks** actions.
- **Slash `/` Command Menu:** Added `/fde-workbench` (**Open FDE Workbench**), `/run-evals` (**Run AI Evals**), and `/handover` (**Generate Handover Runbook**) to the `/` command menu.

### Security
- **MCP & Web-Fetch Guards:** MCP servers accept only `https://` or loopback `http://127.0.0.1` / `localhost` URLs, reject all HTTP `3xx` redirects (`redirect: "error"` semantics), store canonical-endpoint-bound Bearer tokens exclusively in VS Code `SecretStorage`, scrub secrets from tool outputs before returning them to models, enforce `"ask"` confirmation per call (never auto-approving in unattended Autopilot), and lock read-only runs/roles to `allowCommand: false` and read-only MCP tools on `access === "read"` servers. Separately, opt-in `fetch_docs` allows public `https://` only, blocks RFC1918 private IPs, loopback, link-local, cloud metadata endpoints, and IPv4-mapped/translated IPv6 literals with connect-time DNS IP pinning, enforces a 512 KB streaming byte cap, and re-prompts on cross-origin redirects.
- **Path, Eval & Secret Hygiene Across Harness, Traces & Handover:** Symlink and path-escape checks guard every harness file tool (`isSecretFile()` blocked on read and write, ambiguous multi-match `edit_file` targets rejected), `.vibecode/evals/**` and `promptfooconfig.{yaml,yml,json}` are protected by `alwaysAsks()`, `vibecode.persona` uses `"scope": "application"`, Eval hygiene scans flag leaked keys in datasets, Run Traces scrub prompt/span text before saving in `workspaceState`, and Handover generation reads only variable names from `.env.example`.

## [1.4.0] - 2026-12-27

### Added
- **Spec Meeting Mode (`Solo / Meeting`):** In the **Specs** tab, switch from **Solo** (one AI writes the spec right away) to **Meeting** so three read-only roles (**Product**, **Engineering**, **Risk**) inspect the project in parallel, the Chair summarizes agreements and real trade-offs, and differing roles debate once before pausing for your decision. Unanswered questions stay under **Open Questions** instead of being invented, and **Write spec** proposes `.vibecode/specs/{requirements,design,tasks}.md` for review with Undo.
- **AI Role Board (`vibecode.openTeamBoard`):** Replaced the long role form in the left sidebar with a compact team summary and a right-pane **AI Role Board** supporting Pointer Events drag-and-drop, click and `Alt + Arrow` keyboard controls, parallel Team/Meeting seat labels, specialist roles across three stages, fallback ordering, and instant auto-save.
- **Post-Apply Checks (`vibecode.postApplyCheck`, `vibecode.configurePostApplyChecks`):** Choose commands (tests, typecheck, lint, or **UI Check**) approved per folder in workspace storage to verify your real project after clicking **Apply**. Reuses an active **Live Preview** server when available, leaves chat unlocked while running, and offers **Fix with AI** only for failed terminal commands.
- **Smart Project Note Suggestions (`vibecode.suggestMemory`):** Locally detects conventions you repeat across turns in Chat (with zero extra AI calls) and routes Team/Autopilot `learned` notes into an editable card below the answer so you can adjust the wording before clicking **Save to notes** (`.vibecode/memory.md`).
- **Custom `/workflow-name` Commands (`vibecode.createWorkflow`, `vibecode.manageWorkflows`):** Save recurring prompts as Markdown files for **This project** (`.vibecode/workflows/*.md`) or **This computer**, invoke them from the `/` command menu with `$ARGUMENTS` and `@file` mentions, and edit or delete them anytime.
- **Usage & Estimated Cost Footer (`vibecode.showUsage`):** Reads token usage from Gemini, Claude, and OpenAI-compatible SSE streams (with session-cached 3-step `400`/`422` fallback that preserves `reasoning_effort` on custom servers), sums usage across Chat, `api-backend`, CLI, ACP, Team, Autopilot, and Meeting runs, and displays token counts, public-price estimates (`MODEL_PRICES_REVIEWED`), or CLI-reported quota below each answer.

### Changed
- **Faster Team & Autopilot Retests:** Separated library installation (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`, `npm install --no-package-lock`) from check commands in temporary copies so `node_modules` is reused across fix rounds and Autopilot rounds unless a `package.json` or lockfile changes.
- **Focused Re-review & Project Rules in Multi-Agent Runs:** Follow-up reviews receive the previous round's high-severity issues to verify fixes cleanly, and every Team, Autopilot, and Meeting role now receives `AGENTS.md` / `CLAUDE.md` rules via `readProjectRulesPrompt()`.
- **Persistent Applied Badges & Pinned Meetings:** `UndoStore.prune()` and missing undo blobs preserve `"Applied"` file badges on older messages, and active waiting **Meeting** cards stay pinned in chat storage even past the 40-message or 240 KB history cap.
- **Independent Chat AI Selection:** Saving the primary **Answering AI** in Settings no longer overwrites Team role assignments, toggles, or fallback lists.

### Security
- **Three-Layer Path Normalization & `alwaysAsks()`:** Normalized relative paths across `parseVibeFilesFromResponse()`, `canRunByItself()`, `alwaysAsks()`, and `sanitizeRelativeWorkspacePath()` so non-canonical paths (such as `.github//workflows/a.yml`, `./.vscode//tasks.json`, or nested `.git`) cannot bypass review. Under **Accept edits**, `.vibecode/memory.md`, `.vibecode/workflows/**`, and all root or nested AI instruction files (`AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules`, `.clinerules`, `.github/copilot-instructions.md`) always wait for your click.
- **Post-Apply Approval Guards:** Checks never auto-run after **Accept edits** writes files without a click, re-prompt in a modal whenever `package.json` scripts or the website open command changed since approval, and never expose **UI Check** page text to any AI prompt.
- **Double Secret Filtering for Notes & Workflows:** Candidate project notes are checked with `noteHoldsSecret()` both before showing the suggestion card and again after user edits, and custom workflow files containing secret keys or symlinks are refused before reaching any AI.

### Fixed
- **Dotfiles in AI Responses:** `parseVibeFilesFromResponse()` now keeps legitimate `.gitignore` and `.github/*` proposals instead of dropping every path starting with `.git`, while blocking `.git` and `GIT~N` segments at any folder depth.

## [1.3.0] - 2026-12-27

### Added
- **Start from a Template:** An empty project offers a personal page, a React app or an online shop, in English or Vietnamese. What only you know, such as your address, is marked for you to fill in.
- **Quick Questions:** When the first request in an empty project is short, the AI can ask up to three questions with ready answers. You can skip them, or turn them off with `vibecode.clarifyShortPrompts`.
- **Failed Commands:** When a command in the terminal fails, a card above the chat box offers **Fix with AI**. Secret keys in the output are hidden, and nothing is sent without your click.
- **Install Libraries:** A card says how many libraries of the project are missing. It shows the exact command and installs only after your yes.
- **Check This Computer:** Settings shows whether Node.js, Git, Cloudflare's `cf` and a browser are there, with the official download pages. The app installs nothing by itself.
- **No Key Needed to Start:** When the chosen AI has no key and you are signed in to another one on this computer, such as Claude Code, the app asks if that one should answer.

### Changed
- **Preview:** It now runs the `dev` command of your project, runs `cf dev`, or opens plain pages, whichever fits. The page opens beside the chat at the address the server really uses, and closing the terminal stops the server. Plain pages load again when you save a file.
- **Undo after a Restart:** Applied changes can still be undone after you close and open the app. The app keeps the last 40 changes, up to 50 MB, but not files with keys or files over 5 MB.
- **Model Menu:** The long list is now a short menu in the chat box: the models of the AI in use, more models and your other AIs. Choose a model, then how long it thinks.
- **Chat Box:** Chat / Team / Autopilot and what the AI may do with files are now next to the send button, and Vibe / Teach is at the bottom right, under the box. Send and Stop are one button: it stops the answer, and sends as soon as you write something. The empty box says what `@` and `/` do.
- **Welcome Screen:** The two ways of working are now tabs that show which one is in use, Vibe or Teach. They follow the same setting as the chat box and the status bar, which now says Vibe instead of Dev.
- **Teach:** It now always gives the whole files to apply, and explains them after that. Team follows it too.
- **Codex in Chat:** It remembers the conversation, so you no longer pay for the same history with each message.
- **Cloudflare:** The app uses an installed `cf` and asks before it installs anything.

### Security
- **What Was Checked Goes Online:** Vercel projects and Cloudflare projects with a `cloudflare.config.ts` are built on your computer, the built files are scanned for keys, and those files are published. For other Cloudflare projects your own build is scanned first, and `cf` can build again.
- **Secret Files in Every Chat:** `.env` and key files stay out of every chat, also for file names, reported problems and attached files.
- **Preview of Plain Pages:** Live Server let other computers on the same network open the project. The app now uses its own server, which only this computer can reach.
- **More Keys Found:** The scanner knows more kinds of keys. Before a deploy it reads the code, settings and built files of the project, up to 5,000 files of 5 MB, and says what it left out.
- **More Files in the AI Security Check:** The AI now also gets `.jsx`, `.vue`, `.svelte` and `.astro` files.

### Fixed
- **Plain Sites on Cloudflare:** Every page, script and picture of a site without a build now goes online. Before, only `index.html` and its styles did. For a project from an earlier version, press **Init Config** again and choose to overwrite `vite.config.ts`.
- **React and Vue Projects on Cloudflare:** Your own Vite config is kept, and the app says what to add to it.
- **Team Checks without a Lock File:** Team now offers to install the libraries before the tests of a project that has no lock file yet. Before, such tests always failed.
- **Quick Security Scan:** The result now names files that were too large to scan.

## [1.2.0] - 2026-12-27

### Added
- **Several Chats in Tabs:** The + button opens a new tab, and a list keeps all chats of the project. Up to four can work at the same time. Every tab says what its chat is doing: running, asking you, done but not seen, not finished, or seen.
- **Images & Files in Chat:** Paste a screenshot or copied files with Ctrl+V, drop them, or choose them. Several images and files fit in one message. Files with secret keys are refused.
- **All Commands in One List:** Type / in the empty chat box, or open it from the + button, to see and search everything the app can do, with a short explanation.
- **Specs with Criteria and Tasks:** Requirements now come with "When..., then..." criteria. The tasks show in the Specs tab, and one button gives a task to the AI in a chat of its own.
- **More for Specs:** Add selected code as a task or a bug, write a spec from a Git branch, write release notes from commits, and use your own templates.
- **@ Mentions:** Type @ to find a file or folder of the project.
- **Go Back:** Return to before one of your messages, and restore the files that were applied since then.
- **Waiting Messages:** Write the next message while the AI is working. It is sent when the answer is done.
- **What the AI May Do:** Plan only, ask me, or accept edits. Accepted edits can be undone. Team and Autopilot still wait for you.
- **Thinking Level:** Low, medium, high or max, for all AIs.
- **System Notifications:** When an answer is done or the AI needs you while you use another program. Turn them off with `vibecode.notifications`.
- **Guide Link:** The welcome screen and Settings link to the guide on the website, in the language of the app.
- **More AIs (experimental):** Grok Build, OpenCode and other agents that speak the Agent Client Protocol (ACP).

### Changed
- **Simpler Settings:** The AI and the language are at the top. Accounts, API keys, the AI team and the project are in groups that open on a click and say how they are set. The save button shows only when something changed.
- **Calmer Chat Panel:** The tabs replace the title line, the open tab joins the page below it, Settings is now the gear icon at the top, the Git branch is under the message box, and the buttons under the message box take fewer lines in a narrow sidebar.
- **Back to Your Main AI:** After a used-up limit, the main AI takes over again when its limit is over.
- **Applying from Chat:** Files are now checked for conflicts and secret keys, as in Team, and have an Undo button.
- **One + Button in the Chat Box:** Images and files, project files, all commands and the security check (before: **Strix Scan**) are behind one button. The security check shows above the box only while it is on.

### Security
- **Open File in Chat:** With an API key or Ollama, Chat sent the content of the open file even when it was a `.env` file, held a secret key, or was outside the project. It no longer does.
- **Secret Files in Chat:** Claude Code can no longer open `.dev.vars`, `.npmrc`, SSH keys and similar files in Chat. Codex now answers from a temporary copy without secret files, like Antigravity.
- **Accept Edits:** Files that can start a program, such as `.vscode/tasks.json`, `.husky` and GitHub workflows, now wait for your click.
- **Protected `.git` Folder:** Other Windows spellings of `.git`, such as `GIT~1`, are refused too.
- **More Keys Found:** The scanner also knows keys of Stripe, OpenRouter, Groq, xAI, Hugging Face, npm, GitLab and SendGrid. The security check hides keys in the code it sends to the AI.
- **Build Before the Scan:** For Cloudflare and Vercel, the app now runs the project's own build first, so that a key in the built files is found before they go online.

### Fixed
- **No Question for Own Links (desktop app):** The app no longer asks before it opens its own links, such as the one in a notification. Links to other extensions still ask.
- **n8n Time Zone:** A workflow the AI writes, and an n8n that the app starts, now use the time zone of the computer, so "8 AM" is 8 AM for you.
- **n8n Workflows from AI:** They no longer read `$env` values, which n8n blocks. What you must fill in is in one Settings step.
- **New Workflows and Jobs Show Up:** The n8n and Scheduled Jobs panels list a new file at once, and keep what you were typing.
- **Changed Files with Long Folders:** The file name comes first, so two files of one folder no longer look the same.
- **Clearer n8n Errors:** The app says when the API key is refused, or which step still needs an account.
- **Cloudflare Job Templates:** A job makes its own data tables on the first run, also in a local test. The extra migration step is gone.

## [1.0.3] - 2026-12-26

### Changed
- **Automatic Interface Language:** Vibecode Studio now follows the language of the computer: Vietnamese on a Vietnamese system, English on all others. Command names follow it too. The **Interface language** setting still changes the panels and messages at any time.

### Fixed
- **English Interface:** The "Done when" part of a Team plan was still in Vietnamese. Texts with a number now use the right form, such as "1 file" instead of "1 files".

## [1.0.2] - 2026-12-26

### Added
- **International Website Rules (`vibecode.siteRegion`):** Website rules now cover visitors in Vietnam, other countries, or both (default). Adds GDPR and ePrivacy, Google consent rules, CCPA, COPPA, the EU withdrawal function, the European Accessibility Act and the EU AI Act.
- **Policy Page Checks:** The website check now also looks for cookie, disclaimer, contact and about pages, `security.txt`, and trackers without a cookie consent banner.

## [1.0.1] - 2026-12-26

### Added
- **Bilingual EN / VI Interface (`vibecode.uiLanguage`):** Added `package.nls.json` and `package.nls.vi.json` manifest localization plus `auto` / `vi` / `en` UI language switching for every panel, dialog, notification, report and error message.
- **Persistent Workspace Chat History:** Recent chat threads are preserved across window reloads and IDE restarts in workspace state (`vibecode.chatHistory.v1`), with `retainContextWhenHidden` enabled on Vibecode webview views and clean live file-write indicators during streaming.

### Changed
- **Unified `1.0.1` Versioning & Forest Emerald Polish:** Aligned extension and core package versions (`1.0.1`) with Vibecode Studio Desktop, refined the Forest Emerald minimal charcoal-rail theme, and ensured a single clean startup onboarding tab without duplicate welcome tabs.
- **Production BYOK Defaults & CLI Hardening:** Updated fallback BYOK model IDs (`gemini-3.5-flash-lite`, `gpt-6-luna`, `claude-sonnet-5-6`, `qwen2.5-coder:7b`), inferred `.NET` `<AssemblyName>` / `.csproj` DLL paths for `F5` debugging, standardized `npx cf dev` / `npx cf deploy` invocations, and added priority file-cap notices to local Strix SAST scans.

### Fixed
- **Chat history after a restart:** Proposed files are kept whole or not at all, never cut off, and files that were already applied are still marked as applied.

## [1.0.0] - 2026-04-20

### Added
- **Zero-Backend BYOK & Official CLI Integrations:** Direct support for Claude Code, Codex, and Antigravity CLIs alongside Google Gemini, OpenAI, Anthropic Claude (via OS Keychain `SecretStorage`), and local OpenAI-compatible servers (Ollama, LM Studio).
- **Multi-Agent Team & Safe Staging Copy:** Coordinated Planner, Dual Parallel Coders, Peer Cross-Audit, Reviewer, and Custom Roles operating in an isolated staging directory with native VS Code Diff preview and `WorkspaceEdit` (`Ctrl+Z` Undo).
- **Beginner (`Teach`) & Pro (`Dev`) Modes:** Guided first-launch onboarding panel and one-click persona switching.
- **Multi-Cloud Deploy & Pre-Deploy Secret Scanner:** Built-in secret leak checks and deployment workflows for Cloudflare (`cf dev` / `cf deploy`), Vercel, Netlify, and GitHub Pages.
- **Local Automation Views:** Dedicated Activity Bar panels for local n8n workflow management and scheduled Cron job generation.
- **Diagnostics, `F5` Debug & Quality Checks:** `@problems` QuickFix CodeActions, automatic `.vscode/launch.json` + `.vscode/tasks.json` generation, AI Git Commit messages, headless browser UI Check, and optional Vietnam Law & SEO site checks.
- **Optional Color Themes:** Added `Vibecode Dark` and `Vibecode Light` color themes without altering existing user settings on install.
