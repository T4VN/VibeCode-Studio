import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { detectProjectTasks, tr } from "@vibecode/studio-ui";
import { findBrowser } from "./agents/browser.ts";
import { runProcess } from "./agents/cli-process.ts";
import { snapshotWorkspacePackageJsonFingerprints } from "./agents/harness-tools.ts";
import { scriptsOf } from "./agents/orchestrator.ts";
import { findSite, type SiteSource } from "./agents/site-server.ts";
import {
  runUiCheck,
  uiNotRun,
  type UiCheckReport,
  type UiFinding,
  type UiViewport,
} from "./agents/ui-check.ts";
import { hashContent } from "./agents/workspace-copy.ts";
import { resolveCfCommand } from "./cf-cli.ts";
import { askInTurn } from "./chat-session.ts";
import { sanitizeRelativeWorkspacePath } from "./diff-apply.ts";
import { discoverEvalSuites } from "./evals/eval-runner.ts";
import { readFlows } from "./ui-testing/flow-file.ts";
import { MAX_RAW_CHARS, sanitizeTerminalFailure, type TerminalFailure } from "./terminal-failure.ts";

export const POST_APPLY_STORAGE_KEY = "vibecode.postApplyChecks.v1";
export const POST_APPLY_EVAL_SUITES_KEY = "vibecode.postApplyEvalSuites.v1";
/** The same as checkTimeoutMs of a team. The card has a stop button and the chat stays usable. */
export const POST_APPLY_CHECK_TIMEOUT_MS = 10 * 60_000;

const MAX_SERIALIZED_REPORT_BYTES = 4_096;
const CHECK_RESULTS = new Set<PostApplyCheckItem["result"]>([
  "passed",
  "failed",
  "timeout",
  "not-started",
  "stopped",
]);

/** Stored ONLY in VS Code workspaceState for this local folder, never in workspace files. */
export interface PostApplyConfig {
  readonly commands: readonly string[];
  /** The site as the user approved it, null without UI Check. Another kind or command is asked about again. */
  readonly site: SiteSource | null;
  /** Result of scriptsOf(package.json) at the moment the user approved these checks. */
  readonly approvedScripts: string;
  /** Workspace-wide package.json SHA-256 manifest fingerprint at the moment checks were approved. */
  readonly approvedManifests?: string;
  /** Optional relative paths to .vibecode/evals/* suites to run after applying. */
  readonly evalSuites?: readonly string[];
  /** Runs the tests in `.vibecode/ui-flows` too. The switch "Tự thử lại sau khi sửa" in Studio. */
  readonly flows?: boolean;
}

/** Nothing is chosen, so there is nothing to run. */
export const isEmptyPostApplyConfig = (config: Pick<PostApplyConfig, "commands" | "site" | "evalSuites" | "flows">): boolean =>
  config.commands.length === 0 && config.site === null && !config.evalSuites?.length && !config.flows;

export interface PostApplyCheckItem {
  readonly command: string;
  /** "not-started": the command could not be opened. "stopped": the user or newer changes ended it. */
  readonly result: "passed" | "failed" | "timeout" | "not-started" | "stopped";
}

export interface PostApplyReport {
  /** "ready": approved checks wait for a click. */
  readonly state: "unconfigured" | "ready" | "running" | "done" | "skipped";
  /** Command currently executing when state === "running". */
  readonly activeStep?: string;
  /** Reason when state === "skipped" (e.g. modified package.json scripts not approved). */
  readonly reason?: string;
  readonly checks: readonly PostApplyCheckItem[];
  /**
   * Sanitized via sanitizeTerminalFailure() from the first failing command check ONLY. Not set after a timeout.
   * Never populated from UI Check. Used ONLY if the user clicks "Nhờ AI sửa".
   */
  readonly failure?: TerminalFailure;
  /** Files of this message that a check command itself changed, such as a linter that fixes problems. */
  readonly changedByChecks?: readonly string[];
  /** Shown to the user only; never included in any AI prompt. */
  readonly uiCheck?: UiCheckReport;
  /** Optional summary of AI Eval suites executed after applying. */
  readonly evalSummary?: {
    readonly suites: number;
    readonly passed: number;
    readonly total: number;
    readonly regressions: number;
    readonly p95LatencyMs: number;
    readonly costUsd: number;
  };
  /** Optional sanitized error message when an AI Eval suite threw before completing. */
  readonly evalError?: string;
}

/** Lightweight tag kept on a Team/Autopilot assistant message to prevent duplicate post-apply runs. */
export interface TeamVerifiedStamp {
  /** Commands from TeamOutcome.checks that ran and passed. */
  readonly passedCommands: readonly string[];
  /** True when TeamOutcome.uiCheck ran (status === "passed" || status === "problems"). */
  readonly uiChecked: boolean;
  /** Snapshot of scriptsOf(package.json) in the workspace when the Team/Autopilot run completed. */
  readonly approvedScripts?: string;
  /** Snapshot of findSite(root) in the workspace when the Team/Autopilot run completed. */
  readonly site?: SiteSource | null;
}

