"use client";

import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTodaySets } from "@/hooks/useTodaySets";
import { setBackgroundCheck, syncHomeScreen } from "@/lib/homescreen";
import { previewDate } from "@/lib/preview";

/** Keeps the app-icon badge (pushups left today) and the service worker's state up to date. */
export default function HomeScreenSync() {
  const { user } = useAuth();
  const { today, loading, totalReps } = useTodaySets(user?.uid);

  useEffect(() => {
    if (!user || loading || previewDate()) return;
    void syncHomeScreen({ date: today.date, target: today.target, reps: totalReps });
  }, [user, loading, today.date, today.target, totalReps]);

  useEffect(() => {
    if (user) void setBackgroundCheck();
  }, [user]);

  useEffect(() => {
    if (!user && "clearAppBadge" in navigator) navigator.clearAppBadge().catch(() => {});
  }, [user]);

  return null;
}
