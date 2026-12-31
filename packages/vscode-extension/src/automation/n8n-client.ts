import { createHash, randomUUID } from "node:crypto";
import { tr } from "@vibecode/studio-ui";
import { hideSecrets, scanFilesForLeakedSecrets, toSlug } from "@vibecode/deployers";

export interface N8nNodeCredentialRef {
  readonly credType: string;
  readonly credId?: string;
  readonly credName?: string;
}

export interface N8nRemoteCredentialMeta {
  readonly id: string;
  readonly name: string;
  readonly type: string;
}

export interface N8nCredentialListOutcome {
  /** False when the n8n server (certain Community builds or key scopes) returns 403/404/405 on GET /api/v1/credentials. */
  readonly supported: boolean;
  readonly items: readonly N8nRemoteCredentialMeta[];
  /** True when the remote server still returned a `nextCursor` after hitting the safety pagination cap. */
  readonly truncated?: boolean;
}

export interface N8nCredentialAudit {
  readonly checkedRemote: boolean;
  readonly readyTypes: readonly string[];
  readonly missingTypes: readonly string[];
  readonly mismatchedNodes: readonly {
    readonly nodeName: string;
    readonly credType: string;
    readonly expectedName?: string;
  }[];
}

export interface N8nWorkflowLink {
  readonly id: string;
  readonly name: string;
}

export type N8nWorkflowLinkMap = Record<string, N8nWorkflowLink>;

export function n8nLinkKey(baseUrl: string, relPath: string): string {
  const normUrl = baseUrl.trim().replace(/\/+$/, "");
  const normPath = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
  return `${normUrl}::${normPath}`;
}

export class N8nHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface N8nExecutionErrorSummary {
  readonly executionId: string;
  readonly workflowId: string;
  readonly startedAt?: string;
  readonly stoppedAt?: string;
  readonly nodeName?: string;
  readonly message: string;
  readonly description?: string;
  readonly httpCode?: string;
}

const AUTH_HEADER_RE = /\b(Bearer\s+|(?:Authorization|Cookie|Set-Cookie|X-N8N-API-KEY|X-Api-Key)\s*[:=]\s*)([^\r\n;,"']+)/gi;

export function sanitizeExecutionText(raw: string, maxLen = 600): string {
  const stripped = raw.replace(AUTH_HEADER_RE, "$1[hidden]");
  const hidden = hideSecrets(stripped).trim();
  if (hidden.length <= maxLen) return hidden;
  return `${hidden.slice(0, maxLen - 1)}…`;
}

export interface N8nWorkflowSummary {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly updatedAt?: string;
}

/** An API key together with the only address it may be sent to. */
export interface N8nConnection {
  readonly url: string;
  readonly apiKey: string;
}

export const serializeN8nKey = ({ url, apiKey }: N8nConnection): string => JSON.stringify({ url, apiKey });

/** Null when there is no key, or when it belongs to another address. */
export function readN8nKey(stored: string | undefined, url: string): string | null {
  try {
    const saved = JSON.parse(stored ?? "null") as Partial<N8nConnection> | null;
    return saved?.url === url && typeof saved.apiKey === "string" && saved.apiKey ? saved.apiKey : null;
  } catch {
    return null; // Saved by an older version, without its address.
  }
}

export interface N8nWorkflowPayload {
  readonly name: string;
  readonly nodes: unknown[];
  readonly connections: Record<string, unknown>;
  readonly settings: Record<string, unknown>;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function validateN8nBaseUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: tr("Hãy nhập địa chỉ n8n.") };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: tr("Địa chỉ n8n không đúng.") };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: tr("Địa chỉ n8n không được có phần sau dấu ? hoặc #.") };
  }
  const protocol = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  if (protocol === "https:") {
    return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
  }
  if (protocol === "http:" && LOOPBACK_HOSTS.has(host)) {
    return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
  }
  if (protocol === "http:") {
    return { ok: false, error: tr("Địa chỉ n8n trên mạng phải bắt đầu bằng https://. Chỉ localhost được dùng http://.") };
  }
  return { ok: false, error: tr("Địa chỉ n8n phải bắt đầu bằng https:// hoặc http://localhost.") };
}

