// Store HQ · Apify, the first choice for research that sites don't give a server (owner's ask 26.12.2026: keep what
// worked, with a backup for when the free $5 a month runs out). Before a run the month's balance is read: when what is
// left doesn't cover it, the start is refused, or the same source failed in the last day, the caller moves on to its
// backup by itself. Runs started by the clock or an agent leave RESERVE for the ones a person asks for.
// A run takes minutes: start() returns its id, read() says pending / failed / items.
"use strict";
const S = require("./store.js");
const H = require("./http.js");

const RESERVE = 1.5;
const on = () => !!H.env("APIFY_TOKEN");
const n = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);

// Tests swap the network for a fake one: fn(url, body) → { status, json }.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; known = null; }
async function call(path, body) {
  const url = `https://api.apify.com/v2/${path}`;
  try {
    if (fetcher) return (await fetcher(url, body)) || { status: 404 };
    const r = await fetch(url, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${H.env("APIFY_TOKEN")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    return { status: r.status, json: await r.json().catch(() => null) };
  } catch { return { status: 0 }; }
}

// { on, used, limit, left, renews } in dollars; left is null when Apify didn't say (then a run is tried anyway).
let known = null;
async function balance() {
  if (!on()) return { on: false, used: null, limit: null, left: null, renews: null };
  if (known && Date.now() - known.at < 60e3) return known.b;
  const d = (await call("users/me/limits")).json;
  const x = (d && d.data) || {};
  const used = n(x.current && x.current.monthlyUsageUsd), limit = n(x.limits && x.limits.maxMonthlyUsageUsd);
  const end = x.monthlyUsageCycle && Date.parse(x.monthlyUsageCycle.endAt);
  // The cycle ends a second before midnight UTC, so the new one starts the day after.
  const b = { on: true, used, limit, left: used != null && limit != null ? Math.max(0, limit - used) : null, renews: end ? new Date(end + 1000).toISOString().slice(0, 10) : null };
  known = { at: Date.now(), b };
  return b;
}
const badKey = (key) => `apifybad:${key}`;
// auto: not asked by a person (the clock, an agent).
async function can(key, cost, auto) {
  if (!on()) return false;
  const { left } = await balance();
  if (left != null && left < cost + (auto ? RESERVE : 0)) return false;
  return !(await S.cmd("GET", badKey(key)));
}
const failed = (key) => S.cmd("SET", badKey(key), "1", "EX", 86400);

// The run's id, or null when Apify didn't take it (the source then rests for a day and the backup is used).
async function start(key, actor, input, cost) {
  const r = await call(`acts/${actor}/runs`, input);
  const id = r.json && r.json.data && r.json.data.id;
  if (!id) { await failed(key); return null; }
  // What this run will use, until Apify counts it.
  if (known && known.b.left != null) known.b = { ...known.b, left: Math.max(0, known.b.left - cost) };
  return id;
}
async function read(key, run) {
  const r = await call(`actor-runs/${run}`);
  const d = r.json && r.json.data;
  if (!d || !d.status || ["READY", "RUNNING", "TIMING-OUT", "ABORTING"].includes(d.status)) return { pending: true };
  if (d.status !== "SUCCEEDED") { await failed(key); return { failed: d.status }; }
  const items = await call(`datasets/${d.defaultDatasetId}/items?clean=true&limit=200`);
  if (!Array.isArray(items.json)) return { pending: true };
  return { items: items.json };
}

// ---------- what the actors return, in the shapes the rest of the app reads ----------
const FORMAT_OF = { VIDEO: "video", IMAGE: "image", CAROUSEL: "carousel", DCO: "carousel", DPA: "carousel" };
// Same rows as auto.js metaAds. text is for naming the hook type in memory only.
function metaAds(items) {
  const rows = items.filter((a) => a && !a.error && (a.adArchiveID || a.adArchiveId || a.snapshot));
  const ads = rows.map((a) => {
    const sn = a.snapshot || {}, cards = Array.isArray(sn.cards) ? sn.cards : [];
    const body = sn.body && (sn.body.text || (sn.body.markup && sn.body.markup.__html));
    const page = a.pageID || a.pageId;
    const day = String(a.startDateFormatted || (a.startDate ? new Date(a.startDate * 1000).toISOString() : "")).slice(0, 10);
    return {
      advertiser: a.pageName || null, page_id: page ? String(page) : null, started: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null,
      format: FORMAT_OF[String(sn.displayFormat || "").toUpperCase()] || "other",
      links: [sn.link_url, sn.linkUrl, sn.caption, ...cards.flatMap((x) => [x.link_url, x.linkUrl, x.caption])].filter(Boolean).map(String),
      text: [sn.title, body, ...cards.map((x) => x.body || x.title)].filter((x) => typeof x === "string").join(" · ").replace(/<[^>]+>/g, " ").slice(0, 600),
    };
  });
  return { ads, total: Math.max(ads.length, ...rows.map((a) => n(a.totalCount) || 0)) };
}
// { visits, rank, crank } from Similarweb's public estimate; null when it has nothing on the site.
function traffic(items) {
  const it = items.find((x) => x && !x.error);
  if (!it) return null;
  const pos = (v) => (n(v) > 0 ? Math.round(Number(v)) : null);
  const rankOf = (v) => (v && typeof v === "object" ? pos(v.rank ?? v.Rank) : pos(v));
  const eng = it.engagements || it.engagments || {};
  let visits = pos(it.totalVisits) ?? pos(it.visits) ?? pos(it.monthlyVisits) ?? pos(eng.visits ?? eng.Visits);
  const est = it.estimatedMonthlyVisits || it.EstimatedMonthlyVisits;
  if (visits == null && est && typeof est === "object") visits = pos(est[Object.keys(est).sort().pop()]);
  const out = { visits, rank: rankOf(it.globalRank), crank: rankOf(it.countryRank) };
  return out.visits == null && out.rank == null && out.crank == null ? null : out;
}

module.exports = { _setFetch, on, balance, can, start, read, metaAds, traffic, RESERVE };
