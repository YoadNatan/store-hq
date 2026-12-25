// Store HQ · end-to-end tests against the dev server with the in-memory store.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
process.env.SHOPIFY_WEBHOOK_SECRET = "whsec_test";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

let server, base, cookie = "";
before(async () => { server = await start(0); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const req = async (path, opts = {}) => {
  const r = await fetch(base + path, { redirect: "manual", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text, headers: r.headers };
};
const app = (body) => req("/api/app", { method: "POST", headers: { cookie }, body: JSON.stringify(body) });
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };

test("sign in: wrong passcode refused, right one sets a session", async () => {
  assert.equal((await req("/api/app?op=overview")).status, 401);
  assert.equal((await req("/api/session", { method: "POST", body: JSON.stringify({ passcode: "nope" }) })).status, 401);
  const r = await req("/api/session", { method: "POST", body: JSON.stringify({ passcode: "store-dev" }) });
  assert.equal(r.status, 200);
  cookie = r.headers.get("set-cookie").split(";")[0];
  assert.equal((await req("/api/app?op=overview", { headers: { cookie } })).status, 200);
});

test("a write from another site is refused", async () => {
  const r = await req("/api/app", { method: "POST", headers: { cookie, origin: "https://evil.example" }, body: JSON.stringify({ op: "tool", name: "get_overview" }) });
  assert.equal(r.status, 403);
});

test("records: create, validate, update, refs", async () => {
  const pr = await tool("save_record", { type: "problem", fields: { title: "הכלב מושך ברצועה", niche: "pets", severity: 4 } });
  assert.match(pr.id, /^PR-\d{3}$/);
  await assert.rejects(tool("save_record", { type: "problem", fields: { niche: "pets" } }), /required/);
  await assert.rejects(tool("save_record", { type: "problem", fields: { title: "x", severity: 9 } }), /at most 5/);
  await assert.rejects(tool("save_record", { type: "product", fields: { name: "x", problem: "PR-999" } }), /no problem/);
  const pd = await tool("save_record", { type: "product", fields: { name: "רתמה נגד משיכה", problem: pr.id, price: 149, cost: 35, shipping_cost: 15 } });
  assert.equal(pd.stage, "idea");
  const up = await tool("save_record", { type: "product", id: pd.id, fields: { stage: "research" } });
  assert.equal(up.stage, "research");
  assert.equal(up.name, "רתמה נגד משיכה");
  const found = await tool("search", { query: "רתמה" });
  assert.ok(found.results.some((x) => x.id === pd.id));
});

test("scoring: weighted score and vetoes", async () => {
  const pd = await tool("save_record", { type: "product", fields: { name: "מוצר בדיקה" } });
  const all5 = Object.fromEntries(["c_pain", "c_spend", "c_demand_il", "c_margin", "c_brand", "c_gap", "c_regulatory", "c_shipping"].map((k) => [k, 5]));
  let r = await tool("score_product", { id: pd.id, scores: all5 });
  assert.equal(r.score, 5);
  assert.equal(r.veto, "");
  r = await tool("score_product", { id: pd.id, scores: { ...all5, c_regulatory: 1 } });
  assert.match(r.veto, /וטו/);
  assert.ok(r.score < 5);
});

test("experiments compute funnel metrics and leave a learning", async () => {
  const ex = await tool("save_record", { type: "experiment", fields: { title: "בדיקת הוק", hypothesis: "הדגמה עובדת", spend: 300, impressions: 10000, clicks: 150, purchases: 5, revenue: 745 } });
  assert.equal(ex.ctr, 1.5);
  assert.equal(ex.cpa, 60);
  assert.equal(ex.roas, 2.48);
  const closed = await tool("save_record", { type: "experiment", id: ex.id, fields: { outcome: "winner", learning: "הדגמה בשנייה הראשונה מורידה CPA" } });
  assert.ok(closed.learning_id);
  const { learnings } = await tool("get_learnings", { topic: "campaign" });
  assert.ok(learnings.some((l) => l.source === ex.id));
});

test("recalibration needs enough decided products, then moves weights toward what separates", async () => {
  const before = await tool("recalibrate_scoring", {});
  assert.equal(before.changed, false);
  const mk = async (name, stage, pain, spend) => {
    const p = await tool("save_record", { type: "product", fields: { name, stage } });
    await tool("score_product", { id: p.id, scores: { c_pain: pain, c_spend: spend, c_demand_il: 3, c_margin: 3, c_brand: 3, c_gap: 3, c_regulatory: 4, c_shipping: 3 } });
    if (stage === "killed") await tool("save_record", { type: "experiment", fields: { title: `t ${name}`, hypothesis: "h", product: p.id, outcome: "loser" } });
  };
  await mk("w1", "winner", 5, 3); await mk("w2", "winner", 5, 3); await mk("w3", "scaling", 4, 3);
  await mk("l1", "killed", 2, 3); await mk("l2", "killed", 1, 3);
  const r = await tool("recalibrate_scoring", {});
  assert.equal(r.changed, true);
  assert.ok(r.weights.c_pain > 0.2, "pain separated winners from losers, so it gains weight");
  const sum = Object.values(r.weights).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 0.01);
});

test("unit economics with Israeli VAT", async () => {
  const r = await tool("unit_economics", { price: 118, cost: 30, shipping_cost: 10, cpa: 40, fee_pct: 0 });
  assert.equal(r.price_net, 100);
  assert.equal(r.gross_profit_before_ads, 60);
  assert.equal(r.profit_per_order_at_cpa, 20);
});

test("agents: templates install once; running without an API key fails cleanly", async () => {
  const a = await tool("install_agent", { template: "order_tracker" });
  assert.ok(a.agent.id);
  const again = await tool("install_agent", { template: "order_tracker" });
  assert.equal(again.already, true);
  const run = await tool("run_agent", { agent: a.agent.id });
  assert.equal(run.status, "failed");
  assert.match(run.summary, /ANTHROPIC_API_KEY/);
});

test("approvals: agents ask, only the owner decides; approve makes a task, reject a learning", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const T = require("../api/_lib/tools.js");
  const agent = { via: "agent", by: "agent:AG-TEST" };
  const made = await T.call(agent, "save_record", { type: "approval", fields: { title: "דוגמאות מ-3 ספקים", kind: "money", recommendation: "להזמין 6 רתמות", cost: 300, status: "approved" } });
  assert.ok(made.ok, made.error);
  assert.equal(made.result.status, "pending", "status can't be set by a save");
  assert.equal((await T.call(agent, "decide_approval", { id: made.result.id, decision: "approved" })).ok, false, "agents can't decide");
  const ov = await tool("get_overview", {});
  assert.ok(ov.approvals_pending.some((a) => a.id === made.result.id));
  await assert.rejects(tool("decide_approval", { id: made.result.id, decision: "rejected" }), /reason/);
  const back = await tool("decide_approval", { id: made.result.id, decision: "changes", note: "רק 2 ספקים" });
  assert.equal(back.status, "changes");
  const revised = await T.call(agent, "save_record", { type: "approval", id: made.result.id, fields: { cost: 200 } });
  assert.equal(revised.result.status, "pending", "a revision goes back to the owner");
  const ok = await tool("decide_approval", { id: made.result.id, decision: "approved" });
  assert.equal(ok.status, "approved");
  const task = await tool("get_record", { type: "task", id: ok.task });
  assert.match(task.title, /אושר/);
  await assert.rejects(tool("decide_approval", { id: made.result.id, decision: "rejected", note: "x" }), /already decided/);
  const two = await tool("save_record", { type: "approval", fields: { title: "שם מותג", kind: "brand", recommendation: "שם א" } });
  await tool("decide_approval", { id: two.id, decision: "rejected", note: "לא מתאים לקהל" });
  const { learnings } = await tool("get_learnings", { topic: "ops" });
  assert.ok(learnings.some((l) => l.source === two.id && /לא מתאים לקהל/.test(l.insight)));
});

