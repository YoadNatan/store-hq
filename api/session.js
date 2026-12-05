// Store HQ · sign in and out. POST {passcode} → session cookie. DELETE → signed out. GET → { signedIn }.
// Five wrong passcodes from one network in 15 minutes lock it out for the rest of that window.
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const S = require("./_lib/store.js");

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") return H.send(res, 200, { signedIn: !!A.owner(req), configured: !!(H.env("OWNER_PASSCODE") && A.secret()) || A.dev() });
    if (req.method === "DELETE") return H.send(res, 200, { ok: true }, { "Set-Cookie": A.clearCookie() });
    if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
    const o = req.headers.origin;
    if (o && o !== H.originOf(req)) return H.send(res, 403, { error: "bad_origin" });
    const ip = String(req.headers["x-forwarded-for"] || "local").split(",")[0].trim();
    const key = `fail:${ip}:${Math.floor(Date.now() / 900000)}`;
    const fails = Number((await S.cmd("GET", key)) || 0);
    if (fails >= 5) return H.send(res, 429, { error: "locked", message: "יותר מדי ניסיונות. נסה שוב בעוד רבע שעה." });
    const b = await H.readJson(req);
    if (!A.secret()) return H.send(res, 503, { error: "not_configured", message: "חסר APP_SECRET בהגדרות." });
    if (!A.passcodeOk(b.passcode)) {
      await S.cmd("INCR", key); await S.cmd("EXPIRE", key, 900);
      return H.send(res, 401, { error: "wrong", message: "קוד שגוי." });
    }
    return H.send(res, 200, { ok: true }, { "Set-Cookie": A.sessionCookie(req) });
  } catch (e) {
    console.error("session:", e && e.message);
    return H.send(res, 500, { error: "server" });
  }
};
