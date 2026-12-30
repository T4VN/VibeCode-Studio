import { tr } from "@vibecode/deployers";
import type { AiProviderId, VirtualFile } from "../types.ts";

/** Default model per provider. Keep these on models the provider still serves. */
export const DEFAULT_AI_MODELS: Readonly<Record<AiProviderId, string>> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-6-luna",
  claude: "claude-sonnet-5-6",
  custom: "qwen2.5-coder:7b",
};

export const DEFAULT_CUSTOM_AI_URL = "http://localhost:11434/v1/chat/completions";

/** Every Claude model still served accepts this much output. Only tokens really used are billed. */
const CLAUDE_MAX_OUTPUT_TOKENS = 64_000;

/** "length" = cut off at the output limit. "unknown" = the provider did not say. */
export type AiFinishReason = "stop" | "length" | "refused" | "unknown";

export class AiRequestError extends Error {
  /** HTTP status, or null when the error arrived inside the stream. */
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.name = "AiRequestError";
    this.status = status;
  }
}

export interface AiImage {
  readonly mimeType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  /** Base64, without a "data:" start. */
  readonly data: string;
}

/** How long a model thinks before it answers. */
export type AiEffort = "low" | "medium" | "high" | "max";

export interface AiUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Tokens served from prompt cache (included inside inputTokens). */
  readonly cachedInputTokens?: number;
  /** True when talking to a local server on this machine (localhost / 127.0.0.1 / [::1]). */
  readonly local?: boolean;
}

export function isLocalAiEndpoint(endpoint: string): boolean {
  try {
    const { hostname } = new URL(endpoint.trim());
    const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0";
  } catch {
    return false;
  }
}

const requestShapes = new Map<string, number>();

/** Clears remembered fallback request shapes between tests. */
export function forgetRequestShapes(): void {
  requestShapes.clear();
}

export interface StreamAiRequest {
  readonly provider: AiProviderId;
  readonly apiKey?: string;
  readonly model?: string;
  readonly customEndpoint?: string;
  readonly customBaseUrl?: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly images?: readonly AiImage[];
  /** Left out for the model's own default. A model that does not know it answers without it. */
  readonly effort?: AiEffort;
  readonly onToken?: (chunk: string) => void;
  /** Called as reasoning / thought chunks arrive (never mixed into fullText or onToken). */
  readonly onThinking?: (chunk: string) => void;
  /** Called once before onFinish when token usage is reported or the endpoint is local. */
  readonly onUsage?: (usage: AiUsage) => void;
  /** Called once, after the last token. */
  readonly onFinish?: (reason: AiFinishReason) => void;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

function normalizeVibeFilePath(raw: string): string | null {
  const normalized = raw.trim().replaceAll("\\", "/");
  if (
    !normalized ||
    normalized.endsWith("/") ||
    normalized.includes(":") ||
    /[\u0000-\u001f]/.test(normalized) ||
    /%2e|%2f|%5c/i.test(normalized)
  ) {
    return null;
  }
  const rawSegments = normalized.split("/");
  if (rawSegments.some((s) => s === "..")) return null;
  const segments = rawSegments.filter((s) => s !== "" && s !== ".");
  if (
    segments.length === 0 ||
    segments.some((s) => s === ".." || /[. ]$/.test(s) || /^(\.git[. ]*|git~\d+)$/i.test(s))
  ) {
    return null;
  }
  return segments.join("/");
}

export function parseVibeFilesFromResponse(rawText: string): VirtualFile[] {
  const files: VirtualFile[] = [];
  const regex = /<vibe-file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/vibe-file>/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    const cleanPath = normalizeVibeFilePath(match[1]);
    if (!cleanPath) continue;
    const content = match[2].replace(/^\r?\n/, "").replace(/\s+$/, "\n");
    files.push({ path: cleanPath, content });
  }

  return files;
}

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";
const MAX_LEADING_THINK_WS = 4_096;

/**
 * Splits an optional leading `<think>...</think>` block (used by DeepSeek-R1, Qwen3, Ollama, vLLM)
 * from the visible response text without touching `<think>` literals appearing later inside code/prose.
 */
