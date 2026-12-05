// Store HQ · small HTTP helpers shared by every endpoint.
"use strict";
const crypto = require("crypto");

const MAX_BODY = 1024 * 1024;
const env = (k) => (process.env[k] || "").trim();

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}
function html(res, status, text, headers) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
  res.end(text);
}
// Reads the stream itself, before anything touches req.body (Vercel parses req.body lazily, from the same stream), so
// signatures over the exact bytes (Shopify) can be checked.
async function rawBody(req) {
  if (req.rawBody) return req.rawBody;
  if (!req.readable || req.readableEnded) {
    const b = req.body;
    if (b === undefined || b === null) return Buffer.alloc(0);
    if (Buffer.isBuffer(b)) return b;
    return Buffer.from(typeof b === "string" ? b : JSON.stringify(b));
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error("too_large"), { status: 413 });
    chunks.push(c);
  }
  req.rawBody = Buffer.concat(chunks);
  return req.rawBody;
}
async function readJson(req) {
  const b = await rawBody(req);
  if (!b.length) return {};
  return JSON.parse(b.toString("utf8"));
}
async function readForm(req) {
  const b = (await rawBody(req)).toString("utf8");
  const ct = String(req.headers["content-type"] || "");
  if (ct.includes("application/json")) return b ? JSON.parse(b) : {};
  return Object.fromEntries(new URLSearchParams(b));
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function query(req) {
  const u = new URL(req.url, "http://x");
  return Object.fromEntries(u.searchParams);
}
// This deployment's address as the request reached it.
function originOf(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost");
  const proto = String(req.headers["x-forwarded-proto"] || (/^(localhost|127\.)/.test(host) ? "http" : "https")).split(",")[0];
  return `${proto}://${host}`;
}
// The address to hand to Claude: production on Vercel (preview URLs sit behind Vercel's login), else this one.
function siteOf(req) {
  const prod = env("PUBLIC_URL") || (env("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${env("VERCEL_PROJECT_PRODUCTION_URL")}` : "");
  return prod || originOf(req);
}
const same = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

module.exports = { env, send, html, rawBody, readJson, readForm, cookies, query, originOf, siteOf, same, esc };
