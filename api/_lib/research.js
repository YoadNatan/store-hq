// Store HQ · the research hub: every data source the research stage chose, in one place, each one a button.
// A run starts an Apify actor and returns at once (runs take minutes, a request has seconds); the page asks again a
// few seconds later (research_poll) and the clock collects whatever is still open. What comes back is summarised into a
// `research` record (RS-): numbers, counts and our own paraphrases only. Review text, ad wording, titles and creative
// are read in memory (Claude Haiku names themes, hook types and product kinds) and never stored.
// Sources without an API (Minea, Kalodata) get a prepared browser check instead.
"use strict";
const S = require("./store.js");
const M = require("./model.js");
const CMP = require("./competitors.js");

const now = () => new Date().toISOString();
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const clip = (s, k) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > k ? `${t.slice(0, k - 1)}…` : t; };
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const countBy = (arr) => { const m = {}; for (const x of arr) if (x) m[x] = (m[x] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const pct = (part, all) => (all ? Math.round((100 * part) / all) : 0);
const fmtN = (v) => (v == null ? "–" : Number(v).toLocaleString("en-US"));
const ANGLE_HE = { question: "שאלה", bold_claim: "טענה נועזת", pattern_interrupt: "שבירת דפוס", before_after: "לפני/אחרי", pov: "נקודת מבט", problem_agitation: "הגברת הכאב", social_proof: "הוכחה חברתית", curiosity_gap: "פער סקרנות", demo: "הדגמה" };
const FORMAT_HE = { video: "וידאו", image: "תמונה", carousel: "קרוסלה", other: "אחר" };
const FORMAT_OF = { VIDEO: "video", IMAGE: "image", CAROUSEL: "carousel", DCO: "carousel", DPA: "carousel" };

// Claude Haiku with a JSON schema. null without a key or on any error (the summary then says what it couldn't do).
async function haiku(system, user, schema, maxTokens) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const c = require("./agents.js").anthropic();
    const res = await c.messages.create({
      model: "claude-haiku-5-5", max_tokens: maxTokens || 2000, system,
      messages: [{ role: "user", content: user }],
      output_config: { format: { type: "json_schema", schema } },
    });
    return JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  } catch { return null; }
}
const ANGLES = () => M.TYPES.hook.fields.hook_type.options.map((o) => (typeof o === "string" ? o : o.value));
// Per ad: its hook type and the kind of product it sells, in two or three Hebrew words of our own.
async function adsRead(texts) {
  if (!texts.length) return [];
  const r = await haiku(
    `For each ad, name its opening hook type (one of: ${ANGLES().join(", ")}) and the kind of product it sells in 1-3 plain Hebrew words (a generic category such as "רתמה לכלב", never a brand). Reply only with the list, in order. Do not quote or repeat the ads.`,
    texts.map((t, i) => `<ad n="${i + 1}">${clip(t, 500)}</ad>`).join("\n"),
    { type: "object", properties: { ads: { type: "array", items: { type: "object", properties: { angle: { type: "string", enum: ANGLES() }, product: { type: "string" } }, required: ["angle", "product"], additionalProperties: false } } }, required: ["ads"], additionalProperties: false },
    3000);
  return texts.map((_, i) => (r && r.ads && r.ads[i]) || null);
}

