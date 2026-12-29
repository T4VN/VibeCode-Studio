import { tr, type AiEffort } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import { captureCopyCheckpoint, restoreCopyCheckpoint, type CopyCheckpoint } from "./api-backend.ts";
import { classifyAgentError, insideFolder, listFiles, parseStructured, saveImages } from "./backends.ts";
import { JsonLineReader, runProcess, type ProcessInput } from "./cli-process.ts";
import { CLIENT_INFO } from "./client-info.ts";
import {
  authorizeHarnessCommand,
  isWindowsReservedDevicePath,
  MAX_WEB_REDIRECTS,
  pinnedHttpsGet,
  resolveSafePublicHttpsTarget,
  scrubHarnessOutput,
  type HarnessApprovalFn,
} from "./harness-tools.ts";
import { filterMcpGrantsForTurn, isMcpToolReadOnly, type McpServerConfig } from "./mcp-client.ts";
import type { AgentModel } from "./models.ts";
import {
  type AcpAgentId,
  type AgentAccess,
  type AgentBackend,
  type AgentErrorKind,
  type AgentMcpServerGrant,
  type AgentResult,
  type AgentRunRequest,
  type ApprovedCommandPolicy,
} from "./types.ts";
import { decodeText, isSecretFile } from "./workspace-copy.ts";

/**
 * Agents that speak the Agent Client Protocol: JSON-RPC messages, one per line, over the input and
 * output of the program. They always work in a temporary copy, get no terminal, and may only do
 * what the step allows. Nothing is ever approved for longer than one action.
 */

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" ? value : 0);

const AUTH_REQUIRED = -32000;
const METHOD_NOT_FOUND = -32601;
const START_TIMEOUT_MS = 30_000;

/** Arguments that would let an agent work without being asked. */
export const UNSAFE_ARGS = /dangerous|bypass|yolo|always-approve|allow-all|full-access|skip-permission|trust-all-tools/i;

const LAUNCH_ARGS: Readonly<Record<AcpAgentId, readonly string[]>> = {
  grok: [
    "--no-auto-update",
    "--permission-mode", "default",
    "--deny", "Bash",
    "--deny", "MCPTool",
    "--deny", "WebFetch",
    "agent", "stdio",
  ],
  opencode: ["acp"],
  kiro: ["acp"],
  copilot: ["--acp", "--stdio"],
  acp: [],
};

/** OpenCode has no option for this, only its settings files. Those closest to the project win. */
const OPENCODE_RULES = {
  permissions: [
    { action: "shell", resource: "*", effect: "deny" },
    { action: "webfetch", resource: "*", effect: "deny" },
  ],
};

class AcpError extends Error {
  readonly kind: AgentErrorKind;
  constructor(message: string, kind: AgentErrorKind) {
    super(message);
    this.kind = kind;
  }
}

interface AcpCapabilityFlags {
  readonly allowCommand?: boolean;
  readonly allowMcp?: boolean;
  readonly allowWebFetch?: boolean;
}

function buildAcpLaunchArgs(id: AcpAgentId, caps?: AcpCapabilityFlags): readonly string[] {
  if (id !== "grok") return LAUNCH_ARGS[id];
  return [
    "--no-auto-update",
    "--permission-mode", "default",
    ...(caps?.allowCommand ? [] : ["--deny", "Bash"]),
    ...(caps?.allowMcp ? [] : ["--deny", "MCPTool"]),
    ...(caps?.allowWebFetch ? [] : ["--deny", "WebFetch"]),
    "agent", "stdio",
  ];
}

/** Our rules must be the last word, so a project that brings its own is not opened with OpenCode. */
function writeOpencodeRules(cwd: string, caps?: AcpCapabilityFlags): () => void {
  if ([".opencode", "opencode.json", "opencode.jsonc"].some((name) => fs.existsSync(path.join(cwd, name)))) {
    throw new AcpError(
      tr("Dự án có cấu hình OpenCode riêng, có thể cho phép chạy lệnh. Hãy chọn AI khác cho dự án này."),
      "other",
    );
  }
  const rules = {
    permissions: [
      { action: "shell", resource: "*", effect: caps?.allowCommand ? "ask" : "deny" },
      { action: "webfetch", resource: "*", effect: caps?.allowWebFetch ? "ask" : "deny" },
    ],
  };
  // A copy of the project is always in a folder of its own, and settings are also looked up there.
  const isCopy = fs.existsSync(path.join(cwd, "..", "vibecode-copy.json"));
  const dir = path.join(isCopy ? path.dirname(cwd) : cwd, ".opencode");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "opencode.json"), JSON.stringify(rules));
  // Another agent can be at work in the same copy, whose folder is deleted as a whole anyway.
  return () => {
    if (!isCopy) fs.rmSync(dir, { recursive: true, force: true });
  };
}

/** The real place of a path, also when the last parts of it do not exist yet. */
function realPlace(target: string): string {
  let existing = target;
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  return path.join(fs.realpathSync(existing), path.relative(existing, target));
}

