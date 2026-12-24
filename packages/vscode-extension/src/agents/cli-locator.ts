import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runProcess } from "./cli-process.ts";
import type { CliAgentId } from "./types.ts";

export interface CliInfo {
  readonly id: CliAgentId;
  readonly label: string;
  readonly binary: string;
  readonly installCommand: { readonly win32: string; readonly posix: string };
  readonly loginArgs: readonly string[];
  readonly statusArgs: readonly string[];
  /** With one of these set, the CLI may bill per API call instead of using the subscription. */
  readonly billingEnvVars: readonly string[];
}

export const CLI_INFO: Readonly<Record<CliAgentId, CliInfo>> = {
  "claude-code": {
    id: "claude-code",
    label: "Claude Code",
    binary: "claude",
    installCommand: {
      win32: "irm https://claude.ai/install.ps1 | iex",
      posix: "curl -fsSL https://claude.ai/install.sh | bash",
    },
    loginArgs: ["auth", "login"],
    statusArgs: ["auth", "status", "--json"],
    billingEnvVars: ["ANTHROPIC_API_KEY"],
  },
  codex: {
    id: "codex",
    label: "Codex",
    binary: "codex",
    installCommand: {
      win32: "irm https://chatgpt.com/codex/install.ps1 | iex",
      posix: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    },
    loginArgs: ["login"],
    statusArgs: ["login", "status"],
    billingEnvVars: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  },
  antigravity: {
    id: "antigravity",
    label: "Antigravity",
    binary: "agy",
    installCommand: {
      win32: "irm https://antigravity.google/cli/install.ps1 | iex",
      posix: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
    },
    loginArgs: ["login"],
    statusArgs: ["login", "--status"],
    billingEnvVars: ["GEMINI_API_KEY"],
  },
};

function isRunnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Looks a program up in PATH. Relative PATH entries are ignored, so a file inside the opened
 * project can never be picked. On Windows only `.exe` counts: `.cmd` shims need a shell.
 */
export function findOnPath(binary: string): string | null {
  const file = process.platform === "win32" ? `${binary}.exe` : binary;
  for (const entry of (process.env.PATH ?? "").split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, "");
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, file);
    if (isRunnable(candidate)) return candidate;
  }
  return null;
}

/** An editor that is already open does not see PATH changes made by an installer. */
function defaultInstallDirs(id: CliAgentId): string[] {
  const dirs = [path.join(os.homedir(), ".local", "bin")];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    if (id === "codex") dirs.unshift(path.join(local, "Programs", "OpenAI", "Codex", "bin"));
    if (id === "antigravity") dirs.unshift(path.join(local, "agy", "bin"));
  } else {
    dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  }
  return dirs;
}

export function locateCli(id: CliAgentId, configuredPath = ""): string | null {
  const override = configuredPath.trim();
  if (override) {
    const usable =
      path.isAbsolute(override) &&
      isRunnable(override) &&
      (process.platform !== "win32" || /\.exe$/i.test(override));
    return usable ? override : null;
  }
  const { binary } = CLI_INFO[id];
  const file = process.platform === "win32" ? `${binary}.exe` : binary;
  return (
    findOnPath(binary) ??
    defaultInstallDirs(id)
      .map((dir) => path.join(dir, file))
      .find(isRunnable) ??
    null
  );
}

export interface CliStatus {
  readonly id: CliAgentId;
  readonly path: string | null;
  readonly version: string | null;
  readonly auth: "signed-in" | "signed-out" | "unknown";
}

export async function readCliStatus(id: CliAgentId, configuredPath = ""): Promise<CliStatus> {
  const cliPath = locateCli(id, configuredPath);
  if (!cliPath) return { id, path: null, version: null, auth: "unknown" };

  const capture = async (args: readonly string[]) => {
    let stdout = "";
    const result = await runProcess({
      command: cliPath,
      args,
      cwd: os.homedir(),
      timeoutMs: 15_000,
      onStdout: (chunk) => {
        stdout = (stdout + chunk).slice(0, 20_000);
      },
    });
    return { ...result, stdout };
  };
  const [version, status] = await Promise.all([
    capture(["--version"]),
    capture(CLI_INFO[id].statusArgs),
  ]);

  // All three CLIs document exit code 0 as signed in and 1 as signed out.
  const auth =
    status.ending !== "exit"
      ? "unknown"
      : status.exitCode === 0
        ? "signed-in"
        : status.exitCode === 1
          ? "signed-out"
          : "unknown";
  return {
    id,
    path: cliPath,
    version: /\d+\.\d+\.\d+[\w.-]*/.exec(version.stdout)?.[0] ?? null,
    auth,
  };
}
