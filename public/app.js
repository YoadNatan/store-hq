// Store HQ · the app's page. Vanilla JS, no build. Everything is built with DOM nodes and textContent (no HTML from
// data), and the page's CSP allows only this script and app.css.
//
// Screens: היום (home: approvals, the daily brief, what the agents did), a list per record type (rows with filters),
// a record page in a side panel (read view first, edit on demand; the product page has score, economics, suppliers,
// research and connections), agents, settings, and the assistant: a panel on every screen that knows what you are
// looking at, can act, and suggests next steps.
"use strict";

const $root = document.getElementById("root");
let SCHEMA = null;
let OV = null; // last overview
let COUNTS = {};
let PENDING = 0;
let ME = null; // the signed-in person: { id, name, email, role, owner, admin }
let CURRENT = { view: "overview", type: null, id: null }; // what the owner is looking at (for the assistant)

// ---------- words ----------
const LABELS = {
  pets: "חיות מחמד", health: "בריאות", grooming: "טיפוח", other: "אחר",
  open: "פתוח", validated: "אומת", rejected: "נדחה", no: "לא", maybe: "אולי", yes: "כן",
  idea: "רעיון", research: "מחקר", sourcing: "איתור ספק", testing: "בבדיקה", winner: "מנצח", scaling: "בהגדלה", killed: "נפסל",
  competitor: "מתחרה", ours: "שלנו", brief: "בריף", producing: "בהפקה", ready: "מוכן", live: "באוויר", retired: "הוצא",
  running: "רץ", loser: "מפסיד", inconclusive: "לא חד", draft: "טיוטה", active: "פעיל", paused: "מושהה", ended: "הסתיים",
  new: "חדשה", ordered_from_supplier: "הוזמנה מהספק", shipped: "נשלחה", delivered: "נמסרה", issue: "בעיה", cancelled: "בוטלה",
  pending: "ממתין לך", paid: "שולם", refunded: "הוחזר", partially_refunded: "הוחזר חלקית", voided: "בוטל",
  partial: "נעצרה באמצע", refused: "נדחתה",
  todo: "לעשות", doing: "בעבודה", waiting: "ממתין", done: "בוצע", manual: "ידני", daily: "יומי", weekly: "שבועי", hourly: "כל שעה",
  low: "נמוך", medium: "בינוני", high: "גבוה",
  approved: "אושר", changes: "הוחזר לתיקון", money: "כסף", publish: "פרסום", legal: "משפטי", brand: "מותג",
  question: "שאלה", bold_claim: "טענה נועזת", pattern_interrupt: "שבירת דפוס", before_after: "לפני/אחרי", pov: "נקודת מבט", problem_agitation: "הגברת הכאב",
  social_proof: "הוכחה חברתית", curiosity_gap: "פער סקרנות", demo: "הדגמה", testimonial: "המלצה", expert: "מומחה", numbers: "מספרים", comparison: "השוואה",
  ugc: "UGC", studio: "סטודיו", slideshow: "מצגת", talking_head: "מדבר למצלמה", video: "וידאו", image: "תמונה", copy: "טקסט", landing: "דף נחיתה",
  meta: "Meta", tiktok: "TikTok", google: "Google", organic: "אורגני", email: "מייל", site: "אתר",
  product: "מוצר", creative: "קריאייטיב", campaign: "קמפיין", ops: "תפעול", model: "מודל", store: "חנות", orders: "הזמנות", campaigns: "קמפיינים",
  factory: "מפעל", sourcing_agent: "סוכן רכש", wholesale_1688: "1688 / סיטונאי סיני", dropship_platform: "פלטפורמת דרופשיפינג", marketplace: "מרקטפלייס",
  local_wholesaler: "סיטונאי בישראל", candidate: "מועמד", contacted: "פנינו", quoted: "התקבלה הצעה", sample: "דוגמה בדרך", chosen: "נבחר",
  failed: "נכשל", refused: "סירב",
  outreach: "פנייה החוצה", form: "טופס", signup: "הרשמה", purchase: "רכישה", config: "הגדרה", check: "בדיקה",
  needs_approval: "מחכה לאישור", waiting_reply: "מחכה לתשובה", skipped: "דולג", whatsapp: "וואטסאפ", platform: "דרך הפלטפורמה", phone: "טלפון", none: "—",
  planning: "בתכנון", store_created: "חנות נפתחה", connected: "מחובר לשופיפיי", setup: "בהקמה",
};
const label = (v) => LABELS[v] || (/^stopped \(/.test(String(v)) ? "נעצרה באמצע" : v);
// A run's status for pills: old runs say "stopped (time_budget)", new ones "partial".
const runStatus = (s) => (/^stopped \(/.test(String(s || "")) ? "partial" : s);
const runPill = (s) => pill(runStatus(s), s === "running" ? "רץ עכשיו" : s === "failed" ? "נכשל" : label(runStatus(s)));
const TONE = {
  bad: ["killed", "loser", "rejected", "issue", "cancelled", "failed", "refused", "refunded", "voided"],
  good: ["winner", "scaling", "validated", "done", "delivered", "live", "approved", "chosen", "paid", "ours", "high"],
  warn: ["partial", "needs_approval", "pending", "changes", "waiting", "running", "issue", "testing", "sample", "quoted", "medium", "maybe", "planning"],
  info: ["waiting_reply", "doing", "research", "sourcing", "producing", "brief", "contacted", "shipped", "ordered_from_supplier", "active", "new", "store_created", "connected", "setup"],
};
const toneOf = (v) => (TONE.bad.includes(v) ? "bad" : TONE.good.includes(v) ? "good" : TONE.warn.includes(v) ? "warn" : TONE.info.includes(v) ? "info" : "");

// ---------- DOM helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" && (tag === "input" || tag === "textarea" || tag === "select")) el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const SVGNS = "http://www.w3.org/2000/svg";
function s(tag, attrs, ...kids) { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v); for (const k of kids) el.append(k); return el; }
// Icons: simple strokes on a 24px grid.
const ICONS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  check: "M20 6 9 17l-5-5",
  checkc: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3",
  list: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01",
  spark: "M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01",
  box: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  hook: "M7 4v9a5 5 0 0 0 10 0v-2M17 11l-3 3M17 11l3 3",
  image: "M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  flask: "M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7 15h10",
  mega: "M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1zM17 8a5 5 0 0 1 0 8",
  truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14h.01",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z",
  bot: "M12 3v3M5 9h14v10H5zM9 14h.01M15 14h.01M2 13v3M22 13v3",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14.1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.3 7.2l-.1-.1A2 2 0 1 1 7 4.3l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  factory: "M2 21V10l6 4V10l6 4V6l8 4v11zM6 17h.01M11 17h.01M16 17h.01",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  plus: "M12 5v14M5 12h14",
  x: "M18 6 6 18M6 6l12 12",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
  play: "M6 4l14 8-14 8z",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  ext: "M14 3h7v7M10 14 21 3M19 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6",
  send: "M3 11.5 21 3l-8.5 18-2.2-7.3z",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6",
  alert: "M12 9v4M12 17h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  phone: "M7 2h10v20H7zM11 18h2",
  chevron: "M15 18l-6-6 6-6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  store: "M4 9h16l-1.5-5h-13zM4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M10 20v-5h4v5",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M18 14.2a7 7 0 0 1 4 6.8",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  share: "M4 12v8h16v-8M12 3v13M7 8l5-5 5 5",
};
const icon = (name, cls) => s("svg", { class: `ico ${cls || ""}`, viewBox: "0 0 24 24", "aria-hidden": "true" }, s("path", { d: ICONS[name] || ICONS.info }));

// ---------- data ----------
async function api(path, opts) {
  const r = await fetch(path, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path.startsWith("/api/app")) { showLogin(); throw new Error("signed_out"); }
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { status: r.status });
  return j;
}
const get = (op, params) => api(`/api/app?${new URLSearchParams({ op, ...(params || {}) })}`);
const post = (body) => api("/api/app", { method: "POST", body: JSON.stringify(body) });
const tool = async (name, args) => (await post({ op: "tool", name, args })).result;

// ---------- formatting ----------
const nf = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 2 });
const fmt = (v) => (v == null || v === "" ? "" : typeof v === "number" ? nf.format(v) : String(v));
const money = (v) => (v == null || v === "" ? "–" : `${nf.format(Math.round(Number(v) * 100) / 100)} ₪`);
const DAY = 864e5;
function ago(iso) {
  if (!iso) return "";
  const t = Date.parse(iso); if (!t) return String(iso);
  const d = Date.now() - t, m = Math.round(d / 6e4);
  if (m < 1) return "עכשיו";
  if (m < 60) return m === 1 ? "לפני דקה" : `לפני ${m} דקות`;
  const hr = Math.round(m / 60);
  if (hr < 24) return hr === 1 ? "לפני שעה" : hr === 2 ? "לפני שעתיים" : `לפני ${hr} שעות`;
  const dd = Math.round(hr / 24);
  if (dd === 1) return "אתמול";
  if (dd < 7) return `לפני ${dd} ימים`;
  return new Date(t).toLocaleDateString("he-IL", { day: "numeric", month: "short" });
}
const stamp = (iso) => (iso ? new Date(iso).toLocaleString("he-IL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
function dueInfo(d) {
  if (!d) return null;
  const days = Math.round((Date.parse(d) - Date.parse(new Date().toISOString().slice(0, 10))) / DAY);
  const text = days === 0 ? "היום" : days === 1 ? "מחר" : days === -1 ? "אתמול" : days < 0 ? `באיחור ${-days} ימים` : days < 14 ? `בעוד ${days} ימים` : new Date(d).toLocaleDateString("he-IL", { day: "numeric", month: "short", year: days > 300 ? "numeric" : undefined });
  return { text, cls: days < 0 ? "late" : days <= 3 ? "soon" : "" };
}
const byWho = (by) => {
  if (!by) return "";
  if (ME && by === ME.id) return "את/ה";
  if (SCHEMA && SCHEMA.people && SCHEMA.people[by]) return SCHEMA.people[by];
  if (by === "claude") return "Claude";
  if (by === "import") return "ייבוא";
  if (by === "app") return "האפליקציה";
  if (by.startsWith("agent:")) { const id = by.slice(6); return (OV && OV.agent_names && OV.agent_names[id]) || id; }
  return by;
};
const pill = (v, txt) => h("span", { class: `pill ${toneOf(v)}` }, txt || label(v));
const T = (type) => SCHEMA.types[type];
const titleOf = (type, r) => (r ? r[T(type).list[0]] ?? r.id : "");

// ---------- text with links: a small, safe markdown (bold, lists, tables, headings, code), URLs and record ids ----------
const ID_PREFIX = { PR: "problem", PD: "product", HK: "hook", CR: "creative", EX: "experiment", CP: "campaign", OR: "order", LN: "learning", TK: "task", AP: "approval", FN: "finance", AG: "agent", RN: "run", SP: "supplier", AC: "action", BR: "brand" };
function inline(text) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(https?:\/\/[^\s)\]，,]+)|\b(PR|PD|HK|CR|EX|CP|OR|LN|TK|AP|FN|AG|RN|SP)-(\d{3,})\b/g;
  let last = 0, m;
  const str = String(text);
  while ((m = re.exec(str))) {
    if (m.index > last) out.push(str.slice(last, m.index));
    if (m[1]) out.push(h("strong", {}, inline(m[2])));
    else if (m[3]) out.push(h("code", {}, m[4]));
    else if (m[5]) { let u = m[5].replace(/[.,;:!?)]+$/, ""); const tail = m[5].slice(u.length); let host = u; try { host = new URL(u).hostname.replace(/^www\./, ""); } catch {} out.push(h("a", { href: u, target: "_blank", rel: "noopener noreferrer", class: "url", title: u }, host)); if (tail) out.push(tail); }
    else { const id = `${m[6]}-${m[7]}`; const type = ID_PREFIX[m[6]]; out.push(h("a", { href: `#${type === "run" ? "agents" : type}/${id}`, class: "idref", onclick: (e) => { e.preventDefault(); openRecordById(type, id); } }, id)); }
    last = re.lastIndex;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}
function md(text) {
  const root = h("div", { class: "md" });
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  let para = [], list = null, listType = null;
  const flushPara = () => { if (para.length) { root.append(h("p", { dir: "auto" }, inline(para.join(" ")))); para = []; } };
  const flushList = () => { if (list) { root.append(list); list = null; listType = null; } };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line)) { flushPara(); flushList(); root.append(h("hr")); continue; }
    const hm = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hm) { flushPara(); flushList(); root.append(h(hm[1].length <= 2 ? "h3" : "h4", { dir: "auto" }, inline(hm[2]))); continue; }
    if (line.startsWith("|") && lines[i + 1] && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushPara(); flushList();
      const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const head = cells(line); i += 1;
      const body = [];
      while (lines[i + 1] && lines[i + 1].trim().startsWith("|")) { i += 1; body.push(cells(lines[i])); }
      root.append(h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((c) => h("th", {}, inline(c))))), h("tbody", {}, body.map((r) => h("tr", {}, r.map((c) => h("td", {}, inline(c)))))))));
      continue;
    }
    const lm = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(raw);
    if (lm) {
      flushPara();
      const type = /\d/.test(lm[2]) ? "ol" : "ul";
      const nested = lm[1].length >= 2 && list && list.lastElementChild;
      if (nested) {
        const parent = list.lastElementChild;
        let sub = parent.querySelector(":scope > ul, :scope > ol");
        if (!sub) { sub = h(type); parent.append(sub); }
        sub.append(h("li", { dir: "auto" }, inline(lm[3])));
        continue;
      }
      if (!list || listType !== type) { flushList(); list = h(type); listType = type; }
      list.append(h("li", { dir: "auto" }, inline(lm[3])));
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return root;
}
// "→ step" lines at the end of an assistant answer become tappable suggestions.
function splitSuggestions(text) {
  const lines = String(text || "").split("\n");
  const sug = [];
  while (lines.length && (/^\s*→\s*/.test(lines[lines.length - 1]) || !lines[lines.length - 1].trim())) { const l = lines.pop(); if (l.trim()) sug.unshift(l.replace(/^\s*→\s*/, "").trim()); }
  return { body: lines.join("\n"), suggestions: sug };
}

// ---------- toasts, sheets, dialogs ----------
let toasts;
function toast(msg, opts = {}) {
  if (!toasts || !toasts.isConnected) { toasts = h("div", { class: "toasts", role: "status", "aria-live": "polite" }); document.body.append(toasts); }
  const t = h("div", { class: `toast ${opts.bad ? "bad" : ""}` }, h("span", {}, msg), opts.action ? h("button", { onclick: () => { opts.action.run(); t.remove(); } }, opts.action.label) : null);
  toasts.append(t);
  setTimeout(() => t.remove(), opts.ms || 4200);
}
const SHEETS = [];
function sheet({ kicker, title, body, foot, cls, onClose, actions }) {
  const scrim = h("div", { class: "scrim" });
  const close = async (force) => {
    if (!force && onClose && (await onClose()) === false) return;
    el.classList.remove("in"); scrim.classList.remove("in");
    setTimeout(() => { el.remove(); scrim.remove(); }, 230);
    const i = SHEETS.indexOf(api_); if (i >= 0) SHEETS.splice(i, 1);
    document.body.style.overflow = SHEETS.length ? "hidden" : "";
  };
  const bodyEl = h("div", { class: "sheet-body" }, body);
  const footEl = foot ? h("div", { class: "sheet-foot" }, foot) : null;
  const titleEl = h("h2", { dir: "auto" }, title || "");
  const kickerEl = h("div", { class: "kicker" }, kicker || "");
  const actionsEl = h("div", { class: "row-flex" }, actions || []);
  const el = h("div", { class: `sheet ${cls || ""}`, role: "dialog", "aria-modal": "true", "aria-label": typeof title === "string" ? title : "" },
    h("div", { class: "grab", "aria-hidden": "true" }),
    h("div", { class: "sheet-head" }, h("div", { class: "t" }, kickerEl, titleEl), actionsEl, h("button", { class: "btn ghost icon", "aria-label": "סגירה", onclick: () => close() }, icon("x"))),
    bodyEl, footEl);
  scrim.addEventListener("click", () => close());
  document.body.append(scrim, el);
  document.body.style.overflow = "hidden";
  requestAnimationFrame(() => { scrim.classList.add("in"); el.classList.add("in"); });
  const api_ = { el, close, body: bodyEl, setBody: (n) => bodyEl.replaceChildren(...[n].flat(Infinity).filter(Boolean)), setFoot: (n) => { if (footEl) footEl.replaceChildren(...[n].flat(Infinity).filter(Boolean)); }, setTitle: (t) => { titleEl.textContent = t; }, setKicker: (k) => kickerEl.replaceChildren(...[k].flat(Infinity).filter(Boolean)), setActions: (a) => actionsEl.replaceChildren(...[a].flat(Infinity).filter(Boolean)) };
  SHEETS.push(api_);
  return api_;
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && SHEETS.length) SHEETS[SHEETS.length - 1].close(); });
function ask({ title, lead, placeholder, required, ok, danger, value }) {
  return new Promise((resolve) => {
    let done = false;
    const ta = h("textarea", { placeholder: placeholder || "", dir: "auto" }, value || "");
    const err = h("div", { class: "err" });
    const finish = (v) => { done = true; resolve(v); d.close(true); };
    const d = sheet({
      cls: "dialog", title,
      body: [lead ? h("p", { class: "lead" }, lead) : null, placeholder !== false ? ta : null, err],
      foot: [h("button", { class: "btn ghost", onclick: () => finish(null) }, "ביטול"),
        h("button", { class: `btn ${danger ? "danger" : "primary"}`, onclick: () => { const v = ta.value.trim(); if (required && !v) { err.textContent = required; ta.focus(); return; } finish(v); } }, ok || "אישור")],
      onClose: () => { if (!done) resolve(null); return true; },
    });
    if (placeholder !== false) setTimeout(() => ta.focus(), 260);
  });
}
const confirmDialog = (title, lead, ok, danger) => ask({ title, lead, placeholder: false, ok, danger }).then((v) => v !== null);

