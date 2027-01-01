"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import DailyChart from "@/components/DailyChart";
import YearCalendar from "@/components/YearCalendar";
import { useDays } from "@/hooks/useDays";
import { useToday } from "@/hooks/useTodaySets";
import { fetchBestSet, type SavedSet } from "@/lib/sets";
import { lastNDays, parseKey, records, streaks, yearGrid } from "@/lib/stats";

function shortDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Progress({ uid }: { uid: string }) {
  const today = useToday();
  const { days, loading, error } = useDays(uid);
  const [bestSet, setBestSet] = useState<SavedSet | null>(null);

  // Re-fetch the best set whenever a new day summary arrives (i.e. new sets).
  const totalSets = days.reduce((n, d) => n + d.sets, 0);
  useEffect(() => {
    fetchBestSet(uid)
      .then(setBestSet)
      .catch((err) => console.error("Best set failed:", err));
  }, [uid, totalSets]);

  const year = parseKey(today.date).y;
  const s = useMemo(() => streaks(days, today.date), [days, today.date]);
  const r = useMemo(() => records(days, today.date), [days, today.date]);
  const chart = useMemo(() => lastNDays(days, today.date, 30), [days, today.date]);
  const weeks = useMemo(() => yearGrid(days, year, today.date), [days, year, today.date]);

  return (
    <main className="screen page">
      <h1 className="page__title">Progress</h1>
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
          <p className="tile__label">Best set</p>
          <p className="tile__value">{bestSet ? bestSet.reps : "—"}</p>
          <p className="tile__sub">{bestSet ? shortDate(bestSet.date) : "No sets yet"}</p>
        </div>
        <div className="tile">
          <p className="tile__label">Total pushups</p>
          <p className="tile__value">{r.totalReps.toLocaleString()}</p>
          <p className="tile__sub">all time</p>
        </div>
        <div className="tile">
          <p className="tile__label">Days completed</p>
          <p className="tile__value">
            {r.completedThisYear}
            <small> / {r.daysSoFar}</small>
          </p>
          <p className="tile__sub">in {year}</p>
        </div>
      </section>

      <section className="card">
        <h2 className="card__heading">Last 30 days</h2>
        <DailyChart data={chart} />
      </section>

      <section className="card">
        <h2 className="card__heading">{year} challenge</h2>
        <YearCalendar weeks={weeks} today={today.date} />
      </section>

      <Link href="/history" className="card history-link">
        <span>
          <strong>Set history</strong>
          <small>Every set you&apos;ve recorded</small>
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </Link>

      <BottomNav />
    </main>
  );
}

export default function ProgressPage() {
  return <RequireAuth>{(user) => <Progress uid={user.uid} />}</RequireAuth>;
}
