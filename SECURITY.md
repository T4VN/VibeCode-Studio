# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Vibecode Studio**, please do **not** open a public GitHub issue. Report it privately to `security@t4vn.com` with reproduction steps and affected components.

## Why Open-Sourcing Vibecode Studio Does Not Compromise `account.t4vn.com`

1. **Zero Secrets in Repository:** this repo contains no client secrets, signing keys, or database credentials. `vibecode-app` is an OIDC public client.
2. **OIDC PKCE `S256`:** the app signs in through the system browser with a loopback callback (`http://127.0.0.1:49155/callback`). The T4VN session is held only in memory.

## Additional Security Guarantees

1. **Zero-Backend BYOK AI Relay:** AI API keys are sent only to the provider they belong to, never to a T4VN server. An n8n API key is used only for the n8n address it was entered for. Keys are kept in the operating system's secret storage and can be wiped in Settings.
2. **Secret Leak Guardrail:** `scanFilesForLeakedSecrets` warns before applying agent changes that contain secret keys, and before a deploy. Files that usually hold keys (`isSecretFile()`) are never sent to an AI by the app, and Claude Code is told to refuse them in Chat.
3. **Subscription CLIs:** Claude Code, Codex and Antigravity run as separate official programs that hold their own sign-in; Vibecode never reads or stores their tokens and never disables their permission checks. Team mode, and Chat with Codex or Antigravity, work in a temporary copy without `.env` and key files. The copy of a chat stays until its tab is closed or the app ends, and is brought up to date before every message. A CLI other than Claude Code could still open files elsewhere on the computer if its own sandbox allows reading them. A Team role that uses an API key or a custom server sends project files to that provider, straight from the user's computer. That copy is not a sandbox: check commands the user approves run agent-written code with the user's own permissions. Autopilot and scheduled runs use only the check commands the user approved, skip them when an agent rewrote the `package.json` scripts, and wait for the user to apply the result. Notes in `.vibecode/memory.md` are sent to every agent, so a cloned project can contain text that tries to steer them. Feedback is sent to `account.t4vn.com` with the T4VN session, without code or chat.
4. **Commands and Previews:** The app runs a command of a project only in a folder the user trusts, and installs libraries or tools only after showing the exact command. Output of a failed terminal command stays on the computer until the user clicks **Fix with AI**; keys, passwords and tokens in it are hidden first, and a log that still looks like it holds a key is left out. A preview of plain pages listens on this computer only and refuses secret files.
5. **Undo Copies:** To undo applied changes after a restart, the app keeps the earlier files in the editor's own storage for that project. Secret files, files with a found key and large files are not kept.
