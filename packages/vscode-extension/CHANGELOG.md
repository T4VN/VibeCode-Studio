# Changelog

All notable changes to the **Vibecode Studio** (`t4vn.vibecode-studio`) VS Code extension are documented in this file.

## [1.0.0] - 2026-04-20

### Added
- **Zero-Backend BYOK & Official CLI Integrations:** Direct support for Claude Code, Codex, and Antigravity CLIs alongside Google Gemini, OpenAI, Anthropic Claude (via OS Keychain `SecretStorage`), and local OpenAI-compatible servers (Ollama, LM Studio).
- **Multi-Agent Team & Safe Staging Copy:** Coordinated Planner, Dual Parallel Coders, Peer Cross-Audit, Reviewer, and Custom Roles operating in an isolated staging directory with native VS Code Diff preview and `WorkspaceEdit` (`Ctrl+Z` Undo).
- **Beginner (`Teach`) & Pro (`Dev`) Modes:** Guided first-launch onboarding panel and one-click persona switching.
- **Multi-Cloud Deploy & Pre-Deploy Secret Scanner:** Built-in secret leak checks and deployment workflows for Cloudflare (`cf dev` / `cf deploy`), Vercel, Netlify, and GitHub Pages.
- **Local Automation Views:** Dedicated Activity Bar panels for local n8n workflow management and scheduled Cron job generation.
- **Diagnostics, `F5` Debug & Quality Checks:** `@problems` QuickFix CodeActions, automatic `.vscode/launch.json` + `.vscode/tasks.json` generation, AI Git Commit messages, headless browser UI Check, and optional Vietnam Law & SEO site checks.
- **Optional Color Themes:** Added `Vibecode Dark` and `Vibecode Light` color themes without altering existing user settings on install.
