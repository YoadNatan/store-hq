// Store HQ · competitor research that keeps itself up to date.
//
//   competitor records (model.js TYPES.competitor) hold what we know about each store or brand: facts and our own
//   summary, never their wording, reviews or pictures.
//   check()     reads a competitor's public catalogue (Shopify /products.json, WooCommerce Store API), keeps a slim
//               snapshot (cmpsnap:<id>), and writes what changed since the last check: new products, removed ones and
//               price moves in the products that compete with ours (the record's "match" words). A site that refuses
//               the server (Cloudflare and the like) gets a prepared browser check for Claude in the owner's browser,
//               whose result comes back through the same tool (items).
//   checkDue()  the clock runs it: every competitor whose check is due (check_days, default weekly), a few per tick.
//   compare()   one product against its competitors, side by side, with the gaps worth acting on.
// Discovery (finding new competitors in Israel and abroad) is the "חוקר מתחרים" agent (agents.js).
"use strict";
const S = require("./store.js");
const M = require("./model.js");

const bad = (m, status) => Object.assign(new Error(m), { status: status || 400, code: "bad_input" });
const now = () => new Date().toISOString();
const round = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const KEEP_HISTORY = 12;
const SNAP_MAX = 3000;

// Tests swap the network for a fake shop.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s) {
  return String(s || "").replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  }).replace(/\s+/g, " ").trim();
}
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

// One shape for every source: { key, title, price, compare, type, url, created, in_stock, reviews, rating }.
function fromShopify(p, base) {
  const vs = Array.isArray(p.variants) ? p.variants : [];
  const prices = vs.map((v) => num(v.price)).filter((n) => n != null);
  const compares = vs.map((v) => num(v.compare_at_price)).filter((n) => n != null && n > 0);
  return {
    key: `s${p.id}`, title: decode(p.title).slice(0, 120), price: prices.length ? Math.min(...prices) : null, compare: compares.length ? Math.max(...compares) : null,
    type: decode(p.product_type).slice(0, 80) || null, url: p.handle && base ? `${base}/products/${p.handle}` : null,
    created: String(p.created_at || p.published_at || "").slice(0, 10) || null, in_stock: vs.length ? vs.some((v) => v.available !== false) : null, sizes: vs.length,
  };
}
function fromWoo(p) {
  const pr = p.prices || {};
  const unit = 10 ** (Number(pr.currency_minor_unit) || 0);
  const price = num(pr.price), regular = num(pr.regular_price);
  return {
    key: `w${p.id}`, title: decode(p.name).slice(0, 120), price: price != null ? round(price / unit) : null, compare: regular != null && regular !== price ? round(regular / unit) : null,
    type: (p.categories || []).map((c) => decode(c.name)).join(" / ").slice(0, 80) || null, url: p.permalink || null, created: null,
    in_stock: p.is_in_stock != null ? !!p.is_in_stock : null, reviews: num(p.review_count), rating: num(p.average_rating),
  };
}
// Items handed in by a browser check: either raw Shopify/WooCommerce objects or the slim shape (k,t,p,c,ty,u,d,s).
function fromAny(x, base) {
  if (!x || typeof x !== "object") return null;
  if (x.variants || x.handle) return fromShopify(x, base);
  if (x.prices && x.name != null) return fromWoo(x);
  const title = decode(x.title ?? x.t ?? x.name ?? "");
  if (!title) return null;
  return {
    key: String(x.key ?? x.k ?? x.id ?? title).slice(0, 80), title: title.slice(0, 120), price: num(x.price ?? x.p), compare: num(x.compare ?? x.c),
    type: x.type ?? x.ty ? decode(x.type ?? x.ty).slice(0, 80) : null, url: x.url ?? x.u ?? null, created: x.created ?? x.d ?? null,
    in_stock: x.in_stock ?? x.s ?? null, reviews: num(x.reviews ?? x.r), rating: num(x.rating),
  };
}

async function getJSON(url) {
  if (fetcher) return fetcher(url);
  await require("./actions.js").publicUrl(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; StoreHQ/1.0)", Accept: "application/json" } });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !/json/.test(type)) return { status: r.status, json: null, blocked: r.status === 403 || r.status === 429 || r.status === 503 || (r.ok && /html/.test(type)) };
    return { status: r.status, json: await r.json() };
  } catch (e) {
    return { status: 0, json: null, error: e.name === "AbortError" ? "timeout" : String(e.message || e).slice(0, 200) };
  } finally { clearTimeout(timer); }
}

