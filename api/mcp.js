// Store HQ · the MCP server Claude connects to (custom connector URL: <site>/api/mcp). Streamable HTTP, stateless,
// modeled on NAVON HQ's: 2026-07-28 (version in params._meta and the MCP-Protocol-Version header, server/discover) and
// the 2025 versions (initialize first). Tools are tools.js's; auth is oauth.js's bearer().
"use strict";
const H = require("./_lib/http.js");
const O = require("./_lib/oauth.js");
const T = require("./_lib/tools.js");
const AG = require("./_lib/agents.js");

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MODERN = ["2026-07-28"];
const SUPPORTED = [...MODERN, ...VERSIONS];
const META_V = "io.modelcontextprotocol/protocolVersion", META_S = "io.modelcontextprotocol/serverInfo";
const FRESH_MS = 10 * 60 * 1000;

const INSTRUCTIONS = `Store HQ runs the owner's Israeli Shopify dropshipping brand (first niche: pets): research (problems/pains), products with a learning scoring model, the hook library, creatives, experiments, campaigns, orders, learnings, tasks and the agents that do recurring work.
- Store HQ is the business's system of record. Whatever you produce for the business in any conversation (research rounds, pains, product scores, hook structures, creative briefs, test results, decisions, next steps) goes in here, with links to any doc you wrote: save_record for one, import_records for a batch. Then link the record ids in your answer.
- Start with get_overview. Look before you change (search, list_records) and update instead of duplicating.
- Hebrew in, Hebrew out, records too.
- Hooks keep only abstract structure: never a competitor's wording, footage, images or brand. Creative is our own.
- Never invent evidence or numbers; score products only from evidence (score_product).
- research sources are free (research_run); sync_shopify_orders uses the store's API quota; run_agent runs Claude on the owner's API key. Use them when the owner asks or the task clearly needs it. Delete only when asked.
${AG.RULES.split("\n").slice(1).join("\n")}`;

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const err = (id, code, message, data) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const validId = (id) => (typeof id === "string" && id.length <= 200) || (typeof id === "number" && Number.isFinite(id));
const header = (req, n) => { const v = req.headers[n]; return v == null ? "" : String(Array.isArray(v) ? v[0] : v).trim(); };
const metaVersion = (m) => (isObj(m) && isObj(m.params) && isObj(m.params._meta) && typeof m.params._meta[META_V] === "string" ? m.params._meta[META_V].trim() : "");
const serverInfo = (req) => ({ name: "store-hq", title: "Store HQ", version: "0.1.0", description: "Management for the dropshipping brand: research, products, creative, experiments, orders, agents.", websiteUrl: H.siteOf(req) });
const capabilities = () => ({ tools: { listChanged: false } });

async function handle(msg, who, req) {
  if (!isObj(msg)) return err(null, -32600, "Invalid request.");
  const hasId = "id" in msg;
  if (typeof msg.method !== "string") return msg.jsonrpc === "2.0" && hasId && ("result" in msg || "error" in msg) ? null : err(null, -32600, "Invalid request.");
  if (!hasId) return null; // notifications
  if (!validId(msg.id)) return err(null, -32600, "Invalid id.");
  const id = msg.id;
  const p = isObj(msg.params) ? msg.params : {};
  const ctx = { via: "mcp", by: "claude", name: who && who.name, admin: who ? who.admin : true };
  switch (msg.method) {
    case "server/discover": return ok(id, { supportedVersions: SUPPORTED, capabilities: capabilities(), instructions: INSTRUCTIONS });
    case "initialize": {
      const asked = typeof p.protocolVersion === "string" ? p.protocolVersion : "";
      return ok(id, { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: capabilities(), serverInfo: serverInfo(req), instructions: INSTRUCTIONS });
    }
    case "ping": return ok(id, {});
    case "tools/list": return ok(id, { tools: T.mcpList(ctx) });
    case "tools/call": {
      if (typeof p.name !== "string" || !T.get(p.name)) return err(id, -32602, `Unknown tool: ${String(p.name).slice(0, 80)}`);
      const r = await T.call(ctx, p.name, isObj(p.arguments) ? p.arguments : {});
      if (!r.ok) return ok(id, { content: [{ type: "text", text: String(r.error) }], isError: true });
      return ok(id, { content: [{ type: "text", text: JSON.stringify(r.result) }], structuredContent: isObj(r.result) ? r.result : { result: r.result }, isError: false });
    }
    case "prompts/list": return ok(id, { prompts: [] });
    case "resources/list": return ok(id, { resources: [] });
    default: return err(id, -32601, `Method not found: ${msg.method.slice(0, 80)}`);
  }
}

