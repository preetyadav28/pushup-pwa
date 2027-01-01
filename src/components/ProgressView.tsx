"use client";

import { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import YearCalendar from "@/components/YearCalendar";
import { useDays } from "@/hooks/useDays";
import { useToday } from "@/hooks/useTodaySets";
import { getDb } from "@/lib/firebase";
import { missedDays, parseKey, records, streaks, yearGrid } from "@/lib/stats";
import type { UserProfile } from "@/lib/types";
import { fetchBestSet } from "@/lib/sets";

function shortDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** The Progress tab for any member (yours, or a friend's). */
export default function ProgressView({ uid }: { uid: string }) {
  const today = useToday();
  const { days, loading, error } = useDays(uid);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(
    () =>
      onSnapshot(
        doc(getDb(), "users", uid),
        (s) => setProfile(s.exists() ? (s.data() as UserProfile) : null),
        (err) => console.error("Profile failed:", err),
      ),
    [uid],
  );

  // Re-check the best set whenever a new set lands (the day totals change).
  const [bestSet, setBestSet] = useState<{ reps: number; date: string } | null | undefined>(undefined);
  const totalSets = days.reduce((n, d) => n + d.sets, 0);
  useEffect(() => {
    fetchBestSet(uid)
      .then(setBestSet)
      .catch((err) => {
        console.error("Best set failed:", err);
        setBestSet(null);
      });
  }, [uid, totalSets]);

  const year = parseKey(today.date).y;
  const s = useMemo(() => streaks(days, today.date), [days, today.date]);
  const r = useMemo(() => records(days, today.date), [days, today.date]);
  const missed = useMemo(
    () => (profile ? missedDays(days, profile.startDate ?? null, today.date).length : null),
    [days, profile, today.date],
  );
  // Until the profile arrives, don't mark anything missed.
  const startDate = profile ? profile.startDate ?? null : today.date;
  const weeks = useMemo(() => yearGrid(days, year, today.date, startDate), [days, year, today.date, startDate]);

  return (
    <>
      {error && <p className="card__text">{error}</p>}
      <section className="tiles">
        <div className="tile">
          <p className="tile__label">Current streak</p>
          <p className="tile__value">
            {loading ? "…" : s.current}
            <small> day{s.current === 1 ? "" : "s"}</small>
          </p>
          <p className="tile__sub">best {s.best}</p>
        </div>
        <div className="tile">
          <p className="tile__label">Days missed</p>
          <p className={`tile__value ${missed ? "tile__value--bad" : ""}`}>{loading || missed === null ? "…" : missed}</p>
          <p className="tile__sub">in {year}</p>
        </div>
        <div className="tile">
          <p className="tile__label">Best set</p>
          <p className="tile__value">{bestSet === undefined ? "…" : bestSet ? bestSet.reps : "—"}</p>
          <p className="tile__sub">{bestSet ? shortDate(bestSet.date) : bestSet === null ? "No sets yet" : " "}</p>
        </div>
        <div className="tile">
          <p className="tile__label">Days completed</p>
          <p className="tile__value">
            {r.completedThisYear}
            <small> / {r.daysSoFar}</small>
          </p>
          <p className="tile__sub">in {year}</p>
        </div>
        <div className="tile tile--wide">
          <p className="tile__label">Total pushups</p>
          <p className="tile__value">{r.totalReps.toLocaleString()}</p>
          <p className="tile__sub">all time</p>
        </div>
      </section>

      <section className="card">
        <h2 className="card__heading">{year} challenge</h2>
        <YearCalendar weeks={weeks} today={today.date} />
      </section>
    </>
  );
}
