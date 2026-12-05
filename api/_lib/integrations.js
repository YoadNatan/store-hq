// Store HQ · outside services: Apify (research scrapers) and Shopify (orders). Each one is off until its keys are set,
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

// ---------- Shopify ----------
const shopifyOn = () => !!(H.env("SHOPIFY_STORE") && H.env("SHOPIFY_ADMIN_TOKEN"));
const API_VERSION = () => H.env("SHOPIFY_API_VERSION") || "2026-10";

async function shopifyGql(query, variables) {
  const store = H.env("SHOPIFY_STORE").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const r = await fetch(`https://${store}/admin/api/${API_VERSION()}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": H.env("SHOPIFY_ADMIN_TOKEN"), "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Shopify ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 300)}`);
  return j.data;
}

const STATUS_FROM_SHOPIFY = (fin, ful, cancelled) => {
  if (cancelled) return "cancelled";
  if (ful === "FULFILLED" || ful === "fulfilled") return "shipped";
  if (ful === "PARTIALLY_FULFILLED" || ful === "partial" || ful === "IN_PROGRESS") return "ordered_from_supplier";
  return "new";
};

// Upsert one order by its Shopify id. Keeps what the owner or agents set (supplier order, issue, delivered).
async function upsertOrder(o, by) {
  const existing = (await M.list("order")).find((x) => x.shopify_id === o.shopify_id || x.number === o.number);
  const fields = { ...o };
  if (existing) {
    if (["delivered", "issue"].includes(existing.status) && fields.status !== "cancelled") delete fields.status;
    if (existing.status === "ordered_from_supplier" && fields.status === "new") delete fields.status;
    if (!fields.tracking) delete fields.tracking;
    return { action: "updated", order: await M.save("order", fields, existing.id, by) };
  }
  return { action: "created", order: await M.save("order", fields, null, by) };
}

async function shopifySyncOrders(by, limit) {
  if (!shopifyOn()) return { ok: false, error: "Shopify לא מחובר: חסרים SHOPIFY_STORE ו-SHOPIFY_ADMIN_TOKEN." };
  const data = await shopifyGql(`query($n:Int!){ orders(first:$n, sortKey:CREATED_AT, reverse:true){ nodes{
    id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus
    totalPriceSet{ shopMoney{ amount currencyCode } }
    shippingAddress{ city }
    lineItems(first:10){ nodes{ title quantity } }
    fulfillments(first:5){ trackingInfo(first:3){ number company } }
  } } }`, { n: Math.min(Number(limit) || 50, 100) });
  const res = { ok: true, created: 0, updated: 0 };
  for (const n of data.orders.nodes) {
    const tr = (n.fulfillments || []).flatMap((f) => f.trackingInfo || [])[0] || {};
    const fin = String(n.displayFinancialStatus || "").toLowerCase();
    const r = await upsertOrder({
      number: n.name, shopify_id: n.id, created: n.createdAt.slice(0, 10), total: Number(n.totalPriceSet?.shopMoney?.amount || 0),
      items: (n.lineItems?.nodes || []).map((li) => `${li.quantity}× ${li.title}`).join("\n"),
      financial: M.TYPES.order.fields.financial.options.includes(fin) ? fin : undefined,
      status: STATUS_FROM_SHOPIFY(fin, n.displayFulfillmentStatus, n.cancelledAt),
      tracking: tr.number || undefined, carrier: tr.company || undefined, city: n.shippingAddress?.city || undefined,
    }, by);
    res[r.action]++;
  }
  return res;
}

// Shopify webhooks (orders/create, orders/updated, orders/fulfilled): HMAC over the raw body with the app's secret.
function shopifyVerify(raw, hmac) {
  const secret = H.env("SHOPIFY_WEBHOOK_SECRET");
  if (!secret || !hmac) return false;
  const want = crypto.createHmac("sha256", secret).update(raw).digest("base64");
  return H.same(want, hmac);
}
function orderFromWebhook(p) {
  const f = (p.fulfillments || [])[0] || {};
  const fin = String(p.financial_status || "").toLowerCase();
  return {
    number: p.name || String(p.order_number || p.id), shopify_id: p.admin_graphql_api_id || String(p.id), created: String(p.created_at || "").slice(0, 10) || undefined,
    total: Number(p.total_price || 0), items: (p.line_items || []).slice(0, 10).map((li) => `${li.quantity}× ${li.title}`).join("\n"),
    financial: M.TYPES.order.fields.financial.options.includes(fin) ? fin : undefined,
    status: STATUS_FROM_SHOPIFY(fin, p.fulfillment_status, p.cancelled_at),
    tracking: f.tracking_number || undefined, carrier: f.tracking_company || undefined, city: p.shipping_address ? p.shipping_address.city : undefined,
  };
}

function status() {
  return {
    anthropic: !!H.env("ANTHROPIC_API_KEY"),
    store: require("./store.js").remote(),
    apify: !!H.env("APIFY_TOKEN"),
    shopify: shopifyOn(),
    shopify_webhooks: !!H.env("SHOPIFY_WEBHOOK_SECRET"),
    cron_secret: !!H.env("CRON_SECRET"),
  };
}

module.exports = { apifyRun, apifyAllowed, shopifyOn, shopifySyncOrders, shopifyVerify, orderFromWebhook, upsertOrder, status };
