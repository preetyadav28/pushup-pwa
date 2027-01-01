"use client";

import { useEffect, useState } from "react";
import { challengeTarget, dayOfYear, daysInYear, localDateKey } from "@/lib/dates";
import { appNow } from "@/lib/preview";
import { subscribeSetsForDate, type SavedSet } from "@/lib/sets";

export type Today = {
  date: string;
  dayOfYear: number;
  daysInYear: number;
  target: number;
};

function computeToday(): Today {
  const now = appNow();
  return {
    date: localDateKey(now),
    dayOfYear: dayOfYear(now),
    daysInYear: daysInYear(now.getFullYear()),
    target: challengeTarget(now),
  };
}

/** Today's date info; updates itself when the date changes (midnight). */
export function useToday(): Today {
  const [today, setToday] = useState<Today>(computeToday);
  useEffect(() => {
    const id = setInterval(() => {
      const next = computeToday();
      setToday((cur) => (cur.date === next.date ? cur : next));
    }, 30_000);
    return () => clearInterval(id);
  }, []);
  return today;
}

/** Live list of today's saved sets (including ones not yet synced). */
export function useTodaySets(uid: string | null | undefined) {
  const today = useToday();
  const [sets, setSets] = useState<SavedSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    setError(null);
    // Slow or unreachable server: fall back to the phone's copy after 8 s.
    const fallback = setTimeout(() => setLoading(false), 8000);
    const unsubscribe = subscribeSetsForDate(
      uid,
      today.date,
      (next, fromServer) => {
        setSets(next);
        // The phone's saved copy can be empty or out of date: wait for the
        // server's answer, unless we're offline (then the copy is all we have).
        if (fromServer || (typeof navigator !== "undefined" && !navigator.onLine)) setLoading(false);
      },
      (err) => {
        console.error("Failed to load today's sets:", err);
        setError("Couldn't load today's sets.");
        setLoading(false);
      },
    );
    return () => {
      clearTimeout(fallback);
      unsubscribe();
    };
  }, [uid, today.date]);

  const totalReps = sets.reduce((n, s) => n + s.reps, 0);
  const verifiedReps = sets.reduce((n, s) => n + (s.verified ? s.reps : 0), 0);

  return { today, sets, loading, error, totalReps, verifiedReps };
}
