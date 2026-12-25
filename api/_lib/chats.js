// Store HQ · conversations with the in-app assistant.
// Each person has their own conversations (meta.user; older ones without it are the owner's), kept forever (no
// expiry) until they delete one:
//   chats            hash id → meta { id, user, title, titled, created, updated, model, effort, count, preview }
//   chat:<id>        the raw Messages API history, every response appended unchanged
//   chatui:<id>      what the screen shows: [{ role:"me", text, at, context?, files? } | { role:"claude", text, steps, tools,
//                    at, model, effort, error?, pending?, awaiting? (actions waiting for a yes), decided? }]
//   chatwait:<id>    tool calls waiting for the person's yes, with the results already in hand
//   chatfile:<fid>   an attached file (base64), the person's own; chatprefs:<user> { confirm }
// A turn streams (api/app.js op chat_stream): text as it's written, the tools it uses, and a card for every change
// that needs a yes before it runs.
// Before this file chats lived a day under chat:<id> with no index; recover() adopts any of those still there.
"use strict";
const crypto = require("crypto");
const S = require("./store.js");
const AG = require("./agents.js");
const M = require("./model.js");
const T = require("./tools.js");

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
  return { chats: rows, models: MODELS, efforts: EFFORTS, defaults: DEFAULTS, confirm_modes: CONFIRM_MODES, prefs: await chatPrefs(who ? who.me : "owner") };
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
  const meta = await S.hget("chats", id);
  for (const fid of (meta && meta.files) || []) await S.del(`chatfile:${fid}`);
  await S.hdel("chats", id);
  await S.del(`chatwait:${id}`);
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