// ---------- sign in ----------
// Email and password; the owner can also leave the email empty and use the passcode.
function showLogin(msg) {
  if (location.hash.startsWith("#invite/")) return showInvite(location.hash.slice(8));
  $root.replaceChildren(h("div", { class: "login" }, h("form", {
    class: "card",
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      const err = f.querySelector(".err");
      f.querySelector("button").disabled = true;
      try { await api("/api/session", { method: "POST", body: JSON.stringify({ email: f.email.value.trim(), password: f.password.value }) }); boot(); } catch (x) { err.textContent = x.status === 429 ? x.message : f.email.value.trim() ? "האימייל או הסיסמה שגויים." : "הקוד לא נכון. נסו שוב."; f.querySelector("button").disabled = false; }
    },
  }, h("div", { class: "brandmark" }, "HQ"), h("h1", {}, "Store HQ"), h("p", { class: "muted" }, "כניסה לצוות"),
  h("input", { type: "email", name: "email", placeholder: "אימייל", autocomplete: "username", dir: "ltr", autofocus: true }),
  h("input", { type: "password", name: "password", placeholder: "סיסמה", autocomplete: "current-password", required: true }),
  h("p", { class: "xs muted" }, "הבעלים יכולים להשאיר את האימייל ריק ולהיכנס עם קוד הגישה."),
  h("p", { class: "err" }, msg || ""), h("button", { class: "btn primary block", type: "submit" }, "כניסה"))));
}
// An invite link (#invite/<token>): the person picks their email and password and is in.
async function showInvite(token) {
  const box = h("div", { class: "login" });
  $root.replaceChildren(box);
  let info;
  try { info = await api(`/api/session?invite=${encodeURIComponent(token)}`); } catch (e) {
    box.replaceChildren(h("div", { class: "card empty" }, icon("alert"), h("b", {}, "הקישור לא עובד"), h("p", { class: "small" }, e.message), h("a", { class: "btn", href: "#", onclick: () => { history.replaceState(null, "", "/"); showLogin(); } }, "למסך הכניסה")));
    return;
  }
  box.replaceChildren(h("form", {
    class: "card",
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target, err = f.querySelector(".err");
      if (f.password.value !== f.password2.value) { err.textContent = "הסיסמאות לא זהות."; return; }
      f.querySelector("button").disabled = true;
      try {
        await api("/api/session", { method: "POST", body: JSON.stringify({ op: "accept", token, email: f.email.value.trim(), password: f.password.value }) });
        history.replaceState(null, "", "/#overview"); boot();
      } catch (x) { err.textContent = x.message; f.querySelector("button").disabled = false; }
    },
  }, h("div", { class: "brandmark" }, "HQ"), h("h1", {}, `שלום ${info.name}`),
  h("p", { class: "muted" }, info.reset ? "בחרו סיסמה חדשה לכניסה ל-Store HQ." : "הוזמנת ל-Store HQ. בחרו את האימייל והסיסמה שבהם תיכנסו."),
  h("input", { type: "email", name: "email", placeholder: "אימייל", autocomplete: "username", dir: "ltr", required: true, value: info.email || "" }),
  h("input", { type: "password", name: "password", placeholder: "סיסמה (8 תווים לפחות)", autocomplete: "new-password", minlength: "8", required: true }),
  h("input", { type: "password", name: "password2", placeholder: "שוב את הסיסמה", autocomplete: "new-password", minlength: "8", required: true }),
  h("p", { class: "err" }), h("button", { class: "btn primary block", type: "submit" }, info.reset ? "שמירה וכניסה" : "הצטרפות")));
}

// ---------- navigation ----------
const NAV = [
  { items: [["overview", "היום", "home"], ["approval", "אישורים", "checkc"], ["action", "מוכן לביצוע", "send"], ["task", "משימות", "list"], ["ask", "העוזר", "spark"]] },
  { group: "מחקר ומוצר", items: [["problem", "בעיות וכאבים", "target"], ["product", "מוצרים", "box"], ["supplier", "ספקים", "factory"], ["hook", "ספריית הוקים", "hook"]] },
  { group: "חנות", items: [["brand", "מותגים וחנויות", "store"]] },
  { group: "שיווק", items: [["creative", "קריאייטיב", "image"], ["experiment", "ניסויים", "flask"], ["campaign", "קמפיינים", "mega"]] },
  { group: "תפעול וכסף", items: [["order", "הזמנות", "truck"], ["finance", "כספים", "wallet"]] },
  { group: "המערכת", items: [["learning", "לקחים", "bulb"], ["agents", "סוכנים", "bot"], ["users", "משתמשים", "users"], ["settings", "הגדרות", "gear"]] },
];
const VIEW_TITLE = Object.fromEntries(NAV.flatMap((g) => g.items.map(([v, t]) => [v, t])));
const ICON_OF = Object.fromEntries(NAV.flatMap((g) => g.items.map(([v, , i]) => [v, i])));
ICON_OF.run = "bot"; ICON_OF.agent = "bot";

const navOk = ([v]) => v !== "users" || (ME && ME.admin);

function searchBox() {
  const res = h("div", { class: "search-results card hide" });
  let timer, items = [], sel = -1;
  const input = h("input", { type: "search", placeholder: "חיפוש בכל המערכת…", "aria-label": "חיפוש", dir: "auto",
    oninput: () => { clearTimeout(timer); timer = setTimeout(run, 220); },
    onkeydown: (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); items.forEach((a, i) => a.classList.toggle("on", i === sel)); }
      if (e.key === "Enter" && items[Math.max(sel, 0)]) { e.preventDefault(); items[Math.max(sel, 0)].click(); }
      if (e.key === "Escape") { input.value = ""; res.classList.add("hide"); }
    },
    onblur: () => setTimeout(() => res.classList.add("hide"), 180) });
  async function run() {
    const q = input.value.trim();
    if (!q) { res.classList.add("hide"); return; }
    const { results } = await get("search", { q }).catch(() => ({ results: [] }));
    sel = -1;
    items = results.slice(0, 12).map((r) => h("a", { href: `#${r.type}/${r.id}`, onclick: () => { res.classList.add("hide"); input.value = ""; } }, icon(ICON_OF[r.type] || "info", "sm"), h("span", { class: "t", dir: "auto" }, r.title), h("span", { class: "tag ltr" }, r.id)));
    res.replaceChildren(...(items.length ? items : [h("div", { class: "empty small" }, "לא נמצא כלום.")]));
    res.classList.remove("hide");
  }
  return h("div", { class: "search" }, icon("search", "sm"), input, res);
}

function shell(view) {
  const on = (v) => view === v || (view === "agent" && v === "agents") || (view === "run" && v === "agents");
  const count = (v) => (v === "approval" ? null : v === "agents" ? COUNTS.agent : v === "task" ? OV && OV.open_tasks_count : COUNTS[v]);
  const side = h("nav", { class: "side", "aria-label": "ניווט" },
    h("div", { class: "brand" }, h("span", { class: "brandmark" }, "HQ"), "Store HQ"),
    searchBox(),
    NAV.map((g) => [g.group ? h("div", { class: "grp" }, g.group) : h("div", { class: "grp", "aria-hidden": "true" }, ""),
      g.items.filter(navOk).map(([v, t, i]) => h("a", { href: `#${v}`, class: on(v) ? "on" : "", "aria-current": on(v) ? "page" : null }, icon(i), h("span", {}, t),
        v === "approval" && PENDING ? h("span", { class: "badge", "aria-label": `${PENDING} ממתינים` }, PENDING) : count(v) ? h("span", { class: "n" }, count(v)) : null))]),
    h("div", { class: "foot" }, h("a", { href: "#settings", class: "me" }, icon("user"), h("span", {}, ME.name), h("span", { class: "n" }, ME.owner ? "בעלים" : SCHEMA.roles[ME.role] || "")), h("a", { href: "#", onclick: async (e) => { e.preventDefault(); await api("/api/session", { method: "DELETE" }); showLogin(); } }, icon("logout"), h("span", {}, "יציאה"))));
  const title = VIEW_TITLE[view] || (SCHEMA.types[view] ? SCHEMA.types[view].label : "Store HQ");
  const top = h("header", { class: "topbar" }, h("span", { class: "brandmark", "aria-hidden": "true" }, "HQ"), h("h1", {}, title),
    h("button", { class: "btn ghost icon", "aria-label": "חיפוש", onclick: openSearchSheet }, icon("search")),
    h("button", { class: "btn ghost icon", "aria-label": "רענון", onclick: () => route() }, icon("refresh")));
  const tab = (v, text, ic, badge) => h("a", { href: `#${v}`, class: `tab${on(v) ? " on" : ""}`, "aria-current": on(v) ? "page" : null }, icon(ic), h("span", {}, text), badge ? h("span", { class: "badge" }, badge) : null);
  const inMore = !["overview", "approval", "task", "ask"].includes(view);
  const tabs = h("nav", { class: "tabbar", "aria-label": "ניווט ראשי" },
    tab("overview", "היום", "home"), tab("approval", "אישורים", "checkc", PENDING || null), h("button", { class: `tab${view === "ask" ? " on" : ""}`, onclick: () => openAssistant() }, icon("spark"), h("span", {}, "העוזר")), tab("task", "משימות", "list"),
    h("button", { class: `tab${inMore ? " on" : ""}`, onclick: openMenuSheet }, icon("grid"), h("span", {}, "עוד")));
  const main = h("main", { id: "main" }, h("div", { class: "skel" }, h("i"), h("i"), h("i"), h("i")));
  $root.replaceChildren(h("div", { class: "app" }, side, h("div", {}, top, main), tabs));
  window.onscroll = () => top.classList.toggle("scrolled", window.scrollY > 4);
  if (navigator.setAppBadge) (PENDING ? navigator.setAppBadge(PENDING) : navigator.clearAppBadge()).catch(() => {});
  return main;
}
function openMenuSheet() {
  const body = h("div", { class: "menu-sheet" }, NAV.slice(1).map((g) => [h("div", { class: "grp" }, g.group),
    h("div", { class: "grid" }, g.items.filter(navOk).map(([v, t, i]) => h("a", { href: `#${v}`, class: "menu-item", onclick: () => m.close(true) }, icon(i), t, COUNTS[v] ? h("span", { class: "n" }, COUNTS[v]) : null)))]),
  h("div", { class: "grp" }, ""), h("a", { href: "#", class: "btn block", onclick: async (e) => { e.preventDefault(); await api("/api/session", { method: "DELETE" }); m.close(true); showLogin(); } }, icon("logout"), "יציאה"));
  const m = sheet({ title: "כל המסכים", body });
}
function openSearchSheet() {
  const box = searchBox();
  const m = sheet({ title: "חיפוש", body: box, cls: "full" });
  box.addEventListener("click", (e) => { if (e.target.closest("a")) m.close(true); });
  setTimeout(() => box.querySelector("input").focus(), 260);
}

// ---------- approvals ----------
const ASK_NOTE = {
  approved: { title: "אישור", lead: "הבקשה תהפוך למשימת ביצוע.", placeholder: "הערה לביצוע (לא חובה)", ok: "לאשר" },
  changes: { title: "להחזיר לתיקון", lead: "הסוכן יתקן את הבקשה לפי ההערה, והיא תחזור אליך.", placeholder: "מה לשנות?", required: "צריך לכתוב מה לשנות.", ok: "להחזיר לתיקון" },
  rejected: { title: "דחייה", lead: "הסיבה נשמרת כלקח, כדי שהסוכנים לא יבקשו שוב את אותו דבר.", placeholder: "למה לא?", required: "צריך לכתוב סיבה, הסוכנים לומדים ממנה.", ok: "לדחות", danger: true },
};
async function decideApproval(id, decision, after) {
  const note = await ask(ASK_NOTE[decision]);
  if (note === null) return false;
  try { await tool("decide_approval", { id, decision, note: note || undefined }); } catch (e) { toast(e.message, { bad: true }); return false; }
  toast(decision === "approved" ? "אושר. נוצרה משימת ביצוע." : decision === "rejected" ? "נדחה. הסיבה נשמרה כלקח." : "הוחזר לתיקון.");
  if (after) after(); else route();
  return true;
}
const decisionButtons = (id, after) => h("div", { class: "decide" },
  h("button", { class: "btn good", type: "button", onclick: () => decideApproval(id, "approved", after) }, icon("check", "sm"), "אישור"),
  h("button", { class: "btn", type: "button", onclick: () => decideApproval(id, "changes", after) }, "לתקן"),
  h("button", { class: "btn danger", type: "button", onclick: () => decideApproval(id, "rejected", after) }, "דחייה"));
function approvalCard(a) {
  return h("article", { class: `card approval-card ${a.kind || ""}` },
    h("div", { class: "row-flex" }, pill(a.kind), a.status && a.status !== "pending" ? pill(a.status) : null, h("span", { class: "grow" }), a.cost != null ? h("span", { class: "cost num" }, money(a.cost)) : null),
    h("h3", { dir: "auto" }, h("a", { href: `#approval/${a.id}` }, a.title)),
    a.recommendation ? h("div", { class: "rec" }, md(String(a.recommendation).slice(0, 360) + (String(a.recommendation).length > 360 ? "…" : ""))) : null,
    h("div", { class: "xs faint" }, `${byWho(a.by || a.created_by)} · ${ago(a.created)} · `, h("span", { class: "ltr" }, a.id)),
    ["pending", undefined].includes(a.status) && ME.admin ? decisionButtons(a.id) : null);
}

// ---------- home ----------
const firstName = (n) => String(n || "").split(" ")[0];
function greeting() {
  const hr = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" }));
  return hr < 5 ? "לילה טוב" : hr < 12 ? "בוקר טוב" : hr < 17 ? "צהריים טובים" : hr < 21 ? "ערב טוב" : "לילה טוב";
}
function scoreRing(score, opts = {}) {
  const v = Number(score) || 0, r = 20, c = 2 * Math.PI * r, frac = Math.max(0, Math.min(1, (v - 1) / 4));
  const cls = opts.veto ? "veto" : v >= 4 ? "" : v >= 3 ? "mid" : "low";
  return h("div", { class: `ring ${cls} ${opts.big ? "big" : ""}`, role: "img", "aria-label": `ציון ${fmt(v)} מתוך 5` },
    s("svg", { viewBox: "0 0 48 48" }, s("circle", { class: "track", cx: 24, cy: 24, r, fill: "none", "stroke-width": 5 }), s("circle", { class: "val", cx: 24, cy: 24, r, fill: "none", "stroke-width": 5, "stroke-dasharray": `${c * frac} ${c}` })),
    h("div", { class: "lbl" }, h("span", {}, score == null ? "–" : fmt(v), opts.big ? h("small", {}, "מתוך 5") : null)));
}
// What the assistant would suggest from the data alone (no AI call): missing data, overdue work, decisions.
function homeSuggestions(o) {
  const out = [];
  if (o.approvals_pending.length) out.push({ text: `${o.approvals_pending.length === 1 ? "בקשה אחת מחכה" : `${o.approvals_pending.length} בקשות מחכות`} להחלטה שלך`, href: "#approval" });
  const late = o.open_tasks.filter((t) => t.due && dueInfo(t.due).cls === "late");
  if (late.length) out.push({ text: `${late.length} משימות באיחור`, href: "#task" });
  const top = o.top_products[0];
  if (top) out.push({ text: `לבקש מהעוזר את הצעד הבא ל"${top.name.split(":")[0]}"`, ask: `מה הצעד הבא הכי חשוב עבור ${top.id}? אם צריך להריץ סוכן, תציע איזה.`, ctx: { type: "product", id: top.id } });
  if (!o.tests.running && o.counts.product) out.push({ text: "עוד אין ניסוי רץ. לבקש תוכנית לניסוי ראשון", ask: "תציע ניסוי ראשון זול למוצר המוביל: השערה, ערוץ, תקציב וקריטריון הצלחה. אל תשמור עדיין." });
  return out.slice(0, 4);
}
async function viewOverview() {
  const o = OV = await get("overview");
  COUNTS = o.counts; PENDING = o.approvals_pending.length;
  const today = new Date().toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jerusalem" });
  const k = (label_, v, href, hint) => h("a", { class: "kpi", href }, h("div", { class: "k" }, label_), h("div", { class: `v ${!v ? "zero" : ""}` }, v == null ? "–" : typeof v === "number" ? fmt(v) : v), hint ? h("div", { class: "h" }, hint) : null);
  const stages = o.products_by_stage;
  const inPipe = Object.entries(stages).filter(([st]) => st !== "killed").reduce((a, [, n]) => a + n, 0);

  // 1. approvals
  const approvals = h("section", { "aria-labelledby": "h-appr" },
    h("div", { class: "section-title" }, h("h2", { id: "h-appr" }, "ממתין לאישורך"), h("span", { class: `count ${PENDING ? "" : "zero"}` }, PENDING), h("a", { class: "more", href: "#approval" }, "כל הבקשות")),
    PENDING ? h("div", { class: "stack" }, o.approvals_pending.map((a) => approvalCard(a)))
      : h("div", { class: "card empty good" }, icon("checkc"), h("b", {}, "אין החלטות שמחכות לך"), h("span", { class: "small" }, "הסוכנים מעבירים לכאן רק כסף, פרסום, משפט, מותג ופניות החוצה. תקבל התראה כשיגיע משהו."),
        o.approvals_changes ? h("p", { class: "small mt" }, `${o.approvals_changes} בקשות הוחזרו לתיקון ומחכות לסוכנים.`) : null));

  // 1b. prepared steps: what only the owner can do, ready to tap
  const ready = o.actions_ready || [];
  const mins = ready.reduce((a, x) => a + (x.minutes || 0), 0);
  const prepared = ready.length || o.actions_waiting_reply ? h("section", { "aria-labelledby": "h-act" },
    h("div", { class: "section-title" }, h("h2", { id: "h-act" }, "מוכן לך בלחיצה"), h("span", { class: `count ${ready.length ? "" : "zero"}` }, ready.length), h("a", { class: "more", href: "#action" }, "הכל")),
    h("div", { class: "card" }, h("div", { class: "card-body stack" },
      ready.length ? h("p", { class: "small muted" }, `הכל מוכן: קישורים, ערכים להעתקה וטיוטות.${mins ? ` בסך הכל כ-${mins} דקות שלך.` : ""}`) : null,
      ...ready.map(actionCard),
      o.actions_waiting_reply ? h("a", { class: "small", href: "#action" }, `${o.actions_waiting_reply} פניות מחכות לתשובה`) : null))) : null;

  // 2. daily brief + what happened
  const briefEl = o.daily_brief ? (() => {
    const { body } = splitSuggestions(o.daily_brief.text);
    const box = h("div", { class: "brief clamped" }, md(body));
    const toggle = h("button", { class: "link-btn small", onclick: () => { box.classList.toggle("clamped"); toggle.textContent = box.classList.contains("clamped") ? "להמשך קריאה" : "לצמצם"; } }, "להמשך קריאה");
    return h("div", { class: "card" }, h("div", { class: "card-head" }, h("span", { class: "avatar" }, icon("bot")), h("h3", {}, "הסיכום היומי של מנהל העסק"), h("span", { class: "xs faint" }, ago(o.daily_brief.at))), h("div", { class: "card-body" }, box, toggle));
  })() : null;
  const runs = o.recent_runs || [];
  const activity = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "מה הסוכנים עשו ב-24 השעות האחרונות"), h("a", { class: "small", href: "#agents" }, "לכל הסוכנים")),
    h("div", { class: "card-body" }, runs.length ? h("ul", { class: "timeline" }, runs.map((r) => h("li", {},
      h("span", { class: `avatar ${r.status === "failed" ? "bad" : ""}` }, icon(r.status === "failed" ? "alert" : "bot")),
      h("a", { href: `#run/${r.id}`, onclick: (e) => { e.preventDefault(); openRecordById("run", r.id); } }, h("div", { class: "row-flex" }, h("span", { class: "who" }, r.agent_name), r.status !== "done" ? runPill(r.status) : null, h("span", { class: "xs faint" }, ago(r.started))),
        h("div", { class: "what", dir: "auto" }, lastParagraph(r.summary)))))) : h("p", { class: "muted small" }, `לא היו ריצות ביממה האחרונה. ${o.agents_active || 0} סוכנים פעילים ורצים לפי התזמון שלהם.`)));

  // 3. numbers
  const kpis = h("section", {}, h("div", { class: "section-title" }, h("h2", {}, "המספרים")), h("div", { class: "kpis" },
    k("מוצרים בצנרת", inPipe, "#product", Object.entries(stages).map(([st, n]) => `${label(st)} ${n}`).join(" · ")),
    k("ניסויים רצים", o.tests.running, "#experiment", o.tests.spend ? `הוצאה ${money(o.tests.spend)}` : "עוד לא התחילו"),
    k("הזמנות 30 יום", o.orders_30d.count, "#order", o.orders_30d.stuck_over_5_days ? `${o.orders_30d.stuck_over_5_days} תקועות` : o.orders_30d.count ? "" : "החנות עוד לא באוויר"),
    k("הכנסות 30 יום", o.orders_30d.revenue ? money(o.orders_30d.revenue) : 0, "#finance", o.tests.roas ? `ROAS ניסויים ${fmt(o.tests.roas)}` : "")));

  // 4. side column: suggestions, top product, tasks, learnings
  const sugg = homeSuggestions(o);
  const suggestions = sugg.length ? h("div", { class: "card" }, h("div", { class: "card-head" }, h("span", { class: "avatar" }, icon("spark")), h("h3", {}, "העוזר מציע")),
    h("div", { class: "card-body stack" }, sugg.map((x) => x.href ? h("a", { class: "btn block", href: x.href }, x.text) : h("button", { class: "btn block", onclick: () => openAssistant({ prompt: x.ask, ctx: x.ctx }) }, icon("spark", "sm"), x.text)))) : null;
  const top = o.top_products;
  const products = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "המוצרים המובילים"), h("a", { class: "small", href: "#product" }, "לכל המוצרים")),
    h("div", { class: "card-body" }, top.length ? h("div", { class: "stack" }, top.map((p) => h("a", { class: "row-flex", href: `#product/${p.id}` }, scoreRing(p.score), h("div", { class: "grow" }, h("div", { class: "small", dir: "auto" }, h("b", {}, p.name)), pill(p.stage))))) : h("p", { class: "muted small" }, "עוד אין מוצרים עם ציון.")));
  const tasks = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "משימות קרובות"), h("a", { class: "small", href: "#task" }, "לכל המשימות")),
    h("div", { class: "card-body" }, o.open_tasks.length ? h("div", { class: "stack" }, o.open_tasks.slice(0, 6).map((t) => taskLine(t, () => route()))) : h("p", { class: "muted small" }, "אין משימות פתוחות.")));
  const learnings = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "לקחים אחרונים"), h("a", { class: "small", href: "#learning" }, "לכולם")),
    h("div", { class: "card-body" }, o.recent_learnings.length ? h("ul", { class: "timeline" }, o.recent_learnings.slice(0, 3).map((l) => h("li", {}, h("span", { class: "avatar" }, icon("bulb")), h("a", { href: `#learning/${l.id}` }, h("div", { class: "what", dir: "auto" }, l.insight), h("div", { class: "xs faint" }, label(l.topic)))))) : h("p", { class: "muted small" }, "עוד אין לקחים.")));

  return [
    h("div", { class: "page-head hello" }, h("div", {}, h("h1", {}, `${greeting()}, ${firstName(ME.name)}`), h("div", { class: "sub" }, today, PENDING ? ` · ${PENDING === 1 ? "החלטה אחת מחכה לך" : `${PENDING} החלטות מחכות לך`}` : " · אין החלטות פתוחות"))),
    h("div", { class: "home-grid" },
      h("div", { class: "stack-lg" }, approvals, prepared, briefEl || null, activity, kpis),
      h("div", { class: "stack-lg" }, suggestions, products, tasks, learnings)),
  ];
}
function lastParagraph(text) {
  const t = String(text || "").replace(/\*\*/g, "");
  const m = /סיכום (?:ה)?ריצה:?\s*([\s\S]+)$/.exec(t);
  const s_ = (m ? m[1] : t.split(/\n\s*\n/)[0]).replace(/\s+/g, " ").trim();
  return s_.length > 220 ? `${s_.slice(0, 220)}…` : s_;
}
function taskLine(t, after) {
  const d = dueInfo(t.due);
  const box = h("button", { class: `check ${t.status === "done" ? "on" : ""}`, "aria-label": t.status === "done" ? "לסמן כפתוחה" : "לסמן כבוצעה", onclick: async (e) => {
    e.stopPropagation(); e.preventDefault();
    const was = t.status, next = was === "done" ? "todo" : "done";
    box.classList.toggle("on", next === "done");
    try {
      await tool("save_record", { type: "task", id: t.id, fields: { status: next } });
      toast(next === "done" ? "סומנה כבוצעה" : "נפתחה מחדש", { action: { label: "ביטול", run: async () => { await tool("save_record", { type: "task", id: t.id, fields: { status: was } }); (after || route)(); } } });
      setTimeout(() => (after || route)(), 600);
    } catch (x) { toast(x.message, { bad: true }); box.classList.toggle("on", was === "done"); }
  } }, icon("check"));
  return h("div", { class: "row-flex" }, box, h("a", { class: "grow small", href: `#task/${t.id}`, dir: "auto" }, t.title),
    t.status === "doing" || t.status === "waiting" ? pill(t.status) : null, d ? h("span", { class: `xs due ${d.cls}` }, d.text) : null);
}

