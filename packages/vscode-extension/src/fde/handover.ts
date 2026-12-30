import fs from "node:fs";
import path from "node:path";
import { hideSecrets, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { isSecretFile } from "../agents/workspace-copy.ts";
import { discoverEvalSuites } from "../evals/eval-runner.ts";
import { LEGACY_SPEC_SLUG, listSpecs, type SpecSummary } from "../specs.ts";

export interface HandoverRunbookResult {
  readonly relPath: "docs/HANDOVER.md";
  readonly content: string;
  readonly warnings: readonly string[];
}

export interface CronHandoverEntry {
  readonly provider: "cloudflare" | "vercel" | "netlify" | "github-actions";
  readonly file: string;
  readonly schedule: string;
  readonly target: string;
}

const MAX_CRON_ENTRIES = 40;

function readSafeText(fullPath: string): string | null {
  try {
    const stat = fs.lstatSync(fullPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 512 * 1024) return null;
    return fs.readFileSync(fullPath, "utf8");
  } catch {
    return null;
  }
}

function isPlainDir(dirPath: string): boolean {
  try {
    const stat = fs.lstatSync(dirPath, { throwIfNoEntry: false });
    return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
  } catch {
    return false;
  }
}

function collectEnvVarNames(root: string): string[] {
  const names = new Set<string>();
  const envExample = readSafeText(path.join(root, ".env.example"));
  if (envExample) {
    for (const line of envExample.split(/\r?\n/)) {
      const m = /^\s*([A-Z][A-Z0-9_]{1,60})\s*=/.exec(line);
      if (m) names.add(m[1]);
    }
  }

  const scanDir = (dir: string, depth: number): void => {
    if (depth > 3 || names.size >= 40) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (names.size >= 40) break;
      if (entry.isSymbolicLink()) continue;
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replaceAll("\\", "/");
      if (isSecretFile(rel)) continue;
      if (entry.isDirectory()) {
        scanDir(full, depth + 1);
      } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/i.test(entry.name)) {
        const text = readSafeText(full);
        if (!text) continue;
        for (const m of text.matchAll(/\b(?:process\.env|env)\.([A-Z][A-Z0-9_]{1,60})\b/g)) {
          names.add(m[1]);
          if (names.size >= 40) break;
        }
      }
    }
  };
  scanDir(root, 0);
  return [...names].sort();
}

function listWorkflowSummaries(root: string): { file: string; name: string; nodes: number }[] {
  const wfDir = path.join(root, "workflows");
  const out: { file: string; name: string; nodes: number }[] = [];
  try {
    if (!isPlainDir(wfDir)) return out;
    for (const name of fs.readdirSync(wfDir).sort()) {
      if (!name.toLowerCase().endsWith(".n8n.json")) continue;
      const raw = readSafeText(path.join(wfDir, name));
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { name?: unknown; nodes?: unknown };
        out.push({
          file: `workflows/${name}`,
          name: typeof parsed.name === "string" ? parsed.name : name,
          nodes: Array.isArray(parsed.nodes) ? parsed.nodes.length : 0,
        });
      } catch {
        out.push({ file: `workflows/${name}`, name, nodes: 0 });
      }
    }
  } catch {
    // No workflows directory.
  }
  return out;
}

