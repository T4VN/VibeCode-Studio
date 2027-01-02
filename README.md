<div align="center">

<img src="apps/desktop/branding/icon-128.png" width="96" height="96" alt="Vibecode Studio logo">

# Vibecode Studio

**The free, open-source AI code editor that uses the AI you already have.**

An AI team plans, codes and reviews in a safe copy of your project. Nothing changes until you click Apply.

[![Latest release](https://img.shields.io/github/v/release/T4VN/VibeCode-Studio?label=release&color=1f7a4d)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![MIT License](https://img.shields.io/badge/license-MIT-1f7a4d)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/T4VN/VibeCode-Studio?color=1f7a4d)](https://github.com/T4VN/VibeCode-Studio/stargazers)

[![Download for Windows](https://img.shields.io/badge/Download-Windows-1f7a4d?style=for-the-badge)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![Download for macOS](https://img.shields.io/badge/Download-macOS-1f7a4d?style=for-the-badge&logo=apple)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![Download for Linux](https://img.shields.io/badge/Download-Linux-1f7a4d?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/T4VN/VibeCode-Studio/releases/latest)

**English** | [Tiếng Việt](README.vi.md) | [Website](https://vibecode.t4vn.com/en/) | [Watch the demo](https://vibecode.t4vn.com/en/#demo)

</div>

![Studio: talk to the AI on the left, the running page on the right](docs/images/en/studio-build.png)

<sub>The app is in English, or in Vietnamese on a Vietnamese computer. You can change this in the settings. The answers of the AI and the address of the page in the pictures are examples.</sub>

## New in 2.0: Studio

One window from an idea to a page online, without knowing how to code.

1. **Say what you want.** Choose an AI once, pick a name, and the page appears next to the chat.
2. **Point at what to change.** Click a place on the page, then write what should be different.
3. **Test.** The app clicks through the page like a visitor and shows the step that broke. You can export the tests for Playwright.
4. **Deploy.** The app only says that it is done when there is a real address.

![The Test step: all tests passed](docs/images/en/studio-test.png)

The editor, the AI team, Autopilot, n8n and FDE Workbench are all still there, under **Advanced tools**. When you update from 1.x, the app asks which interface you want.

## Why Vibecode Studio?

- **Use the AI you already pay for.** Sign in with your Claude, ChatGPT, Google or GitHub Copilot plan through the official CLIs (Claude Code, Codex, Antigravity, and as an experiment Grok Build, OpenCode, Kiro CLI, GitHub Copilot CLI and other ACP agents), use your own API key (Gemini, OpenAI, Claude), or run Ollama on your computer.
- **You stay in control.** Team and Autopilot work in a temporary copy. You read the diff, then click Apply. Changed your mind? Undo it.
- **No server in the middle.** Requests go straight from your computer to your AI provider. API keys are kept in the operating system's secret storage, and editor telemetry is turned off.
- **A familiar editor.** Built on Code-OSS / VSCodium, with extensions from Open VSX.

### One AI studio for every level

- **Beginners & non-coders (`Teach`):** Describe websites and tools naturally, get step-by-step explanations, preview live, and publish in clicks.
- **Professional developers (`Vibe`):** Concise responses, line-by-line diffs, coordinated AI roles, built-in Git, BYOK / Ollama, and Open VSX extensions.
- **Forward Deployed Engineers (`FDE`):** Open **FDE Workbench** for controlled AI Harness tools & whitelisted **MCP** servers, run Promptfoo-compatible local **AI Evals** and inspect **Run Traces**, start from FDE templates, generate `docs/HANDOVER.md` runbooks, debug **n8n** workflows inside the editor, and deploy in 1 click.

![FDE Workbench: controlled MCP servers, Promptfoo-compatible local AI Evals, local Run Traces, and 1-click Handover Runbook](docs/images/en/fde-workbench.png)

## Download

Get the file for your computer from the [latest release](https://github.com/T4VN/VibeCode-Studio/releases/latest):

| Your computer | File | Updates |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Automatic |
| Mac with Apple silicon (M1 or later) | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Automatic |
| Ubuntu or Debian x64 | `Vibecode-Studio-linux-x64-<version>.deb` | The app tells you when there is a new version |

The Windows build is not signed yet, so SmartScreen may show a warning. Only open files from the releases page above.

**Already use VS Code, Cursor or Windsurf?** Install the extension from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=t4vn.vibecode-studio) or [Open VSX](https://open-vsx.org/extension/t4vn/vibecode-studio):

```bash
code --install-extension t4vn.vibecode-studio
```

## Get started

1. Open the app, write what you want to make and click **Start**.
2. Choose an AI: a plan you have, a Gemini API key, or start from a template without an AI.
3. Name the project, then change the page by writing or by pointing at it.
4. Click **Test**, then **Deploy**.

In the full editor, or with the extension in VS Code:

1. Open a project folder.
2. Click the cactus icon on the left, or press `Ctrl+Alt+I`.
3. Click the gear icon at the top of the panel, then choose your AI plan, enter an API key, or use Ollama.
4. Write what you want, look at the changes, and click Apply.

You do not need a T4VN account to use AI.

![A proposed fix: the AI explains the bug on the left, and the diff opens on the right](docs/images/en/diff.png)

## Features

| | |
|---|---|
| **Studio** (Desktop) | **Build**, **Test** and **Deploy** in one window. Point at what to change on the page, run tests in a hidden browser without using an AI, and export them for Playwright |
| **Chat & `/compact`** | Ask about your code or fix something small, with a diff for every change. Paste screenshots and files, name project files with `@`, compact long threads with `/compact` (keeping Undo intact), and run several chats at the same time with Patience 3-way merging (plus optional anchor-verified **AI Merge Arbiter**) |
| **You choose the freedom** | Plan only, ask before each change, or accept edits with undo. Secret files, runnable configs, specs, hooks, Eval datasets, AI instruction files and AI-merged conflicts still wait for your click |
| **Post-apply checks & Hooks** | Run approved test, typecheck, local AI Eval or UI Check commands after applying files, plus opt-in **Safe Local Event Hooks** (`.vibecode/hooks.json` on save, task completion, or before commit) |
| **FDE Workbench (`MCP` · `Eval` · `Trace`)** | Unified in-copy tool & check loop across API, CLI and ACP (`commandLoopMode`), whitelisted HTTPS/localhost MCP servers (`SecretStorage` tokens & `onDemandOnly` loading), Golden Dataset `.eval.json` suites, local Run Traces in `workspaceState` (zero telemetry), and `docs/HANDOVER.md` runbooks (with static Cron & Multi-Spec rollups) |
| **Project notes & Vibecode Powers** | Saves repeated conventions to `.vibecode/memory.md` after you review the wording, and turns `.vibecode/workflows/*.md` into `/custom-name` commands or contextual **Vibecode Powers** (`triggers`, `mcp`, `autoActivate`) |
| **Usage & cost footer** | Shows token counts, estimated API key cost or CLI-reported quota below each answer |
| **Templates & Team Spaces** | Start with a personal page, a React app, an online shop, 3 **Self-Hosted Team Spaces** on Cloudflare Workers + D1 (Content Planner, Design Board, Event & Q&A Hub), or 3 FDE starter packs (RAG Chatbot, Hybrid Automation, Ops Portal) |
| **Multi-Spec (`Solo` & `Meeting`)** | Manage multiple `feature`, `bugfix`, and `quick` specs under `.vibecode/specs/<slug>/` in **Solo** or 3-seat read-only **Meeting** mode |
| **Team, `Flow ↔ Board` & Live Feed** | Planner, parallel Coders and Reviewer share the work with an identical-error **Circuit-Breaker**. Switch the **AI Role Board** between **Column Board** and SVG **Flow Diagram**, watch real-time `thinking` in **AI Live Feed** (`/live-feed`), steer or pause mid-run, and consult read-only **Roundtable** roles |
| **Autopilot** | Give a goal and let the team work for 15m–8h, a custom duration (up to 168h), or unlimited time with an optional round limit, now or on a schedule. You apply the result |
| **Vibe, Teach & FDE** | Concise output for pros (`Vibe`), step-by-step explanations for learners (`Teach`), or eval- & handover-focused delivery (`FDE`) |
| **Deploy** | Cloudflare, Vercel, Netlify or GitHub Pages, with your own account. The app scans for secret keys first |
| **Preview** | Runs your project and opens it beside the chat. When a command fails, one click asks the AI to fix it |
| **Debug and Git** | Creates the `F5` setup, fixes reported problems and writes commit messages |
| **All commands** | Type `/` in the chat box to search everything the app can do |
| **Automation** | Open **n8n** directly inside the editor, drag-and-drop & quick-edit `.n8n.json` visual graphs (`Ctrl+Z`, proactive credential checks), update (`PUT`), pull back to Git, run **AI Fix** on failed executions, and deploy **Cloudflare** online schedules |
| **UI Check** (optional) | Opens your site in a hidden browser and reports page errors |
| **Security scan** | Finds common weaknesses on your computer, without calling AI |
| **Website rules** (optional) | Reminds the AI of privacy law (Vietnam, EU, US), policy pages and SEO. This is not legal advice |

![AI Role Board: drag-and-drop multi-provider Planner, parallel Coders, Reviewer, specialists, and fallbacks](docs/images/en/team-board.png)

Full guide with screenshots: [English](https://vibecode.t4vn.com/en/guide) | [Vietnamese](docs/huong-dan-su-dung.md)

## How it compares

Vibecode Studio does not build a new AI model; it connects and coordinates the AI plans and APIs you already have, focusing on **safe control**, **multi-role workflows**, and **an end-to-end path from spec to deployment**.

| Criteria | Vibecode Studio | Google Antigravity | Claude (Pro / Claude Code) | GitHub Copilot |
|---|---|---|---|---|
| **Form factor** | Standalone distribution built from Code-OSS / VSCodium & extension for VS Code / Cursor / Windsurf | Standalone IDE, Desktop App, extensions (VS Code, JetBrains…), CLI (`agy`) & SDK | Claude Desktop app (MCP, Cowork) & Claude Code (CLI / extension) | IDE extension (VS Code, JetBrains…) & Copilot CLI |
| **How AI works** | Multi-role (Chat, Spec Solo/Meeting, Team Planner → Coder → Reviewer, Autopilot, AI Role Board) | Agentic IDE with Agent, Orchestrator & Subagents executing multi-step tasks | Conversational assistant & coding agent reading/editing files and running commands | Inline autocomplete, Chat & multi-file Agent mode |
| **AI model sources** | Open choice (BYOK API keys, local Ollama, or official CLIs: Claude Code, Codex, Antigravity, GitHub Copilot CLI, ACP) | Gemini ecosystem plus third-party models (depending on plan) | Anthropic Claude models (Sonnet, Opus, Haiku) | Multiple models (GPT, Claude, Gemini…) within GitHub's plan |
| **Code safety** | Team, Autopilot and Spec Meeting run in a temporary copy; Chat uses Diff & Undo, blocking `.env`/secret files | Edits in the workspace with permission controls and Git/diff review | Depends on granted MCP folder permissions or Claude Code project permissions | Edits open files directly with per-hunk Accept/Reject and Git |
| **Privacy & data** | Zero-server, telemetry stripped, calls providers directly or runs 100% locally via Ollama | Subject to Google cloud infrastructure and data policies | Subject to Anthropic cloud infrastructure and data policies | Subject to GitHub cloud infrastructure and data policies |
| **Standout features** | Embedded & AI-debuggable n8n, FDE Workbench (`MCP`, `AI Eval`, `Run Trace`, `HANDOVER.md`), deploy & schedules for Cloudflare / Vercel / Netlify / GitHub Pages, security scan, UI Check, `Teach` mode, website rules (VN/EU/US — not legal advice) | Deep Google ecosystem integration, multimodal support, and built-in browser/tooling | Strong long-context comprehension, MCP ecosystem, and terminal-native Claude Code | Deepest GitHub integration (PRs, Issues, Actions) and fast inline completions |
| **Pricing** | Free & open-source app (MIT); pay only your own API/AI plan, or free with Ollama | Free tier (quota-limited) and paid plans (AI Pro / Ultra / Workspace) | Monthly Claude subscription or pay-as-you-go API | Limited free tier or monthly GitHub subscription |

### Key differences and trade-offs

- **Cross-role checks:** Instead of one AI writing and checking its own work, Vibecode Studio separates Planner, Coder, and Reviewer (which can use different providers) to catch issues before you apply changes.
- **No vendor lock-in:** Reuse your existing Claude (Claude Code), ChatGPT (Codex), Google Antigravity plan, API keys, or local Ollama without buying another AI subscription.
- **Spec-to-production in one window:** Combines specs, coding, n8n, local AI Evals, secret scanning, and multi-platform deployment in one place.
- **Convenience trade-off:** Best suited for multi-file features, new projects, learning (`Teach`), and customer deployments (`FDE`); if you mainly want fast line-by-line autocomplete while typing, GitHub Copilot remains lighter.

## Contributing

Bug reports, ideas and pull requests are welcome. [Open an issue](https://github.com/T4VN/VibeCode-Studio/issues), or fork the repository and build it with Node.js LTS and Git:

```bash
npm install
npm run typecheck
npm run build:ext     # Needed before the tests
npm run test
npm run build:desktop # Builds the desktop app
npm run start:desktop # Opens it
```

| Folder | What it holds |
|---|---|
| `packages/vscode-extension` | The extension with all features, packaged as `.vsix` |
| `packages/studio-ui` | Shared core: AI requests, debug setup, security scan |
| `packages/deployers` | Deploy setup and schedules for each platform, and the secret key scanner |
| `apps/desktop` | Builds the app from VSCodium, Open VSX and the extension ([release guide, in Vietnamese](docs/desktop-release.md)) |

Read [AGENTS.md](AGENTS.md) for the architecture and security rules. Found a security problem? Please report it privately, as described in [SECURITY.md](SECURITY.md).

**If Vibecode Studio helps you, a ⭐ helps other people find it.**

## License

[MIT](LICENSE) - Copyright (c) 2026 T4VN.