export function validateN8nWorkflowJson(
  rawText: string,
): { ok: true; payload: N8nWorkflowPayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: tr("Tệp quy trình không phải JSON hợp lệ.") };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: tr("Tệp quy trình phải là một đối tượng JSON.") };
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.nodes)) {
    return { ok: false, error: tr("Tệp quy trình thiếu danh sách nodes.") };
  }
  if (typeof rec.connections !== "object" || rec.connections === null || Array.isArray(rec.connections)) {
    return { ok: false, error: tr("Tệp quy trình thiếu phần connections.") };
  }
  const name =
    typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 120) : "Vibecode Workflow";
  const settings =
    typeof rec.settings === "object" && rec.settings !== null && !Array.isArray(rec.settings)
      ? (rec.settings as Record<string, unknown>)
      : {};
  return {
    ok: true,
    payload: {
      name,
      nodes: rec.nodes,
      connections: rec.connections as Record<string, unknown>,
      settings,
    },
  };
}

function toWorkflowSummary(item: unknown): N8nWorkflowSummary | null {
  if (typeof item !== "object" || item === null) return null;
  const rec = item as Record<string, unknown>;
  const id = typeof rec.id === "string" || typeof rec.id === "number" ? String(rec.id) : "";
  if (!id) return null;
  const name = typeof rec.name === "string" && rec.name.trim() ? rec.name : `Workflow ${id}`;
  const active = rec.active === true;
  const updatedAt = typeof rec.updatedAt === "string" ? rec.updatedAt : undefined;
  return { id, name, active, updatedAt };
}

const REQUEST_TIMEOUT_MS = 30_000;

async function n8nFetch(
  url: string,
  apiKey: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  idempotencyKey?: string,
): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(apiKey.trim() ? { "X-N8N-API-KEY": apiKey.trim() } : {}),
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
  };
  let res: Response;
  let text: string;
  try {
    // Followed by itself, a redirect would hand the API key to whatever address it names.
    res = await fetchImpl(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    text = await res.text();
  } catch (err) {
    if ((err as Error | null)?.name !== "TimeoutError") throw err;
    const seconds = REQUEST_TIMEOUT_MS / 1_000;
    throw new Error(
      init.method === "GET"
        ? tr`n8n chưa trả lời sau ${seconds} giây. Hãy kiểm tra n8n rồi thử lại.`
        : tr`n8n chưa trả lời sau ${seconds} giây, nhưng có thể đã nhận thay đổi. Hãy xem lại trên n8n trước khi thử lại.`,
    );
  }
  if (res.status >= 300 && res.status < 400) {
    throw new Error(tr("Địa chỉ n8n chuyển hướng sang nơi khác nên app không gửi API key. Hãy nhập đúng địa chỉ cuối cùng."));
  }
  if (res.status === 401) throw new Error(tr("n8n không nhận API key này. Hãy tạo key mới trong n8n rồi nhập lại."));
  if (!res.ok) {
    const missing = [...text.matchAll(/Node \\"(.+?)\\":(?:\\n)+\s*- Missing required credential/g)].map((m) => m[1]);
    if (missing.length > 0) {
      throw new Error(tr`Chưa bật được: bước ${missing.join(", ")} cần tài khoản đăng nhập. Hãy bấm Mở n8n, chọn tài khoản cho bước đó rồi bật lại.`);
    }
    throw new N8nHttpError(res.status, tr`n8n báo lỗi HTTP ${res.status}: ${text.slice(0, 200) || res.statusText}`);
  }
  return text ? (JSON.parse(text) as unknown) : {};
}

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

/** Follows `nextCursor`. `truncated` means that n8n has more than was read. */
async function listAllPages<T extends { readonly id: string }>(
  endpoint: string,
  apiKey: string,
  read: (item: unknown) => T | null,
  fetchImpl: typeof fetch,
): Promise<{ readonly items: T[]; readonly truncated: boolean }> {
  const items = new Map<string, T>();
  const seenCursors = new Set<string>();
  let cursor = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${endpoint}?limit=${PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const data = await n8nFetch(url, apiKey, { method: "GET" }, fetchImpl);
    const body = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const rows: unknown[] = Array.isArray(body.data) ? body.data : Array.isArray(data) ? data : [];
    for (const row of rows) {
      const item = read(row);
      if (item && !items.has(item.id)) items.set(item.id, item);
    }
    cursor = typeof body.nextCursor === "string" ? body.nextCursor.trim() : "";
    if (!cursor) return { items: [...items.values()], truncated: false };
    if (seenCursors.has(cursor)) break;
    seenCursors.add(cursor);
  }
  return { items: [...items.values()], truncated: true };
}

