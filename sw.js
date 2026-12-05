/* MilesCompass service worker: works offline, and shows notifications. beb03a64b481 is set at build. */
const CACHE = "mc-beb03a64b481";
// Everything is relative to where the app lives, so it works at a domain's root or under a path (GitHub Pages).
const BASE = new URL("./", self.location).pathname;
const APP = BASE + "index.html";
const SHELL = [BASE, APP, BASE + "manifest.webmanifest", BASE + "icons/icon-192.png", BASE + "icons/icon-512.png", BASE + "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("mc-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // the server, Stripe and Google go straight to the network
  if (req.mode === "navigate") {
    // Pages: the newest version when online. Offline, or a network so slow it takes over 4 seconds, opens the
    // saved copy (and the newest still downloads for next time). Error pages are never saved as the copy.
    // Only the app page is saved as the offline copy; the legal pages and the 404 page never replace it.
    const isApp = url.pathname === BASE || url.pathname === APP || url.pathname.startsWith(BASE + "t/");
    if (!isApp) { e.respondWith(fetch(req).catch(() => caches.match(APP).then((hit) => hit || Response.error()))); return; }
    const net = fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(APP, copy)); }
      return r;
    });
    e.respondWith(new Promise((resolve) => {
      let done = false;
      const settle = (r) => { if (!done && r) { done = true; resolve(r); } };
      const timer = setTimeout(() => caches.match(APP).then(settle), 4000);
      net.then((r) => {
        if (r.ok) { clearTimeout(timer); settle(r); return; }
        caches.match(APP).then((hit) => { clearTimeout(timer); settle(hit || r); }); // a server error: the saved copy if we have one
      }).catch(() => caches.match(APP).then((hit) => { clearTimeout(timer); settle(hit || Response.error()); }));
    }));
    e.waitUntil(net.catch(() => {}));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok && (url.pathname.startsWith(BASE + "icons/") || url.pathname.endsWith(".webmanifest"))) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  })));
});

self.addEventListener("push", (e) => {
  let m = { title: "MilesCompass", body: "", url: BASE };
  try { m = { ...m, ...e.data.json() }; } catch { if (e.data) m.body = e.data.text(); }
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, icon: BASE + "icons/icon-192.png", badge: BASE + "icons/badge-72.png", data: { url: m.url }, tag: m.url }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || BASE, location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(location.origin) && "focus" in c) { c.postMessage({ type: "open", url: target }); return c.focus(); }
    return self.clients.openWindow(target);
  }));
});
