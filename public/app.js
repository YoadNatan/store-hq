// Store HQ · the app's page. Vanilla JS, no build. Everything is built with DOM nodes and textContent (no HTML from
// data), and the page's CSP allows only this script.
"use strict";

const $root = document.getElementById("root");
let SCHEMA = null;
let COUNTS = {};
const LABELS = {
  pets: "חיות מחמד", health: "בריאות", grooming: "טיפוח", other: "אחר",
  open: "פתוח", validated: "אומת", rejected: "נדחה", no: "לא", maybe: "אולי", yes: "כן",
  idea: "רעיון", research: "מחקר", sourcing: "ספק", testing: "בבדיקה", winner: "מנצח", scaling: "בהגדלה", killed: "נפסל",
  competitor: "מתחרה", ours: "שלנו", brief: "בריף", producing: "בהפקה", ready: "מוכן", live: "באוויר", retired: "הוצא",
  running: "רץ", loser: "מפסיד", inconclusive: "לא חד", draft: "טיוטה", active: "פעיל", paused: "מושהה", ended: "הסתיים",
  new: "חדשה", ordered_from_supplier: "הוזמנה מהספק", shipped: "נשלחה", delivered: "נמסרה", issue: "בעיה", cancelled: "בוטלה",
  pending: "ממתין", paid: "שולם", refunded: "הוחזר", partially_refunded: "הוחזר חלקית", voided: "בוטל",
  todo: "לעשות", doing: "בעבודה", waiting: "ממתין", done: "בוצע", manual: "ידני", daily: "יומי", weekly: "שבועי",
  low: "נמוך", medium: "בינוני", high: "גבוה", hourly: "כל שעה",
  approved: "אושר", changes: "לתיקון", money: "כסף", publish: "פרסום", legal: "משפט", brand: "מותג",
};
const label = (v) => LABELS[v] || v;

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
async function api(path, opts) {
  const r = await fetch(path, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path.startsWith("/api/app")) { showLogin(); throw new Error("signed_out"); }
  if (!r.ok) throw new Error(j.message || j.error || `HTTP ${r.status}`);
  return j;
}
const get = (op, params) => api(`/api/app?${new URLSearchParams({ op, ...(params || {}) })}`);
const post = (body) => api("/api/app", { method: "POST", body: JSON.stringify(body) });
const tool = async (name, args) => (await post({ op: "tool", name, args })).result;
const fmt = (v) => (v == null || v === "" ? "" : typeof v === "number" ? v.toLocaleString("he-IL", { maximumFractionDigits: 2 }) : String(v));
const when = (iso) => (iso ? new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : "");
function pill(v) {
  const bad = ["killed", "loser", "rejected", "issue", "cancelled", "failed", "refused"], good = ["winner", "scaling", "validated", "done", "delivered", "live", "approved"], warn = ["testing", "running", "waiting", "new", "pending", "changes"];
  return h("span", { class: `pill ${bad.includes(v) ? "bad" : good.includes(v) ? "good" : warn.includes(v) ? "warn" : ""}` }, label(v));
}

// ---------- sign in ----------
function showLogin(msg) {
  $root.replaceChildren(h("div", { class: "login" }, h("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api("/api/session", { method: "POST", body: JSON.stringify({ passcode: f.passcode.value }) });
        boot();
      } catch (err) { showLogin(err.message); }
    },
  }, h("h1", {}, "Store HQ"), h("input", { type: "password", name: "passcode", placeholder: "קוד גישה", autocomplete: "current-password", required: true, autofocus: true }),
  msg ? h("p", { class: "err" }, msg) : null, h("div", { class: "actions" }, h("button", { class: "primary", type: "submit" }, "כניסה")))));
}

