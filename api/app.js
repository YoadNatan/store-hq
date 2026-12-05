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
//   GET  /api/app?op=users                      the team (admins)
//   POST /api/app {op:"user_create", name, role, email?} → { user, link }   (admins) an invite link to send them
//   POST /api/app {op:"user_update", id, name?, email?, role?} · {op:"user_reinvite", id} · {op:"user_remove", id}  (admins)
//   POST /api/app {op:"me_update", name?, current?, password?}   your own name and password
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

const adminsOnly = () => Object.assign(new Error("רק מנהלים יכולים לעשות את זה."), { status: 403, code: "admins_only" });
const inviteLink = (req, r) => ({ user: r.user, link: `${H.siteOf(req)}/#invite/${r.token}` });

module.exports = async (req, res) => {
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
          await CH.ensureRecovered();
          const types = Object.fromEntries(Object.entries(M.TYPES).map(([k, t]) => [k, { label: t.label, one: t.one, list: t.list, note: t.note || "", readOnly: !!t.readOnly, fields: t.fields }]));
          const me = U.pub(who.user);
          return H.send(res, 200, { me: { id: me.id, name: me.name, email: me.email, role: me.role, owner: !!me.owner, admin: who.admin }, people: await U.names(), roles: U.ROLES, admin_tools: U.ADMIN_TOOLS, types, integrations: I.status(), mcp_url: `${H.siteOf(req)}/api/mcp`, grants: who.admin ? await O.grants() : {}, templates: AG.TEMPLATES.map(({ key, name, schedule }) => ({ key, name, schedule })), weights: await M.weights() });
        }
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
        case "search": return H.send(res, 200, { results: await M.search(q.q) });
        case "chats": return H.send(res, 200, await CH.list(who));
        case "chat": return H.send(res, 200, await CH.get(String(q.id), who));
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
      case "chat_new": return H.send(res, 200, await CH.create(b, who));
      case "chat_update": return H.send(res, 200, await CH.update(String(b.id), b, who));
      case "chat_delete": return H.send(res, 200, await CH.remove(String(b.id), who));
      case "disconnect": admin(); await O.revoke(String(b.grant)); return H.send(res, 200, { ok: true });
      // The team (users.js)
      case "user_create": admin(); return H.send(res, 200, inviteLink(req, await U.create(b, who.by)));
      case "user_update": admin(); return H.send(res, 200, { user: await U.update(String(b.id), b, who.by) });
      case "user_reinvite": admin(); return H.send(res, 200, inviteLink(req, await U.reinvite(String(b.id), who.by)));
      case "user_remove": admin(); return H.send(res, 200, await U.remove(String(b.id), who.by));
      case "me_update": return H.send(res, 200, { user: await U.updateSelf(who.user, b) });
      // Phone notifications (push.js)
      case "push_key": return H.send(res, 200, { publicKey: (await P.keys()).publicKey, devices: await P.devices() });
      case "push_subscribe": return H.send(res, 200, await P.subscribe(b.subscription, req.headers["user-agent"]));
      case "push_unsubscribe": return H.send(res, 200, await P.unsubscribe(String((b.subscription && b.subscription.endpoint) || b.endpoint || "")));
      case "push_test": return H.send(res, 200, await P.notify({ title: "Store HQ", body: "ההתראות עובדות. כך תשמע על אישורים שמחכים לך.", url: "/#approval", tag: "test" }));
      default: return H.send(res, 400, { error: "bad_op" });
    }
  } catch (e) {
    if (e && e.status) return H.send(res, e.status, { error: e.code || "error", message: e.message });
    console.error("app:", e && e.stack);
    return H.send(res, 500, { error: "server", message: "משהו השתבש." });
  }
};
