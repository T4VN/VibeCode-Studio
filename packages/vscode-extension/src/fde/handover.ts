import fs from "node:fs";
import path from "node:path";
import { hideSecrets, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { isSecretFile } from "../agents/workspace-copy.ts";
import { discoverEvalSuites } from "../evals/eval-runner.ts";

export interface HandoverRunbookResult {
  readonly relPath: "docs/handover-runbook.md";
  readonly content: string;
  readonly warnings: readonly string[];
}

function readSafeText(fullPath: string): string | null {
  try {
    const stat = fs.lstatSync(fullPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 512 * 1024) return null;
    return fs.readFileSync(fullPath, "utf8");
  } catch {
    return null;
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
    if (!fs.lstatSync(wfDir).isDirectory()) return out;
    for (const name of fs.readdirSync(wfDir)) {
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

  const specs = ["requirements.md", "design.md", "tasks.md"].filter((f) =>
    Boolean(readSafeText(path.join(root, ".vibecode", "specs", f))),
  );
  const hasMemory = Boolean(readSafeText(path.join(root, ".vibecode", "memory.md")));
  const workflows = listWorkflowSummaries(root);
  const evals = discoverEvalSuites(root);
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
  lines.push(en ? "## 1. Commands & Scripts" : "## 1. Lệnh chạy & kiểm tra");
  if (scripts.length > 0) {
    for (const s of scripts) lines.push(`- \`npm run ${s}\``);
  } else {
    lines.push(en ? "- Static site / no package.json scripts detected." : "- Dự án tĩnh hoặc chưa có scripts trong package.json.");
  }

  lines.push("");
  lines.push(en ? "## 2. Required Environment Variable Names" : "## 2. Tên biến môi trường cần cấu hình");
  if (envNames.length > 0) {
    for (const name of envNames) lines.push(`- \`${name}\``);
  } else {
    lines.push(en ? "- None detected in `.env.example` or source code." : "- Chưa phát hiện biến môi trường nào trong `.env.example` hay mã nguồn.");
  }

  lines.push("");
  lines.push(en ? "## 3. Specs & Project Memory" : "## 3. Đặc tả & Bộ nhớ dự án");
  if (specs.length > 0) {
    for (const s of specs) lines.push(`- \`.vibecode/specs/${s}\``);
  } else {
    lines.push(en ? "- No `.vibecode/specs/` files yet." : "- Chưa có tệp đặc tả trong `.vibecode/specs/`.");
  }
  if (hasMemory) lines.push("- `.vibecode/memory.md`");

  lines.push("");
  lines.push(en ? "## 4. n8n Automation Workflows" : "## 4. Quy trình tự động hóa n8n");
  if (workflows.length > 0) {
    for (const w of workflows) lines.push(`- \`${w.file}\` — ${w.name} (${w.nodes} nodes)`);
  } else {
    lines.push(en ? "- No `workflows/*.n8n.json` files." : "- Chưa có tệp quy trình `workflows/*.n8n.json`.");
  }

  lines.push("");
  lines.push(en ? "## 5. AI Eval & Golden Datasets" : "## 5. Bộ kiểm thử AI Eval (Golden Datasets)");
  if (evals.length > 0) {
    for (const e of evals) lines.push(`- \`${e}\``);
  } else {
    lines.push(en ? "- No `.vibecode/evals/` or `promptfooconfig.*` suites yet." : "- Chưa có bộ kiểm thử `.vibecode/evals/` hoặc `promptfooconfig.*`.");
  }

  lines.push("");
  lines.push(en ? "## 6. Pre-Handover Checklist" : "## 6. Danh sách kiểm tra trước khi bàn giao");
  lines.push(en ? "- [ ] Run Secret Scan before deploying" : "- [ ] Chạy quét khóa bí mật trước khi deploy");
  lines.push(en ? "- [ ] Verify all AI Eval suites pass with 0 regressions" : "- [ ] Kiểm tra các bộ AI Eval đạt yêu cầu, không hồi quy");
  lines.push(en ? "- [ ] Configure production environment variables on target host" : "- [ ] Điền giá trị biến môi trường thật trên hạ tầng đích");

  const content = hideSecrets(`${lines.join("\n")}\n`);
  const warnings = scanFilesForLeakedSecrets([{ path: "docs/handover-runbook.md", content }]);
  return { relPath: "docs/handover-runbook.md", content, warnings };
}
