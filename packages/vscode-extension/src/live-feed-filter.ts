import { randomUUID } from "node:crypto";
import { hideSecrets, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { scrubHarnessOutput } from "./agents/harness-tools.ts";
import { noteHoldsSecret } from "./agents/project-memory.ts";
import type { AgentEvent } from "./agents/types.ts";
import { isSecretFile, normalizeRelPath } from "./agents/workspace-copy.ts";

export type LiveFeedLane = "shared" | "lane-1" | "lane-2";

export type LiveFeedStageId =
  | "meeting"
  | "decision-gate"
  | "before-plan"
  | "planner"
  | "coder"
  | "merge"
  | "after-code"
  | "checks"
  | "reviewer"
  | "done";

export type LiveFeedItemKind =
  | "stage-start"
  | "thinking"
  | "text"
  | "tool"
  | "file-touch"
  | "check"
  | "stand-in"
  | "steer"
  | "roundtable"
  | "warning";

export type LiveFeedItemStatus = "running" | "ok" | "error" | "denied" | "paused";

export interface LiveFeedItem {
  readonly id: string;
  readonly at: number;
  readonly stage: LiveFeedStageId;
  readonly lane: LiveFeedLane;
  readonly roleLabel: string;
  readonly backendLabel: string;
  readonly model?: string;
  readonly kind: LiveFeedItemKind;
  readonly text: string;
  readonly targetPath?: string;
  readonly status?: LiveFeedItemStatus;
}

export interface LiveFeedSummary {
  readonly stageLabel: string;
  readonly activeCount: number;
  readonly paused: boolean;
}

export const MAX_FEED_ITEMS_PER_CHAT = 200;
export const MAX_FEED_BYTES_PER_CHAT = 256 * 1024;
export const FEED_BATCH_FLUSH_MS = 100;
export const VIBECODE_COPY_PREVIEW_SCHEME = "vibecode-copy-preview";
export const MAX_SINGLE_ITEM_CHARS = 12_000;

export const PROTECTED_ITEM_KINDS: ReadonlySet<LiveFeedItemKind> = new Set([
  "stage-start",
  "stand-in",
  "steer",
  "roundtable",
]);

/**
 * Multi-layer O(N) secret scrubber applied to all thinking, prose, tool targets,
 * steering notes, and roundtable replies before entering the Live Feed buffer.
 */
export function scrubFeedText(rawText: string): string {
  if (!rawText) return "";
  const pass1 = hideSecrets(scrubHarnessOutput(rawText));
  const lines = pass1.split("\n");
  let redactedAny = false;
  const cleanedLines = lines.map((line) => {
    if (!line.trim()) return line;
    if (noteHoldsSecret(line)) {
      redactedAny = true;
      return "[secret hidden]";
    }
    return line;
  });
  return redactedAny ? cleanedLines.join("\n") : pass1;
}

export function estimateItemBytes(item: LiveFeedItem): number {
  return (
    96 +
    Buffer.byteLength(item.roleLabel, "utf8") +
    Buffer.byteLength(item.backendLabel, "utf8") +
    Buffer.byteLength(item.text, "utf8") +
    (item.targetPath ? Buffer.byteLength(item.targetPath, "utf8") : 0) +
    (item.model ? Buffer.byteLength(item.model, "utf8") : 0)
  );
}

export interface LiveFeedStreamFilterOptions {
  readonly stage: LiveFeedStageId;
  readonly lane: LiveFeedLane;
  readonly roleLabel: string;
  readonly backendLabel: string;
  readonly model?: string;
  /** Item kind emitted for streamed prose (`"text"` by default, or `"roundtable"` for read-only roundtable replies). */
  readonly textKind?: "text" | "roundtable";
  /** When true, raw event.type === "text" JSON chunks are suppressed from the feed. */
  readonly hasOutputSchema?: boolean;
}

const VIBE_OPEN_PREFIX = "<vibe-file";
const VIBE_CLOSE_TAG = "</vibe-file>";
const MAX_SECRET_PREFIX_HOLD_CHARS = 256;
/**
 * Trailing partial token/header suffix at the end of a non-final stream delta that could complete
 * into a secret key, Bearer header, or KEY=value assignment on the next chunk.
 */
const TRAILING_SECRET_PREFIX_RE =
  /(?:bearer[ \t]+\S*|authorization:[ \t]*\S*|--(?:api[-_]?key|token|secret|password)[ \t=]+\S*|\b(?:sk|rk|pk|gsk|hf|npm|xox[baprs]|glpat|xai|gh[pousr]|github_pat|sbp|sb_secret|AIza|AKIA|ya29|eyJ)[A-Za-z0-9._-]*|\b[A-Za-z0-9_]*(?:pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key)[ \t]*[:=][ \t]*["']?\S*)$/i;

function splitSafePrefixForStreaming(raw: string, isFinal: boolean): { readonly emit: string; readonly hold: string } {
  if (isFinal || !raw) return { emit: raw, hold: "" };
  const m = TRAILING_SECRET_PREFIX_RE.exec(raw);
  if (!m || m[0].length > MAX_SECRET_PREFIX_HOLD_CHARS) {
    return { emit: raw, hold: "" };
  }
  return {
    emit: raw.slice(0, m.index),
    hold: m[0],
  };
}

export function hasSecretInTargetPath(rawPath: string, cleanPath: string): boolean {
  if (!cleanPath || cleanPath.startsWith("..") || isSecretFile(rawPath) || isSecretFile(cleanPath)) {
    return true;
  }
  if (scrubFeedText(rawPath) !== rawPath || scrubFeedText(cleanPath) !== cleanPath) {
    return true;
  }
  return scanFilesForLeakedSecrets([{ path: "target.txt", content: `${rawPath}\n${cleanPath}` }]).length > 0;
}

/**
 * Stateful per-turn stream filter that separates thinking, tool events, and explanation prose
 * while stripping `<vibe-file>` code payloads (turning them into compact `file-touch` chips)
 * and suppressing raw `outputSchema` JSON dumps.
 */
export class LiveFeedStreamFilter {
  readonly #opts: LiveFeedStreamFilterOptions;
  #inVibeFile = false;
  #readingOpenTag = false;
  #carry = "";
  #thinkingHold = "";
  #textHold = "";
  readonly #seenPaths = new Set<string>();

  constructor(opts: LiveFeedStreamFilterOptions) {
    this.#opts = opts;
  }

  #textKind(): "text" | "roundtable" {
    return this.#opts.textKind === "roundtable" ? "roundtable" : "text";
  }

  #makeItem(
    kind: LiveFeedItemKind,
    text: string,
    extra: { targetPath?: string; status?: LiveFeedItemStatus } = {},
  ): LiveFeedItem {
    return {
      id: randomUUID(),
      at: Date.now(),
      stage: this.#opts.stage,
      lane: this.#opts.lane,
      roleLabel: this.#opts.roleLabel,
      backendLabel: this.#opts.backendLabel,
      ...(this.#opts.model ? { model: this.#opts.model } : {}),
      kind,
      text: scrubFeedText(text).slice(0, MAX_SINGLE_ITEM_CHARS),
      ...(extra.targetPath ? { targetPath: extra.targetPath } : {}),
      ...(extra.status ? { status: extra.status } : {}),
    };
  }

  #emitProse(rawChunk: string, isFinal: boolean): LiveFeedItem[] {
    const combined = this.#textHold + rawChunk;
    const { emit, hold } = splitSafePrefixForStreaming(combined, isFinal);
    this.#textHold = hold;
    if (!emit) return [];
    return [this.#makeItem(this.#textKind(), emit, { status: isFinal ? "ok" : "running" })];
  }

  #flushThinkingHold(status: LiveFeedItemStatus = "ok"): LiveFeedItem[] {
    if (!this.#thinkingHold) return [];
    const pending = this.#thinkingHold;
    this.#thinkingHold = "";
    return [this.#makeItem("thinking", pending, { status })];
  }

  pushEvent(event: AgentEvent): LiveFeedItem[] {
    if (event.type === "thinking") {
      if (!event.delta) return [];
      const combined = this.#thinkingHold + event.delta;
      const { emit, hold } = splitSafePrefixForStreaming(combined, false);
      this.#thinkingHold = hold;
      if (!emit) return [];
      return [this.#makeItem("thinking", emit, { status: "running" })];
    }

    if (event.type === "tool") {
      const pre = this.#flushThinkingHold("running");
      const rawTarget = event.target?.trim() ?? "";
      const normPath = rawTarget ? normalizeRelPath(rawTarget) : "";
      const blockedSecret = Boolean(
        rawTarget &&
          (Boolean(normPath && (isSecretFile(rawTarget) || isSecretFile(normPath))) ||
            scrubFeedText(rawTarget) !== rawTarget ||
            scanFilesForLeakedSecrets([{ path: "target.txt", content: rawTarget }]).length > 0),
      );
      const safeTarget = blockedSecret ? undefined : rawTarget ? scrubFeedText(rawTarget) : undefined;
      const canLinkTarget = Boolean(
        safeTarget &&
          !safeTarget.includes(" ") &&
          normPath &&
          !hasSecretInTargetPath(rawTarget, normPath),
      );
      const status: LiveFeedItemStatus =
        event.status === "error"
          ? "error"
          : event.status === "denied" || blockedSecret
            ? "denied"
            : event.status === "ok"
              ? "ok"
              : "running";
      const label = blockedSecret
        ? `${event.name}: [secret file blocked]`
        : safeTarget
          ? `${event.name}: ${safeTarget}`
          : event.name;
      return [
        ...pre,
        this.#makeItem("tool", label, {
          ...(canLinkTarget ? { targetPath: normPath } : {}),
          status,
        }),
      ];
    }

    // event.type === "text"
    if (this.#opts.hasOutputSchema) {
      return [];
    }
    if (!event.delta) return [];
    return [...this.#flushThinkingHold("running"), ...this.#consumeTextChunk(event.delta, false)];
  }

  flush(): LiveFeedItem[] {
    const flushedThinking = this.#flushThinkingHold("ok");
    if (this.#opts.hasOutputSchema) {
      this.#carry = "";
      this.#textHold = "";
      return flushedThinking;
    }
    return [...flushedThinking, ...this.#consumeTextChunk("", true)];
  }

  #consumeTextChunk(chunk: string, isFinal: boolean): LiveFeedItem[] {
    this.#carry += chunk;
    const out: LiveFeedItem[] = [];

    while (this.#carry.length > 0) {
      if (this.#readingOpenTag) {
        const gtIdx = this.#carry.indexOf(">");
        if (gtIdx < 0) {
          if (isFinal) {
            // Malformed unclosed <vibe-file tag at EOF: drop safely rather than dumping partial code.
            this.#carry = "";
            this.#readingOpenTag = false;
          }
          break;
        }
        const openTag = this.#carry.slice(0, gtIdx + 1);
        this.#carry = this.#carry.slice(gtIdx + 1);
        this.#readingOpenTag = false;
        this.#inVibeFile = true;

        const pathMatch = /\bpath\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(openTag);
        const rawPath = (pathMatch?.[1] ?? pathMatch?.[2] ?? "").trim();
        const norm = normalizeRelPath(rawPath);
        if (norm && !hasSecretInTargetPath(rawPath, norm)) {
          if (!this.#seenPaths.has(norm)) {
            this.#seenPaths.add(norm);
            out.push(this.#makeItem("file-touch", norm, { targetPath: norm, status: "running" }));
          }
        }
        continue;
      }

      if (this.#inVibeFile) {
        const closeIdx = this.#carry.toLowerCase().indexOf(VIBE_CLOSE_TAG);
        if (closeIdx < 0) {
          if (isFinal) {
            this.#carry = "";
            this.#inVibeFile = false;
          } else {
            // Retain only enough tail bytes to match a split `</vibe-file>` tag across chunks.
            const keep = VIBE_CLOSE_TAG.length - 1;
            if (this.#carry.length > keep) {
              this.#carry = this.#carry.slice(-keep);
            }
          }
          break;
        }
        this.#carry = this.#carry.slice(closeIdx + VIBE_CLOSE_TAG.length);
        this.#inVibeFile = false;
        continue;
      }

      // Normal explanation prose outside <vibe-file>
      const lower = this.#carry.toLowerCase();
      const openIdx = lower.indexOf(VIBE_OPEN_PREFIX);
      if (openIdx >= 0) {
        const before = this.#carry.slice(0, openIdx);
        out.push(...this.#emitProse(before, true));
        this.#carry = this.#carry.slice(openIdx);
        this.#readingOpenTag = true;
        continue;
      }

      if (isFinal) {
        out.push(...this.#emitProse(this.#carry, true));
        this.#carry = "";
        break;
      }

      // Hold back any trailing `<...` suffix that could be a partial `<vibe-file` prefix.
      let holdFrom = -1;
      const maxCheck = Math.min(this.#carry.length, VIBE_OPEN_PREFIX.length - 1);
      for (let len = maxCheck; len >= 1; len--) {
        const suffix = lower.slice(-len);
        if (VIBE_OPEN_PREFIX.startsWith(suffix)) {
          holdFrom = this.#carry.length - len;
          break;
        }
      }

      if (holdFrom === 0) {
        break;
      }
      if (holdFrom > 0) {
        const safePrefix = this.#carry.slice(0, holdFrom);
        this.#carry = this.#carry.slice(holdFrom);
        out.push(...this.#emitProse(safePrefix, false));
        break;
      }

      out.push(...this.#emitProse(this.#carry, false));
      this.#carry = "";
      break;
    }

    if (isFinal && this.#textHold) {
      out.push(...this.#emitProse("", true));
    }

    return out.filter((item) => item.text.length > 0 || item.kind === "file-touch");
  }
}
