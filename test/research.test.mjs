// Store HQ · the research hub: sources, a run's start/poll cycle on a fake Apify, the summaries, the browser checks.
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
const CMP = rq("../api/_lib/competitors.js");
const RS = rq("../api/_lib/research.js");

const t0 = Date.UTC(2021, 11, 1) / 1000, wk = 7 * 864e2;
const timeline = Array.from({ length: 260 }, (_, i) => ({ time: String(t0 + i * wk), formattedTime: "", value: [20 + (i > 200 ? 30 : 0), 10] }));
const DATA = {
  "ds-trends": [{ searchTerm: "רתמה לכלב,אילוף כלבים", interestOverTime_timelineData: timeline, relatedQueries_top: [{ query: "רתמה לכלב קטן", value: 100 }] }],
  "ds-reviews": [{ ratingScore: 5, reviewTitle: "great", reviewDescription: "fits well" }, { ratingScore: 2, reviewTitle: "escape", reviewDescription: "dog slipped out" }, { ratingScore: 1, reviewTitle: "pulls", reviewDescription: "still pulls" }],
  "ds-meta": [
    { adArchiveID: "1", pageName: "חנות א", startDateFormatted: new Date(Date.now() - 90 * 864e5).toISOString(), snapshot: { displayFormat: "VIDEO", body: { text: "x" } }, totalCount: 40 },
    { adArchiveID: "2", pageName: "חנות א", startDateFormatted: new Date(Date.now() - 5 * 864e5).toISOString(), snapshot: { displayFormat: "IMAGE" } },
    { adArchiveID: "3", pageName: "חנות ב", startDateFormatted: new Date(Date.now() - 40 * 864e5).toISOString(), snapshot: { displayFormat: "VIDEO" } },
  ],
};
const calls = [];
let pending = true;
CMP._setFetch(async (url, opts = {}) => {
  const u = new URL(url);
  if (u.hostname !== "api.apify.com") return { status: 404 };
  calls.push({ path: u.pathname, body: opts.body });
  const m = /\/acts\/([^/]+)\/runs$/.exec(u.pathname);
  if (m) return { status: 201, json: { data: { id: { "apify~google-trends-scraper": "r-trends", "junglee~amazon-reviews-scraper": "r-reviews", "apify~facebook-ads-scraper": "r-meta" }[m[1]] || "r-x" } } };
  const r = /\/actor-runs\/r-(\w+)$/.exec(u.pathname);
  if (r) return { status: 200, json: { data: { status: r[1] === "trends" && pending ? "RUNNING" : r[1] === "x" ? "FAILED" : "SUCCEEDED", defaultDatasetId: `ds-${r[1]}` } } };
  const d = /\/datasets\/(ds-\w+)\/items$/.exec(u.pathname);
  if (d) return { status: 200, json: DATA[d[1]] || [] };
  return { status: 404 };
});

test("without Apify the sources say so and a run refuses politely", async () => {
  delete process.env.APIFY_TOKEN;
  const d = await tool("research_sources", {});
  assert.equal(d.apify, false);
  assert.ok(d.sources.find((s) => s.key === "trends" && s.on === false));
  assert.ok(d.manual.find((s) => s.key === "minea"));
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה" } });
  assert.equal(r.ok, false);
  assert.match(r.error, /APIFY_TOKEN/);
});

test("Google Trends: starts, stays running, then summarises terms, year change and related searches", async () => {
  process.env.APIFY_TOKEN = "t";
  const pd = await tool("save_record", { type: "product", fields: { name: "ערכת הליכה" } });
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים", range: "today 5-y" }, product: pd.id });
  assert.equal(r.ok, true);
  assert.match(r.id, /^RS-\d{3}$/);
  const startCall = calls.find((c) => /google-trends-scraper\/runs/.test(c.path));
  assert.deepEqual(startCall.body.searchTerms, ["רתמה לכלב,אילוף כלבים"]);
  assert.equal(startCall.body.geo, "IL");
  assert.equal((await tool("research_poll", { id: r.id })).status, "running");
  pending = false;
  const p = await tool("research_poll", { id: r.id });
  assert.equal(p.status, "done");
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.product, pd.id);
  assert.equal(rec.data.terms[0].term, "רתמה לכלב");
  assert.ok(rec.data.terms[0].yoy > 30, `yoy ${rec.data.terms[0].yoy}`);
  assert.match(rec.summary, /חיפושים קשורים: רתמה לכלב קטן/);
  assert.match(rec.headline, /רתמה לכלב מוביל/);
  const rel = await app({ op: "tool", name: "get_record", args: { type: "product", id: pd.id } });
  assert.equal(rel.status, 200);
});

test("Amazon reviews: counts and star spread without keeping any review text", async () => {
  const r = await tool("research_run", { source: "amazon_reviews", params: { url: "https://www.amazon.com/dp/B000" } });
  await tool("research_poll", { id: r.id });
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.status, "done");
  assert.equal(rec.data.count, 3);
  assert.equal(rec.data.avg, 2.7);
  assert.doesNotMatch(JSON.stringify(rec), /slipped|still pulls|fits well/);
  assert.match(rec.summary, /מדגם קטן/);
});

test("Meta Ad Library by keyword: advertisers, ages, formats, never the wording", async () => {
  const r = await tool("research_run", { source: "meta_ads", params: { q: "רתמה לכלב" } });
  assert.ok(calls.some((c) => /facebook-ads-scraper\/runs/.test(c.path) && /search_type=keyword_unordered.*country=IL|country=IL.*q=/.test(c.body.startUrls[0].url)));
  const p = await tool("research_poll", { id: r.id });
  assert.equal(p.status, "done");
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.total, 40);
  assert.equal(rec.data.advertisers[0][0], "חנות א");
  assert.equal(rec.data.running_30d, 2);
  assert.equal(rec.data.new_30d, 1);
});

test("a failed run is marked failed; the clock collects open runs", async () => {
  const r = await RS.start({ source: "traffic", params: { domain: "https://www.shop.example/x" } }, "app");
  assert.ok(calls.some((c) => c.body && Array.isArray(c.body.websites) && c.body.websites[0] === "shop.example"));
  const out = await RS.collect("app");
  assert.ok(out.find((x) => x.id === r.id && x.status === "failed"));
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
  assert.match(RS.tiktokTrendsSum([{ hashtag_name: "dogsoftiktok", video_views: 1200, rank: 1 }]).headline, /#dogsoftiktok/);
  assert.equal(RS.domainOf("https://www.petrix.co.il/a"), "petrix.co.il");
  assert.deepEqual(RS.splitTerms("א, ב\nג"), ["א", "ב", "ג"]);
});
