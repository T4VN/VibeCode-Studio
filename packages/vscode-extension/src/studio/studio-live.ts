import { DEPLOY_PROVIDERS, type DeployProviderId, isDeployProviderId, sanitizeProjectSlug } from "@vibecode/deployers";
import { exec, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import { findSite } from "../agents/site-server.ts";
import { isSecretFile } from "../agents/workspace-copy.ts";
import { locateNodeBinary } from "../automation/n8n-runtime.ts";
import { resolveCfCommand } from "../cf-cli.ts";
import { type RunCommands, getConfiguredDeployProvider, runCf, runDeployProviderLogin, runDeployProviderProd, scanWorkspaceForDeploySecrets } from "../deploy-debug.ts";
import { type Ran, githubRepo, readOutcome } from "../deploy-result.ts";
import { runFollowed, stopFollowed } from "../deploy-terminal.ts";
import { checkOpenSite, readSiteRules } from "../site-rules.ts";
import type { StudioView } from "./ui/view.ts";

const LOOK_MS = 15_000;

/** The page that is online, kept for the next start. */
export interface SavedOnline {
  readonly provider: DeployProviderId;
  readonly url: string;
  readonly at: number;
}

interface GitState {
  readonly installed: boolean;
  readonly repo: string | null;
  /** Changed files that are not in a commit, which GitHub would not get. */
  readonly changed: number;
}

/** The text of a command that only looks at something, or null when it did not work. */
const ask = (file: string, args: readonly string[], cwd: string): Promise<string | null> =>
  new Promise((resolve) => execFile(file, args, { cwd, timeout: LOOK_MS, windowsHide: true }, (err, out) => resolve(err ? null : out)));

/** A project can name a program in its Git settings that runs with every look. This one never does. */
const git = (root: string, ...args: string[]): Promise<string | null> => ask("git", ["-c", "core.fsmonitor=false", ...args], root);

async function readGit(root: string): Promise<GitState> {
  if ((await git(root, "--version")) === null) return { installed: false, repo: null, changed: 0 };
  // A folder above can be a project of its own.
  if (!fs.existsSync(path.join(root, ".git"))) return { installed: true, repo: null, changed: 0 };
  const [remote, changes] = await Promise.all([git(root, "remote", "get-url", "origin"), git(root, "status", "--porcelain", "-z")]);
  // A file with a new name is followed by its old name, which is not another file.
  const entries = (changes ?? "").split("\0");
  const files = entries.filter((line, i) => line && !(i > 0 && /^(?:[RC].|.[RC]) /.test(entries[i - 1])));
  // A file with keys is not meant for GitHub, so nobody is asked to add it.
  return { installed: true, repo: githubRepo(remote ?? ""), changed: files.filter((line) => !isSecretFile(line.slice(3))).length };
}

/** Whether `cf` is signed in, as it says itself. Null when it cannot tell. Only the installed one is asked, never code of the project. */
function cfSignedIn(): Promise<boolean | null> {
  const cf = resolveCfCommand();
  if (cf.source !== "global") return Promise.resolve(null);
  return new Promise((resolve) =>
    exec("cf auth whoami", { cwd: os.homedir(), env: { ...process.env, ...cf.env }, timeout: LOOK_MS, windowsHide: true }, (_err, out) => {
      const found = /"authenticated"\s*:\s*(true|false)/.exec(out);
      resolve(found && found[1] === "true");
    }),
  );
}

/** Cloudflare gets plain files right only with the config of the app. What has a build, it finds out itself. GitHub builds what its workflow says. */
export function needsConfig(root: string | undefined, provider: DeployProviderId): boolean {
  if (!root) return false;
  if (provider === "cloudflare") return findSite(root)?.kind === "static" && !fs.existsSync(path.join(root, "package.json"));
  return provider === "github-pages" && !fs.existsSync(path.join(root, ...DEPLOY_PROVIDERS[provider].configHint.split("/")));
}

/** What to know before the project goes online, the way there, and how it ended. */
export class StudioLive {
  readonly #changed: () => void;
  readonly #keep: (online: SavedOnline) => unknown;
  #secrets: StudioView["live"]["secrets"] = null;
  #rules: StudioView["live"]["rules"] = null;
  #git: GitState | null = null;
  /** Null: not known. Then the command itself says so. */
  #signedIn: boolean | null = null;
  #run = 0;
  #busy: StudioView["live"]["busy"] = "";
  #outcome: StudioView["live"]["outcome"] = null;
  /** What the user typed for the page. Empty: the name of the folder. */
  siteName = "";

  constructor(changed: () => void, keep: (online: SavedOnline) => unknown) {
    this.#changed = changed;
    this.#keep = keep;
  }

  view(root: string | undefined, saved: SavedOnline | undefined): StudioView["live"] {
    const provider = getConfiguredDeployProvider();
    return {
      provider,
      secrets: this.#secrets,
      rules: this.#rules,
      step: this.#step(root, provider),
      changed: this.#git?.changed ?? 0,
      siteName: this.siteName || sanitizeProjectSlug(root ? path.basename(root) : ""),
      busy: this.#busy,
      outcome: this.#outcome,
      // It was written by an earlier start of the app.
      online: saved && isDeployProviderId(saved.provider) ? { ...saved, label: DEPLOY_PROVIDERS[saved.provider].label } : null,
    };
  }

  /** The first thing that is still missing. */
  #step(root: string | undefined, provider: DeployProviderId): StudioView["live"]["step"] {
    if (provider !== "github-pages" && locateNodeBinary() === "node") return "node";
    if (provider === "cloudflare" && root) {
      const cf = resolveCfCommand(vscode.workspace.isTrusted === false ? undefined : { dir: root, root });
      if (cf.source === "missing" && !cf.declared) return "tool";
    }
    if (needsConfig(root, provider)) return "config";
    if (provider === "github-pages" && this.#git) {
      if (!this.#git.installed) return "git";
      if (!this.#git.repo) return "github";
      if (this.#git.changed) return "commit";
    }
    return this.#signedIn === false ? "login" : "deploy";
  }

  /** Reads the files of the project, and asks the tool of the chosen place whether it is signed in. */
  async look(root: string | undefined): Promise<void> {
    const run = ++this.#run;
    this.#secrets = null;
    const category = readSiteRules();
    const ready = this.lookAtTools(root);
    const [scan, site] = await Promise.all([scanWorkspaceForDeploySecrets(), category ? checkOpenSite(category) : null]);
    if (run !== this.#run) return;
    this.#secrets = { found: scan.findings.length, unread: scan.truncated || scan.skipped.length > 0 };
    this.#rules = site && { open: site.findings.length };
    this.#changed();
    await ready;
  }

  async lookAtTools(root: string | undefined): Promise<void> {
    const provider = getConfiguredDeployProvider();
    if (provider === "cloudflare") {
      const signedIn = await cfSignedIn();
      if (getConfiguredDeployProvider() === provider) this.#signedIn = signedIn;
    } else if (provider === "github-pages" && root && vscode.workspace.isTrusted !== false) this.#git = await readGit(root);
    this.#changed();
  }

  async choose(root: string | undefined): Promise<void> {
    this.#outcome = null;
    this.#signedIn = null;
    await this.lookAtTools(root);
  }

  /** Two clicks are one. */
  async #do<T>(busy: "preparing" | "running", work: () => Promise<T>): Promise<T | undefined> {
    if (this.#busy) return undefined;
    this.#busy = busy;
    this.#changed();
    try {
      return await work();
    } finally {
      this.#busy = "";
      this.#changed();
    }
  }

  /** Runs the commands where the user can answer them, and keeps how they ended. */
  #follow(keep: (ran: Ran) => void): RunCommands {
    return async (name, commands, options) => {
      this.#busy = "running";
      this.#changed();
      keep(await runFollowed(name, commands, options));
    };
  }

  config(write: () => Promise<unknown>): Promise<unknown> {
    return this.#do("preparing", write);
  }

  async install(root: string | undefined): Promise<void> {
    // It says what it installs and asks. With a tool that is there by now it would sign in, which is next anyway.
    await this.#do("preparing", () => runCf("Vibecode Cloudflare", "auth login", undefined, false, this.#follow(() => undefined)));
    await this.lookAtTools(root);
  }

  async login(root: string | undefined): Promise<void> {
    const provider = getConfiguredDeployProvider();
    let ran: Ran | undefined;
    await this.#do("preparing", () => runDeployProviderLogin(provider, this.#follow((r) => (ran = r))));
    if (!ran) return;
    this.#signedIn = ran.kind === "ended" && ran.exitCode !== 0 ? false : null;
    this.#outcome = null;
    await this.lookAtTools(root);
  }

  async deploy(): Promise<void> {
    const provider = getConfiguredDeployProvider();
    await this.#do("preparing", async () => {
      this.#outcome = null;
      let ran: Ran | undefined;
      const started = await runDeployProviderProd(provider, this.#follow((r) => (ran = r)));
      // False: something else had to be done first, or the user said no.
      if (!started || !ran) return;
      const outcome = readOutcome(provider, ran);
      this.#outcome = outcome;
      if (outcome.state === "signed-out") this.#signedIn = false;
      if (outcome.state === "done") await this.#keep({ provider, url: outcome.url, at: Date.now() });
    });
  }

  stop(): void {
    stopFollowed();
  }

  /** Where GitHub shows how far it is. */
  get actionsPage(): string {
    return this.#git?.repo ? `https://github.com/${this.#git.repo}/actions` : "";
  }

  get isOnline(): boolean {
    return this.#outcome?.state === "done";
  }
}