// ---------- lists ----------
// How each type shows as a row: its title, the status that colours it, small facts, numbers on the side, the filter.
const ROW = {
  problem: { status: "status", meta: ["niche", "regulated", "audience"], stats: [["severity", "חומרה", (v) => `${v}/5`], ["frequency", "שכיחות", (v) => `${fmt(v)}%`]], filter: "status" },
  product: { status: "stage", meta: ["veto"], stats: [["price", "מחיר", money], ["cost", "עלות", money]], filter: "stage", ring: true },
  supplier: { status: "status", meta: ["kind", "platform", "product"], stats: [["unit_cost", "יחידה", money], ["shipping_il", "משלוח", money], ["shipping_days", "ימים", fmt]], filter: "status" },
  hook: { status: "source", meta: ["hook_type", "proof", "format"], stats: [["longevity_days", "ימי ריצה", fmt], ["our_ctr", "CTR", (v) => `${fmt(v)}%`], ["our_cpa", "CPA", money]], filter: "hook_type", clamp: true },
  creative: { status: "status", meta: ["kind", "ai_tool", "product"], stats: [["ctr", "CTR", (v) => `${fmt(v)}%`], ["hook_rate", "Hook", (v) => `${fmt(v)}%`], ["cpa", "CPA", money]], filter: "status" },
  experiment: { status: "outcome", meta: ["channel", "start", "product"], stats: [["spend", "הוצאה", money], ["roas", "ROAS", fmt], ["cpa", "CPA", money]], filter: "outcome" },
  campaign: { status: "status", meta: ["platform", "product"], stats: [["daily_budget", "יומי", money], ["spend", "הוצאה", money], ["roas", "ROAS", fmt]], filter: "status" },
  order: { status: "status", meta: ["created", "city", "carrier", "tracking"], stats: [["total", "סכום", money]], filter: "status" },
  learning: { status: "confidence", meta: ["topic", "source"], filter: "topic", clamp: true },
  task: { status: "status", meta: ["area"], filter: "status", check: true },
  approval: { status: "status", meta: ["kind"], stats: [["cost", "עלות", money]], filter: "status" },
  action: { status: "status", meta: ["kind", "channel", "supplier", "due"], stats: [["minutes", "דקות", fmt]], filter: "status" },
  finance: { meta: [], stats: [["revenue", "הכנסות", money], ["ad_spend", "פרסום", money], ["profit", "רווח", money]] },
  run: { status: "status", meta: ["agent", "trigger"], stats: [] },
  brand: { status: "status", meta: ["shop"], stats: [] },
};
function recRow(type, r, after) {
  const cfg = ROW[type] || { meta: [], stats: [] };
  const F = T(type).fields;
  const meta = cfg.meta.filter((k) => r[k] != null && r[k] !== "" && r[k] !== "none").map((k) => F[k] && F[k].type === "select" ? h("span", { class: "tag" }, label(r[k])) : k === "veto" ? pill("killed", r[k]) : F[k] && F[k].type === "ref" ? h("span", { class: "tag ltr" }, r[k]) : F[k] && F[k].type === "date" ? h("span", { class: "tag" }, stamp(r[k]).split(",")[0]) : h("span", { class: "tag", dir: "auto" }, String(r[k]).slice(0, 40)));
  const d = type === "task" ? dueInfo(r.due) : null;
  const stats = (cfg.stats || []).filter(([k]) => r[k] != null && r[k] !== "").map(([k, lbl, f]) => h("div", { class: "stat" }, h("div", { class: "v" }, f(r[k])), h("div", { class: "k" }, lbl)));
  return h("a", { class: `rec-row ${type === "task" && r.status === "done" ? "done" : ""}`, href: `#${type}/${r.id}`, onclick: (e) => { e.preventDefault(); openRecord(type, r); } },
    cfg.check ? taskCheck(r, after) : null,
    cfg.ring ? scoreRing(r.score, { veto: !!r.veto }) : null,
    h("div", { class: "main" }, h("div", { class: `title ${cfg.clamp ? "clamp" : ""}`, dir: "auto" }, titleOf(type, r)),
      h("div", { class: "meta" }, cfg.status && r[cfg.status] && !(type === "task" && r.status === "todo") ? pill(r[cfg.status]) : null, meta, d ? h("span", { class: `due ${d.cls}` }, d.text) : null, h("span", { class: "id" }, r.id), r.updated ? h("span", { class: "faint" }, `· ${ago(r.updated)}`) : null)),
    stats.length ? h("div", { class: "stats" }, stats) : null);
}
function taskCheck(t, after) {
  const b = taskLine(t, after).firstChild;
  return b;
}
const STATUS_ORDER = { task: ["doing", "waiting", "todo", "done"], approval: ["pending", "changes", "approved", "rejected"], action: ["ready", "needs_approval", "waiting_reply", "done", "skipped"] };
async function viewList(type, openId) {
  const TT = T(type);
  const cfg = ROW[type] || {};
  const { records } = await get("list", { type });
  COUNTS[type] = records.length;
  const fk = cfg.filter;
  const opts = fk && TT.fields[fk] && TT.fields[fk].options ? TT.fields[fk].options.filter((o) => records.some((r) => r[fk] === o)) : [];
  const defaultFilter = type === "task" || type === "action" ? "open" : type === "approval" && records.some((r) => r.status === "pending") ? "pending" : "";
  let filter = sessionStorage.getItem(`f:${type}`) ?? defaultFilter;
  if (filter && filter !== "open" && !opts.includes(filter)) filter = defaultFilter;
  let q = "";
  const rowsEl = h("div", { class: "rows" });
  const chipsEl = h("div", { class: "chips", role: "tablist" });
  const draw = () => {
    const ql = q.toLowerCase();
    const closed = type === "action" ? ["done", "skipped"] : ["done"];
    let rows = records.filter((r) => (!filter || (filter === "open" ? !closed.includes(r.status) : r[fk] === filter)) && (!ql || JSON.stringify(r).toLowerCase().includes(ql)));
    if (type === "product") rows.sort((a, b) => (b.stage === "killed" ? -1 : 0) - (a.stage === "killed" ? -1 : 0) || (b.score ?? 0) - (a.score ?? 0));
    if (type === "task" || type === "action") rows.sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const chip = (val, text, n) => h("button", { class: `chip ${filter === val ? "on" : ""}`, role: "tab", "aria-selected": filter === val ? "true" : "false", onclick: () => { filter = val; sessionStorage.setItem(`f:${type}`, val); draw(); } }, text, h("span", { class: "n" }, n));
    chipsEl.replaceChildren(...(opts.length > 1 || type === "task" || type === "action" ? [
      type === "task" || type === "action" ? chip("open", "פתוחות", records.filter((r) => !closed.includes(r.status)).length) : null,
      chip("", "הכל", records.length), ...opts.map((o) => chip(o, label(o), records.filter((r) => r[fk] === o).length))] : []).filter(Boolean));
    const order = STATUS_ORDER[type];
    if (order && (filter === "open" || !filter)) {
      rowsEl.replaceChildren(...order.flatMap((st) => { const g = rows.filter((r) => r.status === st); return g.length ? [h("div", { class: "grp" }, label(st), h("span", { class: "faint" }, g.length)), ...g.map((r) => recRow(type, r, () => route()))] : []; }));
    } else rowsEl.replaceChildren(...rows.map((r) => recRow(type, r, () => route())));
    if (!rows.length) rowsEl.replaceChildren(h("div", { class: "card empty" }, icon(ICON_OF[type] || "info"), h("b", {}, records.length ? "אין התאמות" : `אין עדיין ${TT.label}`), records.length ? "נסה סינון אחר." : "אפשר להוסיף כאן, לבקש מהעוזר או להפעיל סוכן."));
  };
  draw();
  if (openId) { const r = records.find((x) => x.id === openId); if (r) setTimeout(() => openRecord(type, r)); else setTimeout(() => openRecordById(type, openId)); }
  const search = h("div", { class: "search" }, icon("search", "sm"), h("input", { type: "search", placeholder: `חיפוש ב${TT.label}…`, dir: "auto", oninput: (e) => { q = e.target.value.trim(); draw(); } }));
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, TT.label), h("div", { class: "sub" }, subtitle(type, records))),
      TT.readOnly ? null : h("button", { class: "btn primary", onclick: () => openRecord(type, null) }, icon("plus", "sm"), `${TT.one} חדש/ה`)),
    type === "action" ? h("div", { class: "banner info" }, icon("info"), h("p", {}, "כל צעד שרק את/ה יכול/ה לעשות, מוכן מראש: קישור ישיר לדף הנכון, ערכים להעתקה, טיוטת הודעה והנחיה ל-Claude בדפדפן. פניות החוצה נשלחות רק אחרי אישור, ורק בלחיצה שלך.")) : TT.note ? h("div", { class: "banner info" }, icon("info"), h("p", {}, TT.note)) : null,
    h("div", { class: "toolbar" }, search, chipsEl), rowsEl,
  ];
}
function subtitle(type, records) {
  if (type === "product") return `מדורגים לפי ציון המודל (גרסה ${SCHEMA.weights.version || 1}). ציון 1 במרווח או ברגולציה פוסל.`;
  if (type === "task") { const open = records.filter((r) => r.status !== "done").length; const late = records.filter((r) => r.status !== "done" && r.due && dueInfo(r.due).cls === "late").length; return `${open} פתוחות${late ? ` · ${late} באיחור` : ""}`; }
  if (type === "approval") { const p = records.filter((r) => r.status === "pending").length; return p ? `${p} ממתינות להחלטה שלך` : "אין בקשות פתוחות"; }
  if (type === "action") { const ready = records.filter((r) => r.status === "ready"); const mins = ready.reduce((a, r) => a + (r.minutes || 0), 0); const wait = records.filter((r) => r.status === "waiting_reply").length; return `${ready.length} מוכנות לביצוע${mins ? ` · כ-${mins} דקות שלך` : ""}${wait ? ` · ${wait} מחכות לתשובה` : ""}`; }
  return `${records.length} ${records.length === 1 ? "רשומה" : "רשומות"}`;
}

// ---------- record page ----------
async function openRecordById(type, id) {
  try { const r = await get("get", { type, id }); openRecord(type, r); } catch (e) { toast(`${id}: ${e.message === "not_found" ? "לא נמצא" : e.message}`, { bad: true }); }
}
function setHash(h_) { if (location.hash !== h_) history.replaceState(null, "", h_); }
function openRecord(type, rec, opts = {}) {
  const TT = T(type);
  const listHash = `#${type === "run" || type === "agent" ? "agents" : type}`;
  if (rec) setHash(`#${type}/${rec.id}`);
  const prev = { ...CURRENT };
  CURRENT = { view: type, type, id: rec ? rec.id : null };
  let dirty = false;
  const sh = sheet({
    kicker: [icon(ICON_OF[type] || "info", "sm"), TT.one, rec ? h("span", { class: "ltr" }, rec.id) : null],
    title: rec ? String(titleOf(type, rec)).slice(0, 160) : `${TT.one} חדש/ה`,
    body: h("div", { class: "skel" }, h("i"), h("i")),
    foot: [],
    onClose: async () => {
      if (dirty && !(await confirmDialog("לסגור בלי לשמור?", "יש שינויים שלא נשמרו.", "לסגור", true))) return false;
      CURRENT = prev; if (rec) setHash(listHash);
      if (sh.changed) route();
      return true;
    },
  });
  sh.changed = false;
  const showRead = async (r) => {
    dirty = false;
    sh.setTitle(String(titleOf(type, r)).slice(0, 160));
    sh.setActions([
      TT.readOnly ? null : h("button", { class: "btn ghost icon", "aria-label": "עריכה", title: "עריכה", onclick: () => showEdit(r) }, icon("edit")),
      h("button", { class: "btn ghost icon", "aria-label": "לשאול את העוזר על זה", title: "לשאול את העוזר", onclick: () => openAssistant({ ctx: { type, id: r.id } }) }, icon("spark")),
    ]);
    sh.setBody(await readView(type, r, { refresh: async () => { sh.changed = true; const fresh = await get("get", { type, id: r.id }); showRead(fresh); } }));
    sh.setFoot(readFoot(type, r, sh, showEdit));
    sh.el.querySelector(".sheet-foot").classList.toggle("hide", !sh.el.querySelector(".sheet-foot").childElementCount);
  };
  const showEdit = (r) => {
    const { form, collect } = editForm(type, r);
    const err = h("div", { class: "err" });
    form.addEventListener("input", () => { dirty = true; });
    sh.setActions([]);
    sh.setBody([form, err]);
    sh.el.querySelector(".sheet-foot").classList.remove("hide");
    const save = h("button", { class: "btn primary", onclick: async () => {
      err.textContent = "";
      let data; try { data = collect(); } catch (x) { err.textContent = x.message; return; }
      save.disabled = true;
      try {
        const saved = await tool("save_record", { type, id: r ? r.id : undefined, fields: data });
        dirty = false; sh.changed = true;
        toast(r ? "נשמר" : `נוצר ${saved.id}`);
        if (!r) { CURRENT = { view: type, type, id: saved.id }; setHash(`#${type}/${saved.id}`); sh.setKicker([icon(ICON_OF[type] || "info", "sm"), TT.one, h("span", { class: "ltr" }, saved.id)]); }
        showRead(saved);
      } catch (x) { err.textContent = x.message; save.disabled = false; err.scrollIntoView({ block: "nearest" }); }
    } }, "שמירה");
    sh.setFoot([h("button", { class: "btn ghost", onclick: async () => { if (dirty && !(await confirmDialog("לבטל את השינויים?", "", "לבטל", true))) return; if (r) showRead(r); else sh.close(true); } }, "ביטול"), save]);
  };
  if (rec && !opts.edit) showRead(rec); else showEdit(rec);
  return sh;
}
function readFoot(type, r, sh) {
  const out = [];
  if (type === "approval" && ["pending", "changes"].includes(r.status) && ME.admin) out.push(decisionButtons(r.id, () => { sh.changed = true; sh.close(true); route(); }));
  if (type === "agent") out.push(h("button", { class: "btn primary", onclick: (e) => runAgent(r, e.currentTarget) }, icon("play", "sm"), "להריץ עכשיו"));
  if (type === "action") out.push(...actionFoot(r, sh));
  if (type === "brand") out.push(...brandActions(r, sh));
  if (type === "task" && r.status !== "done") out.push(h("button", { class: "btn good", onclick: async () => { await tool("save_record", { type: "task", id: r.id, fields: { status: "done" } }); toast("סומנה כבוצעה"); sh.changed = true; sh.close(true); } }, icon("check", "sm"), "סימון כבוצעה"));
  return out;
}

