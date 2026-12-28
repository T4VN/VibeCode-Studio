/**
 * Deterministic, Patience-anchored 3-way line merger for concurrent multi-tab and
 * multi-agent edits. Never guesses on same-line or overlapping logic changes.
 */

export interface LineHunk {
  readonly baseStart: number;
  readonly baseEnd: number;
  readonly lines: readonly string[];
}

export type Merge3Result =
  | { readonly ok: true; readonly content: string; readonly changed: boolean }
  | { readonly ok: false; readonly conflicts: number };

interface SplitLines {
  readonly lines: string[];
  readonly hasTrailingNewline: boolean;
}

function splitLogicalLines(norm: string): SplitLines {
  if (norm === "") return { lines: [], hasTrailingNewline: false };
  const hasTrailingNewline = norm.endsWith("\n");
  const body = hasTrailingNewline ? norm.slice(0, -1) : norm;
  return { lines: body.split("\n"), hasTrailingNewline };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface Anchor {
  readonly baseIdx: number;
  readonly targetIdx: number;
}

/** Longest Increasing Subsequence over `targetIdx` in $O(K \log K)$. */
function patienceLis(pairs: readonly Anchor[]): Anchor[] {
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

  const out: Anchor[] = [];
  for (let idx = tails[tails.length - 1]; idx !== -1; idx = prev[idx]) {
    out.push(pairs[idx]);
  }
  return out.reverse();
}

/**
 * Standard Myers diff over a small slice `base[b0..b1)` vs `target[t0..t1)`,
 * returning matching `(baseIdx, targetIdx)` pairs in order.
 */
function myersMatches(
  base: readonly string[],
  b0: number,
  b1: number,
  target: readonly string[],
  t0: number,
  t1: number,
): Anchor[] {
  const n = b1 - b0;
  const m = t1 - t0;
  if (n <= 0 || m <= 0) return [];
  const max = n + m;
  const offset = max;
  const v = new Int32Array(2 * max + 1);
  const trace: Int32Array[] = [];

  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && base[b0 + x] === target[t0 + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) break outer;
    }
  }

  // Backtrack from (n, m) through `trace` to collect diagonal matches.
  const matches: Anchor[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const snap = trace[d];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && snap[offset + k - 1] < snap[offset + k + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = snap[offset + prevK];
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

function collectHunksRange(
  base: readonly string[],
  b0: number,
  b1: number,
  target: readonly string[],
  t0: number,
  t1: number,
  out: LineHunk[],
  allowPatience = true,
): void {
  // Trim common prefix & suffix.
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
    const basePos = new Map<string, number>();
    const targetPos = new Map<string, number>();
    for (let i = bs; i < be; i++) {
      const line = base[i];
      if (!line.trim()) continue;
      baseCounts.set(line, (baseCounts.get(line) ?? 0) + 1);
      basePos.set(line, i);
    }
    for (let j = ts; j < te; j++) {
      const line = target[j];
      if (!line.trim()) continue;
      targetCounts.set(line, (targetCounts.get(line) ?? 0) + 1);
      targetPos.set(line, j);
    }
    const candidates: Anchor[] = [];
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
        collectHunksRange(base, curB, anchor.baseIdx, target, curT, anchor.targetIdx, out, true);
        curB = anchor.baseIdx + 1;
        curT = anchor.targetIdx + 1;
      }
      collectHunksRange(base, curB, be, target, curT, te, out, true);
      return;
    }
  }

  const n = be - bs;
  const m = te - ts;
  if (n + m > 2000) {
    out.push({ baseStart: bs, baseEnd: be, lines: target.slice(ts, te) });
    return;
  }

  const matches = myersMatches(base, bs, be, target, ts, te);
  let curB = bs;
  let curT = ts;
  for (const match of matches) {
    if (curB < match.baseIdx || curT < match.targetIdx) {
      out.push({ baseStart: curB, baseEnd: match.baseIdx, lines: target.slice(curT, match.targetIdx) });
    }
    curB = match.baseIdx + 1;
    curT = match.targetIdx + 1;
  }
  if (curB < be || curT < te) {
    out.push({ baseStart: curB, baseEnd: be, lines: target.slice(curT, te) });
  }
}

/** Computes coalesced, Patience-anchored line hunks transforming `baseLines` into `targetLines`. */
export function diffLineHunks(baseLines: readonly string[], targetLines: readonly string[]): LineHunk[] {
  const raw: LineHunk[] = [];
  collectHunksRange(baseLines, 0, baseLines.length, targetLines, 0, targetLines.length, raw, true);
  if (raw.length <= 1) return raw;
  const coalesced: LineHunk[] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = coalesced[coalesced.length - 1];
    const next = raw[i];
    if (prev.baseEnd === next.baseStart) {
      coalesced[coalesced.length - 1] = {
        baseStart: prev.baseStart,
        baseEnd: next.baseEnd,
        lines: [...prev.lines, ...next.lines],
      };
    } else {
      coalesced.push(next);
    }
  }
  return coalesced;
}

