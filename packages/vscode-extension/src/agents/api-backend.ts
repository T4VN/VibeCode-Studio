import fs from "node:fs";
import path from "node:path";
import {
  AiRequestError,
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  callAiWithTools,
  isToolCallingUnsupportedError,
  streamAiGeneration,
  type AiFinishReason,
  type AiProviderId,
  type AiToolMessage,
  tr,
} from "@vibecode/studio-ui";
import { classifyAgentError, parseStructured } from "./backends.ts";
import {
  buildHarnessToolDefinitions,
  executeHarnessTool,
  isWindowsReservedDevicePath,
  listAllProjectFilesNonSecret,
  type HarnessApprovalFn,
  type HarnessToolExecutionContext,
  type HarnessToolTraceSpan,
} from "./harness-tools.ts";
import { listMcpTools, type McpServerConfig, type McpToolInfo } from "./mcp-client.ts";
import {
  API_AGENT_LABELS,
  type AgentBackend,
  type AgentErrorKind,
  type AgentMcpServerGrant,
  type AgentResult,
  type AgentUsage,
  type ApprovedCommandPolicy,
} from "./types.ts";
import { addAgentUsage, estimateApiCostUsd } from "./usage.ts";
import { decodeText, isSecretFile, listProjectFiles } from "./workspace-copy.ts";

/**
 * Lets a plain chat API fill a Team role. Supports Native Tool-Use (edit_file/read_file/grep/MCP)
 * when enabled, and falls back to the lightweight `<vibe-read>` / `<vibe-file>` text-tag loop.
 */

export interface ApiBackendOptions {
  readonly provider: AiProviderId;
  readonly getKey: () => Promise<string | undefined>;
  readonly customUrl?: string;
  readonly fetchImpl?: typeof fetch;
  /** Enables native function-calling tools (read_file, edit_file, grep_search, MCP, etc.). */
  readonly nativeTools?: boolean;
  /** Optional command-loop policy inside WorkspaceCopy; request-level commandPolicy takes precedence. */
  readonly commandPolicy?: ApprovedCommandPolicy;
  /** Allows opt-in read-only public HTTPS fetch via fetch_docs (still approval-gated). */
  readonly allowWebFetch?: boolean;
  /** Enabled MCP servers and their origin-bound tokens. */
  readonly mcpServers?: readonly AgentMcpServerGrant[];
  /** Optional live check before each MCP tool call so disabling a server mid-run takes effect immediately. */
  readonly revalidateMcpServer?: HarnessToolExecutionContext["revalidateMcpServer"];
  /** Optional check called right before the first workspace mutation to record whether prior edits already existed. */
  readonly hasPriorCopyChanges?: (cwd: string) => boolean | Promise<boolean>;
  /**
   * Called when a native tool-use edit run fails after running `run_check_command` or when
   * in-place checkpoint rollback could not restore every entry. Returns true only when the
   * caller verified/reset the workspace copy and dependencies back to a clean baseline.
   */
  readonly onTaintedFailure?: (info: {
    readonly cwd: string;
    readonly restoredFiles: boolean;
    readonly ranCommand: boolean;
    readonly hadPriorChanges: boolean;
  }) => boolean | Promise<boolean>;
  /** Called before running a command, fetching a URL, or calling a non-readonly MCP tool. */
  readonly requestApproval?: HarnessApprovalFn;
  /** Optional trace hook for each tool call span. */
  readonly onTraceSpan?: (span: HarnessToolTraceSpan) => void;
}

/** Requests to the provider within one agent call, including those that only ask for files. */
const MAX_REQUESTS = 5;
const MAX_TOOL_TURNS = 12;
/** Characters sent per request. Local models usually have far less room. */
const CLOUD_PROMPT_CHARS = 240_000;
const CUSTOM_PROMPT_CHARS = 48_000;
/** Of those, kept free for the notes and reminders that later requests add. */
const NOTE_CHARS = 2_000;

const READ_RULES =
  "You cannot open files yourself. The file list and some files are included below. To see more files, " +
  "answer with only lines like this one, and they will be sent to you:\n" +
  '<vibe-read path="relative/path.ext"/>';
const EDIT_RULES =
  "You cannot edit files directly. Output the COMPLETE new content of every file you add or change:\n" +
  '<vibe-file path="relative/path.ext">\n...full file content...\n</vibe-file>\n' +
  'To delete a file, output <vibe-delete path="relative/path.ext"/> on its own line. ' +
  "Never shorten a file or leave parts out. Do not output files that stay the same.";

const READ_TAG = /^[ \t]*<vibe-read\s+path=["']([^"']+)["']\s*\/?>[ \t]*$/gm;
const DELETE_TAG = /^[ \t]*<vibe-delete\s+path=["']([^"']+)["']\s*\/?>[ \t]*$/gm;
const FILE_TAG = /<vibe-file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/vibe-file>/g;

