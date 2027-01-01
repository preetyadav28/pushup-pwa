// Service worker:
//  - makes the app installable and shows the last loaded page when offline
//    (page loads are network-first, so a new deployment is always picked up)
//  - keeps the app-icon badge right for the new day, and sends the optional
//    evening reminder, when the browser wakes it (Periodic Background Sync)
const CACHE = "pushup-pages-v2";
const STATE_CACHE = "pushup-state";
const STATE_URL = "/__home-state";
const KEEP = [CACHE, STATE_CACHE];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add("/"))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request)
          .then((hit) => hit || caches.match("/"))
          .then(
            (hit) =>
              hit ||
              new Response("You're offline. Reconnect to use Pushup Tracker.", {
                status: 503,
                headers: { "Content-Type": "text/plain" },
              }),
          ),
      ),
  );
});

// ---------- Home screen: badge + evening reminder ----------

function pad(n) {
  return String(n).padStart(2, "0");
}

function localDateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Day of the year = today's challenge target (1 Jan = 1).
function dayOfYear(d) {
  const start = Date.UTC(d.getFullYear(), 0, 1);
  const now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((now - start) / 86400000) + 1;
}

async function readState() {
  try {
    const hit = await (await caches.open(STATE_CACHE)).match(STATE_URL);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function writeState(state) {
  const cache = await caches.open(STATE_CACHE);
  await cache.put(
    STATE_URL,
    new Response(JSON.stringify(state), { headers: { "Content-Type": "application/json" } }),
  );
}

async function dailyCheck() {
  const state = await readState();
  if (!state) return; // never signed in on this device

  const now = new Date();
  const date = localDateKey(now);
  const target = dayOfYear(now);
  const reps = state.date === date ? state.reps : 0; // new day: nothing done yet
  const remaining = Math.max(0, target - reps);

  if (self.navigator.setAppBadge) {
    try {
      if (state.badge && remaining > 0) await self.navigator.setAppBadge(remaining);
      else await self.navigator.clearAppBadge();
    } catch {
      /* ignore */
    }
  }

  const due =
    state.reminder &&
    remaining > 0 &&
    now.getHours() >= state.reminderHour &&
    state.remindedOn !== date &&
    self.Notification &&
    Notification.permission === "granted";
  if (!due) return;

  // Don't nag while the app is open on screen.
  const open = await self.clients.matchAll({ type: "window" });
  if (open.some((c) => c.visibilityState === "visible")) return;

  await self.registration.showNotification(`Day ${target}: ${remaining} pushups to go`, {
    body:
      reps > 0
        ? `You've done ${reps} of ${target} today. Finish the streak!`
        : `Today's challenge is ${target} pushups.`,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: "daily-reminder",
    data: { url: "/train?mode=challenge" },
  });
  await writeState({ ...state, remindedOn: date });
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "daily-check") event.waitUntil(dailyCheck());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "daily-check") event.waitUntil(dailyCheck());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const client = clients.find((c) => new URL(c.url).origin === self.location.origin);
      if (client) return client.focus().then((c) => (c && "navigate" in c ? c.navigate(url) : undefined));
      return self.clients.openWindow(url);
    }),
  );
});
