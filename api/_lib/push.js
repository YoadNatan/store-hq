// Store HQ · phone notifications (Web Push), the delivery half of notify.js (which decides who hears about what).
// Each person's phones subscribe from the installed app; a subscription belongs to the person who was signed in.
// The app re-sends its subscription on every open (so a renewed or moved one is never lost), and the service worker
// re-subscribes by itself when the browser rotates it (pushsubscriptionchange).
//
// The payload is Declarative Web Push (iOS/Safari 18.4+ show it even if the service worker is asleep or gone) with
// our own fields beside it for the service worker everywhere else: { web_push: 8030, notification: { title, body,
// navigate, lang, dir, app_badge, tag }, kind, url }.
//
// VAPID keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY when set in Vercel, else generated once and kept in the store
// (cfg "vapid"), so it works with no setup. Subscriptions live in cfg "push" { <endpoint hash>: { sub, ua, at } }; one
// that the push service says is gone (404/410) is dropped. Sending never fails the action that caused it.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");
const H = require("./http.js");

let lib = null;
// web-push 4 is an ES module: require() of it fails on Node 20 (Vercel), so it is imported.
const wp = async () => (lib = lib || (await import("web-push")));

async function keys() {
  if (H.env("VAPID_PUBLIC_KEY") && H.env("VAPID_PRIVATE_KEY")) return { publicKey: H.env("VAPID_PUBLIC_KEY"), privateKey: H.env("VAPID_PRIVATE_KEY") };
  let k = await S.hget("cfg", "vapid");
  if (!k || !k.publicKey) {
    const gen = (await wp()).generateVAPIDKeys();
    k = { publicKey: gen.publicKey, privateKey: gen.privateKey, at: new Date().toISOString() };
    if (!(await S.claim("lock:vapid", 1, 30))) { await new Promise((r) => setTimeout(r, 500)); return keys(); }
    const again = await S.hget("cfg", "vapid");
    if (again && again.publicKey) k = again; else await S.hset("cfg", "vapid", k);
  }
  return { publicKey: k.publicKey, privateKey: k.privateKey };
}
const idOf = (endpoint) => crypto.createHash("sha256").update(String(endpoint)).digest("base64url").slice(0, 22);
function okEndpoint(u) {
  try { const x = new URL(u); return x.protocol === "https:"; } catch { return false; }
}

async function subscribe(sub, ua, user, old) {
  if (!sub || !okEndpoint(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw Object.assign(new Error("Bad subscription."), { status: 400 });
  const all = (await S.hget("cfg", "push")) || {};
  if (old && okEndpoint(old)) delete all[idOf(old)]; // a rotated subscription replaces its old self
  all[idOf(sub.endpoint)] = { sub: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }, user: user || "owner", ua: String(ua || "").slice(0, 160), at: new Date().toISOString() };
  const ids = Object.keys(all);
  if (ids.length > 30) for (const id of ids.sort((a, b) => all[a].at.localeCompare(all[b].at)).slice(0, ids.length - 30)) delete all[id];
  await S.hset("cfg", "push", all);
  return { ok: true, devices: Object.keys(all).length };
}
async function unsubscribe(endpoint) {
  const all = (await S.hget("cfg", "push")) || {};
  delete all[idOf(endpoint)];
  await S.hset("cfg", "push", all);
  return { ok: true, devices: Object.keys(all).length };
}
const ownerOf = (d) => d.user || "owner";
async function devices(user) {
  const all = (await S.hget("cfg", "push")) || {};
  return Object.entries(all).filter(([, d]) => !user || ownerOf(d) === user).map(([id, d]) => ({ id, ua: d.ua, at: d.at }));
}

// The app's address, for the notification's link (declarative push wants an absolute one). Remembered from requests.
async function site() { return H.env("APP_URL") || (await S.hget("cfg", "site")) || ""; }
function payloadOf(p, base) {
  const url = String(p.url || "/");
  const title = String(p.title || "Store HQ").slice(0, 120), body = String(p.body || "").slice(0, 300), tag = p.tag ? String(p.tag).slice(0, 60) : undefined;
  const out = { title, body, url, tag, kind: p.kind || null, badge: Number.isInteger(p.badge) ? p.badge : null };
  if (base) out.web_push = 8030, out.notification = { title, body, navigate: new URL(url, base).href, lang: "he", dir: "rtl", ...(tag ? { tag } : {}), ...(Number.isInteger(p.badge) ? { app_badge: p.badge } : {}) };
  return JSON.stringify(out);
}

// payload: { title, body, url, tag, kind?, badge? }. user: only that person's devices (none: every device).
async function notify(payload, user) {
  try {
    const all = (await S.hget("cfg", "push")) || {};
    const ids = Object.keys(all).filter((id) => !user || ownerOf(all[id]) === user);
    if (!ids.length) return { sent: 0 };
    const k = await keys();
    const subject = H.env("VAPID_SUBJECT") || "https://store-hq.app";
    const body = payloadOf(payload, await site());
    let sent = 0, gone = 0;
    await Promise.all(ids.map(async (id) => {
      try {
        await (await wp()).sendNotification(all[id].sub, body, { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 86400, urgency: "high" });
        sent++;
      } catch (e) {
        if (e && (e.statusCode === 404 || e.statusCode === 410)) { delete all[id]; gone++; }
        else console.error("push:", e && (e.statusCode || e.message));
      }
    }));
    if (gone) await S.hset("cfg", "push", all);
    return { sent, gone };
  } catch (e) {
    console.error("push:", e && e.message);
    return { sent: 0, error: true };
  }
}

module.exports = { keys, subscribe, unsubscribe, devices, notify, payloadOf };