export interface RunPostApplyCheckOptions {
  readonly root: string;
  readonly config: PostApplyConfig;
  readonly signal: AbortSignal;
  /** Relative workspace paths applied by the message being checked, to detect files rewritten by checks. */
  readonly appliedFiles?: readonly string[];
  /** Extra pages to visit during UI Check besides "/". */
  readonly pages?: readonly string[];
  /** Live origin from LivePreview when already serving `root`, avoiding a second dev server. */
  readonly existingOrigin?: string | null;
  /** Override browser executable path (defaults to vibecode.agents.browserPath setting). */
  readonly browserPath?: string;
  /** Per-command timeout in ms (defaults to POST_APPLY_CHECK_TIMEOUT_MS). */
  readonly checkTimeoutMs?: number;
  /** Called as activeStep and completed checks advance. */
  readonly onUpdate?: (report: PostApplyReport) => void;
  /** Called when the user approves updated package.json scripts or a changed SiteSource. */
  readonly onApproveConfig?: (updated: PostApplyConfig) => Promise<void> | void;
  /** Optional runner for AI Eval suites configured in config.evalSuites. */
  readonly runEvalSuite?: (
    suiteRelPath: string,
    signal: AbortSignal,
  ) => Promise<{ passed: number; total: number; regressions: number; p95LatencyMs: number; costUsd: number }>;
  /** Runs the tests of the page in the preview that is open. Null when there is none to run. */
  readonly runFlows?: (signal: AbortSignal) => Promise<{ passed: number; total: number; ran: boolean } | null>;
  /** Re-checked right before starting each Eval suite so mid-run deselection or FDE disable takes effect immediately. */
  readonly isEvalSuiteEnabled?: (suiteRelPath: string) => boolean;
}

const isRecord = (val: unknown): val is Record<string, unknown> =>
  typeof val === "object" && val !== null && !Array.isArray(val);

function parseSiteSource(raw: unknown): SiteSource | null | undefined {
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  if (raw.kind === "dev" && typeof raw.command === "string" && raw.command.trim().length > 0) {
    return { kind: "dev", command: raw.command.trim() };
  }
  if (raw.kind === "static" && (raw.dir === undefined || typeof raw.dir === "string")) {
    const dir = typeof raw.dir === "string" ? raw.dir.trim() : "";
    return dir ? { kind: "static", dir } : { kind: "static" };
  }
  return undefined;
}

export function sameSite(a: SiteSource | null, b: SiteSource | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === "dev" && b.kind === "dev"
    ? a.command === b.command
    : (a as { readonly dir?: string }).dir === (b as { readonly dir?: string }).dir;
}

function sanitizeEvalSuiteList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw
    .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    .map((s) => s.trim());
  return list.length > 0 ? list : undefined;
}

export function readPostApplyConfig(state: Pick<vscode.Memento, "get"> | undefined): PostApplyConfig | null {
  const raw = state?.get<unknown>(POST_APPLY_STORAGE_KEY);
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.commands) || !raw.commands.every((c) => typeof c === "string" && c.trim().length > 0)) {
    return null;
  }
  const site = parseSiteSource(raw.site);
  if (site === undefined || typeof raw.approvedScripts !== "string") return null;
  const commands = raw.commands.map((c) => (c as string).trim());
  const evalSuites = sanitizeEvalSuiteList(raw.evalSuites);
  const approvedManifests =
    typeof raw.approvedManifests === "string" ? raw.approvedManifests : undefined;
  const flows = raw.flows === true;
  if (isEmptyPostApplyConfig({ commands, site, evalSuites, flows })) return null;
  return {
    ...(flows ? { flows } : {}),
    commands,
    site,
    approvedScripts: raw.approvedScripts,
    ...(approvedManifests !== undefined ? { approvedManifests } : {}),
    ...(evalSuites && evalSuites.length > 0 ? { evalSuites } : {}),
  };
}

export async function savePostApplyConfig(
  state: Pick<vscode.Memento, "update"> | undefined,
  config: PostApplyConfig | null,
): Promise<void> {
  if (!state) return;
  await state.update(POST_APPLY_EVAL_SUITES_KEY, undefined);
  if (!config || isEmptyPostApplyConfig(config)) {
    await state.update(POST_APPLY_STORAGE_KEY, undefined);
    return;
  }
  const commands = config.commands.map((c) => c.trim()).filter(Boolean);
  const evalSuites =
    config.evalSuites && config.evalSuites.length > 0
      ? config.evalSuites.map((s) => s.trim()).filter(Boolean)
      : undefined;
  const hasEvals = Boolean(evalSuites && evalSuites.length > 0);
  const approvedManifests =
    typeof config.approvedManifests === "string" ? config.approvedManifests : undefined;
  await state.update(POST_APPLY_STORAGE_KEY, {
    commands,
    site: config.site,
    approvedScripts: config.approvedScripts,
    ...(approvedManifests !== undefined ? { approvedManifests } : {}),
    ...(hasEvals ? { evalSuites } : {}),
    ...(config.flows ? { flows: true } : {}),
  });
}

function readPackageJson(dir: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, "package.json"), "utf8");
  } catch {
    return null;
  }
}

function describePackageScripts(packageJson: string | null): string {
  try {
    const parsed = JSON.parse(packageJson ?? "{}") as { scripts?: Record<string, unknown> };
    return Object.entries(parsed.scripts ?? {})
      .map(([name, script]) => `${name}: ${String(script)}`)
      .join("\n");
  } catch {
    return tr("package.json hiện không phải JSON hợp lệ.");
  }
}

