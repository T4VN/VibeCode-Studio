import { tr } from "@vibecode/studio-ui";
import { toSlug } from "@vibecode/deployers";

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

async function n8nFetch(
  url: string,
  apiKey: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(apiKey.trim() ? { "X-N8N-API-KEY": apiKey.trim() } : {}),
  };
  // Followed by itself, a redirect would hand the API key to whatever address it names.
  const res = await fetchImpl(url, { ...init, headers, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    throw new Error(tr("Địa chỉ n8n chuyển hướng sang nơi khác nên app không gửi API key. Hãy nhập đúng địa chỉ cuối cùng."));
  }
  const text = await res.text();
  if (res.status === 401) throw new Error(tr("n8n không nhận API key này. Hãy tạo key mới trong n8n rồi nhập lại."));
  if (!res.ok) {
    const missing = [...text.matchAll(/Node \\"(.+?)\\":(?:\\n)+\s*- Missing required credential/g)].map((m) => m[1]);
    if (missing.length > 0) {
      throw new Error(tr`Chưa bật được: bước ${missing.join(", ")} cần tài khoản đăng nhập. Hãy bấm Mở n8n, chọn tài khoản cho bước đó rồi bật lại.`);
    }
    throw new Error(tr`n8n báo lỗi HTTP ${res.status}: ${text.slice(0, 200) || res.statusText}`);
  }
  return text ? (JSON.parse(text) as unknown) : {};
}

export async function listN8nWorkflows(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nWorkflowSummary[]> {
  const data = await n8nFetch(`${baseUrl}/api/v1/workflows?limit=25`, apiKey, { method: "GET" }, fetchImpl);
  const items =
    typeof data === "object" && data !== null && Array.isArray((data as Record<string, unknown>).data)
      ? ((data as Record<string, unknown>).data as unknown[])
      : Array.isArray(data)
        ? data
        : [];
  return items.map(toWorkflowSummary).filter((w): w is N8nWorkflowSummary => w !== null);
}

export async function pushN8nWorkflow(
  baseUrl: string,
  apiKey: string,
  workflow: N8nWorkflowPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nWorkflowSummary> {
  const data = await n8nFetch(
    `${baseUrl}/api/v1/workflows`,
    apiKey,
    { method: "POST", body: JSON.stringify(workflow) },
    fetchImpl,
  );
  const summary = toWorkflowSummary(data);
  if (!summary) throw new Error(tr("n8n trả về dữ liệu không đúng dạng."));
  return summary;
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
