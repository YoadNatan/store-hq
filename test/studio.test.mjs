// Store HQ · the content studio: the money gate (a monthly budget approval), pictures saved as our own assets and
// served from Redis without Blob, references limited to our own pictures, store images, supplier pictures from CJ kept
// for inside viewing only. Gemini and CJ are faked through _setFetch.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.GEMINI_API_KEY;
delete process.env.BLOB_READ_WRITE_TOKEN;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { delete process.env.GEMINI_API_KEY; delete process.env.CJ_API_KEY; server.close(); });
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const toolErr = async (name, args) => { const r = await app({ op: "tool", name, args }); assert.notEqual(r.status, 200); return r.json.error; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const ST = rq("../api/_lib/studio.js");
const SRC = rq("../api/_lib/sourcing.js");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const geminiCalls = [];
ST._setFetch(async (url, opts = {}) => {
  if (url.includes("generativelanguage.googleapis.com")) {
    const body = JSON.parse(opts.body);
    geminiCalls.push(body);
    assert.equal(opts.headers["x-goog-api-key"], "g-key");
    return { status: 200, json: { candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: PNG.toString("base64") } }] } }] } };
  }
  return { status: 404, json: null };
});
SRC._setFetch(async (url) => {
  const u = new URL(url);
  if (u.pathname.endsWith("/authentication/getAccessToken")) return { status: 200, json: { code: 200, result: true, data: { accessToken: "t", accessTokenExpiryDate: new Date(Date.now() + 170 * 864e5).toISOString() } } };
  if (u.pathname.endsWith("/product/query")) return { status: 200, json: { code: 200, result: true, data: { pid: u.searchParams.get("pid"), productNameEn: "Dog Harness", sellPrice: "5.00", productImageSet: ["https://cf.cjdropshipping.com/a.jpg", "https://cf.cjdropshipping.com/b.jpg"], productImage: "[\"https://cf.cjdropshipping.com/a.jpg\"]", variants: [{ vid: "V1", variantKey: "M", variantSellPrice: "5.00", variantImage: "https://cf.cjdropshipping.com/v1.jpg" }] } } };
  if (u.pathname.endsWith("/logistic/freightCalculate")) return { status: 200, json: { code: 200, result: true, data: [{ logisticName: "CJPacket", logisticPrice: 3, logisticAging: "8-15" }] } };
  return { status: 404, json: null };
});

let pid;
test("not connected: says how, and nothing is spent", async () => {
  pid = (await tool("save_record", { type: "product", fields: { name: "רתמה בטוחה", bullets: "לא נמשך\nשתי נקודות חיבור", price: 169 } })).id;
  const st = await tool("studio_status", {});
  assert.equal(st.connected, false);
  assert.match(st.how, /GEMINI_API_KEY/);
  const r = await tool("image_generate", { product: pid, kind: "product" });
  assert.equal(r.ok, false);
  assert.equal(r.connect, true);
  assert.equal(geminiCalls.length, 0);
});

test("no budget: opens one money approval, makes nothing", async () => {
  process.env.GEMINI_API_KEY = "g-key";
  const r = await tool("image_generate", { product: pid, kind: "product" });
  assert.equal(r.ok, false);
  assert.match(r.approval, /^AP-/);
  const again = await tool("image_generate", { product: pid, kind: "lifestyle" });
  assert.equal(again.approval, r.approval);
  const ap = await tool("get_record", { type: "approval", id: r.approval });
  assert.equal(ap.kind, "money");
  assert.equal(ap.cost, 100);
  assert.equal(geminiCalls.length, 0);
});

let assets;
test("with an approved budget: pictures become our assets, served without Blob, spend counted", async () => {
  const ap = (await tool("list_approvals", { status: "pending" })).approvals.find((a) => a.kind === "money");
  await tool("save_record", { type: "approval", id: ap.id, fields: { cost: 1 } });
  await tool("decide_approval", { id: ap.id, decision: "approved" });
  const r = await tool("image_generate", { product: pid, kind: "ad", count: 2, direction: "כלב רגוע בטיול ערב" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.assets.length, 2);
  assets = r.assets;
  const body = geminiCalls[0];
  assert.equal(body.generationConfig.imageConfig.aspectRatio, "4:5");
  assert.match(body.contents[0].parts[0].text, /No text/);
  assert.match(body.contents[0].parts[0].text, /שתי נקודות חיבור/);
  const a = await tool("get_record", { type: "asset", id: r.assets[0].id });
  assert.equal(a.source, "generated");
  assert.equal(a.product, pid);
  const k = /k=([a-f0-9]{24})/.exec(a.url)[1];
  const img = await fetch(`${base}/api/app?op=img&k=${k}`); // no cookie: Shopify must be able to read it
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  const head = await fetch(`${base}/api/app?op=img&k=${k}`, { method: "HEAD" }); // Shopify asks this first, and skips the picture on a refusal
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), "image/png");
  assert.equal(head.headers.get("content-length"), String(PNG.length));
  assert.equal((await fetch(`${base}/api/app?op=img&k=../../x`)).status, 404);
  assert.equal((await fetch(`${base}/api/app?op=img&k=../../x`, { method: "HEAD" })).status, 404);
  const st = await tool("studio_status", {});
  assert.equal(st.images_this_month, 2);
  assert.ok(st.spent_ils > 0.4 && st.spent_ils < 0.6, String(st.spent_ils));
});