const configuredBrowserPath = (): string =>
  vscode.workspace.getConfiguration?.("vibecode")?.get<string>("agents.browserPath") ?? "";

const isUiCheckEnabled = (): boolean =>
  vscode.workspace.getConfiguration?.("vibecode")?.get<boolean>("agents.uiCheck") ?? false;

/**
 * Checks suitable for the real project folder. Never prepends `npm ci` or package installation
 * because the real workspace keeps the user's own `node_modules`.
 */
const SAFE_SCRIPT_CMD = /^(?:npm|pnpm|yarn|bun)\s+run\s+[A-Za-z0-9:._-]+$/i;

export function suggestPostApplyChecks(root: string): { command: string; source: string }[] {
  let names: string[];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  const packageJson = readPackageJson(root) ?? "";
  return detectProjectTasks(
    names.map((name) => ({ path: name, content: name === "package.json" ? packageJson : "" })),
  )
    .filter((t) => /(^|[\s:-])(test|tests|check|typecheck|lint|vet|pytest)( \.\/\.\.\.)?$/i.test(t.command))
    .filter((t) => !/^(?:npm|pnpm|yarn|bun)\s+run\s+/i.test(t.command) || SAFE_SCRIPT_CMD.test(t.command))
    .filter((t) => !/no test specified/.test(t.source))
    .map((t) => ({ command: t.command, source: t.source }));
}

const describeSiteLabel = (site: SiteSource): string =>
  site.kind === "dev" ? site.command : site.dir ? `${site.dir}/index.html` : tr("mở index.html");

export function summarizePostApplyConfig(config: PostApplyConfig | null): string {
  if (!config || isEmptyPostApplyConfig(config)) {
    return tr("Chưa chọn lệnh kiểm tra nào cho dự án này.");
  }
  const parts = [...config.commands];
  if (config.site) {
    parts.push(`UI Check: ${config.site.kind === "dev" ? config.site.command : tr("mở index.html")}`);
  }
  if (config.evalSuites?.length) {
    parts.push(`AI Eval (${config.evalSuites.length})`);
  }
  if (config.flows) parts.push(tr("Kiểm thử trang"));
  return parts.join(", ");
}

/**
 * Lets the user pick which checks run in this project after applying files.
 * Returns `null` when cancelled with Esc; returns an empty `{ commands: [], site: null, approvedScripts }`
 * when the user clears everything and confirms (or when the project has nothing to offer).
 */
export async function pickPostApplyChecks(
  root: string,
  current: PostApplyConfig | null = null,
): Promise<PostApplyConfig | null> {
  // Snapshot before opening the dialog: scripts changed while it is open were not seen by the user.
  const approvedScripts = scriptsOf(readPackageJson(root));
  const rawManifests = snapshotWorkspacePackageJsonFingerprints(root);
  const approvedManifests = rawManifests !== null ? rawManifests : undefined;
  const suggested = suggestPostApplyChecks(root);
  const site = findSite(root);
  const evals = discoverEvalSuites(root);
  const items: { label: string; description: string; picked: boolean; site?: SiteSource; evalPath?: string; flows?: boolean }[] = suggested.map((c) => ({
    label: c.command,
    description: c.source,
    picked: current ? current.commands.includes(c.command) : true,
  }));
  for (const rel of evals) {
    items.push({
      label: `AI Eval: ${rel}`,
      description: tr("Chạy bộ kiểm thử AI cục bộ"),
      picked: current?.evalSuites?.includes(rel) ?? false,
      evalPath: rel,
    });
  }
  if (site) {
    const browser = findBrowser(configuredBrowserPath());
    items.push({
      label: `UI Check: ${site.kind === "dev" ? site.command : tr("mở index.html")}`,
      description: browser ? tr`mở web bằng ${browser.name} ẩn` : tr("chưa thấy Edge hoặc Chrome trên máy"),
      picked: current ? current.site !== null : browser !== null && isUiCheckEnabled(),
      site,
    });
  }
  const flows = readFlows(root).filter((f) => f.flow).length;
  if (flows > 0) items.push({ label: tr("Kiểm thử trang"), description: tr`${flows} kịch bản trong .vibecode/ui-flows`, picked: current?.flows === true, flows: true });
  if (items.length === 0) {
    return {
      commands: [],
      site: null,
      approvedScripts,
      ...(approvedManifests !== undefined ? { approvedManifests } : {}),
    };
  }
  const picked = await askInTurn(() =>
    vscode.window.showQuickPick(items, {
      canPickMany: true,
      ignoreFocusOut: true,
      title: tr("Lệnh kiểm tra kết quả"),
      placeHolder: tr("Các lệnh chạy trên dự án thật của bạn, gồm cả code AI vừa viết. Bỏ chọn lệnh bạn không muốn."),
    }),
  );
  if (!picked) return null;
  const evalSuites = picked.map((p) => p.evalPath).filter((p): p is string => Boolean(p));
  return {
    commands: picked.filter((p) => !p.site && !p.evalPath && !p.flows).map((p) => p.label),
    site: picked.find((p) => p.site)?.site ?? null,
    approvedScripts,
    ...(approvedManifests !== undefined ? { approvedManifests } : {}),
    ...(evalSuites.length > 0 ? { evalSuites } : {}),
    ...(picked.some((p) => p.flows) ? { flows: true } : {}),
  };
}

