import fs from "node:fs";
import path from "node:path";
import { runProcess } from "./agents/cli-process.ts";
import { scriptsOf } from "./agents/orchestrator.ts";
import { decodeText, isSecretFile, matchGlobPattern, normalizeRelPath } from "./agents/workspace-copy.ts";
import { normalizeWorkflowSlug } from "./workflows.ts";
import { MAX_RAW_CHARS, sanitizeTerminalFailure, type TerminalFailure } from "./terminal-failure.ts";

export const HOOKS_FILE_PATH = ".vibecode/hooks.json";
export const APPROVED_HOOK_COMMANDS_KEY = "vibecode.approvedHookCommands.v1";

const MAX_HOOKS_FILE_BYTES = 64 * 1024;
const MAX_HOOKS = 20;
const MAX_COMMANDS_PER_HOOK = 5;
const MAX_COMMAND_CHARS = 240;
const MAX_PROMPT_CHARS = 2_000;
const MIN_DEBOUNCE_MS = 500;
const DEFAULT_DEBOUNCE_MS = 1_500;
const MIN_CHECK_COOLDOWN_MS = 2_000;
const DEFAULT_CHECK_COOLDOWN_MS = 5_000;
const MIN_PROMPT_COOLDOWN_MS = 15_000;
const DEFAULT_HOOK_TIMEOUT_MS = 5 * 60_000;

export type HookEventType = "onSave" | "onTaskDone" | "onBeforeCommit";

export type HookAction =
  | {
      readonly kind: "check";
      readonly commands: readonly string[];
    }
  | {
      readonly kind: "prompt";
      readonly prompt?: string;
      readonly workflowSlug?: string;
    };

export interface LocalHookRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly event: HookEventType;
  readonly glob?: string;
  readonly debounceMs: number;
  readonly cooldownMs: number;
  readonly action: HookAction;
}

export interface ApprovedHookCommandsRecord {
  readonly commands: readonly string[];
  readonly approvedScripts: string;
}

export interface HookNoticeState {
  readonly hookId: string;
  readonly hookName: string;
  readonly event: HookEventType;
  readonly status: "running" | "passed" | "failed" | "prompt-ready";
  readonly activeCommand?: string;
  readonly failure?: TerminalFailure;
  readonly pendingPrompt?: {
    readonly text?: string;
    readonly workflowSlug?: string;
    readonly filePath?: string;
  };
}

export interface HookApprovalPrompt {
  readonly hookId: string;
  readonly hookName: string;
  readonly commands: readonly string[];
  readonly currentScripts: string;
  readonly scriptsDrifted: boolean;
}