/** The path inside the folder that an agent may use, or null. */
function allowedPath(cwd: string, target: string): string | null {
  if (!target) return null;
  const cleanedTarget = target.replace(/^file:\/\/\/?(?=[a-z]:|\/)/i, "");
  const prelimRel = path.isAbsolute(cleanedTarget) ? path.relative(cwd, cleanedTarget) : cleanedTarget;
  if (isWindowsReservedDevicePath(prelimRel)) return null;
  const full = realPlace(path.resolve(cwd, cleanedTarget));
  const inside = path.relative(fs.realpathSync(cwd), full);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return null;
  const rel = inside.replaceAll("\\", "/");
  return isWindowsReservedDevicePath(rel) || isSecretFile(rel) || /(^|\/)\.git(\/|$)/i.test(rel)
    ? null
    : full;
}

function selectOneTimeOutcome(params: Json, allowed: boolean): Json {
  const option = list(params.options).find((o) => o.kind === (allowed ? "allow_once" : "reject_once"));
  return option
    ? { outcome: { outcome: "selected", optionId: option.optionId } }
    : { outcome: { outcome: "cancelled" } };
}

/** What to answer when the agent asks whether it may do something (synchronous file/default guard). */
export function decidePermission(params: Json, cwd: string, access: AgentAccess): Json {
  const call = obj(params.toolCall);
  const places = list(call.locations).map((l) => str(l.path));
  const kind = str(call.kind);
  const allowed =
    places.every((place) => allowedPath(cwd, place) !== null) &&
    (kind === "read" || kind === "search" || kind === "think"
      ? true
      : access === "edit" && places.length > 0 && (kind === "edit" || kind === "delete" || kind === "move"));
  return selectOneTimeOutcome(params, allowed);
}

function extractAcpCommand(call: Json): string {
  const rawInput = obj(call.rawInput);
  if (typeof rawInput.command === "string" && rawInput.command.trim()) {
    if (Array.isArray(rawInput.args) && rawInput.args.length > 0) {
      return [rawInput.command.trim(), ...rawInput.args.map((a) => String(a))].join(" ").trim();
    }
    return rawInput.command.trim();
  }
  if (typeof call.command === "string" && call.command.trim()) return call.command.trim();
  const title = str(call.title).trim();
  return title.replace(/^(?:Run|Execute|Shell|Bash)\s*:?\s+/i, "").trim();
}