export function shouldSkipRedundantTeamChecks(
  config: PostApplyConfig,
  stamp: TeamVerifiedStamp | undefined,
  allChangesApplied: boolean,
  live?: { readonly currentScripts: string; readonly currentSite: SiteSource | null },
): { readonly commands: readonly string[]; readonly site: SiteSource | null; readonly skipAll: boolean } {
  if (!stamp || !allChangesApplied) {
    return { commands: [...config.commands], site: config.site, skipAll: false };
  }
  const passed = new Set(stamp.passedCommands);
  const scriptsMatch =
    !live ||
    (stamp.approvedScripts !== undefined &&
      live.currentScripts === stamp.approvedScripts &&
      live.currentScripts === config.approvedScripts);
  const commands = config.commands.filter((cmd) => {
    const canSkip = passed.has(cmd) && (!isPackageManagerCommand(cmd) || scriptsMatch);
    return !canSkip;
  });
  let site = config.site;
  if (config.site && stamp.uiChecked) {
    if (!live) {
      site = null;
    } else {
      const siteMatches =
        stamp.site !== undefined &&
        sameSite(stamp.site, config.site) &&
        sameSite(live.currentSite, config.site);
      const siteScriptsOk = !(config.site.kind === "dev" && isPackageManagerCommand(config.site.command)) || scriptsMatch;
      if (siteMatches && siteScriptsOk) {
        site = null;
      }
    }
  }
  const hasEvals = Boolean(config.evalSuites && config.evalSuites.length > 0);
  return { commands, site, skipAll: commands.length === 0 && site === null && !hasEvals && !config.flows };
}

const isPackageManagerCommand = (command: string): boolean => /^(npm|pnpm|yarn)\s/i.test(command.trim());

function safeHashFile(fullPath: string): string | null {
  try {
    const stat = fs.lstatSync(fullPath);
    return stat.isFile() ? hashContent(fs.readFileSync(fullPath)) : null;
  } catch {
    return null;
  }
}

