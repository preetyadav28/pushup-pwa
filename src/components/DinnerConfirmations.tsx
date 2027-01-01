"use client";

import { useState } from "react";
import { needsMyVote } from "@/lib/dinners";
import { voteOnClaim } from "@/lib/groups";
import type { GroupData } from "@/hooks/useCircle";

/** "B says their dinner is done. True?" — one block per claim waiting on me, in any of my groups. */
export default function DinnerConfirmations({
  groups,
  nameOf,
  me,
}: {
  groups: GroupData[];
  nameOf: (uid: string) => string;
  me: string;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = groups
    .flatMap((g) => needsMyVote(g.claims, me).map((c) => ({ g, c })))
    .sort((a, b) => a.c.createdAtMs - b.c.createdAtMs);
  if (waiting.length === 0) return null;

  const vote = async (groupId: string, claimId: string, yes: boolean) => {
    setBusy(claimId);
    setError(null);
    try {
      await voteOnClaim(groupId, claimId, me, yes);
    } catch (err) {
      console.error("Vote failed:", err);
      setError("Couldn't save your answer. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {waiting.map(({ g, c }) => (
        <section key={c.id} className="card confirm" aria-live="polite">
          <p className="confirm__text">
            <strong>{nameOf(c.uid)}</strong> says they&apos;ve hosted their dinner
            {groups.length > 1 && (
              <>
                {" "}
                for <strong>{g.name}</strong>
              </>
            )}
            . Is that true?
          </p>
          <div className="confirm__actions">
            <button className="btn btn--ghost" disabled={busy === c.id} onClick={() => vote(g.id, c.id, false)}>
              No
            </button>
            <button className="btn btn--primary" disabled={busy === c.id} onClick={() => vote(g.id, c.id, true)}>
              Yes, it&apos;s done
            </button>
          </div>
        </section>
      ))}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