const SINGLE_LINE_IMPORT_RE =
  /^\s*import\s+(?:type\s+)?([\w*{}\s,$]+)\s+from\s+["'][^"']+["']\s*;?\s*$/;

function parseImportBindings(line: string): string[] | null {
  const m = SINGLE_LINE_IMPORT_RE.exec(line);
  if (!m) return null;
  let clause = m[1].trim();
  const names: string[] = [];

  const braceStart = clause.indexOf("{");
  const braceEnd = clause.lastIndexOf("}");
  if (braceStart !== -1 && braceEnd > braceStart) {
    const inside = clause.slice(braceStart + 1, braceEnd);
    for (const part of inside.split(",")) {
      const clean = part.trim().replace(/^type\s+/, "").trim();
      if (!clean) continue;
      const asMatch = /^[\w$]+\s+as\s+([\w$]+)$/.exec(clean);
      names.push(asMatch ? asMatch[1] : clean);
    }
    clause = `${clause.slice(0, braceStart)} ${clause.slice(braceEnd + 1)}`.replace(/,/g, " ").trim();
  }

  for (const part of clause.split(/\s+/)) {
    const clean = part.replace(/,/g, "").trim();
    if (!clean || clean === "*" || clean === "as") continue;
    names.push(clean);
  }
  return names;
}

function tryMergePureImportInsertions(oursLines: readonly string[], theirsLines: readonly string[]): string[] | null {
  const oursNonBlank = oursLines.filter((l) => l.trim().length > 0);
  const theirsNonBlank = theirsLines.filter((l) => l.trim().length > 0);
  if (oursNonBlank.length === 0 && theirsNonBlank.length === 0) return [];

  const oursSeen = new Set<string>();
  const oursBindings = new Set<string>();
  for (const line of oursNonBlank) {
    const bindings = parseImportBindings(line);
    if (!bindings) return null;
    oursSeen.add(line.trim());
    for (const b of bindings) oursBindings.add(b);
  }

  const extraTheirs: string[] = [];
  for (const line of theirsNonBlank) {
    const bindings = parseImportBindings(line);
    if (!bindings) return null;
    const trimmed = line.trim();
    if (oursSeen.has(trimmed)) continue;
    if (bindings.some((b) => oursBindings.has(b))) return null;
    for (const b of bindings) oursBindings.add(b);
    extraTheirs.push(line);
  }

  return [...oursLines, ...extraTheirs];
}

interface ScanResult {
  readonly depth: number;
  readonly minDepth: number;
  readonly inStringOrComment: boolean;
}

function scanBrackets(lines: readonly string[]): ScanResult {
  let depth = 0;
  let minDepth = 0;
  let state: "normal" | "single" | "double" | "template" | "blockComment" = "normal";

  for (const line of lines) {
    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      const next = line[i + 1];
      if (state === "blockComment") {
        if (ch === "*" && next === "/") {
          state = "normal";
          i += 2;
        } else {
          i++;
        }
        continue;
      }
      if (state === "single") {
        if (ch === "\\") i += 2;
        else {
          if (ch === "'") state = "normal";
          i++;
        }
        continue;
      }
      if (state === "double") {
        if (ch === "\\") i += 2;
        else {
          if (ch === '"') state = "normal";
          i++;
        }
        continue;
      }
      if (state === "template") {
        if (ch === "\\") i += 2;
        else {
          if (ch === "`") state = "normal";
          i++;
        }
        continue;
      }
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") {
        state = "blockComment";
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = "single";
        i++;
        continue;
      }
      if (ch === '"') {
        state = "double";
        i++;
        continue;
      }
      if (ch === "`") {
        state = "template";
        i++;
        continue;
      }
      if (ch === "{" || ch === "(" || ch === "[") {
        depth++;
      } else if (ch === "}" || ch === ")" || ch === "]") {
        depth--;
        if (depth < minDepth) minDepth = depth;
      }
      i++;
    }
  }
  return { depth, minDepth, inStringOrComment: state !== "normal" };
}

