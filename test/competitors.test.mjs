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
const woo = [
  { id: 11, name: "רתמה נגד משיכות &#8211; M", permalink: "https://woo.example/p/11", prices: { price: "21900", regular_price: "21900", currency_minor_unit: 2 }, categories: [{ name: "רתמות" }], is_in_stock: true, review_count: 3, average_rating: "4.00" },
  { id: 12, name: "חטיף לעיסה", permalink: "https://woo.example/p/12", prices: { price: "2900", regular_price: "3500", currency_minor_unit: 2 }, categories: [{ name: "חטיפים" }], is_in_stock: false, review_count: 0 },
];
CMP._setFetch(async (url) => {
  const u = new URL(url);
  if (u.hostname === "blocked.example") return { status: 403, json: null, blocked: true };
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
