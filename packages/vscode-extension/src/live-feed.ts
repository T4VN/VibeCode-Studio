import { randomUUID } from "node:crypto";
import { hideSecrets, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr, uiLanguage } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { scrubHarnessOutput } from "./agents/harness-tools.ts";
import { noteHoldsSecret } from "./agents/project-memory.ts";
import type { AgentEvent } from "./agents/types.ts";
import { isSecretFile, normalizeRelPath } from "./agents/workspace-copy.ts";
import type { UiLanguage } from "./i18n.ts";
import { escapeHtml, pageColorsCss, svgIcon, type UiIconName } from "./webview-ui-kit.ts";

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

const MAX_COPY_PREVIEW_BYTES = 512 * 1024;
const MAX_COPY_PREVIEW_ENTRIES = 32;
const MAX_SINGLE_ITEM_CHARS = 12_000;

const PROTECTED_ITEM_KINDS: ReadonlySet<LiveFeedItemKind> = new Set([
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

function estimateItemBytes(item: LiveFeedItem): number {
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
  /** When true, raw event.type === "text" JSON chunks are suppressed from the feed. */
  readonly hasOutputSchema?: boolean;
}

const VIBE_OPEN_PREFIX = "<vibe-file";
const VIBE_CLOSE_TAG = "</vibe-file>";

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
  readonly #seenPaths = new Set<string>();

  constructor(opts: LiveFeedStreamFilterOptions) {
    this.#opts = opts;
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

  pushEvent(event: AgentEvent): LiveFeedItem[] {
    if (event.type === "thinking") {
      if (!event.delta) return [];
      return [this.#makeItem("thinking", event.delta, { status: "running" })];
    }

    if (event.type === "tool") {
      const rawTarget = event.target?.trim() ?? "";
      const normPath = rawTarget ? normalizeRelPath(rawTarget) : "";
      const blockedSecret = Boolean(normPath && (isSecretFile(rawTarget) || isSecretFile(normPath)));
      const safeTarget = blockedSecret ? undefined : rawTarget ? scrubFeedText(rawTarget) : undefined;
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
        this.#makeItem("tool", label, {
          ...(safeTarget && !safeTarget.includes(" ") ? { targetPath: normPath || safeTarget } : {}),
          status,
        }),
      ];
    }

    // event.type === "text"
    if (this.#opts.hasOutputSchema) {
      return [];
    }
    if (!event.delta) return [];
    return this.#consumeTextChunk(event.delta, false);
  }

  flush(): LiveFeedItem[] {
    if (this.#opts.hasOutputSchema) {
      this.#carry = "";
      return [];
    }
    return this.#consumeTextChunk("", true);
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
        if (norm && !norm.startsWith("..") && !isSecretFile(rawPath) && !isSecretFile(norm)) {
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
        if (before) {
          out.push(this.#makeItem("text", before, { status: "running" }));
        }
        this.#carry = this.#carry.slice(openIdx);
        this.#readingOpenTag = true;
        continue;
      }

      if (isFinal) {
        out.push(this.#makeItem("text", this.#carry, { status: "ok" }));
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
        out.push(this.#makeItem("text", safePrefix, { status: "running" }));
        break;
      }

      out.push(this.#makeItem("text", this.#carry, { status: "running" }));
      this.#carry = "";
      break;
    }

    return out.filter((item) => item.text.length > 0 || item.kind === "file-touch");
  }
}

export function stageDisplayLabel(stage: LiveFeedStageId, lang: UiLanguage = "vi"): string {
  const en = lang === "en";
  switch (stage) {
    case "meeting":
      return en ? "Spec Meeting" : tr("Họp đặc tả");
    case "decision-gate":
      return en ? "Decision Gate" : tr("Kiểm tra xung đột");
    case "before-plan":
      return en ? "Pre-Plan" : tr("Trước kế hoạch");
    case "planner":
      return en ? "Planning" : tr("Lập kế hoạch");
    case "coder":
      return en ? "Coding" : tr("Viết code");
    case "merge":
      return en ? "Merging" : tr("Gộp thay đổi");
    case "after-code":
      return en ? "Post-Code" : tr("Sau khi viết code");
    case "checks":
      return en ? "Checks" : tr("Chạy kiểm tra");
    case "reviewer":
      return en ? "Review" : tr("Rà soát");
    case "done":
      return en ? "Done" : tr("Hoàn tất");
  }
}

export type LiveFeedNewItemInput = Omit<LiveFeedItem, "id" | "at"> & {
  readonly id?: string;
  readonly at?: number;
};

/**
 * Per-chat RAM ring buffer enforcing `<= 200` items and `<= 256 KiB` UTF-8.
 * Coalesces consecutive streaming `thinking` / `text` deltas per `(stage, lane, roleLabel)`
 * and re-scrubs combined text so split-chunk secrets never survive across chunk boundaries.
 */
export class LiveFeedSessionBuffer {
  readonly chatId: string;
  title: string;
  stage: LiveFeedStageId = "planner";
  paused = false;
  running = false;
  roundInfo = "";
  calls = 0;
  readonly #items: LiveFeedItem[] = [];
  #totalBytes = 0;
  #hiddenCount = 0;
  #summaryItemId: string | null = null;

  constructor(chatId: string, title = "") {
    this.chatId = chatId;
    this.title = title;
  }

  get items(): readonly LiveFeedItem[] {
    return this.#items;
  }

  get totalBytes(): number {
    return this.#totalBytes;
  }

  get hiddenCount(): number {
    return this.#hiddenCount;
  }

  clear(): void {
    this.#items.length = 0;
    this.#totalBytes = 0;
    this.#hiddenCount = 0;
    this.#summaryItemId = null;
  }

  append(input: LiveFeedNewItemInput): LiveFeedItem {
    this.stage = input.stage;
    if (input.targetPath) {
      const cleanTarget = normalizeRelPath(input.targetPath);
      if (!cleanTarget || isSecretFile(input.targetPath) || isSecretFile(cleanTarget)) {
        input = { ...input, targetPath: undefined, text: "[secret file blocked]", status: "denied" };
      } else {
        input = { ...input, targetPath: cleanTarget };
      }
    }

    // Coalesce consecutive streaming `thinking` or `text` deltas on the same role & lane.
    if (input.kind === "thinking" || input.kind === "text") {
      const lastIdx = this.#items.length - 1;
      const prev = lastIdx >= 0 ? this.#items[lastIdx] : undefined;
      if (
        prev &&
        prev.id !== this.#summaryItemId &&
        prev.kind === input.kind &&
        prev.stage === input.stage &&
        prev.lane === input.lane &&
        prev.roleLabel === input.roleLabel &&
        prev.backendLabel === input.backendLabel
      ) {
        const mergedRaw = (prev.text + input.text).slice(-MAX_SINGLE_ITEM_CHARS);
        const mergedScrubbed = scrubFeedText(mergedRaw);
        const updated: LiveFeedItem = {
          ...prev,
          text: mergedScrubbed,
          status: input.status ?? prev.status,
        };
        this.#totalBytes += estimateItemBytes(updated) - estimateItemBytes(prev);
        this.#items[lastIdx] = updated;
        this.#enforceLimits();
        return updated;
      }
    }

    const created: LiveFeedItem = {
      id: input.id || randomUUID(),
      at: input.at ?? Date.now(),
      stage: input.stage,
      lane: input.lane,
      roleLabel: scrubFeedText(input.roleLabel).slice(0, 80) || "AI",
      backendLabel: scrubFeedText(input.backendLabel).slice(0, 80) || "AI",
      ...(input.model ? { model: scrubFeedText(input.model).slice(0, 80) } : {}),
      kind: input.kind,
      text: scrubFeedText(input.text).slice(0, MAX_SINGLE_ITEM_CHARS),
      ...(input.targetPath ? { targetPath: input.targetPath } : {}),
      ...(input.status ? { status: input.status } : {}),
    };

    this.#items.push(created);
    this.#totalBytes += estimateItemBytes(created);
    this.#enforceLimits();
    return created;
  }

  #enforceLimits(): void {
    while (this.#items.length > MAX_FEED_ITEMS_PER_CHAT || this.#totalBytes > MAX_FEED_BYTES_PER_CHAT) {
      // First evict oldest non-protected item (excluding the synthetic hidden-counter banner at index 0).
      let victimIdx = this.#items.findIndex(
        (it) => it.id !== this.#summaryItemId && !PROTECTED_ITEM_KINDS.has(it.kind),
      );
      if (victimIdx < 0) {
        victimIdx = this.#items.findIndex((it) => it.id !== this.#summaryItemId);
      }
      if (victimIdx < 0) break;

      const [removed] = this.#items.splice(victimIdx, 1);
      this.#totalBytes = Math.max(0, this.#totalBytes - estimateItemBytes(removed));
      this.#hiddenCount += 1;
      this.#upsertHiddenSummaryBanner();

      // Safety valve if even 1 item + summary banner somehow exceeds budget.
      if (this.#items.length <= 2 && this.#totalBytes <= MAX_FEED_BYTES_PER_CHAT) break;
    }
  }

  #upsertHiddenSummaryBanner(): void {
    const summaryText = tr`Đã ẩn ${this.#hiddenCount} bước cũ`;
    if (this.#summaryItemId && this.#items[0]?.id === this.#summaryItemId) {
      const prev = this.#items[0];
      const next: LiveFeedItem = { ...prev, text: summaryText };
      this.#totalBytes += estimateItemBytes(next) - estimateItemBytes(prev);
      this.#items[0] = next;
      return;
    }
    const id = this.#summaryItemId ?? `hidden-${randomUUID()}`;
    this.#summaryItemId = id;
    const banner: LiveFeedItem = {
      id,
      at: Date.now(),
      stage: this.stage,
      lane: "shared",
      roleLabel: "Vibecode",
      backendLabel: "Buffer",
      kind: "warning",
      text: summaryText,
    };
    this.#items.unshift(banner);
    this.#totalBytes += estimateItemBytes(banner);
  }

  buildSummary(lang: UiLanguage = "vi"): LiveFeedSummary | null {
    if (!this.running && !this.paused && this.#items.length === 0) return null;
    const activeRoles = new Set(
      this.#items
        .filter((it) => it.status === "running")
        .map((it) => `${it.lane}::${it.roleLabel}`),
    );
    return {
      stageLabel: stageDisplayLabel(this.stage, lang),
      activeCount: Math.max(this.running ? 1 : 0, activeRoles.size),
      paused: this.paused,
    };
  }
}

/**
 * Read-only virtual document provider (`vibecode-copy-preview:`) for viewing live diffs
 * of files inside a temporary WorkspaceCopy without locking files on disk or allowing `Ctrl+S` writes.
 */
export class VibecodeCopyPreviewProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  readonly #snapshots = new Map<string, string>();
  readonly #onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.#onDidChangeEmitter.event;

  setSnapshot(chatId: string, relPath: string, content: string): vscode.Uri | null {
    const cleanPath = normalizeRelPath(relPath);
    if (!cleanPath || cleanPath.startsWith("..") || isSecretFile(relPath) || isSecretFile(cleanPath)) {
      return null;
    }
    if (Buffer.byteLength(content, "utf8") > MAX_COPY_PREVIEW_BYTES) {
      return null;
    }
    if (scanFilesForLeakedSecrets([{ path: cleanPath, content }]).length > 0) {
      return null;
    }

    const safeChat = encodeURIComponent(chatId || "default");
    const uri = vscode.Uri.from({
      scheme: VIBECODE_COPY_PREVIEW_SCHEME,
      path: `/${safeChat}/${cleanPath}`,
    });
    const key = uri.toString();
    if (!this.#snapshots.has(key) && this.#snapshots.size >= MAX_COPY_PREVIEW_ENTRIES) {
      const oldestKey = this.#snapshots.keys().next().value;
      if (oldestKey !== undefined) this.#snapshots.delete(oldestKey);
    }
    this.#snapshots.set(key, content);
    this.#onDidChangeEmitter.fire(uri);
    return uri;
  }

  setEmptyBaseline(relPath: string): vscode.Uri | null {
    const cleanPath = normalizeRelPath(relPath);
    if (!cleanPath || cleanPath.startsWith("..") || isSecretFile(cleanPath)) return null;
    const uri = vscode.Uri.from({
      scheme: VIBECODE_COPY_PREVIEW_SCHEME,
      path: `/__empty__/${cleanPath}`,
    });
    this.#snapshots.set(uri.toString(), "");
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.#snapshots.get(uri.toString()) ?? "";
  }

  clearChat(chatId: string): void {
    const prefix = `${VIBECODE_COPY_PREVIEW_SCHEME}:/${encodeURIComponent(chatId || "default")}/`;
    for (const key of [...this.#snapshots.keys()]) {
      if (key.startsWith(prefix)) this.#snapshots.delete(key);
    }
  }

  dispose(): void {
    this.#snapshots.clear();
    this.#onDidChangeEmitter.dispose();
  }
}

export async function openReadOnlyCopyDiff(opts: {
  readonly provider: VibecodeCopyPreviewProvider;
  readonly workspaceRootUri: vscode.Uri;
  readonly chatId: string;
  readonly relPath: string;
  readonly copyContent: string;
}): Promise<boolean> {
  const cleanPath = normalizeRelPath(opts.relPath);
  if (!cleanPath || cleanPath.startsWith("..") || isSecretFile(cleanPath)) return false;
  const rightUri = opts.provider.setSnapshot(opts.chatId, cleanPath, opts.copyContent);
  if (!rightUri) return false;

  const candidateLeft = vscode.Uri.joinPath(opts.workspaceRootUri, ...cleanPath.split("/"));
  let leftUri: vscode.Uri | null = candidateLeft;
  try {
    await vscode.workspace.fs.stat(candidateLeft);
  } catch {
    leftUri = opts.provider.setEmptyBaseline(cleanPath);
  }
  if (!leftUri) return false;

  await vscode.commands.executeCommand(
    "vscode.diff",
    leftUri,
    rightUri,
    tr`Xem trước bản sao (chỉ đọc): ${cleanPath}`,
  );
  return true;
}

export interface LiveFeedChatOption {
  readonly id: string;
  readonly title: string;
  readonly running: boolean;
  readonly paused: boolean;
}

export interface LiveFeedViewState {
  readonly activeChatId: string;
  readonly chats: readonly LiveFeedChatOption[];
  readonly stage: LiveFeedStageId;
  readonly running: boolean;
  readonly paused: boolean;
  readonly pauseRequested?: boolean;
  readonly roundInfo?: string;
  readonly calls?: number;
  readonly items: readonly LiveFeedItem[];
}

export type LiveFeedActionMessage =
  | { readonly type: "selectChat"; readonly chatId: string }
  | { readonly type: "steerOrDiscuss"; readonly target: string; readonly text: string }
  | { readonly type: "interruptRole"; readonly target: string; readonly text: string }
  | { readonly type: "togglePause" }
  | { readonly type: "stopRun" }
  | { readonly type: "openCopyDiff"; readonly path: string }
  | { readonly type: "promoteToSteer"; readonly text: string }
  | { readonly type: "openTeamBoard" };

function kindIcon(kind: LiveFeedItemKind): UiIconName {
  switch (kind) {
    case "stage-start":
      return "activity";
    case "thinking":
      return "sparkle";
    case "tool":
      return "code";
    case "file-touch":
      return "folder";
    case "check":
      return "check";
    case "stand-in":
      return "refresh";
    case "steer":
      return "bolt";
    case "roundtable":
      return "user";
    case "warning":
      return "alert";
    case "text":
      return "layers";
  }
}

const PIPELINE_STEPS: readonly { readonly id: LiveFeedStageId; readonly vi: string; readonly en: string }[] = [
  { id: "before-plan", vi: "1. Trước kế hoạch", en: "1. Pre-Plan" },
  { id: "planner", vi: "2. Lập kế hoạch", en: "2. Plan" },
  { id: "coder", vi: "3. Viết code", en: "3. Code" },
  { id: "reviewer", vi: "4. Kiểm tra & Rà soát", en: "4. Verify & Review" },
];

const RECIPIENT_CHIPS: readonly { readonly id: string; readonly vi: string; readonly en: string }[] = [
  { id: "all", vi: "Cả đội (@all)", en: "All (@all)" },
  { id: "planner", vi: "Lập kế hoạch (@planner)", en: "Planner (@planner)" },
  { id: "coder-1", vi: "Làn 1 (@lane-1)", en: "Lane 1 (@lane-1)" },
  { id: "coder-2", vi: "Làn 2 (@lane-2)", en: "Lane 2 (@lane-2)" },
  { id: "reviewer", vi: "Rà soát (@reviewer)", en: "Reviewer (@reviewer)" },
  { id: "product", vi: "Sản phẩm (@product)", en: "Product (@product)" },
  { id: "tech", vi: "Kỹ thuật (@tech)", en: "Tech (@tech)" },
  { id: "risk", vi: "Rủi ro (@risk)", en: "Risk (@risk)" },
];

function normalizedPipelineStage(stage: LiveFeedStageId): LiveFeedStageId {
  if (stage === "meeting" || stage === "decision-gate") return "before-plan";
  if (stage === "merge" || stage === "after-code") return "coder";
  if (stage === "checks" || stage === "done") return "reviewer";
  return stage;
}

function renderFeedItemHtml(item: LiveFeedItem, en: boolean): string {
  const safeText = escapeHtml(item.text);
  const roleTitle = escapeHtml(item.roleLabel);
  const engineSub = escapeHtml(item.model ? `${item.backendLabel} · ${item.model}` : item.backendLabel);
  const statusClass = item.status ? ` st-${item.status}` : "";

  const diffChip =
    item.targetPath && !isSecretFile(item.targetPath)
      ? `<button type="button" class="lf-chip-btn" data-action="openCopyDiff" data-path="${escapeHtml(item.targetPath)}">${svgIcon("code", 12)}<span>${escapeHtml(item.targetPath)}</span></button>`
      : "";

  const promoteBtn =
    item.kind === "roundtable"
      ? `<button type="button" class="lf-chip-btn" data-action="promoteToSteer" data-steer-text="${escapeHtml(item.text.slice(0, 500))}">${svgIcon("arrowRight", 12)}<span>${en ? "Use in next step" : tr("Đưa vào chỉ dẫn bước tới")}</span></button>`
      : "";

  return `<article class="lf-item kind-${item.kind}${statusClass}" data-item-id="${escapeHtml(item.id)}" data-lane="${item.lane}" data-role="${roleTitle}">
    <header class="lf-item-head">
      <span class="lf-item-icon">${svgIcon(kindIcon(item.kind), 13)}</span>
      <strong class="lf-item-role">${roleTitle}</strong>
      <span class="lf-item-engine">${engineSub}</span>
    </header>
    <div class="lf-item-body">${safeText}</div>
    ${diffChip || promoteBtn ? `<footer class="lf-item-foot">${diffChip}${promoteBtn}</footer>` : ""}
  </article>`;
}

/**
 * Pure HTML builder for `AI Live Feed` (`0` vscode runtime dependencies so `ui-language.test.ts`
 * and `live-feed-stream.test.ts` can verify Dark/Light tokens, SVG icons, and `<script>` syntax directly).
 */
export function buildLiveFeedHtml(
  state: LiveFeedViewState,
  lang: UiLanguage = uiLanguage() === "en" ? "en" : "vi",
  isVibecodeApp = true,
): string {
  const en = lang === "en";
  const nonce = randomUUID().replaceAll("-", "");
  const activeStep = normalizedPipelineStage(state.stage);

  const chatTabsHtml =
    state.chats.length > 1
      ? `<div class="lf-chats" role="tablist" aria-label="${en ? "Active chats" : tr("Các phiên chat")}">${state.chats
          .map(
            (c) =>
              `<button type="button" role="tab" aria-selected="${c.id === state.activeChatId}" class="lf-btn-sm${c.id === state.activeChatId ? " is-active" : ""}" data-action="selectChat" data-chat-id="${escapeHtml(c.id)}">${c.running ? '<span class="vb-live-dot" aria-hidden="true"></span>' : ""}<span>${escapeHtml(c.title || "Chat")}</span></button>`,
          )
          .join("")}</div>`
      : "";

  const pipelineHtml = PIPELINE_STEPS.map(
    (step) =>
      `<span class="lf-step${step.id === activeStep ? " is-current" : ""}">${escapeHtml(en ? step.en : tr(step.vi))}</span>`,
  ).join('<span class="lf-step-sep" aria-hidden="true"></span>');

  const lane1Items = state.items.filter((it) => it.lane === "lane-1");
  const lane2Items = state.items.filter((it) => it.lane === "lane-2");
  const sharedItems = state.items.filter((it) => it.lane === "shared");
  const hasParallelLanes = lane1Items.length > 0 || lane2Items.length > 0;

  const parallelGridHtml = hasParallelLanes
    ? `<section class="lf-lanes" id="lf-lanes">
        <div class="lf-lane" id="lf-lane-1">
          <div class="lf-lane-title">${svgIcon("layers", 13)}<span>${en ? "Parallel Lane 1" : tr("Làn song song 1")}</span></div>
          <div class="lf-lane-list" id="lf-lane-1-list">${lane1Items.map((it) => renderFeedItemHtml(it, en)).join("")}</div>
        </div>
        <div class="lf-lane" id="lf-lane-2">
          <div class="lf-lane-title">${svgIcon("layers", 13)}<span>${en ? "Parallel Lane 2" : tr("Làn song song 2")}</span></div>
          <div class="lf-lane-list" id="lf-lane-2-list">${lane2Items.map((it) => renderFeedItemHtml(it, en)).join("")}</div>
        </div>
      </section>`
    : `<section class="lf-lanes" id="lf-lanes" hidden>
        <div class="lf-lane" id="lf-lane-1">
          <div class="lf-lane-title">${svgIcon("layers", 13)}<span>${en ? "Parallel Lane 1" : tr("Làn song song 1")}</span></div>
          <div class="lf-lane-list" id="lf-lane-1-list"></div>
        </div>
        <div class="lf-lane" id="lf-lane-2">
          <div class="lf-lane-title">${svgIcon("layers", 13)}<span>${en ? "Parallel Lane 2" : tr("Làn song song 2")}</span></div>
          <div class="lf-lane-list" id="lf-lane-2-list"></div>
        </div>
      </section>`;

  const emptyStateHtml =
    state.items.length === 0
      ? `<div class="lf-empty" id="lf-empty">${escapeHtml(
          en
            ? "Live reasoning, parallel coder lanes, and roundtable replies appear here. You can also ask @all a read-only roundtable question below."
            : tr("Dòng suy nghĩ trực tiếp, 2 làn viết code song song và thảo luận bàn tròn sẽ hiện tại đây. Bạn cũng có thể đặt câu hỏi chỉ-đọc cho @all ở ô bên dưới."),
        )}</div>`
      : "";

  const recipientChipsHtml = RECIPIENT_CHIPS.map(
    (chip, idx) =>
      `<button type="button" class="lf-target-chip${idx === 0 ? " is-selected" : ""}" data-target-chip="${chip.id}" aria-pressed="${idx === 0}">${escapeHtml(en ? chip.en : tr(chip.vi))}</button>`,
  ).join("");

  const pauseLabel = state.paused
    ? en
      ? "Resume"
      : tr("Tiếp tục")
    : state.pauseRequested
      ? en
        ? "Pausing after step…"
        : tr("Đang chờ hết bước…")
      : en
        ? "Pause after step"
        : tr("Tạm dừng sau bước này");

  const clientLabels = JSON.stringify({
    useInNextStep: en ? "Use in next step" : tr("Đưa vào chỉ dẫn bước tới"),
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="${en ? "en" : "vi"}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; padding: 0; font-family: var(--vscode-font-family, sans-serif); font-size: 13px; color: var(--vb-text); background: var(--vb-bg); }
    :where(button, textarea, input):focus-visible { outline: 2px solid var(--vb-focus); outline-offset: 2px; }
    .lf-shell { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
    .lf-top { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--vb-border); background: var(--vb-surface); flex-shrink: 0; }
    .lf-top-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .lf-brand { display: inline-flex; align-items: center; gap: 7px; font-size: 14.5px; font-weight: 600; color: var(--vb-bright); }
    .vb-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vb-ok); display: inline-block; flex-shrink: 0; }
    .vb-live-dot.is-paused { background: var(--vb-warn); }
    .lf-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11.5px; color: var(--vb-muted); }
    .lf-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-text); }
    .lf-chats { display: flex; flex-wrap: wrap; gap: 6px; }
    .lf-pipeline { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .lf-step { padding: 3px 9px; border-radius: 999px; border: 1px solid var(--vb-border); background: var(--vb-surface-soft); color: var(--vb-muted); font-size: 11.5px; font-weight: 500; }
    .lf-step.is-current { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); font-weight: 600; }
    .lf-step-sep { width: 10px; height: 1px; background: var(--vb-border-strong); display: inline-block; }
    .lf-btn-sm { min-height: 28px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-bright); cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 500; padding: 4px 10px; display: inline-flex; align-items: center; gap: 5px; }
    .lf-btn-sm:hover:not(:disabled) { border-color: var(--vb-accent-border); }
    .lf-btn-sm.is-active { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); }
    .lf-btn-sm:disabled { opacity: 0.5; cursor: default; }
    .vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-primary:hover:not(:disabled) { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); }
    .lf-stream { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
    .lf-empty { padding: 18px; border-radius: 10px; border: 1px dashed var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-muted); line-height: 1.5; }
    .lf-lanes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .lf-lanes[hidden] { display: none; }
    .lf-lane { border: 1px solid var(--vb-border); border-radius: 10px; background: var(--vb-surface); padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .lf-lane-title { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--vb-accent-text); }
    .lf-lane-list, .lf-shared-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .lf-item { border: 1px solid var(--vb-border); border-radius: 9px; background: var(--vb-surface); padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
    .lf-item.kind-thinking { background: var(--vb-surface-soft); border-style: dashed; }
    .lf-item.kind-steer { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); }
    .lf-item.kind-stand-in, .lf-item.kind-warning { border-color: var(--vb-warn); }
    .lf-item.st-error, .lf-item.st-denied { border-color: var(--vb-danger-border); background: var(--vb-danger-soft); }
    .lf-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11.5px; }
    .lf-item-icon { color: var(--vb-accent-text); display: inline-flex; }
    .lf-item-role { color: var(--vb-bright); }
    .lf-item-engine { color: var(--vb-muted); margin-left: auto; }
    .lf-item-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.48; font-size: 12.5px; color: var(--vb-text); }
    .lf-item.kind-thinking .lf-item-body { color: var(--vb-muted); font-size: 12px; }
    .lf-item-foot { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
    .lf-chip-btn { min-height: 24px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-accent-text); font-family: var(--vscode-editor-font-family, monospace); font-size: 11.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
    .lf-chip-btn:hover { border-color: var(--vb-accent-border); }
    .lf-composer { border-top: 1px solid var(--vb-border); background: var(--vb-surface); padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; flex-shrink: 0; }
    .lf-targets { display: flex; flex-wrap: wrap; gap: 5px; }
    .lf-target-chip { min-height: 24px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-muted); font-family: inherit; font-size: 11.5px; cursor: pointer; }
    .lf-target-chip.is-selected { border-color: var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); font-weight: 600; }
    .lf-input-row { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
    .lf-textarea { flex: 1 1 240px; min-height: 36px; max-height: 120px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--vb-border-strong); background: var(--vb-field); color: var(--vb-bright); font-family: inherit; font-size: 13px; resize: vertical; }
    .lf-composer-btns { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    @media (max-width: 760px) {
      .lf-lanes { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="lf-shell">
    <header class="lf-top">
      <div class="lf-top-row">
        <div class="lf-brand">
          ${svgIcon("activity", 16)}
          <span>${en ? "AI Live Feed" : tr("Bảng trực tiếp Đội AI")}</span>
          ${state.running || state.paused ? `<span class="vb-live-dot${state.paused ? " is-paused" : ""}" aria-hidden="true"></span>` : ""}
        </div>
        <div class="lf-meta">
          ${state.roundInfo ? `<span class="lf-pill">${escapeHtml(state.roundInfo)}</span>` : ""}
          ${typeof state.calls === "number" && state.calls > 0 ? `<span class="lf-pill">${escapeHtml(en ? `${state.calls} calls` : tr`${state.calls} lượt gọi`)}</span>` : ""}
          <button type="button" class="lf-btn-sm" data-action="openTeamBoard">${svgIcon("layers", 13)}<span>${en ? "AI Role Board" : tr("Bàn phân vai AI")}</span></button>
          ${state.running ? `<button type="button" class="lf-btn-sm" data-action="stopRun">${svgIcon("stop", 12)}<span>${en ? "Stop" : tr("Dừng")}</span></button>` : ""}
        </div>
      </div>
      ${chatTabsHtml}
      <div class="lf-pipeline" aria-label="${en ? "Pipeline stages" : tr("Các chặng thực thi")}">${pipelineHtml}</div>
    </header>

    <main class="lf-stream" id="lf-stream">
      ${emptyStateHtml}
      ${parallelGridHtml}
      <div class="lf-shared-list" id="lf-shared-list">${sharedItems.map((it) => renderFeedItemHtml(it, en)).join("")}</div>
    </main>

    <footer class="lf-composer">
      <div class="lf-targets" role="group" aria-label="${en ? "Target role" : tr("Chọn vai nhận chỉ dẫn")}">${recipientChipsHtml}</div>
      <div class="lf-input-row">
        <textarea id="lf-input" class="lf-textarea" rows="1" aria-label="${en ? "Discuss with the AI team or steer the next step" : tr("Thảo luận bàn tròn hoặc chỉ đạo bước kế tiếp")}" placeholder="${escapeHtml(
          en
            ? "Ask @all in read-only roundtable, or steer the next step (Enter to send)…"
            : tr("Hỏi bàn tròn @all (chỉ đọc) hoặc gửi chỉ dẫn cho bước tới (Enter để gửi)…"),
        )}"></textarea>
        <div class="lf-composer-btns">
          ${
            state.running || state.paused
              ? `<button type="button" class="lf-btn-sm" data-action="togglePause">${svgIcon(state.paused ? "play" : "pause", 13)}<span>${escapeHtml(pauseLabel)}</span></button>`
              : ""
          }
          ${
            state.running
              ? `<button type="button" class="lf-btn-sm" id="lf-interrupt-btn" title="${escapeHtml(en ? "Interrupt selected role, roll back its step checkpoint, and re-run with your note" : tr("Ngắt vai đang chọn, khôi phục bản sao của bước đó và chạy lại theo chỉ dẫn mới"))}">${svgIcon("bolt", 13)}<span>${en ? "Interrupt & Steer" : tr("Ngắt & Đổi hướng")}</span></button>`
              : ""
          }
          <button type="button" class="lf-btn-sm vb-btn-primary" id="lf-send-btn">${svgIcon("arrowUp", 13)}<span>${en ? "Send" : tr("Gửi")}</span></button>
        </div>
      </div>
    </footer>
  </div>

  <script nonce="${nonce}">
    (() => {
      const vscode = window.__vbVscodeApi || (typeof acquireVsCodeApi === "function" ? (window.__vbVscodeApi = acquireVsCodeApi()) : null);
      const post = (msg) => vscode && vscode.postMessage(msg);
      const labels = ${clientLabels};
      let selectedTarget = "all";

      const streamEl = document.getElementById("lf-stream");
      const sharedList = document.getElementById("lf-shared-list");
      const lanesWrap = document.getElementById("lf-lanes");
      const lane1List = document.getElementById("lf-lane-1-list");
      const lane2List = document.getElementById("lf-lane-2-list");
      const inputEl = document.getElementById("lf-input");

      const isNearBottom = () => {
        if (!streamEl) return true;
        return streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight < 64;
      };

      document.querySelectorAll("[data-target-chip]").forEach((chip) => {
        chip.addEventListener("click", () => {
          selectedTarget = chip.dataset.targetChip || "all";
          document.querySelectorAll("[data-target-chip]").forEach((c) => {
            const on = c === chip;
            c.classList.toggle("is-selected", on);
            c.setAttribute("aria-pressed", String(on));
          });
        });
      });

      const sendSteerOrDiscuss = () => {
        const text = (inputEl?.value || "").trim();
        if (!text) return;
        post({ type: "steerOrDiscuss", target: selectedTarget, text });
        if (inputEl) inputEl.value = "";
      };

      document.getElementById("lf-send-btn")?.addEventListener("click", sendSteerOrDiscuss);
      document.getElementById("lf-interrupt-btn")?.addEventListener("click", () => {
        const text = (inputEl?.value || "").trim();
        if (!text) return;
        post({ type: "interruptRole", target: selectedTarget, text });
        if (inputEl) inputEl.value = "";
      });

      inputEl?.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          sendSteerOrDiscuss();
        }
      });

      document.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-action]");
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === "selectChat") {
          post({ type: "selectChat", chatId: btn.dataset.chatId || "" });
        } else if (action === "openCopyDiff") {
          post({ type: "openCopyDiff", path: btn.dataset.path || "" });
        } else if (action === "promoteToSteer") {
          const text = btn.dataset.steerText || "";
          if (text) post({ type: "promoteToSteer", text });
        } else if (action) {
          post({ type: action });
        }
      });

      const buildItemElement = (item) => {
        const article = document.createElement("article");
        article.className = "lf-item kind-" + item.kind + (item.status ? " st-" + item.status : "");
        article.dataset.itemId = item.id;
        article.dataset.lane = item.lane;

        const head = document.createElement("header");
        head.className = "lf-item-head";
        const role = document.createElement("strong");
        role.className = "lf-item-role";
        role.textContent = item.roleLabel || "AI";
        const engine = document.createElement("span");
        engine.className = "lf-item-engine";
        engine.textContent = item.model ? item.backendLabel + " · " + item.model : (item.backendLabel || "");
        head.append(role, engine);

        const body = document.createElement("div");
        body.className = "lf-item-body";
        body.textContent = item.text || "";
        article.append(head, body);

        if (item.targetPath || item.kind === "roundtable") {
          const foot = document.createElement("footer");
          foot.className = "lf-item-foot";
          if (item.targetPath) {
            const diffBtn = document.createElement("button");
            diffBtn.type = "button";
            diffBtn.className = "lf-chip-btn";
            diffBtn.dataset.action = "openCopyDiff";
            diffBtn.dataset.path = item.targetPath;
            diffBtn.textContent = item.targetPath;
            foot.appendChild(diffBtn);
          }
          if (item.kind === "roundtable") {
            const steerBtn = document.createElement("button");
            steerBtn.type = "button";
            steerBtn.className = "lf-chip-btn";
            steerBtn.dataset.action = "promoteToSteer";
            steerBtn.dataset.steerText = String(item.text || "").slice(0, 500);
            steerBtn.textContent = labels.useInNextStep;
            foot.appendChild(steerBtn);
          }
          article.appendChild(foot);
        }
        return article;
      };

      const upsertItemDom = (item) => {
        document.getElementById("lf-empty")?.remove();
        const existing = document.querySelector('.lf-item[data-item-id="' + CSS.escape(item.id) + '"]');
        if (existing) {
          const body = existing.querySelector(".lf-item-body");
          if (body) body.textContent = item.text || "";
          existing.className = "lf-item kind-" + item.kind + (item.status ? " st-" + item.status : "");
          return;
        }
        const el = buildItemElement(item);
        if (item.lane === "lane-1" && lane1List && lanesWrap) {
          lanesWrap.hidden = false;
          lane1List.appendChild(el);
        } else if (item.lane === "lane-2" && lane2List && lanesWrap) {
          lanesWrap.hidden = false;
          lane2List.appendChild(el);
        } else if (sharedList) {
          sharedList.appendChild(el);
        }
      };

      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg || msg.type !== "feedPatch" || !Array.isArray(msg.items)) return;
        const stick = isNearBottom();
        if (msg.replaceAll) {
          lane1List?.replaceChildren();
          lane2List?.replaceChildren();
          sharedList?.replaceChildren();
          if (lanesWrap) lanesWrap.hidden = true;
        }
        for (const item of msg.items) {
          upsertItemDom(item);
        }
        if (stick && streamEl) {
          streamEl.scrollTop = streamEl.scrollHeight;
        }
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * Right-pane WebviewPanel controller for `AI Live Feed`, batching high-frequency streaming deltas
 * into `<= 10` `postMessage` flushes per second (`FEED_BATCH_FLUSH_MS = 100`) and keeping per-chat
 * ring buffers purely in RAM.
 */