// ---------- the sources ----------
// fields: what the form asks. input(params): the actor's input. sum(items, params): { summary, data, title }.
const PET = "19000000000";
const SOURCES = [
  {
    key: "trends", name: "Google Trends ישראל", actor: "apify~google-trends-scraper", area: "ביקוש",
    gives: "כמה מחפשים בישראל, מגמה מול שנה שעברה, עונתיות וחיפושים קשורים. עד 5 מונחים להשוואה.",
    cost: "כ-0.05$ להרצה",
    fields: [
      { k: "terms", label: "מונחי חיפוש (מופרדים בפסיק)", req: true, placeholder: "רתמה לכלב, אילוף כלבים, רצועה לכלב" },
      { k: "range", label: "תקופה", options: [["today 5-y", "5 שנים"], ["", "12 חודשים"], ["today 3-m", "3 חודשים"]] },
    ],
    input: (p) => { const terms = splitTerms(p.terms).slice(0, 5); return { searchTerms: [terms.join(",")], isMultiple: true, geo: "IL", timeRange: p.range ?? "today 5-y", maxItems: 5 }; },
    sum: trendsSum,
  },
  {
    key: "amazon_reviews", name: "ביקורות Amazon", actor: "junglee~amazon-reviews-scraper", area: "כאבים",
    gives: "דירוג, פיזור כוכבים והכאבים והשבחים החוזרים במוצר (מנוסח מחדש, בלי ציטוטים).",
    cost: "בתוכנית החינמית: 10 ביקורות למוצר בהרצה",
    fields: [
      { k: "url", label: "קישור למוצר ב-Amazon", req: true, placeholder: "https://www.amazon.com/dp/…" },
      { k: "critical", label: "רק ביקורות ביקורתיות (1–3 כוכבים)", options: [["", "הכל"], ["critical", "רק ביקורתיות"]] },
    ],
    input: (p) => ({ productUrls: [{ url: String(p.url).trim() }], maxReviews: 100, sort: "helpful", filterByRatings: [p.critical === "critical" ? "critical" : "allStars"], includeGdprSensitive: false }),
    sum: amazonSum,
  },
  {
    key: "tiktok_ads", name: "המודעות המובילות ב-TikTok", actor: "codebyte~tiktok-creative-center-top-ads", area: "הוקים ומודעות",
    gives: "המודעות הכי חזקות בתחום חיות המחמד: אילו מוצרים, אילו סוגי הוקים, CTR ולייקים. רק מבנה וספירות.",
    cost: "כ-0.10$ להרצה",
    fields: [
      { k: "country", label: "מדינה", options: [["US", "ארה״ב"], ["GB", "בריטניה"], ["IL", "ישראל"]] },
      { k: "period", label: "תקופה", options: [["30", "30 יום"], ["180", "180 יום"], ["7", "7 ימים"]] },
    ],
    input: (p) => ({ country: [p.country || "US"], period: p.period || "30", industry: [PET], sort_by: "impression", limit: 50 }),
    sum: tiktokAdsSum,
  },
  {
    key: "tiktok_trends", name: "האשטגים חמים ב-TikTok", actor: "data_xplorer~tiktok-trends", area: "ביקוש",
    gives: "ההאשטגים שעולים עכשיו במדינה, עם צפיות ופוסטים. טוב לזיהוי טרנד מוקדם.",
    cost: "כ-0.02$ להרצה",
    fields: [
      { k: "country", label: "מדינה", options: [["IL", "ישראל"], ["US", "ארה״ב"], ["GB", "בריטניה"]] },
      { k: "period", label: "תקופה", options: [["30", "30 יום"], ["7", "7 ימים"], ["90", "90 יום"]] },
      { k: "pets", label: "רק חיות מחמד", options: [["yes", "כן"], ["", "כל התחומים"]] },
    ],
    input: (p) => ({ trendType: "hashtags", countryCode: p.country || "IL", hashtagPeriod: p.period || "30", industryId: p.pets === "" ? "" : PET, maxItems: 50 }),
    sum: tiktokTrendsSum,
  },
  {
    key: "meta_ads", name: "ספריית המודעות של Meta (ישראל)", actor: "apify~facebook-ads-scraper", area: "תחרות",
    gives: "מי מפרסם בישראל על מילת מפתח: כמה מודעות, כמה מפרסמים, כמה זמן רצות, פורמטים וסוגי הוקים. בלי ניסוחים.",
    cost: "כ-0.25$ להרצה (50 מודעות)",
    fields: [{ k: "q", label: "מילת מפתח", req: true, placeholder: "רתמה לכלב" }],
    input: (p) => ({ startUrls: [{ url: CMP.ADLIB(String(p.q).trim()) }], resultsLimit: 50, activeStatus: "active" }),
    sum: metaAdsSum,
  },
  {
    key: "traffic", name: "תנועה לאתר (Similarweb)", actor: "tri_angle~fast-similarweb-scraper", area: "תחרות",
    gives: "ביקורים בחודש ודירוג בישראל לאתר אחד (הערכה ציבורית). לאתרים קטנים אין נתון.",
    cost: "כ-0.01$ להרצה",
    fields: [{ k: "domain", label: "דומיין", req: true, placeholder: "petrix.co.il" }],
    input: (p) => ({ websites: [domainOf(p.domain)] }),
    sum: trafficSum,
  },
];
// No API: a prepared check in the owner's browser (they signed up there themselves).
const MANUAL = [
  { key: "minea", name: "Minea", area: "מוצרים ומודעות", url: "https://app.minea.com/", gives: "מוצרים ומודעות מנצחים בפייסבוק וטיקטוק, לפי מדינה ונישה.", how: "אין API ציבורי: Store HQ מכין בדיקה ל-Claude בדפדפן שלך, והתוצאות חוזרות לכאן כרשומת מחקר." },
  { key: "kalodata", name: "Kalodata", area: "מכירות", url: "https://www.kalodata.com/", gives: "מכירות משוערות של מוצרים ב-TikTok Shop.", how: "אין API ציבורי: Store HQ מכין בדיקה ל-Claude בדפדפן שלך, והתוצאות חוזרות לכאן כרשומת מחקר." },
];
const BY_KEY = Object.fromEntries(SOURCES.map((s) => [s.key, s]));

function splitTerms(s) { return String(s || "").split(/[,\n،]/).map((x) => x.trim()).filter(Boolean); }
function domainOf(s) { const t = String(s || "").trim(); try { return new URL(/^https?:/.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, ""); } catch { return t; } }

