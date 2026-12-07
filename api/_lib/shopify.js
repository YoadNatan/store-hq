// Store HQ · Shopify: connecting a brand's store, writing products to it as drafts, setting the store up (Hebrew,
// pages, policies, webhooks) and checking that it is ready.
//
// One brand = one Shopify store (a "brand" record with its shop domain). Store HQ talks to each store with the Admin
// GraphQL API, using one app the owner makes in the Shopify Dev Dashboard (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET).
// Since 1.1.2026 a store can't make new admin "custom apps" with a fixed shpat_ token, so a store's token comes from:
//   1. the client credentials grant: works when the app and the store are in the same Shopify organization; 24h tokens,
//      fetched again when they run out; nothing to click;
//   2. otherwise the authorization code grant ("connect" button, /api/shopify?op=install): an expiring offline token
//      (expiring=1, required for apps made from 1.12.2026) that is refreshed with its refresh token;
//   3. SHOPIFY_STORE + SHOPIFY_ADMIN_TOKEN, for a store that already has a legacy token.
// Tokens live in the store under shopify:tok:<shop>, never in records.
//
// What needs the owner stays with the owner: opening the store and its plan (money), payments (money, legal), the
// policies' text (legal, written only after an approved request), making a product visible (publish, only after an
// approved request), the theme's look (brand). Everything else here runs by itself.
"use strict";
const crypto = require("crypto");
const H = require("./http.js");
const S = require("./store.js");
const M = require("./model.js");

const API_VERSION = () => H.env("SHOPIFY_API_VERSION") || "2026-10";
// What the app asks for. In the Dev Dashboard the same list goes in the app version's access scopes.
const SCOPES = [
  "read_products", "write_products", "read_inventory", "write_inventory", "read_files", "write_files",
  "read_orders", "read_fulfillments", "read_online_store_pages", "write_online_store_pages",
  "read_legal_policies", "write_legal_policies", "read_locales", "write_locales", "read_themes", "write_themes",
  "read_publications", "write_publications",
];
const WEBHOOK_TOPICS = ["ORDERS_CREATE", "ORDERS_UPDATED", "ORDERS_CANCELLED", "ORDERS_FULFILLED", "APP_UNINSTALLED"];
// Pictures from marketplaces and suppliers are someone else's work: never on our store.
const FOREIGN_IMAGES = /(^|\.)(alicdn\.com|aliexpress\.[a-z.]+|ae01\.alicdn|alibaba\.com|1688\.com|made-in-china\.com|amazon\.[a-z.]+|media-amazon\.com|ssl-images-amazon\.com|temu\.com|kwcdn\.com|shein\.com|ebayimg\.com|cjdropshipping\.com|tiktokcdn\.com|fbcdn\.net|cdninstagram\.com)$/i;

const bad = (message, status) => Object.assign(new Error(message), { status: status || 400, code: "bad_input" });
const now = () => new Date().toISOString();
const hash = (x) => crypto.createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex").slice(0, 12);

// ---------- shops and the app ----------
function normShop(s) {
  const x = String(s || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const full = /\./.test(x) ? x : x ? `${x}.myshopify.com` : "";
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(full) ? full : "";
}
const app = () => ({ id: H.env("SHOPIFY_CLIENT_ID"), secret: H.env("SHOPIFY_CLIENT_SECRET") });
const appOn = () => !!(app().id && app().secret);
const legacyShop = () => normShop(H.env("SHOPIFY_STORE"));
const legacyOn = () => !!(legacyShop() && H.env("SHOPIFY_ADMIN_TOKEN"));
const tokKey = (shop) => `shopify:tok:${shop}`;
const adminUrl = (shop, gid, kind) => `https://admin.shopify.com/store/${shop.replace(/\.myshopify\.com$/, "")}/${kind}/${String(gid || "").split("/").pop()}`;
// The app's public address, for webhooks and the OAuth redirect.
function siteUrl(req) {
  if (req) return H.siteOf(req);
  const s = H.env("SITE_URL") || (H.env("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${H.env("VERCEL_PROJECT_PRODUCTION_URL")}` : "");
  return s.replace(/\/$/, "");
}
const redirectUri = (req) => `${siteUrl(req)}/shopify/callback`;

async function tokenRequest(shop, params) {
  const r = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const why = j.error_description || j.error || j.errors || r.status;
    throw Object.assign(new Error(`Shopify token (${params.grant_type || "authorization_code"}): ${typeof why === "string" ? why : JSON.stringify(why)}`.slice(0, 300)), { status: 502, code: String(j.error || "token_failed") });
  }
  const t = Date.now();
  return {
    shop, access_token: j.access_token, scope: j.scope || "",
    expires_at: j.expires_in ? t + Number(j.expires_in) * 1000 : null,
    refresh_token: j.refresh_token || null,
    refresh_expires_at: j.refresh_token_expires_in ? t + Number(j.refresh_token_expires_in) * 1000 : null,
    via: params.grant_type === "client_credentials" ? "client_credentials" : "oauth",
    at: now(),
  };
}
const saveTok = (t) => S.setJSON(tokKey(t.shop), t);
const fresh = (t) => t && t.access_token && (!t.expires_at || t.expires_at - 120000 > Date.now());

// A working token for the shop, or an error that says how to connect.
async function token(shop) {
  if (legacyOn() && shop === legacyShop()) return H.env("SHOPIFY_ADMIN_TOKEN");
  let t = await S.getJSON(tokKey(shop));
  if (fresh(t)) return t.access_token;
  if (!appOn()) throw bad(`Shopify לא מחובר ל-${shop}: חסרים SHOPIFY_CLIENT_ID ו-SHOPIFY_CLIENT_SECRET בהגדרות Vercel (אפליקציה מה-Dev Dashboard).`, 409);
  // Only one refresh at a time: a refresh token works once.
  if (t && t.refresh_token && (!t.refresh_expires_at || t.refresh_expires_at > Date.now())) {
    if (!(await S.claim(`shopify:lock:${shop}`, 1, 20))) {
      await new Promise((ok) => setTimeout(ok, 1500));
      t = await S.getJSON(tokKey(shop));
      if (fresh(t)) return t.access_token;
    }
    try {
      const n = await tokenRequest(shop, { client_id: app().id, client_secret: app().secret, grant_type: "refresh_token", refresh_token: t.refresh_token });
      await saveTok({ ...n, via: "oauth" });
      return n.access_token;
    } catch (e) {
      console.error("shopify refresh:", e.message);
    } finally { await S.del(`shopify:lock:${shop}`); }
  }
  try {
    const n = await tokenRequest(shop, { grant_type: "client_credentials", client_id: app().id, client_secret: app().secret });
    await saveTok(n);
    return n.access_token;
  } catch (e) {
    throw bad(`Shopify לא מחובר ל-${shop} (${e.message}). צריך ללחוץ "חיבור לשופיפיי" בדף המותג ולאשר את האפליקציה בחנות.`, 409);
  }
}

// GraphQL Admin API call. Retries once on an expired token and a few times when throttled.
async function gql(shop, query, variables) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`https://${shop}/admin/api/${API_VERSION()}/graphql.json`, {
      method: "POST",
      headers: { "X-Shopify-Access-Token": await token(shop), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables: variables || {} }),
    });
    if (r.status === 401 && attempt === 0 && !(legacyOn() && shop === legacyShop())) { await S.del(tokKey(shop)).catch(() => {}); continue; }
    const j = await r.json().catch(() => ({}));
    const throttled = r.status === 429 || (j.errors || []).some?.((e) => e && e.extensions && e.extensions.code === "THROTTLED");
    if (throttled && attempt < 3) { await new Promise((ok) => setTimeout(ok, 1000 * (attempt + 1))); continue; }
    if (!r.ok || j.errors) throw Object.assign(new Error(`Shopify ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 400)}`), { status: 502 });
    return j.data;
  }
  throw Object.assign(new Error("Shopify: too many retries"), { status: 502 });
}
const userErrors = (x) => (x && x.userErrors && x.userErrors.length ? x.userErrors.map((e) => `${(e.field || []).join(".")}: ${e.message}`).join("; ") : "");

