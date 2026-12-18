// Vinyl Library service worker — lets the app open and show your library offline.
//
// Strategy:
//   - App shell (pages, JS, CSS): network first, cached copy when offline, so a
//     new deploy is picked up immediately whenever there is a connection.
//   - Library data GETs: network first, cached copy when offline.
//   - Cover images (Discogs CDN) and fonts: cache first (they never change).
//   - Everything else (writes, auth, search): straight to the network.

const VERSION = "v2.1.0-crates";
const SHELL = `vl-shell-${VERSION}`;
const DATA = "vl-data";
const MEDIA = "vl-media";
const MEDIA_MAX = 600;

const SHELL_FILES = [
  "/", "/index.html", "/style.css",
  "/js/core.js", "/js/library.js", "/js/detail.js", "/js/scan.js", "/js/pages.js", "/js/crates.js", "/js/main.js",
  "/vendor/html5-qrcode.min.js", "/manifest.json",
  "/icons/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png",
];

const CACHEABLE_API = [/^\/api\/library$/, /^\/api\/users\/[^/]+$/, /^\/api\/app\/(wishlist|profile|config|crates)$/, /^\/api\/auth\/me$/, /^\/api\/friends$/];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("vl-shell-") && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-api-cache") {
    event.waitUntil(caches.delete(DATA));
  }
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: false });
    if (hit) return hit;
    if (fallbackUrl) {
      const shell = await caches.open(SHELL);
      const fb = await shell.match(fallbackUrl);
      if (fb) return fb;
    }
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === "opaque") {
    cache.put(request, res.clone());
    cache.keys().then((keys) => { if (keys.length > MEDIA_MAX) keys.slice(0, keys.length - MEDIA_MAX).forEach((k) => cache.delete(k)); });
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.hostname === "i.discogs.com" || url.hostname === "fonts.gstatic.com" || url.hostname === "fonts.googleapis.com") {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/")) {
    if (url.pathname === "/api/app/cover") { event.respondWith(cacheFirst(req)); return; }
    if (CACHEABLE_API.some((re) => re.test(url.pathname))) {
      event.respondWith(networkFirst(req, DATA));
    }
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, SHELL, "/index.html"));
    return;
  }
  event.respondWith(networkFirst(req, SHELL));
});
