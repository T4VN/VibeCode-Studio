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

function pushAll<T>(dst: T[], src: readonly T[], start = 0, end = src.length): void {
  for (let k = start; k < end; k++) {
    dst.push(src[k]);
  }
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
      const combined: string[] = [];
      pushAll(combined, prev.lines);
      pushAll(combined, next.lines);
      coalesced[coalesced.length - 1] = {
        baseStart: prev.baseStart,
        baseEnd: next.baseEnd,
        lines: combined,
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
  const m = line.match(SINGLE_LINE_IMPORT_RE);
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
      const asMatch = clean.match(/^[\w$]+\s+as\s+([\w$]+)$/);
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

  const out: string[] = [];
  pushAll(out, oursLines);
  pushAll(out, extraTheirs);
  return out;
}

interface ScanResult {
  readonly depth: number;
  readonly minDepth: number;
  readonly inStringOrComment: boolean;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "delete",
  "void",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "yield",
  "await",
  "else",
  "do",
]);

function tryConsumeRegexLiteral(line: string, start: number): number {
  let j = start + 1;
  if (j >= line.length || line[j] === "/" || line[j] === "*") return -1;
  let inCharClass = false;
  while (j < line.length) {
    const c = line[j];
    if (c === "\\") {
      if (j + 1 >= line.length) return -1;
      j += 2;
      continue;
    }
    if (c === "[") {
      inCharClass = true;
      j++;
      continue;
    }
    if (c === "]" && inCharClass) {
      inCharClass = false;
      j++;
      continue;
    }
    if (c === "/" && !inCharClass) {
      j++;
      while (j < line.length && /[A-Za-z]/.test(line[j])) j++;
      return j;
    }
    j++;
  }
  return -1;
}

const CONTROL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

function scanBrackets(lines: readonly string[]): ScanResult {
  let depth = 0;
  let minDepth = 0;
  let state: "normal" | "single" | "double" | "template" | "blockComment" = "normal";
  const templateBraceStack: number[] = [];
  const parenRegexStack: boolean[] = [];
  let pendingControlParen = false;
  let afterMemberDot = false;
  let canStartRegex = true;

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
          if (ch === "'") {
            state = "normal";
            canStartRegex = false;
            pendingControlParen = false;
            afterMemberDot = false;
          }
          i++;
        }
        continue;
      }
      if (state === "double") {
        if (ch === "\\") i += 2;
        else {
          if (ch === '"') {
            state = "normal";
            canStartRegex = false;
            pendingControlParen = false;
            afterMemberDot = false;
          }
          i++;
        }
        continue;
      }
      if (state === "template") {
        if (ch === "\\") {
          i += 2;
        } else if (ch === "`") {
          state = "normal";
          canStartRegex = false;
          pendingControlParen = false;
          afterMemberDot = false;
          i++;
        } else if (ch === "$" && next === "{") {
          depth++;
          templateBraceStack.push(depth);
          state = "normal";
          canStartRegex = true;
          pendingControlParen = false;
          afterMemberDot = false;
          i += 2;
        } else {
          i++;
        }
        continue;
      }

      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") {
        state = "blockComment";
        i += 2;
        continue;
      }
      if (canStartRegex && ch === "/") {
        const regexEnd = tryConsumeRegexLiteral(line, i);
        if (regexEnd !== -1) {
          canStartRegex = false;
          pendingControlParen = false;
          afterMemberDot = false;
          i = regexEnd;
          continue;
        }
      }
      if (ch === "'") {
        state = "single";
        pendingControlParen = false;
        afterMemberDot = false;
        i++;
        continue;
      }
      if (ch === '"') {
        state = "double";
        pendingControlParen = false;
        afterMemberDot = false;
        i++;
        continue;
      }
      if (ch === "`") {
        state = "template";
        pendingControlParen = false;
        afterMemberDot = false;
        i++;
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        let end = i + 1;
        while (end < line.length && /[\w$]/.test(line[end])) end++;
        const word = line.slice(i, end);
        if (afterMemberDot) {
          canStartRegex = false;
          pendingControlParen = false;
        } else {
          canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
          pendingControlParen =
            CONTROL_PAREN_KEYWORDS.has(word) || (pendingControlParen && word === "await");
        }
        afterMemberDot = false;
        i = end;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let end = i + 1;
        while (end < line.length && /[\w.]/.test(line[end])) end++;
        canStartRegex = false;
        pendingControlParen = false;
        afterMemberDot = false;
        i = end;
        continue;
      }
      if (ch === "?" && next === "." && !/[0-9]/.test(line[i + 2] ?? "")) {
        pendingControlParen = false;
        canStartRegex = true;
        afterMemberDot = true;
        i += 2;
        continue;
      }
      if (ch === "." && next === "." && line[i + 2] === ".") {
        pendingControlParen = false;
        canStartRegex = true;
        afterMemberDot = false;
        i += 3;
        continue;
      }
      if (ch === ".") {
        pendingControlParen = false;
        canStartRegex = true;
        afterMemberDot = true;
        i++;
        continue;
      }
      afterMemberDot = false;
      if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
        pendingControlParen = false;
        i += 2;
        continue;
      }
      if (ch === "(") {
        parenRegexStack.push(pendingControlParen);
        pendingControlParen = false;
        depth++;
        canStartRegex = true;
        i++;
        continue;
      }
      if (ch === "{" || ch === "[") {
        pendingControlParen = false;
        depth++;
        canStartRegex = true;
        i++;
        continue;
      }
      if (ch === "}") {
        pendingControlParen = false;
        if (templateBraceStack.length > 0 && depth === templateBraceStack[templateBraceStack.length - 1]) {
          templateBraceStack.pop();
          depth--;
          if (depth < minDepth) minDepth = depth;
          state = "template";
          i++;
          continue;
        }
        depth--;
        if (depth < minDepth) minDepth = depth;
        canStartRegex = true;
        i++;
        continue;
      }
      if (ch === ")") {
        pendingControlParen = false;
        const allowsRegex = parenRegexStack.pop() ?? false;
        depth--;
        if (depth < minDepth) minDepth = depth;
        canStartRegex = allowsRegex;
        i++;
        continue;
      }
      if (ch === "]") {
        pendingControlParen = false;
        depth--;
        if (depth < minDepth) minDepth = depth;
        canStartRegex = false;
        i++;
        continue;
      }
      pendingControlParen = false;
      canStartRegex = true;
      i++;
    }
  }
  return {
    depth,
    minDepth,
    inStringOrComment: state !== "normal" || templateBraceStack.length > 0,
  };
}

