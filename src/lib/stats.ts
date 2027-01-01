/**
 * Progress maths over daily summaries. Pure functions (no Firebase), so the
 * streak/record logic is unit-tested (tests/stats.test.ts).
 *
 * A day is "complete" when its reps reach its day-of-year target.
 */
import { dayOfYear, daysInYear } from "./dates";

export type DaySummary = {
  date: string; // "2027-01-01"
  dayOfYear: number;
  target: number;
  reps: number;
  verifiedReps: number;
  sets: number;
};

/** Parse "YYYY-MM-DD" as a calendar date (no time zone shifts). */
export function parseKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split("-").map((p) => parseInt(p, 10));
  return { y, m, d };
}

function keyFromUTC(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(key: string, n: number): string {
  const { y, m, d } = parseKey(key);
  return keyFromUTC(Date.UTC(y, m - 1, d) + n * 86_400_000);
}

/** Day-of-year target for any date key. */
export function targetFor(key: string): number {
  const { y, m, d } = parseKey(key);
  return dayOfYear(new Date(y, m - 1, d));
}

export function isComplete(day: DaySummary | undefined): boolean {
  return !!day && day.reps >= day.target && day.target > 0;
}

export function byDate(days: DaySummary[]): Map<string, DaySummary> {
  return new Map(days.map((d) => [d.date, d]));
}

/**
 * Challenge streaks. The current streak runs back from today if today is
 * complete, otherwise from yesterday (today is still in progress, so it
 * doesn't break the streak yet).
 */
export function streaks(days: DaySummary[], today: string): { current: number; best: number } {
  const map = byDate(days);

  let current = 0;
  let cursor = isComplete(map.get(today)) ? today : addDays(today, -1);
  while (isComplete(map.get(cursor))) {
    current++;
    cursor = addDays(cursor, -1);
  }

  let best = 0;
  let run = 0;
  let prev: string | null = null;
  const complete = days.filter(isComplete).map((d) => d.date).sort();
  for (const date of complete) {
    run = prev !== null && addDays(prev, 1) === date ? run + 1 : 1;
    best = Math.max(best, run);
    prev = date;
  }
  return { current, best: Math.max(best, current) };
}

export type Records = {
  totalReps: number;
  bestDay: { date: string; reps: number } | null;
  /** Completed days in the given year, and how many days have passed so far. */
  completedThisYear: number;
  daysSoFar: number;
};

export function records(days: DaySummary[], today: string): Records {
  const year = parseKey(today).y;
  let totalReps = 0;
  let bestDay: Records["bestDay"] = null;
  let completedThisYear = 0;
  for (const d of days) {
    totalReps += d.reps;
    if (!bestDay || d.reps > bestDay.reps) bestDay = { date: d.date, reps: d.reps };
    if (parseKey(d.date).y === year && d.date <= today && isComplete(d)) completedThisYear++;
  }
  return { totalReps, bestDay, completedThisYear, daysSoFar: targetFor(today) };
}

export type ChartDay = { date: string; reps: number; target: number; complete: boolean };

/** The last `n` days ending today, oldest first, zero-filled. */
export function lastNDays(days: DaySummary[], today: string, n: number): ChartDay[] {
  const map = byDate(days);
  const out: ChartDay[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const d = map.get(date);
    const target = targetFor(date);
    const reps = d?.reps ?? 0;
    out.push({ date, reps, target, complete: reps >= target });
  }
  return out;
}

export type CellStatus = "done" | "missed" | "partial" | "today" | "today-partial" | "none" | "future" | "pad";
export type YearCell = { date: string | null; status: CellStatus; reps: number; target: number };

/**
 * A year as a calendar grid: columns are weeks (Mon→Sun rows), padded at the
 * start so 1 January sits on its weekday.
 *   done           target reached
 *   partial        a finished day that counts, with some reps but short (still a missed day)
 *   missed         a finished day that counts, with no reps
 *   today          today, nothing yet; today-partial: started, not finished
 *   none           a day that doesn't count (before joining, or the joining day)
 */
export function yearGrid(
  days: DaySummary[],
  year: number,
  today: string,
  startDate: string | null = null,
): YearCell[][] {
  const map = byDate(days);
  const missed = new Set(missedDays(days, startDate, today));
  const jan1 = `${year}-01-01`;
  const { y, m, d } = parseKey(jan1);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Mon = 0
  const total = daysInYear(year);

  const cells: YearCell[] = [];
  for (let i = 0; i < weekday; i++) cells.push({ date: null, status: "pad", reps: 0, target: 0 });
  for (let i = 0; i < total; i++) {
    const date = addDays(jan1, i);
    const target = i + 1;
    const reps = map.get(date)?.reps ?? 0;
    let status: CellStatus;
    if (date > today) status = "future";
    else if (reps >= target) status = "done";
    else if (date === today) status = reps > 0 ? "today-partial" : "today";
    else if (missed.has(date)) status = reps > 0 ? "partial" : "missed";
    else status = "none";
    cells.push({ date, status, reps, target });
  }

  const weeks: YearCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * Days missed: every finished day (yesterday or earlier) from the day after
 * the person joined, within `today`'s year, whose reps fell short of the
 * target, even by one. The joining day itself is free.
 */
export function missedDays(days: DaySummary[], startDate: string | null, today: string): string[] {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const joinedNextDay = startDate ? addDays(startDate, 1) : yearStart;
  let cursor = joinedNextDay > yearStart ? joinedNextDay : yearStart;
  const map = byDate(days);
  const missed: string[] = [];
  while (cursor < today) {
    const day = map.get(cursor);
    if ((day?.reps ?? 0) < targetFor(cursor)) missed.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return missed;
}

/**
 * In a group, missed days count from the later of the day you joined the app
 * and the day you joined that group (the joining day itself is free).
 */
export function groupStart(appStart: string | null, groupJoin: string | null): string | null {
  if (!appStart) return groupJoin;
  if (!groupJoin) return appStart;
  return appStart > groupJoin ? appStart : groupJoin;
}
