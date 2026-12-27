// Store HQ · prepared actions and supplier outreach: draft → one approval → ready → sent → follow-up → reply read into
// the supplier record. No Claude key in tests, so replies are given with their answers.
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
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const req_ = createRequire(import.meta.url);

let pd, emailSup, formSup, moqSup, out;
test("prepare_outreach drafts one message per eligible supplier and one approval", async () => {
  pd = await tool("save_record", { type: "product", fields: { name: "רתמת בדיקה", supplier_questions: "Do you have a back D-ring?\n- Size chart in cm?" } });
  emailSup = await tool("save_record", { type: "supplier", fields: { name: "Email Co", product: pd.id, url: "https://example.com/p/1", contact: "sales@example.com", contact_channel: "מייל מכירות" } });
  formSup = await tool("save_record", { type: "supplier", fields: { name: "Form Co", product: pd.id, url: "https://example.org/item", contact: "https://example.org/rfi", contact_channel: "טופס Inquiry" } });
  moqSup = await tool("save_record", { type: "supplier", fields: { name: "MOQ Co", product: pd.id, url: "https://example.net", contact: "x@example.net", moq: 50 } });
  out = await tool("prepare_outreach", { product: pd.id });
  assert.equal(out.created.length, 2);
  assert.ok(out.skipped.some((s) => s.id === moqSup.id && /מינימום/.test(s.why)));
  assert.match(out.approval, /^AP-\d{3}$/);
  const ap = await tool("get_record", { type: "approval", id: out.approval });
  assert.equal(ap.kind, "outreach");
  assert.equal(ap.status, "pending");
  for (const id of out.created) assert.ok(ap.related.includes(id));
  // order the drafts as [email, form] for the tests below
  const rows = await Promise.all(out.created.map((id) => tool("get_record", { type: "action", id })));
  out.created = [rows.find((x) => x.supplier === emailSup.id).id, rows.find((x) => x.supplier === formSup.id).id];
  const a = await tool("get_record", { type: "action", id: out.created[0] });
  assert.equal(a.status, "needs_approval");
  assert.equal(a.channel, "email");
  assert.equal(a.to, "sales@example.com");
  assert.match(a.message, /back D-ring/);
  assert.match(a.message, /MOQ = 1/);
  const f = await tool("get_record", { type: "action", id: out.created[1] });
  assert.equal(f.channel, "form");
  assert.match(f.browser_prompt, /Stop before pressing Send/);
  // a second run doesn't duplicate
  const again = await tool("prepare_outreach", { product: pd.id });
  assert.equal(again.created.length, 0);
});

test("nothing is sendable before approval; agents can't open the gate or mark sent", async () => {
  await assert.rejects(tool("mark_action", { id: out.created[0], status: "sent" }), /not approved/);
  const forced = await tool("save_record", { type: "action", id: out.created[0], fields: { status: "ready" } });
  assert.equal(forced.status, "needs_approval");
  const T = req_("../api/_lib/tools.js");
  const r = await T.call({ via: "agent", by: "agent:AG-001" }, "mark_action", { id: out.created[0], status: "sent" });
  assert.equal(r.ok, false);
});

test("approval makes the drafts ready without a task; sent → waiting, supplier contacted, follow-up", async () => {
  const d = await tool("decide_approval", { id: out.approval, decision: "approved" });
  assert.equal(d.status, "approved");
  assert.equal(d.task, undefined);
  const a = await tool("get_record", { type: "action", id: out.created[0] });
  assert.equal(a.status, "ready");
  const sent = await tool("mark_action", { id: a.id, status: "sent" });
  assert.equal(sent.status, "waiting_reply");
  assert.ok(sent.follow_up > sent.sent_at);
  assert.equal((await tool("get_record", { type: "supplier", id: emailSup.id })).status, "contacted");
  const ov = await tool("get_overview", {});
  assert.ok(ov.actions_ready.some((x) => x.id === out.created[1]));
  assert.equal(ov.actions_waiting_reply, 1);
});

