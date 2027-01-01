/**
 * Home-screen presence without a native app or a server:
 *  - app icon badge with today's remaining pushups (Badging API)
 *  - the service worker refreshes the badge for the new day and can send an
 *    evening reminder, via Periodic Background Sync (installed app, Chrome/Android)
 *
 * The page writes a small state blob to Cache Storage; the service worker reads
 * it, because a service worker can't use localStorage or Firebase here.
 */

export type HomePrefs = {
  badge: boolean;
  reminder: boolean;
  /** Local hour (0–23) from which the evening reminder may be sent. */
  reminderHour: number;
};

export type HomeState = {
  date: string;
  reps: number;
  target: number;
  badge: boolean;
  reminder: boolean;
  reminderHour: number;
  remindedOn: string | null;
};

const PREFS_KEY = "homePrefs";
const STATE_CACHE = "pushup-state";
const STATE_URL = "/__home-state";
export const SYNC_TAG = "daily-check";
export const DEFAULT_PREFS: HomePrefs = { badge: true, reminder: false, reminderHour: 19 };

export function loadPrefs(): HomePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<HomePrefs>;
    return {
      badge: typeof p.badge === "boolean" ? p.badge : DEFAULT_PREFS.badge,
      reminder: typeof p.reminder === "boolean" ? p.reminder : DEFAULT_PREFS.reminder,
      reminderHour:
        typeof p.reminderHour === "number" && p.reminderHour >= 0 && p.reminderHour <= 23
          ? Math.round(p.reminderHour)
          : DEFAULT_PREFS.reminderHour,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: HomePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent("homeprefs", { detail: prefs }));
}

export const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

export const badgeSupported = () => typeof navigator !== "undefined" && "setAppBadge" in navigator;
export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;
export const periodicSyncSupported = () =>
  typeof window !== "undefined" &&
  "ServiceWorkerRegistration" in window &&
  "periodicSync" in ServiceWorkerRegistration.prototype;

type PeriodicSync = {
  register(tag: string, opts: { minInterval: number }): Promise<void>;
  unregister(tag: string): Promise<void>;
};

async function readState(): Promise<HomeState | null> {
  try {
    const hit = await (await caches.open(STATE_CACHE)).match(STATE_URL);
    return hit ? ((await hit.json()) as HomeState) : null;
  } catch {
    return null;
  }
}

async function writeState(state: HomeState): Promise<void> {
  try {
    const cache = await caches.open(STATE_CACHE);
    await cache.put(
      STATE_URL,
      new Response(JSON.stringify(state), { headers: { "Content-Type": "application/json" } }),
    );
  } catch {
    /* Cache Storage unavailable (private mode) */
  }
}

export async function setBadge(remaining: number | null): Promise<void> {
  if (!badgeSupported()) return;
  try {
    if (remaining && remaining > 0) await navigator.setAppBadge(remaining);
    else await navigator.clearAppBadge();
  } catch {
    /* not installed / no permission: ignore */
  }
}

/** Called whenever today's numbers or the prefs change. */
export async function syncHomeScreen(
  today: { date: string; target: number; reps: number },
  prefs: HomePrefs,
): Promise<void> {
  const prev = await readState();
  await writeState({
    date: today.date,
    reps: today.reps,
    target: today.target,
    badge: prefs.badge,
    reminder: prefs.reminder,
    reminderHour: prefs.reminderHour,
    // The service worker sends at most one reminder per date.
    remindedOn: prev?.remindedOn ?? null,
  });
  await setBadge(prefs.badge ? Math.max(0, today.target - today.reps) : null);
}

export async function requestNotifications(): Promise<NotificationPermission | "unsupported"> {
  if (!notificationsSupported()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

/** Ask the browser to wake our service worker roughly hourly. */
export async function setBackgroundCheck(on: boolean): Promise<"ok" | "unsupported" | "not-installed"> {
  if (!periodicSyncSupported() || !("serviceWorker" in navigator)) return "unsupported";
  try {
    const reg = await navigator.serviceWorker.ready;
    const sync = (reg as ServiceWorkerRegistration & { periodicSync: PeriodicSync }).periodicSync;
    if (!on) {
      await sync.unregister(SYNC_TAG);
      return "ok";
    }
    const status = await navigator.permissions.query({
      name: "periodic-background-sync" as PermissionName,
    });
    if (status.state !== "granted") return "not-installed";
    await sync.register(SYNC_TAG, { minInterval: 60 * 60 * 1000 });
    return "ok";
  } catch (err) {
    console.warn("Periodic sync failed:", err);
    return "not-installed";
  }
}
