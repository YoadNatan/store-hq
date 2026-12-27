// Store HQ · an approval carries what it decides: op approval returns the request plus every record it names, with
// each outreach message's supplier and product, so the owner reads exactly what is approved.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => server.close());
const post = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await post({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const getOp = async (params) => { const r = await fetch(`${base}/api/app?${new URLSearchParams(params)}`, { headers: { cookie } }); return { status: r.status, json: await r.json() }; };

test("an outreach approval brings its messages with supplier and product", async () => {
  const pd = await tool("save_record", { type: "product", fields: { name: "רתמה לבדיקה" } });
  const sp = await tool("save_record", { type: "supplier", fields: { name: "ספק בדיקה", product: pd.id, moq: 1 } });
  const ac = await tool("save_record", { type: "action", fields: { title: "פנייה לספק בדיקה", kind: "outreach", channel: "email", to: "sales@example.com", subject: "Inquiry", message: "Hello\nline 2", product: pd.id, supplier: sp.id } });
  const ap = await tool("save_record", { type: "approval", fields: { title: "לשלוח פנייה", kind: "outreach", recommendation: `לשלוח. ראו ${sp.id}.`, related: ac.id } });
  const r = await getOp({ op: "approval", id: ap.id });
  assert.equal(r.status, 200);
  assert.equal(r.json.approval.id, ap.id);
  const msg = r.json.items.find((x) => x.id === ac.id);
  assert.equal(msg.type, "action");
  assert.equal(msg.direct, true);
  assert.equal(msg.record.message, "Hello\nline 2");
  assert.equal(msg.supplier_name, "ספק בדיקה");
  assert.equal(msg.product_name, "רתמה לבדיקה");
  const sup = r.json.items.find((x) => x.id === sp.id);
  assert.equal(sup.direct, false, "ids in the text come after the related ones");
  assert.equal(r.json.items[0].id, ac.id);
});

test("a message left out before approval stays out, and the rest become ready", async () => {
  const a1 = await tool("save_record", { type: "action", fields: { title: "פנייה 1", kind: "outreach", channel: "email", message: "a" } });
  const a2 = await tool("save_record", { type: "action", fields: { title: "פנייה 2", kind: "outreach", channel: "email", message: "b" } });
  const ap = await tool("save_record", { type: "approval", fields: { title: "שתי פניות", kind: "outreach", recommendation: "לשלוח", related: `${a1.id}, ${a2.id}` } });
  await tool("mark_action", { id: a2.id, status: "skipped", note: "לא רלוונטי" });
  const back = await tool("mark_action", { id: a2.id, status: "ready" });
  assert.equal(back.status, "needs_approval", "putting it back can't skip the approval");
  await tool("mark_action", { id: a2.id, status: "skipped" });
  await tool("decide_approval", { id: ap.id, decision: "approved" });
  const r = await getOp({ op: "approval", id: ap.id });
  const st = Object.fromEntries(r.json.items.map((x) => [x.id, x.record.status]));
  assert.equal(st[a1.id], "ready");
  assert.equal(st[a2.id], "skipped");
});

test("a message that waits for another request is marked as context", async () => {
  const ac = await tool("save_record", { type: "action", fields: { title: "פנייה של אחרת", kind: "outreach", channel: "email", message: "x", status: "needs_approval" } });
  const own = await tool("save_record", { type: "approval", fields: { title: "הפנייה", kind: "outreach", recommendation: "לשלוח", related: ac.id } });
  await tool("save_record", { type: "action", id: ac.id, fields: { approval: own.id } });
  const ap = await tool("save_record", { type: "approval", fields: { title: "דוגמה", kind: "money", recommendation: "להזמין", related: ac.id, cost: 54 } });
  const held = async (id) => (await getOp({ op: "approval", id })).json.items.find((x) => x.id === ac.id).held_by;
  assert.equal(await held(ap.id), own.id);
  assert.equal(await held(own.id), undefined);
});

test("a missing approval is a 404, and agents and runs are never pulled in", async () => {
  assert.equal((await getOp({ op: "approval", id: "AP-999" })).status, 404);
  const ap = await tool("save_record", { type: "approval", fields: { title: "כסף", kind: "money", recommendation: "ראו AG-001 ו-RN-001", cost: 120 } });
  const r = await getOp({ op: "approval", id: ap.id });
  assert.equal(r.json.items.length, 0);
});
