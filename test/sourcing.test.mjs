// Store HQ · supplier APIs: CJ search with shipping to Israel, a quote saved as a supplier, AliExpress signing, and
// the "not connected" answers. The network is faked through sourcing._setFetch.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.CJ_API_KEY;
delete process.env.ALIEXPRESS_APP_KEY;
delete process.env.ALIEXPRESS_APP_SECRET;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.CJ_API_KEY; delete process.env.ALIEXPRESS_APP_KEY; delete process.env.ALIEXPRESS_APP_SECRET; server.close(); });
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const SRC = rq("../api/_lib/sourcing.js");

const calls = [];
SRC._setFetch(async (url, opts = {}) => {
  calls.push(url);
  const u = new URL(url);
  if (u.pathname.endsWith("/authentication/getAccessToken")) return { status: 200, json: { code: 200, result: true, data: { accessToken: "tok1", accessTokenExpiryDate: new Date(Date.now() + 170 * 864e5).toISOString() } } };
  if (u.pathname.endsWith("/product/listV2")) {
    assert.equal(opts.headers["CJ-Access-Token"], "tok1");
    return { status: 200, json: { code: 200, result: true, data: { content: [{ productList: [
      { id: "P1", nameEn: "Dog Calming Vest", sku: "CJ1", sellPrice: "9.50", nowPrice: "8.00", warehouseInventoryNum: 120 },
      { id: "P2", nameEn: "Anxiety Jacket", sku: "CJ2", sellPrice: "12.00" },
    ] }] } } };
  }
  if (u.pathname.endsWith("/product/query")) {
    const pid = u.searchParams.get("pid");
    return { status: 200, json: { code: 200, result: true, data: { pid, productNameEn: "Dog Calming Vest", productSku: "CJ1", sellPrice: "8.00", productWeight: 180, variants: [
      { vid: `${pid}-S`, variantKey: "S", variantSellPrice: "8.00", variantWeight: 150 },
      { vid: `${pid}-L`, variantKey: "L", variantSellPrice: "9.20", variantWeight: 210 },
    ] } } };
  }
  if (u.pathname.endsWith("/logistic/freightCalculate")) {
    const body = JSON.parse(opts.body);
    assert.equal(body.endCountryCode, "IL");
    const heavy = body.products[0].vid.endsWith("-L");
    return { status: 200, json: { code: 200, result: true, data: [
      { logisticName: "CJPacket Ordinary", logisticPrice: heavy ? 6.1 : 4.2, logisticAging: "10-20" },
      { logisticName: "YunExpress", logisticPrice: heavy ? 9 : 7.5, logisticAging: "7-12" },
    ] } };
  }
  if (u.host === "api-sg.aliexpress.com") {
    const p = Object.fromEntries(u.searchParams);
    const { sign, ...rest } = p;
    assert.equal(sign, SRC.aeSign(rest, "sec"), "signed with the app secret");
    assert.equal(p.ship_to_country || p.country, "IL");
    if (p.method === "aliexpress.affiliate.product.query") return { status: 200, json: { aliexpress_affiliate_product_query_response: { resp_result: { result: { products: { product: [
      { product_id: 1005001, product_title: "Calming vest for dogs", target_sale_price: "7.80", target_original_price: "15.60", evaluate_rate: "96.4%", lastest_volume: 312, shop_name: "PetShop" },
    ] } } } } } };
    return { status: 200, json: { error_response: { code: "x", msg: "unknown" } } };
  }
  return { status: 404, json: null };
});

test("without keys each source says how to connect", async () => {
  const st = await tool("research_sources", {});
  assert.equal(st.sourcing.cj.connected, false);
  assert.match(st.sourcing.cj.how, /CJ_API_KEY/);
  const r = await tool("supplier_search", { query: "dog calming vest" });
  assert.equal(r.ok, false);
  assert.equal(r.not_connected.length, 2);
  const q = await tool("supplier_quote", { source: "cj", id: "P1" });
  assert.equal(q.ok, false);
});

test("CJ search brings shipping to Israel and landed cost for the top results", async () => {
  process.env.CJ_API_KEY = "CJ123@api@abc";
  const r = await tool("supplier_search", { query: "dog calming vest", source: "cj", freight: 1 });
  assert.equal(r.results.length, 2);
  const top = r.results[0];
  assert.equal(top.price_usd, 8);
  assert.equal(top.ship_il.cost_usd, 4.2);
  assert.equal(top.ship_il.carrier, "CJPacket Ordinary");
  assert.equal(top.landed_ils, Math.round((8 + 4.2) * 3.7 * 100) / 100);
  assert.equal(top.weight_g, 180);
  assert.equal(r.results[1].ship_il, undefined, "only the top N get freight");
  assert.equal(r.results[1].price_ils, 44.4);
  assert.equal(calls.filter((u) => u.includes("getAccessToken")).length, 1, "token fetched once and kept");
});

test("a CJ quote picks the cheapest landed variant and saves it as a per-order supplier", async () => {
  const pd = await tool("save_record", { type: "product", fields: { name: "וסט בדיקה" } });
  const q = await tool("supplier_quote", { source: "cj", id: "P1", product: pd.id, save: true });
  assert.equal(q.best.vid, "P1-S");
  assert.equal(q.listing.variants[1].ship_il[0].cost_usd, 6.1);
  const s = q.supplier;
  assert.equal(s.product, pd.id);
  assert.equal(s.moq, 1);
  assert.equal(s.platform, "CJdropshipping");
  assert.equal(s.unit_cost, 29.6);
  assert.equal(s.shipping_il, 15.54);
  assert.equal(s.shipping_days, 20);
  assert.match(s.evidence, /CJ API \d{4}-\d{2}-\d{2}/);
  const again = await tool("supplier_quote", { source: "cj", id: "P1", product: pd.id, save: true });
  assert.equal(again.supplier.id, s.id, "same listing updates the same supplier");
});

test("AliExpress search is signed and asks for Israel", async () => {
  process.env.ALIEXPRESS_APP_KEY = "key"; process.env.ALIEXPRESS_APP_SECRET = "sec";
  const r = await tool("supplier_search", { query: "dog calming vest", source: "aliexpress" });
  const a = r.results[0];
  assert.equal(a.source, "aliexpress");
  assert.equal(a.price_usd, 7.8);
  assert.equal(a.orders_30d, 312);
  assert.equal(a.rating_pct, 96.4);
  assert.equal(a.moq, 1);
  const st = await tool("research_sources", {});
  assert.equal(st.sourcing.aliexpress.connected, true);
});
