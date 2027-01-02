import { tr } from "@vibecode/studio-ui";
import http from "node:http";
import https from "node:https";
import * as vscode from "vscode";
import { type SiteSource, findSite } from "../agents/site-server.ts";
import { readScripts } from "../agents/project-checks.ts";
import { locateNodeBinary } from "../automation/n8n-runtime.ts";
import type { LivePreview } from "../live-preview.ts";
import { pickerScript } from "./element-picker.ts";
import { type PreviewProxy, startPreviewProxy } from "./preview-proxy.ts";
import type { StudioView } from "./ui/view.ts";

/** True when the page says that no other page may show it in a frame. Studio leaves that as it is. */
export function forbidsFrames(headers: http.IncomingHttpHeaders): boolean {
  if (headers["x-frame-options"]) return true;
  const policy = [headers["content-security-policy"]].flat().join(",");
  return /(?:^|[;,])\s*frame-ancestors\s/i.test(policy);
}

const readHeaders = (origin: string): Promise<http.IncomingHttpHeaders> =>
  new Promise((resolve) => {
    const request = (origin.startsWith("https:") ? https : http).get(origin, { timeout: 5_000 }, (res) => {
      res.destroy();
      resolve(res.headers);
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve({}));
  });

/** The frame of the page only lets these in. */
const canBeFramed = (origin: string): boolean => /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin);

/** The command, with what the project has behind it: an AI can have written that. */
function describeCommand(root: string, { command }: Extract<SiteSource, { kind: "dev" }>): string {
  const script = command.endsWith(" run dev") ? (JSON.parse(readScripts(root) || "{}") as { dev?: string }).dev : "";
  return script ? `${command} (${script})` : command;
}

/** The page of the open project inside Studio. */
export class StudioPreview {
  readonly #site: LivePreview;
  readonly #changed: () => void;
  readonly #hasNode: () => boolean;
  state: StudioView["preview"] = { state: "none", origin: "", frame: "", detail: "" };
  #busy = false;
  /** Stands in front of the site, so that the user can point at a place on the page. */
  #door: { readonly to: string; readonly proxy: PreviewProxy } | null = null;

  constructor(site: LivePreview, changed: () => void, hasNode = (): boolean => locateNodeBinary() !== "node") {
    this.#hasNode = hasNode;
    this.#site = site;
    this.#changed = changed;
  }

  #set(state: StudioView["preview"]["state"], origin = "", detail = "", frame = ""): void {
    const before = JSON.stringify(this.state);
    this.state = { state, origin, frame, detail };
    if (!frame) this.#closeDoor();
    if (JSON.stringify(this.state) !== before) this.#changed();
  }

  /** Looks at the project again. Plain pages open by themselves, a command of the project waits for a click. */
  async look(root: string | undefined): Promise<void> {
    if (this.#busy) {
      if (this.state.state === "starting") this.#set("starting", "", this.#site.step);
      return;
    }
    const found = root ? findSite(root) : null;
    const origin = root && (await this.#site.activeOriginFor(root));
    if (origin && (!found || this.#site.isCurrent(root))) return this.#show(origin);
    if (!found) return this.#set("none");
    if (found.kind === "static") return this.run();
    const needs = this.#needs();
    if (needs) return this.#set(needs);
    // What went wrong stays on screen until the user tries again.
    if (this.state.state !== "failed") this.#set("ask", "", describeCommand(root!, found));
  }

  /** The project was repaired, so the old error says nothing any more. */
  async repaired(root: string): Promise<void> {
    if (this.state.state === "failed") this.#set("none");
    await this.look(root);
  }

  /** What has to be there before a command of the project can run. */
  #needs(): "trust" | "node" | null {
    return vscode.workspace.isTrusted === false ? "trust" : this.#hasNode() ? null : "node";
  }

  /** Starts the site, which can run a command of the project. */
  async run(): Promise<void> {
    if (this.#busy) return;
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const found = root ? findSite(root) : null;
    const needs = found?.kind === "dev" && this.#needs();
    if (needs) return this.#set(needs);
    this.#busy = true;
    if (found?.kind === "dev") this.#set("starting");
    try {
      const origin = await this.#site.serve();
      if (origin) await this.#show(origin);
      else this.#set(found?.kind === "dev" ? "ask" : "none", "", root && found?.kind === "dev" ? describeCommand(root, found) : "");
    } catch (err) {
      this.#set("failed", "", err instanceof Error ? err.message : tr("Chưa mở được trang"));
    } finally {
      this.#busy = false;
    }
  }

  async #show(origin: string): Promise<void> {
    if (this.state.state === "running" && this.state.origin === origin) return;
    if (!canBeFramed(origin) || forbidsFrames(await readHeaders(origin))) return this.#set("blocked", origin);
    this.#set("running", origin, "", await this.#openDoor(origin));
  }

  /** The address for the frame. */
  async #openDoor(origin: string): Promise<string> {
    if (this.#door?.to !== origin) {
      const proxy = await startPreviewProxy(origin, pickerScript()).catch(() => null);
      this.#closeDoor();
      // The page is still there to look at. Only pointing at it does not work then.
      if (!proxy) return origin;
      this.#door = { to: origin, proxy };
    }
    return this.#door!.proxy.origin;
  }

  #closeDoor(): void {
    void this.#door?.proxy.close();
    this.#door = null;
  }

  dispose(): void {
    this.#closeDoor();
  }
}
