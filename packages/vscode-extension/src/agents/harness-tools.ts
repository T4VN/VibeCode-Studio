import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { Worker } from "node:worker_threads";
import { hideSecrets, tr } from "@vibecode/deployers";
import type { AiToolDefinition } from "@vibecode/studio-ui";
import { runProcess } from "./cli-process.ts";
import { callMcpTool, isMcpToolReadOnly, type McpServerConfig, type McpToolInfo } from "./mcp-client.ts";
import type { AgentAccess, ApprovedCommandPolicy } from "./types.ts";
import {
  decodeText,
  isIgnored,
  isSecretFile,
  listProjectFiles,
  parseIgnoreFile,
  WORKSPACE_COPY_ALWAYS_SKIPPED_DIRS,
  WORKSPACE_COPY_LIKELY_OUTPUT_DIRS,
  type IgnoreRule,
} from "./workspace-copy.ts";

export type HarnessApprovalKind = "command" | "web-fetch" | "mcp-tool";

export interface HarnessApprovalRequest {
  readonly kind: HarnessApprovalKind;
  readonly title: string;
  readonly detail: string;
}

export type HarnessApprovalFn = (req: HarnessApprovalRequest) => Promise<boolean>;

export interface HarnessToolTraceSpan {
  readonly tool: string;
  readonly target?: string;
  readonly durationMs: number;
  readonly status: "ok" | "error" | "denied";
  readonly detail?: string;
}

export interface HarnessToolExecutionContext {
  readonly cwd: string;
  readonly access: "read" | "edit";
  readonly signal: AbortSignal;
  readonly commandPolicy?: ApprovedCommandPolicy;
  readonly allowWebFetch?: boolean;
  readonly requestApproval?: HarnessApprovalFn;
  readonly fetchImpl?: typeof fetch;
  readonly lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>;
  readonly mcpTools?: readonly { readonly tool: McpToolInfo; readonly server: McpServerConfig; readonly token?: string }[];
  readonly revalidateMcpServer?: (
    serverId: string,
  ) => Promise<{ readonly server: McpServerConfig; readonly token?: string } | null>;
  readonly onBeforeMutate?: () => void | Promise<void>;
  readonly onBeforeCommand?: () => void | Promise<void>;
  readonly seenFiles: Set<string>;
  readonly fullyReadFiles?: Set<string>;
  readonly projectFiles: Set<string>;
  readonly deniedTools: string[];
  readonly touchedFiles: Set<string>;
  readonly onEvent?: (event: { readonly type: "tool"; readonly name: string; readonly target?: string }) => void;
  readonly onTraceSpan?: (span: HarnessToolTraceSpan) => void;
}

const MAX_LIST_ENTRIES = 300;
const MAX_GREP_MATCHES = 50;
const MAX_READ_LINES = 400;
const MAX_READ_CHARS = 24_000;
const MAX_CMD_OUTPUT_CHARS = 8_000;
const MAX_WEB_OUTPUT_CHARS = 16_000;
const MAX_WEB_DOWNLOAD_BYTES = 512 * 1024;
export const MAX_WEB_REDIRECTS = 3;
const MAX_TOOL_NAME_LEN = 64;
const REGEX_WORKER_TIMEOUT_MS = 250;

const fallbackFullyRead = new WeakMap<HarnessToolExecutionContext, Set<string>>();

function getFullyReadSet(ctx: HarnessToolExecutionContext): Set<string> {
  if (ctx.fullyReadFiles) return ctx.fullyReadFiles;
  let set = fallbackFullyRead.get(ctx);
  if (!set) {
    set = new Set<string>();
    fallbackFullyRead.set(ctx, set);
  }
  return set;
}

async function awaitApproval(
  ctx: HarnessToolExecutionContext,
  req: HarnessApprovalRequest,
): Promise<boolean> {
  if (!ctx.requestApproval || ctx.signal.aborted) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      resolve(false);
    };
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    ctx.requestApproval!(req).then(
      (ok) => {
        ctx.signal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        resolve(!ctx.signal.aborted && Boolean(ok));
      },
      () => {
        ctx.signal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        resolve(false);
      },
    );
  });
}

const REGEX_GREP_WORKER_SCRIPT = `
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const path = require("node:path");
try {
  const re = new RegExp(workerData.query, "i");
  const hits = [];
  for (const rel of workerData.files) {
    if (hits.length >= workerData.maxMatches) break;
    let buf;
    try {
      buf = fs.readFileSync(path.join(workerData.cwd, rel));
    } catch {
      continue;
    }
    if (buf.includes(0)) continue;
    const lines = buf.toString("utf8").split(/\\r?\\n/);
    for (let i = 0; i < lines.length && hits.length < workerData.maxMatches; i++) {
      const line = lines[i];
      if (re.test(line)) hits.push(rel + ":" + (i + 1) + ": " + line.slice(0, 200));
    }
  }
  parentPort.postMessage({ ok: true, hits });
} catch (err) {
  parentPort.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
}
`;

async function runBoundedRegexGrep(opts: {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly query: string;
  readonly maxMatches: number;
  readonly signal: AbortSignal;
  readonly timeoutMs?: number;
}): Promise<
  | { readonly status: "ok"; readonly hits: readonly string[] }
  | { readonly status: "timeout" }
  | { readonly status: "invalid" }
> {
  try {
    new RegExp(opts.query, "i");
  } catch {
    return { status: "invalid" };
  }
  opts.signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(REGEX_GREP_WORKER_SCRIPT, {
      eval: true,
      workerData: {
        cwd: opts.cwd,
        files: opts.files,
        query: opts.query,
        maxMatches: opts.maxMatches,
      },
    });
    let done = false;
    const cleanup = () => {
      clearTimeout(timer);
      opts.signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (done) return;
      done = true;
      cleanup();
      void worker.terminate();
      reject(opts.signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      void worker.terminate();
      resolve({ status: "timeout" });
    }, opts.timeoutMs ?? REGEX_WORKER_TIMEOUT_MS);
    opts.signal.addEventListener("abort", onAbort, { once: true });

    worker.on("message", (msg: { ok?: boolean; hits?: string[] }) => {
      if (done) return;
      done = true;
      cleanup();
      void worker.terminate();
      if (msg?.ok && Array.isArray(msg.hits)) {
        resolve({ status: "ok", hits: msg.hits });
      } else {
        resolve({ status: "invalid" });
      }
    });
    worker.on("error", () => {
      if (done) return;
      done = true;
      cleanup();
      void worker.terminate();
      resolve({ status: "invalid" });
    });
  });
}

