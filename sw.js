const prefix = "repledger-" + self.registration.scope + "-";
const cacheName = prefix + "v1";
const shell = ["./", "./index.html", "./styles.css", "./catalog.js", "./app.js", "./manifest.webmanifest", "./touch.png", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    if (event.request.mode === "navigate") {
      try { return await fetch(event.request); }
      catch { return (await cache.match("./index.html")) || Response.error(); }
    }
    return (await cache.match(event.request)) || fetch(event.request);
  }));
});
