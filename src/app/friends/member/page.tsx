"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import DailyChart from "@/components/DailyChart";
import YearCalendar from "@/components/YearCalendar";
import { useEveryone } from "@/hooks/useEveryone";
import { lastNDays, parseKey, records, yearGrid } from "@/lib/stats";

function MemberStats({ uid }: { uid: string }) {
  const { rows, loading, today } = useEveryone(true);
  const row = rows.find((r) => r.uid === uid);
  const days = useMemo(() => row?.days ?? [], [row]);
  const year = parseKey(today.date).y;
  const r = useMemo(() => records(days, today.date), [days, today.date]);
  const chart = useMemo(() => lastNDays(days, today.date, 30), [days, today.date]);
  const weeks = useMemo(() => yearGrid(days, year, today.date), [days, year, today.date]);
  const name = row?.name ?? "Friend";

  return (
    <main className="screen page page--sub">
      <BackHeader title={name.split(" ")[0]} fallback="/friends" />
      {!row ? (
        <p className="card__text">{loading ? "Loading…" : "This person isn't in the challenge."}</p>
      ) : (
        <>
          <section className="member-head">
            <Avatar name={name} photoURL={row.photo} size={56} />
            <div>
              <p className="member-head__name">{name}</p>
              <p className="member-head__today">
                Today: {row.todayReps} / {row.target}
                {row.done && " ✓"}
              </p>
            </div>
          </section>

          <section className="tiles">
            <div className="tile">
              <p className="tile__label">Current streak</p>
              <p className="tile__value">
                {row.streak}
                <small> day{row.streak === 1 ? "" : "s"}</small>
              </p>
            </div>
            <div className="tile">
              <p className="tile__label">Days missed</p>
              <p className={`tile__value ${row.missed > 0 ? "tile__value--bad" : ""}`}>{row.missed}</p>
            </div>
            <div className="tile">
              <p className="tile__label">Days completed</p>
              <p className="tile__value">
                {r.completedThisYear}
                <small> / {r.daysSoFar}</small>
              </p>
            </div>
            <div className="tile">
              <p className="tile__label">Pushups</p>
              <p className="tile__value">{r.totalReps.toLocaleString()}</p>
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
        </>
      )}
    </main>
  );
}

function FromParams() {
  const uid = useSearchParams().get("uid");
  if (!uid) {
    return (
      <main className="screen page page--sub">
        <BackHeader title="Friend" fallback="/friends" />
        <p className="card__text">No friend selected.</p>
      </main>
    );
  }
  return <MemberStats uid={uid} />;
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