function stripJsCommentsPreservingStrings(source: string, blankUnsafeTemplates = false): string {
  let out = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\" && i + 1 < source.length) {
        out += ch + source[i + 1];
        i += 1;
      } else if (ch === quote) {
        out += ch;
        quote = null;
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      out += ch;
      quote = ch;
    } else if (ch === "`") {
      let end = i + 1;
      let hasInterpolation = false;
      let hasNewline = false;
      while (end < source.length) {
        const tc = source[end];
        if (tc === "\\" && end + 1 < source.length) {
          if (source[end + 1] === "\n") hasNewline = true;
          end += 2;
          continue;
        }
        if (tc === "$" && source[end + 1] === "{") {
          hasInterpolation = true;
        }
        if (tc === "\n" || tc === "\r") hasNewline = true;
        if (tc === "`") break;
        end += 1;
      }
      const literal = source.slice(i, end < source.length ? end + 1 : end);
      const inner = literal.slice(1, literal.endsWith("`") ? -1 : undefined);
      const looksLikeCodeExample = /\b(?:crons|triggers|schedule)\s*[:(]/.test(inner);
      if (blankUnsafeTemplates && (hasInterpolation || hasNewline || looksLikeCodeExample)) {
        out += literal.replace(/[^\n]/g, " ");
      } else {
        out += literal;
      }
      i = end;
    } else if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i += 1;
      if (i < source.length) out += "\n";
    } else if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      out += " ";
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function extractCloudflareCronsFromText(text: string, relFile: string, out: CronHandoverEntry[]): void {
  const cleaned = stripJsCommentsPreservingStrings(text, true);
  const nameMatch = /\bname\s*:\s*["'`]([^"'`\r\n]{1,80})["'`]/.exec(cleaned);
  const target = nameMatch?.[1] ?? relFile;
  const seen = new Set<string>();
  const pushSchedule = (rawSchedule: string): boolean => {
    const schedule = rawSchedule.trim();
    if (!schedule || seen.has(schedule)) return out.length >= MAX_CRON_ENTRIES;
    seen.add(schedule);
    out.push({ provider: "cloudflare", file: relFile, schedule, target });
    return out.length >= MAX_CRON_ENTRIES;
  };

  for (const block of cleaned.matchAll(/\bcrons\s*:\s*\[([^\]]{1,600})\]/g)) {
    for (const str of block[1].matchAll(/["'`]([^"'`\r\n]{3,120})["'`]/g)) {
      if (pushSchedule(str[1])) return;
    }
  }
  for (const m of cleaned.matchAll(
    /\btriggers\.scheduled\s*\(\s*\{[\s\S]{0,240}?\bschedule\s*:\s*["'`]([^"'`\r\n]{3,120})["'`][\s\S]{0,240}?\}\s*\)/g,
  )) {
    if (pushSchedule(m[1])) return;
  }
}

/**
 * Pure static extractor for scheduled cron jobs across Cloudflare (`cloudflare.config.ts`, `workers/*`),
 * Vercel (`vercel.json`, `vercel.cron.*.json`), Netlify (`netlify/functions/*`), and GitHub Actions (`.github/workflows/*`).
 * Never imports or executes repository code, and never follows symlinks.
 */
export function extractCrons(root: string): CronHandoverEntry[] {
  const out: CronHandoverEntry[] = [];
  if (!isPlainDir(root)) return out;

  // 1. Root cloudflare.config.ts + workers/*/cloudflare.config.ts
  const rootCf = readSafeText(path.join(root, "cloudflare.config.ts"));
  if (rootCf) extractCloudflareCronsFromText(rootCf, "cloudflare.config.ts", out);

  const workersDir = path.join(root, "workers");
  if (out.length < MAX_CRON_ENTRIES && isPlainDir(workersDir)) {
    let workerEntries: fs.Dirent[] = [];
    try {
      workerEntries = fs.readdirSync(workersDir, { withFileTypes: true });
    } catch {
      workerEntries = [];
    }
    for (const entry of workerEntries) {
      if (out.length >= MAX_CRON_ENTRIES) break;
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      const subDir = path.join(workersDir, entry.name);
      if (!isPlainDir(subDir)) continue;
      const relFile = `workers/${entry.name}/cloudflare.config.ts`;
      const text = readSafeText(path.join(subDir, "cloudflare.config.ts"));
      if (text) extractCloudflareCronsFromText(text, relFile, out);
    }
  }

  // 2. Vercel: vercel.json and vercel.cron.*.json at root
  let rootEntries: string[] = [];
  try {
    rootEntries = fs.readdirSync(root).sort();
  } catch {
    rootEntries = [];
  }
  for (const name of rootEntries) {
    if (out.length >= MAX_CRON_ENTRIES) break;
    if (name !== "vercel.json" && !/^vercel\.cron\.[a-z0-9_-]+\.json$/i.test(name)) continue;
    const raw = readSafeText(path.join(root, name));
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { crons?: unknown };
      if (!Array.isArray(parsed.crons)) continue;
      for (const item of parsed.crons) {
        if (out.length >= MAX_CRON_ENTRIES) break;
        if (!item || typeof item !== "object") continue;
        const rec = item as { path?: unknown; schedule?: unknown };
        const schedule = typeof rec.schedule === "string" ? rec.schedule.trim() : "";
        const target = typeof rec.path === "string" ? rec.path.trim() : "";
        if (schedule && target) {
          out.push({ provider: "vercel", file: name, schedule, target });
        }
      }
    } catch {
      // Ignore malformed JSON.
    }
  }

  // 3. Netlify scheduled functions: netlify/functions/*.{ts,js,mjs}
  const netlifyParent = path.join(root, "netlify");
  const netlifyFnDir = path.join(netlifyParent, "functions");
  if (out.length < MAX_CRON_ENTRIES && isPlainDir(netlifyParent) && isPlainDir(netlifyFnDir)) {
    let fnNames: string[] = [];
    try {
      fnNames = fs.readdirSync(netlifyFnDir).sort();
    } catch {
      fnNames = [];
    }
    for (const name of fnNames) {
      if (out.length >= MAX_CRON_ENTRIES) break;
      if (!/\.(?:ts|js|mjs)$/i.test(name)) continue;
      const relFile = `netlify/functions/${name}`;
      if (isSecretFile(relFile)) continue;
      const text = readSafeText(path.join(netlifyFnDir, name));
      if (!text) continue;
      const cleaned = stripJsCommentsPreservingStrings(text, true);
      const exportedConfigMatch =
        /\bexport\s+(?:const|let|var)\s+config\b[^=\r\n]{0,80}=\s*\{[\s\S]{0,600}?\bschedule\s*:\s*["'`]([^"'`\r\n]{3,120})["'`]/.exec(
          cleaned,
        ) ??
        /\b(?:module\.)?exports\.config\s*=\s*\{[\s\S]{0,600}?\bschedule\s*:\s*["'`]([^"'`\r\n]{3,120})["'`]/.exec(
          cleaned,
        ) ??
        (/\bexport\s*\{[^}]*\bconfig\b[^}]*\}/.test(cleaned)
          ? /\b(?:const|let|var)\s+config\b[^=\r\n]{0,80}=\s*\{[\s\S]{0,600}?\bschedule\s*:\s*["'`]([^"'`\r\n]{3,120})["'`]/.exec(
              cleaned,
            )
          : null);
      const exportedCallMatch =
        /\b(?:export\s+default|(?:module\.)?exports\.handler\s*=|export\s+(?:const|let|var)\s+handler\s*=)\s*schedule\s*\(\s*["'`]([^"'`\r\n]{3,120})["'`]/.exec(
          cleaned,
        );
      const schedule = (exportedConfigMatch?.[1] ?? exportedCallMatch?.[1] ?? "").trim();
      if (schedule) {
        out.push({
          provider: "netlify",
          file: relFile,
          schedule,
          target: name.replace(/\.(?:ts|js|mjs)$/i, ""),
        });
      }
    }
  }

  // 4. GitHub Actions: .github/workflows/*.{yml,yaml}
  const ghDir = path.join(root, ".github");
  const ghWfDir = path.join(ghDir, "workflows");
  if (out.length < MAX_CRON_ENTRIES && isPlainDir(ghDir) && isPlainDir(ghWfDir)) {
    let wfNames: string[] = [];
    try {
      wfNames = fs.readdirSync(ghWfDir).sort();
    } catch {
      wfNames = [];
    }
    for (const name of wfNames) {
      if (out.length >= MAX_CRON_ENTRIES) break;
      if (!/\.(?:yml|yaml)$/i.test(name)) continue;
      const relFile = `.github/workflows/${name}`;
      const text = readSafeText(path.join(ghWfDir, name));
      if (!text) continue;
      const lines = text.split(/\r?\n/);
      let wfTitle = name;
      let inOnBlock = false;
      let onIndent = -1;
      let inScheduleBlock = false;
      let scheduleIndent = -1;
      let blockScalarIndent: number | null = null;
      const wfSchedules: string[] = [];

      const extractFlowCrons = (fragment: string): void => {
        for (const m of fragment.matchAll(
          /\bcron[ \t]*:[ \t]*(?:"([^"\r\n]{3,120})"|'([^'\r\n]{3,120})'|([^#'"}\],\r\n]{3,120}))/g,
        )) {
          const schedule = (m[1] ?? m[2] ?? m[3] ?? "").trim();
          if (schedule) wfSchedules.push(schedule);
        }
      };

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const indent = rawLine.length - rawLine.replace(/^[ \t]+/, "").length;

        if (blockScalarIndent !== null) {
          if (indent > blockScalarIndent) continue;
          blockScalarIndent = null;
        }

        if (indent === 0) {
          const titleMatch = /^name[ \t]*:[ \t]*(?:"([^"\r\n]{1,80})"|'([^'\r\n]{1,80})'|([^#'"\r\n]{1,80}))[ \t]*(?:#.*)?$/.exec(
            rawLine,
          );
          if (titleMatch) {
            const candidate = (titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? "").trim();
            if (candidate) wfTitle = candidate;
          }
          const inlineOnFlow = /^(?:on|"on"|'on')[ \t]*:[ \t]*(\{.*\})[ \t]*(?:#.*)?$/.exec(rawLine);
          if (inlineOnFlow) {
            const schedInFlow = /\b(?:schedule|"schedule"|'schedule')[ \t]*:[ \t]*(\[[^\]]*\])/.exec(inlineOnFlow[1]);
            if (schedInFlow) extractFlowCrons(schedInFlow[1]);
            inOnBlock = false;
            inScheduleBlock = false;
            continue;
          }
          if (/^(?:on|"on"|'on')[ \t]*:(?:[ \t]*(?:#.*)?)?$/.test(rawLine)) {
            inOnBlock = true;
            onIndent = 0;
            inScheduleBlock = false;
            scheduleIndent = -1;
            continue;
          }
          inOnBlock = false;
          inScheduleBlock = false;
        }

        // Detect YAML block scalars (`|`, `>`, `|-`, `>+`, etc.) so embedded scripts/heredocs are skipped.
        if (/:[ \t]*[|>][+-]?[0-9]?[ \t]*(?:#.*)?$/.test(trimmed)) {
          blockScalarIndent = indent;
          continue;
        }

        if (!inOnBlock) continue;
        if (indent <= onIndent) {
          inOnBlock = false;
          inScheduleBlock = false;
          continue;
        }

        if (
          inScheduleBlock &&
          (indent < scheduleIndent || (indent === scheduleIndent && !trimmed.startsWith("-")))
        ) {
          inScheduleBlock = false;
        }

        if (!inScheduleBlock) {
          const flowSched = /^[ \t]+(?:schedule|"schedule"|'schedule')[ \t]*:[ \t]*(\[[^\]]*\])[ \t]*(?:#.*)?$/.exec(
            rawLine,
          );
          if (flowSched) {
            extractFlowCrons(flowSched[1]);
            continue;
          }
          if (/^[ \t]+(?:schedule|"schedule"|'schedule')[ \t]*:(?:[ \t]*(?:#.*)?)?$/.test(rawLine)) {
            inScheduleBlock = true;
            scheduleIndent = indent;
          }
          continue;
        }

        const cronMatch =
          /^[ \t]+-[ \t]+cron[ \t]*:[ \t]*(?:"([^"\r\n]{3,120})"|'([^'\r\n]{3,120})'|([^#'"\r\n]{3,120}))[ \t]*(?:#.*)?$/.exec(
            rawLine,
          );
        if (cronMatch) {
          const schedule = (cronMatch[1] ?? cronMatch[2] ?? cronMatch[3] ?? "").trim();
          if (schedule) wfSchedules.push(schedule);
        }
      }

      for (const schedule of wfSchedules) {
        if (out.length >= MAX_CRON_ENTRIES) break;
        out.push({ provider: "github-actions", file: relFile, schedule, target: wfTitle });
      }
    }
  }

  return out;
}

