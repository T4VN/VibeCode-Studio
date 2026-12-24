import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLI_INFO } from "./cli-locator.ts";
import { JsonLineReader, runProcess } from "./cli-process.ts";
import type {
  AgentBackend,
  AgentErrorKind,
  AgentEvent,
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

interface CliAdapter {
  readonly isolateReads: boolean;
  /** `schemaFile` is set when the request has an output schema. */
  buildArgs(req: AgentRunRequest, schemaFile: string | null): string[];
  buildStdin(prompt: string): string;
  handle(event: Json, transcript: Transcript, emit: (event: AgentEvent) => void): void;
}

const SECRET_READ_RULES = ["Read(**/.env)", "Read(**/.env.*)", "Read(**/*.pem)", "Read(**/*.key)"];

const claudeCode: CliAdapter = {
  isolateReads: false,
  buildArgs(req) {
    const tools = req.access === "edit" ? "Read,Grep,Glob,Edit,Write" : "Read,Grep,Glob";
    return [
      "-p",
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      // No shell, and no settings, hooks or MCP servers from the opened project.
      "--restricted",
      "--strict-mcp-config",
      "--tools", tools,
      "--settings", JSON.stringify({ permissions: { deny: SECRET_READ_RULES } }),
      "--permission-prompts", "none",
      ...(req.access === "edit" ? ["--permission-mode", "acceptEdits"] : []),
      ...(req.model ? ["--model", req.model] : []),
      ...(req.resumeSessionId ? ["--resume", req.resumeSessionId] : []),
      ...(req.outputSchema ? ["--json-schema", JSON.stringify(req.outputSchema)] : []),
    ];
  },
  buildStdin: (prompt) => prompt,
  handle(event, transcript, emit) {
    if (typeof event.session_id === "string") transcript.sessionId = event.session_id;
    if (event.type === "stream_event") {
      const delta = obj(obj(event.event).delta);
      if (delta.type === "text_delta") emit({ type: "text", delta: str(delta.text) });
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
  isolateReads: false,
  buildArgs(req, schemaFile) {
    return [
      "exec",
      "--json",
      "--color", "never",
      "--skip-git-repo-check",
      "--sandbox", req.access === "edit" ? "workspace-write" : "read-only",
      "-C", req.cwd,
      ...(req.model ? ["--model", req.model] : []),
      ...(schemaFile ? ["--output-schema", schemaFile] : []),
      ...(req.resumeSessionId ? ["resume", req.resumeSessionId] : []),
      "-",
    ];
  },
  buildStdin: (prompt) => prompt,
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

const antigravity: CliAdapter = {
  isolateReads: true,
  buildArgs(req, schemaFile) {
    return [
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      `--mode=${req.access === "edit" ? "accept-edits" : "plan"}`,
      "--print-timeout", `${Math.ceil(req.timeoutMs / 1000)}s`,
      ...(req.model ? ["--model", req.model] : []),
      ...(req.resumeSessionId ? ["--conversation", req.resumeSessionId] : []),
      ...(schemaFile ? ["--json-schema", schemaFile] : []),
    ];
  },
  buildStdin: (prompt) => `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`,
  handle(event, transcript, emit) {
    if (event.event === "init") {
      transcript.sessionId = str(event.conversation_id) || undefined;
    } else if (event.event === "step_update") {
      const step = obj(event.step_update);
      if (step.text_delta) emit({ type: "text", delta: str(step.text_delta) });
      const tool = obj(step.tool_info);
      const name = str(step.tool_name) || str(tool.name);
      if (name && step.state === "ACTIVE") emit({ type: "tool", name });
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
        text: str(result.response),
        structured: result.structured_output,
        error: ok ? undefined : str(result.error) || str(obj(result.error).message) || str(result.status),
      };
    }
  },
};

const ADAPTERS: Readonly<Record<CliAgentId, CliAdapter>> = {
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

export function createCliBackend(
  id: CliAgentId,
  locate: () => string | null,
  /** For tests: arguments placed before the CLI's own, e.g. the path of a fake CLI script. */
  leadingArgs: readonly string[] = [],
): AgentBackend {
  const adapter = ADAPTERS[id];
  const { label } = CLI_INFO[id];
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
          errorMessage: `${label} is not installed.`,
        };
      }

      // Schemas go through a file because quotes on a Windows command line are fragile.
      const tempDir = req.outputSchema
        ? fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-agent-"))
        : null;
      try {
        const schemaFile = tempDir ? path.join(tempDir, "schema.json") : null;
        if (schemaFile) fs.writeFileSync(schemaFile, JSON.stringify(req.outputSchema));

        const transcript: Transcript = { outcome: null, denied: new Set() };
        const reader = new JsonLineReader((event) => adapter.handle(event, transcript, onEvent));
        const ended = await runProcess({
          command,
          args: [...leadingArgs, ...adapter.buildArgs(req, schemaFile)],
          cwd: req.cwd,
          stdin: adapter.buildStdin(`${req.instructions}\n\n${req.prompt}`),
          timeoutMs: req.timeoutMs,
          signal: req.signal,
          onStdout: (chunk) => reader.push(chunk),
        });
        reader.end();

        const { outcome } = transcript;
        const base = {
          text: outcome?.text ?? "",
          sessionId: transcript.sessionId,
          deniedTools: [...transcript.denied],
          usage: transcript.usage,
        };
        if (ended.ending === "cancelled" || ended.ending === "timeout") {
          return {
            ...base,
            status: ended.ending,
            errorMessage:
              ended.ending === "timeout"
                ? `${label} did not finish within ${Math.round(req.timeoutMs / 60_000)} minutes.`
                : undefined,
          };
        }

        const fail = (errorMessage: string, errorKind?: AgentErrorKind): AgentResult => ({
          ...base,
          status: "failed",
          errorMessage,
          errorKind: errorKind ?? classifyAgentError(errorMessage),
        });
        if (!outcome) {
          // Exit code 0 is not enough: without a final event we cannot tell what happened.
          const detail = ended.stderr.trim().slice(-1_500);
          return ended.exitCode === 0
            ? fail(
                `${label} ended without reporting a result. Try updating it.`,
                "unsupported-version",
              )
            : fail(detail || `${label} stopped with exit code ${ended.exitCode}.`);
        }
        if (!outcome.ok) {
          return fail(outcome.error || `${label} reported an error.`, outcome.errorKind);
        }
        if (!req.outputSchema) return { ...base, status: "ok" };
        const structured = parseStructured(outcome.structured, outcome.text);
        return structured === undefined
          ? fail(`${label} did not return the requested structured answer.`)
          : { ...base, status: "ok", structured };
      } finally {
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
  };
}