const TOP_LEVEL_DECL_START_RE =
  /^(?:export\s+(?:default\s+)?(?:async\s+)?)?(?:function|class|interface|type|enum|const|let|async\s+function)\b|^(?:test|it|describe)\s*\(/;

const TOP_LEVEL_NAME_RE =
  /^(?:export\s+(?:default\s+)?(?:async\s+)?)?(?:function|class|interface|type|enum|const|let|async\s+function)\s+([A-Za-z_$][\w$]*)/;

const TEST_TITLE_RE = /^(?:test|it|describe)\s*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/;

function extractDeclaredTopLevelNames(lines: readonly string[]): string[] | null {
  let depth = 0;
  let state: "normal" | "single" | "double" | "template" | "blockComment" = "normal";
  let sawFirstCode = false;
  const names: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (depth === 0 && state === "normal" && trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("/*") && !trimmed.startsWith("*")) {
      if (!sawFirstCode) {
        sawFirstCode = true;
        if (!TOP_LEVEL_DECL_START_RE.test(trimmed)) return null;
      }
      const m = TOP_LEVEL_NAME_RE.exec(trimmed);
      if (m) names.push(`decl:${m[1]}`);
      else {
        const tm = TEST_TITLE_RE.exec(trimmed);
        if (tm) names.push(`test:${tm[2]}`);
      }
    }

    let i = 0;
    while (i < rawLine.length) {
      const ch = rawLine[i];
      const next = rawLine[i + 1];
      if (state === "blockComment") {
        if (ch === "*" && next === "/") {
          state = "normal";
          i += 2;
        } else i++;
      } else if (state === "single") {
        if (ch === "\\") i += 2;
        else {
          if (ch === "'") state = "normal";
          i++;
        }
      } else if (state === "double") {
        if (ch === "\\") i += 2;
        else {
          if (ch === '"') state = "normal";
          i++;
        }
      } else if (state === "template") {
        if (ch === "\\") i += 2;
        else {
          if (ch === "`") state = "normal";
          i++;
        }
      } else if (ch === "/" && next === "/") {
        break;
      } else if (ch === "/" && next === "*") {
        state = "blockComment";
        i += 2;
      } else if (ch === "'") {
        state = "single";
        i++;
      } else if (ch === '"') {
        state = "double";
        i++;
      } else if (ch === "`") {
        state = "template";
        i++;
      } else {
        if (ch === "{" || ch === "(" || ch === "[") depth++;
        else if (ch === "}" || ch === ")" || ch === "]") depth--;
        i++;
      }
    }
  }
  return names.length > 0 ? names : null;
}

function tryMergeTopLevelDeclarations(
  baseLines: readonly string[],
  offset: number,
  oursLines: readonly string[],
  theirsLines: readonly string[],
): string[] | null {
  const before = scanBrackets(baseLines.slice(0, offset));
  if (before.depth !== 0 || before.inStringOrComment) return null;

  const oursScan = scanBrackets(oursLines);
  const theirsScan = scanBrackets(theirsLines);
  if (
    oursScan.depth !== 0 ||
    oursScan.minDepth < 0 ||
    oursScan.inStringOrComment ||
    theirsScan.depth !== 0 ||
    theirsScan.minDepth < 0 ||
    theirsScan.inStringOrComment
  ) {
    return null;
  }

  const oursNames = extractDeclaredTopLevelNames(oursLines);
  const theirsNames = extractDeclaredTopLevelNames(theirsLines);
  if (!oursNames || !theirsNames) return null;

  const oursSet = new Set(oursNames);
  if (theirsNames.some((n) => oursSet.has(n))) return null;

  const needBlankSep =
    oursLines.length > 0 &&
    theirsLines.length > 0 &&
    oursLines[oursLines.length - 1].trim() !== "" &&
    theirsLines[0].trim() !== "" &&
    baseLines.some((l) => l.trim() === "");

  return needBlankSep ? [...oursLines, "", ...theirsLines] : [...oursLines, ...theirsLines];
}

function applyHunksToRegion(
  baseLines: readonly string[],
  regionStart: number,
  regionEnd: number,
  hunks: readonly LineHunk[],
): string[] {
  const out: string[] = [];
  let cursor = regionStart;
  for (const h of hunks) {
    out.push(...baseLines.slice(cursor, h.baseStart));
    out.push(...h.lines);
    cursor = h.baseEnd;
  }
  out.push(...baseLines.slice(cursor, regionEnd));
  return out;
}

/**
 * Performs a strict 3-way merge of `oursRaw` and `theirsRaw` against `baseRaw`.
 * Preserves BOM and EOL style of `oursRaw` (falling back to `baseRaw`).
 */