export interface HookCheckOutcome {
  readonly ran: boolean;
  readonly passed: boolean;
  readonly failure?: TerminalFailure;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const HOOK_EVENTS = new Set<HookEventType>(["onSave", "onTaskDone", "onBeforeCommit"]);
const HOOK_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Matches a workspace-relative file path against a Hook `glob` in linear time (`0` dynamic RegExp ReDoS),
 * always rejecting secret files, `.git/`, `node_modules/`, and `.vibecode/hooks.json` itself.
 */
export function matchesHookGlob(relPath: string, globPattern = "**/*"): boolean {
  const clean = normalizeRelPath(relPath);
  if (!clean || clean.startsWith("../") || clean === "..") return false;
  if (isSecretFile(relPath) || isSecretFile(clean)) return false;
  const lower = clean.toLowerCase();
  if (
    lower === HOOKS_FILE_PATH ||
    lower.startsWith(".git/") ||
    lower.includes("/.git/") ||
    lower.startsWith("node_modules/") ||
    lower.includes("/node_modules/")
  ) {
    return false;
  }
  return matchGlobPattern(clean, globPattern);
}

/** Parses and validates `.vibecode/hooks.json` content without executing or trusting malformed rules. */
export function parseHooksConfig(rawJson: string): {
  readonly hooks: readonly LocalHookRule[];
  readonly warnings: readonly string[];
} {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ""));
  } catch {
    return { hooks: [], warnings: ["Invalid JSON in .vibecode/hooks.json"] };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.hooks)) {
    return { hooks: [], warnings: ["Missing hooks array in .vibecode/hooks.json"] };
  }

  const seenIds = new Set<string>();
  const hooks: LocalHookRule[] = [];

  for (const [idx, raw] of parsed.hooks.entries()) {
    if (hooks.length >= MAX_HOOKS) {
      warnings.push(`Capped at ${MAX_HOOKS} hooks.`);
      break;
    }
    if (!isRecord(raw)) {
      warnings.push(`Hook #${idx + 1} is not an object.`);
      continue;
    }
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!HOOK_ID_RE.test(id) || seenIds.has(id)) {
      warnings.push(`Hook #${idx + 1} has an invalid or duplicate id.`);
      continue;
    }
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : id;
    const event = raw.event;
    if (typeof event !== "string" || !HOOK_EVENTS.has(event as HookEventType)) {
      warnings.push(`Hook "${id}" uses an unsupported event.`);
      continue;
    }
    const enabled = raw.enabled !== false;
    const glob =
      event === "onSave" && typeof raw.glob === "string" && raw.glob.trim()
        ? raw.glob.trim().slice(0, 160)
        : undefined;

    if (!isRecord(raw.action)) {
      warnings.push(`Hook "${id}" is missing an action object.`);
      continue;
    }
    let action: HookAction | null = null;
    if (raw.action.kind === "check") {
      if (!Array.isArray(raw.action.commands)) {
        warnings.push(`Hook "${id}" check action needs a commands array.`);
        continue;
      }
      const commands = raw.action.commands
        .filter((c): c is string => typeof c === "string")
        .map((c) => c.trim())
        .filter((c) => c.length > 0 && c.length <= MAX_COMMAND_CHARS && !/[\r\n]/.test(c))
        .slice(0, MAX_COMMANDS_PER_HOOK);
      if (commands.length === 0) {
        warnings.push(`Hook "${id}" has no valid check commands.`);
        continue;
      }
      action = { kind: "check", commands };
    } else if (raw.action.kind === "prompt") {
      const prompt =
        typeof raw.action.prompt === "string" && raw.action.prompt.trim()
          ? raw.action.prompt.trim().slice(0, MAX_PROMPT_CHARS)
          : undefined;
      const workflowSlug =
        typeof raw.action.workflowSlug === "string"
          ? (normalizeWorkflowSlug(raw.action.workflowSlug) ?? undefined)
          : undefined;
      if (!prompt && !workflowSlug) {
        warnings.push(`Hook "${id}" prompt action requires prompt or workflowSlug.`);
        continue;
      }
      action = {
        kind: "prompt",
        ...(prompt ? { prompt } : {}),
        ...(workflowSlug ? { workflowSlug } : {}),
      };
    } else {
      warnings.push(`Hook "${id}" uses an unknown action kind.`);
      continue;
    }

    const rawDebounce = typeof raw.debounceMs === "number" && Number.isFinite(raw.debounceMs) ? raw.debounceMs : DEFAULT_DEBOUNCE_MS;
    const debounceMs = Math.min(60_000, Math.max(MIN_DEBOUNCE_MS, Math.trunc(rawDebounce)));
    const minCooldown = action.kind === "prompt" ? MIN_PROMPT_COOLDOWN_MS : MIN_CHECK_COOLDOWN_MS;
    const defaultCooldown = action.kind === "prompt" ? MIN_PROMPT_COOLDOWN_MS : DEFAULT_CHECK_COOLDOWN_MS;
    const rawCooldown = typeof raw.cooldownMs === "number" && Number.isFinite(raw.cooldownMs) ? raw.cooldownMs : defaultCooldown;
    const cooldownMs = Math.min(3_600_000, Math.max(minCooldown, Math.trunc(rawCooldown)));

    seenIds.add(id);
    hooks.push({
      id,
      name,
      enabled,
      event: event as HookEventType,
      ...(glob ? { glob } : {}),
      debounceMs,
      cooldownMs,
      action,
    });
  }

  return { hooks, warnings };
}

/** Safely reads `.vibecode/hooks.json` from `root`, refusing symlinks, junctions, and files > 64 KB. */
export function readWorkspaceHooks(root: string): {
  readonly hooks: readonly LocalHookRule[];
  readonly warnings: readonly string[];
} {
  try {
    const rootStat = fs.lstatSync(root, { throwIfNoEntry: false });
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { hooks: [], warnings: [] };
    }
    const vibeDir = path.join(root, ".vibecode");
    const vibeStat = fs.lstatSync(vibeDir, { throwIfNoEntry: false });
    if (!vibeStat || vibeStat.isSymbolicLink() || !vibeStat.isDirectory()) {
      return { hooks: [], warnings: [] };
    }
    const hooksFile = path.join(vibeDir, "hooks.json");
    const fileStat = fs.lstatSync(hooksFile, { throwIfNoEntry: false });
    if (!fileStat || fileStat.isSymbolicLink() || !fileStat.isFile() || fileStat.size > MAX_HOOKS_FILE_BYTES) {
      return { hooks: [], warnings: [] };
    }
    const realRoot = fs.realpathSync(root);
    const realFile = fs.realpathSync(hooksFile);
    const rel = path.relative(realRoot, realFile);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return { hooks: [], warnings: [] };
    }
    const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    const fd = fs.openSync(hooksFile, openFlags);
    let buf: Buffer;
    try {
      const fstat = fs.fstatSync(fd);
      if (!fstat.isFile() || fstat.size > MAX_HOOKS_FILE_BYTES) return { hooks: [], warnings: [] };
      buf = fs.readFileSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    const text = decodeText(buf);
    if (!text) return { hooks: [], warnings: [] };
    return parseHooksConfig(text);
  } catch {
    return { hooks: [], warnings: [] };
  }
}

