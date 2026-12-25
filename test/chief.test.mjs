// Store HQ · the chief manager ("המנהל הראשי"): upgrade from "מנהל העסק", the chief-only queue_agent tool, the tick
// running the queue first, research_ideas, and the agents' research limits (no repeats, daily cap).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.APIFY_TOKEN; server.close(); });
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const AG = rq("../api/_lib/agents.js");
const T = rq("../api/_lib/tools.js");
const S = rq("../api/_lib/store.js");
const CMP = rq("../api/_lib/competitors.js");

let chief, scout;
test("the old business manager becomes the chief manager in place, once", async () => {
  const old = await tool("save_record", { type: "agent", fields: { name: "מנהל העסק", instructions: "ישן", schedule: "daily", hour: 10, web: "no" } });
  chief = await AG.ensureChief("test");
  assert.equal(chief.id, old.id);
  assert.equal(chief.name, "המנהל הראשי");
  assert.equal(chief.web, "yes");
  assert.match(chief.instructions, /research_ideas/);
  assert.equal(await AG.ensureChief("test"), null);
  const agents = (await tool("list_records", { type: "agent" })).records;
  assert.equal(agents.filter((a) => /מנהל/.test(a.name)).length, 1);
  // the home brief reads the chief's runs
  await S.hset("rec:run", "RN-900", { id: "RN-900", agent: chief.id, status: "done", started: new Date().toISOString(), summary: "סיכום של המנהל" });
  assert.equal((await tool("get_overview", {})).daily_brief.text, "סיכום של המנהל");
});

test("only the chief gets queue_agent; other agents, the connector and the app don't", () => {
  const has = (ctx) => T.claudeList(ctx).some((t) => t.name === "queue_agent");
  assert.equal(has({ via: "agent", by: "agent:AG-1", chief: true }), true);
  assert.equal(has({ via: "agent", by: "agent:AG-2" }), false);
  assert.equal(has({ via: "app", by: "owner" }), false);
  assert.equal(T.mcpList({ via: "mcp", by: "owner" }).some((t) => t.name === "queue_agent"), false);
  // research_ideas is for everyone; the chief still has no run_agent / install / delete / decide
  assert.ok(T.claudeList({ via: "agent", chief: true }).some((t) => t.name === "research_ideas"));
  for (const n of ["run_agent", "install_agent", "delete_record", "decide_approval"]) assert.equal(T.claudeList({ via: "agent", chief: true }).some((t) => t.name === n), false, n);
});

test("queue_agent queues once per agent, refuses itself and stops at the daily limit", async () => {
  scout = (await tool("install_agent", { template: "supplier_scout" })).agent;
  await tool("set_auto_runs", { on: true });
  const ctx = { via: "agent", by: `agent:${chief.id}`, chief: true };
  const q1 = await T.call(ctx, "queue_agent", { agent: scout.id, note: "לחפש ספק ל-PD-001", why: "אין ספק" });
  assert.ok(q1.ok, q1.error);
  assert.equal(q1.result.position, 1);
  const q2 = await T.call(ctx, "queue_agent", { agent: "צייד ספקים", note: "לחפש ספק ל-PD-001 ול-PD-005" });
  assert.equal(q2.result.queue.length, 1);
  assert.equal((await AG.queueOf())[0].note, "לחפש ספק ל-PD-001 ול-PD-005");
  await tool("set_auto_runs", { on: false });
  assert.equal((await AG.queueOf()).length, 0, "turning off empties the queue");
  const off = await T.call(ctx, "queue_agent", { agent: scout.id, note: "x" });
  assert.match(off.error, /turned off/);
  await tool("set_auto_runs", { on: true });
  await T.call(ctx, "queue_agent", { agent: "צייד ספקים", note: "לחפש ספק ל-PD-001 ול-PD-005", why: "אין ספק" });
  const self = await T.call(ctx, "queue_agent", { agent: chief.id, note: "x" });
  assert.equal(self.ok, false);
  const other = await T.call({ via: "agent", by: "agent:AG-x" }, "queue_agent", { agent: scout.id, note: "x" });
  assert.equal(other.ok, false);
  await S.hset("cfg", "agentq_day", { date: AG.israel().date, n: 6 });
  const finder = (await tool("install_agent", { template: "competitor_scout" })).agent;
  const capped = await T.call(ctx, "queue_agent", { agent: finder.id, note: "x" });
  assert.equal(capped.ok, false);
  assert.match(capped.error, /Daily limit/);
});

