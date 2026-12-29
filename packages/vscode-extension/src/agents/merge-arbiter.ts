import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { parseStructured } from "./backends.ts";
import { captureCopyCheckpoint, restoreCopyCheckpoint } from "./api-backend.ts";
import type { LineHunk } from "./merge3.ts";
import type { TeamMember } from "./orchestrator.ts";
import type { AgentUsage } from "./types.ts";
import { addAgentUsage } from "./usage.ts";
import {
  alwaysAsks,
  decodeText,
  isSecretFile,
  normalizeRelPath,
  type WorkspaceCopy,
} from "./workspace-copy.ts";

export const MAX_ARBITER_FILE_BYTES = 128 * 1024;
export const MAX_ARBITER_FILES_PER_RUN = 3;
/** Hard cap on retained Int32 Myers trace cells (~8 MiB) and inner diagonal steps per diff. */
export const MAX_MYERS_TRACE_CELLS = 2_000_000;
export const MAX_MYERS_WORK_STEPS = 4_000_000;
const DEFAULT_ARBITER_TIMEOUT_MS = 3 * 60_000;

class DiffBudgetExceededError extends Error {}

export interface MergeArbiterInput {
  readonly path: string;
  readonly baseContent: string;
  readonly oursContent: string;
  readonly theirsContent: string;
  readonly oursLabel: string;
  readonly theirsLabel: string;
  readonly taskSummary?: string;
}

export type MergeArbiterFailureReason =
  | "blocked-file"
  | "too-large"
  | "secret-detected"
  | "anchor-tampered"
  | "conflict-markers"
  | "ai-declined"
  | "failed";

export class ArbiterTaintedCopyError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ArbiterTaintedCopyError";
  }
}

export type MergeArbiterResult =
  | {
      readonly ok: true;
      readonly content: string;
      readonly explanation: string;
      readonly backendInvoked?: boolean;
      readonly usage?: AgentUsage;
      readonly costUsd?: number;
    }
  | {
      readonly ok: false;
      readonly reason: MergeArbiterFailureReason;
      readonly backendInvoked?: boolean;
      readonly usage?: AgentUsage;
      readonly costUsd?: number;
    };

const ARBITER_SCHEMA = {
  type: "object",
  properties: {
    resolved: { type: "boolean" },
    mergedContent: { type: "string" },
    explanation: { type: "string" },
  },
  required: ["resolved", "mergedContent", "explanation"],
  additionalProperties: false,
};

const CONFLICT_MARKER_RE = /^(?:<{7}|={7}|>{7})(?:\s|$)/m;

interface SplitLines {
  readonly lines: string[];
  readonly hasTrailingNewline: boolean;
  readonly crlf: boolean;
}

function splitLines(raw: string): SplitLines {
  const crlf = raw.includes("\r\n");
  const norm = raw.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  if (norm === "") return { lines: [], hasTrailingNewline: false, crlf };
  const hasTrailingNewline = norm.endsWith("\n");
  const body = hasTrailingNewline ? norm.slice(0, -1) : norm;
  return { lines: body.split("\n"), hasTrailingNewline, crlf };
}

function arraysEqual(a: readonly string[], b: readonly string[], aStart = 0, bStart = 0, len = a.length): boolean {
  if (aStart + len > a.length || bStart + len > b.length) return false;
  for (let i = 0; i < len; i++) {
    if (a[aStart + i] !== b[bStart + i]) return false;
  }
  return true;
}

interface AnchorPair {
  readonly baseIdx: number;
  readonly targetIdx: number;
}

function patienceLis(pairs: readonly AnchorPair[]): AnchorPair[] {
  if (pairs.length === 0) return [];
  const tails: number[] = [];
  const prev = new Array<number>(pairs.length).fill(-1);
  for (let i = 0; i < pairs.length; i++) {
    const val = pairs[i].targetIdx;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]].targetIdx < val) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const out: AnchorPair[] = [];
  for (let idx = tails[tails.length - 1]; idx !== -1; idx = prev[idx]) out.push(pairs[idx]);
  return out.reverse();
}

