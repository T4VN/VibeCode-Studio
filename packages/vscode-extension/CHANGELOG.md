# Changelog

All notable changes to the **Vibecode Studio** (`t4vn.vibecode-studio`) VS Code extension are documented in this file.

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
