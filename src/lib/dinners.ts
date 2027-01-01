/**
 * Dinner accounting (pure, tested in tests/dinners.test.ts).
 *
 * Every missed day puts one dinner on your name. You claim "dinner done";
 * every other member at that moment must vote yes. One "no" rejects it.
 */

export type DinnerClaim = {
  id: string;
  uid: string;
  approvers: string[];
  votes: Record<string, boolean>;
  createdAtMs: number;
};

export type ClaimStatus = "approved" | "rejected" | "pending";

export function claimStatus(c: DinnerClaim): ClaimStatus {
  if (c.approvers.some((a) => c.votes[a] === false)) return "rejected";
  if (c.approvers.length > 0 && c.approvers.every((a) => c.votes[a] === true)) return "approved";
  return "pending";
}

/** People who still need to vote on a pending claim. */
export function waitingOn(c: DinnerClaim): string[] {
  return c.approvers.filter((a) => !(a in c.votes));
}

export function dinnersDue(missed: number, claims: DinnerClaim[], uid: string, year: string): number {
  const done = claims.filter(
    (c) => c.uid === uid && claimStatus(c) === "approved" && new Date(c.createdAtMs).getFullYear() === Number(year),
  ).length;
  return Math.max(0, missed - done);
}

/** Claims waiting for my vote (not mine, I'm an approver, not voted, not already rejected). */
export function needsMyVote(claims: DinnerClaim[], me: string): DinnerClaim[] {
  return claims.filter(
    (c) => c.uid !== me && c.approvers.includes(me) && !(me in c.votes) && claimStatus(c) === "pending",
  );
}