// The public catalogue of a store: Shopify first, then WooCommerce. { platform, items, total } or { blocked, status }.
async function fetchCatalog(siteUrl) {
  let base;
  try { base = new URL(String(siteUrl)).origin; } catch { throw bad("url: a full http(s) address."); }
  const tried = [];
  // Shopify
  let items = [];
  for (let page = 1; page <= 8; page++) {
    const r = await getJSON(`${base}/products.json?limit=250&page=${page}`);
    if (page === 1) tried.push({ api: "shopify", status: r.status, blocked: !!r.blocked });
    if (!r.json || !Array.isArray(r.json.products)) break;
    items = items.concat(r.json.products.map((p) => fromShopify(p, base)));
    if (r.json.products.length < 250 || items.length >= SNAP_MAX) break;
  }
  if (items.length) return { platform: "shopify", items, total: items.length, partial: items.length >= SNAP_MAX };
  // WooCommerce
  for (let page = 1; page <= 30; page++) {
    const r = await getJSON(`${base}/wp-json/wc/store/v1/products?per_page=100&page=${page}`);
    if (page === 1) tried.push({ api: "woocommerce", status: r.status, blocked: !!r.blocked });
    if (!Array.isArray(r.json)) break;
    items = items.concat(r.json.map(fromWoo));
    if (r.json.length < 100 || items.length >= SNAP_MAX) break;
  }
  if (items.length) return { platform: "woocommerce", items, total: items.length, partial: items.length >= SNAP_MAX };
  const blocked = tried.some((t) => t.blocked || t.status === 403);
  return { blocked, unsupported: !blocked, tried };
}

function matcher(match) {
  const parts = String(match || "").split("|").map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/[.*+?^${}()[\]\\]/g, "\\$&"));
  return parts.length ? new RegExp(parts.join("|"), "i") : null;
}
function median(arr) {
  const a = arr.slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : round((a[m - 1] + a[m]) / 2);
}
const ils = (n) => (n == null ? "–" : `${Number(n).toLocaleString("he-IL", { maximumFractionDigits: 2 })} ₪`);

// The code Claude runs on the competitor's own page (in the owner's browser) when the server is refused. It returns the
// slim items; Claude passes them to competitor_check. Only facts: names, prices, categories, stock, counts.
function browserSnippet(match) {
  const re = matcher(match);
  return `(async()=>{const o=location.origin,re=${re ? `new RegExp(${JSON.stringify(re.source)},"i")` : "null"};let a=[],pf="";
for(let p=1;p<=8;p++){const r=await fetch(o+"/products.json?limit=250&page="+p);if(!r.ok)break;const j=await r.json().catch(()=>null);if(!j||!j.products||!j.products.length)break;pf="shopify";a=a.concat(j.products.map(x=>({k:"s"+x.id,t:x.title,p:Math.min(...x.variants.map(v=>+v.price)),c:Math.max(0,...x.variants.map(v=>+v.compare_at_price||0))||null,ty:x.product_type,u:o+"/products/"+x.handle,d:(x.created_at||"").slice(0,10),s:x.variants.some(v=>v.available!==false)})));if(j.products.length<250)break}
if(!a.length)for(let p=1;p<=30;p++){const r=await fetch(o+"/wp-json/wc/store/v1/products?per_page=100&page="+p);if(!r.ok)break;const j=await r.json().catch(()=>null);if(!Array.isArray(j)||!j.length)break;pf="woocommerce";a=a.concat(j.map(x=>{const u=10**(+x.prices.currency_minor_unit||0);return{k:"w"+x.id,t:x.name,p:+x.prices.price/u,c:+x.prices.regular_price!==+x.prices.price?+x.prices.regular_price/u:null,ty:(x.categories||[]).map(c=>c.name).join(" / "),u:x.permalink,s:x.is_in_stock,r:x.review_count}}));if(j.length<100)break}
const total=a.length;if(total>300&&re)a=a.filter(x=>re.test(x.t+" "+(x.ty||"")));return JSON.stringify({platform:pf,total,items:a})})()`;
}

