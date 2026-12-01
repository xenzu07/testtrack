// Monthly report limit: a precaution against spam and accidental repeats.
// Each reporter (student, faculty or staff) may send REPORTS_PER_MONTH
// reports per calendar month, counted in campus time (Asia/Manila, UTC+8).
// Every report sent that month counts, whatever happened to it afterwards; a
// report the system refused (e.g. a repeat of one still being handled) was
// never created, so it does not count.
//
// REPORTS_PER_MONTH in the environment changes the number (default 2);
// 0 turns the limit off (e.g. for `npm run scenarios` on a development API).
// Pure functions, no database access.

export const DEFAULT_REPORTS_PER_MONTH = 2;

const OFFSET_MS = 8 * 3600_000; // campus time, no daylight saving

export function reportsPerMonth(env = process.env.REPORTS_PER_MONTH): number {
  const raw = env?.trim();
  if (!raw) return DEFAULT_REPORTS_PER_MONTH;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_REPORTS_PER_MONTH;
}

/** The campus-time calendar month containing [now]: its first moment and the next month's. */
export function monthWindow(now = new Date()): { start: Date; next: Date } {
  const local = new Date(now.getTime() + OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m, 1) - OFFSET_MS),
    next: new Date(Date.UTC(y, m + 1, 1) - OFFSET_MS),
  };
}

/** "December 1" style date of when the count starts again (campus time). */
function resetDay(next: Date): string {
  return new Date(next.getTime() + OFFSET_MS).toLocaleDateString('en-PH', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Shown when a reporter has used all of this month's reports. */
export function limitMessage(limit: number, next: Date): string {
  const reports = limit === 1 ? '1 report' : `${limit} reports`;
  return `You have already sent ${reports} this month, the most allowed. You can send a new report from ${resetDay(next)}. For an urgent problem, contact the GSO directly.`;
}

export interface ReportAllowance {
  limit: number | null; // null: no limit
  used: number;
  remaining: number | null;
  resetsAt: string; // when the count starts again (ISO)
  message: string | null; // set when no reports are left
}

export function allowance(limit: number, used: number, next: Date): ReportAllowance {
  if (limit === 0) {
    return { limit: null, used, remaining: null, resetsAt: next.toISOString(), message: null };
  }
  const remaining = Math.max(0, limit - used);
  return {
    limit,
    used,
    remaining,
    resetsAt: next.toISOString(),
    message: remaining === 0 ? limitMessage(limit, next) : null,
  };
}