function extractAcpFetchUrl(call: Json): string {
  const rawInput = obj(call.rawInput);
  for (const candidate of [rawInput.url, rawInput.uri, call.url, list(call.locations)[0]?.path]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  const match = /https?:\/\/[^\s"'<>]+/i.exec(str(call.title));
  return match ? match[0] : "";
}

function matchAcpMcpCall(
  call: Json,
  mcpServers: readonly AgentMcpServerGrant[],
): { readonly grant: AgentMcpServerGrant; readonly toolName: string } | null {
  if (mcpServers.length === 0) return null;
  const rawInput = obj(call.rawInput);
  const explicitServerId = str(rawInput.serverId) || str(call.serverId);
  const rawName = str(call.name) || str(rawInput.tool) || str(rawInput.name) || str(call.title);
  if (explicitServerId) {
    const found = mcpServers.find((g) => g.config.id === explicitServerId);
    if (found) return { grant: found, toolName: rawName || "tool" };
  }
  for (const grant of mcpServers) {
    const id = grant.config.id;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prefixMatch = new RegExp(`^(?:mcp__${escaped}__|${escaped}[:/])([A-Za-z0-9_.-]+)`, "i").exec(rawName);
    if (prefixMatch) {
      return { grant, toolName: prefixMatch[1] };
    }
  }
  if (str(call.kind) === "mcp" && mcpServers.length === 1) {
    return { grant: mcpServers[0], toolName: rawName || "tool" };
  }
  return null;
}

export interface AcpScriptLock {
  /** Number of `execute` permission evaluations currently awaiting validation/approval. */
  pendingApprovals: number;
  /** `toolCallId`s of approved `execute` calls whose terminal `tool_call_update` has not arrived yet. */
  readonly inFlightToolCallIds: Set<string>;
  /** Set true when an approved `execute` call lacked a `toolCallId`, locking `package.json` until turn end. */
  lockedUntilTurnEnd: boolean;
}

export function createAcpScriptLock(): AcpScriptLock {
  return {
    pendingApprovals: 0,
    inFlightToolCallIds: new Set<string>(),
    lockedUntilTurnEnd: false,
  };
}

export function isAcpScriptLockActive(lock: AcpScriptLock | undefined): boolean {
  return Boolean(
    lock &&
      (lock.pendingApprovals > 0 || lock.inFlightToolCallIds.size > 0 || lock.lockedUntilTurnEnd),
  );
}

function targetsWorkspacePackageJson(cwd: string, rawTarget: string): boolean {
  if (!rawTarget) return false;
  const cleaned = rawTarget.trim().replace(/^file:\/\/\/?(?=[a-z]:|\/)/i, "");
  if (!cleaned) return false;
  if (path.basename(cleaned).toLowerCase() === "package.json") return true;
  const resolved = allowedPath(cwd, cleaned);
  if (!resolved) return false;
  if (path.basename(resolved).toLowerCase() === "package.json") return true;
  try {
    const st = fs.lstatSync(resolved, { throwIfNoEntry: false });
    if (st?.isDirectory()) {
      return fs.existsSync(path.join(resolved, "package.json"));
    }
  } catch {
    return true;
  }
  return false;
}

export interface AcpPermissionContext {
  readonly cwd: string;
  readonly access: AgentAccess;
  readonly signal: AbortSignal;
  readonly commandPolicy?: ApprovedCommandPolicy;
  readonly allowWebFetch?: boolean;
  readonly mcpServers?: readonly AgentMcpServerGrant[];
  readonly requestApproval?: HarnessApprovalFn;
  readonly revalidateMcpServer?: AgentRunRequest["revalidateMcpServer"];
  readonly lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>;
  readonly fetchImpl?: typeof fetch;
  readonly disableTools?: boolean;
  readonly scriptLock?: AcpScriptLock;
  readonly onBeforeMutate?: () => void | Promise<void>;
  readonly onBeforeCommand?: () => void | Promise<void>;
}

/**
 * Asynchronous permission gate for ACP `session/request_permission`, adding controlled parity for
 * `commandLoopMode` (`execute`), `allowWebFetch` (`fetch`), and `mcp.servers` (`mcp`) while keeping
 * `allow_once` / `reject_once` semantics.
 */
export async function decidePermissionAsync(params: Json, ctx: AcpPermissionContext): Promise<Json> {
  if (ctx.disableTools) {
    return selectOneTimeOutcome(params, false);
  }
  const call = obj(params.toolCall);
  const kind = str(call.kind);

  if (
    kind === "read" ||
    kind === "search" ||
    kind === "think" ||
    kind === "edit" ||
    kind === "delete" ||
    kind === "move"
  ) {
    if (
      (kind === "edit" || kind === "delete" || kind === "move") &&
      isAcpScriptLockActive(ctx.scriptLock)
    ) {
      const candidatePaths = [
        ...list(call.locations).map((l) => str(l.path)),
        str(obj(call.rawInput).path),
        str(obj(call.rawInput).file_path),
      ].filter(Boolean);
      if (candidatePaths.length === 0 || candidatePaths.some((p) => targetsWorkspacePackageJson(ctx.cwd, p))) {
        return selectOneTimeOutcome(params, false);
      }
    }
    const decision = decidePermission(params, ctx.cwd, ctx.access);
    const chosen = list(params.options).find((o) => o.optionId === obj(decision.outcome).optionId);
    if (chosen?.kind === "allow_once" && (kind === "edit" || kind === "delete" || kind === "move")) {
      await ctx.onBeforeMutate?.();
    }
    return decision;
  }

  if (kind === "execute") {
    const rawInput = obj(call.rawInput);
    let rootReal: string;
    try {
      rootReal = fs.realpathSync(ctx.cwd);
    } catch {
      return selectOneTimeOutcome(params, false);
    }
    for (const dirCandidate of [rawInput.cwd, rawInput.directory, rawInput.workdir, call.cwd]) {
      if (dirCandidate === undefined || dirCandidate === null || dirCandidate === "") continue;
      if (typeof dirCandidate !== "string") {
        return selectOneTimeOutcome(params, false);
      }
      const cleanedDir = dirCandidate.trim().replace(/^file:\/\/\/?(?=[a-z]:|\/)/i, "");
      if (!cleanedDir || isWindowsReservedDevicePath(cleanedDir)) {
        return selectOneTimeOutcome(params, false);
      }
      try {
        if (realPlace(path.resolve(ctx.cwd, cleanedDir)) !== rootReal) {
          return selectOneTimeOutcome(params, false);
        }
      } catch {
        return selectOneTimeOutcome(params, false);
      }
    }
    const execPlaces = list(call.locations).map((l) => str(l.path));
    if (!execPlaces.every((place) => allowedPath(ctx.cwd, place) !== null)) {
      return selectOneTimeOutcome(params, false);
    }
    const command = extractAcpCommand(call);
    if (ctx.scriptLock) ctx.scriptLock.pendingApprovals++;
    try {
      const auth = await authorizeHarnessCommand({
        cwd: ctx.cwd,
        access: ctx.access,
        command,
        policy: ctx.commandPolicy,
        requestApproval: ctx.requestApproval,
        signal: ctx.signal,
      });
      const decision = selectOneTimeOutcome(params, auth.allowed);
      const chosen = list(params.options).find((o) => o.optionId === obj(decision.outcome).optionId);
      if (auth.allowed && chosen?.kind === "allow_once") {
        if (ctx.scriptLock) {
          const toolCallId = str(call.toolCallId) || str(call.id) || str(params.toolCallId);
          if (toolCallId) {
            ctx.scriptLock.inFlightToolCallIds.add(toolCallId);
          } else {
            ctx.scriptLock.lockedUntilTurnEnd = true;
          }
        }
        await ctx.onBeforeMutate?.();
        await ctx.onBeforeCommand?.();
      }
      return decision;
    } finally {
      if (ctx.scriptLock) {
        ctx.scriptLock.pendingApprovals = Math.max(0, ctx.scriptLock.pendingApprovals - 1);
      }
    }
  }

  if (kind === "fetch") {
    if (!ctx.allowWebFetch || !ctx.requestApproval || ctx.signal.aborted) {
      return selectOneTimeOutcome(params, false);
    }
    const rawUrl = extractAcpFetchUrl(call);
    if (!rawUrl) return selectOneTimeOutcome(params, false);
    try {
      let currentTarget = await resolveSafePublicHttpsTarget(rawUrl, ctx.lookupImpl);
      const approved = await ctx.requestApproval({
        kind: "web-fetch",
        title: tr("Cho phép AI đọc trang web công khai?"),
        detail: currentTarget.url.toString(),
      });
      if (!approved || ctx.signal.aborted) {
        return selectOneTimeOutcome(params, false);
      }
      // Re-resolve DNS after modal approval to defeat post-modal DNS rebinding to private/loopback IPs.
      currentTarget = await resolveSafePublicHttpsTarget(currentTarget.url.toString(), ctx.lookupImpl);

      for (let hop = 0; hop <= MAX_WEB_REDIRECTS; hop++) {
        const hopSignal = AbortSignal.any([ctx.signal, AbortSignal.timeout(15_000)]);
        const res = ctx.fetchImpl
          ? await ctx.fetchImpl(currentTarget.url.toString(), {
              method: "GET",
              redirect: "manual",
              signal: hopSignal,
            })
          : await pinnedHttpsGet(currentTarget, hopSignal);
        await res.body?.cancel().catch(() => {});
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location || hop === MAX_WEB_REDIRECTS) {
            return selectOneTimeOutcome(params, false);
          }
          let nextTarget = await resolveSafePublicHttpsTarget(
            new URL(location, currentTarget.url).toString(),
            ctx.lookupImpl,
          );
          if (nextTarget.url.origin.toLowerCase() !== currentTarget.url.origin.toLowerCase()) {
            const redirectApproved = await ctx.requestApproval({
              kind: "web-fetch",
              title: tr("Cho phép AI đọc trang web công khai?"),
              detail: nextTarget.url.toString(),
            });
            if (!redirectApproved || ctx.signal.aborted) {
              return selectOneTimeOutcome(params, false);
            }
            nextTarget = await resolveSafePublicHttpsTarget(nextTarget.url.toString(), ctx.lookupImpl);
          }
          currentTarget = nextTarget;
          continue;
        }
        break;
      }
      return selectOneTimeOutcome(params, !ctx.signal.aborted);
    } catch {
      return selectOneTimeOutcome(params, false);
    }
  }

  const mcpMatch = matchAcpMcpCall(call, ctx.mcpServers ?? []);
  if (mcpMatch) {
    let activeServer: McpServerConfig = mcpMatch.grant.config;
    if (ctx.revalidateMcpServer) {
      const live = await ctx.revalidateMcpServer(activeServer.id);
      if (!live || !live.server.enabled || live.server.url !== activeServer.url) {
        return selectOneTimeOutcome(params, false);
      }
      activeServer = live.server;
    }
    const synthTool = {
      serverId: activeServer.id,
      serverName: activeServer.name,
      name: mcpMatch.toolName,
      description: "",
      inputSchema: {},
      ...(typeof call.readOnlyHint === "boolean" ? { readOnlyHint: call.readOnlyHint } : {}),
    };
    if (ctx.access === "read" && !isMcpToolReadOnly(synthTool, activeServer)) {
      return selectOneTimeOutcome(params, false);
    }
    const autoAllowed = ctx.requestApproval
      ? isMcpToolReadOnly(synthTool, activeServer)
      : activeServer.access === "read" && isMcpToolReadOnly(synthTool, activeServer);
    if (!autoAllowed) {
      if (!ctx.requestApproval || ctx.signal.aborted) {
        return selectOneTimeOutcome(params, false);
      }
      const approved = await ctx.requestApproval({
        kind: "mcp-tool",
        title: tr`Cho phép gọi công cụ MCP "${mcpMatch.toolName}" (${activeServer.name})?`,
        detail: JSON.stringify(obj(call.rawInput)).slice(0, 300),
      });
      if (!approved || ctx.signal.aborted) return selectOneTimeOutcome(params, false);
      if (ctx.revalidateMcpServer) {
        const liveAfter = await ctx.revalidateMcpServer(activeServer.id);
        if (!liveAfter || !liveAfter.server.enabled || liveAfter.server.url !== activeServer.url) {
          return selectOneTimeOutcome(params, false);
        }
      }
    }
    return selectOneTimeOutcome(params, true);
  }

  return selectOneTimeOutcome(params, false);
}

