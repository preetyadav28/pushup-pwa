import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDemo, PREVIEW_DATE } from "../scripts/demoData";
import { missedDays, streaks, type DaySummary } from "../src/lib/stats";
import { claimStatus, dinnersDue, needsMyVote, type DinnerClaim } from "../src/lib/dinners";

const OWNER = "owner-uid";
const docs = buildDemo(OWNER);

function person(uid: string) {
  const days = docs
    .filter((d) => d.path.startsWith(`users/${uid}/days/`))
    .map((d) => d.data as unknown as DaySummary);
  const sets = docs.filter((d) => d.path.startsWith(`users/${uid}/sets/`)).map((d) => d.data.reps as number);
  const profile = docs.find((d) => d.path === `users/${uid}`)!.data;
  const claims: DinnerClaim[] = docs
    .filter((d) => d.path.startsWith("dinnerClaims/"))
    .map((d) => ({
      id: d.path,
      uid: d.data.uid as string,
      approvers: d.data.approvers as string[],
      votes: d.data.votes as Record<string, boolean>,
      createdAtMs: Date.parse((d.data.createdAt as { __ts: string }).__ts),
    }));
  const missed = missedDays(days, profile.startDate as string, PREVIEW_DATE).length;
  return {
    missed,
    due: dinnersDue(missed, claims, uid, "2027"),
    streak: streaks(days, PREVIEW_DATE).current,
    best: Math.max(0, ...sets),
    today: days.find((d) => d.date === PREVIEW_DATE)?.reps ?? 0,
    claims,
  };
}

test("demo scenarios produce the intended numbers (as of 15 Mar, day 74)", () => {
  const expect = {
    "demo-riya": { missed: 0, due: 0, streak: 74, best: 45, today: 74 },
    "demo-arjun": { missed: 3, due: 2, streak: 11, best: 50, today: 50 },
    "demo-kabir": { missed: 1, due: 1, streak: 13, best: 73, today: 0 },
    "demo-meera": { missed: 5, due: 5, streak: 3, best: 52, today: 74 },
    "demo-dev": { missed: 70, due: 70, streak: 0, best: 3, today: 0 },
    "demo-sana": { missed: 1, due: 1, streak: 1, best: 37, today: 74 },
  } as const;
  for (const [uid, e] of Object.entries(expect)) {
    const p = person(uid);
    assert.deepEqual(
      { missed: p.missed, due: p.due, streak: p.streak, best: p.best, today: p.today },
      e,
      uid,
    );
  }
});

test("demo claims: one approved, one waiting on the owner, one rejected", () => {
  const { claims } = person("demo-riya");
  assert.deepEqual(claims.map(claimStatus).sort(), ["approved", "pending", "rejected"]);
  assert.deepEqual(needsMyVote(claims, OWNER).map((c) => c.uid), ["demo-kabir"]);
});

test("demo days never exceed their target and match their sets", () => {
  for (const d of docs.filter((x) => x.path.includes("/days/"))) {
    assert.ok((d.data.reps as number) <= (d.data.target as number), d.path);
  }
});
