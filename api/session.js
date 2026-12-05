// Store HQ · sign in and out.
//   POST {email, password}             a user's sign-in
//   POST {password} or {passcode}      the owner with OWNER_PASSCODE (no email)
//   POST {op:"accept", token, email, password}   an invite link: the person sets their sign-in, and is in
//   GET  ?invite=<token>               who the invite is for (name, email), to fill the form
//   GET                                { signedIn, configured }
//   DELETE                             signed out
// Five failed tries from one network in 15 minutes lock it out for the rest of that window.
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const S = require("./_lib/store.js");
const U = require("./_lib/users.js");

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const q = H.query(req);
      if (q.invite) {
        try { return H.send(res, 200, await U.inviteInfo(q.invite)); } catch (e) { return H.send(res, e.status || 400, { error: "invite", message: e.message }); }
      }
      return H.send(res, 200, { signedIn: !!(await A.user(req)), configured: !!(H.env("OWNER_PASSCODE") && A.secret()) || A.dev() });
    }
    if (req.method === "DELETE") return H.send(res, 200, { ok: true }, { "Set-Cookie": A.clearCookie() });
    if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
    const o = req.headers.origin;
    if (o && o !== H.originOf(req)) return H.send(res, 403, { error: "bad_origin" });
    const ip = String(req.headers["x-forwarded-for"] || "local").split(",")[0].trim();
    const key = `fail:${ip}:${Math.floor(Date.now() / 900000)}`;
    const fails = Number((await S.cmd("GET", key)) || 0);
    if (fails >= 5) return H.send(res, 429, { error: "locked", message: "יותר מדי ניסיונות. נסו שוב בעוד רבע שעה." });
    const b = await H.readJson(req);
    if (!A.secret()) return H.send(res, 503, { error: "not_configured", message: "חסר APP_SECRET בהגדרות." });
    const fail = async (status, message) => { await S.cmd("INCR", key); await S.cmd("EXPIRE", key, 900); return H.send(res, status, { error: "wrong", message }); };
    if (b.op === "accept") {
      let u;
      try { u = await U.accept(b.token, b.email, b.password); } catch (e) {
        if (e.status === 404 || e.status === 410) return fail(e.status, e.message);
        return H.send(res, e.status || 400, { error: "invalid", message: e.message });
      }
      return H.send(res, 200, { ok: true }, { "Set-Cookie": A.sessionCookie(req, u) });
    }
    const pw = b.password != null ? b.password : b.passcode;
    let u = null;
    if (String(b.email || "").trim()) u = await U.signIn(b.email, pw);
    if (!u && A.passcodeOk(pw)) u = await U.get("owner");
    if (!u) return fail(401, String(b.email || "").trim() ? "האימייל או הסיסמה שגויים." : "קוד שגוי.");
    return H.send(res, 200, { ok: true }, { "Set-Cookie": A.sessionCookie(req, u) });
  } catch (e) {
    console.error("session:", e && e.message);
    return H.send(res, 500, { error: "server" });
  }
};
