import { tr } from "./texts.ts";

/** Reads a cron expression the way people write it: 0 (or 7) is Sunday, times are UTC. */

export type CronParseResult =
  | { readonly ok: true; readonly schedule: string }
  /** Why it is not valid, in words for the user. */
  | { readonly ok: false; readonly error: string };

const SHORTCUTS: Readonly<Record<string, string>> = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

interface FieldSpec {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly names?: readonly string[];
}

const FIELDS: readonly FieldSpec[] = [
  { name: "phút", min: 0, max: 59 },
  { name: "giờ", min: 0, max: 23 },
  { name: "ngày trong tháng", min: 1, max: 31 },
  { name: "tháng", min: 1, max: 12, names: MONTHS },
  { name: "thứ", min: 0, max: 7, names: DAYS },
];

/** The field with numbers in place of names, or null when it is not valid. */
function normalizeField(text: string, { min, max, names }: FieldSpec): string | null {
  const parts: string[] = [];
  const toNumber = (atom: string): number | null => {
    const named = names?.indexOf(atom.toUpperCase()) ?? -1;
    const value = named >= 0 ? named + min : /^\d{1,2}$/.test(atom) ? Number(atom) : NaN;
    return value >= min && value <= max ? value : null;
  };
  for (const part of text.split(",")) {
    const match = /^(\*|([a-z0-9]+)(?:-([a-z0-9]+))?)(?:\/(\d{1,2}))?$/i.exec(part);
    if (!match) return null;
    const [, , first, last, step] = match;
    if (step !== undefined && (Number(step) < 1 || Number(step) > max)) return null;
    let range = "*";
    if (first !== undefined) {
      const from = toNumber(first);
      const to = last === undefined ? from : toNumber(last);
      if (from === null || to === null || from > to) return null;
      range = last === undefined ? String(from) : `${from}-${to}`;
    }
    parts.push(step === undefined ? range : `${range}/${Number(step)}`);
  }
  return parts.join(",");
}

export function parseCronSchedule(text: string): CronParseResult {
  const trimmed = text.trim();
  const fields = (SHORTCUTS[trimmed.toLowerCase()] ?? trimmed).split(/[ \t]+/);
  if (trimmed.startsWith("@") && fields.length === 1) {
    return { ok: false, error: tr`Không hiểu "${trimmed}". Dùng được: ${Object.keys(SHORTCUTS).join(", ")}.` };
  }
  if (/[\r\n]/.test(trimmed) || fields.length !== FIELDS.length) {
    return { ok: false, error: tr("Lịch cần đúng 5 phần: phút, giờ, ngày, tháng, thứ. Ví dụ \"0 1 * * *\".") };
  }
  const normalized: string[] = [];
  for (const [i, spec] of FIELDS.entries()) {
    const field = normalizeField(fields[i], spec);
    if (field === null) {
      return { ok: false, error: tr`Phần ${tr(spec.name)} "${fields[i]}" không đúng, giá trị cần từ ${spec.min} đến ${spec.max}.` };
    }
    normalized.push(field);
  }
  // Not every platform knows 7 as Sunday.
  if (/7/.test(normalized[4].replace(/\/\d+/g, ""))) {
    normalized[4] = expandWeekdays(normalized[4]).join(",");
    if (!normalized[4]) return { ok: false, error: tr`Phần thứ "${fields[4]}" không có ngày nào. Dùng 0 cho Chủ Nhật.` };
  }
  return { ok: true, schedule: normalized.join(" ") };
}

/** The shortest time in minutes between two runs in the same hour, or from one hour to the next. */
export function shortestCronGap(schedule: string): number {
  const [minuteField, hourField] = schedule.split(" ");
  const minutes = new Set<number>();
  for (const part of minuteField.split(",")) {
    const [range, step] = part.split("/");
    const [from, to] = range === "*" ? [0, 59] : range.split("-").map(Number);
    const last = to ?? (step === undefined ? from : 59);
    for (let minute = from; minute <= last; minute += Number(step ?? 1)) minutes.add(minute);
  }
  const sorted = [...minutes].sort((a, b) => a - b);
  const gaps = sorted.slice(1).map((minute, i) => minute - sorted[i]);
  if (!/^\d+$/.test(hourField)) gaps.push(60 - sorted.at(-1)! + sorted[0]);
  return Math.min(...gaps, 60);
}

function expandWeekdays(field: string): number[] {
  const days = new Set<number>();
  for (const part of field.split(",")) {
    const [range, step] = part.split("/");
    const [from, to] = range === "*" ? [0, 6] : range.split("-").map(Number);
    const last = to ?? (step === undefined ? from : 6);
    for (let day = from; day <= last; day += Number(step ?? 1)) days.add(day % 7);
  }
  return [...days].sort((a, b) => a - b);
}

/** Cloudflare counts weekdays from 1 = Sunday, so numbers would run on the wrong day. Names are clear. */
export function toCloudflareSchedule(schedule: string): string {
  const fields = schedule.split(" ");
  if (fields[4] === "*") return schedule;
  const days = expandWeekdays(fields[4]);
  const inARow = days.length > 2 && days.at(-1)! - days[0] === days.length - 1;
  fields[4] =
    days.length === 7 ? "*" : inARow ? `${DAYS[days[0]]}-${DAYS[days.at(-1)!]}` : days.map((d) => DAYS[d]).join(",");
  return fields.join(" ");
}
