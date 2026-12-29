import { tr } from "@vibecode/deployers";
import type { AiProviderId } from "../types.ts";
import {
  AiRequestError,
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  isLocalAiEndpoint,
  splitLeadingThinkBlock,
  type AiEffort,
  type AiFinishReason,
  type AiImage,
  type AiUsage,
} from "./relay.ts";

export interface AiToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface AiToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Record<string, unknown>;
  readonly thoughtSignature?: string;
}

export type AiToolMessage =
  | { readonly role: "user"; readonly text: string; readonly images?: readonly AiImage[] }
  | { readonly role: "assistant"; readonly text: string; readonly toolCalls?: readonly AiToolCall[] }
  | { readonly role: "tool"; readonly toolCallId: string; readonly name: string; readonly content: string; readonly isError?: boolean };

export interface ToolAiRequest {
  readonly provider: AiProviderId;
  readonly apiKey?: string;
  readonly model?: string;
  readonly customBaseUrl?: string;
  readonly systemPrompt: string;
  readonly messages: readonly AiToolMessage[];
  readonly tools: readonly AiToolDefinition[];
  readonly effort?: AiEffort;
  /** Optional callback fired when reasoning / thought text is returned on a tool turn. */
  readonly onThinking?: (chunk: string) => void;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface ToolAiResponse {
  readonly text: string;
  readonly thinking?: string;
  readonly toolCalls: readonly AiToolCall[];
  readonly finishReason: AiFinishReason;
  readonly usage?: AiUsage;
}

const CLAUDE_MAX_OUTPUT_TOKENS = 64_000;

const FINISH_REASONS: Readonly<Record<string, AiFinishReason>> = {
  STOP: "stop",
  MAX_TOKENS: "length",
  SAFETY: "refused",
  PROHIBITED_CONTENT: "refused",
  BLOCKLIST: "refused",
  RECITATION: "refused",
  end_turn: "stop",
  stop_sequence: "stop",
  tool_use: "stop",
  max_tokens: "length",
  model_context_window_exceeded: "length",
  refusal: "refused",
  stop: "stop",
  tool_calls: "stop",
  length: "length",
  content_filter: "refused",
};

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function errorDetail(body: unknown): string {
  const error = (body as { error?: unknown } | null)?.error;
  const message = typeof error === "string" ? error : (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message.slice(0, 300) : "";
}

async function readJsonOrThrow(res: Response, label: string): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && data && typeof data === "object" && !data.error) {
    return data;
  }
  const detail =
    res.status === 401
      ? tr("API key không được chấp nhận.")
      : errorDetail(data);
  throw new AiRequestError(tr`${label} báo lỗi (${res.status}).${detail ? ` ${detail}` : ""}`, res.status);
}

function parseJsonArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Returns true when an error indicates the endpoint or model does not support native tool calling,
 * so the caller can fall back to the legacy text-tag loop.
 */
export function isToolCallingUnsupportedError(err: unknown): boolean {
  if (!(err instanceof AiRequestError)) return false;
  if (err.status !== 400 && err.status !== 404 && err.status !== 422) return false;
  return /does not support tools|tools? (?:is|are) not supported|tool_calls? not supported|unrecognized field.*tools|unknown field.*tools|function calling is not supported/i.test(
    err.message,
  );
}

/**
 * Calls OpenAI, Claude, Gemini, or an OpenAI-compatible custom endpoint with native tool definitions.
 */
