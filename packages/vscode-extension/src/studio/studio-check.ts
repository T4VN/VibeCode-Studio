import { DEPLOY_PROVIDERS, type DeployProviderId } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import { configuredBrowserPath } from "../agents/agent-controller.ts";
import { findSite } from "../agents/site-server.ts";
import { runUiCheck } from "../agents/ui-check.ts";
import { getConfiguredDeployProvider, scanWorkspaceForDeploySecrets } from "../deploy-debug.ts";
import { checkOpenSite, readSiteRules } from "../site-rules.ts";
import type { FlowFile } from "../ui-testing/flow-file.ts";
import { type FlowResult, runFlows } from "../ui-testing/flow-runner.ts";
import { projectPrint } from "./project-files.ts";
import type { CheckState } from "./studio-state.ts";
import type { StudioView } from "./ui/view.ts";

const NOT_TRIED: StudioView["check"] = { state: "idle", stale: false, progress: "", reason: "", pages: [], findings: [] };

/** What is kept for the next start. */
export interface SavedCheck {
  /** What the files of the project were like, or "" when that is not known. */
  readonly print: string;
  readonly check: StudioView["check"];
  readonly results: Readonly<Record<string, { readonly hash: string; readonly result: FlowResult }>>;
}

interface CheckStore {
  load(): SavedCheck | undefined;
  save(saved: SavedCheck): Promise<void>;
  /** A folder outside the project for pictures of the page. */
  readonly pictures: string | null;
}

/** All of it together: one thing that is wrong is enough, and what could not be tried never counts as passed. */
export function overallState(check: CheckState, results: readonly (FlowResult | null)[]): CheckState {
  if (check === "running" || check === "idle") return check;
  if (check === "problems" || results.some((r) => r?.state === "failed")) return "problems";
  return check === "not-run" || results.some((r) => r?.state !== "passed") ? "not-run" : "passed";
}

/**
 * Opens the page in a hidden browser, says what is wrong with it, and then does the tests of the project.
 * No AI. What the first part finds never goes to one.
 */
export class StudioCheck {
  readonly #changed: () => void;
  readonly #store: CheckStore;
  state: StudioView["check"] = NOT_TRIED;
  /** By the name of the test. `hash` says for which content of its file this was. */
  readonly #results = new Map<string, { readonly hash: string; readonly result: FlowResult }>();
  /** The test that is running. */
  running = "";
  #stop: AbortController | null = null;
  #changedMeanwhile = false;
  /** What the files were like when the last check began. */
  #print = "";

  constructor(store: CheckStore, changed: () => void) {
    this.#store = store;
    this.#changed = changed;
  }

  #set(patch: Partial<StudioView["check"]>): void {
    this.state = { ...this.state, ...patch };
    this.#changed();
  }

  get busy(): boolean {
    return this.#stop !== null;
  }

  /** Brings back the last result. Files that are different now make it an old one. */
  restore(root: string): void {
    const saved = this.#store.load();
    if (this.#stop || this.state !== NOT_TRIED || !saved?.check || !saved.results) return;
    this.#print = saved.print;
    this.state = { ...saved.check, stale: saved.check.stale || this.#isOld(root) };
    for (const [slug, entry] of Object.entries(saved.results)) this.#results.set(slug, entry);
    this.#changed();
  }

  async #keep(root: string): Promise<void> {
    await this.#store.save({ print: this.#print, check: this.state, results: Object.fromEntries(this.#results) });
  }

  /** Null when this test has no result for what its file says now. */
  resultOf(flow: FlowFile): FlowResult | null {
    const last = this.#results.get(flow.slug);
    return last?.hash === flow.hash ? last.result : null;
  }

  /** A file of the project is different now, so an older result says nothing about it. */
  projectChanged(root: string): void {
    if (this.#stop) this.#changedMeanwhile = true;
    else if (this.state.state !== "idle" && !this.state.stale && this.#isOld(root)) this.#set({ stale: true });
  }

  /** The news of a change comes late: it can be about what was already there when the check began. */
  #isOld(root: string): boolean {
    return !this.#print || this.#print !== projectPrint(root);
  }

  async run(root: string, origin: string, flows: readonly FlowFile[], outer?: AbortSignal): Promise<void> {
    const site = findSite(root);
    if (this.#stop || !site) return;
    const stop = (this.#stop = new AbortController());
    const signal = outer ? AbortSignal.any([stop.signal, outer]) : stop.signal;
    this.#changedMeanwhile = false;
    this.#print = projectPrint(root);
    this.#results.clear();
    this.#set({ ...NOT_TRIED, state: "running" });
    let found: Partial<StudioView["check"]> = {};
    try {
      const report = await runUiCheck({
        dir: root,
        site,
        existingOrigin: origin,
        targetLabel: "project",
        pages: [],
        browserPath: configuredBrowserPath(),
        signal,
        onProgress: (progress) => this.#set({ progress }),
      });
      const size = { mobile: tr("điện thoại"), desktop: tr("máy tính"), both: tr("cả hai cỡ") };
      found = {
        state: report.status,
        reason: report.reason ?? "",
        pages: report.pages,
        findings: report.findings.map((f) => ({ mustFix: f.level === "must-fix", where: `${f.page}, ${size[f.viewport]}`, message: f.message })),
      };
      this.#set({ ...found, state: "running", progress: "" });
      const usable = flows.flatMap(({ slug, flow, hash }) => (flow ? [{ slug, flow, hash }] : []));
      const hashes = new Map(usable.map(({ slug, hash }) => [slug, hash]));
      await runFlows({
        origin,
        flows: usable,
        browserPath: configuredBrowserPath(),
        pictures: this.#store.pictures,
        signal,
        onResult: (slug, result) => {
          this.running = result ? "" : slug;
          if (result) this.#results.set(slug, { hash: hashes.get(slug)!, result });
          this.#changed();
        },
      });
    } finally {
      this.#stop = null;
      this.running = "";
      this.#set({ state: "not-run", ...found, progress: "", stale: this.#changedMeanwhile && this.#isOld(root) });
      await this.#keep(root);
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
