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
//   intel()     what a person (or Claude in their browser) saw in public places the server may not read: the Meta Ad
//               Library (number of active ads, start dates, formats, hook types: structure only, never wording) and
//               public traffic estimates. intelTask() prepares that weekly look as one action for every competitor.
//   Sales are estimated, never claimed: review growth on the relevant products ÷ the share of orders that leave a
//               review (Judge.me benchmark, median 3.7%, range 2–7%), or lifetime reviews over the months the products
//               have been on sale; long-running ads are a separate sign of profit. Traffic rank comes from Cloudflare
//               Radar when CLOUDFLARE_API_TOKEN is set.
//   market()    the product's competition score (c_competition): proven demand with few sellers scores high, no proof
//               or a crowded, price-fighting market scores low. Recomputed after every check.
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

async function getText(url) {
  if (fetcher) { const r = await fetcher(url); return { status: r.status, text: typeof r.text === "string" ? r.text : null }; }
  await require("./actions.js").publicUrl(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; StoreHQ/1.0)", Accept: "text/html" } });
    return { status: r.status, text: r.ok ? (await r.text()).slice(0, 1500000) : null };
  } catch { return { status: 0, text: null }; } finally { clearTimeout(timer); }
}
// The review counts a product page publishes: schema.org aggregateRating (most review apps) or the count attributes of
// Judge.me, Loox and Stamped. Only numbers; never the reviews. A page often carries the store's total too (an "all
// reviews" badge): reviewsIn() returns every candidate, and pageReviews() drops the numbers every page repeats.
function reviewCandidates(html) {
  if (!html) return [];
  const nums = [];
  for (const re of [/"(?:reviewCount|ratingCount)"\s*:\s*"?(\d{1,7})/gi, /data-number-of-reviews=["'](\d{1,7})/gi, /data-raters=["'](\d{1,7})/gi, /data-reviews-count=["'](\d{1,7})/gi]) {
    let m; while ((m = re.exec(html))) nums.push(Number(m[1]));
  }
  return nums;
}
function reviewsIn(html) { const n = reviewCandidates(html); return n.length ? Math.max(...n) : null; }
// Per page: the product's own count, without the store-wide number that shows on (nearly) every page.
function pageReviews(lists) {
  const pages = lists.filter((l) => l && l.length);
  const seen = new Map();
  for (const l of pages) for (const n of new Set(l)) seen.set(n, (seen.get(n) || 0) + 1);
  // The store's total: on most pages, and the largest number wherever it shows (a shared variant pool repeats too, but
  // sits under the total).
  const storeWide = pages.length >= 2 ? [...seen].filter(([n, k]) => n > 0 && k >= Math.max(2, Math.ceil(pages.length * 0.6)) && pages.every((l) => !l.includes(n) || n === Math.max(...l))).map(([n]) => n) : [];
  const store = storeWide.length ? Math.max(...storeWide) : null;
  const per = lists.map((l) => { if (!l || !l.length) return null; const own = l.filter((n) => !storeWide.includes(n)); return own.length ? Math.max(...own) : 0; });
  return { per, store };
}
const REVIEW_RATE = { low: 0.07, mid: 0.037, high: 0.02 };
const REVIEW_PAGES = 12;

// Cloudflare Radar's public domain ranking (free API token, Radar read). A rank for the top domains, a bucket for the
// rest, nothing for small sites. Without the token: null.
async function radarRank(domain) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token || !domain) return null;
  const url = `https://api.cloudflare.com/client/v4/radar/ranking/domain/${encodeURIComponent(domain)}`;
  try {
    const r = fetcher ? await fetcher(url, { radar: true }) : await (async () => { const x = await fetch(url, { headers: { Authorization: `Bearer ${token}` } }); return { status: x.status, json: await x.json().catch(() => null) }; })();
    const d = r.json && r.json.result && (r.json.result.details_0 || r.json.result.details);
    if (!d) return r.status === 404 || (r.json && r.json.success === false) ? "מחוץ לדירוג (אתר קטן)" : null;
    return d.rank ? `מקום ${Number(d.rank).toLocaleString("en-US")} בעולם` : d.bucket ? `בטופ ${Number(d.bucket).toLocaleString("en-US")} בעולם` : "מחוץ לדירוג (אתר קטן)";
  } catch { return null; }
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
    // The Ad Library and Similarweb don't depend on the site letting us in.
    if (!o.free && autoOn() && (o.intel || !c.ads_checked || Date.now() - Date.parse(c.ads_checked) > 6 * 864e5) && !(await S.getJSON(`cmpjob:${id}`))) await intelStart({ ...c, ...extra }, by).catch(() => null);
    return { id, name: c.name, ok: false, blocked: !!cat.blocked, why, action: action ? action.id : null };
  }

  const re = matcher(c.match);
  const isFocus = (i) => !re || re.test(`${i.title} ${i.type || ""}`);
  const focus = cat.items.filter(isFocus);
  const prev = await S.getJSON(`cmpsnap:${id}`);
  // Review counts from the relevant product pages (Shopify doesn't list them; WooCommerce does). Products we counted
  // before come first, so the growth is measured on the same pages.
  if (cat.platform === "shopify" && cat.via !== "browser") {
    const had = new Set(((prev && prev.items) || []).filter((i) => i.reviews != null).map((i) => i.key));
    const pages = focus.filter((i) => i.url).sort((a, b) => (had.has(b.key) ? 1 : 0) - (had.has(a.key) ? 1 : 0)).slice(0, REVIEW_PAGES);
    const lists = await Promise.all(pages.map(async (i) => reviewCandidates((await getText(i.url)).text)));
    const pr = pageReviews(lists);
    pages.forEach((i, k) => { if (pr.per[k] != null) i.reviews = pr.per[k]; });
    // Variants sold as separate products often share one review pool (same count on each page): count it once.
    const seenCount = new Set();
    for (const i of pages) if (i.reviews >= 10) { if (seenCount.has(i.reviews)) i.reviews = null; else seenCount.add(i.reviews); }
    if (pr.store != null) cat.store_reviews = pr.store;
  }
  const prices = focus.map((i) => i.price).filter((n) => n != null && n > 0);
  const reviews = focus.reduce((a, i) => a + (i.reviews || 0), 0);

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
  if (reviews) fields.reviews_count = reviews;
  if (cat.store_reviews != null) fields.store_reviews = cat.store_reviews;
  const sales = estimateSales({ ...c, store_reviews: cat.store_reviews ?? c.store_reviews }, focus, prev, at);
  fields.est_orders_month = sales.orders;
  fields.est_revenue_month = sales.orders != null && (entry.median ?? entry.min) != null ? Math.round(sales.orders * (entry.median ?? entry.min)) : null;
  fields.sales_signals = sales.lines.map((l) => `- ${l}`).join("\n");
  const rank = await radarRank(domainOf(c.url));
  if (rank) fields.traffic_rank = rank;
  await M.setSystem("competitor", id, fields, by || "app");
  await S.setJSON(`cmpsnap:${id}`, { at, partial: !!cat.partial, items: cat.items.map(({ key, title, price, compare, type, url, created, in_stock, reviews: rv }) => ({ key, title, price, compare, type, url, created, in_stock, reviews: rv ?? null })) });
  await refreshMarkets(c, by);
  // Ads and traffic (paid Apify runs): not from the clock while automatic runs are off (o.free); read by a later tick.
  if (!o.free && autoOn() && (o.intel || !c.ads_checked || Date.now() - Date.parse(c.ads_checked) > 6 * 864e5) && !(await S.getJSON(`cmpjob:${id}`))) await intelStart({ ...c, ...fields }, by).catch(() => null);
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

