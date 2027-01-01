"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { subscribeClaims, subscribePeople, subscribeYearDays } from "@/lib/people";
import { missedDays, streaks, type DaySummary } from "@/lib/stats";
import { dinnersDue, type DinnerClaim } from "@/lib/dinners";
import { publicName, publicPhoto, type UserProfile } from "@/lib/types";
import { useToday } from "./useTodaySets";

export type PersonRow = {
  uid: string;
  name: string;
  photo: string | null;
  todayReps: number;
  target: number;
  done: boolean;
  missed: number;
  streak: number;
  /** Dinners still owed. */
  dinnersDue: number;
  /** Every dinner owed this year (one per missed day), hosted ones included. */
  dinnersTotal: number;
  /** Dinners hosted and confirmed by everyone. */
  dinnersHosted: number;
  days: DaySummary[];
};

/** Everyone in the challenge with today's status, missed days and dinners owed. */
export function useEveryone(enabled: boolean) {
  const today = useToday();
  const year = today.date.slice(0, 4);
  const [people, setPeople] = useState<UserProfile[] | null>(null);
  const [daysBy, setDaysBy] = useState<Record<string, DaySummary[]>>({});
  const [claims, setClaims] = useState<DinnerClaim[]>([]);
  const [error, setError] = useState<string | null>(null);
  const subs = useRef(new Map<string, () => void>());

  useEffect(() => {
    if (!enabled) return;
    const stopPeople = subscribePeople(setPeople, (err) => {
      console.error("People failed:", err);
      setError("Couldn't load everyone.");
    });
    const stopClaims = subscribeClaims(setClaims, (err) => console.error("Claims failed:", err));
    return () => {
      stopPeople();
      stopClaims();
    };
  }, [enabled]);

  // One live listener per person's days (re-made when the year changes).
  const uidKey = people ? people.map((p) => p.uid).sort().join(",") : "";
  useEffect(() => {
    const map = subs.current;
    const wanted = new Set(uidKey ? uidKey.split(",") : []);
    for (const [key, stop] of map) {
      const [uid, y] = key.split("|");
      if (!wanted.has(uid) || y !== year) {
        stop();
        map.delete(key);
      }
    }
    for (const uid of wanted) {
      const key = `${uid}|${year}`;
      if (map.has(key)) continue;
      map.set(
        key,
        subscribeYearDays(
          uid,
          year,
          (days) => setDaysBy((cur) => ({ ...cur, [uid]: days })),
          (err) => console.error("Days failed for", uid, err),
        ),
      );
    }
  }, [uidKey, year]);

  useEffect(() => {
    const map = subs.current;
    return () => {
      for (const stop of map.values()) stop();
      map.clear();
    };
  }, []);

  const rows = useMemo<PersonRow[]>(() => {
    if (!people) return [];
    return people.map((p) => {
      const days = daysBy[p.uid] ?? [];
      const todayReps = days.find((d) => d.date === today.date)?.reps ?? 0;
      const missed = missedDays(days, p.startDate ?? null, today.date).length;
      const due = dinnersDue(missed, claims, p.uid, year);
      return {
        uid: p.uid,
        name: publicName(p),
        photo: publicPhoto(p),
        todayReps,
        target: today.target,
        done: todayReps >= today.target,
        missed,
        streak: streaks(days, today.date).current,
        dinnersDue: due,
        dinnersTotal: missed,
        dinnersHosted: missed - due,
        days,
      };
    });
  }, [people, daysBy, claims, today.date, today.target, year]);

  const loading = people === null || people.some((p) => !(p.uid in daysBy));
  return { rows, claims, loading, error, today };
}