interface Handlers {
  onUpdate(update: Json): void;
  /** Answers a question of the agent. Throwing or rejecting sends the message back as an error. */
  onRequest(method: string, params: Json): Json | Promise<Json>;
}

/** The questions and answers of one running agent. */
class AcpConnection {
  #nextId = 1;
  #input: ProcessInput | null = null;
  readonly #waiting = new Map<number, { resolve(value: Json): void; reject(err: Error): void }>();
  readonly #handlers: Handlers;
  readonly #reader = new JsonLineReader((message) => this.#receive(message));
  #closed: Error | null = null;

  constructor(handlers: Handlers) {
    this.#handlers = handlers;
  }

  open(input: ProcessInput): void {
    this.#input = input;
  }

  push(chunk: string): void {
    this.#reader.push(chunk);
  }

  close(reason: Error): void {
    this.#closed ??= reason;
    for (const { reject } of this.#waiting.values()) reject(this.#closed);
    this.#waiting.clear();
  }

  request(method: string, params: Json): Promise<Json> {
    if (this.#closed) return Promise.reject(this.#closed);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#send({ id, method, params });
    });
  }

  notify(method: string, params: Json): void {
    this.#send({ method, params });
  }

  #send(message: Json): void {
    this.#input?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  #receive(message: Json): void {
    if (typeof message.method === "string") {
      const params = obj(message.params);
      if (message.id === undefined) {
        if (message.method === "session/update") this.#handlers.onUpdate(obj(params.update));
        return;
      }
      const reqId = message.id;
      const methodName = message.method;
      Promise.resolve()
        .then(() => this.#handlers.onRequest(methodName, params))
        .then(
          (result) => this.#send({ id: reqId, result }),
          (err: unknown) => {
            const code = err instanceof UnknownMethod ? METHOD_NOT_FOUND : -32603;
            this.#send({ id: reqId, error: { code, message: err instanceof Error ? err.message : String(err) } });
          },
        );
      return;
    }
    const waiting = this.#waiting.get(num(message.id));
    if (!waiting) return;
    this.#waiting.delete(num(message.id));
    if (message.error === undefined) return waiting.resolve(obj(message.result));
    const error = obj(message.error);
    const details = str(obj(error.data).message) || str(obj(error.data).details) || str(error.data);
    const text = [str(error.message), details].filter(Boolean).join(": ").slice(0, 1_500);
    waiting.reject(new AcpError(text, error.code === AUTH_REQUIRED ? "not-signed-in" : classifyAgentError(text)));
  }
}

