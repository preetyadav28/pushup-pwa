/**
 * Checks that sets built by the app satisfy every condition in
 * firestore.rules (validSet). `rulesAccept` mirrors the rules line by line;
 * if you change one, change the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSet, type BuildSetInput, type NewSet } from "../src/lib/setBuilder";
import type { Attempt } from "../src/lib/repCounter";

const FIELDS = [
  "uid", "mode", "date", "dayOfYear", "target", "reps", "durationMs", "startedAt",
  "repDetails", "attempts", "flags", "verified", "appVersion", "createdAt",
];
const isInt = (v: unknown) => typeof v === "number" && Number.isInteger(v);

/** Mirror of validSet() in firestore.rules. `nowMs` stands in for request.time. */
function rulesAccept(set: NewSet, uid: string, nowMs: number): string | null {
  const s: Record<string, unknown> = { ...set, uid, createdAt: "REQUEST_TIME" };
  const keys = Object.keys(s);
  if (!keys.every((k) => FIELDS.includes(k))) return "extra field";
  if (!FIELDS.every((k) => keys.includes(k))) return "missing field";
  if (s.uid !== uid) return "uid";
  if (!["challenge", "free"].includes(set.mode)) return "mode";
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(set.date)) return "date format";
  const [y, m, d] = set.date.split("-").map((p) => parseInt(p, 10));
  const day = Date.UTC(y, m - 1, d);
  const twoDays = 2 * 86_400_000;
  if (!(day > nowMs - twoDays && day < nowMs + twoDays)) return "date not near now";
  if (!isInt(set.dayOfYear) || set.dayOfYear < 1 || set.dayOfYear > 366) return "dayOfYear";
  if (!isInt(set.target) || set.target < 0 || set.target > 366) return "target";
  if (set.mode === "challenge" && set.target !== set.dayOfYear) return "challenge target";
  if (!isInt(set.reps) || set.reps < 1 || set.reps > 1000) return "reps";
  if (!isInt(set.durationMs) || set.durationMs < set.reps * 250 || set.durationMs > 14_400_000) return "durationMs";
  if (!isInt(set.startedAt)) return "startedAt";
  if (!Array.isArray(set.repDetails) || set.repDetails.length !== set.reps) return "repDetails";
  if (typeof set.attempts !== "object" || set.attempts.counted !== set.reps) return "attempts.counted";
  if (typeof set.flags !== "object") return "flags";
  if (typeof set.verified !== "boolean") return "verified";
  if (typeof set.appVersion !== "string" || set.appVersion.length > 20) return "appVersion";
  return null;
}

const NOW = Date.UTC(2027, 0, 1, 9, 30); // 1 Jan 2027, 15:00 IST

function attempts(counted: number, other: Attempt["result"][] = []): Attempt[] {
  const out: Attempt[] = other.map((result) => ({ result, lowestElbow: 110 }));
  for (let i = 0; i < counted; i++) out.push({ result: "counted", lowestElbow: 80 });
  return out;
}

function input(over: Partial<BuildSetInput> = {}): BuildSetInput {
  const reps = over.reps ?? 5;
  return {
    mode: "challenge",
    date: "2027-01-01",
    dayOfYear: 1,
    target: 1,
    reps,
    durationMs: 14_233.7,
    startedAt: NOW - 20_000,
    repDetails: Array.from({ length: reps }, (_, i) => ({ t: 1000 + i * 1500.4, ms: 812.6, elbow: 78.4 })),
    attempts: attempts(reps, ["shallow", "knees"]),
    flags: { hiddenMs: 0, trackingLossPct: 3.2, avgFps: 27.4, rotatedFrame: false, motionSensor: "ok" },
    appVersion: "0.5.0",
    ...over,
  };
}

test("a normal challenge set passes every rule", () => {
  const set = buildSet(input())!;
  assert.equal(rulesAccept(set, "u1", NOW), null);
  assert.equal(set.verified, true);
  assert.equal(set.target, 1);
});

test("a free-train set passes (target 0)", () => {
  const set = buildSet(input({ mode: "free" }))!;
  assert.equal(set.target, 0);
  assert.equal(rulesAccept(set, "u1", NOW), null);
});

test("31 Dec in a leap year: 366-rep challenge set passes", () => {
  const now = Date.UTC(2028, 11, 31, 12);
  const set = buildSet(
    input({ date: "2028-12-31", dayOfYear: 366, target: 366, reps: 366, durationMs: 366 * 1100, attempts: attempts(366) }),
  )!;
  assert.equal(rulesAccept(set, "u1", now), null);
});

test("rushed reps shorter than the server minimum get a valid duration", () => {
  const set = buildSet(input({ reps: 20, durationMs: 3000, attempts: attempts(20) }))!;
  assert.equal(set.durationMs, 20 * 250);
  assert.equal(rulesAccept(set, "u1", NOW), null);
});

test("more than 200 attempts still pass (counted always equals reps)", () => {
  const many = attempts(250, Array(80).fill("shallow"));
  const set = buildSet(input({ reps: 250, durationMs: 300_000, attempts: many }))!;
  assert.equal(set.attempts.counted, 250);
  assert.equal(set.attempts.shallow, 80);
  assert.equal(rulesAccept(set, "u1", NOW), null);
});

test("missing rep details are padded so the count matches", () => {
  const set = buildSet(input({ reps: 4, repDetails: [{ t: 1, ms: 1, elbow: 1 }], attempts: attempts(4) }))!;
  assert.equal(set.repDetails.length, 4);
  assert.equal(rulesAccept(set, "u1", NOW), null);
});

test("all integer fields are integers (floats would be refused)", () => {
  const set = buildSet(input())!;
  for (const k of ["dayOfYear", "target", "reps", "durationMs", "startedAt"] as const) {
    assert.ok(Number.isInteger(set[k]), k);
  }
  for (const d of set.repDetails) assert.ok(Number.isInteger(d.t) && Number.isInteger(d.ms));
});

test("background time or patchy tracking marks the set unverified", () => {
  const bg = buildSet(input({ flags: { hiddenMs: 4000, trackingLossPct: 0, avgFps: 30, rotatedFrame: false, motionSensor: "ok" } }))!;
  const patchy = buildSet(input({ flags: { hiddenMs: 0, trackingLossPct: 40, avgFps: 30, rotatedFrame: false, motionSensor: "ok" } }))!;
  assert.equal(bg.verified, false);
  assert.equal(patchy.verified, false);
  assert.equal(rulesAccept(bg, "u1", NOW), null);
});

test("nothing to save when no reps were counted", () => {
  assert.equal(buildSet(input({ reps: 0, attempts: [] })), null);
});

test("the rules mirror itself rejects bad data (sanity check)", () => {
  const good = buildSet(input())!;
  assert.equal(rulesAccept({ ...good, date: "2026-12-20" }, "u1", NOW), "date not near now");
  assert.equal(rulesAccept({ ...good, durationMs: 100 }, "u1", NOW), "durationMs");
  assert.equal(rulesAccept({ ...good, reps: 6 }, "u1", NOW), "repDetails");
  assert.equal(rulesAccept({ ...good, target: 50 }, "u1", NOW), "challenge target");
  assert.equal(rulesAccept({ ...good, extra: 1 } as NewSet, "u1", NOW), "extra field");
});
