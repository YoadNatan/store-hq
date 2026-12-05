// Store HQ · notifications: one place that decides who hears about what, and how.
//
// emit(kind, { title, body, url, tag, ref, by, users? }) writes the event into each recipient's in-app feed and sends
// a phone notification (push.js) to their devices, both according to their own settings:
//   notif:<user>       the feed, newest first: [{ id, kind, title, body, url, tag, ref, at, read }] (the last 150)
//   notifprefs:<user>  { kinds: { <kind>: { inapp, push } }, quiet: { on, from, to } }  (hours in Israel time)
// An unread item with the same tag is replaced, not repeated (an approval revised twice is one line). The one who
// caused an event (by) doesn't hear about it. Quiet hours hold back the phone only; the feed still gets everything.
// Emitting never fails the action that caused it.
//
// Where events come from: model.save (approvals, orders, supplier replies, a task someone else gave you),
// agents.runAgent (results, failures), chats.js (an answer that finished while you were away), and digest() from the
// clock (tasks due today or late, once a day).
"use strict";
const crypto = require("crypto");
const S = require("./store.js");

const KINDS = {
  approval: { label: "בקשות אישור", note: "בקשה חדשה או מתוקנת שמחכה להחלטה, והחלטות של מנהלים אחרים", inapp: true, push: true, admins: true },
  supplier_reply: { label: "ספקים", note: "ספק ענה לפנייה או שינה מצב (הצעת מחיר, סירוב), ותזכורות מוכנות לשליחה", inapp: true, push: true },
  order: { label: "הזמנות", note: "הזמנה חדשה, הזמנה עם בעיה או שבוטלה", inapp: true, push: true },
  agent_failed: { label: "סוכן נכשל", note: "ריצה מתוזמנת שנכשלה או נעצרה", inapp: true, push: true },
  agent_result: { label: "תוצאות סוכנים", note: "סוכן סיים ריצה, עם השורה החשובה מהסיכום", inapp: true, push: false },
  assistant: { label: "העוזר סיים", note: "תשובה ארוכה שהסתיימה כשהאפליקציה הייתה סגורה", inapp: true, push: true },
  competitor: { label: "מתחרים", note: "מוצר חדש או שינוי מחיר אצל מתחרה במעקב", inapp: true, push: false },
  research: { label: "מחקר", note: "הרצת מחקר (Trends, ביקורות, TikTok, מודעות, תנועה) הסתיימה, עם השורה החשובה", inapp: true, push: false },
  task: { label: "משימות", note: "סיכום בוקר של משימות להיום ובאיחור, ומשימה שמישהו אחר פתח", inapp: true, push: false },
};
const KEEP = 150;
const now = () => new Date().toISOString();
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const israelHour = (d) => Number(new Date(d || Date.now()).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" })) % 24;

async function prefs(user) {
  const p = (await S.getJSON(`notifprefs:${user}`)) || {};
  const kinds = {};
  for (const [k, d] of Object.entries(KINDS)) kinds[k] = { inapp: d.inapp, push: d.push, ...((p.kinds || {})[k] || {}) };
  return { kinds, quiet: { on: false, from: 22, to: 7, ...(p.quiet || {}) } };
}
async function setPrefs(user, o = {}) {
  const cur = await prefs(user);
  for (const [k, v] of Object.entries(o.kinds || {})) {
    if (!KINDS[k] || !v || typeof v !== "object") continue;
    for (const ch of ["inapp", "push"]) if (typeof v[ch] === "boolean") cur.kinds[k][ch] = v[ch];
  }
  if (o.quiet && typeof o.quiet === "object") {
    if (typeof o.quiet.on === "boolean") cur.quiet.on = o.quiet.on;
    for (const h of ["from", "to"]) if (Number.isInteger(o.quiet[h]) && o.quiet[h] >= 0 && o.quiet[h] < 24) cur.quiet[h] = o.quiet[h];
  }
  await S.setJSON(`notifprefs:${user}`, cur);
  return cur;
}
const quietNow = (q, d) => {
  if (!q || !q.on) return false;
  const h = israelHour(d);
  return q.from <= q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
};

async function feed(user) { return (await S.getJSON(`notif:${user}`)) || []; }
async function list(user, limit) {
  const items = await feed(user);
  return { items: items.slice(0, limit || 80), unread: items.filter((x) => !x.read).length, kinds: Object.fromEntries(Object.entries(KINDS).map(([k, d]) => [k, { label: d.label, note: d.note }])) };
}
async function unread(user) { return (await feed(user)).filter((x) => !x.read).length; }
// ids: the ones to mark; all: everything; read false: back to unread.
async function mark(user, o = {}) {
  const items = await feed(user);
  const ids = new Set(Array.isArray(o.ids) ? o.ids.map(String) : []);
  const to = o.read !== false;
  let n = 0;
  for (const x of items) if ((o.all || ids.has(x.id)) && x.read !== to) { x.read = to; n++; }
  if (n) await S.setJSON(`notif:${user}`, items);
  return { changed: n, unread: items.filter((x) => !x.read).length };
}
async function clear(user) { await S.setJSON(`notif:${user}`, (await feed(user)).filter((x) => !x.read)); return { ok: true }; }

// Who hears about a kind: approvals go to the people who decide them (owner and admins), the rest to everyone.
async function recipients(kind, o) {
  const U = require("./users.js");
  let people = (await U.list()).filter((u) => !u.disabled);
  if (KINDS[kind].admins) people = people.filter((u) => u.owner || u.role === "admin");
  if (Array.isArray(o.users)) people = people.filter((u) => o.users.includes(u.id));
  return people.map((u) => u.id).filter((id) => id !== o.by);
}

async function emit(kind, o = {}) {
  try {
    if (!KINDS[kind]) throw new Error(`unknown kind ${kind}`);
    const item = { id: crypto.randomBytes(6).toString("base64url"), kind, title: clip(o.title, 120), body: clip(o.body, 300), url: String(o.url || "/#inbox"), tag: o.tag ? String(o.tag).slice(0, 60) : null, ref: o.ref || null, at: now(), read: false };
    const users = await recipients(kind, o);
    const P = require("./push.js");
    let pushed = 0;
    await Promise.all(users.map(async (u) => {
      const p = await prefs(u);
      const want = p.kinds[kind];
      let count = null;
      if (want.inapp) {
        const items = (await feed(u)).filter((x) => !(item.tag && x.tag === item.tag && !x.read));
        items.unshift({ ...item });
        await S.setJSON(`notif:${u}`, items.slice(0, KEEP));
        count = items.filter((x) => !x.read).length;
      }
      if (want.push && !quietNow(p.quiet)) {
        const r = await P.notify({ title: item.title, body: item.body, url: item.url, tag: item.tag || item.id, kind, badge: count }, u);
        pushed += r.sent || 0;
      }
    }));
    return { users: users.length, pushed };
  } catch (e) {
    console.error("notify:", e && e.message);
    return { users: 0, error: true };
  }
}

// From model.save: what in a change is worth telling people about.
const ORDER_BAD = ["issue", "cancelled"];
async function onSave(type, r, existing, by) {
  if (type === "approval" && r.status === "pending" && (!existing || existing.status !== "pending")) {
    return emit("approval", { title: existing ? "בקשה תוקנה וממתינה לך" : "בקשה חדשה ממתינה לאישורך", body: `${r.title}${r.cost != null ? ` · ${r.cost} ₪` : ""}`, url: `/#approval/${r.id}`, tag: r.id, ref: r.id, by });
  }
  if (type === "order") {
    if (!existing) return emit("order", { title: `הזמנה חדשה ${r.number ? `#${String(r.number).replace(/^#/, "")}` : r.id}`, body: [r.total != null ? `${r.total} ₪` : null, r.city || null].filter(Boolean).join(" · ") || "נכנסה הזמנה", url: `/#order/${r.id}`, tag: "orders-new", ref: r.id, by });
    if (ORDER_BAD.includes(r.status) && existing.status !== r.status) return emit("order", { title: r.status === "issue" ? `בעיה בהזמנה ${r.number || r.id}` : `הזמנה ${r.number || r.id} בוטלה`, body: r.issue || "", url: `/#order/${r.id}`, tag: r.id, ref: r.id, by });
  }
  // A reply from a supplier: the outreach action got its reply, or the supplier moved past "contacted".
  if (type === "action" && r.reply && (!existing || !existing.reply)) {
    return emit("supplier_reply", { title: `התקבלה תשובה: ${clip(r.title, 60)}`, body: clip(r.reply, 200), url: `/#action/${r.id}`, tag: r.id, ref: r.id, by });
  }
  if (type === "supplier" && existing && existing.status === "contacted" && ["quoted", "rejected", "sample", "chosen"].includes(r.status)) {
    const word = { quoted: "שלח הצעת מחיר", rejected: "נפסל", sample: "דוגמה בדרך", chosen: "נבחר" }[r.status];
    return emit("supplier_reply", { title: `${r.name}: ${word}`, body: [r.unit_cost != null ? `יחידה ${r.unit_cost}` : null, r.moq != null ? `מינימום ${r.moq}` : null, r.notes ? clip(r.notes, 140) : null].filter(Boolean).join(" · "), url: `/#supplier/${r.id}`, tag: r.id, ref: r.id, by });
  }
  // A task a teammate opened (not agents' chores, Claude's notes or an import): the others hear about it.
  if (type === "task" && !existing && /^(owner$|u_)/.test(String(by || ""))) {
    return emit("task", { title: "משימה חדשה", body: r.title, url: `/#task/${r.id}`, tag: r.id, ref: r.id, by });
  }
  return null;
}

// From agents.runAgent.
function firstLine(text) {
  const t = String(text || "").replace(/\*\*/g, "").replace(/^#+\s*/gm, "");
  const m = /סיכום (?:ה)?ריצה:?\s*([\s\S]+)$/.exec(t);
  return clip((m ? m[1] : t).split("\n").find((l) => l.trim() && !l.trim().startsWith("→")) || "", 220);
}
async function onRun(agent, run, trigger) {
  const failed = run.status === "failed" || /^stopped/.test(String(run.status || ""));
  if (failed) {
    if (trigger !== "schedule") return null; // a person who started it is looking at the result
    return emit("agent_failed", { title: `הסוכן "${agent.name}" ${run.status === "failed" ? "נכשל" : "נעצר באמצע"}`, body: clip(run.summary, 200), url: `/#run/${run.id}`, tag: `run-${agent.id}`, ref: run.id });
  }
  if (run.status !== "done") return null;
  return emit("agent_result", { title: `${agent.name} סיים`, body: firstLine(run.summary), url: `/#run/${run.id}`, tag: `run-${agent.id}`, ref: run.id });
}

// Once a day from the clock, after 07:00 Israel time: tasks due today and late.
async function digest() {
  const M = require("./model.js");
  const d = new Date();
  if (israelHour(d) < 7) return null;
  const day = d.toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  if (!(await S.claim(`lock:digest:${day}`, 1, 36 * 3600))) return null;
  const open = (await M.list("task")).filter((t) => t.status !== "done" && t.due);
  const late = open.filter((t) => t.due < day), today = open.filter((t) => t.due === day);
  if (!late.length && !today.length) return null;
  const parts = [today.length ? `${today.length} להיום` : null, late.length ? `${late.length} באיחור` : null].filter(Boolean).join(", ");
  return emit("task", { title: `משימות: ${parts}`, body: [...late, ...today].slice(0, 4).map((t) => t.title).join(" · "), url: "/#task", tag: `digest-${day}` });
}

module.exports = { KINDS, emit, onSave, onRun, digest, list, unread, mark, clear, prefs, setPrefs, quietNow };
