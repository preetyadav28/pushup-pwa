"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import Avatar from "@/components/Avatar";
import DinnerConfirmations from "@/components/DinnerConfirmations";
import { useEveryone } from "@/hooks/useEveryone";
import { claimStatus, waitingOn } from "@/lib/dinners";
import { cancelClaim, ClaimError, createClaim } from "@/lib/people";

function when(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Dinners({ user }: { user: User }) {
  const { rows, claims, loading, error } = useEveryone(true);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const nameOf = (uid: string) => rows.find((r) => r.uid === uid)?.name ?? "Someone";

  const me = rows.find((r) => r.uid === user.uid);
  const myPending = claims.find((c) => c.uid === user.uid && claimStatus(c) === "pending");
  const sorted = [...rows].sort((a, b) => b.dinnersDue - a.dinnersDue || a.name.localeCompare(b.name));
  const totalDue = rows.reduce((n, r) => n + r.dinnersDue, 0);
  const totalAll = rows.reduce((n, r) => n + r.dinnersTotal, 0);
  const history = [...claims].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 20);

  const claim = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await createClaim(user.uid);
    } catch (err) {
      console.error("Claim failed:", err);
      setActionError(err instanceof ClaimError ? err.message : "Couldn't send it. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await cancelClaim(id);
    } catch (err) {
      console.error("Cancel failed:", err);
      setActionError("Couldn't withdraw it. Someone may have already answered.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen page">
      <h1 className="page__title">Dinners</h1>
      <p className="page__intro">
        Miss a day, even by one pushup, and you owe the group a dinner. Total counts every dinner owed this year,
        including ones already hosted.
      </p>
      {error && <p className="card__text">{error}</p>}

      <DinnerConfirmations claims={claims} rows={rows} me={user.uid} />

      {me && me.dinnersDue > 0 && (
        <section className="card owe">
          <p className="owe__text">
            You owe <strong>{me.dinnersDue}</strong> dinner{me.dinnersDue === 1 ? "" : "s"}.
          </p>
          {myPending ? (
            <>
              <p className="card__text owe__wait">
                Waiting for {waitingOn(myPending).map(nameOf).join(", ")} to confirm your dinner.
              </p>
              {Object.keys(myPending.votes).length === 0 && (
                <button className="btn btn--ghost" disabled={busy} onClick={() => cancel(myPending.id)}>
                  Withdraw
                </button>
              )}
            </>
          ) : (
            <>
              <button className="btn btn--primary" disabled={busy} onClick={claim}>
                {busy ? "Sending…" : "I've hosted a dinner"}
              </button>
              <p className="card__text owe__wait">Everyone else has to confirm it before it comes off your count.</p>
            </>
          )}
          {actionError && <p className="form-error">{actionError}</p>}
        </section>
      )}

      <section className="card board">
        <div className="card__row board__head">
          <h2 className="card__heading">Dinners</h2>
          {!loading && (
            <span className="everyone__count">
              {totalDue} due · {totalAll} total
            </span>
          )}
        </div>
        {loading && rows.length === 0 ? (
          <p className="card__text">Loading…</p>
        ) : (
          <ul className="board__list">
            {sorted.map((r) => (
              <li key={r.uid} className={`board__row ${r.uid === user.uid ? "board__row--me" : ""}`}>
                <Avatar name={r.name} photoURL={r.photo} size={36} />
                <span className="board__name">
                  <span className="board__nametext">{r.name}</span>
                  {r.uid === user.uid && <small>you</small>}
                </span>
                <span className="dinner-nums">
                  <span className={`dinner-num ${r.dinnersDue > 0 ? "dinner-num--due" : ""}`}>
                    <strong>{r.dinnersDue}</strong>
                    <small>due</small>
                  </span>
                  <span className="dinner-num">
                    <strong>{r.dinnersTotal}</strong>
                    <small>total</small>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {history.length > 0 && (
        <section className="card">
          <h2 className="card__heading">Dinner log</h2>
          <ul className="claimlog">
            {history.map((c) => {
              const st = claimStatus(c);
              return (
                <li key={c.id} className="claimlog__item">
                  <span>
                    {nameOf(c.uid)} · {when(c.createdAtMs)}
                  </span>
                  <span className={`claimlog__status claimlog__status--${st}`}>
                    {st === "approved" ? "Confirmed" : st === "rejected" ? "Rejected" : "Waiting"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <BottomNav />
    </main>
  );
}

export default function DinnersPage() {
  return <RequireAuth>{(user) => <Dinners user={user} />}</RequireAuth>;
}
