"use client";

import { useEffect, useState } from "react";
import { fetchGroup, subscribeMyGroupIds, type Group } from "@/lib/groups";

/** The groups you belong to, kept in sync with your profile. */
export function useMyGroups(uid: string | null | undefined) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const unsubscribe = subscribeMyGroupIds(
      uid,
      async (ids) => {
        try {
          const found = await Promise.all(ids.map((id) => fetchGroup(id).catch(() => null)));
          if (cancelled) return;
          setGroups(found.filter((g): g is Group => g !== null));
          setError(null);
        } catch (err) {
          console.error("Loading groups failed:", err);
          if (!cancelled) setError("Couldn't load your groups.");
        } finally {
          if (!cancelled) setLoading(false);
        }
      },
      (err) => {
        console.error("Group ids failed:", err);
        if (!cancelled) {
          setError("Couldn't load your groups.");
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [uid]);

  return { groups, loading, error };
}