test("finance snapshot computes VAT reserve and profit", async () => {
  const f = await tool("save_record", { type: "finance", fields: { period: "2027-W05", revenue: 1180, cogs: 200, shipping: 100, fees: 35, ad_spend: 400, tools: 50 } });
  assert.equal(f.vat_reserve, 180);
  assert.equal(f.profit, 215);
});

test("all templates install at once; hourly agents get one slot per hour", async () => {
  const r = await tool("install_all_agents", {});
  assert.equal(r.agents.length, 16);
  const { createRequire } = await import("node:module");
  const AG = createRequire(import.meta.url)("../api/_lib/agents.js");
  const due = (await AG.due(new Date("2026-12-06T10:00:00Z"))).map((a) => a.name);
  assert.ok(due.includes("שומר תקציב"));
});

test("automatic runs: off until an admin turns them on; agents never get the switch", async () => {
  const { createRequire } = await import("node:module");
  const T = createRequire(import.meta.url)("../api/_lib/tools.js");
  assert.equal((await tool("get_overview", {})).auto_runs, false);
  const names = (ctx) => T.claudeList(ctx).map((t) => t.name);
  assert.ok(!names({ via: "agent", chief: true }).includes("set_auto_runs"));
  assert.ok(!names({ via: "app", admin: false }).includes("set_auto_runs"));
  const on = await tool("set_auto_runs", { on: true });
  assert.ok(on.agents.length > 10);
  assert.equal((await tool("get_overview", {})).auto_runs, true);
  await tool("set_auto_runs", { on: false });
  assert.equal((await tool("get_overview", {})).auto_runs, false);
});

