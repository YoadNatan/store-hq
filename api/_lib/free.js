// Store HQ · the free readers behind the research hub (they replaced the paid Apify actors, owner's ask 25.12.2026).
// Each one is a plain, slow-paced read of a public page or a free public API from our own server, no key and no login:
//   amazon(url)     one product page: total ratings, the full star spread, "bought in past month", best-seller rank and
//                   Amazon's own review topics with how many customers mention each one well or badly
//   suggest(terms)  Google autocomplete for Israel in Hebrew: what people really type around a term
//   tranco(domain)  the Tranco research ranking of sites (a rank and its 30-day move, not a visit count)
// A site that answers with a robot check or a refusal is left alone: the reader says so and nothing tries to get past it.
// Google Trends and the Meta Ad Library refuse servers (checked 25.12.2026), so they run as a prepared browser check
// (research.js). Numbers and topic names only: review text is never returned to be stored.
"use strict";

// Tests swap the network for a fake one: fn(url) → { status, text }.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }
async function read(url) {
  if (fetcher) { const r = (await fetcher(url)) || {}; return { status: r.status || 0, text: typeof r.text === "string" ? r.text : r.json ? JSON.stringify(r.json) : "" }; }
  const r = await require("./actions.js").fetchPage(url, 60000);
  return { status: r.status || 0, text: r.text || "", error: r.error };
}
const wait = (ms) => (fetcher ? null : new Promise((r) => setTimeout(r, ms)));
const int = (s) => { const n = Number(String(s || "").replace(/[^\d]/g, "")); return s && Number.isFinite(n) ? n : null; };

