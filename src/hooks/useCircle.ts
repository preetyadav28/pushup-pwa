"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import {
  subscribeGroup,
  subscribeGroupClaims,
  subscribeJoinDates,
  subscribeMyGroupIds,
  type Group,
} from "@/lib/groups";
import { subscribeYearDays } from "@/lib/people";
import { groupStart, missedDays, streaks, type DaySummary } from "@/lib/stats";
import { dinnersDue, type DinnerClaim } from "@/lib/dinners";
import { publicName, publicPhoto, type UserProfile } from "@/lib/types";
import { useKeyedSubs } from "./useKeyedSubs";
import { useToday } from "./useTodaySets";

export type PersonRow = {
  uid: string;
  name: string;
  photo: string | null;
  todayReps: number;
  target: number;
  done: boolean;
  /** Missed days since joining this group. */
  missed: number;
  streak: number;
  dinnersDue: number;
  /** Every dinner owed in this group this year, hosted ones included. */
  dinnersTotal: number;
};

export type GroupData = Group & { claims: DinnerClaim[]; joinDates: Record<string, string> };

/** Everything about the groups you're in: members, today's numbers, dinners. */
export function useCircle(uid: string | null | undefined) {
  const today = useToday();
  const year = today.date.slice(0, 4);
  const [groupIds, setGroupIds] = useState<string[] | null>(null);

  useEffect(() => {
    if (!uid) return;
    return subscribeMyGroupIds(uid, setGroupIds, (e) => {
      console.error("Groups failed:", e);
      setGroupIds([]);
    });
  }, [uid]);

  const ids = groupIds ?? [];
  const groupDocs = useKeyedSubs<Group | null>(ids, subscribeGroup);
  const claimsBy = useKeyedSubs<DinnerClaim[]>(ids, subscribeGroupClaims);
  const joinsBy = useKeyedSubs<Record<string, string>>(ids, subscribeJoinDates);

  const memberIds = useMemo(
    () => [...new Set([...(uid ? [uid] : []), ...ids.flatMap((g) => groupDocs[g]?.memberIds ?? [])])],
    [ids, groupDocs, uid],
  );
  const profiles = useKeyedSubs<UserProfile | null>(memberIds, (m, onData, onError) =>
    onSnapshot(
      doc(getDb(), "users", m),
      (s) => onData(s.exists() ? ({ ...(s.data() as UserProfile), uid: s.id }) : null),
      onError,
    ),
  );
  const daysBy = useKeyedSubs<DaySummary[]>(
    memberIds,
    (m, onData, onError) => subscribeYearDays(m, year, onData, onError),
    year,
  );

  const groups: GroupData[] = useMemo(
    () =>
      ids
        .map((g) => groupDocs[g])
        .filter((g): g is Group => !!g)
        .map((g) => ({ ...g, claims: claimsBy[g.id] ?? [], joinDates: joinsBy[g.id] ?? {} }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [ids, groupDocs, claimsBy, joinsBy],
  );

  const rowsFor = useCallback(
    (groupId: string): PersonRow[] => {
      const g = groups.find((x) => x.id === groupId);
      if (!g) return [];
      return g.memberIds.map((m) => {
        const p = profiles[m];
        const days = daysBy[m] ?? [];
        const todayReps = days.find((d) => d.date === today.date)?.reps ?? 0;
        const missed = missedDays(days, groupStart(p?.startDate ?? null, g.joinDates[m] || null), today.date).length;
        return {
          uid: m,
          name: publicName(p),
          photo: publicPhoto(p),
          todayReps,
          target: today.target,
          done: todayReps >= today.target,
          missed,
          streak: streaks(days, today.date).current,
          dinnersDue: dinnersDue(missed, g.claims, m, year),
          dinnersTotal: missed,
        };
      });
    },
    [groups, profiles, daysBy, today.date, today.target, year],
  );

  const nameOf = useCallback((m: string) => publicName(profiles[m]), [profiles]);
  const photoOf = useCallback((m: string) => publicPhoto(profiles[m]), [profiles]);

  const loading =
    groupIds === null ||
    ids.some((g) => !(g in groupDocs)) ||
    memberIds.some((m) => !(m in profiles) || !(m in daysBy));

  return { groups, rowsFor, nameOf, photoOf, loading, today };
}

/** The group shown on Home and Dinners (remembered on this phone). */
export function useCurrentGroup(groups: GroupData[]) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    try {
      setPicked(localStorage.getItem("currentGroup"));
    } catch {
      /* storage unavailable */
    }
  }, []);
  const current = groups.find((g) => g.id === picked) ?? groups[0] ?? null;
  const choose = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem("currentGroup", id);
    } catch {
      /* storage unavailable */
    }
  };
  return { current, choose };
}