// A prepared browser check (one per competitor, refreshed, never duplicated) for a site that refuses the server.
async function browserTask(c, why) {
  const title = `בדיקת מתחרה בדפדפן: ${c.name}`;
  const existing = (await M.list("action")).find((a) => a.title === title);
  const fields = {
    title, kind: "check", area: "research", status: "ready", minutes: 2, channel: "none",
    why: `האתר של ${c.name} חוסם קריאה אוטומטית מהשרת (${why}). בדפדפן שלך הקטלוג הציבורי נפתח, וכך הבדיקה השבועית ממשיכה: מוצרים חדשים, מחירים ומלאי. בלי ניסוחים ובלי תמונות.`,
    steps: "1. לפתוח את השיחה עם Claude (עם Claude in Chrome ועם המחבר Store HQ).\n2. להדביק את ההנחיה למטה.\n3. Claude פותח את האתר, מריץ את הקוד בדף ושולח את התוצאה ל-Store HQ. אין מה לאשר ואין מה לשלוח החוצה.",
    links: `האתר | ${c.url}${c.ad_library_url ? `\nספריית המודעות | ${c.ad_library_url}` : ""}`,
    browser_prompt: `פתח בכרום את ${c.url}. כשהדף נטען, הרץ בו (javascript_tool) את הקוד הבא, וקח את ה-JSON שהוא מחזיר:\n\n${browserSnippet(c.match)}\n\nאחר כך קרא לכלי competitor_check של Store HQ עם id=${c.id} ועם platform, total ו-items מהתוצאה. אם יש קישור לספריית המודעות, פתח אותו ורשום ברשומה ${c.id} רק את מספר המודעות הפעילות ואת תאריך ההתחלה של הוותיקה (ads_active, ads_since). אל תעתיק ניסוחים, תמונות או ביקורות, ואל תמלא שום טופס.`,
  };
  return existing ? M.save("action", { ...fields, status: existing.status === "done" || existing.status === "skipped" ? "ready" : existing.status }, existing.id, "app") : M.save("action", fields, null, "app");
}

const ADLIB = (q) => `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IL&media_type=all&search_type=keyword_unordered&q=${encodeURIComponent(q)}`;
function domainOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; } }