export async function runPostApplyCheck(opts: RunPostApplyCheckOptions): Promise<PostApplyReport> {
  if (vscode.workspace.isTrusted === false) {
    return {
      state: "skipped",
      reason: tr("Hãy xác nhận tin cậy thư mục này trước khi chạy dự án."),
      checks: [],
    };
  }
  if (opts.signal.aborted) {
    return { state: "done", checks: [] };
  }

  let activeConfig = opts.config;
  const existingOrigin = opts.existingOrigin?.trim() || undefined;
  const rawPkg = readPackageJson(opts.root);
  const currentScripts = scriptsOf(rawPkg);
  const currentSite = activeConfig.site && !existingOrigin ? findSite(opts.root) : activeConfig.site;
  const siteChanged =
    activeConfig.site !== null &&
    !existingOrigin &&
    currentSite !== null &&
    !sameSite(activeConfig.site, currentSite);

  const candidateSite = existingOrigin ? null : currentSite;
  const usesPackageScripts =
    activeConfig.commands.some(isPackageManagerCommand) ||
    Boolean(candidateSite?.kind === "dev" && isPackageManagerCommand(candidateSite.command));

  let skipChangedSite = false;

  const currentManifests = usesPackageScripts ? snapshotWorkspacePackageJsonFingerprints(opts.root) : null;
  const manifestsDrifted =
    usesPackageScripts &&
    typeof activeConfig.approvedManifests === "string" &&
    (currentManifests === null || currentManifests !== activeConfig.approvedManifests);

  if (usesPackageScripts && (currentScripts !== activeConfig.approvedScripts || manifestsDrifted)) {
    const preDialogManifests = snapshotWorkspacePackageJsonFingerprints(opts.root);
    const commandsToShow = [
      ...activeConfig.commands,
      ...(!existingOrigin && candidateSite?.kind === "dev" ? [candidateSite.command] : []),
    ];
    const approveBtn = tr("Chạy và lưu duyệt");
    const skipBtn = tr("Bỏ qua lần này");
    const answer = await askInTurn(() =>
      vscode.window.showWarningMessage(
        tr("Lệnh trong package.json đã thay đổi kể từ lần bạn duyệt. Vẫn chạy kiểm tra?"),
        { modal: true, detail: `${commandsToShow.join("\n")}\n\n${describePackageScripts(rawPkg)}` },
        approveBtn,
        skipBtn,
      ),
    );
    if (opts.signal.aborted) return { state: "done", checks: [] };
    if (answer !== approveBtn) {
      return {
        state: "skipped",
        reason: tr("Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi."),
        checks: [],
      };
    }
    const postDialogManifests = snapshotWorkspacePackageJsonFingerprints(opts.root);
    if (
      scriptsOf(readPackageJson(opts.root)) !== currentScripts ||
      preDialogManifests === null ||
      postDialogManifests === null ||
      postDialogManifests !== preDialogManifests
    ) {
      return {
        state: "skipped",
        reason: tr("Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi."),
        checks: [],
      };
    }
    activeConfig = {
      ...activeConfig,
      approvedScripts: currentScripts,
      approvedManifests: preDialogManifests,
      ...(siteChanged && currentSite ? { site: currentSite } : {}),
    };
    await opts.onApproveConfig?.(activeConfig);
  } else if (siteChanged && currentSite) {
    const approveBtn = tr("Chạy và lưu duyệt");
    const skipBtn = tr("Bỏ qua lần này");
    const answer = await askInTurn(() =>
      vscode.window.showWarningMessage(
        tr("Trang web hoặc lệnh mở trang đã khác lần bạn duyệt. Vẫn mở?"),
        { modal: true, detail: describeSiteLabel(currentSite) },
        approveBtn,
        skipBtn,
      ),
    );
    if (opts.signal.aborted) return { state: "done", checks: [] };
    if (answer === approveBtn) {
      activeConfig = { ...activeConfig, site: currentSite };
      await opts.onApproveConfig?.(activeConfig);
    } else if (activeConfig.commands.length === 0) {
      return {
        state: "skipped",
        reason: tr("Đã dừng kiểm tra."),
        checks: [],
      };
    } else {
      skipChangedSite = true;
    }
  }

  const trackedFiles = [
    ...new Set(
      (opts.appliedFiles ?? [])
        .map((file) => sanitizeRelativeWorkspacePath(file))
        .filter((file): file is string => file !== null),
    ),
  ];
  const beforeHashes = new Map<string, string | null>(
    trackedFiles.map((rel) => [rel, safeHashFile(path.join(opts.root, rel))]),
  );

  const timeoutMs = opts.checkTimeoutMs ?? POST_APPLY_CHECK_TIMEOUT_MS;
  const completed: PostApplyCheckItem[] = [];
  let failure: TerminalFailure | undefined;

  for (const command of activeConfig.commands) {
    if (opts.signal.aborted) {
      completed.push({ command, result: "stopped" });
      break;
    }
    if (isPackageManagerCommand(command)) {
      const latestPkg = readPackageJson(opts.root);
      const latestScripts = scriptsOf(latestPkg);
      const latestManifests = snapshotWorkspacePackageJsonFingerprints(opts.root);
      const stepManifestsDrifted =
        typeof activeConfig.approvedManifests === "string" &&
        (latestManifests === null || latestManifests !== activeConfig.approvedManifests);
      if (latestScripts !== activeConfig.approvedScripts || stepManifestsDrifted) {
        const preDialogManifests = latestManifests;
        const approveBtn = tr("Chạy và lưu duyệt");
        const skipBtn = tr("Bỏ qua lần này");
        const answer = await askInTurn(() =>
          vscode.window.showWarningMessage(
            tr("Lệnh trong package.json đã thay đổi kể từ lần bạn duyệt. Vẫn chạy kiểm tra?"),
            { modal: true, detail: `${command}\n\n${describePackageScripts(latestPkg)}` },
            approveBtn,
            skipBtn,
          ),
        );
        if (opts.signal.aborted) {
          completed.push({ command, result: "stopped" });
          break;
        }
        if (answer !== approveBtn) {
          completed.push({ command, result: "not-started" });
          break;
        }
        const postDialogManifests = snapshotWorkspacePackageJsonFingerprints(opts.root);
        if (
          scriptsOf(readPackageJson(opts.root)) !== latestScripts ||
          preDialogManifests === null ||
          postDialogManifests === null ||
          postDialogManifests !== preDialogManifests
        ) {
          completed.push({ command, result: "not-started" });
          break;
        }
        activeConfig = {
          ...activeConfig,
          approvedScripts: latestScripts,
          approvedManifests: preDialogManifests,
        };
        await opts.onApproveConfig?.(activeConfig);
      }
    }
    opts.onUpdate?.({ state: "running", activeStep: command, checks: [...completed] });
    const cf = command.trim().startsWith("cf ") ? resolveCfCommand({ dir: opts.root, root: opts.root }) : null;
    if (cf?.source === "missing") {
      completed.push({ command, result: "not-started" });
      break;
    }
    let rawOutput = "";
    const append = (chunk: string): void => {
      rawOutput = (rawOutput + chunk).slice(-MAX_RAW_CHARS);
    };
    const ended = await runProcess({
      command,
      args: [],
      shell: true,
      cwd: opts.root,
      env: cf?.env,
      timeoutMs,
      signal: opts.signal,
      onStdout: append,
      onStderr: append,
    });
    if (ended.ending === "exit" && ended.exitCode === 0) {
      completed.push({ command, result: "passed" });
      continue;
    }
    if (ended.ending === "cancelled" || opts.signal.aborted) {
      completed.push({ command, result: "stopped" });
      break;
    }
    if (ended.ending === "timeout") {
      completed.push({ command, result: "timeout" });
      break;
    }
    if (ended.ending === "spawn-error" || ended.exitCode === null) {
      completed.push({ command, result: "not-started" });
      break;
    }
    completed.push({ command, result: "failed" });
    failure = sanitizeTerminalFailure({ command, exitCode: ended.exitCode, output: rawOutput }) ?? undefined;
    break;
  }

  const changedByChecks = trackedFiles.filter(
    (rel) => safeHashFile(path.join(opts.root, rel)) !== beforeHashes.get(rel),
  );

  let uiCheck: UiCheckReport | undefined;
  const allCommandsPassed =
    completed.length === activeConfig.commands.length && completed.every((item) => item.result === "passed");

  if (allCommandsPassed && !opts.signal.aborted && activeConfig.site && !skipChangedSite) {
    opts.onUpdate?.({ state: "running", activeStep: "UI Check", checks: [...completed] });
    const browserPath = opts.browserPath ?? configuredBrowserPath();
    const onProgress = (line: string): void => {
      opts.onUpdate?.({ state: "running", activeStep: line, checks: [...completed] });
    };
    if (existingOrigin) {
      uiCheck = await runUiCheck({
        dir: opts.root,
        site: activeConfig.site,
        existingOrigin,
        targetLabel: "project",
        pages: opts.pages ?? [],
        browserPath,
        signal: opts.signal,
        onProgress,
      });
    } else {
      const liveSite = findSite(opts.root);
      if (!liveSite) {
        uiCheck = uiNotRun(tr("Không còn trang nào để mở trong kết quả."));
      } else {
        let launchSite: SiteSource | null = liveSite;
        const driftedSite = !sameSite(activeConfig.site, liveSite);
        const latestPkg = liveSite.kind === "dev" && isPackageManagerCommand(liveSite.command) ? readPackageJson(opts.root) : null;
        const latestScripts = latestPkg !== null ? scriptsOf(latestPkg) : activeConfig.approvedScripts;
        const driftedScripts = latestPkg !== null && latestScripts !== activeConfig.approvedScripts;
        if (driftedSite || driftedScripts) {
          const approveBtn = tr("Chạy và lưu duyệt");
          const skipBtn = tr("Bỏ qua lần này");
          const detailLines = [describeSiteLabel(liveSite)];
          if (driftedScripts && latestPkg !== null) detailLines.push("", describePackageScripts(latestPkg));
          const answer = await askInTurn(() =>
            vscode.window.showWarningMessage(
              driftedScripts
                ? tr("Lệnh trong package.json đã thay đổi kể từ lần bạn duyệt. Vẫn chạy kiểm tra?")
                : tr("Trang web hoặc lệnh mở trang đã khác lần bạn duyệt. Vẫn mở?"),
              { modal: true, detail: detailLines.join("\n") },
              approveBtn,
              skipBtn,
            ),
          );
          if (opts.signal.aborted) {
            launchSite = null;
            uiCheck = uiNotRun(tr("Đã dừng kiểm tra."));
          } else if (answer === approveBtn) {
            activeConfig = {
              ...activeConfig,
              site: liveSite,
              ...(driftedScripts ? { approvedScripts: latestScripts } : {}),
            };
            await opts.onApproveConfig?.(activeConfig);
          } else {
            launchSite = null;
            uiCheck = uiNotRun(tr("Đã bỏ qua mở trang vì trang web đã thay đổi."));
          }
        }
        if (launchSite) {
          const cf =
            launchSite.kind === "dev" && launchSite.command.startsWith("cf ")
              ? resolveCfCommand({ dir: opts.root, root: opts.root })
              : null;
          if (cf?.source === "missing") {
            uiCheck = uiNotRun(tr("Chưa có lệnh cf của Cloudflare để mở trang."));
          } else {
            uiCheck = await runUiCheck({
              dir: opts.root,
              site: launchSite,
              env: cf?.env,
              targetLabel: "project",
              pages: opts.pages ?? [],
              browserPath,
              signal: opts.signal,
              onProgress,
            });
          }
        }
      }
    }
  }

  if (allCommandsPassed && !opts.signal.aborted && activeConfig.flows && opts.runFlows) {
    const label = tr("Kiểm thử trang");
    opts.onUpdate?.({ state: "running", activeStep: label, checks: [...completed] });
    const done = await opts.runFlows(opts.signal);
    if (done) {
      completed.push({
        command: done.ran ? tr`${label} (đạt ${done.passed}/${done.total})` : label,
        result: opts.signal.aborted ? "stopped" : !done.ran ? "not-started" : done.passed === done.total ? "passed" : "failed",
      });
    }
  }

  let evalSummary: PostApplyReport["evalSummary"];
  let evalError: string | undefined;
  if (allCommandsPassed && !opts.signal.aborted && activeConfig.evalSuites?.length && opts.runEvalSuite) {
    let suites = 0;
    let passed = 0;
    let total = 0;
    let regressions = 0;
    let p95LatencyMs = 0;
    let costUsd = 0;
    for (const suiteRel of activeConfig.evalSuites) {
      if (opts.signal.aborted) {
        completed.push({ command: `AI Eval: ${suiteRel}`, result: "stopped" });
        break;
      }
      if (opts.isEvalSuiteEnabled && !opts.isEvalSuiteEnabled(suiteRel)) {
        completed.push({ command: `AI Eval: ${suiteRel}`, result: "stopped" });
        continue;
      }
      opts.onUpdate?.({ state: "running", activeStep: `AI Eval: ${suiteRel}`, checks: [...completed] });
      try {
        const res = await opts.runEvalSuite(suiteRel, opts.signal);
        suites++;
        passed += res.passed;
        total += res.total;
        regressions += res.regressions;
        p95LatencyMs = Math.max(p95LatencyMs, res.p95LatencyMs);
        costUsd += res.costUsd;
        const suitePassed = res.total > 0 && res.passed === res.total;
        completed.push({
          command: `AI Eval: ${suiteRel}`,
          result: suitePassed ? "passed" : "failed",
        });
      } catch (err) {
        const aborted = opts.signal.aborted || (err instanceof Error && err.name === "AbortError");
        completed.push({
          command: `AI Eval: ${suiteRel}`,
          result: aborted ? "stopped" : "failed",
        });
        if (aborted) break;
        const rawMsg = (err instanceof Error ? err.message : String(err)).trim();
        const safePreview = sanitizeTerminalFailure({ command: `AI Eval: ${suiteRel}`, exitCode: 1, output: rawMsg })?.preview ?? rawMsg.slice(0, 200);
        if (safePreview && !evalError) {
          evalError = `${suiteRel}: ${safePreview}`;
        }
      }
    }
    if (suites > 0) {
      evalSummary = { suites, passed, total, regressions, p95LatencyMs, costUsd };
    }
  }

  return {
    state: "done",
    checks: completed,
    ...(failure ? { failure } : {}),
    ...(changedByChecks.length > 0 ? { changedByChecks } : {}),
    ...(uiCheck ? { uiCheck } : {}),
    ...(evalSummary ? { evalSummary } : {}),
    ...(evalError ? { evalError } : {}),
  };
}