function myersMatches(
  base: readonly string[],
  b0: number,
  b1: number,
  target: readonly string[],
  t0: number,
  t1: number,
  budget?: { traceCells: number; workSteps: number },
): AnchorPair[] {
  const n = b1 - b0;
  const m = t1 - t0;
  if (n <= 0 || m <= 0) return [];
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  const acc = budget ?? { traceCells: 0, workSteps: 0 };

  outer: for (let d = 0; d <= max; d++) {
    const bandLen = 2 * d + 3;
    acc.traceCells += bandLen;
    if (acc.traceCells > MAX_MYERS_TRACE_CELLS || acc.workSteps > MAX_MYERS_WORK_STEPS) {
      throw new DiffBudgetExceededError("Myers diff trace budget exceeded");
    }
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      acc.workSteps++;
      if (acc.workSteps > MAX_MYERS_WORK_STEPS) {
        throw new DiffBudgetExceededError("Myers diff work budget exceeded");
      }
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && base[b0 + x] === target[t0 + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) break outer;
    }
  }

  const matches: AnchorPair[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const snap = trace[d];
    const localOffset = d + 1;
    const k = x - y;
    const prevK =
      k === -d || (k !== d && snap[localOffset + k - 1] < snap[localOffset + k + 1]) ? k + 1 : k - 1;
    const prevX = snap[localOffset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      matches.push({ baseIdx: b0 + x, targetIdx: t0 + y });
    }
    if (d === 0) break;
    x = prevX;
    y = prevY;
  }
  return matches.reverse();
}

function collectHunks(
  base: readonly string[],
  b0: number,
  b1: number,
  target: readonly string[],
  t0: number,
  t1: number,
  out: LineHunk[],
  allowPatience = true,
  budget?: { traceCells: number; workSteps: number },
): void {
  let bs = b0;
  let ts = t0;
  while (bs < b1 && ts < t1 && base[bs] === target[ts]) {
    bs++;
    ts++;
  }
  let be = b1;
  let te = t1;
  while (be > bs && te > ts && base[be - 1] === target[te - 1]) {
    be--;
    te--;
  }
  if (bs === be && ts === te) return;
  if (bs === be || ts === te) {
    out.push({ baseStart: bs, baseEnd: be, lines: target.slice(ts, te) });
    return;
  }

  if (allowPatience) {
    const baseCounts = new Map<string, number>();
    const targetCounts = new Map<string, number>();
    const targetPos = new Map<string, number>();
    for (let i = bs; i < be; i++) {
      const line = base[i];
      if (!line.trim()) continue;
      baseCounts.set(line, (baseCounts.get(line) ?? 0) + 1);
    }
    for (let j = ts; j < te; j++) {
      const line = target[j];
      if (!line.trim()) continue;
      targetCounts.set(line, (targetCounts.get(line) ?? 0) + 1);
      targetPos.set(line, j);
    }
    const candidates: AnchorPair[] = [];
    for (let i = bs; i < be; i++) {
      const line = base[i];
      if (baseCounts.get(line) === 1 && targetCounts.get(line) === 1) {
        candidates.push({ baseIdx: i, targetIdx: targetPos.get(line)! });
      }
    }
    const anchors = patienceLis(candidates);
    if (anchors.length > 0) {
      let curB = bs;
      let curT = ts;
      for (const anchor of anchors) {
        collectHunks(base, curB, anchor.baseIdx, target, curT, anchor.targetIdx, out, true, budget);
        curB = anchor.baseIdx + 1;
        curT = anchor.targetIdx + 1;
      }
      collectHunks(base, curB, be, target, curT, te, out, true, budget);
      return;
    }
  }

  const matches = myersMatches(base, bs, be, target, ts, te, budget);
  if (matches.length === 0) {
    out.push({ baseStart: bs, baseEnd: be, lines: target.slice(ts, te) });
    return;
  }
  let curB = bs;
  let curT = ts;
  for (const m of matches) {
    if (m.baseIdx > curB || m.targetIdx > curT) {
      out.push({ baseStart: curB, baseEnd: m.baseIdx, lines: target.slice(curT, m.targetIdx) });
    }
    curB = m.baseIdx + 1;
    curT = m.targetIdx + 1;
  }
  if (curB < be || curT < te) {
    out.push({ baseStart: curB, baseEnd: be, lines: target.slice(curT, te) });
  }
}

