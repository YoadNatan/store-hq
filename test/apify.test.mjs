// Store HQ · Apify first, the backup when its month runs out (apify.js), on a fake network.
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
for (const k of ["ANTHROPIC_API_KEY", "KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "SERPAPI_KEY", "VANEFORM_KEY", "APIFY_TOKEN"]) delete process.env[k];

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.APIFY_TOKEN; delete process.env.SERPAPI_KEY; server.close(); });
const tool = async (name, args) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ op: "tool", name, args }) }); const j = await r.json(); if (r.status !== 200) throw new Error(`${name}: ${j.error}`); return j.result; };
const get = (type, id) => tool("get_record", { type, id });
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const APIFY = rq("../api/_lib/apify.js"), AUTO = rq("../api/_lib/auto.js"), CMP = rq("../api/_lib/competitors.js"), RS = rq("../api/_lib/research.js"), S = rq("../api/_lib/store.js");

const iso = (d) => new Date(Date.now() - d * 864e5).toISOString();
const ad = (o = {}, snap = {}) => ({ adArchiveID: "1", pageID: 555, pageName: "Petrix IL", startDateFormatted: iso(40), snapshot: { displayFormat: "VIDEO", body: { text: "SECRET AD WORDING" }, link_url: "https://www.petrix.co.il/p/1", ...snap }, ...o });
let used, refuse, state, items, starts;
const fake = async (url, body) => {
  const p = new URL(url).pathname.replace("/v2/", "");
  if (p === "users/me/limits") return { status: 200, json: { data: { monthlyUsageCycle: { endAt: "2027-01-04T23:59:59.999Z" }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: used } } } };
  let m = /^acts\/[^~]+~(.+)\/runs$/.exec(p);
  if (m) { starts.push({ actor: m[1], body }); return refuse ? { status: 402, json: { error: {} } } : { status: 201, json: { data: { id: m[1] } } }; }
  m = /^actor-runs\/(.+)$/.exec(p);
  if (m) return { status: 200, json: { data: { status: state, defaultDatasetId: m[1] } } };
  m = /^datasets\/(.+)\/items$/.exec(p);
  return { status: 200, json: items[m[1]] || [] };
};
beforeEach(async () => {
  process.env.APIFY_TOKEN = "t"; delete process.env.SERPAPI_KEY;
  used = 1; refuse = false; state = "SUCCEEDED"; items = {}; starts = [];
  APIFY._setFetch(fake);
  for (const k of ["trends", "meta_ads", "tiktok_ads", "tiktok_trends", "traffic"]) await S.del(`apifybad:${k}`);
});
CMP._setFetch(async (url) => (new URL(url).hostname === "tranco-list.eu" ? { status: 200, json: { ranks: [] } } : { status: 403, text: "" }));

test("Google Trends runs at Apify, stays running, then is summarised", async () => {
  const d = await tool("research_sources", {});
  assert.ok(d.sources.some((s) => s.key === "trends")); assert.deepEqual(d.manual.map((s) => s.key), ["minea", "kalodata"]);
  assert.equal(d.apify.left, 4); assert.equal(d.apify.renews, "2027-01-05");
  state = "RUNNING";
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים" } });
  assert.equal(r.status, "running"); assert.deepEqual(starts[0].body.searchTerms, ["רתמה לכלב,אילוף כלבים"]); assert.equal(starts[0].body.geo, "IL");
  assert.equal((await tool("research_poll", { id: r.id })).status, "running");
  state = "SUCCEEDED";
  items["google-trends-scraper"] = [{ searchTerm: "רתמה לכלב,אילוף כלבים", interestOverTime_timelineData: [400, 380, 20, 5].map((n, i) => ({ time: String(Math.floor(Date.now() / 1000) - n * 86400), value: [i < 2 ? 20 : 30, 60] })) }];
  assert.equal((await tool("research_poll", { id: r.id })).status, "done");
  assert.equal((await get("research", r.id)).data.terms.find((t) => t.term === "רתמה לכלב").yoy, 50);
});

test("the clock collects a run nobody is watching; ad wording is never kept", async () => {
  items["facebook-ads-scraper"] = [ad({ totalCount: 40 }), ad({ pageName: "אחר", startDateFormatted: iso(3) }, { displayFormat: "IMAGE" })];
  const r = await tool("research_run", { source: "meta_ads", params: { q: "רתמה לכלב" } });
  await RS.collect("app");
  const rec = await get("research", r.id);
  assert.equal(rec.status, "done"); assert.equal(rec.data.total, 40); assert.equal(rec.data.running_30d, 1); assert.equal(rec.data.new_30d, 1);
  assert.ok(!JSON.stringify(rec).includes("SECRET"));
});

