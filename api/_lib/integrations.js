// Store HQ · outside services: Apify (research scrapers) and Shopify orders. Each one is off until its keys are set,
// and says so instead of failing. Customer names, emails, phones and addresses are never stored: an order keeps its
// number, date, total, items, statuses, tracking and city.
"use strict";
const crypto = require("crypto");
const H = require("./http.js");
const M = require("./model.js");

// ---------- Apify ----------
// Only these actors may run (the ones the research stage chose). APIFY_ACTORS adds more, comma-separated.
const APIFY_ACTORS = ["apify/google-trends-scraper", "junglee/amazon-reviews-scraper", "codebyte/tiktok-creative-center-top-ads", "data_xplorer/tiktok-trends", "apify/rag-web-browser"];
const apifyAllowed = () => [...APIFY_ACTORS, ...H.env("APIFY_ACTORS").split(",").map((s) => s.trim()).filter(Boolean)];

async function apifyRun(actor, input, maxItems) {
  const tok = H.env("APIFY_TOKEN");
  if (!tok) return { ok: false, error: "Apify לא מחובר: חסר APIFY_TOKEN בהגדרות Vercel." };
  if (!apifyAllowed().includes(actor)) return { ok: false, error: `Actor not allowed: ${actor}. Allowed: ${apifyAllowed().join(", ")}.` };
  const id = actor.replace("/", "~");
  const u = `https://api.apify.com/v2/acts/${encodeURIComponent(id)}/run-sync-get-dataset-items?timeout=240&clean=true&limit=${Math.min(Number(maxItems) || 50, 200)}`;
  const r = await fetch(u, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: JSON.stringify(input || {}) });
  const text = await r.text();
  if (!r.ok) return { ok: false, error: `Apify ${r.status}: ${text.slice(0, 300)}` };
  let items; try { items = JSON.parse(text); } catch { items = []; }
  // Keep the answer small enough for Claude's context.
  if (!Array.isArray(items)) items = [];
  const size = JSON.stringify(items).length;
  const keep = size > 60000 ? Math.max(1, Math.floor((items.length * 60000) / size)) : items.length;
  return { ok: true, count: items.length, items: items.slice(0, keep), truncated: keep < items.length };
}

// ---------- Shopify orders (the store connection itself is in shopify.js) ----------
const SH = () => require("./shopify.js");
const shopifyOn = () => SH().legacyOn() || SH().appOn();

const STATUS_FROM_SHOPIFY = (fin, ful, cancelled) => {
  if (cancelled) return "cancelled";
  if (ful === "FULFILLED" || ful === "fulfilled") return "shipped";
  if (ful === "PARTIALLY_FULFILLED" || ful === "partial" || ful === "IN_PROGRESS") return "ordered_from_supplier";
  return "new";
};

// Which supplier gets each line: our product (by its Shopify id) → its supplier. Per-order dropshipping.
async function fulfilVia(productGids) {
  const ids = [...new Set((productGids || []).filter(Boolean))];
  if (!ids.length) return undefined;
  const products = (await M.list("product")).filter((p) => p.shopify_id && ids.includes(p.shopify_id));
  const out = [];
  for (const gid of ids) {
    const p = products.find((x) => x.shopify_id === gid);
    if (!p) { out.push(`מוצר שלא מ-Store HQ (${gid.split("/").pop()}): לבדוק ידנית`); continue; }
    const sup = p.supplier ? await M.get("supplier", p.supplier) : null;
    out.push(sup ? `${p.id} ← ${sup.id} ${sup.name}${sup.url ? ` ${sup.url}` : ""}` : `${p.id}: אין ספק מקושר`);
  }
  return out.join("\n");
}

// Upsert one order by its Shopify id. Keeps what the owner or agents set (supplier order, issue, delivered).
async function upsertOrder(o, by) {
  const existing = (await M.list("order")).find((x) => x.shopify_id === o.shopify_id || x.number === o.number);
  const { product_ids, ...fields } = o;
  const via = await fulfilVia(product_ids);
  if (via) fields.fulfil_via = via;
  if (existing) {
    if (["delivered", "issue"].includes(existing.status) && fields.status !== "cancelled") delete fields.status;
    if (existing.status === "ordered_from_supplier" && fields.status === "new") delete fields.status;
    if (!fields.tracking) delete fields.tracking;
    return { action: "updated", order: await M.save("order", fields, existing.id, by) };
  }
  return { action: "created", order: await M.save("order", fields, null, by) };
}
const brandIdOf = async (shop) => { const b = (await M.list("brand")).find((x) => SH().normShop(x.shop) === shop); return b ? b.id : undefined; };

