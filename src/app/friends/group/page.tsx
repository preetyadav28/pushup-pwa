"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import { useToday } from "@/hooks/useTodaySets";
import {
  fetchGroup,
  fetchMemberData,
  GroupError,
  leaveGroup,
  subscribeMembers,
  type Group,
  type Member,
} from "@/lib/groups";
import { leaderboard, PERIODS, type MemberData, type Period } from "@/lib/leaderboard";

function unit(period: Period, value: number): string {
  if (period === "streak") return value === 1 ? "day" : "days";
  return value === 1 ? "rep" : "reps";
}

function GroupScreen({ user, groupId }: { user: User; groupId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [data, setData] = useState<MemberData[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("today");
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    fetchGroup(groupId)
      .then((g) => (g ? setGroup(g) : setError("This group doesn't exist.")))
      .catch((err) => {
        console.error("Group load failed:", err);
        setError("Couldn't load this group.");
      });
  }, [groupId]);

  useEffect(() => {
    return subscribeMembers(groupId, setMembers, (err) => {
      console.error("Members failed:", err);
      setError("You're not a member of this group.");
    });
  }, [groupId]);

  // Member uids, stable across snapshots that don't change membership.
  const memberKey = members ? members.map((m) => m.uid).sort().join(",") : "";

  const load = useCallback(async () => {
    if (!members) return;
    setLoadingData(true);
    const results = await Promise.allSettled(members.map((m) => fetchMemberData(m, today.date)));
    const ok: MemberData[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") ok.push(r.value);
      else {
        console.error("Member data failed:", members[i].uid, r.reason);
        // Still list them, with nothing counted.
        ok.push({ uid: members[i].uid, name: members[i].displayName, photoURL: members[i].photoURL, days: [], yearVerified: 0 });
      }
    });
    setData(ok);
    setLoadingData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey, today.date]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // Refresh when the app comes back to the foreground.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setRefreshKey((k) => k + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const rows = useMemo(() => leaderboard(data, period, today.date), [data, period, today.date]);

  const inviteUrl = group
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/friends?join=${group.code}`
    : "";

  const share = async () => {
    if (!group) return;
    const text = `Join my pushup group "${group.name}" on Pushup Tracker. Code: ${group.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Pushup Tracker", text, url: inviteUrl });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${inviteUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const copyCode = async () => {
    if (!group) return;
    try {
      await navigator.clipboard.writeText(group.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked; the code is on screen */
    }
  };

  const onLeave = async () => {
    setLeaving(true);
    try {
      await leaveGroup(user.uid, groupId);
      router.replace("/friends");
    } catch (err) {
      setError(err instanceof GroupError ? err.message : "Couldn't leave the group.");
      setLeaving(false);
      setConfirmLeave(false);
    }
  };

  const justCreated = params.get("new") === "1";

  return (
    <main className="screen page page--sub">
      <BackHeader title={group?.name ?? "Group"} fallback="/friends" />

      {error && <p className="card__text">{error}</p>}

      {group && (
        <section className={`card invite ${justCreated ? "invite--new" : ""}`}>
          {justCreated && <p className="invite__hello">Group created. Invite your friends:</p>}
          <div className="invite__row">
            <button className="invite__code" onClick={copyCode} aria-label={`Invite code ${group.code.split("").join(" ")}, tap to copy`}>
              {group.code}
            </button>
            <button className="btn btn--primary invite__share" onClick={share}>
              {copied ? "Copied" : "Share invite"}
            </button>
          </div>
          <p className="invite__hint">{members ? `${members.length} member${members.length === 1 ? "" : "s"}` : " "}</p>
        </section>
      )}

      <div className="segmented" role="tablist" aria-label="Leaderboard period">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={period === p.id}
            className={`segmented__btn ${period === p.id ? "segmented__btn--active" : ""}`}
            onClick={() => setPeriod(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <section className="card board" aria-busy={loadingData}>
        {loadingData && data.length === 0 ? (
          <p className="card__text">Loading leaderboard…</p>
        ) : (
          <ol className="board__list">
            {rows.map((r) => {
              const mine = r.uid === user.uid;
              return (
                <li key={r.uid}>
                  <Link
                    href={mine ? "/progress" : `/friends/member?uid=${r.uid}&g=${groupId}`}
                    className={`board__row ${mine ? "board__row--me" : ""}`}
                  >
                    <span className={`board__rank board__rank--${r.rank <= 3 && r.value > 0 ? r.rank : "n"}`}>{r.rank}</span>
                    <Avatar name={r.name} photoURL={r.photoURL} size={36} />
                    <span className="board__name">
                      <span className="board__nametext">{r.name}</span>
                      {mine && <small>you</small>}
                    </span>
                    {r.complete && (
                      <span className="board__done" title="Today's challenge done">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                          <path d="m5 12 5 5 9-10" />
                        </svg>
                        <span className="sr-only">Today&apos;s challenge done</span>
                      </span>
                    )}
                    <span className="board__value">
                      {r.value.toLocaleString()}
                      {r.capped ? "+" : ""}
                      <small> {unit(period, r.value)}</small>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
        <p className="board__note">Only camera-verified reps count towards the leaderboard.</p>
      </section>

      {group && (
        <div className="leave">
          {confirmLeave ? (
            <div className="leave__confirm">
              <p className="card__text">Leave &quot;{group.name}&quot;? You can rejoin later with the code.</p>
              <div className="leave__actions">
                <button className="btn btn--ghost" onClick={() => setConfirmLeave(false)} disabled={leaving}>
                  Cancel
                </button>
                <button className="btn btn--danger" onClick={onLeave} disabled={leaving}>
                  {leaving ? "Leaving…" : "Leave"}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn btn--ghost" onClick={() => setConfirmLeave(true)}>
              Leave group
            </button>
          )}
        </div>
      )}
    </main>
  );
}

function GroupFromParams({ user }: { user: User }) {
  const id = useSearchParams().get("id");
  if (!id) {
    return (
      <main className="screen page page--sub">
        <BackHeader title="Group" fallback="/friends" />
        <p className="card__text">No group selected.</p>
      </main>
    );
  }
  return <GroupScreen user={user} groupId={id} />;
}

export default function GroupPage() {
  return (
    <RequireAuth>
      {(user) => (
        <Suspense fallback={null}>
          <GroupFromParams user={user} />
        </Suspense>
      )}
    </RequireAuth>
  );
}