const RESERVED_BINDING_WORDS = new Set([
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
]);

function skipNonCode(text: string, pos: number): number {
  let i = pos;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) return text.length;
      i = end + 2;
      continue;
    }
    break;
  }
  return i;
}

/**
 * Steps over a quoted string, template literal (including `${...}`), comment, or regex literal
 * starting at `pos`, returning the next index or `-1` if `pos` is ordinary code.
 */
function stepOverNonBracketLiteral(text: string, pos: number, canStartRegex: boolean): number {
  const ch = text[pos];
  const next = text[pos + 1];
  if (ch === "/" && next === "/") {
    const nl = text.indexOf("\n", pos + 2);
    return nl === -1 ? text.length : nl;
  }
  if (ch === "/" && next === "*") {
    const end = text.indexOf("*/", pos + 2);
    return end === -1 ? text.length : end + 2;
  }
  if (ch === "'" || ch === '"') {
    let i = pos + 1;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === ch) return i + 1;
      else i++;
    }
    return text.length;
  }
  if (ch === "`") {
    let i = pos + 1;
    while (i < text.length) {
      if (text[i] === "\\") {
        i += 2;
      } else if (text[i] === "`") {
        return i + 1;
      } else if (text[i] === "$" && text[i + 1] === "{") {
        const close = findMatchingClose(text, i + 1, "{", "}");
        if (close === -1) return text.length;
        i = close + 1;
      } else {
        i++;
      }
    }
    return text.length;
  }
  if (canStartRegex && ch === "/") {
    const lineEnd = text.indexOf("\n", pos);
    const lineSlice = lineEnd === -1 ? text.slice(pos) : text.slice(pos, lineEnd);
    const relEnd = tryConsumeRegexLiteral(lineSlice, 0);
    if (relEnd !== -1) return pos + relEnd;
  }
  return -1;
}