function selectChecksWithinLimit(checks: readonly PostApplyCheckItem[], limit: number): PostApplyCheckItem[] {
  if (checks.length <= limit) return [...checks];
  const rank = (result: PostApplyCheckItem["result"]): number => {
    if (result === "failed" || result === "timeout" || result === "stopped") return 0;
    if (result === "not-started") return 1;
    return 2;
  };
  const indices = checks.map((_, idx) => idx);
  indices.sort((a, b) => rank(checks[a].result) - rank(checks[b].result) || a - b);
  const chosen = indices.slice(0, limit).sort((a, b) => a - b);
  return chosen.map((idx) => checks[idx]);
}

function clampReport(report: PostApplyReport, maxOutputChars: number, maxFindings: number): PostApplyReport {
  const checks = selectChecksWithinLimit(report.checks, 20).map((item) => ({
    command: item.command.slice(0, 240),
    result: item.result,
  }));
  const failure: TerminalFailure | undefined = report.failure
    ? {
        id: report.failure.id.slice(0, 80),
        command: report.failure.command.slice(0, 240),
        exitCode: report.failure.exitCode,
        preview: report.failure.preview.slice(0, 200),
        output: report.failure.output.slice(-maxOutputChars),
      }
    : undefined;
  const changedByChecks = report.changedByChecks?.slice(0, 20).map((file) => file.slice(0, 200));
  const uiCheck: UiCheckReport | undefined = report.uiCheck
    ? {
        status: report.uiCheck.status,
        ...(report.uiCheck.reason ? { reason: report.uiCheck.reason.slice(0, 300) } : {}),
        ...(report.uiCheck.browser ? { browser: report.uiCheck.browser.slice(0, 80) } : {}),
        pages: report.uiCheck.pages.slice(0, 12).map((p) => p.slice(0, 120)),
        skipped: report.uiCheck.skipped.slice(0, 12).map((p) => p.slice(0, 120)),
        findings: report.uiCheck.findings.slice(0, maxFindings).map((f) => ({
          level: f.level,
          page: f.page.slice(0, 120),
          viewport: f.viewport,
          message: f.message.slice(0, 240),
        })),
      }
    : undefined;
  return {
    state: report.state,
    ...(report.reason ? { reason: report.reason.slice(0, 300) } : {}),
    checks,
    ...(failure ? { failure } : {}),
    ...(changedByChecks && changedByChecks.length > 0 ? { changedByChecks } : {}),
    ...(uiCheck ? { uiCheck } : {}),
    ...(report.evalSummary ? { evalSummary: report.evalSummary } : {}),
    ...(report.evalError ? { evalError: report.evalError.slice(0, 240) } : {}),
  };
}

