"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import BackHeader from "@/components/BackHeader";
import Avatar from "@/components/Avatar";
import ProgressView from "@/components/ProgressView";
import { useCircle } from "@/hooks/useCircle";
import { useAuth } from "@/context/AuthContext";

function MemberStats({ uid }: { uid: string }) {
  const { user } = useAuth();
  const { groups, rowsFor, loading } = useCircle(user?.uid);
  const row = groups.flatMap((g) => rowsFor(g.id)).find((r) => r.uid === uid);
  const name = row?.name ?? "Friend";
  return (
    <main className="screen page page--sub">
      <BackHeader title={`${name.split(" ")[0]}'s progress`} fallback="/friends" />
      {!row ? (
        <p className="card__text">{loading ? "Loading…" : "You can only see people in your groups."}</p>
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