// Check one competitor now. o.items: a browser check's result (then nothing is fetched). Returns what changed.
async function check(id, o = {}, by) {
  const c = await M.get("competitor", id);
  if (!c) throw bad(`No competitor ${id}.`, 404);
  const at = now();
  let cat;
  if (Array.isArray(o.items)) {
    const base = c.url ? (() => { try { return new URL(c.url).origin; } catch { return null; } })() : null;
    const items = o.items.slice(0, SNAP_MAX).map((x) => fromAny(x, base)).filter(Boolean);
    const total = Number.isFinite(Number(o.total)) ? Number(o.total) : items.length;
    cat = { platform: String(o.platform || "browser").slice(0, 30), items, total, partial: total > items.length, via: "browser" };
  } else {
    if (!c.url) throw bad(`${id} has no url to check.`);
    cat = await fetchCatalog(c.url);
  }
  const extra = {};
  if (!c.ad_library_url && (c.url || c.name)) extra.ad_library_url = ADLIB(domainOf(c.url) || c.name);
  if (cat.blocked || cat.unsupported) {
    const why = cat.blocked ? `חסום (${(cat.tried || []).map((t) => t.status).join("/")})` : "לא נמצא קטלוג Shopify או WooCommerce ציבורי";
    const action = cat.blocked ? await browserTask({ ...c, ...extra }, why) : null;
    await M.setSystem("competitor", id, { ...extra, last_checked: at, check_status: action ? `${why}: הוכנה בדיקה בדפדפן ${action.id}` : why }, by || "app");
    return { id, name: c.name, ok: false, blocked: !!cat.blocked, why, action: action ? action.id : null };
  }

  const re = matcher(c.match);
  const isFocus = (i) => !re || re.test(`${i.title} ${i.type || ""}`);
  const focus = cat.items.filter(isFocus);
  const prices = focus.map((i) => i.price).filter((n) => n != null && n > 0);
  const reviews = cat.items.reduce((a, i) => a + (i.reviews || 0), 0);
  const prev = await S.getJSON(`cmpsnap:${id}`);

  // What changed since the last snapshot. When either side is partial (only focus items), compare focus items only.
  const changes = { new_focus: [], new_other: 0, removed_focus: [], removed_other: 0, price_moves: [], back_in_stock: 0, out_of_stock: 0 };
  if (prev && Array.isArray(prev.items)) {
    const partial = prev.partial || cat.partial;
    const was = new Map(prev.items.map((i) => [i.key, i]));
    const nowMap = new Map(cat.items.map((i) => [i.key, i]));
    for (const i of cat.items) {
      const p = was.get(i.key);
      if (!p) { if (isFocus(i)) changes.new_focus.push(i); else if (!partial) changes.new_other++; continue; }
      if (isFocus(i) && p.price != null && i.price != null && Math.abs(p.price - i.price) >= 0.5) changes.price_moves.push({ title: i.title, from: p.price, to: i.price, url: i.url });
      if (p.in_stock === false && i.in_stock === true) changes.back_in_stock++;
      if (p.in_stock === true && i.in_stock === false) changes.out_of_stock++;
    }
    for (const p of prev.items) {
      if (nowMap.has(p.key)) continue;
      if (isFocus(p)) changes.removed_focus.push(p); else if (!partial) changes.removed_other++;
    }
  }
  const lines = [];
  if (!prev) lines.push(`בדיקה ראשונה: ${cat.total} מוצרים באתר, ${focus.length} רלוונטיים${prices.length ? ` ב-${ils(Math.min(...prices))}–${ils(Math.max(...prices))}` : ""}.`);
  else {
    if (changes.new_focus.length) lines.push(`${changes.new_focus.length} מוצרים רלוונטיים חדשים: ${changes.new_focus.slice(0, 6).map((i) => `${i.title} (${ils(i.price)})`).join("; ")}`);
    if (changes.price_moves.length) lines.push(`שינויי מחיר: ${changes.price_moves.slice(0, 8).map((m) => `${m.title}: ${ils(m.from)} ← ${ils(m.to)}`).join("; ")}`);
    if (changes.removed_focus.length) lines.push(`${changes.removed_focus.length} מוצרים רלוונטיים ירדו מהאתר.`);
    if (changes.new_other || changes.removed_other) lines.push(`בשאר האתר: ${changes.new_other} חדשים, ${changes.removed_other} ירדו.`);
    if (changes.out_of_stock || changes.back_in_stock) lines.push(`מלאי: ${changes.out_of_stock} אזלו, ${changes.back_in_stock} חזרו.`);
    if (!lines.length) lines.push("אין שינוי מאז הבדיקה הקודמת.");
  }
  const entry = { at, via: cat.via || "server", total: cat.total, focus: focus.length, min: prices.length ? Math.min(...prices) : null, median: median(prices), max: prices.length ? Math.max(...prices) : null, new: changes.new_focus.length, moves: changes.price_moves.length, removed: changes.removed_focus.length };
  const history = [entry, ...(Array.isArray(c.history) ? c.history : [])].slice(0, KEEP_HISTORY);
  const fields = {
    ...extra, platform: cat.platform, products_count: cat.total, focus_count: focus.length,
    price_min: entry.min, price_median: entry.median, price_max: entry.max,
    last_checked: at, check_status: `${cat.via === "browser" ? "נבדק בדפדפן" : "נבדק אוטומטית"} (${cat.platform})`, changes: lines.length > 1 ? lines.map((l) => `- ${l}`).join("\n") : lines.join(""), history,
  };
  if (reviews && c.reviews_count == null) fields.reviews_count = reviews;
  await M.setSystem("competitor", id, fields, by || "app");
  await S.setJSON(`cmpsnap:${id}`, { at, partial: !!cat.partial, items: cat.items.map(({ key, title, price, compare, type, url, created, in_stock }) => ({ key, title, price, compare, type, url, created, in_stock })) });
  // A browser check that came back closes its prepared action.
  if (cat.via === "browser") {
    const a = (await M.list("action")).find((x) => x.title === `בדיקת מתחרה בדפדפן: ${c.name}` && x.status !== "done");
    if (a) await M.save("action", { status: "done", result: `${at.slice(0, 10)}: ${lines[0]}`.slice(0, 2000) }, a.id, by || "app").catch(() => null);
  }
  if (prev && (changes.new_focus.length || changes.price_moves.length)) {
    await require("./notify.js").emit("competitor", { title: `${c.name}: ${changes.new_focus.length ? `${changes.new_focus.length} מוצרים חדשים` : ""}${changes.new_focus.length && changes.price_moves.length ? " ו" : ""}${changes.price_moves.length ? `${changes.price_moves.length} שינויי מחיר` : ""}`, body: lines.join(" · "), url: `/#competitor/${id}`, tag: `cmp-${id}`, ref: id, by: by || "app" });
  }
  return { id, name: c.name, ok: true, platform: cat.platform, total: cat.total, focus_count: focus.length, price_min: entry.min, price_median: entry.median, price_max: entry.max, first: !prev, changes: lines, new_focus: changes.new_focus.slice(0, 20).map((i) => ({ title: i.title, price: i.price, url: i.url })), price_moves: changes.price_moves.slice(0, 20) };
}

