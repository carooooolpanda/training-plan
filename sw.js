// Keeps a copy of the app's own files so it opens without signal. Never caches personal data.
const CACHE = 'training-app';
const FILES = ["./","style.css","library.js","sync.js","app.js","photos/chest-fly.jpg","photos/chest-press.jpg","photos/kickback.jpg","photos/lat-pulldown.jpg","photos/leg-curl.jpg","photos/leg-extension.jpg","photos/leg-lower.jpg","photos/leg-press.jpg","photos/plank.jpg","photos/push-up.jpg","photos/rower.jpg","photos/seated-row.jpg","photos/shoulder-press.jpg","photos/sit-up.jpg","photos/squat.jpg","photos/treadmill.jpg"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request);
      if (r.ok) await cache.put(e.request, r.clone());
      return r;
    } catch (err) { return (await cache.match(e.request, { ignoreSearch: true })) || Response.error(); }
  })());
});
