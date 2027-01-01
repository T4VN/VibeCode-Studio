import { DEPLOY_PROVIDERS, type DeployProviderId } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import { configuredBrowserPath } from "../agents/agent-controller.ts";
import { findSite } from "../agents/site-server.ts";
import { runUiCheck } from "../agents/ui-check.ts";
import { getConfiguredDeployProvider, scanWorkspaceForDeploySecrets } from "../deploy-debug.ts";
import { checkOpenSite, readSiteRules } from "../site-rules.ts";
import type { StudioView } from "./ui/view.ts";

const NOT_TRIED: StudioView["check"] = { state: "idle", stale: false, progress: "", reason: "", pages: [], findings: [] };

/** Opens the page in a hidden browser and says what is wrong with it. No AI, and the result never goes to one. */
export class StudioCheck {
  readonly #changed: () => void;
  state: StudioView["check"] = NOT_TRIED;
  #stop: AbortController | null = null;

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  #set(patch: Partial<StudioView["check"]>): void {
    this.state = { ...this.state, ...patch };
    this.#changed();
  }

  /** A file of the project is different now, so an older result says nothing about it. */
  projectChanged(): void {
    if (this.state.state !== "idle" && !this.state.stale) this.#set({ stale: true });
  }

  async run(root: string, origin: string): Promise<void> {
    const site = findSite(root);
    if (this.#stop || !site) return;
    const stop = (this.#stop = new AbortController());
    this.#set({ ...NOT_TRIED, state: "running" });
    try {
      const report = await runUiCheck({
        dir: root,
        site,
        existingOrigin: origin,
        targetLabel: "project",
        pages: [],
        browserPath: configuredBrowserPath(),
        signal: stop.signal,
        onProgress: (progress) => this.#set({ progress }),
      });
      const size = { mobile: tr("điện thoại"), desktop: tr("máy tính"), both: tr("cả hai cỡ") };
      this.#set({
        state: report.status,
        progress: "",
        reason: report.reason ?? "",
        pages: report.pages,
        findings: report.findings.map((f) => ({ mustFix: f.level === "must-fix", where: `${f.page}, ${size[f.viewport]}`, message: f.message })),
      });
    } finally {
      this.#stop = null;
    }
  }

  stop(): void {
    this.#stop?.abort();
  }
}

/** What to know before the project goes online. */
export class StudioLive {
  readonly #changed: () => void;
  #secrets: StudioView["live"]["secrets"] = null;
  #rules: StudioView["live"]["rules"] = null;
  #run = 0;
  busy = false;
  started = false;

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  view(root: string | undefined): StudioView["live"] {
    const provider = getConfiguredDeployProvider();
    return { provider, secrets: this.#secrets, rules: this.#rules, needsConfig: needsConfig(root, provider), busy: this.busy, started: this.started };
  }

  /** Reads the files of the project. Nothing leaves this computer. */
  async look(): Promise<void> {
    const run = ++this.#run;
    this.#secrets = null;
    const category = readSiteRules();
    const [scan, site] = await Promise.all([scanWorkspaceForDeploySecrets(), category ? checkOpenSite(category) : null]);
    if (run !== this.#run) return;
    this.#secrets = { found: scan.findings.length, unread: scan.truncated || scan.skipped.length > 0 };
    this.#rules = site && { open: site.findings.length };
    this.#changed();
  }

  async do(work: () => Promise<boolean | void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.#changed();
    try {
      if ((await work()) === true) this.started = true;
    } finally {
      this.busy = false;
      this.#changed();
    }
  }
}

/** The other places find out by themselves what the project is. GitHub only builds what its workflow says. */
const needsConfig = (root: string | undefined, provider: DeployProviderId): boolean =>
  provider === "github-pages" && !!root && !fs.existsSync(path.join(root, ...DEPLOY_PROVIDERS[provider].configHint.split("/")));
