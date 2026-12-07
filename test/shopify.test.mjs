// Store HQ · Shopify: connecting, products as drafts, publishing through an approval, store setup, order routing.
// Shopify itself is a fake: fetch to *.myshopify.com is answered here, and every call is recorded.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
process.env.SHOPIFY_CLIENT_ID = "cid_test";
process.env.SHOPIFY_CLIENT_SECRET = "csecret_test";
delete process.env.SHOPIFY_STORE;
delete process.env.SHOPIFY_ADMIN_TOKEN;
delete process.env.SHOPIFY_WEBHOOK_SECRET;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

// ---------- fake Shopify ----------
const calls = [];
const shopState = { products: new Map(), pages: [], policies: {}, locales: [{ locale: "en", primary: true, published: true }], theme: '<html class="no-js" lang="{{ request.locale.iso_code }}">', ccAllowed: true };
const realFetch = globalThis.fetch;
function shopify(url, opts) {
  const u = new URL(url);
  if (u.pathname === "/admin/oauth/access_token") {
    const p = Object.fromEntries(new URLSearchParams(opts.body));
    calls.push({ token: p });
    if (p.grant_type === "client_credentials" && !shopState.ccAllowed) return Response.json({ error: "shop_not_permitted", error_description: "Client credentials cannot be performed on this shop." }, { status: 400 });
    if (p.client_secret !== "csecret_test") return Response.json({ error: "invalid_client" }, { status: 401 });
    if (p.grant_type === "client_credentials") return Response.json({ access_token: "tok_cc", scope: "write_products", expires_in: 86399 });
    return Response.json({ access_token: "tok_oauth", scope: "write_products", expires_in: 3600, refresh_token: "rt_1", refresh_token_expires_in: 7776000 });
  }
  const { query, variables } = JSON.parse(opts.body);
  const v = variables || {};
  calls.push({ query, variables: v, token: opts.headers["X-Shopify-Access-Token"] });
  const data = (() => {
    if (query.includes("productByIdentifier")) return { productByIdentifier: [...shopState.products.values()].find((p) => p.handle === v.h) || null };
    if (query.includes("productSet")) {
      const id = v.i.id || `gid://shopify/Product/${700 + shopState.products.size}`;
      const prev = shopState.products.get(id) || {};
      const p = { ...prev, id, handle: v.p.handle, status: v.p.status || prev.status || "ACTIVE", input: v.p };
      shopState.products.set(id, p);
      return { productSet: { product: { id, handle: p.handle, status: p.status }, userErrors: [] } };
    }
    if (query.includes("productUpdate")) { const p = shopState.products.get(v.p.id); p.status = v.p.status; return { productUpdate: { product: { id: p.id, status: p.status }, userErrors: [] } }; }
    if (query.includes("publications(")) return { publications: { nodes: [{ id: "gid://shopify/Publication/1", name: "Online Store" }, { id: "gid://shopify/Publication/2", name: "Shop" }] } };
    if (query.includes("publishablePublish")) return { publishablePublish: { userErrors: [] } };
    if (query.includes("shopLocales")) return { shop: { name: "Calm Walk", myshopifyDomain: "calm-test.myshopify.com", currencyCode: "ILS", ianaTimezone: "Asia/Jerusalem", primaryDomain: { url: "https://calm-test.myshopify.com" } }, shopLocales: shopState.locales, themes: { nodes: [{ id: "gid://shopify/OnlineStoreTheme/9", name: "Horizon", role: "MAIN" }] }, pages: { nodes: shopState.pages } };
    if (query.includes("shopLocaleEnable")) { shopState.locales.push({ locale: "he", primary: false, published: false }); return { shopLocaleEnable: { shopLocale: { locale: "he", published: false }, userErrors: [] } }; }
    if (query.includes("theme(id")) return { theme: { files: { nodes: [{ filename: "layout/theme.liquid", body: { content: shopState.theme } }] } } };
    if (query.includes("themeFilesUpsert")) { shopState.theme = v.files[0].body.value; return { themeFilesUpsert: { upsertedThemeFiles: [{ filename: "layout/theme.liquid" }], userErrors: [] } }; }
    // Like Shopify, keep its own form of the HTML, not the exact text sent.
    const norm = (o) => (o.body == null ? o : { ...o, body: `${String(o.body).replace(/\n/g, "")}\n` });
    if (query.includes("pageCreate")) { const p = { id: `gid://shopify/Page/${shopState.pages.length + 1}`, ...norm(v.p) }; shopState.pages.push(p); return { pageCreate: { page: { id: p.id, handle: p.handle, body: p.body }, userErrors: [] } }; }
    if (query.includes("pageUpdate")) { const p = shopState.pages.find((x) => x.id === v.id); Object.assign(p, norm(v.p)); return { pageUpdate: { page: { id: p.id, body: p.body }, userErrors: [] } }; }
    if (query.includes("shopPolicyUpdate")) { shopState.policies[v.p.type] = v.p.body; return { shopPolicyUpdate: { shopPolicy: { id: "x", type: v.p.type }, userErrors: [] } }; }
    if (query.includes("webhookSubscriptions")) return { webhookSubscriptions: { nodes: [] } };
    throw new Error(`fake shopify: unhandled ${query.slice(0, 60)}`);
  })();
  return Response.json({ data });
}
globalThis.fetch = async (url, opts = {}) => (/\.myshopify\.com$/.test(new URL(String(url)).hostname) ? shopify(String(url), opts) : realFetch(url, opts));

