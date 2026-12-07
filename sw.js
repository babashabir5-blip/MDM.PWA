/* PWA companion for MDM Babapora.
   The Android APK remains the primary offline app. This service worker only
   activates when the same files are opened from an HTTPS browser. */

const VERSION = "20261207g";
const CACHE = "mdm-babapora-" + VERSION;
const OFFLINE_URL = new URL("./index.html", self.location.href).href;
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css?v=" + VERSION,
  "./js/data.js?v=" + VERSION,
  "./js/android.js?v=" + VERSION,
  "./js/pwa.js?v=" + VERSION,
  "./js/app.js?v=" + VERSION,
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE)
            .then((cache) => cache.put(OFFLINE_URL, copy))
            .catch(() => {});
          return response;
        })
        .catch(() => caches.match(OFFLINE_URL).then((cached) =>
          cached || new Response("Offline. Open the app once with internet to cache it.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        ))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE)
            .then((cache) => cache.put(request, copy))
            .catch(() => {});
        }
        return response;
      });
    })
  );
});