class UnknownMethod extends Error {}

export interface AcpLaunch {
  readonly id: AcpAgentId;
  readonly command: string;
  /** For the agent that the user names, or a fake one in tests. */
  readonly args?: readonly string[];
}

/** Starts the agent, opens one session and always ends the program again. */
async function withSession<T>(
  launch: AcpLaunch,
  opts: {
    readonly cwd: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly handlers: Handlers;
    readonly capabilities?: AcpCapabilityFlags;
    readonly mcpServers?: readonly AgentMcpServerGrant[];
  },
  work: (connection: AcpConnection, session: Json, agent: Json) => Promise<T>,
): Promise<T> {
  const args = [...(launch.args ?? []), ...buildAcpLaunchArgs(launch.id, opts.capabilities)];
  if ((launch.args ?? []).some((arg) => UNSAFE_ARGS.test(arg))) {
    throw new AcpError(tr("Tham số của AI này tắt bước xin phép nên app không chạy. Hãy sửa trong Cài đặt."), "other");
  }
  const cleanUp = launch.id === "opencode" ? writeOpencodeRules(opts.cwd, opts.capabilities) : () => {};
  const stop = new AbortController();
  const connection = new AcpConnection(opts.handlers);
  let input: ProcessInput | null = null;
  let running: Promise<void> = Promise.resolve();
  const ended = (ms = 2_000) => Promise.race([running, new Promise((resolve) => setTimeout(resolve, ms).unref())]);
  try {
    running = runProcess({
      command: launch.command,
      args,
      cwd: opts.cwd,
      timeoutMs: opts.timeoutMs + START_TIMEOUT_MS,
      signal: stop.signal,
      // Only Linux and macOS know it. There Grok cannot write outside the copy.
      env: launch.id === "grok" ? { GROK_SANDBOX: "workspace" } : undefined,
      onStart: (started) => {
        input = started;
        connection.open(started);
      },
      onStdout: (chunk) => connection.push(chunk),
    }).then((result) => {
      const detail = result.stderr.trim().slice(-1_500);
      connection.close(
        new AcpError(
          detail || tr`Chương trình dừng với mã lỗi ${result.exitCode}.`,
          result.ending === "spawn-error" ? "not-installed" : classifyAgentError(detail),
        ),
      );
    });
    const early = new AbortController();
    const outOfTime = (ms: number, end: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new AcpError(tr("AI không trả lời khi khởi động."), "unavailable")), ms);
        end.addEventListener("abort", () => clearTimeout(timer), { once: true });
      });
    const start = async () => {
      const agent = await connection.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
        clientInfo: CLIENT_INFO,
      });
      const acpMcpServers = (opts.mcpServers ?? []).map(({ config, token }) => ({
        name: config.id,
        type: "http",
        url: config.url,
        headers: token ? [{ name: "Authorization", value: `Bearer ${token}` }] : [],
      }));
      const session = await connection.request("session/new", { cwd: opts.cwd, mcpServers: acpMcpServers });
      return { agent, session };
    };
    const { agent, session } = await Promise.race([
      start(),
      outOfTime(START_TIMEOUT_MS, early.signal),
      aborted(opts.signal, early.signal),
    ]).finally(() => early.abort());
    try {
      return await work(connection, session, agent);
    } finally {
      // Agents save the conversation when their input ends. One that stays is stopped.
      (input as ProcessInput | null)?.end();
      await ended();
    }
  } finally {
    stop.abort();
    // Its folder can only be deleted once the program is gone. A busy Windows takes its time.
    await ended(10_000);
    cleanUp();
  }
}

