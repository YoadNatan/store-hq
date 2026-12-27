// Store HQ · the collector on the owner's computer (collector.js, public/collector/collector.mjs). The last test runs
// the real program against fake pages, with a real Chrome when one is found.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
for (const k of ["ANTHROPIC_API_KEY", "KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "SERPAPI_KEY", "VANEFORM_KEY", "APIFY_TOKEN"]) delete process.env[k];

let server, base, cookie = "", token;
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => server.close());
const app = async (body, headers = { cookie }) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json.error}`); return r.json.result; };
const col = (action, more = {}, t = token) => app({ op: "collector", action, ...more }, { Authorization: `Bearer ${t}` });
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const S = rq("../api/_lib/store.js"), CMP = rq("../api/_lib/competitors.js");
CMP._setFetch(async (url) => (new URL(url).hostname === "tranco-list.eu" ? { status: 200, json: { ranks: [] } } : { status: 403, text: "" }));
const codeOf = async () => (await app({ op: "collector_pair" })).json.command.split(" ").pop();
const day = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);

test("pairing: one-time code, a token that opens only the collector's work", async () => {
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "לפני" } })).status, "waiting", "no computer yet: browser check");
  const code = await codeOf();
  token = (await col("claim", { code, name: "Mac" }, "claim")).json.token;
  assert.match(token, /^shqc_/);
  assert.equal((await col("claim", { code }, "claim")).status, 403, "a code works once");
  assert.equal((await col("next", {}, "shqc_wrong")).status, 401);
  assert.equal((await app({ op: "tool", name: "get_overview", args: {} }, { Authorization: `Bearer ${token}` })).status, 400);
  assert.equal((await fetch(`${base}/api/app?op=overview`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  assert.equal((await col("next")).json.job, null);
  assert.ok(!JSON.stringify(await S.getJSON("cfg:collector")).includes(token));
});

test("Google Trends waits for the computer and is summarised from its rows", async () => {
  const d = await tool("research_sources", {});
  assert.ok(d.sources.some((s) => s.key === "trends")); assert.ok(d.manual.some((s) => s.key === "tiktok_ads"));
  const r = await tool("research_run", { source: "trends", params: { terms: "רתמה לכלב, אילוף כלבים" } });
  assert.equal(r.status, "running"); assert.equal((await tool("research_poll", { id: r.id })).status, "running");
  const { job } = (await col("next")).json;
  assert.equal(job.id, r.id); assert.match(job.url, /^https:\/\/trends\.google\.com\/.*geo=IL.*hl=en-US/);
  await col("result", { id: r.id, state: "ok", rows: [400, 380, 20, 5].map((n, i) => ({ date: day(n), values: [i < 2 ? 20 : 30, 60] })) });
  const rec = await tool("get_record", { type: "research", id: r.id });
  assert.equal(rec.status, "done"); assert.equal(rec.data.terms.find((t) => t.term === "רתמה לכלב").yoy, 50);
  assert.equal((await col("result", { id: r.id, state: "ok", rows: [] })).json.ignored, true);
});

test("a competitor's ads: only its own, no wording kept", async () => {
  const c = await tool("save_record", { type: "competitor", fields: { name: "Petrix", url: "https://petrix.co.il", status: "direct" } });
  await tool("competitor_check", { id: c.id });
  assert.equal((await col("next")).json.job.id, c.id);
  const ad = (o) => ({ advertiser: "Petrix IL", page_id: "55555", started: day(40), format: "VIDEO", links: ["https://www.petrix.co.il/p"], text: "SECRET", ...o });
  await col("result", { id: c.id, state: "ok", total: 2, rows: [ad(), ad({ advertiser: "Other", page_id: "99999", links: ["https://notpetrix.co.il"] })] });
  const rec = await tool("get_record", { type: "competitor", id: c.id });
  assert.equal(rec.ads_active, 1); assert.equal(rec.ads_longest_days, 40); assert.equal(rec.fb_page, "55555"); assert.ok(!JSON.stringify(rec).includes("SECRET"));
});

test("a robot check stops it: the run says so, the source rests, the next run is a browser check", async () => {
  const r = await tool("research_run", { source: "meta_ads", params: { q: "רתמה" } });
  await col("result", { id: r.id, state: "refused", why: "robot check" });
  assert.match((await tool("get_record", { type: "research", id: r.id })).summary, /אימות רובוט/);
  assert.equal((await tool("research_run", { source: "meta_ads", params: { q: "רתמה" } })).status, "waiting");
  await S.del("colrest:meta_ads");
});

test("a computer that is off for days gets no new work, and disconnecting ends its token", async () => {
  const c = await S.getJSON("cfg:collector");
  await S.setJSON("cfg:collector", { ...c, seen: new Date(Date.now() - 5 * 864e5).toISOString() });
  assert.equal((await tool("research_run", { source: "trends", params: { terms: "ישן" } })).status, "waiting");
  await app({ op: "collector_off" });
  assert.equal((await col("next")).status, 401);
});

// ---------- the program itself ----------
const CHROME = process.env.SHQ_CHROME || ["/opt/pw-browsers/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((f) => fs.existsSync(f));
const MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const PAGES = {
  "/trends": `<iframe src="about:blank?recaptcha" width="1" height="1"></iframe><div id=c>loading</div><script>setTimeout(() => requestAnimationFrame(() => { document.getElementById("c").innerHTML = "<table><tr><th>x</th><th>y</th></tr>" + ${JSON.stringify(Array.from({ length: 60 }, (_, i) => { const d = new Date(Date.UTC(2025, 9, 26) + i * 7 * 864e5); return `<tr><td>\u202a${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}\u202c</td><td>${i < 55 ? 40 : "&lt;1"}</td></tr>`; }).join(""))} + "</table>"; }), 500)</script>`,
  "/meta": `<div>~1,200 results</div><script type="application/json">${JSON.stringify({ a: [{ search_results_connection: { count: 1200, edges: [{ node: { collated_results: [{ ad_archive_id: "1", page_id: "55555", page_name: "Shop", start_date: 1764547200, snapshot: { display_format: "VIDEO", body: { text: "SECRET" }, link_url: "https://a.co.il" } }] } }] } }] })}</script>`,
  "/cards": `<div><div>~2 results</div><div class=l>${[1, 2].map((i) => `<div><div><span>Library ID: 90${i}</span></div><span>Started running on Dec ${i}, 2026 · x</span><a href="https://www.facebook.com/12345${i}/">Shop ${i}</a><a href="https://l.facebook.com/l.php?u=https%3A%2F%2Fa.co.il">go</a><video></video></div>`).join("")}</div></div>`,
  "/limit": "<title>Error 429 (Too Many Requests)!!1</title><p>That is an error.</p>",
  "/robot": "<p>Our systems have detected unusual traffic from your computer network</p>",
};
test("the real program opens the pages, reads them and stops at a robot check", { skip: !CHROME && "no Chrome here" }, async () => {
  const web = http.createServer((q, s) => { s.setHeader("Content-Type", "text/html; charset=utf-8"); s.end(PAGES[q.url] || "?"); });
  await new Promise((ok) => web.listen(0, "127.0.0.1", ok));
  const host = `127.0.0.1:${web.address().port}`, home = fs.mkdtempSync(path.join(os.tmpdir(), "shqcol-"));
  const env = { ...process.env, SHQ_COLLECTOR_HOME: home, SHQ_CHROME: CHROME, SHQ_CHROME_ARGS: "--headless=new --no-sandbox", SHQ_GAP_MS: "0", SHQ_WAIT_MS: "15000", SHQ_TEST_HOST: host, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" };
  const run = (...a) => new Promise((ok) => { let out = ""; const p = spawn(process.execPath, ["public/collector/collector.mjs", ...a], { env }); p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("close", (code) => ok({ code, out })); });
  try {
    const claim = async () => assert.equal((await run("claim", base, await codeOf())).code, 0);
    await claim();
    assert.equal(fs.statSync(path.join(home, "config.json")).mode & 0o777, 0o600);
    const go = async (source, params, at) => {
      const r = await tool("research_run", { source, params });
      const j = await S.getJSON(`rsjob:${r.id}`);
      await S.setJSON(`rsjob:${r.id}`, { ...j, url: `http://${at}` });
      return r.id;
    };
    const ids = [await go("trends", { terms: "רתמה" }, `${host}/trends`), await go("meta_ads", { q: "א" }, `${host}/meta`), await go("meta_ads", { q: "ב" }, `${host}/cards`), await go("trends", { terms: "רובוט" }, `${host}/robot`)];
    const r = await run();
    assert.equal(r.code, 0, r.out);
    const recs = await Promise.all(ids.map((id) => tool("get_record", { type: "research", id })));
    assert.deepEqual(recs.map((x) => x.status), ["done", "done", "done", "failed"], r.out);
    assert.equal(recs[0].items_read, 60); assert.equal(recs[0].data.terms[0].series[0][0], "2025-10");
    assert.equal(recs[1].data.total, 1200); assert.deepEqual(recs[1].data.advertisers, [["Shop", 1]]);
    assert.equal(recs[2].data.count, 2); assert.deepEqual(recs[2].data.formats, [["video", 2]]);
    assert.ok(!JSON.stringify(recs).includes("SECRET"));
    assert.match(recs[3].summary, /אימות רובוט/);
    await claim(); // reinstalling doesn't shorten the rest a site asked for
    assert.equal(await S.cmd("GET", "colrest:trends"), "refused");
    await S.cmd("SET", "colrest:trends", "unreadable");
    await claim(); // but it does after a page our own program failed to read
    assert.equal(await S.cmd("GET", "colrest:trends"), null);
    const limit = await go("trends", { terms: "עומס" }, `${host}/limit`);
    await run();
    assert.match((await tool("get_record", { type: "research", id: limit })).summary, /429/);
    const bad = await go("meta_ads", { q: "ג" }, "example.com/x");
    await run();
    assert.equal((await tool("get_record", { type: "research", id: bad })).status, "failed", "another site is never opened");
  } finally { web.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