// ---------- summaries ----------
function trendsSum(items, p) {
  const asked = splitTerms(p.terms);
  const series = {};
  const related = [];
  for (const it of items) {
    if (!it || it.error) continue;
    const names = splitTerms(it.searchTerm || it.inputUrlOrTerm || it.term || "").length ? splitTerms(it.searchTerm || it.inputUrlOrTerm || it.term) : asked;
    const tl = it.interestOverTime_timelineData || (it.interestOverTime && it.interestOverTime.timelineData) || [];
    for (const pt of tl) {
      const vals = Array.isArray(pt.value) ? pt.value : [pt.value];
      vals.forEach((v, i) => { const name = names[i] || asked[i] || `מונח ${i + 1}`; (series[name] = series[name] || []).push({ t: Number(pt.time) * 1000 || Date.parse(pt.formattedTime) || 0, v: n(v) || 0 }); });
    }
    for (const q of (it.relatedQueries_top || (it.relatedQueries && it.relatedQueries.top) || []).slice(0, 5)) if (q && q.query) related.push({ term: names[0], query: clip(q.query, 60), value: n(q.value) });
    for (const q of (it.relatedQueries_rising || (it.relatedQueries && it.relatedQueries.rising) || []).slice(0, 5)) if (q && q.query) related.push({ term: names[0], query: clip(q.query, 60), rising: String(q.formattedValue || q.value || "") });
  }
  const year = 365 * 864e5, q = 91 * 864e5;
  const terms = Object.entries(series).map(([term, pts]) => {
    pts.sort((a, b) => a.t - b.t);
    const last = pts.length ? pts[pts.length - 1].t : 0;
    const avg = (from, to) => { const xs = pts.filter((x) => x.t > from && x.t <= to).map((x) => x.v); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
    const recent = avg(last - q, last), before = avg(last - year - q, last - year);
    const peak = pts.reduce((m, x) => (x.v > m.v ? x : m), { v: -1, t: 0 });
    const months = {};
    for (const x of pts) { const k = new Date(x.t).toISOString().slice(0, 7); (months[k] = months[k] || []).push(x.v); }
    return {
      term, avg: Math.round(pts.reduce((a, x) => a + x.v, 0) / Math.max(1, pts.length)), recent: recent == null ? null : Math.round(recent),
      yoy: recent != null && before ? Math.round((100 * (recent - before)) / before) : null,
      peak_month: peak.t ? new Date(peak.t).toLocaleDateString("he-IL", { month: "long", year: "numeric" }) : null,
      series: Object.entries(months).map(([m, xs]) => [m, Math.round(xs.reduce((a, b) => a + b, 0) / xs.length)]).slice(-60),
    };
  }).sort((a, b) => b.avg - a.avg);
  if (!terms.length) return { summary: "Google Trends לא החזיר נתונים למונחים האלה בישראל (נפח חיפוש נמוך מדי, או שהמונח לא מוכר).", data: { terms: [], related } };
  const lines = terms.map((t) => `- **${t.term}**: ממוצע ${t.avg}${t.recent != null ? `, 3 חודשים אחרונים ${t.recent}` : ""}${t.yoy != null ? ` (${t.yoy >= 0 ? "+" : ""}${t.yoy}% מול שנה שעברה)` : ""}${t.peak_month ? `, שיא ב${t.peak_month}` : ""}`);
  const lead = terms[0];
  return {
    summary: [`ההשוואה יחסית (100 = שיא החיפוש של המונח החזק בתקופה). המוביל: ${lead.term}.`, ...lines, related.length ? `חיפושים קשורים: ${[...new Set(related.map((r) => r.query))].slice(0, 8).join(", ")}` : ""].filter(Boolean).join("\n"),
    data: { terms, related }, headline: `${lead.term} מוביל (${lead.avg})${lead.yoy != null ? `, ${lead.yoy >= 0 ? "+" : ""}${lead.yoy}% בשנה` : ""}`,
  };
}

async function amazonSum(items) {
  const rows = items.filter((x) => x && !x.error && (x.ratingScore != null || x.reviewDescription || x.reviewTitle));
  if (!rows.length) return { summary: "לא חזרו ביקורות (קישור לא נכון, מוצר בלי ביקורות, או חסימה זמנית). כדאי לנסות שוב או מוצר אחר.", data: { count: 0 } };
  const stars = rows.map((r) => n(r.ratingScore)).filter((x) => x != null);
  const dist = [5, 4, 3, 2, 1].map((s) => [s, stars.filter((x) => Math.round(x) === s).length]);
  const avg = stars.length ? Math.round((10 * stars.reduce((a, b) => a + b, 0)) / stars.length) / 10 : null;
  const prod = rows.find((r) => r.productTitle || r.product) || {};
  const totalRatings = n(prod.countRatings ?? prod.reviewsCount ?? (prod.product && prod.product.reviewsCount));
  const texts = rows.map((r) => `${n(r.ratingScore) || "?"}★ ${clip(r.reviewTitle, 80)} · ${clip(r.reviewDescription, 400)}`);
  const t = await haiku(
    "You read product reviews and report the recurring themes in plain Hebrew, in your own words (max 12 words each, never quote or copy a phrase, no names). kind: pain for complaints, praise for what buyers like. count: how many of the reviews mention it.",
    texts.map((x, i) => `<review n="${i + 1}">${x}</review>`).join("\n"),
    { type: "object", properties: { themes: { type: "array", items: { type: "object", properties: { theme: { type: "string" }, kind: { type: "string", enum: ["pain", "praise"] }, count: { type: "integer" } }, required: ["theme", "kind", "count"], additionalProperties: false } } }, required: ["themes"], additionalProperties: false });
  const themes = t && Array.isArray(t.themes) ? t.themes.slice(0, 10).map((x) => ({ theme: clip(x.theme, 90), kind: x.kind, count: Math.min(rows.length, Math.max(0, Number(x.count) || 0)) })).sort((a, b) => b.count - a.count) : null;
  const pains = (themes || []).filter((x) => x.kind === "pain"), praise = (themes || []).filter((x) => x.kind === "praise");
  return {
    summary: [
      `${rows.length} ביקורות נקראו${avg != null ? `, ממוצע ${avg}★` : ""}${totalRatings ? ` (במוצר ${fmtN(totalRatings)} דירוגים)` : ""}. פיזור: ${dist.map(([s, c]) => `${s}★ ${c}`).join(" · ")}.`,
      pains.length ? `כאבים חוזרים:\n${pains.map((x) => `- ${x.theme} (${x.count}/${rows.length})`).join("\n")}` : "",
      praise.length ? `מה אוהבים:\n${praise.map((x) => `- ${x.theme} (${x.count}/${rows.length})`).join("\n")}` : "",
      themes ? "" : "את הנושאים לא סיכמתי (אין מפתח Claude זמין). הספירות למעלה מדויקות.",
      rows.length <= 10 ? "מדגם קטן (מגבלת התוכנית החינמית של Apify): סימן כיוון, לא הוכחה." : "",
    ].filter(Boolean).join("\n"),
    data: { count: rows.length, avg, dist, total_ratings: totalRatings, themes },
    headline: pains[0] ? `כאב מוביל: ${pains[0].theme}` : avg != null ? `ממוצע ${avg}★ ב-${rows.length} ביקורות` : `${rows.length} ביקורות`,
  };
}

async function tiktokAdsSum(items) {
  const rows = items.filter((x) => x && !x.error);
  if (!rows.length) return { summary: "TikTok לא החזיר מודעות לסינון הזה.", data: { count: 0 } };
  const text = (r) => [r.ad_title, r.title, r.brand_name ? "" : "", r.video_info && r.video_info.desc].filter(Boolean).join(" · ");
  const read = await adsRead(rows.map(text));
  const products = countBy(read.map((x) => x && x.product && clip(x.product, 30)));
  const angles = countBy(read.map((x) => x && x.angle));
  const ctr = median(rows.map((r) => n(r.ctr)));
  const likes = median(rows.map((r) => n(r.like ?? r.likes)));
  const objectives = countBy(rows.map((r) => r.objective_key || r.objective));
  return {
    summary: [
      `${rows.length} מודעות מובילות בתחום חיות המחמד${ctr != null ? `, CTR חציוני ${ctr < 1 ? Math.round(ctr * 1000) / 10 : Math.round(ctr * 10) / 10}%` : ""}${likes != null ? `, לייקים חציוני ${fmtN(likes)}` : ""}.`,
      products.length ? `מה מוכרים: ${products.slice(0, 8).map(([k, c]) => `${k} ${c}`).join(" · ")}` : "",
      angles.length ? `סוגי הוקים: ${angles.slice(0, 6).map(([k, c]) => `${ANGLE_HE[k] || k} ${pct(c, rows.length)}%`).join(" · ")}` : "",
      objectives.length ? `מטרות קמפיין: ${objectives.slice(0, 4).map(([k, c]) => `${k} ${c}`).join(" · ")}` : "",
      read.some(Boolean) ? "" : "מוצרים והוקים לא סווגו (אין מפתח Claude זמין).",
    ].filter(Boolean).join("\n"),
    data: { count: rows.length, products, angles, ctr_median: ctr, likes_median: likes, objectives },
    headline: products[0] ? `הכי הרבה מודעות: ${products[0][0]} (${products[0][1]})` : `${rows.length} מודעות`,
  };
}

function tiktokTrendsSum(items) {
  const rows = items.filter((x) => x && !x.error).map((r) => ({
    tag: clip(r.hashtag_name || r.hashtagName || r.hashtag || r.name || "", 40),
    views: n(r.video_views ?? r.videoViews ?? r.views),
    posts: n(r.publish_cnt ?? r.publishCnt ?? r.posts ?? r.postCount),
    rank: n(r.rank),
    up: r.rank_diff_type === 1 || r.rankDiffType === 1 || r.is_new === true || r.isNew === true,
  })).filter((r) => r.tag);
  if (!rows.length) return { summary: "TikTok לא החזיר האשטגים לסינון הזה.", data: { count: 0 } };
  rows.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (b.views || 0) - (a.views || 0));
  const top = rows.slice(0, 20);
  return {
    summary: [`${rows.length} האשטגים בטרנד.`, ...top.slice(0, 12).map((r) => `- #${r.tag}${r.views != null ? `: ${fmtN(r.views)} צפיות` : ""}${r.posts != null ? `, ${fmtN(r.posts)} פוסטים` : ""}${r.up ? " ↑" : ""}`)].join("\n"),
    data: { count: rows.length, top },
    headline: `#${top[0].tag} מוביל${top[0].views != null ? ` (${fmtN(top[0].views)} צפיות)` : ""}`,
  };
}

