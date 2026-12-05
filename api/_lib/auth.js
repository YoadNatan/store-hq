// Store HQ · who is calling. One owner. They sign in with OWNER_PASSCODE and get a signed session cookie (30 days).
// APP_SECRET signs sessions and OAuth tokens; changing it signs everyone out and ends every Claude connection.
// Without APP_SECRET outside the dev server, nothing signs in (fail closed).
"use strict";
const crypto = require("crypto");
const H = require("./http.js");

const COOKIE = "shq_session";
const DAY = 86400;
const dev = () => H.env("SHQ_DEV") === "1";
function secret() {
  const s = H.env("APP_SECRET");
  if (s) return s;
  if (dev()) return "dev-secret-do-not-use";
  return "";
}
function sign(body) {
  const s = secret();
  if (!s) throw Object.assign(new Error("APP_SECRET is not set"), { code: "no_secret" });
  return crypto.createHmac("sha256", s).update(body).digest("base64url");
}
// A signed, expiring blob: base64url(JSON).sig
function seal(obj, ttlSec) {
  const body = Buffer.from(JSON.stringify({ ...obj, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${sign(body)}`;
}
function unseal(tok) {
  if (typeof tok !== "string" || !secret()) return null;
  const i = tok.lastIndexOf(".");
  if (i <= 0) return null;
  const body = tok.slice(0, i);
  if (!H.same(tok.slice(i + 1), sign(body))) return null;
  try {
    const o = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return o.exp && o.exp > Date.now() / 1000 ? o : null;
  } catch { return null; }
}
function passcodeOk(given) {
  const want = H.env("OWNER_PASSCODE") || (dev() ? "store-dev" : "");
  return !!want && H.same(String(given || ""), want);
}
function sessionCookie(req) {
  const secure = !/^http:/.test(H.originOf(req));
  return `${COOKIE}=${seal({ k: "s", who: "owner" }, 30 * DAY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * DAY}${secure ? "; Secure" : ""}`;
}
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
function owner(req) {
  const s = unseal(H.cookies(req)[COOKIE]);
  return s && s.k === "s" ? { me: "owner", via: "app" } : null;
}
// For endpoints the UI calls: a signed-in owner, and for writes a same-origin request (no CSRF from other sites).
function requireOwner(req, res) {
  const who = owner(req);
  if (!who) { H.send(res, 401, { error: "signed_out", message: "צריך להתחבר." }); return null; }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const o = req.headers.origin;
    if (o && o !== H.originOf(req)) { H.send(res, 403, { error: "bad_origin" }); return null; }
  }
  return who;
}

module.exports = { COOKIE, seal, unseal, passcodeOk, sessionCookie, clearCookie, owner, requireOwner, secret, dev };