// The readable view of a record.
async function readView(type, r, ctx) {
  const TT = T(type), F = TT.fields;
  const parts = [];
  const shown = new Set([TT.list[0], "id", "created", "created_by", "updated", "updated_by"]);
  const statusKey = (ROW[type] || {}).status;
  const head = h("div", { class: "row-flex" }, statusKey && r[statusKey] ? (type === "run" ? runPill(r[statusKey]) : pill(r[statusKey])) : null, ...Object.entries(F).filter(([k, f]) => f.type === "select" && k !== statusKey && r[k] != null && r[k] !== "none" && k !== "regulated").slice(0, 4).map(([k]) => h("span", { class: "tag" }, `${F[k].label}: ${label(r[k])}`)));
  if (statusKey) shown.add(statusKey);
  Object.entries(F).filter(([k, f]) => f.type === "select" && k !== statusKey && r[k] != null && k !== "regulated").slice(0, 4).forEach(([k]) => shown.add(k));
  parts.push(head);

  if (type === "product") parts.push(...(await productView(r, shown, ctx)));
  else if (type === "action") { parts.push(...actionView(r, shown, ctx)); parts.push(...factsAndTexts(type, r, shown)); parts.push(await connections(type, r)); }
  else {
    if (type === "approval") {
      shown.add("recommendation"); shown.add("cost");
      parts.push(h("div", { class: "card pad stack" }, r.cost != null ? h("div", { class: "row-flex" }, h("span", { class: "muted" }, "עלות"), h("b", { class: "num" }, money(r.cost))) : null, h("div", { class: "block" }, h("h4", {}, "ההמלצה ולמה"), md(r.recommendation))));
      const acIds = String(r.related || "").match(/\bAC-\d+/g) || [];
      if (acIds.length) parts.push(await approvalActions(acIds));
      if (r.decision_note || r.decided_at) { shown.add("decision_note"); shown.add("decided_at"); parts.push(h("div", { class: `banner ${r.status === "rejected" ? "bad" : "info"}` }, icon("info"), h("p", {}, `${label(r.status)} ${stamp(r.decided_at)}${r.decision_note ? `: ${r.decision_note}` : ""}`))); }
    }
    if (type === "run") { parts.push(...runView(r)); ["summary", "steps", "usage", "stop", "continued_from", "continued_by", "continues"].forEach((k) => shown.add(k)); }
    if (type === "agent") parts.push(...(await agentView(r, shown)));
    parts.push(...factsAndTexts(type, r, shown));
    if (!["run", "agent"].includes(type)) parts.push(await connections(type, r));
  }
  parts.push(h("p", { class: "meta-line" }, `נוצר ${stamp(r.created)} ע״י ${byWho(r.created_by)} · עודכן ${ago(r.updated)} ע״י ${byWho(r.updated_by)}`));
  return h("div", { class: "stack-lg" }, parts);
}
function factsAndTexts(type, r, shown) {
  const F = T(type).fields;
  const facts = [], texts = [];
  for (const [k, f] of Object.entries(F)) {
    if (shown.has(k) || r[k] == null || r[k] === "") continue;
    shown.add(k);
    if (f.type === "longtext") { texts.push(h("div", { class: "block" }, h("h4", {}, f.label), h("div", { class: "card" }, md(r[k])))); continue; }
    if (f.type === "json") { texts.push(h("details", {}, h("summary", {}, f.label), h("pre", {}, JSON.stringify(r[k], null, 2)))); continue; }
    let v;
    if (f.type === "select") v = label(r[k]);
    else if (f.type === "ref") v = h("a", { href: `#${f.ref}/${r[k]}`, class: "idref", onclick: (e) => { e.preventDefault(); openRecordById(f.ref, r[k]); } }, r[k]);
    else if (f.type === "url") v = h("a", { href: r[k], target: "_blank", rel: "noopener noreferrer", class: "ltr" }, (() => { try { return new URL(r[k]).hostname.replace(/^www\./, ""); } catch { return r[k]; } })(), " ", icon("ext", "sm"));
    else if (f.type === "date") v = new Date(r[k]).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
    else if (f.type === "number") v = /₪/.test(f.label) ? money(r[k]) : fmt(r[k]);
    else if (k.endsWith("_run") || k === "started" || k === "finished") v = stamp(r[k]);
    else v = h("span", { dir: "auto" }, inline(String(r[k])));
    facts.push(h("div", { class: `fact ${f.type === "text" && String(r[k]).length > 40 ? "wide" : ""}` }, h("div", { class: "k" }, f.label.replace(/^ציון: /, "")), h("div", { class: "v" }, v)));
  }
  return [facts.length ? h("div", { class: "facts" }, facts) : null, ...texts];
}
const REL_LABEL = { action: "פעולות מוכנות", problem: "בעיות", product: "מוצרים", supplier: "ספקים", hook: "הוקים", creative: "קריאייטיב", experiment: "ניסויים", campaign: "קמפיינים", order: "הזמנות", learning: "לקחים", task: "משימות", approval: "אישורים", finance: "כספים", run: "ריצות סוכנים", brand: "מותגים" };
async function connections(type, r, rel) {
  rel = rel || (await get("related", { type, id: r.id }).catch(() => ({})));
  const groups = Object.entries(rel).filter(([t, rows]) => t !== "links" && rows && rows.length && !(type === "product" && t === "supplier"));
  const links = rel.links || [];
  if (!groups.length && !links.length) return null;
  return h("div", { class: "block" }, h("h4", {}, "קשרים"), h("div", { class: "card stack" },
    links.length ? h("div", { class: "row-flex" }, links.map((l) => h("a", { href: `#${l.type}/${l.id}`, class: "chip", onclick: (e) => { e.preventDefault(); openRecordById(l.type, l.id); } }, icon(ICON_OF[l.type] || "link", "sm"), h("span", { dir: "auto" }, String(l.title).slice(0, 50))))) : null,
    groups.map(([t, rows]) => h("details", { open: rows.length <= 4 && ["task", "learning", "experiment", "approval"].includes(t) ? true : null },
      h("summary", {}, `${REL_LABEL[t] || t} (${rows.length})`),
      h("div", { class: "stack" }, rows.map((x) => h("a", { href: `#${t === "run" ? "run" : t}/${x.id}`, class: "row-flex small", onclick: (e) => { e.preventDefault(); openRecordById(t, x.id); } },
        x.status || x.stage || x.outcome ? pill(x.status || x.stage || x.outcome) : null, h("span", { class: "grow", dir: "auto" }, t === "run" ? `${(OV && OV.agent_names && OV.agent_names[x.agent]) || x.agent} · ${stamp(x.started)}` : x.title), h("span", { class: "tag ltr" }, x.id))))))));
}