function findMatchingClose(text: string, openPos: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let i = openPos;
  let canStartRegex = true;
  let pendingControlParen = false;
  let afterMemberDot = false;
  const parenRegexStack: boolean[] = [];
  while (i < text.length) {
    const litEnd = stepOverNonBracketLiteral(text, i, canStartRegex);
    if (litEnd !== -1) {
      const isComment = text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*");
      if (!isComment) {
        canStartRegex = false;
        pendingControlParen = false;
        afterMemberDot = false;
      }
      i = litEnd;
      continue;
    }
    const ch = text[i];
    const next = text[i + 1];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w$]/.test(text[end])) end++;
      const word = text.slice(i, end);
      if (afterMemberDot) {
        canStartRegex = false;
        pendingControlParen = false;
      } else {
        canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
        pendingControlParen =
          CONTROL_PAREN_KEYWORDS.has(word) || (pendingControlParen && word === "await");
      }
      afterMemberDot = false;
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w.]/.test(text[end])) end++;
      canStartRegex = false;
      pendingControlParen = false;
      afterMemberDot = false;
      i = end;
      continue;
    }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    if (ch === "?" && next === "." && !/[0-9]/.test(text[i + 2] ?? "")) {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      i += 2;
      continue;
    }
    if (ch === "." && next === "." && text[i + 2] === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = false;
      i += 3;
      continue;
    }
    if (ch === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      i++;
      continue;
    }
    afterMemberDot = false;
    if (ch === "(") {
      parenRegexStack.push(pendingControlParen);
      pendingControlParen = false;
      canStartRegex = true;
    } else if (ch === ")") {
      pendingControlParen = false;
      canStartRegex = parenRegexStack.pop() ?? false;
    } else {
      pendingControlParen = false;
      canStartRegex = ch !== "]";
    }
    i++;
  }
  return -1;
}

function splitAtTopLevelChar(text: string, sep: string, trackTypeAngles = false): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let angleDepth = 0;
  let inTypeAnnotation = false;
  let canStartRegex = true;
  let pendingControlParen = false;
  let afterMemberDot = false;
  const parenRegexStack: boolean[] = [];
  let i = 0;

  while (i < text.length) {
    const litEnd = stepOverNonBracketLiteral(text, i, canStartRegex);
    if (litEnd !== -1) {
      const isComment = text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*");
      if (!isComment) {
        canStartRegex = false;
        pendingControlParen = false;
        afterMemberDot = false;
      }
      i = litEnd;
      continue;
    }
    const ch = text[i];
    const next = text[i + 1];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w$]/.test(text[end])) end++;
      const word = text.slice(i, end);
      if (afterMemberDot) {
        canStartRegex = false;
        pendingControlParen = false;
      } else {
        canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
        pendingControlParen =
          CONTROL_PAREN_KEYWORDS.has(word) || (pendingControlParen && word === "await");
      }
      afterMemberDot = false;
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w.]/.test(text[end])) end++;
      canStartRegex = false;
      pendingControlParen = false;
      afterMemberDot = false;
      i = end;
      continue;
    }
    if (ch === "=" && next === ">") {
      canStartRegex = true;
      pendingControlParen = false;
      afterMemberDot = false;
      i += 2;
      continue;
    }
    if (depth === 0 && angleDepth === 0) {
      if (trackTypeAngles && ch === ":") {
        inTypeAnnotation = true;
      } else if (trackTypeAngles && ch === "=" && next !== "=") {
        inTypeAnnotation = false;
        angleDepth = 0;
      }
      if (ch === sep && !(sep === "=" && (next === "=" || text[i - 1] === "!" || text[i - 1] === "<" || text[i - 1] === ">"))) {
        parts.push(text.slice(start, i));
        start = i + 1;
        inTypeAnnotation = false;
        canStartRegex = true;
        pendingControlParen = false;
        afterMemberDot = false;
        i++;
        continue;
      }
    }
    if (ch === "?" && next === "." && !/[0-9]/.test(text[i + 2] ?? "")) {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      i += 2;
      continue;
    }
    if (ch === "." && next === "." && text[i + 2] === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = false;
      i += 3;
      continue;
    }
    if (ch === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      i++;
      continue;
    }
    afterMemberDot = false;
    if (ch === "(") {
      parenRegexStack.push(pendingControlParen);
      pendingControlParen = false;
      depth++;
      canStartRegex = true;
    } else if (ch === "[" || ch === "{") {
      pendingControlParen = false;
      depth++;
      canStartRegex = true;
    } else if (ch === ")") {
      pendingControlParen = false;
      if (depth > 0) depth--;
      canStartRegex = parenRegexStack.pop() ?? false;
    } else if (ch === "]" || ch === "}") {
      pendingControlParen = false;
      if (depth > 0) depth--;
      canStartRegex = ch === "}";
    } else if (trackTypeAngles && inTypeAnnotation && depth === 0 && ch === "<") {
      pendingControlParen = false;
      angleDepth++;
      canStartRegex = true;
    } else if (trackTypeAngles && inTypeAnnotation && depth === 0 && angleDepth > 0 && ch === ">") {
      pendingControlParen = false;
      angleDepth--;
      canStartRegex = false;
    } else {
      pendingControlParen = false;
      canStartRegex = true;
    }
    i++;
  }
  parts.push(text.slice(start));
  return parts;
}

