// Store HQ · research from the server through the free monthly plans (auto.js), on a fake network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
for (const k of ["ANTHROPIC_API_KEY", "KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "SERPAPI_KEY", "VANEFORM_KEY"]) delete process.env[k];

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.SERPAPI_KEY; delete process.env.VANEFORM_KEY; server.close(); });
const tool = async (name, args) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ op: "tool", name, args }) }); const j = await r.json(); if (r.status !== 200) throw new Error(`${name}: ${j.error}`); return j.result; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const AUTO = rq("../api/_lib/auto.js");
const CMP = rq("../api/_lib/competitors.js");
const S = rq("../api/_lib/store.js");

let answer = {};
const calls = [];
AUTO._setFetch(async (url, headers) => {
  const u = new URL(url); calls.push({ u, headers });
  const k = u.hostname === "vaneform.com" ? "visits" : u.searchParams.get("data_type") || u.searchParams.get("engine");
  return answer[k] ? answer[k](u) : { status: 404 };
});
CMP._setFetch(async (url) => (new URL(url).hostname === "tranco-list.eu" ? { status: 200, json: { ranks: [] } } : { status: 403, text: "" }));
const day = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const ad = (o) => ({ page_id: "555", page_name: "Petrix IL", start_date: day(40), display_format: "VIDEO", body: "SECRET AD WORDING", link: "https://www.petrix.co.il/p/1", ...o });
const useKey = (k) => `cfg:freeuse:${k}:${new Date().toISOString().slice(0, 7)}`;

test("without keys nothing changes: trends and meta wait for the browser, no call goes out", async () => {
  const d = await tool("research_sources", {});
  assert.deepEqual(d.sources.map((s) => s.key), ["amazon_reviews", "suggest", "traffic"]);
  assert.ok(d.manual.some((s) => s.key === "trends"));
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב" } })).status, "waiting");
  assert.equal(calls.length, 0);
});

test("with a key Google Trends answers at once, for Israel", async () => {
  process.env.SERPAPI_KEY = "k1";
  const d = await tool("research_sources", {});
  assert.deepEqual(d.sources.map((s) => s.key), ["amazon_reviews", "suggest", "traffic", "trends", "meta_ads", "tiktok_videos"]);
  assert.ok(!d.manual.some((s) => ["trends", "meta_ads"].includes(s.key)));
  answer.TIMESERIES = () => ({ status: 200, json: { interest_over_time: { timeline_data: [400, 380, 20, 5].map((n, i) => ({ timestamp: String(Math.floor(Date.now() / 1000) - n * 86400), values: [{ extracted_value: i < 2 ? 20 : 30 }, { extracted_value: 60 }] })) } } });
  answer.RELATED_QUERIES = () => ({ status: 200, json: { related_queries: { top: [{ query: "רתמה לכלב קטן", extracted_value: 100 }] } } });
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים" } });
  assert.equal(r.status, "done", JSON.stringify(r));
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.terms.find((t) => t.term === "רתמה לכלב").yoy, 50);
  assert.equal(rec.data.related[0].query, "רתמה לכלב קטן");
  const u = calls.find((c) => c.u.searchParams.get("data_type") === "TIMESERIES").u;
  assert.equal(u.searchParams.get("geo"), "IL"); assert.equal(u.searchParams.get("q"), "רתמה לכלב,אילוף כלבים"); assert.equal(u.searchParams.get("date"), "today 5-y");
});

test("Meta ads: counts only, never the wording; no results is an answer, a refused key a failure", async () => {
  answer.meta_ad_library = () => ({ status: 200, json: { search_information: { total_results: 6 }, ads: [ad({}), ad({ page_name: "אחר", page_id: "7", display_format: "IMAGE", start_date: day(3) })] } });
  const r = await tool("research_run", { source: "meta_ads", params: { q: "רתמה לכלב" } });
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.total, 6); assert.equal(rec.data.running_30d, 1);
  assert.ok(!JSON.stringify(rec).includes("SECRET"));
  answer.meta_ad_library = () => ({ status: 200, json: { error: "Meta Ad Library hasn't returned any results for this query." } });
  assert.match((await tool("research_run", { source: "meta_ads", params: { q: "אין כזה" } })).summary, /לא נמצאו מודעות/);
  answer.meta_ad_library = () => ({ status: 401, json: { error: "Invalid API key" } });
  const bad = await tool("research_run", { source: "meta_ads", params: { q: "רתמה" } });
  assert.equal(bad.ok, false); assert.match(bad.error, /SERPAPI_KEY/);
});