test("TikTok and visits keep their old answers", async () => {
  items["tiktok-creative-center-top-ads"] = [{ ad_title: "SECRET", ctr: 0.021, like: 100 }, { ad_title: "SECRET", ctr: 0.021, like: 300 }];
  items["tiktok-trends"] = [{ hashtag_name: "dogs", video_views: 5000, rank: 1, rank_diff_type: 1 }];
  items["fast-similarweb-scraper"] = [{ estimatedMonthlyVisits: { "2026-10-01": 8000, "2026-11-01": 9100 }, countryRank: { rank: 1234 } }];
  const done = async (source, params) => { const r = await tool("research_run", { source, params }); await tool("research_poll", { id: r.id }); return get("research", r.id); };
  const ads = await done("tiktok_ads", {});
  assert.equal(ads.data.ctr_median, 2.1); assert.ok(!JSON.stringify(ads).includes("SECRET"));
  assert.deepEqual((await done("tiktok_trends", {})).data.top[0], { tag: "dogs", views: 5000, posts: null, rank: 1, up: true });
  const t = await done("traffic", { domain: "https://dogo.co.il/" });
  assert.match(t.headline, /9,100 ביקורים/); assert.equal(t.data.crank, 1234); assert.match(t.summary, /Similarweb/);
});

test("when the month is used up nothing starts at Apify and the backup answers", async () => {
  used = 5.01; APIFY._setFetch(fake);
  const d = await tool("research_sources", {});
  assert.ok(d.manual.some((s) => s.key === "trends")); assert.match(d.auto.find((x) => /^Apify/.test(x.name)).how, /מתחדש ב-05\.01\.2027/);
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "רתמה" } })).status, "waiting");
  assert.equal((await tool("research_run", { source: "traffic", params: { domain: "a.co.il" } })).status, "done");
  process.env.SERPAPI_KEY = "k";
  AUTO._setFetch(async () => ({ status: 200, json: { ads: [], search_information: { total_results: 0 } } }));
  assert.equal((await tool("research_run", { source: "meta_ads", params: { q: "רתמה" } })).status, "done");
  assert.equal(starts.length, 0);
});

test("a refused start moves to the backup at once and that source rests for a day", async () => {
  refuse = true;
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "אחד" } })).status, "waiting");
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "שניים" } })).status, "waiting");
  assert.equal(starts.length, 1);
});

test("a run that breaks in the middle is answered by the server's backup, or says what to do", async () => {
  state = "ABORTED";
  const a = await tool("research_run", { source: "traffic", params: { domain: "b.co.il" } });
  assert.equal((await tool("research_poll", { id: a.id })).status, "done");
  const b = await tool("research_run", { source: "trends", params: { terms: "רתמה" } });
  assert.equal((await tool("research_poll", { id: b.id })).status, "failed");
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "רתמה" } })).status, "waiting");
});

test("agents leave the reserve for people", async () => {
  used = 3.6; APIFY._setFetch(fake);
  assert.equal(await APIFY.can("trends", 0.05, true), false);
  assert.equal(await APIFY.can("trends", 0.05, false), true);
});

test("a competitor's ads and visits: started by a person's check, read later, only its own ads count", async () => {
  const c = await tool("save_record", { type: "competitor", fields: { name: "Petrix", url: "https://petrix.co.il", status: "direct" } });
  state = "RUNNING";
  await tool("competitor_check", { id: c.id });
  assert.deepEqual(starts.map((s) => s.actor), ["facebook-ads-scraper", "fast-similarweb-scraper"]);
  await tool("competitor_check", { id: c.id });
  assert.equal(starts.length, 2, "a run already open isn't started again");
  state = "SUCCEEDED";
  items["facebook-ads-scraper"] = [ad(), ad({ pageID: 9, pageName: "Other" }, { link_url: "https://other.co.il" })];
  items["fast-similarweb-scraper"] = [{ totalVisits: 4000 }];
  await CMP.checkDue(1000, "app");
  const r = await get("competitor", c.id);
  assert.equal(r.ads_active, 1); assert.equal(r.fb_page, "555"); assert.equal(r.traffic_visits, 4000); assert.match(r.traffic_source, /Similarweb/);
  assert.ok(!JSON.stringify(r).includes("SECRET"));
  assert.equal(await CMP.intelTask(false), null, "no weekly browser check while Apify is connected");
});

test("with automatic runs off the clock starts nothing at Apify", async () => {
  await tool("save_record", { type: "competitor", fields: { name: "New", url: "https://new.co.il", status: "direct" } });
  await CMP.checkDue(5000, "app");
  assert.equal(starts.length, 0);
});