// ---------- layout ----------
const ORDER = ["approval", "problem", "product", "hook", "creative", "experiment", "campaign", "order", "finance", "learning", "task"];
let PENDING = 0;
function layout(view, content) {
  const link = (v, text, count) => h("a", { href: `#${v}`, class: view === v ? "on" : "" }, h("span", {}, text), count != null ? h("span", { class: "count" }, count) : null);
  const nav = h("nav", { id: "nav" }, h("h1", {}, "Store HQ"),
    link("overview", "סקירה"),
    link("ask", "שאל את Claude"),
    h("div", { class: "sep" }),
    ORDER.map((t) => link(t, SCHEMA.types[t].label, t === "approval" && PENDING ? PENDING : COUNTS[t])),
    h("div", { class: "sep" }),
    link("agents", "סוכנים ואוטומציות", COUNTS.agent),
    link("settings", "חיבורים והגדרות"),
    h("a", { href: "#", onclick: async (e) => { e.preventDefault(); await api("/api/session", { method: "DELETE" }); showLogin(); } }, "יציאה"));
  // Phones: a top bar and a bottom tab bar; "עוד" opens the full menu as a sheet.
  const titles = { overview: "סקירה", ask: "שאל את Claude", agents: "סוכנים", settings: "הגדרות" };
  const title = titles[view] || (SCHEMA.types[view] ? SCHEMA.types[view].label : "Store HQ");
  const toggle = (open) => { nav.classList.toggle("open", open); shade.classList.toggle("open", open); };
  const shade = h("div", { class: "shade", onclick: () => toggle(false) });
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) toggle(false); });
  const tab = (v, text, icon, badge) => h("a", { href: `#${v}`, class: `tab${view === v ? " on" : ""}` }, h("span", { class: "ico", "aria-hidden": "true" }, icon), h("span", {}, text), badge ? h("span", { class: "badge" }, badge) : null);
  const top = h("header", { class: "topbar" }, h("h1", {}, title), h("button", { class: "icon-btn", "aria-label": "רענון", onclick: () => route() }, "↻"));
  const tabs = h("div", { class: "tabbar", role: "navigation" },
    tab("overview", "סקירה", "◉"),
    tab("approval", "אישורים", "✓", PENDING || null),
    tab("ask", "Claude", "✦"),
    tab("task", "משימות", "☰"),
    h("a", { href: "#", class: "tab", onclick: (e) => { e.preventDefault(); toggle(!nav.classList.contains("open")); } }, h("span", { class: "ico", "aria-hidden": "true" }, "⋯"), h("span", {}, "עוד")));
  $root.replaceChildren(h("div", { class: "layout" }, top, nav, shade, h("main", {}, content), tabs));
  if (navigator.setAppBadge) (PENDING ? navigator.setAppBadge(PENDING) : navigator.clearAppBadge()).catch(() => {});
}

// ---------- approvals ----------
// The owner's decision: approve (→ a task), reject (needs a reason → a learning), or send back with a note.
async function decideApproval(id, decision, after) {
  const ask = { approved: "הערה לביצוע (לא חובה):", rejected: "למה לא? (חובה, הסוכנים לומדים מזה)", changes: "מה לשנות?" };
  const note = prompt(ask[decision], "");
  if (note === null) return;
  if (decision !== "approved" && !note.trim()) { alert("צריך לכתוב הערה."); return; }
  try { await tool("decide_approval", { id, decision, note: note.trim() || undefined }); } catch (e) { alert(e.message); return; }
  (after || route)();
}
const decisionButtons = (id, after) => [
  h("button", { class: "primary", type: "button", onclick: () => decideApproval(id, "approved", after) }, "אישור"),
  h("button", { type: "button", onclick: () => decideApproval(id, "changes", after) }, "לתקן"),
  h("button", { class: "danger", type: "button", onclick: () => decideApproval(id, "rejected", after) }, "דחייה"),
];