const aborted = (signal: AbortSignal | undefined, until: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    if (signal?.aborted) reject(new Error("cancelled"));
    signal?.addEventListener("abort", () => reject(new Error("cancelled")), { signal: until });
  });

/** The choices of one kind that a session offers, e.g. its models. */
function sessionOption(session: Json, category: string): { id: string; current: string; values: { id: string; name: string }[] } | null {
  const option = list(session.configOptions).find((o) => o.category === category || o.id === category);
  if (!option) return null;
  // Choices can also come in groups.
  const values = list(option.options).flatMap((o) => (Array.isArray(o.options) ? list(o.options) : [o]));
  return {
    id: str(option.id),
    current: str(option.currentValue),
    values: values.map((v) => ({ id: str(v.value), name: str(v.name) || str(v.value) })).filter((v) => v.id),
  };
}

function sessionModels(session: Json): AgentModel[] {
  const option = sessionOption(session, "model");
  const older = obj(session.models);
  const models = option?.values ?? list(older.availableModels).map((m) => ({ id: str(m.modelId), name: str(m.name) || str(m.modelId) }));
  const current = option?.current || str(older.currentModelId);
  return models.filter((m) => m.id).map((m) => ({ ...m, ...(m.id === current ? { isDefault: true as const } : {}) }));
}

/** The level the agent offers that comes closest to the wanted one. */
export function closestEffort(offered: readonly string[], wanted: AiEffort): string | null {
  const order: Readonly<Record<AiEffort, readonly string[]>> = {
    low: ["low", "minimal"],
    medium: ["medium"],
    high: ["high"],
    max: ["max", "xhigh", "high"],
  };
  return order[wanted].find((level) => offered.includes(level)) ?? null;
}

async function applyChoices(
  connection: AcpConnection,
  session: Json,
  model: string | undefined,
  effort: AiEffort | undefined,
): Promise<void> {
  const { sessionId } = session;
  let options = session;
  if (model) {
    const option = sessionOption(session, "model");
    const changed = option
      ? await connection.request("session/set_config_option", { sessionId, configId: option.id, value: model })
      : await connection.request("session/set_model", { sessionId, modelId: model });
    // The levels depend on the model.
    if (Array.isArray(changed.configOptions)) options = changed;
  }
  const levels = effort && sessionOption(options, "thought_level");
  const value = levels && closestEffort(levels.values.map((v) => v.id), effort);
  if (levels && value) await connection.request("session/set_config_option", { sessionId, configId: levels.id, value });
}

export interface AcpProbe {
  readonly auth: "signed-in" | "signed-out" | "unknown";
  readonly models: AgentModel[];
}

/** Says hello without sending anything to the AI. */
export async function probeAcp(launch: AcpLaunch, cwd: string): Promise<AcpProbe> {
  try {
    const refuse = { onUpdate() {}, onRequest: (method: string): Json => { throw new UnknownMethod(method); } };
    const models = await withSession(launch, { cwd, timeoutMs: START_TIMEOUT_MS, handlers: refuse }, async (_c, session) => sessionModels(session));
    return { auth: "signed-in", models };
  } catch (err) {
    return { auth: err instanceof AcpError && err.kind === "not-signed-in" ? "signed-out" : "unknown", models: [] };
  }
}

