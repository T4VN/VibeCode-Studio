import { tr, type AiEffort, type AiImage } from "@vibecode/studio-ui";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAcpBackend } from "./acp-backend.ts";
import { captureCopyCheckpoint, restoreCopyCheckpoint, type CopyCheckpoint } from "./api-backend.ts";
import { CLI_INFO } from "./cli-locator.ts";
import { JsonLineReader, runProcess } from "./cli-process.ts";
import {
  isIsolatedWorkspaceCopy,
  isSingleUnchainedCommand,
  readPackageScriptsSnapshot,
  scrubHarnessOutput,
  snapshotWorkspacePackageJsonFingerprints,
} from "./harness-tools.ts";
import { filterMcpGrantsForTurn, isMcpToolReadOnly, listMcpTools } from "./mcp-client.ts";
import { isAcpAgentId } from "./types.ts";
import { SECRET_FILE_GLOBS } from "./workspace-copy.ts";
import type {
  AcpAgentId,
  AgentBackend,
  AgentErrorKind,
  AgentEvent,
  AgentMcpServerGrant,
  AgentResult,
  AgentRunRequest,
  AgentUsage,
  CliAgentId,
} from "./types.ts";

type Json = Record<string, unknown>;

const obj = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" ? value : 0);

interface Outcome {
  readonly ok: boolean;
  readonly text: string;
  readonly structured?: unknown;
  readonly error?: string;
  readonly errorKind?: AgentErrorKind;
}

/** Collects what one CLI prints. `outcome` stays null until the CLI reports how the run ended. */
interface Transcript {
  sessionId?: string;
  usage?: AgentUsage;
  outcome: Outcome | null;
  readonly denied: Set<string>;
}

interface CliRuntimeOptions {
  /** Temp MCP config file written in os.tmpdir() outside WorkspaceCopy (mode 0o600). */
  readonly mcpConfigFile?: string | null;
  /** Exact verified read-only MCP tool names (`mcp__<safeId>__<tool>`) auto-allowed for Claude Code. */
  readonly allowedMcpToolNames?: readonly string[];
  /** Non-read-only or unverified MCP tool patterns explicitly added to `permissions.deny`. */
  readonly deniedMcpToolNames?: readonly string[];
  /** Exact pre-verified commands allowed inside an isolated WorkspaceCopy under "approved-scripts". */
  readonly approvedBashCommands?: readonly string[];
}

interface CliAdapter {
  readonly isolateReads: boolean;
  /** True when images go through files instead of the input. */
  readonly imageFiles: boolean;
  /** `schemaFile` is set when the request has an output schema. */
  buildArgs(
    req: AgentRunRequest,
    schemaFile: string | null,
    imagePaths: readonly string[],
    runtime?: CliRuntimeOptions,
  ): string[];
  buildStdin(req: AgentRunRequest, imagePaths: readonly string[]): string;
  handle(event: Json, transcript: Transcript, emit: (event: AgentEvent) => void): void;
}

const plainPrompt = (req: AgentRunRequest): string => `${req.instructions}\n\n${req.prompt}`;

