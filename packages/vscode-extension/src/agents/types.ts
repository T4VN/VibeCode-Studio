import type { AiEffort, AiImage } from "@vibecode/studio-ui";

/** Agents that are spoken to over the Agent Client Protocol. "acp" is one that the user names. */
export type AcpAgentId = "grok" | "opencode" | "kiro" | "copilot" | "acp";
export type CliAgentId = "claude-code" | "codex" | "antigravity" | AcpAgentId;

export const CLI_AGENT_IDS: readonly CliAgentId[] = ["claude-code", "codex", "antigravity", "grok", "opencode", "kiro", "copilot", "acp"];

export const isAcpAgentId = (id: unknown): id is AcpAgentId =>
  id === "grok" || id === "opencode" || id === "kiro" || id === "copilot" || id === "acp";

export function isCliAgentId(value: unknown): value is CliAgentId {
  return CLI_AGENT_IDS.includes(value as CliAgentId);
}

/** Providers used with the user's own API key, or a server such as Ollama. */
export const API_AGENT_LABELS = {
  "api-gemini": "Gemini (API key)",
  "api-openai": "OpenAI (API key)",
  "api-claude": "Claude (API key)",
  "api-custom": "ZCode / Ollama / Custom",
} as const;

export type ApiAgentId = keyof typeof API_AGENT_LABELS;

export const API_AGENT_IDS = Object.keys(API_AGENT_LABELS) as readonly ApiAgentId[];

export function isApiAgentId(value: unknown): value is ApiAgentId {
  return API_AGENT_IDS.includes(value as ApiAgentId);
}

export type AgentId = CliAgentId | ApiAgentId;

export const isAgentId = (value: unknown): value is AgentId => isCliAgentId(value) || isApiAgentId(value);

/** There is deliberately no "full access" level. */
export type AgentAccess = "read" | "edit";

export interface AgentRunRequest {
  readonly cwd: string;
  readonly access: AgentAccess;
  readonly instructions: string;
  readonly prompt: string;
  /** Empty = the agent's own default model. */
  readonly model?: string;
  /** Empty = the agent's own default. */
  readonly effort?: AiEffort;
  readonly images?: readonly AiImage[];
  readonly resumeSessionId?: string;
  readonly outputSchema?: object;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

export type AgentEvent =
  | { readonly type: "text"; readonly delta: string }
  | { readonly type: "tool"; readonly name: string; readonly target?: string };

export type AgentErrorKind =
  | "not-installed"
  | "not-signed-in"
  | "quota"
  | "unsupported-version"
  | "unavailable"
  | "other";

export interface AgentUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number;
  readonly local?: boolean;
}

export interface AgentResult {
  readonly status: "ok" | "failed" | "cancelled" | "timeout";
  readonly text: string;
  readonly structured?: unknown;
  readonly sessionId?: string;
  readonly deniedTools: readonly string[];
  readonly usage?: AgentUsage;
  readonly costUsd?: number;
  readonly errorKind?: AgentErrorKind;
  readonly errorMessage?: string;
  /** True when a failed edit run could not guarantee that its workspace copy was restored cleanly. */
  readonly taintedCopy?: boolean;
}

export interface AgentBackend {
  readonly id: AgentId;
  readonly label: string;
  /**
   * True when the CLI's read-only mode is not documented to block every write,
   * so even read-only runs must happen in a temporary copy.
   */
  readonly isolateReads: boolean;
  /** Set when the agent can take much less text than a CLI. */
  readonly maxPromptChars?: number;
  run(req: AgentRunRequest, onEvent: (event: AgentEvent) => void): Promise<AgentResult>;
}
