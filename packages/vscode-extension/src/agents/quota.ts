/** An agent that has used up its limit is left alone until then, so that no message waits for its refusal. */
export const RETRY_AFTER_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const UNIT_MS: Readonly<Record<string, number>> = { s: 1_000, m: 60_000, h: 3_600_000 };

/**
 * When the limit ends, as far as the message says so. A time that is not understood, or a limit
 * for the whole week, gives a short wait: one refused message is better than days with another AI.
 */
export function quotaEndsAt(message: string, now: number): number {
  const within = (at: number): number | null => (at > now && at - now <= DAY_MS ? at : null);
  const stamp = /\|\s*(\d{10})\b/.exec(message)?.[1];
  if (stamp) {
    const at = within(Number(stamp) * 1_000);
    if (at) return at;
  }
  const span = /(?:again|resets?|retry|available)\s+(?:in|after)\s+((?:\d+(?:\.\d+)?\s*(?:h|m|s)[a-z]*[\s,]*(?:and\s+)?)+)/i.exec(message)?.[1];
  if (span) {
    let ms = 0;
    for (const [, amount, unit] of span.matchAll(/(\d+(?:\.\d+)?)\s*(h|m|s)/gi)) ms += Number(amount) * UNIT_MS[unit.toLowerCase()];
    const at = within(now + ms);
    if (at) return at;
  }
  const clock = /(?:resets?|again)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(message);
  // "resets 3" could be the start of a date.
  if (clock && (clock[2] || clock[3])) {
    const hour = clock[3] ? (Number(clock[1]) % 12) + (/pm/i.test(clock[3]) ? 12 : 0) : Number(clock[1]);
    const at = new Date(now);
    at.setHours(hour, Number(clock[2] ?? 0), 0, 0);
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
    if (hour < 24) return within(at.getTime()) ?? now + RETRY_AFTER_MS;
  }
  return now + RETRY_AFTER_MS;
}