test("an unanswered message gets a follow-up drafted, at most twice", async () => {
  const AC = req_("../api/_lib/actions.js");
  const id = out.created[0];
  await tool("save_record", { type: "action", id, fields: { follow_up: "2020-01-01" } });
  assert.deepEqual(await AC.followUps("test"), [id]);
  let a = await tool("get_record", { type: "action", id });
  assert.equal(a.status, "ready");
  assert.equal(a.follow_ups, 1);
  assert.match(a.subject, /^Re: /);
  assert.match(a.message, /Previous message/);
  await tool("mark_action", { id, status: "sent" });
  await tool("save_record", { type: "action", id, fields: { follow_up: "2020-01-01" } });
  await AC.followUps("test");
  await tool("mark_action", { id, status: "sent" });
  await tool("save_record", { type: "action", id, fields: { follow_up: "2020-01-01" } });
  assert.deepEqual(await AC.followUps("test"), []);
  a = await tool("get_record", { type: "action", id });
  assert.equal(a.follow_ups, 2);
  assert.ok((a.message.match(/Previous message/g) || []).length === 1);
});

test("a reply is read into the supplier; a minimum order rejects it (owner's rule)", async () => {
  const r = await tool("record_reply", { id: out.created[0], reply: "Hi, MOQ 1, 4.2 USD + 3 USD shipping, 12 days.", answers: { moq: 1, per_order_dropship: "yes", unit_price_usd: 4.2, shipping_usd: 3, shipping_days: 12, branding: "maybe", summary_he: "מוכנים להזמנה בודדת." } });
  assert.equal(r.supplier_status, "quoted");
  const s = await tool("get_record", { type: "supplier", id: emailSup.id });
  assert.equal(s.unit_cost, 15.54);
  assert.equal(s.shipping_il, 11.1);
  assert.equal(s.shipping_days, 12);
  assert.match(s.notes, /הנחה/);
  assert.equal((await tool("get_record", { type: "action", id: out.created[0] })).status, "done");
  const r2 = await tool("record_reply", { id: out.created[1], reply: "MOQ is 100 pcs", answers: { moq: 100, per_order_dropship: "no", summary_he: "רק מ-100 יחידות." } });
  assert.equal(r2.supplier_status, "rejected");
  assert.match((await tool("get_record", { type: "supplier", id: formSup.id })).notes, /נפסל/);
});

test("a rejected outreach approval skips its drafts and saves the reason", async () => {
  const s2 = await tool("save_record", { type: "supplier", fields: { name: "Late Co", product: pd.id, url: "https://example.com/late", contact: "late@example.com" } });
  const o = await tool("prepare_outreach", { product: pd.id, suppliers: [s2.id] });
  await tool("decide_approval", { id: o.approval, decision: "rejected", note: "לא עכשיו" });
  assert.equal((await tool("get_record", { type: "action", id: o.created[0] })).status, "skipped");
});

test("an approval decides only its own actions, not ones that wait for another request", async () => {
  const get = (id) => tool("get_record", { type: "action", id });
  const draft = (title, approval) => tool("save_record", { type: "action", fields: { title, kind: "outreach", channel: "email", message: "x", status: "needs_approval", approval } });
  const ask = (title, related, kind = "money") => tool("save_record", { type: "approval", fields: { title, kind, recommendation: "לאשר", related } });
  const owner = await ask("בקשת הפנייה", "", "outreach");
  const other = await draft("של בקשה אחרת", owner.id), free = await draft("בלי בקשה");
  const app1 = await ask("דוגמה", `${other.id}, ${free.id}`);
  const own = await draft("של הבקשה", app1.id);
  await tool("save_record", { type: "approval", id: app1.id, fields: { related: `${other.id}, ${free.id}, ${own.id}` } });
  const d = await tool("decide_approval", { id: app1.id, decision: "approved" });
  assert.equal(d.actions, `${free.id}, ${own.id}`);
  assert.equal((await get(own.id)).status, "ready");
  assert.equal((await get(free.id)).status, "ready");
  assert.equal((await get(other.id)).status, "needs_approval");
  assert.equal((await get(other.id)).approval, owner.id, "still belongs to its own request");

  const own2 = await draft("של הבקשה הנדחית");
  const app2 = await ask("כפולה", `${other.id}, ${own2.id}`, "outreach");
  await tool("decide_approval", { id: app2.id, decision: "rejected", note: "כפול" });
  assert.equal((await get(own2.id)).status, "skipped");
  assert.equal((await get(other.id)).status, "needs_approval", "a rejection doesn't cancel it either");

  // sent back with a note is still open, so the owner keeps it; its own decision then works
  await tool("save_record", { type: "approval", id: owner.id, fields: { related: other.id } });
  await tool("decide_approval", { id: owner.id, decision: "changes", note: "לקצר" });
  const app3 = await ask("עוד אחת", other.id);
  await tool("decide_approval", { id: app3.id, decision: "approved" });
  assert.equal((await get(other.id)).status, "needs_approval");
  await tool("decide_approval", { id: owner.id, decision: "approved" });
  assert.equal((await get(other.id)).status, "ready");
});

