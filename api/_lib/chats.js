// Store HQ · conversations with the in-app assistant.
// Each person has their own conversations (meta.user; older ones without it are the owner's), kept forever (no
// expiry) until they delete one:
//   chats            hash id → meta { id, user, title, titled, created, updated, model, effort, count, preview }
//   chat:<id>        the raw Messages API history, every response appended unchanged
//   chatui:<id>      what the screen shows: [{ role:"me", text, at, context? } | { role:"claude", text, steps, at, model, effort, error? }]
// Before this file chats lived a day under chat:<id> with no index; recover() adopts any of those still there.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");
const AG = require("./agents.js");

const MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5", note: "חכם ומאוזן. ברירת המחדל." },
  { id: "claude-fable-5-2", label: "Fable 5.2", note: "הכי חזק, למשימות קשות. יקר ואיטי יותר." },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "מהיר וזול יותר, טוב לרוב השאלות." },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "הכי מהיר וזול, לשאלות פשוטות." },
];
const EFFORTS = [
  { id: "low", label: "נמוך", note: "תשובה מהירה" },
  { id: "medium", label: "בינוני", note: "ברירת המחדל" },
  { id: "high", label: "גבוה", note: "חושב יותר" },
  { id: "xhigh", label: "גבוה מאוד", note: "לניתוחים עמוקים" },
  { id: "max", label: "מקסימלי", note: "הכי יסודי, הכי איטי" },
];
const DEFAULTS = { model: "claude-opus-5-5", effort: "medium" };
const okModel = (m) => (MODELS.some((x) => x.id === m) ? m : null);
const okEffort = (e) => (EFFORTS.some((x) => x.id === e) ? e : null);
const okId = (id) => /^[\w-]{8,64}$/.test(String(id || ""));
const now = () => new Date().toISOString();
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// For the list: plain words, no markdown or suggested next steps.
const plain = (s, n) => clip(String(s || "").split("\n").filter((l) => !l.trim().startsWith("→")).join(" ").replace(/[*_`#>|]+/g, "").replace(/\]\([^)]*\)/g, "]"), n);
const PENDING_MS = 6 * 60 * 1000;

// The screen context goes in front of the person's words ("[המסך ש… רואה…]…\n\n<text>"); show only the words.
function ownerWords(content) {
  if (typeof content !== "string") return null;
  if (!content.startsWith("[המסך ש")) return content;
  const i = content.indexOf("\n\n");
  return i >= 0 ? content.slice(i + 2) : "";
}

// Display items from a raw history (for chats saved before chatui existed).
function itemsFrom(messages) {
  const items = [];
  let cur = null;
  for (const m of messages || []) {
    if (m.role === "user") {
      const w = ownerWords(m.content);
      if (w === null) continue; // tool results
      cur = null;
      items.push({ role: "me", text: w });
    } else if (m.role === "assistant" && Array.isArray(m.content)) {
      if (!cur) { cur = { role: "claude", text: "", steps: [] }; items.push(cur); }
      const said = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (said) cur.text = said;
      for (const b of m.content) if (b.type === "tool_use" || b.type === "server_tool_use") cur.steps.push({ tool: b.name });
    }
  }
  return items;
}

async function index() { return (await S.hall("chats")) || {}; }

// Adopts chats from before this version (chat:<id> with a day's expiry): index them, drop the expiry.
async function recover() {
  const have = await index();
  const keys = await S.keys("chat:");
  let n = 0;
  for (const k of keys) {
    const id = k.slice("chat:".length);
    if (!okId(id) || have[id]) continue;
    const messages = await S.getJSON(k);
    if (!Array.isArray(messages) || !messages.length) continue;
    const items = itemsFrom(messages);
    const first = items.find((x) => x.role === "me");
    const at = now();
    await S.setJSON(k, messages); // no expiry from now on
    await S.setJSON(`chatui:${id}`, items);
    await S.hset("chats", id, {
      id, title: clip(first?.text || "שיחה ששוחזרה", 48), titled: false, recovered: true,
      created: at, updated: at, ...DEFAULTS, count: items.length, preview: plain(items[items.length - 1]?.text, 120),
    });
    n++;
  }
  return n;
}

// Once per deployment's data: runs on the first app open after this version ships.
async function ensureRecovered() {
  if (await S.hget("cfg", "chats_recovered")) return;
  await recover().catch((e) => console.error("chat recover:", e && e.message));
  await S.hset("cfg", "chats_recovered", now());
}

// who: the signed-in person ({ me }); a conversation is theirs alone.
const ownerOf = (meta) => meta.user || "owner";
const mine = (meta, who) => !!meta && (!who || ownerOf(meta) === who.me);
const notFound = () => Object.assign(new Error("אין שיחה כזו."), { status: 404 });

async function list(who) {
  await ensureRecovered();
  const rows = Object.values(await index()).filter((m) => mine(m, who));
  rows.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  return { chats: rows, models: MODELS, efforts: EFFORTS, defaults: DEFAULTS };
}

async function get(id, who) {
  if (!okId(id)) throw notFound();
  const meta = await S.hget("chats", id);
  if (!mine(meta, who)) throw notFound();
  const items = (await S.getJSON(`chatui:${id}`)) || [];
  // A turn that never finished (the function was cut off) stays visible, marked.
  for (const it of items) if (it.pending && Date.now() - Date.parse(it.at) > PENDING_MS) { it.pending = false; it.error = "התשובה לא הושלמה. אפשר לשאול שוב."; }
  return { meta, items };
}

async function create(o = {}, who) {
  const id = crypto.randomBytes(9).toString("base64url");
  const at = now();
  const meta = { id, user: who ? who.me : "owner", title: "שיחה חדשה", titled: false, created: at, updated: at, model: okModel(o.model) || DEFAULTS.model, effort: okEffort(o.effort) || DEFAULTS.effort, count: 0, preview: "" };
  await S.hset("chats", id, meta);
  await S.setJSON(`chat:${id}`, []);
  await S.setJSON(`chatui:${id}`, []);
  return meta;
}

async function update(id, o = {}, who) {
  const meta = await S.hget("chats", id);
  if (!mine(meta, who)) throw notFound();
  if (typeof o.title === "string" && o.title.trim()) { meta.title = clip(o.title, 60); meta.titled = true; }
  if (okModel(o.model)) meta.model = o.model;
  if (okEffort(o.effort)) meta.effort = o.effort;
  if (typeof o.pinned === "boolean") meta.pinned = o.pinned;
  await S.hset("chats", id, meta);
  return meta;
}

async function remove(id, who) {
  if (!okId(id)) return { ok: false };
  if (!mine(await S.hget("chats", id), who)) return { ok: false };
  await S.hdel("chats", id);
  await S.del(`chat:${id}`);
  await S.del(`chatui:${id}`);
  return { ok: true };
}

// A short Hebrew name from the first exchange, on the small model; the first words if that fails.
async function autoTitle(question, answer) {
  try {
    const r = await AG.anthropic().messages.create({
      model: "claude-haiku-5-5", max_tokens: 60, output_config: { effort: "low" },
      system: "You name conversations. Reply with only a short Hebrew title (2 to 5 words) for this conversation: no quotes, no period, no emoji.",
      messages: [{ role: "user", content: `שאלה: ${clip(question, 600)}\n\nתשובה: ${clip(answer, 600)}` }],
    });
    const t = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join(" ").replace(/["״׳'.]/g, "").trim();
    if (t) return clip(t, 48);
  } catch (e) { console.error("chat title:", e && e.message); }
  return clip(question, 40);
}

const system = (who) => `You are the personal assistant of ${who && who.name ? who.name : "the owner"} inside Store HQ, always at hand on every screen. ${who && who.admin === false ? "They are a team member (not an admin): they can't decide approvals, delete records or install agents." : "They are an admin, with the owner's full rights."} Answer briefly in Hebrew.
- Act for them: when they ask, do it with the tools (save or update records, score, run an agent with a note, open an approval request) and say what you changed with record ids. Don't change records they didn't ask about.
- Be proactive: end every answer with up to 3 next steps you suggest, each on its own line starting with "→ ", short and concrete (e.g. "→ להריץ את צייד הספקים על PD-001"). They can tap one to ask you to do it.
- Money, publishing, legal and brand decisions stay with the owner and admins: propose them as approval requests.`;

// id/text/steps too, for a screen still running the previous version.
const out = (meta, item, mine) => ({ meta, item, mine, id: meta.id, text: item.text || item.error || "", steps: item.steps || [] });

// One turn. No id → a new conversation. Returns { meta, item } (item = the answer as shown).
async function send(o = {}, who) {
  const text = String(o.text || "").slice(0, 20000).trim();
  if (!text) throw Object.assign(new Error("ההודעה ריקה."), { status: 400 });
  let meta = okId(o.id) ? await S.hget("chats", o.id) : null;
  if (!meta && okId(o.id) && (await S.getJSON(`chat:${o.id}`))) { await recover(); meta = await S.hget("chats", o.id); } // an old screen still open
  if (meta && !mine(meta, who)) throw notFound();
  if (!meta) meta = await create(o, who);
  const id = meta.id;
  if (okModel(o.model)) meta.model = o.model;
  if (okEffort(o.effort)) meta.effort = o.effort;
  const lock = `lock:chat:${id}`;
  if (!(await S.claim(lock, { at: Date.now() }, 330))) throw Object.assign(new Error("השיחה הזו עוד באמצע תשובה. חכה רגע או פתח שיחה חדשה."), { status: 409, code: "busy" });
  try {
    const messages = (await S.getJSON(`chat:${id}`)) || [];
    const items = (await S.getJSON(`chatui:${id}`)) || [];
    const ctxText = await AG.screenContext(o.context, who && who.name);
    const ctxLabel = o.context && typeof o.context === "object" && o.context.label ? clip(o.context.label, 60) : null;
    const mine = { role: "me", text, at: now(), ...(ctxLabel ? { context: ctxLabel } : {}) };
    const wait = { role: "claude", text: "", at: now(), pending: true, model: meta.model, effort: meta.effort };
    items.push(mine, wait);
    meta.updated = now(); meta.count = items.length - 1; meta.preview = clip(text, 120);
    await S.setJSON(`chatui:${id}`, items);
    await S.hset("chats", id, meta);

    const before = messages.length;
    messages.push({ role: "user", content: `${ctxText ? `${ctxText}\n\n` : ""}${text}` });
    let r;
    try {
      const sys = await AG.systemPrompt(system(who));
      r = await AG.loop({ messages, system: sys, ctx: { via: "app", by: "claude", name: who && who.name, admin: who ? who.admin : true }, web: true, budgetMs: 230000, model: meta.model, effort: meta.effort });
    } catch (e) {
      messages.length = before; // the history stays valid for the next question
      const msg = String(e && e.message ? e.message : e).slice(0, 300);
      Object.assign(wait, { pending: false, error: `לא הצלחתי לענות: ${msg}`, at: now() });
      await S.setJSON(`chatui:${id}`, items);
      meta.updated = now(); meta.count = items.length;
      await S.hset("chats", id, meta);
      return out(meta, wait, mine);
    }
    // A turn that stopped in the middle of tool use can't be continued as is: keep what was said, close it cleanly.
    const last = messages[messages.length - 1];
    if (r.stop === "refusal") messages.length = before;
    else if (last && last.role === "user" && Array.isArray(last.content)) {
      messages.push({ role: "assistant", content: [{ type: "text", text: r.text || "(נעצרתי באמצע: נגמר הזמן)" }] });
    }
    await S.setJSON(`chat:${id}`, messages);
    Object.assign(wait, { pending: false, text: r.text || (r.stop === "time_budget" ? "נגמר לי הזמן לתשובה הזו. כתוב \"המשך\" ואמשיך." : ""), steps: r.steps.slice(0, 60), at: now(), stop: r.stop });
    if (!meta.titled) { meta.title = await autoTitle(text, r.text); meta.titled = true; }
    meta.updated = now(); meta.count = items.length; meta.preview = plain(r.text || text, 120);
    await S.setJSON(`chatui:${id}`, items);
    await S.hset("chats", id, meta);
    return out(meta, wait, mine);
  } finally {
    await S.del(lock);
  }
}

module.exports = { MODELS, EFFORTS, DEFAULTS, ensureRecovered, list, get, create, update, remove, send, recover, itemsFrom };