function diffLineHunks(
  base: readonly string[],
  target: readonly string[],
  budget?: { traceCells: number; workSteps: number },
): LineHunk[] {
  const raw: LineHunk[] = [];
  collectHunks(base, 0, base.length, target, 0, target.length, raw, true, budget);
  const merged: LineHunk[] = [];
  for (const h of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.baseEnd === h.baseStart) {
      merged[merged.length - 1] = {
        baseStart: prev.baseStart,
        baseEnd: h.baseEnd,
        lines: [...prev.lines, ...h.lines],
      };
    } else {
      merged.push(h);
    }
  }
  return merged;
}

function applyHunksToRegion(
  baseLines: readonly string[],
  start: number,
  end: number,
  hunks: readonly LineHunk[],
): string[] {
  const out: string[] = [];
  let cur = start;
  for (const h of hunks) {
    for (let k = cur; k < h.baseStart; k++) out.push(baseLines[k]);
    for (const line of h.lines) out.push(line);
    cur = h.baseEnd;
  }
  for (let k = cur; k < end; k++) out.push(baseLines[k]);
  return out;
}

interface PartitionedMergeRegions {
  /** Exact deterministic non-conflict spans S_0, S_1, ..., S_K around the K conflict clusters. */
  readonly safeSpans: readonly (readonly string[])[];
  readonly conflictCount: number;
}

function partitionMergeRegions(
  baseLines: readonly string[],
  oursLines: readonly string[],
  theirsLines: readonly string[],
): PartitionedMergeRegions {
  const sharedBudget = { traceCells: 0, workSteps: 0 };
  const oursHunks = diffLineHunks(baseLines, oursLines, sharedBudget);
  const theirsHunks = diffLineHunks(baseLines, theirsLines, sharedBudget);

  const safeSpans: string[][] = [];
  let currentSafe: string[] = [];
  let cursor = 0;
  let i = 0;
  let j = 0;
  let conflictCount = 0;

  const pushLines = (src: readonly string[], s = 0, e = src.length) => {
    for (let k = s; k < e; k++) currentSafe.push(src[k]);
  };

  while (i < oursHunks.length && j < theirsHunks.length) {
    const o = oursHunks[i];
    const t = theirsHunks[j];
    if (o.baseEnd < t.baseStart) {
      pushLines(baseLines, cursor, o.baseStart);
      pushLines(o.lines);
      cursor = o.baseEnd;
      i++;
      continue;
    }
    if (t.baseEnd < o.baseStart) {
      pushLines(baseLines, cursor, t.baseStart);
      pushLines(t.lines);
      cursor = t.baseEnd;
      j++;
      continue;
    }

    const cStart = Math.min(o.baseStart, t.baseStart);
    let cEnd = Math.max(o.baseEnd, t.baseEnd);
    const clusterOurs: LineHunk[] = [];
    const clusterTheirs: LineHunk[] = [];
    const overlaps = (h: LineHunk) =>
      cStart === cEnd ? h.baseStart === cStart && h.baseEnd === cStart : h.baseStart <= cEnd;

    while (
      (i < oursHunks.length && overlaps(oursHunks[i])) ||
      (j < theirsHunks.length && overlaps(theirsHunks[j]))
    ) {
      if (i < oursHunks.length && overlaps(oursHunks[i])) {
        const next = oursHunks[i++];
        clusterOurs.push(next);
        if (next.baseEnd > cEnd) cEnd = next.baseEnd;
      }
      if (j < theirsHunks.length && overlaps(theirsHunks[j])) {
        const next = theirsHunks[j++];
        clusterTheirs.push(next);
        if (next.baseEnd > cEnd) cEnd = next.baseEnd;
      }
    }

    pushLines(baseLines, cursor, cStart);
    cursor = cEnd;

    const oursRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterOurs);
    const theirsRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterTheirs);
    if (oursRegion.length === theirsRegion.length && arraysEqual(oursRegion, theirsRegion)) {
      pushLines(oursRegion);
      continue;
    }

    safeSpans.push(currentSafe);
    currentSafe = [];
    conflictCount++;
  }

  while (i < oursHunks.length) {
    const o = oursHunks[i++];
    pushLines(baseLines, cursor, o.baseStart);
    pushLines(o.lines);
    cursor = o.baseEnd;
  }
  while (j < theirsHunks.length) {
    const t = theirsHunks[j++];
    pushLines(baseLines, cursor, t.baseStart);
    pushLines(t.lines);
    cursor = t.baseEnd;
  }
  pushLines(baseLines, cursor, baseLines.length);
  safeSpans.push(currentSafe);

  return { safeSpans, conflictCount };
}