// ---------- prepared actions (מוכן לביצוע) ----------
// A step only a person can do, prepared down to one tap: links, values to copy, the drafted message and a prompt for
// Claude in the person's own browser. Messages to the outside open only after an approval, and the person sends them.
const SENDS = ["outreach", "form"];
const copyText = async (text, what) => { try { await navigator.clipboard.writeText(String(text || "")); toast(what ? `${what} הועתק` : "הועתק"); } catch { toast("לא הצלחתי להעתיק", { bad: true }); } };
const pairs = (text, sep) => String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(sep); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + sep.length).trim()] : [l, ""]; });
function linkPairs(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(.*?)\s*\|\s*(https?:\/\/\S+)\s*$/.exec(l) || /^()(https?:\/\/\S+)$/.exec(l);
    return m ? [m[1] || (() => { try { return new URL(m[2]).hostname.replace(/^www\./, ""); } catch { return m[2]; } })(), m[2]] : null;
  }).filter(Boolean);
}
const extLink = (href, text, cls) => h("a", { class: cls || "btn", href, target: "_blank", rel: "noopener noreferrer" }, h("span", { dir: "auto" }, text), " ", icon("ext", "sm"));
function sendButtons(a) {
  const to = String(a.to || "").trim(), subj = a.subject || "", body = a.message || "";
  const out = [];
  if (a.channel === "email" && to) {
    out.push(extLink(`https://mail.google.com/mail/u/0/?${new URLSearchParams({ tf: "cm", to, su: subj, body })}`, "לפתוח ב-Gmail מוכן לשליחה", "btn primary"));
    out.push(h("a", { class: "btn", href: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}` }, "באפליקציית המייל"));
  }
  if (a.channel === "whatsapp" && to) out.push(extLink(`https://wa.me/${to.replace(/[^\d]/g, "")}?text=${encodeURIComponent(body)}`, "לפתוח בוואטסאפ מוכן לשליחה", "btn primary"));
  if (["platform", "form"].includes(a.channel) && /^https?:\/\//.test(to)) out.push(extLink(to, a.channel === "form" ? "לפתוח את הטופס" : "לפתוח את דף הספק", "btn primary"));
  if (body) out.push(h("button", { class: "btn", type: "button", onclick: () => copyText(subj && a.channel !== "whatsapp" ? `${subj}\n\n${body}` : body, "ההודעה") }, icon("copy", "sm"), "להעתיק את ההודעה"));
  return out;
}
function actionView(a, shown, ctx) {
  ["why", "steps", "links", "prefill", "channel", "to", "subject", "message", "browser_prompt", "reply", "result", "minutes", "kind", "status", "approval"].forEach((k) => shown.add(k));
  const out = [];
  const needs = a.status === "needs_approval";
  if (needs) out.push(h("div", { class: "banner warn" }, icon("alert"), h("p", {}, "ההודעה מחכה לאישור שלך. אחרי האישור יופיעו כאן כפתורי השליחה. ", a.approval ? h("a", { href: `#approval/${a.approval}`, onclick: (e) => { e.preventDefault(); openRecordById("approval", a.approval); } }, `לבקשה ${a.approval}`) : null)));
  if (a.status === "waiting_reply") out.push(h("div", { class: "banner info" }, icon("info"), h("p", {}, `נשלח ${a.sent_at ? new Date(a.sent_at).toLocaleDateString("he-IL") : ""}. ${a.follow_up ? `אם לא תגיע תשובה, תזכורת תוכן לשליחה ב-${new Date(a.follow_up).toLocaleDateString("he-IL")}.` : ""} כשמגיעה תשובה, הדביקו אותה למטה.`)));
  if (a.minutes) out.push(h("div", { class: "row-flex" }, h("span", { class: "tag" }, `כ-${fmt(a.minutes)} דקות שלך`)));
  if (a.why) out.push(h("div", { class: "block" }, h("h4", {}, "למה ומה זה פותח"), h("div", { class: "card" }, md(a.why))));
  const links = linkPairs(a.links);
  if (links.length) out.push(h("div", { class: "block" }, h("h4", {}, "קישורים ישירים"), h("div", { class: "row-flex wrap" }, links.map(([t, u]) => extLink(u, t)))));
  if (a.steps) out.push(h("div", { class: "block" }, h("h4", {}, "הצעדים"), h("div", { class: "card" }, md(a.steps))));
  const pre = pairs(a.prefill, ":");
  if (pre.length) out.push(h("div", { class: "block" }, h("h4", {}, "ערכים להעתקה"), h("div", { class: "card stack" }, pre.map(([k, v]) => h("div", { class: "copyline" }, h("span", { class: "muted small" }, k), h("code", { dir: "auto" }, v || k), h("button", { class: "btn sm", type: "button", onclick: () => copyText(v || k, k) }, icon("copy", "sm"), "העתקה"))))));
  if (a.message) {
    const can = !SENDS.includes(a.kind) || a.status === "ready";
    out.push(h("div", { class: "block" }, h("h4", {}, a.status === "ready" && a.follow_ups ? `תזכורת ${a.follow_ups} (טיוטה)` : "ההודעה (טיוטה)"),
      h("div", { class: "card stack" },
        a.to ? h("div", { class: "small" }, h("span", { class: "muted" }, "אל: "), h("span", { class: "ltr" }, a.to)) : null,
        a.subject ? h("div", { class: "small" }, h("span", { class: "muted" }, "נושא: "), h("span", { dir: "auto" }, a.subject)) : null,
        h("pre", { class: "draft", dir: "auto" }, a.message),
        can ? h("div", { class: "row-flex wrap" }, sendButtons(a)) : null)));
  }
  if (a.browser_prompt) out.push(h("div", { class: "block" }, h("h4", {}, "לתת ל-Claude לעשות את זה בדפדפן שלך"),
    h("div", { class: "card stack" }, h("p", { class: "small muted" }, "מעתיקים ומדביקים ל-Claude בכרום (Claude in Chrome) או בדפדפן של אפליקציית Claude. הוא ממלא ועוצר לפני שליחה או תשלום, ואת/ה לוחצ/ת."),
      h("pre", { class: "draft", dir: "auto" }, `${a.browser_prompt}${a.message ? `\n\nThe message:\n${a.subject ? `${a.subject}\n\n` : ""}${a.message}` : ""}`),
      h("div", { class: "row-flex" }, h("button", { class: "btn", type: "button", onclick: () => copyText(`${a.browser_prompt}${a.message ? `\n\nThe message:\n${a.subject ? `${a.subject}\n\n` : ""}${a.message}` : ""}`, "ההנחיה") }, icon("copy", "sm"), "להעתיק את ההנחיה")))));
  if (a.kind === "outreach" && (["waiting_reply", "done"].includes(a.status) || (a.status === "ready" && a.follow_ups))) {
    const ta = h("textarea", { rows: 5, dir: "auto", placeholder: "הדביקו כאן את התשובה של הספק (מייל, צ׳אט). Claude יקרא אותה ויעדכן את רשומת הספק." }, a.reply || "");
    const btn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      if (!ta.value.trim()) { toast("צריך להדביק את התשובה", { bad: true }); return; }
      btn.disabled = true; btn.textContent = "קורא…";
      try { const r = await tool("record_reply", { id: a.id, reply: ta.value.trim() }); toast(r.supplier ? `עודכן ${r.supplier}: ${label(r.supplier_status)}` : "התשובה נשמרה"); ctx.refresh(); }
      catch (x) { toast(x.message, { bad: true }); btn.disabled = false; btn.textContent = "לקרוא את התשובה"; }
    } }, "לקרוא את התשובה");
    out.push(h("div", { class: "block" }, h("h4", {}, "התשובה"), h("div", { class: "card stack" }, ta, h("div", { class: "row-flex" }, btn))));
  }
  if (a.result) out.push(h("div", { class: "block" }, h("h4", {}, "התוצאה"), h("div", { class: "card" }, md(a.result))));
  return out;
}
async function markAct(a, status, sh, note) {
  try { await tool("mark_action", { id: a.id, status, note }); } catch (x) { toast(x.message, { bad: true }); return; }
  toast(status === "sent" ? (SENDS.includes(a.kind) ? "נרשם כנשלח. אעקוב אחרי תשובה." : "סומן כבוצע") : status === "done" ? "סומן כבוצע" : status === "skipped" ? "דולג" : "נפתח מחדש");
  sh.changed = true; sh.close(true);
}
function actionFoot(a, sh) {
  if (["done", "skipped"].includes(a.status)) return [h("button", { class: "btn", onclick: () => markAct(a, "ready", sh) }, "לפתוח מחדש")];
  const out = [];
  if (a.status === "ready") out.push(h("button", { class: "btn good", onclick: () => markAct(a, SENDS.includes(a.kind) ? "sent" : "done", sh) }, icon("check", "sm"), SENDS.includes(a.kind) ? "שלחתי" : "בוצע"));
  if (a.status === "waiting_reply") out.push(h("button", { class: "btn", onclick: async () => { const n = await ask({ title: "לסגור בלי תשובה", lead: "הפנייה תיסגר ולא תוכן תזכורת.", placeholder: "למה? (לא חובה)", ok: "לסגור" }); if (n !== null) markAct(a, "done", sh, n || "נסגר בלי תשובה"); } }, "לסגור בלי תשובה"));
  out.push(h("button", { class: "btn ghost", onclick: async () => { const n = await ask({ title: "לדלג על הפעולה", lead: "הפעולה תסומן כ״דולג״. הסיבה עוזרת לסוכנים.", placeholder: "למה? (לא חובה)", ok: "לדלג" }); if (n !== null) markAct(a, "skipped", sh, n || undefined); } }, "לדלג"));
  return out;
}
// On an outreach approval: the drafts it covers, so the owner reads exactly what will be sent.
async function approvalActions(ids) {
  const rows = (await Promise.all(ids.slice(0, 30).map((id) => get("get", { type: "action", id }).catch(() => null)))).filter(Boolean);
  if (!rows.length) return null;
  return h("div", { class: "block" }, h("h4", {}, `מה יישלח (${rows.length})`), h("div", { class: "stack" }, rows.map((a) => h("details", { class: "card" },
    h("summary", {}, h("span", { dir: "auto" }, a.title), " ", a.channel ? h("span", { class: "tag" }, label(a.channel)) : null, " ", h("span", { class: "tag ltr" }, a.id)),
    a.to ? h("div", { class: "small mt" }, h("span", { class: "muted" }, "אל: "), h("span", { class: "ltr" }, a.to)) : null,
    a.subject ? h("div", { class: "small" }, h("span", { class: "muted" }, "נושא: "), h("span", { dir: "auto" }, a.subject)) : null,
    h("pre", { class: "draft", dir: "auto" }, a.message || ""),
    h("button", { class: "link-btn small", type: "button", onclick: () => openRecord("action", a, { edit: true }) }, "לערוך את ההודעה")))));
}
function actionCard(a) {
  return h("a", { class: "row-flex action-line", href: `#action/${a.id}`, onclick: (e) => { e.preventDefault(); openRecordById("action", a.id); } },
    h("span", { class: "avatar" }, icon(SENDS.includes(a.kind) ? "send" : a.kind === "purchase" ? "wallet" : a.kind === "check" ? "search" : "checkc")),
    h("div", { class: "grow" }, h("div", { class: "small", dir: "auto" }, h("b", {}, a.title)), h("div", { class: "xs faint" }, [label(a.kind), a.follow_ups ? `תזכורת ${a.follow_ups}` : null, a.minutes ? `כ-${fmt(a.minutes)} דק׳` : null, a.due ? dueInfo(a.due)?.text : null].filter(Boolean).join(" · "))),
    icon("chevron", "sm"));
}

// The product page: score, economics, suppliers, built-in automations, research, connections.
const PRODUCT_AUTOMATIONS = [
  { agent: "צייד ספקים", label: "למצוא ספקים", icon: "factory", note: (p) => `התמקד רק במוצר ${p.id} (${p.name}). מצא 5–10 ספקים מכל הסוגים: מפעלים (Alibaba, Made-in-China, Global Sources), סוכני רכש ו-1688, פלטפורמות דרופשיפינג וסיטונאים בישראל. שמור כל אחד כרשומת supplier עם product=${p.id}, פרטי קשר עסקיים ומקורות.` },
  { agent: "מנקד מוצרים", label: "לנקד מחדש", icon: "target", note: (p) => `נקד מחדש רק את ${p.id} לפי הראיות העדכניות, ועדכן evidence עם קישור לכל קריטריון.` },
  { agent: "כותב בריפים", label: "לכתוב בריפים", icon: "image", note: (p) => `כתוב 3 בריפים מקוריים למוצר ${p.id}, כל אחד בזווית אחרת, מבוססים על הוקים מופשטים מהספרייה.` },
  { agent: "בודק ציות ומותג", label: "בדיקת ציות", icon: "alert", note: (p) => `בדוק רק את ${p.id}: רגולציה בישראל, טענות מותרות ומה צריך לפני שמוכרים.` },
];
async function productView(p, shown, ctx) {
  const F = T("product").fields;
  const W = SCHEMA.weights.values;
  const crits = Object.keys(W);
  crits.forEach((c) => shown.add(c)); ["shopify_id", "shopify_status", "shopify_pushed", "shopify_admin_url", "score", "veto", "price", "cost", "shipping_cost", "shipping_days", "supplier_url", "evidence", "main_risk", "cheapest_test", "notes", "problem"].forEach((k) => shown.add(k));
  const rel = await get("related", { type: "product", id: p.id }).catch(() => ({}));
  const out = [];
  if (p.veto) out.push(h("div", { class: "banner bad" }, icon("alert"), h("p", {}, `${p.veto}. מוצר עם וטו לא ממשיך לבדיקה.`)));
  // score
  const rows = crits.map((c) => {
    const v = p[c]; const isVeto = F[c].veto && v === 1;
    return h("div", { class: `crit-row ${isVeto ? "veto" : ""}` }, h("div", {}, F[c].label.replace("ציון: ", ""), " ", h("span", { class: "w" }, `${Math.round(W[c] * 100)}%`)),
      h("div", { class: `pips ${v == null ? "none" : v <= 2 ? "low" : v === 3 ? "mid" : ""}`, "aria-hidden": "true" }, [1, 2, 3, 4, 5].map((i) => h("i", { class: v != null && i <= v ? "on" : "" }))),
      h("span", { class: "n" }, v ?? "–"));
  });
  out.push(h("div", { class: "card" }, h("div", { class: "score-hero" }, scoreRing(p.score, { big: true, veto: !!p.veto }),
    h("div", { class: "grow stack" }, h("h3", {}, "ציון משוקלל לפי המודל"), h("p", { class: "small muted" }, `המשקל של כל קריטריון מופיע ליד השם, והמודל לומד אותו מתוצאות אמיתיות (גרסה ${SCHEMA.weights.version || 1}).`))),
  h("div", { class: "card-body crit" }, rows)));
  // automations
  out.push(h("div", { class: "block" }, h("h4", {}, "אוטומציות למוצר הזה"), h("div", { class: "row-flex" }, PRODUCT_AUTOMATIONS.map((a) => h("button", { class: "btn sm", onclick: (e) => runOnRecord(a, p, e.currentTarget, ctx) }, icon(a.icon, "sm"), a.label)),
    h("button", { class: "btn sm primary", onclick: () => openAssistant({ ctx: { type: "product", id: p.id } }) }, icon("spark", "sm"), "לשאול את העוזר"))));
  // economics: the product's own cost, or the best supplier's landed cost when the product has none yet
  out.push(econBlock(p, bestSupplier(rel.supplier || [])));
  // the key facts
  const facts = [];
  if (p.main_risk) facts.push(h("div", { class: "fact wide" }, h("div", { class: "k" }, "הסיכון העיקרי"), h("div", { class: "v", dir: "auto" }, inline(p.main_risk))));
  if (p.cheapest_test) facts.push(h("div", { class: "fact wide" }, h("div", { class: "k" }, "הבדיקה הזולה ביותר"), h("div", { class: "v", dir: "auto" }, inline(p.cheapest_test))));
  if (p.problem) { const l = (rel.links || []).find((x) => x.field === "problem"); facts.push(h("div", { class: "fact wide" }, h("div", { class: "k" }, "הבעיה שהמוצר פותר"), h("div", { class: "v" }, h("a", { href: `#problem/${p.problem}`, onclick: (e) => { e.preventDefault(); openRecordById("problem", p.problem); } }, l ? l.title : p.problem)))); }
  if (facts.length) out.push(h("div", { class: "facts" }, facts));
  // the store (Shopify)
  out.push(storeBlock(p, ctx));
  // suppliers
  out.push(supplierBlock(p, rel.supplier || []));
  // research
  if (p.evidence) out.push(h("div", { class: "block" }, h("h4", {}, "מחקר וראיות"), h("div", { class: "card" }, md(p.evidence))));
  if (p.notes) out.push(h("div", { class: "block" }, h("h4", {}, "הערות"), h("div", { class: "card" }, md(p.notes))));
  out.push(...factsAndTexts("product", p, shown));
  out.push(await connections("product", p, rel));
  return out;
}
// Shopify: one brand = one store. The product page writes drafts; publishing goes through an approval.
async function shopifyCall(name, args, btn, busy) {
  const old = btn ? [...btn.childNodes] : null;
  if (btn) { btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), busy || "רגע…"); }
  try { return await tool(name, args); } finally { if (btn) { btn.disabled = false; btn.replaceChildren(...old); } }
}
function pushResultSheet(p, r) {
  const list = (title, arr, cls) => (arr && arr.length ? h("div", { class: "block" }, h("h4", {}, title), h("div", { class: `banner ${cls}` }, icon("alert"), h("ul", {}, arr.map((x) => h("li", { dir: "auto" }, x))))) : null);
  const pv = r.preview || {};
  sheet({
    kicker: [icon("store", "sm"), "Shopify", h("span", { class: "ltr" }, p.id)],
    title: r.dry_run ? "תצוגה מקדימה לפני שליחה" : r.ok ? "נשלח לשופיפיי" : "לא נשלח",
    body: h("div", { class: "stack-lg" },
      r.ok && !r.dry_run ? h("div", { class: "banner info" }, icon("checkc"), h("p", {}, `${r.created ? "נוצר" : "עודכן"} בחנות ${r.shop}, סטטוס ${String(r.status || "").toLowerCase() === "draft" ? "טיוטה (לא גלוי ללקוחות)" : r.status}.`)) : null,
      h("div", { class: "facts" }, [["כותרת", pv.title], ["כתובת", pv.handle], ["מחיר", pv.price ? money(pv.price) : "–"], ["וריאנטים", fmt(pv.variants)], ["תמונות", fmt(pv.images)]].map(([k, v]) => h("div", { class: "fact" }, h("div", { class: "k" }, k), h("div", { class: "v", dir: "auto" }, v || "–")))),
      (pv.options || []).length ? h("p", { class: "small", dir: "auto" }, pv.options.join(" · ")) : null,
      list("חוסם", r.errors, "bad"), list("לשים לב", r.warnings, ""),
      r.admin_url ? h("a", { class: "btn", href: r.admin_url, target: "_blank", rel: "noopener noreferrer" }, icon("ext", "sm"), "לפתוח בניהול Shopify") : null),
  });
}
function storeBlock(p, ctx) {
  const st = p.shopify_status;
  const line = p.shopify_id
    ? h("p", { class: "small" }, `בחנות: ${st === "active" ? "פעיל ומפורסם" : st === "draft" ? "טיוטה (לא גלוי ללקוחות)" : st || ""}, עודכן ${ago(p.shopify_pushed)}. `, p.shopify_admin_url ? h("a", { href: p.shopify_admin_url, target: "_blank", rel: "noopener noreferrer" }, "לניהול ב-Shopify ", icon("ext", "sm")) : null)
    : h("p", { class: "small muted" }, p.brand ? "עוד לא בחנות. שליחה יוצרת טיוטה מוסתרת עם הטקסטים, המידות, הווריאנטים והתמונות שלנו." : "כדי לשלוח לחנות, משייכים את המוצר למותג (עריכה ← מותג).");
  const preview = h("button", { class: "btn sm", onclick: async (e) => { try { pushResultSheet(p, await shopifyCall("shopify_push_product", { id: p.id, dry_run: true }, e.currentTarget, "בודק…")); } catch (x) { toast(x.message, { bad: true }); } } }, icon("search", "sm"), "תצוגה מקדימה");
  const push = h("button", { class: "btn sm primary", onclick: async (e) => { try { const r = await shopifyCall("shopify_push_product", { id: p.id }, e.currentTarget, "שולח…"); pushResultSheet(p, r); if (r.ok && ctx && ctx.refresh) ctx.refresh(); } catch (x) { toast(x.message, { bad: true }); } } }, icon("send", "sm"), p.shopify_id ? "עדכון בחנות" : "שליחה כטיוטה");
  const publish = p.shopify_id && st !== "active" ? h("button", { class: "btn sm", onclick: async (e) => { try { const r = await shopifyCall("shopify_publish_product", { id: p.id }, e.currentTarget); toast(r.ok ? "פורסם בחנות" : r.note, { bad: !r.ok && !r.requested && !r.waiting }); if (ctx && ctx.refresh) ctx.refresh(); } catch (x) { toast(x.message, { bad: true }); } } }, icon("checkc", "sm"), "פרסום (באישור)") : null;
  return h("div", { class: "block" }, h("h4", {}, "בחנות"), h("div", { class: "card pad stack" }, line, h("div", { class: "row-flex" }, preview, push, publish)));
}
function brandActions(b, sh) {
  const reopen = () => { sh.changed = true; sh.close(true); openRecordById("brand", b.id); };
  const out = [];
  if (b.shop && SCHEMA.integrations.shopify_app) out.push(h("a", { class: "btn", href: `/api/shopify?op=install&shop=${encodeURIComponent(b.shop)}` }, icon("link", "sm"), "חיבור לשופיפיי"));
  out.push(h("button", { class: "btn primary", onclick: async (e) => {
    try {
      const r = await shopifyCall("shopify_setup_store", { brand: b.id }, e.currentTarget, "בודק ומקים…");
      if (r.ok) toast(`החנות נבדקה: ${r.done.length} פעולות, ${r.owner_steps.length} צעדים בשבילך.`);
      else toast(r.note || "צריך קודם חנות", { bad: !r.approval });
      if (r.ok) reopen(); else sheet({ kicker: [icon("store", "sm"), b.name], title: "מה צריך כדי לפתוח חנות", body: h("div", { class: "stack" }, r.approval ? h("div", { class: "banner info" }, icon("checkc"), h("p", {}, `בקשת האישור לתשלום: ${r.approval}`)) : null, h("ol", { class: "stack small" }, (r.owner_steps || []).map((x) => h("li", { dir: "auto" }, x)))) });
    } catch (x) { toast(x.message, { bad: true }); }
  } }, icon("store", "sm"), b.shop ? "בדיקה והקמה" : "מה צריך כדי לפתוח חנות"));
  return out;
}
function bestSupplier(rows) {
  const rank = (x) => ["chosen", "sample", "quoted", "contacted", "candidate"].indexOf(x.status);
  return rows.filter((x) => x.unit_cost != null && rank(x) >= 0).sort((a, b) => rank(a) - rank(b) || (a.unit_cost + (a.shipping_il || 0)) - (b.unit_cost + (b.shipping_il || 0)))[0] || null;
}
function econBlock(p, sup) {
  const box = h("div", { class: "econ" });
  const source = h("p", { class: "xs faint" });
  const cpaIn = h("input", { type: "number", inputmode: "decimal", min: 0, step: "any", placeholder: "60", "aria-label": "CPA משוער בש״ח" });
  const calc = async () => {
    if (!p.price) { box.replaceChildren(h("p", { class: "muted small" }, "חסר מחיר מכירה. ערוך את המוצר כדי לחשב.")); return; }
    const cpa = cpaIn.value ? Number(cpaIn.value) : undefined;
    const own = p.cost != null;
    if (!own && !sup) { box.replaceChildren(h("div", { class: "banner" }, icon("alert"), h("p", {}, "חסרה עלות מוצר ומשלוח לישראל, ולכן אי אפשר לחשב רווח. ברגע שצייד הספקים ישמור ספק עם מחיר, החישוב יופיע כאן."))); return; }
    const cost = own ? p.cost : sup.unit_cost, ship = own ? p.shipping_cost || 0 : sup.shipping_il || 0;
    source.textContent = own ? "" : `לפי הספק "${sup.title}" (${label(sup.status)}). עלות המוצר עצמו עוד לא נקבעה.`;
    try {
      const e = await tool("unit_economics", { price: p.price || 0, cost, shipping_cost: ship, ...(cpa != null ? { cpa } : {}) });
      const cell = (k, v, cls) => h("div", { class: `cell ${cls || ""}` }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
      box.replaceChildren(
        cell("מחיר מכירה", money(e.price_incl_vat)),
        cell(own ? "עלות מוצר + משלוח" : "עלות לפי ספק", money(e.cogs)),
        cell("רווח גולמי לפני פרסום", money(e.gross_profit_before_ads), "hl"),
        cell("CPA מקסימלי בלי הפסד", money(e.break_even_cpa), "hl"),
        cell("מרווח גולמי", e.gross_margin_pct == null ? "–" : `${fmt(e.gross_margin_pct)}%`),
        cell("ROAS לאיזון", e.break_even_roas == null ? "–" : fmt(e.break_even_roas)),
        cell("ימי משלוח", (own ? p.shipping_days : sup.shipping_days || p.shipping_days) ? fmt(own ? p.shipping_days : sup.shipping_days || p.shipping_days) : "–"),
        e.profit_per_order_at_cpa != null ? cell("רווח להזמנה ב-CPA הזה", money(e.profit_per_order_at_cpa), e.profit_per_order_at_cpa < 0 ? "neg" : "hl") : cell("מע״מ ועמלות", money((e.price_incl_vat - e.price_net) + e.payment_fees)));
    } catch (x) { box.replaceChildren(h("p", { class: "err" }, x.message)); }
  };
  let t; cpaIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(calc, 300); });
  calc();
  return h("div", { class: "block" }, h("h4", {}, "כלכלת יחידה"), h("div", { class: "card pad" }, box,
    h("label", { class: "cpa-in" }, h("span", {}, "ומה אם כל מכירה עולה בפרסום"), cpaIn, h("span", {}, "₪?")), source));
}
function supplierBlock(p, rows) {
  const add = h("button", { class: "btn sm", onclick: () => { const sh = openRecord("supplier", null); setTimeout(() => { const sel = sh.el.querySelector("[name=product]"); if (sel) { const set = () => { sel.value = p.id; }; set(); setTimeout(set, 600); } }, 50); } }, icon("plus", "sm"), "ספק");
  const hunt = h("button", { class: "btn sm primary", onclick: (e) => runOnRecord(PRODUCT_AUTOMATIONS[0], p, e.currentTarget) }, icon("factory", "sm"), "למצוא ספקים");
  const rank = (x) => ["chosen", "sample", "quoted", "contacted", "candidate", "rejected"].indexOf(x.status);
  const list = rows.slice().sort((a, b) => rank(a) - rank(b)).map((x) => {
    const landed = x.unit_cost != null ? (x.unit_cost || 0) + (x.shipping_il || 0) : null;
    return h("a", { class: "rec-row", href: `#supplier/${x.id}`, onclick: (e) => { e.preventDefault(); openRecordById("supplier", x.id); } },
      h("span", { class: "avatar" }, icon("factory")),
      h("div", { class: "main" }, h("div", { class: "title", dir: "auto" }, x.title),
        h("div", { class: "meta" }, x.status ? pill(x.status) : null, x.kind ? h("span", { class: "tag" }, label(x.kind)) : null, x.platform ? h("span", { class: "tag", dir: "auto" }, x.platform) : null,
          x.moq ? h("span", { class: "tag" }, `מינימום ${fmt(x.moq)}`) : null, x.rating ? h("span", { class: "tag" }, `★ ${fmt(x.rating)}`) : null,
          x.contact || x.contact_channel ? h("span", { class: "tag" }, icon("user", "sm"), h("span", { dir: "auto" }, [x.contact, x.contact_channel].filter(Boolean).join(" · ").slice(0, 40))) : null)),
      h("div", { class: "stats" }, landed != null ? h("div", { class: "stat" }, h("div", { class: "v" }, money(landed)), h("div", { class: "k" }, "עד הבית")) : null, x.shipping_days ? h("div", { class: "stat" }, h("div", { class: "v" }, fmt(x.shipping_days)), h("div", { class: "k" }, "ימים")) : null));
  });
  return h("div", { class: "block" }, h("div", { class: "row-flex" }, h("h4", { class: "grow" }, `ספקים${rows.length ? ` (${rows.length})` : ""}`), add, hunt),
    rows.length ? h("div", { class: "rows" }, list) : h("div", { class: "card empty" }, icon("factory"), h("b", {}, "עוד אין ספקים שמורים"),
      p.supplier_url ? h("p", { class: "small" }, "קישור ספק קיים: ", h("a", { href: p.supplier_url, target: "_blank", rel: "noopener noreferrer", class: "ltr" }, (() => { try { return new URL(p.supplier_url).hostname; } catch { return p.supplier_url; } })())) : null,
      h("p", { class: "small" }, "צייד הספקים מחפש מפעלים, סוכני רכש, 1688, פלטפורמות דרופשיפינג וסיטונאים בישראל, ושומר כל ספק כאן עם מחיר עד הבית ואיש קשר עסקי.")));
}
async function runOnRecord(a, rec, btn, ctx) {
  const agent = (await get("list", { type: "agent" })).records.find((x) => x.name === a.agent);
  if (!agent) { toast(`הסוכן "${a.agent}" לא מותקן. אפשר להתקין אותו במסך הסוכנים.`, { bad: true }); return; }
  if (!SCHEMA.integrations.anthropic) { toast("הסוכנים כבויים: חסר מפתח Claude API.", { bad: true }); return; }
  const old = [...btn.childNodes];
  btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), `${a.label}… (כמה דקות)`);
  toast(`${a.agent} התחיל לעבוד על ${rec.id}. אפשר להמשיך לעבוד, התוצאה תופיע כאן.`);
  try {
    const run = await tool("run_agent", { agent: agent.id, note: a.note(rec) });
    if (run.skipped) toast(run.reason, { bad: true });
    else toast(run.status === "done" ? `${a.agent} סיים.` : `${a.agent}: ${run.status}`, { action: { label: "לסיכום", run: () => openRecordById("run", run.id) }, ms: 9000, bad: run.status !== "done" });
    if (ctx && ctx.refresh) ctx.refresh();
  } catch (x) { toast(x.message, { bad: true }); }
  btn.disabled = false; btn.replaceChildren(...old);
}