test("an action whose old request was decided can be asked for again", async () => {
  const a = await tool("save_record", { type: "action", fields: { title: "פנייה חוזרת", kind: "outreach", channel: "email", message: "x", status: "needs_approval" } });
  const first = await tool("save_record", { type: "approval", fields: { title: "ראשונה", kind: "outreach", recommendation: "לשלוח", related: a.id } });
  await tool("save_record", { type: "action", id: a.id, fields: { approval: first.id } });
  await tool("decide_approval", { id: first.id, decision: "rejected", note: "לא עכשיו" });
  assert.equal((await tool("mark_action", { id: a.id, status: "ready" })).status, "needs_approval");
  const second = await tool("save_record", { type: "approval", fields: { title: "שנייה", kind: "outreach", recommendation: "לשלוח", related: a.id } });
  await tool("decide_approval", { id: second.id, decision: "approved" });
  const got = await tool("get_record", { type: "action", id: a.id });
  assert.equal(got.status, "ready");
  assert.equal(got.approval, second.id);
});

test("non-sending actions are ready at once and closing the last one closes its task", async () => {
  const t = await tool("save_record", { type: "task", fields: { title: "לפתוח חשבון בדיקה" } });
  const a = await tool("save_record", { type: "action", fields: { title: "הרשמה", kind: "signup", status: "ready", task: t.id, links: "דף | https://example.com", prefill: "מדינה: ישראל" } });
  assert.equal(a.status, "ready");
  const done = await tool("mark_action", { id: a.id, status: "done", note: "נפתח" });
  assert.equal(done.status, "done");
  assert.equal((await tool("get_record", { type: "task", id: t.id })).status, "done");
});

test("fetch_page refuses private addresses", async () => {
  const T = req_("../api/_lib/tools.js");
  for (const url of ["http://127.0.0.1:1/x", "http://localhost/", "file:///etc/passwd", "http://169.254.169.254/latest"]) {
    const r = await T.call({ via: "agent", by: "agent:x" }, "fetch_page", { url });
    assert.equal(r.ok, false, url);
  }
});

test("the opening data's prepared actions are well formed", async () => {
  const S = req_("../api/_lib/seed.js");
  const M = req_("../api/_lib/model.js");
  assert.equal(S.VERSION, 4);
  for (const it of S.V4) assert.equal(it.type, "competitor", "v4 holds competitors");
  for (const it of S.V3.filter((x) => x.type === "action")) {
    assert.ok(M.TYPES.action.fields.kind.options.includes(it.fields.kind), it.fields.title);
    for (const l of String(it.fields.links || "").split("\n").filter(Boolean)) assert.match(l, / \| https:\/\//, l);
    if (["outreach", "form"].includes(it.fields.kind)) assert.equal(it.fields.status, "needs_approval", it.fields.title);
    assert.doesNotMatch(JSON.stringify(it.fields), /natanyoad|password\s*:/i);
  }
});

test("seed V3 imports on a fresh store: links to missing tasks stay empty instead of failing", async () => {
  const { V3 } = req_("../api/_lib/seed.js");
  const M = req_("../api/_lib/model.js");
  const r = await M.importRecords(V3.map((it) => ({ ...it, optional_refs: true })), "import");
  assert.deepEqual(r.errors, []);
  const strict = await M.importRecords(V3.filter((it) => it.refs && it.refs.task).slice(0, 1), "import");
  assert.match(strict.errors[0].error, /no task titled/);
});
