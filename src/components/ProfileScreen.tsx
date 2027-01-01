"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useTodaySets } from "@/hooks/useTodaySets";
import { useDays } from "@/hooks/useDays";
import { streaks } from "@/lib/stats";
import BottomNav from "@/components/BottomNav";
import EveryoneToday from "@/components/EveryoneToday";
import DinnerConfirmations from "@/components/DinnerConfirmations";
import IosBadgePrompt from "@/components/IosBadgePrompt";
import { useCircle, useCurrentGroup } from "@/hooks/useCircle";
import GroupSwitcher from "@/components/GroupSwitcher";
import { publicName, publicPhoto } from "@/lib/types";

function initials(name: string | null, email: string | null): string {
  const source = name || email || "?";
  return source.trim().charAt(0).toUpperCase();
}

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Home: today's challenge, both workout modes, and today's sets. */
export default function ProfileScreen() {
  const { user, profile } = useAuth();
  const { today, sets, loading, error, totalReps } = useTodaySets(user?.uid);
  const { days } = useDays(user?.uid);
  const streak = streaks(days, today.date).current;
  const router = useRouter();
  const { groups, rowsFor, nameOf, loading: circleLoading } = useCircle(user?.uid);
  const { current, choose } = useCurrentGroup(groups);

  // Came from an invite link before signing in: go back to it.
  useEffect(() => {
    if (!user) return;
    try {
      const to = sessionStorage.getItem("returnTo");
      if (to && to.startsWith("/") && !to.startsWith("//")) {
        sessionStorage.removeItem("returnTo");
        router.replace(to);
      }
    } catch {
      /* storage unavailable */
    }
  }, [user, router]);

  if (!user) return null;

  const name = profile ? publicName(profile) : user.displayName ?? "Athlete";
  const email = profile?.email ?? user.email ?? "";
  const photo = profile ? publicPhoto(profile) : user.photoURL ?? null;
  const firstName = name.split(" ")[0];

  const done = totalReps >= today.target;
  const progress = Math.min(1, totalReps / today.target);
  const remaining = Math.max(0, today.target - totalReps);

  return (
    <main className="screen profile">
      <header className="profile__header">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="profile__avatar" src={photo} alt="" referrerPolicy="no-referrer" />
        ) : (
          <div className="profile__avatar profile__avatar--fallback">{initials(name, email)}</div>
        )}
        <div className="profile__meta">
          <p className="profile__hello">Hi {firstName}</p>
          <h1 className="profile__name">Day {today.dayOfYear} of {today.daysInYear}</h1>
        </div>
        {streak > 0 && (
          <span className="profile__streak" title="Challenge streak">
            🔥 {streak}
          </span>
        )}
      </header>

      <IosBadgePrompt />

      <section className={`card challenge ${done ? "challenge--done" : ""}`}>
        <div className="challenge__top">
          <div>
            <p className="challenge__label">Today&apos;s challenge</p>
            <p className="challenge__target">
              {today.target} pushup{today.target === 1 ? "" : "s"}
            </p>
          </div>
          <div className="challenge__count">
            <span>{loading ? "…" : totalReps}</span>
            <small>done</small>
          </div>
        </div>
        <div className="progress" aria-hidden="true">
          <div className="progress__fill" style={{ width: `${progress * 100}%` }} />
        </div>
        <p className="challenge__status">
          {loading
            ? "Loading today…"
            : done
              ? "Done for today 🎉 See you tomorrow."
              : `${remaining} to go. Every full pushup today counts.`}
        </p>
        {!done && (
          <Link href="/train" className="btn btn--primary">
            {totalReps > 0 ? "Continue challenge" : "Start challenge"}
          </Link>
        )}
      </section>

      <DinnerConfirmations groups={groups} nameOf={nameOf} me={user.uid} />

      {current ? (
        <>
          <GroupSwitcher groups={groups} current={current} onChoose={choose} />
          <EveryoneToday
            rows={rowsFor(current.id)}
            me={user.uid}
            loading={circleLoading}
            title={groups.length > 1 ? "Today" : `${current.name} today`}
          />
        </>
      ) : (
        !circleLoading && (
          <section className="card">
            <h2 className="card__heading">Join the challenge with friends</h2>
            <p className="card__text">
              Create a group and share its invite code, or join a friend&apos;s group with their code.
            </p>
            <Link href="/friends" className="btn btn--primary">
              Create or join a group
            </Link>
          </section>
        )
      )}

      <section className="card">
        <h2 className="card__heading">Today&apos;s sets</h2>
        {error ? (
          <p className="card__text">{error}</p>
        ) : sets.length === 0 ? (
          <p className="card__text">{loading ? "Loading…" : "No sets yet today."}</p>
        ) : (
          <ul className="setlist">
            {sets.map((s, i) => (
              <li key={s.id} className="setlist__item">
                <span className="setlist__reps">{s.reps}</span>
                <span className="setlist__meta">
                  {timeOf(s.startedAt)}
                  {sets.length > 1 && ` · ${sets.slice(0, i + 1).reduce((n, x) => n + x.reps, 0)} total`}
                </span>
                <span
                  className={`setlist__badge ${s.verified ? "setlist__badge--ok" : ""}`}
                  title={s.verified ? "Camera-verified" : "Not verified"}
                >
                  {s.pending ? "syncing" : s.verified ? "verified" : "unverified"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <BottomNav />
    </main>
  );
}
