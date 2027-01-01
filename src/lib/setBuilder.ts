import type { Attempt } from "./repCounter";

/**
 * Builds the set document exactly as it's saved. Kept free of Firebase
 * imports so it can be unit-tested against a mirror of the server rules
 * (tests/sets.test.ts ↔ firestore.rules).
 */

export type SetMode = "challenge" | "free";
export type RepDetail = { t: number; ms: number; elbow: number };

export type AttemptSummary = {
  counted: number;
  shallow: number;
  noLockout: number;
  knees: number;
  hipsSagging: number;
  hipsPiking: number;
  handsMoved: number;
  lostTracking: number;
};

export type MotionSensor = "ok" | "unavailable" | "denied" | "no-data";

export type SetFlags = {
  hiddenMs: number;
  trackingLossPct: number;
  avgFps: number;
  rotatedFrame: boolean;
  motionSensor: MotionSensor;
};

export type NewSet = {
  mode: SetMode;
  date: string;
  dayOfYear: number;
  target: number;
  reps: number;
  durationMs: number;
  startedAt: number;
  repDetails: RepDetail[];
  attempts: AttemptSummary;
  flags: SetFlags;
  verified: boolean;
  appVersion: string;
};

/** Minimum ms per rep the server accepts (see firestore.rules). */
export const MIN_MS_PER_REP = 250;
export const MAX_REPS_PER_SET = 1000;

export function summarizeAttempts(attempts: Attempt[]): AttemptSummary {
  const s: AttemptSummary = {
    counted: 0,
    shallow: 0,
    noLockout: 0,
    knees: 0,
    hipsSagging: 0,
    hipsPiking: 0,
    handsMoved: 0,
    lostTracking: 0,
  };
  for (const a of attempts) {
    if (a.result === "counted") s.counted++;
    else if (a.result === "shallow") s.shallow++;
    else if (a.result === "no-lockout") s.noLockout++;
    else if (a.result === "knees") s.knees++;
    else if (a.result === "hips-sagging") s.hipsSagging++;
    else if (a.result === "hips-piking") s.hipsPiking++;
    else if (a.result === "hands-moved") s.handsMoved++;
    else if (a.result === "lost-tracking") s.lostTracking++;
  }
  return s;
}

/** Camera-verified: no background time while counting, and steady tracking. */
export function isVerified(flags: SetFlags): boolean {
  return flags.hiddenMs === 0 && flags.trackingLossPct < 25;
}

export type BuildSetInput = {
  mode: SetMode;
  date: string;
  dayOfYear: number;
  target: number;
  reps: number;
  durationMs: number;
  startedAt: number;
  repDetails: RepDetail[];
  attempts: Attempt[];
  flags: SetFlags;
  appVersion: string;
};

/** Returns the document to save, or null if there's nothing to save. */
export function buildSet(i: BuildSetInput): NewSet | null {
  const reps = Math.min(Math.round(i.reps), MAX_REPS_PER_SET);
  if (reps < 1) return null;
  const summary = summarizeAttempts(i.attempts);
  // The server requires attempts.counted == reps and one detail per rep.
  summary.counted = reps;
  const details = i.repDetails.slice(0, reps).map((d) => ({
    t: Math.round(d.t),
    ms: Math.round(d.ms),
    elbow: Math.round(d.elbow),
  }));
  while (details.length < reps) details.push({ t: 0, ms: 0, elbow: 0 });

  return {
    mode: i.mode,
    date: i.date,
    dayOfYear: Math.round(i.dayOfYear),
    target: i.mode === "challenge" ? Math.round(i.dayOfYear) : 0,
    reps,
    durationMs: Math.min(14_400_000, Math.max(Math.round(i.durationMs), reps * MIN_MS_PER_REP)),
    startedAt: Math.round(i.startedAt),
    repDetails: details,
    attempts: summary,
    flags: i.flags,
    verified: isVerified(i.flags),
    appVersion: i.appVersion,
  };
}