// ---------- overview ----------
async function viewOverview() {
  const o = await get("overview");
  COUNTS = o.counts;
  const card = (k, v) => h("div", { class: "card" }, h("div", { class: "k" }, k), h("div", { class: "v" }, fmt(v) || "0"));
  const stages = Object.entries(o.products_by_stage).map(([s, n]) => `${label(s)} ${n}`).join(" · ") || "אין עדיין";
  return [
    h("div", { class: "head" }, h("h2", {}, "סקירה"), h("span", { class: "muted" }, o.today)),
    h("div", { class: "cards" },
      card("בעיות במחקר", o.counts.problem), card("מוצרים", o.counts.product), card("ניסויים רצים", o.tests.running),
      card("הוצאה בניסויים (₪)", o.tests.spend), card("ROAS ניסויים", o.tests.roas ?? "–"),
      card("הזמנות 30 יום", o.orders_30d.count), card("הכנסות 30 יום (₪)", o.orders_30d.revenue), card("הזמנות תקועות", o.orders_30d.stuck_over_5_days)),
    (PENDING = o.approvals_pending.length, null),
    h("div", { class: "box" }, h("h3", {}, `ממתין לאישורך (${o.approvals_pending.length})`),
      o.approvals_pending.length ? h("ul", {}, o.approvals_pending.map((a) => h("li", {}, pill(a.kind), " ", h("a", { href: `#approval/${a.id}` }, a.title), a.cost != null ? ` · ${fmt(a.cost)} ₪` : "", " ", h("span", { class: "actions inline" }, decisionButtons(a.id))))) : h("p", { class: "muted" }, "אין כרגע. הסוכנים מעבירים לכאן רק כסף, פרסום, משפט ומותג.")),
    h("div", { class: "grid2" },
      h("div", { class: "box" }, h("h3", {}, "המוצרים המובילים לפי המודל"), h("p", { class: "muted small" }, stages),
        o.top_products.length ? h("ul", {}, o.top_products.map((p) => h("li", {}, h("a", { href: `#product/${p.id}` }, p.name), ` · ${p.score} · `, pill(p.stage)))) : h("p", { class: "muted" }, "עוד אין מוצרים עם ציון.")),
      h("div", { class: "box" }, h("h3", {}, "משימות פתוחות"),
        o.open_tasks.length ? h("ul", {}, o.open_tasks.map((t) => h("li", {}, h("a", { href: `#task/${t.id}` }, t.title), " ", pill(t.status), t.due ? ` · ${t.due}` : ""))) : h("p", { class: "muted" }, "אין.")),
      h("div", { class: "box" }, h("h3", {}, "לקחים אחרונים"),
        o.recent_learnings.length ? h("ul", {}, o.recent_learnings.map((l) => h("li", {}, l.insight))) : h("p", { class: "muted" }, "עוד אין לקחים. הם נוצרים מניסויים שנסגרו ומהסוכנים.")),
      h("div", { class: "box" }, h("h3", {}, "שינויים אחרונים"),
        o.recent_changes.length ? h("ul", { class: "small" }, o.recent_changes.map((c) => h("li", {}, `${when(c.at)} · ${c.by} · ${c.action} `, h("a", { href: `#${c.type}/${c.id}` }, c.title || c.id)))) : h("p", { class: "muted" }, "שקט."))),
  ];
}

// ---------- lists and forms ----------
async function viewList(type, openId) {
  const T = SCHEMA.types[type];
  const { records } = await get("list", { type });
  COUNTS[type] = records.length;
  const filter = h("input", { type: "search", placeholder: "סינון…", oninput: () => draw() });
  const tbody = h("tbody");
  const draw = () => {
    const q = filter.value.trim().toLowerCase();
    tbody.replaceChildren(...records.filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q)).map((r) =>
      h("tr", { class: "row", onclick: () => openRecord(type, r) },
        h("td", { class: "id" }, r.id),
        T.list.map((k) => { const f = T.fields[k]; const v = r[k]; return h("td", { "data-label": f ? f.label : k }, f && f.type === "select" && v ? pill(v) : k === "veto" && v ? h("span", { class: "pill bad" }, v) : fmt(v)); }))));
  };
  draw();
  if (openId) { const r = records.find((x) => x.id === openId); if (r) setTimeout(() => openRecord(type, r)); }
  return [
    h("div", { class: "head" }, h("h2", {}, T.label), h("div", { class: "w220" }, filter), T.readOnly ? null : h("button", { class: "primary", onclick: () => openRecord(type, null) }, `+ ${T.one} חדש/ה`)),
    T.note ? h("div", { class: "note" }, T.note) : null,
    type === "product" ? h("p", { class: "muted small" }, `ציון משוקלל לפי מודל הניקוד (גרסה ${SCHEMA.weights.version || 1}). ציון 1 במרווח או ברגולציה הוא וטו.`) : null,
    records.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "מזהה"), T.list.map((k) => h("th", {}, T.fields[k] ? T.fields[k].label : k)))), tbody) : h("p", { class: "muted" }, "אין עדיין. אפשר להוסיף כאן, לבקש מ-Claude או להפעיל סוכן."),
  ];
}

