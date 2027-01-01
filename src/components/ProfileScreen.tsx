"use client";

import { useState } from "react";
import Link from "next/link";
import { Timestamp } from "firebase/firestore";
import { useAuth } from "@/context/AuthContext";

function formatJoined(createdAt: unknown): string {
  if (createdAt instanceof Timestamp) {
    return createdAt.toDate().toLocaleDateString(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }
  return "—";
}

function initials(name: string | null, email: string | null): string {
  const source = name || email || "?";
  return source.trim().charAt(0).toUpperCase();
}

export default function ProfileScreen() {
  const { user, profile, signOutUser } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  if (!user) return null;

  const name = profile?.displayName ?? user.displayName ?? "Athlete";
  const email = profile?.email ?? user.email ?? "";
  const photo = profile?.photoURL ?? user.photoURL ?? null;

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOutUser();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <main className="screen profile">
      <header className="profile__header">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="profile__avatar" src={photo} alt="" referrerPolicy="no-referrer" />
        ) : (
          <div className="profile__avatar profile__avatar--fallback">
            {initials(name, email)}
          </div>
        )}
        <div className="profile__meta">
          <h1 className="profile__name">{name}</h1>
          {email && <p className="profile__email">{email}</p>}
        </div>
      </header>

      <section className="card">
        <div className="card__row">
          <span className="card__label">Member since</span>
          <span className="card__value">{formatJoined(profile?.createdAt)}</span>
        </div>
      </section>

      <section className="card card--muted">
        <h2 className="card__heading">Camera tracking</h2>
        <p className="card__text">
          Try the live pose tracker. Rep counting arrives in the next build.
        </p>
        <Link href="/train" className="btn btn--primary">
          Start pushups
        </Link>
      </section>

      <button
        type="button"
        className="btn btn--ghost profile__signout"
        onClick={handleSignOut}
        disabled={signingOut}
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </main>
  );
}
