// Store HQ collector. Runs on your own computer every few minutes (launchd), asks Store HQ if a public page needs
// reading, opens it in a separate, logged-out Chrome profile and sends back the numbers. No dependencies: Node 22+ and Chrome.
// It opens only the two sites in HOSTS, never logs in, clicks or types, and stops at any robot check.
//   node collector.mjs claim <site> <code>   connect this computer (install.sh does it)
//   node collector.mjs                       one round
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const HOSTS = new Set(["trends.google.com", "www.facebook.com"]);
const HOME = process.env.SHQ_COLLECTOR_HOME || path.join(os.homedir(), ".store-hq-collector");
const CONF = path.join(HOME, "config.json"), PROFILE = path.join(HOME, "chrome-profile"), LOCK = path.join(HOME, "lock");
const PER_ROUND = 5, GAP_MS = Number(process.env.SHQ_GAP_MS ?? 45000), WAIT_MS = Number(process.env.SHQ_WAIT_MS ?? 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(conf, body) {
  const r = await fetch(`${conf.site}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${conf.token || "claim"}` }, body: JSON.stringify({ op: "collector", ...body }), signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.error || `Store HQ ${r.status}`);
  return j;
}

async function claim(site, code) {
  const u = new URL(site);
  if (u.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("https only");
  const { token } = await api({ site: u.origin }, { action: "claim", code, name: os.hostname().replace(/\.local$/, "") });
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONF, JSON.stringify({ site: u.origin, token }), { mode: 0o600 });
  log("connected to", u.origin);
}

// ---------- Chrome, over its own debugging port ----------
async function openChrome() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const portFile = path.join(PROFILE, "DevToolsActivePort");
  fs.rmSync(portFile, { force: true });
  const args = [`--user-data-dir=${PROFILE}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--mute-audio", "--window-size=1280,900", "--lang=en-US",
    "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", ...(process.env.SHQ_CHROME_ARGS || "").split(" ").filter(Boolean), "about:blank"];
  // On a Mac Chrome opens in the background, so it doesn't take the keyboard from what you're doing.
  if (process.env.SHQ_CHROME) spawn(process.env.SHQ_CHROME, args, { stdio: "ignore", detached: true }).unref();
  else execFileSync("/usr/bin/open", ["-g", "-j", "-n", "-a", "Google Chrome", "--args", ...args]);
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (!fs.existsSync(portFile)) continue;
    const [port, ws] = fs.readFileSync(portFile, "utf8").split("\n");
    if (port && ws) return connect(`ws://127.0.0.1:${port}${ws}`);
  }
  throw new Error("Chrome did not start");
}
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("Chrome connection failed")); });
  let n = 0; const wait = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); const w = wait.get(m.id); if (w) { wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  ws.onclose = () => { for (const w of wait.values()) w.no(new Error("Chrome closed")); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const id = ++n; wait.set(id, { ok, no });
    setTimeout(() => { if (wait.delete(id)) no(new Error(`${method} timed out`)); }, 45000).unref();
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return { send, close: async () => { await send("Browser.close").catch(() => {}); ws.close(); } };
}

async function readPage(chrome, job) {
  const u = new URL(job.url);
  const extra = process.env.SHQ_TEST_HOST;
  if (!(HOSTS.has(u.hostname) && u.protocol === "https:") && !(extra && u.host === extra)) return { state: "refused", why: "site not allowed" };
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank", background: true });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => chrome.send(m, p, sessionId);
  try {
    // Public pages only, as a visitor: if someone signed in to Facebook in this profile, don't read.
    const { cookies } = await chrome.send("Storage.getCookies");
    if (cookies.some((c) => c.name === "c_user" && /facebook\.com$/.test(c.domain))) return { state: "refused", why: "signed in to Facebook" };
    // A tab opened in the background counts as hidden and is never drawn, so a page that draws its charts only when
    // they are on screen (Google Trends) would stay empty.
    await s("Emulation.setFocusEmulationEnabled", { enabled: true });
    await s("Network.enable");
    await s("Network.setExtraHTTPHeaders", { headers: { "Accept-Language": "en-US,en;q=0.9" } });
    const nav = await s("Page.navigate", { url: job.url });
    if (nav.errorText) return { state: "offline", why: nav.errorText };
    const end = Date.now() + WAIT_MS;
    let last = { state: "wait", why: "nothing read" };
    while (Date.now() < end) {
      await sleep(2500);
      const r = await s("Runtime.evaluate", { expression: job.read, returnByValue: true }).catch((e) => ({ err: e.message }));
      if (r.result && r.result.value) last = r.result.value; else if (r.exceptionDetails) last = { state: "wait", why: "reader error" };
      if (last.state !== "wait") return last;
    }
    return { state: "unreadable", why: last.why };
  } finally { await chrome.send("Target.closeTarget", { targetId }).catch(() => {}); }
}

async function round() {
  const conf = JSON.parse(fs.readFileSync(CONF, "utf8"));
  // One round at a time; a lock older than 20 minutes was left by a crash.
  try { if (Date.now() - fs.statSync(LOCK).mtimeMs < 20 * 60e3) return; } catch { /* no lock */ }
  fs.writeFileSync(LOCK, String(process.pid));
  let chrome = null;
  try {
    for (let i = 0; i < PER_ROUND; i++) {
      const { job } = await api(conf, { action: "next" });
      if (!job) break;
      if (i) await sleep(GAP_MS);
      chrome = chrome || (await openChrome());
      const out = await readPage(chrome, job);
      log(job.id, out.state, out.why || `${(out.rows || []).length} rows`);
      if (out.state === "offline") break; // no connection: the work stays waiting for the next round
      await api(conf, { action: "result", id: job.id, ...out });
    }
  } finally {
    if (chrome) await chrome.close();
    fs.rmSync(LOCK, { force: true });
  }
}

const [cmd, a, b] = process.argv.slice(2);
(cmd === "claim" ? claim(a, b) : round()).then(() => process.exit(0), (e) => { log("error:", e.message); process.exit(1); });
