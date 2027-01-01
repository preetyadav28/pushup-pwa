"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import Avatar from "@/components/Avatar";
import { useCircle } from "@/hooks/useCircle";
import { createGroup, findGroupByCode, GroupError, joinGroup } from "@/lib/groups";
import { CODE_LENGTH, isValidCode, normalizeCode } from "@/lib/codes";

const msg = (err: unknown, fallback: string) => (err instanceof GroupError ? err.message : fallback);

function Groups({ user }: { user: User }) {
  const router = useRouter();
  const params = useSearchParams();
  const { groups, rowsFor, loading } = useCircle(user.uid);

  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; code: string } | null>(null);
  const [looking, setLooking] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const lookUp = async (raw: string) => {
    const c = normalizeCode(raw);
    setFound(null);
    setJoinError(null);
    if (!isValidCode(c)) {
      setJoinError(`Invite codes are ${CODE_LENGTH} letters and numbers.`);
      return;
    }
    setLooking(true);
    try {
      const g = await findGroupByCode(c);
      if (g) setFound(g);
      else setJoinError("No group has that code. Check it and try again.");
    } catch (err) {
      console.error("Code lookup failed:", err);
      setJoinError(msg(err, "Couldn't check that code. Try again."));
    } finally {
      setLooking(false);
    }
  };

  // Opened from an invite link: /friends?join=ABC234
  const joinParam = params.get("join");
  useEffect(() => {
    if (!joinParam) return;
    const c = normalizeCode(joinParam);
    setCode(c);
    void lookUp(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinParam]);

  const alreadyIn = !!found && groups.some((g) => g.id === found.id);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const id = await createGroup(user.uid, name);
      router.push(`/friends/group?id=${id}&new=1`);
    } catch (err) {
      setCreateError(msg(err, "Couldn't create the group. Try again."));
      setCreating(false);
    }
  };

  const onJoin = async () => {
    if (!found) return;
    if (alreadyIn) return router.push(`/friends/group?id=${found.id}`);
    setJoining(true);
    setJoinError(null);
    try {
      await joinGroup(user.uid, found);
      setFound(null);
      setCode("");
      router.replace("/friends");
    } catch (err) {
      setJoinError(msg(err, "Couldn't join the group. Try again."));
    } finally {
      setJoining(false);
    }
  };

  return (
    <main className="screen page">
      <h1 className="page__title">Groups</h1>
      <p className="page__intro">Each group only sees its own members. Your pushups count in all your groups.</p>

      {found && (
        <section className="card join-card" aria-live="polite">
          <p className="card__label">Invite to</p>
          <h2 className="join-card__name">{found.name}</h2>
          <button className="btn btn--primary" onClick={onJoin} disabled={joining}>
            {alreadyIn ? "Open group" : joining ? "Joining…" : "Join group"}
          </button>
          <p className="card__text join-card__note">
            {alreadyIn
              ? "You're already in this group."
              : "Members will see your daily pushups and streak. Missed days in this group count from tomorrow."}
          </p>
        </section>
      )}

      {loading && groups.length === 0 && <p className="card__text">Loading…</p>}

      {groups.map((g) => {
        const rows = rowsFor(g.id).sort(
          (a, b) => Number(b.uid === user.uid) - Number(a.uid === user.uid) || a.name.localeCompare(b.name),
        );
        return (
          <section key={g.id} className="card gsection">
            <Link href={`/friends/group?id=${g.id}`} className="gsection__head">
              <h2 className="gsection__name">{g.name}</h2>
              <span className="gsection__manage">
                {g.memberIds.length} · Manage
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </span>
            </Link>
            <ul className="everyone__list">
              {rows.map((r) => (
                <li key={r.uid}>
                  <Link
                    href={r.uid === user.uid ? "/profile" : `/friends/member?uid=${r.uid}`}
                    className="everyone__row"
                  >
                    <Avatar name={r.name} photoURL={r.photo} size={36} />
                    <span className="everyone__main">
                      <span className="everyone__name">
                        <span className="everyone__nametext">{r.name}</span>
                        {r.uid === user.uid && <small>you</small>}
                      </span>
                      <span className={`everyone__missed ${r.missed > 0 ? "everyone__missed--bad" : ""}`}>
                        {r.streak > 0 ? `🔥 ${r.streak} · ` : ""}
                        {r.missed === 0 ? "No days missed" : `${r.missed} missed here`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section className="card">
        <h2 className="card__heading">Join with a code</h2>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void lookUp(code);
          }}
        >
          <input
            className="input input--code"
            value={code}
            onChange={(e) => {
              setCode(normalizeCode(e.target.value));
              setFound(null);
              setJoinError(null);
            }}
            placeholder="ABC234"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-label="Invite code"
            maxLength={CODE_LENGTH + 4}
          />
          <button className="btn btn--primary" type="submit" disabled={looking || code.length < CODE_LENGTH}>
            {looking ? "Checking…" : "Find"}
          </button>
        </form>
        {joinError && <p className="form-error" role="alert">{joinError}</p>}
      </section>

      <section className="card">
        <h2 className="card__heading">Create a group</h2>
        <form className="inline-form" onSubmit={onCreate}>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Group name"
            maxLength={40}
            aria-label="Group name"
          />
          <button className="btn btn--primary" type="submit" disabled={creating || !name.trim()}>
            {creating ? "Creating…" : "Create"}
          </button>
        </form>
        {createError && <p className="form-error" role="alert">{createError}</p>}
      </section>

      <BottomNav />
    </main>
  );
}

export default function GroupsPage() {
  return (
    <RequireAuth>
      {(user) => (
        <Suspense fallback={null}>
          <Groups user={user} />
        </Suspense>
      )}
    </RequireAuth>
  );
}
