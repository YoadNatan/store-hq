// Store HQ · the collector: a small open-source program on the owner's own computer (public/collector/), the backup
// without a monthly quota for what Apify can't take (owner's choice 26.12.2026). Every few minutes, while the computer
// is on, it asks here for work, opens the public page in an ordinary logged-out Chrome with its own profile, and sends
// back what the page shows. Only Google Trends and the Meta Ad Library; a robot check, a block or a login stops it and
// that source rests for a day. The page readers below run inside the page only, so fixing them needs no reinstall.
//   pair()        a one-time code for the install command (15 minutes); claim() trades it for the computer's own token
//   next()        one page to read; result() hands its rows to research.js or competitors.js
// The token opens nothing else in the app, and pairing again or disconnect() ends it.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");
const M = require("./model.js");
const H = require("./http.js");

const KEYS = ["trends", "meta_ads"];
const ALIVE_DAYS = 4; // not heard from for longer: don't leave work waiting for it
const DAILY = 40;     // pages a day, far below what a person browsing would load
const CFG = "cfg:collector";
const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const day = () => new Date().toISOString().slice(0, 10);
const fail = (m, status) => Object.assign(new Error(m), { status });

async function pair() {
  const code = crypto.randomBytes(12).toString("base64url");
  await S.cmd("SET", `colpair:${hash(code)}`, "1", "EX", 900);
  return { code, minutes: 15 };
}
async function claim(code, name) {
  // DEL answers 1 only once, so a code can't be used twice.
  if (!code || Number(await S.cmd("DEL", `colpair:${hash(code)}`)) !== 1) throw fail("הקוד פג או כבר נוצל. צריך ליצור פקודה חדשה בהגדרות.", 403);
  // A reinstall usually brings a fixed program, so a page the old one couldn't read is tried again; a site's refusal still rests.
  for (const k of KEYS) if ((await S.cmd("GET", restKey(k))) === "unreadable") await S.del(restKey(k));
  const token = `shqc_${crypto.randomBytes(32).toString("base64url")}`;
  await S.setJSON(CFG, { hash: hash(token), name: String(name || "").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 60) || "מחשב", since: new Date().toISOString(), seen: new Date().toISOString() });
  return { token };
}
async function disconnect() { await S.del(CFG); return { ok: true }; }
async function status() {
  const c = await S.getJSON(CFG);
  if (!c) return { connected: false, alive: false };
  return { connected: true, name: c.name, since: c.since, seen: c.seen, alive: Date.now() - Date.parse(c.seen) < ALIVE_DAYS * 864e5 };
}
const restKey = (k) => `colrest:${k}`;
async function can(key) { return KEYS.includes(key) && (await status()).alive && !(await S.cmd("GET", restKey(key))); }

async function auth(req) {
  const m = /^Bearer\s+(shqc_\S+)$/.exec(String(req.headers.authorization || ""));
  const c = m && (await S.getJSON(CFG));
  if (!c || !H.same(hash(m[1]), c.hash)) throw fail("not connected", 401);
  await S.setJSON(CFG, { ...c, seen: new Date().toISOString() });
}

// ---------- reading a page (runs inside the page; no access to anything outside it) ----------
// Each returns { state: "wait" | "ok" | "refused" | "unreadable", rows, total, why }.
/* eslint-disable no-undef */
const STOPPED = `
  const seen = (document.body && document.body.innerText || "").slice(0, 20000);
  // Only a check that is really shown counts: some pages load a hidden captcha frame for every visitor.
  const shownFrame = [...document.querySelectorAll('iframe[src*="captcha" i], #captcha-form')].some((e) => { const b = e.getBoundingClientRect(); return b.width > 150 && b.height > 50 && getComputedStyle(e).visibility !== "hidden"; });
  if (/^\\/sorry/.test(location.pathname) || /unusual traffic|not a robot|verify you are human|temporarily blocked|you.re blocked/i.test(seen) || shownFrame) return { state: "refused", why: "robot check" };
  if (/Error 429|Too Many Requests/i.test(seen + " " + document.title)) return { state: "refused", why: "too many requests" };
  if (/^\\/(login|checkpoint)/.test(location.pathname)) return { state: "refused", why: "login" };`;
