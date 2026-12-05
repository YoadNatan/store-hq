// Store HQ · the service worker: makes the app installable, opens fast from the home screen, keeps working without a
// connection, and receives phone notifications.
// - The app shell (page, script, styles, icons) is network-first with a cached copy for offline, so a deploy shows up
//   on the next open.
// - Business data (GET /api/app reads) is network-first too; the last good answer of each read is kept on the device,
//   and served when the network fails, marked with x-shq-cache: <when> so the screen says it's a saved copy. Signing
//   out deletes that copy. Writes, the assistant's streams and everything else under /api/ always go to the server.
// - Notifications: the payload is Declarative Web Push with our fields beside it (see api/_lib/push.js). Showing one
//   sets the app's badge; tapping one opens the app at its screen, in the window already open when there is one.
"use strict";
const VERSION = "shq-v14";
const DATA = "shq-data-v1";
const SHELL = ["/", "/app.js", "/app.css", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png", "/icons/favicon-32.png"];
const READS = new Set(["schema", "overview", "list", "get", "related", "search", "notifs", "chats", "chat", "pulse", "users"]);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function dataRead(req) {
  try {
    const r = await fetch(req);
    if (r.ok) { const copy = r.clone(); caches.open(DATA).then((c) => c.put(req, copy)).catch(() => {}); }
    if (r.status === 401) caches.delete(DATA);
    return r;
  } catch (err) {
    const hit = await caches.match(req, { cacheName: DATA });
    if (!hit) throw err;
    const headers = new Headers(hit.headers);
    headers.set("x-shq-cache", hit.headers.get("date") || new Date().toUTCString());
    return new Response(await hit.blob(), { status: 200, headers });
  }
}

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname === "/api/app" && READS.has(u.searchParams.get("op"))) { e.respondWith(dataRead(e.request)); return; }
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

self.addEventListener("message", (e) => {
  if (e.data && e.data.op === "signed_out") e.waitUntil(caches.delete(DATA));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const n = d.notification || {};
  const url = d.url || n.navigate || "/";
  const badge = Number.isInteger(d.badge) ? d.badge : Number.isInteger(n.app_badge) ? n.app_badge : null;
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || n.title || "Store HQ", {
      body: d.body || n.body || "",
      tag: d.tag || n.tag || undefined,
      renotify: !!(d.tag || n.tag),
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      dir: "rtl",
      lang: "he",
      timestamp: Date.now(),
      data: { url, kind: d.kind || null },
    });
    if (badge != null && self.navigator.setAppBadge) await (badge ? self.navigator.setAppBadge(badge) : self.navigator.clearAppBadge()).catch(() => {});
    // An open app refreshes its badges and shows the news at once.
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ op: "push", kind: d.kind || null });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
    const c = list.find((x) => new URL(x.url).origin === self.location.origin);
    if (c) { await c.focus().catch(() => {}); c.postMessage({ op: "nav", url }); return; }
    return self.clients.openWindow(url);
  }));
});

// The browser rotated the subscription: subscribe again with the same key and tell the server (cookie auth), so
// notifications keep arriving without opening the app.
self.addEventListener("pushsubscriptionchange", (e) => {
  e.waitUntil((async () => {
    try {
      const old = e.oldSubscription && e.oldSubscription.endpoint;
      let sub = e.newSubscription;
      if (!sub) {
        const k = await (await fetch("/api/app", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "push_key" }) })).json();
        const raw = atob((k.publicKey + "=".repeat((4 - (k.publicKey.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
        sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (ch) => ch.charCodeAt(0)) });
      }
      await fetch("/api/app", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "push_subscribe", subscription: sub.toJSON(), old }) });
    } catch {}
  })());
});