async function metaAdsSum(items) {
  const ads = items.filter((x) => x && !x.error && (x.adArchiveID || x.adArchiveId || x.snapshot));
  if (!ads.length) return { summary: "לא נמצאו מודעות פעילות בישראל למילה הזו. או שאין תחרות בפרסום, או שהמילה לא מופיעה בטקסט המודעות.", data: { count: 0 } };
  const day = 864e5;
  const started = ads.map((a) => Date.parse(a.startDateFormatted || (a.startDate ? new Date(a.startDate * 1000).toISOString() : "")) || null);
  const ages = started.filter(Boolean).map((t) => Math.round((Date.now() - t) / day));
  const advertisers = countBy(ads.map((a) => clip(a.pageName, 40)));
  const formats = countBy(ads.map((a) => FORMAT_OF[String((a.snapshot && a.snapshot.displayFormat) || "").toUpperCase()] || "other"));
  const total = Math.max(ads.length, ...ads.map((a) => Number(a.totalCount) || 0));
  const read = await adsRead(ads.map((a) => {
    const sn = a.snapshot || {};
    const b = sn.body && (sn.body.text || (sn.body.markup && sn.body.markup.__html));
    return [sn.title, b].filter(Boolean).join(" · ").replace(/<[^>]+>/g, " ");
  }));
  const angles = countBy(read.map((x) => x && x.angle));
  const longest = ages.length ? Math.max(...ages) : null;
  return {
    summary: [
      `${total > ads.length ? `כ-${fmtN(total)} מודעות פעילות (נקראו ${ads.length})` : `${ads.length} מודעות פעילות`} מ-${advertisers.length} מפרסמים בישראל.`,
      `מפרסמים מובילים: ${advertisers.slice(0, 6).map(([k, c]) => `${k} (${c})`).join(" · ")}`,
      longest != null ? `הוותיקה רצה ${longest} ימים; ${ages.filter((x) => x >= 30).length} רצות 30+ ימים (סימן שהן מוכרות); ${ages.filter((x) => x <= 30).length} חדשות בחודש האחרון.` : "",
      `פורמטים: ${formats.map(([k, c]) => `${FORMAT_HE[k] || k} ${pct(c, ads.length)}%`).join(" · ")}`,
      angles.length ? `סוגי הוקים: ${angles.slice(0, 6).map(([k, c]) => `${ANGLE_HE[k] || k} ${pct(c, ads.length)}%`).join(" · ")}` : "",
      "מפרסם שחוזר כאן ולא נמצא אצלנו במתחרים: כדאי להוסיף אותו (המתחרים נבדקים אוטומטית כל שבוע).",
    ].filter(Boolean).join("\n"),
    data: { count: ads.length, total, advertisers: advertisers.slice(0, 15), formats, angles, longest_days: longest, running_30d: ages.filter((x) => x >= 30).length, new_30d: ages.filter((x) => x <= 30).length },
    headline: `${fmtN(total)} מודעות מ-${advertisers.length} מפרסמים`,
  };
}