export function merge3Text(baseRaw: string, oursRaw: string, theirsRaw: string): Merge3Result {
  const hasBom = oursRaw.startsWith("\uFEFF");
  const eol = oursRaw.includes("\r\n") ? "\r\n" : baseRaw.includes("\r\n") ? "\r\n" : "\n";
  const normalize = (s: string) => s.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");

  const bNorm = normalize(baseRaw);
  const oNorm = normalize(oursRaw);
  const tNorm = normalize(theirsRaw);

  const formatOut = (normText: string): string => {
    const withEol = eol === "\r\n" ? normText.replaceAll("\n", "\r\n") : normText;
    return hasBom ? `\uFEFF${withEol}` : withEol;
  };

  if (oNorm === tNorm || tNorm === bNorm) {
    return { ok: true, content: oursRaw, changed: false };
  }
  if (oNorm === bNorm) {
    return { ok: true, content: formatOut(tNorm), changed: true };
  }
  if (bNorm === "") {
    return { ok: false, conflicts: 1 };
  }

  const baseSplit = splitLogicalLines(bNorm);
  const oursSplit = splitLogicalLines(oNorm);
  const theirsSplit = splitLogicalLines(tNorm);

  const baseLines = baseSplit.lines;
  const oursHunks = diffLineHunks(baseLines, oursSplit.lines);
  const theirsHunks = diffLineHunks(baseLines, theirsSplit.lines);

  const mergedLines: string[] = [];
  let cursor = 0;
  let i = 0;
  let j = 0;
  let conflicts = 0;

  while (i < oursHunks.length && j < theirsHunks.length) {
    const o = oursHunks[i];
    const t = theirsHunks[j];

    if (o.baseEnd < t.baseStart) {
      mergedLines.push(...baseLines.slice(cursor, o.baseStart), ...o.lines);
      cursor = o.baseEnd;
      i++;
      continue;
    }
    if (t.baseEnd < o.baseStart) {
      mergedLines.push(...baseLines.slice(cursor, t.baseStart), ...t.lines);
      cursor = t.baseEnd;
      j++;
      continue;
    }

    // Gather connected cluster of overlapping or 0-gap touching hunks.
    const cStart = Math.min(o.baseStart, t.baseStart);
    let cEnd = Math.max(o.baseEnd, t.baseEnd);
    const clusterOurs: LineHunk[] = [];
    const clusterTheirs: LineHunk[] = [];

    const overlapsCluster = (h: LineHunk) =>
      cStart === cEnd ? h.baseStart === cStart && h.baseEnd === cStart : h.baseStart <= cEnd;

    while (
      (i < oursHunks.length && overlapsCluster(oursHunks[i])) ||
      (j < theirsHunks.length && overlapsCluster(theirsHunks[j]))
    ) {
      if (i < oursHunks.length && overlapsCluster(oursHunks[i])) {
        const next = oursHunks[i++];
        clusterOurs.push(next);
        if (next.baseEnd > cEnd) cEnd = next.baseEnd;
      }
      if (j < theirsHunks.length && overlapsCluster(theirsHunks[j])) {
        const next = theirsHunks[j++];
        clusterTheirs.push(next);
        if (next.baseEnd > cEnd) cEnd = next.baseEnd;
      }
    }

    mergedLines.push(...baseLines.slice(cursor, cStart));
    cursor = cEnd;

    const oursRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterOurs);
    const theirsRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterTheirs);

    if (arraysEqual(oursRegion, theirsRegion)) {
      mergedLines.push(...oursRegion);
      continue;
    }

    const isPureSameOffsetInsertion =
      cStart === cEnd &&
      clusterOurs.every((h) => h.baseStart === h.baseEnd) &&
      clusterTheirs.every((h) => h.baseStart === h.baseEnd);

    if (isPureSameOffsetInsertion) {
      const mergedImports = tryMergePureImportInsertions(oursRegion, theirsRegion);
      if (mergedImports) {
        mergedLines.push(...mergedImports);
        continue;
      }
      const mergedDecls = tryMergeTopLevelDeclarations(baseLines, cStart, oursRegion, theirsRegion);
      if (mergedDecls) {
        mergedLines.push(...mergedDecls);
        continue;
      }
    }

    conflicts++;
  }

  while (i < oursHunks.length) {
    const o = oursHunks[i++];
    mergedLines.push(...baseLines.slice(cursor, o.baseStart), ...o.lines);
    cursor = o.baseEnd;
  }
  while (j < theirsHunks.length) {
    const t = theirsHunks[j++];
    mergedLines.push(...baseLines.slice(cursor, t.baseStart), ...t.lines);
    cursor = t.baseEnd;
  }
  mergedLines.push(...baseLines.slice(cursor));

  if (conflicts > 0) {
    return { ok: false, conflicts };
  }

  const theirsTouchedEnd = theirsHunks.at(-1)?.baseEnd === baseLines.length;
  const keepTrailingNl =
    mergedLines.length > 0 &&
    (oursSplit.hasTrailingNewline ||
      (baseSplit.hasTrailingNewline
        ? theirsSplit.hasTrailingNewline
        : theirsTouchedEnd && theirsSplit.hasTrailingNewline));

  const normOut = mergedLines.length === 0 ? "" : mergedLines.join("\n") + (keepTrailingNl ? "\n" : "");
  const finalOut = formatOut(normOut);
  return { ok: true, content: finalOut, changed: finalOut !== oursRaw };
}