/** Only completed ("done" or "skipped") reports are persisted to chat history, capped <= 4 KB. */
export function serializePostApplyReport(report: PostApplyReport | undefined): PostApplyReport | undefined {
  if (!report || (report.state !== "done" && report.state !== "skipped")) return undefined;
  for (const [maxOutput, maxFindings] of [
    [1_800, 12],
    [800, 6],
    [250, 3],
    [0, 0],
  ] as const) {
    const candidate = clampReport(report, maxOutput, maxFindings);
    if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= MAX_SERIALIZED_REPORT_BYTES) {
      return candidate;
    }
  }
  const compactFallback: PostApplyReport = {
    state: report.state,
    ...(report.reason ? { reason: report.reason.slice(0, 160) } : {}),
    checks: selectChecksWithinLimit(report.checks, 8).map((c) => ({ command: c.command.slice(0, 100), result: c.result })),
    ...(report.failure
      ? {
          failure: {
            id: report.failure.id.slice(0, 64),
            command: report.failure.command.slice(0, 100),
            exitCode: report.failure.exitCode,
            preview: report.failure.preview.slice(0, 160),
            output: "",
          },
        }
      : {}),
    ...(report.uiCheck
      ? {
          uiCheck: {
            status: report.uiCheck.status,
            ...(report.uiCheck.reason ? { reason: report.uiCheck.reason.slice(0, 120) } : {}),
            pages: [],
            skipped: [],
            findings: [],
          },
        }
      : {}),
    ...(report.evalSummary ? { evalSummary: report.evalSummary } : {}),
    ...(report.evalError ? { evalError: report.evalError.slice(0, 160) } : {}),
  };
  if (Buffer.byteLength(JSON.stringify(compactFallback), "utf8") <= MAX_SERIALIZED_REPORT_BYTES) {
    return compactFallback;
  }
  return {
    state: report.state,
    ...(report.reason ? { reason: report.reason.slice(0, 120) } : {}),
    checks: selectChecksWithinLimit(report.checks, 6).map((c) => ({ command: c.command.slice(0, 80), result: c.result })),
    ...(report.failure
      ? {
          failure: {
            id: report.failure.id.slice(0, 40),
            command: report.failure.command.slice(0, 80),
            exitCode: report.failure.exitCode,
            preview: report.failure.preview.slice(0, 80),
            output: "",
          },
        }
      : {}),
    ...(report.uiCheck ? { uiCheck: { status: report.uiCheck.status, pages: [], skipped: [], findings: [] } } : {}),
    ...(report.evalSummary ? { evalSummary: report.evalSummary } : {}),
    ...(report.evalError ? { evalError: report.evalError.slice(0, 120) } : {}),
  };
}