function trafficSum(items, p) {
  const t = CMP.trafficOf(items);
  const d = domainOf(p.domain);
  if (!t || (t.visits == null && t.rank == null)) return { summary: `ל-${d} אין נתוני תנועה ב-Similarweb (בדרך כלל: פחות מ-5,000 ביקורים בחודש).`, data: { domain: d } };
  return {
    summary: `${d}: ${t.visits != null ? `כ-${fmtN(t.visits)} ביקורים בחודש` : "אין הערכת ביקורים"}${t.crank ? `, מקום ${fmtN(t.crank)} בישראל` : ""}${t.rank ? `, מקום ${fmtN(t.rank)} בעולם` : ""}. הערכה ציבורית, לא נתון של האתר.`,
    data: { domain: d, ...t }, headline: t.visits != null ? `כ-${fmtN(t.visits)} ביקורים בחודש` : `מקום ${fmtN(t.crank || t.rank)}`,
  };
}

// ---------- runs ----------
const apifyOn = () => !!process.env.APIFY_TOKEN;
async function sources() {
  const auto = await require("./agents.js").autoRuns();
  const all = await M.list("research");
  const last = (k) => all.filter((r) => r.source === k).sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")))[0] || null;
  const brief = (r) => (r ? { id: r.id, title: r.title, status: r.status, created: r.created, headline: r.headline || "" } : null);
  return {
    chief: await require("./agents.js").chiefInfo().catch(() => null),
    sourcing: require("./sourcing.js").status(), apify: apifyOn(), claude: !!process.env.ANTHROPIC_API_KEY, radar: !!process.env.CLOUDFLARE_API_TOKEN,
    sources: SOURCES.map((s) => ({ key: s.key, name: s.name, area: s.area, gives: s.gives, cost: s.cost, fields: s.fields, on: apifyOn(), last: brief(last(s.key)), runs: all.filter((r) => r.source === s.key).length })),
    manual: MANUAL.map((s) => ({ ...s, last: brief(last(s.key)) })),
    auto: [
      { name: "מתחרים: קטלוג ומחירים", how: "כל מתחרה נבדק לבד לפי התדירות שלו", href: "#competitor" },
      { name: "מתחרים: מודעות ותנועה", how: apifyOn() ? (auto ? "נאסף אוטומטית דרך Apify בבדיקה השבועית" : "הריצות האוטומטיות כבויות: נאסף דרך Apify רק כשלוחצים \"לבדוק עכשיו\" במתחרה") : "בדיקה שבועית מוכנה בדפדפן (אין APIFY_TOKEN)", href: "#competitor" },
      { name: "דירוג תנועה Cloudflare Radar", how: process.env.CLOUDFLARE_API_TOKEN ? "פעיל בכל בדיקת מתחרה" : "כבוי: חסר CLOUDFLARE_API_TOKEN", href: "#competitor" },
      ...(() => { const st = require("./sourcing.js").status(); return [
        { name: "ספקים ומשלוח לישראל: CJdropshipping API", how: st.cj.connected ? "פעיל: חיפוש, וריאציות ועלות משלוח לישראל (supplier_search, supplier_quote)" : "כבוי: חסר CJ_API_KEY", href: "#supplier" },
      ]; })(),
      { name: "קריאת דפים באינטרנט", how: "הסוכנים והעוזר קוראים כל דף (fetch_page, web_fetch)", href: "#agents" },
    ],
    recent: all.sort((a, b) => String(b.created || "").localeCompare(String(a.created || ""))).slice(0, 20).map((r) => ({ id: r.id, title: r.title, source: r.source, status: r.status, created: r.created, headline: r.headline || "", product: r.product || null, problem: r.problem || null })),
  };
}