const n0 = (x) => Math.round(x).toLocaleString("en-US");
// Orders a month, estimated from reviews (see the top of the file). Returns { orders, lines }: every line says how.
function estimateSales(c, focus, prev, at) {
  const lines = [];
  let orders = null;
  const counted = focus.filter((i) => i.reviews != null);
  const total = counted.reduce((a, i) => a + i.reviews, 0);
  const span = (perMonth) => `טווח ${n0(perMonth / REVIEW_RATE.low)}–${n0(perMonth / REVIEW_RATE.high)}, לפי 2%–7% מהקונים שכותבים ביקורת`;
  if (prev && prev.at && Array.isArray(prev.items) && counted.length) {
    const was = new Map(prev.items.map((i) => [i.key, i]));
    const days = (Date.parse(at) - Date.parse(prev.at)) / 864e5;
    let delta = 0, n = 0;
    for (const i of counted) {
      const p = was.get(i.key);
      // A count that went down was measured differently before (e.g. the store-wide badge): not comparable.
      if (p && p.reviews != null) { if (p.reviews <= i.reviews) { delta += i.reviews - p.reviews; n++; } } else if (!p) { delta += i.reviews; n++; }
    }
    if (n && days >= 3) {
      const perMonth = (delta * 30) / days;
      orders = perMonth / REVIEW_RATE.mid;
      lines.push(`צמיחת ביקורות: ${delta} חדשות ב-${Math.round(days)} ימים על ${n} מוצרים רלוונטיים, כלומר כ-${n0(orders)} הזמנות בחודש (${span(perMonth)}).`);
    }
  }
  if (orders == null && total) {
    const since = counted.map((i) => i.created).filter(Boolean).sort()[0];
    const months = since ? Math.max(1, (Date.parse(at) - Date.parse(since)) / (30 * 864e5)) : null;
    if (months) {
      const perMonth = total / months;
      orders = perMonth / REVIEW_RATE.mid;
      lines.push(`${total} ביקורות על המוצרים הרלוונטיים מאז ${since.split("-").reverse().join(".")} (${months.toFixed(1)} חודשים), כלומר בממוצע כ-${n0(orders)} הזמנות בחודש (${span(perMonth)}). ממוצע על כל התקופה; הבדיקה הבאה תמדוד את הקצב של עכשיו.`);
    } else lines.push(`${total} ביקורות על המוצרים הרלוונטיים. אין תאריך עלייה למוצרים, אז אין הערכה לחודש עד הבדיקה הבאה.`);
  }
  if (!counted.length) lines.push("לא נמצאה ספירת ביקורות בדפי המוצרים הרלוונטיים (או שאין ביקורות). ההערכה תסתמך על המודעות.");
  if (c.store_reviews) lines.push(`בכל החנות מוצגות ${c.store_reviews} ביקורות (כל המוצרים יחד, לא רק הרלוונטיים).`);
  if (counted.length || c.store_reviews) lines.push("זהירות: חנויות דרופשיפינג מייבאות לפעמים ביקורות מ-AliExpress, וזה מנפח את ההערכה. קצב הגידול בין בדיקות אמין יותר מהסך הכולל.");
  if (c.ads_longest_days >= 30) lines.push(`מודעה רצה כבר ${c.ads_longest_days} ימים. מפרסמים לא משאירים מודעה מפסידה כל כך הרבה זמן, כך שזה סימן שהיא מוכרת.`);
  else if (c.ads_active) lines.push(`${c.ads_active} מודעות פעילות, הוותיקה ${c.ads_longest_days ?? "?"} ימים. מוקדם לדעת אם הן רווחיות (סימן אחרי 30 יום).`);
  if (orders != null) lines.push("הערכה בלבד, לא מספר אמיתי של המתחרה.");
  return { orders: orders == null ? null : Math.round(orders), lines };
}