test("the tick runs the chief's queue first, with its note, and empties it", async () => {
  const reqs = [];
  AG._setClient({ beta: { messages: { create: async (req) => { reqs.push(req); return { stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text: "בוצע" }] }; } } } });
  // nothing else due: every installed agent already ran today
  const clock = {};
  for (const a of (await tool("list_records", { type: "agent" })).records) clock[a.id] = AG.israel().date;
  await S.hset("cfg", "clock", clock);
  const out = await AG.tick(300000, {});
  assert.deepEqual(out.ran.map((r) => [r.agent, r.queued]), [[scout.id, true]]);
  assert.match(reqs[0].messages[0].content, /PD-005/);
  assert.match(reqs[0].messages[0].content, /המנהל הראשי ביקש/);
  assert.equal((await AG.queueOf()).length, 0);
  const run = (await tool("list_agent_runs", { agent: scout.id })).runs[0];
  assert.equal(run.trigger, "chief");
});

test("research_ideas lists gaps, links already found and competitors' domains", async () => {
  const prob = await tool("save_record", { type: "problem", fields: { title: "כלב מושך ברצועה", evidence: "https://www.amazon.com/Some-Harness/dp/B0ABCDEF12 ביקורות" } });
  await tool("save_record", { type: "product", fields: { name: "רתמה נגד משיכה", problem: prob.id, stage: "idea" } });
  await tool("save_record", { type: "competitor", fields: { name: "חנות מתחרה", url: "https://www.example-pets.co.il/", status: "direct" } });
  const d = await tool("research_ideas", {});
  const p = d.products.find((x) => x.name === "רתמה נגד משיכה");
  assert.deepEqual(p.amazon_links, ["https://www.amazon.com/Some-Harness/dp/B0ABCDEF12"]);
  assert.ok(d.gaps.some((g) => g.source === "trends" && g.product === p.id));
  assert.ok(d.gaps.some((g) => g.source === "amazon_reviews" && g.product === p.id));
  assert.ok(d.gaps.some((g) => g.source === "traffic" && /example-pets\.co\.il/.test(g.why)));
  assert.equal(d.competitors.find((c) => c.name === "חנות מתחרה").domain, "example-pets.co.il");
  assert.equal(d.left_today, 8);
  // the hub shows the chief
  const src = await tool("research_sources", {});
  assert.equal(src.chief.id, chief.id);
});

test("agents don't pay twice for the same research and stop at the daily cap; the owner isn't limited", async () => {
  process.env.APIFY_TOKEN = "t";
  let started = 0;
  CMP._setFetch(async (url) => { const u = new URL(url); if (/\/runs$/.test(u.pathname)) { started++; return { status: 201, json: { data: { id: `r${started}` } } }; } return { status: 200, json: { data: { status: "RUNNING" } } }; });
  const ctx = { via: "agent", by: `agent:${chief.id}`, chief: true };
  const a = await T.call(ctx, "research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים" } });
  assert.ok(a.ok && a.result.ok, JSON.stringify(a));
  const b = await T.call(ctx, "research_run", { source: "trends", params: { terms: "אילוף כלבים,רתמה לכלב" } });
  assert.equal(b.result.reused, true);
  assert.equal(b.result.id, a.result.id);
  assert.equal(started, 1);
  const terms = ["א", "ב", "ג", "ד", "ה", "ו", "ז"];
  for (const t of terms) assert.ok((await T.call(ctx, "research_run", { source: "meta_ads", params: { q: t } })).result.ok);
  const over = await T.call(ctx, "research_run", { source: "meta_ads", params: { q: "ח" } });
  assert.equal(over.result.ok, false);
  assert.match(over.result.error, /Daily limit/);
  const owner = await tool("research_run", { source: "meta_ads", params: { q: "ח" } });
  assert.equal(owner.ok, true);
  assert.equal(started, 9);
});