// What the chief manager (or anyone) needs to choose research without typing: leading products and problems, the links
// already in records, competitors' domains, what is missing or stale, and what already ran.
const AMAZON_RE = /https?:\/\/(?:www\.)?amazon\.[a-z.]+\/(?:[^\s"'<>]*?\/)?(?:dp|gp\/product)\/[A-Z0-9]{10}/gi;
async function ideas() {
  const [products, problems, competitors, runs] = await Promise.all([M.list("product"), M.list("problem"), M.list("competitor"), M.list("research")]);
  const live = products.filter((x) => x.stage !== "killed" && !x.veto).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 6);
  const recent = runs.filter((r) => r.status !== "failed").sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")));
  const ageDays = (r) => (r ? Math.floor((Date.now() - Date.parse(r.created || 0)) / 86400000) : null);
  const lastFor = (src, test) => recent.find((r) => r.source === src && (!test || test(r))) || null;
  const amazonIn = (...recs) => [...new Set(recs.filter(Boolean).flatMap((r) => JSON.stringify(r).match(AMAZON_RE) || []))].slice(0, 5);
  const gaps = [];
  const prods = live.map((x, i) => {
    const prob = problems.find((q) => q.id === x.problem);
    const mine = (src) => lastFor(src, (r) => r.product === x.id);
    const t = mine("trends"), m = mine("meta_ads"), az = mine("amazon_reviews");
    if (i < 3) {
      if (!t || ageDays(t) > 30) gaps.push({ source: "trends", product: x.id, why: t ? `Google Trends ל-${x.name} בן ${ageDays(t)} ימים` : `אין Google Trends ל-${x.name}` });
      if (!m || ageDays(m) > 14) gaps.push({ source: "meta_ads", product: x.id, why: m ? `בדיקת מודעות Meta ל-${x.name} בת ${ageDays(m)} ימים` : `לא נבדקו מודעות Meta בישראל ל-${x.name}` });
      if (!az) gaps.push({ source: "amazon_reviews", product: x.id, why: `אין ניתוח ביקורות Amazon ל-${x.name}` });
    }
    return { id: x.id, name: x.name, score: x.score ?? null, stage: x.stage || "idea", problem: prob ? { id: prob.id, title: prob.title } : null, amazon_links: amazonIn(x, prob),
      last: { trends: t ? `${t.id} לפני ${ageDays(t)} ימים` : null, meta_ads: m ? `${m.id} לפני ${ageDays(m)} ימים` : null, amazon_reviews: az ? `${az.id} לפני ${ageDays(az)} ימים` : null } };
  });
  const comps = competitors.filter((c) => c.status !== "dropped" && c.status !== "ignored").map((c) => {
    const dom = c.url ? domainOf(c.url) : "";
    const tr = dom ? lastFor("traffic", (r) => { try { return domainOf(JSON.parse(r.query || "{}").domain) === dom; } catch { return false; } }) : null;
    if (dom && (!tr || ageDays(tr) > 30) && c.traffic_visits == null) gaps.push({ source: "traffic", competitor: c.id, why: `אין נתון תנועה ל-${c.name} (${dom})` });
    return { id: c.id, name: c.name, domain: dom || null, threat: c.threat ?? null, est_orders_month: c.est_orders_month ?? null, traffic: tr ? `${tr.id} לפני ${ageDays(tr)} ימים` : null };
  });
  const ta = lastFor("tiktok_ads"), tt = lastFor("tiktok_trends");
  if (!ta || ageDays(ta) > 30) gaps.push({ source: "tiktok_ads", why: ta ? `המודעות המובילות ב-TikTok נבדקו לפני ${ageDays(ta)} ימים` : "המודעות המובילות ב-TikTok לא נבדקו" });
  if (!tt || ageDays(tt) > 7) gaps.push({ source: "tiktok_trends", why: tt ? `האשטגים חמים נבדקו לפני ${ageDays(tt)} ימים` : "האשטגים חמים בישראל לא נבדקו" });
  const used = await agentRunsToday();
  return {
    apify: apifyOn(), left_today: Math.max(0, AGENT_DAILY - used), daily_limit: AGENT_DAILY, repeat_days: REPEAT_DAYS,
    products: prods, competitors: comps, gaps,
    done: recent.slice(0, 25).map((r) => ({ id: r.id, source: r.source, input: r.query || "", status: r.status, created: r.created, product: r.product || null, headline: r.headline || "" })),
    tips: "Hebrew search terms: 1-3 word categories Israelis type (long problem phrases have ~no volume). Trends: add one known anchor term so numbers compare. Amazon: a /dp/ link of the best-selling item of the same kind (web_search), critical=critical for pains. Link every run to its product or problem.",
  };
}

const titleFor = (s, p) => `${s.name}: ${clip(s.key === "trends" ? splitTerms(p.terms).join(", ") : s.key === "amazon_reviews" ? String(p.url).replace(/^https?:\/\/(www\.)?/, "") : s.key === "meta_ads" ? p.q : s.key === "traffic" ? domainOf(p.domain) : `${p.country || ""} ${p.period ? `${p.period} יום` : ""}`, 70)}`;

// Agents (the chief manager above all) run research by themselves: a daily cap keeps the Apify bill small, and the
// same source with the same input within REPEAT_DAYS returns the earlier record instead of paying again.
const AGENT_DAILY = 8;
const REPEAT_DAYS = 3;
const israelDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d ? new Date(d) : new Date());
const normQuery = (source, p) => {
  const x = p || {};
  if (source === "trends") return splitTerms(x.terms).map((t) => t.toLowerCase()).sort().join(",") + `|${x.range ?? "today 5-y"}`;
  if (source === "amazon_reviews") { const m = String(x.url || "").match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i); return `${m ? m[1].toUpperCase() : String(x.url || "").trim()}|${x.critical || ""}`; }
  if (source === "traffic") return domainOf(x.domain);
  if (source === "meta_ads" || source === "minea" || source === "kalodata") return String(x.q || "").trim().toLowerCase();
  return `${x.country || ""}|${x.period || ""}|${x.pets ?? ""}`;
};
const byAgent = (r) => String(r.created_by || "").startsWith("agent:");
async function agentRunsToday() { const d = israelDay(); return (await M.list("research")).filter((r) => byAgent(r) && r.created && israelDay(r.created) === d).length; }
async function start(a, by) {
  const s = BY_KEY[a.source];
  const p = a.params || {};
  if (String(by || "").startsWith("agent:") && (s || MANUAL.some((x) => x.key === a.source))) {
    const key = normQuery(a.source, p);
    const since = Date.now() - REPEAT_DAYS * 86400000;
    const prev = (await M.list("research")).find((r) => r.source === a.source && r.status !== "failed" && Date.parse(r.created || 0) > since && (() => { try { return normQuery(a.source, JSON.parse(r.query || "{}")) === key; } catch { return false; } })());
    if (prev) return { ok: true, id: prev.id, status: prev.status, reused: true, note: `Same input ran ${prev.created.slice(0, 10)} (${prev.id}): use it (research_poll if still running) instead of paying again.` };
    if ((await agentRunsToday()) >= AGENT_DAILY) return { ok: false, error: `Daily limit for automatic research reached (${AGENT_DAILY}). Leave the rest for tomorrow and say so in your summary.` };
  }
  if (!s) {
    const m = MANUAL.find((x) => x.key === a.source);
    if (m) return manualCheck(m, p, a, by);
    throw Object.assign(new Error(`Unknown source ${a.source}. Sources: ${[...SOURCES, ...MANUAL].map((x) => x.key).join(", ")}.`), { status: 400 });
  }
  for (const f of s.fields) if (f.req && !String(p[f.k] || "").trim()) throw Object.assign(new Error(`חסר: ${f.label}`), { status: 400 });
  if (!apifyOn()) return { ok: false, error: "Apify לא מחובר: חסר APIFY_TOKEN בהגדרות Vercel." };
  const rec = await M.save("research", { title: titleFor(s, p), source: s.key, query: JSON.stringify(p), product: a.product || undefined, problem: a.problem || undefined }, null, by || "app");
  const r = await CMP.apify(`acts/${s.actor}/runs`, s.input(p));
  const id = r.json && r.json.data && r.json.data.id;
  if (!id) {
    await M.setSystem("research", rec.id, { status: "failed", summary: `Apify לא התחיל את ההרצה (${r.status}).` }, by || "app");
    return { ok: false, id: rec.id, error: `Apify ${r.status}` };
  }
  await S.setJSON(`rsjob:${rec.id}`, { run: id, at: now(), source: s.key, params: p });
  await M.setSystem("research", rec.id, { status: "running" }, by || "app");
  return { ok: true, id: rec.id, status: "running", note: "ההרצה התחילה. לרוב מסתיימת תוך 1–3 דקות; השעון אוסף אותה גם אם הדף נסגר." };
}

