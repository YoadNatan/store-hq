// Store HQ · the research hub: sources, the free server readers on a fake web, the browser checks and their rows.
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
after(() => { server.close(); });
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const CMP = rq("../api/_lib/competitors.js");
const RS = rq("../api/_lib/research.js");

// The review part of an Amazon product page as the reader sees it (tags already stripped, 25.12.2026).
const AMAZON = `PetSafe 4.3 4.3 out of 5 stars (48,848) 700+ bought in past month Best Sellers Rank: #538 in Pet Supplies ( See Top 100 in Pet Supplies ) #1 in Dog Halter Harnesses
 Customer Reviews: 4.3 out of 5 stars Customer reviews 4.3 48,848 global ratings 5 4 3 2 1
 5
 68% 14% 7% 4% 7% \n 68% \n 4 68% 14% 7% 4% 7% 14% Customers say SECRET REVIEW WORDING
 7068 customers mention quality, 6042 positive, 1026 negative 7,068 customers mention "Quality" 6,042 positive 1,026 negative "quoted review one"
 2,924 customers mention "Pull control" 2,365 positive 559 negative 1,900 customers mention "Durability" 700 positive 1,200 negative "quoted review two"`;
let web = {};
const calls = [];
CMP._setFetch(async (url) => { calls.push(url); const u = new URL(url); return web[u.hostname] ? web[u.hostname](u) : { status: 404 }; });

test("every source is free: three answer from the server, the others go through the browser", async () => {
  const d = await tool("research_sources", {});
  assert.deepEqual(d.sources.map((s) => s.key), ["amazon_reviews", "suggest", "traffic"]);
  assert.ok(d.sources.every((s) => s.on && /חינם/.test(s.cost)));
  assert.deepEqual(d.manual.map((s) => s.key), ["trends", "meta_ads", "tiktok_ads", "tiktok_trends", "minea", "kalodata"]);
  assert.equal("apify" in d, false);
});

test("Amazon: all the ratings, sales signals and complaint topics, never the review text", async () => {
  web["www.amazon.com"] = () => ({ status: 200, text: AMAZON });
  const pd = await tool("save_record", { type: "product", fields: { name: "ערכת הליכה" } });
  const r = await tool("research_run", { source: "amazon_reviews", params: { url: "https://www.amazon.com/PetSafe-Harness/dp/B000E69VDC/ref=x?tag=y" }, product: pd.id });
  assert.equal(r.status, "done", JSON.stringify(r));
  assert.equal(calls.at(-1), "https://www.amazon.com/dp/B000E69VDC");
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.product, pd.id);
  assert.equal(rec.data.total_ratings, 48848);
  assert.equal(rec.data.avg, 4.3);
  assert.deepEqual(rec.data.dist, [[5, 68], [4, 14], [3, 7], [2, 4], [1, 7]]);
  assert.equal(rec.data.bought_month, "700+");
  assert.deepEqual(rec.data.ranks, [{ rank: 538, category: "Pet Supplies" }, { rank: 1, category: "Dog Halter Harnesses" }]);
  assert.equal(rec.data.topics.length, 3);
  assert.deepEqual(rec.data.topics.find((t) => t.topic === "Durability").negative_pct, 63);
  assert.match(rec.headline, /עמידות \(63% שליליות\)/);
  assert.doesNotMatch(JSON.stringify(rec), /SECRET|quoted review/);
});

test("Amazon: a robot check or a wrong link fails plainly, with no second try", async () => {
  web["www.amazon.com"] = () => ({ status: 200, text: "Enter the characters you see below" });
  const before = calls.length;
  const r = await tool("research_run", { source: "amazon_reviews", params: { url: "https://www.amazon.com/dp/B000E69VDC" } });
  assert.equal(r.ok, false);
  assert.match(r.error, /לא ניסינו לעקוף/);
  assert.equal(calls.length, before + 1);
  assert.equal((await tool("get_record", { type: "research", id: r.id })).status, "failed");
  assert.equal((await tool("research_run", { source: "amazon_reviews", params: { url: "https://evil.example/dp/B000E69VDC" } })).ok, false);
  assert.equal(calls.length, before + 1);
});

test("Google autocomplete: the wordings around a term, sorted by intent, and never called a volume", async () => {
  web["suggestqueries.google.com"] = (u) => { const q = u.searchParams.get("q"); return { status: 200, text: JSON.stringify([q, q === "רתמה לכלב" ? ["רתמה לכלב", "רתמה לכלב קטן", "רתמה לכלב נגד משיכות", "נושא אחר לגמרי"] : q === "רתמה לכלב מחיר" ? ["רתמה לכלב מחיר"] : []]) }; };
  const r = await tool("research_run", { source: "suggest", params: { terms: "רתמה לכלב, מגן לספה" } });
  assert.equal(r.status, "done");
  const rec = await tool("get_record", { type: "research", id: r.id });
  const t = rec.data.terms[0];
  assert.deepEqual(t.queries, ["רתמה לכלב קטן", "רתמה לכלב נגד משיכות", "רתמה לכלב מחיר"]);
  assert.deepEqual(t.intents, { buy: 1, problem: 1, fit: 1 });
  assert.equal(rec.data.terms[1].count, 0);
  assert.match(rec.summary, /לא כמה אנשים מחפשים/);
});