export function parseApprovedHookCommands(raw: unknown): ApprovedHookCommandsRecord | null {
  if (!isRecord(raw) || typeof raw.approvedScripts !== "string" || !Array.isArray(raw.commands)) return null;
  const commands = raw.commands
    .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    .map((c) => c.trim());
  return commands.length > 0 ? { commands, approvedScripts: raw.approvedScripts } : null;
}

/**
 * Checks whether every command in `commands` is already covered by either `postApplyApproved` or `hookApproved`
 * AND the live `currentScripts` (`scriptsOf(package.json)`) has not drifted since approval.
 */
export function isHookCommandBatchApproved(
  commands: readonly string[],
  currentScripts: string,
  sources: readonly (ApprovedHookCommandsRecord | null | undefined)[],
): { readonly approved: boolean; readonly scriptsDrifted: boolean } {
  let sawMatchingCommandWithDrift = false;
  const validAllowed = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    if (src.approvedScripts === currentScripts) {
      for (const cmd of src.commands) validAllowed.add(cmd);
    } else if (commands.some((c) => src.commands.includes(c))) {
      sawMatchingCommandWithDrift = true;
    }
  }
  const approved = commands.length > 0 && commands.every((c) => validAllowed.has(c));
  return { approved, scriptsDrifted: !approved && sawMatchingCommandWithDrift };
}

function readLiveScriptsSnapshot(root: string): string {
  try {
    const pkgPath = path.join(root, "package.json");
    const st = fs.lstatSync(pkgPath, { throwIfNoEntry: false });
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size > 512 * 1024) return "{}";
    return scriptsOf(fs.readFileSync(pkgPath, "utf8"));
  } catch {
    return "{}";
  }
}

export interface HookShellResult {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  readonly output: string;
}

export interface HookManagerDeps {
  readonly isHooksEnabled: () => boolean;
  readonly isWorkspaceTrusted: () => boolean;
  readonly isUnattendedActive?: () => boolean;
  readonly getPostApplyApproved?: () => ApprovedHookCommandsRecord | null;
  readonly getHookApproved?: () => ApprovedHookCommandsRecord | null;
  readonly saveHookApproved?: (record: ApprovedHookCommandsRecord) => Promise<void> | void;
  readonly requestCommandApproval?: (prompt: HookApprovalPrompt) => Promise<"allow" | "disable" | "cancel">;
  readonly disableHooksSetting?: () => Promise<void> | void;
  readonly runShellCommand?: (root: string, command: string, signal: AbortSignal) => Promise<HookShellResult>;
  /** Executes a `prompt` hook strictly in proposal-only mode (`permission: "ask"`, `commandLoopMode: "off"`). */
  readonly runSafePrompt?: (req: {
    readonly hookId: string;
    readonly hookName: string;
    readonly prompt?: string;
    readonly workflowSlug?: string;
    readonly filePath?: string;
    readonly permission: "ask";
    readonly commandLoopMode: "off";
  }) => Promise<void>;
  readonly onNoticeChanged?: (notice: HookNoticeState | null) => void;
  readonly now?: () => number;
}

async function defaultRunShellCommand(root: string, command: string, signal: AbortSignal): Promise<HookShellResult> {
  const shell = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "/bin/sh";
  const args = process.platform === "win32" ? ["/d", "/s", "/c", command] : ["-c", command];
  let output = "";
  const append = (chunk: string): void => {
    output += chunk;
    if (output.length > MAX_RAW_CHARS) output = output.slice(-MAX_RAW_CHARS);
  };
  const res = await runProcess({
    command: shell,
    args,
    cwd: root,
    timeoutMs: DEFAULT_HOOK_TIMEOUT_MS,
    signal,
    onStdout: append,
    onStderr: append,
  });
  return {
    exitCode: res.ending === "exit" ? res.exitCode : null,
    timedOut: res.ending === "timeout",
    cancelled: res.ending === "cancelled",
    output,
  };
}

