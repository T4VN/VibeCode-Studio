import type { AiKeyStorageMode, AiProviderId, DesktopBridge, VirtualFile } from "../types.ts";

export interface StreamAiRequest {
  readonly provider: AiProviderId;
  readonly apiKey?: string;
  readonly model?: string;
  readonly customEndpoint?: string;
  readonly customBaseUrl?: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly onToken?: (chunk: string) => void;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

const LOCAL_KEY_PREFIX = "vibecode_byok_";

export class ByokKeyStore {
  readonly #memoryKeys = new Map<AiProviderId, string>();
  readonly #desktopBridge?: DesktopBridge;

  constructor(desktopBridge?: DesktopBridge) {
    this.#desktopBridge = desktopBridge;
  }

  async getKey(provider: AiProviderId): Promise<{ key: string | null; mode: AiKeyStorageMode }> {
    const mem = this.#memoryKeys.get(provider);
    if (mem) return { key: mem, mode: "memory" };

    if (this.#desktopBridge) {
      const vaultKey = await this.#desktopBridge.vaultGet(provider);
      if (vaultKey) return { key: vaultKey, mode: "vault" };
    }

    if (typeof localStorage !== "undefined") {
      const local = localStorage.getItem(`${LOCAL_KEY_PREFIX}${provider}`);
      if (local) return { key: local, mode: "local" };
    }

    return { key: null, mode: "memory" };
  }

  async setKey(provider: AiProviderId, apiKey: string, mode: AiKeyStorageMode): Promise<void> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await this.deleteKey(provider);
      return;
    }

    this.#memoryKeys.set(provider, trimmed);
    if (mode === "vault" && this.#desktopBridge) {
      await this.#desktopBridge.vaultSet(provider, trimmed);
    } else if (mode === "local" && typeof localStorage !== "undefined") {
      localStorage.setItem(`${LOCAL_KEY_PREFIX}${provider}`, trimmed);
    }
  }

  async deleteKey(provider: AiProviderId): Promise<void> {
    this.#memoryKeys.delete(provider);
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(`${LOCAL_KEY_PREFIX}${provider}`);
    }
    if (this.#desktopBridge) {
      await this.#desktopBridge.vaultDelete(provider);
    }
  }

  async wipeAllKeys(): Promise<void> {
    this.#memoryKeys.clear();
    const providers: AiProviderId[] = ["openai", "gemini", "claude", "custom"];
    for (const p of providers) {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem(`${LOCAL_KEY_PREFIX}${p}`);
      }
      if (this.#desktopBridge) {
        await this.#desktopBridge.vaultDelete(p);
      }
    }
  }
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
    const content = match[2].replace(/^\r?\n/, "").replace(/\r?\n$/, "");
    files.push({ path: rawPath, content });
  }

  return files;
}

async function readSseLines(
  body: ReadableStream<Uint8Array>,
  onEventData: (data: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (line.startsWith("data:")) {
        const data = line.slice(5).trim();
        if (data && data !== "[DONE]") {
          onEventData(data);
        }
      }
      newlineIdx = buffer.indexOf("\n");
    }
  }
}

export async function streamAiGeneration(req: StreamAiRequest): Promise<string> {
  const fetchFn = req.fetchImpl ?? ((input, init) => fetch(input, init));
  let fullText = "";

  const emit = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    req.onToken?.(chunk);
  };

  if (req.provider === "gemini") {
    const model = req.model ?? "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": req.apiKey ?? "",
      },
      signal: req.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: req.userPrompt }] }],
      }),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Gemini API error (${res.status}).`);
    }
    await readSseLines(res.body, (data) => {
      try {
        const parsed = JSON.parse(data) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        emit(text);
      } catch {
        // Ignore partial non-JSON SSE frames.
      }
    });
    return fullText;
  }

  if (req.provider === "claude") {
    const model = req.model ?? "claude-sonnet-4-20250514";
    const res = await fetchFn("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": req.apiKey ?? "",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      signal: req.signal,
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        stream: true,
        system: req.systemPrompt,
        messages: [{ role: "user", content: req.userPrompt }],
      }),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Anthropic API error (${res.status}).`);
    }
    await readSseLines(res.body, (data) => {
      try {
        const parsed = JSON.parse(data) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (parsed.type === "content_block_delta" && parsed.delta?.text) {
          emit(parsed.delta.text);
        }
      } catch {
        // Ignore non-JSON frames.
      }
    });
    return fullText;
  }

  const customUrl = (req.customBaseUrl ?? req.customEndpoint)?.trim();
  const endpoint =
    req.provider === "custom"
      ? customUrl || "http://localhost:11434/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
  const model =
    req.model ?? (req.provider === "custom" ? "qwen2.5-coder:7b" : "gpt-4o-mini");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const trimmedKey = req.apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  } else if (req.provider === "custom") {
    headers.Authorization = "Bearer ollama";
  }
  const res = await fetchFn(endpoint, {
    method: "POST",
    headers,
    signal: req.signal,
    body: JSON.stringify({
      model,
      stream: true,
      messages: [
        { role: "system", content: req.systemPrompt },
        { role: "user", content: req.userPrompt },
      ],
    }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`OpenAI-compatible API error (${res.status}).`);
  }
  await readSseLines(res.body, (data) => {
    try {
      const parsed = JSON.parse(data) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const text = parsed.choices?.[0]?.delta?.content ?? "";
      emit(text);
    } catch {
      // Ignore non-JSON frames.
    }
  });
  return fullText;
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
  const defaultModel =
    req.provider === "gemini"
      ? "gemini-2.5-flash"
      : req.provider === "claude"
        ? "claude-sonnet-4-20250514"
        : req.provider === "custom"
          ? "qwen2.5-coder:7b"
          : "gpt-4o-mini";
  const model = req.model?.trim() || defaultModel;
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
      message: reply.trim() ? `Kết nối thành công (${latencyMs}ms)` : `Kết nối thành công (${latencyMs}ms)`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: false,
      latencyMs,
      model,
      message: err instanceof Error ? err.message : "Không thể kết nối tới nhà cung cấp AI.",
    };
  }
}