function input(k, f, v) {
  const name = k;
  if (f.type === "select") return h("select", { name }, h("option", { value: "" }, "—"), f.options.map((o) => h("option", { value: o, selected: v === o }, label(o))));
  if (f.type === "longtext" || f.type === "json") return h("textarea", { name }, f.type === "json" && v != null ? JSON.stringify(v, null, 2) : v ?? "");
  if (f.type === "ref") {
    const sel = h("select", { name }, h("option", { value: "" }, "—"));
    get("list", { type: f.ref }).then(({ records }) => { for (const r of records) sel.append(h("option", { value: r.id, selected: v === r.id }, `${r.id} · ${r[SCHEMA.types[f.ref].list[0]] ?? ""}`)); });
    return sel;
  }
  return h("input", { name, type: f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "url" ? "url" : "text", step: f.type === "number" ? "any" : null, min: f.min, max: f.max, value: v ?? "" });
}

function openRecord(type, rec) {
  const T = SCHEMA.types[type];
  const err = h("div", { class: "err" });
  const fields = Object.entries(T.fields);
  const form = h("form", { class: "form", onsubmit: (e) => e.preventDefault() },
    fields.map(([k, f]) => {
      const wide = f.type === "longtext" || f.type === "json" || ["title", "name", "template", "insight"].includes(k);
      const v = rec ? rec[k] : f.default;
      return h("div", { class: wide ? "full" : "" }, h("label", {}, f.label, f.required ? " *" : ""),
        f.computed || T.readOnly ? h("div", { class: "ro" }, f.type === "json" ? h("pre", {}, JSON.stringify(v ?? null, null, 2)) : k.endsWith("_run") ? when(v) : fmt(label(v))) : input(k, f, v));
    }));
  const close = () => { bg.remove(); route(); };
  const save = async () => {
    err.textContent = "";
    const data = {};
    for (const [k, f] of fields) {
      if (f.computed) continue;
      const el = form.elements[k];
      if (!el) continue;
      const raw = el.value.trim();
      if (raw === "") { if (rec && rec[k] != null) data[k] = null; continue; }
      data[k] = f.type === "number" ? Number(raw) : f.type === "json" ? JSON.parse(raw) : raw;
    }
    try { await tool("save_record", { type, id: rec ? rec.id : undefined, fields: data }); close(); } catch (e) { err.textContent = e.message; }
  };
  const extra = [];
  if (type === "product" && rec) {
    const out = h("pre", { hidden: true });
    extra.push(h("button", { type: "button", onclick: async () => {
      const cpa = prompt("CPA משוער (₪)? אפשר להשאיר ריק", "");
      try { const r = await tool("unit_economics", { price: rec.price || 0, cost: rec.cost || 0, shipping_cost: rec.shipping_cost || 0, ...(cpa ? { cpa: Number(cpa) } : {}) }); out.hidden = false; out.textContent = JSON.stringify(r, null, 2); } catch (e) { err.textContent = e.message; }
    } }, "כלכלת יחידה"), out);
  }
  if (type === "approval" && rec && ["pending", "changes"].includes(rec.status)) {
    extra.push(...decisionButtons(rec.id, () => { bg.remove(); route(); }));
  }
  if (type === "agent" && rec) {
    extra.push(h("button", { type: "button", onclick: (e) => runAgent(rec, e.target) }, "הרץ עכשיו"));
  }
  const bg = h("div", { class: "drawer-bg", onclick: (e) => { if (e.target === bg) close(); } },
    h("div", { class: "drawer" },
      h("div", { class: "head" }, h("h2", {}, rec ? `${rec.id} · ${rec[T.list[0]] ?? ""}` : `${T.one} חדש/ה`), h("button", { onclick: close }, "סגירה")),
      T.note ? h("div", { class: "note" }, T.note) : null,
      form, err,
      h("div", { class: "actions" },
        T.readOnly ? null : h("button", { class: "primary", onclick: save }, "שמירה"),
        extra,
        rec && !T.readOnly ? h("button", { class: "danger", onclick: async () => { if (confirm("למחוק?")) { await tool("delete_record", { type, id: rec.id }); close(); } } }, "מחיקה") : null),
      rec ? h("p", { class: "muted small" }, `נוצר ${when(rec.created)} (${rec.created_by || ""}) · עודכן ${when(rec.updated)} (${rec.updated_by || ""})`) : null));
  document.body.append(bg);
}

