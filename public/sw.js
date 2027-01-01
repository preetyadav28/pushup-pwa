// Service worker:
//  - makes the app installable and shows the last loaded page when offline
//    (page loads are network-first, so a new deployment is always picked up)
//  - keeps the app-icon badge (pushups left today) right for the new day when
//    the browser wakes it (Periodic Background Sync)
const CACHE = "pushup-pages-v3";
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

// ---------- Home screen: badge ----------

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
      if (remaining > 0) await self.navigator.setAppBadge(remaining);
      else await self.navigator.clearAppBadge();
    } catch {
      /* ignore */
    }
  }
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "daily-check") event.waitUntil(dailyCheck());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "daily-check") event.waitUntil(dailyCheck());
});
