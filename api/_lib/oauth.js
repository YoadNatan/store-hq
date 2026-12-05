// Store HQ · Claude's connector, the sign-in half: a small OAuth 2.1 server so the owner can add Store HQ to Claude
// (claude.ai, the desktop and phone apps, Claude Code) as a custom connector. Same flow as NAVON HQ's:
//   GET  /.well-known/oauth-protected-resource      → prm()      where sign-in is (RFC 9728)
//   GET  /.well-known/oauth-authorization-server    → meta()     (RFC 8414)
//   POST /api/oauth-register                        → register() Claude registers itself (RFC 7591)
//   GET  /oauth/authorize                           → a user signs in (email + password, or the owner's passcode) and
//                                                     allows; PKCE S256 required. The grant belongs to that user.
//   POST /api/oauth-token                           → code → tokens; refresh (rotating)
// Only Claude's own callbacks and apps on the owner's computer (localhost) may receive a code; OAUTH_REDIRECTS adds
// exact addresses.
//
// Tokens: access "shqa.<sealed>" (1 hour, stateless, signed with APP_SECRET, carries the grant id), refresh
// "shqr.<id>.<secret>" (60 days, rotating; the store keeps its hash under oauth:grant:<id>). Revoking a grant (delete
// the key, or "Disconnect Claude" in Settings) ends the access tokens too, because every MCP call checks the grant.
// MCP_TOKEN, when set, is also accepted as a bearer token (for Claude Code or scripts).
"use strict";
const crypto = require("crypto");
const H = require("./http.js");
const A = require("./auth.js");
const S = require("./store.js");
const U = require("./users.js");

const ACCESS_TTL = 3600, REFRESH_TTL = 60 * 86400, CODE_TTL = 300;
const rand = (n) => crypto.randomBytes(n).toString("base64url");
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("base64url");
const fail = (status, error, description) => Object.assign(new Error(description || error), { status, oauth: error });

const resourceOf = (origin) => `${origin}/api/mcp`;
function okRedirect(u) {
  let x; try { x = new URL(u); } catch { return false; }
  const extra = H.env("OAUTH_REDIRECTS").split(",").map((s) => s.trim()).filter(Boolean);
  if (extra.includes(u)) return true;
  if ((x.hostname === "localhost" || x.hostname === "127.0.0.1") && x.protocol === "http:") return true;
  return x.protocol === "https:" && ["claude.ai", "claude.com"].includes(x.hostname) && /^\/api\/(mcp|organizations)\/.*auth_callback$|^\/api\/mcp\/auth_callback$/.test(x.pathname);
}

function prm(req, res) {
  const o = H.siteOf(req);
  H.send(res, 200, { resource: resourceOf(o), authorization_servers: [o], scopes_supported: ["store"], bearer_methods_supported: ["header"], resource_name: "Store HQ" });
}
function meta(req, res) {
  const o = H.siteOf(req);
  H.send(res, 200, {
    issuer: o, authorization_endpoint: `${o}/oauth/authorize`, token_endpoint: `${o}/api/oauth-token`, registration_endpoint: `${o}/api/oauth-register`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["store"],
  });
}

async function register(req, res) {
  if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
  try {
    const b = await H.readJson(req);
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : [];
    if (!uris.length || !uris.every(okRedirect)) throw fail(400, "invalid_redirect_uri", "Only Claude's callbacks and localhost may sign in.");
    const n = await S.cmd("INCR", `oauth:regday:${new Date().toISOString().slice(0, 10)}`);
    if (n === 1) await S.cmd("EXPIRE", `oauth:regday:${new Date().toISOString().slice(0, 10)}`, 86400);
    if (n > 50) throw fail(429, "too_many_requests", "Too many registrations today.");
    const client_id = `c_${rand(12)}`;
    const client = { client_id, client_name: String(b.client_name || "Claude").slice(0, 80), redirect_uris: uris, created: Date.now() };
    await S.setJSON(`oauth:client:${client_id}`, client, 180 * 86400);
    H.send(res, 201, { ...client, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], client_id_issued_at: Math.floor(client.created / 1000) });
  } catch (e) { H.send(res, e.status || 400, { error: e.oauth || "invalid_client_metadata", error_description: e.message }); }
}