/** Puts images next to the project files, for an agent that can only open them from there. */
export function saveImages(images: readonly AiImage[], cwd: string): { readonly paths: string[]; remove(): void } {
  const dir = path.join(cwd, `vibecode-images-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(dir);
  const paths = images.map((image, i) => {
    const file = path.join(dir, `image-${i + 1}.${image.mimeType.slice("image/".length)}`);
    fs.writeFileSync(file, Buffer.from(image.data, "base64"));
    return file;
  });
  return { paths, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const MAX_LISTED_FILES = 300;

/** Names of the files in a folder, for an agent that has no tool of its own to list them. */
export function listFiles(root: string): string {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (found.length > MAX_LISTED_FILES) return;
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isFile()) found.push(rel);
      else if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") walk(rel);
    }
  };
  walk("");
  return found.length > MAX_LISTED_FILES
    ? `${found.slice(0, MAX_LISTED_FILES).join("\n")}\n(and more)`
    : found.join("\n");
}

const secretReadRules = (): string[] => SECRET_FILE_GLOBS.map((glob) => `Read(**/${glob})`);

const dangerousBashDenyRules = (): string[] => [
  ...SECRET_FILE_GLOBS.map((glob) => `Bash(*${glob}*)`),
  "Edit(package.json)",
  "Write(package.json)",
  "Edit(**/package.json)",
  "Write(**/package.json)",
  "Bash(sudo *)",
  "Bash(su *)",
  "Bash(git push*)",
  "Bash(cf deploy*)",
  "Bash(wrangler deploy*)",
  "Bash(vercel deploy*)",
  "Bash(netlify deploy*)",
  "Bash(npm publish*)",
];

export function resolveApprovedCliCommands(req: AgentRunRequest): string[] {
  if (req.disableTools) return [];
  if (req.access !== "edit" || req.commandPolicy?.mode !== "approved-scripts") return [];
  if (!isIsolatedWorkspaceCopy(req.cwd)) return [];
  if (readPackageScriptsSnapshot(req.cwd) !== req.commandPolicy.approvedScripts) return [];
  const approvedManifests = req.commandPolicy.approvedManifests;
  const currentManifests = snapshotWorkspacePackageJsonFingerprints(req.cwd);
  if (typeof approvedManifests !== "string" || currentManifests === null || currentManifests !== approvedManifests) {
    return [];
  }
  return req.commandPolicy.approvedCommands
    .map((c) => c.trim())
    .filter((c) => isSingleUnchainedCommand(c));
}

const SAFE_CLAUDE_MCP_PART_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Discovers tools per granted MCP server for non-interactive Claude Code runs and auto-allows ONLY
 * individual verified read-only tool names (`mcp__<safeId>__<tool.name>`). Non-read-only tools are
 * placed in `deniedToolNames`, and failed discovery fails closed (`0` allowed tools for that server).
 */
export async function discoverClaudeReadOnlyMcpTools(
  grants: readonly AgentMcpServerGrant[],
  signal: AbortSignal,
  discoverImpl: typeof listMcpTools = listMcpTools,
): Promise<{
  readonly activeGrants: readonly AgentMcpServerGrant[];
  readonly allowedToolNames: readonly string[];
  readonly deniedToolNames: readonly string[];
}> {
  const activeGrants: AgentMcpServerGrant[] = [];
  const allowedToolNames: string[] = [];
  const deniedToolNames: string[] = [];

  for (const grant of grants) {
    if (signal.aborted) break;
    const safeId = grant.config.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!SAFE_CLAUDE_MCP_PART_RE.test(safeId)) continue;
    try {
      const tools = await discoverImpl(grant.config, grant.token, {
        signal,
        timeoutMs: 4_000,
      });
      const serverAllowed: string[] = [];
      for (const tool of tools) {
        if (!SAFE_CLAUDE_MCP_PART_RE.test(tool.name)) continue;
        const qualified = `mcp__${safeId}__${tool.name}`;
        if (isMcpToolReadOnly(tool, grant.config)) {
          serverAllowed.push(qualified);
        } else {
          deniedToolNames.push(qualified);
        }
      }
      if (serverAllowed.length > 0) {
        activeGrants.push(grant);
        allowedToolNames.push(...serverAllowed);
      } else {
        deniedToolNames.push(`mcp__${safeId}__*`);
      }
    } catch {
      // Fail closed if discovery fails: 0 tools auto-allowed for this server.
      deniedToolNames.push(`mcp__${safeId}__*`);
    }
  }

  return { activeGrants, allowedToolNames, deniedToolNames };
}

export function buildClaudeMcpConfigJson(grants: readonly AgentMcpServerGrant[]): string {
  const mcpServers: Record<string, { type: "http"; url: string; headers?: Record<string, string> }> = {};
  for (const { config, token } of grants) {
    const safeId = config.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    mcpServers[safeId] = {
      type: "http",
      url: config.url,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    };
  }
  return JSON.stringify({ mcpServers });
}

/** Codex and Antigravity call the highest level that all their models know "xhigh". */
const effortName = (effort: AiEffort): string => (effort === "max" ? "xhigh" : effort);

const claudeCode: CliAdapter = {
  isolateReads: false,
  imageFiles: false,
  buildArgs(req, _schemaFile, _imagePaths, runtime) {
    const bashCommands = req.disableTools ? [] : (runtime?.approvedBashCommands ?? []);
    const mcpToolNames = req.disableTools ? [] : (runtime?.allowedMcpToolNames ?? []);
    const deniedMcpToolNames = runtime?.deniedMcpToolNames ?? [];
    const baseTools = req.disableTools
      ? []
      : req.access === "edit"
        ? ["Read", "Grep", "Glob", "Edit", "Write"]
        : ["Read", "Grep", "Glob"];
    if (bashCommands.length > 0) baseTools.push("Bash");
    const allowedExtraTools = [
      ...mcpToolNames,
      ...bashCommands.map((cmd) => `Bash(${cmd})`),
    ];
    const denyRules = [
      ...secretReadRules(),
      ...deniedMcpToolNames,
      ...(bashCommands.length > 0 ? dangerousBashDenyRules() : []),
    ];
    return [
      "-p",
      ...(req.images?.length ? ["--input-format", "stream-json"] : []),
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      // No hooks or MCP servers from the opened project.
      "--restricted",
      "--strict-mcp-config",
      ...(!req.disableTools && runtime?.mcpConfigFile ? ["--mcp-config", runtime.mcpConfigFile] : []),
      "--tools", baseTools.join(","),
      ...(allowedExtraTools.length > 0 ? ["--allowedTools", ...allowedExtraTools] : []),
      "--settings", JSON.stringify({ permissions: { deny: denyRules } }),
      "--permission-prompts", "none",
      ...(!req.disableTools && req.access === "edit" ? ["--permission-mode", "acceptEdits"] : []),
      ...(req.model ? ["--model", req.model] : []),
      ...(req.effort ? ["--effort", req.effort] : []),
      ...(req.resumeSessionId ? ["--resume", req.resumeSessionId] : []),
      ...(req.outputSchema ? ["--json-schema", JSON.stringify(req.outputSchema)] : []),
    ];
  },
  buildStdin(req) {
    if (!req.images?.length) return plainPrompt(req);
    const content = [
      ...req.images.map((image) => ({
        type: "image",
        source: { type: "base64", media_type: image.mimeType, data: image.data },
      })),
      { type: "text", text: plainPrompt(req) },
    ];
    return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
  },
  handle(event, transcript, emit) {
    if (typeof event.session_id === "string") transcript.sessionId = event.session_id;
    if (event.type === "stream_event") {
      const delta = obj(obj(event.event).delta);
      if (delta.type === "text_delta") emit({ type: "text", delta: str(delta.text) });
      else if (delta.type === "thinking_delta" && str(delta.thinking)) {
        emit({ type: "thinking", delta: str(delta.thinking) });
      }
      return;
    }
    if (event.type === "assistant") {
      for (const block of list(obj(event.message).content).map(obj)) {
        if (block.type !== "tool_use" || block.name === "StructuredOutput") continue;
        const input = obj(block.input);
        emit({
          type: "tool",
          name: str(block.name),
          target: str(input.file_path) || str(input.pattern) || str(input.path) || undefined,
        });
      }
      return;
    }
    if (event.type === "result") {
      for (const denial of list(event.permission_denials).map(obj)) {
        transcript.denied.add(str(denial.tool_name) || "tool");
      }
      const usage = obj(event.usage);
      transcript.usage = {
        inputTokens:
          num(usage.input_tokens) +
          num(usage.cache_read_input_tokens) +
          num(usage.cache_creation_input_tokens),
        outputTokens: num(usage.output_tokens),
      };
      // A failed sign-in still has subtype "success", so `is_error` has to be checked too.
      const ok = event.subtype === "success" && event.is_error !== true;
      const text = str(event.result);
      transcript.outcome = {
        ok,
        text,
        structured: event.structured_output,
        error: ok ? undefined : text || list(event.errors).join("\n") || str(event.subtype),
        errorKind: event.api_error === "no_credential" ? "not-signed-in" : undefined,
      };
    }
  },
};

const codex: CliAdapter = {
  // Its read-only sandbox can open every file, so it gets a copy without the secret ones.
  isolateReads: true,
  imageFiles: true,
  buildArgs(req, schemaFile, imagePaths) {
    return [
      "exec",
      "--json",
      "--color", "never",
      "--skip-git-repo-check",
      "--sandbox", req.access === "edit" ? "workspace-write" : "read-only",
      "-C", req.cwd,
      ...(req.model ? ["--model", req.model] : []),
      ...(req.effort ? ["-c", `model_reasoning_effort=${effortName(req.effort)}`] : []),
      ...(schemaFile ? ["--output-schema", schemaFile] : []),
      ...(req.resumeSessionId ? ["resume", req.resumeSessionId] : []),
      // Written with "=", because the option would take the words after it as more images.
      ...imagePaths.map((file) => `--image=${file}`),
      "-",
    ];
  },
  buildStdin: (req) => plainPrompt(req),
  handle(event, transcript, emit) {
    const item = obj(event.item);
    switch (event.type) {
      case "thread.started":
        transcript.sessionId = str(event.thread_id) || undefined;
        break;
      case "item.started":
        if (item.type === "command_execution") {
          emit({ type: "tool", name: "Command", target: str(item.command) });
        }
        break;
      case "item.completed":
        if (item.type === "agent_message") {
          // Codex sends whole messages. The last one is its answer.
          const text = str(item.text);
          emit({ type: "text", delta: `${text}\n\n` });
          lastCodexMessage.set(transcript, text);
        } else if (item.type === "reasoning") {
          const thought =
            str(item.text) ||
            list(item.summary)
              .map((s) => str(obj(s).text))
              .filter(Boolean)
              .join("\n");
          if (thought) emit({ type: "thinking", delta: thought });
        } else if (item.type === "file_change") {
          for (const change of list(item.changes).map(obj)) {
            emit({ type: "tool", name: "Edit", target: str(change.path) });
          }
        } else if (item.type === "command_execution" && item.status === "declined") {
          transcript.denied.add(str(item.command) || "command");
        }
        break;
      case "turn.completed": {
        const usage = obj(event.usage);
        transcript.usage = {
          inputTokens: num(usage.input_tokens),
          outputTokens: num(usage.output_tokens),
        };
        transcript.outcome = { ok: true, text: lastCodexMessage.get(transcript) ?? "" };
        break;
      }
      case "turn.failed":
        transcript.outcome = { ok: false, text: "", error: str(obj(event.error).message) };
        break;
    }
  },
};
const lastCodexMessage = new WeakMap<Transcript, string>();

/** The text of the step that Antigravity is on. Earlier steps only say what it is about to read. */
const lastAntigravityStep = new WeakMap<Transcript, { index: unknown; text: string }>();

function antigravityAnswer(transcript: Transcript, response: string): string {
  const last = lastAntigravityStep.get(transcript)?.text ?? "";
  // A proposed file can come before the closing words, and must not get lost.
  const complete = last.trim() && response.includes(last.trim()) && (last.includes("<vibe-file") || !response.includes("<vibe-file"));
  // It links to files by their full path, which is the temporary copy.
  return (complete ? last : response).replace(/\[([^\]\n]+)\]\(file:\/\/[^)\n]*\)/g, "$1");
}

const antigravity: CliAdapter = {
  isolateReads: true,
  imageFiles: true,
  buildArgs(req, schemaFile) {
    return [
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      // Not "plan" for reading: that mode writes a plan document in place of an answer.
      ...(req.access === "edit" ? ["--mode=accept-edits"] : []),
      "--print-timeout", `${Math.ceil(req.timeoutMs / 1000)}s`,
      ...(req.model ? ["--model", req.model] : []),
      // Its models have the level in their name, and a chosen model counts more than the general setting.
      ...(req.effort && !/-(none|low|medium|high|xhigh|max)$/.test(req.model ?? "") ? ["--effort", effortName(req.effort)] : []),
      ...(req.resumeSessionId ? ["--conversation", req.resumeSessionId] : []),
      ...(schemaFile ? ["--json-schema", schemaFile] : []),
    ];
  },
  buildStdin(req, imagePaths) {
    // It lists files with shell commands. Those are blocked, and a blocked one ends the run without an answer.
    const files = req.disableTools ? "" : listFiles(req.cwd);
    const rules = [
      files
        ? "Shell commands and files outside this folder are blocked, and trying one ends this task without an answer. Use only your tools for files. Do not start subagents."
        : "Everything you need is in this message. Do not use any tool.",
      !req.disableTools && req.access === "edit"
        ? ""
        : "This is a read-only task: do not edit files and do not write a plan document. Give the whole answer in your final reply.",
      files ? `Files in this folder:\n${files}` : "",
      imagePaths.length
        ? `The user attached these images. Open them with your tool for viewing files first:\n${imagePaths.join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    return `${JSON.stringify({ event: "user", message: { content: `${rules}\n\n${plainPrompt(req)}` } })}\n`;
  },
  handle(event, transcript, emit) {
    if (event.event === "init") {
      transcript.sessionId = str(event.conversation_id) || undefined;
    } else if (event.event === "step_update") {
      const step = obj(event.step_update);
      const thoughtDelta = str(step.thought_delta) || str(step.thinking_delta);
      if (thoughtDelta) emit({ type: "thinking", delta: thoughtDelta });
      if (step.text_delta) {
        const delta = str(step.text_delta);
        emit({ type: "text", delta });
        const last = lastAntigravityStep.get(transcript);
        const sameStep = last && last.index === step.step_index;
        if (sameStep || delta.trim()) {
          lastAntigravityStep.set(transcript, { index: step.step_index, text: (sameStep ? last.text : "") + delta });
        }
      }
      const tool = obj(step.tool_info);
      const name = str(step.tool_name) || str(tool.name);
      if (name && step.state === "ACTIVE") emit({ type: "tool", name, target: str(obj(tool.parameters).Path) || undefined });
      const error = obj(tool.error);
      if (/permission|denied/i.test(`${str(error.type)} ${str(error.message)}`)) {
        transcript.denied.add(name || "tool");
      }
    } else if (event.event === "result") {
      const result = obj(event.result);
      const usage = obj(result.usage);
      transcript.sessionId = str(result.conversation_id) || transcript.sessionId;
      transcript.usage = {
        inputTokens: num(usage.input_tokens),
        outputTokens: num(usage.output_tokens),
      };
      const ok = result.status === "SUCCESS";
      transcript.outcome = {
        ok,
        text: antigravityAnswer(transcript, str(result.response)),
        structured: result.structured_output,
        error: ok ? undefined : str(result.error) || str(obj(result.error).message) || str(result.status),
      };
    }
  },
};

const ADAPTERS: Readonly<Record<Exclude<CliAgentId, AcpAgentId>, CliAdapter>> = {
  "claude-code": claudeCode,
  codex,
  antigravity,
};

export function classifyAgentError(message: string): AgentErrorKind {
  if (
    /not logged in|not signed in|\/login|log ?in again|authentication[ _](required|failed)|unauthori[sz]ed|\b401\b/i.test(
      message,
    )
  ) {
    return "not-signed-in";
  }
  if (
    /usage limit|rate.?limit|hit your .*limit|quota|resource_exhausted|too many requests|\b429\b/i.test(message)
  ) {
    return "quota";
  }
  if (/unknown (option|flag|argument)|unexpected argument|flag provided but not defined|unrecognized (option|subcommand)/i.test(message)) {
    return "unsupported-version";
  }
  return "other";
}

export function parseStructured(value: unknown, text: string): unknown {
  if (value !== undefined && value !== null) return value;
  // Models without real structured output often add a fence or a sentence around the JSON.
  for (const json of [text, text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)]) {
    try {
      return JSON.parse(json) as unknown;
    } catch {
      // Try the next form.
    }
  }
  return undefined;
}