function parseUiFinding(raw: unknown): UiFinding | null {
  if (!isRecord(raw)) return null;
  const level = raw.level === "must-fix" || raw.level === "note" ? raw.level : null;
  const viewport: UiViewport | "both" | null =
    raw.viewport === "mobile" || raw.viewport === "desktop" || raw.viewport === "both" ? raw.viewport : null;
  if (!level || !viewport || typeof raw.page !== "string" || typeof raw.message !== "string") return null;
  return { level, page: raw.page, viewport, message: raw.message };
}

function parseUiCheckReport(raw: unknown): UiCheckReport | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.status !== "passed" && raw.status !== "problems" && raw.status !== "not-run") return undefined;
  if (!Array.isArray(raw.pages) || !Array.isArray(raw.skipped) || !Array.isArray(raw.findings)) return undefined;
  const findings: UiFinding[] = [];
  for (const item of raw.findings) {
    const parsed = parseUiFinding(item);
    if (parsed) findings.push(parsed);
  }
  return {
    status: raw.status,
    ...(typeof raw.reason === "string" && raw.reason ? { reason: raw.reason } : {}),
    ...(typeof raw.browser === "string" && raw.browser ? { browser: raw.browser } : {}),
    pages: raw.pages.filter((p): p is string => typeof p === "string"),
    skipped: raw.skipped.filter((p): p is string => typeof p === "string"),
    findings,
  };
}

function parseTerminalFailure(raw: unknown): TerminalFailure | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.id !== "string" ||
    typeof raw.command !== "string" ||
    (raw.exitCode !== null && typeof raw.exitCode !== "number") ||
    typeof raw.preview !== "string" ||
    typeof raw.output !== "string"
  ) {
    return undefined;
  }
  return {
    id: raw.id,
    command: raw.command,
    exitCode: raw.exitCode,
    preview: raw.preview,
    output: raw.output,
  };
}

export function parsePostApplyReport(raw: unknown): PostApplyReport | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.state !== "done" && raw.state !== "skipped") return undefined;
  if (!Array.isArray(raw.checks)) return undefined;
  const checks: PostApplyCheckItem[] = [];
  for (const item of raw.checks) {
    if (!isRecord(item) || typeof item.command !== "string" || typeof item.result !== "string") return undefined;
    if (!CHECK_RESULTS.has(item.result as PostApplyCheckItem["result"])) return undefined;
    checks.push({ command: item.command, result: item.result as PostApplyCheckItem["result"] });
  }
  const failure = raw.failure !== undefined ? parseTerminalFailure(raw.failure) : undefined;
  const uiCheck = raw.uiCheck !== undefined ? parseUiCheckReport(raw.uiCheck) : undefined;
  const changedByChecks = Array.isArray(raw.changedByChecks)
    ? raw.changedByChecks.filter((f): f is string => typeof f === "string")
    : undefined;
  const evalSummary =
    isRecord(raw.evalSummary) &&
    typeof raw.evalSummary.suites === "number" &&
    typeof raw.evalSummary.passed === "number" &&
    typeof raw.evalSummary.total === "number" &&
    typeof raw.evalSummary.regressions === "number" &&
    typeof raw.evalSummary.p95LatencyMs === "number" &&
    typeof raw.evalSummary.costUsd === "number"
      ? {
          suites: raw.evalSummary.suites,
          passed: raw.evalSummary.passed,
          total: raw.evalSummary.total,
          regressions: raw.evalSummary.regressions,
          p95LatencyMs: raw.evalSummary.p95LatencyMs,
          costUsd: raw.evalSummary.costUsd,
        }
      : undefined;
  return {
    state: raw.state,
    ...(typeof raw.reason === "string" && raw.reason ? { reason: raw.reason } : {}),
    checks,
    ...(failure ? { failure } : {}),
    ...(changedByChecks && changedByChecks.length > 0 ? { changedByChecks } : {}),
    ...(uiCheck ? { uiCheck } : {}),
    ...(evalSummary ? { evalSummary } : {}),
    ...(typeof raw.evalError === "string" && raw.evalError ? { evalError: raw.evalError } : {}),
  };
}
