"use client";

import Link from "next/link";
import RequireAuth from "@/components/RequireAuth";
import BottomNav from "@/components/BottomNav";
import ProgressView from "@/components/ProgressView";

export default function ProgressPage() {
  return (
    <RequireAuth>
      {(user) => (
        <main className="screen page">
          <h1 className="page__title">Progress</h1>
          <ProgressView uid={user.uid} />
          <Link href="/history" className="card history-link">
            <span>
              <strong>Set history</strong>
              <small>Every set you&apos;ve recorded</small>
            </span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </Link>
          <BottomNav />
        </main>
      )}
    </RequireAuth>
  );
}
