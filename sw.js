/*
 * Store Apps — Service Worker v2.0
 *
 * index.html: network-first so users always get the latest deployment,
 * with a cached copy as an offline fallback. Versioned files (?v=…) are
 * cache-first because their URL changes with every release.
 * API calls to Google Apps Script are never cached here.
 */
const CACHE_NAME = "store-apps-v2.11.0";

const SHELL = [
    "./",
    "./index.html",
    "./css/app.css",
    "./css/dashboard.css",
    "./css/modules.css",
    "./css/daily-sales.css",
    "./css/management-dashboard.css",
    "./css/user-management.css",
    "./manifest.json"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", event => {
    const req = event.request;
    const url = new URL(req.url);

    /* Only same-origin GET requests (never the Apps Script API). */
    if (req.method !== "GET" || url.origin !== self.location.origin) return;

    /*
     * Versioned files (?v=…): cache-first. Their URL changes with every
     * release, so a cached copy is never out of date and the app opens
     * without waiting for the network.
     */
    if (url.searchParams.has("v")) {
        event.respondWith(
            caches.match(req).then(hit => hit || fetch(req).then(res => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
                }
                return res;
            }))
        );
        return;
    }

    event.respondWith(
        fetch(req)
            .then(res => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req, { ignoreSearch: true }))
    );
});
