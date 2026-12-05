// Store HQ · the app's own API (signed-in owner only).
//   GET  /api/app?op=schema                     types and fields, integrations, MCP address
//   GET  /api/app?op=overview
//   GET  /api/app?op=list&type=product[&k=v…]
//   GET  /api/app?op=get&type=product&id=PD-001
//   GET  /api/app?op=search&q=…
//   POST /api/app {op:"tool", name, args}       any tool in tools.js, as the owner
//   POST /api/app {op:"chat", id?, text}        Ask Claude
//   POST /api/app {op:"disconnect", grant}      end a Claude connection
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const M = require("./_lib/model.js");
const T = require("./_lib/tools.js");
const I = require("./_lib/integrations.js");
const O = require("./_lib/oauth.js");
const AG = require("./_lib/agents.js");
const S = require("./_lib/store.js");
const SEED = require("./_lib/seed.js");

// The project's opening data goes in once, the first time the owner opens the app (seed.js).
async function ensureSeed() {
  const done = await S.hget("cfg", "seeded");
  if (done && done.version >= SEED.VERSION) return null;
  const r = await M.importRecords(SEED.ITEMS, "import");
  await S.hset("cfg", "seeded", { version: SEED.VERSION, at: new Date().toISOString(), created: r.created, updated: r.updated, errors: r.errors.length });
  if (r.errors.length) console.error("seed errors:", JSON.stringify(r.errors).slice(0, 500));
  return r;
}

module.exports = async (req, res) => {
  const who = A.requireOwner(req, res);
  if (!who) return;
  try {
    if (req.method === "GET") {
      const q = H.query(req);
      switch (q.op) {
        case "schema": {
          if (H.env("SHQ_NO_SEED") !== "1") await ensureSeed();
          const types = Object.fromEntries(Object.entries(M.TYPES).map(([k, t]) => [k, { label: t.label, one: t.one, list: t.list, note: t.note || "", readOnly: !!t.readOnly, fields: t.fields }]));
          return H.send(res, 200, { types, integrations: I.status(), mcp_url: `${H.siteOf(req)}/api/mcp`, grants: await O.grants(), templates: AG.TEMPLATES.map(({ key, name, schedule }) => ({ key, name, schedule })), weights: await M.weights() });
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
        case "search": return H.send(res, 200, { results: await M.search(q.q) });
        default: return H.send(res, 400, { error: "bad_op" });
      }
    }
    if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
    const b = await H.readJson(req);
    switch (b.op) {
      case "tool": {
        const r = await T.call({ via: "app", by: "owner" }, String(b.name), b.args || {});
        return H.send(res, r.ok ? 200 : 400, r.ok ? { result: r.result } : { error: r.error });
      }
      case "chat": return H.send(res, 200, await AG.chat(b.id, b.text));
      case "disconnect": await O.revoke(String(b.grant)); return H.send(res, 200, { ok: true });
      default: return H.send(res, 400, { error: "bad_op" });
    }
  } catch (e) {
    if (e && e.status) return H.send(res, e.status, { error: e.code || "error", message: e.message });
    console.error("app:", e && e.stack);
    return H.send(res, 500, { error: "server", message: "משהו השתבש." });
  }
};
