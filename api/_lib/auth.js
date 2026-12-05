// Store HQ · who is calling. People sign in (users.js: the owner with OWNER_PASSCODE, everyone else with email and
// password) and get a signed session cookie (30 days) that names them; it ends when their user is removed or reset.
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
function sessionCookie(req, user) {
  const secure = !/^http:/.test(H.originOf(req));
  return `${COOKIE}=${seal({ k: "s", u: user.id, v: Number(user.sv || 1) }, 30 * DAY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * DAY}${secure ? "; Secure" : ""}`;
}
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
// The signed-in user, or null. A cookie from before users existed ({ who: "owner" }) still means the owner.
async function user(req) {
  const s = unseal(H.cookies(req)[COOKIE]);
  if (!s || s.k !== "s") return null;
  const U = require("./users.js");
  const u = s.u ? await U.current(s.u, s.v) : await U.current("owner");
  if (u) await U.touch(u).catch(() => {});
  return u;
}
// Who did it, for records and tools: { me, name, admin, by }.
const who = (u, via) => ({ me: u.id, name: u.name, admin: require("./users.js").isAdmin(u), by: u.id, via, user: u });
// For endpoints the UI calls: a signed-in user (an admin when admin is set), and for writes a same-origin request
// (no CSRF from other sites).
async function requireUser(req, res, o = {}) {
  const u = await user(req);
  if (!u) { H.send(res, 401, { error: "signed_out", message: "צריך להתחבר." }); return null; }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const org = req.headers.origin;
    if (org && org !== H.originOf(req)) { H.send(res, 403, { error: "bad_origin" }); return null; }
  }
  const w = who(u, "app");
  if (o.admin && !w.admin) { H.send(res, 403, { error: "admins_only", message: "רק מנהלים יכולים לעשות את זה." }); return null; }
  return w;
}

module.exports = { COOKIE, seal, unseal, passcodeOk, sessionCookie, clearCookie, user, who, requireUser, secret, dev };
