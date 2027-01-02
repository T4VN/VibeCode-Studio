import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { runProcess, type ProcessResult } from "./cli-process.ts";
import { isSecretFile } from "./workspace-copy.ts";

/** Opens the site of a temporary copy, only for this computer. */

export type SiteSource =
  | { readonly kind: "dev"; readonly command: string }
  /** Plain files. No command of the project runs. */
  | { readonly kind: "static"; /** Where index.html is, when it is not in the project folder itself. */ readonly dir?: string };

export interface RunningSite {
  readonly origin: string;
  /** Resolves when nothing of it is running any more. */
  close(): Promise<void>;
}

/** Why the site could not be opened, in words for the user. */
export class SiteNotReady extends Error {
  /** Null when the server still ran. */
  readonly exitCode: number | null;
  constructor(message: string, exitCode: number | null = null) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** Null when the project has no site that this version can open. */
export function findSite(dir: string): SiteSource | null {
  const has = (name: string): boolean =>
    fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile() ?? false;
  try {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
      scripts?: Record<string, unknown>;
    };
    if (typeof scripts?.dev === "string" && scripts.dev.trim()) {
      const runner = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
      return { kind: "dev", command: `${runner} run dev` };
    }
  } catch {
    // No package.json, or one that cannot be read.
  }
  if (has("cloudflare.config.ts")) return { kind: "dev", command: "cf dev" };
  if (has("index.html")) return { kind: "static" };
  // Links in the pages start at the folder that goes online. A linked folder could lead out of the project.
  const isFolder = (name: string): boolean => fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.isDirectory() ?? false;
  // With a package.json, "public" is often only raw material for a build.
  const publicDir = (has("package.json") ? ["src/public"] : ["src/public", "public"]).find((name) => isFolder(path.dirname(name)) && isFolder(name) && has(`${name}/index.html`));
  return publicDir ? { kind: "static", dir: publicDir } : null;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
};

/** The file behind a request path, or null when it must not be served. Links are never followed. */
function resolveFile(dir: string, urlPath: string): string | "folder" | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const parts = decoded.split("/").filter(Boolean);
  // Windows ignores dots and spaces at the end of a name, and ":" opens another stream of a file.
  if (parts.some((p) => p === ".." || /[\\:\0]|[. ]$/.test(p))) return null;
  let file = dir;
  for (const [i, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat || !(stat.isDirectory() || (stat.isFile() && i === parts.length - 1))) return null;
  }
  if (fs.lstatSync(file).isDirectory()) {
    if (!decoded.endsWith("/")) return "folder";
    file = path.join(file, "index.html");
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return null;
  }
  return isSecretFile(path.relative(dir, file).replaceAll("\\", "/")) ? null : file;
}

const RELOAD_PATH = "/.vibecode-reload";
const RELOAD_SCRIPT = `new EventSource("${RELOAD_PATH}").onmessage = () => location.reload();`;

