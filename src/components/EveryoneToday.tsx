"use client";

import Link from "next/link";
import Avatar from "@/components/Avatar";
import type { PersonRow } from "@/hooks/useCircle";

/** Who's done today's challenge, and how many days each person has missed. */
export default function EveryoneToday({
  rows,
  me,
  loading,
  title = "Everyone today",
}: {
  rows: PersonRow[];
  me: string;
  loading: boolean;
  title?: string;
}) {
  const sorted = [...rows].sort(
    (a, b) => Number(b.uid === me) - Number(a.uid === me) || Number(b.done) - Number(a.done) || a.name.localeCompare(b.name),
  );
  const doneCount = rows.filter((r) => r.done).length;
  return (
    <section className="card everyone">
      <div className="card__row">
        <h2 className="card__heading">{title}</h2>
        {!loading && rows.length > 0 && (
          <span className="everyone__count">
            {doneCount}/{rows.length} done
          </span>
        )}
      </div>
      {loading && rows.length === 0 ? (
        <p className="card__text">Loading…</p>
      ) : (
        <ul className="everyone__list">
          {sorted.map((r) => (
            <li key={r.uid}>
              <Link href={r.uid === me ? "/progress" : `/friends/member?uid=${r.uid}`} className="everyone__row">
                <Avatar name={r.name} photoURL={r.photo} size={36} />
                <span className="everyone__main">
                  <span className="everyone__name">
                    <span className="everyone__nametext">{r.name}</span>
                    {r.uid === me && <small>you</small>}
                  </span>
                  <span className={`everyone__missed ${r.missed > 0 ? "everyone__missed--bad" : ""}`}>
                    {r.missed === 0 ? "No days missed" : `${r.missed} day${r.missed === 1 ? "" : "s"} missed`}
                  </span>
                </span>
                {r.done ? (
                  <span className="everyone__status everyone__status--done">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" aria-hidden="true">
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                    Done
                  </span>
                ) : (
                  <span className="everyone__status">
                    {r.todayReps}/{r.target}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