export async function listN8nWorkflows(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nWorkflowSummary[]> {
  return (await listAllPages(`${baseUrl}/api/v1/workflows`, apiKey, toWorkflowSummary, fetchImpl)).items;
}

function toCredentialMeta(item: unknown): N8nRemoteCredentialMeta | null {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
  const rec = item as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : typeof rec.id === "number" ? String(rec.id) : "";
  const type = typeof rec.type === "string" ? rec.type.trim() : "";
  if (!id || !type) return null;
  const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : type;
  // Whitelist strictly { id, name, type } so any unexpected payload field is discarded immediately.
  return { id, name, type };
}

export async function listN8nCredentialMetadata(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nCredentialListOutcome> {
  try {
    const { items, truncated } = await listAllPages(`${baseUrl}/api/v1/credentials`, apiKey, toCredentialMeta, fetchImpl);

    return {
      supported: true,
      items,
      ...(truncated ? { truncated: true } : {}),
    };
  } catch (err) {
    if (err instanceof N8nHttpError && (err.status === 403 || err.status === 404 || err.status === 405)) {
      return { supported: false, items: [] };
    }
    throw err;
  }
}

export function auditWorkflowCredentials(
  nodes: readonly { readonly name: string; readonly credentialRefs: readonly N8nNodeCredentialRef[] }[],
  remote: N8nCredentialListOutcome | null | undefined,
): N8nCredentialAudit {
  if (!remote || !remote.supported) {
    return { checkedRemote: false, readyTypes: [], missingTypes: [], mismatchedNodes: [] };
  }
  const readySet = new Set<string>();
  const missingSet = new Set<string>();
  const mismatchedNodes: Array<{ nodeName: string; credType: string; expectedName?: string }> = [];
  let hadUnverifiedTruncatedRef = false;

  for (const node of nodes) {
    for (const ref of node.credentialRefs) {
      const sameType = remote.items.filter((item) => item.type === ref.credType);
      if (sameType.length === 0) {
        if (remote.truncated) {
          hadUnverifiedTruncatedRef = true;
        } else {
          missingSet.add(ref.credType);
        }
        continue;
      }
      if (ref.credId && !sameType.some((item) => item.id === ref.credId)) {
        if (remote.truncated) {
          hadUnverifiedTruncatedRef = true;
        } else {
          mismatchedNodes.push({
            nodeName: node.name,
            credType: ref.credType,
            ...(ref.credName ? { expectedName: ref.credName } : {}),
          });
        }
        continue;
      }
      readySet.add(ref.credType);
    }
  }
  for (const missing of missingSet) readySet.delete(missing);
  if (hadUnverifiedTruncatedRef) {
    return {
      checkedRemote: false,
      readyTypes: [...readySet],
      missingTypes: [],
      mismatchedNodes: [],
    };
  }
  return {
    checkedRemote: true,
    readyTypes: [...readySet],
    missingTypes: [...missingSet],
    mismatchedNodes,
  };
}

export function validateLocalWorkflowBeforePush(
  relPath: string,
  rawText: string,
): { ok: true; payload: N8nWorkflowPayload } | { ok: false; error: string } {
  const findings = scanFilesForLeakedSecrets([{ path: relPath, content: rawText }]);
  if (findings.length > 0) {
    return {
      ok: false,
      error: tr`Không đưa quy trình lên n8n vì phát hiện khóa bí mật trong tệp: ${findings[0]}. Hãy chuyển khóa vào mục Credentials của n8n.`,
    };
  }
  return validateN8nWorkflowJson(rawText);
}

/** The keys of uploads without a good answer yet. */
const uploadKeys = new Map<string, string>();

/**
 * Trying a failed upload of the same file again sends the same key, so that n8n 2.45.0 and later does not
 * create a second workflow. The key is random and not made from the content: n8n remembers it for hours, and
 * uploading again after deleting the workflow would only return the deleted one.
 */
export async function pushN8nWorkflow(
  baseUrl: string,
  apiKey: string,
  workflow: N8nWorkflowPayload,
  fetchImpl: typeof fetch = fetch,
  file = "",
): Promise<N8nWorkflowSummary> {
  const body = JSON.stringify(workflow);
  const upload = createHash("sha256").update(JSON.stringify([baseUrl, file, body])).digest("hex");
  const key = uploadKeys.get(upload) ?? randomUUID();
  uploadKeys.set(upload, key);
  const data = await n8nFetch(`${baseUrl}/api/v1/workflows`, apiKey, { method: "POST", body }, fetchImpl, key);
  const summary = toWorkflowSummary(data);
  if (!summary) throw new Error(tr("n8n trả về dữ liệu không đúng dạng."));
  uploadKeys.delete(upload);
  return summary;
}

export async function updateN8nWorkflow(
  baseUrl: string,
  apiKey: string,
  id: string,
  workflow: N8nWorkflowPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nWorkflowSummary> {
  const data = await n8nFetch(
    `${baseUrl}/api/v1/workflows/${encodeURIComponent(id)}`,
    apiKey,
    { method: "PUT", body: JSON.stringify(workflow) },
    fetchImpl,
  );
  const summary = toWorkflowSummary(data);
  if (!summary) throw new Error(tr("n8n trả về dữ liệu không đúng dạng."));
  return summary;
}

export async function getN8nWorkflow(
  baseUrl: string,
  apiKey: string,
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; name: string; active: boolean; payload: N8nWorkflowPayload }> {
  const data = await n8nFetch(
    `${baseUrl}/api/v1/workflows/${encodeURIComponent(id)}`,
    apiKey,
    { method: "GET" },
    fetchImpl,
  );
  const summary = toWorkflowSummary(data);
  if (!summary) throw new Error(tr("n8n trả về dữ liệu không đúng dạng."));
  const rec = data as Record<string, unknown>;
  const validated = validateN8nWorkflowJson(
    JSON.stringify({
      name: summary.name,
      nodes: Array.isArray(rec.nodes) ? rec.nodes : [],
      connections:
        typeof rec.connections === "object" && rec.connections !== null && !Array.isArray(rec.connections)
          ? rec.connections
          : {},
      settings:
        typeof rec.settings === "object" && rec.settings !== null && !Array.isArray(rec.settings)
          ? rec.settings
          : {},
    }),
  );
  if (!validated.ok) throw new Error(validated.error);
  return { id: summary.id, name: summary.name, active: summary.active, payload: validated.payload };
}

export async function getLatestFailedN8nExecution(
  baseUrl: string,
  apiKey: string,
  workflowId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nExecutionErrorSummary | null> {
  const data = await n8nFetch(
    `${baseUrl}/api/v1/executions?workflowId=${encodeURIComponent(workflowId)}&status=error&includeData=true&limit=1`,
    apiKey,
    { method: "GET" },
    fetchImpl,
  );
  const items =
    typeof data === "object" && data !== null && Array.isArray((data as Record<string, unknown>).data)
      ? ((data as Record<string, unknown>).data as unknown[])
      : Array.isArray(data)
        ? data
        : [];
  const first = items[0];
  if (typeof first !== "object" || first === null) return null;
  const rec = first as Record<string, unknown>;
  const executionId =
    typeof rec.id === "string" || typeof rec.id === "number" ? String(rec.id) : "";
  if (!executionId) return null;

  const execData =
    typeof rec.data === "object" && rec.data !== null ? (rec.data as Record<string, unknown>) : {};
  const resultData =
    typeof execData.resultData === "object" && execData.resultData !== null
      ? (execData.resultData as Record<string, unknown>)
      : {};

  let nodeName =
    typeof resultData.lastNodeExecuted === "string" && resultData.lastNodeExecuted.trim()
      ? resultData.lastNodeExecuted.trim()
      : undefined;
  let rawError: Record<string, unknown> | null =
    typeof resultData.error === "object" && resultData.error !== null
      ? (resultData.error as Record<string, unknown>)
      : null;

  const runData =
    typeof resultData.runData === "object" && resultData.runData !== null && !Array.isArray(resultData.runData)
      ? (resultData.runData as Record<string, unknown>)
      : null;
  if ((!rawError || !nodeName) && runData) {
    for (const [nName, runs] of Object.entries(runData)) {
      if (!Array.isArray(runs)) continue;
      for (const run of runs) {
        if (typeof run === "object" && run !== null && typeof (run as Record<string, unknown>).error === "object" && (run as Record<string, unknown>).error !== null) {
          if (!nodeName) nodeName = nName;
          if (!rawError) rawError = (run as Record<string, unknown>).error as Record<string, unknown>;
          break;
        }
      }
      if (rawError && nodeName) break;
    }
  }

  const rawMsg =
    (typeof rawError?.message === "string" && rawError.message.trim()) ||
    tr("Lần chạy gần nhất trên n8n bị lỗi.");
  const rawDesc = typeof rawError?.description === "string" ? rawError.description.trim() : "";
  const httpCode =
    typeof rawError?.httpCode === "string" || typeof rawError?.httpCode === "number"
      ? String(rawError.httpCode)
      : undefined;

  return {
    executionId,
    workflowId,
    ...(typeof rec.startedAt === "string" ? { startedAt: rec.startedAt } : {}),
    ...(typeof rec.stoppedAt === "string" ? { stoppedAt: rec.stoppedAt } : {}),
    ...(nodeName ? { nodeName: sanitizeExecutionText(nodeName, 120) } : {}),
    message: sanitizeExecutionText(rawMsg, 600),
    ...(rawDesc ? { description: sanitizeExecutionText(rawDesc, 600) } : {}),
    ...(httpCode ? { httpCode: sanitizeExecutionText(httpCode, 32) } : {}),
  };
}

export function buildN8nDebugPrompt(opts: {
  workflowName: string;
  workflowId: string;
  filePath?: string;
  error: N8nExecutionErrorSummary;
  workflowJson?: string;
}): string {
  const lines = [
    `Diagnose and fix the failing n8n workflow "${opts.workflowName}" (n8n ID #${opts.workflowId}).`,
    "",
    `Execution #${opts.error.executionId}${opts.error.nodeName ? ` failed at node "${opts.error.nodeName}"` : " failed"}:`,
    `- Error: ${opts.error.message}`,
  ];
  if (opts.error.httpCode) lines.push(`- HTTP status: ${opts.error.httpCode}`);
  if (opts.error.description) lines.push(`- Details: ${opts.error.description}`);
  lines.push("");
  if (opts.filePath) {
    lines.push(
      `Requirements:`,
      `- Update the workflow and output the complete fixed valid JSON inside <vibe-file path="${opts.filePath}">...</vibe-file>.`,
      `- Keep "name", "nodes", "connections", and "settings". NEVER use $env and NEVER hardcode API keys, bot tokens, or passwords.`,
    );
  } else {
    lines.push(
      `No local .n8n.json file is linked yet. Explain the root cause clearly and tell the user the exact node settings or n8n UI fix needed.`,
    );
  }
  lines.push(
    "- If the error requires adding credentials or an external ID (such as a Telegram chat_id) in n8n UI, give concise step-by-step instructions and NEVER ask the user to paste API keys or bot tokens into chat.",
  );
  if (opts.workflowJson) {
    const safeJson = sanitizeExecutionText(opts.workflowJson, 16_000);
    lines.push("", "Current workflow JSON (secrets redacted):", "```json", safeJson, "```");
  }
  return lines.join("\n");
}

export async function setN8nWorkflowActive(
  baseUrl: string,
  apiKey: string,
  id: string,
  active: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const action = active ? "activate" : "deactivate";
  await n8nFetch(
    `${baseUrl}/api/v1/workflows/${encodeURIComponent(id)}/${action}`,
    apiKey,
    { method: "POST" },
    fetchImpl,
  );
}

export function buildN8nGeneratorPrompt(
  goal: string,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  const slug = toSlug(goal, 32) || "automation";
  return [
    `Create an importable n8n workflow JSON file for this automation goal: ${goal}`,
    "",
    "Requirements:",
    `- Output the complete valid JSON inside <vibe-file path="workflows/${slug}.n8n.json">...</vibe-file>.`,
    `- Include "name", "nodes" (array), "connections" (object), and "settings": { "timezone": "${timeZone}" }. Times in the goal are in this time zone unless it names another.`,
    "- Use standard n8n node types (e.g. n8n-nodes-base.scheduleTrigger, n8n-nodes-base.httpRequest, n8n-nodes-base.code, n8n-nodes-base.set, n8n-nodes-base.if).",
    "- NEVER hardcode API keys, tokens, or passwords in the JSON; use n8n credentials instead.",
    "- NEVER use $env: n8n blocks it. Put every value the user must fill in (address, repository, ID) in one n8n-nodes-base.set node named Settings right after the trigger, with an empty string or an example, and read it with an expression.",
    "- After the JSON block, briefly list the values in the Settings node and the credentials the user should set in n8n.",
  ].join("\n");
}
