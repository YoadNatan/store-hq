// Store HQ · supplier API (CJdropshipping): search with shipping to Israel, a quote saved as a supplier, the variant
// choice, price ranges, and the "not connected" answer. The network is faked through sourcing._setFetch.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.CJ_API_KEY;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.CJ_API_KEY; server.close(); });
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
      { id: "P2", nameEn: "Anxiety Jacket", sku: "CJ2", sellPrice: "12.00--15.40" },
    ] }] } } };
  }
  if (u.pathname.endsWith("/product/query")) {
    const pid = u.searchParams.get("pid");
    return { status: 200, json: { code: 200, result: true, data: { pid, productNameEn: "Dog Calming Vest", productSku: "CJ1", sellPrice: "8.00", productWeight: 180, variants: [
      { vid: `${pid}-S`, variantKey: "S", variantSellPrice: "8.00", variantWeight: 150 },
      { vid: `${pid}-M`, variantKey: "Black-M", variantSellPrice: "8.60", variantWeight: 180 },
      { vid: `${pid}-L`, variantKey: "Black-L", variantSellPrice: "9.20", variantWeight: 210 },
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
  return { status: 404, json: null };
});

test("without the key it says how to connect", async () => {
  const st = await tool("research_sources", {});
  assert.equal(st.sourcing.cj.connected, false);
  assert.match(st.sourcing.cj.how, /CJ_API_KEY/);
  const r = await tool("supplier_search", { query: "dog calming vest" });
  assert.equal(r.ok, false);
  assert.equal(r.not_connected.length, 1);
  assert.equal(st.sourcing.aliexpress, undefined, "AliExpress is not offered");
  const q = await tool("supplier_quote", { id: "P1" });
  assert.equal(q.ok, false);
});

test("CJ search brings shipping to Israel and landed cost for the top results", async () => {
  process.env.CJ_API_KEY = "CJ123@api@abc";
  const r = await tool("supplier_search", { query: "dog calming vest", freight: 1 });
  assert.equal(r.results.length, 2);
  const top = r.results[0];
  assert.equal(top.price_usd, 8);
  assert.equal(top.ship_il.cost_usd, 4.2);
  assert.equal(top.ship_il.carrier, "CJPacket Ordinary");
  assert.equal(top.landed_ils, Math.round((8 + 4.2) * 3.7 * 100) / 100);
  assert.equal(top.weight_g, 180);
  assert.equal(r.results[1].ship_il, undefined, "only the top N get freight");
  assert.equal(r.results[1].price_usd, 12, "a price range gives its low end");
  assert.equal(r.results[1].price_high_usd, 15.4);
  assert.equal(r.results[1].price_ils, 44.4);
  assert.equal(calls.filter((u) => u.includes("getAccessToken")).length, 1, "token fetched once and kept");
});

test("a CJ quote saves the middle-priced variant as a per-order supplier", async () => {
  const pd = await tool("save_record", { type: "product", fields: { name: "וסט בדיקה" } });
  const q = await tool("supplier_quote", { id: "P1", product: pd.id, save: true });
  assert.equal(q.best.vid, "P1-S");
  assert.equal(q.chosen.vid, "P1-M", "middle of the quoted variants, not the smallest");
  assert.equal(q.listing.variants[2].ship_il[0].cost_usd, 6.1);
  assert.deepEqual(q.range_ils, [Math.round((8 + 4.2) * 3.7 * 100) / 100, Math.round((9.2 + 6.1) * 3.7 * 100) / 100]);
  const s = q.supplier;
  assert.equal(s.product, pd.id);
  assert.equal(s.moq, 1);
  assert.equal(s.platform, "CJdropshipping");
  assert.equal(s.unit_cost, 31.82);
  assert.equal(s.shipping_il, 15.54);
  assert.match(s.evidence, /וריאציה Black-M/);
  assert.equal(s.shipping_days, 20);
  assert.match(s.evidence, /CJ API \d{4}-\d{2}-\d{2}/);
  const again = await tool("supplier_quote", { id: "P1", product: pd.id, save: true, match: "L" });
  assert.equal(again.supplier.id, s.id, "same listing updates the same supplier");
  assert.equal(again.chosen.key, "Black-L", "match picks a word of the variant name");
  assert.equal(again.supplier.unit_cost, 34.04);
  assert.equal(again.supplier.shipping_il, 22.57);
});

test("price parsing takes the low end of CJ ranges", () => {
  assert.equal(SRC.num("4.87--6.20"), 4.87);
  assert.equal(SRC.num("4.87-6.20"), 4.87);
  assert.equal(SRC.num("1,250.5"), 1250.5);
  assert.equal(SRC.num(3.5), 3.5);
  assert.equal(SRC.num(""), null);
  assert.equal(SRC.num(null), null);
});