test("TikTok videos: views, saves and hashtags, no captions or creators", async () => {
  answer.tiktok_discover = () => ({ status: 200, json: { video_results: [
    { plays: 1000, shares: 10, bookmarks: 10, published_date: `${day(5)}T00:00:00Z`, description: "SECRET CAPTION", author: { username: "someone" }, hashtags: [{ name: "dog" }, { name: "DOG" }] },
    { plays: 5000, shares: 50, bookmarks: 50, published_date: `${day(300)}T00:00:00Z`, hashtags: [{ name: "dog" }] },
    { plays: 9e6, sponsored: true, hashtags: [] }] } });
  const r = await tool("research_run", { source: "tiktok_videos", params: { q: "dog harness!", country: "US" } });
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.data.count, 2); assert.equal(rec.data.new_90d, 1); assert.deepEqual(rec.data.tags, [["dog", 2]]);
  assert.ok(!/SECRET|someone/.test(JSON.stringify(rec)));
  assert.equal(calls.at(-1).u.searchParams.get("q"), "dog harness"); assert.equal(calls.at(-1).u.searchParams.get("gl"), "us");
});

test("visits: an estimate with its month; a search-only estimate or a missing site is not a visit count", async () => {
  process.env.VANEFORM_KEY = "v1";
  answer.visits = () => ({ status: 200, json: { scale: { status: "ready", estimate: "site", visits: 9100, visits_mom_change_pct: -4.6, as_of: "2026-11-30", confidence: "low" } } });
  const r = await tool("research_run", { source: "traffic", params: { domain: "https://www.dogo.co.il/x" } });
  assert.match(r.headline, /9,100 ביקורים בחודש, -5%/); assert.match(r.summary, /ודאות נמוכה/);
  assert.equal(calls.at(-1).headers.Authorization, "Bearer v1"); assert.ok(!calls.at(-1).u.href.includes("v1/domains/www."));
  answer.visits = () => ({ status: 200, json: { scale: { status: "ready", estimate: "search", visits: 50 } } });
  assert.match((await tool("research_run", { source: "traffic", params: { domain: "small.co.il" } })).summary, /אין הערכת ביקורים/);
});

test("a competitor's ads and visits are collected even when its site blocks us, and only its own ads count", async () => {
  answer.meta_ad_library = () => ({ status: 200, json: { ads: [ad({}), ad({ page_name: "Other", page_id: "9", link: "https://notpetrix.co.il/x" })], search_information: { total_results: 2 } } });
  answer.visits = () => ({ status: 200, json: { scale: { status: "ready", estimate: "site", visits: 4000, as_of: "2026-11-30", confidence: "medium" } } });
  const c = await tool("save_record", { type: "competitor", fields: { name: "Petrix", url: "https://petrix.co.il", status: "direct" } });
  await tool("competitor_check", { id: c.id });
  let r = await tool("get_record", { type: "competitor", id: c.id });
  assert.equal(r.ads_active, 1); assert.equal(r.ads_longest_days, 40); assert.equal(r.fb_page, "555"); assert.equal(r.traffic_visits, 4000); assert.match(r.traffic_source, /Vaneform, 11.2026/);
  assert.ok(!JSON.stringify(r).includes("SECRET"));
  const before = calls.length;
  await tool("competitor_check", { id: c.id });
  assert.equal(calls.length, before, "nothing is asked again before it is due");
  assert.equal(await CMP.intelTask(false), null);
});

test("a search that finds none of its ads never says the competitor stopped advertising", async () => {
  answer.meta_ad_library = () => ({ status: 200, json: { ads: [] } });
  const c = await tool("save_record", { type: "competitor", fields: { name: "Quiet", url: "https://quiet.co.il", status: "direct", ads_active: 25 } });
  await tool("competitor_check", { id: c.id });
  const r = await tool("get_record", { type: "competitor", id: c.id });
  assert.equal(r.ads_active, 25); assert.match(r.intel_status, /לא הוכחה שאין/);
});

test("the free ceiling holds: past it no call goes out", async () => {
  await S.cmd("SET", useKey("serp"), String(AUTO.LIMITS.serp));
  const before = calls.length;
  const r = await tool("research_run", { source: "meta_ads", params: { q: "עוד" } });
  assert.equal(r.ok, false); assert.match(r.error, /נגמרה המכסה החינמית/); assert.equal(calls.length, before);
});
