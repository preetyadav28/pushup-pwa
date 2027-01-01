import { test } from "node:test";
import assert from "node:assert/strict";
import { claimStatus, dinnersDue, needsMyVote, waitingOn, type DinnerClaim } from "../src/lib/dinners";

const t = new Date(2027, 2, 1).getTime();
const claim = (votes: Record<string, boolean>, uid = "a", approvers = ["b", "c"]): DinnerClaim => ({
  id: Math.random().toString(36),
  uid,
  approvers,
  votes,
  createdAtMs: t,
});

test("claim needs every approver; one no rejects", () => {
  assert.equal(claimStatus(claim({})), "pending");
  assert.equal(claimStatus(claim({ b: true })), "pending");
  assert.equal(claimStatus(claim({ b: true, c: true })), "approved");
  assert.equal(claimStatus(claim({ b: true, c: false })), "rejected");
  assert.equal(claimStatus(claim({ b: false })), "rejected");
  assert.deepEqual(waitingOn(claim({ b: true })), ["c"]);
});

test("dinners due = missed days minus approved claims this year", () => {
  const claims = [claim({ b: true, c: true }), claim({ b: true, c: false }), claim({ b: true }), claim({ b: true, c: true }, "b", ["a", "c"])];
  assert.equal(dinnersDue(3, claims, "a", "2027"), 2);
  assert.equal(dinnersDue(0, claims, "a", "2027"), 0); // never negative
  assert.equal(dinnersDue(3, claims, "a", "2028"), 3); // last year's dinners don't count
});

test("my confirmations: pending, not mine, not voted", () => {
  const claims = [claim({}), claim({ b: true }), claim({ c: false }), claim({}, "b", ["a", "c"])];
  assert.equal(needsMyVote(claims, "b").length, 1); // only the first (second: voted; third: rejected; fourth: mine)
  assert.equal(needsMyVote(claims, "c").length, 3); // first, second, and b's claim
});