test("the monthly ceiling holds", async () => {
  const r = await tool("image_generate", { product: pid, kind: "product", count: 4 });
  assert.equal(r.ok, false);
  assert.equal(r.over, true);
});

test("references: only our own pictures; the store page takes only ours", async () => {
  const foreign = await tool("save_record", { type: "asset", fields: { title: "בדיקה", source: "ours", url: "https://ae01.alicdn.com/kf/x.jpg", product: pid } });
  assert.match(await toolErr("image_generate", { product: pid, references: [foreign.id] }), /רפרנס/);
  assert.match(await toolErr("asset_to_store", { asset: foreign.id }), /שלנו/);
  const r = await tool("asset_to_store", { asset: assets[0].id });
  assert.equal(r.ok, true);
  const p = await tool("get_record", { type: "product", id: pid });
  assert.ok(p.images.includes(assets[0].url));
  assert.equal((await tool("get_record", { type: "asset", id: assets[0].id })).status, "approved");
  await tool("asset_to_store", { asset: assets[0].id, remove: true });
  assert.ok(!(await tool("get_record", { type: "product", id: pid })).images);
});

test("our own photo upload", async () => {
  const r = await app({ op: "asset_upload", data: `data:image/png;base64,${PNG.toString("base64")}`, product: pid, title: "הדוגמה שהגיעה" });
  assert.equal(r.status, 200);
  assert.equal(r.json.source, "ours");
  const bad = await app({ op: "asset_upload", data: "data:text/html;base64,PGI+", product: pid });
  assert.equal(bad.status, 400);
});

test("supplier pictures from CJ are kept as links on the supplier, for inside viewing", async () => {
  process.env.CJ_API_KEY = "cj";
  const q = await tool("supplier_quote", { id: "PID9", product: pid, save: true });
  const sp = await tool("get_record", { type: "supplier", id: q.supplier.id });
  assert.match(sp.images, /cf\.cjdropshipping\.com\/a\.jpg/);
  assert.equal(sp.images.split("\n").filter((u) => u.endsWith("a.jpg")).length, 1);
  await tool("save_record", { type: "supplier", id: sp.id, fields: { images: null } });
  const r = await tool("supplier_images", { supplier: sp.id });
  assert.equal(r.ok, true);
  assert.equal(r.images, 3);
  // and the store still refuses them
  const br = await tool("save_record", { type: "brand", fields: { name: "מותג בדיקה" } });
  await tool("save_record", { type: "product", id: pid, fields: { images: "https://cf.cjdropshipping.com/a.jpg", brand: br.id } });
  const pr = await tool("shopify_push_product", { id: pid, dry_run: true });
  assert.ok((pr.errors || []).some((e) => /זכויות יוצרים/.test(e)), JSON.stringify(pr));
});

test("words: a draft first, saved only when kept (store page and ad briefs)", async () => {
  const AG = rq("../api/_lib/agents.js");
  const orig = AG.anthropic;
  const seen = [];
  AG.anthropic = () => ({ messages: { create: async (req) => {
    seen.push(req);
    const ad = /גרסאות מודעה/.test(req.messages[0].content);
    const out = ad ? { variants: [{ angle: "רתמה לבד לא מלמדת", hook: "הוא מושך מהדלת?", hook_type: "problem_agitation", primary_text: "טקסט", headline: "כותרת", cta: "לפרטים", image_idea: "כלב ליד דלת" }] }
      : { store_title: "נחת בטיול", handle: "Nachat Batiyul!", subtitle: "שורה", bullets: ["א", "ב"], description: "פסקה", faq: [{ q: "משלוח?", a: "10–20 ימי עסקים" }], missing: ["חומר"] };
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  } } });
  process.env.ANTHROPIC_API_KEY = "k";
  try {
    const d = await tool("content_write", { product: pid, what: "store_page" });
    assert.equal(d.ok, true);
    assert.deepEqual(d.saved, []);
    assert.match(seen[0].system, /טענות רפואיות/);
    assert.match(seen[0].messages[0].content, /שתי נקודות חיבור/);
    assert.equal((await tool("get_record", { type: "product", id: pid })).store_title, undefined);
    const kept = await tool("content_write", { product: pid, what: "store_page", draft: d.draft, save: true });
    assert.equal(seen.length, 1); // keeping a draft doesn't write it again
    const p = await tool("get_record", { type: "product", id: pid });
    assert.equal(p.store_title, "נחת בטיול");
    assert.equal(p.handle, "nachat-batiyul");
    assert.match(p.description, /שאלות נפוצות/);
    const ads = await tool("content_write", { product: pid, what: "ad_copy", save: true });
    assert.equal(ads.saved.length, 1);
    const cr = await tool("get_record", { type: "creative", id: ads.saved[0] });
    assert.equal(cr.kind, "copy");
    assert.match(cr.brief, /הוא מושך מהדלת/);
    assert.ok(kept.ok);
  } finally { AG.anthropic = orig; delete process.env.ANTHROPIC_API_KEY; }
});