// ---------- agents ----------
async function runAgent(agent, btn) {
  if (btn) { btn.disabled = true; btn.textContent = "רץ… (עד כמה דקות)"; }
  try {
    const run = await tool("run_agent", { agent: agent.id });
    alert(run.skipped ? run.reason : `${run.status}\n\n${run.summary || ""}`.slice(0, 1500));
  } catch (e) { alert(e.message); }
  route();
}
async function viewAgents() {
  const [{ records: agents }, { records: runs }] = await Promise.all([get("list", { type: "agent" }), get("list", { type: "run", limit: 20 })]);
  const installed = new Set(agents.map((a) => a.name));
  const integ = SCHEMA.integrations;
  return [
    h("div", { class: "head" }, h("h2", {}, "סוכנים ואוטומציות"), h("button", { class: "primary", onclick: () => openRecord("agent", null) }, "+ סוכן מותאם")),
    integ.anthropic ? null : h("div", { class: "note" }, "הסוכנים כבויים עד שמוסיפים ANTHROPIC_API_KEY בהגדרות Vercel."),
    h("p", { class: "muted small" }, "הסוכנים רצים לפי תזמון (שעון ישראל), מהכפתור כאן, או כש-Claude מריץ אותם דרך החיבור. לפני כל ריצה הם קוראים את הלקחים האחרונים, וכל ריצה נשמרת עם הצעדים שלה."),
    h("div", { class: "box" }, h("h3", {}, "תבניות מוכנות"),
      h("div", { class: "actions" }, SCHEMA.templates.every((t) => installed.has(t.name)) ? null : h("button", { class: "primary", onclick: async () => { if (!confirm("להתקין את כל הסוכנים? כל אחד ירוץ לפי התזמון שלו על חשבון ה-API שלך.")) return; await tool("install_all_agents", {}); route(); } }, "+ כל התבניות"), SCHEMA.templates.map((t) => h("button", { disabled: installed.has(t.name), onclick: async () => { await tool("install_agent", { template: t.key }); route(); } }, installed.has(t.name) ? `✓ ${t.name}` : `+ ${t.name} (${label(t.schedule)})`)))),
    agents.length ? h("table", {}, h("thead", {}, h("tr", {}, ["סוכן", "תזמון", "פעיל", "ריצה אחרונה", "תוצאה", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, agents.map((a) => h("tr", {},
        h("td", { "data-label": "סוכן" }, h("a", { href: `#agent/${a.id}` }, a.name)), h("td", { "data-label": "תזמון" }, `${label(a.schedule)}${a.schedule === "weekly" ? ` (יום ${Number(a.weekday ?? 0) + 1})` : ""}${a.schedule !== "manual" ? ` ${a.hour ?? 8}:00` : ""}`),
        h("td", { "data-label": "פעיל" }, label(a.enabled)), h("td", { "data-label": "ריצה אחרונה" }, when(a.last_run)), h("td", { "data-label": "תוצאה" }, a.last_status ? pill(a.last_status) : ""),
        h("td", {}, h("button", { onclick: (e) => runAgent(a, e.target) }, "הרץ")))))) : null,
    h("div", { class: "box" }, h("h3", {}, "ריצות אחרונות"),
      runs.length ? runs.map((r) => h("details", {}, h("summary", {}, `${when(r.started)} · ${(agents.find((a) => a.id === r.agent) || {}).name || r.agent} · ${r.status}`),
        h("div", { class: "msg" }, r.summary || ""), r.steps && r.steps.length ? h("pre", {}, r.steps.map((s) => s.note || `${s.ok === false ? "✗" : "•"} ${s.tool} ${s.input || ""}${s.result ? `\n   → ${s.result}` : ""}`).join("\n")) : null,
        r.usage ? h("p", { class: "muted small" }, `טוקנים: קלט ${fmt(r.usage.input)}, פלט ${fmt(r.usage.output)}`) : null)) : h("p", { class: "muted" }, "אין ריצות עדיין.")),
  ];
}

// ---------- ask Claude ----------
let CHAT = { id: null, items: [] };
function viewAsk() {
  const log = h("div", { class: "chat" });
  const draw = () => log.replaceChildren(...CHAT.items.map((m) => h("div", { class: `msg ${m.me ? "me" : ""}` }, m.text, m.steps && m.steps.length ? h("div", { class: "steps" }, m.steps.map((s) => s.tool || s.note).filter(Boolean).join(" · ")) : null)));
  draw();
  const ta = h("textarea", { placeholder: "למשל: מה המצב? / תנקד את PD-002 / תסכם את הלקחים מהניסויים / תריץ את חוקר הכאבים" });
  const btn = h("button", { class: "primary", onclick: async () => {
    const text = ta.value.trim(); if (!text) return;
    CHAT.items.push({ me: true, text }); ta.value = ""; draw(); btn.disabled = true; btn.textContent = "חושב…";
    try { const r = await post({ op: "chat", id: CHAT.id, text }); CHAT.id = r.id; CHAT.items.push({ text: r.text || "(אין תשובה)", steps: r.steps }); } catch (e) { CHAT.items.push({ text: `שגיאה: ${e.message}` }); }
    btn.disabled = false; btn.textContent = "שליחה"; draw();
  } }, "שליחה");
  return [
    h("div", { class: "head" }, h("h2", {}, "שאל את Claude"), h("button", { onclick: () => { CHAT = { id: null, items: [] }; route(); } }, "שיחה חדשה")),
    SCHEMA.integrations.anthropic ? null : h("div", { class: "note" }, "צריך ANTHROPIC_API_KEY בהגדרות Vercel. בינתיים אפשר לעבוד עם Claude דרך החיבור (ראו חיבורים והגדרות)."),
    log, h("div", { class: "box mt12" }, ta, h("div", { class: "actions" }, btn)),
  ];
}

// ---------- settings ----------
// ---------- phone (PWA) ----------
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
let INSTALL_PROMPT = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); INSTALL_PROMPT = e; });
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