export async function callAiWithTools(req: ToolAiRequest): Promise<ToolAiResponse> {
  const fetchFn = req.fetchImpl ?? ((input, init) => fetch(input, init));

  const post = async (
    url: string,
    headers: Record<string, string>,
    body: object,
    shapes: readonly object[],
  ): Promise<Response> => {
    const send = (extra: object) =>
      fetchFn(url, { method: "POST", headers, signal: req.signal, body: JSON.stringify({ ...body, ...extra }) });
    if (shapes.length <= 1) return send(shapes[0] ?? {});
    for (let i = 0; i < shapes.length; i++) {
      const res = await send(shapes[i]);
      if ((res.status !== 400 && res.status !== 422) || i === shapes.length - 1) {
        return res;
      }
    }
    return send({});
  };

  if (req.provider === "gemini") {
    const model = req.model ?? DEFAULT_AI_MODELS.gemini;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const contents: Array<{ role: "user" | "model"; parts: unknown[] }> = [];
    for (const msg of req.messages) {
      if (msg.role === "user") {
        contents.push({
          role: "user",
          parts: [
            ...(msg.images ?? []).map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
            { text: msg.text },
          ],
        });
      } else if (msg.role === "assistant") {
        const parts: unknown[] = [];
        if (msg.text) parts.push({ text: msg.text });
        for (const tc of msg.toolCalls ?? []) {
          parts.push({
            functionCall: { name: tc.name, args: tc.arguments },
            ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
          });
        }
        contents.push({ role: "model", parts });
      } else {
        const responsePart = {
          functionResponse: {
            name: msg.name,
            response: { result: msg.content, isError: Boolean(msg.isError) },
          },
        };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === "user" && prev.parts.every((p) => typeof p === "object" && p !== null && "functionResponse" in p)) {
          prev.parts.push(responsePart);
        } else {
          contents.push({ role: "user", parts: [responsePart] });
        }
      }
    }
    const effortShape = {
      generationConfig: { thinkingConfig: { thinkingLevel: req.effort === "max" ? "HIGH" : req.effort?.toUpperCase() } },
    };
    const res = await post(
      endpoint,
      { "Content-Type": "application/json", "x-goog-api-key": req.apiKey ?? "" },
      {
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents,
        ...(req.tools.length > 0
          ? {
              tools: [
                {
                  functionDeclarations: req.tools.map((t) => ({
                    name: t.name,
                    description: t.description,
                    parameters: t.inputSchema,
                  })),
                },
              ],
            }
          : {}),
      },
      req.effort ? [effortShape, {}] : [{}],
    );
    const data = await readJsonOrThrow(res, "Gemini");
    const candidates = data.candidates as
      | Array<{
          content?: {
            parts?: Array<{
              text?: string;
              thought?: boolean;
              thoughtSignature?: string;
              functionCall?: { name?: string; args?: unknown };
            }>;
          };
          finishReason?: string;
        }>
      | undefined;
    const promptFeedback = data.promptFeedback as { blockReason?: string } | undefined;
    const usageMeta = data.usageMetadata as Record<string, unknown> | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    const thinking = parts.map((p) => (p.thought ? (p.text ?? "") : "")).join("");
    if (thinking) req.onThinking?.(thinking);
    const text = parts.map((p) => (p.thought ? "" : (p.text ?? ""))).join("");
    const toolCalls: AiToolCall[] = [];
    let callIndex = 0;
    for (const part of parts) {
      if (part.functionCall?.name) {
        callIndex++;
        toolCalls.push({
          id: `gemini-call-${callIndex}`,
          name: part.functionCall.name,
          arguments: parseJsonArgs(part.functionCall.args),
          ...(typeof part.thoughtSignature === "string" && part.thoughtSignature
            ? { thoughtSignature: part.thoughtSignature }
            : {}),
        });
      }
    }
    const finishRaw = promptFeedback?.blockReason ? "SAFETY" : candidates?.[0]?.finishReason;
    const finishReason = typeof finishRaw === "string" ? (FINISH_REASONS[finishRaw] ?? "unknown") : "unknown";
    const cached = usageMeta?.cachedContentTokenCount !== undefined ? num(usageMeta.cachedContentTokenCount) : undefined;
    const usage: AiUsage | undefined =
      usageMeta && typeof usageMeta === "object"
        ? {
            inputTokens: num(usageMeta.promptTokenCount),
            outputTokens: num(usageMeta.candidatesTokenCount) + num(usageMeta.thoughtsTokenCount),
            ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
          }
        : undefined;
    return {
      text,
      ...(thinking ? { thinking } : {}),
      toolCalls,
      finishReason,
      usage,
    };
  }

  if (req.provider === "claude") {
    const model = req.model ?? DEFAULT_AI_MODELS.claude;
    const messages: Array<{ role: "user" | "assistant"; content: unknown }> = [];
    for (const msg of req.messages) {
      if (msg.role === "user") {
        const imgs = msg.images ?? [];
        messages.push({
          role: "user",
          content: imgs.length
            ? [
                ...imgs.map((image) => ({
                  type: "image",
                  source: { type: "base64", media_type: image.mimeType, data: image.data },
                })),
                { type: "text", text: msg.text },
              ]
            : msg.text,
        });
      } else if (msg.role === "assistant") {
        const blocks: unknown[] = [];
        if (msg.text) blocks.push({ type: "text", text: msg.text });
        for (const tc of msg.toolCalls ?? []) {
          blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.arguments });
        }
        messages.push({ role: "assistant", content: blocks.length ? blocks : "" });
      } else {
        const resultBlock = {
          type: "tool_result",
          tool_use_id: msg.toolCallId,
          content: msg.content,
          ...(msg.isError ? { is_error: true } : {}),
        };
        const prev = messages[messages.length - 1];
        if (prev && prev.role === "user" && Array.isArray(prev.content) && prev.content.every((b) => (b as { type?: string }).type === "tool_result")) {
          prev.content.push(resultBlock);
        } else {
          messages.push({ role: "user", content: [resultBlock] });
        }
      }
    }
    const effortShape = { output_config: { effort: req.effort } };
    const res = await post(
      "https://api.anthropic.com/v1/messages",
      {
        "Content-Type": "application/json",
        "x-api-key": req.apiKey ?? "",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      {
        model,
        max_tokens: CLAUDE_MAX_OUTPUT_TOKENS,
        system: req.systemPrompt,
        messages,
        ...(req.tools.length > 0
          ? {
              tools: req.tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.inputSchema,
              })),
            }
          : {}),
      },
      req.effort ? [effortShape, {}] : [{}],
    );
    const data = await readJsonOrThrow(res, "Anthropic");
    const content = Array.isArray(data.content)
      ? (data.content as Array<{
          type?: string;
          text?: string;
          thinking?: string;
          id?: string;
          name?: string;
          input?: unknown;
        }>)
      : [];
    const thinking = content
      .filter((b) => b.type === "thinking" && typeof b.thinking === "string")
      .map((b) => b.thinking!)
      .join("");
    if (thinking) req.onThinking?.(thinking);
    const text = content
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text!)
      .join("");
    const toolCalls: AiToolCall[] = content
      .filter((b) => b.type === "tool_use" && typeof b.name === "string")
      .map((b, idx) => ({
        id: typeof b.id === "string" && b.id ? b.id : `claude-call-${idx + 1}`,
        name: b.name!,
        arguments: parseJsonArgs(b.input),
      }));
    const finishReason =
      typeof data.stop_reason === "string" ? (FINISH_REASONS[data.stop_reason] ?? "unknown") : "unknown";
    const u = data.usage as Record<string, unknown> | undefined;
    const cached = u?.cache_read_input_tokens !== undefined ? num(u.cache_read_input_tokens) : undefined;
    const usage: AiUsage | undefined =
      u && typeof u === "object"
        ? {
            inputTokens: num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens),
            outputTokens: num(u.output_tokens),
            ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
          }
        : undefined;
    return {
      text,
      ...(thinking ? { thinking } : {}),
      toolCalls,
      finishReason,
      usage,
    };
  }

  // OpenAI & Custom OpenAI-compatible (Ollama, OpenRouter, LM Studio, ZCode...)
  const endpoint =
    req.provider === "custom" ? req.customBaseUrl?.trim() || DEFAULT_CUSTOM_AI_URL : "https://api.openai.com/v1/chat/completions";
  const model = req.model ?? DEFAULT_AI_MODELS[req.provider];
  const local = req.provider === "custom" && isLocalAiEndpoint(endpoint);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const trimmedKey = req.apiKey?.trim();
  if (trimmedKey) headers.Authorization = `Bearer ${trimmedKey}`;
  else if (req.provider === "custom") headers.Authorization = "Bearer ollama";

  const messages: Array<Record<string, unknown>> = [{ role: "system", content: req.systemPrompt }];
  for (const msg of req.messages) {
    if (msg.role === "user") {
      const imgs = msg.images ?? [];
      messages.push({
        role: "user",
        content: imgs.length
          ? [
              ...imgs.map((image) => ({
                type: "image_url",
                image_url: { url: `data:${image.mimeType};base64,${image.data}` },
              })),
              { type: "text", text: msg.text },
            ]
          : msg.text,
      });
    } else if (msg.role === "assistant") {
      messages.push({
        role: "assistant",
        content: msg.text || (msg.toolCalls?.length ? null : ""),
        ...(msg.toolCalls?.length
          ? {
              tool_calls: msg.toolCalls.map((tc) => ({
                id: tc.id,
                type: "function",
                function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
              })),
            }
          : {}),
      });
    } else {
      messages.push({
        role: "tool",
        tool_call_id: msg.toolCallId,
        content: msg.content,
      });
    }
  }

  const res = await post(
    endpoint,
    headers,
    {
      model,
      stream: false,
      messages,
      ...(req.tools.length > 0
        ? {
            tools: req.tools.map((t) => ({
              type: "function",
              function: { name: t.name, description: t.description, parameters: t.inputSchema },
            })),
          }
        : {}),
    },
    req.effort ? [{ reasoning_effort: req.effort }, {}] : [{}],
  );
  const data = await readJsonOrThrow(res, "OpenAI-compatible");
  const choice = Array.isArray(data.choices)
    ? (data.choices[0] as {
        message?: {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }>;
        };
        finish_reason?: string | null;
      })
    : undefined;
  const rawContent = typeof choice?.message?.content === "string" ? choice.message.content : "";
  const explicitReasoning =
    typeof choice?.message?.reasoning_content === "string"
      ? choice.message.reasoning_content
      : typeof choice?.message?.reasoning === "string"
        ? choice.message.reasoning
        : "";
  const split = splitLeadingThinkBlock(rawContent);
  const thinking = [explicitReasoning, split.thinking].filter(Boolean).join("\n");
  if (thinking) req.onThinking?.(thinking);
  const text = split.text;
  const rawToolCalls = choice?.message?.tool_calls ?? [];
  const toolCalls: AiToolCall[] = rawToolCalls
    .filter((tc) => typeof tc.function?.name === "string" && tc.function.name)
    .map((tc, idx) => ({
      id: typeof tc.id === "string" && tc.id ? tc.id : `openai-call-${idx + 1}`,
      name: tc.function!.name!,
      arguments: parseJsonArgs(tc.function!.arguments),
    }));
  const finishReason =
    typeof choice?.finish_reason === "string" ? (FINISH_REASONS[choice.finish_reason] ?? "unknown") : "unknown";
  const rawUsage = data.usage as
    | { prompt_tokens?: unknown; completion_tokens?: unknown; prompt_tokens_details?: { cached_tokens?: unknown } }
    | undefined;
  const cachedRaw = rawUsage?.prompt_tokens_details?.cached_tokens;
  const cached = cachedRaw !== undefined ? num(cachedRaw) : undefined;
  const usage: AiUsage | undefined =
    rawUsage && typeof rawUsage === "object"
      ? {
          inputTokens: num(rawUsage.prompt_tokens),
          outputTokens: num(rawUsage.completion_tokens),
          ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
          ...(local ? { local: true } : {}),
        }
      : local
        ? { inputTokens: 0, outputTokens: 0, local: true }
        : undefined;
  return {
    text,
    ...(thinking ? { thinking } : {}),
    toolCalls,
    finishReason,
    usage,
  };
}
