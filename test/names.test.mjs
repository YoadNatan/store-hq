// Store HQ · names instead of codes: the short name of every record (op names), a supplier's cleaned listing title,
// and our own pictures saved from a Figma link that expires, which are copied to our storage and stay on the store page.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
for (const k of ["ANTHROPIC_API_KEY", "KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "GEMINI_API_KEY", "BLOB_READ_WRITE_TOKEN"]) delete process.env[k];

const rq = createRequire(import.meta.url);
const ST = rq("../api/_lib/studio.js");
const N = rq("../api/_lib/names.js");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let expired = false;
ST._setFetch(async (url) => (url.startsWith("https://www.figma.com/api/mcp/asset/") && !expired ? { status: 200, buf: PNG, mime: "image/png" } : { status: 404 }));

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => server.close());
const get = async (q) => (await fetch(`${base}/api/app?${new URLSearchParams(q)}`, { headers: { cookie } })).json();
const save = async (type, fields, id) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ op: "tool", name: "save_record", args: { type, fields, ...(id ? { id } : {}) } }) }); const j = await r.json(); return r.status === 200 ? j.result : { error: j.error }; };

test("a listing title loses the marketplace, the item number and the SKU", () => {
  assert.equal(N.cleanSupplier("CJ – Pet Ice Pad (1369963203186003968)"), "Pet Ice Pad");
  assert.equal(N.cleanSupplier("AliExpress – 1005011974068130 – וסט הרגעה"), "וסט הרגעה");
  assert.equal(N.cleanSupplier("CJ - Dog Vest (6F9619FF-8B86-D011-B42D-00C04FC964FF)"), "Dog Vest");
  assert.equal(N.cleanSupplier("1005011974068130"), "1005011974068130"); // nothing else to show
});

test("op names: the short name wins, and a listing's title leads to it", async () => {
  const pd = await save("product", { name: "נחת בממ״ד: ערכת וסט וכיסוי אוזניים" });
  const a = await save("supplier", { name: "CJ – Anxiety Jacket Vest (1422045026183155712)", short_name: "וסט הרגעה לכלב", role: "main", product: pd.id });
  const b = await save("supplier", { name: "CJ – Dog Head Wrap (2064250012540329985)", role: "part", product: pd.id });
  let { names, alias } = await get({ op: "names" });
  assert.equal(names[pd.id], "נחת בממ״ד");
  assert.equal(names[a.id], "וסט הרגעה לכלב");
  assert.equal(names[b.id], "Dog Head Wrap");
  assert.equal(alias["CJ – Anxiety Jacket Vest (1422045026183155712)"], "וסט הרגעה לכלב");
  await save("product", { short_name: "ערכת ממ״ד לכלב" }, pd.id);
  ({ names } = await get({ op: "names" }));
  assert.equal(names[pd.id], "ערכת ממ״ד לכלב");
});

test("a Figma link is copied to our storage, and the store page follows the picture", async () => {
  const old = "https://img.example.com/old.png";
  const pd = await save("product", { name: "רתמה", images: `${old}\nhttps://img.example.com/other.png` });
  const as = await save("asset", { title: "רתמה · מודעה", kind: "ad", url: old, product: pd.id });
  assert.ok(as.id, as.error);
  await save("asset", { url: "https://www.figma.com/api/mcp/asset/abc" }, as.id);
  const kept = (await get({ op: "get", type: "asset", id: as.id })).url;
  assert.match(kept, /op=img&k=[a-f0-9]{24}/);
  assert.deepEqual((await get({ op: "get", type: "product", id: pd.id })).images.split("\n"), [kept, "https://img.example.com/other.png"]);
  expired = true;
  const r = await save("asset", { url: "https://www.figma.com/api/mcp/asset/gone" }, as.id);
  assert.match(r.error, /Figma/);
  assert.equal((await get({ op: "get", type: "asset", id: as.id })).url, kept);
});