const b64ToBytes = (b64) => { const p = "=".repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return { supported: false };
  const reg = await navigator.serviceWorker.ready;
  return { supported: true, reg, sub: await reg.pushManager.getSubscription(), permission: Notification.permission };
}
function phoneBox() {
  const status = h("p", { class: "small" }, "בודק…");
  const buttons = h("div", { class: "actions" });
  const draw = async () => {
    buttons.replaceChildren();
    const st = await pushState().catch(() => ({ supported: false }));
    if (!st.supported) {
      status.textContent = isIOS() && !isStandalone() ? "באייפון התראות עובדות רק אחרי שמוסיפים את האפליקציה למסך הבית (ראו למעלה), ופותחים אותה משם." : "הדפדפן הזה לא תומך בהתראות.";
      return;
    }
    if (st.permission === "denied") { status.textContent = "ההתראות חסומות בהגדרות הטלפון לאתר הזה. אפשר לאשר אותן מחדש בהגדרות האתר בדפדפן."; return; }
    if (st.sub) {
      status.textContent = "✅ ההתראות פעילות במכשיר הזה. תקבל התראה על כל בקשה שמחכה לאישורך, ועל סוכן מתוזמן שנכשל.";
      buttons.append(
        h("button", { onclick: async () => { try { const r = await post({ op: "push_test" }); alert(r.sent ? "נשלחה התראת בדיקה." : "לא נשלחה התראה. נסה לכבות ולהדליק שוב."); } catch (e) { alert(e.message); } } }, "שליחת התראת בדיקה"),
        h("button", { class: "danger", onclick: async () => { await post({ op: "push_unsubscribe", subscription: st.sub.toJSON() }).catch(() => {}); await st.sub.unsubscribe(); draw(); } }, "כיבוי במכשיר הזה"));
    } else {
      status.textContent = "ההתראות כבויות במכשיר הזה.";
      buttons.append(h("button", { class: "primary", onclick: async (e) => {
        e.target.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== "granted") { draw(); return; }
          const { publicKey } = await post({ op: "push_key" });
          const sub = await st.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
          await post({ op: "push_subscribe", subscription: sub.toJSON() });
        } catch (x) { alert(x.message); }
        draw();
      } }, "הפעלת התראות"));
    }
  };
  draw();
  const install = isStandalone()
    ? h("p", { class: "small" }, "✅ האפליקציה מותקנת ופתוחה ממסך הבית.")
    : isIOS()
      ? h("ol", { class: "small" }, h("li", {}, "לפתוח את האתר ב-Safari."), h("li", {}, "ללחוץ על כפתור השיתוף (ריבוע עם חץ למעלה)."), h("li", {}, "לבחור \"הוספה למסך הבית\" ולאשר."), h("li", {}, "לפתוח את Store HQ מהאייקון ולהיכנס עם הקוד."))
      : h("div", {}, INSTALL_PROMPT ? h("button", { class: "primary", onclick: async () => { INSTALL_PROMPT.prompt(); await INSTALL_PROMPT.userChoice.catch(() => {}); INSTALL_PROMPT = null; route(); } }, "התקנה בטלפון / במחשב") : null,
          h("p", { class: "small muted" }, "ב-Chrome באנדרואיד: תפריט ⋮ ← \"הוספה למסך הבית\" או \"התקנת אפליקציה\"."));
  return h("div", { class: "box" }, h("h3", {}, "האפליקציה בטלפון"), install, h("h3", { class: "mt12" }, "התראות"), status, buttons);
}

