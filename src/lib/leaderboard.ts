/**
 * Leaderboard maths (pure, unit-tested in tests/leaderboard.test.ts).
 * Rankings use camera-VERIFIED reps only.
 */
import { addDays, parseKey, streaks, type DaySummary } from "./stats";

export type Period = "today" | "week" | "month" | "year" | "streak";

export const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
  { id: "streak", label: "Streak" },
];

/** How far back we load each member's days (covers month + streaks up to this). */
export const HISTORY_WINDOW_DAYS = 120;

export type MemberData = {
  uid: string;
  name: string;
  photoURL: string | null;
  days: DaySummary[];
  /** Verified reps this calendar year (from the validated yearly total). */
  yearVerified: number;
};

export type Row = {
  uid: string;
  name: string;
  photoURL: string | null;
  value: number;
  rank: number;
  /** Today's challenge done (today tab only). */
  complete?: boolean;
  /** Streak hit the loaded window, so it's at least this long. */
  capped?: boolean;
};

/** First day of the period containing `today` (weeks start on Monday). */
export function periodStart(today: string, period: Period): string {
  const { y, m, d } = parseKey(today);
  if (period === "today") return today;
  if (period === "week") {
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Mon = 0
    return addDays(today, -weekday);
  }
  if (period === "month") return `${y}-${String(m).padStart(2, "0")}-01`;
  if (period === "year") return `${y}-01-01`;
  return addDays(today, -(HISTORY_WINDOW_DAYS - 1));
}

function verifiedSum(days: DaySummary[], from: string, to: string): number {
  return days.reduce((n, d) => (d.date >= from && d.date <= to ? n + d.verifiedReps : n), 0);
}

export function memberValue(
  m: MemberData,
  period: Period,
  today: string,
): { value: number; complete?: boolean; capped?: boolean } {
  if (period === "year") return { value: m.yearVerified };
  if (period === "streak") {
    // Streaks on verified reps only.
    const verifiedDays = m.days.map((d) => ({ ...d, reps: d.verifiedReps }));
    const { current } = streaks(verifiedDays, today);
    return { value: current, capped: current >= HISTORY_WINDOW_DAYS - 1 };
  }
  const value = verifiedSum(m.days, periodStart(today, period), today);
  if (period === "today") {
    const target = m.days.find((d) => d.date === today)?.target ?? 0;
    return { value, complete: target > 0 && value >= target };
  }
  return { value };
}

/** Ranked rows: highest first, ties share a rank (1, 2, 2, 4), then by name. */
export function leaderboard(members: MemberData[], period: Period, today: string): Row[] {
  const rows = members.map((m) => ({
    uid: m.uid,
    name: m.name,
    photoURL: m.photoURL,
    ...memberValue(m, period, today),
    rank: 0,
  }));
  rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  rows.forEach((r, i) => {
    r.rank = i > 0 && r.value === rows[i - 1].value ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

// Invite codes: 6 characters, no look-alikes (0/O, 1/I/L).
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
}

export function isValidCode(code: string): boolean {
  return new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code);
}

export function randomCode(rand: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return out;
}