// ---------- Amazon ----------
const ROBOT = /Enter the characters you see|Type the characters you see|automated access to Amazon|Click the button below to continue shopping/i;
// The page's address without tracking, or null when it isn't an Amazon product link.
function amazonUrl(s) {
  let u; try { u = new URL(String(s || "").trim()); } catch { return null; }
  if (!/^(www\.)?amazon\.(com|co\.uk|de|fr|it|es|ca|com\.au)$/.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(?:dp|gp\/product|product-reviews)\/([A-Z0-9]{10})(?:\/|$)/i);
  return m ? { asin: m[1].toUpperCase(), url: `https://${u.hostname.replace(/^www\./, "www.").replace(/^amazon/, "www.amazon")}/dp/${m[1].toUpperCase()}` } : null;
}
function parseAmazon(text) {
  const t = String(text || "").replace(/\s+/g, " ");
  const g = (re) => { const m = t.match(re); return m ? m[1] : null; };
  const spread = t.match(/(\d{1,3})% (\d{1,3})% (\d{1,3})% (\d{1,3})% (\d{1,3})%/);
  const pct = spread ? spread.slice(1, 6).map(Number) : null;
  const topics = new Map();
  for (const m of t.matchAll(/([\d,]+) customers mention "([^"]{2,40})" ([\d,]+) positive ([\d,]+) negative/g)) {
    const pos = int(m[3]), neg = int(m[4]);
    if (!topics.has(m[2])) topics.set(m[2], { topic: m[2], mentions: int(m[1]), positive: pos, negative: neg, negative_pct: pos + neg ? Math.round((100 * neg) / (pos + neg)) : 0 });
  }
  // On the raw text: the category's name ends with its line, a bracket, or the next rank.
  const ranks = [...String(text || "").matchAll(/#([\d,]+) in ([A-Z][^\n(#]{2,60})/g)].map((m) => ({ rank: int(m[1]), category: m[2].trim() }));
  const at = t.indexOf("Customers say");
  return {
    total_ratings: int(g(/([\d,]+) global ratings?/)), avg: Number(g(/(\d\.\d) out of 5 stars/)) || null,
    dist: pct && Math.abs(pct.reduce((a, b) => a + b, 0) - 100) <= 3 ? [5, 4, 3, 2, 1].map((s, i) => [s, pct[i]]) : null,
    bought_month: g(/([\d.,]+K?\+?) bought in past month/), ranks: ranks.filter((r, i) => ranks.findIndex((x) => x.category === r.category) === i).slice(0, 3),
    topics: [...topics.values()].sort((a, b) => b.negative - a.negative),
    said: at >= 0 ? t.slice(at, at + 9000) : "", // read in memory by Haiku for a paraphrase, never stored
  };
}
async function amazon(link) {
  const u = amazonUrl(link);
  if (!u) return { ok: false, error: "צריך קישור למוצר ב-Amazon, למשל https://www.amazon.com/dp/B000E69VDC" };
  const r = await read(u.url);
  if (ROBOT.test(r.text || "")) return { ok: false, error: "Amazon ביקש אימות שאנחנו לא רובוט. לא ניסינו לעקוף; אפשר לנסות שוב מאוחר יותר." };
  if (r.status !== 200) return { ok: false, error: `Amazon לא החזיר את הדף (${r.status || r.error || "אין תשובה"}).` };
  const d = parseAmazon(r.text);
  if (d.total_ratings == null && d.avg == null) return { ok: false, error: "לא נמצאו דירוגים בדף (מוצר בלי ביקורות, או שמבנה הדף השתנה)." };
  return { ok: true, asin: u.asin, ...d };
}

// ---------- Google autocomplete ----------
// The term alone, then with the openings people add in Hebrew: for whom, against what, price, recommended, how.
const OPENINGS = ["", " ל", " נגד", " מחיר", " מומלץ", " איך"];
const INTENT = [
  ["buy", /מחיר|לקנות|קניית|זול|מומלצ|מומלץ|המלצ|חנות|ביקורת|ביקורות|השווא|מבצע/],
  ["problem", /נגד|איך|למה|מושכ|משיכ|נובח|נביח|חרד|פחד|מפחד|בעיית|מונע/],
  ["fit", /קטן|קטנ|גדול|בינוני|מידה|מידות|גור|מתכוונ/],
];
async function suggest(terms) {
  const out = [];
  for (const term of terms.slice(0, 5)) {
    const seen = new Set();
    let failed = 0;
    for (const o of OPENINGS) {
      const r = await read(`https://suggestqueries.google.com/complete/search?client=firefox&hl=iw&gl=il&q=${encodeURIComponent(term + o)}`);
      let list = null; try { list = JSON.parse(r.text)[1]; } catch { /* refused or not JSON */ }
      if (r.status !== 200 || !Array.isArray(list)) { failed++; if (r.status === 429 || r.status === 403) break; continue; }
      // Autocomplete drifts to other subjects when it has little: keep phrases that still hold the whole term.
      for (const q of list) { const s = String(q).trim(); if (s !== term && term.split(/\s+/).every((w) => s.includes(w))) seen.add(s.slice(0, 80)); }
      await wait(250);
    }
    const queries = [...seen];
    out.push({ term, count: queries.length, failed, queries: queries.slice(0, 40), intents: Object.fromEntries(INTENT.map(([k, re]) => [k, queries.filter((q) => re.test(q.split(term).join(" "))).length])) });
  }
  return out;
}

// ---------- Tranco ----------
async function tranco(domain) {
  const d = String(domain || "").toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return { ok: false, error: "דומיין לא תקין." };
  const r = await read(`https://tranco-list.eu/api/ranks/domain/${d}`);
  let j = null; try { j = JSON.parse(r.text); } catch { /* not JSON */ }
  if (r.status !== 200 || !j || !Array.isArray(j.ranks)) return { ok: false, error: `Tranco לא ענה (${r.status || r.error || "אין תשובה"}).` };
  const rows = j.ranks.filter((x) => Number(x.rank) > 0).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!rows.length) return { ok: true, domain: d, rank: null };
  const last = rows[0], first = rows[rows.length - 1];
  return { ok: true, domain: d, rank: last.rank, date: last.date, before: first !== last ? first.rank : null, before_date: first !== last ? first.date : null };
}
const trancoLine = (t) => (!t || !t.ok ? null : t.rank == null ? "מחוץ לדירוג Tranco (אתר קטן)" : `מקום ${t.rank.toLocaleString("en-US")} ב-Tranco`);

module.exports = { _setFetch, amazon, amazonUrl, parseAmazon, suggest, tranco, trancoLine };
