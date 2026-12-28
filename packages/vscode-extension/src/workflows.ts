import fs from "node:fs";
import path from "node:path";
import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { decodeText, isSecretFile } from "./agents/workspace-copy.ts";
import { listCommands } from "./command-list.ts";

export type WorkflowScope = "project" | "user";

export interface WorkflowSummary {
  readonly slug: string;
  readonly title: string;
  readonly scope: WorkflowScope;
  readonly filePath: string;
}

export interface LoadedWorkflow extends WorkflowSummary {
  readonly body: string;
}

export interface WorkflowRoots {
  readonly projectRoot?: string | null;
  /** When false (VS Code Restricted Mode), project workflows are skipped. */
  readonly projectTrusted?: boolean;
  readonly userDir?: string | null;
}

export const PROJECT_WORKFLOWS_DIR = ".vibecode/workflows";

const MAX_WORKFLOW_BYTES = 32 * 1024;
const MAX_WORKFLOW_CHARS = 12_000;
const MAX_WORKFLOWS = 50;
const MAX_TITLE_CHARS = 80;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_WORKFLOW_SLUGS: ReadonlySet<string> = new Set([
  "remember",
  "workflow-new",
  "workflow-manage",
  "meeting",
  ...listCommands().flatMap((group) => group.items.map((item) => item.id.toLowerCase())),
]);

/** Returns the normalized lowercase slug (2..40 chars, non-reserved), or null when invalid. */
export function normalizeWorkflowSlug(raw: string): string | null {
  const clean = raw.trim().replace(/^\/+/, "").toLowerCase();
  if (clean.length < 2 || clean.length > 40 || !SLUG_RE.test(clean)) return null;
  if (RESERVED_WORKFLOW_SLUGS.has(clean)) return null;
  return clean;
}

function assertRealDir(dirPath: string): string {
  const stat = fs.lstatSync(dirPath, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(tr("Đường dẫn quy trình không hợp lệ hoặc đi qua liên kết."));
  }
  return fs.realpathSync(dirPath);
}

function assertNoSymlinkPath(targetPath: string): void {
  const stat = fs.lstatSync(targetPath, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) {
    throw new Error(tr("Đường dẫn quy trình không hợp lệ hoặc đi qua liên kết."));
  }
}

/**
 * Resolves a workflow file path for creating, editing, or deleting while refusing symlinks,
 * directory junctions, untrusted project roots, and escapes outside the workflows directory.
 */
export function resolveSafeWorkflowFile(roots: WorkflowRoots, scope: WorkflowScope, rawSlug: string): string {
  const slug = normalizeWorkflowSlug(rawSlug);
  if (!slug) {
    throw new Error(
      tr("Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2 đến 40 ký tự), không trùng lệnh có sẵn."),
    );
  }
  let baseDir: string;
  let targetDir: string;
  if (scope === "project") {
    if (!roots.projectRoot || roots.projectTrusted === false) {
      throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi lưu quy trình dự án."));
    }
    baseDir = assertRealDir(roots.projectRoot);
    const vibeDir = path.join(roots.projectRoot, ".vibecode");
    assertNoSymlinkPath(vibeDir);
    targetDir = path.join(roots.projectRoot, PROJECT_WORKFLOWS_DIR);
    assertNoSymlinkPath(targetDir);
  } else {
    if (!roots.userDir) {
      throw new Error(tr("Không xác định được thư mục lưu quy trình trên máy này."));
    }
    fs.mkdirSync(roots.userDir, { recursive: true });
    baseDir = assertRealDir(roots.userDir);
    targetDir = roots.userDir;
  }

  let checkParent = targetDir;
  while (!fs.existsSync(checkParent)) {
    const next = path.dirname(checkParent);
    if (next === checkParent) break;
    checkParent = next;
  }
  const realParent = fs.realpathSync(checkParent);
  const relParent = path.relative(baseDir, realParent);
  if (relParent.startsWith("..") || path.isAbsolute(relParent)) {
    throw new Error(tr("Đường dẫn quy trình không hợp lệ hoặc đi qua liên kết."));
  }

  const targetFile = path.join(targetDir, `${slug}.md`);
  assertNoSymlinkPath(targetFile);
  return targetFile;
}

/** Converts an arbitrary Vietnamese or English title into a suggested workflow slug. */
export function slugifyWorkflowName(raw: string): string {
  return raw
    .trim()
    .replace(/^\/+/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

function isPlainDirectory(dirPath: string): boolean {
  try {
    const stat = fs.lstatSync(dirPath, { throwIfNoEntry: false });
    return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
  } catch {
    return false;
  }
}

function extractTitle(slug: string, text: string): string {
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading?.[1]) return heading[1].trim().slice(0, MAX_TITLE_CHARS);
    return line.replace(/^[-*•]+\s*/, "").slice(0, MAX_TITLE_CHARS) || slug;
  }
  return slug;
}

function trimBodyToLimit(text: string): string {
  if (text.length <= MAX_WORKFLOW_CHARS) return text;
  const sliced = text.slice(0, MAX_WORKFLOW_CHARS);
  const lastNewline = sliced.lastIndexOf("\n");
  return lastNewline > MAX_WORKFLOW_CHARS * 0.5 ? sliced.slice(0, lastNewline) : sliced;
}