// Why a run stopped early, in plain Hebrew (mirrors STOP_TEXT in api/_lib/agents.js).
const STOP_TEXT = {
  time_budget: "נגמר הזמן של הריצה (עד 4 דקות לריצה, מגבלה של Vercel).",
  token_budget: "הריצה הגיעה לתקרת הטוקנים שלה, כדי לא לבזבז כסף.",
  max_steps: "הריצה הגיעה למספר הצעדים המרבי שלה.",
  max_tokens: "התשובה נחתכה באורך המרבי.",
  killed: "השרת עצר את הריצה באמצע (חרגה מ-5 דקות), לפני שנשמר סיכום.",
};
const runLink = (id) => h("a", { href: `#run/${id}`, class: "idref", onclick: (e) => { e.preventDefault(); openRecordById("run", id); } }, id);
function runBanner(r) {
  if (runStatus(r.status) !== "partial") return null;
  const stop = r.stop || (String(r.status).match(/^stopped \((.+)\)$/) || [])[1];
  const name = (OV && OV.agent_names && OV.agent_names[r.agent]) || r.agent;
  const kids = [h("b", {}, "הריצה נעצרה לפני שסיימה. "), STOP_TEXT[stop] || "", " מה שהסוכן שמר עד אז נשאר ברשומות."];
  if (r.continued_by) kids.push(" היא הומשכה בריצה ", runLink(r.continued_by), ".");
  else kids.push(" ההמשך ירוץ לבד בפעימה הבאה של השעון, או עכשיו בכפתור.");
  const btn = r.continued_by ? null : h("button", { class: "btn sm primary", onclick: async (e) => {
    const b = e.currentTarget; const old = [...b.childNodes];
    b.disabled = true; b.replaceChildren(h("span", { class: "spin" }), "ממשיך… (עד כמה דקות)");
    try {
      const run = await tool("run_agent", { agent: r.agent, continue_run: r.id });
      if (run.skipped) toast(run.reason, { bad: true });
      else { toast(run.status === "done" ? `${name} סיים.` : `${name}: ${label(runStatus(run.status))}`, { bad: run.status === "failed" }); openRecordById("run", run.id); return; }
    } catch (x) { toast(x.message, { bad: true }); }
    b.disabled = false; b.replaceChildren(...old);
  } }, icon("play", "sm"), "המשך מאיפה שעצרה");
  return h("div", { class: "banner" }, icon("alert"), h("div", { class: "grow stack" }, h("p", {}, ...kids), btn ? h("div", {}, btn) : null));
}
function runView(r) {
  const { body } = splitSuggestions(r.summary);
  const u = r.usage || {};
  return [
    runBanner(r),
    r.continued_from ? h("p", { class: "small muted" }, "המשך של הריצה ", runLink(r.continued_from), r.continues ? ` (המשך מספר ${r.continues})` : "", ".") : null,
    h("div", { class: "facts" }, h("div", { class: "fact" }, h("div", { class: "k" }, "סוכן"), h("div", { class: "v" }, (OV && OV.agent_names && OV.agent_names[r.agent]) || r.agent)),
      h("div", { class: "fact" }, h("div", { class: "k" }, "התחיל"), h("div", { class: "v" }, stamp(r.started))), h("div", { class: "fact" }, h("div", { class: "k" }, "משך"), h("div", { class: "v" }, r.finished ? `${Math.max(1, Math.round((Date.parse(r.finished) - Date.parse(r.started)) / 6e4))} דק׳` : "רץ…"))),
    h("div", { class: "block" }, h("h4", {}, "הסיכום"), h("div", { class: "card" }, md(body || "אין סיכום."))),
    r.steps && r.steps.length ? h("details", {}, h("summary", {}, `${r.steps.length} צעדים`), h("pre", {}, r.steps.map((x) => x.note || `${x.ok === false ? "✗" : "•"} ${x.tool} ${x.input || ""}${x.result ? `\n   → ${x.result}` : ""}`).join("\n"))) : null,
    r.usage ? h("p", { class: "xs faint" }, `טוקנים: קלט ${fmt(u.input)}${u.cache_read ? `, מהמטמון ${fmt(u.cache_read)}` : ""}, פלט ${fmt(u.output)}${u.calls ? ` · ${u.calls} קריאות למודל` : ""}`) : null,
  ];
}
async function agentView(a, shown) {
  ["instructions", "schedule", "weekday", "hour", "enabled", "last_run", "last_status", "web"].forEach((k) => shown.add(k));
  const { records: runs } = await get("list", { type: "run", agent: a.id, limit: 8 }).catch(() => ({ records: [] }));
  return [
    h("div", { class: "facts" }, h("div", { class: "fact" }, h("div", { class: "k" }, "מתי רץ"), h("div", { class: "v" }, scheduleText(a))), h("div", { class: "fact" }, h("div", { class: "k" }, "פעיל"), h("div", { class: "v" }, label(a.enabled || "yes"))),
      h("div", { class: "fact" }, h("div", { class: "k" }, "ריצה אחרונה"), h("div", { class: "v" }, a.last_run ? `${ago(a.last_run)} · ${label(a.last_status)}` : "עוד לא רץ"))),
    h("div", { class: "block" }, h("h4", {}, "ריצות אחרונות"), runs.length ? h("div", { class: "rows" }, runs.map((r) => recRow("run", r))) : h("p", { class: "muted small" }, "אין ריצות עדיין.")),
    h("details", {}, h("summary", {}, "ההוראות של הסוכן"), h("div", { class: "card pad" }, md(a.instructions))),
  ];
}
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
function scheduleText(a) {
  const hr = `${String(a.hour ?? 8).padStart(2, "0")}:00`;
  if (a.schedule === "hourly") return `כל שעה, מ-${hr}`;
  if (a.schedule === "daily") return `כל יום ב-${hr}`;
  if (a.schedule === "weekly") return `כל יום ${DAYS[Number(a.weekday ?? 0)]} ב-${hr}`;
  return "רק כשמפעילים";
}

// The edit form: grouped, scores as 1–5 buttons, short option lists as buttons, texts that grow.
function editForm(type, rec) {
  const TT = T(type), F = TT.fields;
  const W = SCHEMA.weights.values;
  const fields = Object.entries(F).filter(([, f]) => !f.computed && !TT.readOnly);
  const els = {};
  const field = (k, f, v) => {
    const id = `f-${k}`;
    let input;
    if (f.type === "select" && f.options.length <= 7) {
      input = h("div", { class: "seg", role: "radiogroup", "aria-labelledby": `${id}-l` }, f.required ? null : h("label", {}, h("input", { type: "radio", name: k, value: "", checked: v == null || v === "" }), h("span", {}, "—")),
        f.options.map((o) => h("label", {}, h("input", { type: "radio", name: k, value: o, checked: v === o }), h("span", {}, label(o)))));
      els[k] = () => (input.querySelector("input:checked") || {}).value || "";
    } else if (f.type === "select") {
      input = h("select", { id, name: k }, h("option", { value: "" }, "—"), f.options.map((o) => h("option", { value: o, selected: v === o }, label(o))));
      els[k] = () => input.value;
    } else if (f.type === "ref") {
      input = h("select", { id, name: k }, h("option", { value: "" }, "—"), v ? h("option", { value: v, selected: true }, v) : null);
      get("list", { type: f.ref }).then(({ records }) => { const cur = input.value; input.replaceChildren(h("option", { value: "" }, "—"), ...records.map((x) => h("option", { value: x.id, selected: (cur || v) === x.id }, `${x.id} · ${String(titleOf(f.ref, x)).slice(0, 70)}`))); });
      els[k] = () => input.value;
    } else if (f.type === "longtext" || f.type === "json") {
      input = h("textarea", { id, name: k, dir: "auto", rows: 4 }, f.type === "json" && v != null ? JSON.stringify(v, null, 2) : v ?? "");
      const grow = () => { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight + 2, 520)}px`; };
      input.addEventListener("input", grow); setTimeout(grow, 30);
      els[k] = () => input.value;
    } else {
      input = h("input", { id, name: k, type: f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "url" ? "url" : "text", inputmode: f.type === "number" ? "decimal" : null, step: f.type === "number" ? "any" : null, min: f.min, max: f.max, value: v ?? "", dir: f.type === "text" ? "auto" : null });
      els[k] = () => input.value;
    }
    return h("div", { class: `field ${f.type === "longtext" || f.type === "json" || ["title", "name", "template", "insight"].includes(k) || (f.type === "select" && f.options.length > 3) ? "wide" : ""}` },
      h("label", { for: id, id: `${id}-l`, class: "lbl" }, f.label, f.required ? h("span", { class: "req" }, " *") : null), input);
  };
  const scoreField = (k, f, v) => {
    const g = h("div", { class: "seg score", role: "radiogroup", "aria-label": f.label },
      [1, 2, 3, 4, 5].map((n) => h("label", {}, h("input", { type: "radio", name: k, value: String(n), checked: v === n }), h("span", {}, n))),
      h("label", { class: "x" }, h("input", { type: "radio", name: k, value: "", checked: v == null }), h("span", {}, "לא ידוע")));
    els[k] = () => (g.querySelector("input:checked") || {}).value || "";
    return h("div", { class: "score-field" }, h("div", { class: "lbl" }, h("span", {}, f.label.replace("ציון: ", "")), h("span", { class: "w" }, `משקל ${Math.round((W[k] || 0) * 100)}%${f.veto ? " · 1 = וטו" : ""}`)), g);
  };
  const val = (k, f) => (rec ? rec[k] : f.default);
  const groups = [];
  const basic = fields.filter(([, f]) => !["longtext", "json", "number"].includes(f.type) && !f.criterion);
  const nums = fields.filter(([, f]) => f.type === "number" && !f.criterion);
  const crit = fields.filter(([, f]) => f.criterion);
  const longs = fields.filter(([, f]) => f.type === "longtext" || f.type === "json");
  if (basic.length) groups.push(h("div", { class: "fgroup" }, h("h4", {}, "פרטים"), h("div", { class: "fgrid" }, basic.map(([k, f]) => field(k, f, val(k, f))))));
  if (nums.length) groups.push(h("div", { class: "fgroup" }, h("h4", {}, "מספרים"), h("div", { class: "fgrid" }, nums.map(([k, f]) => field(k, f, val(k, f))))));
  if (crit.length) groups.push(h("div", { class: "fgroup" }, h("h4", {}, "ציונים (1 נמוך, 5 גבוה)"), crit.map(([k, f]) => scoreField(k, f, val(k, f)))));
  if (longs.length) groups.push(h("div", { class: "fgroup" }, h("h4", {}, "טקסטים"), longs.map(([k, f]) => field(k, f, val(k, f)))));
  if (TT.note) groups.unshift(h("div", { class: "banner info" }, icon("info"), h("p", {}, TT.note)));
  const form = h("form", { class: "form", onsubmit: (e) => e.preventDefault() }, groups);
  const collect = () => {
    const data = {};
    for (const [k, f] of fields) {
      const raw = String(els[k]()).trim();
      if (raw === "") { if (rec && rec[k] != null) data[k] = null; continue; }
      if (f.type === "number") data[k] = Number(raw);
      else if (f.type === "json") { try { data[k] = JSON.parse(raw); } catch { throw new Error(`${f.label}: JSON לא תקין.`); } }
      else data[k] = raw;
    }
    return data;
  };
  return { form, collect };
}

// ---------- the assistant ----------
// Conversations are kept on the server for good: a list with automatic names, new chats, switching, renaming,
// deleting, and a model + effort per conversation. The open conversation is remembered on this device, so a reload or
// the next visit picks it up. It is told what you're looking at, can act with the tools, and ends with suggested next
// steps you can tap.
const CHATS = { list: null, models: [], efforts: [], defaults: { model: "claude-opus-5-5", effort: "medium" }, cache: {}, inflight: {}, subs: new Set() };
const CUR_KEY = "shq:chat", PREF_KEY = "shq:chatPrefs";
const curChat = { get: () => localStorage.getItem(CUR_KEY) || null, set: (id) => (id ? localStorage.setItem(CUR_KEY, id) : localStorage.removeItem(CUR_KEY)) };
function chatPrefs() { try { return { ...CHATS.defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") }; } catch { return { ...CHATS.defaults }; } }
const modelLabel = (m) => (CHATS.models.find((x) => x.id === m) || { label: m || "" }).label;
const effortLabel = (e) => (CHATS.efforts.find((x) => x.id === e) || { label: e || "" }).label;
function chatsChanged() { for (const f of [...CHATS.subs]) { if (!f.alive()) CHATS.subs.delete(f); else f(); } }
async function loadChats() {
  const r = await get("chats");
  Object.assign(CHATS, { list: r.chats, models: r.models, efforts: r.efforts, defaults: r.defaults });
  chatsChanged();
  return r.chats;
}
function putMeta(meta) {
  if (!meta) return;
  CHATS.list = [meta, ...(CHATS.list || []).filter((x) => x.id !== meta.id)].sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  if (CHATS.cache[meta.id]) CHATS.cache[meta.id].meta = meta;
}
async function fetchChat(id) {
  const r = await get("chat", { id });
  if (!CHATS.inflight[id]) CHATS.cache[id] = r;
  putMeta(r.meta);
  return r;
}
function ctxLabel(c) {
  if (!c || !c.type || !c.id) return null;
  return `${T(c.type) ? T(c.type).one : c.type} ${c.id}`;
}
function contextSuggestions(c) {
  if (c && c.type === "product") return ["מה הצעד הבא הכי חשוב למוצר הזה?", "תמצא ספקים מעניינים יותר מ-AliExpress, עם אנשי קשר", "תחשב כלכלת יחידה בשלושה תרחישי CPA", "מה הסיכון הכי גדול כאן ואיך בודקים אותו בזול?"];
  if (c && c.type === "problem") return ["אילו מוצרים יכולים לפתור את הכאב הזה?", "כמה חזקות הראיות כאן? מה חסר?"];
  if (c && c.type === "task") return ["תפרק את המשימה לצעדים קצרים", "איזה סוכן יכול לקדם את זה?"];
  if (c && c.type === "approval") return ["מה הסיכון אם אאשר?", "מה החלופה הזולה?"];
  return ["מה המצב היום ומה הכי חשוב?", "מה מחכה לי?", "תסכם את הלקחים האחרונים", "איזה מוצר הכי קרוב לניסוי ראשון?"];
}
function dayGroup(iso) {
  const t = Date.parse(iso) || 0, today = new Date(); today.setHours(0, 0, 0, 0);
  const d = Math.floor((today.getTime() - t) / DAY) + (t >= today.getTime() ? -1 : 0);
  return d < 0 ? "היום" : d === 0 ? "אתמול" : d < 7 ? "השבוע" : d < 31 ? "החודש" : "קודם";
}

// Model and effort for a conversation (or for the next new one). Resolves { model, effort } or null.
function pickModel(cur) {
  return new Promise((resolve) => {
    let model = cur.model, effort = cur.effort, done = false;
    const models = h("div", { class: "pick-list", role: "radiogroup", "aria-label": "מודל" });
    const efforts = h("div", { class: "seg", role: "radiogroup", "aria-label": "מאמץ" });
    const draw = () => {
      models.replaceChildren(...CHATS.models.map((m) => h("button", { class: `pick ${m.id === model ? "on" : ""}`, role: "radio", "aria-checked": m.id === model ? "true" : "false", onclick: () => { model = m.id; draw(); } },
        h("span", { class: "radio", "aria-hidden": "true" }), h("span", { class: "grow" }, h("b", {}, m.label), h("span", { class: "small muted" }, m.note)))));
      efforts.replaceChildren(...CHATS.efforts.map((e) => h("button", { class: `seg-btn ${e.id === effort ? "on" : ""}`, role: "radio", "aria-checked": e.id === effort ? "true" : "false", title: e.note, onclick: () => { effort = e.id; draw(); } }, e.label)));
      note.textContent = (CHATS.efforts.find((e) => e.id === effort) || {}).note || "";
    };
    const note = h("p", { class: "small muted" });
    const finish = (v) => { done = true; resolve(v); d.close(true); };
    const d = sheet({ cls: "dialog", title: "מודל ומאמץ",
      body: [h("p", { class: "lead" }, "חל מההודעה הבאה בשיחה הזו, ונשמר כברירת מחדל לשיחות חדשות."), h("div", { class: "label" }, "מודל"), models, h("div", { class: "label" }, "מאמץ חשיבה"), efforts, note],
      foot: [h("button", { class: "btn ghost", onclick: () => finish(null) }, "ביטול"), h("button", { class: "btn primary", onclick: () => finish({ model, effort }) }, "שמירה")],
      onClose: () => { if (!done) resolve(null); return true; } });
    draw();
  });
}

// One conversation surface: the sheet (from any screen) and the Ask page both use it.
// opts: ctx (record in view, or null), prompt (send at once in a new chat), fresh (start a new chat), wide (list column)
function chatPanel(opts = {}) {
  let id = opts.fresh || opts.prompt ? null : curChat.get();
  let mode = "chat";
  let draft = chatPrefs();
  let context = opts.ctx !== undefined ? opts.ctx : CURRENT.type && CURRENT.id ? { type: CURRENT.type, id: CURRENT.id } : null;
  let pollTimer = null;
  const meta = () => (id ? (CHATS.cache[id] && CHATS.cache[id].meta) || (CHATS.list || []).find((x) => x.id === id) || null : null);
  const items = () => (id && CHATS.cache[id] ? CHATS.cache[id].items : []);
  const setting = () => { const m = meta(); return m ? { model: m.model, effort: m.effort } : draft; };

  const titleEl = h("button", { class: "chat-title", dir: "auto", title: "שינוי שם", onclick: () => rename(meta()) });
  const modelBtn = h("button", { class: "chip model-chip", title: "מודל ומאמץ", onclick: () => chooseModel() });
  const listBtn = h("button", { class: "btn ghost sm list-toggle", "aria-pressed": "false", onclick: () => { mode = mode === "list" ? "chat" : "list"; draw(); if (mode === "list") filter.focus(); } }, icon("list", "sm"), h("span", {}, "שיחות"));
  const newBtn = h("button", { class: "btn ghost sm", onclick: () => newChat() }, icon("plus", "sm"), h("span", {}, "חדשה"));
  const log = h("div", { class: "chat", "aria-live": "polite" });
  const filter = h("input", { type: "search", placeholder: "חיפוש בשיחות…", dir: "auto", "aria-label": "חיפוש בשיחות", oninput: () => drawLists() });
  const listBody = h("div", { class: "chat-list-rows" });
  const listEl = h("div", { class: "chat-list" }, h("div", { class: "chat-list-head" }, filter), listBody);
  const side = opts.wide ? h("aside", { class: "chat-side" }, h("button", { class: "btn primary block", onclick: () => newChat() }, icon("plus", "sm"), "שיחה חדשה"), h("div", { class: "chat-list" }, h("div", { class: "chat-list-head" }, filter), listBody)) : null;
  const body = h("div", { class: "chat-body" });

  const ta = h("textarea", { placeholder: "לבקש, לשאול, להורות…", rows: 1, dir: "auto", "aria-label": "הודעה לעוזר",
    oninput: () => { ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 180)}px`; },
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } } });
  const btn = h("button", { class: "btn primary icon", "aria-label": "שליחה", onclick: () => send() }, icon("send"));
  const ctxChip = h("div", { class: "row-flex small ctx-row" });
  const composer = h("div", { class: "composer-inline stack" }, ctxChip, h("div", { class: "box row-flex" }, ta, btn));

  const drawCtx = () => ctxChip.replaceChildren(...[
    context ? h("span", { class: "chip on" }, h("span", { class: "muted" }, "מדבר על: "), ctxLabel(context), h("button", { class: "link-btn", "aria-label": "בלי הקשר", onclick: () => { context = null; drawCtx(); draw(); } }, "×")) : null,
    h("span", { class: "grow" }), modelBtn,
  ].filter(Boolean));

  function bubble(m, last) {
    if (m.role === "me") return h("div", { class: "msg me" }, m.context ? h("div", { class: "tiny faint" }, `על ${m.context}`) : null, h("div", { class: "bubble me" }, m.text));
    if (m.pending) return h("div", { class: "bubble ai typing" }, h("span", { class: "spin" }), ` ${modelLabel(m.model)} עובד על זה…`);
    if (m.error) return h("div", { class: "bubble ai err" }, icon("alert", "sm"), " ", m.error);
    const { body: text, suggestions } = splitSuggestions(m.text || "");
    const tools = [...new Set((m.steps || []).map((x) => x.tool).filter(Boolean))];
    const copy = h("button", { class: "link-btn", onclick: async () => { try { await navigator.clipboard.writeText(m.text || ""); toast("הועתק"); } catch { toast("לא הצלחתי להעתיק", { bad: true }); } } }, "העתקה");
    return h("div", { class: "bubble ai" }, md(text || "(אין תשובה)"),
      tools.length ? h("div", { class: "steps" }, `פעולות: ${tools.join(" · ")}`) : null,
      last && suggestions.length ? h("div", { class: "suggest" }, suggestions.map((x) => h("button", { class: "chip", onclick: () => send(x) }, x))) : null,
      h("div", { class: "msg-meta" }, [m.model ? `${modelLabel(m.model)} · ${effortLabel(m.effort)}` : null, m.at ? stamp(m.at) : null, ""].filter((x) => x !== null).join(" · "), copy));
  }
  function drawLog() {
    const list = items();
    const lastAi = list.map((x) => x.role).lastIndexOf("claude");
    const out = list.map((m, i) => bubble(m, i === lastAi));
    if (id && !CHATS.cache[id]) out.push(h("div", { class: "empty" }, h("span", { class: "spin" }), " טוען את השיחה…"));
    else if (!list.length) out.push(h("div", { class: "empty" }, icon("spark", "lg"), h("b", {}, "שיחה חדשה"), h("p", { class: "small" }, context ? `רואה איתך את ${ctxLabel(context)}, יכול לעדכן רשומות, להריץ סוכנים ולהציע צעדים.` : "יודע הכל על העסק, יכול לעדכן רשומות, להריץ סוכנים ולפתוח בקשות אישור."),
      h("div", { class: "suggest" }, contextSuggestions(context).map((x) => h("button", { class: "chip", onclick: () => send(x) }, x))),
      (CHATS.list || []).length && !opts.wide ? h("button", { class: "link-btn", onclick: () => { mode = "list"; draw(); } }, `או לחזור לשיחה קודמת (${CHATS.list.length})`) : null));
    log.replaceChildren(...out);
    const sc = log.closest(".sheet-body") || document.scrollingElement;
    requestAnimationFrame(() => { if (sc) sc.scrollTop = sc.scrollHeight; });
  }
  function drawLists() {
    const q = filter.value.trim().toLowerCase();
    const rows = (CHATS.list || []).filter((x) => !q || `${x.title} ${x.preview}`.toLowerCase().includes(q));
    const out = [];
    if (CHATS.list === null) out.push(h("div", { class: "empty small" }, h("span", { class: "spin" }), " טוען שיחות…"));
    else if (!rows.length) out.push(h("div", { class: "empty small" }, q ? "לא נמצאה שיחה." : "עוד אין שיחות. כל שיחה נשמרת כאן אוטומטית."));
    let group = null;
    for (const x of rows) {
      const g = dayGroup(x.updated);
      if (g !== group) { group = g; out.push(h("div", { class: "chat-group" }, g)); }
      out.push(h("div", { class: `chat-row ${x.id === id ? "on" : ""}` },
        h("button", { class: "chat-open", onclick: () => open(x.id) },
          h("b", { dir: "auto" }, CHATS.inflight[x.id] ? h("span", { class: "spin" }) : null, x.title || "שיחה"),
          x.preview ? h("span", { class: "small muted", dir: "auto" }, x.preview) : null,
          h("span", { class: "tiny faint" }, `${ago(x.updated)} · ${modelLabel(x.model)}`)),
        h("div", { class: "chat-row-acts" },
          h("button", { class: "btn ghost icon sm", "aria-label": "שינוי שם", title: "שינוי שם", onclick: () => rename(x) }, icon("edit", "sm")),
          h("button", { class: "btn ghost icon sm", "aria-label": "מחיקת השיחה", title: "מחיקה", onclick: () => remove(x) }, icon("trash", "sm")))));
    }
    listBody.replaceChildren(...out);
  }
  function draw() {
    const m = meta(), s = setting();
    titleEl.textContent = m ? m.title : "שיחה חדשה";
    titleEl.disabled = !m;
    modelBtn.replaceChildren(icon("spark", "sm"), `${modelLabel(s.model) || "Opus 5.5"} · ${effortLabel(s.effort) || "בינוני"}`);
    listBtn.setAttribute("aria-pressed", mode === "list" ? "true" : "false");
    listBtn.classList.toggle("on", mode === "list");
    drawCtx(); drawLists();
    if (opts.wide) {
      // Ask page: the list is a column on a wide screen; on a phone "שיחות" swaps it in for the conversation.
      if (!log.isConnected) body.replaceChildren(log);
      drawLog();
      side.classList.toggle("open", mode === "list");
      body.classList.toggle("hide-narrow", mode === "list");
      composer.classList.toggle("hide-narrow", mode === "list");
    } else if (mode === "list") { body.replaceChildren(listEl); composer.classList.add("hide"); }
    else { body.replaceChildren(log); composer.classList.remove("hide"); drawLog(); }
    btn.disabled = !!(id && CHATS.inflight[id]);
    if (panel.onTitle) panel.onTitle(m ? m.title : "שיחה חדשה");
    schedulePoll();
  }
  // The server keeps answering when the screen moves away; a turn still running is checked every few seconds.
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!id || CHATS.inflight[id] || !items().some((x) => x.pending)) return;
    const want = id;
    pollTimer = setTimeout(async () => { if (!alive() || id !== want) return; try { await fetchChat(want); } catch {} if (alive() && id === want) draw(); }, 5000);
  }
  const alive = () => (log.isConnected || listEl.isConnected || (side && side.isConnected));
  draw.alive = alive;
  CHATS.subs.add(draw);

  async function open(cid) {
    id = cid; curChat.set(cid); mode = "chat"; draw();
    if (!CHATS.inflight[cid]) { try { await fetchChat(cid); } catch (e) { toast(e.message, { bad: true }); if (e.status === 404) { CHATS.list = (CHATS.list || []).filter((x) => x.id !== cid); id = null; curChat.set(null); } } }
    if (id === cid) draw();
    ta.focus();
  }
  function newChat() {
    id = null; curChat.set(null); mode = "chat"; draft = chatPrefs(); draw(); ta.focus();
  }
  async function rename(x) {
    if (!x) return;
    const v = await ask({ title: "שם לשיחה", value: x.title, placeholder: "שם קצר", ok: "שמירה", required: "צריך שם" });
    if (!v) return;
    try { putMeta(await post({ op: "chat_update", id: x.id, title: v })); chatsChanged(); } catch (e) { toast(e.message, { bad: true }); }
  }
  async function remove(x) {
    if (!(await confirmDialog("למחוק את השיחה?", `"${x.title}" תימחק לגמרי. אי אפשר לבטל.`, "מחיקה", true))) return;
    try {
      await post({ op: "chat_delete", id: x.id });
      CHATS.list = (CHATS.list || []).filter((y) => y.id !== x.id); delete CHATS.cache[x.id];
      if (curChat.get() === x.id) curChat.set(null);
      if (id === x.id) id = null;
      chatsChanged(); toast("השיחה נמחקה");
    } catch (e) { toast(e.message, { bad: true }); }
  }
  async function chooseModel() {
    const v = await pickModel(setting());
    if (!v) return;
    localStorage.setItem(PREF_KEY, JSON.stringify(v));
    if (!id) { draft = v; draw(); return; }
    try { putMeta(await post({ op: "chat_update", id, ...v })); chatsChanged(); toast(`מעכשיו: ${modelLabel(v.model)} · מאמץ ${effortLabel(v.effort)}`); } catch (e) { toast(e.message, { bad: true }); }
  }
  async function send(text) {
    text = (text || ta.value).trim(); if (!text) return;
    if (id && CHATS.inflight[id]) { toast("העוזר עוד עונה בשיחה הזו. אפשר לפתוח שיחה חדשה בינתיים."); return; }
    ta.value = ""; ta.style.height = "auto";
    let cid = id;
    try {
      if (!cid) {
        const m = await post({ op: "chat_new", ...draft });
        cid = m.id; CHATS.cache[cid] = { meta: m, items: [] }; putMeta(m);
        if (id === null) { id = cid; curChat.set(cid); }
      } else if (!CHATS.cache[cid]) await fetchChat(cid);
    } catch (e) { ta.value = text; toast(e.message, { bad: true }); return; }
    const s = { model: CHATS.cache[cid].meta.model, effort: CHATS.cache[cid].meta.effort };
    const list = CHATS.cache[cid].items;
    const mine = { role: "me", text, at: new Date().toISOString(), context: ctxLabel(context) || undefined };
    const wait = { role: "claude", pending: true, ...s };
    list.push(mine, wait);
    CHATS.inflight[cid] = true; chatsChanged();
    try {
      const r = await post({ op: "chat", id: cid, text, context: context ? { ...context, label: ctxLabel(context) } : { view: CURRENT.view } });
      list.splice(list.indexOf(mine), 2, r.mine, r.item);
      putMeta(r.meta);
      if ((r.item.steps || []).some((x) => /save|score|import|run_agent|decide/.test(x.tool || ""))) ASSIST_CHANGED = true;
      delete CHATS.inflight[cid];
    } catch (e) {
      delete CHATS.inflight[cid];
      if (e.status && e.status < 500 && e.status !== 409) { list.splice(list.indexOf(mine), 2); ta.value = text; toast(e.message, { bad: true }); }
      // The connection dropped but the server may still be answering: show what it has saved, and keep checking.
      else { try { await fetchChat(cid); } catch { Object.assign(wait, { pending: false, error: `לא הצלחתי: ${e.message}` }); } }
    }
    chatsChanged();
    if (id === cid) ta.focus();
  }

  const panel = { side, body, composer, titleEl, modelBtn, listBtn, newBtn, focus: () => ta.focus(), newChat, onTitle: null, draw };
  // first paint, then fill from the server
  draw();
  (async () => {
    try { if (CHATS.list === null || !CHATS.models.length) await loadChats(); } catch (e) { toast(e.message, { bad: true }); CHATS.list = CHATS.list || []; }
    if (id && !(CHATS.list || []).some((x) => x.id === id)) { id = null; curChat.set(null); }
    if (id && !CHATS.inflight[id]) { try { await fetchChat(id); } catch { id = null; curChat.set(null); } }
    draft = chatPrefs();
    if (alive()) draw();
    if (opts.prompt) send(opts.prompt);
  })();
  return panel;
}
let ASSIST = null;
let ASSIST_CHANGED = false;
// From any screen: the last conversation, unless asked about a specific thing (a record or a ready question), which
// starts a new one. The list is one tap away.
function openAssistant(opts = {}) {
  if (!SCHEMA.integrations.anthropic) { toast("העוזר צריך מפתח Claude API בהגדרות Vercel.", { bad: true }); return; }
  if (ASSIST) ASSIST.close(true);
  const fresh = !!(opts.prompt || opts.ctx);
  const c = chatPanel({ ...opts, fresh });
  ASSIST_CHANGED = false;
  ASSIST = sheet({ kicker: [icon("spark", "sm"), "העוזר"], title: c.titleEl, body: c.body, foot: c.composer, cls: "assistant",
    actions: [c.listBtn, c.newBtn],
    onClose: () => { ASSIST = null; if (ASSIST_CHANGED) { ASSIST_CHANGED = false; route(); } return true; } });
  ASSIST.el.querySelector(".sheet-foot").classList.add("assist-foot");
  c.draw();
  setTimeout(() => c.focus(), 280);
}
function viewAsk() {
  CURRENT = { view: "ask" };
  const c = chatPanel({ ctx: null, wide: true });
  return [h("div", { class: "page-head ask-head" }, h("div", { class: "grow" }, h("div", { class: "kicker" }, icon("spark", "sm"), "העוזר"), h("h1", {}, c.titleEl)), c.listBtn, c.newBtn),
    !SCHEMA.integrations.anthropic ? h("div", { class: "banner" }, icon("alert"), h("p", {}, "צריך ANTHROPIC_API_KEY בהגדרות Vercel. בינתיים אפשר לעבוד עם Claude דרך החיבור (הגדרות).")) : null,
    h("div", { class: "ask-layout" }, c.side, h("div", { class: "ask-main" }, c.body)), h("div", { class: "composer" }, h("div", { class: "box-wrap" }, c.composer))];
}