class ApiAgentError extends Error {
  readonly kind: AgentErrorKind;
  readonly taintedCopy: boolean;
  constructor(message: string, kind: AgentErrorKind = "other", taintedCopy = false) {
    super(message);
    this.kind = kind;
    this.taintedCopy = taintedCopy;
  }
}

const cleanPath = (raw: string): string => raw.trim().replaceAll("\\", "/").replace(/^\.\//, "");

/** Throws unless the path is a plain file location inside the project that may be written. */
function assertWritable(rel: string): void {
  const segments = rel.split("/");
  const unsafe =
    path.isAbsolute(rel) ||
    /[<>:"|?*\u0000-\u001f]/.test(rel) ||
    isWindowsReservedDevicePath(rel) ||
    segments.some((s) => !s || /^\.+$/.test(s) || /[. ]$/.test(s) || /^(\.git|git~\d+|node_modules)$/i.test(s)) ||
    isSecretFile(rel);
  if (unsafe) throw new ApiAgentError(tr`Model định ghi vào nơi không được phép: ${rel}`);
}

/** Small models often wrap the content in a Markdown fence. */
function stripFence(rel: string, content: string): string {
  if (/\.(md|mdx|markdown)$/i.test(rel)) return content;
  return /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(content)?.[1] ?? content;
}

interface FileEdits {
  readonly writes: ReadonlyMap<string, string>;
  readonly deletes: readonly string[];
  /** The answer without file contents. */
  readonly prose: string;
}

function parseEdits(text: string): FileEdits {
  const writes = new Map<string, string>();
  const rest = text.replaceAll("\r\n", "\n").replace(FILE_TAG, (_all, rawPath: string, body: string) => {
    const rel = cleanPath(rawPath);
    writes.set(rel, stripFence(rel, body.replace(/^\n/, "").replace(/\n$/, "")));
    return "";
  });
  // A leftover tag means an unfinished block, or content that itself contains the tag.
  if (/<\/?vibe-file\b/.test(rest)) {
    throw new ApiAgentError(tr("Câu trả lời có tệp chưa hoàn chỉnh nên app không ghi gì."));
  }
  const deletes = [...rest.matchAll(DELETE_TAG)].map((m) => cleanPath(m[1]));
  return { writes, deletes, prose: rest.replace(DELETE_TAG, "").trim() };
}

function readTextFile(cwd: string, rel: string): string | null {
  try {
    return decodeText(fs.readFileSync(path.join(cwd, rel)));
  } catch {
    return null;
  }
}

/** The paths have to be checked with `assertWritable` before. */
function applyEdits(cwd: string, edits: FileEdits): string[] {
  const all = [...edits.writes.keys(), ...edits.deletes];
  const root = fs.realpathSync(cwd);
  for (const rel of all) {
    // No folder or file on the way may be a link that leads out of the project copy.
    let current = root;
    for (const segment of rel.split("/")) {
      current = path.join(current, segment);
      if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new ApiAgentError(tr`Model định ghi qua một liên kết: ${rel}`);
      }
    }
  }
  for (const [rel, content] of edits.writes) {
    const before = readTextFile(cwd, rel);
    // Answers always use \n and have no reliable last line break. Keep the file's own style.
    let next = before !== null && !/\n$/.test(before) && before !== "" ? content : `${content}\n`;
    if (before?.includes("\r\n")) next = next.replaceAll("\n", "\r\n");
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), next);
  }
  for (const rel of edits.deletes) fs.rmSync(path.join(root, rel), { force: true });
  return all;
}

/** Files to send without being asked: project rules and every file the prompt mentions. */
function pickInitialFiles(files: readonly string[], prompt: string): string[] {
  const rules = files.filter((f) => /^(AGENTS|CLAUDE)\.md$/i.test(f));
  const mentioned = files
    .map((file) => ({ file, at: prompt.indexOf(file) }))
    .filter(({ at }) => at !== -1)
    .sort((a, b) => a.at - b.at)
    .map(({ file }) => file);
  return [...new Set([...rules, ...mentioned])];
}

const renderFile = (rel: string, content: string): string =>
  `Content of ${rel}:\n<content>\n${content}\n</content>`;

/** The part of the project a request shows to the model. */
class ProjectView {
  readonly #cwd: string;
  readonly #files: ReadonlySet<string>;
  readonly #budget: number;
  readonly #shown = new Map<string, string>();
  readonly #notes: string[] = [];
  readonly #list: string;
  #used: number;

