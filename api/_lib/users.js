// Store HQ · the people who sign in.
//   users   hash id → { id, name, email, role, owner?, pass?, sv, invite?, invite_exp?, created, created_by, last_seen }
// Roles: admin (everything the owner can do, users included) and member (works in the app and with Claude, but can't
// manage users, decide approvals, delete records, install agents or end Claude connections).
// The owner (id "owner") always exists, is an admin, can't be removed or demoted, and also signs in with
// OWNER_PASSCODE. Everyone else gets an invite link from an admin, picks their email and password there, and signs in
// with them. The same link, made again, resets a forgotten password. sv (session version) goes up when a user is
// removed, demoted or reset, which ends their sessions and Claude connections at once.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");

const ROLES = { admin: "מנהל", member: "חבר צוות" };
// What a member may not do (tools by name; the app's own ops check isAdmin).
const ADMIN_TOOLS = ["decide_approval", "delete_record", "install_agent", "install_all_agents", "set_auto_runs", "shopify_connect"];
const OWNER_NAME = "יועד נתן";
const INVITE_DAYS = 7;
const now = () => new Date().toISOString();
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("base64url");
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
const cleanEmail = (s) => String(s || "").trim().toLowerCase().slice(0, 200);
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString("base64url");
  return `s1:${salt}:${crypto.scryptSync(String(pw), salt, 32).toString("base64url")}`;
}
function checkPass(pw, stored) {
  const m = /^s1:([\w-]+):([\w-]+)$/.exec(String(stored || ""));
  if (!m) return false;
  const got = crypto.scryptSync(String(pw), m[1], 32);
  const want = Buffer.from(m[2], "base64url");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// What leaves the server: never the password hash or the invite token.
function pub(u) {
  if (!u) return null;
  const { pass, invite, ...rest } = u;
  return { ...rest, has_password: !!pass || !!u.owner, invite_open: !!invite && Date.parse(u.invite_exp) > Date.now() };
}

// Once per deployment's data (cfg users_v): the owner's user, the people the owner asked for, and the owner's new name
// across the records written before (agent instructions, notes, learnings).
const VERSION = 1;
const FIRST_USERS = [{ id: "u_itay", name: "איתי לילינג", role: "admin" }];
let ready = false;
async function ensure() {
  if (ready) return;
  const v = Number(await S.hget("cfg", "users_v")) || 0;
  if (!(await S.hget("users", "owner"))) await S.hset("users", "owner", { id: "owner", name: OWNER_NAME, email: "", role: "admin", owner: true, sv: 1, created: now(), created_by: "app" });
  if (v < 1) {
    for (const f of FIRST_USERS) if (!(await S.hget("users", f.id))) await S.hset("users", f.id, { ...f, email: "", sv: 1, created: now(), created_by: "owner" });
    await renameEverywhere("יואד", "יועד").catch((e) => console.error("rename:", e && e.message));
  }
  if (v < VERSION) await S.hset("cfg", "users_v", VERSION);
  ready = true;
}
async function renameEverywhere(from, to) {
  const M = require("./model.js");
  let n = 0;
  for (const type of Object.keys(M.TYPES)) {
    const all = await S.hall(`rec:${type}`);
    for (const [id, r] of Object.entries(all || {})) {
      if (!r) continue;
      const s = JSON.stringify(r);
      if (!s.includes(from)) continue;
      await S.hset(`rec:${type}`, id, JSON.parse(s.split(from).join(to)));
      n++;
    }
  }
  return n;
}

async function all() { await ensure(); return Object.values((await S.hall("users")) || {}).filter(Boolean); }
async function get(id) { await ensure(); return id ? S.hget("users", String(id)) : null; }
async function list() {
  const rows = (await all()).filter((u) => !u.disabled).map(pub);
  rows.sort((a, b) => (b.owner ? 1 : 0) - (a.owner ? 1 : 0) || String(a.created).localeCompare(String(b.created)));
  return rows;
}
// id → name, for "who did this" on the screen and in agents' text.
async function names() { return Object.fromEntries((await all()).map((u) => [u.id, u.name])); }
const isAdmin = (u) => !!u && !u.disabled && (u.owner || u.role === "admin");

// A signed-in session or Claude connection is valid while its user exists with the same session version.
async function current(id, sv) {
  const u = await get(id || "owner");
  if (!u || u.disabled) return null;
  if (sv != null && Number(u.sv || 1) !== Number(sv)) return null;
  return u;
}
async function touch(u) {
  if (u.last_seen && Date.now() - Date.parse(u.last_seen) < 3600e3) return;
  await S.hset("users", u.id, { ...u, last_seen: now() });
}

// Email + password → the user, or null. The owner may also use OWNER_PASSCODE with no email (auth.js checks that).
async function signIn(email, password) {
  const e = cleanEmail(email);
  if (!e || !password) return null;
  const u = (await all()).find((x) => x.email === e && !x.disabled);
  if (!u || !u.pass || !checkPass(password, u.pass)) return null;
  return u;
}

function newInvite(u) {
  const token = crypto.randomBytes(24).toString("base64url");
  u.invite = sha(token);
  u.invite_exp = new Date(Date.now() + INVITE_DAYS * 864e5).toISOString();
  return token;
}
// The person behind an invite link: { name, email } to fill the form, or an error.
async function inviteInfo(token) {
  const u = await byInvite(token);
  return { name: u.name, email: u.email || "", reset: !!u.pass };
}
async function byInvite(token) {
  if (!/^[\w-]{20,64}$/.test(String(token || ""))) throw bad("הקישור לא תקין.", 404);
  const h = sha(token);
  const u = (await all()).find((x) => x.invite === h);
  if (!u) throw bad("הקישור כבר נוצל או בוטל. בקשו קישור חדש ממנהל.", 404);
  if (Date.parse(u.invite_exp) < Date.now()) throw bad("פג תוקף הקישור. בקשו קישור חדש ממנהל.", 410);
  return u;
}
// Accepting: the person sets their email and password; the link is used up; older sessions end.
async function accept(token, email, password) {
  const u = await byInvite(token);
  const e = cleanEmail(email);
  if (!okEmail(e)) throw bad("צריך כתובת אימייל תקינה.");
  if (String(password || "").length < 8) throw bad("סיסמה של 8 תווים לפחות.");
  if ((await all()).some((x) => x.id !== u.id && x.email === e)) throw bad("האימייל הזה כבר שייך למשתמש אחר.");
  Object.assign(u, { email: e, pass: hashPass(password), sv: Number(u.sv || 1) + 1, joined: u.joined || now() });
  delete u.invite; delete u.invite_exp;
  await S.hset("users", u.id, u);
  return u;
}

// ---------- what an admin does on the users screen ----------
async function create(o, by) {
  const name = cleanName(o.name);
  if (!name) throw bad("צריך שם.");
  const role = ROLES[o.role] ? o.role : "member";
  const email = cleanEmail(o.email);
  if (email && !okEmail(email)) throw bad("האימייל לא תקין.");
  const rows = await all();
  if (email && rows.some((x) => x.email === email)) throw bad("האימייל הזה כבר שייך למשתמש אחר.");
  const u = { id: `u_${crypto.randomBytes(5).toString("hex")}`, name, email, role, sv: 1, created: now(), created_by: by || "owner" };
  const token = newInvite(u);
  await S.hset("users", u.id, u);
  return { user: pub(u), token };
}
async function update(id, o, by) {
  const u = await get(id);
  if (!u || u.disabled) throw bad("אין משתמש כזה.", 404);
  if (o.name != null) { const n = cleanName(o.name); if (!n) throw bad("צריך שם."); u.name = n; }
  if (o.email != null) {
    const e = cleanEmail(o.email);
    if (e && !okEmail(e)) throw bad("האימייל לא תקין.");
    if (e && (await all()).some((x) => x.id !== u.id && x.email === e)) throw bad("האימייל הזה כבר שייך למשתמש אחר.");
    u.email = e;
  }
  if (o.role != null && ROLES[o.role] && o.role !== u.role) {
    if (u.owner) throw bad("הבעלים תמיד מנהל.");
    if (o.role !== "admin" && (await all()).filter(isAdmin).length <= 1) throw bad("חייב להישאר לפחות מנהל אחד.");
    if (u.role === "admin") u.sv = Number(u.sv || 1) + 1; // a demotion takes effect now
    u.role = o.role;
  }
  u.updated = now(); u.updated_by = by || "owner";
  await S.hset("users", u.id, u);
  return pub(u);
}
async function reinvite(id, by) {
  const u = await get(id);
  if (!u || u.disabled) throw bad("אין משתמש כזה.", 404);
  if (u.owner) throw bad("הבעלים נכנסים עם קוד הגישה.");
  const token = newInvite(u);
  u.updated = now(); u.updated_by = by || "owner";
  await S.hset("users", u.id, u);
  return { user: pub(u), token };
}
async function remove(id, by) {
  const u = await get(id);
  if (!u || u.disabled) return { ok: false };
  if (u.owner) throw bad("אי אפשר להסיר את הבעלים.");
  if (by === id) throw bad("אי אפשר להסיר את עצמך.");
  if (isAdmin(u) && (await all()).filter(isAdmin).length <= 1) throw bad("חייב להישאר לפחות מנהל אחד.");
  // Kept (disabled) so "who did this" still shows a name; sign-ins and Claude connections end now.
  Object.assign(u, { disabled: true, removed: now(), removed_by: by || "owner", email: "", sv: Number(u.sv || 1) + 1 });
  delete u.pass; delete u.invite; delete u.invite_exp;
  await S.hset("users", u.id, u);
  return { ok: true };
}
// Anyone, for themselves: name and password.
async function updateSelf(me, o) {
  const u = await get(me.id);
  if (!u) throw bad("אין משתמש כזה.", 404);
  if (o.name != null) { const n = cleanName(o.name); if (!n) throw bad("צריך שם."); u.name = n; }
  if (o.password != null) {
    if (u.owner && !u.email) throw bad("הבעלים נכנסים עם קוד הגישה. אפשר להוסיף אימייל וסיסמה דרך ניהול המשתמשים.");
    if (u.pass && !checkPass(String(o.current || ""), u.pass)) throw bad("הסיסמה הנוכחית שגויה.");
    if (String(o.password).length < 8) throw bad("סיסמה של 8 תווים לפחות.");
    u.pass = hashPass(o.password);
  }
  u.updated = now(); u.updated_by = u.id;
  await S.hset("users", u.id, u);
  return pub(u);
}

module.exports = { ROLES, ADMIN_TOOLS, OWNER_NAME, ensure, all, get, list, names, isAdmin, current, touch, signIn, inviteInfo, accept, create, update, reinvite, remove, updateSelf, pub, hashPass, checkPass, renameEverywhere, _reset: () => { ready = false; } };