// ---------- agents ----------
async function runAgent(agent, btn) {
  const old = btn ? [...btn.childNodes] : null;
  if (btn) { btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "רץ… (עד כמה דקות)"); }
  try {
    const run = await tool("run_agent", { agent: agent.id });
    if (run.skipped) toast(run.reason, { bad: true });
    else toast(run.status === "done" ? `${agent.name} סיים.` : `${agent.name}: ${label(runStatus(run.status))}`, { action: { label: "לסיכום", run: () => openRecordById("run", run.id) }, ms: 9000, bad: run.status === "failed" });
  } catch (e) { toast(e.message, { bad: true }); }
  if (btn) { btn.disabled = false; btn.replaceChildren(...old); }
}
async function viewAgents() {
  const [{ records: agents }, { records: runs }] = await Promise.all([get("list", { type: "agent" }), get("list", { type: "run", limit: 15 })]);
  const installed = new Set(agents.map((a) => a.name));
  const missing = SCHEMA.templates.filter((t) => !installed.has(t.name));
  const integ = SCHEMA.integrations;
  agents.sort((a, b) => (a.enabled === "no") - (b.enabled === "no") || String(b.last_run || "").localeCompare(String(a.last_run || "")));
  const card = (a) => {
    const sw = h("button", { class: `switch ${a.enabled !== "no" ? "on" : ""}`, role: "switch", "aria-checked": a.enabled !== "no" ? "true" : "false", "aria-label": `${a.name} פעיל`, onclick: async () => {
      const next = a.enabled === "no" ? "yes" : "no";
      try { await tool("save_record", { type: "agent", id: a.id, fields: { enabled: next } }); a.enabled = next; sw.classList.toggle("on", next === "yes"); sw.setAttribute("aria-checked", next === "yes" ? "true" : "false"); toast(next === "yes" ? `${a.name} הופעל` : `${a.name} כובה`); } catch (x) { toast(x.message, { bad: true }); }
    } });
    const st = a.last_status;
    return h("div", { class: "card agent" },
      h("h3", { dir: "auto" }, h("a", { href: `#agent/${a.id}`, onclick: (e) => { e.preventDefault(); openRecord("agent", a); } }, a.name)), sw,
      h("div", { class: "sched" }, h("span", { class: `dot ${st === "done" ? "good" : st === "failed" ? "bad" : st ? "warn" : ""}` }), scheduleText(a), a.last_run ? ` · רץ ${ago(a.last_run)}` : " · עוד לא רץ"),
      h("button", { class: "btn sm", onclick: (e) => runAgent(a, e.currentTarget) }, icon("play", "sm"), "הרצה"));
  };
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "סוכנים ואוטומציות"), h("div", { class: "sub" }, `${agents.filter((a) => a.enabled !== "no").length} פעילים. לפני כל ריצה הם קוראים את הלקחים, ומעבירים אליך רק כסף, פרסום, משפט ומותג.`)),
      h("button", { class: "btn", onclick: () => openRecord("agent", null) }, icon("plus", "sm"), "סוכן מותאם")),
    integ.anthropic ? null : h("div", { class: "banner" }, icon("alert"), h("p", {}, "הסוכנים כבויים עד שמוסיפים ANTHROPIC_API_KEY בהגדרות Vercel.")),
    missing.length && ME.admin ? h("div", { class: "card pad stack" }, h("b", {}, `${missing.length} סוכנים מוכנים שעוד לא הותקנו`), h("div", { class: "row-flex" },
      missing.map((t) => h("button", { class: "btn sm", onclick: async () => { await tool("install_agent", { template: t.key }); toast(`${t.name} הותקן`); route(); } }, icon("plus", "sm"), t.name)),
      missing.length > 1 ? h("button", { class: "btn sm primary", onclick: async () => { if (!(await confirmDialog("להתקין את כולם?", "כל סוכן ירוץ לפי התזמון שלו על חשבון ה-API שלך.", "להתקין"))) return; await tool("install_all_agents", {}); route(); } }, "להתקין את כולם") : null)) : null,
    h("div", { class: "agents" }, agents.map(card)),
    h("div", { class: "section-title" }, h("h2", {}, "ריצות אחרונות")),
    runs.length ? h("div", { class: "rows" }, runs.map((r) => h("a", { class: "rec-row", href: `#run/${r.id}`, onclick: (e) => { e.preventDefault(); openRecord("run", r); } },
      h("span", { class: `avatar ${r.status === "failed" ? "bad" : ""}` }, icon(r.status === "failed" ? "alert" : "bot")),
      h("div", { class: "main" }, h("div", { class: "row-flex" }, h("b", {}, (agents.find((a) => a.id === r.agent) || {}).name || r.agent), r.status !== "done" ? runPill(r.status) : null, h("span", { class: "xs faint" }, ago(r.started))),
        h("div", { class: "small muted", dir: "auto" }, lastParagraph(r.summary)))))) : h("p", { class: "muted" }, "אין ריצות עדיין."),
  ];
}