  constructor(cwd: string, files: readonly string[], budget: number) {
    this.#cwd = cwd;
    this.#files = new Set(files);
    this.#budget = budget;
    let list = "";
    let listed = 0;
    for (const file of files) {
      if (list.length + file.length > budget / 5) break;
      list += `${file}\n`;
      listed++;
    }
    this.#list = listed < files.length ? `${list}(${files.length - listed} more files not listed)\n` : list;
    this.#used = this.#list.length + NOTE_CHARS;
  }

  has(rel: string): boolean {
    return this.#files.has(rel);
  }

  shows(rel: string): boolean {
    return this.#shown.has(rel);
  }

  /** Only files from the project list can be added, so a path can never lead anywhere else. */
  add(rel: string): boolean {
    if (this.#shown.has(rel)) return false;
    const content =
      this.#files.has(rel) && !isWindowsReservedDevicePath(rel) ? readTextFile(this.#cwd, rel) : null;
    const size = content === null ? 0 : renderFile(rel, content).length + 2;
    const problem =
      content === null
        ? "is not a readable text file of this project"
        : this.#used + size > this.#budget
          ? "does not fit in what this model can be sent"
          : null;
    if (content === null || problem) {
      const note = `${rel} ${problem}.`;
      const room = NOTE_CHARS / 2 - this.#notes.join("\n").length;
      if (!this.#notes.includes(note) && note.length < room) this.#notes.push(note);
      return false;
    }
    this.#shown.set(rel, content);
    this.#used += size;
    return true;
  }

  render(): string {
    return [
      `Project files:\n${this.#list}`,
      ...[...this.#shown].map(([rel, content]) => renderFile(rel, content)),
      ...(this.#notes.length ? [`Not available:\n${this.#notes.join("\n")}`] : []),
    ].join("\n\n");
  }
}

/**
 * Ollama silently drops the start of a prompt that is longer than its context, which would make
 * the model answer without having seen its task. Other servers do not have this address.
 */
async function assertOllamaContext(
  url: string,
  model: string | undefined,
  chars: number,
  fetchImpl: typeof fetch,
): Promise<void> {
  let context: number | undefined;
  try {
    const res = await fetchImpl(new URL("/api/ps", url), { signal: AbortSignal.timeout(2_000) });
    const { models } = (await res.json()) as {
      models?: { name?: string; model?: string; context_length?: number }[];
    };
    context = models?.find((m) => [m.name, m.model].some((n) => n === model || n === `${model}:latest`))
      ?.context_length;
  } catch {
    return;
  }
  // About 4 characters per token for code and English, fewer for other languages.
  const needed = Math.ceil(chars / 4);
  if (typeof context === "number" && context > 0 && needed > context) {
    throw new ApiAgentError(
      tr`Ollama đang đặt ngữ cảnh ${context} token cho ${model}, nhưng bước này cần khoảng ${needed}. ` +
        tr("Hãy tăng độ dài ngữ cảnh trong cài đặt Ollama (hoặc OLLAMA_CONTEXT_LENGTH) rồi mở lại Ollama."),
    );
  }
}

/** Directories inside a workspace copy skipped during atomic checkpoint capture/restore. */
const CHECKPOINT_SKIP_DIRS = new Set([".git", ".hg", ".svn", "node_modules"]);

export interface SavedSymlink {
  readonly target: string;
  readonly isDirTarget: boolean;
}

export interface CopyCheckpoint {
  readonly dirs: ReadonlySet<string>;
  readonly files: ReadonlyMap<string, Buffer>;
  readonly links: ReadonlyMap<string, SavedSymlink>;
}

const isMissingEntryError = (err: unknown): boolean =>
  (err as NodeJS.ErrnoException | null)?.code === "ENOENT";

function walkCopyEntries(
  root: string,
  onDir: (rel: string) => void,
  onFile: (rel: string, stat: fs.Stats) => void,
  onLink: (rel: string) => void,
  onWalkError?: (err: unknown) => void,
): void {
  const visit = (relDir: string): void => {
    const absDir = relDir ? path.join(root, relDir) : root;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch (err) {
      if (!isMissingEntryError(err)) {
        if (onWalkError) onWalkError(err);
        else throw err;
      }
      return;
    }
    for (const entry of entries) {
      if (CHECKPOINT_SKIP_DIRS.has(entry.name)) continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const full = path.join(root, rel);
      let stat: fs.Stats | undefined;
      try {
        stat = fs.lstatSync(full, { throwIfNoEntry: false });
      } catch (err) {
        if (!isMissingEntryError(err)) {
          if (onWalkError) onWalkError(err);
          else throw err;
        }
        continue;
      }
      if (!stat) continue;
      if (stat.isSymbolicLink()) {
        onLink(rel);
      } else if (stat.isDirectory()) {
        onDir(rel);
        visit(rel);
      } else {
        onFile(rel, stat);
      }
    }
  };
  visit("");
}

export function captureCopyCheckpoint(cwd: string): CopyCheckpoint {
  const root = fs.realpathSync(cwd);
  const dirs = new Set<string>();
  const files = new Map<string, Buffer>();
  const links = new Map<string, SavedSymlink>();
  walkCopyEntries(
    root,
    (rel) => dirs.add(rel),
    (rel, stat) => {
      if (stat.isFile()) {
        try {
          files.set(rel, fs.readFileSync(path.join(root, rel)));
        } catch (err) {
          if (!isMissingEntryError(err)) throw err;
        }
      }
    },
    (rel) => {
      const full = path.join(root, rel);
      try {
        const target = fs.readlinkSync(full);
        let isDirTarget = false;
        try {
          isDirTarget = fs.statSync(full, { throwIfNoEntry: false })?.isDirectory() ?? false;
        } catch {
          isDirTarget = false;
        }
        links.set(rel, { target, isDirTarget });
      } catch (err) {
        if (!isMissingEntryError(err)) throw err;
      }
    },
  );
  return { dirs, files, links };
}

function recreateSymlink(full: string, saved: SavedSymlink): void {
  if (!saved.isDirTarget) {
    fs.symlinkSync(saved.target, full, "file");
    return;
  }
  try {
    fs.symlinkSync(saved.target, full, "dir");
  } catch (err) {
    if (process.platform === "win32" && (err as NodeJS.ErrnoException).code === "EPERM") {
      const resolved = path.resolve(path.dirname(full), saved.target);
      fs.symlinkSync(resolved, full, "junction");
      return;
    }
    throw err;
  }
}

export function restoreCopyCheckpoint(cwd: string, cp: CopyCheckpoint): boolean {
  let root: string;
  try {
    root = fs.realpathSync(cwd);
  } catch {
    return false;
  }
  let ok = true;
  const curDirs: string[] = [];
  const curFiles: string[] = [];
  const curLinks: string[] = [];
  try {
    walkCopyEntries(
      root,
      (rel) => curDirs.push(rel),
      (rel) => curFiles.push(rel),
      (rel) => curLinks.push(rel),
      () => {
        ok = false;
      },
    );
  } catch {
    ok = false;
  }

  for (const rel of curLinks) {
    const saved = cp.links.get(rel);
    const full = path.join(root, rel);
    try {
      const currentTarget = saved ? fs.readlinkSync(full) : null;
      if (!saved || currentTarget !== saved.target) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    } catch {
      ok = false;
    }
  }

  for (const rel of curFiles) {
    if (!cp.files.has(rel)) {
      try {
        fs.rmSync(path.join(root, rel), { recursive: true, force: true });
      } catch {
        ok = false;
      }
    }
  }

  const extraDirs = curDirs.filter((d) => !cp.dirs.has(d)).sort((a, b) => b.length - a.length);
  for (const rel of extraDirs) {
    try {
      fs.rmSync(path.join(root, rel), { recursive: true, force: true });
    } catch {
      ok = false;
    }
  }

  const wantedDirs = [...cp.dirs].sort((a, b) => a.length - b.length);
  for (const rel of wantedDirs) {
    const full = path.join(root, rel);
    try {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st && (st.isSymbolicLink() || !st.isDirectory())) {
        fs.rmSync(full, { recursive: true, force: true });
      }
      if (!st || st.isSymbolicLink() || !st.isDirectory()) {
        fs.mkdirSync(full, { recursive: true });
      }
    } catch {
      ok = false;
    }
  }

  for (const [rel, expectedBuf] of cp.files) {
    const full = path.join(root, rel);
    try {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st && (!st.isFile() || st.isSymbolicLink())) {
        fs.rmSync(full, { recursive: true, force: true });
      }
      let same = false;
      if (st && st.isFile() && !st.isSymbolicLink() && st.size === expectedBuf.byteLength) {
        try {
          same = fs.readFileSync(full).equals(expectedBuf);
        } catch {
          same = false;
        }
      }
      if (!same) {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, expectedBuf);
      }
    } catch {
      ok = false;
    }
  }

  for (const [rel, saved] of cp.links) {
    const full = path.join(root, rel);
    try {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st?.isSymbolicLink() && fs.readlinkSync(full) === saved.target) {
        continue;
      }
      if (st) {
        fs.rmSync(full, { recursive: true, force: true });
      }
      fs.mkdirSync(path.dirname(full), { recursive: true });
      recreateSymlink(full, saved);
    } catch {
      ok = false;
    }
  }