async function runState(runId) {
  const r = await CMP.apify(`actor-runs/${runId}`);
  const st = r.json && r.json.data && r.json.data.status;
  if (!st || st === "READY" || st === "RUNNING") return { pending: true };
  if (st !== "SUCCEEDED") return { failed: st };
  const items = await CMP.apify(`datasets/${r.json.data.defaultDatasetId}/items?clean=true&limit=200`);
  return { items: Array.isArray(items.json) ? items.json : [] };
}

async function poll(id, by) {
  const rec = await M.get("research", id);
  if (!rec) throw Object.assign(new Error(`No research ${id}.`), { status: 404 });
  const job = await S.getJSON(`rsjob:${id}`);
  if (!job) return { id, status: rec.status, headline: rec.headline || "", summary: rec.summary || "" };
  const st = await runState(job.run).catch((e) => ({ failed: e.message }));
  if (st.pending) {
    if (Date.now() - Date.parse(job.at) < 30 * 60e3) return { id, status: "running" };
    st.failed = "לא הסתיים תוך 30 דקות";
  }
  await S.del(`rsjob:${id}`);
  if (st.failed) {
    await M.setSystem("research", id, { status: "failed", summary: `ההרצה ב-Apify נכשלה (${st.failed}). אפשר להריץ שוב.` }, by || "app");
    return { id, status: "failed" };
  }
  const s = BY_KEY[job.source];
  const out = await s.sum(st.items, job.params || {});
  await M.setSystem("research", id, { status: "done", summary: out.summary, headline: out.headline || "", data: out.data, items_read: st.items.length, finished: now() }, by || "app");
  await require("./notify.js").emit("research", { title: `מחקר הסתיים: ${s.name}`, body: out.headline || clip(out.summary, 140), url: `/#research/${id}`, tag: `rs-${id}`, ref: id, by: by || "app" }).catch(() => {});
  return { id, status: "done", headline: out.headline || "", summary: out.summary };
}

