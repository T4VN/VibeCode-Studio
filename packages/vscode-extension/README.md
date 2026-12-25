# Vibecode AI (`t4vn.vibecode-ai`)

Standards-compliant VS Code Extension for **Zero-Backend BYOK AI Coding, Teaching, Debugging, and Deployments** (Cloudflare, Vercel, Netlify, GitHub Pages) by T4VN.

## Symbiotic VS Code Extension Architecture

`t4vn.vibecode-ai` lives directly inside the standard VS Code Extension Host and integrates with the ecosystem rather than replacing it:

- **T4VN OIDC PKCE (`src/auth.ts`):** Signs in via `https://account.t4vn.com` (`client_id: "vibecode-app"`) using `vscode.UriHandler` (`vibecode://` / `vscode://`) or `127.0.0.1:49155` loopback, keeping the `access_token` strictly in RAM.
- **OS Keychain BYOK (`src/secrets.ts`):** Stores AI provider keys in `context.secrets` (`SecretStorage`), never sent to any Vibecode backend.
- **Ecosystem Bridge (`src/ecosystem-bridge.ts`):** Inspects `CURATED_VSCODE_EXTENSIONS` (`GitLens`, `Error Lens`, `ESLint`, `Prettier`, `Live Server`, `Python`, `rust-analyzer`, `CodeLLDB`, `C#`, etc.), reads live Git context from `vscode.git`, delegates Live Preview to `ritwickdey.LiveServer` (with `cf dev` fallback), and offers 1-click pack installation.
- **Native Diff & Undo (`src/diff-apply.ts`):** Uses `vscode.diff` with a `vibecode-proposed` `TextDocumentContentProvider` and applies changes via `vscode.WorkspaceEdit` so `Ctrl+Z` works natively.
- **Language-Server Diagnostics (`src/diagnostics.ts`):** Provides `QuickFix` lightbulbs (`VibecodeCodeActionProvider`) on diagnostics from any installed language server and collects `@problems` context.
- **One-Click F5 Debug & Deploy (`src/deploy-debug.ts`):** Generates `.vscode/launch.json` and `.vscode/tasks.json` via `generateVscodeDebugAndTasks`, checks required debuggers, and runs local previews, deploys and tests in VS Code's Integrated Terminal. Every deploy scans for secret keys first.
