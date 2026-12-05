// Store HQ · Shopify webhooks: orders/create, orders/updated, orders/fulfilled, orders/cancelled → the orders list.
// Verified with SHOPIFY_WEBHOOK_SECRET (the app's client secret) over the raw body, which is read from the stream
// before anything parses it (http.js rawBody).
"use strict";
const H = require("./_lib/http.js");
const I = require("./_lib/integrations.js");

module.exports = async (req, res) => {
  if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
  try {
    const raw = await H.rawBody(req);
    if (!I.shopifyVerify(raw, String(req.headers["x-shopify-hmac-sha256"] || ""))) return H.send(res, 401, { error: "bad_hmac" });
    const topic = String(req.headers["x-shopify-topic"] || "");
    if (!topic.startsWith("orders/")) return H.send(res, 200, { ignored: topic });
    const p = JSON.parse(raw.toString("utf8"));
    const r = await I.upsertOrder(I.orderFromWebhook(p), "shopify");
    return H.send(res, 200, { ok: true, action: r.action, id: r.order.id });
  } catch (e) {
    console.error("shopify:", e && e.message);
    return H.send(res, 500, { error: "server" });
  }
};
