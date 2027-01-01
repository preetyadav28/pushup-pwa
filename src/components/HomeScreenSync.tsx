"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTodaySets } from "@/hooks/useTodaySets";
import { loadPrefs, setBackgroundCheck, syncHomeScreen, type HomePrefs } from "@/lib/homescreen";

/** Keeps the app-icon badge and the service worker's state up to date. */
export default function HomeScreenSync() {
  const { user } = useAuth();
  const { today, loading, totalReps } = useTodaySets(user?.uid);
  const [prefs, setPrefs] = useState<HomePrefs | null>(null);

  useEffect(() => {
    setPrefs(loadPrefs());
    const onChange = (e: Event) => setPrefs((e as CustomEvent<HomePrefs>).detail);
    window.addEventListener("homeprefs", onChange);
    return () => window.removeEventListener("homeprefs", onChange);
  }, []);

  useEffect(() => {
    if (!user || loading || !prefs) return;
    void syncHomeScreen({ date: today.date, target: today.target, reps: totalReps }, prefs);
  }, [user, loading, prefs, today.date, today.target, totalReps]);

  // Keep the background check registered while the badge or reminder is on.
  useEffect(() => {
    if (!user || !prefs) return;
    void setBackgroundCheck(prefs.badge || prefs.reminder);
  }, [user, prefs]);

  // Signed out: clear the badge.
  useEffect(() => {
    if (!user && "clearAppBadge" in navigator) navigator.clearAppBadge().catch(() => {});
  }, [user]);

  return null;
}
