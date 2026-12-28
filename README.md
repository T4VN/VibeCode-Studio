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

![Vibecode Studio after the AI team added a cart to a coffee shop site: the changed files on the left, the code on the right](docs/images/en/team-applied.png)

<sub>The app is in English, or in Vietnamese on a Vietnamese computer. You can change this in the settings.</sub>

## Why Vibecode Studio?

- **Use the AI you already pay for.** Sign in with your Claude, ChatGPT or Google plan through the official CLIs (Claude Code, Codex, Antigravity, and as an experiment Grok Build, OpenCode, Kiro CLI and other ACP agents), use your own API key (Gemini, OpenAI, Claude), or run Ollama on your computer.
- **You stay in control.** Team and Autopilot work in a temporary copy. You read the diff, then click Apply. Changed your mind? Undo it.
- **No server in the middle.** Requests go straight from your computer to your AI provider. API keys are kept in the operating system's secret storage, and editor telemetry is turned off.
- **A familiar editor.** Built on Code-OSS / VSCodium, with extensions from Open VSX.

### One AI studio for every level

- **Beginners & non-coders (`Teach`):** Describe websites and tools naturally, get step-by-step explanations, preview live, and publish in clicks.
- **Professional developers (`Vibe`):** Concise responses, line-by-line diffs, coordinated AI roles, built-in Git, BYOK / Ollama, and Open VSX extensions.
- **Forward Deployed Engineers (`FDE`):** Ship live MVPs in hours, build and debug local **n8n** workflows inside the editor, run **Cloudflare** online schedules, scan for leaked secrets, and deploy across clouds in 1 click.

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

1. Open a project folder.
2. Click the cactus icon on the left, or press `Ctrl+Alt+I`.
3. Click the gear icon at the top of the panel, then choose your AI plan, enter an API key, or use Ollama.
4. Write what you want, look at the changes, and click Apply.

You do not need a T4VN account to use AI.

![A proposed fix: the AI explains the bug on the left, and the diff opens on the right](docs/images/en/diff.png)

## Features

| | |
|---|---|
| **Chat** | Ask about your code or fix something small, with a diff for every change. Paste screenshots and files, name project files with `@`, and run several chats at the same time |
| **You choose the freedom** | Plan only, ask before each change, or accept edits with undo. Secret files, runnable configs and AI instruction files still wait for your click |
| **Post-apply checks** | Run the test, typecheck or UI Check commands you approved for this folder right after applying files |
| **Project notes & `/workflows`** | Offers to save repeated conventions to `.vibecode/memory.md` after you review the wording, and turns frequent requests into reusable `/custom-name` commands |
| **Usage & cost footer** | Shows token counts, estimated API key cost or CLI-reported quota below each answer |
| **Templates** | Start with a personal page, a React app or a sample online shop, ready to run |
| **Specs (`Solo` & `Meeting`)** | Write a spec with one AI in **Solo**, or let Product, Engineering and Risk weigh in and debate once in **Meeting** so you decide trade-offs before writing the spec |
| **Team & AI Role Board** | A Planner, a Coder and a Reviewer share the work. Assign models, specialist roles and fallbacks on the drag-and-drop **AI Role Board** |
| **Autopilot** | Give a goal and let the team work for longer, now or on a schedule. You apply the result |
| **Vibe and Teach** | Short answers for professionals, or step-by-step explanations for learners |
| **Deploy** | Cloudflare, Vercel, Netlify or GitHub Pages, with your own account. The app scans for secret keys first |
| **Preview** | Runs your project and opens it beside the chat. When a command fails, one click asks the AI to fix it |
| **Debug and Git** | Creates the `F5` setup, fixes reported problems and writes commit messages |
| **All commands** | Type `/` in the chat box to search everything the app can do |
| **Automation** | Open **n8n** directly inside the editor, preview `.n8n.json` visual graphs, update (`PUT`), pull back to Git, run **AI Fix** on failed executions, and deploy **Cloudflare** online schedules |
| **UI Check** (optional) | Opens your site in a hidden browser and reports page errors |
| **Security scan** | Finds common weaknesses on your computer, without calling AI |
| **Website rules** (optional) | Reminds the AI of privacy law (Vietnam, EU, US), policy pages and SEO. This is not legal advice |

Full guide with screenshots: [English](https://vibecode.t4vn.com/en/guide) | [Vietnamese](docs/huong-dan-su-dung.md)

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