function extractDiscoveryBullets(root: string, specs: readonly SpecSummary[]): string[] {
  const bullets: string[] = [];
  for (const spec of specs) {
    if (bullets.length >= 5) break;
    const reqPath = path.join(root, ...spec.dir.split("/"), "requirements.md");
    const text = readSafeText(reqPath);
    if (!text) continue;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      const heading = /^##\s+(R\d+[^#\r\n]*)$/.exec(line);
      if (heading?.[1] && !heading[1].includes("[")) {
        const prefix = spec.slug === LEGACY_SPEC_SLUG ? "" : `[${spec.slug}] `;
        bullets.push(`${prefix}${heading[1].trim().slice(0, 140)}`);
        if (bullets.length >= 5) break;
      }
    }
  }
  return bullets;
}

/**
 * Generates a customer/operator handover runbook strictly from non-secret project metadata.
 * Never reads `.env` or secret files, and never writes secret values.
 */
export function generateHandoverRunbook(root: string, lang: "vi" | "en"): HandoverRunbookResult {
  const en = lang === "en";
  let projectName = path.basename(root) || "Vibecode Project";
  let scripts: string[] = [];
  const pkgRaw = readSafeText(path.join(root, "package.json"));
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw) as { name?: unknown; scripts?: Record<string, unknown> };
      if (typeof pkg.name === "string" && pkg.name.trim()) projectName = pkg.name.trim();
      if (pkg.scripts && typeof pkg.scripts === "object") {
        scripts = Object.keys(pkg.scripts).slice(0, 20);
      }
    } catch {
      // Ignore malformed package.json.
    }
  }

  let allSpecs: SpecSummary[] = [];
  try {
    allSpecs = listSpecs(root);
  } catch {
    allSpecs = [];
  }
  const discoveryBullets = extractDiscoveryBullets(root, allSpecs);
  const hasMemory = Boolean(readSafeText(path.join(root, ".vibecode", "memory.md")));
  const crons = extractCrons(root);
  const workflows = listWorkflowSummaries(root);
  let evals: string[] = [];
  try {
    evals = discoverEvalSuites(root);
  } catch {
    evals = [];
  }
  const envNames = collectEnvVarNames(root);

  const lines: string[] = [];
  lines.push(en ? `# Handover Runbook — ${projectName}` : `# Tài liệu bàn giao vận hành — ${projectName}`);
  lines.push("");
  lines.push(
    en
      ? `> Generated locally by Vibecode Studio (${new Date().toISOString().slice(0, 10)}). Secret values are never included.`
      : `> Tạo tự động trên máy bởi Vibecode Studio (${new Date().toISOString().slice(0, 10)}). Tuyệt đối không chứa giá trị khóa bí mật.`,
  );

  lines.push("");
  lines.push(en ? "## 1. Business Discovery & Scope" : "## 1. Khám phá nghiệp vụ & Phạm vi");
  if (discoveryBullets.length > 0) {
    for (const item of discoveryBullets) lines.push(`- ${item}`);
  } else {
    lines.push(
      en
        ? "- [ ] Business objective & target operator workflow confirmed"
        : "- [ ] Xác nhận mục tiêu nghiệp vụ & quy trình vận hành thực tế",
    );
    lines.push(
      en
        ? "- [ ] Data sources, PII boundaries & secret ownership documented"
        : "- [ ] Xác nhận nguồn dữ liệu, ranh giới dữ liệu cá nhân & bên giữ khóa bí mật",
    );
    lines.push(
      en
        ? "- [ ] Fallback & incident rollback contact agreed"
        : "- [ ] Thống nhất phương án dự phòng & đầu mối xử lý sự cố",
    );
  }

  lines.push("");
  lines.push(en ? "## 2. Commands & Scripts" : "## 2. Lệnh chạy & kiểm tra");
  if (scripts.length > 0) {
    for (const s of scripts) lines.push(`- \`npm run ${s}\``);
  } else {
    lines.push(en ? "- Static site / no package.json scripts detected." : "- Dự án tĩnh hoặc chưa có scripts trong package.json.");
  }

  lines.push("");
  lines.push(en ? "## 3. Required Environment Variable Names" : "## 3. Tên biến môi trường cần cấu hình");
  if (envNames.length > 0) {
    for (const name of envNames) lines.push(`- \`${name}\``);
  } else {
    lines.push(en ? "- None detected in `.env.example` or source code." : "- Chưa phát hiện biến môi trường nào trong `.env.example` hay mã nguồn.");
  }

  lines.push("");
  lines.push(en ? "## 4. Specs & Project Memory" : "## 4. Đặc tả & Bộ nhớ dự án");
  if (allSpecs.length > 0) {
    for (const sp of allSpecs) {
      const filesText = sp.parts.map((p) => `\`${sp.dir}/${p}.md\``).join(", ");
      const progressText =
        sp.totalTasks > 0
          ? en
            ? ` (${sp.doneTasks}/${sp.totalTasks} tasks done)`
            : ` (xong ${sp.doneTasks}/${sp.totalTasks} việc)`
          : "";
      const label = sp.slug === LEGACY_SPEC_SLUG ? "default" : sp.slug;
      lines.push(`- **${label}** [${sp.kind}]${progressText}: ${filesText}`);
    }
  } else {
    lines.push(en ? "- No `.vibecode/specs/` files yet." : "- Chưa có tệp đặc tả trong `.vibecode/specs/`.");
  }
  if (hasMemory) lines.push("- `.vibecode/memory.md`");

  lines.push("");
  lines.push(en ? "## 5. Scheduled Cron Jobs" : "## 5. Lịch chạy tự động (Cron Jobs)");
  if (crons.length > 0) {
    for (const c of crons) {
      lines.push(`- **${c.provider}** (\`${c.file}\`): \`${c.schedule}\` → ${c.target}`);
    }
  } else {
    lines.push(
      en
        ? "- No Cloudflare, Vercel, Netlify, or GitHub Actions cron schedules detected."
        : "- Chưa phát hiện lịch chạy Cron trên Cloudflare, Vercel, Netlify hoặc GitHub Actions.",
    );
  }

  lines.push("");
  lines.push(en ? "## 6. n8n Automation Workflows" : "## 6. Quy trình tự động hóa n8n");
  if (workflows.length > 0) {
    for (const w of workflows) lines.push(`- \`${w.file}\` — ${w.name} (${w.nodes} nodes)`);
  } else {
    lines.push(en ? "- No `workflows/*.n8n.json` files." : "- Chưa có tệp quy trình `workflows/*.n8n.json`.");
  }

  lines.push("");
  lines.push(en ? "## 7. AI Eval & Golden Datasets" : "## 7. Bộ kiểm thử AI Eval (Golden Datasets)");
  if (evals.length > 0) {
    for (const e of evals) lines.push(`- \`${e}\``);
  } else {
    lines.push(en ? "- No `.vibecode/evals/` or `promptfooconfig.*` suites yet." : "- Chưa có bộ kiểm thử `.vibecode/evals/` hoặc `promptfooconfig.*`.");
  }

  lines.push("");
  lines.push(en ? "## 8. Pre-Handover Checklist" : "## 8. Danh sách kiểm tra trước khi bàn giao");
  lines.push(en ? "- [ ] Run Secret Scan before deploying" : "- [ ] Chạy quét khóa bí mật trước khi deploy");
  lines.push(en ? "- [ ] Verify all AI Eval suites pass with 0 regressions" : "- [ ] Kiểm tra các bộ AI Eval đạt yêu cầu, không hồi quy");
  lines.push(en ? "- [ ] Configure production environment variables on target host" : "- [ ] Điền giá trị biến môi trường thật trên hạ tầng đích");

  const content = hideSecrets(`${lines.join("\n")}\n`);
  const warnings = scanFilesForLeakedSecrets([{ path: "docs/HANDOVER.md", content }]);
  return { relPath: "docs/HANDOVER.md", content, warnings };
}
