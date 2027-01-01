import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  lastNDays,
  records,
  streaks,
  targetFor,
  yearGrid,
  type DaySummary,
} from "../src/lib/stats";

function day(date: string, reps: number): DaySummary {
  const target = targetFor(date);
  return { date, dayOfYear: target, target, reps, verifiedReps: reps, sets: reps ? 1 : 0 };
}

test("addDays crosses months, years and leap days", () => {
  assert.equal(addDays("2027-01-31", 1), "2027-02-01");
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("target is the day of the year", () => {
  assert.equal(targetFor("2027-01-01"), 1);
  assert.equal(targetFor("2027-04-10"), 100);
  assert.equal(targetFor("2028-12-31"), 366);
});

test("current streak counts back from today when today is complete", () => {
  const days = [day("2027-01-01", 1), day("2027-01-02", 2), day("2027-01-03", 5)];
  assert.deepEqual(streaks(days, "2027-01-03"), { current: 3, best: 3 });
});

test("an unfinished today doesn't break the streak yet", () => {
  const days = [day("2027-01-01", 1), day("2027-01-02", 2), day("2027-01-03", 1)];
  assert.deepEqual(streaks(days, "2027-01-03"), { current: 2, best: 2 });
});

test("a missed day resets the current streak but keeps the best", () => {
  const days = [
    day("2027-01-01", 1), day("2027-01-02", 2), day("2027-01-03", 3), // 3-day run
    day("2027-01-04", 0), // missed
    day("2027-01-05", 5), day("2027-01-06", 6),
  ];
  assert.deepEqual(streaks(days, "2027-01-06"), { current: 2, best: 3 });
});

test("partial days don't count toward streaks", () => {
  const days = [day("2027-01-09", 9), day("2027-01-10", 7), day("2027-01-11", 11)];
  assert.deepEqual(streaks(days, "2027-01-11"), { current: 1, best: 1 });
});

test("streaks continue across the new year", () => {
  const days = [day("2027-12-30", 364), day("2027-12-31", 365), day("2028-01-01", 1)];
  assert.deepEqual(streaks(days, "2028-01-01"), { current: 3, best: 3 });
});

test("records: total, best day, completed days this year", () => {
  const days = [day("2027-01-01", 12), day("2027-01-02", 31), day("2027-01-03", 2), day("2027-01-05", 1)];
  const r = records(days, "2027-01-05");
  assert.equal(r.totalReps, 46);
  assert.deepEqual(r.bestDay, { date: "2027-01-02", reps: 31 });
  assert.equal(r.completedThisYear, 2); // 1 Jan (12 ≥ 1), 2 Jan (31 ≥ 2); 3 Jan 2 < 3; 5 Jan 1 < 5
  assert.equal(r.daysSoFar, 5);
});

test("multiple sets on day 100 add up toward the target", () => {
  // Two sets, 31 + 69, stored as one daily summary of 100.
  const r = records([{ ...day("2027-04-10", 100), sets: 2 }], "2027-04-10");
  assert.equal(r.completedThisYear, 1);
});

test("last N days are zero-filled, oldest first", () => {
  const out = lastNDays([day("2027-01-03", 4)], "2027-01-04", 4);
  assert.deepEqual(out.map((d) => [d.date, d.reps, d.target, d.complete]), [
    ["2027-01-01", 0, 1, false],
    ["2027-01-02", 0, 2, false],
    ["2027-01-03", 4, 3, true],
    ["2027-01-04", 0, 4, false],
  ]);
});

test("year grid: 1 Jan 2027 (a Friday) sits on the Friday row; statuses are right", () => {
  const weeks = yearGrid([day("2027-01-01", 1), day("2027-01-02", 1)], 2027, "2027-01-03");
  const first = weeks[0];
  assert.equal(first.filter((c) => c.status === "pad").length, 4); // Mon–Thu padding
  assert.equal(first[4].date, "2027-01-01");
  assert.equal(first[4].status, "done");
  assert.equal(first[5].status, "partial"); // 2 Jan: 1 of 2, day is over (counts as missed)
  assert.equal(first[6].status, "today"); // 3 Jan = today, nothing yet
  assert.equal(weeks[1][0].status, "future"); // 4 Jan
  const dated = weeks.flat().filter((c) => c.date);
  assert.equal(dated.length, 365);
});

import { missedDays } from "../src/lib/stats";

test("missed days: joining day free, short by one counts, today not counted", () => {
  const d = (date: string, reps: number) => ({ date, dayOfYear: 0, target: 0, reps, verifiedReps: reps, sets: 1 });
  // Joined 1 Jan. 2 Jan (target 2) done, 3 Jan (target 3) only 2, 4 Jan nothing, 5 Jan is today.
  const days = [d("2027-01-01", 0), d("2027-01-02", 2), d("2027-01-03", 2)];
  assert.deepEqual(missedDays(days, "2027-01-01", "2027-01-05"), ["2027-01-03", "2027-01-04"]);
});

test("missed days: only this year, and not before joining", () => {
  assert.deepEqual(missedDays([], "2026-12-20", "2027-01-03"), ["2027-01-01", "2027-01-02"]);
  assert.deepEqual(missedDays([], "2027-03-10", "2027-03-10"), []);
  assert.deepEqual(missedDays([], "2027-03-10", "2027-03-12"), ["2027-03-11"]);
  assert.deepEqual(missedDays([], null, "2027-01-02"), ["2027-01-01"]);
});

test("year grid: red only for days that count as missed", () => {
  const d = (date: string, reps: number) => ({ date, dayOfYear: 0, target: 0, reps, verifiedReps: reps, sets: 1 });
  // Joined 3 Jan; today is 7 Jan with 3 of 7 done.
  const cells = yearGrid([d("2027-01-04", 4), d("2027-01-05", 1), d("2027-01-07", 3)], 2027, "2027-01-07", "2027-01-03")
    .flat()
    .filter((c) => c.date && c.date <= "2027-01-08");
  assert.deepEqual(
    cells.map((c) => [c.date, c.status]),
    [
      ["2027-01-01", "none"], // before joining
      ["2027-01-02", "none"],
      ["2027-01-03", "none"], // joining day is free
      ["2027-01-04", "done"],
      ["2027-01-05", "partial"], // 1 of 5: partly done, still missed
      ["2027-01-06", "missed"], // nothing
      ["2027-01-07", "today-partial"], // today, 3 of 7 so far
      ["2027-01-08", "future"],
    ],
  );
});
