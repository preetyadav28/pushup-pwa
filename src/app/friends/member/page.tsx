"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import ProgressView from "@/components/ProgressView";
import { useEveryone } from "@/hooks/useEveryone";

function MemberStats({ uid }: { uid: string }) {
  const { rows, loading } = useEveryone(true);
  const row = rows.find((r) => r.uid === uid);
  const name = row?.name ?? "Friend";
  return (
    <main className="screen page page--sub">
      <BackHeader title={`${name.split(" ")[0]}'s progress`} fallback="/friends" />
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
          <ProgressView uid={uid} />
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