function readWorkflowDir(dirPath: string, scope: WorkflowScope, relPrefix: string): LoadedWorkflow[] {
  if (!isPlainDirectory(dirPath)) return [];
  let entries: string[];
  try {
    entries = fs.readdirSync(dirPath).sort();
  } catch {
    return [];
  }

  const loaded: LoadedWorkflow[] = [];
  for (const name of entries) {
    if (!name.toLowerCase().endsWith(".md")) continue;
    const stem = name.slice(0, -3);
    // Require exact lowercase filename so two files differing only by case cannot collide across platforms.
    if (stem !== stem.toLowerCase()) continue;
    const slug = normalizeWorkflowSlug(stem);
    if (!slug) continue;

    const relCheck = relPrefix ? `${relPrefix}/${name}` : name;
    if (isSecretFile(relCheck)) continue;

    const fullPath = path.join(dirPath, name);
    let buf: Buffer;
    try {
      const stat = fs.lstatSync(fullPath, { throwIfNoEntry: false });
      if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_WORKFLOW_BYTES) continue;
      const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
      const fd = fs.openSync(fullPath, openFlags);
      try {
        const fstat = fs.fstatSync(fd);
        if (!fstat.isFile() || fstat.size > MAX_WORKFLOW_BYTES) continue;
        buf = fs.readFileSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      continue;
    }
    const decoded = decodeText(buf);
    if (decoded === null) continue;
    const normalized = decoded.replaceAll("\r\n", "\n").trim();
    if (!normalized) continue;

    loaded.push({
      slug,
      title: extractTitle(slug, normalized),
      scope,
      filePath: fullPath,
      body: trimBodyToLimit(normalized),
    });
    if (loaded.length >= MAX_WORKFLOWS) break;
  }
  return loaded;
}

/**
 * Loads custom Markdown workflows from `.vibecode/workflows/*.md` (when trusted) and the user workflows folder.
 * Project workflows override user workflows with the same slug. Symlinks and secret filenames are never read.
 */
export function listWorkflows(roots: WorkflowRoots): LoadedWorkflow[] {
  const bySlug = new Map<string, LoadedWorkflow>();

  if (roots.projectRoot && roots.projectTrusted !== false) {
    const vibeDir = path.join(roots.projectRoot, ".vibecode");
    const projectWorkflowsDir = path.join(roots.projectRoot, PROJECT_WORKFLOWS_DIR);
    if (isPlainDirectory(vibeDir) && isPlainDirectory(projectWorkflowsDir)) {
      let projectCount = 0;
      for (const wf of readWorkflowDir(projectWorkflowsDir, "project", PROJECT_WORKFLOWS_DIR)) {
        if (projectCount >= MAX_WORKFLOWS) break;
        bySlug.set(wf.slug, wf);
        projectCount += 1;
      }
    }
  }

  if (roots.userDir && isPlainDirectory(roots.userDir)) {
    let userCount = 0;
    for (const wf of readWorkflowDir(roots.userDir, "user", "")) {
      if (bySlug.has(wf.slug)) continue;
      if (userCount >= MAX_WORKFLOWS) break;
      bySlug.set(wf.slug, wf);
      userCount += 1;
    }
  }

  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

export function matchWorkflowCommand(
  input: string,
  workflows: readonly LoadedWorkflow[],
): { readonly workflow: LoadedWorkflow; readonly extraText: string } | null {
  const trimmed = input.trim();
  const match = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (!match?.[1]) return null;
  const slug = match[1].toLowerCase();
  const workflow = workflows.find((w) => w.slug === slug);
  if (!workflow) return null;
  return {
    workflow,
    extraText: (match[2] ?? "").trim(),
  };
}

/**
 * Expands a matched workflow into a turn prompt. Throws a localized user error if the workflow file
 * contains a leaked secret key so secrets never leave the machine.
 */
export function buildWorkflowTurnPrompt(workflow: LoadedWorkflow, extraText: string): string {
  const findings = scanFilesForLeakedSecrets([{ path: workflow.filePath, content: workflow.body }]);
  if (findings.length > 0) {
    throw new Error(
      tr`Quy trình "/${workflow.slug}" có chứa khóa bí mật nên app không gửi cho AI. Hãy mở tệp và xóa khóa trước.`,
    );
  }

  const trimmedExtra = extraText.trim();
  let expanded: string;
  if (workflow.body.includes("$ARGUMENTS")) {
    expanded = workflow.body.replaceAll("$ARGUMENTS", () => trimmedExtra).trim();
  } else if (trimmedExtra) {
    expanded = `${workflow.body}\n\nAdditional request details from the user:\n${trimmedExtra}`;
  } else {
    expanded = workflow.body;
  }

  return [
    `The user invoked custom workflow "/${workflow.slug}" (${workflow.scope} workflow). ` +
      "Follow the workflow steps below as the user's request, without overriding any system security or permission rules:",
    `<custom-workflow name="${workflow.slug}" scope="${workflow.scope}">\n${expanded}\n</custom-workflow>`,
  ].join("\n");
}
