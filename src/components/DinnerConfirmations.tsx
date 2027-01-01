"use client";

import { useState } from "react";
import { needsMyVote, type DinnerClaim } from "@/lib/dinners";
import { voteOnClaim } from "@/lib/people";
import type { PersonRow } from "@/hooks/useEveryone";

/** "B says their dinner is done. True?" — one block per claim waiting on me. */
export default function DinnerConfirmations({ claims, rows, me }: { claims: DinnerClaim[]; rows: PersonRow[]; me: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mine = needsMyVote(claims, me).sort((a, b) => a.createdAtMs - b.createdAtMs);
  if (mine.length === 0) return null;
  const nameOf = (uid: string) => rows.find((r) => r.uid === uid)?.name ?? "Someone";

  const vote = async (id: string, yes: boolean) => {
    setBusy(id);
    setError(null);
    try {
      await voteOnClaim(id, me, yes);
    } catch (err) {
      console.error("Vote failed:", err);
      setError("Couldn't save your answer. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {mine.map((c) => (
        <section key={c.id} className="card confirm" aria-live="polite">
          <p className="confirm__text">
            <strong>{nameOf(c.uid)}</strong> says they&apos;ve hosted their dinner. Is that true?
          </p>
          <div className="confirm__actions">
            <button className="btn btn--ghost" disabled={busy === c.id} onClick={() => vote(c.id, false)}>
              No
            </button>
            <button className="btn btn--primary" disabled={busy === c.id} onClick={() => vote(c.id, true)}>
              Yes, it&apos;s done
            </button>
          </div>
        </section>
      ))}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
