// Minimal service worker: makes the app installable and shows the last
// loaded page when offline. Page loads are network-first, so a new deployment
// is always picked up when online. Everything else goes straight to the network.
const CACHE = "pushup-pages-v1";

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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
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