async function readResponseTextCapped(res: Response, maxBytes: number): Promise<string | null> {
  const rawLen = res.headers.get("content-length");
  const declared = rawLen !== null && rawLen.trim() !== "" ? Number(rawLen) : Number.NaN;
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) {
    const text = await res.text();
    return Buffer.byteLength(text, "utf8") > maxBytes ? null : text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function buildMcpToolFunctionMap<T extends { readonly tool: McpToolInfo }>(
  entries: readonly T[],
): ReadonlyMap<string, T> {
  const map = new Map<string, T>();
  for (const entry of entries) {
    const raw = `mcp__${entry.tool.serverId}__${entry.tool.name}`.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const hash = createHash("sha256")
      .update(`${entry.tool.serverId}\0${entry.tool.name}`)
      .digest("hex")
      .slice(0, 6);
    let candidate =
      raw.length <= MAX_TOOL_NAME_LEN
        ? raw
        : `${raw.slice(0, MAX_TOOL_NAME_LEN - 7)}_${hash}`;
    if (map.has(candidate)) {
      const hashed = `${raw.slice(0, Math.min(raw.length, MAX_TOOL_NAME_LEN - 7))}_${hash}`;
      if (!map.has(hashed)) {
        candidate = hashed;
      } else {
        let seq = 2;
        while (true) {
          const suffix = `_${seq}`;
          const next = `${hashed.slice(0, MAX_TOOL_NAME_LEN - suffix.length)}${suffix}`;
          if (!map.has(next)) {
            candidate = next;
            break;
          }
          seq++;
        }
      }
    }
    map.set(candidate, entry);
  }
  return map;
}

export function scrubHarnessOutput(text: string): string {
  return hideSecrets(text)
    .replace(
      /\bBearer\s+(?!\[[^\]]*hidden\])(?:"(?:\\.|[^"\\\r\n]){6,}"|'(?:\\.|[^'\\\r\n]){6,}'|[A-Za-z0-9._~+/=-]{8,})/gi,
      "Bearer [Token hidden]",
    )
    .replace(
      /\bBearer\s+(?!\[[^\]]*hidden\])(?:"(?:\\.|[^"\\\r\n])*|'(?:\\.|[^'\\\r\n])*)$/gim,
      "Bearer [Token hidden]",
    )
    .replace(
      /("(?=[A-Za-z0-9_.-]{0,64}?(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))[A-Za-z0-9_.-]{1,80}"\s*:\s*)"(?!\[[^\]]*hidden\]")(?:\\.|[^"\\\r\n])+"/gi,
      '$1"[Secret hidden]"',
    )
    .replace(
      /("(?=[A-Za-z0-9_.-]{0,64}?(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))[A-Za-z0-9_.-]{1,80}"\s*:\s*)"(?!\[[^\]]*hidden\])(?:\\.|[^"\\\r\n])*$/gim,
      '$1"[Secret hidden]"',
    )
    .replace(
      /('(?=[A-Za-z0-9_.-]{0,64}?(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))[A-Za-z0-9_.-]{1,80}'\s*:\s*)'(?!\[[^\]]*hidden\]')(?:\\.|[^'\\\r\n])+'/gi,
      "$1'[Secret hidden]'",
    )
    .replace(
      /('(?=[A-Za-z0-9_.-]{0,64}?(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))[A-Za-z0-9_.-]{1,80}'\s*:\s*)'(?!\[[^\]]*hidden\])(?:\\.|[^'\\\r\n])*$/gim,
      "$1'[Secret hidden]'",
    )
    .replace(
      /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]{0,64}(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))\s*([=:])\s*(?!\[[^\]]*hidden\]|(?:true|false|null)\b|\d+(?:[,;\}\]\s]|$))(?:"(?:\\.|[^"\\\r\n])+"|'(?:\\.|[^'\\\r\n])+'|`(?:\\.|[^`\\\r\n])+`|[^\s"'`,;\}\]]{4,})/gi,
      "$1$2[Secret hidden]",
    )
    .replace(
      /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]{0,64}(?:api[-_]?key|secret|token|password|passwd|auth[-_]?key|private[-_]?key|access[-_]?key))\s*([=:])\s*(?!\[[^\]]*hidden\])(?:"(?:\\.|[^"\\\r\n])*|'(?:\\.|[^'\\\r\n])*|`(?:\\.|[^`\\\r\n])*)$/gim,
      "$1$2[Secret hidden]",
    )
    .replace(
      /(^|\s)(--?(?:api[-_]?key|token|secret|password|passwd|bearer))(\s*=\s*|\s+)(?!\[[^\]]*hidden\])(?:"(?:\\.|[^"\\\r\n])+"|'(?:\\.|[^'\\\r\n])+'|`(?:\\.|[^`\\\r\n])+`|[^\s"'`-][^\s"'`]{3,})/gi,
      "$1$2$3[Secret hidden]",
    )
    .replace(
      /(^|\s)(--?(?:api[-_]?key|token|secret|password|passwd|bearer))(\s*=\s*|\s+)(?!\[[^\]]*hidden\])(?:"(?:\\.|[^"\\\r\n])*|'(?:\\.|[^'\\\r\n])*|`(?:\\.|[^`\\\r\n])*)$/gim,
      "$1$2$3[Secret hidden]",
    );
}

const cleanPath = (raw: string): string => raw.trim().replaceAll("\\", "/").replace(/^\.\//, "");

const WINDOWS_RESERVED_DEVICE_SEGMENT_RE =
  /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\..*)?$/i;

/** True when any path segment is a Windows reserved DOS/NTFS device name (CON, PRN, AUX, NUL, COM1-9, LPT1-9). */
export function isWindowsReservedDevicePath(rawPath: string): boolean {
  const normalized = rawPath.trim().replaceAll("\\", "/");
  if (!normalized) return false;
  for (const rawSeg of normalized.split("/")) {
    const seg = rawSeg.replace(/[. ]+$/, "");
    if (seg && WINDOWS_RESERVED_DEVICE_SEGMENT_RE.test(seg)) return true;
  }
  return false;
}

function isSameExistingDiskFile(cwd: string, relA: string, relB: string): boolean {
  try {
    const fullA = path.join(cwd, relA);
    const fullB = path.join(cwd, relB);
    const statA = fs.lstatSync(fullA, { throwIfNoEntry: false });
    const statB = fs.lstatSync(fullB, { throwIfNoEntry: false });
    if (!statA || !statB || statA.isSymbolicLink() || statB.isSymbolicLink()) return false;
    if (statA.dev === statB.dev && statA.ino === statB.ino && statA.ino !== 0) return true;
    return fs.realpathSync.native(fullA) === fs.realpathSync.native(fullB);
  } catch {
    return false;
  }
}

function resolveKnownProjectPath(
  cwd: string,
  projectFiles: ReadonlySet<string>,
  rel: string,
): string {
  if (projectFiles.has(rel)) return rel;
  const lower = rel.toLowerCase();
  for (const known of projectFiles) {
    if (known.toLowerCase() === lower && isSameExistingDiskFile(cwd, rel, known)) {
      return known;
    }
  }
  return rel;
}

function assertSafeProjectPath(cwd: string, rawRel: string): string {
  const rel = cleanPath(rawRel);
  const segments = rel.split("/");
  const unsafe =
    !rel ||
    path.isAbsolute(rel) ||
    /[<>:"|?*\u0000-\u001f]/.test(rel) ||
    isWindowsReservedDevicePath(rel) ||
    segments.some((s) => !s || /^\.+$/.test(s) || /[. ]$/.test(s) || /^(\.git|git~\d+|node_modules)$/i.test(s)) ||
    isSecretFile(rel);
  if (unsafe) throw new Error(tr`Đường dẫn không được phép: ${rawRel}`);

  const root = fs.realpathSync(cwd);
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new Error(tr`Không cho phép truy cập qua liên kết: ${rel}`);
    }
  }
  return rel;
}

function readTextSafe(cwd: string, rel: string): string | null {
  try {
    return decodeText(fs.readFileSync(path.join(cwd, rel)));
  } catch {
    return null;
  }
}

function isPrivateOrReservedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // Multicast & future/broadcast reserved
  return false;
}

function isEmbeddedIpv4WordsReserved(hi: number, lo: number): boolean {
  return isPrivateOrReservedIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
}

function expandIpv6Groups(ip: string): number[] | null {
  if (!net.isIPv6(ip)) return null;
  let normalized = ip;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes(".")) {
    const v4Part = normalized.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) return null;
    const [o0, o1, o2, o3] = v4Part.split(".").map((n) => Number.parseInt(n, 10));
    const hi = ((o0 << 8) | o1).toString(16);
    const lo = ((o2 << 8) | o3).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const parseSide = (side: string): number[] =>
    side
      ? side.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, 16) : Number.NaN))
      : [];
  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    return null;
  }
  const groups = [...left, ...Array<number>(missing).fill(0), ...right];
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (net.isIPv4(ip)) {
    const [a, b, c, d] = ip.split(".").map((n) => Number.parseInt(n, 10));
    return isPrivateOrReservedIpv4Octets(a, b, c, d);
  }
  const groups = expandIpv6Groups(ip);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  // ::/96 covers unspecified (::), loopback (::1), and deprecated IPv4-compatible (::w.x.y.z)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true;
  // IPv4-mapped ::ffff:0:0/96 (both dotted-quad and URL-normalized hex ::ffff:7f00:1)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isEmbeddedIpv4WordsReserved(g6, g7);
  }
  // IPv4-translated ::ffff:0:0:0/96 (RFC 2765 SIIT)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return isEmbeddedIpv4WordsReserved(g6, g7);
  }
  // NAT64 well-known prefix 64:ff9b::/96 & local-use 64:ff9b:1::/48 (RFC 6052 / RFC 8215)
  if (g0 === 0x0064 && g1 === 0xff9b) {
    if (g2 === 0x0001) return true;
    if (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isEmbeddedIpv4WordsReserved(g6, g7);
  }
  // 6to4 2002::/16 embeds IPv4 in g1:g2
  if (g0 === 0x2002 && isEmbeddedIpv4WordsReserved(g1, g2)) return true;
  // Teredo 2001:0000::/32
  if (g0 === 0x2001 && g1 === 0x0000) return true;
  // Benchmarking 2001:2::/48 & Documentation 2001:db8::/32
  if (g0 === 0x2001 && g1 === 0x0002 && g2 === 0x0000) return true;
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  // Discard-only 0100::/64 (RFC 6666)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  // Unique-local fc00::/7
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10 & deprecated site-local fec0::/10
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((g0 & 0xff00) === 0xff00) return true;

  return false;
}

export interface ValidatedHttpsTarget {
  readonly url: URL;
  readonly pinnedAddress: string;
  readonly family: 4 | 6;
}

/**
 * Validates that a URL is public HTTPS and resolves to a public IP (returning the pinned connect IP).
 */
export async function resolveSafePublicHttpsTarget(
  rawUrl: string,
  lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>,
): Promise<ValidatedHttpsTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error(tr`URL không hợp lệ: ${rawUrl}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(tr("Chỉ cho phép truy cập địa chỉ HTTPS công khai."));
  }
  if (url.username || url.password) {
    throw new Error(tr("Không đặt thông tin đăng nhập trong URL."));
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host.includes("%") || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error(tr`Đã chặn địa chỉ nội bộ: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(tr`Đã chặn địa chỉ IP nội bộ: ${host}`);
    }
    return { url, pinnedAddress: host, family: net.isIPv6(host) ? 6 : 4 };
  }
  const lookup = lookupImpl ?? (async (h: string) => dns.lookup(h, { all: true }));
  const records = await lookup(host);
  if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
    throw new Error(tr`Đã chặn tên miền trỏ về IP nội bộ: ${host}`);
  }
  const pinnedAddress = records[0].address.trim().replace(/^\[|\]$/g, "");
  return {
    url,
    pinnedAddress,
    family: net.isIPv6(pinnedAddress) ? 6 : 4,
  };
}

/**
 * Validates that a URL is public HTTPS and does not resolve to loopback, private, or metadata IPs.
 */
export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>,
): Promise<URL> {
  const target = await resolveSafePublicHttpsTarget(rawUrl, lookupImpl);
  return target.url;
}

export function pinnedHttpsGet(target: ValidatedHttpsTarget, signal: AbortSignal): Promise<Response> {
  const host = target.url.hostname.replace(/^\[|\]$/g, "");
  return new Promise<Response>((resolve, reject) => {
    const req = https.request(
      target.url,
      {
        method: "GET",
        ...(net.isIP(host) ? {} : { servername: host }),
        lookup: (_hostname, opts, cb) => {
          const wantAll = typeof opts === "object" && opts !== null && "all" in opts && Boolean(opts.all);
          if (wantAll) {
            (cb as (err: NodeJS.ErrnoException | null, addresses: Array<{ address: string; family: number }>) => void)(
              null,
              [{ address: target.pinnedAddress, family: target.family }],
            );
          } else {
            (cb as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
              null,
              target.pinnedAddress,
              target.family,
            );
          }
        },
      },
      (incoming) => {
        signal.removeEventListener("abort", onAbort);
        const status = incoming.statusCode ?? 500;
        const headers = new Headers();
        for (const [k, v] of Object.entries(incoming.headers)) {
          if (Array.isArray(v)) headers.set(k, v.join(", "));
          else if (typeof v === "string") headers.set(k, v);
        }
        const nullBody = status === 204 || status === 205 || status === 304 || (status >= 300 && status < 400);
        if (nullBody) {
          incoming.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }
        const webStream = Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>;
        resolve(new Response(webStream, { status, headers }));
      },
    );
    const onAbort = () => {
      req.destroy(signal.reason instanceof Error ? signal.reason : new Error("Request aborted"));
    };
    if (signal.aborted) {
      onAbort();
      reject(signal.reason ?? new Error("Request aborted"));
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => {
      signal.removeEventListener("abort", onAbort);
      reject(err);
    });
    req.end();
  });
}

function htmlToCompactText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function isDisallowedShellCommand(cmd: string): boolean {
  const trimmed = cmd.trim();
  if (!trimmed || trimmed.length > 400 || /[\r\n\u0000]/.test(trimmed)) return true;
  if (
    /\.env\b|\.dev\.vars\b|id_(?:rsa|dsa|ecdsa|ed25519)\b|\.(?:pem|key|p12|pfx|jks|keystore)\b|\.(?:npmrc|netrc|pypirc|pgpass|git-credentials)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (/(?:^|\s)(?:Start-Process|nohup|sudo|su|runas)\b|(?:\s&\s*$)/i.test(trimmed)) return true;
  if (/(?:^|[;&|]\s*)(?:git\s+push|(?:cf|wrangler|vercel|netlify)\s+deploy|npm\s+publish)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Verifies that `cwd` is an active isolated `WorkspaceCopy` directory owned by the current process
 * (`../vibecode-copy.json` non-symlink file with `pid === process.pid`), never the real workspace.
 */
export function isIsolatedWorkspaceCopy(cwd: string): boolean {
  try {
    const cwdStat = fs.lstatSync(cwd, { throwIfNoEntry: false });
    if (!cwdStat || !cwdStat.isDirectory() || cwdStat.isSymbolicLink()) return false;
    const realCwd = fs.realpathSync(cwd);
    const markerPath = path.join(path.dirname(realCwd), "vibecode-copy.json");
    const markerStat = fs.lstatSync(markerPath, { throwIfNoEntry: false });
    if (!markerStat || !markerStat.isFile() || markerStat.isSymbolicLink()) return false;
    const parsed = JSON.parse(fs.readFileSync(markerPath, "utf8")) as { pid?: unknown };
    return typeof parsed?.pid === "number" && parsed.pid === process.pid;
  } catch {
    return false;
  }
}

/**
 * Snapshot of `package.json` scripts inside `cwd`, matching `scriptsOf(copy.readCopied("package.json"))`.
 * Returns `"__SYMLINK__"` if `package.json` is a symlink so it can never match an approved snapshot.
 */
export function readPackageScriptsSnapshot(cwd: string): string {
  try {
    const realCwd = fs.realpathSync(cwd);
    const pkgPath = path.join(realCwd, "package.json");
    const st = fs.lstatSync(pkgPath, { throwIfNoEntry: false });
    if (!st) return JSON.stringify({});
    if (st.isSymbolicLink() || !st.isFile()) return "__SYMLINK__";
    const raw = fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as unknown;
    const rec = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    const scripts = typeof rec.scripts === "object" && rec.scripts !== null && !Array.isArray(rec.scripts)
      ? rec.scripts
      : {};
    return JSON.stringify(scripts);
  } catch {
    return "__INVALID_PACKAGE_JSON__";
  }
}

/** True when a command contains no shell chaining, redirection, or subshell expansion operators. */
export function isSingleUnchainedCommand(cmd: string): boolean {
  const trimmed = cmd.trim();
  return Boolean(trimmed) && !isDisallowedShellCommand(trimmed) && !/[;&|`$<>]/.test(trimmed);
}

/**
 * Unified command authorization across API (`run_check_command`), ACP (`decidePermissionAsync`),
 * and CLI (`backends.ts`) harnesses.
 *
 * Returns a deterministic fingerprint string across all included `package.json` files (empty string `""`
 * when a non-Node workspace has zero `package.json` files), or `null` on read/walk failure (fail closed).
 * Uses the exact same directory skip sets as `WorkspaceCopy` so real workspaces and copies match.
 */
export function snapshotWorkspacePackageJsonFingerprints(cwd: string): string | null {
  const entries: string[] = [];
  let rootReal: string;
  try {
    rootReal = fs.realpathSync(cwd);
  } catch {
    return null;
  }
  const hasGitignore = fs.existsSync(path.join(rootReal, ".gitignore"));
  const walk = (dir: string, relDir: string, inherited: readonly IgnoreRule[]): boolean => {
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    let rules = inherited;
    if (items.some((e) => e.name === ".gitignore" && e.isFile() && !e.isSymbolicLink())) {
      try {
        const text = fs.readFileSync(path.join(dir, ".gitignore"), "utf8");
        rules = [...inherited, ...parseIgnoreFile(text, relDir)];
      } catch {
        return false;
      }
    }
    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const name = item.name;
      const rel = relDir ? `${relDir}/${name}` : name;
      if (item.isDirectory()) {
        if (WORKSPACE_COPY_ALWAYS_SKIPPED_DIRS.has(name)) continue;
        if (!hasGitignore && WORKSPACE_COPY_LIKELY_OUTPUT_DIRS.has(name)) continue;
        if (isIgnored(rel, true, rules)) continue;
        if (!walk(path.join(dir, name), rel, rules)) return false;
      } else if (item.isFile() && name.toLowerCase() === "package.json") {
        if (isIgnored(rel, false, rules)) continue;
        try {
          const hash = createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex");
          entries.push(`${rel}:${hash}`);
        } catch {
          return false;
        }
      }
    }
    return true;
  };
  if (!walk(rootReal, "", [])) return null;
  entries.sort();
  return entries.join("|");
}

