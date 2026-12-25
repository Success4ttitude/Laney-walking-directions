// Lets phones install the page to the Home Screen, and saves data.
//
// Each visit, the phone first asks for version.json (a tiny file that
// changes every time the app is updated).
//  - If the app hasn't changed and the saved copy is less than 10 days
//    old, the saved copy is shown. Nothing big is downloaded.
//  - If the app has changed, the check fails, or the saved copy is
//    10 days old or more, the app is downloaded in full and saved.
//    If that download is slow (more than 3 seconds) or there's no
//    signal, the saved copy is shown instead.
const CACHE = "laney-walk-v3";
const MAX_AGE_MS = 10 * 24 * 60 * 60 * 1000; // 10 days
const SLOW_MS = 3000;

// The app page is saved under one name, whatever was added after it
// (like ?joyce=1 or index.html).
const PAGE_KEY = new URL("./", self.location).href;

// On install, save the page the phone just downloaded (from the phone's
// own short-term storage when it can, so it isn't downloaded twice).
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    fetch(PAGE_KEY, { cache: "force-cache" })
      .then((res) => (res && res.ok ? save(PAGE_KEY, res, null, true) : null))
      .catch(() => {})
  );
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);

// Ask for the current version. Gives null if there's no answer in 3 seconds.
// Pictures and other small files reuse an answer from the last 10 seconds;
// the page itself always asks fresh.
let memo = null;
function latestVersion(fresh) {
  if (!fresh && memo && Date.now() - memo.at < 10000) return memo.p;
  const p = Promise.race([
    fetch("version.json?t=" + Date.now(), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.v) || null)
      .catch(() => null),
    new Promise((ok) => setTimeout(() => ok(null), SLOW_MS)),
  ]);
  memo = { at: Date.now(), p };
  return p;
}

// Save a copy, marked with when it was saved and which version it is.
// For the page, the version is read from the page itself.
async function save(req, res, v, isPage) {
  const body = await res.blob();
  if (isPage) {
    const m = (await body.text()).match(/const PAGE_VERSION="([^"]*)"/);
    v = m ? m[1] : "";
  }
  const h = new Headers(res.headers);
  h.set("x-saved-at", String(Date.now()));
  h.set("x-version", v || "");
  const c = await caches.open(CACHE);
  await c.put(req, new Response(body, { status: res.status, statusText: res.statusText, headers: h }));
}

async function handle(e) {
  const req = e.request;
  const isPage = req.mode === "navigate";
  const key = isPage ? PAGE_KEY : req;
  const [saved, v] = await Promise.all([caches.match(key), latestVersion(isPage)]);
  if (saved) {
    const age = Date.now() - Number(saved.headers.get("x-saved-at") || 0);
    if (v && saved.headers.get("x-version") === v && age < MAX_AGE_MS) return saved;
  }
  // Download in full.
  let stored = Promise.resolve();
  const net = fetch(req, { cache: "no-store" }).then((res) => {
    if (res && res.ok) stored = save(key, res.clone(), v, isPage).catch(() => {});
    return res;
  });
  e.waitUntil(net.then(() => stored, () => {}));
  if (!saved) return net;
  const slow = new Promise((ok) => setTimeout(() => ok(saved), SLOW_MS));
  return Promise.race([net.catch(() => saved), slow]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/version.json")) return; // always straight from the network
  e.respondWith(handle(e));
});
