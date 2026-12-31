import { tr, uiLanguage, type AiProviderId } from "@vibecode/studio-ui";
import type { AgentUsage } from "./types.ts";

export interface MessageUsage {
  readonly source: "api" | "local" | "cli";
  readonly label?: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
  /** Estimated USD cost for API-key calls whose model is in MODEL_PRICES. */
  readonly costUsd?: number;
  /** Total agent calls in a Team, Autopilot, or Meeting run. */
  readonly calls?: number;
  /** Sanitized quota summary self-reported by a CLI. */
  readonly quota?: string;
}

/** The day the prices were last compared with the official price pages. Shown in the tooltip. */
export const MODEL_PRICES_REVIEWED = "2026-12-27";

/** USD per 1,000,000 tokens: [inputPer1M, outputPer1M, cachedInputPer1M]. Exact model IDs only. */
const MODEL_PRICES: Readonly<Record<string, readonly [number, number, number]>> = {
  // Google Gemini
  "gemini-3.5-flash-lite": [0.30, 2.50, 0.03],
  "gemini-3.1-flash-lite": [0.25, 1.50, 0.025],
  "gemini-3.6-flash": [0.75, 3.75, 0.075],
  "gemini-3.8-flash": [0.75, 3.75, 0.075],
  "gemini-3.1-pro": [2.00, 12.00, 0.20],
  "gemini-3.1-pro-preview": [2.00, 12.00, 0.20],
  "gemini-2.5-flash": [0.30, 2.50, 0.03],
  "gemini-2.5-pro": [1.25, 10.00, 0.125],
  // OpenAI
  "gpt-6-luna": [0.10, 0.50, 0.01],
  "gpt-6.1-sol": [2.00, 10.00, 0.10],
  "gpt-6.2-sol": [2.00, 10.00, 0.10],
  "gpt-6.2-astra": [8.00, 40.00, 0.40],
  "gpt-6.3-astra": [8.00, 40.00, 0.40],
  "gpt-6-astra": [10.00, 50.00, 1.00],
  "gpt-4o": [2.50, 10.00, 1.25],
  "gpt-4o-mini": [0.15, 0.60, 0.075],
  // Anthropic Claude (compared on 2026-12-31)
  "claude-haiku-5-5": [0.10, 0.50, 0.01],
  "claude-sonnet-5-6": [2.00, 10.00, 0.10],
  "claude-sonnet-5-5": [2.00, 10.00, 0.10],
  "claude-opus-5-6": [4.00, 20.00, 0.20],
  "claude-opus-5-5": [4.00, 20.00, 0.20],
  "claude-opus-5": [5.00, 25.00, 0.50],
  "claude-opus-4-8": [5.00, 25.00, 0.50],
  "claude-opus-4-7": [5.00, 25.00, 0.50],
  "claude-sonnet-5": [2.00, 10.00, 0.20],
  "claude-fable-5-2": [8.00, 40.00, 0.20],
  "claude-fable-5-1": [10.00, 50.00, 0.25],
  "claude-fable-5": [10.00, 50.00, 1.00],
  "claude-haiku-4-5": [1.00, 5.00, 0.10],
  "claude-sonnet-4-5": [3.00, 15.00, 0.30],
  "claude-sonnet-4-6": [3.00, 15.00, 0.30],
  "claude-opus-4-5": [5.00, 25.00, 0.50],
  "claude-opus-4-6": [5.00, 25.00, 0.50],
};

/** Models that cost more for the whole request when its prompt, with the cached part, is longer than this. */
const LONG_PROMPT_PRICES: Readonly<Record<string, { readonly over: number; readonly rates: readonly [number, number, number] }>> = {
  "claude-haiku-5-5": { over: 100_000, rates: [0.50, 2.50, 0.05] },
};

export function addAgentUsage(a?: AgentUsage, b?: AgentUsage): AgentUsage | undefined {
  if (!a && !b) return undefined;
  if (!a) return { ...b! };
  if (!b) return { ...a };
  const hasCached = a.cachedInputTokens !== undefined || b.cachedInputTokens !== undefined;
  const cached = hasCached ? (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0) : undefined;
  const local = a.local && b.local ? true : undefined;
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(cached !== undefined ? { cachedInputTokens: cached } : {}),
    ...(local ? { local: true } : {}),
  };
}

function normalizeModelPriceKey(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^models\//, "")
    .replace(/-(?:20\d{2})(?:-\d{2}-\d{2}|\d{4})$/, "");
}