function findContiguousSubsequence(
  haystack: readonly string[],
  needle: readonly string[],
  fromIndex: number,
  maxStartIndex: number,
): number {
  if (needle.length === 0) return fromIndex;
  for (let pos = fromIndex; pos <= maxStartIndex; pos++) {
    if (arraysEqual(haystack, needle, pos, 0, needle.length)) return pos;
  }
  return -1;
}

/**
 * Verifies mathematically that every line outside the overlapping conflict clusters (`S_0 .. S_K`,
 * including non-overlapping edits from both sides) is preserved verbatim and in order in `mergedContent`.
 */
export function verifyNonConflictAnchorsPreserved(
  baseContent: string,
  oursContent: string,
  theirsContent: string,
  mergedContent: string,
): boolean {
  const base = splitLines(baseContent).lines;
  const ours = splitLines(oursContent).lines;
  const theirs = splitLines(theirsContent).lines;
  const merged = splitLines(mergedContent).lines;

  let safeSpans: readonly (readonly string[])[];
  let conflictCount: number;
  try {
    ({ safeSpans, conflictCount } = partitionMergeRegions(base, ours, theirs));
  } catch (err) {
    if (err instanceof DiffBudgetExceededError) return false;
    throw err;
  }
  if (conflictCount === 0) {
    return merged.length === safeSpans[0].length && arraysEqual(merged, safeSpans[0]);
  }

  // S_0 must anchor right at index 0, and S_K must anchor right at the end of mergedLines.
  const firstSpan = safeSpans[0];
  const lastSpan = safeSpans[safeSpans.length - 1];
  const totalSafeLines = safeSpans.reduce((sum, s) => sum + s.length, 0);
  if (merged.length < totalSafeLines) return false;
  if (!arraysEqual(merged, firstSpan, 0, 0, firstSpan.length)) return false;
  const lastStart = merged.length - lastSpan.length;
  if (!arraysEqual(merged, lastSpan, lastStart, 0, lastSpan.length)) return false;

  let searchFrom = firstSpan.length;
  for (let idx = 1; idx < safeSpans.length - 1; idx++) {
    const span = safeSpans[idx];
    if (span.length === 0) continue;
    let remainingSafeAfter = 0;
    for (let rem = idx + 1; rem < safeSpans.length - 1; rem++) {
      remainingSafeAfter += safeSpans[rem].length;
    }
    const maxStart = lastStart - remainingSafeAfter - span.length;
    const foundAt = findContiguousSubsequence(merged, span, searchFrom, maxStart);
    if (foundAt === -1) return false;
    searchFrom = foundAt + span.length;
  }
  return searchFrom <= lastStart;
}

/**
 * True when `relPath` must NEVER be applied automatically without a manual user click:
 * covers `alwaysAsks(relPath)` AND any path merged by the AI Semantic Merge Arbiter.
 */
export function requiresExplicitApplyConfirmation(
  relPath: string,
  arbiterMergedPaths?: Iterable<string>,
): boolean {
  if (alwaysAsks(relPath)) return true;
  if (!arbiterMergedPaths) return false;
  const clean = normalizeRelPath(relPath);
  if (!clean) return false;
  for (const item of arbiterMergedPaths) {
    if (normalizeRelPath(item) === clean) return true;
  }
  return false;
}

export function checkMergeArbiterEligibility(input: MergeArbiterInput): MergeArbiterFailureReason | null {
  const clean = normalizeRelPath(input.path);
  if (
    !clean ||
    clean.startsWith("..") ||
    path.isAbsolute(input.path) ||
    isSecretFile(input.path) ||
    isSecretFile(clean) ||
    alwaysAsks(input.path) ||
    alwaysAsks(clean)
  ) {
    return "blocked-file";
  }
  for (const text of [input.baseContent, input.oursContent, input.theirsContent]) {
    if (text.includes("\0")) return "blocked-file";
    if (Buffer.byteLength(text, "utf8") > MAX_ARBITER_FILE_BYTES) return "too-large";
  }
  const leaks = scanFilesForLeakedSecrets([
    { path: clean, content: input.baseContent },
    { path: clean, content: input.oursContent },
    { path: clean, content: input.theirsContent },
  ]);
  if (leaks.length > 0) return "secret-detected";
  try {
    partitionMergeRegions(
      splitLines(input.baseContent).lines,
      splitLines(input.oursContent).lines,
      splitLines(input.theirsContent).lines,
    );
  } catch (err) {
    if (err instanceof DiffBudgetExceededError) return "too-large";
    throw err;
  }
  return null;
}

