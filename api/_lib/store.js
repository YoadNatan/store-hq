// Store HQ · the store. Upstash Redis over its REST API in production (KV_REST_API_URL / KV_REST_API_TOKEN, which the
// Vercel Upstash integration sets, or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN). Without them (the dev server,
// the tests) an in-memory store with the same few commands.
//
// Keys, all under shq:
//   rec:<type>        hash  id → JSON record
//   seq               hash  <type> → last number used for ids
//   log               list  the newest 500 changes (JSON), newest first
//   cfg               hash  settings (score weights, agent clock…) → JSON
//   oauth:*           see oauth.js
"use strict";

const P = "shq:";
const env = (k) => (process.env[k] || "").trim();
// The Vercel integration may add a prefix of the owner's choice (e.g. STORAGE_KV_REST_API_URL), so any
// <PREFIX>_KV_REST_API_URL / _TOKEN pair is found too. Never the read-only token.
const prefixed = (suffix) => { const k = Object.keys(process.env).sort().find((n) => n.endsWith(`_${suffix}`) && !n.includes("READ_ONLY")); return k ? env(k) : ""; };
const url = () => env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL") || prefixed("KV_REST_API_URL");
const token = () => env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN") || prefixed("KV_REST_API_TOKEN");
const remote = () => !!(url() && token());

// ---------- memory ----------
const mem = { kv: new Map(), exp: new Map() };
function alive(k) {
  const e = mem.exp.get(k);
  if (e && e < Date.now()) { mem.kv.delete(k); mem.exp.delete(k); return false; }
  return mem.kv.has(k);
}
function memCmd([cmd, ...a]) {
  const c = String(cmd).toUpperCase();
  const k = a[0];
  const hash = () => { if (!alive(k)) mem.kv.set(k, new Map()); return mem.kv.get(k); };
  const list = () => { if (!alive(k)) mem.kv.set(k, []); return mem.kv.get(k); };
  switch (c) {
    case "GET": return alive(k) ? mem.kv.get(k) : null;
    case "SET": {
      const opts = a.slice(2).map(String);
      if (opts.includes("NX") && alive(k)) return null;
      mem.kv.set(k, String(a[1]));
      const ex = opts.indexOf("EX");
      if (ex >= 0) mem.exp.set(k, Date.now() + Number(opts[ex + 1]) * 1000); else mem.exp.delete(k);
      return "OK";
    }
    case "DEL": { let n = 0; for (const x of a) if (alive(x)) { mem.kv.delete(x); mem.exp.delete(x); n++; } return n; }
    case "HGET": return alive(k) && mem.kv.get(k).has(String(a[1])) ? mem.kv.get(k).get(String(a[1])) : null;
    case "HSET": { const h = hash(); let n = 0; for (let i = 1; i < a.length; i += 2) { if (!h.has(String(a[i]))) n++; h.set(String(a[i]), String(a[i + 1])); } return n; }
    case "HDEL": { if (!alive(k)) return 0; const h = mem.kv.get(k); let n = 0; for (const f of a.slice(1)) if (h.delete(String(f))) n++; return n; }
    case "HGETALL": { if (!alive(k)) return []; const out = []; for (const [f, v] of mem.kv.get(k)) out.push(f, v); return out; }
    case "HINCRBY": { const h = hash(); const v = Number(h.get(String(a[1])) || 0) + Number(a[2]); h.set(String(a[1]), String(v)); return v; }
    case "LPUSH": { const l = list(); for (const v of a.slice(1)) l.unshift(String(v)); return l.length; }
    case "LTRIM": { if (!alive(k)) return "OK"; const l = mem.kv.get(k); const s = Number(a[1]), e = Number(a[2]); mem.kv.set(k, l.slice(s, e < 0 ? l.length + e + 1 : e + 1)); return "OK"; }
    case "LRANGE": { if (!alive(k)) return []; const l = mem.kv.get(k); const s = Number(a[1]), e = Number(a[2]); return l.slice(s, e < 0 ? l.length + e + 1 : e + 1); }
    case "EXPIRE": if (!alive(k)) return 0; mem.exp.set(k, Date.now() + Number(a[1]) * 1000); return 1;
    case "INCR": { const v = Number(alive(k) ? mem.kv.get(k) : 0) + 1; mem.kv.set(k, String(v)); return v; }
    default: throw new Error(`memory store: ${c} not supported`);
  }
}

// ---------- commands ----------
async function cmd(...args) {
  const a = args.map((x, i) => (i === 1 || i === 0 ? x : x));
  if (a[1] !== undefined && typeof a[1] === "string" && !a[1].startsWith(P)) a[1] = P + a[1];
  if (String(a[0]).toUpperCase() === "DEL") for (let i = 1; i < a.length; i++) if (!String(a[i]).startsWith(P)) a[i] = P + a[i];
  if (!remote()) {
    // On Vercel the memory store would lose everything between requests: refuse instead of pretending to save.
    if (env("VERCEL") && env("SHQ_DEV") !== "1") throw Object.assign(new Error("The store isn't connected: add Upstash for Redis to the Vercel project."), { code: "store_missing", status: 503 });
    return memCmd(a);
  }
  const r = await fetch(url(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(a.map(String)),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw Object.assign(new Error(`store: ${j.error || r.status}`), { code: "store_error" });
  return j.result;
}
const pairs = (arr) => { const o = {}; for (let i = 0; i + 1 < (arr || []).length; i += 2) o[arr[i]] = arr[i + 1]; return o; };
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

module.exports = {
  remote,
  cmd,
  async getJSON(key) { return parse(await cmd("GET", key)); },
  async setJSON(key, value, ttlSec) { return ttlSec ? cmd("SET", key, JSON.stringify(value), "EX", ttlSec) : cmd("SET", key, JSON.stringify(value)); },
  async del(key) { return cmd("DEL", key); },
  async hget(key, field) { return parse(await cmd("HGET", key, field)); },
  async hset(key, field, value) { return cmd("HSET", key, field, JSON.stringify(value)); },
  async hdel(key, field) { return cmd("HDEL", key, field); },
  async hall(key) { const o = pairs(await cmd("HGETALL", key)); for (const k of Object.keys(o)) o[k] = parse(o[k]); return o; },
  async incr(key, field) { return cmd("HINCRBY", key, field, 1); },
  async push(key, value, keep) { await cmd("LPUSH", key, JSON.stringify(value)); await cmd("LTRIM", key, 0, (keep || 500) - 1); },
  async range(key, n) { return ((await cmd("LRANGE", key, 0, (n || 50) - 1)) || []).map(parse); },
  // Set once (NX): true when this call set it. For codes and run locks.
  async claim(key, value, ttlSec) { return (await cmd("SET", key, JSON.stringify(value), "NX", "EX", ttlSec)) === "OK"; },
  // Keys under a prefix (without the shq: part), for one-off recovery jobs. SCAN in production, a walk in memory.
  async keys(prefix) {
    const pat = `${P}${prefix}*`;
    if (!remote()) return [...mem.kv.keys()].filter((k) => k.startsWith(P + prefix) && alive(k)).map((k) => k.slice(P.length));
    const out = []; let cursor = "0", guard = 0;
    do {
      const r = await fetch(url(), { method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" }, body: JSON.stringify(["SCAN", cursor, "MATCH", pat, "COUNT", "500"]) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error || !Array.isArray(j.result)) break;
      cursor = String(j.result[0]); for (const k of j.result[1] || []) out.push(String(k).slice(P.length));
    } while (cursor !== "0" && ++guard < 50);
    return out;
  },
  _resetMemory() { mem.kv.clear(); mem.exp.clear(); },
};
