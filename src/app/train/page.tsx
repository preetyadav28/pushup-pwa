"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import CameraTracker, { type ChallengeInfo } from "@/components/CameraTracker";
import Spinner from "@/components/Spinner";
import { useTodaySets } from "@/hooks/useTodaySets";
import { previewDate } from "@/lib/preview";

function Loading() {
  return (
    <main className="screen screen--center">
      <Spinner />
    </main>
  );
}

function TrainScreen() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { today, totalReps, loading: todayLoading } = useTodaySets(user?.uid);

  // Pin the date for this visit, so a set that runs past midnight still
  // counts toward the day it started on.
  const challengeRef = useRef<ChallengeInfo | null>(null);
  if (challengeRef.current === null) {
    challengeRef.current = { date: today.date, dayOfYear: today.dayOfYear, target: today.target };
  }

  // Signed-out users go back to the sign-in screen.
  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  if (loading || !user) return <Loading />;

  return (
    <main className="screen train">
      <header className="train__header">
        <Link href="/" className="train__back" aria-label="Back to home">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="train__title">Day {challengeRef.current.dayOfYear} challenge</h1>
        <span className="train__spacer" aria-hidden="true" />
      </header>
      {previewDate() ? (
        <p className="card__text train__preview">Recording is off in preview mode. Exit the preview to record.</p>
      ) : (
      <CameraTracker
        mode="challenge"
        challenge={challengeRef.current}
        todayReps={totalReps}
        todayLoaded={!todayLoading}
      />
      )}
    </main>
  );
}

export default function TrainPage() {
  return <TrainScreen />;
}
