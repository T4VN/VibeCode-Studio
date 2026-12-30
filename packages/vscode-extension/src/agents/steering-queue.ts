import { randomUUID } from "node:crypto";
import { hideSecrets } from "@vibecode/deployers";
import { scrubHarnessOutput } from "./harness-tools.ts";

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

export interface LiveFeedItem {
  readonly id: string;
  readonly at: number;
  readonly stage: LiveFeedStageId;
  readonly lane: LiveFeedLane;
  readonly roleLabel: string;
  readonly backendLabel: string;
  readonly model?: string;
  readonly kind:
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
  readonly text: string;
  readonly targetPath?: string;
  readonly status?: "running" | "ok" | "error" | "denied" | "paused";
}

export type SteerRoleKey = "planner" | "coder" | "reviewer" | "coder-1" | "coder-2";
export type SteerTarget = "all" | SteerRoleKey;
export type SteerTargetInput = SteerTarget | "lane-1" | "lane-2";

export interface SteerNote {
  readonly id: string;
  readonly target: SteerTarget;
  readonly text: string;
  readonly at: number;
}

export const MAX_STEER_NOTE_CHARS = 1_000;
export const MAX_QUEUED_STEER_NOTES = 20;
export const MAX_ROLE_INTERRUPTS = 3;

export function normalizeSteerTarget(raw?: SteerTargetInput): SteerTarget {
  switch (raw) {
    case "planner":
    case "coder":
    case "reviewer":
    case "coder-1":
    case "coder-2":
    case "all":
      return raw;
    case "lane-1":
      return "coder-1";
    case "lane-2":
      return "coder-2";
    default:
      return "all";
  }
}

function cleanSteerText(raw: string): string {
  const collapsed = raw.replaceAll("\r\n", "\n").trim().slice(0, MAX_STEER_NOTE_CHARS);
  if (!collapsed) return "";
  return scrubHarnessOutput(hideSecrets(collapsed)).trim();
}

export class RoleInterruptedError extends Error {
  readonly seat: SteerRoleKey;
  readonly note: string;
  constructor(seat: SteerRoleKey, note: string) {
    super(`Role ${seat} interrupted for live steering.`);
    this.name = "RoleInterruptedError";
    this.seat = seat;
    this.note = note;
  }
}

/**
 * Coordinates live user guidance (`steer`), clean step-boundary pausing (`pauseAfterStep` / `resume`),
 * and bounded single-role interruption with checkpoint rollback (`interruptRole`) during interactive Team runs.
 */
export class SteeringQueue {
  readonly #notes: SteerNote[] = [];
  readonly #activeRoles = new Map<SteerRoleKey, AbortController>();
  readonly #pendingInterruptNotes = new Map<SteerRoleKey, string>();
  #pauseRequested = false;
  #pausedStage: LiveFeedStageId | null = null;
  #resumeWaiters: Array<() => void> = [];
  #interruptCount = 0;

  get isPauseRequested(): boolean {
    return this.#pauseRequested;
  }

  get isPaused(): boolean {
    return this.#pausedStage !== null;
  }

  get pausedAfterStage(): LiveFeedStageId | null {
    return this.#pausedStage;
  }

  get interruptCount(): number {
    return this.#interruptCount;
  }

  get pendingNoteCount(): number {
    return this.#notes.length;
  }

  /** Queues sanitized user guidance for the next matching role step. Returns null when empty. */
  steer(rawText: string, rawTarget?: SteerTargetInput): SteerNote | null {
    const text = cleanSteerText(rawText);
    if (!text) return null;
    const note: SteerNote = {
      id: randomUUID(),
      target: normalizeSteerTarget(rawTarget),
      text,
      at: Date.now(),
    };
    if (this.#notes.length >= MAX_QUEUED_STEER_NOTES) {
      this.#notes.shift();
    }
    this.#notes.push(note);
    return note;
  }

  /** Requests a clean pause at the next step transition without killing any running subprocess. */
  pauseAfterStep(): void {
    if (!this.isPaused) {
      this.#pauseRequested = true;
    }
  }

  /** Resumes execution when paused (or cancels a pending pause request before the boundary is reached). */
  resume(): void {
    this.#pauseRequested = false;
    this.#pausedStage = null;
    const waiters = this.#resumeWaiters.splice(0);
    for (const wake of waiters) wake();
  }

