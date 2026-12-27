import * as vscode from "vscode";
import { MAX_RAW_CHARS, sanitizeTerminalFailure, stoppedByUser, type RawFailure, type TerminalFailure } from "./terminal-failure.ts";

/** They answer "nothing found" with an exit code too. */
const NOT_AN_ERROR = /^\s*(?:grep|rg|findstr|diff|test|where|where\.exe|which|exit|fc)\b/i;
/** Installing or signing in to a tool: nothing that an AI could fix in the project. */
const SETUP = /\b(?:auth\s+login|login|logout|install\s+(?:-g|--global)|vercel\s+link|install\.(?:ps1|sh))\b/i;

export class TerminalErrorTracker implements vscode.Disposable {
  readonly #onChange: (failure: TerminalFailure | null) => void;
  readonly #subscriptions: vscode.Disposable[] = [];
  readonly #outputs = new Map<vscode.TerminalShellExecution, { text: string }>();
  /** What the failure on screen came from, so that it goes away when that works again. */
  #source: unknown = null;
  /** The last error a shell told about. */
  #lastError = { exitCode: 0, at: 0 };

  constructor(onChange: (failure: TerminalFailure | null) => void) {
    this.#onChange = onChange;
    // An older editor and a shell without the integration do not have these.
    this.#subscriptions.push(
      ...[
        vscode.window.onDidStartTerminalShellExecution?.((e) => void this.#collect(e.execution)),
        vscode.window.onDidEndTerminalShellExecution?.((e) => {
          // The last output can come a moment later than the end.
          setTimeout(() => this.#ended(e), 50);
        }),
        vscode.tasks.onDidEndTaskProcess?.((e) => {
          const at = Date.now();
          setTimeout(() => this.#taskEnded(e, at), 300);
        }),
      ].filter((s) => s !== undefined),
    );
  }

  async #collect(execution: vscode.TerminalShellExecution): Promise<void> {
    const held = { text: "" };
    this.#outputs.set(execution, held);
    try {
      // It only gives what comes after this call.
      for await (const chunk of execution.read()) held.text = (held.text + chunk).slice(-MAX_RAW_CHARS);
    } catch {
      // The terminal was closed.
    }
  }

  #ended({ terminal, execution, exitCode }: vscode.TerminalShellExecutionEndEvent): void {
    const output = this.#outputs.get(execution)?.text ?? "";
    this.#outputs.delete(execution);
    if (exitCode === undefined) return;
    if (exitCode === 0) {
      this.worksAgain(terminal);
      return;
    }
    this.#lastError = { exitCode, at: Date.now() };
    const command = execution.commandLine.value;
    if (stoppedByUser(exitCode, output) || NOT_AN_ERROR.test(command) || SETUP.test(command)) return;
    if (execution.cwd && !vscode.workspace.getWorkspaceFolder(execution.cwd)) return;
    this.report({ command, exitCode, output }, terminal);
  }

  /** Only for a task whose shell did not tell about it, so without the output. */
  #taskEnded({ execution, exitCode }: vscode.TaskProcessEndEvent, at: number): void {
    const { task } = execution;
    const source = `task ${task?.name}`;
    if (exitCode === 0) this.worksAgain(source);
    const isKnown = this.#lastError.exitCode === exitCode && this.#lastError.at >= at - 300;
    if (!task || !exitCode || stoppedByUser(exitCode, "") || isKnown) return;
    const shell = task.execution as { commandLine?: string; command?: string | { value: string }; args?: (string | { value: string })[] } | undefined;
    const word = (part: string | { value: string } | undefined) => (typeof part === "string" ? part : part?.value ?? "");
    const command = shell?.commandLine ?? [word(shell?.command), ...(shell?.args ?? []).map(word)].join(" ").trim();
    this.report({ command: command || task.name, exitCode, output: "" }, source);
  }

  /** Also for a server that the app itself runs, which the editor does not see. */
  report(raw: RawFailure, source: unknown = "app"): void {
    const failure = sanitizeTerminalFailure(raw);
    if (!failure) return;
    this.#source = source;
    this.#onChange(failure);
  }

  worksAgain(source: unknown): void {
    if (this.#source !== source) return;
    this.#source = null;
    this.#onChange(null);
  }

  dispose(): void {
    for (const s of this.#subscriptions) s.dispose();
  }
}