/**
 * Coordinates safe local Event Hooks (`onSave`, `onTaskDone`, `onBeforeCommit`):
 * - Gated on `vibecode.hooks.enabled` (`"scope": "application"`, default `false`) + Trusted Workspace.
 * - `onSave` + `prompt` NEVER calls an LLM automatically (shows a 0-token `prompt-ready` 1-click notice).
 * - `prompt` runs ALWAYS lock `permission: "ask"` and `commandLoopMode: "off"`.
 * - `check` runs ALWAYS verify `approvedScripts` against live `scriptsOf(package.json)`.
 */
export class HookManager {
  readonly #deps: HookManagerDeps;
  readonly #debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #lastFiredAt = new Map<string, number>();
  #suppressOnSaveUntil = 0;
  #activeCheckAbort: AbortController | null = null;
  #runningChain: Promise<void> = Promise.resolve();
  #notice: HookNoticeState | null = null;

  constructor(deps: HookManagerDeps) {
    this.#deps = deps;
  }

  get notice(): HookNoticeState | null {
    return this.#notice;
  }

  /** Suppresses `onSave` triggers while Vibecode itself writes files (`applyChanges`, `undoChanges`, `markTask`). */
  suppressSavesFor(durationMs = 1_000): void {
    const now = this.#now();
    this.#suppressOnSaveUntil = Math.max(this.#suppressOnSaveUntil, now + Math.max(0, durationMs));
  }

  dismissNotice(): void {
    this.#setNotice(null);
  }

  dispose(): void {
    for (const timer of this.#debounceTimers.values()) clearTimeout(timer);
    this.#debounceTimers.clear();
    this.#activeCheckAbort?.abort();
    this.#activeCheckAbort = null;
  }

  /** Runs a pending 1-click `prompt-ready` notice when the user explicitly clicks "Run review". */
  async triggerPendingPrompt(): Promise<boolean> {
    const pending = this.#notice?.status === "prompt-ready" ? this.#notice : null;
    if (!pending?.pendingPrompt || !this.#canRunHooks()) return false;
    this.#setNotice(null);
    await this.#deps.runSafePrompt?.({
      hookId: pending.hookId,
      hookName: pending.hookName,
      prompt: pending.pendingPrompt.text,
      workflowSlug: pending.pendingPrompt.workflowSlug,
      filePath: pending.pendingPrompt.filePath,
      permission: "ask",
      commandLoopMode: "off",
    });
    return true;
  }