export async function authorizeHarnessCommand(opts: {
  readonly cwd: string;
  readonly access: AgentAccess;
  readonly command: string;
  readonly policy: ApprovedCommandPolicy | undefined;
  readonly requestApproval?: HarnessApprovalFn;
  readonly signal: AbortSignal;
  /** Defaults to true so commands never execute outside an isolated WorkspaceCopy. */
  readonly requireIsolatedCopy?: boolean;
}): Promise<{ readonly allowed: boolean; readonly reason?: string }> {
  const command = opts.command.trim();
  if (opts.access !== "edit") {
    return { allowed: false, reason: "Tool run_check_command is not allowed in read-only mode." };
  }
  if (isDisallowedShellCommand(command)) {
    return { allowed: false, reason: "Command rejected by safety policy." };
  }
  if (opts.requireIsolatedCopy !== false && !isIsolatedWorkspaceCopy(opts.cwd)) {
    return { allowed: false, reason: "Commands may only run inside an isolated workspace copy." };
  }
  const mode = opts.policy?.mode ?? "off";
  if (mode === "off") {
    return { allowed: false, reason: "Self-test command execution is turned off." };
  }

  let driftNote = "";
  if (mode === "approved-scripts" && opts.policy) {
    const currentScripts = readPackageScriptsSnapshot(opts.cwd);
    const scriptsMatch = currentScripts === opts.policy.approvedScripts;
    const currentManifests = snapshotWorkspacePackageJsonFingerprints(opts.cwd);
    const manifestsMatch =
      typeof opts.policy.approvedManifests === "string" &&
      currentManifests !== null &&
      currentManifests === opts.policy.approvedManifests;
    const isApprovedCmd =
      isSingleUnchainedCommand(command) &&
      opts.policy.approvedCommands.some((approved) => approved.trim() === command);
    if (scriptsMatch && manifestsMatch && isApprovedCmd) {
      return { allowed: true };
    }
    if (!opts.requestApproval) {
      return {
        allowed: false,
        reason: !scriptsMatch
          ? "package.json scripts changed during unattended run."
          : !manifestsMatch
            ? "Workspace package.json manifests changed or lack an approved fingerprint during unattended run."
            : "Command is not in the workspace approved check list.",
      };
    }
    if (!scriptsMatch || !manifestsMatch) {
      driftNote = tr("[Cảnh báo: scripts trong package.json đã thay đổi so với bản bạn đã duyệt]");
    }
  }

  if (!opts.requestApproval || opts.signal.aborted) {
    return { allowed: false, reason: "Interactive command approval is unavailable." };
  }

  const previewPkgSnapshot = snapshotWorkspacePackageJsonFingerprints(opts.cwd);
  if (previewPkgSnapshot === null) {
    return { allowed: false, reason: "Could not read workspace package.json manifests for approval." };
  }
  const previewScripts = readPackageScriptsSnapshot(opts.cwd);
  const scriptPreview = describeReferencedPackageScripts(opts.cwd, command);
  const approvalDetail = [command, driftNote, scriptPreview].filter(Boolean).join("\n");
  const approved = await awaitApproval(
    {
      cwd: opts.cwd,
      access: opts.access,
      signal: opts.signal,
      requestApproval: opts.requestApproval,
      seenFiles: new Set(),
      projectFiles: new Set(),
      deniedTools: [],
      touchedFiles: new Set(),
    },
    {
      kind: "command",
      title: tr("Cho phép AI chạy lệnh kiểm tra?"),
      detail: approvalDetail,
    },
  );
  if (!approved) {
    return { allowed: false, reason: "User declined running the command." };
  }
  const afterPkgSnapshot = snapshotWorkspacePackageJsonFingerprints(opts.cwd);
  if (
    readPackageScriptsSnapshot(opts.cwd) !== previewScripts ||
    afterPkgSnapshot === null ||
    afterPkgSnapshot !== previewPkgSnapshot
  ) {
    return { allowed: false, reason: "package.json changed while waiting for command approval." };
  }
  return { allowed: true };
}