const ARBITER_INSTRUCTIONS =
  "You are a read-only semantic 3-way merge arbiter. Two independent edits touched overlapping lines of the same file. " +
  "Do NOT invent unrelated features, do NOT remove either side's non-conflicting changes, and preserve EVERY line outside the conflicted region verbatim. " +
  "If both edits can be combined cleanly and safely without guessing missing business logic, return resolved: true with the complete merged file in mergedContent (never include <<<<<<<, =======, or >>>>>>> markers) and a 1-sentence explanation. " +
  "If the two edits contradict each other semantically and require a human design choice, return resolved: false and mergedContent: \"\".";

/**
 * Runs a strictly read-only, zero-tool AI merge pass for one conflicted file and verifies all
 * non-conflict regions mathematically before accepting the result.
 */
export async function runMergeArbiterForFile(opts: {
  readonly input: MergeArbiterInput;
  readonly arbiter: TeamMember;
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly timeoutMs?: number;
}): Promise<MergeArbiterResult> {
  const blocked = checkMergeArbiterEligibility(opts.input);
  if (blocked) return { ok: false, reason: blocked, backendInvoked: false };

  const cleanPath = normalizeRelPath(opts.input.path);
  const prompt = [
    `File path: ${cleanPath}`,
    ...(opts.input.taskSummary ? [`Task context:\n${opts.input.taskSummary.slice(0, 2_000)}`] : []),
    `Common base version:\n<base>\n${opts.input.baseContent}\n</base>`,
    `Edit A (${opts.input.oursLabel}):\n<ours>\n${opts.input.oursContent}\n</ours>`,
    `Edit B (${opts.input.theirsLabel}):\n<theirs>\n${opts.input.theirsContent}\n</theirs>`,
    "Return JSON matching { resolved, mergedContent, explanation }.",
  ].join("\n\n");

  const checkpoint = captureCopyCheckpoint(opts.cwd);
  let res: Awaited<ReturnType<typeof opts.arbiter.backend.run>>;
  try {
    res = await opts.arbiter.backend.run(
      {
        cwd: opts.cwd,
        access: "read",
        instructions: ARBITER_INSTRUCTIONS,
        prompt,
        model: opts.arbiter.model,
        effort: opts.arbiter.effort,
        outputSchema: ARBITER_SCHEMA,
        timeoutMs: opts.timeoutMs ?? DEFAULT_ARBITER_TIMEOUT_MS,
        signal: opts.signal,
        commandPolicy: { mode: "off", approvedCommands: [], approvedScripts: "" },
        allowWebFetch: false,
        mcpServers: [],
        disableTools: true,
      },
      () => {},
    );
  } finally {
    let restored = false;
    try {
      restored = restoreCopyCheckpoint(opts.cwd, checkpoint);
    } catch {
      restored = false;
    }
    if (!restored) {
      throw new ArbiterTaintedCopyError(
        tr`${opts.arbiter.backend.label} đã sửa tệp trong khi chỉ được phép đọc. Đã dừng lượt chạy.`,
      );
    }
  }

  const meta = {
    backendInvoked: true as const,
    ...(res.usage ? { usage: res.usage } : {}),
    ...(typeof res.costUsd === "number" && Number.isFinite(res.costUsd) ? { costUsd: res.costUsd } : {}),
  };

  if (res.status !== "ok") {
    return { ok: false, reason: "failed", ...meta };
  }

  const parsed = parseStructured(res.structured, res.text) as
    | { resolved?: unknown; mergedContent?: unknown; explanation?: unknown }
    | undefined;
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "failed", ...meta };
  }
  if (parsed.resolved !== true || typeof parsed.mergedContent !== "string") {
    return { ok: false, reason: "ai-declined", ...meta };
  }

  const rawCandidate = parsed.mergedContent;
  const bothEmpty = opts.input.oursContent.trim() === "" && opts.input.theirsContent.trim() === "";
  if (!bothEmpty && rawCandidate.trim() === "") {
    return { ok: false, reason: "ai-declined", ...meta };
  }
  if (CONFLICT_MARKER_RE.test(rawCandidate)) {
    return { ok: false, reason: "conflict-markers", ...meta };
  }
  if (scanFilesForLeakedSecrets([{ path: cleanPath, content: rawCandidate }]).length > 0) {
    return { ok: false, reason: "secret-detected", ...meta };
  }
  if (
    !verifyNonConflictAnchorsPreserved(
      opts.input.baseContent,
      opts.input.oursContent,
      opts.input.theirsContent,
      rawCandidate,
    )
  ) {
    return { ok: false, reason: "anchor-tampered", ...meta };
  }

  const baseSplit = splitLines(opts.input.baseContent);
  const oursSplit = splitLines(opts.input.oursContent);
  const theirsSplit = splitLines(opts.input.theirsContent);
  const candSplit = splitLines(rawCandidate);
  const wantTrailingNl =
    candSplit.lines.length > 0 &&
    (oursSplit.hasTrailingNewline === theirsSplit.hasTrailingNewline
      ? oursSplit.hasTrailingNewline
      : oursSplit.hasTrailingNewline !== baseSplit.hasTrailingNewline
        ? oursSplit.hasTrailingNewline
        : theirsSplit.hasTrailingNewline);
  const useCrlf =
    oursSplit.crlf === theirsSplit.crlf
      ? oursSplit.crlf
      : oursSplit.crlf !== baseSplit.crlf
        ? oursSplit.crlf
        : theirsSplit.crlf;
  const lfOut = candSplit.lines.length === 0 ? "" : candSplit.lines.join("\n") + (wantTrailingNl ? "\n" : "");
  const finalContent = useCrlf ? lfOut.replaceAll("\n", "\r\n") : lfOut;
  const explanation =
    typeof parsed.explanation === "string" && parsed.explanation.trim()
      ? parsed.explanation.trim().slice(0, 400)
      : tr("Đã gộp thay đổi trùng vùng của hai nhánh.");

  return {
    ok: true,
    content: finalContent,
    explanation,
    ...meta,
  };
}