test("Tranco: rank and its move; outside the list says so; an error fails", async () => {
  web["tranco-list.eu"] = (u) => (u.pathname.endsWith("/dogo.co.il") ? { status: 200, text: JSON.stringify({ ranks: [{ date: "2026-12-24", rank: 1530159 }, { date: "2026-12-01", rank: 1647376 }] }) } : u.pathname.endsWith("/small.co.il") ? { status: 200, text: '{"ranks":[]}' } : { status: 500, text: "" });
  const a = await tool("research_run", { source: "traffic", params: { domain: "https://www.dogo.co.il/x" } });
  assert.match(a.summary, /1,530,159.*עלה 7%/);
  assert.match((await tool("research_run", { source: "traffic", params: { domain: "small.co.il" } })).summary, /לא מופיע/);
  assert.equal((await tool("research_run", { source: "traffic", params: { domain: "x.co.il" } })).ok, false);
});

test("Google Trends through the browser: the check, then its rows become terms, year change and related searches", async () => {
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים", range: "today 5-y" } });
  assert.equal(r.status, "waiting");
  const act = await tool("get_record", { type: "action", id: r.action });
  assert.match(act.browser_prompt, /trends\.google\.com\/trends\/explore\?geo=IL/);
  assert.match(act.browser_prompt, /אל תנסה לעבור/);
  const items = Array.from({ length: 260 }, (_, i) => ({ date: new Date(Date.UTC(2021, 11, 1) + i * 7 * 864e5).toISOString().slice(0, 10), values: [20 + (i > 200 ? 30 : 0), 10] }));
  const p = await tool("research_poll", { id: r.id, items: [...items, { related: "רתמה לכלב קטן", value: 100 }] });
  assert.equal(p.status, "done");
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.terms[0].term, "רתמה לכלב");
  assert.ok(rec.data.terms[0].yoy > 30, `yoy ${rec.data.terms[0].yoy}`);
  assert.match(rec.summary, /חיפושים קשורים: רתמה לכלב קטן/);
  assert.equal((await tool("get_record", { type: "action", id: r.action })).status, "done");
});

test("Meta and TikTok rows: counts and types only; anything else in a row is dropped", async () => {
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const r = await tool("research_run", { source: "meta_ads", params: { q: "רתמה לכלב" } });
  await tool("research_poll", { id: r.id, total: 40, items: [
    { advertiser: "חנות א", started: ago(90), format: "video", angle: "demo", text: "AD WORDING" },
    { advertiser: "חנות א", started: ago(5), format: "image", angle: "made_up" }, { advertiser: "חנות ב", started: ago(40), format: "video", angle: "demo" }] });
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.total, 40);
  assert.deepEqual(rec.data.advertisers[0], ["חנות א", 2]);
  assert.equal(rec.data.running_30d, 2);
  assert.equal(rec.data.new_30d, 1);
  assert.deepEqual(rec.data.angles, [["demo", 2]]);
  assert.doesNotMatch(JSON.stringify(rec), /AD WORDING/);
  const t = await tool("research_run", { source: "tiktok_ads", params: { country: "US", period: "30" } });
  await tool("research_poll", { id: t.id, items: [{ product: "רתמה", angle: "demo", ctr: 1.5, likes: null }, { product: "רתמה", angle: "question", ctr: 2.5, likes: 100 }] });
  const tr = await tool("get_record", { type: "research", id: t.id });
  assert.equal(tr.data.likes_median, 100);
  assert.deepEqual(tr.data.products, [["רתמה", 2]]);
});

test("rows are refused for a server source, and a run cut off in the middle is marked failed", async () => {
  const M = rq("../api/_lib/model.js");
  const x = await M.save("research", { title: "x", source: "traffic", query: "{}" }, null, "app");
  assert.equal((await app({ op: "tool", name: "research_poll", args: { id: x.id, items: [{ a: 1 }] } })).status, 400);
  await M.setSystem("research", x.id, { status: "running" }, "app");
  assert.deepEqual(await RS.collect("app"), [], "still fresh");
  const real = Date.now; Date.now = () => real() + 11 * 60e3;
  try { assert.ok((await RS.collect("app")).find((r) => r.id === x.id && r.status === "failed")); } finally { Date.now = real; }
});

test("Minea: a prepared browser check linked to a waiting research record", async () => {
  const r = await tool("research_run", { source: "minea", params: { q: "רתמה לכלב" } });
  assert.equal(r.status, "waiting");
  const act = await tool("get_record", { type: "action", id: r.action });
  assert.equal(act.kind, "check");
  assert.match(act.browser_prompt, new RegExp(r.id));
  assert.match(act.browser_prompt, /אל תעתיק ניסוחים/);
  const again = await tool("research_run", { source: "minea", params: { q: "רתמה לכלב" } });
  assert.equal(again.action, r.action);
});

test("summaries hold up on odd input", () => {
  assert.match(RS.trendsSum([], { terms: "x" }).summary, /לא החזיר/);
  assert.match(RS.tiktokTrendsSum([{ hashtag: "#dogsoftiktok", views: 1200, rank: 1 }]).headline, /#dogsoftiktok/);
  assert.equal(RS.domainOf("https://www.petrix.co.il/a"), "petrix.co.il");
  assert.deepEqual(RS.splitTerms("א, ב\nג"), ["א", "ב", "ג"]);
});