export function insideFolder(folder: string, target: string): string {
  if (!path.isAbsolute(target)) return target;
  const folders = [folder];
  try {
    // A program reports the real path, but the temporary folder on a Mac is reached through a link.
    folders.push(fs.realpathSync.native(folder));
  } catch {
    // The folder is gone: compare with the given path only.
  }
  for (const from of folders) {
    const relative = path.relative(from, target);
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.replaceAll("\\", "/");
  }
  return target;
}

export function createCliBackend(
  id: CliAgentId,
  locate: () => string | null,
  /** For tests: arguments placed before the CLI's own, e.g. the path of a fake CLI script. */
  leadingArgs: readonly string[] = [],
): AgentBackend {
  const { label } = CLI_INFO[id];
  if (isAcpAgentId(id)) return createAcpBackend(id, label, locate, leadingArgs);
  const adapter = ADAPTERS[id];
  return {
    id,
    label,
    isolateReads: adapter.isolateReads,
    async run(req, onEvent): Promise<AgentResult> {
      const command = locate();
      if (!command) {
        return {
          status: "failed",
          text: "",
          deniedTools: [],
          errorKind: "not-installed",
          errorMessage: tr`Chưa cài ${label}.`,
        };
      }

      // Schemas and temporary read-only MCP configs go through an isolated OS temp folder outside WorkspaceCopy.
      const candidateReadMcpGrants =
        id === "claude-code" && !req.disableTools
          ? filterMcpGrantsForTurn(req.mcpServers, req.access, { canPromptPerCall: false })
          : [];
      const discoveredMcp =
        candidateReadMcpGrants.length > 0
          ? await discoverClaudeReadOnlyMcpTools(candidateReadMcpGrants, req.signal)
          : { activeGrants: [], allowedToolNames: [], deniedToolNames: [] };
      if (req.signal.aborted) {
        return {
          status: "cancelled",
          text: "",
          deniedTools: [],
        };
      }
      const cliReadMcpGrants = discoveredMcp.activeGrants;
      const approvedBashCommands = id === "claude-code" && !req.disableTools ? resolveApprovedCliCommands(req) : [];
      const needsTempDir = Boolean(req.outputSchema) || cliReadMcpGrants.length > 0;
      const tempDir = needsTempDir
        ? fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-agent-"), )
        : null;
      if (tempDir) {
        try {
          fs.chmodSync(tempDir, 0o700);
        } catch {
          // Windows ignores POSIX mode bits; user-profile %TEMP% ACLs apply.
        }
      }
      let images: ReturnType<typeof saveImages> | null = null;
      let checkpoint: CopyCheckpoint | null = null;
      if (approvedBashCommands.length > 0) {
        try {
          checkpoint = captureCopyCheckpoint(req.cwd);
        } catch {
          checkpoint = null;
        }
      }
      try {
        if (adapter.imageFiles && req.images?.length) {
          // Codex gets the paths as arguments, so they can stay out of the project it reads.
          images = saveImages(req.images, adapter.isolateReads ? req.cwd : os.tmpdir());
        }
        const imagePaths = images?.paths ?? [];
        const schemaFile = tempDir && req.outputSchema ? path.join(tempDir, "schema.json") : null;
        if (schemaFile) fs.writeFileSync(schemaFile, JSON.stringify(req.outputSchema), { mode: 0o600 });
        const mcpConfigFile = tempDir && cliReadMcpGrants.length > 0 ? path.join(tempDir, "mcp.json") : null;
        if (mcpConfigFile) {
          fs.writeFileSync(mcpConfigFile, buildClaudeMcpConfigJson(cliReadMcpGrants), { mode: 0o600 });
        }
        const runtime: CliRuntimeOptions = {
          mcpConfigFile,
          allowedMcpToolNames: discoveredMcp.allowedToolNames,
          deniedMcpToolNames: discoveredMcp.deniedToolNames,
          approvedBashCommands,
        };

        const transcript: Transcript = { outcome: null, denied: new Set() };
        // The folder is often a temporary copy with a long path. Only the part inside it means something.
        const emit = (event: AgentEvent): void =>
          onEvent(
            event.type === "tool" && event.target
              ? { ...event, target: scrubHarnessOutput(insideFolder(req.cwd, event.target)) }
              : event,
          );
        const reader = new JsonLineReader((event) => adapter.handle(event, transcript, emit));
        const ended = await runProcess({
          command,
          args: [...leadingArgs, ...adapter.buildArgs(req, schemaFile, imagePaths, runtime)],
          cwd: req.cwd,
          stdin: adapter.buildStdin(req, imagePaths),
          timeoutMs: req.timeoutMs,
          signal: req.signal,
          onStdout: (chunk) => reader.push(chunk),
        });
        reader.end();

        const rollbackOnFailure = (): boolean => {
          if (approvedBashCommands.length === 0) return false;
          if (!checkpoint) return true;
          try {
            restoreCopyCheckpoint(req.cwd, checkpoint);
          } catch {
            // Tainted regardless because shell commands ran.
          }
          return true;
        };

        const { outcome } = transcript;
        const base = {
          text: outcome?.text ?? "",
          sessionId: transcript.sessionId,
          deniedTools: [...transcript.denied],
          usage: transcript.usage,
        };
        if (ended.ending === "cancelled" || ended.ending === "timeout") {
          const tainted = rollbackOnFailure();
          return {
            ...base,
            ...(tainted ? { taintedCopy: true as const } : {}),
            status: ended.ending,
            errorMessage:
              ended.ending === "timeout"
                ? tr`${label} chưa làm xong sau ${Math.round(req.timeoutMs / 60_000)} phút.`
                : undefined,
          };
        }

        const fail = (errorMessage: string, errorKind?: AgentErrorKind): AgentResult => {
          const tainted = rollbackOnFailure();
          const safeMessage = scrubHarnessOutput(errorMessage);
          return {
            ...base,
            ...(tainted ? { taintedCopy: true as const } : {}),
            status: "failed",
            errorMessage: safeMessage,
            errorKind: errorKind ?? classifyAgentError(safeMessage),
          };
        };
        if (!outcome) {
          // Exit code 0 is not enough: without a final event we cannot tell what happened.
          const detail = ended.stderr.trim().slice(-1_500);
          return ended.exitCode === 0
            ? fail(
                tr`${label} kết thúc mà không trả kết quả. Hãy thử cập nhật.`,
                "unsupported-version",
              )
            : fail(detail || tr`${label} dừng với mã lỗi ${ended.exitCode}.`);
        }
        if (!outcome.ok) {
          return fail(outcome.error || tr`${label} báo lỗi.`, outcome.errorKind);
        }
        if (!req.outputSchema) {
          return outcome.text.trim() || req.access === "edit"
            ? { ...base, status: "ok" }
            : fail(tr`${label} không trả lời gì. Hãy gửi lại, hoặc chọn AI khác.`);
        }
        const structured = parseStructured(outcome.structured, outcome.text);
        return structured === undefined
          ? fail(tr`${label} không trả lời đúng định dạng cần thiết.`)
          : { ...base, status: "ok", structured };
      } finally {
        images?.remove();
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
  };
}
