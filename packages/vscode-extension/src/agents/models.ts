import os from "node:os";
import { DEFAULT_CUSTOM_AI_URL, type AiProviderId, tr } from "@vibecode/studio-ui";
import { askAcpAgent, locateCli } from "./cli-locator.ts";
import { JsonLineReader, runProcess } from "./cli-process.ts";
import { CLIENT_INFO } from "./client-info.ts";
import { isAcpAgentId, type CliAgentId } from "./types.ts";

export interface AgentModel {
  /** What the AI wants to be given as its model. */
  readonly id: string;
  readonly name: string;
  /** What the AI uses by itself when no model is chosen. Not every AI tells. */
  readonly isDefault?: true;
}

/** The choice of no model, in words that say who decides. */
export function autoModelLabel(agentName: string, models: readonly AgentModel[] | undefined): string {
  const own = models?.find((m) => m.isDefault)?.name;
  return tr`Để ${agentName} tự chọn${own ? tr` (đang là ${own})` : ""}`;
}

/** Thinking levels that can be part of a model's own name, from the shortest thinking to the longest. */
export const MODEL_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ModelLevel = (typeof MODEL_LEVELS)[number];

/** One model in the menu. With levels, the AI lists it once per level, and choosing a level chooses the id. */
export interface ModelFamily {
  readonly name: string;
  readonly models: readonly { readonly id: string; readonly level?: ModelLevel }[];
}

/** "Gemini X (High)" and "Gemini X (Low)" are one model with two levels. The order of the list is kept. */
export function groupModels(models: readonly AgentModel[]): ModelFamily[] {
  const families = new Map<string, { name: string; models: { id: string; level?: ModelLevel }[] }>();
  for (const { id, name } of models) {
    const [, base, word = ""] = /^(.+) \((\w+)\)$/.exec(name) ?? [];
    const level = MODEL_LEVELS.find((l) => l === word.toLowerCase());
    // The id has to say it too: "(Max)" alone could be part of the name.
    const ofFamily = base && level && id.endsWith(`-${level}`);
    const key = ofFamily ? `${id.slice(0, -level.length)}|${base}` : id;
    const family = families.get(key) ?? { name: ofFamily ? base : name, models: [] };
    family.models.push(ofFamily ? { id, level } : { id });
    families.set(key, family);
  }
  return [...families.values()].map((family) =>
    family.models.length === 1
      ? { name: models.find((m) => m.id === family.models[0].id)?.name ?? family.name, models: [{ id: family.models[0].id }] }
      : { ...family, models: family.models.sort((a, b) => MODEL_LEVELS.indexOf(a.level!) - MODEL_LEVELS.indexOf(b.level!)) },
  );
}

const LIST_TIMEOUT_MS = 20_000;
/** A leading dash would be read as an option by the CLI. */
const MODEL_ID_RE = /^\w[\w.:/@+[\]-]{0,79}$/;

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const list = (value: unknown): (Json & { id?: unknown })[] => (Array.isArray(value) ? value.map(obj) : []);

function clean(models: readonly { id: unknown; name?: unknown; isDefault?: boolean }[]): AgentModel[] {
  const byId = new Map<string, AgentModel>();
  for (const { id, name, isDefault } of models) {
    if (typeof id !== "string" || !MODEL_ID_RE.test(id) || byId.has(id)) continue;
    byId.set(id, { id, name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : id, ...(isDefault ? { isDefault } : {}) });
  }
  return [...byId.values()];
}

/** Finds the list in one line that the CLI printed. Null when the line is about something else. */
export function readCliModels(id: "claude-code" | "codex", message: Json): AgentModel[] | null {
  if (id === "claude-code") {
    const { models } = obj(obj(message.response).response);
    if (!Array.isArray(models)) return null;
    // "default" is what the app does anyway when no model is chosen. Only the first match is marked.
    const own = list(models).find((m) => m.value === "default")?.resolvedModel;
    const named = list(models).filter((m) => m.value !== "default");
    const ownIndex = own ? named.findIndex((m) => m.resolvedModel === own) : -1;
    return clean(named.map((m, i) => ({ id: m.value, name: m.displayName, isDefault: i === ownIndex })));
  }
  const { data } = obj(message.result);
  return Array.isArray(data)
    ? clean(list(data).filter((m) => m.hidden !== true).map((m) => ({ id: m.model ?? m.id, name: m.displayName, isDefault: m.isDefault === true })))
    : null;
}