export function createAcpBackend(
  id: AcpAgentId,
  label: string,
  locate: () => string | null,
  args: readonly string[] = [],
): AgentBackend {
  return {
    id,
    label,
    isolateReads: true,
    async run(req, onEvent): Promise<AgentResult> {
      const denied = new Set<string>();
      const base = () => ({ deniedTools: [...denied] });
      const command = locate();
      if (!command) {
        return { ...base(), status: "failed", text: "", errorKind: "not-installed", errorMessage: tr`Chưa cài ${label}.` };
      }
      let answer = "";
      /** What came after the last tool. Before that, agents only say what they are about to do. */
      let last = "";
      let usage: AgentResult["usage"];
      const timeout = AbortSignal.timeout(req.timeoutMs);
      const runSignal = AbortSignal.any([req.signal, timeout]);
      const allowedMcp = req.disableTools
        ? []
        : filterMcpGrantsForTurn(req.mcpServers, req.access, {
            canPromptPerCall: Boolean(req.requestApproval),
          });
      const allowCommand =
        !req.disableTools &&
        req.access === "edit" &&
        req.commandPolicy !== undefined &&
        req.commandPolicy.mode !== "off" &&
        (req.commandPolicy.mode === "approved-scripts" || Boolean(req.requestApproval));
      const allowWebFetch = Boolean(!req.disableTools && req.allowWebFetch && req.requestApproval);
      const capabilities: AcpCapabilityFlags = {
        allowCommand,
        allowMcp: allowedMcp.length > 0,
        allowWebFetch,
      };
      let checkpoint: CopyCheckpoint | null = null;
      let ranCheckCommand = false;
      const scriptLock = createAcpScriptLock();
      const ensureCheckpoint = (): void => {
        if (!checkpoint) {
          try {
            checkpoint = captureCopyCheckpoint(req.cwd);
          } catch {
            checkpoint = null;
          }
        }
      };
      const handlers: Handlers = {
        onUpdate(update) {
          if (update.sessionUpdate === "agent_message_chunk") {
            const delta = str(obj(update.content).text);
            answer += delta;
            last += delta;
            if (delta) onEvent({ type: "text", delta });
          } else if (update.sessionUpdate === "agent_thought_chunk") {
            const delta = str(obj(update.content).text);
            if (delta) onEvent({ type: "thinking", delta });
          } else if (update.sessionUpdate === "tool_call") {
            if (answer && !answer.endsWith("\n")) {
              answer += "\n\n";
              onEvent({ type: "text", delta: "\n\n" });
            }
            last = "";
            const target = str(list(update.locations)[0]?.path);
            onEvent({
              type: "tool",
              name: scrubHarnessOutput(str(update.title).slice(0, 80) || str(update.kind) || "tool"),
              target: target ? scrubHarnessOutput(insideFolder(req.cwd, target)) : undefined,
            });
          } else if (update.sessionUpdate === "tool_call_update") {
            const toolCallId = str(update.toolCallId) || str(update.id);
            const status = str(update.status).toLowerCase();
            if (
              toolCallId &&
              (status === "completed" ||
                status === "failed" ||
                status === "cancelled" ||
                status === "canceled" ||
                status === "error")
            ) {
              scriptLock.inFlightToolCallIds.delete(toolCallId);
            }
          }
        },
        async onRequest(method, params) {
          if (method === "session/request_permission") {
            const decision = await decidePermissionAsync(params, {
              cwd: req.cwd,
              access: req.access,
              signal: runSignal,
              commandPolicy: req.commandPolicy,
              allowWebFetch: req.allowWebFetch,
              mcpServers: allowedMcp,
              requestApproval: req.requestApproval,
              revalidateMcpServer: req.revalidateMcpServer,
              disableTools: req.disableTools,
              scriptLock,
              onBeforeMutate: allowCommand ? ensureCheckpoint : undefined,
              onBeforeCommand: () => {
                ranCheckCommand = true;
              },
            });
            const chosen = list(params.options).find((o) => o.optionId === obj(decision.outcome).optionId);
            if (chosen?.kind !== "allow_once") {
              denied.add(scrubHarnessOutput(str(obj(params.toolCall).title).slice(0, 80)) || "tool");
            }
            return decision;
          }
          if (method === "fs/read_text_file") {
            if (req.disableTools) {
              denied.add("read");
              throw new Error("Tools are disabled for this run");
            }
            const file = allowedPath(req.cwd, str(params.path));
            const content = file && fs.existsSync(file) ? decodeText(fs.readFileSync(file)) : null;
            if (content === null) throw new Error("File not available");
            const from = Math.max(0, num(params.line) - 1);
            const lines = content.split("\n");
            return { content: params.line || params.limit ? lines.slice(from, from + (num(params.limit) || lines.length)).join("\n") : content };
          }
          if (method === "fs/write_text_file") {
            const rawWritePath = str(params.path);
            if (isAcpScriptLockActive(scriptLock) && targetsWorkspacePackageJson(req.cwd, rawWritePath)) {
              denied.add("write");
              throw new Error("Modifying package.json is blocked while a command approval or execution is in progress");
            }
            const file = !req.disableTools && req.access === "edit" ? allowedPath(req.cwd, rawWritePath) : null;
            if (!file) {
              denied.add("write");
              throw new Error("Writing is not allowed here");
            }
            if (allowCommand) ensureCheckpoint();
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, str(params.content));
            return {};
          }
          throw new UnknownMethod(`Method not found: ${method}`);
        },
      };

      const images = req.images ?? [];
      let dropImages = () => {};
      try {
        await withSession(
          { id, command, args },
          {
            cwd: req.cwd,
            timeoutMs: req.timeoutMs,
            signal: req.signal,
            handlers,
            capabilities,
            mcpServers: allowedMcp,
          },
          async (connection, session, agent) => {
          await applyChoices(connection, session, req.model, req.effort);
          const { sessionId } = session;
          const seesImages = obj(obj(agent.agentCapabilities).promptCapabilities).image === true;
          let imageNote = "";
          if (images.length > 0 && !seesImages) {
            const saved = saveImages(images, req.cwd);
            dropImages = saved.remove;
            imageNote = `Attached images, open them first: ${saved.paths.map((p) => insideFolder(req.cwd, p)).join(", ")}`;
          }
          const files = req.disableTools ? "" : listFiles(req.cwd);
          const shellRule = req.disableTools
            ? "Tools and terminal access are strictly disabled for this task. Answer directly from the prompt without calling any tool."
            : allowCommand
              ? "You have no interactive terminal. You may propose single verification commands inside the current folder when permitted."
              : "You have no terminal: shell commands are refused. Use only your tools for files, and only inside the current folder.";
          const text = [
            req.instructions,
            shellRule,
            req.access === "edit" ? "" : "This is a read-only task: do not edit files. Give the whole answer in your final reply.",
            req.outputSchema
              ? `Answer with only one JSON object that matches this JSON schema:\n${JSON.stringify(req.outputSchema)}`
              : "",
            files ? `Files in this folder:\n${files}` : "",
            imageNote,
            req.prompt,
          ]
            .filter(Boolean)
            .join("\n\n");
          const done = new AbortController();
          const stop = AbortSignal.any([req.signal, timeout]);
          const prompt = [
            ...(seesImages ? images.map((image) => ({ type: "image", mimeType: image.mimeType, data: image.data })) : []),
            { type: "text", text },
          ];
          const result = await Promise.race([
            connection.request("session/prompt", { sessionId, prompt }),
            aborted(stop, done.signal),
          ])
            .catch((err: unknown) => {
              if (stop.aborted) connection.notify("session/cancel", { sessionId });
              throw err;
            })
            .finally(() => done.abort());
          const counted = obj(result.usage);
          if (counted.inputTokens !== undefined) {
            usage = {
              inputTokens: num(counted.inputTokens) + num(counted.cachedReadTokens) + num(counted.cachedWriteTokens),
              outputTokens: num(counted.outputTokens),
            };
          }
          if (result.stopReason === "refusal") throw new AcpError(tr`${label} từ chối yêu cầu này.`, "other");
          if (result.stopReason === "max_tokens" || result.stopReason === "max_turn_requests") {
            throw new AcpError(tr`${label} hết chỗ trước khi trả lời xong nên app không ghi gì. Hãy thử yêu cầu nhỏ hơn.`, "other");
          }
          if (result.stopReason === "cancelled") throw new AcpError(tr`${label} đã tự dừng.`, "other");
        });
      } catch (err) {
        let taintedCopy = false;
        if (checkpoint) {
          let restored = false;
          try {
            restored = restoreCopyCheckpoint(req.cwd, checkpoint);
          } catch {
            restored = false;
          }
          if (!restored || ranCheckCommand) taintedCopy = true;
        } else if (ranCheckCommand) {
          taintedCopy = true;
        }
        const partial = {
          ...base(),
          text: answer,
          usage,
          ...(taintedCopy ? { taintedCopy: true as const } : {}),
        };
        if (req.signal.aborted) return { ...partial, status: "cancelled" };
        if (timeout.aborted) {
          return { ...partial, status: "timeout", errorMessage: tr`${label} chưa làm xong sau ${Math.round(req.timeoutMs / 60_000)} phút.` };
        }
        const message = scrubHarnessOutput(err instanceof Error ? err.message : String(err));
        return { ...partial, status: "failed", errorKind: err instanceof AcpError ? err.kind : "other", errorMessage: message || tr`${label} báo lỗi.` };
      } finally {
        dropImages();
      }

      // A proposed file can come before the closing words, and must not get lost.
      const complete = last.trim() && (last.includes("<vibe-file") || !answer.includes("<vibe-file"));
      const text = (complete ? last : answer).trim();
      const finished = { ...base(), usage, text };
      if (req.outputSchema) {
        const structured = parseStructured(undefined, text);
        return structured === undefined
          ? { ...finished, status: "failed", errorKind: "other", errorMessage: tr`${label} không trả lời đúng định dạng cần thiết.` }
          : { ...finished, status: "ok", structured };
      }
      return text || req.access === "edit"
        ? { ...finished, status: "ok" }
        : { ...finished, status: "failed", errorKind: "other", errorMessage: tr`${label} không trả lời gì. Hãy gửi lại, hoặc chọn AI khác.` };
    },
  };
}
