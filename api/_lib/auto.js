// Store HQ · research that would otherwise cost the owner time, through two services with a free monthly plan (owner's ask
// 26.12.2026: visit numbers and not only a rank, and no browser checks). Off until its key is set in Vercel:
//   SERPAPI_KEY    SerpApi, 250 searches a month free: Google Trends for Israel, the public Meta Ad Library, TikTok videos
//   VANEFORM_KEY   Vaneform, 100 lookups a month free: an estimate of a site's monthly visits, with its month and confidence
// Both are counted here per month and stop below the free ceiling, so nothing is ever billed. Ad text leaves this file only
// for Claude (Haiku) to name the hook type in memory; no caller stores it.
"use strict";
const S = require("./store.js");
const H = require("./http.js");

const LIMITS = { serp: 240, visits: 95 };
const NAMES = { serp: "SerpApi", visits: "Vaneform" };
const serpOn = () => !!H.env("SERPAPI_KEY");
const visitsOn = () => !!H.env("VANEFORM_KEY");

// Tests swap the network for a fake one: fn(url, headers) → { status, json }.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }
async function getJson(url, headers) {
  if (fetcher) return (await fetcher(url, headers)) || { status: 404 };
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
  return { status: r.status, json: await r.json().catch(() => null) };
}

const useKey = (k) => `cfg:freeuse:${k}:${new Date().toISOString().slice(0, 7)}`;
async function used(k) { return Number(await S.cmd("GET", useKey(k))) || 0; }
// Counted before the call, so parallel runs can't pass the ceiling together.
async function take(k) {
  const n = Number(await S.cmd("INCR", useKey(k)));
  if (n === 1) await S.cmd("EXPIRE", useKey(k), 40 * 86400);
  if (n > LIMITS[k]) throw new Error(`נגמרה המכסה החינמית של ${NAMES[k]} לחודש הזה (${LIMITS[k]}). היא מתחדשת בתחילת החודש, ושום דבר לא חויב.`);
}
async function serp(params) {
  if (!serpOn()) throw new Error("חסר SERPAPI_KEY.");
  await take("serp");
  const r = await getJson(`https://serpapi.com/search.json?${new URLSearchParams({ ...params, api_key: H.env("SERPAPI_KEY") })}`, {}).catch(() => ({ status: 0 }));
  const err = r.json && r.json.error;
  // "No results" comes back as an error text with status 200.
  if (r.status === 200 && err && /hasn't returned any results|no results/i.test(err)) return {};
  if (r.status !== 200 || !r.json || err) throw new Error(r.status === 401 ? "SerpApi לא קיבל את המפתח (SERPAPI_KEY)." : r.status === 429 ? "המכסה החינמית של SerpApi נגמרה או שיש יותר מדי בקשות בשעה." : `SerpApi לא החזיר תשובה (${r.status || "אין חיבור"}).`);
  return r.json;
}

// The same rows a browser check hands back: { date, values } a point, then { related, value } for the first term.
async function trends(terms, range) {
  const date = range || (range === "" ? "today 12-m" : "today 5-y");
  const base = { engine: "google_trends", geo: "IL", hl: "iw", tz: "-120", date };
  const t = await serp({ ...base, data_type: "TIMESERIES", q: terms.join(",") });
  const rows = ((t.interest_over_time && t.interest_over_time.timeline_data) || []).map((p) => ({
    date: new Date(Number(p.timestamp) * 1000).toISOString().slice(0, 10),
    values: terms.map((_, i) => { const v = (p.values || [])[i]; return Number(v && v.extracted_value) || 0; }),
  }));
  if (!rows.length) return rows;
  const q = await serp({ ...base, data_type: "RELATED_QUERIES", q: terms[0] }).catch(() => ({}));
  for (const x of ((q.related_queries && q.related_queries.top) || []).slice(0, 8)) if (x && x.query) rows.push({ related: String(x.query), value: Number(x.extracted_value) || null });
  return rows;
}

const FORMAT_OF = { VIDEO: "video", IMAGE: "image", CAROUSEL: "carousel", DCO: "carousel", DPA: "carousel" };
// Active ads in Israel, by keyword or by the advertiser's page id. text is for naming the hook type in memory only.
async function metaAds({ q, page_id }) {
  const r = await serp({ engine: "meta_ad_library", country: "IL", active_status: "active", ...(page_id ? { page_id } : { q }) });
  const ads = (Array.isArray(r.ads) ? r.ads : []).map((a) => {
    const cards = Array.isArray(a.cards) ? a.cards : [];
    return {
      advertiser: a.page_name || null, page_id: a.page_id ? String(a.page_id) : null,
      started: /^\d{4}-\d{2}-\d{2}/.test(String(a.start_date)) ? String(a.start_date).slice(0, 10) : null,
      format: FORMAT_OF[String(a.display_format || "").toUpperCase()] || "other",
      links: [a.link, a.caption, ...cards.flatMap((c) => [c.link, c.caption])].filter(Boolean).map(String),
      text: [a.title, a.body, ...cards.map((c) => c.body || c.title)].filter(Boolean).join(" · ").slice(0, 600),
    };
  });
  return { ads, total: Number(r.search_information && r.search_information.total_results) || ads.length };
}

// What people watch on TikTok around a keyword: counts, dates and hashtags only, no captions and no creators.
async function tiktokVideos(q, country) {
  const r = await serp({ engine: "tiktok_discover", q: String(q).replace(/[^\p{L}\p{N} -]/gu, " ").trim(), gl: String(country || "IL").toLowerCase(), num: "50" });
  return (r.video_results || []).filter((v) => !v.sponsored).map((v) => ({
    plays: Number.isFinite(Number(v.plays)) && v.plays != null ? Number(v.plays) : null, shares: Number(v.shares) || 0, saves: Number(v.bookmarks) || 0, comments: Number(v.comments) || 0,
    published: String(v.published_date || "").slice(0, 10) || null, tags: (v.hashtags || []).map((h) => h && h.name).filter(Boolean).map(String),
  }));
}

// { ok, visits (null = not covered), month, confidence, change } or { ok: false, error }.
async function visits(domain) {
  if (!visitsOn()) return { ok: false, error: "חסר VANEFORM_KEY." };
  try { await take("visits"); } catch (e) { return { ok: false, error: e.message }; }
  const r = await getJson(`https://vaneform.com/api/v1/domains/${encodeURIComponent(domain)}?include=scale`, { Authorization: `Bearer ${H.env("VANEFORM_KEY")}` }).catch(() => ({ status: 0 }));
  if (r.status === 404) return { ok: true, visits: null };
  if (r.status !== 200 || !r.json) return { ok: false, error: r.status === 401 ? "Vaneform לא קיבל את המפתח (VANEFORM_KEY)." : `Vaneform לא החזיר תשובה (${r.status || "אין חיבור"}).` };
  const s = r.json.scale || {};
  // "search" estimates count search visits only, so they are not a site's visits.
  if (s.visits == null || s.estimate === "search" || !["ready", "partial"].includes(s.status)) return { ok: true, visits: null };
  return { ok: true, visits: Math.round(Number(s.visits)), month: String(s.as_of || "").slice(0, 7) || null, confidence: s.confidence || "unknown", change: s.visits_mom_change_pct == null ? null : Math.round(Number(s.visits_mom_change_pct)) };
}
const CONF = { low: "נמוכה", medium: "בינונית", high: "גבוהה" };
const visitsSource = (v) => `Vaneform${v.month ? `, ${v.month.split("-").reverse().join(".")}` : ""}${CONF[v.confidence] ? `, ודאות ${CONF[v.confidence]}` : ""}`;

async function status() {
  return {
    serp: { on: serpOn(), used: serpOn() ? await used("serp") : 0, limit: LIMITS.serp },
    visits: { on: visitsOn(), used: visitsOn() ? await used("visits") : 0, limit: LIMITS.visits },
  };
}

module.exports = { _setFetch, serpOn, visitsOn, trends, metaAds, tiktokVideos, visits, visitsSource, status, LIMITS };
