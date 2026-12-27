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
  /** Called once, after the last token. */
  readonly onFinish?: (reason: AiFinishReason) => void;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

export function parseVibeFilesFromResponse(rawText: string): VirtualFile[] {
  const files: VirtualFile[] = [];
  const regex = /<vibe-file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/vibe-file>/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    const rawPath = match[1].trim().replaceAll("\\", "/").replace(/^\/+/, "");
    if (!rawPath || rawPath.includes("..") || rawPath.startsWith(".git")) {
      continue;
    }
    const content = match[2].replace(/^\r?\n/, "").replace(/\s+$/, "\n");
    files.push({ path: rawPath, content });
  }

  return files;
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
  /** Which levels exist differs from model to model, and the providers have no list of them. */
  const post = async (url: string, headers: Record<string, string>, body: object, effort: object): Promise<Response> => {
    const send = (content: object) =>
      fetchFn(url, { method: "POST", headers, signal: req.signal, body: JSON.stringify(content) });
    if (!req.effort) return send(body);
    const res = await send({ ...body, ...effort });
    if (res.status !== 400 && res.status !== 422) return res;
    return send(body);
  };
  let fullText = "";
  let finish: AiFinishReason = "unknown";
  const setFinish = (reason: unknown) => {
    if (typeof reason === "string") finish = FINISH_REASONS[reason] ?? "unknown";
  };
  const done = (): string => {
    req.onFinish?.(finish);
    return fullText;
  };

  const emit = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    req.onToken?.(chunk);
  };

  if (req.provider === "gemini") {
    const model = req.model ?? DEFAULT_AI_MODELS.gemini;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const res = await post(
      endpoint,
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
      { generationConfig: { thinkingConfig: { thinkingLevel: req.effort === "max" ? "HIGH" : req.effort?.toUpperCase() } } },
    );
    await readSseLines(await openStream(res, "Gemini"), (data) => {
      const { candidates, promptFeedback } = data as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
        promptFeedback?: { blockReason?: string };
      };
      const parts = candidates?.[0]?.content?.parts ?? [];
      emit(parts.map((p) => (p.thought ? "" : (p.text ?? ""))).join(""));
      setFinish(promptFeedback?.blockReason ? "SAFETY" : candidates?.[0]?.finishReason);
    });
    return done();
  }

  if (req.provider === "claude") {
    const model = req.model ?? DEFAULT_AI_MODELS.claude;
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
      { output_config: { effort: req.effort } },
    );
    await readSseLines(await openStream(res, "Anthropic"), (data) => {
      const { type, delta } = data as {
        type?: string;
        delta?: { text?: string; stop_reason?: string };
      };
      if (type === "content_block_delta" && delta?.text) emit(delta.text);
      if (type === "message_delta") setFinish(delta?.stop_reason);
    });
    return done();
  }

  const customUrl = (req.customBaseUrl ?? req.customEndpoint)?.trim();
  const endpoint =
    req.provider === "custom"
      ? customUrl || DEFAULT_CUSTOM_AI_URL
      : "https://api.openai.com/v1/chat/completions";
  const model = req.model ?? DEFAULT_AI_MODELS[req.provider];
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const trimmedKey = req.apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  } else if (req.provider === "custom") {
    headers.Authorization = "Bearer ollama";
  }
  const res = await post(
    endpoint,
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
    { reasoning_effort: req.effort },
  );
  await readSseLines(await openStream(res, "OpenAI-compatible"), (data) => {
    const { choices } = data as {
      choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
    };
    emit(choices?.[0]?.delta?.content ?? "");
    setFinish(choices?.[0]?.finish_reason);
  });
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
