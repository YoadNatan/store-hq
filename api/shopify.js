// Store HQ · Shopify.
//   POST /api/shopify                         webhooks (orders/*, app/uninstalled), verified over the raw body
//   GET  /api/shopify?op=install&shop=…       a signed-in admin connects a store (authorization code grant)
//   GET  /shopify/callback (→ op=callback)    Shopify sends the owner back here with a code
// The raw body is read from the stream before anything parses it (http.js rawBody).
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const I = require("./_lib/integrations.js");
const SH = require("./_lib/shopify.js");

const page = (res, status, title, text, href) => H.html(res, status, `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${H.esc(title)}</title><body style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.6"><h1>${H.esc(title)}</h1><p>${H.esc(text)}</p><p><a href="${H.esc(href || "/")}">חזרה ל-Store HQ</a></p></body></html>`);

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const q = H.query(req);
      if (q.op === "install") {
        const u = await A.user(req);
        if (!u || !A.who(u, "app").admin) { res.statusCode = 302; res.setHeader("Location", "/#settings"); return res.end(); }
        const url = await SH.installUrl(q.shop, req);
        res.statusCode = 302; res.setHeader("Location", url); return res.end();
      }
      if (q.op === "callback") {
        const r = await SH.finishInstall(q, req);
        const wh = r.webhooks && r.webhooks.failed && r.webhooks.failed.length ? ` (webhooks: ${r.webhooks.failed.length} נכשלו, פרטים בבדיקת החנות)` : "";
        const built = r.build && r.build.pushed ? ` הוקמו לבד: ${r.build.pushed.length} מוצרים כטיוטות, עמודים כטיוטות מוסתרות ועברית${r.build.failed && r.build.failed.length ? ` (${r.build.failed.length} מוצרים לא עלו, פרטים בדף המותג)` : ""}.` : ` עכשיו אפשר להריץ "בדיקה והקמה" בדף המותג ולשלוח מוצרים כטיוטות.`;
        return page(res, 200, "Shopify מחובר", `החנות ${r.shop} מחוברת ל-Store HQ${wh}.${built}`, r.brand ? `/#brand/${r.brand}` : "/#settings");
      }
      return H.send(res, 400, { error: "bad_op" });
    }
    if (req.method !== "POST") return H.send(res, 405, { error: "method_not_allowed" });
    const raw = await H.rawBody(req);
    if (!I.shopifyVerify(raw, String(req.headers["x-shopify-hmac-sha256"] || ""))) return H.send(res, 401, { error: "bad_hmac" });
    const topic = String(req.headers["x-shopify-topic"] || "");
    const shop = SH.normShop(req.headers["x-shopify-shop-domain"]);
    if (topic === "app/uninstalled") { if (shop) await SH.disconnect(shop); return H.send(res, 200, { ok: true }); }
    if (!topic.startsWith("orders/")) return H.send(res, 200, { ignored: topic });
    const p = JSON.parse(raw.toString("utf8"));
    const r = await I.upsertOrder(I.orderFromWebhook(p, shop ? await I.brandIdOf(shop) : undefined), "shopify");
    return H.send(res, 200, { ok: true, action: r.action, id: r.order.id });
  } catch (e) {
    if (req.method === "GET") return page(res, e.status && e.status < 500 ? e.status : 500, "החיבור ל-Shopify לא הצליח", e.message || "שגיאה");
    console.error("shopify:", e && e.message);
    return H.send(res, 500, { error: "server" });
  }
};
