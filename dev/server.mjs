// Store HQ · local dev server: serves public/ and routes /api/* and vercel.json's rewrites to the functions in api/,
// with the in-memory store. Passcode: store-dev. Usage: node dev/server.mjs [port]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

process.env.SHQ_DEV = process.env.SHQ_DEV || "1";
const require = createRequire(import.meta.url);
if (process.env.SHQ_FAKE_CLAUDE) require("../api/_lib/agents.js").anthropic = () => require("./fake-claude.js").client;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export function start(port) {
  const server = http.createServer(async (req, res) => {
    let u = new URL(req.url, "http://x");
    const rw = vercel.rewrites.find((r) => r.source === u.pathname);
    if (rw) { const d = new URL(rw.destination, "http://x"); for (const [k, v] of u.searchParams) d.searchParams.set(k, v); u = d; req.url = d.pathname + d.search; }
    for (const h of vercel.headers) if (h.source === "/(.*)" || h.source === u.pathname) for (const { key, value } of h.headers) res.setHeader(key, value);
    const m = /^\/api\/([\w-]+)$/.exec(u.pathname);
    if (m) {
      const file = path.join(root, "api", `${m[1]}.js`);
      if (!fs.existsSync(file)) { res.statusCode = 404; return res.end("no such function"); }
      try { return await require(file)(req, res); } catch (e) { console.error(e); res.statusCode = 500; return res.end("error"); }
    }
    let p = u.pathname === "/" ? "/index.html" : u.pathname;
    let f = path.join(root, "public", path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
    if (!fs.existsSync(f) && fs.existsSync(f + ".html")) f += ".html";
    if (!f.startsWith(path.join(root, "public")) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("not found"); }
    res.setHeader("Content-Type", TYPES[path.extname(f)] || "application/octet-stream");
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.argv[2]) || 4400;
  start(port).then(() => console.log(`Store HQ dev: http://localhost:${port} (passcode store-dev)`));
}