function stripTopLevelDefaultValue(text: string): string {
  const eqParts = splitAtTopLevelChar(text, "=");
  return eqParts[0].trim();
}

function extractBindingPatternNames(rawPattern: string, out: string[]): boolean {
  const pat = rawPattern.trim();
  if (!pat) return false;

  if (pat.startsWith("[")) {
    const close = findMatchingClose(pat, 0, "[", "]");
    if (close !== pat.length - 1) return false;
    const inner = pat.slice(1, -1);
    for (const rawElem of splitAtTopLevelChar(inner, ",")) {
      let elem = rawElem.trim();
      if (!elem) continue; // array elision `[, x]`
      if (elem.startsWith("...")) elem = elem.slice(3).trim();
      elem = stripTopLevelDefaultValue(elem);
      if (!extractBindingPatternNames(elem, out)) return false;
    }
    return true;
  }

  if (pat.startsWith("{")) {
    const close = findMatchingClose(pat, 0, "{", "}");
    if (close !== pat.length - 1) return false;
    const inner = pat.slice(1, -1);
    for (const rawProp of splitAtTopLevelChar(inner, ",")) {
      let prop = rawProp.trim();
      if (!prop) continue;
      if (prop.startsWith("...")) {
        const restTarget = stripTopLevelDefaultValue(prop.slice(3).trim());
        if (!extractBindingPatternNames(restTarget, out)) return false;
        continue;
      }
      const colonParts = splitAtTopLevelChar(prop, ":");
      if (colonParts.length >= 2) {
        const rhs = stripTopLevelDefaultValue(colonParts.slice(1).join(":").trim());
        if (!extractBindingPatternNames(rhs, out)) return false;
      } else {
        const shorthand = stripTopLevelDefaultValue(prop);
        if (!/^[A-Za-z_$][\w$]*$/.test(shorthand) || RESERVED_BINDING_WORDS.has(shorthand)) return false;
        out.push(shorthand);
      }
    }
    return true;
  }

  if (!/^[A-Za-z_$][\w$]*$/.test(pat) || RESERVED_BINDING_WORDS.has(pat)) return false;
  out.push(pat);
  return true;
}

function extractVarBindingsFromClause(rawClause: string): string[] | null {
  const trimmed = rawClause.trim().replace(/;\s*$/, "").trim();
  if (!trimmed) return null;
  const declarators = splitAtTopLevelChar(trimmed, ",", true);
  const names: string[] = [];

  for (const rawDecl of declarators) {
    const startIdx = skipNonCode(rawDecl, 0);
    const decl = rawDecl.slice(startIdx).trim();
    if (!decl) return null;

    if (decl.startsWith("[") || decl.startsWith("{")) {
      const openCh = decl[0];
      const closeCh = openCh === "[" ? "]" : "}";
      const closeIdx = findMatchingClose(decl, 0, openCh, closeCh);
      if (closeIdx === -1) return null;
      const pattern = decl.slice(0, closeIdx + 1);
      if (!extractBindingPatternNames(pattern, names)) return null;
      const afterIdx = skipNonCode(decl, closeIdx + 1);
      if (afterIdx < decl.length && !/^[:=!]/.test(decl.slice(afterIdx))) return null;
      continue;
    }

    const idMatch = decl.match(/^([A-Za-z_$][\w$]*)/);
    if (!idMatch || RESERVED_BINDING_WORDS.has(idMatch[1])) return null;
    const afterIdx = skipNonCode(decl, idMatch[1].length);
    if (afterIdx < decl.length && !/^[:=!?]/.test(decl.slice(afterIdx))) return null;
    names.push(idMatch[1]);
  }

  return names.length > 0 ? names : null;
}

