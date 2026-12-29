/** Runs that start by themselves while the project is open. Times are the computer's local time. */

import type { SiteSource } from "./site-server.ts";

export type ScheduleRepeat = "once" | "daily" | "weekdays" | "weekly";

export interface Schedule {
  readonly id: string;
  readonly goal: string;
  readonly repeat: ScheduleRepeat;
  readonly hour: number;
  readonly minute: number;
  readonly budgetMinutes: number;
  /** Optional round cap when running without a time limit (0 = unlimited rounds; 1..500 = custom cap). */
  readonly maxRounds?: number;
  /** Package install commands for a fresh workspace copy, run only when manifests change. */
  readonly setupCommands?: readonly string[];
  /** Commands the user approved, and the package.json scripts they had seen when doing so. */
  readonly checks: readonly string[];
  readonly approvedScripts: string;
  /** What UI Check may open. Schedules saved before it existed do not have this and do not run it. */
  readonly uiCheck?: SiteSource | null;
  readonly nextRun: number;
}

/** A run that could not start within this time is skipped, so nothing starts unexpectedly later. */
const GRACE_MS = 60 * 60_000;

export function parseTime(text: string): { hour: number; minute: number } | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!match) return null;
  const [hour, minute] = [Number(match[1]), Number(match[2])];
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/** The first matching time after `after`. A weekly run keeps the weekday of its previous time. */
export function nextRunAfter(
  schedule: Pick<Schedule, "repeat" | "hour" | "minute"> & { readonly nextRun?: number },
  after: number,
): number {
  const next = new Date(after);
  next.setHours(schedule.hour, schedule.minute, 0, 0);
  const weekday = schedule.nextRun === undefined ? null : new Date(schedule.nextRun).getDay();
  const fits = (): boolean => {
    if (next.getTime() <= after) return false;
    if (schedule.repeat === "weekdays") return next.getDay() !== 0 && next.getDay() !== 6;
    return schedule.repeat !== "weekly" || weekday === null || next.getDay() === weekday;
  };
  while (!fits()) {
    next.setDate(next.getDate() + 1);
    next.setHours(schedule.hour, schedule.minute, 0, 0);
  }
  return next.getTime();
}

export type ScheduleState = "waiting" | "due" | "missed";

export function scheduleState(schedule: Schedule, now: number): ScheduleState {
  if (now < schedule.nextRun) return "waiting";
  return now - schedule.nextRun <= GRACE_MS ? "due" : "missed";
}

/** The list after this schedule had its turn: moved to its next time, or gone when it ran once. */
export function advanceSchedule(all: readonly Schedule[], id: string, now: number): Schedule[] {
  return all.flatMap((s) =>
    s.id !== id ? [s] : s.repeat === "once" ? [] : [{ ...s, nextRun: nextRunAfter(s, now) }],
  );
}

const MAX_AUTOPILOT_MINUTES = 10_080; // 168 hours = 7 days
const MAX_CUSTOM_AUTOPILOT_ROUNDS = 500;

/**
 * Parses a custom Autopilot duration in minutes or hours (e.g. "45", "90m", "90p", "90 phút",
 * "6h", "6g", "1.5h", "6 giờ", "6 hours", "1h30", "1h30m") into rounded integer minutes in [1, 10080].
 */
export function parseAutopilotDurationInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const combined =
    /^(\d+)\s*(?:h|g|hr|hrs|hour|hours|giờ|gio)\s*(\d+)\s*(?:m|p|min|mins|minute|minutes|phút|phut)?$/iu.exec(
      trimmed,
    );
  if (combined) {
    const hours = Number(combined[1]);
    const mins = Number(combined[2]);
    if (!Number.isFinite(hours) || !Number.isFinite(mins) || mins >= 60) return null;
    const total = hours * 60 + mins;
    return total >= 1 && total <= MAX_AUTOPILOT_MINUTES ? total : null;
  }

  const single =
    /^(\d+(?:[.,]\d+)?)\s*(m|p|min|mins|minute|minutes|phút|phut|h|g|hr|hrs|hour|hours|giờ|gio)?$/iu.exec(
      trimmed,
    );
  if (!single) return null;
  const num = Number(single[1].replace(",", "."));
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (single[2] ?? "").toLowerCase();
  const isHours = /^(?:h|g|hr|hrs|hour|hours|giờ|gio)$/iu.test(unit);
  const minutes = Math.round(isHours ? num * 60 : num);
  return minutes >= 1 && minutes <= MAX_AUTOPILOT_MINUTES ? minutes : null;
}

/**
 * Parses an optional round limit for unlimited-time Autopilot:
 * empty/whitespace -> 0 (unlimited rounds); whole integer "1".."500" -> 1..500; otherwise null.
 */
export function parseAutopilotMaxRoundsInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_CUSTOM_AUTOPILOT_ROUNDS) return null;
  return value;
}
