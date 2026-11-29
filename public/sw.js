// ── PlanR Service Worker ──────────────────────────────────────────────────────
// Strategy:
//   • App shell (HTML)         → network-first (fresh deploy online, cached offline)
//   • Hashed JS/CSS chunks     → cache-first (immutable, versioned by filename)
//   • Static images / icons    → cache-first, long-lived
//   • Firebase / analytics     → skip (always network)
//
// Fonts are self-hosted by next/font at build time (served from /_next/static/),
// so there are no Google Fonts CDN requests to special-case here.
//
// CACHE_VERSION is stamped with the build id at build time by
// scripts/inject-precache.mjs, so every deploy gets fresh cache names and the
// activate handler purges the previous build's shell + assets. The literal below
// is the dev/un-injected fallback — keep it matching the regex in that script.

const CACHE_VERSION = 'planr-dev';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;

const ALL_CACHES = [SHELL_CACHE, ASSET_CACHE];

// ── Push-only mode ───────────────────────────────────────────────────────────
// Registered as `/sw.js?nocache=1` (see components/ServiceWorkerRegistration.tsx).
//
// iOS used to have the worker unregistered outright, which also removed the
// only route iOS has to a notification: Web Push needs a service worker, and
// iOS has no `new Notification()` fallback. The thing that made unregistering
// attractive was the CACHING — stale shells surviving a deploy — not the push
// handler, so this mode keeps install/activate/push/notificationclick and drops
// every cache interaction instead. Activate still purges old caches, so a
// device moving into this mode cleans up whatever it had.
const PUSH_ONLY = new URL(self.location.href).searchParams.get('nocache') === '1';

// Minimal shell precache. The entry JS chunks are appended at build time by
// scripts/inject-precache.mjs (see PRECACHE_ASSETS); hashed chunks not listed
// there are still cached on first fetch.
const PRECACHE_SHELL = ['/', '/manifest.json'];

// Populated at build time with the entry chunk URLs from out/index.html.
// Left empty in source so `next dev` and un-injected builds still work.
const PRECACHE_ASSETS = [];

// ── Install ───────────────────────────────────────────────────────────────────

self.addEventListener('install', (e) => {
  // Take over as soon as installed so a new deploy's cache purge + fresh shell
  // apply on the next load instead of waiting for every tab to close.
  self.skipWaiting();
  if (PUSH_ONLY) return;
  e.waitUntil(
    Promise.all([
      // Shell is required — a failed shell precache should fail the install.
      caches.open(SHELL_CACHE).then((c) => c.addAll(PRECACHE_SHELL)),
      // Entry chunks are best-effort — one missing chunk must not abort install.
      caches.open(ASSET_CACHE).then((c) =>
        Promise.allSettled(PRECACHE_ASSETS.map((url) => c.add(url)))
      ),
    ])
  );
});

// ── Activate ─────────────────────────────────────────────────────────────────

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => (PUSH_ONLY ? k.startsWith('planr-') : !ALL_CACHES.includes(k)))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ── Fetch ─────────────────────────────────────────────────────────────────────

self.addEventListener('fetch', (e) => {
  // Returning without calling respondWith leaves the request entirely to the
  // network — the browser behaves exactly as if no worker were installed.
  if (PUSH_ONLY) return;

  const { request } = e;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Skip: Firebase, analytics, cross-origin API calls
  const skipHosts = [
    'firestore.googleapis.com',
    'identitytoolkit.googleapis.com',
    'firebaseapp.com',
    'googleapis.com',
    'google-analytics.com',
    'googletagmanager.com',
  ];
  if (skipHosts.some((h) => url.hostname.endsWith(h))) return;

  // 2. Hashed static assets (_next/static/**) — cache-first, immutable
  //    Next.js content-hashes these filenames, so stale entries never serve wrong code
  if (url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')) {
    e.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // 3. Static images / icons / SVGs / fonts from same origin — cache-first
  if (
    url.origin === self.location.origin &&
    /\.(svg|png|jpg|jpeg|webp|avif|ico|woff2?)$/i.test(url.pathname)
  ) {
    e.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // 4. App shell navigation — network-first. Serving a stale shell online can
  //    boot an old JS runtime that requests chunks removed by a new deploy.
  //    Offline launches still fall back to the cached shell.
  if (request.mode === 'navigate') {
    e.respondWith(networkFirst(request, SHELL_CACHE, '/'));
    return;
  }

  // 5. Everything else same-origin (e.g. manifest.json) — stale-while-revalidate
  if (url.origin === self.location.origin) {
    e.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
    return;
  }

  // 6. Unknown cross-origin — pass through
});

// ── Helpers ───────────────────────────────────────────────────────────────────

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    // A missing hashed asset (e.g. an old chunk removed by a new deploy) is
    // rewritten by Firebase Hosting to `200 + index.html`. Never cache or return
    // that HTML for a JS/CSS/asset request — it would be parsed as script and
    // throw "Unexpected token '<'". Treat it as a hard miss instead.
    if (response.ok && !isHtml(response)) {
      cache.put(request, response.clone());
      return response;
    }
    if (response.ok && isHtml(response)) {
      return new Response('Stale asset', { status: 504 });
    }
    return response;
  } catch {
    return new Response('Network error', { status: 408 });
  }
}

// Fetch a fresh shell when online, and fall back to the cached shell when
// offline or the network is unavailable.
async function networkFirst(request, cacheName, fallbackPath) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackPath) {
      const fallback = await cache.match(fallbackPath);
      if (fallback) return fallback;
    }
    return new Response('Offline', { status: 503 });
  }
}

// True when a response is an HTML document (the Firebase SPA-rewrite fallback),
// which must not be served in place of a hashed script/style/asset.
function isHtml(response) {
  return (response.headers.get('content-type') || '').includes('text/html');
}

// Serve the cached response immediately (if present) while fetching a fresh copy
// in the background to update the cache. Falls back to the network on a cache
// miss, and to `fallbackPath` (the app shell) when both miss and we're offline.
async function staleWhileRevalidate(request, cacheName, fallbackPath) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkFetch = fetch(request)
    .then((response) => {
      if (response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Don't let the background refresh block the response.
    networkFetch;
    return cached;
  }

  const response = await networkFetch;
  if (response) return response;

  if (fallbackPath) {
    const fallback = await cache.match(fallbackPath);
    if (fallback) return fallback;
  }
  return new Response('Offline', { status: 503 });
}

// ── Notifications ─────────────────────────────────────────────────────────────
// Reminders arrive two ways, both landing here: while the app is open,
// lib/reminders.ts calls registration.showNotification directly; while it is
// closed, the server sends a Web Push (VAPID) message that fires the `push`
// event below. Both use the same `tag` (planr-task-… / planr-ritual-… /
// planr-nudge-…) so a foreground and a server notification collapse into one.

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'PlanR', body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'PlanR';
  const options = {
    body: payload.body || '',
    tag: payload.tag || undefined,
    renotify: !!payload.tag,
    icon: '/icons/icon.svg',
    badge: '/icons/badge-96.png',
    // Matches lib/reminders.ts's alertOptions. Without requireInteraction a
    // notification auto-dismisses after a few seconds, so one that arrives
    // while the user is looking elsewhere is indistinguishable from one that
    // never arrived. The two paths share tags and must also share behaviour.
    requireInteraction: true,
    vibrate: [120, 60, 120],
    data: { url: payload.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) return client.focus();
        }
        return self.clients.openWindow(url);
      })
  );
});