// Pull the latest orders of one brand's store, or of every connected store.
async function shopifySyncOrders(by, limit, brandRef) {
  if (!shopifyOn()) return { ok: false, error: "Shopify לא מחובר: חסרים SHOPIFY_CLIENT_ID ו-SHOPIFY_CLIENT_SECRET (או SHOPIFY_STORE ו-SHOPIFY_ADMIN_TOKEN)." };
  let shops;
  if (brandRef) shops = [await SH().shopFor(await SH().brandOf(brandRef))];
  else {
    shops = [...new Set([...(await M.list("brand")).map((b) => SH().normShop(b.shop)).filter(Boolean), ...(SH().legacyOn() ? [SH().legacyShop()] : [])])];
    if (!shops.length) return { ok: false, error: "אין עדיין חנות מחוברת (brand עם shop)." };
  }
  const res = { ok: true, created: 0, updated: 0, shops: {} };
  for (const shop of shops) {
    let data;
    try {
      data = await SH().gql(shop, `query($n:Int!){ orders(first:$n, sortKey:CREATED_AT, reverse:true){ nodes{
        id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus
        totalPriceSet{ shopMoney{ amount currencyCode } }
        shippingAddress{ city }
        lineItems(first:10){ nodes{ title quantity product{ id } } }
        fulfillments(first:5){ trackingInfo(first:3){ number company } }
      } } }`, { n: Math.min(Number(limit) || 50, 100) });
    } catch (e) { res.shops[shop] = e.message.slice(0, 200); continue; }
    const brand = await brandIdOf(shop);
    let n = 0;
    for (const o of data.orders.nodes) {
      const tr = (o.fulfillments || []).flatMap((f) => f.trackingInfo || [])[0] || {};
      const fin = String(o.displayFinancialStatus || "").toLowerCase();
      const r = await upsertOrder({
        number: o.name, shopify_id: o.id, created: o.createdAt.slice(0, 10), total: Number(o.totalPriceSet?.shopMoney?.amount || 0),
        items: (o.lineItems?.nodes || []).map((li) => `${li.quantity}× ${li.title}`).join("\n"),
        financial: M.TYPES.order.fields.financial.options.includes(fin) ? fin : undefined,
        status: STATUS_FROM_SHOPIFY(fin, o.displayFulfillmentStatus, o.cancelledAt),
        tracking: tr.number || undefined, carrier: tr.company || undefined, city: o.shippingAddress?.city || undefined,
        brand, product_ids: (o.lineItems?.nodes || []).map((li) => li.product && li.product.id),
      }, by);
      res[r.action]++; n++;
    }
    res.shops[shop] = n;
  }
  return res;
}

// Shopify webhooks: HMAC (base64) over the raw body with the app's client secret (or SHOPIFY_WEBHOOK_SECRET for a
// legacy app).
function shopifyVerify(raw, hmac) {
  if (!hmac) return false;
  for (const secret of [H.env("SHOPIFY_WEBHOOK_SECRET"), H.env("SHOPIFY_CLIENT_SECRET")].filter(Boolean)) {
    if (H.same(crypto.createHmac("sha256", secret).update(raw).digest("base64"), hmac)) return true;
  }
  return false;
}
function orderFromWebhook(p, brand) {
  const f = (p.fulfillments || [])[0] || {};
  const fin = String(p.financial_status || "").toLowerCase();
  return {
    number: p.name || String(p.order_number || p.id), shopify_id: p.admin_graphql_api_id || String(p.id), created: String(p.created_at || "").slice(0, 10) || undefined,
    total: Number(p.total_price || 0), items: (p.line_items || []).slice(0, 10).map((li) => `${li.quantity}× ${li.title}`).join("\n"),
    financial: M.TYPES.order.fields.financial.options.includes(fin) ? fin : undefined,
    status: STATUS_FROM_SHOPIFY(fin, p.fulfillment_status, p.cancelled_at),
    tracking: f.tracking_number || undefined, carrier: f.tracking_company || undefined, city: p.shipping_address ? p.shipping_address.city : undefined,
    brand, product_ids: (p.line_items || []).map((li) => (li.product_id ? `gid://shopify/Product/${li.product_id}` : null)),
  };
}

function status() {
  return {
    anthropic: !!(H.env("ANTHROPIC_API_KEY") || process.env.SHQ_FAKE_CLAUDE),
    store: require("./store.js").remote(),
    apify: !!H.env("APIFY_TOKEN"),
    shopify: shopifyOn(),
    shopify_app: SH().appOn(),
    shopify_webhooks: !!(H.env("SHOPIFY_WEBHOOK_SECRET") || H.env("SHOPIFY_CLIENT_SECRET")),
    cron_secret: !!H.env("CRON_SECRET"),
    images: !!H.env("GEMINI_API_KEY"),
    blob: !!H.env("BLOB_READ_WRITE_TOKEN"),
    cj: !!H.env("CJ_API_KEY"),
  };
}

module.exports = { apifyRun, apifyAllowed, shopifyOn, shopifySyncOrders, shopifyVerify, orderFromWebhook, upsertOrder, brandIdOf, status };
