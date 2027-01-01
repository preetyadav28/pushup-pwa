"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import Avatar from "@/components/Avatar";
import { useAuth } from "@/context/AuthContext";
import { imageToDataUrl, updateMyProfile } from "@/lib/people";
import { publicName, publicPhoto } from "@/lib/types";
import { APP_VERSION } from "@/lib/version";

const MAX_NAME = 30;

function Profile({ user }: { user: User }) {
  const { profile, signOutUser } = useAuth();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState<"name" | "photo" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const shownName = publicName(profile);
  const shownPhoto = publicPhoto(profile);
  const googleName = profile?.displayName ?? user.displayName ?? "";

  // Fill the box with the current name once the profile arrives.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (profile && loadedFor.current !== profile.uid) {
      loadedFor.current = profile.uid;
      setName(publicName(profile));
    }
  }, [profile]);

  const flash = (ok: boolean, text: string) => {
    setMessage({ ok, text });
    if (ok) setTimeout(() => setMessage((m) => (m?.text === text ? null : m)), 2500);
  };

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
    if (!trimmed) {
      flash(false, "Your name can't be empty.");
      return;
    }
    setSaving("name");
    try {
      // Same as the Google name: store nothing, so it follows Google.
      await updateMyProfile(user.uid, { customName: trimmed === googleName ? null : trimmed });
      setName(trimmed);
      flash(true, "Name saved.");
    } catch (err) {
      console.error("Name save failed:", err);
      flash(false, "Couldn't save your name. Try again.");
    } finally {
      setSaving(null);
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setSaving("photo");
    try {
      const dataUrl = await imageToDataUrl(file);
      await updateMyProfile(user.uid, { customPhoto: dataUrl });
      flash(true, "Photo updated.");
    } catch (err) {
      console.error("Photo save failed:", err);
      flash(false, err instanceof Error && err.message.includes("image") ? err.message : "Couldn't update your photo. Try again.");
    } finally {
      setSaving(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const resetToGoogle = async () => {
    setSaving("photo");
    try {
      await updateMyProfile(user.uid, { customName: null, customPhoto: null });
      setName(googleName || "Friend");
      flash(true, "Back to your Google name and photo.");
    } catch (err) {
      console.error("Reset failed:", err);
      flash(false, "Couldn't reset. Try again.");
    } finally {
      setSaving(null);
    }
  };

  const customised = !!profile?.customName || !!profile?.customPhoto;

  return (
    <main className="screen page">
      <h1 className="page__title">Profile</h1>

      <section className="card profile-edit">
        <button
          type="button"
          className="profile-edit__photo"
          onClick={() => fileRef.current?.click()}
          disabled={saving === "photo"}
          aria-label="Change profile photo"
        >
          <Avatar name={shownName} photoURL={shownPhoto} size={96} />
          <span className="profile-edit__badge" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => pickPhoto(e.target.files?.[0])}
        />
        <p className="profile-edit__hint">{saving === "photo" ? "Saving…" : "Tap the photo to change it"}</p>

        <form className="profile-edit__form" onSubmit={saveName}>
          <label className="profile-edit__label" htmlFor="display-name">
            Name shown to friends
          </label>
          <div className="inline-form">
            <input
              id="display-name"
              className="input"
              value={name}
              maxLength={MAX_NAME}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
            />
            <button
              className="btn btn--primary"
              type="submit"
              disabled={saving === "name" || name.trim() === shownName}
            >
              {saving === "name" ? "Saving…" : "Save"}
            </button>
          </div>
        </form>

        <p className={`profile-edit__msg ${message ? (message.ok ? "profile-edit__msg--ok" : "profile-edit__msg--bad") : ""}`} aria-live="polite">
          {message?.text ?? ""}
        </p>

        {customised && (
          <button type="button" className="btn btn--ghost" onClick={resetToGoogle} disabled={saving !== null}>
            Use my Google name and photo
          </button>
        )}
      </section>

      <section className="card">
        <div className="card__row">
          <span className="card__label">Signed in as</span>
          <span className="card__value">{profile?.email ?? user.email}</span>
        </div>
      </section>

      <button
        type="button"
        className="btn btn--ghost"
        onClick={async () => {
          setSigningOut(true);
          try {
            await signOutUser();
          } finally {
            setSigningOut(false);
          }
        }}
        disabled={signingOut}
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
      <p className="profile-edit__version">Version {APP_VERSION}</p>

      <BottomNav />
    </main>
  );
}

export default function ProfilePage() {
  return <RequireAuth>{(user) => <Profile user={user} />}</RequireAuth>;
}
