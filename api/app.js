// Store HQ · the app's own API (signed-in users; some ops for admins only).
//   GET  /api/app?op=schema                     types and fields, integrations, MCP address
//   GET  /api/app?op=overview
//   GET  /api/app?op=list&type=product[&k=v…]
//   GET  /api/app?op=get&type=product&id=PD-001
//   GET  /api/app?op=search&q=…
//   POST /api/app {op:"tool", name, args}       any tool in tools.js, as the owner
//   GET  /api/app?op=chats                      conversations with the assistant (+ models, efforts)
//   GET  /api/app?op=chat&id=…                  one conversation
//   POST /api/app {op:"chat", id?, text, context?, model?, effort?}   one turn (no id: a new conversation)
//   POST /api/app {op:"chat_new", model?, effort?}  an empty conversation (so the screen has its id while it waits)
//   POST /api/app {op:"chat_update", id, title?, model?, effort?, pinned?} · {op:"chat_delete", id}
//   POST /api/app {op:"disconnect", grant}      end a Claude connection
//   GET  /api/app?op=collector · POST {op:"collector_pair"} → { command } · {op:"collector_off"}   (admins) the computer's collector
//   POST /api/app {op:"collector", action}      the collector itself, with its own Authorization header (collector.js)
//   GET  /api/app?op=users                      the team (admins)
//   POST /api/app {op:"user_create", name, role, email?} → { user, link }   (admins) an invite link to send them
//   POST /api/app {op:"user_update", id, name?, email?, role?} · {op:"user_reinvite", id} · {op:"user_remove", id}  (admins)
//   POST /api/app {op:"me_update", name?, current?, password?}   your own name and password
//   POST /api/app {op:"chat_stream", id?, text, files?, context?, model?, effort?}   one turn, streamed as NDJSON lines:
//        {t:"start"|"status"|"text"|"tool"|"tool_done"|"ping"|"done"|"error", …}; done carries { meta, item, mine }
//   POST /api/app {op:"chat_confirm", id, decisions:{<call id>:true|false}, note?}   the answer to an approval card (streamed)
//   POST /api/app {op:"chat_stop", id} · {op:"chat_upload", name, type, data} → file · {op:"chat_prefs", confirm}
//   GET  /api/app?op=chat_file&fid=…           an attached file (the person's own)
//   GET  /api/app?op=img&k=…                    one of our studio pictures (public by its unguessable key, for Shopify)
//   POST /api/app {op:"asset_upload", data: "data:image/jpeg;base64,…", product?, title?, kind?}   our own photo → asset
//   GET  /api/app?op=pulse                      what's new: unread notifications, approvals waiting, chats waiting
//   GET  /api/app?op=notifs                     the notification center · GET ?op=notif_prefs
//   POST /api/app {op:"notif_read", ids?|all, read?} · {op:"notif_clear"} · {op:"notif_prefs", kinds?, quiet?}
//   POST /api/app {op:"push_key"|"push_subscribe"|"push_unsubscribe"|"push_test"}   phone notifications
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const M = require("./_lib/model.js");
const T = require("./_lib/tools.js");
const I = require("./_lib/integrations.js");
const O = require("./_lib/oauth.js");
const AG = require("./_lib/agents.js");
const CH = require("./_lib/chats.js");
const { ensureSeed } = require("./_lib/seed.js");
const P = require("./_lib/push.js");
const U = require("./_lib/users.js");
const NT = require("./_lib/notify.js");
const S = require("./_lib/store.js");
const C = require("./_lib/collector.js");

// A streamed answer: one JSON object per line, flushed as it happens, with a ping every 10s so nothing on the way
// closes a quiet connection. If the screen went away before the end (phone locked, app closed), the person gets a
// notification when the answer is ready.
async function streamed(req, res, who, fn) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  if (res.flushHeaders) res.flushHeaders();
  let open = true;
  res.on("close", () => { open = false; });
  const write = (o) => { if (open) try { res.write(`${JSON.stringify(o)}\n`); } catch { open = false; } };
  const ping = setInterval(() => write({ t: "ping" }), 10000);
  const t0 = Date.now();
  try {
    const r = await fn(write);
    write({ t: "done", ...r });
    if (!open && Date.now() - t0 > 15000 && r && r.meta) {
      const waits = r.item && r.item.awaiting && r.item.awaiting.length;
      await NT.emit("assistant", { title: waits ? `העוזר מחכה לאישור שלך: ${r.meta.title}` : `העוזר סיים: ${r.meta.title}`, body: r.meta.preview || "", url: `/#ask/${r.meta.id}`, tag: `chat-${r.meta.id}`, users: [who.me] });
    }
  } catch (e) {
    if (!e || !e.status) console.error("app stream:", e && e.stack);
    write({ t: "error", status: (e && e.status) || 500, code: e && e.code, message: e && e.status ? e.message : "משהו השתבש." });
  } finally {
    clearInterval(ping);
    res.end();
  }
}

