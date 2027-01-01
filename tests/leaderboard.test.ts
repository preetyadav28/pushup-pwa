import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidCode,
  leaderboard,
  normalizeCode,
  periodStart,
  randomCode,
  type MemberData,
} from "../src/lib/leaderboard";
import { targetFor, type DaySummary } from "../src/lib/stats";

function day(date: string, reps: number, verified = reps): DaySummary {
  const t = targetFor(date);
  return { date, dayOfYear: t, target: t, reps, verifiedReps: verified, sets: 1 };
}
function member(uid: string, name: string, days: DaySummary[], yearVerified = 0): MemberData {
  return { uid, name, photoURL: null, days, yearVerified };
}

test("period starts: week begins Monday, month on the 1st", () => {
  // 1 Jan 2027 is a Friday.
  assert.equal(periodStart("2027-01-01", "week"), "2026-12-28");
  assert.equal(periodStart("2027-01-04", "week"), "2027-01-04"); // Monday itself
  assert.equal(periodStart("2027-01-10", "week"), "2027-01-04"); // Sunday
  assert.equal(periodStart("2027-02-17", "month"), "2027-02-01");
  assert.equal(periodStart("2027-02-17", "year"), "2027-01-01");
  assert.equal(periodStart("2027-02-17", "today"), "2027-02-17");
});

test("today board ranks verified reps and marks challenge completion", () => {
  const today = "2027-01-05"; // target 5
  const rows = leaderboard(
    [
      member("a", "Asha", [day(today, 12)]),
      member("b", "Bo", [day(today, 4)]),
      member("c", "Cy", [day(today, 20, 3)]), // 20 counted, only 3 verified
    ],
    "today",
    today,
  );
  assert.deepEqual(rows.map((r) => [r.name, r.value, r.rank, r.complete]), [
    ["Asha", 12, 1, true],
    ["Bo", 4, 2, false],
    ["Cy", 3, 3, false],
  ]);
});

test("week board sums Monday→today only", () => {
  const rows = leaderboard(
    [member("a", "Asha", [day("2027-01-03", 50), day("2027-01-04", 4), day("2027-01-06", 6)])],
    "week",
    "2027-01-06",
  );
  assert.equal(rows[0].value, 10); // 3 Jan (Sunday) belongs to last week
});

test("ties share a rank, then sort by name", () => {
  const today = "2027-01-02";
  const rows = leaderboard(
    [member("z", "Zed", [day(today, 5)]), member("a", "Amy", [day(today, 5)]), member("m", "Max", [day(today, 9)]), member("n", "Nia", [])],
    "today",
    today,
  );
  assert.deepEqual(rows.map((r) => [r.name, r.rank]), [["Max", 1], ["Amy", 2], ["Zed", 2], ["Nia", 4]]);
});

test("streak board uses verified reps", () => {
  const rows = leaderboard(
    [
      member("a", "Asha", [day("2027-01-01", 1), day("2027-01-02", 2), day("2027-01-03", 3)]),
      member("b", "Bo", [day("2027-01-01", 1), day("2027-01-02", 2, 0), day("2027-01-03", 3)]),
    ],
    "streak",
    "2027-01-03",
  );
  assert.deepEqual(rows.map((r) => [r.name, r.value]), [["Asha", 3], ["Bo", 1]]);
});

test("year board uses the validated yearly total", () => {
  const rows = leaderboard([member("a", "Asha", [], 900), member("b", "Bo", [], 1200)], "year", "2027-06-01");
  assert.deepEqual(rows.map((r) => [r.name, r.value]), [["Bo", 1200], ["Asha", 900]]);
});

test("invite codes: 6 chars, no look-alikes, normalized input", () => {
  for (let i = 0; i < 500; i++) {
    const c = randomCode();
    assert.ok(isValidCode(c), c);
    assert.ok(!/[01OIL]/.test(c), c);
  }
  assert.equal(normalizeCode(" ab-c 7k9 "), "ABC7K9");
  assert.equal(isValidCode("ABC7K9"), true);
  assert.equal(isValidCode("ABC0K9"), false); // 0 isn't used
  assert.equal(isValidCode("ABC7K"), false);
});
