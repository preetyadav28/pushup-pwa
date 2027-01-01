"use client";

import { useEffect } from "react";

/**
 * Keeps the screen awake while `enabled` is true, so the phone doesn't dim
 * mid-set. Re-acquires the lock when the tab becomes visible again (browsers
 * release it automatically when you switch away). Silently no-ops on browsers
 * without the Wake Lock API.
 */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !("wakeLock" in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = async () => {
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (disposed) {
          lock.release().catch(() => {});
        } else {
          sentinel = lock;
        }
      } catch {
        // Denied (e.g. low battery mode) — not fatal.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !disposed) acquire();
    };

    acquire();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      sentinel?.release().catch(() => {});
    };
  }, [enabled]);
}
