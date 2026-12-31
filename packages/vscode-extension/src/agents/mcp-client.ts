import { hideSecrets, tr } from "@vibecode/deployers";

export interface McpServerConfig {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly enabled: boolean;
  /** "read" auto-runs safe read tools; "ask" prompts on every tool call. */
  readonly access: "read" | "ask";
  /** When true, only loaded on turns where an active Vibecode Power explicitly requests this serverId. */
  readonly onDemandOnly?: boolean;
}

export interface McpToolInfo {
  readonly serverId: string;
  readonly serverName: string;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly readOnlyHint?: boolean;
}

export interface McpSecretStore {
  get(key: string): Thenable<string | undefined>;
  store(key: string, value: string): Thenable<void>;
  delete(key: string): Thenable<void>;
}

export interface McpRequestOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

const MAX_MCP_OUTPUT_BYTES = 16 * 1024;
const RPC_TIMEOUT_MS = 15_000;
/** A tool can run a whole workflow. Shorter than the 5 minutes after which Node.js itself gives up. */
export const MCP_TOOL_TIMEOUT_MS = 4 * 60_000;
const MCP_TOKEN_PREFIX = "vibecode.mcp.token.";

const READ_PREFIX_RE = /^(get|list|read|search|find|describe|inspect|query|status|health|schema|view|fetch|check)[_-]?/i;
const MUTATING_VERB_RE = /create|update|put|post|patch|delete|remove|drop|exec|run|trigger|activate|deactivate|write|set|send|publish|deploy/i;

export const mcpTokenKey = (serverId: string): string => `${MCP_TOKEN_PREFIX}${serverId}`;

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/**
 * Allows https:// for any host, or http:// strictly for loopback (localhost / 127.0.0.1 / [::1]).
 * Rejects embedded credentials in the URL.
 */
export function parseMcpServerUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(tr`Địa chỉ MCP không hợp lệ: ${raw}`);
  }
  if (url.username || url.password) {
    throw new Error(tr("Không đặt mật khẩu hay token trực tiếp trong URL MCP."));
  }
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && isLoopbackHostname(url.hostname)) return url;
  throw new Error(tr("MCP chỉ cho phép HTTPS, hoặc HTTP trên máy cục bộ (localhost / 127.0.0.1)."));
}

export async function saveMcpToken(
  secrets: McpSecretStore,
  serverId: string,
  serverUrl: string,
  token: string,
): Promise<void> {
  const parsedUrl = parseMcpServerUrl(serverUrl);
  const trimmed = token.trim();
  if (!trimmed) {
    await secrets.delete(mcpTokenKey(serverId));
    return;
  }
  await secrets.store(
    mcpTokenKey(serverId),
    JSON.stringify({ origin: parsedUrl.origin, url: parsedUrl.toString(), token: trimmed }),
  );
}

export async function deleteMcpToken(
  secrets: McpSecretStore,
  serverId: string,
): Promise<void> {
  if (!serverId.trim()) return;
  await secrets.delete(mcpTokenKey(serverId.trim()));
}

export function sanitizeMcpServers(raw: unknown): McpServerConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: McpServerConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const rawUrl = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!id || !name || !rawUrl || seen.has(id)) continue;
    let parsedUrl: URL;
    try {
      parsedUrl = parseMcpServerUrl(rawUrl);
    } catch {
      continue;
    }
    seen.add(id);
    valid.push({
      id,
      name,
      url: parsedUrl.toString(),
      enabled: Boolean(rec.enabled),
      access: rec.access === "read" ? "read" : "ask",
      ...(rec.onDemandOnly === true ? { onDemandOnly: true } : {}),
    });
  }
  return valid;
}

/**
 * Filters MCP server grants for a turn based on role access ("read" vs "edit") and whether the
 * caller can interactively approve "ask" tools (false for unattended runs and non-ACP CLI adapters).
 */
