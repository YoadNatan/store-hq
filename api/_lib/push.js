// Store HQ · phone notifications (Web Push). The owner's phones subscribe from the installed app (Settings →
// Notifications); the app then pings them when something needs the owner: a new approval request, a request sent back
// to them, or an agent run that failed.
//
// VAPID keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY when set in Vercel, else generated once and kept in the store
// (cfg "vapid"), so it works with no setup. Subscriptions live in cfg "push" { <endpoint hash>: { sub, ua, at } }; one
// that the push service says is gone (404/410) is dropped. Sending never fails the action that caused it.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");
const H = require("./http.js");

let lib = null;
const wp = () => (lib = lib || require("web-push"));

async function keys() {
  if (H.env("VAPID_PUBLIC_KEY") && H.env("VAPID_PRIVATE_KEY")) return { publicKey: H.env("VAPID_PUBLIC_KEY"), privateKey: H.env("VAPID_PRIVATE_KEY") };
  let k = await S.hget("cfg", "vapid");
  if (!k || !k.publicKey) {
    const gen = wp().generateVAPIDKeys();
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

async function subscribe(sub, ua) {
  if (!sub || !okEndpoint(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw Object.assign(new Error("Bad subscription."), { status: 400 });
  const all = (await S.hget("cfg", "push")) || {};
  all[idOf(sub.endpoint)] = { sub: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }, ua: String(ua || "").slice(0, 160), at: new Date().toISOString() };
  const ids = Object.keys(all);
  if (ids.length > 10) for (const id of ids.sort((a, b) => all[a].at.localeCompare(all[b].at)).slice(0, ids.length - 10)) delete all[id];
  await S.hset("cfg", "push", all);
  return { ok: true, devices: Object.keys(all).length };
}
async function unsubscribe(endpoint) {
  const all = (await S.hget("cfg", "push")) || {};
  delete all[idOf(endpoint)];
  await S.hset("cfg", "push", all);
  return { ok: true, devices: Object.keys(all).length };
}
async function devices() {
  const all = (await S.hget("cfg", "push")) || {};
  return Object.entries(all).map(([id, d]) => ({ id, ua: d.ua, at: d.at }));
}

// payload: { title, body, url, tag }
async function notify(payload) {
  try {
    const all = (await S.hget("cfg", "push")) || {};
    const ids = Object.keys(all);
    if (!ids.length) return { sent: 0 };
    const k = await keys();
    const subject = H.env("VAPID_SUBJECT") || "https://store-hq.app";
    const body = JSON.stringify({ title: String(payload.title || "Store HQ").slice(0, 120), body: String(payload.body || "").slice(0, 300), url: String(payload.url || "/"), tag: payload.tag ? String(payload.tag).slice(0, 60) : undefined });
    let sent = 0, gone = 0;
    await Promise.all(ids.map(async (id) => {
      try {
        await wp().sendNotification(all[id].sub, body, { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 86400, urgency: "high" });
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

module.exports = { keys, subscribe, unsubscribe, devices, notify };
