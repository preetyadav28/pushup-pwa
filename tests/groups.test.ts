import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGroupName, isValidCode, normalizeCode, randomCode } from "../src/lib/codes";
import { groupStart, missedDays } from "../src/lib/stats";

test("invite codes: 6 chars, no look-alikes, normalized input", () => {
  for (let i = 0; i < 500; i++) {
    const c = randomCode();
    assert.ok(isValidCode(c), c);
    assert.ok(!/[01OIL]/.test(c), c);
  }
  assert.equal(normalizeCode(" ab-c 7k9 "), "ABC7K9");
  assert.equal(isValidCode("ABC0K9"), false);
  assert.equal(cleanGroupName("  Morning   crew  "), "Morning crew");
  assert.equal(cleanGroupName("x".repeat(60)).length, 40);
});

test("group missed days count from the later of app join and group join", () => {
  assert.equal(groupStart("2027-01-01", "2027-03-01"), "2027-03-01");
  assert.equal(groupStart("2027-02-01", "2027-01-15"), "2027-02-01");
  assert.equal(groupStart(null, "2027-01-15"), "2027-01-15");
  // Joined the app 1 Jan, did nothing; joined this group 10 Jan; today 12 Jan.
  // In the group only 11 Jan counts (10 Jan is the free joining day).
  assert.deepEqual(missedDays([], groupStart("2027-01-01", "2027-01-10"), "2027-01-12"), ["2027-01-11"]);
});