export function splitLeadingThinkBlock(raw: string): { readonly thinking: string; readonly text: string } {
  const openMatch = /^\s*<think>(?:\r?\n)?/i.exec(raw);
  if (!openMatch) return { thinking: "", text: raw };
  const body = raw.slice(openMatch[0].length);
  const closeMatch = /<\/think>/i.exec(body);
  if (!closeMatch) {
    return { thinking: body, text: "" };
  }
  const thinking = body.slice(0, closeMatch.index);
  const after = body.slice(closeMatch.index + closeMatch[0].length).replace(/^\r?\n/, "");
  return { thinking, text: after };
}

/**
 * Streaming counterpart of `splitLeadingThinkBlock`: inspects only the leading non-whitespace prefix
 * for `<think>`, streams thought chunks to `onThinking`, and passes visible content straight to `onText`.
 */
export function createLeadingThinkSplitter(
  onText: (chunk: string) => void,
  onThinking?: (chunk: string) => void,
): { push(chunk: string): void; flush(): void } {
  let state: "detect" | "thinking" | "after-close" | "passthrough" = "detect";
  let buf = "";

  const handleAfterClose = (incoming: string): void => {
    buf += incoming;
    if (!buf) return;
    if (buf === "\r") return;
    const rest = buf.startsWith("\r\n") ? buf.slice(2) : buf.startsWith("\n") ? buf.slice(1) : buf;
    buf = "";
    state = "passthrough";
    if (rest) onText(rest);
  };

  const handleThinking = (incoming: string): void => {
    buf += incoming;
    if (!buf) return;
    const closeMatch = /<\/think>/i.exec(buf);
    if (closeMatch) {
      const thoughtPart = buf.slice(0, closeMatch.index);
      if (thoughtPart) onThinking?.(thoughtPart);
      const after = buf.slice(closeMatch.index + closeMatch[0].length);
      buf = "";
      state = "after-close";
      handleAfterClose(after);
      return;
    }
    const keepTail = THINK_CLOSE.length - 1;
    if (buf.length > keepTail) {
      const emitPart = buf.slice(0, buf.length - keepTail);
      buf = buf.slice(buf.length - keepTail);
      onThinking?.(emitPart);
    }
  };

  return {
    push(chunk: string): void {
      if (!chunk) return;
      if (state === "passthrough") {
        onText(chunk);
        return;
      }
      if (state === "after-close") {
        handleAfterClose(chunk);
        return;
      }
      if (state === "thinking") {
        handleThinking(chunk);
        return;
      }

      buf += chunk;
      const firstNonWs = /\S/.exec(buf)?.index ?? -1;
      if (firstNonWs === -1) {
        if (buf.length > MAX_LEADING_THINK_WS) {
          const out = buf;
          buf = "";
          state = "passthrough";
          onText(out);
        }
        return;
      }
      const afterWs = buf.slice(firstNonWs);
      const lower = afterWs.toLowerCase();
      if (afterWs.length < THINK_OPEN.length) {
        if (THINK_OPEN.startsWith(lower)) return;
        const out = buf;
        buf = "";
        state = "passthrough";
        onText(out);
        return;
      }
      if (lower.startsWith(THINK_OPEN)) {
        let rest = afterWs.slice(THINK_OPEN.length);
        if (rest.startsWith("\r\n")) rest = rest.slice(2);
        else if (rest.startsWith("\n")) rest = rest.slice(1);
        buf = "";
        state = "thinking";
        if (rest) handleThinking(rest);
        return;
      }
      const out = buf;
      buf = "";
      state = "passthrough";
      onText(out);
    },
    flush(): void {
      if (!buf) return;
      const remaining = buf;
      buf = "";
      if (state === "thinking") {
        onThinking?.(remaining);
      } else if (state === "detect") {
        onText(remaining);
      } else if (state === "after-close" && remaining !== "\r") {
        onText(remaining);
      }
      state = "passthrough";
    },
  };
}

