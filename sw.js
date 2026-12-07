/* Service worker: lets Lumen install as an app and open offline.
   Always asks the server first (revalidating, so a new release is picked up immediately); the cache is only a fallback. */
const CACHE = "lumen-v3";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
// push notifications (js/push.js → worker /push → Firebase Cloud Messaging): shown when Lumen isn't open and visible on
// this device; an open, visible Lumen alerts by itself (js/notify.js)
self.addEventListener("push", e => {
  let p = {}; try { p = e.data ? e.data.json() : {}; } catch { p = { data: { title: "Lumen", body: e.data ? e.data.text() : "" } }; }
  const d = p.data || p.notification || {};
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    if (list.some(c => c.visibilityState === "visible" && new URL(c.url).origin === location.origin)) return;
    return self.registration.showNotification(d.title || "Lumen", { body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "assets/icon-192.png", badge: "assets/favicon-48.png", data: { link: d.link || "" } });
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const link = e.notification.data?.link || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const tab = list.find(c => new URL(c.url).origin === location.origin);
    if (tab) { tab.postMessage({ type: "lumen-open", link }); return tab.focus(); }
    return self.clients.openWindow("./" + link);
  }));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return; // never touch Firebase / Google calls
  // "no-cache" = use the browser cache only after the server confirms the file hasn't changed
  const net = req.mode === "navigate" ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }) : fetch(req, { cache: "no-cache" });
  e.respondWith(net.then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(r => r || caches.match("./index.html"))));
});