// The clock: competitors whose check is due, oldest first, while there's time (a few seconds each).
async function checkDue(budgetMs, by) {
  const t0 = Date.now();
  const rows = (await M.list("competitor")).filter((c) => c.url && c.status !== "ignored")
    .filter((c) => !c.last_checked || Date.now() - Date.parse(c.last_checked) >= (Number(c.check_days) || 7) * 864e5 - 3600e3)
    .sort((a, b) => String(a.last_checked || "").localeCompare(String(b.last_checked || "")));
  const out = [];
  for (const c of rows.slice(0, 6)) {
    if (Date.now() - t0 > (budgetMs || 40000)) break;
    const r = await check(c.id, {}, by || "app").catch((e) => ({ id: c.id, ok: false, error: e.message }));
    out.push({ id: c.id, ok: r.ok, changed: r.ok ? (r.new_focus || []).length + (r.price_moves || []).length : 0, blocked: !!r.blocked });
  }
  return out;
}

// One product against its competitors: our row first, then theirs, and what stands out.
async function compare(productId) {
  const p = await M.get("product", productId);
  if (!p) throw bad(`No product ${productId}.`, 404);
  const brand = p.brand ? await M.get("brand", p.brand) : null;
  const rows = (await M.list("competitor")).filter((c) => c.status !== "ignored" && (c.product === p.id || (p.problem && c.problem === p.problem)))
    .sort((a, b) => (b.threat || 0) - (a.threat || 0));
  const text = `${p.name} ${p.description || ""} ${p.bullets || ""} ${p.notes || ""}`;
  const ours = {
    id: p.id, name: p.store_title || p.name, us: true, price_min: p.price ?? null, price_max: p.price ?? null, compare_at: p.compare_at_price ?? null,
    free_shipping_over: brand ? brand.free_shipping_over ?? null : null, shipping: brand && brand.shipping_days ? brand.shipping_days : p.shipping_days ? `כ-${p.shipping_days} ימים` : null,
    size_exchange: brand && brand.size_exchange ? brand.size_exchange : null, size_guide: /מוצא המידה|מדריך מידות/.test(text) || p.size_guide ? "interactive" : "unknown",
    bundle: /ערכה|סט|\+/.test(p.name) ? "yes" : "unknown", training: /אימון|אילוף/.test(text) ? "yes" : "unknown",
  };
  const theirs = rows.map((c) => ({
    id: c.id, name: c.name, url: c.url, market: c.market, status: c.status, threat: c.threat ?? null, price_min: c.price_min ?? null, price_median: c.price_median ?? null, price_max: c.price_max ?? null,
    focus_count: c.focus_count ?? null, free_shipping_over: c.free_shipping_over ?? null, shipping: c.shipping || null, size_exchange: c.size_exchange || "unknown", size_guide: c.size_guide || "unknown",
    bundle: c.bundle || "unknown", training: c.training || "unknown", reviews_count: c.reviews_count ?? null, rating: c.rating ?? null, ads_active: c.ads_active ?? null, ads_since: c.ads_since || null,
    last_checked: c.last_checked || null, changes: c.changes || null, gaps: c.gaps || null,
  }));
  const il = theirs.filter((c) => c.market !== "global" && c.price_min != null);
  const insights = [];
  if (ours.price_min != null && il.length) {
    const cheaper = il.filter((c) => c.price_min < ours.price_min).length;
    insights.push(`המחיר שלנו (${ils(ours.price_min)}): ${cheaper} מתוך ${il.length} מתחרים בישראל מתחילים מתחתיו. החציון שלהם: ${ils(median(il.map((c) => c.price_median ?? c.price_min)))}.`);
  }
  const trainers = theirs.filter((c) => c.training === "yes").map((c) => c.name);
  insights.push(trainers.length ? `מוכרים גם אימון או הדרכה: ${trainers.join(", ")}.` : "אף מתחרה במעקב לא מוכר אימון או הדרכה עם המוצר.");
  const freeEx = theirs.filter((c) => c.size_exchange === "free").map((c) => c.name);
  if (freeEx.length) insights.push(`החלפת מידה חינם: ${freeEx.join(", ")}. אצלנו זה לא יתרון לבד.`);
  const advertising = theirs.filter((c) => c.ads_active).map((c) => `${c.name} (${c.ads_active}${c.ads_since ? ` מאז ${String(c.ads_since).split("-").reverse().join(".")}` : ""})`);
  if (advertising.length) insights.push(`מפרסמים עכשיו: ${advertising.join(", ")}.`);
  const stale = theirs.filter((c) => !c.last_checked).length;
  if (stale) insights.push(`${stale} מתחרים עוד לא נבדקו.`);
  return { product: { id: p.id, name: p.name }, ours, competitors: theirs, insights };
}

module.exports = { _setFetch, fetchCatalog, check, checkDue, compare, browserSnippet, matcher, fromAny, ADLIB };