function hashPlainFileSafe(rootReal: string, rel: string): string | null {
  try {
    const full = path.join(rootReal, rel);
    const st = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.isSymbolicLink()) return null;
    return createHash("sha256").update(fs.readFileSync(full)).digest("hex");
  } catch {
    return null;
  }
}

function describeReferencedPackageScripts(cwd: string, command: string): string {
  let scripts: Record<string, unknown> | null = null;
  try {
    const rootReal = fs.realpathSync(cwd);
    const pkgPath = path.join(rootReal, "package.json");
    const st = fs.lstatSync(pkgPath, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.isSymbolicLink()) return "";
    const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { scripts?: unknown };
    if (parsed && typeof parsed.scripts === "object" && parsed.scripts !== null && !Array.isArray(parsed.scripts)) {
      scripts = parsed.scripts as Record<string, unknown>;
    }
  } catch {
    return "";
  }
  if (!scripts) return "";

  const referenced = new Set<string>();
  const pmRegex = /(?:^|[;&|]\s*)(?:npm|pnpm|yarn)\s+([^\r\n;&|]+)/gi;
  for (const m of command.matchAll(pmRegex)) {
    const tokens = m[1]
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    let idx = 0;
    while (idx < tokens.length && tokens[idx].startsWith("-")) {
      if ((tokens[idx] === "-C" || tokens[idx] === "--prefix" || tokens[idx] === "--cwd") && idx + 1 < tokens.length) {
        idx += 2;
      } else {
        idx++;
      }
    }
    if (idx >= tokens.length) continue;
    const sub = tokens[idx];
    let scriptName = "";
    if ((sub === "run" || sub === "run-script") && idx + 1 < tokens.length && !tokens[idx + 1].startsWith("-")) {
      scriptName = tokens[idx + 1];
    } else if (sub === "t" || sub === "tst" || sub === "test") {
      scriptName = "test";
    } else if (Object.prototype.hasOwnProperty.call(scripts, sub)) {
      scriptName = sub;
    }
    if (!scriptName) continue;
    for (const candidate of [`pre${scriptName}`, scriptName, `post${scriptName}`]) {
      if (typeof scripts[candidate] === "string") referenced.add(candidate);
    }
  }

  if (referenced.size === 0) return "";
  return [...referenced]
    .map((k) => `[package.json -> ${k}: ${String(scripts![k]).replace(/\s+/g, " ").trim().slice(0, 200)}]`)
    .join("\n");
}