async function readSseLines(
  body: ReadableStream<Uint8Array>,
  onEventData: (data: Record<string, unknown>) => void,
): Promise<void> {
  const readLine = (raw: string): void => {
    const line = raw.trim();
    if (!line.startsWith("data:")) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line.slice(5));
    } catch {
      return; // "[DONE]" and other non-JSON frames.
    }
    if (typeof parsed !== "object" || parsed === null) return;
    const data = parsed as Record<string, unknown>;
    if (data.error) throw new AiRequestError(tr`AI báo lỗi: ${errorDetail(data) || tr("không rõ")}`, null);
    onEventData(data);
  };

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        readLine(buffer.slice(0, newlineIdx));
        buffer = buffer.slice(newlineIdx + 1);
        newlineIdx = buffer.indexOf("\n");
      }
    }
  } catch (err) {
    // The server may keep the response open after an error. Nobody reads it any more.
    void reader.cancel().catch(() => {});
    throw err;
  }
  readLine(buffer + decoder.decode());
}

function errorDetail(body: unknown): string {
  const error = (body as { error?: unknown } | null)?.error;
  const message = typeof error === "string" ? error : (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message.slice(0, 300) : "";
}

async function openStream(res: Response, label: string): Promise<ReadableStream<Uint8Array>> {
  if (res.ok && res.body) return res.body;
  // Providers repeat part of a wrong key in 401 answers, so that text is not shown.
  const detail =
    res.status === 401
      ? tr("API key không được chấp nhận.")
      : errorDetail(await res.json().catch(() => null));
  throw new AiRequestError(tr`${label} báo lỗi (${res.status}).${detail ? ` ${detail}` : ""}`, res.status);
}

const FINISH_REASONS: Readonly<Record<string, AiFinishReason>> = {
  // Gemini
  STOP: "stop",
  MAX_TOKENS: "length",
  SAFETY: "refused",
  PROHIBITED_CONTENT: "refused",
  BLOCKLIST: "refused",
  RECITATION: "refused",
  // Claude
  end_turn: "stop",
  stop_sequence: "stop",
  max_tokens: "length",
  model_context_window_exceeded: "length",
  refusal: "refused",
  // OpenAI-compatible
  stop: "stop",
  length: "length",
  content_filter: "refused",
};

export async function streamAiGeneration(req: StreamAiRequest): Promise<string> {
  const fetchFn = req.fetchImpl ?? ((input, init) => fetch(input, init));
  const images = req.images ?? [];
  /** Which levels and stream options exist differs from server to server; remember the working shape per session. */
  const post = async (
    url: string,
    model: string,
    headers: Record<string, string>,
    body: object,
    shapes: readonly object[],
  ): Promise<Response> => {
    const send = (extra: object) =>
      fetchFn(url, { method: "POST", headers, signal: req.signal, body: JSON.stringify({ ...body, ...extra }) });
    if (shapes.length <= 1) return send(shapes[0] ?? {});
    const key = `${url}\0${model}\0${req.effort ?? ""}`;
    const startAt = Math.min(requestShapes.get(key) ?? 0, shapes.length - 1);
    for (let i = startAt; i < shapes.length; i++) {
      const res = await send(shapes[i]);
      if (res.status !== 400 && res.status !== 422) {
        if (res.ok) requestShapes.set(key, i);
        return res;
      }
      if (i === shapes.length - 1) return res;
    }
    return send({});
  };

  let fullText = "";
  let finish: AiFinishReason = "unknown";
  let usage: AiUsage | undefined;
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const setFinish = (reason: unknown) => {
    if (typeof reason === "string") finish = FINISH_REASONS[reason] ?? "unknown";
  };
  const done = (): string => {
    if (usage) req.onUsage?.(usage);
    req.onFinish?.(finish);
    return fullText;
  };

  const emit = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    req.onToken?.(chunk);
  };
  const emitThinking = (chunk: string) => {
    if (!chunk) return;
    req.onThinking?.(chunk);
  };

  if (req.provider === "gemini") {
    const model = req.model ?? DEFAULT_AI_MODELS.gemini;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const effortShape = {
      generationConfig: { thinkingConfig: { thinkingLevel: req.effort === "max" ? "HIGH" : req.effort?.toUpperCase() } },
    };
    const res = await post(
      endpoint,
      model,
      { "Content-Type": "application/json", "x-goog-api-key": req.apiKey ?? "" },
      {
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [
              ...images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
              { text: req.userPrompt },
            ],
          },
        ],
      },
      req.effort ? [effortShape, {}] : [{}],
    );
    await readSseLines(await openStream(res, "Gemini"), (data) => {
      const { candidates, promptFeedback, usageMetadata } = data as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
        promptFeedback?: { blockReason?: string };
        usageMetadata?: {
          promptTokenCount?: unknown;
          candidatesTokenCount?: unknown;
          thoughtsTokenCount?: unknown;
          cachedContentTokenCount?: unknown;
        };
      };
      const parts = candidates?.[0]?.content?.parts ?? [];
      for (const p of parts) {
        if (p.thought) {
          if (p.text) emitThinking(p.text);
        } else if (p.text) {
          emit(p.text);
        }
      }
      if (usageMetadata && typeof usageMetadata === "object") {
        const cached =
          usageMetadata.cachedContentTokenCount !== undefined
            ? num(usageMetadata.cachedContentTokenCount)
            : undefined;
        usage = {
          inputTokens: num(usageMetadata.promptTokenCount),
          outputTokens: num(usageMetadata.candidatesTokenCount) + num(usageMetadata.thoughtsTokenCount),
          ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
        };
      }
      setFinish(promptFeedback?.blockReason ? "SAFETY" : candidates?.[0]?.finishReason);
    });
    return done();
  }

  if (req.provider === "claude") {
    const model = req.model ?? DEFAULT_AI_MODELS.claude;
    const effortShape = { output_config: { effort: req.effort } };
    const res = await post(
      "https://api.anthropic.com/v1/messages",
      model,
      {
        "Content-Type": "application/json",
        "x-api-key": req.apiKey ?? "",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      {
        model,
        max_tokens: CLAUDE_MAX_OUTPUT_TOKENS,
        stream: true,
        system: req.systemPrompt,
        messages: [
          {
            role: "user",
            content: images.length
              ? [
                  ...images.map((image) => ({
                    type: "image",
                    source: { type: "base64", media_type: image.mimeType, data: image.data },
                  })),
                  { type: "text", text: req.userPrompt },
                ]
              : req.userPrompt,
          },
        ],
      },
      req.effort ? [effortShape, {}] : [{}],
    );
    let claudeIn = 0;
    let claudeOut = 0;
    let claudeCached: number | undefined;
    let claudeSawUsage = false;
    await readSseLines(await openStream(res, "Anthropic"), (data) => {
      const { type, delta, message, usage: deltaUsage } = data as {
        type?: string;
        delta?: { type?: string; text?: string; thinking?: string; stop_reason?: string };
        message?: { usage?: Record<string, unknown> };
        usage?: Record<string, unknown>;
      };
      if (type === "message_start" && message?.usage && typeof message.usage === "object") {
        const u = message.usage;
        claudeIn = num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens);
        if (u.cache_read_input_tokens !== undefined) claudeCached = num(u.cache_read_input_tokens);
        if (u.output_tokens !== undefined) claudeOut = num(u.output_tokens);
        claudeSawUsage = true;
      }
      if (type === "content_block_delta") {
        if (delta?.type === "thinking_delta" && delta.thinking) {
          emitThinking(delta.thinking);
        } else if (delta?.thinking && !delta.text) {
          emitThinking(delta.thinking);
        } else if (delta?.text) {
          emit(delta.text);
        }
      }
      if (type === "message_delta") {
        if (deltaUsage && typeof deltaUsage === "object") {
          if (deltaUsage.output_tokens !== undefined) claudeOut = num(deltaUsage.output_tokens);
          if (
            deltaUsage.input_tokens !== undefined ||
            deltaUsage.cache_read_input_tokens !== undefined ||
            deltaUsage.cache_creation_input_tokens !== undefined
          ) {
            claudeIn =
              num(deltaUsage.input_tokens) +
              num(deltaUsage.cache_read_input_tokens) +
              num(deltaUsage.cache_creation_input_tokens);
          }
          if (deltaUsage.cache_read_input_tokens !== undefined) {
            claudeCached = num(deltaUsage.cache_read_input_tokens);
          }
          claudeSawUsage = true;
        }
        setFinish(delta?.stop_reason);
      }
      if (claudeSawUsage) {
        usage = {
          inputTokens: claudeIn,
          outputTokens: claudeOut,
          ...(claudeCached !== undefined ? { cachedInputTokens: claudeCached } : {}),
        };
      }
    });
    return done();
  }

  const customUrl = (req.customBaseUrl ?? req.customEndpoint)?.trim();
  const endpoint =
    req.provider === "custom"
      ? customUrl || DEFAULT_CUSTOM_AI_URL
      : "https://api.openai.com/v1/chat/completions";
  const model = req.model ?? DEFAULT_AI_MODELS[req.provider];
  const local = req.provider === "custom" && isLocalAiEndpoint(endpoint);
  if (local) {
    usage = { inputTokens: 0, outputTokens: 0, local: true };
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const trimmedKey = req.apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  } else if (req.provider === "custom") {
    headers.Authorization = "Bearer ollama";
  }
  const streamOpts = { stream_options: { include_usage: true } };
  const shapes: readonly object[] =
    req.provider === "custom"
      ? req.effort
        ? [{ ...streamOpts, reasoning_effort: req.effort }, { reasoning_effort: req.effort }, {}]
        : [streamOpts, {}]
      : req.effort
        ? [{ ...streamOpts, reasoning_effort: req.effort }, streamOpts]
        : [streamOpts];
  const res = await post(
    endpoint,
    model,
    headers,
    {
      model,
      stream: true,
      messages: [
        { role: "system", content: req.systemPrompt },
        {
          role: "user",
          content: images.length
            ? [
                ...images.map((image) => ({
                  type: "image_url",
                  image_url: { url: `data:${image.mimeType};base64,${image.data}` },
                })),
                { type: "text", text: req.userPrompt },
              ]
            : req.userPrompt,
        },
      ],
    },
    shapes,
  );
  const thinkSplitter = createLeadingThinkSplitter(emit, emitThinking);
  await readSseLines(await openStream(res, "OpenAI-compatible"), (data) => {
    const { choices, usage: rawUsage } = data as {
      choices?: Array<{
        delta?: { content?: string; reasoning_content?: string; reasoning?: string };
        finish_reason?: string | null;
      }>;
      usage?: {
        prompt_tokens?: unknown;
        completion_tokens?: unknown;
        prompt_tokens_details?: { cached_tokens?: unknown };
      } | null;
    };
    const delta = choices?.[0]?.delta;
    const reasoningChunk =
      typeof delta?.reasoning_content === "string"
        ? delta.reasoning_content
        : typeof delta?.reasoning === "string"
          ? delta.reasoning
          : "";
    if (reasoningChunk) emitThinking(reasoningChunk);
    if (delta?.content) thinkSplitter.push(delta.content);
    if (rawUsage && typeof rawUsage === "object") {
      const cachedRaw = rawUsage.prompt_tokens_details?.cached_tokens;
      const cached = cachedRaw !== undefined ? num(cachedRaw) : undefined;
      usage = {
        inputTokens: num(rawUsage.prompt_tokens),
        outputTokens: num(rawUsage.completion_tokens),
        ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
        ...(local ? { local: true } : {}),
      };
    }
    setFinish(choices?.[0]?.finish_reason);
  });
  thinkSplitter.flush();
  return done();
}

/**
 * Tests connectivity and API key validity for a BYOK AI provider using a tiny streaming prompt
 * with an 8-second timeout.
 */
export async function testAiProviderConnection(req: {
  provider: AiProviderId;
  apiKey?: string;
  model?: string;
  customBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const model = req.model?.trim() || DEFAULT_AI_MODELS[req.provider];
  const startedAt = Date.now();

  try {
    const reply = await streamAiGeneration({
      provider: req.provider,
      apiKey: req.apiKey,
      model,
      customBaseUrl: req.customBaseUrl,
      systemPrompt: "Reply with exactly: OK",
      userPrompt: "Ping",
      fetchImpl: req.fetchImpl,
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: true,
      latencyMs,
      model,
      message: reply.trim() ? tr`Kết nối thành công (${latencyMs}ms)` : tr`Kết nối thành công (${latencyMs}ms)`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: false,
      latencyMs,
      model,
      message: err instanceof Error ? err.message : tr("Không thể kết nối tới nhà cung cấp AI."),
    };
  }
}
