"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import CameraTracker from "@/components/CameraTracker";
import Spinner from "@/components/Spinner";

export default function TrainPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  // Signed-out users go back to the sign-in screen.
  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <main className="screen screen--center">
        <Spinner />
      </main>
    );
  }

  return (
    <main className="screen train">
      <header className="train__header">
        <Link href="/" className="train__back" aria-label="Back to profile">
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
        <h1 className="train__title">Pushups</h1>
        <span className="train__spacer" aria-hidden="true" />
      </header>
      <CameraTracker />
    </main>
  );
}