const READ = {
  // The chart keeps its numbers in a table for screen readers: a date, then one number per term.
  trends: `(() => {${STOPPED}
    const table = [...document.querySelectorAll("table")].find((t) => t.rows.length > 20);
    if (!table) return { state: "wait", why: /Oops|went wrong/i.test(seen) ? "page error" : /doesn.t have enough data/i.test(seen) ? "no data" : "no table, page " + document.visibilityState + ", " + document.querySelectorAll("svg").length + " charts, " + seen.length + " letters" };
    const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
    const day = (s) => {
      const t = s.replace(/[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/g, "").trim();
      const m = /^([A-Z][a-z]{2})[a-z]*\\.? (\\d{1,2})/.exec(t), y = /(\\d{4})(?!.*\\d{4})/.exec(t);
      if (!m || !y || !MON.includes(m[1].toLowerCase())) return null;
      const from = MON.indexOf(m[1].toLowerCase());
      const end = /[–-]\\s*([A-Z][a-z]{2})/.exec(t);
      const own = /^\\S+ \\d{1,2}, (\\d{4})/.exec(t);
      const year = own ? Number(own[1]) : Number(y[1]) - (end && MON.indexOf(end[1].toLowerCase()) < from ? 1 : 0);
      return year + "-" + String(from + 1).padStart(2, "0") + "-" + m[2].padStart(2, "0");
    };
    const num = (s) => { const t = s.replace(/[^0-9<]/g, ""); return t.startsWith("<") ? 0 : t === "" ? null : Number(t); };
    const rows = [...table.rows].map((r) => [...r.cells].map((c) => c.textContent)).map((c) => ({ date: day(c[0] || ""), values: c.slice(1).map(num) })).filter((r) => r.date && r.values.length && r.values.every((v) => v !== null));
    return rows.length > 20 ? { state: "ok", rows } : { state: "unreadable", why: "table without dates" };
  })()`,
  // The page carries the ads it shows as JSON; the shown cards themselves are the second way.
  meta_ads: `(() => {${STOPPED}
    const ads = new Map(); let total = null;
    const walk = (o, d) => {
      if (!o || typeof o !== "object" || d > 40) return;
      if (o.ad_archive_id && o.snapshot) {
        const s = o.snapshot, cards = Array.isArray(s.cards) ? s.cards : [];
        ads.set(String(o.ad_archive_id), {
          advertiser: o.page_name || s.page_name || null, page_id: o.page_id ? String(o.page_id) : null,
          started: o.start_date ? new Date(o.start_date * 1000).toISOString().slice(0, 10) : null, format: String(s.display_format || ""),
          links: [s.link_url, s.caption, ...cards.flatMap((c) => [c.link_url, c.caption])].filter((x) => typeof x === "string").slice(0, 12),
          text: [s.title, s.body && s.body.text, ...cards.map((c) => c.body || c.title)].filter((x) => typeof x === "string").join(" · ").slice(0, 600),
        });
        return;
      }
      if (o.search_results_connection && Number.isFinite(o.search_results_connection.count)) total = o.search_results_connection.count;
      for (const v of Object.values(o)) walk(v, d + 1);
    };
    for (const s of document.querySelectorAll('script[type="application/json"]')) if (s.textContent.includes("ad_archive_id") || s.textContent.includes("search_results_connection")) { try { walk(JSON.parse(s.textContent), 0); } catch {} }
    const shown = /~?([\\d,]+) results?/i.exec(seen);
    if (shown) total = Number(shown[1].replace(/,/g, ""));
    if (!ads.size) {
      const has = (e) => (e.textContent.match(/Library ID/g) || []).length;
      const marks = [...document.querySelectorAll("span,div")].filter((e) => !e.children.length && /Library ID/.test(e.textContent));
      for (const mark of marks) {
        let card = mark; while (card.parentElement && has(card.parentElement) === 1) card = card.parentElement;
        const t = card.innerText, id = (/Library ID:?\\s*(\\d+)/.exec(t) || [])[1];
        const at = Date.parse(((/Started running on ([^·\\n]+)/.exec(t) || [])[1] || "").trim() + " UTC");
        const links = [...card.querySelectorAll("a[href]")].map((a) => { try { const u = new URL(a.href); return /^l\\.facebook/.test(u.hostname) ? u.searchParams.get("u") : u.href; } catch { return null; } }).filter(Boolean);
        const page = [...card.querySelectorAll('a[href*="facebook.com/"]')].find((a) => a.innerText.trim() && !/l\\.php/.test(a.href));
        if (id) ads.set(id, { advertiser: page ? page.innerText.trim().split("\\n")[0] : null, page_id: page ? (/facebook\\.com\\/(\\d{5,})/.exec(page.href) || [])[1] || null : null, started: at ? new Date(at).toISOString().slice(0, 10) : null, format: card.querySelector("video") ? "VIDEO" : "", links: links.slice(0, 12), text: t.slice(0, 600) });
      }
    }
    if (ads.size) return { state: "ok", rows: [...ads.values()].slice(0, 60), total: Math.max(ads.size, total || 0) };
    if (total === 0 || /No ads match|no results/i.test(seen)) return { state: "ok", rows: [], total: 0 };
    return { state: "wait", why: "no ads on the page yet" };
  })()`,
};
/* eslint-enable no-undef */