  /**
   * Called by `orchestrator.ts` between pipeline stages. Parks cleanly when `pauseAfterStep()` was
   * requested, and wakes immediately on `resume()` or parent `signal` abort.
   */
  async waitIfPaused(
    stageAfter: LiveFeedStageId,
    signal: AbortSignal,
    onPauseChange?: (paused: boolean, stage: LiveFeedStageId) => void,
  ): Promise<void> {
    if (signal.aborted) return;
    if (!this.#pauseRequested && !this.isPaused) return;

    this.#pauseRequested = false;
    this.#pausedStage = stageAfter;
    onPauseChange?.(true, stageAfter);

    try {
      await new Promise<void>((resolve) => {
        if (signal.aborted || !this.isPaused) {
          resolve();
          return;
        }
        const onAbort = () => {
          const idx = this.#resumeWaiters.indexOf(onResume);
          if (idx !== -1) this.#resumeWaiters.splice(idx, 1);
          this.#pausedStage = null;
          resolve();
        };
        const onResume = () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        };
        this.#resumeWaiters.push(onResume);
        signal.addEventListener("abort", onAbort, { once: true });
      });
    } finally {
      onPauseChange?.(false, stageAfter);
    }
  }

  /** Registers an in-flight role call so `interruptRole()` can abort only that specific seat. */
  registerActiveRole(seat: SteerRoleKey, controller: AbortController): () => void {
    this.#activeRoles.set(seat, controller);
    return () => {
      if (this.#activeRoles.get(seat) === controller) {
        this.#activeRoles.delete(seat);
      }
    };
  }

  /** Consumes and clears any interrupt guidance targeted at `seat`. */
  consumeInterruptNote(seat: SteerRoleKey): string | undefined {
    const note = this.#pendingInterruptNotes.get(seat);
    this.#pendingInterruptNotes.delete(seat);
    return note;
  }

  /**
   * Aborts only the specified in-flight role (never the sibling parallel lane or whole run),
   * recording `note` for the checkpoint-restored retry. Bounded by `MAX_ROLE_INTERRUPTS = 3`.
   */
  interruptRole(rawTarget: SteerRoleKey | "lane-1" | "lane-2", rawNote: string): boolean {
    if (this.#interruptCount >= MAX_ROLE_INTERRUPTS) return false;
    const normalized = normalizeSteerTarget(rawTarget);
    if (normalized === "all") return false;

    const clean = cleanSteerText(rawNote);
    let matchedSeat: SteerRoleKey | undefined;
    if (this.#activeRoles.has(normalized)) {
      matchedSeat = normalized;
    } else if (normalized === "coder" && this.#activeRoles.has("coder-1") && !this.#activeRoles.has("coder-2")) {
      matchedSeat = "coder-1";
    } else if (normalized === "coder-1" && this.#activeRoles.has("coder")) {
      matchedSeat = "coder";
    }
    if (!matchedSeat) return false;

    const controller = this.#activeRoles.get(matchedSeat);
    if (!controller || controller.signal.aborted) return false;

    this.#interruptCount++;
    if (clean) {
      this.#pendingInterruptNotes.set(matchedSeat, clean);
    }
    controller.abort(new RoleInterruptedError(matchedSeat, clean));
    return true;
  }

  /** Drains queued steering notes matching a single role (and optional parallel lane index `0 | 1`). */
  drainFor(role: "planner" | "coder" | "reviewer", lane?: 0 | 1): string {
    if (this.#notes.length === 0) return "";
    const matched: string[] = [];
    const kept: SteerNote[] = [];
    for (const note of this.#notes) {
      const fits =
        note.target === "all" ||
        note.target === role ||
        (role === "coder" && (lane === undefined || lane === 0) && note.target === "coder-1") ||
        (role === "coder" && lane === 1 && note.target === "coder-2");
      if (fits) matched.push(`- ${note.text}`);
      else kept.push(note);
    }
    this.#notes.length = 0;
    this.#notes.push(...kept);
    return matched.join("\n");
  }

  /**
   * Atomically drains queued steering notes right before spawning two parallel coders so `"all"` and
   * `"coder"` notes reach BOTH lanes while `"coder-1"` and `"coder-2"` notes stay lane-specific.
   */
  drainForParallelCoders(): { readonly lane0: string; readonly lane1: string } {
    if (this.#notes.length === 0) return { lane0: "", lane1: "" };
    const lane0: string[] = [];
    const lane1: string[] = [];
    const kept: SteerNote[] = [];
    for (const note of this.#notes) {
      if (note.target === "all" || note.target === "coder") {
        lane0.push(`- ${note.text}`);
        lane1.push(`- ${note.text}`);
      } else if (note.target === "coder-1") {
        lane0.push(`- ${note.text}`);
      } else if (note.target === "coder-2") {
        lane1.push(`- ${note.text}`);
      } else {
        kept.push(note);
      }
    }
    this.#notes.length = 0;
    this.#notes.push(...kept);
    return { lane0: lane0.join("\n"), lane1: lane1.join("\n") };
  }
}
