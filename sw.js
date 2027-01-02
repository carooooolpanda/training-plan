// Keeps a copy of the app's own files so it opens without signal. Never caches personal data.
const CACHE = 'training-app-31';
const FILES = ["./","tokens.css","style.css","trainer.css","library.js","sync.js","qr.js","share.js","plan.js","readdoc.js","editor.js","trainer.js","scan.js","jsqr.js","app.js","font/archivo.woff2","art/chest-fly.svg","art/chest-press.svg","art/free-choice.svg","art/kickback.svg","art/lat-pulldown.svg","art/leg-curl.svg","art/leg-extension.svg","art/leg-lower.svg","art/leg-press.svg","art/plank.svg","art/push-up.svg","art/rower.svg","art/seated-row.svg","art/shoulder-press.svg","art/sit-up.svg","art/squat.svg","art/treadmill.svg","art/wall-sit.svg"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(Promise.all(['training-app', 'training-app-2', 'training-app-3', 'training-app-4', 'training-app-5', 'training-app-6', 'training-app-7', 'training-app-8', 'training-app-9', 'training-app-10', 'training-app-11', 'training-app-12', 'training-app-13', 'training-app-14', 'training-app-15', 'training-app-16', 'training-app-17', 'training-app-18', 'training-app-19', 'training-app-20', 'training-app-21', 'training-app-22', 'training-app-23', 'training-app-24', 'training-app-25', 'training-app-26', 'training-app-27', 'training-app-28', 'training-app-29', 'training-app-30'].map(c => caches.delete(c))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request);
      if (r.ok && !new URL(e.request.url).search) await cache.put(e.request, r.clone()).catch(() => {});
      // A server outage shouldn’t show an error page when the app is already saved here.
      return r.status >= 500 ? (await cache.match(e.request, { ignoreSearch: true })) || r : r;
    } catch (err) { return (await cache.match(e.request, { ignoreSearch: true })) || Response.error(); }
  })());
});
