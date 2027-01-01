import { test } from "node:test";
import assert from "node:assert/strict";
import { challengeTarget, dayOfYear, daysInYear, localDateKey } from "../src/lib/dates";

test("1 January is day 1", () => {
  assert.equal(dayOfYear(new Date(2027, 0, 1)), 1);
  assert.equal(challengeTarget(new Date(2027, 0, 1, 23, 59)), 1);
});

test("31 December is 365, or 366 in a leap year", () => {
  assert.equal(dayOfYear(new Date(2027, 11, 31)), 365);
  assert.equal(dayOfYear(new Date(2028, 11, 31)), 366);
  assert.equal(daysInYear(2027), 365);
  assert.equal(daysInYear(2028), 366);
  assert.equal(daysInYear(2100), 365);
  assert.equal(daysInYear(2000), 366);
});

test("29 February and 1 March in a leap year", () => {
  assert.equal(dayOfYear(new Date(2028, 1, 29)), 60);
  assert.equal(dayOfYear(new Date(2028, 2, 1)), 61);
  assert.equal(dayOfYear(new Date(2027, 2, 1)), 60);
});

test("every day of the year is numbered once, in order (DST-safe)", () => {
  for (const year of [2027, 2028]) {
    const d = new Date(year, 0, 1, 12);
    for (let i = 1; i <= daysInYear(year); i++) {
      assert.equal(dayOfYear(d), i);
      d.setDate(d.getDate() + 1);
    }
  }
});

test("local date keys are zero-padded", () => {
  assert.equal(localDateKey(new Date(2027, 0, 5)), "2027-01-05");
  assert.equal(localDateKey(new Date(2027, 11, 31)), "2027-12-31");
});