export function filterMcpGrantsForTurn<T extends { readonly config: McpServerConfig }>(
  grants: readonly T[] | undefined,
  access: "read" | "edit",
  opts: { readonly canPromptPerCall: boolean },
): T[] {
  if (!grants?.length) return [];
  return grants.filter(({ config }) => {
    if (!config.enabled) return false;
    try {
      parseMcpServerUrl(config.url);
    } catch {
      return false;
    }
    if (access === "read") return config.access === "read";
    if (!opts.canPromptPerCall) return config.access === "read";
    return true;
  });
}

/** Endpoint-bound token lookup: returns undefined if the server origin or canonical endpoint URL changed. */
export async function readMcpToken(
  secrets: McpSecretStore,
  serverId: string,
  serverUrl: string,
): Promise<string | undefined> {
  const raw = await secrets.get(mcpTokenKey(serverId));
  if (!raw) return undefined;
  let expectedUrl: URL;
  try {
    expectedUrl = parseMcpServerUrl(serverUrl);
  } catch {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as { origin?: unknown; url?: unknown; token?: unknown };
    if (
      parsed.origin !== expectedUrl.origin ||
      parsed.url !== expectedUrl.toString() ||
      typeof parsed.token !== "string" ||
      !parsed.token
    ) {
      return undefined;
    }
    return parsed.token;
  } catch {
    return undefined;
  }
}

/** Preserves safety: only returns true when server.access === "read" and the tool is unambiguously read-only. */
export function isMcpToolReadOnly(tool: McpToolInfo, server: McpServerConfig): boolean {
  if (server.access !== "read") return false;
  if (tool.readOnlyHint === false) return false;
  if (MUTATING_VERB_RE.test(tool.name)) return false;
  if (tool.readOnlyHint === true) return true;
  return READ_PREFIX_RE.test(tool.name);
}

/** Built-in preset for n8n Instance-level MCP. Defaults to "ask" so mutating calls require confirmation. */
export function createN8nLocalMcpPreset(n8nUrl = "http://127.0.0.1:5678"): McpServerConfig {
  const origin = parseMcpServerUrl(n8nUrl).origin;
  return {
    id: "n8n-local",
    name: "n8n MCP",
    url: `${origin}/mcp-server/http`,
    enabled: false,
    access: "ask",
  };
}

function scrubMcpOutput(text: string): string {
  const wasPreTruncated = text.length > MAX_MCP_OUTPUT_BYTES * 2;
  const bounded = wasPreTruncated ? text.slice(0, MAX_MCP_OUTPUT_BYTES * 2) : text;
  const masked = hideSecrets(bounded)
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
  if (!wasPreTruncated && Buffer.byteLength(masked, "utf8") <= MAX_MCP_OUTPUT_BYTES) return masked;
  return `${masked.slice(0, 12_000)}\n...(truncated)`;
}

async function fetchWithNoCrossOriginRedirect(
  url: URL,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const res = await fetchImpl(url.toString(), { ...init, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => {});
    throw new Error(tr("MCP server chuyển hướng không hợp lệ."));
  }
  return res;
}

async function parseJsonRpcPayload(res: Response): Promise<Record<string, unknown>> {
  const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(tr`MCP server báo lỗi (${res.status}).`);
  }
  if (contentType.includes("text/event-stream")) {
    const lines = raw.split(/\r?\n/);
    let lastData: Record<string, unknown> | null = null;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") lastData = parsed;
      } catch {
        // Ignore malformed SSE frames.
      }
    }
    if (!lastData) throw new Error(tr("Không đọc được phản hồi JSON-RPC từ MCP server."));
    return lastData;
  }
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error(tr("Phản hồi MCP không phải JSON hợp lệ."));
  }
}

