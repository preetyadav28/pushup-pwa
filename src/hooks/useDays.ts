"use client";

import { useEffect, useState } from "react";
import { subscribeDays } from "@/lib/sets";
import type { DaySummary } from "@/lib/stats";

/** Live daily summaries for the signed-in user. */
export function useDays(uid: string | null | undefined) {
  const [days, setDays] = useState<DaySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    return subscribeDays(
      uid,
      (d) => {
        setDays(d);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error("Failed to load daily summaries:", err);
        setError("Couldn't load your progress.");
        setLoading(false);
      },
    );
  }, [uid]);

  return { days, loading, error };
}
