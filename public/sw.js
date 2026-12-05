// Store HQ · the service worker: makes the app installable, opens fast from the home screen, shows a clear offline
// message instead of a browser error, and receives phone notifications.
// - The app shell (page, script, styles, icons) is network-first with a cached copy for offline, so a deploy shows up
//   on the next open.
// - /api/* is never cached: business data always comes fresh from the server.
"use strict";
const VERSION = "shq-v5";
const SHELL = ["/", "/app.js", "/app.css", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png", "/icons/favicon-32.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/oauth/") || u.pathname.startsWith("/.well-known/")) return;
  const key = e.request.mode === "navigate" ? "/" : u.pathname;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok && (e.request.mode === "navigate" || SHELL.includes(u.pathname))) {
          const copy = r.clone();
          caches.open(VERSION).then((c) => c.put(key, copy));
        }
        return r;
      })
      .catch(() => caches.match(key).then((hit) => hit || new Response("אין חיבור לאינטרנט.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })))
  );
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Store HQ", {
    body: d.body || "",
    tag: d.tag || undefined,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    dir: "rtl",
    lang: "he",
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (new URL(c.url).origin === self.location.origin) { c.focus(); return c.navigate(url); }
    return self.clients.openWindow(url);
  }));
});
