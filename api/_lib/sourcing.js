// Store HQ · supplier data through the marketplaces' own APIs, so the server and the agents get real prices, variants,
// weights and shipping to Israel without scraping pages that block robots.
//
//   CJdropshipping (CJ_API_KEY): product search (listV2), product details with variants and weights (query), and the
//     shipping options and cost to Israel for a variant (freightCalculate). Free account; the key is in CJ under
//     My CJ → Authorization → API. The access token lasts 180 days and is kept in Redis (cj:token); CJ allows one call
//     a second, so calls are spaced.
//   AliExpress (ALIEXPRESS_APP_KEY + ALIEXPRESS_APP_SECRET): the Open Platform affiliate API: product search shipping
//     to Israel and product details with the price as an Israeli buyer sees it. Needs an approved app (1–2 working
//     days). Delivery cost to Israel is not in this API: CJ's freight or a sample order gives it.
//   Neither source is scraped: without keys each one says how to connect it.
//   Every number keeps its source and date. Prices are in USD; landed cost in ILS uses USD_ILS (default 3.7, marked as
//   an assumption). Supplier pictures are never stored (copyright): only the listing link.
"use strict";
const crypto = require("crypto");
const H = require("./http.js");
const S = require("./store.js");
const M = require("./model.js");

const CJ_BASE = "https://developers.cjdropshipping.com/api2.0/v1/";
const AE_GATEWAY = "https://api-sg.aliexpress.com/sync";
const USD_ILS = () => Number(H.env("USD_ILS")) || 3.7;
const today = () => new Date().toISOString().slice(0, 10);
const num = (v) => { const n = Number(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null; };
const round = (n, d = 2) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const bad = (m) => Object.assign(new Error(m), { status: 400, code: "bad_input" });

// Tests swap the network: fn(url, {method, headers, body}) → {status, json}.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }
async function call(url, opts = {}) {
  if (fetcher) return fetcher(url, opts);
  const r = await fetch(url, opts);
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text: json ? null : text.slice(0, 300) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cjOn = () => !!H.env("CJ_API_KEY");
const aeOn = () => !!(H.env("ALIEXPRESS_APP_KEY") && H.env("ALIEXPRESS_APP_SECRET"));

const HOW = {
  cj: "CJdropshipping לא מחובר: צריך חשבון CJ חינמי ומפתח API (My CJ → Authorization → API), ולשים אותו ב-Vercel כ-CJ_API_KEY.",
  aliexpress: "AliExpress לא מחובר: צריך אפליקציה מאושרת ב-AliExpress Open Platform (openservice.aliexpress.com, אישור תוך 1–2 ימי עבודה), ולשים ב-Vercel את ALIEXPRESS_APP_KEY ו-ALIEXPRESS_APP_SECRET.",
};

function status() {
  return {
    cj: { connected: cjOn(), gives: "חיפוש מוצרים, וריאציות, משקל, מלאי ועלות ומשך משלוח לישראל לכל וריאציה", how: cjOn() ? null : HOW.cj },
    aliexpress: { connected: aeOn(), gives: "חיפוש מוצרים שנשלחים לישראל, מחיר כפי שקונה ישראלי רואה, דירוג ומכירות", how: aeOn() ? null : HOW.aliexpress },
    usd_ils: USD_ILS(),
  };
}

// ---------- CJdropshipping ----------
let lastCj = 0;
async function cjSpace() { const wait = lastCj + 1100 - Date.now(); if (wait > 0 && !fetcher) await sleep(wait); lastCj = Date.now(); }

async function cjToken(force) {
  if (!force) { const t = await S.getJSON("cj:token"); if (t && t.token && t.expires > Date.now() + 86400000) return t.token; }
  await cjSpace();
  const r = await call(CJ_BASE + "authentication/getAccessToken", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: H.env("CJ_API_KEY") }) });
  const d = r.json && r.json.data;
  if (!d || !d.accessToken) throw Object.assign(new Error(`CJ: אין טוקן (${(r.json && r.json.message) || r.status})`), { status: 502, code: "cj_auth" });
  const expires = Date.parse(d.accessTokenExpiryDate) || Date.now() + 179 * 86400000;
  await S.setJSON("cj:token", { token: d.accessToken, expires }, Math.max(3600, Math.floor((expires - Date.now()) / 1000)));
  return d.accessToken;
}