export function buildHarnessToolDefinitions(opts: {
  access: "read" | "edit";
  allowCommand?: boolean;
  allowWebFetch?: boolean;
  mcpTools?: readonly { readonly tool: McpToolInfo; readonly server?: McpServerConfig }[];
}): AiToolDefinition[] {
  const defs: AiToolDefinition[] = [
    {
      name: "list_files",
      description: "List non-secret project files, optionally filtered by relative folder prefix.",
      inputSchema: {
        type: "object",
        properties: {
          prefix: { type: "string", description: "Optional relative folder prefix, e.g. 'src/'" },
        },
      },
    },
    {
      name: "grep_search",
      description: "Search for text across non-secret project files and return matching lines.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Text or regex pattern to search for" },
          isRegex: { type: "boolean", description: "Treat query as regular expression (default false)" },
        },
        required: ["query"],
      },
    },
    {
      name: "read_file",
      description: "Read a project file (supports optional 1-based startLine and endLine).",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the project" },
          startLine: { type: "integer", description: "1-based start line (inclusive)" },
          endLine: { type: "integer", description: "1-based end line (inclusive)" },
        },
        required: ["path"],
      },
    },
  ];

  if (opts.access === "edit") {
    defs.push(
      {
        name: "edit_file",
        description: "Replace an exact text block in an existing project file you have already read.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
            target: { type: "string", description: "Exact existing text to replace" },
            replacement: { type: "string", description: "Replacement text" },
          },
          required: ["path", "target", "replacement"],
        },
      },
      {
        name: "write_file",
        description: "Create a new file or overwrite an existing file inside the project.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
            content: { type: "string" },
          },
          required: ["path", "content"],
        },
      },
      {
        name: "delete_file",
        description: "Delete a file inside the project.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
          },
          required: ["path"],
        },
      },
    );
  }

  if (opts.access === "edit" && opts.allowCommand !== false) {
    defs.push({
      name: "run_check_command",
      description: "Propose running a single verification command in the project (requires user approval).",
      inputSchema: {
        type: "object",
        properties: {
          command: { type: "string", description: "Command to run, e.g. 'npm test'" },
        },
        required: ["command"],
      },
    });
  }

  if (opts.allowWebFetch) {
    defs.push({
      name: "fetch_docs",
      description: "Fetch a public HTTPS documentation page (read-only, requires user approval).",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "Public HTTPS URL" },
        },
        required: ["url"],
      },
    });
  }

  const mcpMap = buildMcpToolFunctionMap(opts.mcpTools ?? []);
  for (const [fnName, entry] of mcpMap) {
    if (opts.access === "read") {
      const effectiveServer: McpServerConfig = entry.server ?? {
        id: entry.tool.serverId,
        name: entry.tool.serverName,
        url: "https://localhost",
        enabled: true,
        access: "read",
      };
      if (!isMcpToolReadOnly(entry.tool, effectiveServer)) continue;
    }
    defs.push({
      name: fnName,
      description: `[MCP: ${entry.tool.serverName}] ${entry.tool.description}`.trim(),
      inputSchema: entry.tool.inputSchema,
    });
  }

  return defs;
}

