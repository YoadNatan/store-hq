// Store HQ · supplier data through the marketplaces' own APIs, so the server and the agents get real prices, variants,
// weights and shipping to Israel without scraping pages that block robots.
//
//   CJdropshipping (CJ_API_KEY): product search (listV2), product details with variants and weights (query), and the
//     shipping options and cost to Israel for a variant (freightCalculate). Free account; the key is in CJ under
//     My CJ → Authorization → API. The access token lasts 180 days and is kept in Redis (cj:token); CJ allows one call
//     a second, so calls are spaced.
//   AliExpress is not used (owner's decision 6.12.2026): CJ covers search, variants and real shipping to Israel.
//   Nothing is scraped: without the key the tools say how to connect it.
//   Every number keeps its source and date. Prices are in USD; landed cost in ILS uses USD_ILS (default 3.7, marked as
//   an assumption). Supplier pictures are kept only as links (supplier.images) for looking and comparing inside the app:
//   never on the store and never a reference for our own pictures (copyright).
"use strict";
const H = require("./http.js");
const S = require("./store.js");
const M = require("./model.js");

const CJ_BASE = "https://developers.cjdropshipping.com/api2.0/v1/";
const USD_ILS = () => Number(H.env("USD_ILS")) || 3.7;
const today = () => new Date().toISOString().slice(0, 10);
// CJ sends numbers as strings, sometimes a range ("4.87--6.20" or "4.87-6.20"): take the first number (the low end).
const num = (v) => { if (typeof v === "number") return Number.isFinite(v) ? v : null; const m = String(v ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
const high = (v) => { const all = String(v ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/g); return all ? Number(all[all.length - 1]) : null; };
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

const HOW = {
  cj: "CJdropshipping לא מחובר: צריך חשבון CJ חינמי ומפתח API (My CJ → Authorization → API), ולשים אותו ב-Vercel כ-CJ_API_KEY.",
};

function status() {
  return {
    cj: { connected: cjOn(), gives: "חיפוש מוצרים, וריאציות, משקל, מלאי ועלות ומשך משלוח לישראל לכל וריאציה", how: cjOn() ? null : HOW.cj },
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

// CJ sends pictures as an array, a JSON string of one, or a comma list.
function cjImages(p) {
  const out = [];
  const add = (v) => {
    if (!v) return;
    if (Array.isArray(v)) { v.forEach(add); return; }
    const t = String(v).trim();
    if (t.startsWith("[")) { try { add(JSON.parse(t)); return; } catch { /* plain */ } }
    for (const u of t.split(/[,\s]+/)) if (/^https?:\/\//.test(u) && !out.includes(u)) out.push(u);
  };
  add(p.productImageSet); add(p.productImage); add(p.bigImage);
  for (const v of p.variants || []) add(v.variantImage);
  return out.slice(0, 12);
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
      price_usd: num(p.nowPrice) ?? num(p.discountPrice) ?? num(p.sellPrice), price_high_usd: high(p.nowPrice || p.sellPrice), list_price_usd: num(p.sellPrice),
      inventory: num(p.warehouseInventoryNum) ?? num(p.totalVerifiedInventory), category: p.threeCategoryName || p.categoryName || null,
      url: cjUrl(p.id || p.pid), moq: 1, image: cjImages(p)[0] || null,
    });
  }
  return rows;
}

async function cjProduct(pid) {
  const p = await cj("product/query", { query: { pid } });
  if (!p) throw bad(`CJ: לא נמצא מוצר ${pid}`);
  return {
    source: "cj", id: p.pid, title: String(p.productNameEn || "").slice(0, 160), sku: p.productSku, url: cjUrl(p.pid), moq: 1,
    images: cjImages(p),
    price_usd: num(p.sellPrice), price_high_usd: high(p.sellPrice), weight_g: num(p.productWeight), weight_high_g: high(p.productWeight), material: p.materialNameEn || null, packing: p.packingNameEn || null,
    variants: (p.variants || []).slice(0, 60).map((v) => ({ vid: v.vid, key: v.variantKey || v.variantNameEn || null, sku: v.variantSku, price_usd: num(v.variantSellPrice), weight_g: num(v.variantWeight), size_cm: [v.variantLength, v.variantWidth, v.variantHeight].every((x) => num(x)) ? `${v.variantLength}×${v.variantWidth}×${v.variantHeight}` : null })),
  };
}

async function cjFreight(vid, { country = "IL", quantity = 1, from = "CN" } = {}) {
  const data = await cj("logistic/freightCalculate", { method: "POST", body: { startCountryCode: from, endCountryCode: country, products: [{ vid, quantity }] } });
  return (Array.isArray(data) ? data : []).map((o) => ({ carrier: o.logisticName, cost_usd: num(o.logisticPrice), days: o.logisticAging || null }))
    .filter((o) => o.cost_usd != null).sort((a, b) => a.cost_usd - b.cost_usd);
}

// ---------- what the tools call ----------
const landed = (price, ship) => (price != null ? round((price + (ship || 0)) * USD_ILS()) : null);

// Search CJ. With freight: the cheapest shipping to Israel for the top results (one call each).
async function search({ query, max_price, size, freight = 3 } = {}) {
  if (!query || !String(query).trim()) throw bad("חסרה מילת חיפוש (באנגלית עובד הכי טוב)");
  const out = { query, date: today(), usd_ils: USD_ILS(), rate_note: "שער הערכה", results: [], not_connected: [] };
  if (!cjOn()) { out.not_connected.push(HOW.cj); out.ok = false; return out; }
  try {
    const rows = await cjSearch(query, { max_price, size });
    if (freight > 0) {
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
  } catch (e) { out.results.push({ source: "cj", error: String(e.message).slice(0, 200) }); }
  return out;
}

// The variant a supplier record should carry: the one asked for (vid, or a word of its name such as "M" or "Black"),
// otherwise the middle-priced quoted one, so the cost is not just the smallest size's.
function pickVariant(list, { vid, match } = {}) {
  if (vid) return list.find((v) => v.vid === vid) || null;
  if (match) {
    const m = String(match).toLowerCase();
    const words = (k) => String(k || "").toLowerCase().split(/[^a-z0-9.]+/);
    return list.find((v) => words(v.key).includes(m)) || list.find((v) => String(v.key || "").toLowerCase().includes(m)) || null;
  }
  const byPrice = list.filter((v) => v.landed_ils != null).sort((a, b) => a.landed_ils - b.landed_ils);
  return byPrice[Math.floor((byPrice.length - 1) / 2)] || null;
}

// One CJ listing in depth: variants, weight and shipping to Israel per variant. vid or match picks the variant to
// save (it is always quoted); otherwise the middle-priced of the first few. With product (PD-…), saves it as a supplier
// candidate (per-order, MOQ 1) linked to that product; with supplier (SP-…), updates that record.
async function quote({ id, product, supplier, variants = 3, vid, match, save, by, short_name } = {}) {
  if (!id) throw bad("צריך id של המוצר ב-CJ (pid)");
  if (!cjOn()) return { ok: false, error: HOW.cj };
  const d = await cjProduct(id);
  const out = { ok: true, date: today(), usd_ils: USD_ILS(), rate_note: "שער הערכה", listing: d };
  const n = Math.min(variants, 6);
  const wanted = (vid || match) ? pickVariant(d.variants, { vid, match }) : null;
  const toQuote = d.variants.slice(0, n);
  if (wanted && !toQuote.includes(wanted)) toQuote.splice(Math.max(0, n - 1), 1, wanted);
  for (const v of toQuote) {
    try { const f = await cjFreight(v.vid); v.ship_il = f.slice(0, 3); v.landed_ils = f[0] ? landed(v.price_usd ?? d.price_usd, f[0].cost_usd) : null; } catch (e) { v.ship_error = String(e.message).slice(0, 120); }
  }
  const quoted = d.variants.filter((v) => v.landed_ils != null).sort((a, b) => a.landed_ils - b.landed_ils);
  if ((vid || match) && !wanted) out.warning = `לא נמצאה וריאציה ${vid || match}; נבחרה וריאציה באמצע טווח המחירים`;
  const chosen = wanted || pickVariant(d.variants, {});
  const row = (v) => (v ? { vid: v.vid, key: v.key, price_usd: v.price_usd, weight_g: v.weight_g, ship: v.ship_il && v.ship_il[0], landed_ils: v.landed_ils } : null);
  out.best = row(quoted[0]);
  out.chosen = row(chosen);
  out.range_ils = quoted.length ? [quoted[0].landed_ils, quoted[quoted.length - 1].landed_ils] : null;
  if (save && (product || supplier)) {
    const unit = chosen ? chosen.price_usd : d.price_usd;
    const ship = chosen && chosen.ship_il ? chosen.ship_il[0] : null;
    const range = out.range_ils && out.range_ils[0] !== out.range_ils[1] ? ` עלות מגיעה בווריאציות שנבדקו: ${out.range_ils[0]}–${out.range_ils[1]} ₪.` : "";
    const weight = (chosen && chosen.weight_g) || d.weight_g;
    const fields = {
      images: (d.images || []).slice(0, 8).join("\n") || undefined,
      name: `CJ – ${d.title.slice(0, 60)} (${id})`,
      short_name: short_name || undefined,
      kind: "dropship_platform", platform: "CJdropshipping", url: d.url, moq: 1, status: "candidate",
      unit_cost: unit != null ? round(unit * USD_ILS()) : undefined,
      shipping_il: ship ? round(ship.cost_usd * USD_ILS()) : undefined,
      shipping_days: ship && ship.days ? num(String(ship.days).split("-").pop()) : undefined,
      evidence: `CJ API ${today()}: ${chosen && chosen.key ? `וריאציה ${chosen.key}, ` : ""}מחיר ${unit ?? "?"}$${ship ? `, משלוח לישראל ${ship.cost_usd}$ ב-${ship.carrier} (${ship.days} ימים)` : ", משלוח לישראל לא בתשובה"}${weight ? `, משקל ${weight} גרם` : ""}.${range} שער ${USD_ILS()} (הערכה). ${d.url}`,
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

module.exports = { status, search, quote, pickVariant, num, cjImages, cjSearch, cjProduct, cjFreight, _setFetch, HOW };