const FORMAT_OF = { VIDEO: "video", IMAGE: "image", CAROUSEL: "carousel", DCO: "carousel", DPA: "carousel" };
const str = (v, k) => (typeof v === "string" ? v.slice(0, k) : null);
// What came from the page, made safe: only the known fields, sized. Same shape as auto.js metaAds and trends.
function clean(key, r) {
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, 400).filter((x) => x && typeof x === "object");
  if (key === "trends") return { rows: rows.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Array.isArray(x.values)).map((x) => ({ date: x.date, values: x.values.slice(0, 5).map((v) => Math.min(100, Math.max(0, Number(v) || 0))) })) };
  const ads = rows.map((x) => ({
    advertiser: str(x.advertiser, 80), page_id: /^\d{5,}$/.test(x.page_id) ? String(x.page_id) : null, started: /^\d{4}-\d{2}-\d{2}$/.test(x.started) ? x.started : null,
    format: FORMAT_OF[String(x.format || "").toUpperCase()] || "other", links: (Array.isArray(x.links) ? x.links : []).map((l) => str(l, 300)).filter(Boolean).slice(0, 12), text: str(x.text, 600) || "",
  }));
  return { ads, total: Math.max(ads.length, Number(r.total) || 0) };
}

// The work is whatever waits with { collector: true }: research runs (rsjob) and competitors' ads (cmpcol).
async function waiting() {
  const out = [];
  for (const r of (await M.list("research")).filter((x) => x.status === "running" && KEYS.includes(x.source))) {
    const j = await S.getJSON(`rsjob:${r.id}`);
    if (j && j.collector) out.push({ id: r.id, type: "research", source: r.source, url: j.url, at: j.at });
  }
  for (const c of await M.list("competitor")) {
    const j = await S.getJSON(`cmpcol:${c.id}`);
    if (j) out.push({ id: c.id, type: "competitor", source: "meta_ads", url: j.url, at: j.at });
  }
  // What a person is waiting for comes before the competitors' routine.
  return out.sort((a, b) => (a.type === b.type ? String(a.at).localeCompare(String(b.at)) : a.type === "research" ? -1 : 1));
}
async function next() {
  const all = await waiting();
  for (const j of all) {
    if (await S.cmd("GET", restKey(j.source))) { await drop(j, "המקור נח עד מחר אחרי שהאתר עצר את האיסוף."); continue; }
    const k = `coluse:${day()}`, used = Number(await S.cmd("INCR", k));
    if (used === 1) await S.cmd("EXPIRE", k, 2 * 86400);
    if (used > DAILY) return { job: null };
    return { job: { id: j.id, url: j.url, read: READ[j.source] } };
  }
  return { job: null };
}
async function drop(j, why) {
  if (j.type === "research") await require("./research.js").fromCollector(j.id, { error: `${why} הרצה חוזרת היום תכין בדיקה בדפדפן.` });
  else await require("./competitors.js").fromCollector(j.id, { error: why });
}
const REFUSED = {
  "robot check": "האתר הציג אימות רובוט, אז האוסף במחשב עצר.", "too many requests": "האתר אמר שיש יותר מדי בקשות (429), אז האוסף במחשב עצר.",
  login: "האתר ביקש התחברות, אז האוסף במחשב עצר.", "signed in to Facebook": "חלון האוסף מחובר לפייסבוק, אז הוא לא קורא. צריך להתנתק בו מפייסבוק.",
};
async function result(b) {
  const j = (await waiting()).find((x) => x.id === b.id);
  if (!j) return { ok: true, ignored: true };
  if (b.state !== "ok") {
    await S.cmd("SET", restKey(j.source), b.state === "refused" ? "refused" : "unreadable", "EX", 86400);
    await drop(j, b.state === "refused" ? (REFUSED[b.why] || "האתר לא אפשר לקרוא את הדף, אז האוסף במחשב עצר.") : `האוסף במחשב לא הצליח לקרוא את הדף (${String(b.why || b.state || "").replace(/[^\w ,]/g, "").slice(0, 80)}).`);
    return { ok: true };
  }
  const data = clean(j.source, b);
  if (j.type === "research") await require("./research.js").fromCollector(j.id, data);
  else await require("./competitors.js").fromCollector(j.id, data);
  return { ok: true };
}

// POST /api/app {op: "collector", …}: before the sign-in check, because the program has its own token.
async function handle(req, b) {
  if (b.action === "claim") return claim(b.code, b.name);
  await auth(req);
  if (b.action === "next") return next();
  if (b.action === "result") return result(b);
  throw fail("unknown action", 400);
}

module.exports = { pair, claim, disconnect, status, can, handle, READ, ALIVE_DAYS };