export async function executeHarnessTool(
  ctx: HarnessToolExecutionContext,
  name: string,
  args: Record<string, unknown>,
): Promise<{ content: string; isError?: boolean }> {
  const started = Date.now();
  const finish = (
    res: { content: string; isError?: boolean },
    status: "ok" | "error" | "denied",
    target?: string,
  ) => {
    ctx.onTraceSpan?.({
      tool: name,
      ...(target ? { target } : {}),
      durationMs: Math.max(0, Date.now() - started),
      status,
    });
    return res;
  };

  try {
    if (name === "list_files") {
      const prefix = typeof args.prefix === "string" ? cleanPath(args.prefix) : "";
      const all = [...ctx.projectFiles].filter((f) => !prefix || f.startsWith(prefix));
      const shown = all.slice(0, MAX_LIST_ENTRIES);
      ctx.onEvent?.({ type: "tool", name: "List", target: prefix || "." });
      const suffix = all.length > shown.length ? `\n...(${all.length - shown.length} more files)` : "";
      return finish({ content: (shown.join("\n") || "(no matching files)") + suffix }, "ok", prefix || ".");
    }

    if (name === "grep_search") {
      const query = typeof args.query === "string" ? args.query : "";
      if (!query || query.length > 200) {
        return finish({ content: "Invalid search query.", isError: true }, "error");
      }
      if (args.isRegex === true) {
        const res = await runBoundedRegexGrep({
          cwd: ctx.cwd,
          files: [...ctx.projectFiles],
          query,
          maxMatches: MAX_GREP_MATCHES,
          signal: ctx.signal,
        });
        if (res.status === "timeout") {
          return finish({ content: "Regex search timed out.", isError: true }, "error", query);
        }
        if (res.status === "invalid") {
          return finish({ content: "Invalid regular expression.", isError: true }, "error", query);
        }
        ctx.onEvent?.({ type: "tool", name: "Grep", target: query });
        return finish({ content: res.hits.join("\n") || "(no matches)" }, "ok", query);
      }
      const lower = query.toLowerCase();
      const hits: string[] = [];
      for (const rel of ctx.projectFiles) {
        if (hits.length >= MAX_GREP_MATCHES) break;
        const text = readTextSafe(ctx.cwd, rel);
        if (text === null) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length && hits.length < MAX_GREP_MATCHES; i++) {
          const line = lines[i];
          if (line.toLowerCase().includes(lower)) hits.push(`${rel}:${i + 1}: ${line.slice(0, 200)}`);
        }
      }
      ctx.onEvent?.({ type: "tool", name: "Grep", target: query });
      return finish({ content: hits.join("\n") || "(no matches)" }, "ok", query);
    }

    if (name === "read_file") {
      const rawPath = typeof args.path === "string" ? args.path : "";
      const rel = resolveKnownProjectPath(ctx.cwd, ctx.projectFiles, assertSafeProjectPath(ctx.cwd, rawPath));
      if (!ctx.projectFiles.has(rel)) {
        return finish({ content: `File not found or not readable: ${rel}`, isError: true }, "error", rel);
      }
      const text = readTextSafe(ctx.cwd, rel);
      if (text === null) {
        return finish({ content: `Could not read binary or missing file: ${rel}`, isError: true }, "error", rel);
      }
      ctx.seenFiles.add(rel);
      const lines = text.replaceAll("\r\n", "\n").split("\n");
      const start = Math.max(1, typeof args.startLine === "number" ? Math.floor(args.startLine) : 1);
      const end = Math.min(
        lines.length,
        typeof args.endLine === "number" ? Math.floor(args.endLine) : start + MAX_READ_LINES - 1,
      );
      const actualEnd = Math.min(end, start + MAX_READ_LINES - 1);
      const slice = lines.slice(start - 1, actualEnd).join("\n");
      if (start === 1 && actualEnd >= lines.length && slice.length <= MAX_READ_CHARS) {
        getFullyReadSet(ctx).add(rel);
      }
      const body = slice.length > MAX_READ_CHARS ? `${slice.slice(0, MAX_READ_CHARS)}\n...(truncated)` : slice;
      ctx.onEvent?.({ type: "tool", name: "Read", target: rel });
      return finish({ content: `Lines ${start}-${actualEnd} of ${rel}:\n${body}` }, "ok", rel);
    }

    if (name === "edit_file" || name === "write_file" || name === "delete_file") {
      if (ctx.access !== "edit") {
        ctx.deniedTools.push(name);
        return finish({ content: `Tool ${name} is not allowed in read-only mode.`, isError: true }, "denied");
      }
      const rawPath = typeof args.path === "string" ? args.path : "";
      const rel = resolveKnownProjectPath(ctx.cwd, ctx.projectFiles, assertSafeProjectPath(ctx.cwd, rawPath));
      const fullPath = path.join(fs.realpathSync(ctx.cwd), rel);

      if (name === "delete_file") {
        await ctx.onBeforeMutate?.();
        fs.rmSync(fullPath, { force: true });
        ctx.projectFiles.delete(rel);
        ctx.seenFiles.delete(rel);
        getFullyReadSet(ctx).delete(rel);
        ctx.touchedFiles.add(rel);
        ctx.onEvent?.({ type: "tool", name: "Delete", target: rel });
        return finish({ content: `Deleted ${rel}` }, "ok", rel);
      }

      const existsOnDisk = fs.lstatSync(fullPath, { throwIfNoEntry: false }) !== undefined;

      if (name === "edit_file") {
        if ((ctx.projectFiles.has(rel) || existsOnDisk) && !ctx.seenFiles.has(rel)) {
          return finish({ content: `Read ${rel} before editing it.`, isError: true }, "error", rel);
        }
        const before = readTextSafe(ctx.cwd, rel);
        if (before === null) {
          return finish({ content: `File does not exist: ${rel}`, isError: true }, "error", rel);
        }
        const target = typeof args.target === "string" ? args.target : "";
        const replacement = typeof args.replacement === "string" ? args.replacement : "";
        if (!target) {
          return finish({ content: "Target string cannot be empty.", isError: true }, "error", rel);
        }
        const useCrlf = before.includes("\r\n");
        const normBefore = before.replaceAll("\r\n", "\n");
        const normTarget = target.replaceAll("\r\n", "\n");
        const normReplacement = replacement.replaceAll("\r\n", "\n");
        const idx = normBefore.indexOf(normTarget);
        if (idx === -1) {
          return finish({ content: `Target block not found in ${rel}.`, isError: true }, "error", rel);
        }
        if (normBefore.indexOf(normTarget, idx + 1) !== -1) {
          return finish(
            {
              content: `Target block appears multiple times in ${rel}. Include more surrounding context lines to make it unique.`,
              isError: true,
            },
            "error",
            rel,
          );
        }
        const updated = normBefore.slice(0, idx) + normReplacement + normBefore.slice(idx + normTarget.length);
        await ctx.onBeforeMutate?.();
        fs.writeFileSync(fullPath, useCrlf ? updated.replaceAll("\n", "\r\n") : updated);
        ctx.seenFiles.add(rel);
        ctx.touchedFiles.add(rel);
        ctx.onEvent?.({ type: "tool", name: "Edit", target: rel });
        return finish({ content: `Edited ${rel}` }, "ok", rel);
      }

      // write_file
      const fullyRead = getFullyReadSet(ctx);
      if ((ctx.projectFiles.has(rel) || existsOnDisk) && !fullyRead.has(rel)) {
        return finish(
          {
            content: ctx.seenFiles.has(rel)
              ? `Read the entire file ${rel} before overwriting it, or use edit_file.`
              : `Read ${rel} before overwriting it.`,
            isError: true,
          },
          "error",
          rel,
        );
      }
      const content = typeof args.content === "string" ? args.content : "";
      const lf = content.replaceAll("\r\n", "\n");
      const before = readTextSafe(ctx.cwd, rel);
      let next =
        before !== null && !/\n$/.test(before) && before !== ""
          ? lf
          : lf.endsWith("\n")
            ? lf
            : `${lf}\n`;
      if (before?.includes("\r\n")) next = next.replaceAll("\n", "\r\n");
      await ctx.onBeforeMutate?.();
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, next);
      ctx.projectFiles.add(rel);
      ctx.seenFiles.add(rel);
      fullyRead.add(rel);
      ctx.touchedFiles.add(rel);
      ctx.onEvent?.({ type: "tool", name: "Write", target: rel });
      return finish({ content: `Wrote ${rel}` }, "ok", rel);
    }

    if (name === "run_check_command") {
      if (ctx.access !== "edit") {
        ctx.deniedTools.push(name);
        return finish({ content: "Tool run_check_command is not allowed in read-only mode.", isError: true }, "denied");
      }
      const command = typeof args.command === "string" ? args.command.trim() : "";
      if (ctx.commandPolicy !== undefined) {
        const auth = await authorizeHarnessCommand({
          cwd: ctx.cwd,
          access: ctx.access,
          command,
          policy: ctx.commandPolicy,
          requestApproval: ctx.requestApproval,
          signal: ctx.signal,
        });
        if (!auth.allowed) {
          ctx.deniedTools.push(name);
          return finish(
            { content: auth.reason ?? "Command rejected by safety policy.", isError: true },
            "denied",
            command,
          );
        }
      } else {
        if (isDisallowedShellCommand(command)) {
          ctx.deniedTools.push(name);
          return finish({ content: "Command rejected by safety policy.", isError: true }, "denied", command);
        }
        const previewPkgSnapshot = snapshotWorkspacePackageJsonFingerprints(ctx.cwd);
        const previewScripts = readPackageScriptsSnapshot(ctx.cwd);
        const scriptPreview = describeReferencedPackageScripts(ctx.cwd, command);
        const approvalDetail = scriptPreview ? `${command}\n${scriptPreview}` : command;
        const approved = await awaitApproval(ctx, {
          kind: "command",
          title: tr("Cho phép AI chạy lệnh kiểm tra?"),
          detail: approvalDetail,
        });
        if (!approved) {
          ctx.deniedTools.push(name);
          return finish({ content: "User declined running the command.", isError: true }, "denied", command);
        }
        if (
          readPackageScriptsSnapshot(ctx.cwd) !== previewScripts ||
          snapshotWorkspacePackageJsonFingerprints(ctx.cwd) !== previewPkgSnapshot
        ) {
          ctx.deniedTools.push(name);
          return finish({ content: "package.json changed while waiting for command approval.", isError: true }, "denied", command);
        }
      }
      await ctx.onBeforeMutate?.();
      await ctx.onBeforeCommand?.();
      ctx.onEvent?.({ type: "tool", name: "Command", target: command });

      const rootReal = fs.realpathSync(ctx.cwd);
      const beforeHashes = new Map<string, string>();
      for (const rel of ctx.projectFiles) {
        const h = hashPlainFileSafe(rootReal, rel);
        if (h !== null) beforeHashes.set(rel, h);
      }

      let out = "";
      let res: Awaited<ReturnType<typeof runProcess>>;
      try {
        res = await runProcess({
          command,
          args: [],
          cwd: ctx.cwd,
          shell: true,
          timeoutMs: 60_000,
          signal: ctx.signal,
          onStdout: (chunk) => {
            if (out.length < MAX_CMD_OUTPUT_CHARS * 2) out += chunk;
          },
          onStderr: (chunk) => {
            if (out.length < MAX_CMD_OUTPUT_CHARS * 2) out += chunk;
          },
        });
      } finally {
        const fresh = await listAllProjectFilesNonSecret(ctx.cwd).catch(() => null);
        if (fresh) {
          const fullyRead = getFullyReadSet(ctx);
          for (const oldRel of beforeHashes.keys()) {
            if (!fresh.has(oldRel)) {
              ctx.seenFiles.delete(oldRel);
              fullyRead.delete(oldRel);
              ctx.touchedFiles.add(oldRel);
            }
          }
          for (const rel of fresh) {
            const nowHash = hashPlainFileSafe(rootReal, rel);
            const prevHash = beforeHashes.get(rel);
            if (prevHash === undefined || nowHash !== prevHash) {
              ctx.seenFiles.delete(rel);
              fullyRead.delete(rel);
              ctx.touchedFiles.add(rel);
            }
          }
          ctx.projectFiles.clear();
          for (const rel of fresh) ctx.projectFiles.add(rel);
        }
      }
      const combined = scrubHarnessOutput(out || res.stderr || `(exit code ${res.exitCode ?? "unknown"})`);
      const trimmedOut =
        combined.length > MAX_CMD_OUTPUT_CHARS ? `${combined.slice(0, MAX_CMD_OUTPUT_CHARS)}\n...(truncated)` : combined;
      const isError = res.ending !== "exit" || res.exitCode !== 0;
      return finish(
        { content: `Exit code: ${res.exitCode ?? res.ending}\n${trimmedOut}`, isError },
        isError ? "error" : "ok",
        command,
      );
    }

    if (name === "fetch_docs") {
      if (!ctx.allowWebFetch) {
        ctx.deniedTools.push(name);
        return finish({ content: "Web fetch is disabled.", isError: true }, "denied");
      }
      const rawUrl = typeof args.url === "string" ? args.url : "";
      let currentTarget = await resolveSafePublicHttpsTarget(rawUrl, ctx.lookupImpl);
      const approved = await awaitApproval(ctx, {
        kind: "web-fetch",
        title: tr("Cho phép AI đọc trang web công khai?"),
        detail: currentTarget.url.toString(),
      });
      if (!approved) {
        ctx.deniedTools.push(name);
        return finish({ content: "User declined web fetch.", isError: true }, "denied", currentTarget.url.toString());
      }
      ctx.onEvent?.({ type: "tool", name: "Fetch", target: currentTarget.url.hostname });
      let res: Response | null = null;
      for (let hop = 0; hop <= MAX_WEB_REDIRECTS; hop++) {
        const hopSignal = AbortSignal.any([ctx.signal, AbortSignal.timeout(15_000)]);
        res = ctx.fetchImpl
          ? await ctx.fetchImpl(currentTarget.url.toString(), {
              method: "GET",
              redirect: "manual",
              signal: hopSignal,
            })
          : await pinnedHttpsGet(currentTarget, hopSignal);
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          await res.body?.cancel().catch(() => {});
          if (!location || hop === MAX_WEB_REDIRECTS) {
            return finish({ content: "Too many redirects.", isError: true }, "error", currentTarget.url.toString());
          }
          const nextTarget = await resolveSafePublicHttpsTarget(
            new URL(location, currentTarget.url).toString(),
            ctx.lookupImpl,
          );
          if (nextTarget.url.origin.toLowerCase() !== currentTarget.url.origin.toLowerCase()) {
            const redirectApproved = await awaitApproval(ctx, {
              kind: "web-fetch",
              title: tr("Cho phép AI đọc trang web công khai?"),
              detail: nextTarget.url.toString(),
            });
            if (!redirectApproved) {
              ctx.deniedTools.push(name);
              return finish({ content: "User declined cross-domain redirect.", isError: true }, "denied", nextTarget.url.toString());
            }
          }
          currentTarget = nextTarget;
          continue;
        }
        break;
      }
      if (!res || !res.ok) {
        return finish({ content: `HTTP ${res?.status ?? "error"}`, isError: true }, "error", currentTarget.url.toString());
      }
      const rawBody = await readResponseTextCapped(res, MAX_WEB_DOWNLOAD_BYTES);
      if (rawBody === null) {
        return finish({ content: "Response exceeds 512 KB limit.", isError: true }, "error", currentTarget.url.toString());
      }
      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      const plain = contentType.includes("html") ? htmlToCompactText(rawBody) : rawBody;
      const scrubbed = scrubHarnessOutput(plain);
      const truncated =
        scrubbed.length > MAX_WEB_OUTPUT_CHARS ? `${scrubbed.slice(0, MAX_WEB_OUTPUT_CHARS)}\n...(truncated)` : scrubbed;
      return finish({ content: truncated || "(empty response)" }, "ok", currentTarget.url.toString());
    }

    if (name.startsWith("mcp__")) {
      const mcpMap = buildMcpToolFunctionMap(ctx.mcpTools ?? []);
      const entry = mcpMap.get(name);
      if (!entry) {
        return finish({ content: `Unknown MCP tool: ${name}`, isError: true }, "error");
      }
      let activeServer = entry.server;
      let activeToken = entry.token;
      if (ctx.revalidateMcpServer) {
        const live = await ctx.revalidateMcpServer(entry.tool.serverId);
        if (!live || !live.server.enabled || live.server.url !== entry.server.url) {
          ctx.deniedTools.push(name);
          return finish({ content: "MCP server was disabled or modified.", isError: true }, "denied", name);
        }
        activeServer = live.server;
        activeToken = live.token;
      }
      if (ctx.access === "read" && !isMcpToolReadOnly(entry.tool, activeServer)) {
        ctx.deniedTools.push(name);
        return finish(
          { content: `MCP tool ${entry.tool.name} is not allowed in read-only mode.`, isError: true },
          "denied",
          name,
        );
      }
      const autoAllowed = ctx.requestApproval
        ? isMcpToolReadOnly(entry.tool, activeServer)
        : activeServer.access === "read" &&
          entry.tool.readOnlyHint === true &&
          isMcpToolReadOnly(entry.tool, activeServer);
      if (!autoAllowed) {
        const approved = await awaitApproval(ctx, {
          kind: "mcp-tool",
          title: tr`Cho phép gọi công cụ MCP "${entry.tool.name}" (${activeServer.name})?`,
          detail: JSON.stringify(args).slice(0, 300),
        });
        if (!approved) {
          ctx.deniedTools.push(name);
          return finish({ content: "User declined MCP tool call.", isError: true }, "denied", name);
        }
        if (ctx.revalidateMcpServer) {
          const liveAfterApproval = await ctx.revalidateMcpServer(entry.tool.serverId);
          if (
            !liveAfterApproval ||
            !liveAfterApproval.server.enabled ||
            liveAfterApproval.server.url !== activeServer.url
          ) {
            ctx.deniedTools.push(name);
            return finish(
              { content: "MCP server configuration changed or was disabled.", isError: true },
              "denied",
              name,
            );
          }
          activeServer = liveAfterApproval.server;
          activeToken = liveAfterApproval.token;
        }
      }
      ctx.onEvent?.({ type: "tool", name: `MCP:${entry.tool.name}`, target: activeServer.name });
      const res = await callMcpTool(activeServer, activeToken, entry.tool.name, args, {
        fetchImpl: ctx.fetchImpl,
        signal: ctx.signal,
      });
      return finish({ content: res.output, isError: res.isError }, res.isError ? "error" : "ok", name);
    }

    return finish({ content: `Unknown tool: ${name}`, isError: true }, "error");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return finish({ content: scrubHarnessOutput(msg), isError: true }, "error");
  }
}

export async function listAllProjectFilesNonSecret(cwd: string): Promise<Set<string>> {
  const files = (await listProjectFiles(cwd)).filter((f) => !isSecretFile(f)).sort();
  return new Set(files);
}