  return ok;
}

/** What went wrong with a request to an AI provider. */
export function describeFailure(err: unknown, label: string, provider: AiProviderId, url: string): ApiAgentError {
  if (err instanceof ApiAgentError) return err;
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof AiRequestError) {
    const { status } = err;
    if (status === 401 || status === 403 || /api key not valid/i.test(message)) {
      return new ApiAgentError(message, "not-signed-in");
    }
    if (status === 429 || status === 402 || /credit balance/i.test(message)) {
      return new ApiAgentError(message, "quota");
    }
    if (status !== null && status >= 500) return new ApiAgentError(message, "unavailable");
    return new ApiAgentError(message, status === null ? classifyAgentError(message) : "other");
  }
  return new ApiAgentError(
    provider === "custom"
      ? tr`Không kết nối được ${url}. Hãy kiểm tra Ollama hoặc máy chủ của bạn đang chạy.`
      : tr`Không kết nối được ${label}: ${message}`,
    "unavailable",
  );
}

export function createApiBackend(opts: ApiBackendOptions): AgentBackend {
  const id = `api-${opts.provider}` as const;
  const label = API_AGENT_LABELS[id];
  const budget = opts.provider === "custom" ? CUSTOM_PROMPT_CHARS : CLOUD_PROMPT_CHARS;
  const url = opts.customUrl?.trim() || DEFAULT_CUSTOM_AI_URL;
  const fetchImpl: typeof fetch = opts.fetchImpl ?? ((input, init) => fetch(input, init));

  return {
    id,
    label,
    isolateReads: false,
    maxPromptChars: budget,
    async run(req, onEvent): Promise<AgentResult> {
      const timeout = AbortSignal.timeout(req.timeoutMs);
      const signal = AbortSignal.any([req.signal, timeout]);
      const deniedTools: string[] = [];
      const base = { deniedTools };
      let totalUsage: AgentUsage | undefined;
      let totalCostUsd: number | undefined;
      const effectiveModel = req.model ?? DEFAULT_AI_MODELS[opts.provider];
      const addUsage = (usage: AgentUsage): void => {
        totalUsage = addAgentUsage(totalUsage, usage);
        const cost = estimateApiCostUsd(opts.provider, effectiveModel, usage);
        if (cost !== null) totalCostUsd = (totalCostUsd ?? 0) + cost;
      };
      const withUsage = (result: AgentResult): AgentResult => {
        if (!totalUsage) return result;
        const costUsd = totalUsage.local ? undefined : totalCostUsd;
        return {
          ...result,
          usage: totalUsage,
          ...(costUsd !== undefined ? { costUsd } : {}),
        };
      };
      try {
        const apiKey = await opts.getKey();
        if (!apiKey && opts.provider !== "custom") {
          throw new ApiAgentError(tr`Chưa có API key cho ${label}.`, "not-signed-in");
        }

        if (req.disableTools) {
          const directSystemPrompt = [
            req.instructions,
            "Tools, file reads, file writes, shell commands, and web fetches are strictly disabled. Answer directly from the prompt.",
            ...(req.outputSchema
              ? [`Answer with only one JSON object that matches this JSON schema:\n${JSON.stringify(req.outputSchema)}`]
              : []),
          ].join("\n\n");
          if (directSystemPrompt.length + req.prompt.length > budget) {
            throw new ApiAgentError(tr`Bước này quá lớn với ${label}. Hãy thử yêu cầu nhỏ hơn.`);
          }
          let userPrompt = req.prompt;
          for (let attempt = 1; attempt <= 2; attempt++) {
            let finish: AiFinishReason = "unknown";
            const text = await streamAiGeneration({
              provider: opts.provider,
              apiKey,
              model: req.model,
              customBaseUrl: url,
              systemPrompt: directSystemPrompt,
              userPrompt,
              images: req.images,
              effort: req.effort,
              fetchImpl,
              signal,
              onToken: (delta) => onEvent({ type: "text", delta }),
              onThinking: (delta) => onEvent({ type: "thinking", delta }),
              onUsage: (u) => {
                addUsage(u);
              },
              onFinish: (reason) => {
                finish = reason;
              },
            });
            const ended = finish as AiFinishReason;
            if (ended === "length") {
              throw new ApiAgentError(
                tr`${label} hết chỗ trước khi trả lời xong nên app không ghi gì. Hãy thử yêu cầu nhỏ hơn.`,
              );
            }
            if (ended === "refused") throw new ApiAgentError(tr`${label} từ chối yêu cầu này.`);
            if (ended !== "stop") {
              throw new ApiAgentError(
                tr`Câu trả lời của ${label} bị ngắt giữa chừng nên app không ghi gì. Hãy thử lại.`,
              );
            }
            if (opts.provider === "custom") {
              const chars = directSystemPrompt.length + userPrompt.length + text.length;
              await assertOllamaContext(url, req.model, chars, fetchImpl);
            }
            if (req.outputSchema) {
              const structured = parseStructured(undefined, text);
              if (structured !== undefined) return withUsage({ ...base, status: "ok", text, structured });
              if (attempt === 2) {
                throw new ApiAgentError(tr`${label} không trả lời đúng định dạng cần thiết.`);
              }
              userPrompt = `${req.prompt}\n\nYour last answer was not valid JSON. Answer with only the JSON object.`;
              continue;
            }
            return withUsage({ ...base, status: "ok", text });
          }
        }

        if (opts.nativeTools) {
          const effectiveMcpGrants = req.mcpServers ?? opts.mcpServers ?? [];
          const effectiveAllowWebFetch = req.allowWebFetch ?? opts.allowWebFetch;
          const effectiveRequestApproval = req.requestApproval ?? opts.requestApproval;
          const effectiveRevalidateMcp = req.revalidateMcpServer ?? opts.revalidateMcpServer;
          const effectiveCommandPolicy = req.commandPolicy ?? opts.commandPolicy;

          const mcpTools: Array<{ tool: McpToolInfo; server: McpServerConfig; token?: string }> = [];
          for (const srv of effectiveMcpGrants) {
            if (!srv.config.enabled) continue;
            if (req.access === "read" && srv.config.access !== "read") continue;
            try {
              const listed = await listMcpTools(srv.config, srv.token, { fetchImpl, signal });
              for (const tool of listed) {
                mcpTools.push({ tool, server: srv.config, token: srv.token });
              }
            } catch {
              // Skip unreachable MCP server so the agent can still work on the project.
            }
          }

          const allowCommand =
            req.access === "edit" &&
            (effectiveCommandPolicy !== undefined
              ? effectiveCommandPolicy.mode !== "off" &&
                (effectiveCommandPolicy.mode === "approved-scripts" || Boolean(effectiveRequestApproval))
              : Boolean(effectiveRequestApproval));
          const toolDefs = buildHarnessToolDefinitions({
            access: req.access,
            allowCommand,
            allowWebFetch: Boolean(effectiveAllowWebFetch),
            mcpTools,
          });
          const projectFilesSet = await listAllProjectFilesNonSecret(req.cwd);
          let checkpoint: CopyCheckpoint | null = null;
          let hadPriorChanges = false;
          let ranCheckCommand = false;
          const ensureCheckpoint = async (): Promise<void> => {
            if (!checkpoint) {
              hadPriorChanges = Boolean(await opts.hasPriorCopyChanges?.(req.cwd));
              checkpoint = captureCopyCheckpoint(req.cwd);
            }
          };
          const ctx: HarnessToolExecutionContext = {
            cwd: req.cwd,
            access: req.access,
            signal,
            commandPolicy: effectiveCommandPolicy,
            allowWebFetch: effectiveAllowWebFetch,
            requestApproval: effectiveRequestApproval,
            fetchImpl,
            mcpTools,
            revalidateMcpServer: effectiveRevalidateMcp,
            onBeforeMutate: ensureCheckpoint,
            onBeforeCommand: () => {
              ranCheckCommand = true;
            },
            seenFiles: new Set<string>(),
            fullyReadFiles: new Set<string>(),
            projectFiles: projectFilesSet,
            deniedTools,
            touchedFiles: new Set<string>(),
            onEvent,
            onTraceSpan: opts.onTraceSpan,
          };

          const toolSystemPrompt = [
            req.instructions,
            "Use the provided tools to inspect the project before editing. Never invent file contents.",
            ...(req.outputSchema
              ? [`When finished, answer with only one JSON object that matches this JSON schema:\n${JSON.stringify(req.outputSchema)}`]
              : []),
          ].join("\n\n");

          const messages: AiToolMessage[] = [{ role: "user", text: req.prompt, images: req.images }];
          let fallbackToLegacy = false;
          let nativeSucceeded = false;

          try {
            for (let turn = 1; turn <= MAX_TOOL_TURNS; turn++) {
              signal.throwIfAborted();
              let res;
              try {
                res = await callAiWithTools({
                  provider: opts.provider,
                  apiKey,
                  model: req.model,
                  customBaseUrl: url,
                  systemPrompt: toolSystemPrompt,
                  messages,
                  tools: toolDefs,
                  effort: req.effort,
                  onThinking: (delta) => {
                    if (delta) onEvent({ type: "thinking", delta });
                  },
                  fetchImpl,
                  signal,
                });
              } catch (err) {
                if (turn === 1 && isToolCallingUnsupportedError(err)) {
                  fallbackToLegacy = true;
                  break;
                }
                throw err;
              }

              if (res.usage) addUsage(res.usage);
              if (res.finishReason === "length") {
                throw new ApiAgentError(
                  ranCheckCommand
                    ? tr`Bước này quá lớn với ${label}. Hãy thử yêu cầu nhỏ hơn.`
                    : tr`${label} hết chỗ trước khi trả lời xong nên app không ghi gì. Hãy thử yêu cầu nhỏ hơn.`,
                );
              }
              if (res.finishReason === "refused") {
                throw new ApiAgentError(tr`${label} từ chối yêu cầu này.`);
              }
              if (res.finishReason !== "stop") {
                throw new ApiAgentError(
                  ranCheckCommand
                    ? tr`${label} báo lỗi.`
                    : tr`Câu trả lời của ${label} bị ngắt giữa chừng nên app không ghi gì. Hãy thử lại.`,
                );
              }

              if (res.toolCalls.length > 0) {
                messages.push({ role: "assistant", text: res.text, toolCalls: res.toolCalls });
                for (const tc of res.toolCalls) {
                  signal.throwIfAborted();
                  const out = await executeHarnessTool(ctx, tc.name, tc.arguments);
                  messages.push({
                    role: "tool",
                    toolCallId: tc.id,
                    name: tc.name,
                    content: out.content,
                    isError: out.isError,
                  });
                }
                continue;
              }

              if (res.text) onEvent({ type: "text", delta: res.text });
              if (req.outputSchema) {
                const structured = parseStructured(undefined, res.text);
                if (structured !== undefined) {
                  nativeSucceeded = true;
                  return withUsage({ ...base, status: "ok", text: res.text, structured });
                }
                if (turn < MAX_TOOL_TURNS) {
                  messages.push({ role: "assistant", text: res.text });
                  messages.push({
                    role: "user",
                    text: "Your last answer was not valid JSON. Answer with only the JSON object.",
                  });
                  continue;
                }
                throw new ApiAgentError(tr`${label} không trả lời đúng định dạng cần thiết.`);
              }
              nativeSucceeded = true;
              return withUsage({ ...base, status: "ok", text: res.text });
            }

            if (!fallbackToLegacy) {
              throw new ApiAgentError(tr`${label} chưa hoàn thành sau ${MAX_TOOL_TURNS} lượt gọi công cụ.`);
            }
          } catch (nativeErr) {
            let restoredFiles = true;
            if (!nativeSucceeded && checkpoint !== null) {
              try {
                restoredFiles = restoreCopyCheckpoint(req.cwd, checkpoint);
              } catch {
                restoredFiles = false;
              }
            }
            let copyClean = restoredFiles && !ranCheckCommand;
            if (!nativeSucceeded && (ranCheckCommand || !restoredFiles)) {
              try {
                copyClean = Boolean(
                  await opts.onTaintedFailure?.({
                    cwd: req.cwd,
                    restoredFiles,
                    ranCommand: ranCheckCommand,
                    hadPriorChanges,
                  }),
                );
              } catch {
                copyClean = false;
              }
            }
            if (!copyClean) {
              const failure = describeFailure(nativeErr, label, opts.provider, url);
              const safeMsg = /nên app không ghi gì/.test(failure.message)
                ? tr`${label} bị lỗi.`
                : failure.message;
              throw new ApiAgentError(safeMsg, "other", true);
            }
            throw nativeErr;
          }
        }

        const systemPrompt = [
          req.instructions,
          READ_RULES,
          ...(req.access === "edit" ? [EDIT_RULES] : []),
          ...(req.outputSchema
            ? [`Answer with only one JSON object that matches this JSON schema:\n${JSON.stringify(req.outputSchema)}`]
            : []),
        ].join("\n\n");
        const tooLarge = () => new ApiAgentError(tr`Bước này quá lớn với ${label}. Hãy thử yêu cầu nhỏ hơn.`);
        const fixed = systemPrompt.length + req.prompt.length;
        if (fixed > budget * 0.9) throw tooLarge();

        const files = (await listProjectFiles(req.cwd)).filter((f) => !isSecretFile(f)).sort();
        const view = new ProjectView(req.cwd, files, budget - fixed);
        for (const file of pickInitialFiles(files, req.prompt)) view.add(file);

        const ask = async (note: string): Promise<{ text: string; ended: AiFinishReason }> => {
          const userPrompt = [req.prompt, view.render(), ...(note ? [note] : [])].join("\n\n");
          if (systemPrompt.length + userPrompt.length > budget) throw tooLarge();
          let finish: AiFinishReason = "unknown";
          const text = await streamAiGeneration({
            provider: opts.provider,
            apiKey,
            model: req.model,
            customBaseUrl: url,
            systemPrompt,
            userPrompt,
            images: req.images,
            effort: req.effort,
            fetchImpl,
            signal,
            onToken: (delta) => onEvent({ type: "text", delta }),
            onThinking: (delta) => onEvent({ type: "thinking", delta }),
            onUsage: (u) => {
              addUsage(u);
            },
            onFinish: (reason) => {
              finish = reason;
            },
          });
          // Assigned in a callback, which TypeScript does not follow.
          const ended = finish as AiFinishReason;
          if (ended === "length") {
            throw new ApiAgentError(
              tr`${label} hết chỗ trước khi trả lời xong nên app không ghi gì. Hãy thử yêu cầu nhỏ hơn.`,
            );
          }
          if (ended === "refused") throw new ApiAgentError(tr`${label} từ chối yêu cầu này.`);
          if (opts.provider === "custom") {
            const chars = systemPrompt.length + userPrompt.length + text.length;
            await assertOllamaContext(url, req.model, chars, fetchImpl);
          }
          return { text, ended };
        };

        let note = "";
        let reminded = false;
        for (let request = 1; ; request++) {
          const last = request === MAX_REQUESTS;
          if (last) note += "\nNo more files can be sent. Give your final answer now.";
          const { text, ended } = await ask(note.trim());
          signal.throwIfAborted();
          note = "";

          const edits: FileEdits =
            req.access === "edit" ? parseEdits(text) : { writes: new Map(), deletes: [], prose: text };
          const wanted = [...edits.prose.matchAll(READ_TAG)].map((m) => cleanPath(m[1]));
          if (edits.writes.size + edits.deletes.length > 0 && ended !== "stop") {
            throw new ApiAgentError(
              tr`Câu trả lời của ${label} bị ngắt giữa chừng nên app không ghi gì. Hãy thử lại.`,
            );
          }
          // A file may only be replaced by a model that has seen all of it.
          const touched = [...edits.writes.keys(), ...edits.deletes];
          touched.forEach(assertWritable);
          const hidden = touched.filter((f) => !view.has(f) && fs.existsSync(path.join(req.cwd, f)));
          if (hidden.length > 0) {
            throw new ApiAgentError(
              tr`${label} định sửa ${hidden.join(", ")}, tệp có sẵn mà app không cho xem, nên app không ghi gì.`,
            );
          }
          const unseen = [...edits.writes.keys()].filter((f) => view.has(f) && !view.shows(f));
          if (!last && (wanted.length > 0 || unseen.length > 0)) {
            for (const file of [...wanted, ...unseen]) {
              if (view.add(file)) onEvent({ type: "tool", name: "Read", target: file });
            }
            if (unseen.length > 0) {
              note = `You changed ${unseen.join(", ")} without having seen it. Nothing was written yet. Answer again.`;
            }
            continue;
          }
          if (unseen.length > 0) {
            throw new ApiAgentError(
              tr`${label} định thay ${unseen.join(", ")} khi chưa đọc tệp, nên app không ghi gì.`,
            );
          }

          if (req.outputSchema) {
            const structured = parseStructured(undefined, text);
            if (structured !== undefined) return withUsage({ ...base, status: "ok", text, structured });
            if (last || reminded) {
              throw new ApiAgentError(tr`${label} không trả lời đúng định dạng cần thiết.`);
            }
            reminded = true;
            note = "Your last answer was not valid JSON. Answer with only the JSON object.";
            continue;
          }

          if (req.access === "edit") {
            if (edits.writes.size + edits.deletes.length === 0 && !last && !reminded) {
              reminded = true;
              note = "Your last answer had no <vibe-file> block, so no file was changed. Output the changed files.";
              continue;
            }
            for (const target of applyEdits(req.cwd, edits)) onEvent({ type: "tool", name: "Write", target });
            return withUsage({ ...base, status: "ok", text: edits.prose });
          }
          return withUsage({ ...base, status: "ok", text });
        }
      } catch (err) {
        const tainted = err instanceof ApiAgentError && err.taintedCopy ? { taintedCopy: true } : {};
        if (req.signal.aborted) return withUsage({ ...base, ...tainted, status: "cancelled", text: "" });
        if (timeout.aborted) {
          return withUsage({
            ...base,
            ...tainted,
            status: "timeout",
            text: "",
            errorMessage: tr`${label} chưa làm xong sau ${Math.round(req.timeoutMs / 60_000)} phút.`,
          });
        }
        const failure = describeFailure(err, label, opts.provider, url);
        return withUsage({
          ...base,
          ...tainted,
          status: "failed",
          text: "",
          errorKind: failure.kind,
          errorMessage: failure.message,
        });
      }
    },
  };
}
