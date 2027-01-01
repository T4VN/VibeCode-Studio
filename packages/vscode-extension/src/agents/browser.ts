import { tr } from "@vibecode/studio-ui";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { childEnv, killTree } from "./cli-process.ts";
import { findOnPath } from "./cli-locator.ts";

/**
 * A hidden browser with an empty profile, driven over pipes so that no port is opened. It is never
 * started without its sandbox, and it reaches nothing but this computer.
 */

export interface BrowserInfo {
  readonly path: string;
  readonly name: string;
}

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false; // Not there, or in a folder that may not be read.
  }
};

function nameOf(file: string): string {
  const base = path.basename(file).toLowerCase();
  if (base.includes("edge")) return "Microsoft Edge";
  if (base.includes("chromium") || /[\\/]chromium[\\/]/i.test(file)) return "Chromium";
  return base.includes("chrome") ? "Google Chrome" : path.basename(file);
}

/** The browser the user chose, or else Edge, Chrome or Chromium where they are normally installed. */
export function findBrowser(chosen = ""): BrowserInfo | null {
  if (chosen.trim()) {
    const file = chosen.trim();
    return path.isAbsolute(file) && isFile(file) ? { path: file, name: nameOf(file) } : null;
  }
  const candidates: (string | null)[] = [];
  if (process.platform === "win32") {
    const { env } = process;
    const bases = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((b) => b !== undefined);
    for (const app of ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe", "Chromium\\Application\\chrome.exe"]) {
      candidates.push(...bases.map((base) => path.join(base, app)));
    }
  } else if (process.platform === "darwin") {
    for (const app of ["Microsoft Edge", "Google Chrome", "Chromium"]) {
      for (const base of ["/Applications", path.join(os.homedir(), "Applications")]) {
        candidates.push(path.join(base, `${app}.app`, "Contents", "MacOS", app));
      }
    }
  }
  const commands =
    process.platform === "win32"
      ? ["msedge", "chrome"]
      : ["microsoft-edge", "microsoft-edge-stable", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  const found = candidates.find((c) => c !== null && isFile(c)) ?? commands.map(findOnPath).find(Boolean);
  return found ? { path: found, name: nameOf(found) } : null;
}

type Params = Record<string, unknown>;
type Listener = (method: string, params: Params) => void;

export class Browser {
  readonly #child: ChildProcess;
  readonly #profile: string;
  readonly #waiting = new Map<number, { resolve: (value: Params) => void; reject: (err: Error) => void }>();
  readonly #listeners = new Map<string, Listener>();
  readonly #exited: Promise<void>;
  #nextId = 1;
  #buffer = "";

  private constructor(child: ChildProcess, profile: string) {
    this.#child = child;
    this.#profile = profile;
    this.#exited = new Promise((resolve) => {
      const gone = (): void => {
        for (const { reject } of this.#waiting.values()) reject(new Error(tr("Trình duyệt ẩn đã dừng.")));
        this.#waiting.clear();
        resolve();
      };
      child.once("error", gone);
      child.once("exit", gone);
    });
    const [input, output] = [child.stdio[3], child.stdio[4]] as [NodeJS.WritableStream, NodeJS.ReadableStream];
    input.on("error", () => {});
    output.on("error", () => {});
    output.setEncoding("utf8");
    output.on("data", (chunk: string) => this.#receive(chunk));
  }

  static async launch(browser: BrowserInfo, signal: AbortSignal): Promise<Browser> {
    const profile = await fs.promises.mkdtemp(path.join(os.tmpdir(), "vibecode-ui-"));
    const child = spawn(
      browser.path,
      [
        "--headless=new",
        "--remote-debugging-pipe",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-component-update",
        "--mute-audio",
        // Holds for what page interception does not see too, such as web sockets and workers.
        "--no-proxy-server",
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1 , EXCLUDE [::1]",
        "about:blank",
      ],
      {
        env: childEnv(),
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
      },
    );
    const started = new Browser(child, profile);
    const stop = (): void => killTree(child);
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      // The first start can take over 20 seconds on a slow computer.
      await started.send("Browser.getVersion", {}, undefined, 60_000);
      await started.send("Browser.setDownloadBehavior", { behavior: "deny" });
      return started;
    } catch (err) {
      await started.close();
      throw err;
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }

  #receive(chunk: string): void {
    const parts = (this.#buffer + chunk).split("\0");
    this.#buffer = parts.pop() ?? "";
    for (const part of parts) {
      const message = JSON.parse(part) as {
        id?: number; method?: string; params?: Params; result?: Params; error?: { message: string }; sessionId?: string;
      };
      if (message.id !== undefined) {
        const waiting = this.#waiting.get(message.id);
        this.#waiting.delete(message.id);
        if (message.error) waiting?.reject(new Error(message.error.message));
        else waiting?.resolve(message.result ?? {});
      } else if (message.method && message.sessionId) {
        this.#listeners.get(message.sessionId)?.(message.method, message.params ?? {});
      }
    }
  }

  send(method: string, params: Params = {}, sessionId?: string, timeoutMs = 10_000): Promise<Params> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      if (this.#child.exitCode !== null || this.#child.signalCode !== null || !this.#child.pid) {
        reject(new Error(tr("Trình duyệt ẩn không chạy được.")));
        return;
      }
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error(tr`Trình duyệt ẩn không trả lời (${method}).`));
      }, timeoutMs);
      this.#waiting.set(id, {
        resolve: (value) => (clearTimeout(timer), resolve(value)),
        reject: (err) => (clearTimeout(timer), reject(err)),
      });
      (this.#child.stdio[3] as NodeJS.WritableStream).write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  /**
   * Opens an empty tab. Its events go to the listener until the tab is closed.
   * With `clean` it shares no cookies and no storage with another tab.
   */
  async openTab(listener: (method: string, params: Params, tab: Tab) => void, clean = false): Promise<Tab> {
    const browserContextId = clean ? (await this.send("Target.createBrowserContext", { disposeOnDetach: true })).browserContextId : undefined;
    if (browserContextId) await this.send("Browser.setDownloadBehavior", { behavior: "deny", browserContextId });
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", ...(browserContextId ? { browserContextId } : {}) });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const session = sessionId as string;
    const tab: Tab = {
      frameId: targetId as string,
      send: (method, params, timeoutMs) => this.send(method, params, session, timeoutMs),
      alive: () => this.#child.exitCode === null && this.#child.signalCode === null,
      close: async () => {
        this.#listeners.delete(session);
        await this.send("Target.closeTarget", { targetId }).catch(() => {});
        if (browserContextId) await this.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
      },
    };
    this.#listeners.set(session, (method, params) => listener(method, params, tab));
    return tab;
  }

  /** Stops only this browser and deletes its profile. */
  async close(): Promise<void> {
    void this.send("Browser.close", {}, undefined, 3_000).catch(() => {});
    const timer = setTimeout(() => killTree(this.#child), 3_000);
    let giveUp: NodeJS.Timeout | undefined;
    await Promise.race([this.#exited, new Promise((resolve) => (giveUp = setTimeout(resolve, 10_000)))]);
    clearTimeout(giveUp);
    clearTimeout(timer);
    await fs.promises
      .rm(this.#profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      .catch(() => {});
  }
}

export interface Tab {
  /** The main frame has the same id as its tab. */
  readonly frameId: string;
  send(method: string, params?: Params, timeoutMs?: number): Promise<Params>;
  /** False once the browser has ended. */
  alive(): boolean;
  close(): Promise<void>;
}