export class LiveFeedPanel implements vscode.Disposable {
  readonly #buffers = new Map<string, LiveFeedSessionBuffer>();
  readonly #pendingDeltas = new Map<string, LiveFeedItem>();
  readonly #copyPreviews: VibecodeCopyPreviewProvider;
  readonly #onAction?: (chatId: string, action: LiveFeedActionMessage) => void | Promise<void>;
  readonly #isVibecodeApp: boolean;
  #panel: vscode.WebviewPanel | null = null;
  #activeChatId = "default";
  #flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: {
    readonly copyPreviews?: VibecodeCopyPreviewProvider;
    readonly onAction?: (chatId: string, action: LiveFeedActionMessage) => void | Promise<void>;
    readonly isVibecodeApp?: boolean;
  } = {}) {
    this.#copyPreviews = opts.copyPreviews ?? new VibecodeCopyPreviewProvider();
    this.#onAction = opts.onAction;
    this.#isVibecodeApp = opts.isVibecodeApp ?? vscode.env.appName === "Vibecode Studio";
  }

  get copyPreviews(): VibecodeCopyPreviewProvider {
    return this.#copyPreviews;
  }

  get isOpen(): boolean {
    return this.#panel !== null;
  }

  bufferFor(chatId: string, title = ""): LiveFeedSessionBuffer {
    let buf = this.#buffers.get(chatId);
    if (!buf) {
      buf = new LiveFeedSessionBuffer(chatId, title);
      this.#buffers.set(chatId, buf);
    } else if (title) {
      buf.title = title;
    }
    return buf;
  }

  summaryFor(chatId: string, lang: UiLanguage = "vi"): LiveFeedSummary | null {
    return this.#buffers.get(chatId)?.buildSummary(lang) ?? null;
  }

  recordItem(chatId: string, item: LiveFeedNewItemInput, chatTitle = ""): LiveFeedItem {
    const buf = this.bufferFor(chatId, chatTitle);
    const stored = buf.append(item);
    if (this.#panel && chatId === this.#activeChatId) {
      this.#pendingDeltas.set(stored.id, stored);
      this.#scheduleFlush(buf.hiddenCount > 0 && buf.items.length >= MAX_FEED_ITEMS_PER_CHAT);
    }
    return stored;
  }

  setRunMeta(
    chatId: string,
    meta: {
      readonly title?: string;
      readonly stage?: LiveFeedStageId;
      readonly running?: boolean;
      readonly paused?: boolean;
      readonly roundInfo?: string;
      readonly calls?: number;
    },
  ): void {
    const buf = this.bufferFor(chatId, meta.title ?? "");
    if (meta.stage !== undefined) buf.stage = meta.stage;
    if (meta.running !== undefined) buf.running = meta.running;
    if (meta.paused !== undefined) buf.paused = meta.paused;
    if (meta.roundInfo !== undefined) buf.roundInfo = meta.roundInfo;
    if (meta.calls !== undefined) buf.calls = meta.calls;
    if (this.#panel && chatId === this.#activeChatId) {
      this.renderFull();
    }
  }

  deleteChat(chatId: string): void {
    this.#buffers.delete(chatId);
    this.#copyPreviews.clearChat(chatId);
    if (this.#activeChatId === chatId) {
      const firstRemaining = this.#buffers.keys().next().value;
      this.#activeChatId = firstRemaining ?? "default";
      if (this.#panel) this.renderFull();
    }
  }

  open(chatId?: string, column: vscode.ViewColumn = vscode.ViewColumn.Beside): void {
    if (chatId) this.#activeChatId = chatId;
    this.bufferFor(this.#activeChatId);

    if (this.#panel) {
      this.#panel.reveal(column);
      this.renderFull();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "vibecode.liveFeed",
      tr("Bảng trực tiếp Đội AI"),
      column,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.#panel = panel;

    if (typeof panel.onDidDispose === "function") {
      panel.onDidDispose(() => {
        this.#clearFlushTimer();
        this.#pendingDeltas.clear();
        this.#panel = null;
      });
    }

    panel.webview.onDidReceiveMessage((raw) => {
      const msg = raw as LiveFeedActionMessage;
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "selectChat" && msg.chatId) {
        this.#activeChatId = msg.chatId;
        this.#pendingDeltas.clear();
        this.renderFull();
      }
      void this.#onAction?.(this.#activeChatId, msg);
    });

    this.renderFull();
  }

  renderFull(lang?: UiLanguage): void {
    if (!this.#panel) return;
    this.#clearFlushTimer();
    this.#pendingDeltas.clear();
    const buf = this.bufferFor(this.#activeChatId);
    const chats: LiveFeedChatOption[] = [...this.#buffers.values()].map((b) => ({
      id: b.chatId,
      title: b.title || "Chat",
      running: b.running,
      paused: b.paused,
    }));
    this.#panel.title = tr("Bảng trực tiếp Đội AI");
    this.#panel.webview.html = buildLiveFeedHtml(
      {
        activeChatId: this.#activeChatId,
        chats,
        stage: buf.stage,
        running: buf.running,
        paused: buf.paused,
        roundInfo: buf.roundInfo || undefined,
        calls: buf.calls || undefined,
        items: buf.items,
      },
      lang,
      this.#isVibecodeApp,
    );
  }

  #replaceOnNextFlush = false;

  #scheduleFlush(replaceAll = false): void {
    if (replaceAll) this.#replaceOnNextFlush = true;
    if (this.#flushTimer !== null) return;
    const timer = setTimeout(() => {
      this.#flushTimer = null;
      this.flushNow();
    }, FEED_BATCH_FLUSH_MS);
    timer.unref?.();
    this.#flushTimer = timer;
  }

  flushNow(): void {
    this.#clearFlushTimer();
    if (!this.#panel) {
      this.#pendingDeltas.clear();
      this.#replaceOnNextFlush = false;
      return;
    }
    const buf = this.#buffers.get(this.#activeChatId);
    const replaceAll = this.#replaceOnNextFlush;
    this.#replaceOnNextFlush = false;
    const items = replaceAll ? [...(buf?.items ?? [])] : [...this.#pendingDeltas.values()];
    this.#pendingDeltas.clear();
    if (items.length === 0) return;
    void this.#panel.webview.postMessage({ type: "feedPatch", replaceAll, items });
  }

  #clearFlushTimer(): void {
    if (this.#flushTimer !== null) {
      clearTimeout(this.#flushTimer);
      this.#flushTimer = null;
    }
  }

  dispose(): void {
    this.#clearFlushTimer();
    this.#pendingDeltas.clear();
    this.#buffers.clear();
    this.#panel?.dispose();
    this.#panel = null;
    this.#copyPreviews.dispose();
  }
}
