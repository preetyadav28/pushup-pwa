"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import { useMyGroups } from "@/hooks/useMyGroups";
import { createGroup, findGroupByCode, GroupError, joinGroup, type Group } from "@/lib/groups";
import { CODE_LENGTH, isValidCode, normalizeCode } from "@/lib/leaderboard";

function message(err: unknown, fallback: string): string {
  return err instanceof GroupError ? err.message : fallback;
}

function Friends({ user }: { user: User }) {
  const router = useRouter();
  const params = useSearchParams();
  const { groups, loading, error } = useMyGroups(user.uid);
  const me = { uid: user.uid, displayName: user.displayName, photoURL: user.photoURL };

  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [found, setFound] = useState<Group | null>(null);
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
      if (!g) setJoinError("No group has that code. Check it and try again.");
      else setFound(g);
    } catch (err) {
      console.error("Code lookup failed:", err);
      setJoinError(message(err, "Couldn't check that code. Try again."));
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

  const alreadyIn = found ? groups.some((g) => g.id === found.id) : false;

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const { groupId } = await createGroup(me, name);
      router.push(`/friends/group?id=${groupId}&new=1`);
    } catch (err) {
      console.error("Create group failed:", err);
      setCreateError(message(err, "Couldn't create the group. Try again."));
      setCreating(false);
    }
  };

  const onJoin = async () => {
    if (!found) return;
    if (alreadyIn) {
      router.push(`/friends/group?id=${found.id}`);
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      await joinGroup(me, found);
      router.push(`/friends/group?id=${found.id}`);
    } catch (err) {
      console.error("Join failed:", err);
      setJoinError(message(err, "Couldn't join the group. Try again."));
      setJoining(false);
    }
  };

  return (
    <main className="screen page">
      <h1 className="page__title">Friends</h1>

      {found && (
        <section className="card join-card" aria-live="polite">
          <p className="card__label">Invite to</p>
          <h2 className="join-card__name">{found.name}</h2>
          <button className="btn btn--primary" onClick={onJoin} disabled={joining}>
            {alreadyIn ? "Open group" : joining ? "Joining…" : "Join group"}
          </button>
          {alreadyIn && <p className="card__text join-card__note">You&apos;re already in this group.</p>}
          {!alreadyIn && (
            <p className="card__text join-card__note">
              Members see your daily totals and streak. Your individual sets stay private.
            </p>
          )}
        </section>
      )}

      <section className="groups">
        <h2 className="section-title">Your groups</h2>
        {loading && <p className="card__text">Loading…</p>}
        {error && <p className="card__text">{error}</p>}
        {!loading && !error && groups.length === 0 && (
          <p className="card__text">
            No groups yet. Create one and share the code, or join a friend&apos;s with their code.
          </p>
        )}
        {groups.map((g) => (
          <Link key={g.id} href={`/friends/group?id=${g.id}`} className="card group-link">
            <span className="group-link__name">{g.name}</span>
            <span className="group-link__code">{g.code}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </Link>
        ))}
      </section>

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
            inputMode="text"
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

export default function FriendsPage() {
  return (
    <RequireAuth>
      {(user) => (
        <Suspense fallback={null}>
          <Friends user={user} />
        </Suspense>
      )}
    </RequireAuth>
  );
}
