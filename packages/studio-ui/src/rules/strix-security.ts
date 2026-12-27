import { hideSecrets, scanFilesForLeakedSecrets, tr } from "@vibecode/deployers";
import type { VirtualFile } from "../types.ts";

export type StrixSeverity = "critical" | "high" | "medium";

export interface StrixFinding {
  readonly severity: StrixSeverity;
  readonly category: string;
  readonly cwe: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly remediation: string;
}

export interface StrixSastReport {
  readonly score: number;
  readonly findings: readonly StrixFinding[];
  readonly passedChecks: readonly string[];
}

interface LineRule {
  readonly severity: StrixSeverity;
  readonly category: string;
  readonly cwe: string;
  readonly pattern: RegExp;
  readonly fileFilter?: RegExp;
  readonly message: string;
  readonly remediation: string;
}

const PAGE_CODE = /\.(?:html?|[mc]?js|jsx|tsx?|vue|svelte|astro)$/i;
const SCRIPT_CODE = /\.(?:[mc]?js|jsx|tsx?|vue|svelte|astro)$/i;
const MARKUP = /\.(?:html?|jsx|tsx|vue|svelte|astro)$/i;

const STRIX_LOCAL_RULES: readonly LineRule[] = [
  {
    severity: "high",
    category: "DOM XSS",
    cwe: "CWE-79",
    pattern: /\.innerHTML\s*=\s*(?!["'`]\s*["'`])/,
    fileFilter: PAGE_CODE,
    message: "Gán trực tiếp .innerHTML dễ dẫn tới thực thi mã độc DOM XSS nếu dữ liệu chưa escape.",
    remediation: "Dùng textContent hoặc hàm escapeHtml() trước khi chèn dữ liệu động.",
  },
  {
    severity: "high",
    category: "DOM XSS",
    cwe: "CWE-79",
    pattern: /\bdangerouslySetInnerHTML\s*=|\sv-html\s*=|\{@html\s/,
    fileFilter: PAGE_CODE,
    message: "Chèn HTML thô (dangerouslySetInnerHTML, v-html, {@html}) dễ dẫn tới DOM XSS nếu dữ liệu đến từ người dùng.",
    remediation: "Hiện dữ liệu dạng chữ thường, hoặc lọc HTML bằng DOMPurify trước khi chèn.",
  },
  {
    severity: "critical",
    category: "Code Injection",
    cwe: "CWE-95",
    pattern: /\b(?:eval|Function)\s*\(|document\.write\s*\(/,
    fileFilter: PAGE_CODE,
    message: "Sử dụng eval() / new Function() / document.write() mở bề mặt tấn công thực thi mã tùy ý.",
    remediation: "Thay bằng JSON.parse() hoặc thao tác DOM chuẩn an toàn.",
  },
  {
    severity: "high",
    category: "XSS URI",
    cwe: "CWE-79",
    pattern: /(?:href|src)\s*=\s*["']\s*javascript:/i,
    fileFilter: PAGE_CODE,
    message: "Liên kết javascript: URI có thể bị lợi dụng để kích hoạt XSS.",
    remediation: "Dùng button hoặc addEventListener thay cho href='javascript:...'.",
  },
  {
    severity: "critical",
    category: "SQL / D1 Injection",
    cwe: "CWE-89",
    pattern: /\.(?:prepare|exec)\s*\(\s*`[^`]*\$\{/,
    fileFilter: SCRIPT_CODE,
    message: "Nối chuỗi trực tiếp ${...} vào câu lệnh SQL/D1 tạo lỗ hổng SQL Injection.",
    remediation: "Luôn dùng tham số dấu hỏi (?) kèm .bind(...) trên Cloudflare D1.",
  },
  {
    severity: "medium",
    category: "Reverse Tabnabbing",
    cwe: "CWE-1022",
    pattern: /target\s*=\s*["']_blank["'](?![^>]*rel\s*=\s*["'][^"']*noopener)/i,
    // Not in components: there "rel" often stands on the next line, and this reads line by line.
    fileFilter: /\.html?$/i,
    message: "Thẻ mở tab mới target='_blank' thiếu rel='noopener' có thể lộ window.opener.",
    remediation: "Thêm rel='noopener noreferrer' vào mọi thẻ <a target='_blank'>.",
  },
  {
    severity: "high",
    category: "Prototype Pollution",
    cwe: "CWE-1321",
    pattern: /\b__proto__\b|constructor\.prototype/,
    fileFilter: SCRIPT_CODE,
    message: "Truy cập __proto__ / constructor.prototype có nguy cơ gây Prototype Pollution.",
    remediation: "Dùng Object.create(null), Map hoặc kiểm tra Object.hasOwn().",
  },
  {
    severity: "medium",
    category: "Mixed Content",
    cwe: "CWE-319",
    pattern: /<(?:script|iframe)\b[^>]+src\s*=\s*["']http:\/\/(?!localhost|127\.0\.0\.1)/i,
    fileFilter: MARKUP,
    message: "Nhúng script/iframe qua giao thức HTTP không mã hóa (Mixed Content).",
    remediation: "Chuyển toàn bộ nguồn tài nguyên ngoài sang HTTPS.",
  },
];

/**
 * Zero-Token deterministic client/host SAST check inspired by usestrix/strix (Apache-2.0).
 * Runs in <1ms locally without calling any LLM API.
 */
export function runLocalStrixSastScan(files: readonly VirtualFile[]): StrixSastReport {
  const findings: StrixFinding[] = [];

  const leakedPaths = scanFilesForLeakedSecrets(files);
  for (const leakedPath of leakedPaths) {
    findings.push({
      severity: "critical",
      category: "Hardcoded Secret",
      cwe: "CWE-798",
      file: leakedPath,
      line: 1,
      message: tr("Phát hiện API Key / Token / Private Key cứng nằm trong mã nguồn."),
      remediation: tr("Xóa ngay khỏi mã nguồn, xoay vòng khóa mới và chuyển vào .dev.vars / cf workers secrets."),
    });
  }

  for (const file of files) {
    const lines = file.content.split("\n");
    for (const rule of STRIX_LOCAL_RULES) {
      if (rule.fileFilter && !rule.fileFilter.test(file.path)) continue;
      for (let idx = 0; idx < lines.length; idx++) {
        if (rule.pattern.test(lines[idx])) {
          findings.push({
            severity: rule.severity,
            category: rule.category,
            cwe: rule.cwe,
            file: file.path,
            line: idx + 1,
            message: tr(rule.message),
            remediation: tr(rule.remediation),
          });
        }
      }
    }
  }

  let penalty = 0;
  for (const f of findings) {
    penalty += f.severity === "critical" ? 30 : f.severity === "high" ? 15 : 7;
  }
  const score = Math.max(0, 100 - penalty);

  const passedChecks: string[] = [];
  if (leakedPaths.length === 0) {
    passedChecks.push(tr("Không có khóa bí mật trong code (CWE-798)"));
  }
  if (!findings.some((f) => f.cwe === "CWE-79" || f.cwe === "CWE-95")) {
    passedChecks.push(tr("Không có chỗ chèn mã nguy hiểm (CWE-79 / CWE-95)"));
  }
  if (!findings.some((f) => f.cwe === "CWE-89")) {
    passedChecks.push(tr("Không nối chuỗi vào câu lệnh SQL / D1 (CWE-89)"));
  }
  if (!findings.some((f) => f.cwe === "CWE-1321")) {
    passedChecks.push(tr("Không có dấu hiệu Prototype Pollution (CWE-1321)"));
  }

  return { score, findings, passedChecks };
}

/**
 * Opt-in White-Box Security & Remediation prompt add-on adapted from usestrix/strix (Apache-2.0).
 * Injected ONLY when the user explicitly checks the Strix Security option.
 */
export function buildStrixSecurityPromptAddon(sastReport?: StrixSastReport | null): string {
  const findingsNote =
    sastReport && sastReport.findings.length > 0
      ? `\nFINDINGS OF THE LOCAL STATIC SCAN TO VERIFY AND FIX FIRST:\n${sastReport.findings
          .slice(0, 12)
          .map((f) => `- [${f.severity.toUpperCase()} ${f.cwe}] ${f.file}:${f.line} - ${f.message}`)
          .join("\n")}`
      : "";

  return `[STRIX WHITE-BOX SECURITY MODE - OPT-IN ACTIVE (usestrix/strix Apache-2.0)]:
1. Model the data flow from attacker-controlled input (URL params, form inputs, headers, postMessage, file uploads, LLM prompts) to sensitive sinks.
2. Focus on the OWASP Top 10 and Cloudflare Edge:
   - Broken Access Control & IDOR/BOLA (D1/KV/R2 queries by object ID without an owner_id/tenant condition).
   - Injection & XSS (DOM XSS, reflected HTML, D1 SQL string interpolation, prototype pollution).
   - Auth, JWT, Cookie flags (HttpOnly/Secure/SameSite), Origin CSRF, Open Redirect, SSRF, and LLM Prompt Injection.
3. No vague false positives: only report vulnerabilities with a realistic exploit (file, line, short PoC flow), and fix the root cause in <vibe-file> tags.${findingsNote}`;
}

export function buildStrixCliCommand(options?: {
  readonly diffOnly?: boolean;
  readonly liveUrl?: string;
  readonly maxBudget?: number;
}): string {
  const budget = options?.maxBudget ?? (options?.diffOnly ? 5 : 10);
  const parts = ["strix", "-n", "-t", "./"];
  if (options?.liveUrl) {
    parts.push("-t", options.liveUrl);
  }
  if (options?.diffOnly) {
    parts.push("--scope-mode", "diff", "--diff-base", "origin/main");
  } else {
    parts.push("--scan-mode", "standard");
  }
  parts.push("--max-budget", String(budget));
  return parts.join(" ");
}

const SECURITY_SCAN_INTENT_RE =
  /^\/(?:strix|security|audit|pentest)\b|\b(?:strix|pentest|owasp|quét\s*(?:bảo\s*mật|security|secuirity|lỗ\s*hổng)|kiểm\s*tra\s*(?:bảo\s*mật|an\s*toàn)|audit\s*security|scan\s*(?:security|secuirity|vulnerabilit)|tìm\s*lỗ\s*hổng)\b/i;

/**
 * Returns true ONLY when the user's prompt explicitly asks for a security scan / pentest / Strix audit,
 * keeping routine UI/coding prompts at 0 extra tokens.
 */
export function isSecurityScanIntent(prompt: string): boolean {
  return SECURITY_SCAN_INTENT_RE.test(prompt.trim());
}

/**
 * Formats a standalone Markdown report from a 0-token local Strix SAST scan (works even with no AI API key).
 */
export function formatStrixSastMarkdownReport(
  report: StrixSastReport,
  fileCount: number,
  workspaceLabel = "Workspace",
): string {
  const lines: string[] = [
    tr`### Kiểm tra bảo mật: ${workspaceLabel} (${report.score}/100)`,
    tr`Đã quét độc lập **${fileCount} tệp** (trên máy, không gọi AI):`,
  ];

  if (report.findings.length === 0) {
    lines.push("", tr("- **Kết quả:** Không phát hiện mẫu lỗ hổng tĩnh nguy hiểm nào."));
    for (const ok of report.passedChecks) {
      lines.push(`- ✓ ${ok}`);
    }
  } else {
    lines.push("", tr`Phát hiện **${report.findings.length} điểm rủi ro** cần xử lý:`);
    for (const f of report.findings.slice(0, 25)) {
      lines.push(
        `- **[${f.severity.toUpperCase()} · ${f.cwe}]** \`${f.file}:${f.line}\` - ${f.message} *(${tr("Khắc phục")}: ${f.remediation})*`,
      );
    }
  }
  return lines.join("\n");
}

/**
 * Builds a compact, token-bounded source snapshot across a folder's code files for AI White-Box review,
 * prioritizing files that triggered SAST findings and server/auth/API routes.
 */
export function buildWorkspaceSecurityContext(
  files: readonly VirtualFile[],
  report?: StrixSastReport | null,
  maxTotalChars = 24_000,
): string {
  const flaggedSet = new Set((report?.findings ?? []).map((f) => f.file));
  const codeFileRe = /\.(?:ts|tsx|js|jsx|mjs|cjs|vue|svelte|astro|py|go|rs|cs|php|rb|java|sql|html?|json|ya?ml|toml)$/i;
  const highValuePathRe = /(?:auth|login|jwt|crypto|admin|api|route|db|sql|upload|config|worker|index)/i;

  const ranked = [...files]
    .filter((f) => codeFileRe.test(f.path))
    .sort((a, b) => {
      const aScore = (flaggedSet.has(a.path) ? 10 : 0) + (highValuePathRe.test(a.path) ? 4 : 0);
      const bScore = (flaggedSet.has(b.path) ? 10 : 0) + (highValuePathRe.test(b.path) ? 4 : 0);
      return bScore - aScore;
    });

  const chunks: string[] = [];
  let used = 0;
  for (const f of ranked) {
    if (used >= maxTotalChars) break;
    const budget = Math.min(4_000, maxTotalChars - used);
    // Before the cut: half a key is not found any more.
    const snippet = hideSecrets(f.content).slice(0, budget);
    chunks.push(`--- FILE: ${f.path} ---\n${snippet}`);
    used += snippet.length;
  }
  return chunks.join("\n\n");
}
