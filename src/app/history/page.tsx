"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import { useDays } from "@/hooks/useDays";
import { fetchSetsPage, type SavedSet } from "@/lib/sets";
import { byDate, parseKey } from "@/lib/stats";

function dayHeading(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const ATTEMPT_LABELS: Array<[keyof SavedSet["attempts"], string]> = [
  ["counted", "counted"],
  ["shallow", "not low enough"],
  ["noLockout", "arms not straight"],
  ["knees", "knees"],
  ["hipsSagging", "hips sagging"],
  ["hipsPiking", "hips too high"],
  ["handsMoved", "hands moved"],
  ["lostTracking", "lost tracking"],
];

function SetRow({ set, running }: { set: SavedSet; running: number | null }) {
  const [open, setOpen] = useState(false);
  const depths = set.repDetails?.map((r) => r.elbow).filter((e) => e > 0) ?? [];
  const avgDepth = depths.length ? Math.round(depths.reduce((a, b) => a + b, 0) / depths.length) : null;
  const pace = set.reps ? set.durationMs / 1000 / set.reps : 0;

  return (
    <li className="log__set">
      <button type="button" className="log__row" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="log__reps">{set.reps}</span>
        <span className="log__meta">
          {set.mode === "challenge" ? "Challenge" : "Free train"} · {clock(set.startedAt)}
          {running !== null && <span className="log__running"> · {running} so far</span>}
        </span>
        <span className={`setlist__badge ${set.verified ? "setlist__badge--ok" : ""}`}>
          {set.pending ? "syncing" : set.verified ? "verified" : "unverified"}
        </span>
      </button>
      {open && (
        <div className="log__detail">
          <p>
            {duration(set.durationMs)} · {pace.toFixed(1)} s per rep
            {avgDepth !== null && ` · average depth ${avgDepth}°`}
          </p>
          <p className="log__chips">
            {ATTEMPT_LABELS.filter(([k]) => (set.attempts?.[k] ?? 0) > 0).map(([k, label]) => (
              <span key={k} className={`chip ${k === "counted" ? "chip--ok" : ""}`}>
                {set.attempts[k]} {label}
              </span>
            ))}
          </p>
          {!set.verified && (
            <p className="log__flag">
              {set.flags?.hiddenMs > 0
                ? `Not verified: app in background for ${Math.round(set.flags.hiddenMs / 1000)}s`
                : `Not verified: tracking dropped out ${set.flags?.trackingLossPct ?? "?"}% of the time`}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function History({ uid }: { uid: string }) {
  const { days } = useDays(uid);
  const dayMap = useMemo(() => byDate(days), [days]);
  const [sets, setSets] = useState<SavedSet[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMore = useCallback(
    async (reset = false) => {
      setLoading(true);
      try {
        const page = await fetchSetsPage(uid, reset ? null : cursor);
        setSets((cur) => (reset ? page.sets : [...cur, ...page.sets]));
        setCursor(page.cursor);
        setDone(page.done);
        setError(null);
      } catch (err) {
        console.error("History failed:", err);
        setError("Couldn't load your sets.");
      } finally {
        setLoading(false);
      }
    },
    [uid, cursor],
  );

  // Reload from the top when a new set is saved (the day totals change).
  const totalSets = days.reduce((n, d) => n + d.sets, 0);
  useEffect(() => {
    void loadMore(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, totalSets]);

  // Group by date (sets arrive newest first).
  const groups: Array<{ date: string; sets: SavedSet[] }> = [];
  for (const s of sets) {
    const last = groups[groups.length - 1];
    if (last && last.date === s.date) last.sets.push(s);
    else groups.push({ date: s.date, sets: [s] });
  }

  return (
    <main className="screen page">
      <h1 className="page__title">History</h1>
      {error && <p className="card__text">{error}</p>}
      {!loading && sets.length === 0 && !error && (
        <section className="card">
          <p className="card__text">No sets yet. Your first one will show up here.</p>
        </section>
      )}

      {groups.map((g) => {
        const summary = dayMap.get(g.date);
        const dayTotal = summary?.reps ?? g.sets.reduce((n, s) => n + s.reps, 0);
        const target = summary?.target ?? g.sets[0]?.dayOfYear ?? 0;
        const complete = target > 0 && dayTotal >= target;
        // Running total within the day, oldest set first (only if the whole day is loaded).
        const chronological = [...g.sets].sort((a, b) => a.startedAt - b.startedAt);
        const wholeDay = !summary || summary.sets === g.sets.length;
        const runningById = new Map<string, number>();
        let run = 0;
        for (const s of chronological) {
          run += s.reps;
          runningById.set(s.id, run);
        }
        return (
          <section key={g.date} className="card log">
            <header className="log__head">
              <h2>{dayHeading(g.date)}</h2>
              <span className={complete ? "log__done" : "log__todo"}>
                {dayTotal} / {target} {complete ? "✓" : ""}
              </span>
            </header>
            <ul className="log__sets">
              {g.sets.map((s) => (
                <SetRow
                  key={s.id}
                  set={s}
                  running={wholeDay && g.sets.length > 1 ? runningById.get(s.id) ?? null : null}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {!done && sets.length > 0 && (
        <button type="button" className="btn btn--ghost" disabled={loading} onClick={() => void loadMore()}>
          {loading ? "Loading…" : "Load older sets"}
        </button>
      )}
      {loading && sets.length === 0 && <p className="card__text">Loading…</p>}

      <BottomNav />
    </main>
  );
}

export default function HistoryPage() {
  return <RequireAuth>{(user) => <History uid={user.uid} />}</RequireAuth>;
}
