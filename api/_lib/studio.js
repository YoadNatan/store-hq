// Store HQ · the content studio: our own pictures and words for the store and the ads, made from the records.
//
//   Pictures: Google's Gemini image model ("Nano Banana 2", GEMINI_API_KEY; IMAGE_MODEL picks another, IMAGE_SIZE
//     1K|2K). A picture is built from what we know about the product (our own texts), a creative brief (CR-) and the
//     person's direction, and only ever from our own pictures as references (asset records: generated here or our own
//     photos, e.g. of a sample). Supplier, marketplace and competitor pictures are never sent as a reference.
//   Files: Vercel Blob (BLOB_READ_WRITE_TOKEN, public CDN links Shopify can read); without it the bytes stay in Redis
//     (img:<key>) and /api/app?op=img&k=… serves them (an unguessable key, no sign-in, so Shopify can fetch them).
//   Money: every picture costs (an estimate per model and size, in USD). Nothing is made without an approved money
//     request for the monthly budget (cost = the ceiling in ILS). Spend per month is counted (cfg imgspend:<YYYY-MM>);
//     agents also stop at IMAGE_AGENT_DAILY a day (default 12).
//   Words: Claude writes the store page (title, paragraphs, benefits) and ad copy in Hebrew from the same facts, with
//     the owner's rules: our own wording, no medical or invented claims, no made-up numbers or reviews.
//   Supplier pictures (CJ's API) are kept as links on the supplier record for looking and comparing inside the app
//     only (supplier.images). Shopify refuses them (shopify.js FOREIGN_IMAGES) and the studio never uses them.
"use strict";
const crypto = require("crypto");
const H = require("./http.js");
const S = require("./store.js");
const M = require("./model.js");

const now = () => new Date().toISOString();
const month = () => now().slice(0, 7);
const day = () => now().slice(0, 10);
const USD_ILS = () => Number(H.env("USD_ILS")) || 3.7;
const bad = (m, status) => Object.assign(new Error(m), { status: status || 400, code: "bad_input" });
const lines = (t) => String(t || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const clip = (s, k) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > k ? `${t.slice(0, k - 1)}…` : t; };

// Tests swap the network: fn(url, {method, headers, body}) → {status, json, text?}.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }
async function call(url, opts = {}) {
  if (fetcher) return fetcher(url, opts);
  const r = await fetch(url, opts);
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text: json ? null : text.slice(0, 300) };
}

// ---------- the model and its price ----------
const MODEL = () => H.env("IMAGE_MODEL") || "gemini-3.1-flash-image";
const SIZE = () => (/^(1K|2K|4K)$/.test(H.env("IMAGE_SIZE")) ? H.env("IMAGE_SIZE") : "1K");
// USD per picture (Google's list prices, December 2026). Unknown models count as the dearest so the budget holds.
const PRICES = {
  "gemini-3.1-flash-image": { "1K": 0.067, "2K": 0.101, "4K": 0.151 },
  "gemini-3.1-flash-lite-image": { "1K": 0.0336, "2K": 0.0504, "4K": 0.113 },
  "gemini-nano-banana-2.1": { "1K": 0.0336, "2K": 0.0504, "4K": 0.113 },
  "gemini-3-pro-image": { "1K": 0.134, "2K": 0.134, "4K": 0.24 },
};
const priceUsd = (model = MODEL(), size = SIZE()) => (PRICES[model] && PRICES[model][size]) || 0.24;
const on = () => !!H.env("GEMINI_API_KEY");
const blobOn = () => !!H.env("BLOB_READ_WRITE_TOKEN");
const ASPECTS = ["1:1", "4:5", "9:16", "16:9", "3:4", "4:3"];
const KINDS = {
  product: { he: "תמונת מוצר (סטודיו)", aspect: "1:1", use: "store", brief: "A clean e-commerce product photo on a soft neutral background, studio light, the whole product visible, sharp detail, natural shadow." },
  lifestyle: { he: "לייפסטייל", aspect: "4:5", use: "both", brief: "A warm, authentic lifestyle photo of the product in use in a typical Israeli home or street, natural light, candid, not staged-looking." },
  ad: { he: "מודעה", aspect: "4:5", use: "ads", brief: "A scroll-stopping social ad image that shows the problem being solved at a glance, one clear focal point, space left for a headline." },
  story: { he: "סטורי / ריל (אנכי)", aspect: "9:16", use: "ads", brief: "A vertical full-screen social image, the subject in the middle third, space at the top and bottom for captions." },
  banner: { he: "באנר לחנות", aspect: "16:9", use: "store", brief: "A wide hero banner for the store home page, calm composition with empty space on one side for a headline." },
  other: { he: "אחר", aspect: "1:1", use: "both", brief: "" },
};
const SUPPLIER_HOSTS = /(^|\.)(alicdn\.com|aliexpress\.[a-z.]+|alibaba\.com|1688\.com|made-in-china\.com|cjdropshipping\.com|amazon\.[a-z.]+|media-amazon\.com|ssl-images-amazon\.com|temu\.com|kwcdn\.com|shein\.com|ebayimg\.com|tiktokcdn\.com|fbcdn\.net|cdninstagram\.com)$/i;
const foreign = (url) => { try { return SUPPLIER_HOSTS.test(new URL(url).hostname); } catch { return false; } };