// ---------- settings ----------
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
  const buttons = h("div", { class: "row-flex" });
  const draw = async () => {
    buttons.replaceChildren();
    const st = await pushState().catch(() => ({ supported: false }));
    if (!st.supported) { status.textContent = isIOS() && !isStandalone() ? "באייפון התראות עובדות רק אחרי שמוסיפים את האפליקציה למסך הבית ופותחים אותה משם." : "הדפדפן הזה לא תומך בהתראות."; return; }
    if (st.permission === "denied") { status.textContent = "ההתראות חסומות בהגדרות הטלפון לאתר הזה. אפשר לאשר אותן מחדש בהגדרות האתר בדפדפן."; return; }
    if (st.sub) {
      status.textContent = "ההתראות פעילות במכשיר הזה: על כל בקשה שמחכה לאישורך, ועל סוכן מתוזמן שנכשל.";
      buttons.append(
        h("button", { class: "btn sm", onclick: async () => { try { const r = await post({ op: "push_test" }); toast(r.sent ? "נשלחה התראת בדיקה." : "לא נשלחה התראה. נסה לכבות ולהדליק שוב.", { bad: !r.sent }); } catch (e) { toast(e.message, { bad: true }); } } }, "התראת בדיקה"),
        h("button", { class: "btn sm danger", onclick: async () => { await post({ op: "push_unsubscribe", subscription: st.sub.toJSON() }).catch(() => {}); await st.sub.unsubscribe(); draw(); } }, "כיבוי במכשיר הזה"));
    } else {
      status.textContent = "ההתראות כבויות במכשיר הזה.";
      buttons.append(h("button", { class: "btn primary sm", onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== "granted") { draw(); return; }
          const { publicKey } = await post({ op: "push_key" });
          const sub = await st.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
          await post({ op: "push_subscribe", subscription: sub.toJSON() });
          toast("ההתראות הופעלו");
        } catch (x) { toast(x.message, { bad: true }); }
        draw();
      } }, "הפעלת התראות"));
    }
  };
  draw();
  const install = isStandalone() ? h("p", { class: "small" }, "האפליקציה מותקנת ופתוחה ממסך הבית.")
    : isIOS() ? h("ol", { class: "small" }, h("li", {}, "לפתוח את האתר ב-Safari."), h("li", {}, "ללחוץ על כפתור השיתוף."), h("li", {}, "לבחור \"הוספה למסך הבית\"."), h("li", {}, "לפתוח את Store HQ מהאייקון."))
      : h("div", { class: "stack" }, INSTALL_PROMPT ? h("button", { class: "btn primary sm", onclick: async () => { INSTALL_PROMPT.prompt(); await INSTALL_PROMPT.userChoice.catch(() => {}); INSTALL_PROMPT = null; route(); } }, "התקנה כאפליקציה") : null,
        h("p", { class: "small muted" }, "ב-Chrome: תפריט ⋮ ← \"התקנת אפליקציה\"."));
  return h("div", { class: "card" }, h("div", { class: "card-head" }, icon("phone"), h("h3", {}, "האפליקציה בטלפון")), h("div", { class: "card-body stack" }, install, h("b", { class: "small" }, "התראות"), status, buttons));
}
// ---------- the team (admins) ----------
const ROLE_NOTE = { admin: "כל ההרשאות, כמו הבעלים: אישורים, מחיקה, סוכנים, חיבורי Claude וניהול משתמשים.", member: "עובד/ת בכל המסכים, עם העוזר ועם Claude. לא מחליט/ה על אישורים, לא מוחק/ת, לא מתקין/ה סוכנים ולא מנהל/ת משתמשים." };
function roleSeg(cur, disabled) {
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "תפקיד" }, Object.entries(SCHEMA.roles).map(([k, t]) => h("label", {}, h("input", { type: "radio", name: "role", value: k, checked: cur === k, disabled }), h("span", {}, t))));
  const note = h("p", { class: "xs muted" }, ROLE_NOTE[cur] || "");
  seg.addEventListener("change", () => { note.textContent = ROLE_NOTE[seg.querySelector("input:checked").value] || ""; });
  return { el: h("div", { class: "field" }, h("div", { class: "lbl" }, "תפקיד"), seg, note), value: () => (seg.querySelector("input:checked") || {}).value };
}
let FIELD_N = 0;
const textField = (label, attrs, hint) => { const id = `tf-${++FIELD_N}`; const input = h("input", { type: "text", dir: "auto", id, ...attrs }); return { input, el: h("div", { class: "field" }, h("label", { for: id }, label), input, hint ? h("div", { class: "hint" }, hint) : null) }; };
// The link the admin sends: copy, or the phone's share sheet.
function linkSheet(user, link, fresh) {
  const shareText = `${user.name}, זה הקישור שלך להיכנס ל-Store HQ (בתוקף 7 ימים): ${link}`;
  sheet({ cls: "dialog", kicker: fresh ? "משתמש חדש" : "קישור כניסה", title: user.name,
    body: h("div", { class: "stack" },
      h("p", { class: "lead" }, fresh ? `שלחו ל${user.name} את הקישור. שם בוחרים אימייל וסיסמה ונכנסים. הקישור עובד פעם אחת, 7 ימים.` : "קישור חדש לבחירת סיסמה. הקישור הקודם כבר לא עובד. הקישור עובד פעם אחת, 7 ימים."),
      h("div", { class: "copyline" }, h("code", {}, link), h("button", { class: "btn sm", onclick: () => navigator.clipboard.writeText(link).then(() => toast("הקישור הועתק")) }, icon("copy", "sm"), "העתקה")),
      navigator.share ? h("button", { class: "btn primary block", onclick: () => navigator.share({ title: "Store HQ", text: shareText }).catch(() => {}) }, icon("share", "sm"), "שליחה…") : null),
  });
}
function userSheet(u) {
  const name = textField("שם", { value: u ? u.name : "", required: true, autocomplete: "off" });
  const email = textField("אימייל", { type: "email", dir: "ltr", value: u ? u.email || "" : "", autocomplete: "off" }, u && !u.owner ? "האימייל שאיתו נכנסים. אפשר להשאיר ריק: יבחרו אותו בקישור ההזמנה." : u && u.owner ? "לא חובה. עם אימייל אפשר גם להגדיר סיסמה אישית בהגדרות." : "לא חובה: יבחרו אותו בקישור ההזמנה.");
  const role = roleSeg(u ? u.role : "admin", u && u.owner);
  const err = h("p", { class: "err" });
  const save = async (btn) => {
    err.textContent = "";
    if (!name.input.value.trim()) { err.textContent = "צריך שם."; return; }
    btn.disabled = true;
    try {
      if (u) {
        await post({ op: "user_update", id: u.id, name: name.input.value, email: email.input.value, role: u.owner ? undefined : role.value() });
        m.close(true); toast("נשמר"); await refreshMe(); route();
      } else {
        const r = await post({ op: "user_create", name: name.input.value, email: email.input.value, role: role.value() });
        m.close(true); route(); linkSheet(r.user, r.link, true);
      }
    } catch (x) { err.textContent = x.message; btn.disabled = false; }
  };
  const m = sheet({ cls: "dialog", kicker: u ? (u.owner ? "בעלים" : SCHEMA.roles[u.role]) : "משתמש חדש", title: u ? u.name : "הוספת משתמש",
    body: h("form", { class: "form", onsubmit: (e) => e.preventDefault() }, name.el, email.el, role.el, err),
    foot: [h("button", { class: "btn ghost", onclick: () => m.close(true) }, "ביטול"), h("button", { class: "btn primary", onclick: (e) => save(e.currentTarget) }, u ? "שמירה" : "הוספה וקישור הזמנה")] });
  setTimeout(() => name.input.focus(), 260);
}
async function refreshMe() { SCHEMA = await get("schema"); ME = SCHEMA.me; }
async function viewUsers() {
  if (!ME.admin) return h("div", { class: "card empty" }, icon("info"), h("b", {}, "רק מנהלים רואים את המסך הזה"));
  const { users } = await get("users");
  const status = (u) => (u.owner ? pill("approved", "בעלים") : u.has_password ? pill("approved", "פעיל") : u.invite_open ? pill("pending", "הוזמן, עוד לא נכנס") : pill("pending", "עוד לא הוזמן"));
  const row = (u) => h("div", { class: "card user-row" },
    h("div", { class: "avatar" }, firstName(u.name).slice(0, 1)),
    h("div", { class: "grow" },
      h("div", { class: "row-flex" }, h("b", { dir: "auto" }, u.name), u.id === ME.id ? h("span", { class: "tag" }, "את/ה") : null, status(u)),
      h("div", { class: "xs muted" }, u.owner ? "בעלים · מנהל" : SCHEMA.roles[u.role], u.email ? [" · ", h("span", { class: "ltr" }, u.email)] : null, u.last_seen ? ` · נראה ${ago(u.last_seen)}` : u.owner ? "" : " · עוד לא נכנס")),
    h("div", { class: "row-flex" },
      h("button", { class: "btn sm", onclick: () => userSheet(u) }, icon("edit", "sm"), "עריכה"),
      u.owner ? null : h("button", { class: "btn sm", title: "קישור חדש לבחירת סיסמה", onclick: async () => { if (u.has_password && !(await confirmDialog("קישור כניסה חדש?", `${u.name} יבחר/תבחר סיסמה חדשה דרכו. עד אז הסיסמה הנוכחית עדיין עובדת.`, "יצירת קישור"))) return; try { const r = await post({ op: "user_reinvite", id: u.id }); route(); linkSheet(r.user, r.link, false); } catch (x) { toast(x.message, { bad: true }); } } }, icon("link", "sm"), u.has_password ? "איפוס סיסמה" : "קישור הזמנה"),
      u.owner || u.id === ME.id ? null : h("button", { class: "btn sm ghost danger", "aria-label": `הסרת ${u.name}`, onclick: async () => { if (!(await confirmDialog(`להסיר את ${u.name}?`, "הכניסה שלו/ה וחיבורי Claude שלו/ה נסגרים מיד. מה שעשה/תה במערכת נשאר.", "הסרה", true))) return; try { await post({ op: "user_remove", id: u.id }); toast(`${u.name} הוסר/ה`); route(); } catch (x) { toast(x.message, { bad: true }); } } }, icon("trash", "sm"))));
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "משתמשים"), h("div", { class: "sub" }, `${users.length} אנשים · ${users.filter((u) => u.owner || u.role === "admin").length} מנהלים`)),
      h("button", { class: "btn primary", onclick: () => userSheet(null) }, icon("plus", "sm"), "הוספת משתמש")),
    h("div", { class: "stack" }, users.map(row)),
    h("div", { class: "card pad stack" }, h("b", {}, "איך מצטרפים"), h("ol", { class: "small" },
      h("li", {}, "מוסיפים משתמש ובוחרים תפקיד."),
      h("li", {}, "שולחים לו/ה את הקישור שנוצר (וואטסאפ, מייל)."),
      h("li", {}, "בקישור בוחרים אימייל וסיסמה, ומשם נכנסים כרגיל. שכחו סיסמה? \"איפוס סיסמה\" יוצר קישור חדש.")),
      h("p", { class: "xs muted" }, Object.entries(SCHEMA.roles).map(([k, t]) => `${t}: ${ROLE_NOTE[k]}`).join(" "))),
  ];
}
// Your own name and password (settings).
function meBox() {
  const name = textField("השם שלך", { value: ME.name, autocomplete: "name" });
  const canPass = !ME.owner || !!ME.email;
  const cur = textField("הסיסמה הנוכחית", { type: "password", autocomplete: "current-password", dir: "ltr" });
  const pw = textField("סיסמה חדשה", { type: "password", autocomplete: "new-password", minlength: "8", dir: "ltr" }, "8 תווים לפחות.");
  const err = h("p", { class: "err" });
  return h("div", { class: "card" }, h("div", { class: "card-head" }, icon("user"), h("h3", {}, "החשבון שלי"), h("span", { class: "tag" }, ME.owner ? "בעלים" : SCHEMA.roles[ME.role])), h("div", { class: "card-body stack" },
    ME.email ? h("p", { class: "small muted" }, "נכנסים עם ", h("span", { class: "ltr" }, ME.email), ME.owner ? " או עם קוד הגישה" : "") : ME.owner ? h("p", { class: "small muted" }, "נכנסים עם קוד הגישה.") : null,
    name.el,
    h("div", { class: "row-flex" }, h("button", { class: "btn sm", onclick: async () => { err.textContent = ""; try { await post({ op: "me_update", name: name.input.value }); await refreshMe(); toast("השם נשמר"); route(); } catch (x) { err.textContent = x.message; } } }, "שמירת השם")),
    canPass ? h("details", {}, h("summary", {}, ME.owner ? "סיסמה אישית (בנוסף לקוד הגישה)" : "החלפת סיסמה"), h("div", { class: "stack" }, cur.el, pw.el,
      h("button", { class: "btn sm", onclick: async () => { err.textContent = ""; try { await post({ op: "me_update", current: cur.input.value, password: pw.input.value }); cur.input.value = ""; pw.input.value = ""; toast("הסיסמה הוחלפה"); } catch (x) { err.textContent = x.message; } } }, "החלפת סיסמה"))) : null,
    err));
}
async function viewSettings() {
  const i = SCHEMA.integrations;
  const st = (on, name, how) => h("li", {}, icon(on ? "checkc" : "info", on ? "ok" : "off"), h("div", {}, h("b", {}, name), on ? null : h("div", { class: "small muted" }, how)));
  const w = SCHEMA.weights;
  const crit = SCHEMA.types.product.fields;
  const out = h("p", { class: "small muted" });
  return [
    h("div", { class: "page-head" }, h("h1", {}, "חיבורים והגדרות")),
    h("div", { class: "stack-lg" },
      meBox(),
      phoneBox(),
      h("div", { class: "card" }, h("div", { class: "card-head" }, icon("spark"), h("h3", {}, "חיבור ל-Claude")), h("div", { class: "card-body stack" },
        h("p", { class: "small" }, "ב-Claude: הגדרות ← Connectors ← Add custom connector, עם הכתובת:"),
        h("div", { class: "copyline" }, h("code", {}, SCHEMA.mcp_url), h("button", { class: "btn sm", onclick: () => navigator.clipboard.writeText(SCHEMA.mcp_url).then(() => toast("הכתובת הועתקה")) }, "העתקה")),
        h("p", { class: "xs muted" }, "Claude יבקש להתחבר: נכנסים עם האימייל והסיסמה שלך (הבעלים: קוד הגישה) ומאשרים. כל אחד מחבר את ה-Claude שלו. אותו חיבור עובד ב-claude.ai, באפליקציות וב-Claude Code."),
        !ME.admin ? null : Object.keys(SCHEMA.grants).length ? h("ul", { class: "svc" }, Object.entries(SCHEMA.grants).map(([g, x]) => h("li", {}, icon("link"), h("div", { class: "grow small" }, `${SCHEMA.people[x.u || "owner"] || ""} · חובר ${stamp(new Date(x.created).toISOString())}, רוענן ${ago(new Date(x.refreshed).toISOString())}`), h("button", { class: "btn sm danger", onclick: async () => { if (!(await confirmDialog("לנתק את החיבור?", "Claude לא יוכל לגשת עד שתחבר מחדש.", "לנתק", true))) return; await post({ op: "disconnect", grant: g }); boot("settings"); } }, "ניתוק")))) : h("p", { class: "small muted" }, "אין חיבורים פעילים."))),
      h("div", { class: "card" }, h("div", { class: "card-head" }, icon("link"), h("h3", {}, "שירותים")), h("div", { class: "card-body" }, h("ul", { class: "svc" },
        st(i.store, "מסד נתונים", "מחברים Upstash מ-Vercel Marketplace. בלי זה הנתונים לא נשמרים."),
        st(i.anthropic, "Claude API לסוכנים ולעוזר", "ANTHROPIC_API_KEY"),
        st(i.apify, "Apify למחקר", "APIFY_TOKEN"),
        st(i.shopify_app, "Shopify (אפליקציית Store HQ)", "SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET מאפליקציה ב-Shopify Dev Dashboard. הצעדים: בדף המותג ← \"מה צריך כדי לפתוח חנות\"."),
        st(i.shopify_webhooks, "Shopify webhooks להזמנות", "נרשמים לבד כשחנות מתחברת"),
        st(i.cron_secret, "תזמון סוכנים", "CRON_SECRET")))),
      h("div", { class: "card" }, h("div", { class: "card-head" }, icon("target"), h("h3", {}, `מודל ניקוד המוצרים · גרסה ${w.version || 1}`)), h("div", { class: "card-body stack" },
        h("div", { class: "crit" }, Object.entries(w.values).sort((a, b) => b[1] - a[1]).map(([k, v]) => h("div", { class: "crit-row" }, h("div", {}, crit[k].label.replace("ציון: ", "")), h("div", { class: "pips" }, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h("i", { class: n <= Math.round(v * 20) ? "on" : "" }))), h("span", { class: "n" }, `${Math.round(v * 100)}%`)))),
        h("p", { class: "small muted" }, "המשקלות מתעדכנים לפי תוצאות אמיתיות: קריטריון שמפריד בין מוצרים מנצחים למפסידים מקבל משקל גדול יותר. צריך לפחות 5 מוצרים שהוכרעו."),
        h("div", { class: "row-flex" }, h("button", { class: "btn sm", onclick: async () => { try { const r = await tool("recalibrate_scoring", {}); out.textContent = r.changed ? `עודכן לגרסה ${r.version}.` : r.reason; } catch (e) { out.textContent = e.message; } } }, "כיול מחדש עכשיו")), out,
        (w.history || []).length ? h("details", {}, h("summary", {}, "היסטוריית שינויים"), h("pre", {}, JSON.stringify(w.history, null, 2))) : null)),
      i.shopify ? h("div", { class: "card pad" }, h("button", { class: "btn", onclick: async (e) => { e.currentTarget.disabled = true; try { const r = await tool("sync_shopify_orders", {}); toast(`סונכרנו ${r.created || 0} חדשות, ${r.updated || 0} עודכנו`); } catch (x) { toast(x.message, { bad: true }); } route(); } }, "סנכרון הזמנות מ-Shopify")) : null),
  ];
}

// ---------- router ----------
let ROUTING = 0;
async function route() {
  const [view, id] = (location.hash.slice(1) || "overview").split("/");
  const n = ++ROUTING;
  const main = shell(view);
  if (view !== "ask") CURRENT = { view, type: SCHEMA.types[view] ? view : null, id: id || null };
  let content;
  try {
    if (view === "overview" || !view) content = await viewOverview();
    else if (view === "ask") content = viewAsk();
    else if (view === "agents") content = await viewAgents();
    else if (view === "settings") content = await viewSettings();
    else if (view === "users") content = await viewUsers();
    else if (view === "agent" || view === "run") { content = await viewAgents(); if (id) setTimeout(() => openRecordById(view, id)); }
    else if (SCHEMA.types[view]) content = await viewList(view, id);
    else content = await viewOverview();
  } catch (e) {
    if (e.message === "signed_out") return;
    content = h("div", { class: "card empty" }, icon("alert"), h("b", {}, "משהו לא נטען"), h("p", { class: "small" }, e.message), h("button", { class: "btn sm", onclick: () => route() }, "לנסות שוב"));
  }
  if (n !== ROUTING) return;
  main.replaceChildren(...[content].flat(Infinity).filter(Boolean));
  if (view !== "ask") main.append(h("button", { class: "fab", "aria-label": "העוזר", title: "העוזר (מקש /)", onclick: () => openAssistant() }, icon("spark")));
  // refresh nav counts after the view knows them
  const side = $root.querySelector("nav.side");
  if (side && view !== "overview") { /* counts already from last overview */ }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !SHEETS.length && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); openAssistant(); }
});
async function boot(to) {
  try {
    if (location.hash.startsWith("#invite/")) return showInvite(location.hash.slice(8));
    SCHEMA = await get("schema");
    ME = SCHEMA.me;
    OV = await get("overview");
    COUNTS = OV.counts;
    PENDING = (OV.approvals_pending || []).length;
    if (to) location.hash = to;
    window.onhashchange = () => { while (SHEETS.length) SHEETS[SHEETS.length - 1].close(true); route(); };
    route();
  } catch (e) { if (e.message !== "signed_out") $root.replaceChildren(h("div", { class: "login" }, h("div", { class: "card empty" }, icon("alert"), h("b", {}, "לא הצלחתי להתחבר לשרת"), h("p", { class: "small" }, e.message), h("button", { class: "btn", onclick: () => boot() }, "לנסות שוב")))); }
}
boot();