const CONTINUATION_END_WORDS = new Set([
  "export",
  "default",
  "declare",
  "abstract",
  "async",
  "function",
  "class",
  "interface",
  "type",
  "const",
  "let",
  "var",
  "enum",
  "extends",
  "implements",
  "typeof",
  "keyof",
  "readonly",
  "infer",
  "new",
  "void",
  "delete",
  "in",
  "instanceof",
  "as",
  "satisfies",
  "await",
  "yield",
]);

const NEXT_LINE_CONTINUATION_RE =
  /^(?:\.(?!\.)|\?\.(?!\d)|\?(?!=)|:(?!:)|&&|\|\||\?\?|=>|[|&^+\-*/%](?!=)|(?:extends|implements|else|catch|finally)\b)/;

function splitTopLevelStatements(lines: readonly string[]): string[] {
  const text = lines.join("\n");
  const stmts: string[] = [];
  let stmtStart = -1;
  let depth = 0;
  let canStartRegex = true;
  let pendingControlParen = false;
  let afterMemberDot = false;
  const parenRegexStack: boolean[] = [];
  let lineEndsWithContinuation = false;
  let isBlockDecl = false;
  let sawBlockBody = false;
  let i = 0;

  const flush = (end: number) => {
    if (stmtStart !== -1) {
      const s = text.slice(stmtStart, end).trim();
      if (s) stmts.push(s);
    }
    stmtStart = -1;
    lineEndsWithContinuation = false;
    pendingControlParen = false;
    afterMemberDot = false;
    isBlockDecl = false;
    sawBlockBody = false;
    canStartRegex = true;
  };

  while (i < text.length) {
    if (depth === 0 && stmtStart === -1) {
      const nextCode = skipNonCode(text, i);
      if (nextCode >= text.length) break;
      i = nextCode;
      stmtStart = i;
      const rest = text.slice(i);
      isBlockDecl =
        /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|const\s+enum|enum)\b/.test(
          rest,
        );
    }

    const litEnd = stepOverNonBracketLiteral(text, i, canStartRegex);
    if (litEnd !== -1) {
      const isComment = text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*");
      if (!isComment) {
        canStartRegex = false;
        pendingControlParen = false;
        afterMemberDot = false;
        lineEndsWithContinuation = false;
      }
      i = litEnd;
      continue;
    }

    const ch = text[i];
    const next = text[i + 1];
    if (ch === "\n") {
      if (depth === 0 && stmtStart !== -1) {
        if (isBlockDecl && sawBlockBody) {
          flush(i);
          i++;
          continue;
        }
        const nextCode = skipNonCode(text, i + 1);
        if (nextCode >= text.length) {
          flush(i);
          break;
        }
        const nextSlice = text.slice(nextCode);
        const continuesToBlockBody = isBlockDecl && !sawBlockBody && nextSlice.startsWith("{");
        const continuesOnNext = NEXT_LINE_CONTINUATION_RE.test(nextSlice);
        if (!lineEndsWithContinuation && !continuesToBlockBody && !continuesOnNext) {
          flush(i);
          i = nextCode;
          continue;
        }
      }
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w$]/.test(text[end])) end++;
      const word = text.slice(i, end);
      if (afterMemberDot) {
        canStartRegex = false;
        pendingControlParen = false;
        lineEndsWithContinuation = false;
      } else {
        canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
        pendingControlParen =
          CONTROL_PAREN_KEYWORDS.has(word) || (pendingControlParen && word === "await");
        lineEndsWithContinuation = CONTINUATION_END_WORDS.has(word);
      }
      afterMemberDot = false;
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[\w.]/.test(text[end])) end++;
      canStartRegex = false;
      pendingControlParen = false;
      afterMemberDot = false;
      lineEndsWithContinuation = false;
      i = end;
      continue;
    }

    if (ch === ";" && depth === 0) {
      flush(i + 1);
      i++;
      continue;
    }

    if (ch === "?" && next === "." && !/[0-9]/.test(text[i + 2] ?? "")) {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      lineEndsWithContinuation = true;
      i += 2;
      continue;
    }
    if (ch === "." && next === "." && text[i + 2] === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = false;
      lineEndsWithContinuation = true;
      i += 3;
      continue;
    }
    if (ch === ".") {
      pendingControlParen = false;
      canStartRegex = true;
      afterMemberDot = true;
      lineEndsWithContinuation = true;
      i++;
      continue;
    }
    afterMemberDot = false;

    if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
      pendingControlParen = false;
      lineEndsWithContinuation = canStartRegex;
      i += 2;
      continue;
    }
    if (ch === "=" && next === ">") {
      pendingControlParen = false;
      canStartRegex = true;
      lineEndsWithContinuation = true;
      i += 2;
      continue;
    }

    if (ch === "(") {
      parenRegexStack.push(pendingControlParen);
      pendingControlParen = false;
      depth++;
      canStartRegex = true;
      lineEndsWithContinuation = true;
      i++;
      continue;
    }
    if (ch === "{" || ch === "[") {
      pendingControlParen = false;
      if (ch === "{" && depth === 0 && isBlockDecl) sawBlockBody = true;
      depth++;
      canStartRegex = true;
      lineEndsWithContinuation = true;
      i++;
      continue;
    }
    if (ch === ")") {
      pendingControlParen = false;
      if (depth > 0) depth--;
      lineEndsWithContinuation = false;
      canStartRegex = parenRegexStack.pop() ?? false;
      i++;
      continue;
    }
    if (ch === "}" || ch === "]") {
      pendingControlParen = false;
      if (depth > 0) depth--;
      lineEndsWithContinuation = false;
      if (ch === "}" && depth === 0 && isBlockDecl && sawBlockBody) {
        flush(i + 1);
        i++;
        continue;
      }
      canStartRegex = ch === "}";
      i++;
      continue;
    }

    pendingControlParen = false;
    canStartRegex = true;
    lineEndsWithContinuation =
      !(isBlockDecl && !sawBlockBody && ch === ":") && ",=.?:+-*/%|&^<\\".includes(ch);
    i++;
  }

  flush(text.length);
  return stmts;
}