// ---------- what the assistant knows each turn ----------
// The business at a glance (fresh each turn, beside the standing rules and learnings from agents.systemPrompt): what
// waits for decisions, what's late, what just happened, and what this person was notified about.
async function businessBrief(who) {
  const NT = require("./notify.js");
  const [approvals, tasks, runs, notes] = await Promise.all([
    M.list("approval").catch(() => []), M.list("task").catch(() => []), M.list("run", null, 6).catch(() => []),
    who ? NT.list(who.me, 6).catch(() => ({ items: [] })) : { items: [] },
  ]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const pending = approvals.filter((a) => a.status === "pending").map((a) => `${a.id} ${clip(a.title, 80)}${a.cost != null ? ` (${a.cost}₪)` : ""}`);
  const due = tasks.filter((t) => t.status !== "done" && t.due && t.due <= today).map((t) => `${t.id} ${clip(t.title, 70)} (${t.due < today ? "late" : "today"})`);
  const unread = (notes.items || []).filter((x) => !x.read).map((x) => clip(x.title, 80));
  return [
    pending.length ? `Approvals waiting: ${pending.slice(0, 8).join("; ")}` : "No approvals waiting.",
    due.length ? `Tasks due or late: ${due.slice(0, 8).join("; ")}` : "No tasks due today.",
    runs.length ? `Latest agent runs: ${runs.map((r) => `${r.id} ${r.agent} ${r.status}`).join("; ")}` : "",
    unread.length ? `Their unread notifications: ${unread.join("; ")}` : "",
  ].filter(Boolean).join("\n");
}

// What the person is looking at: a record (with what links to it), or a list (with what's on it).
async function screenContext(context, who) {
  const n = (who && who.name) || "הבעלים";
  const c = context && typeof context === "object" ? context : {};
  if (c.type && c.id && M.TYPES[c.type]) {
    const rec = await M.get(c.type, c.id).catch(() => null);
    if (!rec) return "";
    const rel = await M.related(c.type, c.id).catch(() => ({}));
    const brief = Object.fromEntries(Object.entries(rel).map(([t, rows]) => [t, (rows || []).slice(0, 15).map((r) => `${r.id} ${AG.short(r.title, 80)}`)]));
    return `[המסך ש${n} רואה עכשיו: ${c.type} ${c.id}. "זה"/"המוצר הזה" = הרשומה הזו.]\n${AG.short(JSON.stringify(rec), 6000)}\n[קשור אליה: ${AG.short(JSON.stringify(brief), 2500)}]`;
  }
  const view = String(c.view || "").slice(0, 40);
  if (view && M.TYPES[view]) {
    const filter = c.filter && typeof c.filter === "string" ? c.filter.slice(0, 40) : "";
    const rows = await M.list(view).catch(() => []);
    const T = M.TYPES[view];
    const shown = rows.slice(0, 25).map((r) => `${r.id} ${AG.short(M.titleOf(view, r), 70)}${r.status ? ` [${r.status}]` : r.stage ? ` [${r.stage}]` : ""}`);
    return `[המסך ש${n} רואה: רשימת ${T.label} (${rows.length})${filter ? `, מסונן: ${filter}` : ""}. "אלה"/"הרשימה" = הרשומות האלה.]\n${shown.join("\n")}`;
  }
  return view ? `[המסך ש${n} רואה: ${view}]` : "";
}

// ---------- actions that wait for a yes ----------
// Each person picks (chatprefs:<user> confirm): "writes" (every change waits for a tap, the default), "important"
// (only deleting, outside services, agents, decisions, bulk imports), or "none". Reading never waits.
const CONFIRM_MODES = [
  { id: "writes", label: "כל שינוי", note: "כל שמירה, עדכון או הפעלה מחכה לאישור שלך בשיחה." },
  { id: "important", label: "רק פעולות כבדות", note: "שמירות ועדכונים רגילים קורים מיד; מחיקה, הפעלת סוכן, החלטות, ייבוא ושירותים חיצוניים מחכים לאישור." },
  { id: "none", label: "בלי אישור", note: "העוזר פועל מיד ומדווח מה שינה." },
];
const HEAVY = /^(delete_record|run_agent|decide_approval|install_agent|install_all_agents|set_auto_runs|import_records|recalibrate_scoring|prepare_outreach|mark_action|shopify_|research_apify|research_run|sync_shopify_orders)/;
async function chatPrefs(user) { return { confirm: "writes", ...((await S.getJSON(`chatprefs:${user}`)) || {}) }; }
async function setChatPrefs(user, o = {}) {
  const cur = await chatPrefs(user);
  if (CONFIRM_MODES.some((m) => m.id === o.confirm)) cur.confirm = o.confirm;
  await S.setJSON(`chatprefs:${user}`, cur);
  return cur;
}
function needsYes(name, mode) {
  const t = T.get(name);
  if (!t || t.scope === "read" || mode === "none") return false;
  return mode === "writes" || HEAVY.test(name) || t.scope === "delete" || t.scope === "external";
}

// A tool call in words, for the confirmation card: what it does, and for an update the fields old → new.
const TOOL_WORDS = {
  save_record: "שמירה", import_records: "ייבוא", delete_record: "מחיקה", decide_approval: "החלטה על בקשה", score_product: "ניקוד מוצר",
  run_agent: "הפעלת סוכן", install_agent: "הוספת סוכן", install_all_agents: "הוספת כל הסוכנים", set_auto_runs: "הפעלה או כיבוי של הריצות האוטומטיות", recalibrate_scoring: "כיול מודל הניקוד",
  research_apify: "מחקר ב-Apify (בתשלום)", research_run: "הרצת מחקר (בתשלום)", sync_shopify_orders: "סנכרון הזמנות", shopify_push_product: "שליחה לשופיפיי כטיוטה",
  shopify_publish_product: "פרסום מוצר בשופיפיי", shopify_setup_store: "הקמת החנות", shopify_connect: "חיבור חנות",
  prepare_outreach: "הכנת פניות לספקים", mark_action: "סימון פעולה", record_reply: "רישום תשובת ספק",
};
const showVal = (v) => (v == null || v === "" ? "—" : typeof v === "object" ? AG.short(JSON.stringify(v), 160) : clip(String(v), 160));
async function describeCall(b) {
  const a = b.input || {};
  const t = T.get(b.name);
  const out = { id: b.id, tool: b.name, title: TOOL_WORDS[b.name] || (t && t.title) || b.name, lines: [], heavy: HEAVY.test(b.name) || (t && t.scope !== "write") };
  if (b.name === "save_record" && a.type && M.TYPES[a.type]) {
    const TT = M.TYPES[a.type];
    const F = TT.fields;
    const cur = a.id ? await M.get(a.type, a.id).catch(() => null) : null;
    out.title = a.id ? `עדכון ${TT.one} ${a.id}` : `${TT.one} חדש/ה`;
    out.subject = cur ? clip(M.titleOf(a.type, cur), 90) : clip((a.fields || {})[TT.list[0]], 90);
    out.ref = a.id ? { type: a.type, id: a.id } : null;
    for (const [k, v] of Object.entries(a.fields || {})) {
      if (cur && JSON.stringify(cur[k]) === JSON.stringify(v)) continue;
      out.lines.push({ k, label: (F[k] && F[k].label) || k, from: cur ? showVal(cur[k]) : null, to: showVal(v), ...(F[k] && F[k].options ? { opt: true } : {}) });
    }
  } else if (b.name === "delete_record") {
    const cur = a.type && M.TYPES[a.type] ? await M.get(a.type, a.id).catch(() => null) : null;
    out.title = `מחיקת ${a.type && M.TYPES[a.type] ? M.TYPES[a.type].one : a.type} ${a.id}`; out.subject = cur ? clip(M.titleOf(a.type, cur), 90) : ""; out.heavy = true;
  } else if (b.name === "decide_approval") {
    const cur = await M.get("approval", a.id).catch(() => null);
    out.title = `${{ approved: "אישור", rejected: "דחייה", changes: "החזרה לתיקון" }[a.decision] || a.decision} של ${a.id}`; out.subject = cur ? clip(cur.title, 90) : "";
    if (a.note) out.lines.push({ k: "note", label: "הערה", to: showVal(a.note) });
  } else if (b.name === "import_records") {
    const items = Array.isArray(a.items) ? a.items : [];
    out.title = `ייבוא ${items.length} רשומות`;
    for (const it of items.slice(0, 8)) out.lines.push({ k: it.type, label: (M.TYPES[it.type] || {}).one || it.type, to: showVal((it.fields || {})[(M.TYPES[it.type] || { list: [] }).list[0]]) });
  } else {
    for (const [k, v] of Object.entries(a).slice(0, 8)) out.lines.push({ k, label: k, to: showVal(v) });
  }
  return out;
}

// ---------- the turn ----------
const system = (who, mode) => `You are the personal assistant of ${who && who.name ? who.name : "the owner"} inside Store HQ, always at hand on every screen, on their phone or computer. ${who && who.admin === false ? "They are a team member (not an admin): they can't decide approvals, delete records or install agents." : "They are an admin, with the owner's full rights."} Answer in Hebrew, short and concrete (phone screen): the answer first, then only what they need. Markdown is fine (bold, short lists, small tables).
- Act for them: when they ask, do it with the tools (save or update records, score, run an agent with a note, open an approval request, prepare outreach) and say what you changed with record ids. Don't change records they didn't ask about.
- ${mode === "none" ? "Your changes run at once." : `Changes${mode === "important" ? " that are heavy (deleting, agents, decisions, imports, outside services)" : ""} are shown to them as a card to approve before they run: call the tool directly with exactly what you propose instead of asking "should I?" in text. If they decline, a tool result says so: don't retry it, ask what to change.`}
- Attachments (photos, screenshots, PDFs) are theirs: read them carefully. Never store a competitor's wording or images from them, only abstract structure.
- Be proactive: notice what needs them (approvals waiting, late tasks, failures) when it's relevant to the question. End every answer with up to 3 next steps you suggest, each on its own line starting with "→ ", short and concrete (e.g. "→ להריץ את צייד הספקים על PD-001"). They can tap one to ask you to do it.
- Money, publishing, legal and brand decisions stay with the owner and admins: propose them as approval requests.
- Never ask them to type search keywords, product links or domains for research: you and the chief manager agent ("המנהל הראשי") choose them. For research, read research_ideas (gaps, links already found, what already ran) and the web, pick the inputs yourself and run research_run; for broader work ("let the manager handle it"), run the chief with run_agent and a note. Say which inputs you chose and why.`;

// Files: uploaded first (chat_upload), then named in the turn. Stored apart from the history (chatfile:<fid>), the
// history keeps a marker block, and the request gets the last FILES_SENT files' bytes back (older ones become a line
// of text), so a long chat with photos stays within the store's value size.
const FILE_TYPES = { "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/gif": "image", "application/pdf": "document", "text/plain": "text", "text/csv": "text", "text/markdown": "text" };
const FILE_MAX = 900 * 1000; // base64 characters (the request body is capped at 1 MB)
const FILES_SENT = 8;
async function upload(o = {}, who) {
  const type = String(o.type || "").toLowerCase();
  const data = String(o.data || "").replace(/^data:[^,]*,/, "");
  if (!FILE_TYPES[type]) throw Object.assign(new Error("אפשר לצרף תמונות (JPG, PNG, WebP), PDF או קובצי טקסט."), { status: 400 });
  if (!data || data.length > FILE_MAX || !/^[A-Za-z0-9+/=]+$/.test(data)) throw Object.assign(new Error("הקובץ גדול מדי (עד כ-650KB). תמונות מוקטנות לבד; PDF גדול אפשר לפצל."), { status: 400 });
  const fid = crypto.randomBytes(9).toString("base64url");
  const f = { fid, user: who ? who.me : "owner", name: clip(o.name || "קובץ", 80), type, size: Math.round(data.length * 0.75), at: now() };
  await S.setJSON(`chatfile:${fid}`, { ...f, data });
  return f;
}
async function file(fid, who) {
  if (!okId(fid)) return null;
  const f = await S.getJSON(`chatfile:${fid}`);
  if (!f || (who && f.user !== who.me)) return null;
  return f;
}
async function hydrate(messages) {
  const refs = [];
  messages.forEach((m, i) => { if (m.role === "user" && Array.isArray(m.content)) m.content.forEach((b, j) => { if (b && b.type === "shq_file") refs.push([i, j]); }); });
  const send = new Set(refs.slice(-FILES_SENT).map(([i, j]) => `${i}:${j}`));
  const out = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "user" || !Array.isArray(m.content) || !m.content.some((b) => b && b.type === "shq_file")) { out.push(m); continue; }
    const content = [];
    for (let j = 0; j < m.content.length; j++) {
      const b = m.content[j];
      if (!b || b.type !== "shq_file") { content.push(b); continue; }
      const f = send.has(`${i}:${j}`) ? await S.getJSON(`chatfile:${b.fid}`) : null;
      if (!f) { content.push({ type: "text", text: `[קובץ שצורף קודם בשיחה: ${b.name}]` }); continue; }
      const kind = FILE_TYPES[f.type];
      if (kind === "image") content.push({ type: "image", source: { type: "base64", media_type: f.type, data: f.data } });
      else if (kind === "document") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: f.name });
      else content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: Buffer.from(f.data, "base64").toString("utf8").slice(0, 200000) }, title: f.name });
    }
    out.push({ ...m, content });
  }
  return out;
}

// One run of the model loop over a chat's history, streaming what happens to `emit`:
//   { t:"status", s:"thinking"|"writing"|"tool" } { t:"text", d } { t:"tool", name, label } { t:"tool_done", name, ok }
// Stops for approval when a call needs a yes (returns { awaiting: [calls], done: [results] }), when asked to stop
// (stop:chat:<id>), or at the time budget. Every response is appended to `messages` unchanged.
const NO_FALLBACK = new Set(["claude-haiku-5-5"]);
const TOOL_LABEL = { web_search: "מחפש ברשת", web_fetch: "קורא דף", get_overview: "מסתכל על התמונה הכללית", list_records: "קורא רשומות", get_record: "פותח רשומה", search: "מחפש במערכת", list_approvals: "בודק אישורים", get_learnings: "קורא לקחים", unit_economics: "מחשב כלכלת יחידה", fetch_page: "קורא דף", list_agent_runs: "בודק ריצות" };
async function streamLoop({ id, messages, system: sys, ctx, model, effort, mode, emit, budgetMs }) {
  const c = AG.anthropic();
  const tools = [...T.claudeList(ctx), { type: "web_search_20260318", name: "web_search", max_uses: 6 }, { type: "web_fetch_20260318", name: "web_fetch", max_uses: 8, max_content_tokens: 30000 }];
  const t0 = Date.now();
  const steps = [];
  let text = "", stop = "", container, stripped = false;
  const firstNew = messages.length - 1;
  for (let i = 0; i < 24; i++) {
    if (Date.now() - t0 > budgetMs) { stop = "time_budget"; break; }
    if (await S.getJSON(`stop:chat:${id}`)) { stop = "stopped"; break; }
    const req = {
      model, max_tokens: 32000, system: sys, tools, messages: await hydrate(messages),
      thinking: { type: "adaptive" }, output_config: { effort },
      ...(NO_FALLBACK.has(model) ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }),
      ...(container ? { container } : {}),
    };
    let res, said = "", aborted = false;
    emit({ t: "status", s: "thinking" });
    try {
      const stream = c.beta.messages.stream(req);
      // A stop request reaches a running answer within a couple of seconds.
      const watch = setInterval(async () => { if (await S.getJSON(`stop:chat:${id}`).catch(() => null)) { aborted = true; stream.abort(); } }, 2000);
      try {
        for await (const ev of stream) {
          if (ev.type === "content_block_start") {
            const b = ev.content_block;
            if (b.type === "text") { if (said || text) { said += "\n\n"; emit({ t: "text", d: "\n\n" }); } emit({ t: "status", s: "writing" }); }
            if (b.type === "tool_use" || b.type === "server_tool_use") emit({ t: "tool", name: b.name, label: TOOL_LABEL[b.name] || TOOL_WORDS[b.name] || b.name });
          } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") { said += ev.delta.text; emit({ t: "text", d: ev.delta.text }); }
        }
        res = await stream.finalMessage();
      } finally { clearInterval(watch); }
    } catch (e) {
      if (aborted) { stop = "stopped"; text = [text, said].filter(Boolean).join("\n\n"); break; }
      if (stripped || e?.status !== 400 || !/thinking|signature/i.test(String(e?.message))) throw e;
      stripped = true;
      for (let k = 0; k < firstNew; k++) { const m = messages[k]; if (m.role === "assistant" && Array.isArray(m.content)) m.content = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking"); }
      i--; continue;
    }
    if (res.container?.id) container = res.container.id;
    stop = res.stop_reason;
    if (stop === "refusal") { text = "הבקשה נדחתה על ידי מסנני הבטיחות."; break; }
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) if (b.type === "server_tool_use") steps.push({ tool: b.name, input: AG.short(b.input, 200) });
    const all = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (all) text = text && i > 0 ? `${text}\n\n${all}` : all;
    if (stop === "pause_turn") continue;
    if (stop !== "tool_use") break;
    const calls = res.content.filter((b) => b.type === "tool_use");
    const now_ = calls.filter((b) => !needsYes(b.name, mode));
    const later = calls.filter((b) => needsYes(b.name, mode));
    const done = await Promise.all(now_.map((b) => runCall(ctx, b, steps, emit)));
    if (later.length) return { text, steps, stop: "awaiting", awaiting: await Promise.all(later.map(describeCall)), done, calls };
    messages.push({ role: "user", content: done });
  }
  return { text, steps, stop };
}
async function runCall(ctx, b, steps, emit) {
  const r = await T.call(ctx, b.name, b.input);
  steps.push({ tool: b.name, input: AG.short(b.input, 200), ok: r.ok, result: AG.short(r.ok ? r.result : r.error, 200) });
  if (emit) emit({ t: "tool_done", name: b.name, ok: r.ok });
  return { type: "tool_result", tool_use_id: b.id, content: AG.short(r.ok ? r.result : r.error, 80000), ...(r.ok ? {} : { is_error: true }) };
}

const out = (meta, item, mine) => ({ meta, item, mine, id: meta.id, text: item.text || item.error || "", steps: item.steps || [] });
const busy = () => Object.assign(new Error("השיחה הזו עוד באמצע תשובה. חכה רגע או פתח שיחה חדשה."), { status: 409, code: "busy" });

// Runs the model on the chat (after a new message, or after the person answered an approval card) and writes the
// result into the answer item `wait`. Partial text is saved every couple of seconds, so another screen (or the same
// one after a reload) sees the answer growing.
async function run(id, meta, messages, items, wait, who, emit, before) {
  const mode = (await chatPrefs(who ? who.me : "owner")).confirm;
  let partial = wait.text || "", lastSave = Date.now(), saving = null;
  const tools = new Set(wait.tools || []);
  const save = async () => { wait.text = partial; wait.tools = [...tools]; await S.setJSON(`chatui:${id}`, items); };
  const relay = (ev) => {
    if (ev.t === "text") partial += ev.d;
    if (ev.t === "tool") tools.add(ev.label);
    if (Date.now() - lastSave > 2000 && !saving) { lastSave = Date.now(); saving = save().catch(() => {}).finally(() => { saving = null; }); }
    emit(ev);
  };
  let r;
  try {
    const sys = await AG.systemPrompt(`${system(who, mode)}\n\nThe business right now:\n${await businessBrief(who)}`);
    r = await streamLoop({ id, messages, system: sys, ctx: { via: "app", by: "claude", name: who && who.name, admin: who ? who.admin : true }, model: meta.model, effort: meta.effort, mode, emit: relay, budgetMs: 230000 });
  } catch (e) {
    if (saving) await saving;
    messages.length = before; // the history stays valid for the next question
    const msg = String(e && e.message ? e.message : e).slice(0, 300);
    Object.assign(wait, { pending: false, error: `לא הצלחתי לענות: ${msg}`, at: now(), text: partial || "" });
    return finish(id, meta, items, wait);
  }
  if (saving) await saving;
  await S.del(`stop:chat:${id}`);
  const steps = [...(wait.steps || []), ...r.steps].slice(0, 80);
  if (r.stop === "awaiting") {
    // Waits for the person's yes: the calls and the results already in hand are kept until they answer.
    await S.setJSON(`chatwait:${id}`, { calls: r.calls, done: r.done, before });
    await S.setJSON(`chat:${id}`, messages);
    Object.assign(wait, { pending: false, awaiting: r.awaiting, text: r.text || partial, steps, tools: [...tools], at: now() });
    return finish(id, meta, items, wait);
  }
  const last = messages[messages.length - 1];
  if (r.stop === "refusal") messages.length = before;
  else if (last && last.role === "user") {
    // A turn that stopped before the model answered the last results (time, a stop) can't be continued as is: close it.
    messages.push({ role: "assistant", content: [{ type: "text", text: r.text || partial || "(נעצרתי באמצע)" }] });
  }
  await S.setJSON(`chat:${id}`, messages);
  const said = r.text || partial;
  Object.assign(wait, { pending: false, text: r.stop === "stopped" ? `${said}${said ? "\n\n" : ""}_(עצרת את התשובה כאן)_` : said || (r.stop === "time_budget" ? "נגמר לי הזמן לתשובה הזו. כתוב \"המשך\" ואמשיך." : ""), steps, tools: [...tools], at: now(), stop: r.stop });
  return finish(id, meta, items, wait);
}
async function finish(id, meta, items, wait) {
  if (!meta.titled && wait.text) {
    const q = [...items].reverse().find((x) => x.role === "me");
    meta.title = await autoTitle(q ? q.text : "", wait.text); meta.titled = true;
  }
  meta.updated = now(); meta.count = items.length; meta.preview = plain(wait.text || wait.error || "", 120);
  meta.awaiting = !!(wait.awaiting && wait.awaiting.length);
  await S.setJSON(`chatui:${id}`, items);
  await S.hset("chats", id, meta);
  return meta;
}

// One turn. No id → a new conversation. emit (optional) gets the live events; returns { meta, item, mine }.
async function send(o = {}, who, emit) {
  emit = emit || (() => {});
  const text = String(o.text || "").slice(0, 20000).trim();
  const fids = (Array.isArray(o.files) ? o.files : []).map(String).filter(okId).slice(0, 6);
  if (!text && !fids.length) throw Object.assign(new Error("ההודעה ריקה."), { status: 400 });
  let meta = okId(o.id) ? await S.hget("chats", o.id) : null;
  if (!meta && okId(o.id) && (await S.getJSON(`chat:${o.id}`))) { await recover(); meta = await S.hget("chats", o.id); } // an old screen still open
  if (meta && !mine(meta, who)) throw notFound();
  if (!meta) meta = await create(o, who);
  const id = meta.id;
  if (okModel(o.model)) meta.model = o.model;
  if (okEffort(o.effort)) meta.effort = o.effort;
  const lock = `lock:chat:${id}`;
  if (!(await S.claim(lock, { at: Date.now() }, 330))) throw busy();
  try {
    const files = [];
    for (const fid of fids) { const f = await file(fid, who); if (f) files.push({ fid: f.fid, name: f.name, type: f.type }); }
    const messages = (await S.getJSON(`chat:${id}`)) || [];
    const items = (await S.getJSON(`chatui:${id}`)) || [];
    // A card still waiting when they write something else: the calls are declined, so the history stays valid.
    await declineWaiting(id, messages, items, "They wrote a new message instead of answering.");
    const ctxText = await screenContext(o.context, who);
    const ctxLabel = o.context && typeof o.context === "object" && o.context.label ? clip(o.context.label, 60) : null;
    const me = { role: "me", text, at: now(), ...(ctxLabel ? { context: ctxLabel } : {}), ...(files.length ? { files } : {}) };
    const wait = { role: "claude", text: "", at: now(), pending: true, model: meta.model, effort: meta.effort };
    items.push(me, wait);
    meta.updated = now(); meta.count = items.length - 1; meta.preview = clip(text || files.map((f) => f.name).join(", "), 120);
    if (files.length) meta.files = [...new Set([...(meta.files || []), ...files.map((f) => f.fid)])].slice(-200);
    await S.setJSON(`chatui:${id}`, items);
    await S.hset("chats", id, meta);
    emit({ t: "start", meta, mine: me, item: wait });
    const before = messages.length;
    const words = `${ctxText ? `${ctxText}\n\n` : ""}${text || "(צירפתי קובץ)"}`;
    messages.push({ role: "user", content: files.length ? [...files.map((f) => ({ type: "shq_file", fid: f.fid, name: f.name })), { type: "text", text: words }] : words });
    await S.del(`stop:chat:${id}`);
    await run(id, meta, messages, items, wait, who, emit, before);
    return out(meta, wait, me);
  } finally {
    await S.del(lock);
  }
}

// The person's answer on an approval card: { id, decisions: { <call id>: true|false }, note? }. Approved calls run,
// declined ones tell the model so, and the answer continues in the same item.
async function confirm(o = {}, who, emit) {
  emit = emit || (() => {});
  const id = String(o.id || "");
  const meta = okId(id) ? await S.hget("chats", id) : null;
  if (!mine(meta, who)) throw notFound();
  const lock = `lock:chat:${id}`;
  if (!(await S.claim(lock, { at: Date.now() }, 330))) throw busy();
  try {
    const w = await S.getJSON(`chatwait:${id}`);
    const messages = (await S.getJSON(`chat:${id}`)) || [];
    const items = (await S.getJSON(`chatui:${id}`)) || [];
    const wait = [...items].reverse().find((x) => x.role === "claude" && x.awaiting);
    if (!w || !wait) throw Object.assign(new Error("אין פעולה שמחכה לאישור בשיחה הזו."), { status: 409, code: "nothing_waiting" });
    const yes = o.decisions && typeof o.decisions === "object" ? o.decisions : {};
    const ctx = { via: "app", by: who ? who.me : "owner", name: who && who.name, admin: who ? who.admin : true };
    const steps = [];
    const note = o.note ? ` Their note: ${clip(o.note, 500)}` : "";
    const results = [...w.done];
    const asked = wait.awaiting;
    wait.awaiting = null; wait.decided = [];
    Object.assign(wait, { pending: true });
    await S.setJSON(`chatui:${id}`, items);
    emit({ t: "start", meta, item: wait });
    for (const b of w.calls.filter((c) => !w.done.some((d) => d.tool_use_id === c.id))) {
      const ok = yes[b.id] === true;
      const card = asked.find((x) => x.id === b.id) || { title: b.name };
      if (ok) {
        emit({ t: "tool", name: b.name, label: card.title });
        // Run as the person who said yes, so the record shows them.
        results.push(await runCall(ctx, b, steps, emit));
        const last = steps[steps.length - 1];
        wait.decided.push({ title: card.title, subject: card.subject, ok: true, done: last.ok, error: last.ok ? null : last.result });
      } else {
        results.push({ type: "tool_result", tool_use_id: b.id, content: `${who && who.name ? who.name : "The person"} declined this action, it did not run.${note}`, is_error: true });
        wait.decided.push({ title: card.title, subject: card.subject, ok: false });
      }
    }
    const order = new Map(w.calls.map((c, i) => [c.id, i]));
    results.sort((a, b) => order.get(a.tool_use_id) - order.get(b.tool_use_id));
    messages.push({ role: "user", content: results });
    await S.del(`chatwait:${id}`);
    wait.steps = [...(wait.steps || []), ...steps];
    if (wait.text) wait.text += "\n\n";
    await run(id, meta, messages, items, wait, who, emit, w.before);
    return out(meta, wait, null);
  } finally {
    await S.del(lock);
  }
}
async function declineWaiting(id, messages, items, why) {
  const w = await S.getJSON(`chatwait:${id}`);
  if (!w) return;
  const results = [...w.done, ...w.calls.filter((c) => !w.done.some((d) => d.tool_use_id === c.id)).map((b) => ({ type: "tool_result", tool_use_id: b.id, content: `Not run: ${why}`, is_error: true }))];
  messages.push({ role: "user", content: results });
  messages.push({ role: "assistant", content: [{ type: "text", text: "(הפעולות שהצעתי לא בוצעו.)" }] });
  for (const it of items) if (it.awaiting) { it.decided = it.awaiting.map((x) => ({ title: x.title, subject: x.subject, ok: false, skipped: true })); it.awaiting = null; }
  await S.del(`chatwait:${id}`);
}

async function stop(id, who) {
  const meta = okId(id) ? await S.hget("chats", id) : null;
  if (!mine(meta, who)) throw notFound();
  await S.setJSON(`stop:chat:${id}`, 1, 600);
  return { ok: true };
}

module.exports = { MODELS, EFFORTS, DEFAULTS, CONFIRM_MODES, ensureRecovered, list, get, create, update, remove, send, confirm, stop, upload, file, chatPrefs, setChatPrefs, recover, itemsFrom, screenContext, businessBrief, describeCall, needsYes };