/** For one request: the price can depend on its length, so add up costs and not tokens. */
export function estimateApiCostUsd(provider: AiProviderId, model: string, usage: AgentUsage): number | null {
  if (provider === "custom" || usage.local) return null;
  const key = normalizeModelPriceKey(model);
  const rates = MODEL_PRICES[key];
  if (!rates) return null;
  const totalIn = Math.max(0, usage.inputTokens);
  const long = LONG_PROMPT_PRICES[key];
  const [inRate, outRate, cacheRate] = long && totalIn > long.over ? long.rates : rates;
  const cached = Math.min(Math.max(0, usage.cachedInputTokens ?? 0), totalIn);
  const uncached = Math.max(0, totalIn - cached);
  const out = Math.max(0, usage.outputTokens);
  return (uncached * inRate + cached * cacheRate + out * outRate) / 1_000_000;
}

function formatTokenCount(count: number, lang: "vi" | "en"): string {
  const safe = Math.max(0, Math.round(count));
  const sep = (raw: string) => (lang === "vi" ? raw.replace(".", ",") : raw);
  if (safe < 1_000) return String(safe);
  if (safe < 1_000_000) return `${sep((safe / 1_000).toFixed(1).replace(/\.0$/, ""))}k`;
  return `${sep((safe / 1_000_000).toFixed(1).replace(/\.0$/, ""))}M`;
}

function formatUsd(costUsd: number): string {
  if (costUsd < 0.0005) return "< $0.001";
  if (costUsd < 0.01) return `~$${costUsd.toFixed(3)}`;
  return `~$${costUsd.toFixed(2)}`;
}

export function formatMessageUsage(usage: MessageUsage, lang?: "vi" | "en"): string {
  const activeLang = lang ?? uiLanguage();
  const inTok = Math.max(0, usage.inputTokens ?? 0);
  const outTok = Math.max(0, usage.outputTokens ?? 0);
  const hasTokens = inTok > 0 || outTok > 0;
  const hasCalls = typeof usage.calls === "number" && usage.calls > 0;

  if (usage.source === "local" && !hasCalls) {
    if (!hasTokens) return tr("Qua máy chủ trên máy này");
    return `${formatTokenCount(inTok + outTok, activeLang)} token · ${tr("qua máy chủ trên máy này")}`;
  }

  const parts: string[] = [];
  if (hasCalls) {
    parts.push(tr`${usage.calls} lượt gọi`);
  } else if (usage.label) {
    parts.push(usage.label);
  }

  if (hasTokens) {
    parts.push(tr`${formatTokenCount(inTok, activeLang)} vào · ${formatTokenCount(outTok, activeLang)} ra`);
  }

  if (usage.source === "local") {
    parts.push(tr("qua máy chủ trên máy này"));
  } else if (
    typeof usage.costUsd === "number" &&
    Number.isFinite(usage.costUsd) &&
    usage.costUsd >= 0 &&
    (usage.costUsd > 0 || hasTokens)
  ) {
    const costStr = formatUsd(usage.costUsd);
    parts.push(hasCalls ? tr`phần API key: ${costStr}` : costStr);
  }

  if (usage.quota) {
    parts.push(usage.quota);
  }

  return parts.join(" · ");
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function serializeMessageUsage(usage: MessageUsage | undefined): MessageUsage | undefined {
  return parseMessageUsage(usage);
}

export function parseMessageUsage(raw: unknown): MessageUsage | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const rec = raw as Record<string, unknown>;
  const source = rec.source;
  if (source !== "api" && source !== "local" && source !== "cli") return undefined;

  // Reject records that contain invalid numeric fields rather than silently turning negative/NaN into undefined.
  for (const key of ["inputTokens", "outputTokens", "cachedInputTokens", "costUsd", "calls"] as const) {
    if (rec[key] !== undefined && nonNegativeNumber(rec[key]) === undefined) return undefined;
  }

  const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 60) : undefined;
  const quota = typeof rec.quota === "string" && rec.quota.trim() ? rec.quota.trim().slice(0, 120) : undefined;
  const inputTokens = nonNegativeInt(rec.inputTokens);
  const outputTokens = nonNegativeInt(rec.outputTokens);
  const cachedInputTokens = nonNegativeInt(rec.cachedInputTokens);
  const costUsd = nonNegativeNumber(rec.costUsd);
  const calls = nonNegativeInt(rec.calls);

  const hasContent =
    source === "local" ||
    (inputTokens ?? 0) > 0 ||
    (outputTokens ?? 0) > 0 ||
    (calls ?? 0) > 0 ||
    (costUsd ?? 0) > 0 ||
    quota !== undefined;
  if (!hasContent) return undefined;

  return {
    source,
    ...(label !== undefined ? { label } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(calls !== undefined ? { calls } : {}),
    ...(quota !== undefined ? { quota } : {}),
  };
}
