import { scrubHarnessOutput } from "./harness-tools.ts";

export const RUN_TRACES_STORAGE_KEY = "vibecode.runTraces.v1";
export const MAX_STORED_RUN_TRACES = 25;
export const MAX_SPANS_PER_TRACE = 120;

export type RunTraceMode = "chat" | "team" | "autopilot" | "meeting" | "eval";

export interface RunTraceSpan {
  readonly role?: string;
  readonly tool: string;
  readonly target?: string;
  readonly durationMs: number;
  readonly status: "ok" | "error" | "denied";
  readonly error?: string;
}

export interface RunTraceRecord {
  readonly id: string;
  readonly mode: RunTraceMode;
  readonly title: string;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly status: "ok" | "failed" | "cancelled";
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalCostUsd: number;
  readonly spans: readonly RunTraceSpan[];
}

export interface TraceMemento {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

const MAX_SCRUB_WINDOW = 8_192;

export function sanitizeSpanTarget(target: string): string {
  return scrubHarnessOutput(target.slice(0, MAX_SCRUB_WINDOW)).slice(0, 180);
}

export class RunTraceCollector {
  readonly #id: string;
  readonly #mode: RunTraceMode;
  readonly #title: string;
  readonly #startedAt: number;
  readonly #spans: RunTraceSpan[] = [];
  #inputTokens = 0;
  #outputTokens = 0;
  #costUsd = 0;

  constructor(mode: RunTraceMode, title: string, id = `trace-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`) {
    this.#id = id;
    this.#mode = mode;
    this.#title = scrubHarnessOutput(title.slice(0, MAX_SCRUB_WINDOW)).slice(0, 140);
    this.#startedAt = Date.now();
  }

  addSpan(span: RunTraceSpan): void {
    if (this.#spans.length >= MAX_SPANS_PER_TRACE) return;
    this.#spans.push({
      ...(span.role ? { role: span.role.slice(0, 40) } : {}),
      tool: span.tool.slice(0, 60),
      ...(span.target ? { target: sanitizeSpanTarget(span.target) } : {}),
      durationMs: Math.max(0, Math.round(span.durationMs)),
      status: span.status,
      ...(span.error ? { error: scrubHarnessOutput(span.error.slice(0, MAX_SCRUB_WINDOW)).slice(0, 240) } : {}),
    });
  }

  addUsage(inputTokens: number, outputTokens: number, costUsd = 0): void {
    this.#inputTokens += Math.max(0, Math.floor(inputTokens));
    this.#outputTokens += Math.max(0, Math.floor(outputTokens));
    this.#costUsd += Math.max(0, costUsd);
  }

  finish(status: RunTraceRecord["status"]): RunTraceRecord {
    return {
      id: this.#id,
      mode: this.#mode,
      title: this.#title,
      startedAt: this.#startedAt,
      durationMs: Math.max(0, Date.now() - this.#startedAt),
      status,
      totalInputTokens: this.#inputTokens,
      totalOutputTokens: this.#outputTokens,
      totalCostUsd: Number(this.#costUsd.toFixed(6)),
      spans: [...this.#spans],
    };
  }
}

export class RunTraceStore {
  readonly #state: TraceMemento | undefined;
  readonly #listeners = new Set<() => void>();

  constructor(state: TraceMemento | undefined) {
    this.#state = state;
  }

  onDidChange(listener: () => void): { dispose(): void } {
    this.#listeners.add(listener);
    return {
      dispose: () => {
        this.#listeners.delete(listener);
      },
    };
  }

  #notify(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch {
        // Ignore listener errors so trace storage never fails.
      }
    }
  }

  list(): RunTraceRecord[] {
    const raw = this.#state?.get<unknown>(RUN_TRACES_STORAGE_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is RunTraceRecord =>
        Boolean(r) &&
        typeof r === "object" &&
        typeof (r as RunTraceRecord).id === "string" &&
        typeof (r as RunTraceRecord).mode === "string" &&
        Array.isArray((r as RunTraceRecord).spans),
    );
  }

  async save(record: RunTraceRecord): Promise<void> {
    if (!this.#state) return;
    const next = [record, ...this.list().filter((r) => r.id !== record.id)].slice(0, MAX_STORED_RUN_TRACES);
    await this.#state.update(RUN_TRACES_STORAGE_KEY, next);
    this.#notify();
  }

  async clear(): Promise<void> {
    if (!this.#state) return;
    await this.#state.update(RUN_TRACES_STORAGE_KEY, undefined);
    this.#notify();
  }
}