function extractDeclaredTopLevelNames(lines: readonly string[]): string[] | null {
  const stmts = splitTopLevelStatements(lines);
  if (stmts.length === 0) return null;
  const names: string[] = [];

  for (const stmt of stmts) {
    const testMatch = stmt.match(/^(?:test|it|describe)(?:\.(?:only|skip|todo))?\s*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/);
    if (testMatch) {
      names.push(`test:${testMatch[2]}`);
      continue;
    }

    if (/^export\s+default\b/.test(stmt)) {
      names.push("decl:default");
      const namedDefault = stmt.match(
        /^export\s+default\s+(?:async\s+)?(?:abstract\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)\b/,
      );
      if (namedDefault) names.push(`decl:${namedDefault[1]}`);
      continue;
    }

    const fnDecl = stmt.match(
      /^(?:export\s+)?(?:declare\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)\s*(?:[(<])/,
    );
    if (fnDecl) {
      if (!/^(?:export\s+)?declare\b/.test(stmt) && !stmt.includes("{")) return null;
      names.push(`decl:${fnDecl[1]}`);
      continue;
    }

    const blockDecl = stmt.match(
      /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|const\s+enum|enum)\s+([A-Za-z_$][\w$]*)\s*(?:[{<]|extends\b|implements\b)/,
    );
    if (blockDecl) {
      if (!/^(?:export\s+)?declare\b/.test(stmt) && !stmt.includes("{")) return null;
      names.push(`decl:${blockDecl[1]}`);
      continue;
    }

    const typeDecl = stmt.match(
      /^(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:[=<])/,
    );
    if (typeDecl) {
      names.push(`decl:${typeDecl[1]}`);
      continue;
    }

    const varDecl = stmt.match(/^(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+([\s\S]+)$/);
    if (varDecl) {
      const bound = extractVarBindingsFromClause(varDecl[1]);
      if (!bound) return null;
      for (const b of bound) names.push(`decl:${b}`);
      continue;
    }

    return null;
  }

  return names.length > 0 ? names : null;
}

function tryMergeTopLevelDeclarations(
  baseLines: readonly string[],
  oursLines: readonly string[],
  theirsLines: readonly string[],
): string[] | null {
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

  const out: string[] = [];
  pushAll(out, oursLines);
  if (needBlankSep) out.push("");
  pushAll(out, theirsLines);
  return out;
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
    pushAll(out, baseLines, cursor, h.baseStart);
    pushAll(out, h.lines);
    cursor = h.baseEnd;
  }
  pushAll(out, baseLines, cursor, regionEnd);
  return out;
}

/**
 * Performs a strict 3-way merge of `oursRaw` and `theirsRaw` against `baseRaw`.
 * Preserves BOM and EOL style of `oursRaw` (falling back to `baseRaw`).
 */
export function merge3Text(baseRaw: string, oursRaw: string, theirsRaw: string): Merge3Result {
  const hasBom = oursRaw.startsWith("\uFEFF");
  const eol = oursRaw.includes("\r\n")
    ? "\r\n"
    : oursRaw.includes("\n")
      ? "\n"
      : baseRaw.includes("\r\n")
        ? "\r\n"
        : theirsRaw.includes("\r\n")
          ? "\r\n"
          : "\n";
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
    const next = formatOut(tNorm);
    return { ok: true, content: next, changed: next !== oursRaw };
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
      pushAll(mergedLines, baseLines, cursor, o.baseStart);
      pushAll(mergedLines, o.lines);
      cursor = o.baseEnd;
      i++;
      continue;
    }
    if (t.baseEnd < o.baseStart) {
      pushAll(mergedLines, baseLines, cursor, t.baseStart);
      pushAll(mergedLines, t.lines);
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

    pushAll(mergedLines, baseLines, cursor, cStart);
    cursor = cEnd;

    const oursRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterOurs);
    const theirsRegion = applyHunksToRegion(baseLines, cStart, cEnd, clusterTheirs);

    if (arraysEqual(oursRegion, theirsRegion)) {
      pushAll(mergedLines, oursRegion);
      continue;
    }

    const isPureSameOffsetInsertion =
      cStart === cEnd &&
      clusterOurs.every((h) => h.baseStart === h.baseEnd) &&
      clusterTheirs.every((h) => h.baseStart === h.baseEnd);

    if (isPureSameOffsetInsertion) {
      const before = scanBrackets(baseLines.slice(0, cStart));
      if (before.depth === 0 && !before.inStringOrComment) {
        const mergedImports = tryMergePureImportInsertions(oursRegion, theirsRegion);
        if (mergedImports) {
          pushAll(mergedLines, mergedImports);
          continue;
        }
        const mergedDecls = tryMergeTopLevelDeclarations(baseLines, oursRegion, theirsRegion);
        if (mergedDecls) {
          pushAll(mergedLines, mergedDecls);
          continue;
        }
      }
    }

    conflicts++;
  }

  while (i < oursHunks.length) {
    const o = oursHunks[i++];
    pushAll(mergedLines, baseLines, cursor, o.baseStart);
    pushAll(mergedLines, o.lines);
    cursor = o.baseEnd;
  }
  while (j < theirsHunks.length) {
    const t = theirsHunks[j++];
    pushAll(mergedLines, baseLines, cursor, t.baseStart);
    pushAll(mergedLines, t.lines);
    cursor = t.baseEnd;
  }
  pushAll(mergedLines, baseLines, cursor);

  if (conflicts > 0) {
    return { ok: false, conflicts };
  }

  const baseNl = baseSplit.hasTrailingNewline;
  const oursNl = oursSplit.hasTrailingNewline;
  const theirsNl = theirsSplit.hasTrailingNewline;
  const keepTrailingNl =
    mergedLines.length > 0 &&
    (oursNl === theirsNl ? oursNl : oursNl !== baseNl ? oursNl : theirsNl);

  const normOut = mergedLines.length === 0 ? "" : mergedLines.join("\n") + (keepTrailingNl ? "\n" : "");
  const finalOut = formatOut(normOut);
  return { ok: true, content: finalOut, changed: finalOut !== oursRaw };
}