  handleFileSaved(root: string, relPath: string): void {
    if (!this.#canRunHooks()) return;
    if (this.#now() < this.#suppressOnSaveUntil) return;
    const { hooks } = readWorkspaceHooks(root);
    for (const hook of hooks) {
      if (!hook.enabled || hook.event !== "onSave") continue;
      if (!matchesHookGlob(relPath, hook.glob ?? "**/*")) continue;
      const key = `${root}::${hook.id}`;
      const prev = this.#debounceTimers.get(key);
      if (prev) clearTimeout(prev);
      const timer = setTimeout(() => {
        this.#debounceTimers.delete(key);
        void this.#executeHook(root, hook, relPath);
      }, hook.debounceMs);
      timer.unref?.();
      this.#debounceTimers.set(key, timer);
    }
  }

  async handleTaskDone(root: string): Promise<HookCheckOutcome> {
    return this.#runImmediateEvent(root, "onTaskDone");
  }

  async handleBeforeCommit(root: string): Promise<HookCheckOutcome> {
    return this.#runImmediateEvent(root, "onBeforeCommit");
  }

  #now(): number {
    return this.#deps.now ? this.#deps.now() : Date.now();
  }

  #canRunHooks(): boolean {
    if (!this.#deps.isHooksEnabled()) return false;
    if (!this.#deps.isWorkspaceTrusted()) return false;
    if (this.#deps.isUnattendedActive?.()) return false;
    return true;
  }

  #setNotice(next: HookNoticeState | null): void {
    this.#notice = next;
    this.#deps.onNoticeChanged?.(next);
  }

  async #runImmediateEvent(root: string, event: "onTaskDone" | "onBeforeCommit"): Promise<HookCheckOutcome> {
    if (!this.#canRunHooks()) return { ran: false, passed: true };
    const { hooks } = readWorkspaceHooks(root);
    let ran = false;
    for (const hook of hooks) {
      if (!hook.enabled || hook.event !== event) continue;
      const out = await this.#executeHook(root, hook);
      if (out.ran) ran = true;
      if (!out.passed) return { ran: true, passed: false, failure: out.failure };
    }
    return { ran, passed: true };
  }

  async #executeHook(root: string, hook: LocalHookRule, filePath?: string): Promise<HookCheckOutcome> {
    if (!this.#canRunHooks()) return { ran: false, passed: true };
    const cooldownKey = `${root}::${hook.id}`;
    const now = this.#now();
    const last = this.#lastFiredAt.get(cooldownKey) ?? -Infinity;
    if (now - last < hook.cooldownMs) return { ran: false, passed: true };
    this.#lastFiredAt.set(cooldownKey, now);

    if (hook.action.kind === "prompt") {
      if (hook.event === "onSave") {
        // 0 AI tokens on automatic Ctrl+S: surface a 1-click opt-in card instead of calling paid models silently.
        this.#setNotice({
          hookId: hook.id,
          hookName: hook.name,
          event: hook.event,
          status: "prompt-ready",
          pendingPrompt: {
            ...(hook.action.prompt ? { text: hook.action.prompt } : {}),
            ...(hook.action.workflowSlug ? { workflowSlug: hook.action.workflowSlug } : {}),
            ...(filePath ? { filePath } : {}),
          },
        });
        return { ran: true, passed: true };
      }
      await this.#deps.runSafePrompt?.({
        hookId: hook.id,
        hookName: hook.name,
        prompt: hook.action.prompt,
        workflowSlug: hook.action.workflowSlug,
        filePath,
        permission: "ask",
        commandLoopMode: "off",
      });
      return { ran: true, passed: true };
    }

    // Single-flight check execution: abort any stale in-flight check on save storms.
    this.#activeCheckAbort?.abort();
    const abort = new AbortController();
    this.#activeCheckAbort = abort;

    let outcome: HookCheckOutcome = { ran: false, passed: true };
    const runTask = async (): Promise<void> => {
      if (abort.signal.aborted || !this.#canRunHooks()) return;
      const commands = hook.action.kind === "check" ? hook.action.commands : [];
      const currentScripts = readLiveScriptsSnapshot(root);
      const checkApproval = isHookCommandBatchApproved(commands, currentScripts, [
        this.#deps.getPostApplyApproved?.(),
        this.#deps.getHookApproved?.(),
      ]);

      if (!checkApproval.approved) {
        if (!this.#deps.requestCommandApproval) return;
        const choice = await this.#deps.requestCommandApproval({
          hookId: hook.id,
          hookName: hook.name,
          commands,
          currentScripts,
          scriptsDrifted: checkApproval.scriptsDrifted,
        });
        if (choice === "disable") {
          await this.#deps.disableHooksSetting?.();
          return;
        }
        if (choice !== "allow" || abort.signal.aborted) return;
        const latestScripts = readLiveScriptsSnapshot(root);
        const existing = this.#deps.getHookApproved?.()?.commands ?? [];
        const merged = Array.from(new Set([...(latestScripts === currentScripts ? existing : []), ...commands]));
        await this.#deps.saveHookApproved?.({ commands: merged, approvedScripts: latestScripts });
      }

      const runner = this.#deps.runShellCommand ?? defaultRunShellCommand;
      outcome = { ran: true, passed: true };
      for (const cmd of commands) {
        if (abort.signal.aborted) {
          outcome = { ran: true, passed: true };
          return;
        }
        this.#setNotice({
          hookId: hook.id,
          hookName: hook.name,
          event: hook.event,
          status: "running",
          activeCommand: cmd,
        });
        const res = await runner(root, cmd, abort.signal);
        if (res.cancelled || abort.signal.aborted) {
          if (this.#activeCheckAbort === abort) this.#setNotice(null);
          return;
        }
        if (res.timedOut || res.exitCode !== 0) {
          const failure =
            sanitizeTerminalFailure({
              command: cmd,
              exitCode: res.timedOut ? null : (res.exitCode ?? 1),
              output: res.output || `Hook "${hook.name}" failed on ${cmd}`,
            }) ?? undefined;
          outcome = { ran: true, passed: false, ...(failure ? { failure } : {}) };
          this.#setNotice({
            hookId: hook.id,
            hookName: hook.name,
            event: hook.event,
            status: "failed",
            activeCommand: cmd,
            ...(failure ? { failure } : {}),
          });
          return;
        }
      }

      this.#setNotice({
        hookId: hook.id,
        hookName: hook.name,
        event: hook.event,
        status: "passed",
      });
    };

    const next = this.#runningChain.then(runTask, runTask);
    this.#runningChain = next;
    await next;
    if (this.#activeCheckAbort === abort) {
      this.#activeCheckAbort = null;
    }
    return outcome;
  }
}