// ---------- connecting ----------
async function connections() {
  const keys = await S.keys("shopify:tok:");
  const out = [];
  for (const k of keys) {
    const t = await S.getJSON(k);
    if (t) out.push({ shop: t.shop, via: t.via, scope: t.scope, since: t.at, expires: t.expires_at ? new Date(t.expires_at).toISOString() : null, refresh_expires: t.refresh_expires_at ? new Date(t.refresh_expires_at).toISOString() : null });
  }
  if (legacyOn()) out.push({ shop: legacyShop(), via: "env_token" });
  return out;
}

async function brandOf(ref) {
  if (!ref) return null;
  const all = await M.list("brand");
  const s = String(ref).trim();
  return all.find((b) => b.id === s) || all.find((b) => b.shop && normShop(b.shop) === normShop(s)) || all.find((b) => b.name === s) || null;
}
// The shop a call works on: the brand's, or the only store connected.
async function shopFor(brand) {
  if (brand && brand.shop) { const s = normShop(brand.shop); if (!s) throw bad(`כתובת החנות של ${brand.id} לא תקינה: צריך xxx.myshopify.com.`); return s; }
  if (brand) throw bad(`למותג ${brand.id} עוד אין חנות: צריך לפתוח חנות Shopify ולשמור את הכתובת (xxx.myshopify.com) בשדה shop.`, 409);
  const brands = (await M.list("brand")).filter((b) => normShop(b.shop));
  if (brands.length === 1) return normShop(brands[0].shop);
  if (legacyOn()) return legacyShop();
  if (!brands.length) throw bad("אין עדיין מותג עם חנות Shopify. צור רשומת brand עם shop.", 409);
  throw bad(`יש כמה חנויות (${brands.map((b) => b.id).join(", ")}): ציין brand.`);
}

// Start the authorization code grant. Returns the URL to send the owner to.
async function installUrl(shopIn, req) {
  const shop = normShop(shopIn);
  if (!shop) throw bad("כתובת חנות לא תקינה: xxx.myshopify.com.");
  if (!appOn()) throw bad("חסרים SHOPIFY_CLIENT_ID ו-SHOPIFY_CLIENT_SECRET בהגדרות Vercel.", 409);
  const state = crypto.randomBytes(16).toString("hex");
  await S.setJSON(`shopify:state:${state}`, { shop }, 600);
  const q = new URLSearchParams({ client_id: app().id, scope: SCOPES.join(","), redirect_uri: redirectUri(req), state });
  return `https://${shop}/admin/oauth/authorize?${q}`;
}
// Shopify signs its redirect: HMAC-SHA256 (hex) over the sorted query without hmac, with the app's secret. "op" is
// ours (the /shopify/callback rewrite adds it), not Shopify's.
function callbackHmacOk(query) {
  const { hmac, signature, op, ...rest } = query;
  if (!hmac || !app().secret) return false;
  const msg = Object.keys(rest).sort().map((k) => `${k}=${Array.isArray(rest[k]) ? rest[k].join(",") : rest[k]}`).join("&");
  return H.same(crypto.createHmac("sha256", app().secret).update(msg).digest("hex"), String(hmac));
}
async function finishInstall(query, req) {
  const shop = normShop(query.shop);
  if (!shop || !callbackHmacOk(query)) throw bad("החתימה של Shopify לא תקינה.", 401);
  const st = await S.getJSON(`shopify:state:${query.state}`);
  if (!st || st.shop !== shop) throw bad("הבקשה פגה או לא התחילה כאן. התחל שוב מדף המותג.", 401);
  await S.del(`shopify:state:${query.state}`);
  const t = await tokenRequest(shop, { client_id: app().id, client_secret: app().secret, code: String(query.code || ""), expiring: "1" });
  await saveTok(t);
  return afterConnect(shop, siteUrl(req), "owner");
}
// Try to connect without a click (client credentials). If the store is in another organization, say how instead.
async function connect(shopIn, by) {
  // A brand id ("BR-001") or name first: a bare word would otherwise read as "<word>.myshopify.com".
  const b = /\./.test(String(shopIn || "")) ? null : await brandOf(shopIn);
  const planned = b && !normShop(b.shop) && (/[a-z0-9][a-z0-9-]*\.myshopify\.com/i.exec(String(b.shop || "")) || [])[0];
  const shop = b ? (planned ? normShop(planned) : await shopFor(b)) : normShop(shopIn);
  if (!shop) throw bad("כתובת חנות לא תקינה: xxx.myshopify.com או מזהה מותג.");
  if (legacyOn() && shop === legacyShop()) return afterConnect(shop, siteUrl(), by);
  if (!appOn()) return { ok: false, shop, error: "חסרים SHOPIFY_CLIENT_ID ו-SHOPIFY_CLIENT_SECRET בהגדרות Vercel.", owner_steps: OWNER_APP_STEPS(siteUrl()) };
  try {
    await S.del(tokKey(shop));
    await saveTok(await tokenRequest(shop, { grant_type: "client_credentials", client_id: app().id, client_secret: app().secret }));
  } catch (e) {
    return { ok: false, shop, error: e.message, connect_url: `${siteUrl()}/api/shopify?op=install&shop=${encodeURIComponent(shop)}`, note: "החנות לא באותו ארגון כמו האפליקציה (או שהאפליקציה לא מותקנת בה). הבעלים לוחץ על הקישור, מתחבר ל-Shopify ומאשר." };
  }
  return afterConnect(shop, siteUrl(), by);
}
// After a store connects: its webhooks, and its brand moves to "connected".
async function afterConnect(shop, site, by) {
  const out = { ok: true, shop };
  try { out.webhooks = await ensureWebhooks(shop, site); } catch (e) { out.webhooks = { error: e.message }; }
  const brands = await M.list("brand");
  // The brand of this store; a brand prepared before the store existed may hold it inside a note ("x.myshopify.com (requested)").
  let b = brands.find((x) => normShop(x.shop) === shop);
  if (!b) {
    b = brands.find((x) => !normShop(x.shop) && String(x.shop || "").toLowerCase().includes(shop));
    if (b) b = await M.setSystem("brand", b.id, { shop }, by);
  }
  if (b) {
    out.brand = b.id;
    const first = ["planning", "store_created"].includes(b.status || "planning");
    if (first) {
      await M.setSystem("brand", b.id, { status: "connected" }, by);
      // The first connection builds what was prepared: every product as a draft, then the store's setup.
      try { out.build = await buildStore(b.id, by); } catch (e) { out.build = { error: e.message.slice(0, 300) }; }
    }
  }
  return out;
}
async function ensureWebhooks(shop, site) {
  if (!site || /localhost|127\.0\.0\.1/.test(site)) return { skipped: "no public address" };
  const uri = `${site}/api/shopify`;
  const d = await gql(shop, `{ webhookSubscriptions(first: 50) { nodes { id topic uri } } }`);
  const have = new Set((d.webhookSubscriptions.nodes || []).filter((w) => w.uri === uri).map((w) => w.topic));
  const added = [], failed = [];
  for (const topic of WEBHOOK_TOPICS) {
    if (have.has(topic)) continue;
    const r = await gql(shop, `mutation($t: WebhookSubscriptionTopic!, $w: WebhookSubscriptionInput!) { webhookSubscriptionCreate(topic: $t, webhookSubscription: $w) { webhookSubscription { id } userErrors { field message } } }`, { t: topic, w: { uri } });
    const err = userErrors(r.webhookSubscriptionCreate);
    if (err) failed.push(`${topic}: ${err}`); else added.push(topic);
  }
  return { uri, added, existing: [...have], failed };
}
async function disconnect(shop) { await S.del(tokKey(normShop(shop))); return { ok: true }; }

