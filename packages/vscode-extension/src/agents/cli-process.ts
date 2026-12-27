import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const KILL_GRACE_MS = 3_000;
const MAX_LINE_CHARS = 32 * 1024 * 1024;

export interface ProcessInput {
  write(text: string): void;
  end(): void;
}

export interface ProcessRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly stdin?: string;
  /** For a program that ends together with its input. Stop it with `signal` once it has answered. */
  readonly keepStdinOpen?: boolean;
  /** For a conversation: the input stays open and the caller writes and ends it. */
  readonly onStart?: (input: ProcessInput) => void;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  /** Only for commands the user has read and approved word for word. */
  readonly shell?: boolean;
  /** Set on top of the user's own variables. */
  readonly env?: Readonly<Record<string, string>>;
  readonly onStdout?: (chunk: string) => void;
  readonly onStderr?: (chunk: string) => void;
}

export interface ProcessResult {
  readonly ending: "exit" | "timeout" | "cancelled" | "spawn-error";
  readonly exitCode: number | null;
  readonly stderr: string;
}

/** The editor's own Electron/VS Code variables would change how child programs behave. */
export function childEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (!/^(ELECTRON_|VSCODE_)/i.test(key)) clean[key] = value;
  }
  return clean;
}

/** Stops only the process we started and its children. */
export function killTree(child: ChildProcess): void {
  const { pid } = child;
  if (!pid) return;
  if (process.platform === "win32") {
    // Windows has no polite stop signal for console programs without a window.
    const taskkill = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
    spawn(taskkill, ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on(
      "error",
      () => child.kill(),
    );
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // Already gone.
    }
  };
  signalGroup("SIGTERM");
  const timer = setTimeout(() => signalGroup("SIGKILL"), KILL_GRACE_MS);
  timer.unref();
}

export function runProcess(req: ProcessRequest): Promise<ProcessResult> {
  if (req.signal?.aborted) {
    return Promise.resolve({ ending: "cancelled", exitCode: null, stderr: "" });
  }
  return new Promise((resolve) => {
    let ending: ProcessResult["ending"] = "exit";
    let stderr = "";
    const child = spawn(req.command, [...req.args], {
      cwd: req.cwd,
      env: { ...childEnv(), ...req.env },
      shell: req.shell ?? false,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stop = (why: "timeout" | "cancelled") => {
      if (ending !== "exit") return;
      ending = why;
      killTree(child);
    };
    const onAbort = () => stop("cancelled");
    const timer = setTimeout(() => stop("timeout"), req.timeoutMs);
    req.signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (exitCode: number | null) => {
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", onAbort);
      resolve({ ending, exitCode, stderr });
    };

    child.on("error", (err) => {
      ending = "spawn-error";
      stderr = err.message;
      finish(null);
    });
    child.on("close", finish);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => req.onStdout?.(chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-20_000);
      req.onStderr?.(chunk);
    });
    child.stdin.on("error", () => {
      // The program may exit without reading its input.
    });
    if (req.onStart) {
      req.onStart({
        write: (text) => void (child.stdin.writable && child.stdin.write(text)),
        end: () => void child.stdin.end(),
      });
    } else if (req.keepStdinOpen) child.stdin.write(req.stdin ?? "");
    else child.stdin.end(req.stdin ?? "");
  });
}

/** Turns stdout chunks into JSON objects. Lines that are not JSON objects are counted and skipped. */
export class JsonLineReader {
  #buffer = "";
  #skipped = 0;
  readonly #onObject: (value: Record<string, unknown>) => void;

  constructor(onObject: (value: Record<string, unknown>) => void) {
    this.#onObject = onObject;
  }

  get skipped(): number {
    return this.#skipped;
  }

  push(chunk: string): void {
    this.#buffer += chunk;
    let newline: number;
    while ((newline = this.#buffer.indexOf("\n")) >= 0) {
      const line = this.#buffer.slice(0, newline);
      this.#buffer = this.#buffer.slice(newline + 1);
      this.#handle(line);
    }
    if (this.#buffer.length > MAX_LINE_CHARS) {
      this.#buffer = "";
      this.#skipped++;
    }
  }

  end(): void {
    this.#handle(this.#buffer);
    this.#buffer = "";
  }

  #handle(raw: string): void {
    const line = raw.trim();
    if (!line) return;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      this.#skipped++;
      return;
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      this.#onObject(value as Record<string, unknown>);
    } else {
      this.#skipped++;
    }
  }
}
