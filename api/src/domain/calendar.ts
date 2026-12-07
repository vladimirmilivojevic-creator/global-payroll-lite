/**
 * Date helpers that work on plain "YYYY-MM-DD" strings in UTC, so a server in another
 * time zone can never move a contract end date by one day.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function parse(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function today(): string {
  return formatDate(new Date());
}

export function addDays(date: string, days: number): string {
  return formatDate(new Date(parse(date).getTime() + days * DAY_MS));
}

/** Inclusive day count: 2026-12-01..2026-12-15 is 15 days. */
export function daysBetweenInclusive(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS) + 1;
}

/** "2026-12" -> { start: "2026-12-01", end: "2026-12-31", days: 31 } */
export function periodBounds(period: string): { start: string; end: string; days: number } {
  const [year, month] = period.split("-").map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${period}-01`, end: `${period}-${String(days).padStart(2, "0")}`, days };
}

export function periodOf(date: string): string {
  return date.slice(0, 7);
}

/** addMonths("2026-01", -2) -> "2025-11" */
export function addMonths(period: string, months: number): string {
  const [year, month] = period.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1 + months, 1));
  return formatDate(d).slice(0, 7);
}

/** Days of `period` covered by a contract running from `startDate` to `endDate` (null = open). */
export function activeDaysInPeriod(period: string, startDate: string, endDate: string | null): number {
  const { start, end } = periodBounds(period);
  const from = startDate > start ? startDate : start;
  const to = endDate !== null && endDate < end ? endDate : end;
  return from > to ? 0 : daysBetweenInclusive(from, to);
}