async function cj(path, { method = "GET", query, body } = {}, retried) {
  const token = await cjToken();
  const qs = query ? "?" + new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)])).toString() : "";
  await cjSpace();
  const r = await call(CJ_BASE + path + qs, { method, headers: { "CJ-Access-Token": token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = r.json || {};
  if ((r.status === 401 || j.code === 1600001) && !retried) { await cjToken(true); return cj(path, { method, query, body }, true); }
  if (r.status >= 400 || (j.result === false && j.code !== 200)) throw Object.assign(new Error(`CJ ${path}: ${j.message || r.status}`), { status: 502, code: "cj_error" });
  return j.data;
}

const cjUrl = (pid) => (pid ? `https://cjdropshipping.com/product/-p-${pid}.html` : null);

async function cjSearch(q, { max_price, size } = {}) {
  const data = await cj("product/listV2", { query: { keyWord: q, page: 1, size: Math.min(size || 20, 50), endSellPrice: max_price } });
  const list = (data && (data.content || data.list)) || [];
  const rows = [];
  for (const block of list) for (const p of (block.productList || [block])) {
    if (!p || !(p.id || p.pid)) continue;
    rows.push({
      source: "cj", id: p.id || p.pid, title: String(p.nameEn || p.productNameEn || "").slice(0, 140), sku: p.sku || p.productSku || null,
      price_usd: num(p.nowPrice) ?? num(p.discountPrice) ?? num(p.sellPrice), list_price_usd: num(p.sellPrice),
      inventory: num(p.warehouseInventoryNum) ?? num(p.totalVerifiedInventory), category: p.threeCategoryName || p.categoryName || null,
      url: cjUrl(p.id || p.pid), moq: 1,
    });
  }
  return rows;
}

async function cjProduct(pid) {
  const p = await cj("product/query", { query: { pid } });
  if (!p) throw bad(`CJ: לא נמצא מוצר ${pid}`);
  return {
    source: "cj", id: p.pid, title: String(p.productNameEn || "").slice(0, 160), sku: p.productSku, url: cjUrl(p.pid), moq: 1,
    price_usd: num(p.sellPrice), weight_g: num(p.productWeight), material: p.materialNameEn || null, packing: p.packingNameEn || null,
    variants: (p.variants || []).slice(0, 60).map((v) => ({ vid: v.vid, key: v.variantKey || v.variantNameEn || null, sku: v.variantSku, price_usd: num(v.variantSellPrice), weight_g: num(v.variantWeight), size_cm: [v.variantLength, v.variantWidth, v.variantHeight].every((x) => num(x)) ? `${v.variantLength}×${v.variantWidth}×${v.variantHeight}` : null })),
  };
}

async function cjFreight(vid, { country = "IL", quantity = 1, from = "CN" } = {}) {
  const data = await cj("logistic/freightCalculate", { method: "POST", body: { startCountryCode: from, endCountryCode: country, products: [{ vid, quantity }] } });
  return (Array.isArray(data) ? data : []).map((o) => ({ carrier: o.logisticName, cost_usd: num(o.logisticPrice), days: o.logisticAging || null }))
    .filter((o) => o.cost_usd != null).sort((a, b) => a.cost_usd - b.cost_usd);
}

// ---------- AliExpress Open Platform (affiliate API) ----------
function aeSign(params, secret) {
  const base = Object.keys(params).sort().filter((k) => params[k] != null && params[k] !== "").map((k) => k + params[k]).join("");
  return crypto.createHash("md5").update(secret + base + secret, "utf8").digest("hex").toUpperCase();
}
async function ae(method, params) {
  const p = { app_key: H.env("ALIEXPRESS_APP_KEY"), method, format: "json", sign_method: "md5", v: "2.0", timestamp: String(Date.now()) };
  for (const [k, v] of Object.entries(params || {})) if (v != null && v !== "") p[k] = String(v);
  p.sign = aeSign(p, H.env("ALIEXPRESS_APP_SECRET"));
  const r = await call(AE_GATEWAY + "?" + new URLSearchParams(p).toString(), { method: "GET" });
  const j = r.json || {};
  if (j.error_response || r.status >= 400) throw Object.assign(new Error(`AliExpress ${method}: ${(j.error_response && (j.error_response.msg || j.error_response.code)) || r.status}`), { status: 502, code: "ae_error" });
  const key = Object.keys(j).find((k) => k.endsWith("_response"));
  const resp = key ? j[key] : j;
  return (resp && resp.resp_result && resp.resp_result.result) || resp.result || resp;
}
const aeRow = (p) => ({
  source: "aliexpress", id: String(p.product_id), title: String(p.product_title || "").slice(0, 140),
  price_usd: num(p.target_sale_price) ?? num(p.sale_price), list_price_usd: num(p.target_original_price) ?? num(p.original_price),
  discount: p.discount || null, rating_pct: num(String(p.evaluate_rate || "").replace("%", "")), orders_30d: num(p.lastest_volume),
  shop: p.shop_name || null, category: p.second_level_category_name || p.first_level_category_name || null,
  url: p.product_detail_url || `https://www.aliexpress.com/item/${p.product_id}.html`, moq: 1,
});
async function aeSearch(q, { max_price, size } = {}) {
  const res = await ae("aliexpress.affiliate.product.query", { keywords: q, target_currency: "USD", target_language: "EN", ship_to_country: "IL", page_size: String(Math.min(size || 20, 50)), sort: "LAST_VOLUME_DESC", max_sale_price: max_price ? String(Math.round(max_price * 100)) : undefined });
  const list = (res && res.products && (res.products.product || res.products)) || [];
  return (Array.isArray(list) ? list : []).map(aeRow);
}
async function aeProduct(id) {
  const res = await ae("aliexpress.affiliate.productdetail.get", { product_ids: String(id), target_currency: "USD", target_language: "EN", country: "IL" });
  const list = (res && res.products && (res.products.product || res.products)) || [];
  const p = Array.isArray(list) ? list[0] : null;
  if (!p) throw bad(`AliExpress: לא נמצא מוצר ${id}`);
  return aeRow(p);
}

// ---------- what the tools call ----------
const landed = (price, ship) => (price != null ? round((price + (ship || 0)) * USD_ILS()) : null);

// Search one or both sources. With freight: the cheapest shipping to Israel for the top CJ results (one call each).
async function search({ query, source = "all", max_price, size, freight = 3 } = {}) {
  if (!query || !String(query).trim()) throw bad("חסרה מילת חיפוש (באנגלית עובד הכי טוב)");
  const want = source === "all" ? ["cj", "aliexpress"] : [source];
  const out = { query, date: today(), usd_ils: USD_ILS(), rate_note: "שער הערכה", results: [], not_connected: [] };
  for (const s of want) {
    if (s === "cj" && !cjOn()) { out.not_connected.push(HOW.cj); continue; }
    if (s === "aliexpress" && !aeOn()) { out.not_connected.push(HOW.aliexpress); continue; }
    try {
      const rows = s === "cj" ? await cjSearch(query, { max_price, size }) : await aeSearch(query, { max_price, size });
      if (s === "cj" && freight > 0) {
        for (const r of rows.slice(0, Math.min(freight, 5))) {
          try {
            const d = await cjProduct(r.id);
            const v = d.variants.find((x) => x.vid) || null;
            r.weight_g = d.weight_g; r.variants = d.variants.length;
            if (v) { const f = await cjFreight(v.vid); if (f[0]) { r.ship_il = f[0]; r.landed_ils = landed(v.price_usd ?? r.price_usd, f[0].cost_usd); } }
          } catch (e) { r.ship_error = String(e.message).slice(0, 120); }
        }
      }
      for (const r of rows) if (r.landed_ils == null && r.price_usd != null) r.price_ils = round(r.price_usd * USD_ILS());
      out.results.push(...rows);
    } catch (e) { out.results.push({ source: s, error: String(e.message).slice(0, 200) }); }
  }
  if (!out.results.length && out.not_connected.length) out.ok = false;
  return out;
}

// One listing in depth: variants, weight and shipping to Israel (CJ: per variant, cheapest few). With product (PD-…),
// saves it as a supplier candidate (per-order, MOQ 1) linked to that product; with supplier (SP-…), updates that record.
async function quote({ source, id, product, supplier, variants = 3, save, by } = {}) {
  if (!source || !id) throw bad("צריך source (cj|aliexpress) ו-id של המוצר אצלם");
  if (source === "cj" && !cjOn()) return { ok: false, error: HOW.cj };
  if (source === "aliexpress" && !aeOn()) return { ok: false, error: HOW.aliexpress };
  const d = source === "cj" ? await cjProduct(id) : await aeProduct(id);
  const out = { ok: true, date: today(), usd_ils: USD_ILS(), rate_note: "שער הערכה", listing: d };
  if (source === "cj") {
    for (const v of d.variants.slice(0, Math.min(variants, 6))) {
      try { const f = await cjFreight(v.vid); v.ship_il = f.slice(0, 3); v.landed_ils = f[0] ? landed(v.price_usd ?? d.price_usd, f[0].cost_usd) : null; } catch (e) { v.ship_error = String(e.message).slice(0, 120); }
    }
  }
  const best = source === "cj" ? d.variants.filter((v) => v.landed_ils != null).sort((a, b) => a.landed_ils - b.landed_ils)[0] : null;
  out.best = best ? { vid: best.vid, key: best.key, price_usd: best.price_usd, ship: best.ship_il[0], landed_ils: best.landed_ils } : null;
  if (save && (product || supplier)) {
    const unit = best ? best.price_usd : d.price_usd;
    const ship = best && best.ship_il ? best.ship_il[0] : null;
    const fields = {
      name: `${source === "cj" ? "CJ" : "AliExpress"} – ${d.title.slice(0, 60)} (${id})`,
      kind: "dropship_platform", platform: source === "cj" ? "CJdropshipping" : "AliExpress", url: d.url, moq: 1, status: "candidate",
      unit_cost: unit != null ? round(unit * USD_ILS()) : undefined,
      shipping_il: ship ? round(ship.cost_usd * USD_ILS()) : undefined,
      shipping_days: ship && ship.days ? num(String(ship.days).split("-").pop()) : undefined,
      rating: d.rating_pct != null ? round(d.rating_pct / 20, 1) : undefined,
      evidence: `${source === "cj" ? "CJ API" : "AliExpress API"} ${today()}: מחיר ${unit ?? "?"}$${ship ? `, משלוח לישראל ${ship.cost_usd}$ ב-${ship.carrier} (${ship.days} ימים)` : ", משלוח לישראל לא בתשובה"}${d.weight_g ? `, משקל ${d.weight_g} גרם` : ""}. שער ${USD_ILS()} (הערכה). ${d.url}`,
    };
    if (product) fields.product = product;
    for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
    let target = supplier || null;
    if (!target) { const ex = (await M.list("supplier")).find((s) => s.url === d.url || s.name === fields.name); if (ex) target = ex.id; }
    if (target) { delete fields.name; delete fields.status; }
    out.supplier = await M.save("supplier", fields, target, by || "claude");
  }
  return out;
}

module.exports = { status, search, quote, cjSearch, cjProduct, cjFreight, aeSearch, aeProduct, aeSign, _setFetch, HOW };
