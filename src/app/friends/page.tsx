"use client";

import Link from "next/link";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import Avatar from "@/components/Avatar";
import { useEveryone } from "@/hooks/useEveryone";

function Friends({ user }: { user: User }) {
  const { rows, loading, error } = useEveryone(true);
  const sorted = [...rows].sort(
    (a, b) => Number(b.uid === user.uid) - Number(a.uid === user.uid) || a.name.localeCompare(b.name),
  );
  return (
    <main className="screen page">
      <h1 className="page__title">Friends</h1>
      {error && <p className="card__text">{error}</p>}
      {loading && rows.length === 0 && <p className="card__text">Loading…</p>}
      <ul className="friends">
        {sorted.map((r) => (
          <li key={r.uid}>
            <Link href={r.uid === user.uid ? "/profile" : `/friends/member?uid=${r.uid}`} className="card friend">
              <Avatar name={r.name} photoURL={r.photo} size={44} />
              <span className="friend__main">
                <span className="friend__name">
                  {r.name}
                  {r.uid === user.uid && <small> (you)</small>}
                </span>
                <span className="friend__sub">
                  {r.streak > 0 ? `🔥 ${r.streak} · ` : ""}
                  {r.missed === 0 ? "No days missed" : `${r.missed} missed`}
                </span>
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </Link>
          </li>
        ))}
      </ul>
      {!loading && rows.length <= 1 && (
        <p className="card__text">
          Share <strong>pushup-pwa.vercel.app</strong> with your friends. Everyone who signs in joins the challenge.
        </p>
      )}
      <BottomNav />
    </main>
  );
}

export default function FriendsPage() {
  return <RequireAuth>{(user) => <Friends user={user} />}</RequireAuth>;
}
