import path from "node:path";
import * as vscode from "vscode";
import { tr } from "@vibecode/studio-ui";
import { runProcess } from "./agents/cli-process.ts";
import { answers, findSite, serveStatic, SiteNotReady, startDevServer, type RunningSite } from "./agents/site-server.ts";
import { prepareCf } from "./deploy-debug.ts";
import { confirmInstall, inspectPackageDependencies } from "./package-install.ts";
import type { RawFailure } from "./terminal-failure.ts";

/** The first start of a dev server can build the whole project. */
const START_MS = 90_000;
/** As long as a timer can wait, about 24 days. */
const NO_LIMIT_MS = 2_147_483_647;

/** Many files can change at once, for example when the user applies what an AI wrote. */
const RELOAD_WAIT_MS = 250;

function reloadOnSave(dir: string, site: Awaited<ReturnType<typeof serveStatic>>): RunningSite {
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, "**/*.{html,htm,css,js,mjs,json,svg,png,jpg,jpeg,webp,gif}"));
  let timer: NodeJS.Timeout | undefined;
  const changed = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => site.reload(), RELOAD_WAIT_MS);
  };
  watcher.onDidChange(changed);
  watcher.onDidCreate(changed);
  watcher.onDidDelete(changed);
  return {
    origin: site.origin,
    close: () => {
      clearTimeout(timer);
      watcher.dispose();
      return site.close();
    },
  };
}

/** Opens the site of the open folder. One at a time, and the same one again while it still runs. */
export class LivePreview implements vscode.Disposable {
  readonly #report: (failure: RawFailure) => void;
  #running: { readonly root: string; readonly site: RunningSite } | null = null;
  #opening: Promise<string> | null = null;
  /** For the terminal of the last server. It stays open when that server fails, so the user can read why. */
  #closeTab: (() => void) | null = null;

  constructor(report: (failure: RawFailure) => void) {
    this.#report = report;
  }

  /** What to tell the user. Empty when they stopped it. */
  open(): Promise<string> {
    return (this.#opening ??= this.#open().finally(() => (this.#opening = null)));
  }

  /** The live address already serving `root`, or null when none is open for that folder. */
  async activeOriginFor(root: string): Promise<string | null> {
    if (this.#opening) await this.#opening.catch(() => "");
    if (!this.#running || path.resolve(this.#running.root) !== path.resolve(root)) return null;
    const { origin } = this.#running.site;
    return (await answers(origin)) ? origin : null;
  }

  async #open(): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) throw new Error(tr("Hãy mở một thư mục trước."));
    if (this.#running?.root === root && (await answers(this.#running.site.origin))) return this.#show(this.#running.site.origin);
    await this.#close();
    const found = findSite(root);
    if (!found) {
      throw new Error(tr("Chưa thấy trang web để mở. Dự án cần có index.html, lệnh dev trong package.json, hoặc cloudflare.config.ts."));
    }
    if (found.kind === "static") {
      // Not Live Server: it lets every computer on the network in, and opens another browser.
      const dir = path.join(root, found.dir ?? "");
      const site = await serveStatic(dir, { live: true });
      this.#running = { root, site: reloadOnSave(dir, site) };
      return this.#show(site.origin);
    }
    if (vscode.workspace.isTrusted === false) {
      throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi chạy dự án."));
    }
    let install: string | undefined;
    let env: Record<string, string> | undefined;
    if (found.command.startsWith("cf ")) {
      const cf = await prepareCf(vscode.Uri.file(root));
      if (!cf) return "";
      ({ install, env } = cf);
    } else {
      const packages = inspectPackageDependencies(root, root);
      const answer = packages.missing.length ? await confirmInstall(packages, true) : "skip";
      if (!answer) return "";
      if (answer === "install") install = packages.command;
    }
    const site = await this.#start(root, found.command, install, env);
    if (!site) return "";
    this.#running = { root, site };
    return this.#show(site.origin);
  }

  /** The user sees what the server writes, and stops it with Ctrl+C, which closes the terminal, or by closing the terminal. */
  async #start(root: string, command: string, install: string | undefined, env: Record<string, string> | undefined): Promise<RunningSite | null> {
    const stop = new AbortController();
    const written = new vscode.EventEmitter<string>();
    const closed = new vscode.EventEmitter<void>();
    let tabOpen = true;
    let output = "";
    const write = (text: string): void => {
      output = (output + text).slice(-16_000);
      if (tabOpen) written.fire(text.replace(/\r?\n/g, "\r\n"));
    };
    const closeTab = (): void => {
      stop.abort();
      endTab(true);
    };
    const endTab = (closeWindow: boolean): void => {
      if (!tabOpen) return;
      tabOpen = false;
      if (this.#closeTab === closeTab) this.#closeTab = null;
      if (closeWindow) closed.fire();
      closed.dispose();
      written.dispose();
    };
    const terminal = vscode.window.createTerminal({
      name: "Vibecode Preview",
      pty: {
        onDidWrite: written.event,
        onDidClose: closed.event,
        open: () => {},
        close: () => {
          stop.abort();
          endTab(false);
        },
        handleInput: (data: string) => {
          if (data.includes("\u0003")) stop.abort();
        },
      },
    });
    this.#closeTab = closeTab;
    terminal.show(true);
    // Text that comes before the terminal is open would be lost.
    await new Promise((resolve) => setTimeout(resolve, 100));
    let step = install ?? command;
    try {
      if (install) {
        write(`> ${install}\n`);
        const { ending, exitCode } = await runProcess({
          command: install, args: [], shell: true, cwd: root, env, timeoutMs: NO_LIMIT_MS, signal: stop.signal, onStdout: write, onStderr: write,
        });
        if (ending !== "exit" || exitCode !== 0) throw new SiteNotReady(tr`Lệnh ${install} bị lỗi.`, exitCode);
        step = command;
      }
      write(`> ${command}\n`);
      const site = await startDevServer({ command, dir: root, env, signal: stop.signal, startMs: START_MS, maxMs: NO_LIMIT_MS, onOutput: write });
      stop.signal.addEventListener("abort", () => void site.close());
      void site.ended.then(({ ending, exitCode }) => {
        if (ending === "exit" && exitCode && !stop.signal.aborted) this.#report({ command, exitCode, output });
        write(`\n${tr("Máy chủ xem thử đã dừng.")}\n`);
        if (this.#running?.site === site) this.#running = null;
        if (stop.signal.aborted) endTab(true);
      });
      return site;
    } catch (err) {
      if (stop.signal.aborted) {
        write(`\n${tr("Máy chủ xem thử đã dừng.")}\n`);
        endTab(true);
        return null;
      }
      if (err instanceof SiteNotReady) this.#report({ command: step, exitCode: err.exitCode, output });
      terminal.show(true);
      throw err;
    }
  }

  async #show(url: string): Promise<string> {
    try {
      await vscode.commands.executeCommand("simpleBrowser.show", url);
    } catch {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }
    return tr`Đã mở xem thử: ${url}`;
  }

  async #close(): Promise<void> {
    const running = this.#running;
    const closeTab = this.#closeTab;
    this.#running = null;
    this.#closeTab = null;
    await running?.site.close();
    closeTab?.();
  }

  dispose(): void {
    void this.#close();
  }
}