// ---------- the budget (a money approval) ----------
const BUDGET_MARK = "תקציב חודשי ליצירת תמונות";
async function budgetApproval() {
  const all = (await M.list("approval", { kind: "money" })).filter((a) => String(a.title).includes(BUDGET_MARK));
  return { yes: all.find((a) => a.status === "approved") || null, open: all.find((a) => ["pending", "changes"].includes(a.status)) || null, rejected: all.find((a) => a.status === "rejected") || null };
}
async function spent(m = month()) { return (await S.getJSON(`cfg:imgspend:${m}`)) || { usd: 0, images: 0 }; }
async function budget() {
  const a = await budgetApproval();
  const sp = await spent();
  const cap = a.yes ? Number(a.yes.cost) || 0 : 0;
  const spentIls = Math.round(sp.usd * USD_ILS() * 10) / 10;
  return {
    connected: on(), storage: blobOn() ? "blob" : "redis", model: MODEL(), size: SIZE(),
    price_usd: priceUsd(), price_ils: Math.round(priceUsd() * USD_ILS() * 100) / 100,
    approval: a.yes ? a.yes.id : null, waiting: a.open ? a.open.id : null, rejected: !a.yes && a.rejected ? a.rejected.id : null,
    monthly_ils: cap, spent_ils: spentIls, images_this_month: sp.images, left_ils: Math.max(0, Math.round((cap - spentIls) * 10) / 10),
    images_left: cap ? Math.max(0, Math.floor((cap - spentIls) / (priceUsd() * USD_ILS()))) : 0,
    how: on() ? null : "יצירת תמונות לא מחוברת: צריך מפתח Gemini API (Google AI Studio, עם חיוב מופעל) ב-Vercel בשם GEMINI_API_KEY.",
  };
}
// Opens the money request once (or returns the open one).
async function askBudget(by, ils) {
  const a = await budgetApproval();
  if (a.open) return a.open;
  const per = priceUsd() * USD_ILS();
  const cap = Number(ils) || 100;
  return M.save("approval", {
    title: `${BUDGET_MARK} (Gemini, ${MODEL()})`, kind: "money", cost: cap,
    recommendation: `לאשר עד ${cap} ₪ בחודש ליצירת התמונות שלנו באפליקציה: תמונות מוצר, לייפסטייל, מודעות ובאנרים לחנות. כל תמונה עולה כ-${per.toFixed(2)} ₪ (${priceUsd()}$ לפי מחירון Google, ${SIZE()}), כלומר עד כ-${Math.floor(cap / per)} תמונות בחודש. האפליקציה סופרת כל תמונה ועוצרת בתקרה; סוכנים מוגבלים ל-${agentDaily()} ביום.`,
    alternatives: `- ${MODEL() === "gemini-3.1-flash-lite-image" ? "Nano Banana 2 (gemini-3.1-flash-image): איכות גבוהה יותר, כ-0.25 ₪ לתמונה" : "Nano Banana 2 Lite (gemini-3.1-flash-lite-image): חצי מחיר, בלי רפרנסים מרובים"} (משנים IMAGE_MODEL ב-Vercel).\n- צלם מוצר / UGC בתשלום: מאות שקלים לסט, אבל צילום של המוצר האמיתי.\n- תקרה נמוכה יותר (למשל 50 ₪) לחודש הראשון.`,
    evidence: "מחירון Gemini API: https://ai.google.dev/pricing (נבדק 6.12.2026). העלות בפועל מופיעה בכל תמונה (נכס AS-).",
    related: "studio",
  }, null, by);
}
const agentDaily = () => Number(H.env("IMAGE_AGENT_DAILY")) || 12;

