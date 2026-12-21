// Lets phones install the page to the Home Screen.
// Always tries the network first so people get the newest version;
// falls back to the last saved copy if the phone has no signal
// or the network takes more than 3 seconds.
const CACHE = "laney-walk-v2";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// If the network is slow (no answer within 3 seconds) and a saved copy
// exists, show the saved copy. The download keeps going and is saved for
// next time. With no saved copy, it waits for the network as before.
const SLOW_MS = 3000;
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const net = fetch(req, { cache: "no-store" }).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  e.respondWith(
    caches.match(req).then((saved) => {
      if (!saved) return net.catch(() => caches.match(req));
      const slow = new Promise((ok) => setTimeout(() => ok(saved), SLOW_MS));
      return Promise.race([net.catch(() => saved), slow]);
    })
  );
});
