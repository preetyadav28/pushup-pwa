"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import { useCircle } from "@/hooks/useCircle";
import { GroupError, leaveGroup, renameGroup } from "@/lib/groups";

const msg = (err: unknown, fallback: string) => (err instanceof GroupError ? err.message : fallback);

function GroupSettings({ user, groupId }: { user: User; groupId: string }) {
  const router = useRouter();
  const isNew = useSearchParams().get("new") === "1";
  const { groups, rowsFor, loading } = useCircle(user.uid);
  const group = groups.find((g) => g.id === groupId) ?? null;
  const rows = group ? rowsFor(group.id) : [];
  const me = rows.find((r) => r.uid === user.uid);

  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (group) setName(group.name);
  }, [group?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!group) {
    return (
      <main className="screen page page--sub">
        <BackHeader title="Group" fallback="/friends" />
        <p className="card__text">{loading ? "Loading…" : "You're not in this group."}</p>
      </main>
    );
  }

  const link = `${window.location.origin}/friends?join=${group.code}`;
  const share = async () => {
    const text = `Join "${group.name}" on Pushup Tracker. Code: ${group.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Pushup Tracker", text, url: link });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the code is on screen */
    }
  };

  const onRename = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNote(null);
    try {
      await renameGroup(group, name);
      setNote({ ok: true, text: "Name saved." });
    } catch (err) {
      setNote({ ok: false, text: msg(err, "Couldn't rename the group.") });
    } finally {
      setSaving(false);
    }
  };

  const owes = me?.dinnersDue ?? 0;
  const onLeave = async () => {
    setLeaving(true);
    try {
      await leaveGroup(user.uid, group.id);
      router.replace("/friends");
    } catch (err) {
      setNote({ ok: false, text: msg(err, "Couldn't leave the group.") });
      setLeaving(false);
      setConfirmLeave(false);
    }
  };

  return (
    <main className="screen page page--sub">
      <BackHeader title={group.name} fallback="/friends" />

      <section className={`card invite ${isNew ? "invite--new" : ""}`}>
        <p className="invite__hello">{isNew ? "Group created. Invite your friends:" : "Invite friends"}</p>
        <div className="invite__row">
          <span className="invite__code" aria-label={`Invite code ${group.code.split("").join(" ")}`}>
            {group.code}
          </span>
          <button className="btn btn--primary invite__share" onClick={share}>
            {copied ? "Copied" : "Share invite"}
          </button>
        </div>
      </section>

      <section className="card">
        <h2 className="card__heading">Group name</h2>
        <form className="inline-form" onSubmit={onRename}>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Group name" />
          <button className="btn btn--primary" type="submit" disabled={saving || !name.trim() || name.trim() === group.name}>
            {saving ? "Saving…" : "Save"}
          </button>
        </form>
        <p className={`profile-edit__msg ${note ? (note.ok ? "profile-edit__msg--ok" : "profile-edit__msg--bad") : ""}`} aria-live="polite">
          {note?.text ?? ""}
        </p>
      </section>

      <section className="card board">
        <div className="card__row board__head">
          <h2 className="card__heading">Members</h2>
          <span className="everyone__count">{group.memberIds.length}</span>
        </div>
        <ul className="board__list">
          {rows.map((r) => (
            <li key={r.uid}>
              <Link href={r.uid === user.uid ? "/profile" : `/friends/member?uid=${r.uid}`} className={`board__row ${r.uid === user.uid ? "board__row--me" : ""}`}>
                <Avatar name={r.name} photoURL={r.photo} size={36} />
                <span className="board__name">
                  <span className="board__nametext">{r.name}</span>
                  {r.uid === user.uid && <small>you</small>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="leave">
        {owes > 0 ? (
          <p className="card__text">
            You owe this group {owes} dinner{owes === 1 ? "" : "s"}, so you can&apos;t leave until they&apos;re hosted
            and confirmed.
          </p>
        ) : confirmLeave ? (
          <div className="leave__confirm">
            <p className="card__text">
              Leave &quot;{group.name}&quot;? You can rejoin with the code; missed days would count from then.
            </p>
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
    </main>
  );
}

function FromParams({ user }: { user: User }) {
  const id = useSearchParams().get("id");
  if (!id) {
    return (
      <main className="screen page page--sub">
        <BackHeader title="Group" fallback="/friends" />
        <p className="card__text">No group selected.</p>
      </main>
    );
  }
  return <GroupSettings user={user} groupId={id} />;
}

export default function GroupPage() {
  return (
    <RequireAuth>
      {(user) => (
        <Suspense fallback={null}>
          <FromParams user={user} />
        </Suspense>
      )}
    </RequireAuth>
  );
}