// ---------- ads and traffic seen in public places ----------
const FORMATS = { video: "וידאו", image: "תמונה", carousel: "קרוסלה", other: "אחר" };
const ANGLES = () => M.TYPES.hook.fields.hook_type.options.map((o) => (typeof o === "string" ? o : o.value));
const ANGLE_HE = { question: "שאלה", bold_claim: "הבטחה נועזת", pattern_interrupt: "שבירת דפוס", before_after: "לפני/אחרי", pov: "נקודת מבט", problem_agitation: "הכאב", social_proof: "הוכחה חברתית", curiosity_gap: "סקרנות", demo: "הדגמה" };
const daysSince = (d, at) => Math.max(0, Math.floor((Date.parse(at) - Date.parse(d)) / 864e5));

// What was seen for one competitor. o: { ads: [{ started: YYYY-MM-DD, format, angle }], ads_active, traffic_visits,
// traffic_source, followers, note }. Only counts, dates, format and the abstract hook type are kept.
async function intel(id, o = {}, by) {
  const c = await M.get("competitor", id);
  if (!c) throw bad(`No competitor ${id}.`, 404);
  const at = now();
  const angles = ANGLES();
  const ads = (Array.isArray(o.ads) ? o.ads : []).slice(0, 300).map((a) => ({
    started: /^\d{4}-\d{2}-\d{2}$/.test(String(a && a.started)) ? a.started : null,
    format: FORMATS[a && a.format] ? a.format : "other",
    angle: angles.includes(a && a.angle) ? a.angle : null,
  }));
  const fields = { ads_checked: at };
  const lines = [];
  if (ads.length || o.ads_active != null) {
    const active = o.ads_active != null ? Math.max(0, Math.round(Number(o.ads_active)) || 0) : ads.length;
    const dates = ads.map((a) => a.started).filter(Boolean).sort();
    fields.ads_active = active;
    fields.ads_since = dates[0] || (active ? c.ads_since || null : null);
    fields.ads_longest_days = fields.ads_since ? daysSince(fields.ads_since, at) : null;
    fields.ads_new_30d = dates.filter((d) => daysSince(d, at) <= 30).length;
    const count = (key, names) => { const m = {}; for (const a of ads) if (a[key]) m[a[key]] = (m[a[key]] || 0) + 1; return Object.entries(m).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${(names || ANGLE_HE)[k] || k} ${n}`).join(", "); };
    if (ads.length) { fields.ads_formats = count("format", FORMATS); fields.ads_angles = count("angle") || c.ads_angles || null; }
    const last = Array.isArray(c.ads_history) && c.ads_history[0];
    fields.ads_history = [{ at, active, longest: fields.ads_longest_days, new30: fields.ads_new_30d }, ...(Array.isArray(c.ads_history) ? c.ads_history : [])].slice(0, KEEP_HISTORY);
    if (last && active - (last.active || 0) >= 3) lines.push(`מספר המודעות עלה מ-${last.active} ל-${active}: כנראה מגדילים תקציב או בודקים קריאייטיב חדש.`);
    if (last && last.active && !active) lines.push("כל המודעות ירדו: עצרו לפרסם.");
    if (fields.ads_longest_days >= 30 && !(last && last.longest >= 30)) lines.push(`מודעה עברה 30 יום (${fields.ads_longest_days}): סימן שהיא רווחית.`);
  }
  if (o.traffic_visits != null && Number.isFinite(Number(o.traffic_visits))) {
    fields.traffic_visits = Math.round(Number(o.traffic_visits));
    fields.traffic_source = String(o.traffic_source || "הערכה ציבורית").slice(0, 120) + ` · ${at.slice(0, 10)}`;
  }
  if (o.followers != null && Number.isFinite(Number(o.followers))) fields.followers = Math.round(Number(o.followers));
  const r = await M.setSystem("competitor", id, fields, by || "app");
  // Sales signals depend on the ads too.
  if (fields.ads_longest_days != null && r.sales_signals) {
    const kept = String(r.sales_signals).split("\n").filter((l) => !/מודעה רצה|מודעות פעילות/.test(l));
    const s = estimateSales(r, [], null, at).lines.filter((l) => /מודעה רצה|מודעות פעילות/.test(l)).map((l) => `- ${l}`);
    await M.setSystem("competitor", id, { sales_signals: [...kept, ...s].join("\n") }, by || "app");
  }
  if (lines.length) await require("./notify.js").emit("competitor", { title: `${c.name}: מודעות`, body: lines.join(" · "), url: `/#competitor/${id}`, tag: `cmp-ads-${id}`, ref: id, by: by || "app" });
  await refreshMarkets(r, by);
  await closeIntelTask(by);
  return { id, name: c.name, ...fields, ads_history: undefined, alerts: lines };
}

// ---------- automatic collection from the server (Apify, when APIFY_TOKEN is set) ----------
// The owner chose (5.12.2026) to collect the Ad Library and traffic estimates automatically, logged out, through Apify:
// apify/facebook-ads-scraper (public Ad Library) and tri_angle/fast-similarweb-scraper (public Similarweb estimates).
// A run is started on one tick and read on a later one (runs take minutes; a tick has seconds). From the ads only the
// start date, the format and the hook type are kept: the text is read in memory by Claude (Haiku) to name the hook type
// and is never stored.
const ADS_ACTOR = "apify~facebook-ads-scraper";
const TRAFFIC_ACTOR = "tri_angle~fast-similarweb-scraper";
const ADS_LIMIT = 30; // ≈ $0.17 a competitor a week on Apify's free tier; the count beyond it comes from totalCount
async function apify(path, body) {
  const tok = process.env.APIFY_TOKEN;
  const url = `https://api.apify.com/v2/${path}`;
  if (fetcher) return fetcher(url, { apify: true, body });
  const r = await fetch(url, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const autoOn = () => !!process.env.APIFY_TOKEN;
const ilTime = (iso) => new Date(iso || Date.now()).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
function adsUrl(c) {
  const page = String(c.fb_page || "");
  if (/^https:\/\/(www\.)?facebook\.com\//.test(page)) return page;
  if (/^\d{5,}$/.test(page)) return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IL&media_type=all&search_type=page&view_all_page_id=${page}`;
  return c.ad_library_url || ADLIB(domainOf(c.url) || c.name);
}
async function intelStart(c, by) {
  if (!autoOn()) return null;
  const job = { at: now(), runs: {} };
  const a = await apify(`acts/${ADS_ACTOR}/runs`, { startUrls: [{ url: adsUrl(c) }], resultsLimit: ADS_LIMIT, activeStatus: "active" });
  if (a.json && a.json.data && a.json.data.id) job.runs.ads = a.json.data.id;
  const d = domainOf(c.url);
  if (d) { const t = await apify(`acts/${TRAFFIC_ACTOR}/runs`, { websites: [d] }); if (t.json && t.json.data && t.json.data.id) job.runs.traffic = t.json.data.id; }
  if (!Object.keys(job.runs).length) { await M.setSystem("competitor", c.id, { intel_status: `האיסוף לא התחיל (Apify ${a.status})` }, by || "app"); return null; }
  await S.setJSON(`cmpjob:${c.id}`, job);
  await M.setSystem("competitor", c.id, { intel_status: `איסוף רץ מ-${ilTime(job.at)}` }, by || "app");
  return job;
}
const words = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w.length > 2);
function adLinks(ad) {
  const sn = ad.snapshot || {};
  return [sn.link_url, sn.linkUrl, sn.caption, ...(Array.isArray(sn.cards) ? sn.cards.flatMap((x) => [x.link_url, x.linkUrl, x.caption]) : [])].filter(Boolean).map(String);
}
// The competitor's own ads among a keyword search's results: by its domain in the ad's link or its name as the page.
function ownAds(c, items) {
  const d = domainOf(c.url);
  const nameW = words(c.name);
  return items.filter((ad) => {
    if (!ad || ad.error) return false;
    if (/view_all_page_id|facebook\.com\/(?!ads)/.test(adsUrl(c))) return true;
    if (d && adLinks(ad).some((l) => l.toLowerCase().includes(d))) return true;
    const pw = words(ad.pageName);
    return nameW.length && nameW.every((w) => pw.includes(w));
  });
}
const FORMAT_OF = { VIDEO: "video", IMAGE: "image", CAROUSEL: "carousel", DCO: "carousel", DPA: "carousel" };
function adText(ad) {
  const sn = ad.snapshot || {};
  const b = sn.body && (sn.body.text || (sn.body.markup && sn.body.markup.__html));
  return [sn.title, b, ...(Array.isArray(sn.cards) ? sn.cards.map((x) => x.body || x.title) : [])].filter(Boolean).join(" · ").replace(/<[^>]+>/g, " ").slice(0, 600);
}
// The hook type of each ad (one of ANGLES), named by Claude from the ad's text in memory. null where unclear or no key.
async function anglesOf(texts) {
  if (!texts.length || !process.env.ANTHROPIC_API_KEY) return texts.map(() => null);
  try {
    const c = require("./agents.js").anthropic();
    const res = await c.messages.create({
      model: "claude-haiku-5-5", max_tokens: 1500,
      system: `Classify each ad's opening hook into exactly one type: ${ANGLES().join(", ")}. Reply only with the types, in order. Do not quote or repeat the ads.`,
      messages: [{ role: "user", content: texts.map((t, i) => `<ad n="${i + 1}">${t}</ad>`).join("\n") }],
      output_config: { format: { type: "json_schema", schema: { type: "object", properties: { types: { type: "array", items: { type: "string", enum: ANGLES() } } }, required: ["types"], additionalProperties: false } } },
    });
    const t = JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    return texts.map((_, i) => (t.types && t.types[i]) || null);
  } catch { return texts.map(() => null); }
}
function trafficOf(items) {
  const it = (items || []).find((x) => x && !x.error) || null;
  if (!it) return null;
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);
  let visits = n(it.totalVisits) ?? n(it.visits) ?? n(it.monthlyVisits) ?? n(it.engagements && (it.engagements.visits || it.engagements.Visits)) ?? n(it.engagments && it.engagments.visits);
  const est = it.estimatedMonthlyVisits || it.EstimatedMonthlyVisits;
  if (visits == null && est && typeof est === "object") { const keys = Object.keys(est).sort(); visits = n(est[keys[keys.length - 1]]); }
  const rank = it.globalRank && typeof it.globalRank === "object" ? n(it.globalRank.rank ?? it.globalRank.Rank) : n(it.globalRank);
  const crank = it.countryRank && typeof it.countryRank === "object" ? n(it.countryRank.rank ?? it.countryRank.Rank) : n(it.countryRank);
  return { visits, rank, crank };
}
async function runItems(runId) {
  const r = await apify(`actor-runs/${runId}`);
  const st = r.json && r.json.data && r.json.data.status;
  if (!st || st === "READY" || st === "RUNNING") return { pending: true };
  if (st !== "SUCCEEDED") return { failed: st };
  const ds = r.json.data.defaultDatasetId;
  const items = await apify(`datasets/${ds}/items?clean=true&limit=${ADS_LIMIT + 20}`);
  return { items: Array.isArray(items.json) ? items.json : [] };
}
// Read finished runs into the records. Called by the clock before new checks.
async function intelCollect(by) {
  const out = [];
  for (const c of (await M.list("competitor")).filter((x) => x.status !== "ignored")) {
    const job = await S.getJSON(`cmpjob:${c.id}`);
    if (!job) continue;
    const done = {};
    let pending = false;
    for (const [k, id] of Object.entries(job.runs || {})) { done[k] = await runItems(id).catch((e) => ({ failed: e.message })); if (done[k].pending) pending = true; }
    const old = Date.now() - Date.parse(job.at) > 45 * 60e3;
    if (pending && !old) continue;
    const o = { source: "auto" };
    const notes = [];
    if (done.ads && done.ads.items) {
      const mine = ownAds(c, done.ads.items);
      const texts = mine.map(adText);
      const angles = await anglesOf(texts);
      o.ads = mine.map((ad, i) => ({
        started: String(ad.startDateFormatted || (ad.startDate ? new Date(ad.startDate * 1000).toISOString() : "")).slice(0, 10) || null,
        format: FORMAT_OF[String((ad.snapshot && ad.snapshot.displayFormat) || "").toUpperCase()] || "other",
        angle: angles[i],
      }));
      const total = Math.max(0, ...mine.map((ad) => Number(ad.totalCount) || 0));
      o.ads_active = /view_all_page_id/.test(adsUrl(c)) && total > mine.length ? total : mine.length;
      const pages = [...new Set(mine.map((ad) => ad.pageID || ad.pageId).filter(Boolean))];
      if (!c.fb_page && pages.length === 1) await M.setSystem("competitor", c.id, { fb_page: pages[0] }, by || "app");
      notes.push(`${mine.length} מודעות שלו מתוך ${done.ads.items.filter((x) => !x.error).length} שנמצאו`);
    } else if (done.ads) notes.push(`מודעות: ${done.ads.failed || "לא הסתיים"}`);
    const tr = done.traffic && done.traffic.items ? trafficOf(done.traffic.items) : null;
    if (tr && tr.visits != null) { o.traffic_visits = tr.visits; o.traffic_source = `Similarweb (אוטומטי)${tr.crank ? `, מקום ${tr.crank.toLocaleString("en-US")} בישראל` : ""}`; }
    else if (done.traffic) notes.push(done.traffic.items ? "Similarweb: אין נתוני תנועה (אתר קטן)" : `תנועה: ${done.traffic.failed || "לא הסתיים"}`);
    await S.del(`cmpjob:${c.id}`);
    const r = await intel(c.id, o, by || "app").catch((e) => ({ error: e.message }));
    await M.setSystem("competitor", c.id, { intel_status: `נאסף אוטומטית ${ilTime()}${notes.length ? `: ${notes.join(" · ")}` : ""}` }, by || "app");
    out.push({ id: c.id, ads: o.ads_active ?? null, visits: o.traffic_visits ?? null, error: r.error || null });
  }
  return out;
}

// One weekly look for every competitor at once: the Ad Library and a public traffic estimate, in the owner's browser.
const INTEL_TITLE = "מודיעין מתחרים שבועי: מודעות ותנועה";
const SIMILARWEB = (d) => `https://www.similarweb.com/website/${d}/`;
async function intelTask(force) {
  const rows = (await M.list("competitor")).filter((c) => c.status !== "ignored" && (c.url || c.ad_library_url));
  if (!rows.length) return null;
  const cfg = (await S.hget("cfg", "intel")) || {};
  if (!force && cfg.last && Date.now() - Date.parse(cfg.last) < 7 * 864e5 - 3600e3) return null;
  const existing = (await M.list("action")).find((a) => a.title === INTEL_TITLE);
  const list = rows.map((c) => {
    const d = domainOf(c.url);
    return `- ${c.id} ${c.name}: ספריית המודעות ${c.ad_library_url || ADLIB(d || c.name)}${d ? ` · תנועה ${SIMILARWEB(d)}` : ""}`;
  }).join("\n");
  const fields = {
    title: INTEL_TITLE, kind: "check", area: "research", status: "ready", minutes: 5, channel: "none",
    why: "פעם בשבוע: כמה מודעות כל מתחרה מריץ, מתי התחילו, באיזה פורמט ובאיזה סוג הוק (מבנה בלבד), וכמה ביקורים יש לאתר לפי הערכה ציבורית. מזה Store HQ מעריך מכירות ומחשב את ציון התחרות של המוצר. רק צפייה בדפים ציבוריים: בלי ניסוחים, בלי תמונות ובלי לשמור קריאייטיב.",
    steps: "1. לפתוח שיחה עם Claude (עם Claude in Chrome ועם המחבר Store HQ).\n2. להדביק את ההנחיה למטה.\n3. Claude עובר על הדפים ושולח ל-Store HQ רק ספירות, תאריכים וסוגים. אין מה לאשר ואין מה לשלוח החוצה.",
    links: rows.slice(0, 12).map((c) => `מודעות ${c.name} | ${c.ad_library_url || ADLIB(domainOf(c.url) || c.name)}`).join("\n"),
    browser_prompt: `עבור על המתחרים הבאים. לכל אחד:\n1. פתח את ספריית המודעות של Meta (עדיף כשלא מחוברים לפייסבוק). אם החיפוש מחזיר מפרסמים אחרים, בחר רק את הדף של המתחרה עצמו (לפי שם הדף או הדומיין). לכל מודעה פעילה רשום רק: תאריך ההתחלה (YYYY-MM-DD), הפורמט (video, image, carousel, other) וסוג ההוק מתוך: ${ANGLES().join(", ")}.\n2. אם יש קישור תנועה, פתח אותו ורשום את הערכת הביקורים לחודש אם היא מוצגת (מספר בלבד).\n3. קרא לכלי competitor_intel של Store HQ עם id, ads (מערך של {started, format, angle}), ads_active, ואם יש: traffic_visits ו-traffic_source ("Similarweb, <חודש>").\nאל תעתיק טקסט של מודעות, תמונות, שמות של אנשים או תגובות, אל תלחץ על מודעות ואל תמלא שום טופס. אם דף חוסם או מבקש להתחבר, דלג וכתוב את זה בסיכום.\n\n${list}`,
  };
  const a = existing ? await M.save("action", fields, existing.id, "app") : await M.save("action", fields, null, "app");
  await S.hset("cfg", "intel", { last: now(), action: a.id });
  return a;
}
async function closeIntelTask(by) {
  const a = (await M.list("action")).find((x) => x.title === INTEL_TITLE && x.status !== "done" && x.status !== "skipped");
  if (!a) return;
  const rows = (await M.list("competitor")).filter((c) => c.status !== "ignored" && (c.url || c.ad_library_url));
  const fresh = rows.filter((c) => c.ads_checked && Date.now() - Date.parse(c.ads_checked) < 3 * 864e5);
  if (fresh.length >= rows.length) await M.save("action", { status: "done", result: `${now().slice(0, 10)}: נבדקו ${fresh.length} מתחרים.` }, a.id, by || "app").catch(() => null);
}

// ---------- the competition score ----------
const proven = (c) => (c.ads_longest_days || 0) >= 30 || (c.est_orders_month || 0) >= 30 || (c.reviews_count || 0) >= 50;
const SCORE_LABEL = { 5: "ביקוש מוכח ומעט מוכרים", 4: "מקום טוב להיכנס", 3: "תחרות בינונית", 2: "שוק צפוף", 1: "אוקיינוס אדום" };
function competitorsOf(p, all) {
  return all.filter((c) => c.status !== "ignored" && (c.product === p.id || (p.problem && c.problem === p.problem)));
}
// The product's place between "nobody sells it" (unproven) and "everybody sells it" (red ocean).
function marketOf(p, comps) {
  const il = comps.filter((c) => c.market !== "global" && (c.status === "direct" || c.status === "indirect"));
  const direct = il.filter((c) => c.status === "direct");
  const indirect = il.filter((c) => c.status === "indirect");
  const provenIL = il.filter(proven);
  const provenAbroad = comps.filter((c) => c.market === "global" && proven(c)).length > 0 || (p.c_spend || 0) >= 4;
  const crowd = direct.length + indirect.length / 2;
  const why = [];
  let score;
  if (!il.length) {
    score = provenAbroad ? 4 : 2;
    why.push(provenAbroad ? "אין מוכר ישיר בישראל, והביקוש מוכח בחו״ל: חלון פתוח, אבל צריך לבנות את הביקוש בעברית." : "אין מוכרים ואין הוכחה שקונים את זה: סיכון שאין ביקוש.");
  } else {
    if (crowd <= 1.5) score = provenIL.length ? 5 : provenAbroad ? 4 : 3;
    else if (crowd <= 3.5) score = provenIL.length ? 4 : 3;
    else if (crowd <= 6) score = 3;
    else if (crowd <= 10) score = 2;
    else score = 1;
    why.push(`בישראל: ${direct.length} ישירים, ${indirect.length} עקיפים${provenIL.length ? `; עם סימני מכירה: ${provenIL.map((c) => c.name).join(", ")}` : "; לאף אחד עוד אין סימן מכירה מובהק (מודעה 30+ יום, 30+ הזמנות בחודש או 50+ ביקורות)"}.`);
    if (!provenIL.length && provenAbroad) why.push("הביקוש מוכח בחו״ל.");
  }
  const adsPressure = direct.reduce((a, c) => a + (c.ads_active || 0), 0);
  if (adsPressure >= 25) { score -= 1; why.push(`${adsPressure} מודעות פעילות אצל הישירים: עלות קהל גבוהה.`); }
  const ours = p.price;
  const cheap = ours ? direct.filter((c) => c.price_min != null && c.price_min < ours * 0.6) : [];
  if (cheap.length >= 2) { score -= 1; why.push(`${cheap.length} ישירים מוכרים ב-40%+ פחות מאיתנו: מלחמת מחירים.`); }
  if ((p.c_gap || 0) >= 4 && score <= 3) { score += 1; why.push("בידול חזק (c_gap 4+) מפצה על חלק מהצפיפות."); }
  score = Math.max(1, Math.min(5, score));
  const known = direct.filter((c) => c.est_orders_month != null);
  const orders = known.length ? known.reduce((a, c) => a + c.est_orders_month, 0) : null;
  if (orders != null) why.push(`הישירים מוכרים יחד כ-${n0(orders)} הזמנות בחודש (הערכה, ${known.length} מתוך ${direct.length}).`);
  return { score, label: SCORE_LABEL[score], direct: direct.length, indirect: indirect.length, proven: provenIL.map((c) => c.id), proven_abroad: provenAbroad, ads_pressure: adsPressure, market_orders: orders, why };
}
async function market(productId, by) {
  const p = await M.get("product", productId);
  if (!p) throw bad(`No product ${productId}.`, 404);
  const m = marketOf(p, competitorsOf(p, await M.list("competitor")));
  const note = `${m.score}/5 · ${m.label}\n${m.why.map((l) => `- ${l}`).join("\n")}`;
  if (p.c_competition !== m.score || p.competition_note !== note || (p.market_orders_est ?? null) !== m.market_orders) {
    await M.setSystem("product", p.id, { c_competition: m.score, competition_note: note, market_orders_est: m.market_orders }, by || "app");
    // The weighted score moves with it.
    if (p.c_competition !== m.score) await M.save("product", {}, p.id, by || "app");
  }
  return { product: p.id, ...m };
}
async function refreshMarkets(c, by) {
  const products = (await M.list("product")).filter((p) => p.id === c.product || (c.problem && p.problem === c.problem));
  for (const p of products) await market(p.id, by).catch(() => null);
}

// The clock: competitors whose check is due, oldest first, while there's time (a few seconds each).
async function checkDue(budgetMs, by) {
  const t0 = Date.now();
  if (autoOn()) await intelCollect(by).catch(() => null);
  const rows = (await M.list("competitor")).filter((c) => c.url && c.status !== "ignored")
    .filter((c) => !c.last_checked || Date.now() - Date.parse(c.last_checked) >= (Number(c.check_days) || 7) * 864e5 - 3600e3)
    .sort((a, b) => String(a.last_checked || "").localeCompare(String(b.last_checked || "")));
  const free = !(await require("./agents.js").autoRuns());
  const out = [];
  for (const c of rows.slice(0, 6)) {
    if (Date.now() - t0 > (budgetMs || 40000)) break;
    const r = await check(c.id, { free }, by || "app").catch((e) => ({ id: c.id, ok: false, error: e.message }));
    out.push({ id: c.id, ok: r.ok, changed: r.ok ? (r.new_focus || []).length + (r.price_moves || []).length : 0, blocked: !!r.blocked });
  }
  if (!autoOn()) await intelTask(false).catch(() => null);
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
    ads_longest_days: c.ads_longest_days ?? null, ads_new_30d: c.ads_new_30d ?? null, est_orders_month: c.est_orders_month ?? null, est_revenue_month: c.est_revenue_month ?? null,
    traffic_visits: c.traffic_visits ?? null, traffic_rank: c.traffic_rank || null,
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
  const m = marketOf(p, rows);
  const selling = theirs.filter((c) => c.est_orders_month != null).sort((a, b) => b.est_orders_month - a.est_orders_month);
  if (selling.length) insights.push(`הכי הרבה מכירות (הערכה): ${selling.slice(0, 3).map((c) => `${c.name} כ-${n0(c.est_orders_month)} בחודש`).join(", ")}.`);
  return { product: { id: p.id, name: p.name }, ours, competitors: theirs, insights, market: m };
}

module.exports = { apify, _setFetch, fetchCatalog, check, checkDue, compare, browserSnippet, matcher, fromAny, ADLIB, intel, intelTask, intelStart, intelCollect, ownAds, trafficOf, market, marketOf, reviewsIn, pageReviews, estimateSales };