// ---------- the app ----------
let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await req("/api/session", { method: "POST", body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { server.close(); globalThis.fetch = realFetch; });
const req = async (path, opts = {}) => {
  const r = await realFetch(base + path, { redirect: "manual", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text, headers: r.headers };
};
const tool = async (name, args) => {
  const r = await req("/api/app", { method: "POST", headers: { cookie }, body: JSON.stringify({ op: "tool", name, args }) });
  if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`);
  return r.json.result;
};
const save = (type, fields, id) => tool("save_record", { type, fields, id });

let brand, product, goodSup;
test("a brand without a store: the money approval and the owner's steps, once", async () => {
  brand = await save("brand", { name: "הליכה רגועה", promise: "כלב שהולך לידך.\n\nערכה עם תוכנית אימון.", support_email: "hi@example.com", business_name: "עסק לדוגמה", business_id: "000000000", shipping_days: "10–20 ימי עסקים", size_exchange: "החלפת מידה ראשונה עלינו." });
  assert.equal(brand.status, "planning");
  const r = await tool("shopify_setup_store", { brand: brand.id });
  assert.equal(r.ok, false);
  assert.equal(r.stage, "no_store");
  assert.match(r.approval, /^AP-/);
  assert.ok(r.owner_steps.some((s) => s.includes("Languages")) && r.owner_steps.some((s) => s.includes("SHOPIFY_CLIENT_ID")));
  const again = await tool("shopify_setup_store", { brand: brand.id });
  assert.equal(again.approval, r.approval);
  const ap = await tool("get_record", { type: "approval", id: r.approval });
  assert.equal(ap.kind, "money");
});

test("products: dry run blocks a supplier with a minimum order and someone else's pictures", async () => {
  brand = await save("brand", { shop: "calm-test.myshopify.com" }, brand.id);
  const moqSup = await save("supplier", { name: "מפעל עם מינימום", moq: 20, status: "candidate" });
  goodSup = await save("supplier", { name: "ספק לפי הזמנה", moq: 1, status: "chosen", url: "https://supplier.example/item/1" });
  product = await save("product", {
    name: "ערכת הליכה רגועה", brand: brand.id, supplier: moqSup.id, price: 169, compare_at_price: 219, cost: 36, handle: "calm-walk-kit",
    description: "רתמה עם שתי נקודות חיבור.\n\nבלי משיכה.", bullets: "- טבעת חזה וגב\n- 5 מידות", options: "מידה: XS, S, M, L, XL",
    size_guide: "מידה | היקף חזה (ס״מ)\nXS | 30–44\nS | 41–56", images: "https://ae01.alicdn.com/kf/x.jpg",
  });
  let r = await tool("shopify_push_product", { id: product.id, dry_run: true });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /מינימום הזמנה 20/.test(e)));
  assert.ok(r.errors.some((e) => /זכויות יוצרים/.test(e)));
  product = await save("product", { supplier: goodSup.id, images: "https://cdn.example.com/ours-1.png\nhttps://cdn.example.com/ours-2.png" }, product.id);
  r = await tool("shopify_push_product", { id: product.id, dry_run: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.input.variants.length, 5);
  assert.equal(r.input.variants[0].price, "169.00");
  assert.equal(r.input.variants[0].compareAtPrice, "219.00");
  assert.equal(r.input.variants[0].inventoryItem.cost, "36.00");
  assert.equal(r.input.variants[0].inventoryPolicy, "CONTINUE");
  assert.deepEqual(r.input.variants[2].optionValues, [{ optionName: "מידה", name: "M" }]);
  assert.match(r.input.descriptionHtml, /^<div dir="rtl" lang="he"><p>רתמה/);
  assert.match(r.input.descriptionHtml, /<table class="storehq-size-guide">.*<th>היקף חזה \(ס״מ\)<\/th>/);
  assert.ok(r.input.metafields.some((m) => m.key === "supplier_url" && m.value === goodSup.url));
  assert.equal(r.input.files.length, 2);
  assert.equal(calls.length, 0, "a dry run never calls Shopify");
});

test("push: connects by itself (client credentials), creates a draft, re-push keeps status and pictures", async () => {
  let r = await tool("shopify_push_product", { id: product.id });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.created, true);
  assert.equal(r.status, "DRAFT");
  assert.ok(calls.some((c) => c.token && c.token.grant_type === "client_credentials"));
  const set1 = calls.filter((c) => c.query && c.query.includes("productSet")).pop();
  assert.equal(set1.variables.p.status, "DRAFT");
  assert.equal(set1.token, "tok_cc");
  let p = await tool("get_record", { type: "product", id: product.id });
  assert.equal(p.shopify_status, "draft");
  assert.match(p.shopify_admin_url, /^https:\/\/admin\.shopify\.com\/store\/calm-test\/products\/700$/);
  // Edit the text and push again: same product, no status change, no re-upload.
  await save("product", { bullets: "- טבעת חזה וגב\n- 5 מידות\n- ידית" }, product.id);
  r = await tool("shopify_push_product", { id: product.id });
  assert.equal(r.created, false);
  const set2 = calls.filter((c) => c.query && c.query.includes("productSet")).pop();
  assert.deepEqual(set2.variables.i, { id: "gid://shopify/Product/700" });
  assert.equal(set2.variables.p.status, undefined);
  assert.equal(set2.variables.p.files, undefined);
  assert.match(set2.variables.p.descriptionHtml, /ידית/);
  assert.equal(calls.filter((c) => c.token && c.token.grant_type).length, 1, "the token is reused");
});

test("publish only after the owner approves", async () => {
  let r = await tool("shopify_publish_product", { id: product.id });
  assert.equal(r.ok, false);
  assert.match(r.requested, /^AP-/);
  r = await tool("shopify_publish_product", { id: product.id });
  assert.ok(r.waiting, "no second request");
  assert.ok(!calls.some((c) => c.query && c.query.includes("productUpdate")));
  await tool("decide_approval", { id: r.waiting, decision: "approved" });
  r = await tool("shopify_publish_product", { id: product.id });
  assert.equal(r.ok, true);
  assert.equal(r.channel, "Online Store");
  const pub = calls.find((c) => c.query && c.query.includes("publishablePublish"));
  assert.equal(pub.variables.in[0].publicationId, "gid://shopify/Publication/1");
  assert.equal((await tool("get_record", { type: "product", id: product.id })).shopify_status, "active");
});

test("setup: Hebrew, RTL check and patch, hidden pages, policies only after legal approval", async () => {
  let r = await tool("shopify_setup_store", { brand: brand.id });
  assert.equal(r.ok, true);
  assert.ok(calls.some((c) => c.query && c.query.includes("shopLocaleEnable")));
  assert.ok(r.owner_steps.some((s) => s.includes("Languages")), "Hebrew as default is the owner's step");
  assert.ok(r.checks.some((c) => c.startsWith("✗") && c.includes("dir")));
  const handles = shopState.pages.map((p) => p.handle).sort();
  assert.deepEqual(handles, ["about", "contact", "faq", "size-guide"]);
  assert.ok(shopState.pages.every((p) => p.isPublished === false));
  assert.match(shopState.pages.find((p) => p.handle === "faq").body, /14 ימים/);
  assert.ok(r.policies.waiting);
  assert.deepEqual(shopState.policies, {});
  const legal = await tool("get_record", { type: "approval", id: r.policies.waiting });
  assert.equal(legal.kind, "legal");
  assert.match(legal.evidence, /5% ממחיר העסקה או 100 ₪/);
  let b = await tool("get_record", { type: "brand", id: brand.id });
  assert.equal(b.status, "setup");
  assert.match(b.setup_report, /עמוד "אודות" נוצר כטיוטה/);
  // Approve the text, patch the theme: policies are written, pages left alone when edited by hand.
  await tool("decide_approval", { id: r.policies.waiting, decision: "approved" });
  shopState.pages.find((p) => p.handle === "about").body = "<p>נערך ידנית</p>";
  r = await tool("shopify_setup_store", { brand: brand.id, rtl_patch: true });
  assert.deepEqual(Object.keys(shopState.policies).sort(), ["CONTACT_INFORMATION", "PRIVACY_POLICY", "REFUND_POLICY", "SHIPPING_POLICY", "TERMS_OF_SERVICE"]);
  assert.match(shopState.policies.REFUND_POLICY, /dir="rtl"/);
  assert.match(shopState.theme, /<html class="no-js" lang="\{\{ request\.locale\.iso_code \}\}" dir="\{% if request\.locale\.iso_code == 'he'/);
  assert.equal(shopState.pages.find((p) => p.handle === "about").body, "<p>נערך ידנית</p>");
  assert.ok(r.checks.some((c) => c.includes("נערך ב-Shopify ידנית")));
  // Changed brand details make a new text, which needs a new approval.
  await save("brand", { returns_days: 30 }, brand.id);
  r = await tool("shopify_setup_store", { brand: brand.id });
  assert.ok(r.policies.waiting);
  // Pages Shopify stored in its own form are still ours: a brand change rewrites them, and a rerun is quiet.
  assert.match(shopState.pages.find((p) => p.handle === "faq").body, /30 ימים/);
  assert.ok(r.checks.every((c) => !c.includes('"שאלות נפוצות" נערך')));
  r = await tool("shopify_setup_store", { brand: brand.id });
  assert.ok(r.checks.some((c) => c.includes('✓ עמוד "שאלות נפוצות" מעודכן')));
  // refresh_pages rewrites a page Store HQ created even after a hand edit.
  r = await tool("shopify_setup_store", { brand: brand.id, refresh_pages: true });
  assert.notEqual(shopState.pages.find((p) => p.handle === "about").body, "<p>נערך ידנית</p>");
});

test("an order from the store says which supplier gets each line", async () => {
  const body = JSON.stringify({ id: 5, name: "#1002", created_at: "2026-12-06T10:00:00Z", total_price: "169.00", financial_status: "paid", line_items: [{ title: "ערכה", quantity: 1, product_id: 700 }, { title: "אחר", quantity: 1, product_id: 999 }], shipping_address: { city: "חיפה", name: "לקוח" } });
  const hmac = crypto.createHmac("sha256", "csecret_test").update(body).digest("base64");
  const r = await req("/api/shopify", { method: "POST", body, headers: { "x-shopify-hmac-sha256": hmac, "x-shopify-topic": "orders/create", "x-shopify-shop-domain": "calm-test.myshopify.com" } });
  assert.equal(r.status, 200);
  const o = await tool("get_record", { type: "order", id: r.json.id });
  assert.equal(o.brand, brand.id);
  assert.match(o.fulfil_via, new RegExp(`${product.id} ← ${goodSup.id}`));
  assert.match(o.fulfil_via, /לא מ-Store HQ/);
  assert.ok(!JSON.stringify(o).includes("לקוח"));
});

test("connecting a store in another organization: the owner approves in Shopify (expiring offline token)", async () => {
  shopState.ccAllowed = false;
  const c = await tool("shopify_connect", { shop: "other-org" });
  assert.equal(c.ok, false);
  assert.match(c.connect_url, /\/api\/shopify\?op=install&shop=other-org\.myshopify\.com$/);
  assert.equal((await req("/api/shopify?op=install&shop=other-org.myshopify.com")).status, 302, "signed out → back to the app");
  const go = await req("/api/shopify?op=install&shop=other-org.myshopify.com", { headers: { cookie } });
  assert.equal(go.status, 302);
  const to = new URL(go.headers.get("location"));
  assert.equal(to.hostname, "other-org.myshopify.com");
  assert.equal(to.searchParams.get("redirect_uri"), `${base}/shopify/callback`);
  const state = to.searchParams.get("state");
  const q = { code: "c1", shop: "other-org.myshopify.com", state, timestamp: "1" };
  const msg = Object.keys(q).sort().map((k) => `${k}=${q[k]}`).join("&");
  const bad = await req(`/shopify/callback?${new URLSearchParams({ ...q, hmac: "00" })}`);
  assert.equal(bad.status, 401);
  const ok = await req(`/shopify/callback?${new URLSearchParams({ ...q, hmac: crypto.createHmac("sha256", "csecret_test").update(msg).digest("hex") })}`);
  assert.equal(ok.status, 200, ok.text);
  assert.equal(calls.filter((x) => x.token && x.token.code === "c1").pop().token.expiring, "1");
  const replay = await req(`/shopify/callback?${new URLSearchParams({ ...q, hmac: crypto.createHmac("sha256", "csecret_test").update(msg).digest("hex") })}`);
  assert.equal(replay.status, 401, "a state works once");
  const st = await tool("shopify_status", {});
  assert.ok(st.connections.some((x) => x.shop === "other-org.myshopify.com" && x.via === "oauth"));
});

test("agents can push drafts but not connect stores", async () => {
  const T = await import("../api/_lib/tools.js");
  const names = T.default.claudeList({ via: "agent" }).map((t) => t.name);
  assert.ok(names.includes("shopify_push_product") && names.includes("shopify_setup_store") && names.includes("shopify_publish_product"));
  assert.ok(!names.includes("shopify_connect"));
});

test("prepared before the store exists, built by itself on the first connection", async () => {
  shopState.ccAllowed = true;
  let b = await save("brand", { name: "נחת לבדיקה", promise: "נחת להם ולכם.", shop: "nachat-test.myshopify.com (מבוקש, עוד לא נפתח)", shipping_days: "9–23 ימי עסקים", support_email: "hi@example.com" });
  const p1 = await save("product", { name: "רתמה", brand: b.id, supplier: goodSup.id, price: 169, handle: "nachat-walk", description: "רתמה.", options: "מידה: S, M", size_guide: "איך מודדים: היקף חזה.\n| מידה | היקף חזה |\n| --- | --- |\n| S | 40–50 |" });
  const p2 = await save("product", { name: "בלי מחיר", brand: b.id, supplier: goodSup.id, handle: "no-price" });
  const r = await tool("shopify_setup_store", { brand: b.id });
  assert.equal(r.stage, "no_store");
  assert.deepEqual(r.prepared.pages.map((x) => x.handle).sort(), ["about", "contact", "faq", "size-guide"]);
  assert.ok(r.prepared.policies.missing.includes("business_name"), "no legal request before the business details");
  assert.equal(r.prepared.products.find((x) => x.id === p1.id).ready, true);
  assert.equal(r.prepared.products.find((x) => x.id === p2.id).ready, false);
  const dry = await tool("shopify_push_product", { id: p1.id, dry_run: true });
  assert.match(dry.input.descriptionHtml, /<p>איך מודדים: היקף חזה\.<\/p><table class="storehq-size-guide"><thead><tr><th>מידה<\/th><th>היקף חזה<\/th><\/tr><\/thead><tbody><tr><td>S<\/td><td>40–50<\/td><\/tr><\/tbody><\/table>/);
  const before = calls.filter((c) => c.query && c.query.includes("productSet")).length;
  const c = await tool("shopify_connect", { shop: b.id });
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.equal(c.brand, b.id);
  assert.deepEqual(c.build.pushed, [p1.id]);
  assert.ok(c.build.failed.some((x) => x.startsWith(p2.id)));
  assert.ok(c.build.setup.policies.missing.includes("business_name"), "no legal request while business details are missing");
  assert.equal(calls.filter((x) => x.query && x.query.includes("productSet")).length, before + 1);
  b = await tool("get_record", { type: "brand", id: b.id });
  assert.equal(b.shop, "nachat-test.myshopify.com");
  assert.equal(b.status, "setup");
  assert.match(b.setup_report, /נשלח כטיוטה/);
  assert.equal((await tool("get_record", { type: "product", id: p1.id })).shopify_status, "draft");
  // A later connection doesn't build again.
  const again = await tool("shopify_connect", { shop: "nachat-test.myshopify.com" });
  assert.equal(again.build, undefined);
});