test("tick needs the cron secret outside dev", async () => {
  process.env.CRON_SECRET = "s3cret";
  assert.equal((await req("/api/tick")).status, 401);
  const r = await req("/api/tick", { headers: { authorization: "Bearer s3cret" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, "daily");
  const f = await req("/api/tick?mode=frequent", { headers: { authorization: "Bearer s3cret" } });
  assert.equal(f.status, 200);
  assert.equal(f.json.mode, "frequent");
  // the daily tick that follows an hourly one waits for each agent's hour too
  const d = await req("/api/tick", { headers: { authorization: "Bearer s3cret" } });
  assert.equal(d.json.mode, "frequent");
  delete process.env.CRON_SECRET;
});

test("frequent mode waits for each agent's hour (Israel time)", async () => {
  const { createRequire } = await import("node:module");
  const AG = createRequire(import.meta.url)("../api/_lib/agents.js");
  const early = new Date("2026-12-07T03:30:00Z"); // 05:30 in Israel
  assert.equal((await AG.due(early, true)).length, 0);
  assert.ok((await AG.due(early, false)).length > 0);
});

test("shopify webhook: bad HMAC refused, good one upserts the order without customer details", async () => {
  const body = JSON.stringify({ id: 1, name: "#1001", created_at: "2026-12-05T10:00:00Z", total_price: "149.00", financial_status: "paid", fulfillment_status: null, line_items: [{ title: "רתמה", quantity: 1 }], shipping_address: { city: "חיפה", name: "ישראל ישראלי", phone: "050" }, email: "a@b.c" });
  assert.equal((await req("/api/shopify", { method: "POST", body, headers: { "x-shopify-hmac-sha256": "bad", "x-shopify-topic": "orders/create" } })).status, 401);
  const hmac = crypto.createHmac("sha256", "whsec_test").update(body).digest("base64");
  const r = await req("/api/shopify", { method: "POST", body, headers: { "x-shopify-hmac-sha256": hmac, "x-shopify-topic": "orders/create" } });
  assert.equal(r.status, 200);
  const o = await tool("get_record", { type: "order", id: r.json.id });
  assert.equal(o.number, "#1001");
  assert.equal(o.city, "חיפה");
  assert.ok(!JSON.stringify(o).includes("ישראל ישראלי") && !JSON.stringify(o).includes("a@b.c"));
});

test("MCP: challenge, OAuth with PKCE, tools", async () => {
  const unauth = await req("/api/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
  assert.equal(unauth.status, 401);
  assert.match(unauth.headers.get("www-authenticate"), /resource_metadata=/);
  const prm = await req("/.well-known/oauth-protected-resource");
  assert.equal(prm.json.resource, `${base}/api/mcp`);
  const meta = await req("/.well-known/oauth-authorization-server");
  assert.ok(meta.json.code_challenge_methods_supported.includes("S256"));

  assert.equal((await req("/api/oauth-register", { method: "POST", body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }) })).status, 400);
  const redirect = "https://claude.ai/api/mcp/auth_callback";
  const reg = await req("/api/oauth-register", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirect] }) });
  assert.equal(reg.status, 201);
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const params = { client_id: reg.json.client_id, redirect_uri: redirect, response_type: "code", state: "xyz", code_challenge: challenge, code_challenge_method: "S256" };
  const page = await req(`/oauth/authorize?${new URLSearchParams(params)}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Store HQ/);
  const wrong = await req("/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, passcode: "nope" }).toString() });
  assert.equal(wrong.status, 401);
  const okr = await req("/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, passcode: "store-dev" }).toString() });
  assert.equal(okr.status, 302);
  const loc = new URL(okr.headers.get("location"));
  assert.equal(loc.searchParams.get("state"), "xyz");
  const code = loc.searchParams.get("code");
  const form = (o) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
  assert.equal((await req("/api/oauth-token", form({ grant_type: "authorization_code", code, client_id: reg.json.client_id, redirect_uri: redirect, code_verifier: "wrong".repeat(10) }))).status, 400);
  // the failed attempt used the code up
  const page2 = await req("/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, passcode: "store-dev" }).toString() });
  const code2 = new URL(page2.headers.get("location")).searchParams.get("code");
  const tok = await req("/api/oauth-token", form({ grant_type: "authorization_code", code: code2, client_id: reg.json.client_id, redirect_uri: redirect, code_verifier: verifier }));
  assert.equal(tok.status, 200);
  const auth = { authorization: `Bearer ${tok.json.access_token}` };

  const init = await req("/api/mcp", { method: "POST", headers: auth, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) });
  assert.equal(init.json.result.protocolVersion, "2025-06-18");
  assert.equal(init.json.result.serverInfo.name, "store-hq");
  const list = await req("/api/mcp", { method: "POST", headers: auth, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) });
  const names = list.json.result.tools.map((t) => t.name);
  for (const n of ["get_overview", "save_record", "score_product", "run_agent", "research_apify"]) assert.ok(names.includes(n), n);
  const call = await req("/api/mcp", { method: "POST", headers: auth, body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_overview", arguments: {} } }) });
  assert.equal(call.json.result.isError, false);
  assert.ok(call.json.result.structuredContent.counts);
  const modern = await req("/api/mcp", { method: "POST", headers: { ...auth, "mcp-protocol-version": "2026-07-28" }, body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }) });
  assert.equal(modern.json.result.resultType, "complete");
  assert.ok(modern.json.result.supportedVersions.includes("2026-07-28"));

  // refresh rotates; the old refresh token used again ends the grant
  const ref = await req("/api/oauth-token", form({ grant_type: "refresh_token", refresh_token: tok.json.refresh_token }));
  assert.equal(ref.status, 200);
  assert.equal((await req("/api/oauth-token", form({ grant_type: "refresh_token", refresh_token: tok.json.refresh_token }))).status, 400);
  const dead = await req("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${ref.json.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "ping" }) });
  assert.equal(dead.status, 401);
});

test("the page and its script are served with a strict CSP and no inline script", async () => {
  const r = await req("/");
  assert.match(r.text, /script-src 'self'/);
  assert.doesNotMatch(r.text, /<script>(?!<)/);
  assert.equal((await req("/app.js")).status, 200);
});

test("opening data imports once and links records by title", async () => {
  delete process.env.SHQ_NO_SEED;
  const first = await req("/api/app?op=schema", { headers: { cookie } });
  assert.equal(first.status, 200);
  const { records: products } = await tool("list_records", { type: "product", filter: { stage: "research" } }).then((r) => ({ records: r.records }));
  const leash = products.find((p) => p.name.startsWith("ערכת הליכה רגועה"));
  assert.ok(leash, "leash product imported");
  assert.ok(leash.score > 3.9 && !leash.veto, "scored (weights may have moved in the recalibration test)");
  const prob = await tool("get_record", { type: "problem", id: leash.problem });
  assert.match(prob.title, /מושך ברצועה/);
  const cms = (await tool("list_records", { type: "competitor" })).records;
  const petrix = cms.find((c) => c.name === "Petrix");
  assert.ok(petrix && petrix.product === leash.id && petrix.problem === prob.id, "v4 competitors linked to the kit");
  assert.ok(cms.some((c) => /DOGO/.test(c.name)) && cms.some((c) => c.name === "רגלי"));
  const count = (await tool("list_records", { type: "problem" })).records.length;
  await req("/api/app?op=schema", { headers: { cookie } });
  assert.equal((await tool("list_records", { type: "problem" })).records.length, count, "no duplicates on a second open");
  const again = await tool("import_records", { items: [{ type: "problem", fields: { title: prob.title, severity: 5 } }] });
  assert.equal(again.updated, 1);
  assert.equal(again.created, 0);
  process.env.SHQ_NO_SEED = "1";
});

test("PWA: manifest, service worker and icons are served; the page links them", async () => {
  const page = await req("/");
  assert.match(page.text, /rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(page.text, /apple-touch-icon/);
  const m = await req("/manifest.webmanifest");
  assert.equal(m.status, 200);
  assert.equal(m.json.display, "standalone");
  assert.equal(m.json.dir, "rtl");
  assert.ok(m.json.icons.some((i) => i.purpose === "maskable"));
  for (const i of m.json.icons) assert.equal((await fetch(base + i.src)).status, 200, i.src);
  const sw = await req("/sw.js");
  assert.equal(sw.status, 200);
  assert.match(sw.text, /addEventListener\("push"/);
  assert.match(sw.text, /startsWith\("\/api\/"\)/, "API calls are never cached");
});

test("push: key, subscribe validation, and an approval with a dead device doesn't fail", async () => {
  const k = await app({ op: "push_key" });
  assert.equal(k.status, 200);
  assert.ok(k.json.publicKey.length > 60);
  const again = await app({ op: "push_key" });
  assert.equal(again.json.publicKey, k.json.publicKey, "the key is generated once");
  assert.equal((await app({ op: "push_subscribe", subscription: { endpoint: "http://insecure.example/x", keys: { p256dh: "a", auth: "b" } } })).status, 400);
  const sub = { endpoint: "https://127.0.0.1:9/push/abc", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
  const s = await app({ op: "push_subscribe", subscription: sub });
  assert.equal(s.status, 200);
  assert.equal(s.json.devices, 1);
  const a = await tool("save_record", { type: "approval", fields: { title: "תקציב בדיקה 300 ₪", kind: "money", recommendation: "בדיקה", cost: 300 } });
  assert.equal(a.status, "pending");
  const off = await app({ op: "push_unsubscribe", subscription: sub });
  assert.equal(off.json.devices, 0);
  assert.equal((await req("/api/app", { method: "POST", body: JSON.stringify({ op: "push_key" }) })).status, 401, "signed-in owner only");
});

test("assistant conversations: old chats recovered, kept, listed, renamed, model/effort set, deleted", async () => {
  const { createRequire } = await import("node:module");
  const S = createRequire(import.meta.url)("../api/_lib/store.js");
  // a chat saved by the old version (a day's expiry, no index), found on the first open after the update
  await S.hdel("cfg", "chats_recovered");
  await S.setJSON("chat:oldchat123", [
    { role: "user", content: "[המסך שיואד רואה עכשיו: product PD-001.]\n{}\n\nמה הצעד הבא?" },
    { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "tool_use", id: "t1", name: "get_record", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
    { role: "assistant", content: [{ type: "text", text: "להזמין דוגמה.\n→ לפתוח בקשת אישור" }] },
  ], 86400);
  const get = (q) => req(`/api/app?${new URLSearchParams(q)}`, { headers: { cookie } });
  const list = await get({ op: "chats" });
  assert.equal(list.status, 200);
  const old = list.json.chats.find((c) => c.id === "oldchat123");
  assert.ok(old, "recovered into the list");
  assert.equal(old.title, "מה הצעד הבא?");
  assert.ok(list.json.models.some((m) => m.id === "claude-opus-5-5") && list.json.efforts.length === 5);
  const one = await get({ op: "chat", id: "oldchat123" });
  assert.deepEqual(one.json.items.map((i) => [i.role, i.text]), [["me", "מה הצעד הבא?"], ["claude", "להזמין דוגמה.\n→ לפתוח בקשת אישור"]]);
  assert.deepEqual(one.json.items[1].steps, [{ tool: "get_record" }]);

  // new conversation with its own model and effort; a turn without an API key leaves a clear error, history intact
  const n = await app({ op: "chat_new", model: "claude-sonnet-5-5", effort: "high" });
  assert.equal(n.json.model, "claude-sonnet-5-5"); assert.equal(n.json.effort, "high");
  const turn = await app({ op: "chat", id: n.json.id, text: "שלום" });
  assert.equal(turn.status, 200);
  assert.match(turn.json.item.error, /ANTHROPIC_API_KEY/);
  const after = await get({ op: "chat", id: n.json.id });
  assert.equal(after.json.items[0].text, "שלום");
  assert.equal(after.json.items.length, 2);
  // the old conversation is untouched by the new one
  assert.equal((await get({ op: "chat", id: "oldchat123" })).json.items.length, 2);

  const up = await app({ op: "chat_update", id: n.json.id, title: "  ספקים למוצר  ", model: "claude-haiku-5-5", effort: "nope" });
  assert.equal(up.json.title, "ספקים למוצר"); assert.equal(up.json.model, "claude-haiku-5-5"); assert.equal(up.json.effort, "high");
  const ids = (await get({ op: "chats" })).json.chats.map((c) => c.id);
  assert.equal(ids[0], n.json.id, "newest first");
  assert.ok(ids.includes("oldchat123"));
  assert.equal((await app({ op: "chat", text: "  " })).status, 400);
  // a screen from the old version sending on an old chat id continues that chat
  await S.setJSON("chat:olderchat99", [{ role: "user", content: "ישן" }, { role: "assistant", content: [{ type: "text", text: "כן" }] }], 86400);
  const cont = await app({ op: "chat", id: "olderchat99", text: "עוד" });
  assert.equal(cont.json.id, "olderchat99");
  assert.deepEqual((await get({ op: "chat", id: "olderchat99" })).json.items.map((i) => i.text || "").slice(0, 3), ["ישן", "כן", "עוד"]);
  await app({ op: "chat_delete", id: n.json.id });
  assert.equal((await get({ op: "chat", id: n.json.id })).status, 404);
  assert.ok(!(await get({ op: "chats" })).json.chats.some((c) => c.id === n.json.id));
});

test("users: owner and the first admin exist; invite, accept, sign in by email, roles, removal ends access", async () => {
  const sch = (await req("/api/app?op=schema", { headers: { cookie } })).json;
  assert.equal(sch.me.id, "owner");
  assert.equal(sch.me.name, "יועד נתן");
  assert.equal(sch.me.admin, true);
  let { users } = (await req("/api/app?op=users", { headers: { cookie } })).json;
  const itay = users.find((u) => u.name === "איתי לילינג");
  assert.ok(itay && itay.role === "admin" && !itay.has_password);
  assert.ok(!users.some((u) => "pass" in u || "invite" in u), "no hashes leave the server");

  // An invite link for Itay; he sets email + password and is in, as an admin.
  const inv = await app({ op: "user_reinvite", id: itay.id });
  const token = inv.json.link.split("#invite/")[1];
  assert.equal((await req(`/api/session?invite=${token}`)).json.name, "איתי לילינג");
  assert.equal((await req("/api/session", { method: "POST", body: JSON.stringify({ op: "accept", token, email: "itay@example.com", password: "short" }) })).status, 400);
  const acc = await req("/api/session", { method: "POST", body: JSON.stringify({ op: "accept", token, email: "Itay@Example.com", password: "itay-pass-123" }) });
  assert.equal(acc.status, 200);
  assert.equal((await req(`/api/session?invite=${token}`)).status, 404, "the link is used up");
  const login = await req("/api/session", { method: "POST", body: JSON.stringify({ email: "itay@example.com", password: "itay-pass-123" }) });
  assert.equal(login.status, 200);
  const itayCookie = login.headers.get("set-cookie").split(";")[0];
  const asItay = (body) => req("/api/app", { method: "POST", headers: { cookie: itayCookie }, body: JSON.stringify(body) });
  const me = (await req("/api/app?op=schema", { headers: { cookie: itayCookie } })).json.me;
  assert.equal(me.name, "איתי לילינג"); assert.equal(me.admin, true);
  // Itay (admin) adds a member; the member can't manage users or decide approvals.
  const nm = await asItay({ op: "user_create", name: "חבר צוות", role: "member" });
  assert.equal(nm.status, 200);
  const t2 = nm.json.link.split("#invite/")[1];
  const acc2 = await req("/api/session", { method: "POST", body: JSON.stringify({ op: "accept", token: t2, email: "member@example.com", password: "member-pass-1" }) });
  const memberCookie = acc2.headers.get("set-cookie").split(";")[0];
  const asMember = (body) => req("/api/app", { method: "POST", headers: { cookie: memberCookie }, body: JSON.stringify(body) });
  assert.equal((await req("/api/app?op=users", { headers: { cookie: memberCookie } })).status, 403);
  assert.equal((await asMember({ op: "user_create", name: "x" })).status, 403);
  const ap = await asMember({ op: "tool", name: "save_record", args: { type: "approval", fields: { title: "בקשה של חבר צוות", kind: "money", recommendation: "לאשר" } } });
  assert.equal(ap.status, 200);
  assert.equal(ap.json.result.created_by, nm.json.user.id, "records say who made them");
  assert.equal((await asMember({ op: "tool", name: "decide_approval", args: { id: ap.json.result.id, decision: "approved" } })).status, 400);
  const dec = await asItay({ op: "tool", name: "decide_approval", args: { id: ap.json.result.id, decision: "rejected", note: "לא עכשיו" } });
  assert.equal(dec.status, 200);
  const { learnings } = await tool("get_learnings", {});
  assert.ok(learnings.some((l) => l.insight.startsWith("איתי לילינג דחה")));
  // Guards: the owner stays an admin and can't be removed.
  assert.equal((await asItay({ op: "user_update", id: "owner", role: "member" })).status, 400);
  assert.equal((await asItay({ op: "user_remove", id: "owner" })).status, 400);
  // Each person's conversations are their own.
  const c = await asMember({ op: "chat_new" });
  assert.equal((await req(`/api/app?op=chat&id=${c.json.id}`, { headers: { cookie: itayCookie } })).status, 404);
  // Removing the member ends their session at once.
  assert.equal((await asItay({ op: "user_remove", id: nm.json.user.id })).status, 200);
  assert.equal((await req("/api/app?op=overview", { headers: { cookie: memberCookie } })).status, 401);
  assert.equal((await req("/api/session", { method: "POST", body: JSON.stringify({ email: "member@example.com", password: "member-pass-1" }) })).status, 401);
  ({ users } = (await req("/api/app?op=users", { headers: { cookie } })).json);
  assert.ok(!users.some((u) => u.id === nm.json.user.id));
  // The owner's old name is gone from records written before.
  const old = await tool("save_record", { type: "task", fields: { title: "משימה ישנה של יואד" } });
  const U = (await import("../api/_lib/users.js")).default;
  await U.renameEverywhere("יואד", "יועד");
  assert.equal((await tool("get_record", { type: "task", id: old.id })).title, "משימה ישנה של יועד");
});

test("notifications: who hears what, feed, tags replace, read/clear, prefs, pulse", async () => {
  const { createRequire } = await import("node:module");
  const rq = createRequire(import.meta.url);
  const S = rq("../api/_lib/store.js");
  const NT = rq("../api/_lib/notify.js");
  const get = (q) => req(`/api/app?${new URLSearchParams(q)}`, { headers: { cookie } });
  await S.del("notif:owner"); await S.del("notif:u_itay"); await S.del("notifprefs:owner");

  // an approval an agent opens reaches the owner and the admin; one the owner opens reaches only the admin
  await tool("save_record", { type: "approval", fields: { title: "תקציב בדיקה לקמפיין", kind: "money", cost: 300, recommendation: "לבדוק קודם בקטן" } });
  assert.equal((await NT.list("owner")).items.length, 0, "the one who caused it doesn't hear about it");
  assert.equal((await NT.list("u_itay")).items[0].kind, "approval");
  const r = await NT.emit("approval", { title: "בקשה חדשה", body: "א", tag: "AP-X", url: "/#approval/AP-X", by: "agent:AG-001" });
  assert.equal(r.users, 2);
  await NT.emit("approval", { title: "בקשה תוקנה", body: "ב", tag: "AP-X", by: "agent:AG-001" });
  let feed = (await get({ op: "notifs" })).json;
  assert.equal(feed.items.filter((x) => x.tag === "AP-X").length, 1, "same tag, unread → replaced");
  assert.equal(feed.items[0].title, "בקשה תוקנה");
  assert.ok(feed.kinds.supplier_reply.label);

  // a supplier reply (an outreach action gets its reply) and a new order
  const M = rq("../api/_lib/model.js");
  const sp = await M.save("supplier", { name: "ספק רצועות לבדיקה", status: "contacted" }, null, "owner");
  await M.save("supplier", { status: "quoted" }, sp.id, "agent:AG-002");
  await M.save("order", { number: "1001" }, null, "shopify");
  feed = (await get({ op: "notifs" })).json;
  assert.ok(feed.items.some((x) => x.kind === "order" && /1001/.test(x.title)));
  assert.ok(feed.items.some((x) => x.kind === "supplier_reply" && /הצעת מחיר/.test(x.title)));

  // pulse counts unread; read one, read all, clear read
  const p = (await get({ op: "pulse" })).json;
  assert.equal(p.unread, feed.unread);
  assert.ok(p.approvals >= 1);
  const one = await app({ op: "notif_read", ids: [feed.items[0].id] });
  assert.equal(one.json.unread, feed.unread - 1);
  assert.equal((await app({ op: "notif_read", all: true })).json.unread, 0);
  await app({ op: "notif_clear" });
  assert.equal((await get({ op: "notifs" })).json.items.length, 0);

  // prefs: a kind off in the app isn't written; bad values ignored; quiet hours hold the phone only
  const pr = await app({ op: "notif_prefs", kinds: { order: { inapp: false, push: false }, nope: { inapp: false } }, quiet: { on: true, from: 23, to: 6, bad: 1 } });
  assert.equal(pr.json.prefs.kinds.order.inapp, false);
  assert.equal(pr.json.prefs.quiet.from, 23);
  await NT.emit("order", { title: "הזמנה חדשה", by: "shopify" });
  assert.equal((await NT.list("owner")).items.length, 0);
  assert.equal(NT.quietNow({ on: true, from: 22, to: 7 }, "2026-12-05T21:30:00Z"), true, "23:30 in Israel is quiet");
  assert.equal(NT.quietNow({ on: true, from: 22, to: 7 }, "2026-12-05T10:00:00Z"), false);
  const gp = (await get({ op: "notif_prefs" })).json;
  assert.equal(gp.prefs.kinds.order.inapp, false);
  assert.ok(Array.isArray(gp.devices));
  await S.del("notifprefs:owner");
});

test("push: devices belong to a person; a rotated subscription replaces the old one", async () => {
  const sub = (n) => ({ endpoint: `https://push.example.com/rot-${n}`, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } });
  const a = await app({ op: "push_subscribe", subscription: sub(1) });
  assert.equal(a.status, 200);
  const before = a.json.devices;
  const b = await app({ op: "push_subscribe", subscription: sub(2), old: sub(1).endpoint });
  assert.equal(b.json.devices, before, "the old endpoint is gone");
  const P = (await import("node:module")).createRequire(import.meta.url)("../api/_lib/push.js");
  assert.ok((await P.devices("owner")).some((d) => d.endpoint === sub(2).endpoint || d.id));
  assert.equal((await P.devices("u_itay")).length, 0, "someone else's phone isn't mine");
  await app({ op: "push_unsubscribe", subscription: sub(2) });
});

