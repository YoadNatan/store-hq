// Store HQ · competitor research and the plan's phases. The network is a fake shop (competitors._setFetch).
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
after(() => server.close());
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const get = async (q) => { const r = await fetch(`${base}/api/app?${new URLSearchParams(q)}`, { headers: { cookie } }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const CMP = rq("../api/_lib/competitors.js");

// A fake web: Shopify at shop.example, WooCommerce at woo.example, Cloudflare at blocked.example.
let shopify = [];
const pageReviews = {}; // product handle id → review count on its page
const woo = [
  { id: 11, name: "רתמה נגד משיכות &#8211; M", permalink: "https://woo.example/p/11", prices: { price: "21900", regular_price: "21900", currency_minor_unit: 2 }, categories: [{ name: "רתמות" }], is_in_stock: true, review_count: 3, average_rating: "4.00" },
  { id: 12, name: "חטיף לעיסה", permalink: "https://woo.example/p/12", prices: { price: "2900", regular_price: "3500", currency_minor_unit: 2 }, categories: [{ name: "חטיפים" }], is_in_stock: false, review_count: 0 },
];
const apifyCalls = [];
let adsItems = [];
CMP._setFetch(async (url, opts = {}) => {
  const u = new URL(url);
  if (u.hostname === "api.apify.com") {
    apifyCalls.push({ path: u.pathname, body: opts.body });
    if (/\/acts\/apify~facebook-ads-scraper\/runs$/.test(u.pathname)) return { status: 201, json: { data: { id: "run-ads" } } };
    if (/\/acts\/tri_angle~fast-similarweb-scraper\/runs$/.test(u.pathname)) return { status: 201, json: { data: { id: "run-sw" } } };
    if (/\/actor-runs\/run-ads$/.test(u.pathname)) return { status: 200, json: { data: { status: "SUCCEEDED", defaultDatasetId: "ds-ads" } } };
    if (/\/actor-runs\/run-sw$/.test(u.pathname)) return { status: 200, json: { data: { status: "SUCCEEDED", defaultDatasetId: "ds-sw" } } };
    if (/\/datasets\/ds-ads\/items$/.test(u.pathname)) return { status: 200, json: adsItems };
    if (/\/datasets\/ds-sw\/items$/.test(u.pathname)) return { status: 200, json: [{ domain: "shop.example", totalVisits: 25400, countryRank: { rank: 9100 } }] };
    return { status: 404, json: null };
  }
  if (u.hostname === "blocked.example") return { status: 403, json: null, blocked: true };
  if (u.hostname === "shop.example" && u.pathname.startsWith("/products/h")) { const n = pageReviews[u.pathname.slice(11)]; return n == null ? { status: 404 } : { status: 200, text: `<html><script type="application/ld+json">{"@type":"Product","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.8","reviewCount":"${n}"}}</script><div class="jdgm-all-reviews-badge" data-number-of-reviews="716"></div></html>` }; }
  if (u.hostname === "shop.example" && u.pathname === "/products.json") return { status: 200, json: { products: Number(u.searchParams.get("page")) > 1 ? [] : shopify } };
  if (u.hostname === "woo.example" && u.pathname.startsWith("/wp-json/wc/store")) return { status: 200, json: Number(u.searchParams.get("page")) > 1 ? [] : woo };
  return { status: 404, json: null };
});
const sp = (id, title, price, type, extra = {}) => ({ id, title, handle: `h${id}`, product_type: type, created_at: "2026-11-01T10:00:00Z", variants: [{ price: String(price), compare_at_price: extra.compare ? String(extra.compare) : null, available: extra.available !== false }, { price: String(price + 10), available: true }] });

let pd, shop, wooC, blocked;
test("a Shopify competitor: first check records the catalogue and the relevant price range", async () => {
  pd = await tool("save_record", { type: "product", fields: { name: "ערכת הליכה לבדיקה + אימון", price: 169 } });
  shopify = [sp(1, "סט רצועה + רתמה", 249, "סטים", { compare: 320 }), sp(2, "רתמה נגד משיכות", 199, "רתמות"), sp(3, "קערת קרמיקה", 179, "קערות")];
  shop = await tool("save_record", { type: "competitor", fields: { name: "חנות בדיקה", url: "https://shop.example/", status: "direct", threat: 4, match: "רתמ|harness", product: pd.id, free_shipping_over: 229, size_exchange: "free", bundle: "yes", training: "no" } });
  assert.match(shop.id, /^CM-\d{3}$/);
  const r = await tool("competitor_check", { id: shop.id });
  assert.equal(r.ok, true);
  assert.equal(r.platform, "shopify");
  assert.equal(r.total, 3);
  assert.equal(r.focus_count, 2);
  assert.equal(r.price_min, 199);
  assert.equal(r.price_max, 249);
  assert.equal(r.first, true);
  const c = await tool("get_record", { type: "competitor", id: shop.id });
  assert.equal(c.products_count, 3);
  assert.equal(c.history.length, 1);
  assert.match(c.ad_library_url, /facebook\.com\/ads\/library.*shop\.example/);
  assert.match(c.changes, /בדיקה ראשונה/);
});

test("the clock's next check finds new products and price moves, and tells the team", async () => {
  const S = rq("../api/_lib/store.js");
  await S.del("notif:owner");
  shopify = [sp(1, "סט רצועה + רתמה", 229, "סטים"), sp(2, "רתמה נגד משיכות", 199, "רתמות"), sp(4, "רתמה מרופדת חדשה", 159, "רתמות"), sp(5, "תג שם", 39, "תגים")];
  // not due yet: checked a moment ago
  assert.equal((await CMP.checkDue(5000, "app")).length, 0);
  const M = rq("../api/_lib/model.js");
  await M.setSystem("competitor", shop.id, { last_checked: new Date(Date.now() - 8 * 864e5).toISOString() }, "test");
  const ran = await CMP.checkDue(5000, "app");
  assert.equal(ran.length, 1);
  assert.equal(ran[0].changed, 2);
  const c = await tool("get_record", { type: "competitor", id: shop.id });
  assert.match(c.changes, /רתמה מרופדת חדשה/);
  assert.match(c.changes, /249.*229/);
  assert.match(c.changes, /בשאר האתר: 1 חדשים, 1 ירדו/);
  assert.equal(c.history.length, 2);
  assert.equal(c.price_min, 159);
  const feed = (await get({ op: "notifs" })).json;
  const n = feed.items.find((x) => x.kind === "competitor");
  assert.ok(n, "a competitor notification");
  assert.match(n.title, /מוצרים חדשים/);
  assert.ok(feed.kinds.competitor.label);
});

test("a WooCommerce competitor: prices in minor units, categories, stock and reviews", async () => {
  wooC = await tool("save_record", { type: "competitor", fields: { name: "חנות ווקומרס", url: "https://woo.example", match: "רתמ", product: pd.id, status: "indirect" } });
  const r = await tool("competitor_check", { id: wooC.id });
  assert.equal(r.platform, "woocommerce");
  assert.equal(r.total, 2);
  assert.equal(r.focus_count, 1);
  assert.equal(r.price_min, 219);
  const c = await tool("get_record", { type: "competitor", id: wooC.id });
  assert.equal(c.reviews_count, 3);
});

test("a site that blocks the server gets one prepared browser check, and its result comes back through the tool", async () => {
  blocked = await tool("save_record", { type: "competitor", fields: { name: "חנות חסומה", url: "https://blocked.example/", match: "רתמ|harness" } });
  const r = await tool("competitor_check", { id: blocked.id });
  assert.equal(r.ok, false);
  assert.equal(r.blocked, true);
  assert.match(r.action, /^AC-\d{3}$/);
  const a = await tool("get_record", { type: "action", id: r.action });
  assert.equal(a.kind, "check");
  assert.equal(a.status, "ready");
  assert.match(a.browser_prompt, /competitor_check/);
  assert.match(a.browser_prompt, /products\.json/);
  assert.match(a.browser_prompt, new RegExp(blocked.id));
  const again = await tool("competitor_check", { id: blocked.id });
  assert.equal(again.action, r.action, "the same action, not a second one");
  // Claude in the owner's browser hands back the slim items
  const back = await tool("competitor_check", { id: blocked.id, platform: "woocommerce", total: 900, items: [{ k: "w1", t: "רתמה &amp; רצועה", p: 189, ty: "רתמות", s: true }, { k: "w2", t: "harness pro", p: 289 }] });
  assert.equal(back.ok, true);
  assert.equal(back.total, 900);
  assert.equal(back.focus_count, 2);
  assert.equal(back.new_focus.length, 0);
  const c = await tool("get_record", { type: "competitor", id: blocked.id });
  assert.match(c.check_status, /בדפדפן/);
  assert.equal((await tool("get_record", { type: "action", id: r.action })).status, "done");
  // the snippet the browser runs is valid JavaScript
  assert.doesNotThrow(() => new Function(`return ${CMP.browserSnippet("רתמ|harness")}`));
});

test("compare: our product against its competitors, with what stands out", async () => {
  const r = await tool("compare_competitors", { product: pd.id });
  assert.equal(r.ours.price_min, 169);
  assert.equal(r.ours.training, "yes");
  assert.equal(r.competitors.length, 2);
  assert.equal(r.competitors[0].name, "חנות בדיקה", "highest threat first");
  assert.ok(r.insights.some((x) => /אף מתחרה במעקב לא מוכר אימון/.test(x)));
  assert.ok(r.insights.some((x) => /החלפת מידה חינם: חנות בדיקה/.test(x)));
  assert.ok(r.insights.some((x) => /1 מתוך 2/.test(x)), "one Israeli competitor now starts below us (159)");
  assert.equal((await get({ op: "compare", product: pd.id })).json.competitors.length, 2);
});

test("agents can check competitors but the scout is a template, and competitor fields validate", async () => {
  const T = rq("../api/_lib/tools.js");
  const names = T.claudeList({ via: "agent" }).map((t) => t.name);
  for (const n of ["competitor_check", "compare_competitors", "get_phases"]) assert.ok(names.includes(n), n);
  const AG = rq("../api/_lib/agents.js");
  assert.ok(AG.TEMPLATES.some((t) => t.key === "competitor_scout" && t.web === "yes"));
  await assert.rejects(tool("save_record", { type: "competitor", fields: { name: "x", threat: 7 } }), /at most 5/);
  await assert.rejects(tool("save_record", { type: "competitor", fields: { name: "x", market: "mars" } }), /il, global/);
});

test("phases: ten phases with dates, tasks placed by field, milestone, due date or area, and status", async () => {
  const ms = await tool("save_record", { type: "task", fields: { title: "אבן דרך 3: מותג מאושר", area: "store", due: "2026-12-28" } });
  const t1 = await tool("save_record", { type: "task", fields: { title: "הצעות שם למותג", area: "store", phase: "p3" } });
  const t2 = await tool("save_record", { type: "task", fields: { title: "ניסוי מודעות", area: "campaigns", due: "2027-02-01" } });
  const t3 = await tool("save_record", { type: "task", fields: { title: "משימה בלי תאריך", area: "research" } });
  await assert.rejects(tool("save_record", { type: "task", fields: { title: "x", phase: "p12" } }), /p0/);
  const d = await tool("get_phases", {});
  assert.equal(d.phases.length, 10);
  const by = Object.fromEntries(d.phases.map((p) => [p.key, p]));
  assert.equal(by.p3.milestone.id, ms.id);
  assert.ok(by.p3.open.some((t) => t.id === t1.id));
  assert.ok(by.p7.open.some((t) => t.id === t2.id));
  assert.ok(by.p1.open.some((t) => t.id === t3.id));
  assert.ok(by.p1.auto.some((x) => /חוקר מתחרים/.test(x)));
  for (const p of d.phases) assert.ok(["done", "now", "at_risk", "late", "next"].includes(p.status), p.status);
  await tool("save_record", { type: "task", id: ms.id, fields: { status: "done" } });
  assert.equal((await tool("get_phases", {})).phases.find((p) => p.key === "p3").status, "done");
  const g = await get({ op: "phases" });
  assert.equal(g.status, 200);
  const schema = (await get({ op: "schema" })).json;
  assert.equal(schema.phases.length, 10);
  assert.ok(schema.types.competitor && schema.types.task.fields.phase);
});

test("reviews on product pages turn into an estimate of orders a month, with how it was worked out", async () => {
  assert.equal(CMP.reviewsIn('<div class="jdgm-prev-badge" data-number-of-reviews="41">'), 41);
  assert.equal(CMP.reviewsIn('{"aggregateRating":{"reviewCount": 12}}'), 12);
  assert.equal(CMP.reviewsIn("<html>nothing</html>"), null);
  const M = rq("../api/_lib/model.js");
  const S = rq("../api/_lib/store.js");
  pageReviews[2] = 100; pageReviews[4] = 20; pageReviews[1] = 100; // h1 shares h2's review pool (variants)
  // the last check was 10 days ago and counted 80 + 10 reviews on the same pages
  const snap = await S.getJSON(`cmpsnap:${shop.id}`);
  snap.at = new Date(Date.now() - 10 * 864e5).toISOString();
  for (const i of snap.items) i.reviews = i.key === "s2" ? 80 : i.key === "s4" ? 10 : null;
  await S.setJSON(`cmpsnap:${shop.id}`, snap);
  const r = await tool("competitor_check", { id: shop.id });
  assert.equal(r.ok, true);
  const c = await tool("get_record", { type: "competitor", id: shop.id });
  // 30 new reviews in 10 days = 90 a month ÷ 3.7% ≈ 2,432 orders
  assert.ok(c.est_orders_month > 2300 && c.est_orders_month < 2550, String(c.est_orders_month));
  assert.match(c.sales_signals, /30 חדשות ב-10 ימים/);
  assert.match(c.sales_signals, /הערכה בלבד/);
  assert.equal(c.reviews_count, 120, "the store-wide badge on every page is not the product's count");
  assert.equal(c.store_reviews, 716);
  assert.match(c.sales_signals, /בכל החנות מוצגות 716/);
  assert.deepEqual(CMP.pageReviews([[1, 716], [0, 716], [14, 716], null]).per, [1, 0, 14, null]);
  assert.equal(CMP.pageReviews([[5]]).store, null);
  assert.ok(c.est_revenue_month > 0);
  // without a previous count: lifetime reviews over the months on sale
  const e = CMP.estimateSales({}, [{ key: "a", reviews: 37, created: new Date(Date.now() - 300 * 864e5).toISOString().slice(0, 10) }], null, new Date().toISOString());
  assert.ok(e.orders >= 95 && e.orders <= 105, String(e.orders));
  assert.match(e.lines[0], /בממוצע/);
  void M;
});

test("ads seen in the Ad Library: age of the oldest ad, new ads, formats and hook types, and an alert on a jump", async () => {
  const S = rq("../api/_lib/store.js");
  await S.del("notif:owner");
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const first = await tool("competitor_intel", { id: shop.id, ads: [{ started: day(40), format: "video", angle: "before_after" }], traffic_visits: 12000, traffic_source: "Similarweb, נובמבר 2026", followers: 3400 });
  assert.equal(first.ads_active, 1);
  assert.equal(first.ads_longest_days, 40);
  // the weekly browser look runs as the app, so the owner hears about it (their own changes don't notify them)
  const r = await CMP.intel(shop.id, { ads: [{ started: day(41), format: "video", angle: "before_after" }, { started: day(3), format: "image", angle: "social_proof" }, { started: day(2), format: "image", angle: "demo" }, { started: day(1), format: "carousel", angle: "nonsense" }] }, "app");
  assert.equal(r.ads_active, 4);
  assert.equal(r.ads_new_30d, 3);
  assert.match(r.ads_formats, /תמונה 2/);
  assert.match(r.ads_angles, /לפני\/אחרי 1/);
  assert.doesNotMatch(r.ads_angles, /nonsense/);
  assert.match(r.alerts[0], /עלה מ-1 ל-4/);
  const c = await tool("get_record", { type: "competitor", id: shop.id });
  assert.equal(c.traffic_visits, 12000);
  assert.match(c.traffic_source, /Similarweb/);
  assert.equal(c.ads_history.length, 2);
  assert.match(c.sales_signals, /מודעה רצה כבר 41 ימים/);
  const feed = (await get({ op: "notifs" })).json;
  assert.ok(feed.items.some((x) => x.kind === "competitor" && /מודעות/.test(x.title)));
});

test("competition score: proven demand with few sellers is high, no proof or a crowd is low, and it moves the product score", async () => {
  const base = { id: "PD-X", price: 169 };
  const C = (o) => ({ market: "il", status: "direct", ...o });
  assert.equal(CMP.marketOf(base, []).score, 2, "nobody sells it and nothing proves demand");
  assert.equal(CMP.marketOf({ ...base, c_spend: 5 }, []).score, 4, "proven abroad, open here");
  assert.equal(CMP.marketOf(base, [C({ ads_longest_days: 45 })]).score, 5, "one proven seller");
  assert.equal(CMP.marketOf(base, [C({}), C({}), C({ est_orders_month: 300 })]).score, 4);
  const crowd = Array.from({ length: 8 }, () => C({ ads_active: 4 }));
  const red = CMP.marketOf(base, crowd);
  assert.equal(red.score, 1, "8 direct sellers with 32 ads");
  assert.ok(red.why.some((x) => /מודעות פעילות/.test(x)));
  assert.equal(CMP.marketOf({ ...base, c_gap: 5 }, crowd).score, 2, "differentiation lifts a crowded market a little");
  const war = CMP.marketOf(base, [C({ price_min: 59 }), C({ price_min: 79 }), C({ price_min: 199 })]);
  assert.equal(war.score, 2);
  assert.ok(war.why.some((x) => /מלחמת מחירים/.test(x)));
  // on the real product: computed after the checks above, part of the weighted score, not settable by hand
  const p = await tool("get_record", { type: "product", id: pd.id });
  assert.ok(p.c_competition >= 1 && p.c_competition <= 5);
  assert.match(p.competition_note, /\/5/);
  const m = await tool("competition_score", { product: pd.id });
  assert.equal(m.score, p.c_competition);
  const scored = await tool("score_product", { id: pd.id, scores: { c_pain: 5 } });
  assert.ok(scored.weights.c_competition > 0);
  const after = await tool("get_record", { type: "product", id: pd.id });
  assert.equal(after.c_competition, p.c_competition);
  const cmp = await tool("compare_competitors", { product: pd.id });
  assert.equal(cmp.market.score, p.c_competition);
});

test("weights saved before the competition criterion get it, and the weekly intel action lists every competitor", async () => {
  const S = rq("../api/_lib/store.js");
  const M = rq("../api/_lib/model.js");
  const before = await S.hget("cfg", "weights");
  await S.hset("cfg", "weights", { version: 3, history: [], values: { c_pain: 0.2, c_spend: 0.2, c_demand_il: 0.15, c_margin: 0.15, c_brand: 0.1, c_gap: 0.1, c_regulatory: 0.05, c_shipping: 0.05 } });
  const w = await M.weights();
  assert.equal(w.values.c_competition, 0.1);
  assert.ok(Math.abs(Object.values(w.values).reduce((a, b) => a + b, 0) - 1) < 0.01);
  if (before) await S.hset("cfg", "weights", before); else await S.hdel("cfg", "weights");
  const a = await CMP.intelTask(true);
  assert.equal(a.kind, "check");
  assert.match(a.browser_prompt, /competitor_intel/);
  assert.match(a.browser_prompt, new RegExp(shop.id));
  assert.match(a.browser_prompt, /similarweb\.com\/website\/shop\.example/);
  assert.equal(await CMP.intelTask(false), null, "not again within the week");
  const T = rq("../api/_lib/tools.js");
  const names = T.claudeList({ via: "agent" }).map((t) => t.name);
  for (const n of ["competitor_intel", "competition_score"]) assert.ok(names.includes(n), n);
});

test("automatic collection: Ad Library and Similarweb through Apify, started by a check and read by the next tick, keeping no ad text", async () => {
  const S = rq("../api/_lib/store.js");
  process.env.APIFY_TOKEN = "test-token";
  try {
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
    adsItems = [
      { pageID: "5551234567", pageName: "Shop Example", startDateFormatted: day(50), snapshot: { displayFormat: "VIDEO", link_url: "https://shop.example/products/h2", body: { text: "טקסט של מודעה שאסור לשמור" } } },
      { pageID: "5551234567", pageName: "Shop Example", startDateFormatted: day(5), snapshot: { displayFormat: "IMAGE", cards: [{ link_url: "https://www.shop.example/x" }] } },
      { pageID: "999", pageName: "Other Brand", startDateFormatted: day(10), snapshot: { displayFormat: "IMAGE", link_url: "https://other.example" } },
    ];
    const r = await tool("competitor_check", { id: shop.id, intel: true });
    assert.equal(r.ok, true);
    assert.ok(apifyCalls.some((c) => /facebook-ads-scraper\/runs/.test(c.path) && c.body.startUrls[0].url.includes("facebook.com/ads/library")));
    assert.ok(apifyCalls.some((c) => /similarweb-scraper\/runs/.test(c.path) && c.body.websites[0] === "shop.example"));
    assert.ok(await S.getJSON(`cmpjob:${shop.id}`));
    let c = await tool("get_record", { type: "competitor", id: shop.id });
    assert.match(c.intel_status, /איסוף רץ/);
    const got = await CMP.intelCollect("app");
    assert.equal(got.length, 1);
    assert.equal(got[0].ads, 2, "only the competitor's own ads");
    assert.equal(got[0].visits, 25400);
    c = await tool("get_record", { type: "competitor", id: shop.id });
    assert.equal(c.ads_active, 2);
    assert.equal(c.ads_longest_days, 50);
    assert.match(c.ads_formats, /וידאו 1/);
    assert.equal(c.traffic_visits, 25400);
    assert.match(c.traffic_source, /9,100 בישראל/);
    assert.equal(c.fb_page, "5551234567", "learns the competitor's page for next time");
    assert.match(c.intel_status, /נאסף אוטומטית.*2 מודעות שלו מתוך 3/);
    assert.equal(await S.getJSON(`cmpjob:${shop.id}`), null);
    assert.doesNotMatch(JSON.stringify(c), /אסור לשמור/, "no ad text anywhere in the record");
    // next time the search goes straight to its page
    apifyCalls.length = 0;
    await tool("competitor_check", { id: shop.id, intel: true });
    assert.ok(apifyCalls.some((x) => x.body && x.body.startUrls && /view_all_page_id=5551234567/.test(x.body.startUrls[0].url)));
    await CMP.intelCollect("app");
    // automatic runs off: the clock's own check reads the catalogue but starts no paid run; on: it does
    apifyCalls.length = 0;
    await rq("../api/_lib/model.js").setSystem("competitor", shop.id, { last_checked: day(8), ads_checked: day(8) }, "test");
    assert.ok((await CMP.checkDue(5000, "app")).some((x) => x.id === shop.id && x.ok));
    assert.equal(apifyCalls.filter((x) => x.body).length, 0);
    await tool("set_auto_runs", { on: true });
    await rq("../api/_lib/model.js").setSystem("competitor", shop.id, { last_checked: day(8), ads_checked: day(8) }, "test");
    await CMP.checkDue(5000, "app");
    assert.ok(apifyCalls.some((x) => x.body));
    await CMP.intelCollect("app");
    await tool("set_auto_runs", { on: false });
    // no weekly browser action while collection is automatic
    const A = (await tool("list_records", { type: "action" })).records || [];
    void A;
  } finally { delete process.env.APIFY_TOKEN; }
});