/** `agy models` prints one "id<tab>name" per line. */
export function readAgyModels(stdout: string): AgentModel[] {
  return clean(
    stdout.split(/\r?\n/).filter((line) => line.includes("\t")).map((line) => {
      const [id, name] = line.split("\t");
      return { id: id.trim(), name };
    }),
  );
}

const jsonLines = (...messages: Json[]): string => messages.map((m) => `${JSON.stringify(m)}\n`).join("");

const LIST_REQUESTS = {
  // Only the greeting: it answers with the models of the account and sends nothing to the AI.
  "claude-code": {
    args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--restricted", "--strict-mcp-config", "--tools", ""],
    stdin: jsonLines({ type: "control_request", request_id: "models", request: { subtype: "initialize" } }),
  },
  codex: {
    args: ["app-server"],
    stdin: jsonLines(
      { id: 0, method: "initialize", params: { clientInfo: CLIENT_INFO } },
      { method: "initialized" },
      { id: 1, method: "model/list", params: {} },
    ),
  },
} as const;

/** The models that the signed-in account can use. Null when the CLI cannot tell. No AI call is made. */
export async function listCliModels(
  id: CliAgentId,
  configuredPath = "",
  acpArgs: readonly string[] = [],
): Promise<AgentModel[] | null> {
  const command = locateCli(id, configuredPath);
  if (!command) return null;
  if (isAcpAgentId(id)) {
    const models = clean((await askAcpAgent(id, command, acpArgs)).models);
    return models.length ? models : null;
  }
  const common = { command, cwd: os.homedir(), timeoutMs: LIST_TIMEOUT_MS };
  let models: AgentModel[] | null = null;
  if (id === "antigravity") {
    let stdout = "";
    const { ending, exitCode } = await runProcess({ ...common, args: ["models"], onStdout: (chunk) => (stdout += chunk) });
    if (ending === "exit" && exitCode === 0) models = readAgyModels(stdout);
  } else {
    const answered = new AbortController();
    const reader = new JsonLineReader((message) => {
      models ??= readCliModels(id, message);
      if (models) answered.abort();
    });
    await runProcess({
      ...common,
      ...LIST_REQUESTS[id],
      // Both stop as soon as their input ends, which can be before the answer.
      keepStdinOpen: true,
      signal: answered.signal,
      onStdout: (chunk) => reader.push(chunk),
    });
  }
  return models?.length ? models : null;
}

/** OpenAI lists everything it has. These cannot hold a conversation. */
const NOT_FOR_CHAT = /embed|whisper|tts|audio|realtime|transcribe|image|dall-e|sora|moderation|babbage|davinci|instruct/i;

/** The models that an API key can use. Null when the service did not answer with a list. */
export async function listApiModels(
  provider: AiProviderId,
  apiKey: string | undefined,
  customBaseUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentModel[] | null> {
  const key = apiKey?.trim() ?? "";
  if (!key && provider !== "custom") return null;
  const get = async (url: string, headers: Record<string, string>): Promise<Json> => {
    // A redirect could take the key to another address.
    const res = await fetchImpl(url, { headers, redirect: "error", signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
    return res.ok ? obj(await res.json()) : {};
  };
  try {
    let models: AgentModel[];
    if (provider === "gemini") {
      const { models: found } = await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key });
      models = clean(
        list(found)
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
          .map((m) => ({ id: String(m.name).replace(/^models\//, ""), name: m.displayName })),
      );
    } else if (provider === "claude") {
      const { data } = await get("https://api.anthropic.com/v1/models?limit=1000", { "x-api-key": key, "anthropic-version": "2023-06-01" });
      models = clean(list(data).map((m) => ({ id: m.id, name: m.display_name })));
    } else {
      const chatUrl = provider === "openai" ? "https://api.openai.com/v1/chat/completions" : customBaseUrl?.trim() || DEFAULT_CUSTOM_AI_URL;
      if (!/\/chat\/completions\/?$/.test(chatUrl)) return null;
      const { data } = await get(chatUrl.replace(/\/chat\/completions\/?$/, "/models"), key ? { Authorization: `Bearer ${key}` } : {});
      models = clean(list(data).map((m) => ({ id: m.id })).filter((m) => provider === "custom" || !NOT_FOR_CHAT.test(String(m.id))))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    return models.length ? models : null;
  } catch {
    return null; // Offline, a server that is not running, or an answer that is not JSON.
  }
}