test("live assistant: streamed answer, attachments, confirmation card, decline, stop", async () => {
  const { createRequire } = await import("node:module");
  const rq = createRequire(import.meta.url);
  const AG = rq("../api/_lib/agents.js");
  const real = AG.anthropic;
  AG.anthropic = () => rq("../dev/fake-claude.js").client;
  const S = rq("../api/_lib/store.js");
  const lines = (t) => t.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  try {
    // an attached picture is stored for its owner and served back
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const up = await app({ op: "chat_upload", name: "a.png", type: "image/png", data: png });
    assert.equal(up.status, 200);
    assert.equal((await app({ op: "chat_upload", name: "x.exe", type: "application/x-msdownload", data: "AAAA" })).status, 400);
    const f = await fetch(`${base}/api/app?op=chat_file&fid=${up.json.fid}`, { headers: { cookie } });
    assert.equal(f.status, 200); assert.equal(f.headers.get("content-type"), "image/png");

    // a plain question streams text and ends with done
    const s1 = await app({ op: "chat_stream", text: "מה המצב?", files: [up.json.fid], context: { view: "home" } });
    assert.equal(s1.status, 200);
    const ev1 = lines(s1.text);
    assert.ok(ev1.some((e) => e.t === "text"));
    const done1 = ev1.find((e) => e.t === "done");
    assert.ok(done1, s1.text.slice(0, 300));
    assert.match(done1.item.text, /ראיתי את הקובץ/);
    assert.match(done1.item.text, /→ /);
    const id = done1.meta.id;
    assert.equal(done1.meta.title, "שיחה על מצב העסק");
    const items = (await req(`/api/app?op=chat&id=${id}`, { headers: { cookie } })).json.items;
    assert.deepEqual(items[0].files.map((x) => x.fid), [up.json.fid]);

    // a write waits for a yes: the card shows the change; approving runs it as the person
    const s2 = await app({ op: "chat_stream", id, text: "תפתח משימה לבדוק משלוחים" });
    const done2 = lines(s2.text).find((e) => e.t === "done");
    assert.equal(done2.item.awaiting.length, 1);
    const card = done2.item.awaiting[0];
    assert.equal(card.tool, "save_record");
    assert.ok(card.lines.some((l) => l.k === "title"));
    assert.equal((await req("/api/app?op=pulse", { headers: { cookie } })).json.awaiting.includes(id), true);
    const c = await app({ op: "chat_confirm", id, decisions: { [card.id]: true } });
    const done3 = lines(c.text).find((e) => e.t === "done");
    assert.match(done3.item.text, /יצרתי את המשימה/);
    const tasks = await tool("list_records", { type: "task" });
    assert.ok(JSON.stringify(tasks).includes("לבדוק מחירי משלוח"));

    // asked again and declined: nothing is written, the model hears the no
    const s4 = await app({ op: "chat_stream", id, text: "עוד משימה בבקשה" });
    const card4 = lines(s4.text).find((e) => e.t === "done").item.awaiting[0];
    const d = await app({ op: "chat_confirm", id, decisions: { [card4.id]: false }, note: "לא עכשיו" });
    assert.match(lines(d.text).find((e) => e.t === "done").item.text, /לא הצלחתי|יצרתי/);
    assert.equal(JSON.stringify(await tool("list_records", { type: "task" })).split("לבדוק מחירי משלוח").length - 1, 1, "declined call not run");

    // stop: a slow answer is cut, and says so
    const slow = app({ op: "chat_stream", id, text: "תענה איטי" });
    await new Promise((r) => setTimeout(r, 600));
    await app({ op: "chat_stop", id });
    const s5 = await slow;
    const done5 = lines(s5.text).find((e) => e.t === "done");
    assert.match(done5.item.text, /עצרת/);
    assert.ok(!(await S.getJSON(`stop:chat:${id}`)));
    await app({ op: "chat_delete", id });
    assert.equal((await fetch(`${base}/api/app?op=chat_file&fid=${up.json.fid}`, { headers: { cookie } })).status, 404, "files go with the chat");
  } finally { AG.anthropic = real; }
});