// The clock: read every open run (cheap GETs).
async function collect(by) {
  const out = [];
  for (const r of (await M.list("research")).filter((x) => x.status === "running")) out.push(await poll(r.id, by).catch((e) => ({ id: r.id, error: e.message })));
  return out;
}

// Minea / Kalodata: a prepared check in the owner's browser that reads only numbers and categories, and saves them
// here through the connector. One open action per source; asking again updates it.
async function manualCheck(m, p, a, by) {
  const topic = String(p.q || p.topic || "חיות מחמד: רתמות, רצועות ואילוף").trim();
  const rec = await M.save("research", { title: `${m.name}: ${clip(topic, 60)}`, source: m.key, query: JSON.stringify({ q: topic }), product: a.product || undefined, problem: a.problem || undefined }, null, by || "app");
  await M.setSystem("research", rec.id, { status: "waiting", summary: "מחכה לבדיקה בדפדפן (פעולה מוכנה)." }, by || "app");
  const title = `בדיקה ב-${m.name}: ${clip(topic, 50)}`;
  const existing = (await M.list("action")).find((x) => x.title === title && !["done", "skipped"].includes(x.status));
  const fields = {
    title, kind: "check", area: "research", status: "ready", minutes: 10, channel: "none",
    why: `${m.gives} התוצאות נשמרות ברשומת המחקר ${rec.id}.`,
    links: `${m.name} | ${m.url}`,
    steps: `1. להיכנס ל-${m.name} עם המשתמש שלך.\n2. להדביק ל-Claude בדפדפן את ההנחיה למטה.\n3. Claude ממלא את ${rec.id} דרך Store HQ.`,
    browser_prompt: `אני מחובר ל-${m.name}. חפש "${topic}" (ישראל אם יש סינון מדינה, אחרת ארה״ב), 30 הימים האחרונים. אסוף רק מספרים וקטגוריות: 10 המוצרים המובילים (סוג מוצר במילים שלך, לא שם מותג), טווח מחיר, מכירות או הכנסות משוערות, כמה מודעות וכמה זמן הן רצות, וסוג ההוק (שאלה, הדגמה, לפני/אחרי וכו׳). אל תעתיק ניסוחים, תמונות או סרטונים. בסוף שמור את הסיכום בעברית ב-Store HQ ברשומה ${rec.id} (save_record, type research, fields: summary, headline, status=done). אל תלחץ על שום רכישה או הרשמה.`,
  };
  const act = await M.save("action", fields, existing ? existing.id : null, by || "app");
  return { ok: true, id: rec.id, action: act.id, status: "waiting", note: `הכנתי בדיקה ל-Claude בדפדפן (${act.id}).` };
}

module.exports = { SOURCES, MANUAL, AGENT_DAILY, sources, ideas, normQuery, start, poll, collect, trendsSum, amazonSum, tiktokAdsSum, tiktokTrendsSum, metaAdsSum, trafficSum, splitTerms, domainOf };