/** With `live`, open pages load again on `reload()`. They get one small script for that. */
export async function serveStatic(dir: string, { live = false } = {}): Promise<RunningSite & { reload(): void }> {
  const root = fs.realpathSync(dir);
  let host = "";
  const waiting = new Set<http.ServerResponse>();
  const server = http.createServer((req, res) => {
    const end = (status: number, headers: http.OutgoingHttpHeaders = {}, body?: Buffer): void => {
      res.writeHead(status, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
      res.end(body);
    };
    // A page elsewhere could reach this server through a name of its own that points here.
    if (req.headers.host !== host) return end(403);
    if (req.method !== "GET" && req.method !== "HEAD") return end(405);
    const urlPath = (req.url ?? "/").split(/[?#]/)[0];
    if (live && urlPath === `${RELOAD_PATH}.js`) return end(200, { "Content-Type": "text/javascript" }, Buffer.from(RELOAD_SCRIPT));
    if (live && urlPath === RELOAD_PATH) {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      res.write("\n");
      waiting.add(res);
      res.on("close", () => waiting.delete(res));
      return;
    }
    try {
      const file = resolveFile(root, urlPath);
      if (file === "folder") return end(301, { Location: `/${urlPath.replace(/^\/+/, "")}/` });
      if (!file) return end(404);
      const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      const script = live && type.startsWith("text/html") ? `\n<script src="${RELOAD_PATH}.js"></script>\n` : "";
      end(200, { "Content-Type": type }, req.method === "HEAD" ? undefined : Buffer.concat([fs.readFileSync(file), Buffer.from(script)]));
    } catch {
      end(500);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error(tr("Không mở được máy chủ tệp tĩnh."));
  host = `127.0.0.1:${address.port}`;
  return {
    origin: `http://${host}`,
    reload: () => waiting.forEach((page) => page.write("data: changed\n\n")),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?/gi;

/** The local addresses that a dev server says it listens on. Never a guess. */
export function readLocalOrigins(output: string): string[] {
  const origins = output
    .replace(ANSI, "")
    .split(/\r?\n/)
    .filter((line) => !/in use|EADDRINUSE/i.test(line))
    .flatMap((line) => line.match(LOCAL_URL) ?? [])
    .map((url) => new URL(url.replace("0.0.0.0", "127.0.0.1")).origin);
  return [...new Set(origins)];
}

export const answers = (origin: string): Promise<boolean> =>
  new Promise((resolve) => {
    const { get } = origin.startsWith("https:") ? https : http;
    const request = get(origin, { timeout: 5_000 }, (res) => {
      res.destroy();
      resolve(true);
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(false));
  });

export interface DevServerOptions {
  readonly command: string;
  readonly dir: string;
  readonly signal: AbortSignal;
  readonly startMs: number;
  readonly maxMs: number;
  readonly env?: Readonly<Record<string, string>>;
  readonly onOutput?: (text: string) => void;
}

/** Runs the approved `dev` command and waits until the address it prints answers. */
export async function startDevServer(opts: DevServerOptions): Promise<RunningSite & { readonly ended: Promise<ProcessResult> }> {
  const stop = new AbortController();
  let output = "";
  let ended: { readonly exitCode: number | null } | null = null;
  const collect = (chunk: string): void => {
    opts.onOutput?.(chunk);
    output = (output + chunk).slice(-40_000);
  };
  const running = runProcess({
    command: opts.command,
    args: [],
    shell: true,
    cwd: opts.dir,
    env: { ...opts.env, BROWSER: "none" },
    timeoutMs: opts.maxMs,
    signal: stop.signal,
    onStdout: collect,
    onStderr: collect,
  }).then((result) => {
    ended = result;
    return result;
  });
  const close = async (): Promise<void> => {
    stop.abort();
    await running;
  };
  try {
    const deadline = Date.now() + opts.startMs;
    // An address can arrive in two pieces, so it only counts when it is still there on the next look.
    let known: string[] = [];
    while (Date.now() < deadline) {
      opts.signal.throwIfAborted();
      const found = readLocalOrigins(output);
      if (ended) {
        const lines = output.replace(ANSI, "").trim().split(/\r?\n/);
        // Node.js and npm write their version or a path under the reason.
        const last = (lines.findLast((line) => /^(?:\w*error|npm err!|cannot|failed)\b/i.test(line.trim())) ?? lines.at(-1))?.trim().slice(0, 200);
        throw new SiteNotReady(tr`Lệnh ${opts.command} đã dừng trước khi mở được web.${last ? ` ${last}` : ""}`, (ended as { exitCode: number | null }).exitCode);
      }
      for (const origin of found.filter((o) => known.includes(o))) {
        if (!(await answers(origin))) continue;
        opts.signal.throwIfAborted(); // Stopped while the page was asked for.
        return { origin, close, ended: running };
      }
      known = found;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new SiteNotReady(tr`Web chưa mở được sau ${Math.round(opts.startMs / 1000)} giây.`);
  } catch (err) {
    await close();
    throw err;
  }
}
