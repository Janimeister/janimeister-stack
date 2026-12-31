/* global self, caches, fetch, URL */
// The build replaces this list with the public, versioned assets.
const files = ["__FILES__"];
const version = "treeni-shell-__VERSION__";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("treeni-shell-") && key !== version)
          await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (
    request.mode === "navigate" &&
    ["/", "/dashboard", "/workouts/new"].includes(url.pathname)
  ) {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/index.html", { cacheName: version }),
      ),
    );
  } else if (
    files.includes(url.pathname) &&
    (url.pathname.startsWith("/assets/") || url.pathname === "/mark.svg")
  ) {
    event.respondWith(
      caches
        .match(url.pathname, { cacheName: version })
        .then((hit) => hit || fetch(request)),
    );
  }
});
