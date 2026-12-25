# Vibecode Studio

**English** | [Tiếng Việt](README.md)

**Vibecode Studio** (**MIT** License) is a desktop app for coding with AI, built on Code-OSS / VSCodium and the `t4vn.vibecode-studio` extension. It runs on your own API key, your Claude / ChatGPT / Google plan through the official CLIs, or Ollama on your computer.

**User guide with screenshots (Vietnamese):** [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## Highlights

- **Chat, Team and Autopilot:** ask and edit, give work to a Planner → Coder → Reviewer team, or let AI work for longer and on a schedule. Team and Autopilot work in a temporary copy; your project changes only when you click Áp dụng (Apply).
- **Your own AI:** API keys (Gemini, OpenAI, Claude), official CLIs (Claude Code, Codex, Antigravity) or Ollama. Requests go straight from your computer to the provider, never through a T4VN server. API keys are kept in the operating system's secret storage. Model lists come from the account or key you are using.
- **Dev and Teach:** short answers for professionals, or step-by-step explanations for learners.
- **A team you can shape:** add your own roles, look for conflicts before any code is written, and use UI Check (off by default) to open the site in a hidden browser and report page errors.
- **Debug, Git, deploy:** creates the F5 setup, writes commit messages, and puts your site on Cloudflare, Vercel, Netlify or GitHub Pages with your account. The app scans for secret keys first.
- **Scheduled jobs and n8n:** create jobs that run online on a schedule, and let AI build n8n workflows that run on your computer.
- **Local security scan:** finds common weaknesses without calling AI, and warns when changes contain secret keys.
- **Vietnam website rules (optional):** reminds the AI of Vietnamese law and SEO when it builds a website, with a check that calls no AI. This is not legal advice.
- **T4VN sign-in (optional):** OIDC PKCE through `account.t4vn.com`, used to send feedback. See [SECURITY.md](SECURITY.md).

**Supported computers:** Windows x64, Macs with Apple silicon (M1 or later), and Ubuntu or Debian x64. There is no public release yet, so build it from source as shown below.

## Monorepo Layout

- `packages/vscode-extension` (`t4vn.vibecode-studio`): the extension with all features, packaged as `.vsix`.
- `packages/studio-ui` (`@vibecode/studio-ui`): shared core: AI requests, debug setup, security scan.
- `packages/deployers` (`@vibecode/deployers`): Cloudflare starter project, deploy setup and schedules for each platform, and secret key scanner.
- `apps/desktop` (`@vibecode/desktop`): builds the app from VSCodium + Open VSX + the extension. Release guide (Vietnamese): [docs/desktop-release.md](docs/desktop-release.md).

## Development

```bash
npm install
npm run typecheck
npm run build:ext     # Needed before the tests
npm run test
npm run build:desktop # Assemble standalone Vibecode.exe / Vibecode.app
npm run start:desktop # Launch Vibecode Studio Desktop
```

## License

Released under the [MIT License](LICENSE) - Copyright (c) 2026 T4VN.