const adminsOnly = () => Object.assign(new Error("רק מנהלים יכולים לעשות את זה."), { status: 403, code: "admins_only" });
const inviteLink = (req, r) => ({ user: r.user, link: `${H.siteOf(req)}/#invite/${r.token}` });

module.exports = async (req, res) => {
  // Our own pictures kept in Redis (when Vercel Blob isn't connected): public by an unguessable key, so Shopify can
  // read them when a product is pushed. Never anything but studio pictures and our own uploads.
  // Shopify asks with HEAD before it downloads; a refusal there leaves the product with no pictures.
  if (["GET", "HEAD"].includes(req.method) && /[?&]op=img(&|$)/.test(req.url || "")) {
    const f = await require("./_lib/studio.js").readFile(H.query(req).k).catch(() => null);
    if (!f) { res.statusCode = 404; return res.end("not found"); }
    res.statusCode = 200;
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", f.buf.length);
    return res.end(req.method === "HEAD" ? undefined : f.buf);
  }
  // The collector on the owner's computer has its own token, good for its work only.
  if (req.method === "POST" && req.headers.authorization) {
    try { return H.send(res, 200, await C.handle(req, await H.readJson(req))); }
    catch (e) { if (!e.status) console.error("collector:", e.message); return H.send(res, e.status || 500, { error: e.status ? e.message : "error" }); }
  }
  const who = await A.requireUser(req, res);
  if (!who) return;
  const ctx = { via: "app", by: who.by, name: who.name, admin: who.admin };
  const admin = () => { if (!who.admin) throw adminsOnly(); };
  try {
    if (req.method === "GET") {
      const q = H.query(req);
      switch (q.op) {
        case "schema": {
          await ensureSeed();
          if ((await S.hget("cfg", "site")) !== H.siteOf(req)) await S.hset("cfg", "site", H.siteOf(req)); // for notification links
          await CH.ensureRecovered();
          const types = Object.fromEntries(Object.entries(M.TYPES).map(([k, t]) => [k, { label: t.label, one: t.one, list: t.list, note: t.note || "", readOnly: !!t.readOnly, fields: t.fields }]));
          const me = U.pub(who.user);
          return H.send(res, 200, { me: { id: me.id, name: me.name, email: me.email, role: me.role, owner: !!me.owner, admin: who.admin }, people: await U.names(), roles: U.ROLES, admin_tools: U.ADMIN_TOOLS, types, integrations: I.status(), mcp_url: `${H.siteOf(req)}/api/mcp`, grants: who.admin ? await O.grants() : {}, templates: AG.TEMPLATES.map(({ key, name, schedule }) => ({ key, name, schedule })), weights: await M.weights(), phases: require("./_lib/phases.js").PHASES.map(({ key, n, name, start, end }) => ({ key, n, name, start, end })) });
        }
        case "names": return H.send(res, 200, await require("./_lib/names.js").all());
        case "overview": return H.send(res, 200, await M.overview());
        case "list": {
          const { op, type, limit, ...filter } = q;
          return H.send(res, 200, { records: await M.list(type, filter, Number(limit) || 0) });
        }
        case "get": {
          const r = await M.get(q.type, q.id);
          return r ? H.send(res, 200, r) : H.send(res, 404, { error: "not_found" });
        }
        case "related": return H.send(res, 200, await M.related(String(q.type), String(q.id)));
        case "approval": return H.send(res, 200, await M.approvalPacket(String(q.id)));
        case "phases": return H.send(res, 200, await require("./_lib/phases.js").list());
        case "compare": return H.send(res, 200, await require("./_lib/competitors.js").compare(String(q.product)));
        case "search": return H.send(res, 200, { results: await M.search(q.q) });
        case "chats": return H.send(res, 200, await CH.list(who));
        case "chat": return H.send(res, 200, await CH.get(String(q.id), who));
        case "chat_file": {
          const f = await CH.file(String(q.fid), who);
          if (!f) return H.send(res, 404, { error: "not_found" });
          res.statusCode = 200;
          res.setHeader("Content-Type", f.type);
          res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
          res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(f.name)}"`);
          return res.end(Buffer.from(f.data, "base64"));
        }
        case "collector": return H.send(res, 200, await C.status());
        case "pulse": {
          const [unread, approvals, chats] = await Promise.all([NT.unread(who.me), M.list("approval", { status: "pending" }), CH.list(who)]);
          return H.send(res, 200, { unread, approvals: approvals.length, awaiting: chats.chats.filter((c) => c.awaiting).map((c) => c.id), at: new Date().toISOString() });
        }
        case "notifs": return H.send(res, 200, await NT.list(who.me, Number(q.limit) || 80));
        case "notif_prefs": return H.send(res, 200, { prefs: await NT.prefs(who.me), kinds: NT.KINDS, devices: await P.devices(who.me) });
        case "users": admin(); return H.send(res, 200, { users: await U.list(), roles: U.ROLES });
        default: return H.send(res, 400, { error: "bad_op" });
      }
    }
    if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
    const b = await H.readJson(req);
    switch (b.op) {
      case "tool": {
        const r = await T.call(ctx, String(b.name), b.args || {});
        return H.send(res, r.ok ? 200 : 400, r.ok ? { result: r.result } : { error: r.error });
      }
      case "chat": return H.send(res, 200, await CH.send(b, who));
      case "chat_stream": return streamed(req, res, who, (emit) => CH.send(b, who, emit));
      case "chat_confirm": return streamed(req, res, who, (emit) => CH.confirm(b, who, emit));
      case "chat_stop": return H.send(res, 200, await CH.stop(String(b.id), who));
      case "chat_upload": return H.send(res, 200, await CH.upload(b, who));
      case "asset_upload": return H.send(res, 200, await require("./_lib/studio.js").upload(b, who.by));
      case "chat_prefs": return H.send(res, 200, await CH.setChatPrefs(who.me, b));
      case "chat_new": return H.send(res, 200, await CH.create(b, who));
      case "chat_update": return H.send(res, 200, await CH.update(String(b.id), b, who));
      case "chat_delete": return H.send(res, 200, await CH.remove(String(b.id), who));
      case "collector_pair": {
        admin();
        const { code, minutes } = await C.pair();
        return H.send(res, 200, { command: `curl -fsSL ${H.siteOf(req)}/collector/install.sh | bash -s -- ${H.siteOf(req)} ${code}`, minutes });
      }
      case "collector_off": admin(); return H.send(res, 200, await C.disconnect());
      case "disconnect": admin(); await O.revoke(String(b.grant)); return H.send(res, 200, { ok: true });
      // The team (users.js)
      case "user_create": admin(); return H.send(res, 200, inviteLink(req, await U.create(b, who.by)));
      case "user_update": admin(); return H.send(res, 200, { user: await U.update(String(b.id), b, who.by) });
      case "user_reinvite": admin(); return H.send(res, 200, inviteLink(req, await U.reinvite(String(b.id), who.by)));
      case "user_remove": admin(); return H.send(res, 200, await U.remove(String(b.id), who.by));
      case "me_update": return H.send(res, 200, { user: await U.updateSelf(who.user, b) });
      // Phone notifications (push.js)
      case "push_key": return H.send(res, 200, { publicKey: (await P.keys()).publicKey, devices: await P.devices(who.me) });
      case "push_subscribe": return H.send(res, 200, await P.subscribe(b.subscription, req.headers["user-agent"], who.me, b.old));
      case "push_unsubscribe": return H.send(res, 200, await P.unsubscribe(String((b.subscription && b.subscription.endpoint) || b.endpoint || "")));
      case "push_test": return H.send(res, 200, await P.notify({ title: "Store HQ", body: "ההתראות עובדות. כך תשמע על מה שמחכה לך.", url: "/#inbox", tag: "test", badge: await NT.unread(who.me) }, who.me));
      // The notification center (notify.js)
      case "notif_read": return H.send(res, 200, await NT.mark(who.me, b));
      case "notif_clear": return H.send(res, 200, await NT.clear(who.me));
      case "notif_prefs": return H.send(res, 200, { prefs: await NT.setPrefs(who.me, b) });
      default: return H.send(res, 400, { error: "bad_op" });
    }
  } catch (e) {
    if (e && e.status) return H.send(res, e.status, { error: e.code || "error", message: e.message });
    console.error("app:", e && e.stack);
    return H.send(res, 500, { error: "server", message: "משהו השתבש." });
  }
};
