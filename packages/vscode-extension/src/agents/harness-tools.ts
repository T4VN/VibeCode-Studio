import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { hideSecrets, tr } from "@vibecode/deployers";
import type { AiToolDefinition } from "@vibecode/studio-ui";
import { runProcess } from "./cli-process.ts";
import { callMcpTool, isMcpToolReadOnly, type McpServerConfig, type McpToolInfo } from "./mcp-client.ts";
import { decodeText, isSecretFile, listProjectFiles } from "./workspace-copy.ts";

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
  readonly allowWebFetch?: boolean;
  readonly requestApproval?: HarnessApprovalFn;
  readonly fetchImpl?: typeof fetch;
  readonly lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>;
  readonly mcpTools?: readonly { readonly tool: McpToolInfo; readonly server: McpServerConfig; readonly token?: string }[];
  readonly seenFiles: Set<string>;
  readonly projectFiles: ReadonlySet<string>;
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
const MAX_WEB_REDIRECTS = 3;

export function scrubHarnessOutput(text: string): string {
  return hideSecrets(text)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [Token hidden]")
    .replace(/\b([A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD))\s*=\s*([^\s"'`]{4,})/g, "$1=[Secret hidden]");
}

const cleanPath = (raw: string): string => raw.trim().replaceAll("\\", "/").replace(/^\.\//, "");

function assertSafeProjectPath(cwd: string, rawRel: string): string {
  const rel = cleanPath(rawRel);
  const segments = rel.split("/");
  const unsafe =
    !rel ||
    path.isAbsolute(rel) ||
    /[<>:"|?*\u0000-\u001f]/.test(rel) ||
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

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").toLowerCase();
  const mappedV4 = ip.startsWith("::ffff:") ? ip.slice(7) : null;
  if (mappedV4 && net.isIPv4(mappedV4)) return isPrivateOrReservedIp(mappedV4);

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // Unique local
    if (/^fe[89ab]/.test(ip)) return true; // Link-local fe80::/10
    if (ip.startsWith("ff")) return true; // Multicast
    return false;
  }
  return true;
}

/**
 * Validates that a URL is public HTTPS and does not resolve to loopback, private, or metadata IPs.
 */
export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  lookupImpl?: (hostname: string) => Promise<readonly { address: string }[]>,
): Promise<URL> {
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
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error(tr`Đã chặn địa chỉ nội bộ: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(tr`Đã chặn địa chỉ IP nội bộ: ${host}`);
    }
    return url;
  }
  const lookup = lookupImpl ?? (async (h: string) => dns.lookup(h, { all: true }));
  const records = await lookup(host);
  if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
    throw new Error(tr`Đã chặn tên miền trỏ về IP nội bộ: ${host}`);
  }
  return url;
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

function isDisallowedShellCommand(cmd: string): boolean {
  const trimmed = cmd.trim();
  if (!trimmed || trimmed.length > 400) return true;
  if (/\.env\b|id_rsa|id_ed25519|\.pem\b|\.key\b/i.test(trimmed)) return true;
  if (/(?:^|\s)(?:Start-Process|nohup|sudo|su|runas)\b|(?:\s&\s*$)/i.test(trimmed)) return true;
  return false;
}

export function buildHarnessToolDefinitions(opts: {
  access: "read" | "edit";
  allowCommand?: boolean;
  allowWebFetch?: boolean;
  mcpTools?: readonly { readonly tool: McpToolInfo }[];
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

  if (opts.allowCommand !== false) {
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

  for (const entry of opts.mcpTools ?? []) {
    defs.push({
      name: `mcp__${entry.tool.serverId}__${entry.tool.name}`,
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
      let matcher: RegExp | null = null;
      if (args.isRegex === true) {
        // Guard against nested quantifiers.
        if (
          /(\+|\*|\{[^}]*\})\s*(\+|\*|\{[^}]*\})/.test(query) ||
          /\([^)]*(\+|\*|\{[^}]*\})[^)]*\)\s*(\+|\*|\{[^}]*\})/.test(query)
        ) {
          return finish({ content: "Unsafe regex pattern rejected.", isError: true }, "error");
        }
        matcher = new RegExp(query, "i");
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
          const matched = matcher ? matcher.test(line) : line.toLowerCase().includes(lower);
          if (matched) hits.push(`${rel}:${i + 1}: ${line.slice(0, 200)}`);
        }
      }
      ctx.onEvent?.({ type: "tool", name: "Grep", target: query });
      return finish({ content: hits.join("\n") || "(no matches)" }, "ok", query);
    }

    if (name === "read_file") {
      const rawPath = typeof args.path === "string" ? args.path : "";
      const rel = assertSafeProjectPath(ctx.cwd, rawPath);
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
      const slice = lines.slice(start - 1, Math.min(end, start + MAX_READ_LINES - 1)).join("\n");
      const body = slice.length > MAX_READ_CHARS ? `${slice.slice(0, MAX_READ_CHARS)}\n...(truncated)` : slice;
      ctx.onEvent?.({ type: "tool", name: "Read", target: rel });
      return finish({ content: `Lines ${start}-${Math.min(end, start + MAX_READ_LINES - 1)} of ${rel}:\n${body}` }, "ok", rel);
    }

    if (name === "edit_file" || name === "write_file" || name === "delete_file") {
      if (ctx.access !== "edit") {
        ctx.deniedTools.push(name);
        return finish({ content: `Tool ${name} is not allowed in read-only mode.`, isError: true }, "denied");
      }
      const rawPath = typeof args.path === "string" ? args.path : "";
      const rel = assertSafeProjectPath(ctx.cwd, rawPath);
      const fullPath = path.join(fs.realpathSync(ctx.cwd), rel);

      if (name === "delete_file") {
        fs.rmSync(fullPath, { force: true });
        ctx.touchedFiles.add(rel);
        ctx.onEvent?.({ type: "tool", name: "Delete", target: rel });
        return finish({ content: `Deleted ${rel}` }, "ok", rel);
      }

      if (name === "edit_file") {
        if (ctx.projectFiles.has(rel) && !ctx.seenFiles.has(rel)) {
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
        const updated = normBefore.slice(0, idx) + normReplacement + normBefore.slice(idx + normTarget.length);
        fs.writeFileSync(fullPath, useCrlf ? updated.replaceAll("\n", "\r\n") : updated);
        ctx.seenFiles.add(rel);
        ctx.touchedFiles.add(rel);
        ctx.onEvent?.({ type: "tool", name: "Edit", target: rel });
        return finish({ content: `Edited ${rel}` }, "ok", rel);
      }

      // write_file
      if (ctx.projectFiles.has(rel) && !ctx.seenFiles.has(rel)) {
        return finish({ content: `Read ${rel} before overwriting it.`, isError: true }, "error", rel);
      }
      const content = typeof args.content === "string" ? args.content : "";
      const before = readTextSafe(ctx.cwd, rel);
      let next = before !== null && !/\n$/.test(before) && before !== "" ? content : content.endsWith("\n") ? content : `${content}\n`;
      if (before?.includes("\r\n")) next = next.replaceAll("\n", "\r\n");
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, next);
      ctx.seenFiles.add(rel);
      ctx.touchedFiles.add(rel);
      ctx.onEvent?.({ type: "tool", name: "Write", target: rel });
      return finish({ content: `Wrote ${rel}` }, "ok", rel);
    }

    if (name === "run_check_command") {
      const command = typeof args.command === "string" ? args.command.trim() : "";
      if (isDisallowedShellCommand(command)) {
        ctx.deniedTools.push(name);
        return finish({ content: "Command rejected by safety policy.", isError: true }, "denied", command);
      }
      const approved =
        ctx.requestApproval &&
        (await ctx.requestApproval({
          kind: "command",
          title: tr("Cho phép AI chạy lệnh kiểm tra?"),
          detail: command,
        }));
      if (!approved) {
        ctx.deniedTools.push(name);
        return finish({ content: "User declined running the command.", isError: true }, "denied", command);
      }
      ctx.onEvent?.({ type: "tool", name: "Command", target: command });
      let out = "";
      const res = await runProcess({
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
      let currentUrl = await assertSafePublicHttpsUrl(rawUrl, ctx.lookupImpl);
      const approved =
        ctx.requestApproval &&
        (await ctx.requestApproval({
          kind: "web-fetch",
          title: tr("Cho phép AI đọc trang web công khai?"),
          detail: currentUrl.toString(),
        }));
      if (!approved) {
        ctx.deniedTools.push(name);
        return finish({ content: "User declined web fetch.", isError: true }, "denied", currentUrl.toString());
      }
      ctx.onEvent?.({ type: "tool", name: "Fetch", target: currentUrl.hostname });
      const fetchImpl = ctx.fetchImpl ?? ((input, init) => fetch(input, init));
      let res: Response | null = null;
      for (let hop = 0; hop <= MAX_WEB_REDIRECTS; hop++) {
        res = await fetchImpl(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(15_000)]),
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location || hop === MAX_WEB_REDIRECTS) {
            return finish({ content: "Too many redirects.", isError: true }, "error", currentUrl.toString());
          }
          currentUrl = await assertSafePublicHttpsUrl(new URL(location, currentUrl).toString(), ctx.lookupImpl);
          continue;
        }
        break;
      }
      if (!res || !res.ok) {
        return finish({ content: `HTTP ${res?.status ?? "error"}`, isError: true }, "error", currentUrl.toString());
      }
      const rawBody = await res.text();
      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      const plain = contentType.includes("html") ? htmlToCompactText(rawBody) : rawBody;
      const scrubbed = scrubHarnessOutput(plain);
      const truncated =
        scrubbed.length > MAX_WEB_OUTPUT_CHARS ? `${scrubbed.slice(0, MAX_WEB_OUTPUT_CHARS)}\n...(truncated)` : scrubbed;
      return finish({ content: truncated || "(empty response)" }, "ok", currentUrl.toString());
    }

    if (name.startsWith("mcp__")) {
      const entry = ctx.mcpTools?.find((m) => `mcp__${m.tool.serverId}__${m.tool.name}` === name);
      if (!entry) {
        return finish({ content: `Unknown MCP tool: ${name}`, isError: true }, "error");
      }
      const autoAllowed = isMcpToolReadOnly(entry.tool, entry.server);
      if (!autoAllowed) {
        const approved =
          ctx.requestApproval &&
          (await ctx.requestApproval({
            kind: "mcp-tool",
            title: tr`Cho phép gọi công cụ MCP "${entry.tool.name}" (${entry.server.name})?`,
            detail: JSON.stringify(args).slice(0, 300),
          }));
        if (!approved) {
          ctx.deniedTools.push(name);
          return finish({ content: "User declined MCP tool call.", isError: true }, "denied", name);
        }
      }
      ctx.onEvent?.({ type: "tool", name: `MCP:${entry.tool.name}`, target: entry.server.name });
      const res = await callMcpTool(entry.server, entry.token, entry.tool.name, args, {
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