// ---------- products ----------
const escH = H.esc;
const lines = (t) => String(t || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
// "מידה: XS, S, M" → { name, values }. Up to three options.
function parseOptions(text) {
  const out = [];
  for (const l of lines(text)) {
    const m = /^([^:：]+)[:：](.+)$/.exec(l);
    if (!m) throw bad(`אפשרות לא תקינה: "${l}". צריך "שם: ערך, ערך".`);
    const values = [...new Set(m[2].split(/[,،]/).map((v) => v.trim()).filter(Boolean))];
    if (!values.length) throw bad(`לאפשרות "${m[1].trim()}" אין ערכים.`);
    out.push({ name: m[1].trim(), values });
  }
  if (out.length > 3) throw bad("Shopify מקבל עד 3 אפשרויות למוצר.");
  return out;
}
// Size guide: lines with "|" are table rows ("מידה | היקף חזה | משקל", first row = headings; outer pipes and
// "---" separator rows are fine), any other line is a paragraph (how to measure).
function sizeGuideHtml(text) {
  const out = [];
  let rows = [];
  const flush = () => {
    if (!rows.length) return;
    const [head, ...body] = rows;
    out.push(`<table class="storehq-size-guide"><thead><tr>${head.map((c) => `<th>${escH(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${escH(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    rows = [];
  };
  for (const l of lines(text)) {
    if (!l.includes("|")) { flush(); out.push(`<p>${escH(l)}</p>`); continue; }
    const cells = l.split("|").map((c) => c.trim());
    if (cells[0] === "") cells.shift();
    if (cells.length && cells[cells.length - 1] === "") cells.pop();
    if (!cells.length || cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    rows.push(cells);
  }
  flush();
  return out.join("");
}
function descriptionHtml(p) {
  const parts = [];
  for (const para of String(p.description || "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) parts.push(`<p>${escH(para).replace(/\n/g, "<br>")}</p>`);
  const b = lines(p.bullets).map((x) => x.replace(/^[-•*]\s*/, ""));
  if (b.length) parts.push(`<ul>${b.map((x) => `<li>${escH(x)}</li>`).join("")}</ul>`);
  const sg = sizeGuideHtml(p.size_guide);
  if (sg) parts.push(`<h3>מדריך מידות</h3>${sg}`);
  return parts.length ? `<div dir="rtl" lang="he">${parts.join("")}</div>` : "";
}
const plain = (t) => String(t || "").replace(/\s+/g, " ").trim();
const money = (n) => (n == null ? undefined : (Math.round(Number(n) * 100) / 100).toFixed(2));
function skuPart(v) { const x = String(v).normalize("NFKD").replace(/[^\w]+/g, "").toUpperCase(); return x || hash(v).slice(0, 4).toUpperCase(); }

// The productSet input for one product, and what blocks or weakens it. Pure: the preview and the push both use it.
function buildProduct(p, sup, brand) {
  const errors = [], warnings = [];
  const title = plain(p.store_title || p.name);
  if (!p.price) errors.push("חסר מחיר מכירה (price).");
  if (p.compare_at_price != null && p.price != null && p.compare_at_price <= p.price) warnings.push("מחיר לפני הנחה לא גבוה מהמחיר: לא יוצג כהנחה.");
  if (p.stage === "killed") errors.push("המוצר נפסל (stage=killed).");
  // Suppliers: per-order dropshipping, no minimum order (owner's rule).
  if (!sup) warnings.push("אין ספק מקושר (supplier): הזמנות לא ינותבו לספק אוטומטית.");
  else {
    if (sup.status === "rejected") errors.push(`הספק ${sup.id} נפסל.`);
    if (sup.moq != null && sup.moq > 1) errors.push(`לספק ${sup.id} יש מינימום הזמנה ${sup.moq}: הכלל הוא דרופשיפינג לפי הזמנה, בלי מינימום.`);
    if (sup.moq == null) warnings.push(`לא ידוע אם לספק ${sup.id} יש מינימום הזמנה: לוודא שהוא 1.`);
  }
  // Images: ours only.
  const imgs = lines(p.images);
  for (const u of imgs) {
    let host = "";
    try { const x = new URL(u); if (x.protocol !== "https:") throw 0; host = x.hostname; } catch { errors.push(`קישור תמונה לא תקין (צריך https): ${u.slice(0, 80)}`); continue; }
    if (FOREIGN_IMAGES.test(host)) errors.push(`תמונה מ-${host} היא של ספק או מרקטפלייס: זכויות יוצרים. רק תמונות שלנו.`);
  }
  if (!imgs.length) warnings.push("אין תמונות: המוצר יעלה בלי תמונות.");
  if (!p.description) warnings.push("אין תיאור (description).");
  else if (!/[֐-׿]/.test(p.description)) warnings.push("התיאור לא בעברית.");
  if (!p.size_guide && /רתמ|קולר|בגד|מעיל|נעל|מידה/.test(`${p.name} ${p.options || ""}`)) warnings.push("מוצר עם מידות בלי מדריך מידות (size_guide): סיכון החלפות.");
  let options = [];
  try { options = parseOptions(p.options); } catch (e) { errors.push(e.message); }

  const prefix = (p.sku || p.id).replace(/\s+/g, "-").toUpperCase();
  const base = {
    price: money(p.price), compareAtPrice: p.compare_at_price ? money(p.compare_at_price) : undefined,
    inventoryPolicy: "CONTINUE", taxable: true,
    inventoryItem: { tracked: false, requiresShipping: true, ...(p.cost != null ? { cost: money(p.cost) } : {}) },
  };
  let productOptions, variants;
  if (!options.length) {
    productOptions = [{ name: "Title", position: 1, values: [{ name: "Default Title" }] }];
    variants = [{ ...base, sku: prefix, optionValues: [{ optionName: "Title", name: "Default Title" }] }];
  } else {
    productOptions = options.map((o, i) => ({ name: o.name, position: i + 1, values: o.values.map((name) => ({ name })) }));
    let combos = [[]];
    for (const o of options) combos = combos.flatMap((c) => o.values.map((v) => [...c, { optionName: o.name, name: v }]));
    if (combos.length > 100) errors.push(`יותר מדי וריאנטים (${combos.length}).`);
    variants = combos.slice(0, 100).map((c, i) => ({ ...base, position: i + 1, sku: [prefix, ...c.map((x) => skuPart(x.name))].join("-"), optionValues: c }));
  }
  const metafields = [
    { namespace: "storehq", key: "record_id", type: "single_line_text_field", value: p.id },
    sup ? { namespace: "storehq", key: "supplier_id", type: "single_line_text_field", value: sup.id } : null,
    sup && sup.url ? { namespace: "storehq", key: "supplier_url", type: "url", value: sup.url } : null,
    p.size_guide ? { namespace: "storehq", key: "size_guide", type: "multi_line_text_field", value: String(p.size_guide).slice(0, 5000) } : null,
  ].filter(Boolean);
  const desc = plain(p.description);
  const input = {
    title, handle: p.handle || p.id.toLowerCase(), descriptionHtml: descriptionHtml(p),
    vendor: (brand && brand.name) || undefined, tags: ["storehq", p.id],
    seo: { title: title.slice(0, 70), description: desc ? desc.slice(0, 160) : undefined },
    productOptions, variants, metafields,
    files: imgs.map((u, i) => ({ originalSource: u, alt: `${title}${imgs.length > 1 ? ` ${i + 1}` : ""}`.slice(0, 500), contentType: "IMAGE" })),
  };
  if (p.handle && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.handle)) errors.push("handle: רק אותיות קטנות באנגלית, ספרות ומקפים.");
  return { input, errors, warnings, imagesHash: hash(imgs) };
}

async function productContext(id, brandRef) {
  const p = await M.get("product", id);
  if (!p) throw bad(`אין מוצר ${id}.`, 404);
  const sup = p.supplier ? await M.get("supplier", p.supplier) : null;
  const brand = (brandRef && (await brandOf(brandRef))) || (p.brand ? await M.get("brand", p.brand) : null);
  return { p, sup, brand };
}

// Write one product to its brand's store. A new product is always a draft; an existing one keeps its status.
async function pushProduct(id, opts, by) {
  const { p, sup, brand } = await productContext(id, opts && opts.brand);
  const built = buildProduct(p, sup, brand);
  const preview = { title: built.input.title, handle: built.input.handle, variants: built.input.variants.length, options: built.input.productOptions.map((o) => `${o.name}: ${o.values.map((v) => v.name).join(", ")}`), images: built.input.files.length, price: built.input.variants[0] && built.input.variants[0].price };
  if (built.errors.length) return { ok: false, id: p.id, errors: built.errors, warnings: built.warnings, preview };
  if (opts && opts.dry_run) return { ok: true, dry_run: true, id: p.id, warnings: built.warnings, preview, input: built.input };
  const shop = await shopFor(brand);
  const input = { ...built.input };
  let existing = null;
  if (p.shopify_id) existing = { id: p.shopify_id };
  else {
    const d = await gql(shop, `query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id status } }`, { h: input.handle });
    existing = d.productByIdentifier;
  }
  if (!existing) input.status = "DRAFT";
  // Pictures only when they changed, so a re-push doesn't upload them again.
  if (existing && p.shopify_images_hash === built.imagesHash) delete input.files;
  const d = await gql(shop, `mutation($i: ProductSetIdentifiers, $p: ProductSetInput!) { productSet(identifier: $i, input: $p, synchronous: true) { product { id handle status } userErrors { field message code } } }`,
    { i: existing ? { id: existing.id } : { handle: input.handle }, p: input });
  const err = userErrors(d.productSet);
  if (err || !d.productSet.product) return { ok: false, id: p.id, errors: [`Shopify: ${err || "no product returned"}`], warnings: built.warnings, preview };
  const sp = d.productSet.product;
  const admin = adminUrl(shop, sp.id, "products");
  await M.setSystem("product", p.id, { shopify_id: sp.id, shopify_status: String(sp.status || "").toLowerCase(), shopify_pushed: now(), shopify_admin_url: admin, shopify_images_hash: built.imagesHash, shopify_shop: shop }, by);
  return { ok: true, id: p.id, shop, shopify_id: sp.id, status: sp.status, admin_url: admin, created: !existing, warnings: built.warnings, preview };
}

// An approved request of this kind that names this record (and, when given, this version of its content).
async function approved(kind, ref, mark) {
  const all = await M.list("approval", { kind });
  const mine = all.filter((a) => `${a.related || ""} ${a.title}`.includes(ref) && (!mark || `${a.title} ${a.related || ""}`.includes(mark)));
  return { yes: mine.find((a) => a.status === "approved") || null, open: mine.find((a) => ["pending", "changes"].includes(a.status)) || null, rejected: mine.find((a) => a.status === "rejected") || null };
}

// Make a product visible on the online store: only with the owner's approval (publish).
async function publishProduct(id, by) {
  const { p, brand } = await productContext(id);
  if (!p.shopify_id) throw bad(`${p.id} עוד לא נשלח לשופיפיי. קודם shopify_push_product.`, 409);
  const a = await approved("publish", p.id, "Shopify");
  if (!a.yes) {
    if (a.open) return { ok: false, waiting: a.open.id, note: `מחכה לאישור הבעלים (${a.open.id}).` };
    const req = await M.save("approval", {
      title: `פרסום ${p.id} בחנות Shopify: ${p.store_title || p.name}`.slice(0, 300), kind: "publish",
      recommendation: `המוצר מוכן כטיוטה בחנות${brand ? ` של ${brand.name}` : ""}. אישור יהפוך אותו לפעיל ויפרסם אותו בערוץ החנות המקוונת. כדאי לעבור על הטיוטה בניהול Shopify לפני האישור.`,
      evidence: `${p.shopify_admin_url || ""}`, related: `${p.id}${brand ? ` ${brand.id}` : ""}`,
    }, null, by);
    return { ok: false, requested: req.id, note: `נפתחה בקשת אישור ${req.id}. אחרי אישור, להריץ שוב.` };
  }
  const shop = p.shopify_shop || (await shopFor(brand));
  const d = await gql(shop, `mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { product { id status } userErrors { field message } } }`, { p: { id: p.shopify_id, status: "ACTIVE" } });
  const err = userErrors(d.productUpdate);
  if (err) throw bad(`Shopify: ${err}`, 502);
  const pubs = await gql(shop, `{ publications(first: 20) { nodes { id name } } }`);
  const online = (pubs.publications.nodes || []).find((x) => /online store/i.test(x.name));
  let channel = "לא נמצא ערוץ Online Store";
  if (online) {
    const r = await gql(shop, `mutation($id: ID!, $in: [PublicationInput!]!) { publishablePublish(id: $id, input: $in) { userErrors { field message } } }`, { id: p.shopify_id, in: [{ publicationId: online.id }] });
    channel = userErrors(r.publishablePublish) || "Online Store";
  }
  await M.setSystem("product", p.id, { shopify_status: "active" }, by);
  return { ok: true, id: p.id, status: "ACTIVE", channel, approval: a.yes.id };
}

// ---------- the store itself ----------
const OWNER_APP_STEPS = (site) => [
  "ב-dev.shopify.com (אותו חשבון של החנות): Apps ← Create app ← \"Store HQ\".",
  `בגרסה של האפליקציה: App URL ‏${site || "<כתובת Store HQ>"}, Redirect URL ‏${site || "<כתובת Store HQ>"}/shopify/callback, ו-Access scopes: ${SCOPES.join(", ")}. ב-Protected customer data: לבקש גישה להזמנות (בלי שמות ופרטי קשר; Store HQ שומר רק עיר). Release.`,
  "Install על החנות (Dev Dashboard ← האפליקציה ← Install app ← בחירת החנות).",
  "להעתיק Client ID ו-Client secret להגדרות Vercel: SHOPIFY_CLIENT_ID ו-SHOPIFY_CLIENT_SECRET (Production), ו-Redeploy.",
  "בדף המותג ב-Store HQ: \"חיבור לשופיפיי\". אם החנות באותו ארגון, זה מתחבר לבד; אחרת Shopify יבקש לאשר.",
];
const OWNER_STORE_STEPS = [
  "לפתוח חנות ב-shopify.com עם מדינה ישראל (המטבע ₪ נקבע לפי המדינה). Basic: ‏29$ לחודש בתשלום שנתי, 39$ בחודשי (אישור כסף).",
  "Settings ← Languages: להוסיף עברית ולהגדיר אותה כשפת ברירת המחדל (אי אפשר דרך ה-API).",
  "Settings ← General: אזור זמן ירושלים, מטבע ILS.",
  "Settings ← Payments: Shopify Payments לא זמין בישראל. לבחור ספק סליקה ישראלי (Grow, PayPlus, Cardcom, Pelecard, Allpay); עמלות וחוזה = אישור כסף ומשפט.",
  "Online Store ← Themes: תבנית חינמית של Shopify (Horizon או Dawn); Store HQ בודק אם היא מוגדרת לימין-לשמאל ומתקן אם מבקשים.",
  "התקנת אפליקציית הספק (BuckyDrop / HyperSKU / CJ, לפי הספק שנבחר) וחיבור הווריאנטים שלנו למוצר שלו, כדי שכל הזמנה תעבור אליו אוטומטית. בלי מינימום, בלי מלאי.",
  "דומיין והסרת סיסמת החנות בהשקה: אישור כסף ופרסום.",
];

function contactLines(b) {
  return [b.business_name && `שם העסק: ${b.business_name}`, b.business_id && `מספר עוסק / ח״פ: ${b.business_id}`, b.business_address && `כתובת: ${b.business_address}`, b.support_email && `מייל: ${b.support_email}`, b.support_whatsapp && `וואטסאפ: ${b.support_whatsapp}`].filter(Boolean);
}
const ul = (arr) => `<ul>${arr.map((x) => `<li>${escH(x)}</li>`).join("")}</ul>`;
const ps = (arr) => arr.filter(Boolean).map((x) => `<p>${escH(x)}</p>`).join("");
const rtl = (inner) => `<div dir="rtl" lang="he">${inner}</div>`;
function shippingText(b) {
  return [b.shipping_days && `זמן משלוח: ${b.shipping_days}.`, b.shipping_price != null && `מחיר משלוח: ${b.shipping_price} ₪.`, b.free_shipping_over != null && `משלוח חינם בהזמנה מעל ${b.free_shipping_over} ₪.`].filter(Boolean);
}
// Pages, written from the brand record. Drafts (hidden) until the owner publishes the store.
function pageTemplates(b, products) {
  const missing = [];
  if (!b.promise) missing.push("promise (ההבטחה והמיצוב) לעמוד אודות");
  if (!contactLines(b).length) missing.push("פרטי העסק והשירות לעמוד יצירת קשר");
  if (!b.shipping_days) missing.push("shipping_days לשאלות הנפוצות");
  const pages = [
    { handle: "about", title: "אודות", body: b.promise ? rtl(ps(String(b.promise).split(/\n\s*\n/))) : null },
    { handle: "contact", title: "יצירת קשר", body: contactLines(b).length ? rtl(ps(["אנחנו כאן לכל שאלה על מוצר, מידה או הזמנה."]) + ul(contactLines(b))) : null },
    { handle: "faq", title: "שאלות נפוצות", body: rtl([
      b.shipping_days ? `<h3>כמה זמן לוקח המשלוח?</h3>${ps(shippingText(b))}` : "",
      `<h3>אפשר לבטל הזמנה?</h3>${ps([`כן. אפשר לבטל עסקה בתוך ${b.returns_days || 14} ימים מקבלת המוצר, לפי חוק הגנת הצרכן. הפרטים המלאים במדיניות הביטולים וההחזרות.`])}`,
      b.size_exchange ? `<h3>ומה אם המידה לא מתאימה?</h3>${ps(String(b.size_exchange).split(/\n\s*\n/))}` : "",
      contactLines(b).length ? `<h3>איך יוצרים קשר?</h3>${ul(contactLines(b))}` : "",
    ].join("")) },
  ];
  const guides = products.filter((p) => p.size_guide);
  if (guides.length) pages.push({ handle: "size-guide", title: "מדריך מידות", body: rtl(guides.map((p) => `<h3>${escH(p.store_title || p.name)}</h3>${sizeGuideHtml(p.size_guide)}`).join("") + ps(["מודדים את היקף החזה בחלק הרחב ביותר, מאחורי הרגליים הקדמיות. בין שתי מידות, בוחרים את הגדולה."])) });
  return { pages: pages.filter((x) => x.body), missing };
}
// Policies: drafts by Store HQ, written to the store only after the owner approves this exact text (legal).
function policyTemplates(b) {
  const days = b.returns_days || 14;
  const contact = contactLines(b);
  return {
    REFUND_POLICY: rtl(`<h2>מדיניות ביטולים והחזרות</h2>${ps([
      `ניתן לבטל עסקה בתוך ${days} ימים מיום קבלת המוצר או מיום קבלת מסמך פרטי העסקה, לפי המאוחר, בהתאם לחוק הגנת הצרכן, התשמ״א-1981, ולתקנות הגנת הצרכן (ביטול עסקה), התשע״א-2010.`,
      "הודעת ביטול נמסרת בכתב (מייל או וואטסאפ) או בכל דרך שבה נעשתה ההזמנה, עם מספר ההזמנה.",
      "בביטול שאינו בשל פגם: ייגבו דמי ביטול בשיעור 5% ממחיר העסקה או 100 ₪, הנמוך מביניהם. המוצר יוחזר באריזתו, בלי שימוש ובלי פגם.",
      "בביטול בשל פגם או אי-התאמה לתיאור: לא ייגבו דמי ביטול, והעסק יישא בעלות ההחזרה.",
      "ההחזר הכספי יבוצע בתוך 14 ימים מקבלת הודעת הביטול, באמצעי התשלום שבו שולם.",
      b.size_exchange ? String(b.size_exchange) : null,
    ])}${contact.length ? ul(contact) : ""}`),
    SHIPPING_POLICY: rtl(`<h2>מדיניות משלוחים</h2>${ps([...shippingText(b), "המוצרים נשלחים ישירות מהספק שלנו, ולכן כל פריט עשוי להגיע בחבילה נפרדת. מספר מעקב נשלח כשהחבילה יוצאת.", "אם חבילה מתעכבת מעבר לזמן שצוין, פנו אלינו ונבדוק מול חברת השילוח."])}`),
    PRIVACY_POLICY: rtl(`<h2>מדיניות פרטיות</h2>${ps([
      "אנחנו אוספים רק את הפרטים שצריך כדי לספק את ההזמנה: שם, כתובת למשלוח, טלפון ומייל, ופרטי התשלום שמעובדים אצל ספק הסליקה בלבד ולא נשמרים אצלנו.",
      "הפרטים מועברים רק למי שצריך אותם כדי למסור את ההזמנה: הספק וחברת השילוח, וספק הסליקה. איננו מוכרים מידע.",
      "האתר משתמש בעוגיות לתפעול החנות ולמדידת פרסום. אפשר לחסום עוגיות בדפדפן.",
      "אפשר לבקש לעיין במידע שלכם, לתקן אותו או למחוק אותו, לפי חוק הגנת הפרטיות, התשמ״א-1981.",
    ])}${contact.length ? ul(contact) : ""}`),
    TERMS_OF_SERVICE: rtl(`<h2>תקנון האתר</h2>${ps([
      `האתר מופעל על ידי ${b.business_name || "<שם העסק>"}${b.business_id ? ` (${b.business_id})` : ""}. ההזמנה באתר מיועדת לבני 18 ומעלה עם אמצעי תשלום בתוקף.`,
      "המחירים באתר בשקלים וכוללים מע״מ, אלא אם נכתב אחרת. דמי המשלוח מוצגים לפני התשלום.",
      "התמונות להמחשה. אם מוצר אזל, נודיע ונחזיר את התשלום במלואו.",
      "ביטולים והחזרות לפי מדיניות הביטולים וההחזרות, ומשלוחים לפי מדיניות המשלוחים.",
      "סמכות השיפוט לבתי המשפט בישראל.",
    ])}`),
    ...(contact.length ? { CONTACT_INFORMATION: rtl(ul(contact)) } : {}),
  };
}

// The legal request for this exact policy text: approved, rejected, or waiting (opened when missing). Before the
// store exists (force false) it opens nothing while the business details are missing, since they change the text.
const BIZ_FIELDS = ["business_name", "business_id", "support_email"];
async function policyRequest(brand, by, force) {
  const text = policyTemplates(brand);
  const mark = `#${hash(text)}`;
  const missingBiz = BIZ_FIELDS.filter((k) => !brand[k]);
  const a = await approved("legal", brand.id, mark);
  if (a.yes) return { text, mark, yes: a.yes.id, missing: missingBiz };
  if (a.rejected) return { text, mark, rejected: a.rejected.id, missing: missingBiz };
  if (a.open) return { text, mark, waiting: a.open.id, missing: missingBiz };
  if (!force && missingBiz.length) return { text, mark, missing: missingBiz };
  const req = await M.save("approval", {
    title: `נוסח המדיניות בחנות של ${brand.name} ${mark}`, kind: "legal",
    recommendation: `טיוטות תקנון, ביטולים והחזרות, משלוחים, פרטיות ויצירת קשר לפי חוק הגנת הצרכן ותקנות ביטול עסקה (14 יום, דמי ביטול עד 5% או 100 ₪, הנמוך). מומלץ שעו״ד יעבור לפני אישור.${missingBiz.length ? ` חסר במותג: ${missingBiz.join(", ")}.` : ""} אחרי אישור, Store HQ כותב בדיוק את הנוסח הזה לחנות.`,
    evidence: Object.entries(text).map(([k, v]) => `### ${k}\n${v.replace(/<\/(p|li|h2|h3)>/g, "\n").replace(/<[^>]+>/g, "").replace(/\n{2,}/g, "\n").trim()}`).join("\n\n").slice(0, 19000),
    related: brand.id,
  }, null, by);
  return { text, mark, waiting: req.id, missing: missingBiz };
}

// Everything that can be ready before the store exists: the pages' text, the policy request, and each product's
// exact draft (dry run). Nothing is sent anywhere.
async function prepareStore(brand, by) {
  const products = (await M.list("product")).filter((p) => p.brand === brand.id && p.stage !== "killed");
  const { pages, missing } = pageTemplates(brand, products);
  const pr = await policyRequest(brand, by, false);
  const items = [];
  for (const p of products) {
    const sup = p.supplier ? await M.get("supplier", p.supplier) : null;
    const b = buildProduct(p, sup, brand);
    items.push({ id: p.id, title: b.input.title, handle: b.input.handle, variants: b.input.variants.length, price: b.input.variants[0] && b.input.variants[0].price, ready: !b.errors.length, errors: b.errors, warnings: b.warnings });
  }
  return {
    pages: pages.map((x) => ({ handle: x.handle, title: x.title })), pages_missing: missing,
    policies: pr.yes ? { approved: pr.yes } : pr.rejected ? { rejected: pr.rejected } : pr.waiting ? { waiting: pr.waiting } : { missing: pr.missing, note: `קודם למלא במותג: ${pr.missing.join(", ")}; אז נפתחת בקשת האישור המשפטי לנוסח.` },
    products: items,
    on_connect: "בחיבור הראשון של החנות Store HQ מעלה לבד את כל המוצרים כטיוטות, יוצר את העמודים כטיוטות מוסתרות, מוסיף עברית, רושם webhooks, וכותב את המדיניות אם הנוסח אושר.",
  };
}

// The first connection: products as drafts, then the store's setup; the result goes on the brand's report.
async function buildStore(brandId, by) {
  const products = (await M.list("product")).filter((p) => p.brand === brandId && p.stage !== "killed" && !p.shopify_id);
  const pushed = [], failed = [];
  for (const p of products) {
    try {
      const r = await pushProduct(p.id, {}, by);
      if (r.ok) pushed.push(p.id); else failed.push(`${p.id}: ${(r.errors || []).join("; ")}`.slice(0, 300));
    } catch (e) { failed.push(`${p.id}: ${e.message}`.slice(0, 300)); }
  }
  let setup;
  try { setup = await setupStore(brandId, {}, by); } catch (e) { setup = { ok: false, error: e.message.slice(0, 300) }; }
  const lines2 = ["", "**מוצרים בחיבור הראשון**", ...pushed.map((id) => `- ${id} נשלח כטיוטה`), ...failed.map((x) => `- ✗ ${x}`)];
  if (products.length) {
    const b = await M.get("brand", brandId);
    await M.setSystem("brand", brandId, { setup_report: `${b.setup_report || ""}\n${lines2.join("\n")}`.trim().slice(0, 19000) }, by);
  }
  return { pushed, failed, setup: setup && { ok: setup.ok, policies: setup.policies, owner_steps: setup.owner_steps, error: setup.error } };
}

const SHOP_QUERY = `{ shop { name myshopifyDomain currencyCode ianaTimezone primaryDomain { url } }
  shopLocales { locale primary published }
  themes(first: 20) { nodes { id name role } }
  pages(first: 100) { nodes { id handle title body isPublished } } }`;

// Check the store and set up everything that doesn't need the owner. Returns a report and the owner's steps.
async function setupStore(brandRef, opts, by) {
  const brand = await brandOf(brandRef);
  if (!brand) throw bad(`אין מותג ${brandRef}.`, 404);
  opts = opts || {};
  if (!normShop(brand.shop)) {
    const a = await approved("money", brand.id, "Shopify");
    let req = a.yes || a.open;
    if (!req && !a.rejected) {
      req = await M.save("approval", {
        title: `פתיחת חנות Shopify Basic למותג ${brand.name}`, kind: "money",
        recommendation: "Shopify Basic: ‏29$ לחודש בתשלום שנתי (39$ בחודשי), בלי עמלת עסקה מעבר לסליקה כשמשתמשים בספק סליקה חיצוני (לבדוק בעמוד התמחור בעת הפתיחה). אחרי הפתיחה Store HQ מחבר את החנות, מעלה מוצרים כטיוטות ובונה עמודים בעברית.",
        alternatives: "להמשיך בלי חנות (רק דף נחיתה לבדיקה) עד שניסוי המודעות הראשון מצליח.",
        evidence: "https://www.shopify.com/pricing", related: brand.id,
      }, null, by);
    }
    const prepared = await prepareStore(brand, by);
    return { ok: false, brand: brand.id, stage: "no_store", approval: req ? req.id : null, prepared, owner_steps: [...OWNER_STORE_STEPS, ...OWNER_APP_STEPS(siteUrl())], note: "אחרי פתיחת החנות: לשמור את הכתובת xxx.myshopify.com בשדה shop של המותג ולחבר (shopify_connect). בחיבור הראשון הכל נבנה לבד." };
  }
  const shop = normShop(brand.shop);
  const d = await gql(shop, SHOP_QUERY);
  const checks = [], done = [], owner = [];
  const ok = (cond, good, fix) => { checks.push(`${cond ? "✓" : "✗"} ${good}`); if (!cond && fix) owner.push(fix); };
  ok(d.shop.currencyCode === "ILS", `מטבע ${d.shop.currencyCode}`, "Settings ← General ← Store currency: ‏ILS (₪).");
  ok(/Jerusalem|Tel_Aviv/.test(d.shop.ianaTimezone || ""), `אזור זמן ${d.shop.ianaTimezone}`, "Settings ← General: אזור זמן ירושלים.");
  const locales = d.shopLocales || [];
  const he = locales.find((l) => l.locale === "he");
  if (!he) {
    const r = await gql(shop, `mutation { shopLocaleEnable(locale: "he") { shopLocale { locale published } userErrors { field message } } }`);
    const e = userErrors(r.shopLocaleEnable);
    if (e) checks.push(`✗ הוספת עברית: ${e}`); else done.push("עברית נוספה כשפה בחנות.");
  }
  ok(!!(he && he.primary), "עברית היא שפת ברירת המחדל", "Settings ← Languages: להגדיר עברית כברירת מחדל (Change default).");
  // Theme direction
  const main = (d.themes.nodes || []).find((t) => t.role === "MAIN");
  if (main) {
    try {
      const f = await gql(shop, `query($id: ID!) { theme(id: $id) { files(filenames: ["layout/theme.liquid"]) { nodes { filename body { ... on OnlineStoreThemeFileBodyText { content } } } } } }`, { id: main.id });
      const content = ((f.theme.files.nodes || [])[0] || {}).body?.content || "";
      const htmlTag = (/<html[^>]*>/i.exec(content) || [""])[0];
      const hasDir = /dir=/.test(htmlTag);
      if (hasDir) checks.push(`✓ התבנית "${main.name}" מגדירה כיוון כתיבה (${htmlTag.slice(0, 120)})`);
      else if (opts.rtl_patch && content) {
        const patched = content.replace(/<html([^>]*)>/i, `<html$1 dir="{% if request.locale.iso_code == 'he' or request.locale.iso_code == 'ar' %}rtl{% else %}ltr{% endif %}">`);
        await S.setJSON(`shopify:theme_backup:${shop}:${hash(main.id)}`, { theme: main.id, at: now(), content });
        const r = await gql(shop, `mutation($id: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) { themeFilesUpsert(themeId: $id, files: $files) { upsertedThemeFiles { filename } userErrors { field message } } }`,
          { id: main.id, files: [{ filename: "layout/theme.liquid", body: { type: "TEXT", value: patched } }] });
        const e = userErrors(r.themeFilesUpsert);
        if (e) checks.push(`✗ תיקון RTL בתבנית נכשל: ${e}`); else done.push(`התבנית "${main.name}" עודכנה לימין-לשמאל בעברית (גיבוי נשמר ב-Store HQ).`);
      } else checks.push(`✗ התבנית "${main.name}" לא מגדירה dir בתגית html: בעברית ייתכן שהיא תוצג משמאל לימין. להריץ שוב עם rtl_patch, או לבדוק בתצוגה מקדימה.`);
    } catch (e) { checks.push(`? לא הצלחתי לקרוא את קובץ התבנית: ${e.message.slice(0, 160)}`); }
  } else owner.push("Online Store ← Themes: להוסיף תבנית (Horizon או Dawn).");
  // Pages
  const products = (await M.list("product")).filter((p) => p.brand === brand.id || (!p.brand && p.shopify_shop === shop));
  const { pages, missing } = pageTemplates(brand, products);
  const have = new Map((d.pages.nodes || []).map((p) => [p.handle, p]));
  const written = (await S.hget("cfg", `shopify_pages:${shop}`)) || {};
  // Shopify rewrites the HTML it stores, so we keep two hashes per page: what we sent and what Shopify kept.
  // Old entries are a plain string (the hash we sent); refresh_pages lets those be rewritten once.
  const mark = (handle, sent, kept) => { written[handle] = { sent: hash(sent), kept: hash(kept == null ? sent : kept) }; };
  for (const pg of pages) {
    const cur = have.get(pg.handle);
    const w = written[pg.handle];
    if (!cur) {
      const r = await gql(shop, `mutation($p: PageCreateInput!) { pageCreate(page: $p) { page { id handle body } userErrors { field message } } }`, { p: { title: pg.title, handle: pg.handle, body: pg.body, isPublished: false } });
      const e = userErrors(r.pageCreate);
      if (e) checks.push(`✗ עמוד ${pg.title}: ${e}`); else { done.push(`עמוד "${pg.title}" נוצר כטיוטה מוסתרת.`); mark(pg.handle, pg.body, r.pageCreate.page?.body); }
      continue;
    }
    const ours = w && typeof w === "object" && w.kept === hash(cur.body);
    if (cur.body === pg.body || (ours && w.sent === hash(pg.body))) { checks.push(`✓ עמוד "${pg.title}" מעודכן`); continue; }
    // Only rewrite pages we wrote and nobody changed since (or, with refresh_pages, any page Store HQ created).
    if (ours || (w && opts.refresh_pages)) {
      const r = await gql(shop, `mutation($id: ID!, $p: PageUpdateInput!) { pageUpdate(id: $id, page: $p) { page { id body } userErrors { field message } } }`, { id: cur.id, p: { title: pg.title, body: pg.body } });
      const e = userErrors(r.pageUpdate);
      if (e) checks.push(`✗ עמוד ${pg.title}: ${e}`); else { done.push(`עמוד "${pg.title}" עודכן מפרטי המותג.`); mark(pg.handle, pg.body, r.pageUpdate.page?.body); }
    } else checks.push(`• עמוד "${pg.title}" נערך ב-Shopify ידנית, לא דרסתי${w ? " (refresh_pages: true כדי לכתוב אותו מחדש מפרטי המותג)" : ""}.`);
  }
  await S.hset("cfg", `shopify_pages:${shop}`, written);
  for (const m of missing) checks.push(`• חסר במותג: ${m}`);
  // Policies (legal): only the exact text the owner approved.
  // No legal request while the business details are missing: they are part of the text, so it would change again.
  const pr = await policyRequest(brand, by, false);
  let policies;
  if (pr.yes) {
    const res = [];
    for (const [type, body] of Object.entries(pr.text)) {
      const r = await gql(shop, `mutation($p: ShopPolicyInput!) { shopPolicyUpdate(shopPolicy: $p) { shopPolicy { id type } userErrors { field message } } }`, { p: { type, body } });
      res.push(`${type}: ${userErrors(r.shopPolicyUpdate) || "✓"}`);
    }
    policies = { written: res, approval: pr.yes };
    done.push(`המדיניות נכתבה לחנות לפי האישור ${pr.yes}.`);
  } else if (pr.rejected) policies = { rejected: pr.rejected, note: "הנוסח הזה נדחה; לעדכן את פרטי המותג או את התבנית ולהריץ שוב." };
  else if (pr.waiting) policies = { waiting: pr.waiting };
  else { policies = { missing: pr.missing }; owner.push(`פרטי העסק במותג (${pr.missing.join(", ")}): בלעדיהם אין נוסח מדיניות לאישור ואין עמוד יצירת קשר.`); }
  // Webhooks, so orders arrive by themselves.
  let webhooks;
  try { webhooks = await ensureWebhooks(shop, siteUrl()); } catch (e) { webhooks = { error: e.message.slice(0, 200) }; }
  if (webhooks && webhooks.failed && webhooks.failed.length) checks.push(`✗ webhooks: ${webhooks.failed.join("; ").slice(0, 300)} (בדרך כלל: לאשר גישה להזמנות ב-Protected customer data)`);
  // Products of this brand that are not on the store yet.
  const notPushed = products.filter((p) => !p.shopify_id && p.stage !== "killed").map((p) => p.id);
  if (notPushed.length) checks.push(`• מוצרים שעוד לא בחנות: ${notPushed.join(", ")} (shopify_push_product)`);
  const report = [`חנות ${d.shop.name} (${shop}), נבדק ${new Date().toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}`, "", "**בדיקות**", ...checks.map((c) => `- ${c}`),
    done.length ? "\n**מה עשיתי**" : "", ...done.map((x) => `- ${x}`),
    `\n**מדיניות**\n- ${policies.waiting ? `מחכה לאישור משפטי ${policies.waiting}` : policies.rejected ? `נדחתה (${policies.rejected})` : policies.missing ? `עוד לא נפתחה בקשת אישור: חסר במותג ${policies.missing.join(", ")}` : `נכתבה (${policies.approval})`}`,
    owner.length ? "\n**צריך אותך**" : "", ...owner.map((x) => `- ${x}`)].filter((x) => x !== "").join("\n");
  const fields = { setup_report: report.slice(0, 19000), checked: now() };
  if (["planning", "store_created", "connected"].includes(brand.status || "planning")) fields.status = "setup";
  await M.setSystem("brand", brand.id, fields, by);
  return { ok: true, brand: brand.id, shop, checks, done, owner_steps: owner, policies, webhooks, report };
}

async function status() {
  const brands = (await M.list("brand")).map((b) => ({ id: b.id, name: b.name, status: b.status, shop: b.shop || null, checked: b.checked || null }));
  return { app: appOn(), legacy_token: legacyOn(), api_version: API_VERSION(), scopes: SCOPES, connections: await connections(), brands, redirect_url: redirectUri(), owner_app_steps: appOn() ? undefined : OWNER_APP_STEPS(siteUrl()) };
}

module.exports = { normShop, appOn, legacyOn, legacyShop, token, gql, connections, brandOf, shopFor, installUrl, finishInstall, connect, disconnect, ensureWebhooks, callbackHmacOk, buildProduct, pushProduct, publishProduct, setupStore, prepareStore, buildStore, status, policyTemplates, pageTemplates, SCOPES, FOREIGN_IMAGES };
