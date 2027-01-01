"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { useAuth } from "@/context/AuthContext";
import Spinner from "@/components/Spinner";

/** Renders children only when signed in; otherwise sends you to sign in. */
export default function RequireAuth({ children }: { children: (user: User) => ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      try {
        sessionStorage.setItem("returnTo", window.location.pathname + window.location.search);
      } catch {
        /* storage unavailable */
      }
      router.replace("/");
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <main className="screen screen--center">
        <Spinner />
      </main>
    );
  }
  return <>{children(user)}</>;
}