async function rpcCall(
  url: URL,
  token: string | undefined,
  method: string,
  params: Record<string, unknown>,
  sessionId: string | undefined,
  opts: McpRequestOptions,
): Promise<{ result: Record<string, unknown>; sessionId?: string }> {
  const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? RPC_TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  const res = await fetchWithNoCrossOriginRedirect(
    url,
    {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    },
    fetchImpl,
  );
  const nextSession = res.headers.get("mcp-session-id") ?? sessionId;
  const payload = await parseJsonRpcPayload(res);
  if (payload.error && typeof payload.error === "object") {
    const msg = (payload.error as { message?: unknown }).message;
    throw new Error(typeof msg === "string" ? msg : tr("MCP trả về lỗi."));
  }
  const result = (payload.result ?? {}) as Record<string, unknown>;
  return { result, sessionId: nextSession };
}

async function initializeMcp(
  url: URL,
  token: string | undefined,
  opts: McpRequestOptions,
): Promise<string | undefined> {
  const { sessionId } = await rpcCall(
    url,
    token,
    "initialize",
    {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "vibecode-studio", version: "1.5.0" },
    },
    undefined,
    opts,
  );

  const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? RPC_TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  const notifyRes = await fetchWithNoCrossOriginRedirect(
    url,
    {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    },
    fetchImpl,
  );
  const finalSession = notifyRes.headers.get("mcp-session-id") ?? sessionId;
  await notifyRes.body?.cancel().catch(() => {});
  if (!notifyRes.ok) {
    throw new Error(tr`MCP server báo lỗi (${notifyRes.status}).`);
  }
  return finalSession;
}

export async function listMcpTools(
  server: McpServerConfig,
  token: string | undefined,
  opts: McpRequestOptions = {},
): Promise<McpToolInfo[]> {
  const url = parseMcpServerUrl(server.url);
  const sessionId = await initializeMcp(url, token, opts);
  const { result } = await rpcCall(url, token, "tools/list", {}, sessionId, opts);
  const rawTools = Array.isArray(result.tools) ? result.tools : [];
  const tools: McpToolInfo[] = [];
  for (const item of rawTools) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    const annotations = rec.annotations as { readOnlyHint?: unknown } | undefined;
    tools.push({
      serverId: server.id,
      serverName: server.name,
      name: rec.name.trim(),
      description: typeof rec.description === "string" ? rec.description : "",
      inputSchema:
        rec.inputSchema && typeof rec.inputSchema === "object"
          ? (rec.inputSchema as Record<string, unknown>)
          : { type: "object", properties: {} },
      ...(typeof annotations?.readOnlyHint === "boolean" ? { readOnlyHint: annotations.readOnlyHint } : {}),
    });
  }
  return tools;
}

/** `timeoutMs` is for the tool itself. Connecting always has the short limit. */
export async function callMcpTool(
  server: McpServerConfig,
  token: string | undefined,
  toolName: string,
  args: Record<string, unknown>,
  opts: McpRequestOptions = {},
): Promise<{ output: string; isError: boolean }> {
  const url = parseMcpServerUrl(server.url);
  const sessionId = await initializeMcp(url, token, { ...opts, timeoutMs: RPC_TIMEOUT_MS });
  const timeoutMs = opts.timeoutMs ?? MCP_TOOL_TIMEOUT_MS;
  const { result } = await rpcCall(
    url,
    token,
    "tools/call",
    { name: toolName, arguments: args },
    sessionId,
    { ...opts, timeoutMs },
  ).catch((err: unknown) => {
    if (opts.signal?.aborted || (err as Error | null)?.name !== "TimeoutError") throw err;
    // For the AI: calling again could do the same thing twice.
    throw new Error(
      `The MCP tool did not answer within ${Math.round(timeoutMs / 1_000)} seconds. It may still be running or already be done. Do not call it again before checking its result.`,
    );
  });
  const isError = Boolean(result.isError);
  const content = Array.isArray(result.content) ? result.content : [];
  const parts = content
    .map((c) => {
      if (typeof c === "string") return c;
      if (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string") {
        return (c as { text: string }).text;
      }
      return JSON.stringify(c);
    })
    .filter(Boolean);
  const text = parts.length > 0 ? parts.join("\n") : JSON.stringify(result);
  return { output: scrubMcpOutput(text), isError };
}
