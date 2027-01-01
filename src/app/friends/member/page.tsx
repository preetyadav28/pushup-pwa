"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import DailyChart from "@/components/DailyChart";
import YearCalendar from "@/components/YearCalendar";
import { useToday } from "@/hooks/useTodaySets";
import { getDb } from "@/lib/firebase";
import { fetchAllDays } from "@/lib/groups";
import { lastNDays, parseKey, records, streaks, yearGrid, type DaySummary } from "@/lib/stats";

function shortDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function MemberStats({ uid, groupId }: { uid: string; groupId: string | null }) {
  const today = useToday();
  const [name, setName] = useState("Friend");
  const [photo, setPhoto] = useState<string | null>(null);
  const [days, setDays] = useState<DaySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDoc(doc(getDb(), "users", uid))
      .then((s) => {
        if (!s.exists()) return;
        setName(String(s.data().displayName ?? "Friend"));
        setPhoto((s.data().photoURL as string | null) ?? null);
      })
      .catch((err) => console.error("Profile failed:", err));
    fetchAllDays(uid)
      // Friends see camera-verified reps, same as the leaderboard.
      .then((all) => setDays(all.map((d) => ({ ...d, reps: d.verifiedReps }))))
      .catch((err) => {
        console.error("Friend days failed:", err);
        setError("You can only see stats of people in your groups.");
      })
      .finally(() => setLoading(false));
  }, [uid]);

  const year = parseKey(today.date).y;
  const s = useMemo(() => streaks(days, today.date), [days, today.date]);
  const r = useMemo(() => records(days, today.date), [days, today.date]);
  const chart = useMemo(() => lastNDays(days, today.date, 30), [days, today.date]);
  const weeks = useMemo(() => yearGrid(days, year, today.date), [days, year, today.date]);
  const todayReps = days.find((d) => d.date === today.date)?.reps ?? 0;
  const first = name.split(" ")[0];

  return (
    <main className="screen page page--sub">
      <BackHeader title={first} fallback={groupId ? `/friends/group?id=${groupId}` : "/friends"} />
      <section className="member-head">
        <Avatar name={name} photoURL={photo} size={56} />
        <div>
          <p className="member-head__name">{name}</p>
          <p className="member-head__today">
            Today: {loading ? "…" : `${todayReps} / ${today.target}`}
            {!loading && todayReps >= today.target && " ✓"}
          </p>
        </div>
      </section>

      {error ? (
        <p className="card__text">{error}</p>
      ) : (
        <>
          <section className="card streak">
            <div>
              <p className="streak__label">Current streak</p>
              <p className="streak__value">
                {loading ? "…" : s.current}
                <small> day{s.current === 1 ? "" : "s"}</small>
              </p>
            </div>
            <div className="streak__best">
              <span>Best</span>
              <strong>{loading ? "…" : s.best}</strong>
            </div>
          </section>

          <section className="tiles">
            <div className="tile">
              <p className="tile__label">Best day</p>
              <p className="tile__value">{r.bestDay ? r.bestDay.reps : "—"}</p>
              <p className="tile__sub">{r.bestDay ? shortDate(r.bestDay.date) : "No sets yet"}</p>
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
              <p className="tile__sub">all time, camera-verified</p>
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
        </>
      )}
    </main>
  );
}

function FromParams() {
  const params = useSearchParams();
  const uid = params.get("uid");
  if (!uid) {
    return (
      <main className="screen page page--sub">
        <BackHeader title="Friend" fallback="/friends" />
        <p className="card__text">No friend selected.</p>
      </main>
    );
  }
  return <MemberStats uid={uid} groupId={params.get("g")} />;
}

export default function MemberPage() {
  return (
    <RequireAuth>
      {() => (
        <Suspense fallback={null}>
          <FromParams />
        </Suspense>
      )}
    </RequireAuth>
  );
}