const allowedOrigin = (o, self) => o === self || o === "https://claude.ai" || o === "https://claude.com" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(o);

module.exports = async (req, res) => {
  try {
    const origin = req.headers.origin;
    if (origin) {
      if (!allowedOrigin(String(origin), H.originOf(req))) return H.send(res, 403, err(null, -32000, "Forbidden origin."));
      res.setHeader("Access-Control-Allow-Origin", String(origin));
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID");
      res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version");
    }
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
    if (req.method !== "POST") return H.send(res, 405, err(null, -32000, "POST only (no event stream, no sessions)."), { Allow: "POST" });
    const who = await O.bearer(req);
    if (who.error) return O.challenge(req, res, who.error === "invalid");
    await require("./_lib/seed.js").ensureSeed();
    let body;
    try { body = await H.readJson(req); } catch { return H.send(res, 400, err(null, -32700, "Parse error.")); }
    const batch = Array.isArray(body);
    const msgs = batch ? body : [body];
    if (!msgs.length || msgs.length > 50) return H.send(res, 400, err(null, -32600, "Bad batch."));
    const pv = header(req, "mcp-protocol-version");
    let modern = false;
    if (!batch) {
      const mv = metaVersion(body);
      if (mv) {
        if (pv && pv !== mv) return H.send(res, 400, err(isObj(body) ? body.id ?? null : null, -32020, "Header mismatch: MCP-Protocol-Version and _meta differ."));
        if (!SUPPORTED.includes(mv)) return H.send(res, 400, err(body.id ?? null, -32022, `Unsupported protocol version ${mv.slice(0, 40)}.`, { supported: SUPPORTED, requested: mv.slice(0, 100) }));
        modern = MODERN.includes(mv);
      } else if (pv && !SUPPORTED.includes(pv) && !(isObj(body) && body.method === "initialize")) {
        return H.send(res, 400, err(isObj(body) ? body.id ?? null : null, -32022, `Unsupported protocol version ${pv.slice(0, 40)}.`, { supported: SUPPORTED, requested: pv.slice(0, 100) }));
      }
    }
    const out = [];
    for (const m of msgs) {
      let r;
      try { r = await handle(m, who, req); } catch (e) {
        console.error("mcp:", e && e.stack);
        r = err(isObj(m) && validId(m.id) ? m.id : null, -32603, "Internal error. Try again.");
      }
      if (r && r.result && (modern || (isObj(m) && m.method === "server/discover"))) {
        r.result = { resultType: "complete", ...r.result, _meta: { [META_S]: serverInfo(req) } };
        if (["server/discover", "tools/list", "prompts/list"].includes(m.method)) Object.assign(r.result, { ttlMs: FRESH_MS, cacheScope: "private" });
      }
      console.log(`mcp ${isObj(m) ? String(m.method || "response").slice(0, 40) : "invalid"}${isObj(m) && m.method === "tools/call" && isObj(m.params) ? ` ${String(m.params.name).slice(0, 40)}` : ""} ${r && (r.error || (r.result && r.result.isError)) ? "error" : "ok"}`);
      if (r) out.push(r);
    }
    if (!out.length) { res.statusCode = 202; return res.end(); }
    if (batch) return H.send(res, 200, out);
    const code = out[0].error && out[0].error.code;
    return H.send(res, code === -32600 || code === -32700 ? 400 : modern && code === -32601 ? 404 : 200, out[0]);
  } catch (e) {
    console.error("mcp:", e && e.message);
    return H.send(res, 503, err(null, -32603, "Store HQ hit a problem. Try again."));
  }
};
Object.assign(module.exports, { SUPPORTED, INSTRUCTIONS });