// The consent page: the user signs in (or is already signed in) and allows.
function page(p, msg) {
  const hidden = ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource"].map((k) => `<input type="hidden" name="${k}" value="${H.esc(p[k] || "")}">`).join("");
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>חיבור Claude ל-Store HQ</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f5f2;display:grid;place-items:center;min-height:100vh;margin:0}form{background:#fff;padding:28px;border-radius:14px;box-shadow:0 2px 12px #0001;max-width:360px;width:100%}h1{font-size:20px;margin:0 0 8px}p{color:#555;font-size:14px}label{display:block;margin-top:10px}input[type=password],input[type=email]{width:100%;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:16px;box-sizing:border-box}button{margin-top:14px;width:100%;padding:11px;border:0;border-radius:8px;background:#1f5f4a;color:#fff;font-size:16px;cursor:pointer}.err{color:#b00020}</style></head>
<body><form method="post" action="/oauth/authorize"><h1>לחבר את Claude ל-Store HQ?</h1><p><b>${H.esc(p.client_name || "Claude")}</b> יוכל לקרוא ולעדכן את נתוני החנות, להריץ סוכנים ולהפעיל את Apify ו-Shopify בשמך.</p>
${msg ? `<p class="err">${H.esc(msg)}</p>` : ""}${p.signedIn ? `<p>מחובר/ת בתור <b>${H.esc(p.signedIn)}</b>.</p>` : `<label>אימייל (הבעלים: להשאיר ריק)<br><input type="email" name="email" autocomplete="username" dir="ltr"></label><label>סיסמה או קוד גישה<br><input type="password" name="passcode" autocomplete="current-password" required></label>`}${hidden}<button type="submit" name="allow" value="1">אישור וחיבור</button></form></body></html>`;
}

async function authorize(req, res) {
  try {
    const p = req.method === "POST" ? await H.readForm(req) : H.query(req);
    const client = await S.getJSON(`oauth:client:${String(p.client_id || "")}`);
    if (!client) throw fail(400, "invalid_client", "Unknown app. Remove and add the connector again.");
    if (!client.redirect_uris.includes(p.redirect_uri)) throw fail(400, "invalid_request", "redirect_uri doesn't match the registration.");
    if (p.code_challenge_method !== "S256" || !/^[\w-]{43,128}$/.test(String(p.code_challenge || ""))) throw fail(400, "invalid_request", "PKCE S256 is required.");
    const me = await A.user(req);
    if (req.method !== "POST") return H.html(res, 200, page({ ...p, client_name: client.client_name, signedIn: me && me.name }));
    const ref = req.headers.origin;
    if (ref && ref !== H.originOf(req)) throw fail(403, "access_denied", "Bad origin.");
    let u = me;
    if (!u && String(p.email || "").trim()) u = await U.signIn(p.email, p.passcode);
    if (!u && !String(p.email || "").trim() && A.passcodeOk(p.passcode)) u = await U.get("owner");
    if (!u) return H.html(res, 401, page({ ...p, client_name: client.client_name }, "הפרטים שגויים."));
    const code = rand(32);
    await S.setJSON(`oauth:code:${sha(code)}`, { client_id: client.client_id, redirect_uri: p.redirect_uri, challenge: p.code_challenge, at: Date.now(), u: u.id, v: Number(u.sv || 1) }, CODE_TTL);
    const to = new URL(p.redirect_uri);
    to.searchParams.set("code", code);
    if (p.state) to.searchParams.set("state", p.state);
    to.searchParams.set("iss", H.siteOf(req));
    res.statusCode = 302; res.setHeader("Location", to.toString()); res.setHeader("Cache-Control", "no-store"); res.end();
  } catch (e) {
    H.html(res, e.status || 400, `<!doctype html><meta charset="utf-8"><p dir="rtl">${H.esc(e.message)}</p>`);
  }
}

// A grant from before users existed belongs to the owner.
async function issue(grantId, client_id, who) {
  const secret = rand(32);
  const g = { client_id, refresh: sha(secret), created: Date.now(), u: who.u || "owner", v: who.v || null };
  const old = await S.getJSON(`oauth:grant:${grantId}`);
  if (old) g.created = old.created;
  await S.setJSON(`oauth:grant:${grantId}`, g, REFRESH_TTL);
  const grants = (await S.hget("cfg", "grants")) || {};
  grants[grantId] = { client_id, created: g.created, refreshed: Date.now(), u: g.u };
  await S.hset("cfg", "grants", grants);
  return {
    access_token: `shqa.${A.seal({ k: "a", g: grantId }, ACCESS_TTL)}`, token_type: "Bearer", expires_in: ACCESS_TTL,
    refresh_token: `shqr.${grantId}.${secret}`, scope: "store",
  };
}

async function token(req, res) {
  try {
    if (req.method !== "POST") throw fail(405, "invalid_request", "POST only.");
    const b = await H.readForm(req);
    if (b.grant_type === "authorization_code") {
      const key = `oauth:code:${sha(String(b.code || ""))}`;
      const c = await S.getJSON(key);
      if (!c) throw fail(400, "invalid_grant", "Code unknown or used.");
      await S.del(key);
      if (c.client_id !== b.client_id || c.redirect_uri !== b.redirect_uri) throw fail(400, "invalid_grant", "Code was issued to another app.");
      if (!b.code_verifier || sha(b.code_verifier) !== c.challenge) throw fail(400, "invalid_grant", "PKCE check failed.");
      return H.send(res, 200, await issue(`g_${rand(9)}`, c.client_id, c));
    }
    if (b.grant_type === "refresh_token") {
      const m = /^shqr\.(g_[\w-]+)\.([\w-]+)$/.exec(String(b.refresh_token || ""));
      if (!m) throw fail(400, "invalid_grant", "Bad refresh token.");
      const g = await S.getJSON(`oauth:grant:${m[1]}`);
      if (!g || !H.same(g.refresh, sha(m[2]))) {
        if (g) await revoke(m[1]); // an old refresh token used again: end the grant
        throw fail(400, "invalid_grant", "Refresh token unknown or used.");
      }
      if (!(await U.current(g.u || "owner", g.v))) { await revoke(m[1]); throw fail(400, "invalid_grant", "The user was removed or reset."); }
      return H.send(res, 200, await issue(m[1], g.client_id, g));
    }
    throw fail(400, "unsupported_grant_type", "authorization_code or refresh_token.");
  } catch (e) { H.send(res, e.status || 400, { error: e.oauth || "invalid_request", error_description: e.message }); }
}

async function revoke(grantId) {
  await S.del(`oauth:grant:${grantId}`);
  const grants = (await S.hget("cfg", "grants")) || {};
  delete grants[grantId];
  await S.hset("cfg", "grants", grants);
}
async function grants() { return (await S.hget("cfg", "grants")) || {}; }

// Who an MCP request comes from: { me, by, name, admin } or { error: "missing" | "invalid" }.
async function bearer(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""));
  if (!m) return { error: "missing" };
  const tok = m[1];
  const fixed = H.env("MCP_TOKEN");
  if (fixed && fixed.length >= 32 && H.same(tok, fixed)) return { ...A.who(await U.get("owner"), "mcp"), grant: "token" };
  if (!tok.startsWith("shqa.")) return { error: "invalid" };
  const s = A.unseal(tok.slice(5));
  if (!s || s.k !== "a" || !s.g) return { error: "invalid" };
  const g = await S.getJSON(`oauth:grant:${s.g}`);
  if (!g) return { error: "invalid" };
  const u = await U.current(g.u || "owner", g.v);
  if (!u) return { error: "invalid" };
  return { ...A.who(u, "mcp"), grant: s.g };
}
function challenge(req, res, invalid) {
  const o = H.siteOf(req);
  H.send(res, 401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Sign in to Store HQ to use it from Claude." } }, {
    "WWW-Authenticate": `Bearer resource_metadata="${o}/.well-known/oauth-protected-resource"${invalid ? ', error="invalid_token"' : ""}`,
  });
}

module.exports = { prm, meta, register, authorize, token, bearer, challenge, revoke, grants, okRedirect };
