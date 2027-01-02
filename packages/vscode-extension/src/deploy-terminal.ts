import path from "node:path";
import * as vscode from "vscode";
import type { Ran } from "./deploy-result.ts";
import { MAX_RAW_CHARS } from "./terminal-failure.ts";

/** Runs commands where the user sees them and can answer their questions, and learns how they end. */

const SHELL_WAIT_MS = 8_000;
/** The last output can come a moment later than the end. */
const LAST_OUTPUT_MS = 150;

export interface TerminalOptions {
  readonly cwd?: vscode.Uri;
  readonly env?: Record<string, string>;
}

let last: vscode.Terminal | undefined;

/**
 * On Windows always PowerShell: cmd and WSL do not tell how a command ended. The variable only counts
 * for this one terminal. Without it a new Windows refuses the scripts that npm installs for `npx` and `cf`.
 */
function openTerminal(name: string, { cwd, env }: TerminalOptions): vscode.Terminal {
  if (process.platform !== "win32") return vscode.window.createTerminal({ name, cwd, env });
  return vscode.window.createTerminal({
    name,
    cwd,
    env: { ...env, PSExecutionPolicyPreference: "RemoteSigned" },
    shellPath: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
  });
}

function shellOf(terminal: vscode.Terminal): Promise<vscode.TerminalShellIntegration | undefined> {
  if (terminal.shellIntegration) return Promise.resolve(terminal.shellIntegration);
  return new Promise((resolve) => {
    const done = (shell?: vscode.TerminalShellIntegration): void => {
      clearTimeout(timer);
      changed?.dispose();
      closed.dispose();
      resolve(shell);
    };
    const timer = setTimeout(done, SHELL_WAIT_MS);
    // An older editor does not have this.
    const changed = vscode.window.onDidChangeTerminalShellIntegration?.((e) => e.terminal === terminal && done(e.shellIntegration));
    const closed = vscode.window.onDidCloseTerminal((t) => t === terminal && done());
  });
}

function follow(terminal: vscode.Terminal, shell: vscode.TerminalShellIntegration, command: string): Promise<Ran> {
  return new Promise((resolve) => {
    let output = "";
    let execution: vscode.TerminalShellExecution | undefined;
    const done = (ran: Ran): void => {
      ended.dispose();
      closed.dispose();
      resolve(ran);
    };
    const ended = vscode.window.onDidEndTerminalShellExecution((e) => {
      if (e.execution !== execution) return;
      setTimeout(() => done(e.exitCode === undefined ? { kind: "unknown" } : { kind: "ended", exitCode: e.exitCode, output }), LAST_OUTPUT_MS);
    });
    const closed = vscode.window.onDidCloseTerminal((t) => t === terminal && done({ kind: "closed" }));
    execution = shell.executeCommand(command);
    void (async () => {
      try {
        for await (const chunk of execution.read()) output = (output + chunk).slice(-MAX_RAW_CHARS);
      } catch {
        // The terminal was closed.
      }
    })();
  });
}

/** One after the other. The first one that fails is the last. */
export async function runFollowed(name: string, commands: readonly string[], options: TerminalOptions = {}): Promise<Ran> {
  // An open one can be in another folder by now.
  last?.dispose();
  const terminal = openTerminal(name, options);
  last = terminal;
  terminal.show(true);
  const shell = await shellOf(terminal);
  if (terminal.exitStatus !== undefined) return { kind: "closed" };
  if (!shell) {
    for (const command of commands) terminal.sendText(command, true);
    return { kind: "unknown" };
  }
  let ran: Ran = { kind: "unknown" };
  for (const command of commands) {
    ran = await follow(terminal, shell, command);
    if (ran.kind !== "ended" || ran.exitCode !== 0) break;
  }
  return ran;
}

/** Ctrl+C, as the user would press it. */
export const stopFollowed = (): void => last?.sendText("\u0003", false);