async function viewSettings() {
  const i = SCHEMA.integrations;
  const st = (on, name, how) => h("li", {}, on ? "✅ " : "⚪ ", h("b", {}, name), on ? "" : ` · ${how}`);
  const w = SCHEMA.weights;
  const crit = SCHEMA.types.product.fields;
  const out = h("div", { class: "muted small" });
  return [
    h("div", { class: "head" }, h("h2", {}, "חיבורים והגדרות")),
    phoneBox(),
    h("div", { class: "box" }, h("h3", {}, "חיבור ל-Claude (MCP)"),
      h("p", {}, "ב-Claude: הגדרות ← Connectors ← Add custom connector, ובכתובת: ", h("code", {}, SCHEMA.mcp_url)),
      h("p", { class: "muted small" }, "אחרי ההוספה Claude יבקש להתחבר: מכניסים את קוד הגישה ומאשרים. אותו חיבור עובד ב-claude.ai, באפליקציות וב-Claude Code."),
      h("button", { onclick: () => navigator.clipboard.writeText(SCHEMA.mcp_url) }, "העתקת הכתובת"),
      Object.keys(SCHEMA.grants).length ? h("ul", {}, Object.entries(SCHEMA.grants).map(([g, x]) => h("li", {}, `חיבור מ-${when(new Date(x.created).toISOString())}, רוענן ${when(new Date(x.refreshed).toISOString())} `, h("button", { class: "danger", onclick: async () => { await post({ op: "disconnect", grant: g }); boot("settings"); } }, "ניתוק")))) : h("p", { class: "muted" }, "אין חיבורים פעילים.")),
    h("div", { class: "box" }, h("h3", {}, "שירותים"), h("ul", {},
      st(i.store, "מסד נתונים (Upstash Redis)", "מחברים Upstash מ-Vercel Marketplace. בלי זה הנתונים לא נשמרים."),
      st(i.anthropic, "Claude API לסוכנים", "ANTHROPIC_API_KEY"),
      st(i.apify, "Apify למחקר", "APIFY_TOKEN"),
      st(i.shopify, "Shopify הזמנות", "SHOPIFY_STORE + SHOPIFY_ADMIN_TOKEN (כשהחנות תקום)"),
      st(i.shopify_webhooks, "Shopify webhooks", "SHOPIFY_WEBHOOK_SECRET, וכתובת /api/shopify"),
      st(i.cron_secret, "תזמון סוכנים", "CRON_SECRET"))),
    h("div", { class: "box" }, h("h3", {}, `מודל ניקוד המוצרים · גרסה ${w.version || 1}`),
      h("table", {}, h("tbody", {}, Object.entries(w.values).map(([k, v]) => h("tr", {}, h("td", {}, crit[k].label.replace("ציון: ", "")), h("td", {}, v))))),
      h("p", { class: "muted small" }, "המשקלות מתעדכנים לפי תוצאות אמיתיות: קריטריון שמפריד בין מוצרים מנצחים למפסידים מקבל משקל גדול יותר. צריך לפחות 5 מוצרים שהוכרעו."),
      h("div", { class: "actions" }, h("button", { onclick: async () => { try { const r = await tool("recalibrate_scoring", {}); out.textContent = r.changed ? `עודכן לגרסה ${r.version}.` : r.reason; } catch (e) { out.textContent = e.message; } } }, "כיול מחדש עכשיו")), out,
      (w.history || []).length ? h("details", {}, h("summary", {}, "היסטוריית שינויים"), h("pre", {}, JSON.stringify(w.history, null, 2))) : null),
    i.shopify ? h("div", { class: "box" }, h("h3", {}, "Shopify"), h("button", { onclick: async (e) => { e.target.disabled = true; try { const r = await tool("sync_shopify_orders", {}); alert(JSON.stringify(r)); } catch (x) { alert(x.message); } e.target.disabled = false; } }, "סנכרון הזמנות עכשיו")) : null,
  ];
}

// ---------- router ----------
async function route() {
  const [view, id] = (location.hash.slice(1) || "overview").split("/");
  let content;
  try {
    if (view === "overview") content = await viewOverview();
    else if (view === "ask") content = viewAsk();
    else if (view === "agents") content = await viewAgents();
    else if (view === "settings") content = await viewSettings();
    else if (view === "agent" || view === "run") content = await viewList(view, id);
    else if (SCHEMA.types[view]) content = await viewList(view, id);
    else content = await viewOverview();
  } catch (e) {
    if (e.message === "signed_out") return;
    content = h("p", { class: "err" }, e.message);
  }
  layout(view, content);
}
async function boot(to) {
  try {
    SCHEMA = await get("schema");
    const o = await get("overview");
    COUNTS = o.counts;
    PENDING = (o.approvals_pending || []).length;
    if (to) location.hash = to;
    window.onhashchange = route;
    route();
  } catch (e) { if (e.message !== "signed_out") $root.replaceChildren(h("p", { class: "err" }, e.message)); }
}
boot();