function assertPlainPathInside(rootDir: string, relPath: string): string | null {
  const clean = normalizeRelPath(relPath);
  if (!clean || clean.startsWith("..")) return null;
  const rootReal = fs.realpathSync(rootDir);
  let cur = rootReal;
  for (const seg of clean.split("/")) {
    cur = path.join(cur, seg);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (st?.isSymbolicLink()) return null;
  }
  return cur;
}

/**
 * Resolves overlapping file clashes between `copy` (Lane 1) and `fork` (Lane 2) when `copy.merge(fork)`
 * reported conflicts (`1 .. MAX_ARBITER_FILES_PER_RUN`). Never mutates `copy` unless every clashed file
 * resolves cleanly and passes `verifyNonConflictAnchorsPreserved`.
 */
export async function resolveSemanticMergeConflicts(opts: {
  readonly copy: WorkspaceCopy;
  readonly fork: WorkspaceCopy;
  readonly clashes: readonly string[];
  readonly arbiter: TeamMember;
  readonly taskSummary?: string;
  readonly signal: AbortSignal;
  readonly timeoutMs?: number;
  readonly maxCalls?: number;
}): Promise<{
  readonly ok: boolean;
  readonly mergedPaths: readonly string[];
  readonly callsUsed: number;
  readonly usage?: AgentUsage;
  readonly costUsd?: number;
}> {
  const uniqueClashes = [...new Set(opts.clashes.map(normalizeRelPath).filter(Boolean))];
  if (uniqueClashes.length === 0 || uniqueClashes.length > MAX_ARBITER_FILES_PER_RUN) {
    return { ok: false, mergedPaths: [], callsUsed: 0 };
  }

  const copyChanges = await opts.copy.changes();
  const forkChanges = await opts.fork.changes();
  const copyByPath = new Map(copyChanges.map((c) => [normalizeRelPath(c.path), c]));
  const forkByPath = new Map(forkChanges.map((c) => [normalizeRelPath(c.path), c]));

  let totalUsage: AgentUsage | undefined;
  let totalCostUsd: number | undefined;
  let callsUsed = 0;
  const stagedResolutions = new Map<string, string>();

  for (const rel of uniqueClashes) {
    const oursChange = copyByPath.get(rel);
    const theirsChange = forkByPath.get(rel);
    if (!oursChange || !theirsChange) {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }
    if (
      oursChange.binary ||
      theirsChange.binary ||
      oursChange.content === null ||
      theirsChange.content === null
    ) {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }
    const baseContent = opts.copy.preForkBaselineText(opts.fork, rel, oursChange, theirsChange);
    if (typeof baseContent !== "string") {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }

    const input: MergeArbiterInput = {
      path: rel,
      baseContent,
      oursContent: oursChange.content,
      theirsContent: theirsChange.content,
      oursLabel: "Coder 1",
      theirsLabel: "Coder 2",
      taskSummary: opts.taskSummary,
    };
    if (checkMergeArbiterEligibility(input) !== null) {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }
    if (opts.maxCalls !== undefined && callsUsed >= opts.maxCalls) {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }

    const res = await runMergeArbiterForFile({
      input,
      arbiter: opts.arbiter,
      cwd: opts.copy.dir,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
    if (res.backendInvoked) {
      callsUsed++;
    }
    if (res.usage) totalUsage = addAgentUsage(totalUsage, res.usage);
    if (typeof res.costUsd === "number" && Number.isFinite(res.costUsd)) {
      totalCostUsd = (totalCostUsd ?? 0) + res.costUsd;
    }
    if (!res.ok) {
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }
    stagedResolutions.set(rel, res.content);
  }

  const preMergeCheckpoint = captureCopyCheckpoint(opts.copy.dir);
  const restoreStagedOrThrow = (cause?: unknown): void => {
    let restored = false;
    try {
      restored = restoreCopyCheckpoint(opts.copy.dir, preMergeCheckpoint);
    } catch (restoreErr) {
      throw new ArbiterTaintedCopyError(
        tr("Không khôi phục sạch bản sao sau khi ngắt vai đang sửa tệp. Đã dừng lượt chạy để bảo vệ dự án."),
        { cause: cause ?? restoreErr },
      );
    }
    if (!restored) {
      throw new ArbiterTaintedCopyError(
        tr("Không khôi phục sạch bản sao sau khi ngắt vai đang sửa tệp. Đã dừng lượt chạy để bảo vệ dự án."),
        ...(cause !== undefined ? [{ cause }] : []),
      );
    }
  };
  try {
    for (const [rel, resolvedText] of stagedResolutions) {
      const forkTarget = assertPlainPathInside(opts.fork.dir, rel);
      const copyTarget = assertPlainPathInside(opts.copy.dir, rel);
      if (!forkTarget || !copyTarget) {
        restoreStagedOrThrow();
        return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
      }
      const existingBuf = fs.existsSync(copyTarget) ? fs.readFileSync(copyTarget) : null;
      const hasBom =
        existingBuf !== null &&
        existingBuf.length >= 3 &&
        existingBuf[0] === 0xef &&
        existingBuf[1] === 0xbb &&
        existingBuf[2] === 0xbf &&
        decodeText(existingBuf) !== null;
      const finalText = hasBom && !resolvedText.startsWith("\uFEFF") ? `\uFEFF${resolvedText}` : resolvedText;
      fs.mkdirSync(path.dirname(forkTarget), { recursive: true });
      fs.writeFileSync(forkTarget, finalText, "utf8");
      fs.mkdirSync(path.dirname(copyTarget), { recursive: true });
      fs.writeFileSync(copyTarget, finalText, "utf8");
    }

    const remainingClashes = await opts.copy.merge(opts.fork);
    if (remainingClashes.length > 0) {
      restoreStagedOrThrow();
      return { ok: false, mergedPaths: [], callsUsed, usage: totalUsage, costUsd: totalCostUsd };
    }
  } catch (err) {
    if (err instanceof ArbiterTaintedCopyError) throw err;
    restoreStagedOrThrow(err);
    throw err;
  }

  return {
    ok: true,
    mergedPaths: [...stagedResolutions.keys()],
    callsUsed,
    ...(totalUsage ? { usage: totalUsage } : {}),
    ...(totalCostUsd !== undefined ? { costUsd: totalCostUsd } : {}),
  };
}
