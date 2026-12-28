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