// ---------- files ----------
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/mp4": "mp4", "audio/mpeg": "mp3" };
async function storeFile(buf, mime) {
  const key = crypto.randomBytes(12).toString("hex");
  const ext = EXT[mime] || "png";
  if (blobOn()) {
    const r = await call(`https://blob.vercel-storage.com/studio/${key}.${ext}`, {
      method: "PUT", headers: { authorization: `Bearer ${H.env("BLOB_READ_WRITE_TOKEN")}`, "x-api-version": "7", "x-content-type": mime, "x-add-random-suffix": "0", "x-cache-control-max-age": "31536000" }, body: buf,
    });
    if (r.status < 300 && r.json && r.json.url) return { url: r.json.url, store: "blob" };
    console.error("blob upload", r.status, r.text || JSON.stringify(r.json || {}).slice(0, 200));
  }
  if (buf.length > 7 * 1024 * 1024) throw bad("הקובץ גדול מדי לשמירה בלי Vercel Blob. כדאי לחבר Blob (Storage → Blob ב-Vercel).");
  await S.setJSON(`img:${key}`, { mime, data: buf.toString("base64"), at: now() });
  return { url: `${siteUrl()}/api/app?op=img&k=${key}`, store: "redis", key };
}
// The app's public address (the page shows /api/app?op=img links from its own origin whatever host they name).
const siteUrl = () => (H.env("SITE_URL") || H.env("PUBLIC_URL") || (H.env("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${H.env("VERCEL_PROJECT_PRODUCTION_URL")}` : "http://localhost:4400")).replace(/\/$/, "");
async function readFile(key) {
  if (!/^[a-f0-9]{24}$/.test(String(key || ""))) return null;
  const f = await S.getJSON(`img:${key}`);
  return f ? { mime: f.mime, buf: Buffer.from(f.data, "base64") } : null;
}
// Figma's asset links stop working after 7 days (all our pictures went blank on 15.12.2026), so what is behind one is
// copied to our own storage when the asset is saved. Any other link is kept as it is.
const EXPIRING = /^https:\/\/www\.figma\.com\/api\/mcp\/asset\//;
async function keepUrl(url) {
  if (!EXPIRING.test(url || "")) return url;
  const f = await assetBytes({ url }).catch(() => null);
  if (!f || !EXT[f.mime]) throw bad("הקישור של Figma כבר לא עובד (הוא תקף 7 ימים). צריך לייצא את התמונה שוב.");
  return (await storeFile(f.buf, f.mime)).url;
}
// The bytes of one of our own pictures (an asset), for a reference.
async function assetBytes(a) {
  const m = /[?&]k=([a-f0-9]{24})/.exec(a.url || "");
  if (m) return readFile(m[1]);
  const r = await (fetcher ? fetcher(a.url, { binary: true }) : fetch(a.url).then(async (x) => ({ status: x.status, buf: Buffer.from(await x.arrayBuffer()), mime: x.headers.get("content-type") })));
  if (!r || r.status >= 300 || !r.buf) return null;
  return { mime: (r.mime || "image/png").split(";")[0], buf: r.buf };
}

// ---------- Gemini ----------
// One picture. Tries the documented request shape and, if the service doesn't know it, the older one.
async function gemini(prompt, { aspect, refs = [] } = {}) {
  const parts = [{ text: prompt }, ...refs.map((r) => ({ inline_data: { mime_type: r.mime, data: r.buf.toString("base64") } }))];
  const shapes = [
    { v: "v1beta", gen: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect, imageSize: SIZE() } } },
    { v: "v1", gen: { responseModalities: ["TEXT", "IMAGE"], responseFormat: { image: { aspectRatio: aspect, imageSize: SIZE() } } } },
  ];
  let last = null;
  for (const sh of shapes) {
    const r = await call(`https://generativelanguage.googleapis.com/${sh.v}/models/${encodeURIComponent(MODEL())}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": H.env("GEMINI_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: sh.gen }),
    });
    const j = r.json || {};
    if (r.status < 300) {
      const out = ((j.candidates || [])[0] || {}).content || {};
      const img = (out.parts || []).map((p) => p.inlineData || p.inline_data).find((d) => d && d.data);
      if (!img) {
        const why = ((j.candidates || [])[0] || {}).finishReason || (j.promptFeedback && j.promptFeedback.blockReason) || "no image";
        throw bad(`Gemini לא החזיר תמונה (${why}). כדאי לנסח את הכיוון אחרת.`, 502);
      }
      return { buf: Buffer.from(img.data, "base64"), mime: img.mimeType || img.mime_type || "image/png", note: (out.parts || []).map((p) => p.text).filter(Boolean).join(" ").slice(0, 300) };
    }
    last = `${r.status} ${(j.error && j.error.message) || r.text || ""}`.slice(0, 300);
    if (![400, 404].includes(r.status)) break;
  }
  throw bad(`Gemini: ${last}`, 502);
}

// ---------- what we know about a product (our own words only) ----------
async function productFacts(pid) {
  if (!pid) return null;
  const p = await M.get("product", pid);
  if (!p) throw bad(`אין מוצר ${pid}`, 404);
  const problem = p.problem ? await M.get("problem", p.problem) : null;
  const brand = p.brand ? await M.get("brand", p.brand) : null;
  return { p, problem, brand };
}
// Claude turns the facts and the direction into one precise English image prompt. Without a key: a plain template.
async function composePrompt({ facts, creative, kind, direction, text_overlay, aspect, hasRefs }) {
  const K = KINDS[kind] || KINDS.other;
  const p = facts && facts.p;
  const base = [
    K.brief,
    p ? `The product: ${p.store_title || p.name}.${p.bullets ? ` What it does: ${clip(lines(p.bullets).join("; "), 400)}.` : ""}${p.options ? ` Options: ${clip(lines(p.options).join("; "), 160)}.` : ""}` : "",
    facts && facts.problem ? `The problem it solves: ${clip(facts.problem.title, 200)}.` : "",
    creative ? `Creative brief (ours): ${clip(creative.brief || creative.title, 900)}` : "",
    direction ? `Direction from the owner: ${clip(direction, 600)}` : "",
    facts && facts.brand && facts.brand.colors ? `Brand colours: ${facts.brand.colors}.` : "",
    hasRefs ? "Keep the product exactly as it looks in the attached reference photos (our own photos)." : "",
    text_overlay ? `Render this Hebrew text exactly, right-to-left, large and legible: "${clip(text_overlay, 80)}".` : "No text, letters, logos, watermarks or brand names anywhere in the image.",
    `Aspect ratio ${aspect}. Photorealistic, Israeli audience, original composition. Never imitate a known brand, ad or photo.`,
  ].filter(Boolean).join("\n");
  if (!process.env.ANTHROPIC_API_KEY) return base;
  try {
    const c = require("./agents.js").anthropic();
    const res = await c.messages.create({
      model: "claude-haiku-5-5", max_tokens: 800,
      system: "You write one prompt for an image model from a product brief. English, 60-140 words, concrete: subject, setting, light, camera, mood, composition. Keep every constraint you are given (text rules, aspect, references, no brands). Our own original creative: never describe a competitor's ad, a known photo or a brand. No medical or exaggerated claims. Reply with the prompt only.",
      messages: [{ role: "user", content: base }],
    });
    const t = res.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    return t.length > 40 ? `${t}\n${text_overlay ? `Hebrew text to render exactly: "${clip(text_overlay, 80)}".` : "No text, letters, logos or watermarks."}` : base;
  } catch { return base; }
}

// ---------- making pictures ----------
// args: { product?, creative?, kind, aspect?, direction?, count 1–4, references?: [AS-…], text_overlay? }
async function generate(args, ctx = {}) {
  const by = ctx.by || "owner";
  const kind = KINDS[args.kind] ? args.kind : "product";
  const count = Math.max(1, Math.min(4, Number(args.count) || 1));
  const aspect = ASPECTS.includes(args.aspect) ? args.aspect : KINDS[kind].aspect;
  const creative = args.creative ? await M.get("creative", args.creative) : null;
  if (args.creative && !creative) throw bad(`אין קריאייטיב ${args.creative}`, 404);
  const pid = args.product || (creative && creative.product) || null;
  const facts = await productFacts(pid);
  if (!pid && !creative && !args.direction) throw bad("צריך מוצר, בריף או כיוון");
  // references: only our own pictures (asset records), never supplier or marketplace ones
  const refs = [];
  for (const id of (args.references || []).slice(0, 4)) {
    const a = await M.get("asset", id);
    if (!a) throw bad(`אין נכס ${id}`);
    if (!["generated", "ours"].includes(a.source) || foreign(a.url)) throw bad(`${id} אינה תמונה שלנו, ולכן לא משמשת כרפרנס (זכויות יוצרים).`);
    const b = await assetBytes(a);
    if (b) refs.push(b);
  }
  if (!on()) return { ok: false, connect: true, note: (await budget()).how };
  const b = await budget();
  const cost = priceUsd() * count;
  if (!b.approval) {
    if (b.rejected && !args.ask_again) return { ok: false, rejected: b.rejected, note: `בקשת התקציב ${b.rejected} נדחתה. אפשר לפתוח בקשה חדשה עם תקרה אחרת.` };
    const req = await askBudget(by, args.budget_ils);
    return { ok: false, approval: req.id, note: `כדי ליצור תמונות צריך אישור תקציב חודשי (${req.id}, עד ${req.cost} ₪). אחרי האישור לוחצים שוב.` };
  }
  if ((b.spent_ils + cost * USD_ILS()) > b.monthly_ils) return { ok: false, over: true, note: `התקציב החודשי (${b.monthly_ils} ₪) כמעט נגמר: נוצלו ${b.spent_ils} ₪. להגדלה פותחים בקשת תקציב חדשה.` };
  if (ctx.via === "agent") {
    const n = (await S.getJSON(`cfg:imgagent:${day()}`)) || 0;
    if (n + count > agentDaily()) return { ok: false, note: `סוכנים כבר יצרו ${n} תמונות היום (תקרה ${agentDaily()}). ממשיכים מחר.` };
    await S.setJSON(`cfg:imgagent:${day()}`, n + count, 3 * 86400);
  }
  const prompt = await composePrompt({ facts, creative, kind, direction: args.direction, text_overlay: args.text_overlay, aspect, hasRefs: refs.length > 0 });
  const results = await Promise.allSettled(Array.from({ length: count }, () => gemini(prompt, { aspect, refs })));
  const made = [], errors = [];
  let usd = 0;
  for (const r of results) {
    if (r.status !== "fulfilled") { errors.push(String(r.reason && r.reason.message).slice(0, 200)); continue; }
    usd += priceUsd();
    const f = await storeFile(r.value.buf, r.value.mime);
    const title = `${KINDS[kind].he}${facts ? ` · ${clip(facts.p.store_title || facts.p.name, 50)}` : creative ? ` · ${clip(creative.title, 50)}` : ""}`;
    made.push(await M.save("asset", {
      title, kind, source: "generated", url: f.url, product: pid || undefined, creative: creative ? creative.id : undefined, brand: facts && facts.p.brand ? facts.p.brand : undefined,
      use: KINDS[kind].use, status: "new", aspect, prompt, direction: args.direction || undefined, model: MODEL(), cost_usd: Math.round(priceUsd() * 10000) / 10000,
      references: (args.references || []).join(" ") || undefined,
    }, null, by));
  }
  // a failed call is not billed by Google; count only what came back
  const sp = await spent();
  await S.setJSON(`cfg:imgspend:${month()}`, { usd: Math.round((sp.usd + usd) * 10000) / 10000, images: sp.images + made.length }, 400 * 86400);
  if (creative && made.length && creative.status === "brief") await M.save("creative", { status: "producing", ai_tool: `Gemini ${MODEL()}`, asset_url: creative.asset_url || made[0].url }, creative.id, by);
  return { ok: made.length > 0, assets: made.map((a) => ({ id: a.id, url: a.url, kind: a.kind, aspect: a.aspect })), errors, cost_ils: Math.round(usd * USD_ILS() * 100) / 100, budget: await budget() };
}

// Our own photo (e.g. the sample, shot at home), sent from the app as base64. Becomes an asset with source "ours".
async function upload(b, by) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(b.data || ""));
  if (!m) throw bad("צריך תמונה (png, jpg או webp)");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 950 * 1024) throw bad("התמונה גדולה מדי (עד ~900KB אחרי הקטנה)");
  if (b.product && !(await M.get("product", b.product))) throw bad(`אין מוצר ${b.product}`, 404);
  const f = await storeFile(buf, m[1]);
  return M.save("asset", { title: clip(b.title || "תמונה שלנו", 120), kind: KINDS[b.kind] ? b.kind : "product", source: "ours", url: f.url, product: b.product || undefined, use: "both", status: "new", notes: b.notes || undefined }, null, by);
}

// Put one of our pictures on the product's store page (product.images), or take it off.
async function toStore(id, by, remove) {
  const a = await M.get("asset", id);
  if (!a) throw bad(`אין נכס ${id}`, 404);
  if (!["generated", "ours"].includes(a.source) || foreign(a.url)) throw bad("רק תמונות שלנו עולות לחנות (זכויות יוצרים).");
  if (!a.product) throw bad("הנכס לא משויך למוצר");
  const p = await M.get("product", a.product);
  const imgs = lines(p.images).filter((u) => u !== a.url);
  if (!remove) imgs.push(a.url);
  await M.save("product", { images: imgs.join("\n") || null }, p.id, by);
  await M.save("asset", remove ? { use: a.use === "store" ? "none" : a.use === "both" ? "ads" : a.use } : { status: "approved", use: a.use === "ads" ? "both" : a.use === "none" ? "store" : a.use }, a.id, by);
  return { ok: true, product: p.id, images: imgs.length, note: remove ? "הוסר מעמוד המוצר" : `נוסף לעמוד המוצר (${imgs.length} תמונות). יעלה לשופיפיי בשליחה הבאה כטיוטה.` };
}

// ---------- words (Claude) ----------
const RULES = "כתיבה בעברית טבעית וישירה, בגוף שני, לקהל ישראלי. רק ניסוח מקורי שלנו: אסור להעתיק או לחקות ניסוחים של מתחרים או מודעות. אסור להמציא מספרים, ביקורות, ציטוטים, פרסים או מחקרים. בלי טענות רפואיות או טיפוליות (לא 'מרפא', 'מטפל', 'מונע מחלה', 'מאושר וטרינרית') ובלי הבטחות מוחלטות; לכתוב מה המוצר עושה בפועל. בלי שמות מותגים של אחרים.";
async function write(args, ctx = {}) {
  const facts = await productFacts(args.product);
  if (!facts) throw bad("צריך מוצר (PD-…)");
  if (args.draft) return saveDraft(args, facts.p, args.draft, ctx);
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, note: "כתיבה צריכה מפתח Claude (ANTHROPIC_API_KEY)." };
  const { p, problem, brand } = facts;
  const hooks = args.what === "ad_copy" ? (await M.list("hook")).filter((h) => !problem || !h.pain || h.pain === problem.id).slice(0, 12) : [];
  const learnings = (await M.list("learning", null, 8)).map((l) => `- ${clip(l.insight, 200)}`).join("\n");
  const ctxText = [
    `מוצר ${p.id}: ${p.name}`, p.store_title ? `כותרת קיימת: ${p.store_title}` : "", p.bullets ? `יתרונות קיימים:\n${p.bullets}` : "", p.description ? `תיאור קיים:\n${clip(p.description, 1500)}` : "",
    p.options ? `אפשרויות: ${p.options}` : "", p.price ? `מחיר: ${p.price} ₪` : "", p.compare_at_price ? `לפני הנחה: ${p.compare_at_price} ₪` : "", p.shipping_days ? `ימי משלוח: ${p.shipping_days}` : "",
    problem ? `הבעיה: ${problem.title}${problem.audience ? ` (מי סובל: ${problem.audience})` : ""}${problem.failed_solutions ? `\nפתרונות שנכשלו: ${clip(problem.failed_solutions, 600)}` : ""}` : "",
    p.notes ? `הערות: ${clip(p.notes, 800)}` : "", p.main_risk ? `סיכון: ${p.main_risk}` : "",
    brand ? `מותג: ${brand.name}${brand.promise ? `\nהבטחה: ${clip(brand.promise, 400)}` : ""}${brand.voice ? `\nטון: ${clip(brand.voice, 300)}` : ""}${brand.shipping_days ? `\nמשלוח ללקוח: ${brand.shipping_days}` : ""}${brand.returns_days ? `\nביטול עסקה: ${brand.returns_days} ימים` : ""}` : "",
    hooks.length ? `תבניות הוק מופשטות מהספרייה (מבנה בלבד):\n${hooks.map((h) => `- ${h.id} [${h.hook_type || ""}] ${clip(h.template, 160)}`).join("\n")}` : "",
    learnings ? `לקחים אחרונים:\n${learnings}` : "", args.direction ? `כיוון מהבעלים: ${clip(args.direction, 600)}` : "",
  ].filter(Boolean).join("\n");
  const schema = args.what === "ad_copy"
    ? { type: "object", properties: { variants: { type: "array", items: { type: "object", properties: { angle: { type: "string" }, hook: { type: "string" }, hook_type: { type: "string", enum: M.TYPES.hook.fields.hook_type.options }, primary_text: { type: "string" }, headline: { type: "string" }, cta: { type: "string" }, image_idea: { type: "string" } }, required: ["angle", "hook_type", "primary_text", "headline", "cta", "image_idea"], additionalProperties: false } } }, required: ["variants"], additionalProperties: false }
    : { type: "object", properties: { store_title: { type: "string" }, handle: { type: "string" }, subtitle: { type: "string" }, bullets: { type: "array", items: { type: "string" } }, description: { type: "string" }, faq: { type: "array", items: { type: "object", properties: { q: { type: "string" }, a: { type: "string" } }, required: ["q", "a"], additionalProperties: false } }, missing: { type: "array", items: { type: "string" } } }, required: ["store_title", "handle", "bullets", "description", "faq", "missing"], additionalProperties: false };
  const ask = args.what === "ad_copy"
    ? `כתוב ${Math.min(6, Number(args.count) || 3)} גרסאות מודעה (מטא/טיקטוק), כל אחת בזווית אחרת: angle (במילים שלנו), hook (המשפט הפותח), hook_type, primary_text (עד 400 תווים), headline (עד 40 תווים), cta (2–3 מילים), image_idea (רעיון לתמונה, משפט אחד). אפשר להישען על תבנית הוק מהספרייה (מבנה בלבד) ולציין את המזהה בתחילת angle.`
    : "כתוב עמוד מוצר לשופיפיי: store_title (עד 60 תווים), handle (אנגלית, מקפים), subtitle (שורה אחת), bullets (4–6 יתרונות קצרים), description (2–4 פסקאות קצרות, בלי כותרות), faq (3–5 שאלות ותשובות מבוססות עובדות בלבד: משלוח, מידות, החזרות), missing (עובדות שחסרות כדי לכתוב טוב יותר, למשל חומר או מידות).";
  const c = require("./agents.js").anthropic();
  const res = await c.messages.create({
    model: args.model || "claude-opus-5-5", max_tokens: 4000,
    system: `אתה קופירייטר של מותג ישראלי קטן ואמיתי. ${RULES} כשחסרה עובדה, לא ממציאים: כותבים בלעדיה ומציינים ב-missing.`,
    messages: [{ role: "user", content: `${ctxText}\n\n${ask}` }],
    output_config: { format: { type: "json_schema", schema } },
  });
  const out = JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  return args.save ? saveDraft(args, p, out, ctx) : { ok: true, what: args.what, product: p.id, draft: out, saved: [] };
}
// Save a draft (just written, or the one the person read and kept: draft) into the product or as creative briefs.
async function saveDraft(args, p, out, ctx) {
  const result = { ok: true, what: args.what, product: p.id, draft: out, saved: [] };
  {
    if (args.what === "ad_copy") {
      for (const v of (out.variants || []).slice(0, 6)) {
        if (!v || !v.primary_text) continue;
        const hk = /\bHK-\d+/.exec(v.angle || "");
        const cr = await M.save("creative", {
          title: clip(`מודעה · ${v.angle}`.replace(/\bHK-\d+\s*/, ""), 120), product: p.id, kind: "copy", status: "brief", ai_tool: "Claude",
          hook: hk && (await M.get("hook", hk[0])) ? hk[0] : undefined,
          brief: `**פתיח:** ${v.hook || ""}\n\n**טקסט ראשי:**\n${v.primary_text}\n\n**כותרת:** ${v.headline}\n**כפתור:** ${v.cta}\n\n**רעיון לתמונה:** ${v.image_idea}\n\nסוג הוק: ${v.hook_type}`,
        }, null, ctx.by);
        result.saved.push(cr.id);
      }
    } else {
      if (!out.store_title || !out.description) throw bad("חסרים כותרת או תיאור בטיוטה");
      const fields = { store_title: out.store_title, bullets: (out.bullets || []).join("\n"), description: [out.subtitle, out.description, (out.faq || []).length ? `שאלות נפוצות\n${out.faq.map((f) => `${f.q}\n${f.a}`).join("\n\n")}` : ""].filter(Boolean).join("\n\n") };
      if (!p.handle && out.handle) fields.handle = String(out.handle).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      await M.save("product", fields, p.id, ctx.by);
      result.saved.push(p.id);
    }
  }
  return result;
}

// ---------- supplier pictures (CJ, for looking inside the app only) ----------
async function supplierImages(id, by) {
  const sp = await M.get("supplier", id);
  if (!sp) throw bad(`אין ספק ${id}`, 404);
  const m = /-p-([A-Za-z0-9-]+)\.html/.exec(sp.url || "") || /\(([0-9A-F-]{20,})\)/i.exec(sp.name || "");
  if (!m) return { ok: false, note: "אין לספק הזה קישור CJ, ולכן אין מאיפה להביא תמונות דרך API (ספקים אחרים חוסמים קריאה)." };
  const SRC = require("./sourcing.js");
  if (!H.env("CJ_API_KEY")) return { ok: false, note: SRC.HOW.cj };
  const d = await SRC.cjProduct(m[1]);
  const imgs = (d.images || []).slice(0, 8);
  if (!imgs.length) return { ok: false, note: "CJ לא החזיר תמונות למוצר הזה." };
  await M.setSystem("supplier", sp.id, { images: imgs.join("\n") }, by);
  return { ok: true, supplier: sp.id, images: imgs.length, note: "תמונות הספק נשמרו כקישורים לצפייה פנימית בלבד: לא עולות לחנות ולא משמשות כרפרנס ליצירה." };
}

module.exports = { generate, upload, toStore, write, budget, askBudget, supplierImages, readFile, storeFile, keepUrl, assetBytes, productFacts, KINDS, ASPECTS, PRICES, priceUsd, foreign, _setFetch };
