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
  lifestyle: "תמונת אווירה", ad: "מודעה", story: "סטורי", banner: "באנר לחנות", generated: "נוצרה ב-AI", ads: "מודעות", both: "חנות ומודעות",
  pets: "חיות מחמד", health: "בריאות", grooming: "טיפוח", other: "אחר",
  open: "פתוח", validated: "אומת", rejected: "נדחה", no: "לא", maybe: "אולי", yes: "כן",
  idea: "רעיון", research: "מחקר", sourcing: "איתור ספק", testing: "בבדיקה", winner: "מנצח", scaling: "בהגדלה", killed: "נפסל",
  competitor: "מתחרה", ours: "שלנו", brief: "בריף", producing: "בהפקה", ready: "מוכן", live: "באוויר", retired: "הוצא",
  running: "רץ", loser: "מפסיד", inconclusive: "לא חד", draft: "טיוטה", active: "פעיל", paused: "מושהה", ended: "הסתיים",
  new: "חדשה", ordered_from_supplier: "הוזמנה מהספק", shipped: "נשלחה", delivered: "נמסרה", issue: "בעיה", cancelled: "בוטלה",
  pending: "ממתין לך", paid: "שולם", refunded: "הוחזר", partially_refunded: "הוחזר חלקית", voided: "בוטל",
  partial: "נעצרה באמצע", refused: "נדחתה", rendering: "בהכנה", voice: "קריינות", ad_video: "מודעת וידאו",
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
  il: "ישראל", global: "עולם", direct: "ישיר", indirect: "עקיף", watching: "במעקב", ignored: "לא רלוונטי", marketplace_seller: "מוכר במרקטפלייס", content: "אתר תוכן", app: "אפליקציה",
  free: "חינם", paid: "בתשלום", unknown: "לא ידוע", interactive: "מוצא מידה", cm_table: "טבלה בס״מ", basic: "בסיסי",
  trends: "Google Trends", amazon_reviews: "ביקורות Amazon", suggest: "חיפושים בגוגל", tiktok_ads: "מודעות TikTok", tiktok_trends: "טרנדים ב-TikTok", tiktok_videos: "סרטונים ב-TikTok", meta_ads: "מודעות Meta", traffic: "תנועה לאתר", minea: "Minea", kalodata: "Kalodata", carousel: "קרוסלה",
  main: "המוצר עצמו", part: "חלק מהערכה",
  now: "עכשיו", at_risk: "בסיכון", late: "באיחור", next: "בהמשך",
};
const label = (v) => LABELS[v] || (/^stopped \(/.test(String(v)) ? "נעצרה באמצע" : v);
// A run's status for pills: old runs say "stopped (time_budget)", new ones "partial".
const runStatus = (s) => (/^stopped \(/.test(String(s || "")) ? "partial" : s);
const runPill = (s) => pill(runStatus(s), s === "running" ? "רץ עכשיו" : s === "failed" ? "נכשל" : label(runStatus(s)));
const TONE = {
  bad: ["late", "killed", "loser", "rejected", "issue", "cancelled", "failed", "refused", "refunded", "voided"],
  good: ["winner", "scaling", "validated", "done", "delivered", "live", "approved", "chosen", "paid", "ours", "high"],
  warn: ["at_risk", "direct", "partial", "needs_approval", "pending", "changes", "waiting", "running", "issue", "testing", "sample", "quoted", "medium", "maybe", "planning"],
  info: ["now", "indirect", "waiting_reply", "doing", "research", "sourcing", "producing", "brief", "contacted", "shipped", "ordered_from_supplier", "active", "new", "store_created", "connected", "setup"],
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
  // dir=auto goes by the first letter, so a Hebrew title that starts with "Google Trends" would flip to the left.
  if (attrs && attrs.dir === "auto" && el.value === undefined && /[\u0590-\u05FF]/.test(el.textContent)) el.dir = "rtl";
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
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0",
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  clip: "M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  stop: "M6 6h12v12H6z",
  pin: "M12 17v5M9 3h6l-1 6 4 3v2H6v-2l4-3z",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5",
  wifioff: "M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.8M19 12.9a10 10 0 0 0-2.1-1.6M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M12 20h.01",
  up: "M12 19V5M5 12l7-7 7 7",
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  flag: "M5 22V4M5 4h11l-2 4 2 4H5",
  chart: "M3 3v18h18M7 15l4-4 3 3 5-6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  thumb: "M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8a2 2 0 0 1-2 1.7H7V10l4-8a3 3 0 0 1 4 3.9z",
};
const icon = (name, cls) => s("svg", { class: `ico ${cls || ""}`, viewBox: "0 0 24 24", "aria-hidden": "true" }, s("path", { d: ICONS[name] || ICONS.info }));

// ---------- data ----------
async function api(path, opts) {
  let r;
  try { r = await fetch(path, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...opts }); } catch (e) {
    throw Object.assign(new Error(navigator.onLine ? "אין תשובה מהשרת. בדוק את החיבור ונסה שוב." : "אין חיבור לאינטרנט."), { offline: true });
  }
  // The service worker answers from the device's copy when the network fails (GET only): say so on screen.
  if (!opts || !opts.method || opts.method === "GET") { const c = r.headers.get("x-shq-cache"); const was = FROM_CACHE; FROM_CACHE = c || null; if (was !== FROM_CACHE) paintOffline(); }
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
// A record's title as a person reads it (names instead of codes and listing titles).
const nameText = (type, r) => (!r ? "" : type === "supplier" ? supName(r) : human(titleOf(type, r)));
const supName = (x) => NAMES[x.id] || x.short_name || human(x.name || x.title || "ספק");
// Whole shekels for reading at a glance; the exact sum is in the record.
const nis = (v) => (v == null || v === "" ? "–" : `${nf.format(Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10)} ₪`);
const daysText = (n) => (n ? `עד ${fmt(n)} ימים` : "");
// Grades in words. A bare 3.9 or 2/5 says nothing to someone who didn't build the model.
const verdict = (score, veto) => (veto ? ["נפסל", "bad"] : score == null ? ["עוד לא נבדק", ""] : score >= 4 ? ["מבטיח מאוד", "good"] : score >= 3.5 ? ["מבטיח", "good"] : score >= 3 ? ["בינוני", "warn"] : ["חלש", "bad"]);
const gradeWord = (v) => (v == null ? "לא נבדק" : ["", "חלש מאוד", "חלש", "בינוני", "טוב", "מצוין"][Math.round(v)] || fmt(v));
const levelWord = (v) => (v == null ? "–" : v >= 4 ? "גבוה" : v >= 3 ? "בינוני" : "נמוך");
const compWord = (v) => (v == null ? "לא נבדקה" : v >= 4 ? "נוחה" : v >= 3 ? "בינונית" : "קשה");
// What each criterion of the product score asks, and how to say it when it is strong or weak.
const CRIT = {
  c_pain: ["כמה הבעיה כואבת", "הבעיה כואבת", "הבעיה לא מספיק כואבת"],
  c_spend: ["האם אנשים כבר משלמים על פתרון", "אנשים כבר משלמים על פתרון", "אין הוכחה שמשלמים על זה"],
  c_demand_il: ["האם מחפשים את זה בישראל", "יש ביקוש בישראל", "אין עדיין הוכחה לביקוש בישראל"],
  c_margin: ["כמה כסף נשאר מכל מכירה", "נשאר רווח טוב", "נשאר מעט כסף"],
  c_brand: ["האם אפשר לבנות סביבו מותג", "אפשר לבנות סביבו מותג", "קשה לבנות סביבו מותג"],
  c_gap: ["כמה אנחנו שונים מהמתחרים בישראל", "שונה ממה שיש בישראל", "דומה למה שכבר נמכר בישראל"],
  c_competition: ["כמה התחרות נוחה לנו", "התחרות נוחה", "התחרות קשה או לא מוכחת"],
  c_regulatory: ["כמה זה פשוט מבחינת חוק ותקנים", "כמעט בלי רגולציה", "רגולציה מסובכת"],
  c_shipping: ["כמה קל לשלוח ולהחזיר", "קל לשלוח", "משלוח או החזרות בעייתיים"],
};
const critName = (k) => (CRIT[k] ? CRIT[k][0] : ((T("product").fields[k] || {}).label || k).replace(/^ציון: /, ""));
const critSay = (k, strong) => (CRIT[k] ? CRIT[k][strong ? 1 : 2] : critName(k));
// The professional terms that stay in texts agents write: a tap explains them.
const TERMS = {
  CTR: "כמה אחוזים מהאנשים שראו את המודעה לחצו עליה.",
  CPA: "כמה כסף פרסום עולה להביא הזמנה אחת.",
  ROAS: "כמה שקלים נכנסים על כל שקל שיוצא על פרסום. 2 אומר ששקל פרסום הביא 2 ₪ מכירות.",
  MOQ: "הכמות הקטנה ביותר שהספק מוכן למכור. אצלנו חייב להיות 1.",
  CPM: "כמה עולה להציג מודעה אלף פעמים.",
  CPC: "כמה עולה לחיצה אחת על מודעה.",
  AOV: "כמה לקוח משלם בממוצע בהזמנה אחת.",
  CVR: "כמה אחוזים מהמבקרים בחנות קונים.",
  UGC: "סרטון או תמונה בסגנון של לקוח רגיל, לא של סטודיו.",
};
const termBtn = (k) => h("button", { type: "button", class: "term", title: TERMS[k], onclick: (e) => { e.preventDefault(); e.stopPropagation(); toast(`${k}: ${TERMS[k]}`, { ms: 8000 }); } }, k);

// ---------- text with links: a small, safe markdown (bold, lists, tables, headings, code), URLs and record ids ----------
const ID_PREFIX = { PR: "problem", PD: "product", HK: "hook", CR: "creative", EX: "experiment", CP: "campaign", OR: "order", LN: "learning", TK: "task", AP: "approval", FN: "finance", AG: "agent", RN: "run", SP: "supplier", AC: "action", BR: "brand", CM: "competitor", AS: "asset", RS: "research" };
// Codes like SP-096 are for the system and for Claude. People see names: NAMES comes from the server (op names),
// ALIAS turns a supplier's listing title into its short name. The code itself is at the bottom of each record.
let NAMES = {}, ALIAS = [], NAMES_AT = 0, NAMES_BUSY = null;
const ID_ONE = `(?:${Object.keys(ID_PREFIX).join("|")})-\\d{3,}`;
function loadNames() {
  return NAMES_BUSY || (NAMES_BUSY = get("names").then((r) => {
    NAMES = r.names || {}; NAMES_AT = Date.now();
    ALIAS = Object.entries(r.alias || {}).sort((a, b) => b[0].length - a[0].length);
    for (const id of Object.keys(NAMES)) if (RE_ONE.test(NAMES[id])) NAMES[id] = human(human(NAMES[id])); // a title that names other records
    for (const a of document.querySelectorAll("[data-name]")) if (NAMES[a.dataset.name]) a.textContent = clip(NAMES[a.dataset.name], 48);
  }).catch(() => { NAMES_AT = Date.now(); }).finally(() => { NAMES_BUSY = null; }));
}
// The name behind a code. One we don't know yet (just created) shows as its kind, and the names are read again.
function nameOf(id) {
  if (NAMES[id]) return NAMES[id];
  const type = ID_PREFIX[String(id).slice(0, 2)];
  if (type === "run") return "ריצת סוכן";
  if (Date.now() - NAMES_AT > 20000) loadNames();
  return type && SCHEMA.types[type] ? SCHEMA.types[type].one : String(id);
}
// Plain text (titles, notifications) without codes: listing titles become short names, a code in brackets is dropped,
// any other becomes the record's name.
// Names of tools and fields that slip into texts agents write.
const MACHINE = { prepare_outreach: "הכנת פנייה", unit_economics: "חישוב הרווח", supplier_quote: "הצעת מחיר מ-CJ", supplier_search: "חיפוש ספקים", supplier_images: "תמונות ספק", score_product: "הערכת המוצר", research_run: "הרצת מחקר", research_ideas: "רעיונות למחקר", competitor_check: "בדיקת מתחרה", competitor_intel: "נתוני מתחרה", asset_to_store: "העלאת תמונה לחנות", image_generate: "יצירת תמונה", unit_cost: "מחיר יחידה", shipping_il: "משלוח לישראל", shipping_days: "ימי משלוח", shipping_cost: "עלות משלוח", supplier_url: "קישור הספק", browser_prompt: "הנחיה לדפדפן", needs_approval: "מחכה לאישור", waiting_reply: "מחכה לתשובה" };
const plain = (k) => (CRIT[k] ? CRIT[k][0] : MACHINE[k] || k);
const RE_AFTER = new RegExp(`\\s*\\((?:אושר\\s+)?${ID_ONE}(?:\\s*[,/+]\\s*${ID_ONE})*\\)`, "g"), RE_ID = new RegExp(`\\b${ID_ONE}\\b`, "g"), RE_ONE = new RegExp(`\\b${ID_ONE}\\b`);
function human(text) {
  let t = String(text ?? "");
  for (const [full, short] of ALIAS) if (t.includes(full)) t = t.split(full).join(short);
  return t.replace(RE_AFTER, "").replace(RE_ID, (id) => `"${clip(nameOf(id), 40)}"`).replace(/\b[a-z]+_[a-z_]+\b/g, plain);
}
function inline(text) {
  const out = [], explained = new Set();
  const re = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(https?:\/\/[^\s)\]，,]+)|\b(PR|PD|HK|CR|EX|CP|OR|LN|TK|AP|FN|AG|RN|SP|AC|BR|CM|AS|RS)-(\d{3,})\b|\b([a-z]+_[a-z_]+)\b|\b(CTR|CPA|ROAS|MOQ|CPM|CPC|AOV|CVR|UGC)\b/g;
  let last = 0, m;
  const str = String(text);
  while ((m = re.exec(str))) {
    if (m.index > last) out.push(str.slice(last, m.index));
    if (m[1]) out.push(h("strong", {}, inline(m[2])));
    else if (m[3]) out.push(...(new RegExp(`^${ID_ONE}$`).test(m[4]) || plain(m[4]) !== m[4] ? inline(m[4]) : [h("code", {}, m[4])]));
    else if (m[5]) { let u = m[5].replace(/[.,;:!?)]+$/, ""); const tail = m[5].slice(u.length); let host = u; try { host = new URL(u).hostname.replace(/^www\./, ""); } catch {} out.push(h("a", { href: u, target: "_blank", rel: "noopener noreferrer", class: "url", title: u }, host)); if (tail) out.push(tail); }
    else if (m[8]) out.push(plain(m[8]));
    else if (m[9]) { out.push(explained.has(m[9]) ? m[9] : termBtn(m[9])); explained.add(m[9]); }
    else { const id = `${m[6]}-${m[7]}`; out.push(refLink(ID_PREFIX[m[6]], id)); }
    last = re.lastIndex;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}
// Text still being written: an opened ** without its pair would show as stars until the pair arrives.
function tidyLive(t) { const n = (t.match(/\*\*/g) || []).length; return n % 2 ? t.replace(/\*\*(?![\s\S]*\*\*)/, "") : t; }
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
// Sheets take part in the browser's history: opening one adds an entry (with the record's address when it has one),
// so the phone's back button, the edge swipe and the desktop back button close it instead of leaving the screen.
// SKIP_NAV counts the history moves the app makes itself, which the popstate/hashchange handlers ignore.
let SHEET_SEQ = 0, SKIP_NAV = 0;
const AFTER_NAV = []; // what to do once the app's own back move has landed
const narrow = () => window.matchMedia("(max-width: 959px)").matches;
function sheet({ kicker, title, body, foot, cls, onClose, actions, url, afterClose }) {
  const scrim = h("div", { class: "scrim" });
  const seq = ++SHEET_SEQ;
  let closed = false;
  const prevHref = location.href;
  history.pushState({ shq: "sheet", n: seq }, "", url || location.href);
  const close = async (force, fromHistory, then) => {
    if (closed) return true;
    if (!force && onClose && (await onClose()) === false) {
      if (fromHistory) history.pushState({ shq: "sheet", n: seq }, "", url || location.href); // the back move undone
      return false;
    }
    closed = true;
    el.classList.remove("in"); scrim.classList.remove("in");
    el.style.transform = "";
    setTimeout(() => { el.remove(); scrim.remove(); }, 230);
    const i = SHEETS.indexOf(api_); if (i >= 0) SHEETS.splice(i, 1);
    document.body.classList.toggle("locked", SHEETS.length > 0);
    const after = () => { if (afterClose) afterClose(); if (then) then(); };
    if (!fromHistory && history.state && history.state.shq === "sheet" && history.state.n === seq) { SKIP_NAV++; AFTER_NAV.push(after); history.back(); }
    else after();
    return true;
  };
  const bodyEl = h("div", { class: "sheet-body" }, body);
  const footEl = foot ? h("div", { class: "sheet-foot" }, foot) : null;
  const titleEl = h("h2", { dir: "auto" }, title || "");
  const kickerEl = h("div", { class: "kicker" }, kicker || "");
  const actionsEl = h("div", { class: "row-flex" }, actions || []);
  const head = h("div", { class: "sheet-head" }, h("div", { class: "t" }, kickerEl, titleEl), actionsEl, h("button", { class: "btn ghost icon", "aria-label": "סגירה", onclick: () => close() }, icon("x")));
  const grab = h("div", { class: "grab", "aria-hidden": "true" });
  const el = h("div", { class: `sheet ${cls || ""}`, role: "dialog", "aria-modal": "true", "aria-label": typeof title === "string" ? title : "" }, grab, head, bodyEl, footEl);
  scrim.addEventListener("click", () => close());
  document.body.append(scrim, el);
  document.body.classList.add("locked");
  requestAnimationFrame(() => { scrim.classList.add("in"); el.classList.add("in"); });
  dragToClose(el, [grab, head], bodyEl, () => close());
  const api_ = { el, seq, prevHref, close, go: (href) => close(true, false, () => { location.hash = href.replace(/^#/, ""); }), body: bodyEl, setBody: (n) => bodyEl.replaceChildren(...[n].flat(Infinity).filter(Boolean)), setFoot: (n) => { if (footEl) footEl.replaceChildren(...[n].flat(Infinity).filter(Boolean)); }, setTitle: (t) => { titleEl.textContent = t; }, setKicker: (k) => kickerEl.replaceChildren(...[k].flat(Infinity).filter(Boolean)), setActions: (a) => actionsEl.replaceChildren(...[a].flat(Infinity).filter(Boolean)) };
  SHEETS.push(api_);
  return api_;
}
// Pull a sheet down by its handle or header (or from the top of its content) to close it, like a native sheet.
function dragToClose(el, handles, scroller, close) {
  let y0 = null, dy = 0, t0 = 0, fromBody = false;
  const start = (e, body) => {
    if (!narrow()) return;
    if (e.touches.length !== 1) return;
    if (body && scroller.scrollTop > 0) return;
    if (e.target.closest("textarea, input, select, .chips, .tbl, pre")) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); fromBody = body;
  };
  const move = (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (fromBody && (dy < 0 || scroller.scrollTop > 0)) { y0 = null; return; }
    if (dy > 0) { if (fromBody && dy > 8) e.preventDefault(); el.classList.add("dragging"); el.style.transform = `translateY(${dy}px)`; }
  };
  const end = () => {
    if (y0 == null) return;
    el.classList.remove("dragging");
    const fast = dy > 60 && Date.now() - t0 < 250;
    y0 = null;
    if (dy > 130 || fast) { haptic(); close(); } else el.style.transform = "";
  };
  for (const hd of handles) { hd.addEventListener("touchstart", (e) => start(e, false), { passive: true }); }
  scroller.addEventListener("touchstart", (e) => start(e, true), { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
}
const haptic = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch {} };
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
// Five areas, by the kind of work. Each area's screens are one tap apart (the strip under the top bar on phones, the
// side menu on computers). Items: [view, short name for the strip, icon, full title].
const SECTIONS = [
  { key: "today", label: "היום", icon: "home", items: [["overview", "סקירה", "home", "היום"], ["approval", "אישורים", "checkc", "אישורים"], ["action", "מוכן לך", "send", "מוכן לביצוע"], ["task", "משימות", "list", "משימות"], ["phases", "שלבים", "flag", "שלבים"]] },
  { key: "research", label: "מחקר", icon: "chart", items: [["research", "נתונים", "chart", "מחקר ונתונים"], ["problem", "כאבים", "target", "בעיות וכאבים"], ["competitor", "מתחרים", "eye", "מתחרים"], ["hook", "הוקים", "hook", "ספריית הוקים"]] },
  { key: "product", label: "מוצרים", icon: "box", items: [["product", "מוצרים", "box", "מוצרים"], ["supplier", "ספקים", "factory", "ספקים"], ["creative", "קריאייטיב", "image", "קריאייטיב"], ["asset", "תמונות", "camera", "תמונות ונכסים"], ["brand", "חנות", "store", "מותגים וחנויות"]] },
  { key: "sales", label: "מכירות", icon: "mega", items: [["experiment", "ניסויים", "flask", "ניסויים"], ["campaign", "קמפיינים", "mega", "קמפיינים"], ["order", "הזמנות", "truck", "הזמנות"], ["finance", "כספים", "wallet", "כספים"]] },
  { key: "system", label: "המערכת", icon: "gear", items: [["inbox", "התראות", "bell", "התראות"], ["agents", "סוכנים", "bot", "סוכנים"], ["learning", "לקחים", "bulb", "לקחים"], ["users", "משתמשים", "users", "משתמשים"], ["settings", "הגדרות", "gear", "הגדרות"]] },
];
const NAV = SECTIONS.map((g) => ({ group: g.label, key: g.key, items: g.items.map(([v, , i, t]) => [v, t, i]) }));
const sectionOf = (view) => SECTIONS.find((g) => g.items.some(([v]) => v === (view === "agent" || view === "run" ? "agents" : view))) || null;
const VIEW_TITLE = { ...Object.fromEntries(NAV.flatMap((g) => g.items.map(([v, t]) => [v, t]))), ask: "העוזר" };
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
    items = results.slice(0, 12).map((r) => h("a", { href: `#${r.type}/${r.id}`, onclick: () => { res.classList.add("hide"); input.value = ""; } }, icon(ICON_OF[r.type] || "info", "sm"), h("span", { class: "t", dir: "auto" }, NAMES[r.id] && r.type === "supplier" ? NAMES[r.id] : human(r.title)), h("span", { class: "tag" }, T(r.type) ? T(r.type).one : "")));
    res.replaceChildren(...(items.length ? items : [h("div", { class: "empty small" }, "לא נמצא כלום.")]));
    res.classList.remove("hide");
  }
  return h("div", { class: "search" }, icon("search", "sm"), input, res);
}

// Badges that change without a new screen (the pulse): elements with data-badge="unread|approvals".
let PULSE = { unread: null, approvals: 0, awaiting: [] };
function paintBadges() {
  PENDING = PULSE.approvals;
  for (const el of document.querySelectorAll("[data-badge]")) {
    const n = el.dataset.badge === "unread" ? PULSE.unread : PULSE.approvals;
    el.textContent = n > 99 ? "99+" : n ? String(n) : "";
    el.classList.toggle("hide", !n);
    el.setAttribute("aria-label", n ? `${n} חדשים` : "");
  }
  const total = PULSE.unread || PULSE.approvals;
  if (navigator.setAppBadge) (total ? navigator.setAppBadge(total) : navigator.clearAppBadge()).catch(() => {});
}
const badge = (kind) => h("span", { class: "badge hide", "data-badge": kind });

function shell(view) {
  const on = (v) => view === v || (view === "agent" && v === "agents") || (view === "run" && v === "agents");
  const side = h("nav", { class: "side", "aria-label": "ניווט" },
    h("div", { class: "brand" }, h("span", { class: "brandmark" }, "HQ"), "Store HQ"),
    searchBox(),
    h("a", { href: "#ask", class: view === "ask" ? "on ask-link" : "ask-link" }, icon("spark"), h("span", {}, "העוזר")),
    NAV.map((g) => [h("div", { class: "grp" }, g.group),
      g.items.filter(navOk).map(([v, t, i]) => h("a", { href: `#${v}`, class: on(v) ? "on" : "", "aria-current": on(v) ? "page" : null }, icon(i), h("span", {}, t),
        v === "approval" ? badge("approvals") : v === "inbox" ? badge("unread") : null))]),
    h("div", { class: "foot" }, h("a", { href: "#settings", class: "me" }, icon("user"), h("span", {}, ME.name), h("span", { class: "n" }, ME.owner ? "בעלים" : SCHEMA.roles[ME.role] || "")), h("a", { href: "#", onclick: (e) => { e.preventDefault(); signOut(); } }, icon("logout"), h("span", {}, "יציאה"))));
  const title = VIEW_TITLE[view] || (SCHEMA.types[view] ? SCHEMA.types[view].label : "Store HQ");
  const sec = sectionOf(view);
  const top = h("header", { class: "topbar" }, h("button", { class: "brandmark menu-btn", "aria-label": "כל המסכים", title: "כל המסכים", onclick: () => { haptic(5); openMenuSheet(); } }, "HQ"), h("h1", {}, title),
    h("button", { class: "btn ghost icon", "aria-label": "חיפוש", onclick: openSearchSheet }, icon("search")),
    h("a", { class: `btn ghost icon bell${view === "inbox" ? " on" : ""}`, href: "#inbox", "aria-label": "התראות" }, icon("bell"), badge("unread")));
  // the area's screens, one tap apart (phones and tablets)
  const sub = sec && sec.items.filter(navOk).length > 1 ? h("nav", { class: "subnav", "aria-label": sec.label }, sec.items.filter(navOk).map(([v, short, i]) =>
    h("a", { href: `#${v}`, class: `sub${on(v) ? " on" : ""}`, "aria-current": on(v) ? "page" : null, onclick: () => haptic(4) }, short,
      v === "approval" ? badge("approvals") : v === "inbox" ? badge("unread") : null))) : null;
  if (sub) top.append(sub);
  if (sub) setTimeout(() => { const el = sub.querySelector(".on"); if (el) el.scrollIntoView({ inline: "center", block: "nearest" }); });
  // A tab goes back to the screen last open in its area; tapping the open area's tab goes to its first screen.
  const tab = (g, b) => {
    const cur = sec && sec.key === g.key;
    const last = localStorage.getItem(`shq:last:${g.key}`);
    const target = cur ? g.items[0][0] : last && g.items.some(([v]) => v === last) ? last : g.items[0][0];
    return h("a", { href: `#${target}`, class: `tab${cur ? " on" : ""}`, "aria-current": cur ? "page" : null, onclick: () => haptic(5) }, icon(g.icon), h("span", {}, g.label), b || null);
  };
  const S_ = Object.fromEntries(SECTIONS.map((g) => [g.key, g]));
  const tabs = h("nav", { class: "tabbar", "aria-label": "ניווט ראשי" },
    tab(S_.today, badge("approvals")), tab(S_.research),
    h("button", { class: `tab ask-tab${view === "ask" ? " on" : ""}`, "aria-label": "העוזר", onclick: () => { haptic(5); openAssistant(); } }, h("span", { class: "ask-dot" }, icon("spark")), h("span", {}, "העוזר")),
    tab(S_.product), tab(S_.sales));
  if (sec) localStorage.setItem(`shq:last:${sec.key}`, view === "agent" || view === "run" ? "agents" : view);
  const main = h("main", { id: "main" }, h("div", { class: "skel" }, h("i"), h("i"), h("i"), h("i")));
  const offline = h("div", { class: "offline-bar hide", role: "status" }, icon("wifioff", "sm"), h("span", {}, "אין חיבור. מוצג מה שנשמר במכשיר."));
  $root.replaceChildren(h("div", { class: `app${sub ? " has-sub" : ""}` }, side, h("div", { class: "content" }, top, offline, main), tabs));
  window.onscroll = () => top.classList.toggle("scrolled", window.scrollY > 4);
  paintBadges(); paintOffline();
  return main;
}
async function signOut() {
  await api("/api/session", { method: "DELETE" }).catch(() => {});
  if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ op: "signed_out" }); // drop the cached data
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  while (SHEETS.length) await SHEETS[SHEETS.length - 1].close(true, true);
  showLogin();
}
function openMenuSheet() {
  const body = h("div", { class: "menu-sheet" },
    h("a", { href: "#ask", class: "btn block primary", onclick: (e) => { e.preventDefault(); m.close(true).then(() => openAssistant()); } }, icon("spark"), "לשאול את העוזר"),
    SECTIONS.map((g) => [h("div", { class: "grp" }, g.label),
      h("div", { class: "grid" }, g.items.filter(navOk).map(([v, , i, t]) => h("a", { href: `#${v}`, class: "menu-item", onclick: (e) => { e.preventDefault(); m.go(`#${v}`); } }, icon(i), t,
        v === "approval" ? badge("approvals") : v === "inbox" ? badge("unread") : null)))]),
    h("div", { class: "grp" }, ""), h("a", { href: "#", class: "btn block", onclick: (e) => { e.preventDefault(); signOut(); } }, icon("logout"), "יציאה"));
  const m = sheet({ title: "כל המסכים", body });
  paintBadges();
}
function openSearchSheet() {
  const box = searchBox();
  const m = sheet({ title: "חיפוש", body: box, cls: "full" });
  box.addEventListener("click", (e) => { const a = e.target.closest("a[href^='#']"); if (a) { e.preventDefault(); m.go(a.getAttribute("href")); } });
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
// What an approval decides, inside the approval itself: the messages that will go out (recipient, subject, the whole
// text, each one editable or left out), what the money buys, the page or brand text that will be published, the
// legal text. Everything comes from one call (op approval: the request plus every record it names).
const APPROVAL_LEAD = {
  outreach: (n) => `${n === 1 ? "הודעה אחת" : `${n} הודעות`} לספקים. שום דבר לא נשלח מהשרת: אחרי האישור כל הודעה נפתחת אצלך בלחיצה (Gmail או וואטסאפ), ורק אתם שולחים.`,
  money: () => "על מה הכסף יוצא, כמה, ומה החלופות.",
  publish: () => "מה יעלה לציבור, בדיוק כפי שהלקוחות יראו.",
  legal: () => "הטקסט והפרטים שהאישור המשפטי חל עליהם.",
  brand: () => "החלטת המותג והפרטים שלה.",
};
// "כ-15 דקות", "כשעה", "כ-8 שעות": nobody plans a day in 504 minutes.
const minText = (m) => (m < 50 ? (m === 1 ? "דקה" : `כ-${fmt(m)} דקות`) : m < 80 ? "כשעה" : m < 110 ? "כשעה וחצי" : m < 150 ? "כשעתיים" : `כ-${Math.round(m / 60)} שעות`);
const clip = (s, n) => (String(s || "").length > n ? `${String(s).slice(0, n)}…` : String(s || ""));
function kv(k, v, cls) { return v == null || v === "" ? null : h("div", { class: `kv ${cls || ""}` }, h("span", { class: "k" }, k), h("span", { class: "v", dir: "auto" }, typeof v === "string" ? human(v) : v)); }
// Who a message goes to: an address as it is, a long page link by its site's name.
function toWhom(to) {
  if (!/^https?:/.test(to)) return h("span", { class: "ltr" }, to);
  let host = to; try { host = new URL(to).hostname.replace(/^www\./, ""); } catch { /* as is */ }
  return h("a", { href: to, target: "_blank", rel: "noopener noreferrer" }, "דף המוצר ב-", h("span", { class: "ltr" }, host));
}
function refLink(type, id, text) { return h("a", { href: `#${type === "run" ? "agents" : type}/${id}`, class: "idref", "data-name": text ? null : id, title: text ? null : NAMES[id] || null, onclick: (e) => { e.preventDefault(); e.stopPropagation(); openRecordById(type, id); } }, text || clip(nameOf(id), 48)); }
// A long text shown closed to a few lines, with a button to read it all.
function foldText(text, cls) {
  const pre = h("pre", { class: `draft ${cls || ""}`, dir: "auto" }, text || "");
  if (String(text || "").split("\n").length <= 7 && String(text || "").length <= 500) return pre;
  pre.classList.add("clamp");
  const btn = h("button", { class: "link-btn small", type: "button", onclick: () => { const c = pre.classList.toggle("clamp"); btn.textContent = c ? "להציג הכל" : "לקצר"; } }, "להציג הכל");
  return h("div", { class: "fold" }, pre, btn);
}
// One outgoing message: to whom, about what, the full draft, and per-message edit or leave out.
function outreachItem(it, refresh, canAct) {
  const a = it.record;
  const out = a.status === "skipped";
  const actions = !canAct ? null : out
    ? h("div", { class: "row-flex" }, h("span", { class: "xs faint" }, "הוצאה מהשליחה"), h("button", { class: "link-btn small", type: "button", onclick: async () => { try { await tool("mark_action", { id: a.id, status: "ready", note: "הוחזרה לשליחה" }); toast("הוחזרה. תישלח רק אחרי האישור."); refresh(); } catch (x) { toast(x.message, { bad: true }); } } }, "להחזיר"))
    : h("div", { class: "row-flex" },
      h("button", { class: "btn sm", type: "button", onclick: () => openRecord("action", a, { edit: true }) }, icon("edit", "sm"), "לערוך"),
      h("button", { class: "btn sm ghost", type: "button", onclick: async () => { const n = await ask({ title: "להוציא את ההודעה מהשליחה", lead: "שאר ההודעות יאושרו בלעדיה. אפשר להחזיר אותה אחר כך.", placeholder: "למה? (לא חובה)", ok: "להוציא" }); if (n === null) return; try { await tool("mark_action", { id: a.id, status: "skipped", note: n || "הוצאה מהשליחה לפני האישור" }); toast("הוצאה מהשליחה"); refresh(); } catch (x) { toast(x.message, { bad: true }); } } }, "להוציא מהשליחה"));
  return h("div", { class: `msg card ${out ? "off" : ""}` },
    h("div", { class: "msg-head" }, h("span", { class: "avatar" }, icon(a.channel === "whatsapp" ? "phone" : "send", "sm")),
      h("div", { class: "grow" },
        h("div", { class: "small", dir: "auto" }, h("b", {}, it.supplier_name ? clip(human(it.supplier_name), 70) : clip(human(a.title), 70))),
        h("div", { class: "xs faint" }, [label(a.channel || "none"), it.product_name ? clip(human(it.product_name), 40) : null].filter(Boolean).join(" · "))),
      out ? pill("skipped") : null),
    kv("אל", a.to ? toWhom(a.to) : h("span", { class: "faint" }, a.channel === "platform" || a.channel === "form" ? "דרך הטופס או הצ׳אט באתר הספק" : "חסרה כתובת")),
    kv("נושא", a.subject),
    foldText(a.message || "(אין טיוטה)"),
    actions);
}
// Any other record the approval names: the few fields that say what is decided.
function recordGist(it) {
  const r = it.record, t = it.type;
  const head = h("div", { class: "row-flex" }, h("b", { class: "small grow", dir: "auto" }, refLink(t, r.id, clip(nameText(t, r), 90))), h("span", { class: "tag" }, T(t).one));
  const rows = [];
  if (t === "action") {
    if (it.held_by) rows.push(h("div", { class: "banner info" }, icon("alert"), h("p", {}, "מחכה לאישור נפרד, וההחלטה כאן לא משנה אותה: ", refLink("approval", it.held_by))));
    rows.push(kv("מה עושים", r.why ? clip(r.why, 300) : null));
    if (r.steps) rows.push(h("div", { class: "block" }, h("div", { class: "xs muted" }, "הצעדים"), foldText(human(r.steps))));
    if (r.prefill) rows.push(h("div", { class: "block" }, h("div", { class: "xs muted" }, "הערכים שימולאו"), foldText(r.prefill)));
    if (r.message) rows.push(kv("אל", r.to ? toWhom(r.to) : null), kv("נושא", r.subject), foldText(r.message));
  } else if (t === "product") {
    rows.push(kv("שם בחנות", r.store_title), kv("מחיר", r.price != null ? money(r.price) : null), kv("לפני הנחה", r.compare_at_price != null ? money(r.compare_at_price) : null), kv("עלות + משלוח", r.cost != null ? `${money(r.cost)} + ${money(r.shipping_cost || 0)}` : null));
    if (r.description) rows.push(h("div", { class: "block" }, h("div", { class: "xs muted" }, "התיאור בחנות"), foldText(r.description)));
    if (r.bullets) rows.push(h("div", { class: "block" }, h("div", { class: "xs muted" }, "נקודות"), foldText(r.bullets)));
    if (r.size_guide) rows.push(h("div", { class: "block" }, h("div", { class: "xs muted" }, "מדריך מידות"), foldText(r.size_guide)));
    if (!r.store_title && !r.description) rows.push(kv("הערכה", r.score != null ? `${verdict(r.score, r.veto)[0]} (${fmt(r.score)} מתוך 5)` : null), kv("שלב", label(r.stage)));
  } else if (t === "supplier") {
    rows.push(kv("מחיר ליחידה", r.unit_cost != null ? money(r.unit_cost) : null), kv("משלוח לישראל", r.shipping_il != null ? `${money(r.shipping_il)}${r.shipping_days ? ` · עד ${r.shipping_days} ימים` : ""}` : null), kv("הזמנה מינימלית", r.moq === 1 ? "יחידה אחת" : r.moq ? `${fmt(r.moq)} יחידות` : null), kv("פלטפורמה", r.platform), kv("מוצר", it.product_name ? clip(it.product_name, 60) : null));
  } else if (t === "brand") {
    rows.push(kv("הבטחה", r.promise), kv("קול", r.voice), kv("צבעים", r.colors), kv("שם העסק", r.business_name), kv("החזרות", r.returns_days != null ? `${r.returns_days} ימים` : null), kv("החלפת מידה", r.size_exchange));
  } else if (t === "creative") {
    rows.push(kv("סוג", label(r.kind)), kv("סטטוס", label(r.status)), r.asset_url ? kv("קובץ", h("a", { href: r.asset_url, target: "_blank", rel: "noopener noreferrer" }, "לפתוח", " ", icon("ext", "sm"))) : null);
    if (r.brief) rows.push(foldText(human(r.brief)));
  } else if (t === "task") {
    rows.push(kv("סטטוס", label(r.status)), kv("יעד", r.due));
    if (r.notes) rows.push(foldText(clip(r.notes, 1500)));
  } else if (t === "experiment") {
    rows.push(kv("השערה", r.hypothesis), kv("ערוץ", label(r.channel)), kv("תקציב", r.budget != null ? money(r.budget) : null), kv("תאריכים", r.start ? `${r.start}${r.end ? ` עד ${r.end}` : ""}` : null));
  } else if (t === "campaign") {
    rows.push(kv("פלטפורמה", label(r.platform)), kv("תקציב יומי", r.daily_budget != null ? money(r.daily_budget) : null), kv("סטטוס", label(r.status)));
  } else if (t === "learning") rows.push(kv("ביטחון", label(r.confidence)));
  return h("div", { class: "gist card" }, head, ...rows.filter(Boolean));
}
function approvalWhat(p, opts = {}) {
  const a = p.approval;
  const live = p.items.filter((it) => !it.missing);
  const msgs = live.filter((it) => it.type === "action" && SENDS.includes(it.record.kind) && it.direct !== false && !it.held_by);
  const others = live.filter((it) => !msgs.includes(it));
  const open = ["pending", "changes"].includes(a.status) && ME.admin;
  const out = [];
  const lead = APPROVAL_LEAD[a.kind];
  const sending = msgs.filter((m) => m.record.status !== "skipped").length;
  if (lead) out.push(h("p", { class: "small muted" }, lead(sending || msgs.length)));
  if (a.cost != null && a.kind !== "outreach" && !opts.compact) out.push(h("div", { class: "cost-hero" }, h("span", { class: "muted small" }, "עלות"), h("b", { class: "num" }, money(a.cost))));
  if (msgs.length) {
    out.push(h("div", { class: "row-flex" }, h("h4", { class: "grow" }, `ההודעות (${sending}${sending !== msgs.length ? ` מתוך ${msgs.length}` : ""})`),
      msgs.length > 1 ? h("button", { class: "link-btn small", type: "button", onclick: (e) => { const box = e.currentTarget.closest(".approval-what"); const all = box.querySelectorAll(".draft.clamp, .draft.was-clamp"); const opening = box.querySelector(".draft.clamp"); all.forEach((x) => { x.classList.toggle("clamp", !opening); x.classList.add("was-clamp"); }); e.currentTarget.textContent = opening ? "לקצר הכל" : "לפתוח הכל"; } }, "לפתוח הכל") : null));
    out.push(h("div", { class: "stack" }, msgs.map((it) => outreachItem(it, opts.refresh || (() => {}), open))));
  }
  if (others.length) out.push(h("h4", {}, msgs.length ? "עוד ברשומות הקשורות" : "על מה האישור"), h("div", { class: "stack" }, others.slice(0, opts.compact ? 4 : 40).map(recordGist)),
    opts.compact && others.length > 4 ? h("p", { class: "xs faint" }, `ועוד ${others.length - 4} בבקשה המלאה`) : null);
  const texts = [["ההמלצה ולמה", a.recommendation], ["חלופות", a.alternatives], ["ראיות", a.evidence]].filter(([, v]) => v);
  for (const [k, v] of texts) {
    const body = h("div", { class: "card" }, md(v));
    out.push(opts.compact && k !== "ההמלצה ולמה" ? h("details", { class: "block" }, h("summary", {}, k), body) : h("div", { class: "block" }, h("h4", {}, k), body));
  }
  return h("div", { class: "approval-what stack" }, out.filter(Boolean));
}
// Loads the packet into a box; refresh() reloads it after an edit or a message left out.
function approvalBox(id, opts = {}) {
  const box = h("div", { class: "approval-box" }, h("div", { class: "skel" }, h("i"), h("i")));
  const load = async () => {
    try { const p = await get("approval", { id }); box.replaceChildren(approvalWhat(p, { ...opts, refresh: load })); if (opts.onLoad) opts.onLoad(p); }
    catch (x) { box.replaceChildren(h("p", { class: "small faint" }, `לא הצלחתי לטעון את הפרטים: ${x.message}`)); }
  };
  load();
  return box;
}
function approvalCard(a) {
  const sub = h("div", { class: "xs faint" }, `${byWho(a.by || a.created_by)} · ${ago(a.created)}`);
  return h("article", { class: `card approval-card ${a.kind || ""}` },
    h("div", { class: "row-flex" }, pill(a.kind), a.status && a.status !== "pending" ? pill(a.status) : null, h("span", { class: "grow" }), a.cost != null ? h("span", { class: "cost num" }, money(a.cost)) : null),
    h("h3", { dir: "auto" }, h("a", { href: `#approval/${a.id}` }, human(a.title))),
    approvalBox(a.id, { compact: true }),
    sub,
    ["pending", "changes", undefined].includes(a.status) && ME.admin ? decisionButtons(a.id) : null);
}

// ---------- home ----------
const firstName = (n) => String(n || "").split(" ")[0];
function greeting() {
  const hr = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" }));
  return hr < 5 ? "לילה טוב" : hr < 12 ? "בוקר טוב" : hr < 17 ? "צהריים טובים" : hr < 21 ? "ערב טוב" : "לילה טוב";
}
function scoreRing(score, opts = {}) {
  const v = Number(score) || 0, r = 20, c = 2 * Math.PI * r, frac = Math.max(0, Math.min(1, (v - 1) / 4));
  const cls = opts.veto ? "veto" : v >= 3.5 ? "" : v >= 3 ? "mid" : "low";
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

  // The home screen answers, in this order: what waits for me, where the market stands, where the plan stands.
  // Everything else (agent activity, numbers before launch, learnings) folds under "עוד" so the page stays short.
  const ready = o.actions_ready || [];
  const mins = ready.reduce((a, x) => a + (x.minutes || 0), 0);
  const late = o.open_tasks.filter((t) => t.due && dueInfo(t.due).cls === "late");
  const plan = await homePhase();
  const cur = plan && plan.cur[0];

  // 1. status strip: four numbers, each a link
  const chip = (lbl, v, href, hint, tone) => h("a", { class: `strip-chip ${tone || ""} ${!v ? "zero" : ""}`, href }, h("span", { class: "v" }, typeof v === "number" ? fmt(v) : v), h("span", { class: "k" }, lbl), hint ? h("span", { class: "h" }, hint) : null);
  const strip = h("div", { class: "home-strip" },
    chip("החלטות", PENDING, "#approval", "", PENDING ? "warn" : ""),
    chip("מוכן לך", ready.length, "#action", mins ? minText(mins) : ""),
    chip("באיחור", late.length, "#task", "", late.length ? "bad" : ""),
    cur ? chip(`שלב ${cur.n}`, `${cur.tasks.total ? Math.round((100 * cur.tasks.done) / cur.tasks.total) : 0}%`, "#phases", cur.name) : null);

  // 2. now: what only I can do, at most four items
  const nowItems = [...o.approvals_pending.slice(0, 2).map((a) => approvalCard(a)), ...ready.slice(0, Math.max(1, 4 - Math.min(2, PENDING))).map(actionCard)];
  const moreN = PENDING + ready.length - nowItems.length;
  const now = h("section", { "aria-labelledby": "h-now" },
    h("div", { class: "section-title" }, h("h2", { id: "h-now" }, "עכשיו אצלך"), moreN > 0 ? h("a", { class: "more", href: PENDING > 2 ? "#approval" : "#action" }, `עוד ${moreN}`) : null),
    nowItems.length ? h("div", { class: "stack" }, nowItems)
      : h("div", { class: "card empty good compact" }, icon("checkc"), h("b", {}, "אין כרגע שום דבר שמחכה לך"), o.actions_waiting_reply ? h("span", { class: "small" }, `${o.actions_waiting_reply} פניות מחכות לתשובה`) : null));

  // 3. market: the lead product's competition reading and the biggest competitors
  const m = o.market || {};
  const mp = m.product;
  const market = mp || (m.competitors || []).length ? h("div", { class: "card" },
    h("div", { class: "card-head" }, h("span", { class: "avatar" }, icon("target")), h("h3", {}, "התחרות והשוק"), h("a", { class: "small", href: "#competitor" }, `כל המתחרים (${m.competitors_count || 0})`)),
    h("div", { class: "card-body stack" },
      mp ? h("a", { class: "row-flex", href: `#product/${mp.id}` },
        h("span", { class: `market-score s${mp.c_competition || 0}` }, compWord(mp.c_competition)),
        h("div", { class: "grow" }, h("div", { class: "small", dir: "auto" }, h("b", {}, mp.name.split(":")[0])), h("div", { class: "xs muted", dir: "auto" }, mp.note ? String(mp.note).split(/[.\n]/)[0] : "עוד לא נבדקה תחרות"))) : null,
      (m.competitors || []).length ? h("div", { class: "mini-table" }, m.competitors.map((c) => h("a", { class: "mini-row", href: `#competitor/${c.id}` },
        h("b", { class: "grow", dir: "auto" }, c.name),
        h("span", { class: "xs" }, c.est_orders_month != null ? c.est_orders_month ? `כ-${fmt(c.est_orders_month)} הזמנות בחודש` : "לא זוהו מכירות" : ""),
        h("span", { class: "xs muted" }, c.ads_active != null ? `${fmt(c.ads_active)} מודעות` : c.price_min != null ? `${money(c.price_min)}–${money(c.price_max)}` : "")))) : null,
      h("p", { class: "xs faint" }, "מספר ההזמנות הוא הערכה שלנו, לפי קצב הביקורות החדשות. הפירוט בדף המוצר ובדף כל מתחרה."))) : null;

  // 4. daily brief, short
  const briefEl = o.daily_brief ? (() => {
    const { body } = splitSuggestions(o.daily_brief.text);
    const box = h("div", { class: "brief clamped short" }, md(body));
    const toggle = h("button", { class: "link-btn small", onclick: () => { box.classList.toggle("clamped"); toggle.textContent = box.classList.contains("clamped") ? "להמשך קריאה" : "לצמצם"; } }, "להמשך קריאה");
    return h("div", { class: "card" }, h("div", { class: "card-head" }, h("span", { class: "avatar" }, icon("bot")), h("h3", {}, "הסיכום היומי"), h("span", { class: "xs faint" }, ago(o.daily_brief.at))), h("div", { class: "card-body" }, box, toggle));
  })() : null;

  // 5. top products and next tasks, three each
  const top = o.top_products.slice(0, 3);
  const products = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "המוצרים המובילים"), h("a", { class: "small", href: "#product" }, "הכל")),
    h("div", { class: "card-body" }, top.length ? h("div", { class: "stack" }, top.map((p) => h("a", { class: "row-flex", href: `#product/${p.id}` }, scoreRing(p.score), h("div", { class: "grow" }, h("div", { class: "small", dir: "auto" }, h("b", {}, NAMES[p.id] || p.name)), h("div", { class: "row-flex" }, pill(p.stage), h("span", { class: "xs muted" }, verdict(p.score, p.veto)[0])))))) : h("p", { class: "muted small" }, "עוד אין מוצרים עם הערכה.")));
  const tasks = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "המשימות הבאות"), h("a", { class: "small", href: "#task" }, `הכל (${o.open_tasks_count})`)),
    h("div", { class: "card-body" }, o.open_tasks.length ? h("div", { class: "stack" }, o.open_tasks.slice(0, 4).map((t) => taskLine(t, () => route()))) : h("p", { class: "muted small" }, "אין משימות פתוחות.")));

  // 6. folded: suggestions, agent activity, numbers, learnings
  const sugg = homeSuggestions(o).filter((x) => !x.href);
  const suggestions = sugg.length ? h("div", { class: "chips wrap" }, sugg.map((x) => h("button", { class: "chip", onclick: () => openAssistant({ prompt: x.ask, ctx: x.ctx }) }, icon("spark", "sm"), x.text))) : null;
  const runs = (o.recent_runs || []).slice(0, 5);
  const activity = h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "מה הסוכנים עשו ביממה"), h("a", { class: "small", href: "#agents" }, "לכל הסוכנים")),
    h("div", { class: "card-body" }, runs.length ? h("ul", { class: "timeline" }, runs.map((r) => h("li", {},
      h("span", { class: `avatar ${r.status === "failed" ? "bad" : ""}` }, icon(r.status === "failed" ? "alert" : "bot")),
      h("a", { href: `#run/${r.id}`, onclick: (e) => { e.preventDefault(); openRecordById("run", r.id); } }, h("div", { class: "row-flex" }, h("span", { class: "who" }, r.agent_name), r.status !== "done" ? runPill(r.status) : null, h("span", { class: "xs faint" }, ago(r.started))),
        h("div", { class: "what", dir: "auto" }, lastParagraph(r.summary)))))) : h("p", { class: "muted small" }, `לא היו ריצות ביממה האחרונה. ${o.auto_runs ? `${o.agents_active || 0} סוכנים פעילים.` : "הריצות האוטומטיות כבויות."}`)));
  const kpis = h("div", { class: "kpis" },
    k("מוצרים בעבודה", inPipe, "#product", Object.entries(stages).map(([st, n]) => `${label(st)} ${n}`).join(" · ")),
    k("ניסויים רצים", o.tests.running, "#experiment", o.tests.spend ? `הוצאה ${money(o.tests.spend)}` : "עוד לא התחילו"),
    k("הזמנות 30 יום", o.orders_30d.count, "#order", o.orders_30d.stuck_over_5_days ? `${o.orders_30d.stuck_over_5_days} תקועות` : o.orders_30d.count ? "" : "החנות עוד לא באוויר"),
    k("הכנסות 30 יום", o.orders_30d.revenue ? money(o.orders_30d.revenue) : 0, "#finance", o.tests.roas ? `כל שקל פרסום הביא ${fmt(o.tests.roas)} ₪` : ""));
  const learnings = o.recent_learnings.length ? h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "לקחים אחרונים"), h("a", { class: "small", href: "#learning" }, "לכולם")),
    h("div", { class: "card-body" }, h("ul", { class: "timeline" }, o.recent_learnings.slice(0, 3).map((l) => h("li", {}, h("span", { class: "avatar" }, icon("bulb")), h("a", { href: `#learning/${l.id}` }, h("div", { class: "what", dir: "auto" }, human(l.insight)), h("div", { class: "xs faint" }, label(l.topic)))))))) : null;
  // Once the store sells, the numbers matter more than the activity: they come out of the fold.
  const live = o.orders_30d.count > 0 || o.tests.running > 0;
  const more = h("details", { class: "home-more" }, h("summary", {}, `עוד: פעילות הסוכנים${live ? "" : ", מספרים"} ולקחים`),
    h("div", { class: "stack-lg mt" }, suggestions, activity, live ? null : kpis, learnings));

  const nudge = await homeNudge();
  return [
    nudge,
    h("div", { class: "page-head hello" }, h("div", {}, h("h1", {}, `${greeting()}, ${firstName(ME.name)}`), h("div", { class: "sub" }, today))),
    strip,
    live ? kpis : null,
    h("div", { class: "home-grid" },
      h("div", { class: "stack-lg" }, now, market, briefEl),
      h("div", { class: "stack-lg" }, plan && plan.el, products, tasks)),
    more,
  ];
}
// One card on the home screen when this phone could get notifications but doesn't yet (dismissable for a week).
async function homeNudge() {
  const off = Number(localStorage.getItem("shq:nudgeOff") || 0);
  if (Date.now() - off < 7 * DAY) return null;
  const st = await pushState().catch(() => ({ supported: false }));
  const close = (el) => { localStorage.setItem("shq:nudgeOff", String(Date.now())); el.remove(); };
  let card = null;
  if (st.supported && st.permission === "default") {
    card = h("div", { class: "card nudge" }, h("span", { class: "avatar" }, icon("bell")), h("div", { class: "grow" }, h("b", {}, "לקבל התראות לטלפון?"), h("p", { class: "small muted" }, "על אישורים שמחכים לך, תשובות מספקים, הזמנות ותקלות. בוחרים בדיוק מה מגיע."),
      h("div", { class: "row-flex mt" }, h("button", { class: "btn primary sm", onclick: async () => { try { if (await enablePush()) { toast("ההתראות הופעלו"); haptic(12); card.remove(); } } catch (x) { toast(x.message, { bad: true }); } } }, "הפעלה"), h("button", { class: "btn ghost sm", onclick: () => close(card) }, "לא עכשיו"))));
  } else if (!st.supported && isIOS() && !isStandalone()) {
    card = h("div", { class: "card nudge" }, h("span", { class: "avatar" }, icon("phone")), h("div", { class: "grow" }, h("b", {}, "להתקין את Store HQ באייפון"), h("p", { class: "small muted" }, "שיתוף ", icon("share", "sm"), " ← \"הוספה למסך הבית\". משם האפליקציה נפתחת במסך מלא ומקבלת התראות."),
      h("div", { class: "row-flex mt" }, h("button", { class: "btn ghost sm", onclick: () => close(card) }, "הבנתי"))));
  }
  return card;
}
function lastParagraph(text) {
  const t = String(text || "").replace(/\*\*/g, "");
  const m = /סיכום (?:ה)?ריצה:?\s*([\s\S]+)$/.exec(t);
  const s_ = human(m ? m[1] : t.split(/\n\s*\n/)[0]).replace(/\s+/g, " ").trim();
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
  return h("div", { class: "row-flex" }, box, h("a", { class: "grow small", href: `#task/${t.id}`, dir: "auto" }, human(t.title)),
    t.status === "doing" || t.status === "waiting" ? pill(t.status) : null, d ? h("span", { class: `xs due ${d.cls}` }, d.text) : null);
}

// ---------- lists ----------
// How each type shows as a row: its title, the status that colours it, small facts, numbers on the side, the filter.
const landedOf = (x) => (x.unit_cost != null ? (x.unit_cost || 0) + (x.shipping_il || 0) : null);
const CTR_T = "לוחצים על המודעה", CPA_T = "פרסום להזמנה", ROAS_T = "מכירות על כל ₪ פרסום";
const ROW = {
  problem: { status: "status", meta: ["niche", "regulated", "audience"], stats: [["severity", "כאב", levelWord], ["frequency", "מהמתלוננים", (v) => `${fmt(v)}%`]], filter: "status" },
  product: { status: "stage", meta: ["veto"], stats: [["price", "מחיר", nis], ["cost", "עלות", nis]], filter: "stage", ring: true },
  supplier: { status: "status", meta: ["product", "platform"], stats: [["unit_cost", "עד הלקוח", (v, r) => nis(landedOf(r))], ["shipping_days", "ימים עד הלקוח", (v) => `עד ${fmt(v)}`]], filter: "status", thumb: true },
  hook: { status: "source", meta: ["hook_type", "proof", "format"], stats: [["longevity_days", "ימים באוויר", fmt], ["our_ctr", CTR_T, (v) => `${fmt(v)}%`], ["our_cpa", CPA_T, nis]], filter: "hook_type", clamp: true },
  creative: { status: "status", meta: ["kind", "product"], stats: [["ctr", CTR_T, (v) => `${fmt(v)}%`], ["hook_rate", "נשארו לצפות", (v) => `${fmt(v)}%`], ["cpa", CPA_T, nis]], filter: "status" },
  experiment: { status: "outcome", meta: ["channel", "start", "product"], stats: [["spend", "הוצאה", nis], ["roas", ROAS_T, fmt], ["cpa", CPA_T, nis]], filter: "outcome" },
  campaign: { status: "status", meta: ["platform", "product"], stats: [["daily_budget", "ליום", nis], ["spend", "הוצאה", nis], ["roas", ROAS_T, fmt]], filter: "status" },
  order: { status: "status", meta: ["created", "city", "carrier", "tracking"], stats: [["total", "סכום", money]], filter: "status" },
  learning: { status: "confidence", statusText: (v) => `ביטחון ${label(v)}`, meta: ["topic"], filter: "topic", clamp: true },
  task: { status: "status", meta: ["area"], filter: "status", check: true },
  approval: { status: "status", meta: ["kind"], stats: [["cost", "עלות", nis]], filter: "status" },
  action: { status: "status", meta: ["kind", "channel", "due"], minutes: true, stats: [], filter: "status" },
  finance: { meta: [], stats: [["revenue", "הכנסות", nis], ["ad_spend", "פרסום", nis], ["profit", "רווח", nis]] },
  run: { status: "status", meta: ["agent", "trigger"], stats: [] },
  brand: { status: "status", meta: ["shop"], stats: [] },
  asset: { status: "status", meta: ["kind", "product"], filter: "kind", thumb: true },
  competitor: { status: "status", meta: ["market", "kind", "product"], stats: [["threat", "איום עלינו", levelWord], ["price_min", "מחירים", (v, r) => range(r.price_min, r.price_max)], ["ads_active", "מודעות באוויר", fmt], ["est_orders_month", "הזמנות בחודש (הערכה)", (v) => (v ? `כ-${fmt(v)}` : "לא זוהו")]], filter: "status" },
};
function recRow(type, r, after) {
  const cfg = ROW[type] || { meta: [], stats: [] };
  const F = T(type).fields;
  const meta = cfg.meta.filter((k) => r[k] != null && r[k] !== "" && r[k] !== "none").map((k) => F[k] && F[k].type === "select" ? h("span", { class: "tag" }, label(r[k])) : k === "veto" ? pill("killed", r[k]) : F[k] && F[k].type === "ref" ? h("span", { class: "tag", dir: "auto", "data-name": r[k] }, clip(nameOf(r[k]), 40)) : F[k] && F[k].type === "date" ? h("span", { class: "tag" }, stamp(r[k]).split(",")[0]) : h("span", { class: "tag", dir: "auto" }, String(r[k]).slice(0, 40)));
  const d = type === "task" ? dueInfo(r.due) : null;
  const stats = (cfg.stats || []).filter(([k]) => r[k] != null && r[k] !== "").map(([k, lbl, f]) => h("div", { class: "stat" }, h("div", { class: "v" }, f(r[k], r)), h("div", { class: "k" }, lbl)));
  const shot = cfg.thumb ? urlLines(r.images || r.url)[0] : null;
  const el = h("a", { class: `rec-row ${type === "task" && r.status === "done" ? "done" : ""}`, href: `#${type}/${r.id}`, onclick: (e) => { e.preventDefault(); openRecord(type, r); } },
    cfg.check ? taskCheck(r, after) : null,
    cfg.ring ? scoreRing(r.score, { veto: !!r.veto }) : null,
    cfg.thumb ? h("span", { class: "row-shot" }, type === "asset" && isMedia(r) ? mediaThumb(r) : shot && (r.images || type === "asset") ? pic(shot, "") : icon(ICON_OF[type] || "image")) : null,
    h("div", { class: "main" }, h("div", { class: `title ${cfg.clamp ? "clamp" : ""}`, dir: "auto" }, nameText(type, r)),
      h("div", { class: "meta" }, cfg.status && r[cfg.status] && !(type === "task" && r.status === "todo") ? pill(r[cfg.status], cfg.statusText && cfg.statusText(r[cfg.status])) : null, meta, d ? h("span", { class: `due ${d.cls}` }, d.text) : null, cfg.minutes && r.minutes ? h("span", { class: "tag" }, minText(r.minutes)) : null, r.updated ? h("span", { class: "faint" }, ago(r.updated)) : null)),
    stats.length ? h("div", { class: "stats" }, stats) : null);
  if (type === "task") swipeRow(el, () => { const b = el.querySelector(".check"); if (b) b.click(); }, r.status === "done" ? "לפתוח מחדש" : "בוצע ✓");
  return el;
}
function taskCheck(t, after) {
  const b = taskLine(t, after).firstChild;
  return b;
}
const STATUS_ORDER = { task: ["doing", "waiting", "todo", "done"], approval: ["pending", "changes", "approved", "rejected"], action: ["ready", "needs_approval", "waiting_reply", "done", "skipped"] };
// "משימה חדשה" / "מוצר חדש": the grammar follows the word.
const FEMININE = ["problem", "order", "action", "task", "approval", "finance", "run"];
const newWord = (type) => `${T(type).one} ${FEMININE.includes(type) ? "חדשה" : "חדש"}`;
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
      rowsEl.replaceChildren(...order.flatMap((st) => { const g = rows.filter((r) => r.status === st); return g.length ? [h("div", { class: "grp" }, label(st), h("span", { class: "faint" }, g.length)), ...g.map((r) => (type === "approval" && ["pending", "changes"].includes(st) ? approvalCard(r) : recRow(type, r, () => route())))] : []; }));
    } else rowsEl.replaceChildren(...rows.map((r) => (type === "approval" && ["pending", "changes"].includes(r.status) ? approvalCard(r) : recRow(type, r, () => route()))));
    if (!rows.length) rowsEl.replaceChildren(h("div", { class: "card empty" }, icon(ICON_OF[type] || "info"), h("b", {}, records.length ? "אין התאמות" : `אין עדיין ${TT.label}`), records.length ? "נסה סינון אחר." : "אפשר להוסיף כאן, לבקש מהעוזר או להפעיל סוכן."));
  };
  draw();
  if (openId) { const r = records.find((x) => x.id === openId); if (r) setTimeout(() => openRecord(type, r)); else setTimeout(() => openRecordById(type, openId)); }
  const search = h("div", { class: "search" }, icon("search", "sm"), h("input", { type: "search", placeholder: `חיפוש ב${TT.label}…`, dir: "auto", oninput: (e) => { q = e.target.value.trim(); draw(); } }));
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, TT.label), h("div", { class: "sub" }, subtitle(type, records))),
      TT.readOnly ? null : h("button", { class: "btn primary", onclick: () => openRecord(type, null) }, icon("plus", "sm"), newWord(type))),
    type === "competitor" ? competitorListHead(records) : null,
    type === "action" ? h("div", { class: "banner info" }, icon("info"), h("p", {}, "צעדים שרק אדם יכול לעשות, מוכנים מראש: קישור לדף הנכון, ערכים להעתקה, טיוטת הודעה והנחיה ל-Claude בדפדפן. פניות החוצה נשלחות רק אחרי אישור, ורק בלחיצה שלך.")) : TT.note ? h("details", { class: "type-note" }, h("summary", {}, "מה יש כאן?"), h("div", { class: "banner info" }, icon("info"), h("p", {}, TT.note))) : null,
    h("div", { class: "toolbar" }, search, chipsEl), rowsEl,
  ];
}
function subtitle(type, records) {
  if (type === "supplier") { const live = records.filter((r) => r.status !== "rejected").length; return `${live} אפשריים · ${records.length - live} נדחו`; }
  if (type === "task") { const open = records.filter((r) => r.status !== "done").length; const late = records.filter((r) => r.status !== "done" && r.due && dueInfo(r.due).cls === "late").length; return `${open} פתוחות${late ? ` · ${late} באיחור` : ""}`; }
  if (type === "approval") { const p = records.filter((r) => r.status === "pending").length; return p ? `${p} ממתינות להחלטה שלך` : "אין בקשות פתוחות"; }
  if (type === "action") { const ready = records.filter((r) => r.status === "ready"); const mins = ready.reduce((a, r) => a + (r.minutes || 0), 0); const wait = records.filter((r) => r.status === "waiting_reply").length; return `${ready.length} מוכנות לביצוע${mins ? ` · ${minText(mins)} עבודה שלך בסך הכול` : ""}${wait ? ` · ${wait} מחכות לתשובה` : ""}`; }
  return `${records.length} ${records.length === 1 ? "רשומה" : "רשומות"}`;
}

// ---------- record page ----------
async function openRecordById(type, id) {
  try { const r = await get("get", { type, id }); openRecord(type, r); } catch (e) { toast(e.message === "not_found" ? "הרשומה לא נמצאה. אולי היא נמחקה." : e.message, { bad: true }); }
}
function setHash(h_) { if (location.hash !== h_) history.replaceState(null, "", h_); }
function openRecord(type, rec, opts = {}) {
  // A product is a page of its own, not a sheet (editing still opens the form in a sheet).
  if (type === "product" && rec && !opts.edit) { closeAllSheets(); location.hash = `#product/${rec.id}`; return null; }
  const pageEdit = type === "product" && rec && opts.edit;
  const TT = T(type);
  const prev = { ...CURRENT };
  CURRENT = { view: type, type, id: rec ? rec.id : null };
  let dirty = false;
  const sh = sheet({
    kicker: [icon(ICON_OF[type] || "info", "sm"), TT.one],
    title: rec ? clip(nameText(type, rec), 160) : newWord(type),
    body: h("div", { class: "skel" }, h("i"), h("i")),
    foot: [],
    url: rec ? `#${type}/${rec.id}` : undefined,
    onClose: async () => {
      if (dirty && !(await confirmDialog("לסגור בלי לשמור?", "יש שינויים שלא נשמרו.", "לסגור", true))) return false;
      CURRENT = prev;
      return true;
    },
    afterClose: () => { if (sh.changed) route({ quiet: true }); },
  });
  sh.changed = false;
  const showRead = async (r) => {
    dirty = false;
    sh.setTitle(clip(nameText(type, r), 160));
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
        toast("נשמר"); loadNames();
        if (type === "product") { dirty = false; await sh.close(true); location.hash = `#product/${saved.id}`; if (pageEdit) route({ quiet: true }); return; }
        if (!r) { CURRENT = { view: type, type, id: saved.id }; history.replaceState(history.state, "", `#${type}/${saved.id}`); sh.setKicker([icon(ICON_OF[type] || "info", "sm"), TT.one]); }
        showRead(saved);
      } catch (x) { err.textContent = x.message; save.disabled = false; err.scrollIntoView({ block: "nearest" }); }
    } }, "שמירה");
    sh.setFoot([h("button", { class: "btn ghost", onclick: async () => { if (dirty && !(await confirmDialog("לבטל את השינויים?", "", "לבטל", true))) return; if (r && !pageEdit) showRead(r); else { dirty = false; sh.close(true); } } }, "ביטול"), save]);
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
  if (type === "problem") out.push(h("button", { class: "btn", onclick: () => researchPicker({ problem: r.id }) }, icon("chart", "sm"), "מחקר נתונים"));
  if (type === "task" && r.status !== "done") out.push(h("button", { class: "btn good", onclick: async () => { await tool("save_record", { type: "task", id: r.id, fields: { status: "done" } }); toast("סומנה כבוצעה"); sh.changed = true; sh.close(true); } }, icon("check", "sm"), "סימון כבוצעה"));
  return out;
}

// Who and when, and the record's code: the one place it shows, for a conversation with Claude.
const metaLine = (r) => h("div", { class: "meta-line" }, h("p", {}, `נוצר ${stamp(r.created)} ע״י ${byWho(r.created_by)} · עודכן ${ago(r.updated)} ע״י ${byWho(r.updated_by)}`),
  h("button", { class: "link-btn", type: "button", title: "להעתיק את המזהה", onclick: () => copyText(r.id, "המזהה") }, "מזהה לשיחה עם Claude: ", h("span", { class: "ltr" }, r.id), " ", icon("copy", "sm")));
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

  if (type === "competitor") parts.push(...(await competitorView(r, shown, ctx)));
  else if (type === "research") { parts.push(...researchView(r, shown, ctx)); parts.push(await connections(type, r)); }
  else if (type === "action") { parts.push(...actionView(r, shown, ctx)); parts.push(...factsAndTexts(type, r, shown)); parts.push(await connections(type, r)); }
  else {
    if (type === "approval") {
      ["recommendation", "cost", "alternatives", "evidence", "related"].forEach((k) => shown.add(k));
      if (r.decision_note || r.decided_at) { shown.add("decision_note"); shown.add("decided_at"); parts.push(h("div", { class: `banner ${r.status === "rejected" ? "bad" : "info"}` }, icon("info"), h("p", {}, `${label(r.status)} ${stamp(r.decided_at)}${r.decision_note ? `: ${r.decision_note}` : ""}`))); }
      parts.push(approvalBox(r.id));
    }
    if (type === "run") { parts.push(...runView(r)); ["summary", "steps", "usage", "stop", "continued_from", "continued_by", "continues"].forEach((k) => shown.add(k)); }
    if (type === "agent") parts.push(...(await agentView(r, shown)));
    if (type === "supplier") parts.push(...(await supplierView(r, shown, ctx)));
    if (type === "asset") { shown.add("url"); parts.push(h("button", { class: "lb-img", onclick: () => lightbox(r, { refresh: ctx.refresh }) }, pic(r.url, r.title))); }
    parts.push(...factsAndTexts(type, r, shown));
    if (!["run", "agent"].includes(type)) parts.push(await connections(type, r));
  }
  parts.push(metaLine(r));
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
    else if (f.type === "ref") v = refLink(f.ref, r[k]);
    else if (f.type === "url") v = h("a", { href: r[k], target: "_blank", rel: "noopener noreferrer", class: "ltr" }, (() => { try { return new URL(r[k]).hostname.replace(/^www\./, ""); } catch { return r[k]; } })(), " ", icon("ext", "sm"));
    else if (f.type === "date") v = new Date(r[k]).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
    else if (f.type === "number") v = /₪/.test(f.label) ? money(r[k]) : fmt(r[k]);
    else if (k.endsWith("_run") || k === "started" || k === "finished") v = stamp(r[k]);
    else v = h("span", { dir: "auto" }, inline(String(r[k])));
    facts.push(h("div", { class: `fact ${f.type === "text" && String(r[k]).length > 40 ? "wide" : ""}` }, h("div", { class: "k" }, inline(f.label.replace(/^ציון: /, "").replace(/ \((?:₪|שם קצר)[^)]*\)$/, ""))), h("div", { class: "v" }, v)));
  }
  return [facts.length ? h("div", { class: "facts" }, facts) : null, ...texts];
}
const REL_LABEL = { asset: "תמונות", research: "מחקר ונתונים", competitor: "מתחרים", action: "פעולות מוכנות", problem: "בעיות", product: "מוצרים", supplier: "ספקים", hook: "הוקים", creative: "קריאייטיב", experiment: "ניסויים", campaign: "קמפיינים", order: "הזמנות", learning: "לקחים", task: "משימות", approval: "אישורים", finance: "כספים", run: "ריצות סוכנים", brand: "מותגים" };
async function connections(type, r, rel) {
  rel = rel || (await get("related", { type, id: r.id }).catch(() => ({})));
  const groups = Object.entries(rel).filter(([t, rows]) => t !== "links" && rows && rows.length && !(type === "product" && t === "supplier"));
  const links = rel.links || [];
  if (!groups.length && !links.length) return null;
  return h("div", { class: "block" }, h("h4", {}, "קשור לזה"), h("div", { class: "card stack" },
    links.length ? h("div", { class: "row-flex link-chips" }, links.map((l) => h("a", { href: `#${l.type}/${l.id}`, class: "chip", onclick: (e) => { e.preventDefault(); openRecordById(l.type, l.id); } }, icon(ICON_OF[l.type] || "link", "sm"), h("span", { dir: "auto" }, clip(NAMES[l.id] || l.title, 50))))) : null,
    groups.map(([t, rows]) => h("details", { open: rows.length <= 4 && ["task", "learning", "experiment", "approval"].includes(t) ? true : null },
      h("summary", {}, `${REL_LABEL[t] || t} (${rows.length})`),
      h("div", { class: "stack" }, rows.map((x) => h("a", { href: `#${t === "run" ? "run" : t}/${x.id}`, class: "row-flex small", onclick: (e) => { e.preventDefault(); openRecordById(t, x.id); } },
        x.status || x.stage || x.outcome ? pill(x.status || x.stage || x.outcome) : null, h("span", { class: "grow", dir: "auto" }, t === "run" ? `${(OV && OV.agent_names && OV.agent_names[x.agent]) || x.agent} · ${stamp(x.started)}` : t === "supplier" ? supName(x) : human(x.title)))))))));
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
  if (needs) out.push(h("div", { class: "banner warn" }, icon("alert"), h("p", {}, "ההודעה מחכה לאישור שלך. אחרי האישור יופיעו כאן כפתורי השליחה. ", a.approval ? h("a", { href: `#approval/${a.approval}`, onclick: (e) => { e.preventDefault(); openRecordById("approval", a.approval); } }, "לבקשת האישור") : null)));
  if (a.status === "waiting_reply") out.push(h("div", { class: "banner info" }, icon("info"), h("p", {}, `נשלח ${a.sent_at ? new Date(a.sent_at).toLocaleDateString("he-IL") : ""}. ${a.follow_up ? `אם לא תגיע תשובה, תזכורת תוכן לשליחה ב-${new Date(a.follow_up).toLocaleDateString("he-IL")}.` : ""} כשמגיעה תשובה, הדביקו אותה למטה.`)));
  if (a.minutes) out.push(h("div", { class: "row-flex" }, h("span", { class: "tag" }, `ייקח לך ${minText(a.minutes)}`)));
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
        a.to ? h("div", { class: "small" }, h("span", { class: "muted" }, "אל: "), toWhom(a.to)) : null,
        a.subject ? h("div", { class: "small" }, h("span", { class: "muted" }, "נושא: "), h("span", { dir: "auto" }, a.subject)) : null,
        h("pre", { class: "draft", dir: "auto" }, a.message),
        can ? h("div", { class: "row-flex wrap" }, sendButtons(a)) : null)));
  }
  if (a.browser_prompt) out.push(h("div", { class: "block" }, h("h4", {}, "לתת ל-Claude לעשות את זה בדפדפן שלך"),
    h("div", { class: "card stack" }, h("p", { class: "small muted" }, "מעתיקים ומדביקים ל-Claude בכרום (Claude in Chrome) או בדפדפן של אפליקציית Claude. הוא ממלא ועוצר לפני שליחה או תשלום, והלחיצה האחרונה שלכם."),
      h("pre", { class: "draft", dir: "auto" }, `${a.browser_prompt}${a.message ? `\n\nThe message:\n${a.subject ? `${a.subject}\n\n` : ""}${a.message}` : ""}`),
      h("div", { class: "row-flex" }, h("button", { class: "btn", type: "button", onclick: () => copyText(`${a.browser_prompt}${a.message ? `\n\nThe message:\n${a.subject ? `${a.subject}\n\n` : ""}${a.message}` : ""}`, "ההנחיה") }, icon("copy", "sm"), "להעתיק את ההנחיה")))));
  if (a.kind === "outreach" && (["waiting_reply", "done"].includes(a.status) || (a.status === "ready" && a.follow_ups))) {
    const ta = h("textarea", { rows: 5, dir: "auto", placeholder: "הדביקו כאן את התשובה של הספק (מייל, צ׳אט). Claude יקרא אותה ויעדכן את רשומת הספק." }, a.reply || "");
    const btn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      if (!ta.value.trim()) { toast("צריך להדביק את התשובה", { bad: true }); return; }
      btn.disabled = true; btn.textContent = "קורא…";
      try { const r = await tool("record_reply", { id: a.id, reply: ta.value.trim() }); toast(r.supplier ? `${nameOf(r.supplier)}: ${label(r.supplier_status)}` : "התשובה נשמרה"); ctx.refresh(); }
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
function actionCard(a) {
  return h("a", { class: "row-flex action-line", href: `#action/${a.id}`, onclick: (e) => { e.preventDefault(); openRecordById("action", a.id); } },
    h("span", { class: "avatar" }, icon(SENDS.includes(a.kind) ? "send" : a.kind === "purchase" ? "wallet" : a.kind === "check" ? "search" : "checkc")),
    h("div", { class: "grow" }, h("div", { class: "small", dir: "auto" }, h("b", {}, human(a.title))), h("div", { class: "xs faint" }, [label(a.kind), a.follow_ups ? `תזכורת ${a.follow_ups}` : null, a.minutes ? minText(a.minutes) : null, a.due ? dueInfo(a.due)?.text : null].filter(Boolean).join(" · "))),
    icon("chevron", "sm"));
}

// A supplier's own listing pictures: to look and compare inside the app only (never the store or a reference).
function supplierImagesBlock(sp, ctx) {
  const imgs = urlLines(sp.images);
  if (!imgs.length) return isCj(sp) ? h("button", { class: "btn sm", onclick: (e) => fetchSupplierImages(sp, e.currentTarget, ctx && ctx.refresh) }, icon("image", "sm"), "להביא תמונות מ-CJ") : null;
  return h("div", { class: "block" }, h("h4", {}, "תמונות מהספק (רק לצפייה כאן, לא לחנות)"), h("div", { class: "sup-strip" }, imgs.map((u) => h("button", { class: "tile", onclick: () => lightbox({ title: supName(sp), url: u, source: "supplier" }) }, pic(u, supName(sp))))));
}
// Agents that work on one product, started from its page.
const PRODUCT_AUTOMATIONS = [
  { agent: "צייד ספקים", label: "למצוא ספקים", icon: "factory", note: (p) => `התמקד רק במוצר ${p.id} (${p.name}). מצא 5–10 ספקים מכל הסוגים: מפעלים (Alibaba, Made-in-China, Global Sources), סוכני רכש ו-1688, פלטפורמות דרופשיפינג וסיטונאים בישראל. שמור כל אחד כרשומת supplier עם product=${p.id}, פרטי קשר עסקיים ומקורות.` },
  { agent: "מנקד מוצרים", label: "לנקד מחדש", icon: "target", note: (p) => `נקד מחדש רק את ${p.id} לפי הראיות העדכניות, ועדכן evidence עם קישור לכל קריטריון.` },
  { agent: "כותב בריפים", label: "לכתוב בריפים", icon: "image", note: (p) => `כתוב 3 בריפים מקוריים למוצר ${p.id}, כל אחד בזווית אחרת, מבוססים על הוקים מופשטים מהספרייה.` },
  { agent: "בודק ציות ומותג", label: "בדיקת ציות", icon: "alert", note: (p) => `בדוק רק את ${p.id}: רגולציה בישראל, טענות מותרות ומה צריך לפני שמוכרים.` },
];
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
    kicker: [icon("store", "sm"), "Shopify"],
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
  // A part of a kit (the ear cover next to the vest) is never "the supplier" of the product.
  return rows.filter((x) => x.role !== "part" && x.unit_cost != null && rank(x) >= 0).sort((a, b) => rank(a) - rank(b) || (a.unit_cost + (a.shipping_il || 0)) - (b.unit_cost + (b.shipping_il || 0)))[0] || null;
}
// Where the customer's money goes, line by line, down to what is left before ads; the professional terms are folded.
function econBlock(p, sup) {
  const box = h("div", { class: "mrows" });
  const verdictEl = h("p", { class: "mverdict" });
  const whatIf = h("b", { class: "num" });
  const terms = h("details", { class: "mterms" });
  const own = p.cost != null;
  if (!p.price) return h("div", { class: "card pad" }, h("p", { class: "muted small" }, "עוד לא נקבע מחיר מכירה. לוחצים על העיפרון למעלה כדי להוסיף."));
  if (!own && !sup) return h("div", { class: "banner" }, icon("alert"), h("p", {}, "עוד לא ידוע כמה המוצר והמשלוח לישראל עולים לנו, ולכן אי אפשר לחשב מה נשאר. כשיישמר ספק עם מחיר, החישוב יופיע כאן."));
  const cost = own ? p.cost : sup.unit_cost, ship = own ? p.shipping_cost || 0 : sup.shipping_il || 0;
  const one = (v) => `${nf.format(Math.round(v * 10) / 10)} ₪`;
  const adIn = h("input", { type: "number", inputmode: "decimal", min: 0, step: "any", placeholder: "60", "aria-label": "כמה הפרסום עולה להזמנה, בשקלים" });
  const row = (sign, k, v, cls) => h("div", { class: `mrow ${cls || ""}` }, h("span", { class: "k" }, k), h("b", { class: "num" }, sign ? `${sign} ${one(v)}` : one(v)));
  const calc = async () => {
    const cpa = adIn.value ? Number(adIn.value) : undefined;
    try {
      const e = await tool("unit_economics", { price: p.price, cost, shipping_cost: ship, ...(cpa != null ? { cpa } : {}) });
      const left = e.gross_profit_before_ads;
      box.replaceChildren(
        row("", "הלקוח משלם", e.price_incl_vat),
        row("−", "מע״מ", e.price_incl_vat - e.price_net),
        row("−", "עמלת סליקה", e.payment_fees),
        row("−", own ? "המוצר מהספק" : "המוצר, לפי הספק הכי משתלם", cost),
        row("−", "משלוח עד הלקוח", ship),
        row("", left < 0 ? "מפסידים, עוד לפני פרסום" : "נשאר לנו לפני פרסום", Math.abs(left), `total ${left >= 60 ? "good" : left >= 30 ? "warn" : "bad"}`));
      verdictEl.textContent = left > 0 ? `כדי להרוויח, הפרסום צריך לעלות פחות מ-${nis(left)} על כל הזמנה.` : "במחיר הזה אין ממה לשלם על פרסום. צריך מחיר גבוה יותר או ספק זול יותר.";
      const pr = e.profit_per_order_at_cpa;
      whatIf.textContent = pr == null ? "" : pr >= 0 ? `נשארים ${nis(pr)} רווח מכל הזמנה` : `מפסידים ${nis(-pr)} בכל הזמנה`;
      whatIf.className = `num ${pr == null ? "" : pr >= 0 ? "good" : "bad"}`;
      terms.replaceChildren(h("summary", { class: "small" }, "במונחים של מפרסמים"), h("ul", { class: "plain small" },
        h("li", {}, termBtn("CPA"), ` מקסימלי בלי הפסד: ${one(e.break_even_cpa)}`),
        e.break_even_roas == null ? null : h("li", {}, termBtn("ROAS"), ` שבו לא מרוויחים ולא מפסידים: ${fmt(e.break_even_roas)}`),
        e.gross_margin_pct == null ? null : h("li", {}, `נשאר לפני פרסום, מתוך המחיר בלי מע״מ: ${fmt(e.gross_margin_pct)}%`)));
    } catch (x) { box.replaceChildren(h("p", { class: "err" }, x.message)); }
  };
  let t; adIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(calc, 300); });
  calc();
  return h("div", { class: "card pad stack" }, box, verdictEl,
    h("label", { class: "cpa-in" }, h("span", {}, "ואם הפרסום עולה"), adIn, h("span", {}, "₪ להזמנה?"), whatIf), terms);
}

// A supplier in full: the picture, what it costs until it is at the customer's door, how long it takes, and why it was
// turned down if it was.
async function supplierView(x, shown, ctx) {
  ["short_name", "product", "platform", "url", "unit_cost", "shipping_il", "shipping_days", "moq", "rating", "images"].forEach((k) => shown.add(k));
  const k = (t, v, hint) => h("div", { class: "kpi" }, h("div", { class: "k" }, t), h("div", { class: `v ${v ? "" : "zero"}` }, v || "לא ידוע"), hint ? h("div", { class: "h" }, hint) : null);
  const landed = landedOf(x);
  const why = x.status === "rejected" ? rejectReason(x) : "";
  return [
    why ? h("div", { class: "banner bad" }, icon("x"), h("p", { dir: "auto" }, h("b", {}, "למה נדחה: "), why)) : null,
    supplierImagesBlock(x, ctx),
    h("div", { class: "kpis" },
      k("עולה לנו עד הלקוח", landed != null ? money(landed) : "", landed != null ? `מוצר ${money(x.unit_cost)} + משלוח ${x.shipping_il != null ? money(x.shipping_il) : "לא ידוע"}` : null),
      k("מגיע ללקוח", daysText(x.shipping_days)),
      k("הזמנה מינימלית", x.moq === 1 ? "יחידה אחת" : x.moq ? `${fmt(x.moq)} יחידות` : "", x.moq > 1 ? "לא מתאים לנו: מזמינים אחת-אחת" : null),
      k("דירוג", x.rating ? `${fmt(x.rating)} מתוך 5` : "")),
    h("div", { class: "row-flex" }, x.product ? h("span", { class: "small" }, "עבור: ", refLink("product", x.product)) : null, x.platform ? h("span", { class: "small muted" }, `דרך ${x.platform}`) : null,
      h("span", { class: "grow" }), x.url ? extLink(x.url, "לדף אצל הספק", "btn sm") : null),
    x.name && supName(x) !== x.name ? h("p", { class: "xs faint", dir: "auto" }, `השם המלא אצל הספק: ${x.name}`) : null,
  ];
}
// Why a supplier was turned down: the reason after "נפסל:" in its notes, else the first line of the notes.
function rejectReason(x) {
  const n = human(x.notes || "");
  const m = /(?:נפסל|נדחה|פסול)[^:\n]{0,40}:\s*([^\n]+)/.exec(n);
  const t = (m ? m[1] : n.split("\n")[0]).replace(/\((?:החלטת|כלל) הבעלים[^)]*\)/g, "").replace(/כלל הבעלים,\s*/g, "").replace(/\bMOQ\b/g, "מינימום הזמנה").replace(/\s+([.,])/g, "$1").trim();
  const first = /^(.{12,}?[^\d])\.(?:\s|$)/.exec(t);
  return clip(first ? first[1] : t, 140) || "בלי סיבה כתובה";
}

async function runOnRecord(a, rec, btn, ctx) {
  const agent = (await get("list", { type: "agent" })).records.find((x) => x.name === a.agent);
  if (!agent) { toast(`הסוכן "${a.agent}" לא מותקן. אפשר להתקין אותו במסך הסוכנים.`, { bad: true }); return; }
  if (!SCHEMA.integrations.anthropic) { toast("הסוכנים כבויים: חסר מפתח Claude API.", { bad: true }); return; }
  const old = [...btn.childNodes];
  btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), `${a.label}… (כמה דקות)`);
  toast(`${a.agent} התחיל לעבוד על "${clip(nameOf(rec.id), 40)}". אפשר להמשיך, התוצאה תופיע כאן.`);
  try {
    const run = await tool("run_agent", { agent: agent.id, note: a.note(rec) });
    if (run.skipped) toast(run.reason, { bad: true });
    else toast(run.status === "done" ? `${a.agent} סיים.` : `${a.agent}: ${label(runStatus(run.status))}`, { action: { label: "לסיכום", run: () => openRecordById("run", run.id) }, ms: 9000, bad: run.status !== "done" });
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
  else if (OV && !OV.auto_runs) kids.push(" הריצות האוטומטיות כבויות, אז היא תמשיך רק אם לוחצים על הכפתור.");
  else if (OV && (OV.agents_off || []).includes(r.agent)) kids.push(" הסוכן כבוי, אז היא תמשיך רק אם לוחצים על הכפתור.");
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
  if (a.enabled === "no") return "רק כשמפעילים";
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
// Conversations are kept on the server for good: a list with automatic names, pinning, search, new chats, renaming,
// deleting, and a model + effort per conversation. The open conversation is remembered on this device.
// A turn streams: the answer appears as it's written, with what the assistant is doing (thinking, searching the web,
// reading records); a stop button ends it. Changes it wants to make come as cards to approve (per the person's
// setting), with what changes from what to what. Photos, screenshots and PDFs can be attached (camera too), and on
// phones that support it you can talk instead of typing. It knows the screen you're on (a record or a list) and the
// whole business, and ends with next steps you can tap.
const CHATS = { list: null, models: [], efforts: [], defaults: { model: "claude-opus-5-5", effort: "medium" }, modes: [], prefs: { confirm: "writes" }, cache: {}, inflight: {}, subs: new Set() };
const CUR_KEY = "shq:chat", PREF_KEY = "shq:chatPrefs";
const curChat = { get: () => localStorage.getItem(CUR_KEY) || null, set: (id) => (id ? localStorage.setItem(CUR_KEY, id) : localStorage.removeItem(CUR_KEY)) };
function chatPrefs() { try { return { ...CHATS.defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") }; } catch { return { ...CHATS.defaults }; } }
const modelLabel = (m) => (CHATS.models.find((x) => x.id === m) || { label: m || "" }).label;
const effortLabel = (e) => (CHATS.efforts.find((x) => x.id === e) || { label: e || "" }).label;
let CHAT_PAINT = 0;
function chatsChanged() { cancelAnimationFrame(CHAT_PAINT); CHAT_PAINT = requestAnimationFrame(() => { for (const f of [...CHATS.subs]) { if (!f.alive()) CHATS.subs.delete(f); else f(); } }); }
async function loadChats() {
  const r = await get("chats");
  Object.assign(CHATS, { list: r.chats, models: r.models, efforts: r.efforts, defaults: r.defaults, modes: r.confirm_modes || [], prefs: r.prefs || CHATS.prefs });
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
  if (!c) return null;
  if (c.type && c.id) return `${T(c.type) ? T(c.type).one : c.type} ${c.id}`;
  if (c.view && SCHEMA.types[c.view]) return `רשימת ${SCHEMA.types[c.view].label}`;
  return null;
}
// What to offer on an empty conversation: what needs them now, then what fits the screen.
function contextSuggestions(c) {
  const now = [];
  if (PULSE.approvals) now.push(PULSE.approvals === 1 ? "מה מחכה לאישור שלי ומה אתה ממליץ?" : `יש ${PULSE.approvals} בקשות שמחכות לי. תעבור עליהן איתי`);
  if (OV && OV.open_tasks && OV.open_tasks.some((t) => t.due && dueInfo(t.due).cls === "late")) now.push("מה באיחור ומה הכי דחוף היום?");
  if (PULSE.unread) now.push("מה חדש מאז שהייתי כאן?");
  let fit;
  if (c && c.type === "product") fit = ["מה הצעד הבא הכי חשוב למוצר הזה?", "תמצא ספקים בלי מינימום הזמנה, עם אנשי קשר", "תחשב כלכלת יחידה בשלושה תרחישי CPA", "מה הסיכון הכי גדול כאן ואיך בודקים אותו בזול?"];
  else if (c && c.type === "supplier") fit = ["האם הספק הזה עומד בכלל בלי מינימום?", "תנסח לו פנייה עם כל השאלות שחסרות"];
  else if (c && c.type === "problem") fit = ["אילו מוצרים יכולים לפתור את הכאב הזה?", "כמה חזקות הראיות כאן? מה חסר?"];
  else if (c && c.type === "task") fit = ["תפרק את המשימה לצעדים קצרים", "איזה סוכן יכול לקדם את זה?"];
  else if (c && c.type === "approval") fit = ["מה הסיכון אם אאשר?", "מה החלופה הזולה?"];
  else if (c && c.view && SCHEMA.types[c.view]) fit = [`תסכם לי את ${SCHEMA.types[c.view].label} ומה דורש תשומת לב`, "מה הכי חשוב כאן השבוע?"];
  else fit = ["מה המצב היום ומה הכי חשוב?", "תסכם את הלקחים האחרונים", "איזה מוצר הכי קרוב לניסוי ראשון?"];
  return [...now, ...fit].slice(0, 4);
}
function dayGroup(iso) {
  const t = Date.parse(iso) || 0, today = new Date(); today.setHours(0, 0, 0, 0);
  const d = Math.floor((today.getTime() - t) / DAY) + (t >= today.getTime() ? -1 : 0);
  return d < 0 ? "היום" : d === 0 ? "אתמול" : d < 7 ? "השבוע" : d < 31 ? "החודש" : "קודם";
}

// Model, effort and when to ask before acting. Resolves { model, effort, confirm } or null.
function pickModel(cur) {
  return new Promise((resolve) => {
    let model = cur.model, effort = cur.effort, confirm = CHATS.prefs.confirm, done = false;
    const models = h("div", { class: "pick-list", role: "radiogroup", "aria-label": "מודל" });
    const efforts = h("div", { class: "seg", role: "radiogroup", "aria-label": "מאמץ" });
    const modes = h("div", { class: "pick-list", role: "radiogroup", "aria-label": "אישור לפני פעולות" });
    const pickRow = (on, title, note, fn) => h("button", { class: `pick ${on ? "on" : ""}`, role: "radio", "aria-checked": on ? "true" : "false", onclick: () => { fn(); draw(); } }, h("span", { class: "radio", "aria-hidden": "true" }), h("span", { class: "grow" }, h("b", {}, title), h("span", { class: "small muted" }, note)));
    const draw = () => {
      models.replaceChildren(...CHATS.models.map((m) => pickRow(m.id === model, m.label, m.note, () => { model = m.id; })));
      efforts.replaceChildren(...CHATS.efforts.map((e) => h("button", { class: `seg-btn ${e.id === effort ? "on" : ""}`, role: "radio", "aria-checked": e.id === effort ? "true" : "false", title: e.note, onclick: () => { effort = e.id; draw(); } }, e.label)));
      modes.replaceChildren(...CHATS.modes.map((m) => pickRow(m.id === confirm, m.label, m.note, () => { confirm = m.id; })));
      note.textContent = (CHATS.efforts.find((e) => e.id === effort) || {}).note || "";
    };
    const note = h("p", { class: "small muted" });
    const finish = (v) => { done = true; resolve(v); d.close(true); };
    const d = sheet({ cls: "dialog", title: "הגדרות העוזר",
      body: [h("p", { class: "lead" }, "המודל והמאמץ חלים מההודעה הבאה בשיחה הזו ונשמרים לשיחות חדשות."), h("div", { class: "label" }, "מודל"), models, h("div", { class: "label" }, "מאמץ חשיבה"), efforts, note,
        CHATS.modes.length ? [h("div", { class: "label" }, "אישור לפני שהעוזר משנה משהו"), modes] : null],
      foot: [h("button", { class: "btn ghost", onclick: () => finish(null) }, "ביטול"), h("button", { class: "btn primary", onclick: () => finish({ model, effort, confirm }) }, "שמירה")],
      onClose: () => { if (!done) resolve(null); return true; } });
    draw();
  });
}

// ---------- the live turn ----------
// Reads the NDJSON stream of a turn (chat_stream / chat_confirm) into the chat's items as it arrives. If the stream
// breaks (phone locked, network), the server keeps going: the screen then checks the saved chat until it's done.
async function streamTurn(cid, body, wait) {
  const ctl = new AbortController();
  CHATS.inflight[cid] = { ctl, wait };
  chatsChanged();
  let final = null, failure = null;
  try {
    const r = await fetch("/api/app", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
    if (r.status === 401) { showLogin(); throw new Error("signed_out"); }
    if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { status: r.status }); }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.t === "start") { if (ev.meta) putMeta(ev.meta); if (ev.item) { wait.pending = true; wait.text = wait.text || ""; } }
        else if (ev.t === "text") { wait.text = (wait.text || "") + ev.d; wait._status = "writing"; }
        else if (ev.t === "status") wait._status = ev.s;
        else if (ev.t === "tool") { wait._status = "tool"; wait._tool = ev.label; wait.tools = [...new Set([...(wait.tools || []), ev.label])]; }
        else if (ev.t === "done") final = ev;
        else if (ev.t === "error") failure = Object.assign(new Error(ev.message || "error"), { status: ev.status, code: ev.code });
        chatsChanged();
      }
    }
  } catch (e) { failure = failure || e; }
  delete CHATS.inflight[cid];
  return { final, failure, aborted: ctl.signal.aborted };
}

// One conversation surface: the sheet (from any screen) and the Ask page both use it.
// opts: ctx (record or list in view, or null), prompt (send at once in a new chat), fresh (start a new chat),
// wide (list column), chat (open this conversation)
function chatPanel(opts = {}) {
  let id = opts.chat || (opts.fresh || opts.prompt ? null : curChat.get());
  let mode = "chat";
  let draft = chatPrefs();
  let context = opts.ctx !== undefined ? opts.ctx : CURRENT.type && CURRENT.id ? { type: CURRENT.type, id: CURRENT.id } : CURRENT.view && SCHEMA.types[CURRENT.view] ? { view: CURRENT.view, filter: sessionStorage.getItem(`f:${CURRENT.view}`) || "" } : null;
  let pollTimer = null;
  let files = []; // attachments for the next message: { fid?, name, type, thumb, busy, error }
  const meta = () => (id ? (CHATS.cache[id] && CHATS.cache[id].meta) || (CHATS.list || []).find((x) => x.id === id) || null : null);
  const items = () => (id && CHATS.cache[id] ? CHATS.cache[id].items : []);
  const setting = () => { const m = meta(); return m ? { model: m.model, effort: m.effort } : draft; };
  const running = () => !!(id && CHATS.inflight[id]);

  const titleEl = h("button", { class: "chat-title", dir: "auto", title: "שינוי שם", onclick: () => rename(meta()) });
  const modelBtn = h("button", { class: "chip model-chip", title: "הגדרות העוזר", onclick: () => chooseModel() });
  const listBtn = h("button", { class: "btn ghost sm list-toggle", "aria-pressed": "false", onclick: () => { mode = mode === "list" ? "chat" : "list"; draw(); if (mode === "list" && !narrow()) filter.focus(); } }, icon("list", "sm"), h("span", {}, "שיחות"));
  const newBtn = h("button", { class: "btn ghost sm", onclick: () => newChat() }, icon("plus", "sm"), h("span", {}, "חדשה"));
  const log = h("div", { class: "chat", "aria-live": "polite" });
  const filter = h("input", { type: "search", placeholder: "חיפוש בשיחות…", dir: "auto", "aria-label": "חיפוש בשיחות", oninput: () => drawLists() });
  const listBody = h("div", { class: "chat-list-rows" });
  const listEl = h("div", { class: "chat-list" }, h("div", { class: "chat-list-head" }, filter), listBody);
  const side = opts.wide ? h("aside", { class: "chat-side" }, h("button", { class: "btn primary block", onclick: () => newChat() }, icon("plus", "sm"), "שיחה חדשה"), h("div", { class: "chat-list" }, h("div", { class: "chat-list-head" }, filter), listBody)) : null;
  const body = h("div", { class: "chat-body" });

  // ----- composer: attach, text, talk, send / stop -----
  const ta = h("textarea", { placeholder: "לבקש, לשאול, להורות…", rows: 1, dir: "auto", "aria-label": "הודעה לעוזר", enterkeyhint: "send",
    oninput: () => { grow(); drawSend(); },
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !narrow()) { e.preventDefault(); send(); } },
    onpaste: (e) => { const fl = [...(e.clipboardData && e.clipboardData.files || [])]; if (fl.length) { e.preventDefault(); addFiles(fl); } } });
  const grow = () => { ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`; };
  const picker = h("input", { type: "file", accept: "image/*,application/pdf,text/plain,text/csv", multiple: true, class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: (e) => { addFiles([...e.target.files]); e.target.value = ""; } });
  const camera = h("input", { type: "file", accept: "image/*", capture: "environment", class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: (e) => { addFiles([...e.target.files]); e.target.value = ""; } });
  const attachBtn = h("button", { class: "btn ghost icon", "aria-label": "צירוף תמונה או קובץ", title: "צירוף", onclick: () => attachMenu() }, icon("clip"));
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  const micBtn = SR ? h("button", { class: "btn ghost icon mic", "aria-label": "הקלטה בקול", title: "דיבור במקום הקלדה", onclick: () => toggleMic() }, icon("mic")) : null;
  const sendBtn = h("button", { class: "btn primary icon send", "aria-label": "שליחה", onclick: () => (running() ? stopTurn() : send()) }, icon("up"));
  const strip = h("div", { class: "attach-strip hide" });
  const ctxChip = h("div", { class: "row-flex small ctx-row" });
  const offlineNote = h("div", { class: "xs muted offline-note hide" }, icon("wifioff", "sm"), " אין חיבור. ההודעה תישלח כשהחיבור יחזור.");
  const composer = h("div", { class: "composer-inline stack" }, ctxChip, strip, offlineNote, h("div", { class: "box" }, attachBtn, ta, micBtn, sendBtn), picker, camera);
  const drawSend = () => {
    const run = running();
    sendBtn.replaceChildren(icon(run ? "stop" : "up"));
    sendBtn.setAttribute("aria-label", run ? "עצירה" : "שליחה");
    sendBtn.classList.toggle("stopping", run);
    sendBtn.disabled = !run && ((!ta.value.trim() && !files.some((f) => f.fid)) || files.some((f) => f.busy));
    offlineNote.classList.toggle("hide", navigator.onLine);
  };
  function attachMenu() {
    if (!narrow()) { picker.click(); return; }
    const m = sheet({ cls: "dialog action-sheet", title: "צירוף",
      body: h("div", { class: "stack" },
        h("button", { class: "btn block", onclick: () => { m.close(true); camera.click(); } }, icon("camera", "sm"), "צילום"),
        h("button", { class: "btn block", onclick: () => { m.close(true); picker.click(); } }, icon("image", "sm"), "תמונה או קובץ (PDF, טקסט)"),
        h("p", { class: "xs muted" }, "תמונות מוקטנות לפני השליחה. העוזר רואה אותן, ולא שומר תמונות של מתחרים.")) });
  }
  async function addFiles(list) {
    for (const f of list.slice(0, 6 - files.length)) {
      const item = { name: f.name || "תמונה", type: f.type, busy: true, thumb: f.type.startsWith("image/") ? URL.createObjectURL(f) : null };
      files.push(item); drawStrip();
      try {
        const { data, type } = await fileData(f);
        const r = await post({ op: "chat_upload", name: item.name, type, data });
        Object.assign(item, { fid: r.fid, type: r.type, busy: false });
      } catch (e) { item.busy = false; item.error = e.message; toast(e.message, { bad: true }); }
      drawStrip();
    }
  }
  function drawStrip() {
    strip.classList.toggle("hide", !files.length);
    strip.replaceChildren(...files.map((f) => h("div", { class: `attach ${f.error ? "bad" : ""}` },
      f.thumb ? h("img", { src: f.thumb, alt: f.name }) : h("span", { class: "fi" }, icon("file"), h("span", { class: "xs", dir: "auto" }, f.name)),
      f.busy ? h("span", { class: "spin" }) : null,
      h("button", { class: "x", "aria-label": `להסיר את ${f.name}`, onclick: () => { files = files.filter((x) => x !== f); drawStrip(); } }, icon("x", "sm")))));
    drawSend();
  }
  function toggleMic() {
    if (rec) { rec.stop(); return; }
    try {
      rec = new SR();
      rec.lang = "he-IL"; rec.interimResults = true; rec.continuous = false;
      const base = ta.value ? `${ta.value.trim()} ` : "";
      rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; ta.value = base + t; grow(); drawSend(); };
      rec.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") toast(isIOS() ? "אין גישה למיקרופון כאן. אפשר להקליט עם כפתור המיקרופון שבמקלדת." : "אין גישה למיקרופון. אפשר לאשר אותו בהגדרות האתר.", { bad: true, ms: 6000 }); else if (e.error !== "no-speech" && e.error !== "aborted") toast("ההקלטה נעצרה. נסה שוב.", { bad: true }); };
      rec.onend = () => { rec = null; micBtn.classList.remove("live"); ta.focus(); };
      rec.start(); micBtn.classList.add("live"); haptic(10);
    } catch { rec = null; toast("ההקלטה לא זמינה בדפדפן הזה. אפשר להשתמש במיקרופון שבמקלדת.", { bad: true }); }
  }

  const drawCtx = () => ctxChip.replaceChildren(...[
    context && ctxLabel(context) ? h("span", { class: "chip on ctx" }, h("span", { class: "muted" }, "על: "), ctxLabel(context), h("button", { class: "link-btn", "aria-label": "בלי הקשר", onclick: () => { context = null; drawCtx(); draw(); } }, "×")) : null,
    h("span", { class: "grow" }), modelBtn,
  ].filter(Boolean));

  // ----- one message -----
  const fileUrl = (fid) => `/api/app?op=chat_file&fid=${encodeURIComponent(fid)}`;
  function attachments(list) {
    return h("div", { class: "msg-files" }, list.map((f) => FILE_IS_IMAGE(f.type)
      ? h("a", { href: fileUrl(f.fid), target: "_blank", rel: "noopener", class: "thumb" }, h("img", { src: fileUrl(f.fid), alt: f.name, loading: "lazy" }))
      : h("a", { href: fileUrl(f.fid), target: "_blank", rel: "noopener", class: "file-chip" }, icon("file", "sm"), h("span", { dir: "auto" }, f.name))));
  }
  function actionCard(m, a) {
    const yes = h("button", { class: "btn good sm", onclick: () => answer(m, { [a.id]: true }) }, icon("check", "sm"), "לאשר");
    const no = h("button", { class: "btn sm", onclick: () => answer(m, { [a.id]: false }) }, "לא");
    return h("div", { class: `action-card ${a.heavy ? "heavy" : ""}` },
      h("div", { class: "row-flex" }, h("span", { class: "avatar sm" }, icon(a.tool === "delete_record" ? "trash" : a.tool === "run_agent" ? "play" : a.tool && a.tool.startsWith("shopify") ? "store" : "edit", "sm")),
        h("div", { class: "grow" }, h("b", {}, a.title), a.subject ? h("div", { class: "small muted", dir: "auto" }, a.subject) : null)),
      a.lines && a.lines.length ? h("dl", { class: "diff" }, a.lines.map((l) => [h("dt", {}, l.label), h("dd", { dir: "auto" }, l.from != null ? [h("del", {}, l.opt ? label(l.from) : l.from), " ← "] : null, h("ins", {}, l.opt ? label(l.to) : inline(l.to)))])) : null,
      h("div", { class: "row-flex acts" }, yes, no, a.ref ? h("a", { class: "link-btn small", href: `#${a.ref.type}/${a.ref.id}`, onclick: (e) => { e.preventDefault(); openRecordById(a.ref.type, a.ref.id); } }, "לפתוח") : null));
  }
  function answer(m, decisions) {
    const all = m.awaiting || [];
    // One card answered while others wait: keep the answer locally until every card has one, then send them together.
    m._answers = { ...(m._answers || {}), ...decisions };
    if (all.some((a) => !(a.id in m._answers))) { haptic(6); drawLog(); return; }
    confirmTurn(m, m._answers);
  }
  function bubble(m, last) {
    if (m.role === "me") return h("div", { class: "msg me" }, m.context ? h("div", { class: "tiny faint" }, `על ${m.context}`) : null, m.files && m.files.length ? attachments(m.files) : null, m.text ? h("div", { class: "bubble me", dir: "auto" }, m.text) : null);
    const live = m.pending;
    const { body: text, suggestions } = splitSuggestions(m.text || "");
    const tools = m.tools && m.tools.length ? m.tools : [...new Set((m.steps || []).map((x) => x.tool).filter(Boolean))];
    const status = live ? h("div", { class: "live-status" }, h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")),
      m._status === "tool" && m._tool ? `${m._tool}…` : m._status === "writing" ? "כותב…" : `${modelLabel(m.model) || "העוזר"} חושב…`) : null;
    if (m.error && !text) return h("div", { class: "bubble ai err" }, icon("alert", "sm"), " ", m.error, last ? h("div", { class: "row-flex mt" }, h("button", { class: "btn sm", onclick: () => retry() }, icon("refresh", "sm"), "לנסות שוב")) : null);
    const copy = h("button", { class: "link-btn", onclick: async () => { try { await navigator.clipboard.writeText(m.text || ""); toast("הועתק"); } catch { toast("לא הצלחתי להעתיק", { bad: true }); } } }, "העתקה");
    const waiting = (m.awaiting || []).filter((a) => !(m._answers && a.id in m._answers));
    return h("div", { class: `bubble ai ${live ? "live" : ""}` },
      tools.length ? h("div", { class: "tool-trail" }, tools.slice(-6).map((t) => h("span", { class: "tool-chip" }, t))) : null,
      text ? md(live ? tidyLive(text) : text) : live ? null : h("p", { class: "muted" }, "(אין תשובה)"),
      status,
      (m.decided || []).length ? h("ul", { class: "decided" }, m.decided.map((d) => h("li", { class: d.ok ? (d.done === false ? "bad" : "good") : "muted" }, icon(d.ok ? (d.done === false ? "alert" : "check") : "x", "sm"), `${d.ok ? (d.done === false ? "נכשל" : "בוצע") : d.skipped ? "לא בוצע" : "לא אושר"}: ${d.title}${d.subject ? ` · ${d.subject}` : ""}${d.error ? ` (${d.error})` : ""}`))) : null,
      waiting.length ? h("div", { class: "actions-wait" }, h("div", { class: "small b" }, waiting.length === 1 ? "מחכה לאישור שלך:" : `${waiting.length} פעולות מחכות לאישור שלך:`), waiting.map((a) => actionCard(m, a)),
        waiting.length > 1 ? h("div", { class: "row-flex" }, h("button", { class: "btn good sm", onclick: () => answer(m, Object.fromEntries(waiting.map((a) => [a.id, true]))) }, "לאשר הכל"), h("button", { class: "btn sm", onclick: () => answer(m, Object.fromEntries(waiting.map((a) => [a.id, false]))) }, "לא לאף אחת")) : null) : null,
      m.error ? h("div", { class: "small bad mt" }, icon("alert", "sm"), " ", m.error) : null,
      !live && last && suggestions.length && !waiting.length ? h("div", { class: "suggest" }, suggestions.map((x) => h("button", { class: "chip", onclick: () => send(x) }, icon("spark", "sm"), x))) : null,
      !live ? h("div", { class: "msg-meta" }, [m.model ? `${modelLabel(m.model)} · ${effortLabel(m.effort)}` : null, m.at ? stamp(m.at) : null, ""].filter((x) => x !== null).join(" · "), copy) : null);
  }
  let stick = true; // keep the newest line in view while it's being written, unless they scrolled up to read
  function scroller() { return log.closest(".sheet-body") || document.scrollingElement; }
  function drawLog() {
    const list = items();
    const lastAi = list.map((x) => x.role).lastIndexOf("claude");
    const out = list.map((m, i) => bubble(m, i === lastAi));
    if (id && !CHATS.cache[id]) out.push(h("div", { class: "empty" }, h("span", { class: "spin" }), " טוען את השיחה…"));
    else if (!list.length) out.push(h("div", { class: "empty chat-empty" }, h("span", { class: "hero-spark" }, icon("spark", "lg")), h("b", {}, `במה אפשר לעזור${ME ? `, ${firstName(ME.name)}` : ""}?`), h("p", { class: "small" }, context && ctxLabel(context) ? `רואה איתך את ${ctxLabel(context)}. אפשר לבקש לעדכן, להריץ סוכנים, לחפש ברשת, לצרף צילום מסך.` : "יודע הכל על העסק: יכול לעדכן רשומות, להריץ סוכנים, לחפש ברשת ולקרוא צילומי מסך ו-PDF."),
      h("div", { class: "suggest" }, contextSuggestions(context).map((x) => h("button", { class: "chip", onclick: () => send(x) }, x))),
      (CHATS.list || []).length && !opts.wide ? h("button", { class: "link-btn", onclick: () => { mode = "list"; draw(); } }, `או לחזור לשיחה קודמת (${CHATS.list.length})`) : null));
    const sc = scroller();
    const near = !sc || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
    log.replaceChildren(...out);
    if ((stick || near) && list.length) requestAnimationFrame(() => { if (sc) sc.scrollTop = sc.scrollHeight; });
  }
  function drawLists() {
    const q = filter.value.trim().toLowerCase();
    const rows = (CHATS.list || []).filter((x) => !q || `${x.title} ${x.preview}`.toLowerCase().includes(q));
    const out = [];
    if (CHATS.list === null) out.push(h("div", { class: "empty small" }, h("span", { class: "spin" }), " טוען שיחות…"));
    else if (!rows.length) out.push(h("div", { class: "empty small" }, q ? "לא נמצאה שיחה." : "עוד אין שיחות. כל שיחה נשמרת כאן אוטומטית."));
    const pinned = rows.filter((x) => x.pinned), rest = rows.filter((x) => !x.pinned);
    const rowEl = (x) => {
      const el = h("div", { class: `chat-row ${x.id === id ? "on" : ""}` },
        h("button", { class: "chat-open", onclick: () => open(x.id) },
          h("b", { dir: "auto" }, CHATS.inflight[x.id] ? h("span", { class: "spin" }) : null, x.pinned ? icon("pin", "sm") : null, x.title || "שיחה"),
          x.awaiting ? h("span", { class: "pill warn" }, "מחכה לאישור שלך") : x.preview ? h("span", { class: "small muted", dir: "auto" }, x.preview) : null,
          h("span", { class: "tiny faint" }, `${ago(x.updated)} · ${modelLabel(x.model)}`)),
        h("div", { class: "chat-row-acts" },
          h("button", { class: "btn ghost icon sm", "aria-label": x.pinned ? "ביטול הצמדה" : "הצמדה למעלה", title: x.pinned ? "ביטול הצמדה" : "הצמדה", onclick: () => pin(x) }, icon("pin", "sm")),
          h("button", { class: "btn ghost icon sm", "aria-label": "שינוי שם", title: "שינוי שם", onclick: () => rename(x) }, icon("edit", "sm")),
          h("button", { class: "btn ghost icon sm", "aria-label": "מחיקת השיחה", title: "מחיקה", onclick: () => remove(x) }, icon("trash", "sm"))));
      return el;
    };
    if (pinned.length) { out.push(h("div", { class: "chat-group" }, "מוצמדות")); out.push(...pinned.map(rowEl)); }
    let group = null;
    for (const x of rest) {
      const g = dayGroup(x.updated);
      if (g !== group) { group = g; out.push(h("div", { class: "chat-group" }, g)); }
      out.push(rowEl(x));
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
      if (!log.isConnected) body.replaceChildren(log);
      drawLog();
      side.classList.toggle("open", mode === "list");
      body.classList.toggle("hide-narrow", mode === "list");
      composer.classList.toggle("hide-narrow", mode === "list");
    } else if (mode === "list") { body.replaceChildren(listEl); composer.classList.add("hide"); }
    else { body.replaceChildren(log); composer.classList.remove("hide"); drawLog(); }
    drawSend();
    if (panel.onTitle) panel.onTitle(m ? m.title : "שיחה חדשה");
    schedulePoll();
  }
  // A turn running elsewhere (another screen, or this one before a reload) is checked every few seconds.
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!id || running() || !items().some((x) => x.pending)) return;
    const want = id;
    pollTimer = setTimeout(async () => { if (!alive() || id !== want) return; try { await fetchChat(want); } catch {} if (alive() && id === want) draw(); }, 3000);
  }
  const alive = () => (log.isConnected || listEl.isConnected || (side && side.isConnected));
  draw.alive = alive;
  CHATS.subs.add(draw);
  const onScroll = () => { const sc = scroller(); if (sc) stick = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120; };
  setTimeout(() => { const sc = scroller(); (sc === document.scrollingElement ? window : sc).addEventListener("scroll", onScroll, { passive: true }); }, 400);

  async function open(cid) {
    id = cid; curChat.set(cid); mode = "chat"; stick = true; draw();
    if (!running()) { try { await fetchChat(cid); } catch (e) { toast(e.message, { bad: true }); if (e.status === 404) { CHATS.list = (CHATS.list || []).filter((x) => x.id !== cid); id = null; curChat.set(null); } } }
    if (id === cid) draw();
    if (!narrow()) ta.focus();
  }
  function newChat() {
    id = null; curChat.set(null); mode = "chat"; draft = chatPrefs(); files = []; drawStrip(); draw(); ta.focus();
  }
  async function rename(x) {
    if (!x) return;
    const v = await ask({ title: "שם לשיחה", value: x.title, placeholder: "שם קצר", ok: "שמירה", required: "צריך שם" });
    if (!v) return;
    try { putMeta(await post({ op: "chat_update", id: x.id, title: v })); chatsChanged(); } catch (e) { toast(e.message, { bad: true }); }
  }
  async function pin(x) {
    try { putMeta(await post({ op: "chat_update", id: x.id, pinned: !x.pinned })); haptic(); chatsChanged(); } catch (e) { toast(e.message, { bad: true }); }
  }
  async function remove(x) {
    if (!(await confirmDialog("למחוק את השיחה?", `"${x.title}" תימחק לגמרי, עם הקבצים שצורפו. אי אפשר לבטל.`, "מחיקה", true))) return;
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
    localStorage.setItem(PREF_KEY, JSON.stringify({ model: v.model, effort: v.effort }));
    if (v.confirm !== CHATS.prefs.confirm) { try { CHATS.prefs = await post({ op: "chat_prefs", confirm: v.confirm }); } catch (e) { toast(e.message, { bad: true }); } }
    if (!id) { draft = { model: v.model, effort: v.effort }; draw(); return; }
    try { putMeta(await post({ op: "chat_update", id, model: v.model, effort: v.effort })); chatsChanged(); toast(`מעכשיו: ${modelLabel(v.model)} · מאמץ ${effortLabel(v.effort)}`); } catch (e) { toast(e.message, { bad: true }); }
  }
  async function stopTurn() {
    if (!id) return;
    haptic(8);
    try { await post({ op: "chat_stop", id }); } catch {}
  }
  // After a stream: take the server's final item, or (stream broken) check the saved chat until it's done.
  async function settle(cid, r, mine, wait, text, sentFiles) {
    const list = CHATS.cache[cid].items;
    if (r.final) {
      const i = list.indexOf(wait);
      if (r.final.mine && list.indexOf(mine) >= 0) list.splice(list.indexOf(mine), 1, r.final.mine);
      if (i >= 0) list.splice(list.indexOf(wait), 1, r.final.item); else list.push(r.final.item);
      putMeta(r.final.meta);
      const steps = (r.final.item.steps || []).map((x) => x.tool || "");
      if (steps.some((x) => /save|score|import|run_agent|decide|delete|outreach|mark_action|shopify/.test(x))) ASSIST_CHANGED = true;
      if (!alive()) toast(`העוזר ענה: ${r.final.meta.title}`, { action: { label: "לפתיחה", run: () => openAssistant({ chat: cid }) }, ms: 7000 });
    } else if (r.failure && r.failure.status && r.failure.status < 500 && r.failure.status !== 409 && mine) {
      list.splice(list.indexOf(mine), 2);
      if (id === cid) { ta.value = text; grow(); files = sentFiles || []; drawStrip(); }
      toast(r.failure.message, { bad: true });
    } else if (r.failure && r.failure.status === 409) {
      toast(r.failure.message, { bad: true });
      try { await fetchChat(cid); } catch {}
    } else {
      // The connection dropped; the server may still be answering: show what it saved and keep checking.
      try { await fetchChat(cid); } catch { Object.assign(wait, { pending: false, error: `לא הצלחתי: ${r.failure ? r.failure.message : "החיבור נותק"}` }); }
    }
    chatsChanged();
  }
  async function send(text) {
    text = (text || ta.value).trim();
    const ready = files.filter((f) => f.fid);
    if (!text && !ready.length) return;
    if (running()) { toast("העוזר עוד עונה בשיחה הזו. אפשר לעצור אותו או לפתוח שיחה חדשה."); return; }
    if (!navigator.onLine) { toast("אין חיבור. נסה שוב כשהחיבור יחזור.", { bad: true }); return; }
    if (rec) rec.stop();
    ta.value = ""; grow();
    const sentFiles = files; files = []; drawStrip();
    let cid = id;
    try {
      if (!cid) {
        const m = await post({ op: "chat_new", ...draft });
        cid = m.id; CHATS.cache[cid] = { meta: m, items: [] }; putMeta(m);
        if (id === null) { id = cid; curChat.set(cid); }
      } else if (!CHATS.cache[cid]) await fetchChat(cid);
    } catch (e) { ta.value = text; files = sentFiles; drawStrip(); toast(e.message, { bad: true }); return; }
    const s = { model: CHATS.cache[cid].meta.model, effort: CHATS.cache[cid].meta.effort };
    const list = CHATS.cache[cid].items;
    const mine = { role: "me", text, at: new Date().toISOString(), context: ctxLabel(context) || undefined, files: ready.map((f) => ({ fid: f.fid, name: f.name, type: f.type })) };
    const wait = { role: "claude", pending: true, text: "", ...s };
    list.push(mine, wait);
    stick = true; haptic(6);
    const ctxSend = context ? { ...context, label: ctxLabel(context) } : { view: CURRENT.view };
    const r = await streamTurn(cid, { op: "chat_stream", id: cid, text, files: ready.map((f) => f.fid), context: ctxSend }, wait);
    await settle(cid, r, mine, wait, text, sentFiles);
    if (id === cid && !narrow()) ta.focus();
  }
  async function confirmTurn(m, decisions) {
    const cid = id;
    if (!cid || running()) return;
    haptic(10);
    m.decided = [...(m.decided || [])]; m.awaiting = null; m._answers = null; m.pending = true; m._status = "tool"; m._tool = "מבצע";
    const r = await streamTurn(cid, { op: "chat_confirm", id: cid, decisions }, m);
    await settle(cid, r, null, m);
  }
  function retry() {
    const list = items();
    const lastMe = [...list].reverse().find((x) => x.role === "me");
    if (lastMe) send(lastMe.text);
  }

  const panel = { side, body, composer, titleEl, modelBtn, listBtn, newBtn, focus: () => { if (!narrow()) ta.focus(); }, newChat, onTitle: null, draw, open };
  draw();
  (async () => {
    try { if (CHATS.list === null || !CHATS.models.length) await loadChats(); } catch (e) { toast(e.message, { bad: true }); CHATS.list = CHATS.list || []; }
    if (id && !(CHATS.list || []).some((x) => x.id === id)) { id = null; curChat.set(null); }
    if (id && !running()) { try { await fetchChat(id); } catch { id = null; curChat.set(null); } }
    draft = chatPrefs();
    if (alive()) draw();
    if (opts.prompt) send(opts.prompt);
  })();
  return panel;
}
const FILE_IS_IMAGE = (t) => /^image\//.test(t || "");
// A picked file as base64 for chat_upload: photos are scaled down (longest side 1600px, JPEG) so they upload fast
// and fit; other files go as they are.
async function fileData(f) {
  const read = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = () => no(new Error("לא הצלחתי לקרוא את הקובץ.")); r.readAsDataURL(blob); });
  if (!FILE_IS_IMAGE(f.type) || f.type === "image/gif") { if (f.size > 650 * 1024) throw new Error(`${f.name}: גדול מדי (עד 650KB).`); return { data: await read(f), type: f.type || "application/octet-stream" }; }
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("לא הצלחתי לפתוח את התמונה.")); i.src = URL.createObjectURL(f); });
  for (const [side, q] of [[1600, 0.82], [1280, 0.75], [1024, 0.7], [800, 0.65]]) {
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size < 640 * 1024) return { data: await read(blob), type: "image/jpeg" };
  }
  throw new Error("התמונה גדולה מדי גם אחרי הקטנה.");
}
let ASSIST = null;
let ASSIST_CHANGED = false;
// From any screen: the last conversation, unless asked about a specific thing (a record or a ready question), which
// starts a new one. On a phone it fills the screen; pull it down to close.
function openAssistant(opts = {}) {
  if (!SCHEMA.integrations.anthropic) { toast("העוזר צריך מפתח Claude API בהגדרות Vercel.", { bad: true }); return; }
  if (ASSIST) ASSIST.close(true, true);
  const fresh = !!(opts.prompt || opts.ctx);
  const c = chatPanel({ ...opts, fresh });
  ASSIST_CHANGED = false;
  ASSIST = sheet({ kicker: [icon("spark", "sm"), "העוזר"], title: c.titleEl, body: c.body, foot: c.composer, cls: "assistant",
    actions: [c.listBtn, c.newBtn],
    onClose: () => { ASSIST = null; return true; },
    afterClose: () => { if (ASSIST_CHANGED) { ASSIST_CHANGED = false; route({ quiet: true }); } } });
  ASSIST.el.querySelector(".sheet-foot").classList.add("assist-foot");
  c.draw();
  setTimeout(() => c.focus(), 280);
}
function viewAsk(chatId) {
  CURRENT = { view: "ask" };
  if (chatId) history.replaceState(null, "", "#ask");
  const c = chatPanel({ ctx: null, wide: true, chat: chatId || undefined });
  const foot = h("div", { class: "composer" }, h("div", { class: "box-wrap" }, c.composer));
  // The composer floats over the page: the conversation keeps room for it as it grows (attachments, long text).
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!foot.isConnected) return ro.disconnect(); document.documentElement.style.setProperty("--composer-h", `${foot.offsetHeight}px`); }); ro.observe(foot); }
  return [h("div", { class: "page-head ask-head" }, h("div", { class: "grow" }, h("div", { class: "kicker" }, icon("spark", "sm"), "העוזר"), h("h1", {}, c.titleEl)), c.listBtn, c.newBtn),
    !SCHEMA.integrations.anthropic ? h("div", { class: "banner" }, icon("alert"), h("p", {}, "צריך ANTHROPIC_API_KEY בהגדרות Vercel. בינתיים אפשר לעבוד עם Claude דרך החיבור (הגדרות).")) : null,
    h("div", { class: "ask-layout" }, c.side, h("div", { class: "ask-main" }, c.body)), foot];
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
// The main switch: everything the clock starts by itself on paid APIs. The agents' own switches choose who takes part.
function autoRunsCard(agents) {
  const on = !!OV.auto_runs;
  const mine = agents.filter((a) => a.enabled !== "no" && a.schedule !== "manual").length;
  const flip = async (e) => {
    const b = e.currentTarget;
    if (!on && !(await confirmDialog("להפעיל את הריצות האוטומטיות?", `${mine} סוכנים יחזרו לרוץ לפי התזמון שלהם, על חשבון ה-API שלך. מתחילים בפעימה הבאה של השעון.`, "להפעיל"))) return;
    b.disabled = true;
    try { await tool("set_auto_runs", { on: !on }); toast(on ? "הריצות האוטומטיות כובו" : "הריצות האוטומטיות הופעלו"); } catch (x) { toast(x.message, { bad: true }); }
    route({ quiet: true });
  };
  return h("div", { class: "card agent auto-runs" },
    h("h2", {}, "ריצות אוטומטיות"),
    h("button", { class: `switch ${on ? "on" : ""}`, role: "switch", "aria-checked": on ? "true" : "false", "aria-label": "ריצות אוטומטיות", disabled: ME.admin ? null : "true", onclick: flip }),
    h("p", { class: "small muted" }, on ? `פועלות. ${mine} סוכנים רצים לבד לפי התזמון שלהם.` : `כבויות. שום סוכן לא רץ לבד, ואפשר להפעיל כל אחד ידנית. בהדלקה יחזרו לרוץ ${mine} הסוכנים שמסומנים למטה.`));
}
async function viewAgents() {
  const [{ records: agents }, { records: runs }, ov] = await Promise.all([get("list", { type: "agent" }), get("list", { type: "run", limit: 15 }), get("overview")]);
  OV = ov;
  const installed = new Set(agents.map((a) => a.name));
  const missing = SCHEMA.templates.filter((t) => !installed.has(t.name));
  const integ = SCHEMA.integrations;
  agents.sort((a, b) => (a.enabled === "no") - (b.enabled === "no") || (b.name === "המנהל הראשי") - (a.name === "המנהל הראשי") || String(b.last_run || "").localeCompare(String(a.last_run || "")));
  const card = (a) => {
    const sw = h("button", { class: `switch ${a.enabled !== "no" ? "on" : ""}`, role: "switch", "aria-checked": a.enabled !== "no" ? "true" : "false", "aria-label": `${a.name}: משתתף בריצות האוטומטיות`, onclick: async () => {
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
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "סוכנים ואוטומציות"), h("div", { class: "sub" }, `לפני כל ריצה הם קוראים את הלקחים, ומעבירים אליך רק כסף, פרסום, משפט ומותג.`)),
      h("button", { class: "btn", onclick: () => openRecord("agent", null) }, icon("plus", "sm"), "סוכן מותאם")),
    integ.anthropic ? null : h("div", { class: "banner" }, icon("alert"), h("p", {}, "הסוכנים כבויים עד שמוסיפים ANTHROPIC_API_KEY בהגדרות Vercel.")),
    missing.length && ME.admin ? h("div", { class: "card pad stack" }, h("b", {}, `${missing.length} סוכנים מוכנים שעוד לא הותקנו`), h("div", { class: "row-flex" },
      missing.map((t) => h("button", { class: "btn sm", onclick: async () => { await tool("install_agent", { template: t.key }); toast(`${t.name} הותקן`); route(); } }, icon("plus", "sm"), t.name)),
      missing.length > 1 ? h("button", { class: "btn sm primary", onclick: async () => { if (!(await confirmDialog("להתקין את כולם?", "כל סוכן ירוץ לפי התזמון שלו על חשבון ה-API שלך.", "להתקין"))) return; await tool("install_all_agents", {}); route(); } }, "להתקין את כולם") : null)) : null,
    autoRunsCard(agents),
    h("div", { class: `agents ${OV.auto_runs ? "" : "paused"}` }, agents.map(card)),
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
// Keeps this device's subscription alive and tied to whoever is signed in: on every open and every return to the app.
// A subscription the browser dropped (iOS does after a while, or after the app is reinstalled) is renewed silently
// when permission is still granted, so notifications don't stop without anyone noticing.
async function syncPush() {
  try {
    const st = await pushState();
    if (!st.supported || st.permission !== "granted") return;
    let sub = st.sub;
    if (!sub) { const { publicKey } = await post({ op: "push_key" }); sub = await st.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }); }
    const last = localStorage.getItem("shq:pushSync");
    const key = `${ME.id}|${sub.endpoint}`;
    if (last && last.startsWith(key) && Date.now() - Number(last.split("|")[2] || 0) < 6 * 3600e3) return;
    await post({ op: "push_subscribe", subscription: sub.toJSON() });
    localStorage.setItem("shq:pushSync", `${key}|${Date.now()}`);
  } catch {}
}
async function enablePush() {
  // iOS grants the permission only straight from the tap, so it's asked before anything else is awaited.
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") { if (perm === "denied") toast(isIOS() ? "ההתראות חסומות. באייפון: הגדרות ← התראות ← Store HQ." : "ההתראות חסומות בדפדפן הזה.", { bad: true }); return false; }
  const st = await pushState();
  const { publicKey } = await post({ op: "push_key" });
  const sub = st.sub || (await st.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
  await post({ op: "push_subscribe", subscription: sub.toJSON() });
  localStorage.setItem("shq:pushSync", `${ME.id}|${sub.endpoint}|${Date.now()}`);
  return true;
}
// This device: install and phone notifications, step by step for an iPhone.
function deviceBox(opts = {}) {
  const status = h("p", { class: "small" }, "בודק…");
  const buttons = h("div", { class: "row-flex" });
  const draw = async () => {
    buttons.replaceChildren();
    const st = await pushState().catch(() => ({ supported: false }));
    if (!st.supported) { status.textContent = isIOS() && !isStandalone() ? "באייפון התראות עובדות רק מהאפליקציה שעל מסך הבית (iOS 16.4 ומעלה). הוסף אותה למסך הבית ופתח משם." : "הדפדפן הזה לא תומך בהתראות."; return; }
    if (st.permission === "denied") { status.textContent = isIOS() ? "ההתראות חסומות. באייפון: הגדרות ← התראות ← Store HQ ← לאפשר התראות." : "ההתראות חסומות לאתר הזה. אפשר לאשר אותן בהגדרות האתר בדפדפן."; return; }
    if (st.sub && st.permission === "granted") {
      status.textContent = "ההתראות פעילות במכשיר הזה.";
      buttons.append(
        h("button", { class: "btn sm", onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await syncPush(); const r = await post({ op: "push_test" }); toast(r.sent ? "נשלחה התראת בדיקה. היא תגיע בעוד רגע." : "לא נשלחה התראה. נסה לכבות ולהדליק שוב.", { bad: !r.sent }); } catch (x) { toast(x.message, { bad: true }); } b.disabled = false; } }, icon("bell", "sm"), "התראת בדיקה"),
        h("button", { class: "btn sm ghost danger", onclick: async () => { await post({ op: "push_unsubscribe", subscription: st.sub.toJSON() }).catch(() => {}); await st.sub.unsubscribe(); localStorage.removeItem("shq:pushSync"); draw(); } }, "כיבוי במכשיר הזה"));
    } else {
      status.textContent = "ההתראות כבויות במכשיר הזה.";
      buttons.append(h("button", { class: "btn primary sm", onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { if (await enablePush()) { toast("ההתראות הופעלו"); haptic(12); } } catch (x) { toast(x.message, { bad: true }); }
        draw();
      } }, icon("bell", "sm"), "הפעלת התראות בטלפון"));
    }
  };
  draw();
  const install = isStandalone() ? h("p", { class: "small muted" }, "האפליקציה מותקנת ופתוחה ממסך הבית.")
    : isIOS() ? h("ol", { class: "small steps-list" }, h("li", {}, "לפתוח את האתר ב-Safari."), h("li", {}, "ללחוץ על כפתור השיתוף ", icon("share", "sm"), "."), h("li", {}, "לבחור \"הוספה למסך הבית\"."), h("li", {}, "לפתוח את Store HQ מהאייקון ולהפעיל כאן התראות."))
      : h("div", { class: "stack" }, INSTALL_PROMPT ? h("button", { class: "btn primary sm", onclick: async () => { INSTALL_PROMPT.prompt(); await INSTALL_PROMPT.userChoice.catch(() => {}); INSTALL_PROMPT = null; route({ quiet: true }); } }, "התקנה כאפליקציה") : null,
        h("p", { class: "small muted" }, "ב-Chrome: תפריט ⋮ ← \"התקנת אפליקציה\"."));
  return h("div", { class: "card" }, h("div", { class: "card-head" }, icon("phone"), h("h3", {}, "המכשיר הזה")), h("div", { class: "card-body stack" }, install, h("b", { class: "small" }, "התראות לטלפון"), status, buttons,
    opts.prefs ? h("a", { class: "btn sm block", href: "#inbox", onclick: (e) => { e.preventDefault(); notifPrefsSheet(); } }, icon("gear", "sm"), "מה יגיע אליי ומתי") : null));
}
const phoneBox = () => deviceBox({ prefs: true });

// ---------- notifications ----------
const KIND_ICON = { approval: "checkc", supplier_reply: "factory", order: "truck", agent_failed: "alert", agent_result: "bot", assistant: "spark", task: "list" };
const KIND_SHORT = { approval: "אישורים", supplier_reply: "ספקים", order: "הזמנות", agent_failed: "תקלות", agent_result: "סוכנים", assistant: "העוזר", task: "משימות" };
// ---------- competitors ----------
const FLAG_FIELDS = [["bundle", "סט / ערכה"], ["training", "אימון"], ["size_exchange", "החלפת מידה"], ["size_guide", "מדריך מידות"]];
const COMPETITOR_SCOUT = { agent: "חוקר מתחרים", label: "לחפש ולבדוק מתחרים", icon: "eye", note: (p) => `התמקד רק במוצר ${p.id} (${p.name}). מצא מתחרים בישראל ובעולם, שמור כל אחד כ-competitor עם product=${p.id} ו-match, בדוק לעומק את הישירים, הרץ competitor_check ו-compare_competitors, וסכם מה זה אומר למוצר.` };
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" }) : "–");
const range = (a, b) => (a == null ? "–" : b == null || a === b ? money(a) : `${money(a)}–${money(b)}`);
async function checkCompetitor(id, btn, after) {
  const old = [...btn.childNodes];
  btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "בודק…");
  try {
    const r = await tool("competitor_check", { id });
    if (r.ok) toast(r.changes && r.changes[0] ? r.changes[0] : "נבדק");
    else toast(r.action ? `האתר חוסם קריאה מהשרת. הוכנה בדיקה בדפדפן (${r.action}) במסך "מוכן לביצוע".` : r.why || "הבדיקה לא הצליחה", { bad: !r.action, ms: 8000 });
    if (after) after();
  } catch (x) { toast(x.message, { bad: true }); }
  btn.disabled = false; btn.replaceChildren(...old);
}
function competitorListHead(records) {
  const direct = records.filter((r) => r.status === "direct").length;
  const checked = records.filter((r) => r.last_checked && Date.now() - Date.parse(r.last_checked) < 8 * DAY).length;
  const changed = records.filter((r) => r.changes && !/^אין שינוי/.test(r.changes) && r.last_checked && Date.now() - Date.parse(r.last_checked) < 8 * DAY).length;
  return h("div", { class: "card pad stack" },
    h("div", { class: "kpis" },
      h("div", { class: "kpi" }, h("div", { class: "k" }, "מתחרים ישירים"), h("div", { class: `v ${direct ? "" : "zero"}` }, fmt(direct))),
      h("div", { class: "kpi" }, h("div", { class: "k" }, "נבדקו השבוע"), h("div", { class: "v" }, `${checked} מתוך ${records.length}`)),
      h("div", { class: "kpi" }, h("div", { class: "k" }, "עם שינוי השבוע"), h("div", { class: `v ${changed ? "" : "zero"}` }, fmt(changed)))),
    h("p", { class: "small muted" }, "כל מתחרה נבדק לבד פעם בשבוע: כמה מוצרים יש לו, מה רלוונטי לנו, טווח המחירים, מוצרים חדשים ושינויי מחיר. סוכן \"חוקר מתחרים\" מוצא מתחרים חדשים בישראל ובעולם בכל יום שני. ההשוואה לכל מוצר נמצאת בדף המוצר."));
}
async function competitorBlock(p, ctx) {
  const cmp = await get("compare", { product: p.id }).catch(() => null);
  const hunt = h("button", { class: "btn sm primary", onclick: (e) => runOnRecord(COMPETITOR_SCOUT, p, e.currentTarget, ctx) }, icon("eye", "sm"), COMPETITOR_SCOUT.label);
  const add = h("button", { class: "btn sm", onclick: () => { const sh = openRecord("competitor", null); setTimeout(() => { const sel = sh.el.querySelector("[name=product]"); if (sel) { const set = () => { sel.value = p.id; }; set(); setTimeout(set, 600); } }, 50); } }, icon("plus", "sm"), "מתחרה");
  const head = h("div", { class: "row-flex" }, h("h4", { class: "grow" }, `מתחרים${cmp && cmp.competitors.length ? ` (${cmp.competitors.length})` : ""}`), add, hunt);
  if (!cmp || !cmp.competitors.length) return h("div", { class: "block" }, head, h("div", { class: "card empty" }, icon("eye"), h("b", {}, "עוד אין מתחרים מקושרים"), h("p", { class: "small" }, "חוקר המתחרים מחפש בישראל ובעולם, שומר כל מתחרה עם המחירים וההצעות שלו, ובודק אותו כל שבוע.")));
  const cell = (v) => (v === "yes" || v === "free" || v === "interactive" ? h("span", { class: "pill good" }, label(v)) : v === "no" || v === "none" ? h("span", { class: "pill bad" }, v === "none" ? "אין" : label(v)) : v && v !== "unknown" ? h("span", { dir: "auto" }, label(v)) : h("span", { class: "faint" }, "?"));
  const rows = [cmp.ours, ...cmp.competitors];
  const flags = FLAG_FIELDS.filter(([k]) => cmp.competitors.some((r) => r[k] && r[k] !== "unknown")); // a column of question marks says nothing
  const m = cmp.market;
  const marketCard = m ? h("div", { class: `card pad market s${m.score}` },
    h("div", { class: "row-flex" }, h("span", { class: `market-score s${m.score}` }, compWord(m.score)), h("div", { class: "grow" }, h("b", {}, m.label), h("div", { class: "xs muted" }, "נוחה: יש ביקוש מוכח ומעט מוכרים. קשה: אין הוכחה שקונים, או שוק צפוף עם מלחמת מחירים. מתעדכן אחרי כל בדיקה.")),
      m.market_orders != null ? h("div", { class: "kpi" }, h("div", { class: "k" }, "הזמנות בחודש אצל המתחרים הישירים (הערכה)"), h("div", { class: "v" }, m.market_orders ? `כ-${fmt(m.market_orders)}` : "לא זוהו")) : null),
    h("ul", { class: "plain small" }, m.why.map((x) => h("li", {}, x)))) : null;
  const table = h("div", { class: "tbl" }, h("table", {},
    h("thead", {}, h("tr", {}, ["", "מחיר", "משלוח חינם מעל", ...flags.map(([, l]) => l), "מודעות", "הזמנות בחודש (הערכה)", "נבדק"].map((x) => h("th", {}, x)))),
    h("tbody", {}, rows.map((r) => h("tr", { class: r.us ? "us" : "" },
      h("td", {}, r.us ? h("b", {}, "אנחנו") : h("a", { href: `#competitor/${r.id}`, onclick: (e) => { e.preventDefault(); openRecordById("competitor", r.id); } }, r.name), r.us ? null : h("div", { class: "xs faint" }, [label(r.market), r.threat ? `איום ${levelWord(r.threat)}` : null].filter(Boolean).join(" · "))),
      h("td", { class: "num" }, r.us ? money(r.price_min) : range(r.price_min, r.price_max)),
      h("td", { class: "num" }, r.free_shipping_over != null ? money(r.free_shipping_over) : h("span", { class: "faint" }, "?")),
      ...flags.map(([k]) => h("td", {}, r.us && k === "size_exchange" && r.size_exchange ? h("span", { class: "small", dir: "auto" }, String(r.size_exchange).slice(0, 40)) : cell(r[k]))),
      h("td", { class: "num" }, r.us ? "" : r.ads_active != null ? `${fmt(r.ads_active)}${r.ads_longest_days != null ? ` · ותיקה ${fmt(r.ads_longest_days)} ימים` : r.ads_since ? ` · מ-${shortDate(r.ads_since)}` : ""}` : h("span", { class: "faint" }, "?")),
      h("td", { class: "num" }, r.us ? "" : r.est_orders_month != null ? (r.est_orders_month ? `כ-${fmt(r.est_orders_month)}` : "לא זוהו") : h("span", { class: "faint" }, "?")),
      h("td", { class: "xs" }, r.us ? "" : r.last_checked ? ago(r.last_checked) : h("span", { class: "faint" }, "עוד לא")))))));
  return h("div", { class: "block" }, head, marketCard,
    cmp.insights.length ? h("div", { class: "banner info" }, icon("bulb"), h("ul", { class: "plain" }, cmp.insights.map((x) => h("li", {}, x)))) : null, table, h("p", { class: "xs faint" }, "סימן שאלה: עוד לא ידוע."));
}
async function competitorView(c, shown, ctx) {
  ["url", "market", "kind", "threat", "price_min", "price_median", "price_max", "focus_count", "products_count", "platform", "last_checked", "check_status", "changes", "history", "ad_library_url", ...FLAG_FIELDS.map(([k]) => k), "free_shipping_over"].forEach((k) => shown.add(k));
  const out = [];
  if (/חסום|לא נמצא/.test(c.check_status || "")) out.push(h("div", { class: "banner" }, icon("alert"), h("p", {}, c.check_status)));
  const site = c.url ? h("a", { class: "btn sm", href: c.url, target: "_blank", rel: "noopener noreferrer" }, icon("ext", "sm"), "לאתר") : null;
  const ads = c.ad_library_url ? h("a", { class: "btn sm", href: c.ad_library_url, target: "_blank", rel: "noopener noreferrer" }, icon("mega", "sm"), "ספריית המודעות") : null;
  const checkBtn = c.url ? h("button", { class: "btn sm primary", onclick: (e) => checkCompetitor(c.id, e.currentTarget, ctx && ctx.refresh) }, icon("refresh", "sm"), "לבדוק עכשיו") : null;
  out.push(h("div", { class: "row-flex" }, checkBtn, site, ads));
  const k = (t, v) => h("div", { class: "kpi" }, h("div", { class: "k" }, t), h("div", { class: "v" }, v));
  out.push(h("div", { class: "kpis" },
    k("מחירים של מוצרים כמו שלנו", range(c.price_min, c.price_max)),
    k("מחיר אמצעי", c.price_median != null ? money(c.price_median) : "–"),
    k("מוצרים כמו שלנו", c.products_count != null ? `${fmt(c.focus_count ?? 0)} מתוך ${fmt(c.products_count)}` : "–"),
    k("איום עלינו", levelWord(c.threat))));
  out.push(h("div", { class: "row-flex wrap" }, FLAG_FIELDS.map(([f, l]) => h("span", { class: `tag ${c[f] === "yes" || c[f] === "free" || c[f] === "interactive" ? "good" : ""}` }, `${l}: ${label(c[f] || "unknown")}`)),
    c.free_shipping_over != null ? h("span", { class: "tag" }, `משלוח חינם מעל ${money(c.free_shipping_over)}`) : null));
  ["visits_checked", "ads_active", "ads_since", "ads_formats", "ads_angles", "ads_longest_days", "ads_new_30d", "ads_checked", "ads_history", "intel_status", "fb_page", "traffic_visits", "traffic_source", "traffic_rank", "followers", "est_orders_month", "est_revenue_month", "sales_signals", "reviews_count", "store_reviews"].forEach((f) => shown.add(f));
  const intelK = [
    k("הזמנות בחודש (הערכה)", c.est_orders_month != null ? (c.est_orders_month ? `כ-${fmt(c.est_orders_month)}` : "לא זוהו") : "–"),
    k("הכנסות בחודש (הערכה)", c.est_revenue_month ? `כ-${nis(c.est_revenue_month)}` : "–"),
    k("מודעות פעילות", c.ads_active != null ? fmt(c.ads_active) : "–"),
    k("המודעה הוותיקה באוויר", c.ads_longest_days != null ? `${fmt(c.ads_longest_days)} ימים` : "–"),
    k("מודעות חדשות החודש", c.ads_new_30d != null ? fmt(c.ads_new_30d) : "–"),
    k("ביקורות על מוצרים כמו שלנו", c.reviews_count != null ? fmt(c.reviews_count) : "–"),
    k("ביקורות על החנות", c.store_reviews != null ? fmt(c.store_reviews) : "–"),
    k("ביקורים בחודש", c.traffic_visits != null ? fmt(c.traffic_visits) : "–"),
    k("מקום בעולם לפי ביקורים", c.traffic_rank || "–"),
  ];
  out.push(h("div", { class: "block" }, h("h4", {}, "מכירות, מודעות וביקורים"), h("div", { class: "kpis" }, intelK),
    c.sales_signals ? h("div", { class: "card" }, md(c.sales_signals)) : null,
    c.ads_formats || c.ads_angles ? h("p", { class: "small" }, [c.ads_formats ? `פורמטים: ${c.ads_formats}` : null, c.ads_angles ? `סוגי פתיחה: ${c.ads_angles}` : null].filter(Boolean).join(" · ")) : null,
    h("p", { class: "xs faint" }, [c.intel_status || (c.ads_checked ? `מודעות נבדקו ${ago(c.ads_checked)}` : "המודעות עוד לא נבדקו"), c.traffic_source ? `ביקורים: ${c.traffic_source}` : null, c.followers != null ? `${fmt(c.followers)} עוקבים` : null].filter(Boolean).join(" · "))));
  if (c.changes) out.push(h("div", { class: "block" }, h("h4", {}, `מה השתנה${c.last_checked ? ` · ${ago(c.last_checked)}` : ""}`), h("div", { class: "card" }, md(c.changes)), c.check_status ? h("p", { class: "xs faint" }, c.check_status) : null));
  const hist = Array.isArray(c.history) ? c.history : [];
  if (hist.length > 1) out.push(h("div", { class: "block" }, h("h4", {}, "היסטוריה"), h("div", { class: "tbl" }, h("table", {},
    h("thead", {}, h("tr", {}, ["תאריך", "מוצרים באתר", "כמו שלנו", "הזול", "האמצעי", "היקר", "חדשים", "שינויי מחיר"].map((x) => h("th", {}, x)))),
    h("tbody", {}, hist.map((e) => h("tr", {}, [shortDate(e.at), fmt(e.total), fmt(e.focus), money(e.min), money(e.median), money(e.max), fmt(e.new), fmt(e.moves)].map((x) => h("td", { class: "num" }, x)))))))));
  return out;
}

// ---------- the plan, phase by phase ----------
function phaseProgress(p) {
  const t = p.tasks;
  return h("div", { class: "phase-progress" }, h("progress", { max: String(Math.max(1, t.total)), value: String(t.done), "aria-label": `${t.done} מתוך ${t.total} משימות` }),
    h("span", { class: "xs muted" }, `${t.done} מתוך ${t.total} משימות${t.late ? ` · ${t.late} באיחור` : ""}${t.waiting ? ` · ${t.waiting} ממתינות` : ""}`));
}
const dRange = (p) => `${new Date(p.start).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" })} עד ${new Date(p.end).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" })}`;
function phaseCard(p, open) {
  const agents = p.agents.map((a) => h("span", { class: `tag ${a.installed ? (a.last_status === "failed" ? "bad" : "") : "faint"}`, title: a.installed ? `${label(a.schedule)}${a.last_run ? ` · ריצה אחרונה ${ago(a.last_run)}` : ""}` : "לא מותקן" }, icon("bot", "sm"), a.name, a.installed ? (a.last_run ? h("span", { class: "faint" }, ` · ${ago(a.last_run)}`) : h("span", { class: "faint" }, " · עוד לא רץ")) : h("span", { class: "faint" }, " · לא מותקן")));
  const body = h("div", { class: "card-body stack" },
    h("p", { dir: "auto" }, p.goal),
    phaseProgress(p),
    h("div", { class: "phase-cols" },
      h("div", { class: "phase-col auto" }, h("h4", {}, icon("bot", "sm"), "רץ לבד"), h("ul", { class: "plain" }, p.auto.map((x) => h("li", {}, x))), h("div", { class: "row-flex wrap" }, agents)),
      h("div", { class: "phase-col you" }, h("h4", {}, icon("user", "sm"), "עליך"), h("ul", { class: "plain" }, p.owner.map((x) => h("li", {}, x))),
        p.waiting_on_you.length ? h("div", { class: "stack" }, h("div", { class: "xs muted" }, "מוכן לך עכשיו:"), p.waiting_on_you.map((a) => h("a", { class: "small", href: `#action/${a.id}`, onclick: (e) => { e.preventDefault(); openRecordById("action", a.id); } }, `${human(a.title)}${a.minutes ? ` (${a.minutes} דק׳)` : ""}`))) : null)),
    p.open.length ? h("details", { open: open && p.status !== "done" ? "" : null }, h("summary", {}, `משימות פתוחות (${p.open.length})`), h("div", { class: "stack" }, p.open.map((t) => taskLine(t, () => route({ quiet: true }))))) : null,
    p.milestone ? h("p", { class: "small muted", dir: "auto" }, h("b", {}, "קריטריון לסיום: "), h("a", { href: `#task/${p.milestone.id}`, onclick: (e) => { e.preventDefault(); openRecordById("task", p.milestone.id); } }, human(p.milestone.title)), p.milestone.notes ? ` · ${String(p.milestone.notes).split("\n")[0].replace(/^קריטריון:\s*/, "")}` : "") : null);
  return h("div", { class: `card phase ${p.status}`, id: `phase-${p.key}` },
    h("div", { class: "card-head" }, h("span", { class: "phase-n" }, String(p.n)), h("div", { class: "grow" }, h("h3", {}, p.name), h("div", { class: "xs muted" }, dRange(p))), pill(p.status)),
    body);
}
async function viewPhases() {
  const d = await get("phases");
  const strip = h("div", { class: "phase-strip", role: "list" }, d.phases.map((p) => h("button", { class: `phase-chip ${p.status}`, role: "listitem", onclick: () => document.getElementById(`phase-${p.key}`).scrollIntoView({ behavior: "smooth", block: "start" }) },
    h("span", { class: "phase-n" }, String(p.n)), h("span", { class: "grow" }, h("b", {}, p.name), h("span", { class: "xs" }, dRange(p))))));
  const cur = d.phases.filter((p) => d.current.includes(p.key));
  const sub = cur.length ? `עכשיו: ${cur.map((p) => p.name).join(" · ")}` : "";
  const order = (p) => (["late", "at_risk", "now"].includes(p.status) ? 0 : p.status === "next" ? 1 : 2);
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "השלבים"), h("div", { class: "sub" }, sub)),
      h("button", { class: "btn sm", onclick: () => openAssistant({ prompt: "מה הכי חשוב לקדם השבוע כדי לסיים את השלבים הנוכחיים בזמן?", ctx: { view: "phases" } }) }, icon("spark", "sm"), "מה לקדם השבוע?")),
    h("div", { class: "banner info" }, icon("info"), h("p", {}, "כל שלב: מה המטרה, מתי, מה רץ לבד (הסוכנים והשעון) ומה מחכה לך. הסטטוס מחושב מהמשימות, מאבן הדרך ומהתאריכים.")),
    strip,
    h("div", { class: "stack-lg" }, d.phases.slice().sort((a, b) => order(a) - order(b) || a.n - b.n).map((p) => phaseCard(p, order(p) === 0))),
  ];
}
async function homePhase() {
  const d = await get("phases").catch(() => null);
  if (!d) return null;
  const cur = d.phases.filter((p) => d.current.includes(p.key));
  const next = d.phases.find((p) => p.key === d.next);
  const el = h("div", { class: "card" }, h("div", { class: "card-head" }, h("span", { class: "avatar" }, icon("flag")), h("h3", {}, "איפה אנחנו בתוכנית"), h("a", { class: "small", href: "#phases" }, "כל השלבים")),
    h("div", { class: "card-body stack" }, cur.map((p) => h("a", { class: "phase-mini", href: "#phases" }, h("div", { class: "row-flex" }, h("span", { class: "phase-n" }, String(p.n)), h("b", { class: "grow" }, p.name), pill(p.status)), phaseProgress(p))),
      next ? h("p", { class: "xs muted" }, `הבא: ${next.name} (${dRange(next)})`) : null));
  return { el, cur };
}

async function viewInbox() {
  CURRENT = { view: "inbox" };
  const r = await get("notifs");
  PULSE.unread = r.unread; paintBadges();
  let filter = sessionStorage.getItem("f:inbox") || "";
  const items = r.items;
  const list = h("div", { class: "inbox" });
  const chips = h("div", { class: "chips", role: "tablist" });
  const open = async (x, el) => {
    if (!x.read) { x.read = true; el.classList.remove("unread"); post({ op: "notif_read", ids: [x.id] }).then((q) => { PULSE.unread = q.unread; paintBadges(); }).catch(() => {}); }
    const hash = (x.url || "").replace(/^\//, "");
    if (hash.startsWith("#") && hash !== location.hash) location.hash = hash.slice(1);
  };
  const row = (x) => {
    const el = h("a", { class: `notif k-${x.kind} ${x.read ? "" : "unread"}`, href: (x.url || "#inbox").replace(/^\//, ""), onclick: (e) => { e.preventDefault(); open(x, el); } },
      h("span", { class: "avatar" }, icon(KIND_ICON[x.kind] || "bell")),
      h("div", { class: "grow" }, h("div", { class: "row-flex top" }, h("b", { dir: "auto", class: "grow" }, human(x.title)), h("span", { class: "xs faint when" }, ago(x.at))),
        x.body ? h("div", { class: "small muted body", dir: "auto" }, human(x.body)) : null,
        h("div", { class: "xs faint" }, KIND_SHORT[x.kind] || "")),
      h("span", { class: "dot", "aria-label": x.read ? "" : "לא נקרא" }));
    // Swipe sideways to mark read / unread.
    swipeRow(el, () => { x.read = !x.read; el.classList.toggle("unread", !x.read); post({ op: "notif_read", ids: [x.id], read: x.read }).then((q) => { PULSE.unread = q.unread; paintBadges(); draw(); }).catch(() => {}); }, x.read ? "לא נקרא" : "נקרא");
    return el;
  };
  const draw = () => {
    const kinds = [...new Set(items.map((x) => x.kind))];
    const unreadN = items.filter((x) => !x.read).length;
    const chip = (val, text, n) => h("button", { class: `chip ${filter === val ? "on" : ""}`, role: "tab", "aria-selected": filter === val ? "true" : "false", onclick: () => { filter = val; sessionStorage.setItem("f:inbox", val); draw(); } }, text, n != null ? h("span", { class: "n" }, n) : null);
    chips.replaceChildren(chip("", "הכל", items.length), chip("unread", "לא נקראו", unreadN), ...kinds.map((k) => chip(k, KIND_SHORT[k] || k, items.filter((x) => x.kind === k).length)));
    const rows = items.filter((x) => !filter || (filter === "unread" ? !x.read : x.kind === filter));
    const out = [];
    let g = null;
    for (const x of rows) { const d = dayGroup(x.at); if (d !== g) { g = d; out.push(h("div", { class: "grp" }, d)); } out.push(row(x)); }
    list.replaceChildren(...(out.length ? out : [h("div", { class: "card empty good" }, icon("bell"), h("b", {}, filter === "unread" ? "קראת הכל" : "אין התראות עדיין"), h("span", { class: "small" }, "כאן יופיעו אישורים, תשובות מספקים, הזמנות, תקלות ותוצאות של סוכנים."))]));
  };
  draw();
  const st = await pushState().catch(() => ({ supported: false }));
  const nudge = st.supported && st.permission === "default" ? h("div", { class: "banner info" }, icon("bell"), h("div", { class: "grow" }, h("p", {}, "רוצה לקבל את אלה גם כהתראה בטלפון?"), h("button", { class: "btn primary sm mt", onclick: async () => { try { if (await enablePush()) { toast("ההתראות הופעלו"); route({ quiet: true }); } } catch (x) { toast(x.message, { bad: true }); } } }, "הפעלה")))
    : !st.supported && isIOS() && !isStandalone() ? h("div", { class: "banner info" }, icon("phone"), h("p", {}, "להתראות באייפון: שיתוף ← \"הוספה למסך הבית\", ופותחים את Store HQ משם.")) : null;
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "התראות"), h("div", { class: "sub" }, r.unread ? `${r.unread} לא נקראו` : "הכל נקרא")),
      r.unread ? h("button", { class: "btn sm", onclick: async () => { await post({ op: "notif_read", all: true }); haptic(); route({ quiet: true }); pulse(); } }, icon("check", "sm"), "לסמן הכל כנקרא") : null,
      h("button", { class: "btn ghost icon", "aria-label": "הגדרות התראות", title: "הגדרות התראות", onclick: () => notifPrefsSheet() }, icon("gear"))),
    nudge, h("div", { class: "toolbar" }, chips), list,
    items.some((x) => x.read) ? h("button", { class: "link-btn small center", onclick: async () => { await post({ op: "notif_clear" }); route({ quiet: true }); } }, "לנקות את מה שנקרא") : null,
  ];
}
// Swipe a row sideways for its quick action (with a label under it), like a phone's mail app.
function swipeRow(el, action, text) {
  let x0 = null, y0 = 0, dx = 0, locked = null;
  el.classList.add("swipe");
  el.append(h("span", { class: "swipe-label s", "aria-hidden": "true" }, text), h("span", { class: "swipe-label e", "aria-hidden": "true" }, text));
  el.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = null; }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (x0 == null) return;
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (locked == null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) locked = Math.abs(mx) > Math.abs(my) ? "x" : "y";
    if (locked !== "x") return;
    dx = mx; el.style.transform = `translateX(${dx}px)`; el.classList.toggle("armed", Math.abs(dx) > 90);
  }, { passive: true });
  const end = (e) => {
    if (x0 == null) return;
    const fire = locked === "x" && Math.abs(dx) > 90;
    el.style.transform = ""; el.classList.remove("armed"); x0 = null;
    if (locked === "x" && Math.abs(dx) > 8) { el.addEventListener("click", (c) => { c.preventDefault(); c.stopImmediatePropagation(); }, { capture: true, once: true }); }
    if (fire) { haptic(10); action(); }
  };
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
}
// What reaches me and how: per kind (in the app / on the phone), quiet hours, this device.
async function notifPrefsSheet() {
  const r = await get("notif_prefs");
  const p = r.prefs;
  const save = async (patch) => { try { await post({ op: "notif_prefs", ...patch }); } catch (e) { toast(e.message, { bad: true }); } };
  const sw = (on, label, fn) => { const b = h("button", { class: `switch ${on ? "on" : ""}`, role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label, onclick: () => { const v = b.getAttribute("aria-checked") !== "true"; b.classList.toggle("on", v); b.setAttribute("aria-checked", v ? "true" : "false"); haptic(5); fn(v); } }); return b; };
  const kinds = Object.entries(r.kinds).filter(([k, d]) => !d.admins || ME.admin);
  const rows = kinds.map(([k, d]) => h("div", { class: "pref-row" },
    h("span", { class: "avatar" }, icon(KIND_ICON[k] || "bell")),
    h("div", { class: "grow" }, h("b", {}, d.label), h("div", { class: "xs muted" }, d.note)),
    h("label", { class: "pref-sw" }, h("span", { class: "xs" }, "באפליקציה"), sw(p.kinds[k].inapp, `${d.label} באפליקציה`, (v) => save({ kinds: { [k]: { inapp: v } } }))),
    h("label", { class: "pref-sw" }, h("span", { class: "xs" }, "בטלפון"), sw(p.kinds[k].push, `${d.label} בטלפון`, (v) => save({ kinds: { [k]: { push: v } } })))));
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const sel = (val, key) => h("select", { "aria-label": key === "from" ? "משעה" : "עד שעה", onchange: (e) => save({ quiet: { [key]: Number(e.target.value) } }) }, hours.map((x) => h("option", { value: String(x), selected: x === val }, `${String(x).padStart(2, "0")}:00`)));
  const quiet = h("div", { class: "card pad stack" }, h("div", { class: "row-flex" }, h("div", { class: "grow" }, h("b", {}, "שעות שקט"), h("div", { class: "xs muted" }, "בשעות האלה הטלפון לא מצלצל. הכל עדיין נכנס למרכז ההתראות.")), sw(p.quiet.on, "שעות שקט", (v) => save({ quiet: { on: v } }))),
    h("div", { class: "row-flex small" }, "מ-", sel(p.quiet.from, "from"), "עד", sel(p.quiet.to, "to"), h("span", { class: "faint" }, "(שעון ישראל)")));
  sheet({ kicker: [icon("bell", "sm"), "התראות"], title: "מה יגיע אליי ומתי", cls: "prefs",
    body: h("div", { class: "stack-lg" }, h("div", { class: "card" }, h("div", { class: "card-body stack prefs-list" }, rows)), quiet, deviceBox(),
      h("p", { class: "xs muted" }, `${r.devices.length ? `${r.devices.length} מכשירים שלך מקבלים התראות.` : "אף מכשיר שלך עוד לא מקבל התראות."} באייפון ההתראות מגיעות רק לאפליקציה שעל מסך הבית.`)) });
}

// ---------- the team (admins) ----------
const ROLE_NOTE = { admin: "כל ההרשאות, כמו הבעלים: אישורים, מחיקה, סוכנים, חיבורי Claude וניהול משתמשים.", member: "עבודה בכל המסכים, עם העוזר ועם Claude. בלי החלטה על אישורים, בלי מחיקה, בלי התקנת סוכנים ובלי ניהול משתמשים." };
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
async function refreshMe() { SCHEMA = await get("schema"); ME = SCHEMA.me; phaseLabels(); }
function phaseLabels() { for (const p of SCHEMA.phases || []) LABELS[p.key] = `${p.n}. ${p.name}`; }
async function viewUsers() {
  if (!ME.admin) return h("div", { class: "card empty" }, icon("info"), h("b", {}, "רק מנהלים רואים את המסך הזה"));
  const { users } = await get("users");
  const status = (u) => (u.owner ? pill("approved", "בעלים") : u.has_password ? pill("approved", "פעיל") : u.invite_open ? pill("pending", "הוזמן, עוד לא נכנס") : pill("pending", "עוד לא הוזמן"));
  const row = (u) => h("div", { class: "card user-row" },
    h("div", { class: "avatar" }, firstName(u.name).slice(0, 1)),
    h("div", { class: "grow" },
      h("div", { class: "row-flex" }, h("b", { dir: "auto" }, u.name), u.id === ME.id ? h("span", { class: "tag" }, "זה החשבון שלך") : null, u.owner ? null : status(u)),
      h("div", { class: "xs muted" }, u.owner ? "בעלים · מנהל" : SCHEMA.roles[u.role], u.email ? [" · ", h("span", { class: "ltr" }, u.email)] : null, u.last_seen ? ` · נראה ${ago(u.last_seen)}` : u.owner ? "" : " · עוד לא נכנס")),
    h("div", { class: "row-flex" },
      h("button", { class: "btn sm", onclick: () => userSheet(u) }, icon("edit", "sm"), "עריכה"),
      u.owner ? null : h("button", { class: "btn sm", title: "קישור חדש לבחירת סיסמה", onclick: async () => { if (u.has_password && !(await confirmDialog("קישור כניסה חדש?", `דרך הקישור בוחרים סיסמה חדשה ל${u.name}. עד אז הסיסמה הנוכחית עדיין עובדת.`, "יצירת קישור"))) return; try { const r = await post({ op: "user_reinvite", id: u.id }); route(); linkSheet(r.user, r.link, false); } catch (x) { toast(x.message, { bad: true }); } } }, icon("link", "sm"), u.has_password ? "איפוס סיסמה" : "קישור הזמנה"),
      u.owner || u.id === ME.id ? null : h("button", { class: "btn sm ghost danger", "aria-label": `הסרת ${u.name}`, onclick: async () => { if (!(await confirmDialog(`להסיר את ${u.name}?`, "הכניסה וחיבורי Claude נסגרים מיד. כל מה שנעשה במערכת נשאר.", "הסרה", true))) return; try { await post({ op: "user_remove", id: u.id }); toast(`${u.name} כבר לא ברשימה`); route(); } catch (x) { toast(x.message, { bad: true }); } } }, icon("trash", "sm"))));
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "משתמשים"), h("div", { class: "sub" }, `${users.length} אנשים · ${users.filter((u) => u.owner || u.role === "admin").length} מנהלים`)),
      h("button", { class: "btn primary", onclick: () => userSheet(null) }, icon("plus", "sm"), "הוספת משתמש")),
    h("div", { class: "stack" }, users.map(row)),
    h("div", { class: "card pad stack" }, h("b", {}, "איך מצטרפים"), h("ol", { class: "small" },
      h("li", {}, "מוסיפים משתמש ובוחרים תפקיד."),
      h("li", {}, "שולחים את הקישור שנוצר (וואטסאפ, מייל)."),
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
// The backup for research without a quota: a small program on the owner's computer (public/collector/).
async function collectorBox() {
  const c = await get("collector", {}).catch(() => null);
  if (!c) return null;
  const out = h("div", { class: "stack" });
  const make = h("button", { class: "btn sm", onclick: async () => {
    try {
      const r = await post({ op: "collector_pair" });
      out.replaceChildren(h("p", { class: "small" }, `פותחים Terminal ב-Mac, מדביקים ולוחצים Enter. הפקודה טובה ל-${r.minutes} דקות ולפעם אחת.`),
        h("div", { class: "copyline" }, h("code", {}, r.command), h("button", { class: "btn sm", onclick: () => copyText(r.command, "הפקודה") }, "העתקה")));
    } catch (e) { toast(e.message, { bad: true }); }
  } }, c.connected ? "חיבור מחדש" : "חיבור המחשב הזה");
  return h("div", { class: "card" }, h("div", { class: "card-head" }, icon("chart"), h("h3", {}, "אוסף מחקר במחשב שלך"), c.connected ? h("span", { class: `tag ${c.alive ? "good" : ""}` }, c.alive ? "מחובר" : "לא נראה כמה ימים") : null), h("div", { class: "card-body stack" },
    h("p", { class: "small" }, "כשהקרדיט של Apify נגמר, המחשב קורא את Google Trends ואת ספריית המודעות של Meta בחלון Chrome נפרד שלא מחובר לשום חשבון. בלי מכסה, כל עוד המחשב דלוק."),
    c.connected ? h("p", { class: "small muted" }, `${c.name} · נראה לאחרונה ${ago(c.seen)}`) : null,
    h("div", { class: "row-flex" }, make, c.connected ? h("button", { class: "btn sm danger", onclick: async () => { if (!(await confirmDialog("לנתק את האוסף?", "המחשב לא יוכל לשלוח נתונים עד שתחבר אותו מחדש.", "לנתק", true))) return; await post({ op: "collector_off" }); route(); } }, "ניתוק") : null),
    out));
}
async function viewSettings() {
  const collector = ME.admin ? await collectorBox() : null;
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
      collector,
      h("div", { class: "card" }, h("div", { class: "card-head" }, icon("link"), h("h3", {}, "שירותים")), h("div", { class: "card-body" }, h("ul", { class: "svc" },
        st(i.store, "מסד נתונים", "שומר את כל הרשומות. לחיבור: Upstash מתוך Vercel Marketplace."),
        st(i.anthropic, "Claude לסוכנים ולעוזר", "מפעיל את העוזר ואת הסוכנים. לחיבור: מפתח ANTHROPIC_API_KEY ב-Vercel."),
        st(i.apify, "Apify למחקר", "אוסף נתוני Google Trends, Meta ו-TikTok. בלי זה המחקר עובר לגיבוי. לחיבור: מפתח APIFY_TOKEN ב-Vercel."),
        st(i.shopify_app, "Shopify (אפליקציית Store HQ)", "מעביר מוצרים ודפים לחנות. הצעדים לחיבור: בדף המותג ← \"מה צריך כדי לפתוח חנות\"."),
        st(i.shopify_webhooks, "עדכון הזמנות מ-Shopify", "מתחבר לבד כשחנות מתחברת."),
        st(i.cron_secret, "השעון של הסוכנים", "מפעיל את הבדיקות הקבועות. לחיבור: סוד CRON_SECRET ב-Vercel.")))),
      h("div", { class: "card" }, h("div", { class: "card-head" }, icon("target"), h("h3", {}, `מודל ניקוד המוצרים · גרסה ${w.version || 1}`)), h("div", { class: "card-body stack" },
        h("div", { class: "crit" }, Object.entries(w.values).sort((a, b) => b[1] - a[1]).map(([k, v]) => h("div", { class: "crit-row" }, h("div", {}, critName(k)), h("div", { class: "pips" }, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h("i", { class: n <= Math.round(v * 20) ? "on" : "" }))), h("span", { class: "n" }, `${Math.round(v * 100)}%`)))),
        h("p", { class: "small muted" }, "המשקלות מתעדכנים לפי תוצאות אמיתיות: קריטריון שמפריד בין מוצרים מנצחים למפסידים מקבל משקל גדול יותר. צריך לפחות 5 מוצרים שהוכרעו."),
        h("div", { class: "row-flex" }, h("button", { class: "btn sm", onclick: async () => { try { const r = await tool("recalibrate_scoring", {}); out.textContent = r.changed ? `עודכן לגרסה ${r.version}.` : r.reason; } catch (e) { out.textContent = e.message; } } }, "כיול מחדש עכשיו")), out,
        (w.history || []).length ? h("details", {}, h("summary", {}, "היסטוריית שינויים"), h("pre", {}, JSON.stringify(w.history, null, 2))) : null)),
      i.shopify ? h("div", { class: "card pad" }, h("button", { class: "btn", onclick: async (e) => { e.currentTarget.disabled = true; try { const r = await tool("sync_shopify_orders", {}); toast(`סונכרנו ${r.created || 0} חדשות, ${r.updated || 0} עודכנו`); } catch (x) { toast(x.message, { bad: true }); } route(); } }, "סנכרון הזמנות מ-Shopify")) : null),
  ];
}

// ---------- router ----------
// route({ quiet }): quiet keeps the current screen while the new one loads (a refresh after a change, pull to refresh,
// fresh data arriving), so nothing jumps; otherwise a skeleton shows at once.
let ROUTING = 0;
// ---------- research hub ----------
// Every research source in one place, each a button; a run becomes a research record (RS-) that also shows on the
// product's and the problem's pages. Our own sources answer in seconds, Apify runs take a minute or three; the others wait for a check in the owner's browser.
const SRC_ICON = { trends: "chart", amazon_reviews: "thumb", suggest: "search", tiktok_ads: "play", tiktok_trends: "up", tiktok_videos: "play", meta_ads: "eye", traffic: "users", minea: "search", kalodata: "wallet" };
async function viewResearch() {
  const d = await tool("research_sources", {});
  const chief = d.chief && d.chief.installed ? d.chief : null;
  const running = d.recent.filter((r) => r.status === "running");
  if (running.length) setTimeout(async () => {
    if ($root.dataset.view !== "research") return;
    const res = await Promise.all(running.map((r) => tool("research_poll", { id: r.id }).catch(() => null)));
    if (res.some((x) => x && x.status !== "running")) toast("מחקר הסתיים");
    if ($root.dataset.view === "research") route({ quiet: true });
  }, 9000);
  const lastLine = (l) => (l ? h("a", { class: "xs", href: `#research/${l.id}`, onclick: (e) => { e.preventDefault(); openRecordById("research", l.id); } }, l.status === "running" ? "רץ עכשיו…" : human(l.headline || l.title), h("span", { class: "faint" }, ` · ${ago(l.created)}`)) : h("span", { class: "xs faint" }, "עוד לא הורץ"));
  const card = (x, manual) => h("div", { class: "card src-card" },
    h("div", { class: "row-flex" }, h("span", { class: "avatar" }, icon(SRC_ICON[x.key] || "search")), h("div", { class: "grow" }, h("b", {}, x.name), h("div", { class: "xs muted" }, x.area))),
    h("p", { class: "small" }, x.gives),
    lastLine(x.last),
    !manual && chief ? h("span", { class: "xs faint" }, x.cost) : null,
    h("div", { class: "row-flex" }, !manual && chief ? h("span", { class: "grow" }) : h("span", { class: "xs faint grow" }, manual ? "דרך הדפדפן שלך" : x.cost),
      !manual && chief ? h("button", { class: "btn sm ghost", disabled: !x.on ? "true" : null, title: "להקליד קלט בעצמך", onclick: () => researchSheet(x, {}, manual) }, "ידני") : null,
      !manual && chief
        ? h("button", { class: "btn sm primary", disabled: !x.on ? "true" : null, onclick: (e) => runChief(chief, `מחקר ממוקד: הרץ עכשיו את המקור ${x.key} (${x.name}). בחר בעצמך את הקלט הכי שימושי לפי research_ideas (פערים, מה כבר רץ) והאינטרנט, קשר למוצר או לבעיה, ובסוף כתוב בשתי שורות מה בחרת ולמה ומה יצא.`, e.currentTarget) }, icon("spark", "sm"), "המנהל יבחר ויריץ")
        : h("button", { class: `btn sm ${manual ? "" : "primary"}`, disabled: !manual && !x.on ? "true" : null, onclick: () => researchSheet(x, {}, manual) }, icon(manual ? "send" : "play", "sm"), manual ? "להכין בדיקה" : "להריץ")));
  const recent = d.recent.length ? h("div", { class: "rows" }, d.recent.map((r) => h("a", { class: "rec-row", href: `#research/${r.id}`, onclick: (e) => { e.preventDefault(); openRecordById("research", r.id); } },
    h("span", { class: "avatar" }, icon(SRC_ICON[r.source] || "search")),
    h("div", { class: "main" }, h("div", { class: "title", dir: "auto" }, human(r.title)), h("div", { class: "meta" }, pill(r.status === "running" ? "running" : r.status), r.headline ? h("span", { dir: "auto" }, human(r.headline)) : null, r.product ? h("span", { class: "tag", dir: "auto" }, clip(nameOf(r.product), 40)) : null, h("span", { class: "faint" }, ago(r.created))))))) : h("div", { class: "card empty" }, icon("chart"), h("b", {}, "עוד אין הרצות"), "המנהל הראשי בוחר ומריץ לבד, או לוחצים על מקור למעלה.");
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "מחקר ונתונים"), h("div", { class: "sub" }, "כל כלי המחקר במקום אחד. כל הרצה נשמרת, מסוכמת בעברית ומופיעה גם בדף המוצר.")),
      h("button", { class: "btn sm", onclick: () => openAssistant({ prompt: "איזה מחקר הכי כדאי להריץ עכשיו למוצר המוביל, ולמה? תציע מקור וקלט מדויק.", ctx: { view: "research" } }) }, icon("spark", "sm"), "מה להריץ?")),
    d.claude ? null : h("div", { class: "banner info" }, icon("info"), h("p", {}, "בלי מפתח Claude הסיכום של Amazon מראה כמה מתלוננים על כל נושא, בלי פירוט במילים.")),
    chiefCard(d.chief),
    h("section", {}, h("div", { class: "section-title" }, h("h2", {}, "להריץ עכשיו")), h("div", { class: "src-grid" }, d.sources.map((x) => card(x, false)))),
    h("section", {}, h("div", { class: "section-title" }, h("h2", {}, "דרך הדפדפן שלך")), h("div", { class: "src-grid" }, d.manual.map((x) => card(x, true)))),
    h("section", {}, h("div", { class: "section-title" }, h("h2", {}, "הרצות אחרונות"), h("span", { class: "count zero" }, d.recent.length)), recent),
    h("section", {}, h("div", { class: "section-title" }, h("h2", {}, "רץ לבד, בלי ללחוץ")), h("div", { class: "card" }, h("div", { class: "card-body stack" }, d.auto.map((a) => h("a", { class: "row-flex", href: a.href }, icon("refresh", "sm"), h("b", { class: "small" }, a.name), h("span", { class: "xs muted grow" }, a.how)))))),
  ];
}
// The chief manager above the agents: it chooses research inputs itself and queues the other agents.
const CHIEF_ALL = "מחקר לפי הצורך: בדוק ב-research_ideas מה חסר ומה כבר רץ, בחר בעצמך עד 4 הרצות עם הקלט הכי שימושי (מילות מפתח בעברית, קישורי Amazon, דומיינים של מתחרים), הרץ, קשר למוצרים, והפעל סוכנים שצריכים לפעול על התוצאות. בסוף: מה הרצת, למה, ומה יצא.";
async function runChief(chief, note, btn) {
  if (!SCHEMA.integrations.anthropic) { toast("המנהל כבוי: חסר מפתח Claude API.", { bad: true }); return; }
  const old = btn ? [...btn.childNodes] : null;
  if (btn) { btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "המנהל בוחר ומריץ…"); }
  toast("המנהל הראשי התחיל. אפשר להמשיך לעבוד, התוצאות יופיעו כאן.");
  try {
    const run = await tool("run_agent", { agent: chief.id, note });
    if (run.skipped) toast(run.reason, { bad: true });
    else toast(run.status === "done" ? "המנהל הראשי סיים." : `המנהל הראשי: ${label(runStatus(run.status))}`, { action: { label: "מה הוא עשה", run: () => openRecordById("run", run.id) }, ms: 9000, bad: run.status === "failed" });
  } catch (e) { toast(e.message, { bad: true }); }
  if (btn) { btn.disabled = false; btn.replaceChildren(...old); }
  if ($root.dataset.view === "research") route({ quiet: true });
}
function chiefCard(c) {
  if (!c) return null;
  if (!c.installed) return h("div", { class: "card chief-card" }, h("div", { class: "card-body stack" },
    h("div", { class: "row-flex" }, h("span", { class: "avatar" }, icon("spark")), h("b", { class: "grow" }, "המנהל הראשי לא מותקן")),
    h("button", { class: "btn sm primary", onclick: async (e) => { e.currentTarget.disabled = true; await tool("install_agent", { template: "chief" }).catch((x) => toast(x.message, { bad: true })); route({ quiet: true }); } }, "להתקין")));
  const last = c.last;
  return h("div", { class: "card chief-card" }, h("div", { class: "card-body stack" },
    h("div", { class: "row-flex" }, h("span", { class: "avatar" }, icon("spark")),
      h("div", { class: "grow" }, h("b", {}, "המנהל הראשי"), h("div", { class: "xs muted" }, `בוחר לבד מילות מפתח, קישורים ומתחרים, מריץ מחקר ומפעיל את הסוכנים. ${c.enabled ? "כל בוקר ב-8:00, ובכל רגע מכאן." : "רץ רק כשלוחצים כאן."}`))),
    last ? h("a", { class: "chief-last small", href: `#run/${last.id}`, onclick: (e) => { e.preventDefault(); openRecordById("run", last.id); } },
      h("span", { class: "xs faint" }, `ריצה אחרונה · ${ago(last.at)} · ${label(runStatus(last.status))}`), h("span", { class: "clamp2", dir: "auto" }, human(last.summary || ""))) : h("span", { class: "xs faint" }, "עוד לא רץ."),
    (c.queue || []).length ? h("div", { class: "stack-sm" }, h("span", { class: "xs muted" }, "בתור לשעה הקרובה:"), h("div", { class: "chips wrap" }, c.queue.map((q) => h("span", { class: "tag", title: q.note, dir: "auto" }, q.name)))) : null,
    h("div", { class: "row-flex" }, h("span", { class: "grow" }),
      h("button", { class: "btn primary", onclick: (e) => runChief(c, CHIEF_ALL, e.currentTarget) }, icon("spark", "sm"), "שהמנהל יחליט ויריץ"))));
}
// Pick a source first (from a product or problem page), then the form.
async function researchPicker(ctx) {
  const d = await tool("research_sources", {});
  const m = sheet({ kicker: [icon("chart", "sm"), "מחקר ונתונים"], title: "איזה מחקר להריץ?", body: h("div", { class: "stack" },
    ...d.sources.map((x) => h("button", { class: "btn block src-pick", disabled: x.on ? null : "true", onclick: () => { m.close(true).then(() => researchSheet(x, ctx, false)); } }, icon(SRC_ICON[x.key], "sm"), h("span", { class: "grow" }, h("b", {}, x.name), h("span", { class: "xs muted" }, ` · ${x.area}`)))),
    ...d.manual.map((x) => h("button", { class: "btn block src-pick", onclick: () => { m.close(true).then(() => researchSheet(x, ctx, true)); } }, icon(SRC_ICON[x.key], "sm"), h("span", { class: "grow" }, h("b", {}, x.name), h("span", { class: "xs muted" }, " · דרך הדפדפן"))))) });
}
function researchSheet(x, ctx = {}, manual) {
  const fields = x.fields || [{ k: "q", label: "מה לחפש", placeholder: "רתמה לכלב" }];
  const inputs = {};
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const params = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "מתחיל…");
    try {
      const r = await tool("research_run", { source: x.key, params, product: ctx.product || undefined, problem: ctx.problem || undefined });
      if (!r.ok) { toast(r.error || "לא התחיל", { bad: true }); btn.disabled = false; btn.replaceChildren("להריץ"); return; }
      haptic(12); toast(r.status === "waiting" ? "הבדיקה מוכנה ב\"מוכן לביצוע\"" : r.status === "running" ? "ההרצה התחילה. אפשר לסגור, התוצאה תישמר." : "המחקר מוכן");
      await m.close(true);
      openRecordById("research", r.id);
      if ($root.dataset.view === "research") route({ quiet: true });
    } catch (err) { toast(err.message, { bad: true }); btn.disabled = false; btn.replaceChildren("להריץ"); }
  } },
    h("p", { class: "small muted" }, x.gives),
    ...fields.map((f) => {
      const el = f.options ? h("select", { name: f.k }, f.options.map(([v, t]) => h("option", { value: v }, t))) : h("input", { name: f.k, placeholder: f.placeholder || "", dir: "auto", required: f.req ? "true" : null });
      inputs[f.k] = el;
      return h("label", { class: "field" }, h("span", { class: "lbl" }, f.label), el);
    }),
    ctx.product || ctx.problem ? h("p", { class: "xs muted" }, `התוצאה תישמר גם בדף של "${clip(nameOf(ctx.product || ctx.problem), 50)}".`) : null,
    h("p", { class: "xs faint" }, manual ? x.how : `${x.cost}. נשמרים רק מספרים ותובנות בניסוח שלנו.`),
    h("button", { class: "btn primary block", type: "submit" }, icon(manual ? "send" : "play", "sm"), manual ? "להכין בדיקה" : "להריץ"));
  const m = sheet({ kicker: [icon(SRC_ICON[x.key] || "search", "sm"), "מחקר"], title: x.name, body: form });
  setTimeout(() => { const first = form.querySelector("input"); if (first) first.focus(); }, 250);
}
// Bars for a ranked list: [[label, value, hint]].
function barList(rows, opts = {}) {
  const max = Math.max(1, ...rows.map((r) => Number(r[1]) || 0));
  return h("div", { class: "bars" }, rows.map(([l, v, hint]) => h("div", { class: `bar-row ${opts.tone || ""}` }, h("span", { class: "l", dir: "auto" }, l), h("span", { class: "b" }, h("i", { class: `w${Math.round((10 * (Number(v) || 0)) / max)}` })), h("span", { class: "v" }, hint != null ? hint : fmt(v)))));
}
function sparkBars(series) {
  const w = 240, ht = 36, bw = w / Math.max(1, series.length);
  return s("svg", { class: "spark", viewBox: `0 0 ${w} ${ht}`, preserveAspectRatio: "none", role: "img", "aria-label": "מגמה לאורך זמן" },
    ...series.map(([, v], i) => s("rect", { x: String(i * bw + 0.5), y: String(ht - (ht * v) / 100), width: String(Math.max(1, bw - 1)), height: String((ht * v) / 100), rx: "1" })));
}
const ANG = (k) => label(k);
function researchData(r) {
  const d = r.data || {};
  const out = [];
  const kp = (pairs) => h("div", { class: "kpis" }, pairs.filter(([, v]) => v != null && v !== "").map(([k, v]) => h("div", { class: "kpi" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v))));
  if (r.source === "trends" && d.terms) {
    out.push(h("div", { class: "stack" }, d.terms.map((t) => h("div", { class: "card pad trend-row" },
      h("div", { class: "row-flex" }, h("b", { class: "grow", dir: "auto" }, t.term), h("span", { class: "small" }, `ממוצע ${t.avg}`), t.yoy != null ? h("span", { class: `pill ${t.yoy >= 0 ? "good" : "bad"}` }, `${t.yoy >= 0 ? "+" : ""}${t.yoy}% בשנה`) : null),
      t.series && t.series.length ? sparkBars(t.series) : null,
      t.peak_month ? h("div", { class: "xs muted" }, `שיא: ${t.peak_month}`) : null))));
    if ((d.related || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "חיפושים קשורים"), h("div", { class: "chips wrap" }, [...new Set(d.related.map((x) => x.query))].slice(0, 14).map((q) => h("span", { class: "tag", dir: "auto" }, q)))));
  }
  if (r.source === "amazon_reviews" && d.count) {
    out.push(kp([["ביקורות שנקראו", d.topics ? null : fmt(d.count)], ["ממוצע", d.avg != null ? `${d.avg}★` : null], ["דירוגים במוצר", d.total_ratings ? fmt(d.total_ratings) : null], ["נקנו בחודש האחרון", d.bought_month ? h("span", { class: "ltr" }, d.bought_month) : null], ["דירוג מכירות", (d.ranks || [])[0] ? h("span", { class: "ltr" }, `#${fmt(d.ranks[0].rank)}`) : null]]));
    if ((d.topics || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "כמה מהמזכירים מתלוננים"), barList([...d.topics].sort((a, b) => b.negative_pct - a.negative_pct).map((t) => [t.name, t.negative_pct, `${t.negative_pct}%`]), { tone: "bad" })));
    if (d.dist) out.push(h("div", { class: "block" }, h("h4", {}, "פיזור כוכבים"), barList(d.dist.map(([s_, c]) => (d.dist_pct ? [`${s_}★`, c, `${c}%`] : [`${s_}★`, c])))));
    const th = d.themes || [];
    if (th.some((x) => x.kind === "pain")) out.push(h("div", { class: "block" }, h("h4", {}, "כאבים חוזרים"), barList(th.filter((x) => x.kind === "pain").map((x) => [x.theme, x.count, `${x.count}/${d.count}`]), { tone: "bad" })));
    if (th.some((x) => x.kind === "praise")) out.push(h("div", { class: "block" }, h("h4", {}, "מה אוהבים"), barList(th.filter((x) => x.kind === "praise").map((x) => [x.theme, x.count, `${x.count}/${d.count}`]), { tone: "good" })));
  }
  if (r.source === "suggest") for (const t of d.terms || []) if (t.count) out.push(h("div", { class: "block" }, h("h4", { dir: "auto" }, `${t.term} (${t.count})`), h("div", { class: "chips wrap" }, t.queries.map((q) => h("span", { class: "tag", dir: "auto" }, q)))));
  if (r.source === "tiktok_ads" && d.count) {
    out.push(kp([["מודעות", fmt(d.count)], ["CTR חציוני", d.ctr_median != null ? `${d.ctr_median < 1 && !d.ctr_pct ? Math.round(d.ctr_median * 1000) / 10 : d.ctr_median}%` : null], ["לייקים חציוני", d.likes_median != null ? fmt(d.likes_median) : null]]));
    if ((d.products || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "מה מוכרים"), barList(d.products.slice(0, 10))));
    if ((d.angles || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "סוגי הוקים"), barList(d.angles.map(([k, c]) => [ANG(k), c]))));
  }
  if (r.source === "tiktok_trends" && (d.top || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "האשטגים מובילים"), barList(d.top.slice(0, 15).map((t) => [`#${t.tag}${t.up ? " ↑" : ""}`, t.views || 0, t.views != null ? fmt(t.views) : "–"]))));
  if (r.source === "tiktok_videos" && d.count) {
    out.push(kp([["צפיות לסרטון טיפוסי", d.plays_median != null ? fmt(d.plays_median) : null], ["שמרו או שיתפו", d.engaged_pct != null ? `${d.engaged_pct}%` : null], ["סרטונים שנקראו", fmt(d.count)], ["חדשים ב-90 יום", fmt(d.new_90d)]]));
    if ((d.tags || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "האשטגים חוזרים"), barList(d.tags.map(([k, c]) => [`#${k}`, c]))));
  }
  if (r.source === "meta_ads" && d.count) {
    out.push(kp([["מודעות פעילות", fmt(d.total)], ["מפרסמים", fmt((d.advertisers || []).length)], ["הוותיקה (ימים)", d.longest_days != null ? fmt(d.longest_days) : null], ["רצות 30+ ימים", fmt(d.running_30d)]]));
    if ((d.advertisers || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "מפרסמים"), barList(d.advertisers.slice(0, 10))));
    if ((d.angles || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "סוגי הוקים"), barList(d.angles.map(([k, c]) => [ANG(k), c]))));
    if ((d.formats || []).length) out.push(h("div", { class: "block" }, h("h4", {}, "פורמטים"), barList(d.formats.map(([k, c]) => [label(k), c]))));
  }
  if (r.source === "traffic" && d.domain) out.push(kp([["ביקורים בחודש", d.visits != null ? `כ-${fmt(d.visits)}` : null], ["מקום בישראל", d.crank ? fmt(d.crank) : null], ["מקום בעולם", d.rank ? fmt(d.rank) : "מחוץ לדירוג"], ["לפני חודש", d.before ? fmt(d.before) : null]]));
  return out;
}
function researchView(r, shown, ctx) {
  ["summary", "headline", "data", "query", "items_read", "finished", "status", "source"].forEach((k) => shown.add(k));
  const box = h("div", { class: "stack-lg" });
  const paint = (x) => box.replaceChildren(...[
    x.status === "running" ? h("div", { class: "banner info" }, h("span", { class: "spin" }), h("p", {}, x.summary || "רץ עכשיו, לרוב 1–3 דקות. אפשר לסגור: התוצאה תישמר ותגיע התראה.")) : null,
    x.status === "waiting" ? h("div", { class: "banner info" }, icon("send"), h("p", {}, "מחכה לבדיקה בדפדפן. הפעולה המוכנה נמצאת ב\"מוכן לביצוע\".")) : null,
    x.headline ? h("div", { class: "banner good" }, icon("bulb"), h("p", { dir: "auto" }, h("b", {}, human(x.headline)))) : null,
    ...researchData(x),
    x.summary && x.status !== "running" ? h("div", { class: "block" }, h("h4", {}, "הסיכום"), h("div", { class: "card" }, md(x.summary))) : null,
  ].filter(Boolean));
  paint(r);
  if (r.status === "running") {
    const tick = async () => {
      if (!box.isConnected) return;
      const p = await tool("research_poll", { id: r.id }).catch(() => null);
      if (p && p.status !== "running") { const fresh = await get("get", { type: "research", id: r.id }).catch(() => null); if (fresh && box.isConnected) { paint(fresh); toast("המחקר הסתיים"); haptic(12); } return; }
      setTimeout(tick, 7000);
    };
    setTimeout(tick, 6000);
  }
  let params = {}; try { params = JSON.parse(r.query || "{}"); } catch {}
  const again = r.source && r.status !== "running" ? h("button", { class: "btn sm", onclick: async () => { const d = await tool("research_sources", {}); const x = [...d.sources, ...d.manual].find((y) => y.key === r.source); if (x) researchSheetFilled(x, { product: r.product, problem: r.problem }, !!d.manual.find((y) => y.key === r.source), params); } }, icon("refresh", "sm"), "להריץ שוב") : null;
  return [box, h("div", { class: "row-flex" }, again, h("button", { class: "btn sm", onclick: () => openAssistant({ prompt: `מה המסקנות מהמחקר ${r.id} ומה לעשות איתן? אם צריך, תעדכן את המוצר או הבעיה.`, ctx: { type: "research", id: r.id } }) }, icon("spark", "sm"), "מה זה אומר לנו?")), ...factsAndTexts("research", r, shown)];
}
function researchSheetFilled(x, ctx, manual, params) {
  researchSheet(x, ctx, manual);
  setTimeout(() => { for (const [k, v] of Object.entries(params || {})) { const el = document.querySelector(`.sheet form [name="${k}"]`); if (el) el.value = v; } }, 60);
}

// ---------- products ----------
// The product list as a decision board: a picture, the verdict in words, money (price, what is left before ads), delivery,
// competition, suppliers, research and the next step on each card, sorted and filtered by stage. Killed products fold at the bottom.
const STAGE_FLOW = ["idea", "research", "sourcing", "testing", "winner", "scaling"];
function econOf(p, sup) {
  const cost = p.cost != null ? p.cost : sup ? sup.unit_cost : null;
  const ship = p.cost != null ? p.shipping_cost || 0 : sup ? sup.shipping_il || 0 : 0;
  if (!p.price || cost == null) return null;
  const net = p.price / 1.18, gross = net - net * 0.035 - cost - ship;
  return { gross: Math.round(gross), cost, ship, pct: Math.round((100 * gross) / net), landed: Math.round((cost + ship) * 10) / 10, fromSupplier: p.cost == null };
}
// What to do next with a product, or what is missing.
function nextStep(p, sups, ours) {
  if (p.cheapest_test) return ["הצעד הבא", p.cheapest_test];
  if (!sups.length) return ["חסר", "ספק ששולח הזמנה בודדת, עם מחיר עד הלקוח"];
  if (!p.price) return ["חסר", "מחיר מכירה"];
  if (ours && !ours.length) return ["חסר", "תמונות שלנו לחנות ולמודעות"];
  if (ours && !p.store_title) return ["חסר", "טקסט לעמוד המוצר"];
  return p.main_risk ? ["הסיכון", p.main_risk] : null;
}
// The four numbers of a product, each saying what it is.
function productTiles(p, e, sup, compsN) {
  const tile = (k, v, hint, tone) => h("div", { class: `pm ${tone || ""}` }, h("div", { class: "k" }, k), h("div", { class: "v" }, v), hint ? h("div", { class: "h" }, hint) : null);
  const days = (p.cost != null && p.shipping_days) || (sup && sup.shipping_days) || p.shipping_days;
  return h("div", { class: "pc-metrics" },
    tile("הלקוח משלם", p.price ? nis(p.price) : "לא נקבע", p.compare_at_price ? `לפני הנחה ${nis(p.compare_at_price)}` : "כולל מע״מ"),
    e ? tile("נשאר לנו לפני פרסום", nis(e.gross), e.fromSupplier ? "לפי הספק הכי משתלם" : `אחרי מע״מ, מוצר ומשלוח`, e.gross >= 60 ? "good" : e.gross >= 30 ? "warn" : "bad") : tile("נשאר לנו לפני פרסום", "לא ידוע", "חסר מחיר מספק"),
    tile("מגיע ללקוח", days ? daysText(days) : "לא ידוע", days ? "מיום ההזמנה" : null),
    tile("התחרות", compWord(p.c_competition), compsN === 1 ? "מתחרה אחד" : compsN ? `${compsN} מתחרים` : null, p.c_competition >= 4 ? "good" : p.c_competition != null && p.c_competition <= 2 ? "bad" : ""));
}
async function viewProducts(openId) {
  const [P, Sp, Cm, Rs] = await Promise.all(["product", "supplier", "competitor", "research"].map((t) => get("list", { type: t }).then((r) => r.records).catch(() => [])));
  COUNTS.product = P.length;
  const F = T("product").fields, W = SCHEMA.weights.values || {};
  const crits = Object.keys(F).filter((k) => F[k].criterion);
  const rows = P.map((p) => {
    const sups = Sp.filter((s) => (s.product === p.id || s.id === p.supplier) && s.status !== "rejected");
    const sup = sups.find((s) => s.id === p.supplier) || bestSupplier(sups);
    const comps = Cm.filter((c) => (c.product === p.id || (p.problem && c.problem === p.problem)) && c.status !== "ignored");
    const scored = crits.filter((c) => p[c] != null).map((c) => [c, p[c]]);
    return { p, sups, sup, comps, research: Rs.filter((r) => r.product === p.id), econ: econOf(p, sup),
      strong: scored.filter(([, v]) => v >= 4).sort((a, b) => b[1] - a[1] || (W[b[0]] || 0) - (W[a[0]] || 0)).slice(0, 2),
      weak: scored.filter(([, v]) => v <= 2).sort((a, b) => a[1] - b[1] || (W[b[0]] || 0) - (W[a[0]] || 0)).slice(0, 2) };
  });
  let stage = sessionStorage.getItem("f:product") || "";
  let sort = sessionStorage.getItem("s:product") || "score";
  let q = "";
  const listEl = h("div", { class: "pgrid" });
  const killedEl = h("div");
  const funnel = h("div", { class: "funnel", role: "tablist" });
  const SORTS = { score: ["הכי מבטיח", (a, b) => (b.p.score ?? 0) - (a.p.score ?? 0)], profit: ["הכי הרבה רווח", (a, b) => (b.econ ? b.econ.gross : -1e9) - (a.econ ? a.econ.gross : -1e9)], stage: ["הכי מתקדם", (a, b) => STAGE_FLOW.indexOf(b.p.stage) - STAGE_FLOW.indexOf(a.p.stage) || (b.p.score ?? 0) - (a.p.score ?? 0)], updated: ["עודכן לאחרונה", (a, b) => String(b.p.updated || "").localeCompare(String(a.p.updated || ""))] };
  const sortSel = h("select", { class: "sort", "aria-label": "מיון", onchange: (e) => { sort = e.target.value; sessionStorage.setItem("s:product", sort); draw(); } }, Object.entries(SORTS).map(([k, [t]]) => h("option", { value: k, selected: k === sort ? "true" : null }, `מיון: ${t}`)));
  const card = (x) => {
    const p = x.p, e = x.econ;
    const open = (ev) => { if (ev) ev.preventDefault(); openRecord("product", p); };
    const next = nextStep(p, x.sups);
    const [word, tone] = verdict(p.score, p.veto);
    const shots = [...urlLines(p.images), ...(x.sup ? urlLines(x.sup.images) : []), ...x.sups.flatMap((q_) => urlLines(q_.images).slice(0, 1))];
    return h("article", { class: `card pcard ${p.veto ? "veto" : ""}` },
      h("a", { class: "pc-head", href: `#product/${p.id}`, onclick: open },
        h("span", { class: "pc-shot" }, firstPic(shots, "box")),
        h("div", { class: "grow" }, h("h3", { dir: "auto" }, p.name),
          h("div", { class: "meta" }, h("span", { class: `pill ${tone}`, title: p.score != null ? `ציון ${fmt(p.score)} מתוך 5` : null }, word), h("span", { class: "tag" }, `שלב: ${label(p.stage)}`))),
        icon("chevron", "sm")),
      x.strong.length || x.weak.length ? h("ul", { class: "pc-sw" },
        x.strong.map(([c]) => h("li", { class: "good" }, icon("check", "sm"), critSay(c, true))),
        x.weak.map(([c]) => h("li", { class: "bad" }, icon("alert", "sm"), critSay(c, false)))) : null,
      productTiles(p, e, x.sup, x.comps.length),
      h("div", { class: "pc-facts" },
        h("a", { href: `#product/${p.id}`, onclick: open }, icon("factory", "sm"), x.sups.length === 1 ? "ספק אפשרי אחד" : x.sups.length ? `${x.sups.length} ספקים אפשריים` : "עוד אין ספק"),
        h("a", { href: "#research" }, icon("chart", "sm"), x.research.length === 1 ? "מחקר אחד" : x.research.length ? `${x.research.length} מחקרים` : "עוד לא נחקר"),
        p.updated ? h("span", { class: "faint" }, `עודכן ${ago(p.updated)}`) : null),
      next ? h("div", { class: "pc-next", dir: "auto" }, h("b", {}, `${next[0]}: `), h("span", { class: "clamp2" }, human(next[1]))) : null,
      h("div", { class: "pc-actions" },
        h("button", { class: "btn sm primary", onclick: open }, "לפתוח"),
        h("button", { class: "btn sm", onclick: () => openAssistant({ prompt: `מה הצעד הבא הכי חשוב עבור ${p.id}?`, ctx: { type: "product", id: p.id } }) }, icon("spark", "sm"), "מה הלאה?"),
        !x.sups.length ? h("button", { class: "btn sm", onclick: (ev) => runOnRecord(PRODUCT_AUTOMATIONS[0], p, ev.currentTarget) }, icon("factory", "sm"), "למצוא ספקים") : null));
  };
  const draw = () => {
    const live = rows.filter((x) => x.p.stage !== "killed");
    const ql = q.toLowerCase();
    funnel.replaceChildren(
      h("button", { class: `fstep ${stage === "" ? "on" : ""}`, onclick: () => { stage = ""; sessionStorage.setItem("f:product", ""); draw(); } }, h("b", {}, String(live.length)), h("span", {}, "הכל")),
      ...STAGE_FLOW.map((st) => { const n = live.filter((x) => (x.p.stage || "idea") === st).length; return h("button", { class: `fstep ${stage === st ? "on" : ""} ${n ? "" : "zero"}`, onclick: () => { stage = st; sessionStorage.setItem("f:product", st); draw(); } }, h("b", {}, String(n)), h("span", {}, label(st))); }));
    const shown = live.filter((x) => (!stage || (x.p.stage || "idea") === stage) && (!ql || JSON.stringify(x.p).toLowerCase().includes(ql))).sort(SORTS[sort][1]);
    listEl.replaceChildren(...(shown.length ? shown.map(card) : [h("div", { class: "card empty" }, icon("box"), h("b", {}, live.length ? "אין מוצרים בשלב הזה" : "עוד אין מוצרים"), live.length ? "בחר שלב אחר." : "אפשר להוסיף, או לבקש מהעוזר להריץ את חוקר הכאבים ומנקד המוצרים.")]));
    const killed = rows.filter((x) => x.p.stage === "killed");
    killedEl.replaceChildren(killed.length ? h("details", { class: "killed" }, h("summary", {}, `נפסלו (${killed.length})`), h("div", { class: "stack mt" }, killed.map((x) => h("a", { class: "row-flex small", href: `#product/${x.p.id}`, onclick: (ev) => { ev.preventDefault(); openRecord("product", x.p); } }, pill("killed"), h("span", { class: "grow", dir: "auto" }, x.p.name), x.p.veto ? h("span", { class: "xs faint", dir: "auto" }, human(x.p.veto)) : null)))) : "");
  };
  draw();
  if (openId) { const r = P.find((x) => x.id === openId); setTimeout(() => (r ? openRecord("product", r) : openRecordById("product", openId))); }
  const lead = rows.filter((x) => x.p.stage !== "killed" && x.p.score != null).sort((a, b) => b.p.score - a.p.score)[0];
  return [
    h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "מוצרים"), h("div", { class: "sub" }, lead ? `הכי מבטיח כרגע: ${nameOf(lead.p.id)}. ההערכה מבוססת על ${crits.length} שאלות, ורואים אותן בדף המוצר.` : "כל מוצר עם ההערכה, הכסף, התחרות והצעד הבא.")),
      h("button", { class: "btn primary", onclick: () => openRecord("product", null) }, icon("plus", "sm"), "מוצר חדש")),
    funnel,
    h("div", { class: "toolbar" }, h("div", { class: "search" }, icon("search", "sm"), h("input", { type: "search", placeholder: "חיפוש במוצרים…", dir: "auto", oninput: (e) => { q = e.target.value.trim(); draw(); } })), sortSel),
    listEl, killedEl,
  ];
}

// ---------- the product page: one full screen per product ----------
// A visual page instead of a sheet of text: the hero (picture, score, money, next step), the stage, the score as bars
// with the evidence for each criterion one tap away, unit economics, suppliers side by side with their pictures (the
// supplier's own, marked and kept inside the app), competitors, the content studio (our pictures, briefs, ad copy,
// store text) and the store. Long texts are folded; nothing is a wall of text.
const imgSrc = (u) => { const m = /\/api\/app\?op=img&k=([a-f0-9]{24})/.exec(u || ""); return m ? `/api/app?op=img&k=${m[1]}` : u; };
const urlLines = (t) => String(t || "").split(/\r?\n/).map((x) => x.trim()).filter((u) => /^https?:\/\//.test(u));
// A picture that doesn't load says so instead of leaving a torn icon; onFail can put something better there.
const pic = (url, alt, cls, onFail) => {
  const img = h("img", { src: imgSrc(url), alt: alt || "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", class: cls || null });
  img.addEventListener("error", () => { if (onFail) onFail(img); else img.replaceWith(h("span", { class: "pic-gone" }, icon("image"), h("small", {}, "התמונה לא זמינה"))); });
  return img;
};
// The first of these pictures that loads, else an icon.
function firstPic(urls, ic) {
  const [u, ...rest] = urls;
  return u ? pic(u, "", null, (img) => img.replaceWith(firstPic(rest, ic))) : h("span", { class: "pic-gone" }, icon(ic || "image", "lg"));
}
// A description that holds HTML (some were written that way) as readable text, without running anything.
const htmlText = (t) => (/<\/?(p|ul|li|h\d|br|strong)\b/i.test(t || "") ? new DOMParser().parseFromString(String(t).replace(/<\/(p|h\d|li|ul)>|<br\s*\/?>/gi, "\n").replace(/<li>/gi, "• "), "text/html").body.textContent.replace(/\n{3,}/g, "\n\n").trim() : t);
const isCj = (sp) => /cjdropshipping\.com/.test(sp.url || "") || /^CJ /.test(sp.name || "");
const KIND_HE = { product: "מוצר", lifestyle: "לייפסטייל", ad: "מודעה", story: "סטורי", banner: "באנר", other: "אחר", video: "קליפ", voice: "קריינות", ad_video: "מודעת וידאו" };
const isVid = (a) => a.kind === "video" || a.kind === "ad_video";
const isMedia = (a) => isVid(a) || a.kind === "voice";
// A clip or an ad as a quiet preview (no sound, first frame), a voice-over as a sound tile, a running job as a spinner.
const mediaThumb = (a) => a.status === "rendering" ? h("span", { class: "ph rendering" }, h("span", { class: "spin" }), h("small", {}, "בהכנה…"))
  : a.status === "failed" ? h("span", { class: "ph" }, icon("alert"), h("small", {}, "נכשל"))
  : isVid(a) ? h("video", { src: imgSrc(a.url), muted: "", playsinline: "", preload: "metadata" })
  : a.kind === "voice" ? h("span", { class: "ph voice" }, icon("mega", "lg"), h("small", {}, a.seconds ? `${fmt(a.seconds)} שנ׳` : "קריינות"))
  : pic(a.url, a.title);
const STUDIO_KINDS = [["product", "תמונת מוצר", "1:1", "box"], ["lifestyle", "לייפסטייל", "4:5", "home"], ["ad", "מודעה", "4:5", "mega"], ["story", "סטורי / ריל", "9:16", "phone"], ["banner", "באנר לחנות", "16:9", "store"]];

// The evidence text split per criterion: lines that start with the criterion's key (c_pain 4: …) go to that criterion.
function evidenceByCriterion(text, keys) {
  const out = { _: [] };
  let cur = "_";
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^\s*[-*•]?\s*\**\s*(c_[a-z_]+)\b\**\s*[:\-–]?\s*(?:\d(?:\.\d)?\s*[:\-–]?\s*)?(.*)$/.exec(line);
    if (m && keys.includes(m[1])) { cur = m[1]; out[cur] = out[cur] || []; if (m[2].trim()) out[cur].push(m[2].trim()); continue; }
    if (line.trim()) (out[cur] = out[cur] || []).push(line.trim());
  }
  return out;
}
function stageSteps(stage) {
  const i = STAGE_FLOW.indexOf(stage || "idea");
  if (stage === "killed") return h("div", { class: "banner bad" }, icon("alert"), h("p", {}, "המוצר נפסל ולא ממשיך."));
  return h("ol", { class: "steps", "aria-label": "שלב" }, STAGE_FLOW.map((st, n) => h("li", { class: n < i ? "done" : n === i ? "on" : "", "aria-current": n === i ? "step" : null }, h("i", {}, n < i ? icon("check", "sm") : String(n + 1)), h("span", {}, label(st)))));
}
function scoreBars(p) {
  const F = T("product").fields, W = SCHEMA.weights.values || {};
  const keys = Object.keys(W);
  const ev = evidenceByCriterion(p.evidence, keys);
  return h("div", { class: "sbars" }, keys.map((c) => {
    const v = p[c]; const isVeto = F[c].veto && v === 1;
    const tone = v == null ? "none" : isVeto || v <= 2 ? "low" : v === 3 ? "mid" : "high";
    const lines_ = ev[c] || [];
    const row = h("div", { class: "sbar-row" },
      h("div", { class: "sbar-name" }, critName(c), h("span", { class: "w" }, `${Math.round((W[c] || 0) * 100)}% מהציון`)),
      h("div", { class: `sbar ${tone}`, role: "img", "aria-label": `${v ?? "אין"} מתוך 5` }, h("i", { class: `w${v || 0}` })),
      h("b", { class: `sbar-v ${tone}` }, gradeWord(v)));
    return lines_.length ? h("details", { class: "sbar-item" }, h("summary", {}, row), h("div", { class: "sbar-ev small" }, lines_.map((l) => h("p", { dir: "auto" }, inline(l))))) : h("div", { class: "sbar-item plain" }, row);
  }));
}
function lightbox(a, opts = {}) {
  const ours = a.source === "generated" || a.source === "ours";
  const inStore = ours && opts.product && urlLines(opts.product.images).includes(a.url);
  const act = async (fn, msg) => { try { const r = await fn(); toast(msg || (r && r.note) || "נשמר"); sh.close(true); if (opts.refresh) opts.refresh(); } catch (x) { toast(x.message, { bad: true }); } };
  const sh = sheet({
    cls: "wide", kicker: [icon("image", "sm"), ours ? (a.source === "ours" ? "תמונה שלנו" : "נוצרה בסטודיו") : "תמונה של הספק, רק לצפייה כאן"],
    title: human(a.title) || "תמונה",
    body: h("div", { class: "stack" },
      h("div", { class: "lb-img" }, isVid(a) && a.status !== "rendering" ? h("video", { src: imgSrc(a.url), controls: "", playsinline: "", preload: "metadata" }) : a.kind === "voice" ? h("audio", { src: imgSrc(a.url), controls: "", preload: "metadata" }) : isMedia(a) ? mediaThumb(a) : pic(a.url, a.title)),
      a.kind === "voice" && a.prompt ? h("p", { class: "small pre", dir: "rtl" }, a.prompt) : null,
      a.kind === "ad_video" ? h("p", { class: "xs faint" }, "מסומנת \"נוצר בעזרת AI\". כשמעלים לטיקטוק או למטא מסמנים גם שם שהתוכן נוצר ב-AI.") : null,
      a.status === "failed" && a.notes ? h("div", { class: "banner bad" }, icon("alert"), h("p", { class: "small" }, a.notes)) : null,
      ours ? null : h("div", { class: "banner" }, icon("alert"), h("p", {}, "זו תמונה של הספק. היא כאן רק כדי לראות ולהשוות: לא עולה לחנות, לא למודעות ולא משמשת כרפרנס ליצירה.")),
      a.direction ? kv("הכיוון", a.direction) : null,
      a.prompt ? h("details", {}, h("summary", { class: "small" }, "הפרומפט שנשלח למודל"), h("p", { class: "small ltr", dir: "ltr" }, a.prompt)) : null,
      a.cost_usd != null ? h("p", { class: "xs faint" }, `${a.model || ""} · כ-${money(a.cost_usd * 3.7)} · ${stamp(a.created)}`) : null),
    foot: ours && a.id ? [
      opts.product && !isMedia(a) ? h("button", { class: `btn ${inStore ? "" : "primary"}`, onclick: () => act(() => tool("asset_to_store", { asset: a.id, remove: inStore })) }, icon("store", "sm"), inStore ? "להוריד מעמוד המוצר" : "לעמוד המוצר בחנות") : null,
      a.status !== "approved" ? h("button", { class: "btn", onclick: () => act(() => tool("save_record", { type: "asset", id: a.id, fields: { status: "approved" } }), "סומנה כטובה") }, icon("check", "sm"), "טובה") : null,
      a.status !== "rejected" ? h("button", { class: "btn ghost", onclick: () => act(() => tool("save_record", { type: "asset", id: a.id, fields: { status: "rejected" } }), "הוסתרה") }, icon("x", "sm"), "לא טובה") : null,
      h("a", { class: "btn ghost", href: imgSrc(a.url), download: `${a.id || "file"}.${isVid(a) ? "mp4" : a.kind === "voice" ? "mp3" : "png"}`, target: "_blank", rel: "noopener" }, icon("share", "sm"), "הורדה"),
    ] : null,
  });
}
// Make pictures: what kind, from which brief, the direction, our own references, how many, and what it costs.
async function studioSheet(p, opts = {}) {
  const [st, assets, briefs] = await Promise.all([tool("studio_status", {}).catch(() => null), get("list", { type: "asset", product: p.id }).then((r) => r.records).catch(() => []), get("list", { type: "creative", product: p.id }).then((r) => r.records).catch(() => [])]);
  let kind = opts.kind || (opts.creative ? "ad" : "product"), count = 2;
  const refs = new Set();
  const kinds = h("div", { class: "kind-pick", role: "radiogroup", "aria-label": "סוג" });
  const drawKinds = () => kinds.replaceChildren(...STUDIO_KINDS.map(([k, t, ar, ic]) => h("button", { type: "button", role: "radio", "aria-checked": String(kind === k), class: `kind${kind === k ? " on" : ""}`, onclick: () => { kind = k; drawKinds(); cost(); } }, h("span", { class: `ar a${ar.replace(":", "x")}` }, icon(ic, "sm")), h("b", {}, t), h("span", { class: "xs faint ltr" }, ar))));
  drawKinds();
  const brief = h("select", { "aria-label": "בריף" }, h("option", { value: "" }, "בלי בריף"), briefs.filter((c) => c.status !== "retired").map((c) => h("option", { value: c.id, selected: opts.creative === c.id ? "true" : null }, `${c.id} · ${String(c.title).slice(0, 60)}`)));
  const dir = h("textarea", { rows: 3, dir: "auto", placeholder: "מה לראות בתמונה: מי, איפה, איזה רגע. למשל: כלב בינוני ברחוב בתל אביב בערב, הבעלים רגוע, הרצועה רפויה." }, opts.direction || "");
  const overlay = h("input", { type: "text", dir: "rtl", placeholder: "למשל: סוף למשיכות בטיול" });
  const mine = assets.filter((a) => (a.source === "ours" || a.source === "generated") && a.status !== "rejected").slice(0, 12);
  const refGrid = mine.length ? h("div", { class: "ref-grid" }, mine.map((a) => { const b = h("button", { type: "button", class: "ref", "aria-pressed": "false", title: a.title, onclick: () => { if (refs.has(a.id)) refs.delete(a.id); else if (refs.size < 4) refs.add(a.id); b.setAttribute("aria-pressed", String(refs.has(a.id))); b.classList.toggle("on", refs.has(a.id)); } }, pic(a.url, a.title), a.source === "ours" ? h("span", { class: "badge-ours" }, "שלנו") : null); return b; })) : h("p", { class: "xs faint" }, "עוד אין תמונות שלנו. אחרי שהדוגמה מגיעה, מעלים צילום שלה וכל תמונה חדשה תשמור על המראה האמיתי של המוצר.");
  const cnt = h("b", { class: "num" }, String(count));
  const costEl = h("span", { class: "small muted" });
  const cost = () => { cnt.textContent = String(count); costEl.textContent = st ? `כ-${money(count * st.price_ils)} (${count} × ${money(st.price_ils)})` : ""; };
  cost();
  const stepper = h("div", { class: "stepper" }, h("button", { type: "button", class: "btn icon sm", "aria-label": "פחות", onclick: () => { count = Math.max(1, count - 1); cost(); } }, "−"), cnt, h("button", { type: "button", class: "btn icon sm", "aria-label": "יותר", onclick: () => { count = Math.min(4, count + 1); cost(); } }, "+"));
  const status = !st ? null : !st.connected ? h("div", { class: "banner" }, icon("alert"), h("p", {}, "יצירת התמונות עוד לא מחוברת: חסר מפתח Gemini API ב-Vercel. הכנתי את הצעדים במסך ", h("a", { href: "#action" }, "מוכן לביצוע"), "."))
    : !st.approval ? h("div", { class: "banner info" }, icon("wallet"), h("p", {}, st.waiting ? `מחכה לאישור התקציב החודשי (${st.waiting}).` : "אין עדיין תקציב חודשי מאושר. הלחיצה הראשונה תפתח בקשת אישור (100 ₪ בחודש, אפשר לשנות), ואחרי האישור יוצרים."))
    : h("div", { class: "budget" }, h("div", { class: "row-flex small" }, h("span", { class: "grow" }, `תקציב החודש: ${money(st.spent_ils)} מתוך ${money(st.monthly_ils)}`), h("span", { class: "faint" }, `עוד כ-${fmt(st.images_left)} תמונות`)), h("div", { class: "meter" }, h("i", { class: `p${Math.min(100, Math.round((100 * st.spent_ils) / (st.monthly_ils || 1)) - (Math.round((100 * st.spent_ils) / (st.monthly_ils || 1)) % 5))}` })));
  const results = h("div", { class: "gallery" });
  const go = h("button", { class: "btn primary", onclick: async () => {
    const old = [...go.childNodes]; go.disabled = true; go.replaceChildren(h("span", { class: "spin" }), `יוצר ${count} תמונות… (כ-20 שניות)`);
    try {
      const r = await tool("image_generate", { product: p.id, kind, count, creative: brief.value || undefined, direction: dir.value.trim() || undefined, text_overlay: overlay.value.trim() || undefined, references: [...refs] });
      if (r.ok) {
        toast(`נוצרו ${r.assets.length} תמונות · ${money(r.cost_ils)}`);
        results.replaceChildren(...r.assets.map((a) => h("button", { class: "tile", onclick: async () => lightbox(await get("get", { type: "asset", id: a.id }), { product: p, refresh: opts.refresh }) }, pic(a.url, KIND_HE[a.kind]))));
        if (r.errors && r.errors.length) toast(r.errors[0], { bad: true, ms: 8000 });
        if (opts.refresh) opts.refresh();
      } else if (r.approval) { toast(`נפתחה בקשת אישור תקציב ${r.approval}. אחרי האישור לוחצים שוב.`, { ms: 8000 }); sh.close(true); openRecordById("approval", r.approval); }
      else toast(r.note || "לא נוצר", { bad: true, ms: 8000 });
    } catch (x) { toast(x.message, { bad: true, ms: 8000 }); }
    go.disabled = false; go.replaceChildren(...old);
  } }, icon("spark", "sm"), "ליצור");
  const sh = sheet({
    cls: "wide", kicker: [icon("spark", "sm"), "סטודיו", nameOf(p.id)], title: "ליצור תמונות שלנו",
    body: h("div", { class: "stack-lg studio" }, status,
      h("div", { class: "field" }, h("span", { class: "lbl" }, "מה ליצור"), kinds),
      h("label", { class: "field" }, h("span", { class: "lbl" }, "מבריף (לא חובה)"), brief),
      h("label", { class: "field" }, h("span", { class: "lbl" }, "הכיוון"), dir),
      h("div", { class: "field" }, h("span", { class: "lbl" }, `רפרנס: תמונות שלנו בלבד (עד 4)`), refGrid, h("p", { class: "xs faint" }, "תמונות של ספקים ומתחרים לא נשלחות למודל, בגלל זכויות יוצרים.")),
      h("details", {}, h("summary", { class: "small" }, "טקסט בעברית על התמונה"), h("div", { class: "stack mt" }, overlay, h("p", { class: "xs faint" }, "המודל לפעמים טועה באותיות עבריות. בלי טקסט, מוסיפים את הכותרת בפלטפורמת המודעות."))),
      h("div", { class: "row-flex" }, h("span", { class: "lbl grow" }, "כמה תמונות"), stepper),
      results),
    foot: [costEl, go],
  });
}
// Video: a clip from one of our pictures (Google's video model), a Hebrew voice-over (ElevenLabs) and the finished ad
// (Creatomate: clips + voice + Hebrew captions + end card). Each step saves an asset; jobs that take longer are polled.
async function videoSheet(p, opts = {}) {
  const [st0, assets0] = await Promise.all([tool("media_status", { voices: true }).catch(() => null), get("list", { type: "asset", product: p.id }).then((r) => r.records).catch(() => [])]);
  let st = st0, assets = assets0;
  const ours = () => assets.filter((a) => (a.source === "ours" || a.source === "generated") && !["rejected", "failed", "rendering"].includes(a.status));
  const results = h("div", { class: "gallery" });
  const shown = new Map();
  const showResult = (a) => { shown.set(a.id, a); results.replaceChildren(...[...shown.values()].map((x) => h("button", { class: `tile a${String(x.aspect || "1:1").replace(":", "x")}`, onclick: async () => lightbox(await get("get", { type: "asset", id: x.id }), { product: p, refresh: opts.refresh }) }, mediaThumb(x), h("span", { class: "tile-meta" }, h("span", {}, KIND_HE[x.kind] || ""))))); };
  const reload = async () => { assets = await get("list", { type: "asset", product: p.id }).then((r) => r.records).catch(() => assets); drawPickers(); if (opts.refresh) opts.refresh(); };
  // a pending job: poll every 5 s for up to ~4 minutes
  const follow = async (id) => {
    for (let i = 0; i < 48; i++) {
      await new Promise((ok) => setTimeout(ok, 5000));
      if (!document.body.contains(results)) return;
      const r = await tool("media_poll", { asset: id }).catch((x) => ({ ok: false, note: x.message }));
      if (r.pending) continue;
      if (r.ok) { toast("מוכן"); showResult(await get("get", { type: "asset", id })); await reload(); } else toast(r.note || "נכשל", { bad: true, ms: 8000 });
      return;
    }
  };
  const run = async (btn, label_, fn) => {
    const old = [...btn.childNodes]; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), label_);
    try {
      const r = await fn();
      if (r.ok) {
        const a = await get("get", { type: "asset", id: r.asset });
        showResult(a);
        toast(r.pending ? r.note : `נוצר ${KIND_HE[a.kind] || ""}${r.cost_ils != null ? ` · ${money(r.cost_ils)}` : ""}`, { ms: 6000 });
        if (r.note && !r.pending) toast(r.note, { ms: 8000 });
        if (r.pending) follow(r.asset); else await reload();
      } else if (r.approval) { toast(`נפתחה בקשת אישור תקציב ${r.approval}. אחרי האישור לוחצים שוב.`, { ms: 8000 }); sh.close(true); openRecordById("approval", r.approval); }
      else toast(r.note || "לא נוצר", { bad: true, ms: 9000 });
    } catch (x) { toast(x.message, { bad: true, ms: 9000 }); }
    btn.disabled = false; btn.replaceChildren(...old);
  };
  const chips = (vals, cur, set) => { const box = h("div", { class: "chips" }); const draw = () => box.replaceChildren(...vals.map(([k, t]) => h("button", { type: "button", class: `chip${cur() === k ? " on" : ""}`, onclick: () => { set(k); draw(); } }, t))); draw(); return box; };

  // 1 · the clip
  let from = null, scene = false, vAspect = "9:16";
  const fromGrid = h("div", { class: "ref-grid" });
  const vDir = h("textarea", { rows: 2, dir: "auto", placeholder: "מה קורה בשוט. למשל: יד מלבישה את הרתמה על כלב בינוני בסלון, המצלמה מתקרבת לאבזם." });
  const sceneBox = h("input", { type: "checkbox", onchange: (e) => { scene = e.target.checked; fromGrid.classList.toggle("off", scene); } });
  const vGo = h("button", { class: "btn primary", onclick: (e) => { if (!from && !scene) return toast("בוחרים תמונה שלנו של המוצר, או סצנה בלי המוצר", { bad: true }); run(e.currentTarget, "יוצר קליפ… (עד דקה-שתיים)", () => tool("video_generate", { product: p.id, from: scene ? undefined : from, scene: scene || undefined, direction: vDir.value.trim() || undefined, aspect: vAspect })); } }, icon("play", "sm"), "ליצור קליפ");
  // 2 · the voice-over
  const vText = h("textarea", { rows: 4, dir: "rtl", placeholder: "הטקסט שלנו לקריינות: משפט פתיחה חזק, הבעיה, מה המוצר עושה, הזמנה לפעולה. בלי הבטחות רפואיות." });
  const vCount = h("span", { class: "xs faint" });
  vText.addEventListener("input", () => { const n = vText.value.trim().length; vCount.textContent = n ? `${n} תווים · כ-${Math.round(n / 15)} שניות · כ-${money((n / 100) * ((st && st.voice.ils_per_100_chars) || 0.3))}` : ""; });
  const voiceSel = h("select", { "aria-label": "קול" }, (st && Array.isArray(st.voices) ? st.voices : []).map((v) => h("option", { value: v.id, selected: st.voice.voice === v.id ? "true" : null }, `${v.name}${v.labels ? ` · ${v.labels}` : ""}`)));
  const sGo = h("button", { class: "btn primary", onclick: (e) => { if (vText.value.trim().length < 4) return toast("כותבים את הטקסט לקריינות", { bad: true }); run(e.currentTarget, "מקליט…", () => tool("voice_generate", { product: p.id, text: vText.value.trim(), voice: voiceSel.value || undefined })); } }, icon("mega", "sm"), "להקליט קריינות");
  // 3 · the ad
  const picked = [];
  let voicePick = "", aAspect = "9:16";
  const clipGrid = h("div", { class: "ref-grid" });
  const voiceList = h("div", { class: "chips" });
  const caps = h("textarea", { rows: 4, dir: "rtl", placeholder: "כתוביות, שורה לכל קטע (מופיעות לפי הסדר)" });
  const head = h("input", { type: "text", dir: "rtl", placeholder: "כותרת לסיום, למשל: טיול רגוע מהיום" });
  const cta = h("input", { type: "text", dir: "rtl", placeholder: "להזמנה באתר" });
  const aGo = h("button", { class: "btn primary", onclick: (e) => { if (!picked.length) return toast("בוחרים קליפים או תמונות לפי הסדר", { bad: true }); run(e.currentTarget, "מרכיב מודעה…", () => tool("ad_compose", { product: p.id, clips: picked, voice: voicePick || undefined, captions: caps.value.split(/\n/).map((x) => x.trim()).filter(Boolean), headline: head.value.trim() || undefined, cta: cta.value.trim() || undefined, aspect: aAspect })); } }, icon("spark", "sm"), "להרכיב מודעה");

  function drawPickers() {
    const mine = ours();
    const imgs = mine.filter((a) => !isMedia(a));
    fromGrid.replaceChildren(...(imgs.length ? imgs.slice(0, 16).map((a) => h("button", { type: "button", class: `ref${from === a.id ? " on" : ""}`, title: a.title, onclick: () => { from = from === a.id ? null : a.id; drawPickers(); } }, pic(a.url, a.title), a.source === "ours" ? h("span", { class: "badge-ours" }, "שלנו") : null))
      : [h("p", { class: "xs faint" }, "עוד אין תמונות שלנו. יוצרים תמונת מוצר בסטודיו או מעלים צילום של הדוגמה.")]));
    const usable = mine.filter((a) => a.kind !== "voice" && a.kind !== "ad_video");
    clipGrid.replaceChildren(...(usable.length ? usable.slice(0, 24).map((a) => { const n = picked.indexOf(a.id); return h("button", { type: "button", class: `ref${n >= 0 ? " on num" : ""}`, title: a.title, "data-n": n >= 0 ? String(n + 1) : null, onclick: () => { if (n >= 0) picked.splice(n, 1); else if (picked.length < 8) picked.push(a.id); drawPickers(); } }, isVid(a) ? mediaThumb(a) : pic(a.url, a.title), isVid(a) ? h("span", { class: "badge-ours" }, `${fmt(a.seconds || 8)} שנ׳`) : null); })
      : [h("p", { class: "xs faint" }, "עוד אין קליפים או תמונות. מתחילים בשלב 1.")]));
    const vs = mine.filter((a) => a.kind === "voice");
    voiceList.replaceChildren(h("button", { type: "button", class: `chip${!voicePick ? " on" : ""}`, onclick: () => { voicePick = ""; drawPickers(); } }, "בלי קריינות"), ...vs.slice(0, 8).map((a) => h("button", { type: "button", class: `chip${voicePick === a.id ? " on" : ""}`, title: a.prompt || "", onclick: () => { voicePick = a.id; drawPickers(); } }, `${a.id} · ${fmt(a.seconds || 0)} שנ׳`)));
  }
  drawPickers();

  const ready = (k) => st && st[k] && st[k].connected;
  const banner = !st ? null : st.how.length ? h("div", { class: "banner" }, icon("alert"), h("div", {}, h("b", { class: "small" }, "מה עוד חסר לחבר:"), h("ul", { class: "plain small" }, st.how.map((x) => h("li", {}, x)))))
    : null;
  const money_ = !st ? null : !st.approval ? h("div", { class: "banner info" }, icon("wallet"), h("p", {}, st.waiting ? `מחכה לאישור התקציב החודשי לוידאו וקול (${st.waiting}).` : "אין עדיין תקציב חודשי מאושר לוידאו וקול. הלחיצה הראשונה תפתח בקשת אישור, ואחרי האישור יוצרים."))
    : h("div", { class: "budget" }, h("div", { class: "row-flex small" }, h("span", { class: "grow" }, `וידאו וקול החודש: ${money(st.spent_ils)} מתוך ${money(st.monthly_ils)}`), h("span", { class: "faint" }, `${st.this_month.videos} קליפים · ${st.this_month.voices} קריינויות · ${st.this_month.ads} מודעות`)), h("div", { class: "meter" }, h("i", { class: `p${Math.min(100, Math.round((100 * st.spent_ils) / (st.monthly_ils || 1)) - (Math.round((100 * st.spent_ils) / (st.monthly_ils || 1)) % 5))}` })));
  const step = (n, title, note, on, ...kids) => h("section", { class: `card pad stack vstep${on ? "" : " off"}` }, h("div", { class: "row-flex" }, h("span", { class: "vnum" }, String(n)), h("h3", { class: "grow sub-h" }, title), on ? null : h("span", { class: "tag" }, "לא מחובר")), note ? h("p", { class: "xs faint" }, note) : null, ...kids);
  const sh = sheet({
    cls: "wide", kicker: [icon("play", "sm"), "סטודיו וידאו", nameOf(p.id)], title: "ליצור סרטון למודעה",
    body: h("div", { class: "stack-lg studio" }, banner, money_,
      step(1, "קליפ מתמונה שלנו", `המוצר נשאר כמו בתמונה. כ-${st ? money(st.video.ils_per_8s_clip) : "–"} לקליפ של כ-8 שניות, בלי דיבור ובלי טקסט.`, ready("video"),
        h("div", { class: "field" }, h("span", { class: "lbl" }, "מאיזו תמונה (שלנו בלבד)"), fromGrid),
        h("label", { class: "row-flex small" }, sceneBox, "סצנה בלי המוצר (למשל רגע הבעיה)"),
        h("label", { class: "field" }, h("span", { class: "lbl" }, "מה קורה בשוט"), vDir),
        h("div", { class: "row-flex" }, chips([["9:16", "אנכי 9:16"], ["16:9", "רוחבי 16:9"]], () => vAspect, (k) => { vAspect = k; }), h("span", { class: "grow" }), vGo)),
      step(2, "קריינות בעברית", "טקסט שלנו, בלי הבטחות רפואיות ובלי \"לקוחות\" מומצאים.", ready("voice"),
        vText, vCount, voiceSel.childNodes.length ? h("label", { class: "field" }, h("span", { class: "lbl" }, "קול"), voiceSel) : null, h("div", { class: "row-flex" }, h("span", { class: "grow" }), sGo)),
      step(3, "הרכבת מודעה מוכנה", "בוחרים קליפים ותמונות לפי הסדר, קריינות, כתוביות וסיום עם מחיר. מסומנת \"נוצר בעזרת AI\".", ready("compose"),
        h("div", { class: "field" }, h("span", { class: "lbl" }, "קליפים ותמונות (לפי סדר הבחירה, עד 8)"), clipGrid),
        h("div", { class: "field" }, h("span", { class: "lbl" }, "קריינות"), voiceList),
        h("label", { class: "field" }, h("span", { class: "lbl" }, "כתוביות"), caps),
        h("div", { class: "row-flex" }, h("label", { class: "field grow" }, h("span", { class: "lbl" }, "כותרת סיום"), head), h("label", { class: "field" }, h("span", { class: "lbl" }, "כפתור"), cta)),
        h("div", { class: "row-flex" }, chips([["9:16", "ריל / טיקטוק"], ["4:5", "פיד"], ["1:1", "ריבוע"]], () => aAspect, (k) => { aAspect = k; }), h("span", { class: "grow" }), aGo)),
      results),
  });
  // jobs already running for this product keep being followed while the sheet is open
  for (const a of assets.filter((x) => x.status === "rendering")) { showResult(a); follow(a.id); }
}
// Words: the store page or ad copy, written by Claude from the product's facts. A draft first; saved only on "keep".
function writerSheet(p, what, opts = {}) {
  const dir = h("textarea", { rows: 2, dir: "auto", placeholder: what === "ad_copy" ? "זווית או קהל, למשל: בעלי כלבים גדולים שנמשכים בטיול הבוקר" : "דגש מיוחד, למשל: להדגיש החלפת מידה חינם" });
  const out = h("div", { class: "stack" });
  let draft = null;
  const keep = h("button", { class: "btn primary hide", onclick: async () => {
    keep.disabled = true;
    try { const r = await tool("content_write", { product: p.id, what, draft, save: true }); toast(what === "ad_copy" ? `נשמרו ${r.saved.length} בריפים (${r.saved.join(", ")})` : "נשמר בעמוד המוצר. יעלה לשופיפיי בשליחה הבאה כטיוטה."); sh.close(true); if (opts.refresh) opts.refresh(); } catch (x) { toast(x.message, { bad: true }); keep.disabled = false; }
  } }, icon("check", "sm"), what === "ad_copy" ? "לשמור כבריפים" : "לשמור בעמוד המוצר");
  const go = h("button", { class: "btn", onclick: async () => {
    const old = [...go.childNodes]; go.disabled = true; go.replaceChildren(h("span", { class: "spin" }), "כותב…");
    try {
      const r = await tool("content_write", { product: p.id, what, count: 3, direction: dir.value.trim() || undefined });
      if (!r.ok) { toast(r.note, { bad: true }); } else {
        draft = r.draft;
        const d = r.draft;
        out.replaceChildren(...(what === "ad_copy"
          ? (d.variants || []).map((v, i) => h("div", { class: "card pad stack ad-draft" }, h("div", { class: "row-flex" }, h("b", { class: "grow", dir: "auto" }, `${i + 1}. ${v.angle}`), h("span", { class: "tag" }, label(v.hook_type))), h("p", { class: "ad-hook", dir: "auto" }, v.hook), h("p", { class: "small pre", dir: "auto" }, v.primary_text), h("div", { class: "row-flex small" }, h("b", { dir: "auto" }, v.headline), h("span", { class: "pill brand plain" }, v.cta)), h("p", { class: "xs faint", dir: "auto" }, `תמונה: ${v.image_idea}`)))
          : [h("div", { class: "card pad stack" }, h("h3", { dir: "auto" }, d.store_title), d.subtitle ? h("p", { class: "muted", dir: "auto" }, d.subtitle) : null, h("ul", { class: "ticks" }, (d.bullets || []).map((b) => h("li", { dir: "auto" }, b))), h("div", { class: "small pre", dir: "auto" }, d.description)),
            (d.faq || []).length ? h("details", { class: "card pad" }, h("summary", {}, `שאלות נפוצות (${d.faq.length})`), h("div", { class: "stack mt" }, d.faq.map((f) => h("div", {}, h("b", { class: "small", dir: "auto" }, f.q), h("p", { class: "small", dir: "auto" }, f.a))))) : null,
            (d.missing || []).length ? h("div", { class: "banner" }, icon("info"), h("div", {}, h("b", { class: "small" }, "חסר כדי לכתוב טוב יותר:"), h("ul", { class: "plain small" }, d.missing.map((m) => h("li", { dir: "auto" }, m))))) : null]));
        keep.classList.remove("hide"); go.replaceChildren(icon("refresh", "sm"), "לכתוב שוב"); go.disabled = false; return;
      }
    } catch (x) { toast(x.message, { bad: true }); }
    go.disabled = false; go.replaceChildren(...old);
  } }, icon("spark", "sm"), "לכתוב");
  const sh = sheet({ cls: "wide", kicker: [icon("edit", "sm"), "כתיבה", nameOf(p.id)], title: what === "ad_copy" ? "טקסטים למודעות" : "טקסט לעמוד המוצר בחנות",
    body: h("div", { class: "stack-lg" }, h("p", { class: "small muted" }, "Claude כותב בעברית ובמילים שלנו מהעובדות שבמערכת: הבעיה, המוצר, המותג, תבניות ההוקים (מבנה בלבד) והלקחים. בלי טענות רפואיות, בלי מספרים או ביקורות מומצאים. קודם טיוטה, ונשמר רק כשבוחרים."), h("label", { class: "field" }, h("span", { class: "lbl" }, "כיוון (לא חובה)"), dir), out),
    foot: [go, keep] });
}
function uploadOurs(p, after) {
  const inp = h("input", { type: "file", accept: "image/*", class: "hide" });
  inp.addEventListener("change", async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try { toast("מעלה…"); const d = await fileData(f); await post({ op: "asset_upload", data: `data:${d.type};base64,${d.data}`, product: p.id, title: f.name.replace(/\.[a-z]+$/i, "").slice(0, 80) || "תמונה שלנו" }); toast("נשמרה כתמונה שלנו"); if (after) after(); } catch (x) { toast(x.message, { bad: true }); }
  });
  document.body.append(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
}
async function fetchSupplierImages(sp, btn, after) {
  const old = [...btn.childNodes]; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "מביא…");
  try { const r = await tool("supplier_images", { supplier: sp.id }); toast(r.ok ? `${r.images} תמונות ספק נשמרו (לצפייה פנימית)` : r.note, { bad: !r.ok, ms: 7000 }); if (r.ok && after) after(); } catch (x) { toast(x.message, { bad: true }); }
  btn.disabled = false; btn.replaceChildren(...old);
}
function supplierCompare(p, sups, refresh) {
  const best = bestSupplier(sups.filter((x) => x.id !== p.supplier && x.unit_cost != null && x.shipping_il != null));
  const rank = (x) => ["chosen", "sample", "quoted", "contacted", "candidate", "rejected"].indexOf(x.status);
  const rows = sups.slice().sort((a, b) => (b.id === p.supplier) - (a.id === p.supplier) || (b.role === "part") - (a.role === "part") || rank(a) - rank(b) || ((a.unit_cost ?? 1e9) + (a.shipping_il || 0)) - ((b.unit_cost ?? 1e9) + (b.shipping_il || 0)));
  const kit = sups.some((x) => x.role === "part" && x.status !== "rejected");
  const fact = (ic, text, cls) => h("li", { class: cls || null }, icon(ic, "sm"), h("span", {}, text));
  // What is left of the price with this supplier. The chosen one counts everything the product costs (a kit has
  // several items); another one is comparable only when the product is a single item.
  const left = (x, landed) => {
    if (x.role === "part" && p.supplier !== x.id) return ["part", landed != null ? `חלק מהערכה: מוסיף ${nis(x.unit_cost)} לעלות` : "חלק מהערכה"];
    const e = p.supplier === x.id && p.cost != null ? econOf(p) : !kit && landed != null ? econOf({ price: p.price }, x) : null;
    if (!e) return kit && landed != null ? ["part", "רק הפריט הזה, בלי שאר הערכה"] : null;
    return [e.gross >= 60 ? "good" : e.gross >= 30 ? "warn" : "bad", e.gross < 0 ? `מפסידים ${nis(-e.gross)} במחיר ${nis(p.price)}` : `נשארים לנו ${nis(e.gross)} לפני פרסום`];
  };
  const card = (x) => {
    const imgs = urlLines(x.images);
    const landed = landedOf(x), name = supName(x), l = left(x, landed);
    const open = () => openRecordById("supplier", x.id);
    return h("article", { class: `card scard${p.supplier === x.id ? " best" : ""}` },
      h("button", { class: "scard-img", onclick: () => (imgs.length ? lightbox({ title: name, url: imgs[0], source: "supplier" }) : open()), "aria-label": imgs.length ? `תמונה: ${name}` : name },
        imgs.length ? firstPic(imgs, "factory") : h("span", { class: "ph" }, icon("image", "lg"), h("small", {}, "אין תמונה מהספק"))),
      h("div", { class: "scard-body" },
        h("div", { class: "row-flex" }, p.supplier === x.id ? h("span", { class: "pill brand plain" }, "הספק שלנו") : x.role === "part" ? h("span", { class: "pill info plain" }, "חלק מהערכה") : best && best.id === x.id ? h("span", { class: "pill good plain" }, p.supplier ? "החלופה הכי זולה" : "הכי זול") : null,
          x.status && x.status !== "candidate" ? pill(x.status) : null),
        h("a", { href: `#supplier/${x.id}`, class: "scard-name", dir: "auto", onclick: (ev) => { ev.preventDefault(); open(); } }, name),
        x.platform ? h("span", { class: "xs muted", dir: "auto" }, `דרך ${x.platform}`) : null,
        landed != null ? h("div", { class: "scard-price" }, h("b", {}, nis(landed)), h("span", {}, "עולה לנו עד הלקוח"), h("small", {}, x.shipping_il != null ? `מוצר ${nis(x.unit_cost)} + משלוח ${nis(x.shipping_il)}` : `מוצר ${nis(x.unit_cost)}, מחיר המשלוח לא ידוע`)) : h("div", { class: "scard-price none" }, h("span", {}, "עוד אין מחיר")),
        h("ul", { class: "scard-facts" },
          fact("truck", x.shipping_days ? `מגיע ${daysText(x.shipping_days)}` : "זמן משלוח לא ידוע", x.shipping_days ? null : "faint"),
          x.moq === 1 ? fact("check", "אפשר להזמין יחידה אחת") : x.moq ? fact("alert", `מינימום ${fmt(x.moq)} יחידות`, "bad") : null,
          x.rating ? fact("thumb", `דירוג ${fmt(x.rating)} מתוך 5`) : null,
          l ? fact(l[0] === "part" ? "plus" : "wallet", l[1], l[0] === "part" ? null : l[0]) : null),
        h("div", { class: "row-flex scard-btns" },
          h("button", { class: "btn sm", onclick: open }, "פרטים"),
          x.url ? extLink(x.url, "לדף הספק", "btn sm ghost") : null,
          !imgs.length && isCj(x) ? h("button", { class: "btn sm ghost", onclick: (ev) => fetchSupplierImages(x, ev.currentTarget, refresh) }, icon("image", "sm"), "להביא תמונה") : null)));
  };
  const no = rows.filter((x) => x.status === "rejected"), yes = rows.filter((x) => x.status !== "rejected");
  const add = h("button", { class: "btn sm", onclick: () => { const sh = openRecord("supplier", null); setTimeout(() => { const sel = sh.el.querySelector("[name=product]"); if (sel) { const set = () => { sel.value = p.id; }; set(); setTimeout(set, 600); } }, 50); } }, icon("plus", "sm"), "ספק");
  const hunt = h("button", { class: "btn sm primary", onclick: (e) => runOnRecord(PRODUCT_AUTOMATIONS[0], p, e.currentTarget) }, icon("factory", "sm"), "למצוא ספקים");
  return [h("div", { class: "row-flex sec-tools" }, hunt, add),
    yes.length ? h("div", { class: "sgrid" }, yes.map(card)) : h("div", { class: "card empty" }, icon("factory"), h("b", {}, no.length ? "כל הספקים שנבדקו נדחו" : "עוד אין ספקים"), h("p", { class: "small" }, "צייד הספקים מחפש ספקים ששולחים הזמנה בודדת, עם מחיר עד הלקוח ותמונות להשוואה.")),
    no.length ? h("details", { class: "card pad rejected" }, h("summary", {}, `נבדקו ונדחו (${no.length})`), h("ul", { class: "plain stack mt" }, no.map((x) => h("li", {},
      h("a", { href: `#supplier/${x.id}`, class: "small", dir: "auto", onclick: (ev) => { ev.preventDefault(); openRecordById("supplier", x.id); } }, h("b", {}, supName(x))), h("div", { class: "xs muted", dir: "auto" }, rejectReason(x)))))) : null];
}
function galleryBlock(p, assets, briefs, refresh) {
  let filter = sessionStorage.getItem("f:assets") || "all";
  const live = assets.filter((a) => a.status !== "rejected");
  const store = urlLines(p.images);
  const FILTERS = [["all", "הכל"], ["store", "בחנות"], ["ads", "למודעות"], ["video", "וידאו וקול"], ["ours", "צילומים שלנו"]];
  const chips = h("div", { class: "chips" });
  const grid = h("div", { class: "gallery" });
  const draw = () => {
    chips.replaceChildren(...FILTERS.map(([k, t]) => h("button", { class: `chip${filter === k ? " on" : ""}`, onclick: () => { filter = k; sessionStorage.setItem("f:assets", k); draw(); } }, t)));
    const shown = live.filter((a) => filter === "all" || (filter === "store" ? store.includes(a.url) : filter === "ads" ? ["ads", "both"].includes(a.use) && ["ad", "story", "lifestyle", "ad_video", "video"].includes(a.kind) : filter === "video" ? isMedia(a) : a.source === "ours"));
    grid.replaceChildren(...(shown.length ? shown.map((a) => h("button", { class: `tile a${String(a.aspect || "1:1").replace(":", "x")}`, onclick: () => lightbox(a, { product: p, refresh }) }, isMedia(a) ? mediaThumb(a) : pic(a.url, a.title), isVid(a) && a.status !== "rendering" ? h("span", { class: "play" }, "▶") : null,
      h("span", { class: "tile-meta" }, store.includes(a.url) ? h("span", { class: "dot-store", title: "בעמוד המוצר" }, icon("store", "sm")) : null, h("span", {}, KIND_HE[a.kind] || ""), a.source === "ours" ? h("span", {}, "· שלנו") : null)))
      : [h("div", { class: "card empty wide" }, icon("image"), h("b", {}, live.length ? "אין תמונות בסינון הזה" : "עוד אין תמונות שלנו"), h("p", { class: "small" }, "יוצרים תמונות מוצר, לייפסטייל ומודעות בסטודיו, או מעלים צילום של הדוגמה."))]));
  };
  draw();
  const briefCard = (c) => h("article", { class: "card bcard" },
    h("div", { class: "row-flex" }, pill(c.status), h("span", { class: "tag" }, label(c.kind) || "בריף"), h("span", { class: "grow" }), c.asset_url ? pic(c.asset_url, "", "bthumb") : null),
    h("a", { href: `#creative/${c.id}`, class: "bcard-title", dir: "auto", onclick: (e) => { e.preventDefault(); openRecordById("creative", c.id); } }, human(c.title)),
    c.brief ? h("p", { class: "small muted clamp3", dir: "auto" }, human(String(c.brief).replace(/\*\*/g, "").slice(0, 400))) : null,
    h("div", { class: "row-flex" }, h("button", { class: "btn sm", onclick: () => studioSheet(p, { creative: c.id, kind: "ad", refresh }) }, icon("image", "sm"), "תמונה מהבריף"), c.ctr != null ? h("span", { class: "xs faint" }, `${CTR_T}: ${fmt(c.ctr)}%`) : null));
  return [
    h("div", { class: "studio-cta" },
      h("button", { class: "cta big", onclick: () => studioSheet(p, { refresh }) }, h("span", { class: "cta-ic" }, icon("spark")), h("span", {}, h("b", {}, "ליצור תמונות"), h("small", {}, "מוצר, לייפסטייל, מודעות, באנר"))),
      h("button", { class: "cta big alt", onclick: () => videoSheet(p, { refresh }) }, h("span", { class: "cta-ic" }, icon("play")), h("span", {}, h("b", {}, "ליצור סרטון"), h("small", {}, "קליפ מתמונה, קריינות בעברית, מודעה מוכנה"))),
      h("button", { class: "cta", onclick: () => writerSheet(p, "ad_copy", { refresh }) }, h("span", { class: "cta-ic" }, icon("mega")), h("span", {}, h("b", {}, "טקסטים למודעות"), h("small", {}, "3 זוויות, הוק, כותרת, כפתור"))),
      h("button", { class: "cta", onclick: () => writerSheet(p, "store_page", { refresh }) }, h("span", { class: "cta-ic" }, icon("store")), h("span", {}, h("b", {}, "טקסט לעמוד המוצר"), h("small", {}, "כותרת, יתרונות, תיאור, שאלות"))),
      h("button", { class: "cta", onclick: () => uploadOurs(p, refresh) }, h("span", { class: "cta-ic" }, icon("camera")), h("span", {}, h("b", {}, "להעלות צילום שלנו"), h("small", {}, "למשל של הדוגמה, לשימוש כרפרנס")))),
    h("div", { class: "row-flex sec-tools" }, chips),
    grid,
    h("div", { class: "row-flex sec-tools" }, h("h3", { class: "grow sub-h" }, `תוכניות וטקסטים למודעות (${briefs.length})`), h("button", { class: "btn sm", onclick: (e) => runOnRecord(PRODUCT_AUTOMATIONS[2], p, e.currentTarget) }, icon("bot", "sm"), "סוכן הבריפים")),
    briefs.length ? h("div", { class: "bgrid" }, briefs.slice(0, 12).map(briefCard)) : h("p", { class: "small muted" }, "עוד אין בריפים. \"טקסטים למודעות\" כותב 3 זוויות ושומר אותן כבריפים."),
  ];
}
function storeSection(p, refresh) {
  const imgs = urlLines(p.images);
  const has = p.store_title || p.description || p.bullets;
  return [
    storeBlock(p, { refresh }),
    h("div", { class: "card pad stack" },
      h("div", { class: "row-flex" }, h("h3", { class: "grow sub-h" }, "מה הלקוח יראה"), h("button", { class: "btn sm", onclick: () => writerSheet(p, "store_page", { refresh }) }, icon("spark", "sm"), has ? "לכתוב מחדש" : "לכתוב עם Claude"), h("button", { class: "btn sm ghost", onclick: () => openRecord("product", p, { edit: true }) }, icon("edit", "sm"), "עריכה")),
      imgs.length ? h("div", { class: "store-imgs" }, imgs.map((u, i) => h("span", { class: `si${i === 0 ? " main" : ""}` }, pic(u, "")))) : h("p", { class: "xs faint" }, "אין עדיין תמונות לחנות. בוחרים תמונה בגלריה ← \"לעמוד המוצר בחנות\"."),
      has ? h("div", { class: "store-preview" }, p.store_title ? h("h3", { dir: "auto" }, p.store_title) : null, p.price ? h("div", { class: "row-flex" }, h("b", { class: "price" }, money(p.price)), p.compare_at_price ? h("s", { class: "faint" }, money(p.compare_at_price)) : null) : null,
        p.bullets ? h("ul", { class: "ticks" }, String(p.bullets).split(/\r?\n/).filter(Boolean).map((b) => h("li", { dir: "auto" }, b))) : null,
        p.description ? foldText(htmlText(p.description)) : null) : h("p", { class: "small muted" }, "עוד אין טקסט לחנות.")),
  ];
}
// A labelled text cut to three lines, with the rest one tap away.
function moreText(name, text) {
  const body = h("div", { class: "clamp3" }, h("b", {}, `${name}: `), inline(text));
  const btn = String(text).length > 170 ? h("button", { class: "link-btn small", type: "button", onclick: () => { const on = body.classList.toggle("clamp3"); btn.textContent = on ? "להמשך" : "לקצר"; } }, "להמשך") : null;
  return h("div", { class: "pc-next", dir: "auto" }, body, btn);
}
async function viewProductPage(id) {
  const [p, rel, assets, sups, briefs] = await Promise.all([
    get("get", { type: "product", id }),
    get("related", { type: "product", id }).catch(() => ({})),
    get("list", { type: "asset", product: id }).then((r) => r.records).catch(() => []),
    get("list", { type: "supplier", product: id }).then((r) => r.records).catch(() => []),
    get("list", { type: "creative", product: id }).then((r) => r.records).catch(() => []),
  ]);
  // The chosen supplier may be saved under another product (a mat that serves two kits).
  if (p.supplier && !sups.some((x) => x.id === p.supplier)) { const x = await get("get", { type: "supplier", id: p.supplier }).catch(() => null); if (x) sups.unshift(x); }
  CURRENT = { view: "product", type: "product", id: p.id };
  const refresh = () => route({ quiet: true });
  const liveSups = sups.filter((s) => s.status !== "rejected");
  const sup = liveSups.find((s) => s.id === p.supplier && s.unit_cost != null) || bestSupplier(liveSups);
  const e = econOf(p, sup);
  const W = SCHEMA.weights.values || {};
  const scored = Object.keys(W).filter((c) => p[c] != null).map((c) => [c, p[c]]);
  const strong = scored.filter(([, v]) => v >= 4).sort((a, b) => b[1] - a[1] || (W[b[0]] || 0) - (W[a[0]] || 0)).slice(0, 3);
  const weak = scored.filter(([, v]) => v <= 2).sort((a, b) => a[1] - b[1]).slice(0, 2);
  // the pictures: ours on the store first, then our others, then (marked) the supplier's
  const store = urlLines(p.images);
  const ours = assets.filter((a) => a.status !== "rejected").sort((a, b) => (store.includes(b.url) ? 2 : b.status === "approved" ? 1 : 0) - (store.includes(a.url) ? 2 : a.status === "approved" ? 1 : 0));
  const supImgs = liveSups.slice().sort((a, b) => (b.id === p.supplier) - (a.id === p.supplier)).flatMap((s) => urlLines(s.images).slice(0, 2).map((u) => ({ url: u, title: supName(s), source: "supplier", sid: s.id })));
  const media = [...ours.map((a) => ({ ...a })), ...supImgs].slice(0, 7);
  const mainBox = h("div", { class: "pp-main" });
  const gone = new Set(); // pictures that didn't load: skipped, and their thumbnail goes
  const noPic = () => mainBox.replaceChildren(h("div", { class: "pp-ph" }, icon("image", "lg"), h("b", {}, gone.size ? "התמונות לא נטענות" : "עוד אין תמונות"), h("button", { class: "btn sm primary", onclick: () => studioSheet(p, { refresh }) }, icon("spark", "sm"), "ליצור תמונות")));
  const drop = (m) => { gone.add(m); const b = thumbs && thumbs.querySelector(`[data-n="${media.indexOf(m)}"]`); if (b) { const was = b.classList.contains("on"); b.remove(); if (was) showNext(); } else if (!thumbs) noPic(); };
  const showNext = () => { const m = media.find((x) => !gone.has(x)); if (m) showMain(m); else noPic(); };
  const showMain = (m) => {
    mainBox.replaceChildren(
      h("button", { class: "pp-main-btn", onclick: () => lightbox(m, { product: p, refresh }), "aria-label": "להגדיל" }, isMedia(m) ? mediaThumb(m) : pic(m.url, m.title, null, () => drop(m))),
      m.source === "supplier" ? h("span", { class: "badge-sup" }, "תמונה של הספק") : m.source === "ours" ? h("span", { class: "badge-ours" }, "צילום שלנו") : null);
    if (thumbs) for (const b of thumbs.children) b.classList.toggle("on", b.dataset.n === String(media.indexOf(m)));
  };
  const thumbs = media.length > 1 ? h("div", { class: "pp-thumbs" }, media.map((m, i) => h("button", { class: `th${m.source === "supplier" ? " sup" : ""}`, "data-n": String(i), "aria-label": human(m.title) || "תמונה", onclick: () => showMain(m) }, isMedia(m) ? mediaThumb(m) : pic(m.url, "", null, () => drop(m))))) : null;
  showNext();
  const next = nextStep(p, liveSups, ours);
  const problem = (rel.links || []).find((x) => x.field === "problem");
  const research = (rel.research || []).filter((r) => r.status !== "failed");
  const comps = (rel.competitor || []).filter((c) => c.status !== "ignored");
  // sections, each with its anchor in the strip
  const SECS = [["score", "הערכה"], ["money", "כסף"], ["suppliers", "ספקים"], ["competitors", "מתחרים"], ["content", "תמונות ותוכן"], ["store", "חנות"], ["research", "מחקר"]];
  const sec = (key, title, sub, ...kids) => h("section", { class: "pp-sec", id: `sec-${key}` }, h("div", { class: "pp-sec-head" }, h("h2", {}, title), sub ? h("p", { class: "small muted" }, sub) : null), ...kids);
  const strip = h("nav", { class: "pp-strip", "aria-label": "חלקי העמוד" }, SECS.map(([k, t]) => h("a", { href: `#product/${p.id}`, class: "chip", onclick: (ev) => { ev.preventDefault(); const el = document.getElementById(`sec-${k}`); if (el) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); } }, t)));
  const evidenceRest = evidenceByCriterion(p.evidence, Object.keys(W))._;
  return [
    h("div", { class: "pp-top" },
      h("a", { href: "#product", class: "btn ghost sm back" }, icon("chevron", "sm"), "כל המוצרים"),
      h("span", { class: "grow" }),
      h("button", { class: "btn ghost icon", "aria-label": "עריכה", title: "עריכה", onclick: () => openRecord("product", p, { edit: true }) }, icon("edit")),
      h("button", { class: "btn ghost icon", "aria-label": "לשאול את העוזר", title: "לשאול את העוזר", onclick: () => openAssistant({ ctx: { type: "product", id: p.id } }) }, icon("spark"))),
    p.veto ? h("div", { class: "banner bad" }, icon("alert"), h("p", {}, `${human(p.veto)}. בגלל זה המוצר לא ממשיך.`)) : null,
    h("div", { class: "pp-hero card" },
      h("div", { class: "pp-media" }, mainBox, thumbs),
      h("div", { class: "pp-info" },
        h("div", { class: "row-flex" }, h("span", { class: "tag" }, `שלב: ${label(p.stage)}`), problem ? h("a", { class: "xs", href: `#problem/${problem.id}`, onclick: (ev) => { ev.preventDefault(); openRecordById("problem", problem.id); } }, icon("target", "sm"), " ", clip(human(problem.title), 70)) : null),
        h("h1", { class: "pp-title", dir: "auto" }, p.store_title || p.name),
        p.store_title && p.store_title !== p.name ? h("p", { class: "small muted", dir: "auto" }, p.name) : null,
        h("div", { class: "pp-score" }, scoreRing(p.score, { big: true, veto: !!p.veto }),
          h("div", { class: "stack-sm grow" },
            h("h2", { class: `verdict ${verdict(p.score, p.veto)[1]}` }, verdict(p.score, p.veto)[0]),
            strong.map(([c]) => h("div", { class: "sw good" }, icon("check", "sm"), h("span", {}, critSay(c, true)))),
            weak.map(([c]) => h("div", { class: "sw bad" }, icon("alert", "sm"), h("span", {}, critSay(c, false)))),
            h("a", { class: "xs", href: `#product/${p.id}`, onclick: (ev) => { ev.preventDefault(); document.getElementById("sec-score").scrollIntoView({ behavior: "smooth" }); } }, "למה? לראות את כל השיקולים"))),
        productTiles(p, e, sup, comps.length),
        next ? moreText(next[0], next[1]) : null,
        h("div", { class: "pp-actions" },
          h("button", { class: "btn primary", onclick: () => studioSheet(p, { refresh }) }, icon("spark", "sm"), "ליצור תמונות"),
          h("button", { class: "btn", onclick: () => writerSheet(p, "ad_copy", { refresh }) }, icon("mega", "sm"), "טקסטים למודעות"),
          h("button", { class: "btn", onclick: () => openAssistant({ prompt: `מה הצעד הבא הכי חשוב עבור ${p.id}?`, ctx: { type: "product", id: p.id } }) }, icon("bulb", "sm"), "מה הלאה?")))),
    stageSteps(p.stage),
    strip,
    sec("score", "למה ההערכה הזו", "השאלות ששאלנו על המוצר ומה יצא. לוחצים על שאלה כדי לראות על מה התשובה מבוססת.", h("div", { class: "card pad" }, scoreBars(p)),
      h("div", { class: "row-flex" }, PRODUCT_AUTOMATIONS.filter((a) => a.icon !== "factory" && a.icon !== "image").map((a) => h("button", { class: "btn sm", onclick: (ev) => runOnRecord(a, p, ev.currentTarget, { refresh }) }, icon(a.icon, "sm"), a.label)))),
    sec("money", "לאן הולך הכסף מכל מכירה", e && e.fromSupplier ? `לפי הספק הכי משתלם כרגע: ${supName(sup)}.` : null, econBlock(p, sup)),
    sec("suppliers", "ספקים", "מי שולח את המוצר ישר ללקוח, כמה זה עולה לנו ותוך כמה זמן זה מגיע.", ...supplierCompare(p, sups, refresh)),
    sec("competitors", "מתחרים", null, await competitorBlock(p, { refresh })),
    sec("content", "תוכן: תמונות וטקסטים", "הכל שלנו: נוצר בסטודיו או צולם על ידינו. מכאן זה הולך לחנות ולקמפיינים.", ...galleryBlock(p, assets, briefs, refresh)),
    sec("store", "בחנות", null, ...storeSection(p, refresh)),
    sec("research", "מחקר וראיות", null,
      p.main_risk || p.cheapest_test ? h("div", { class: "facts" }, p.main_risk ? h("div", { class: "fact wide" }, h("div", { class: "k" }, "הסיכון העיקרי"), h("div", { class: "v soft", dir: "auto" }, inline(p.main_risk))) : null, p.cheapest_test ? h("div", { class: "fact wide" }, h("div", { class: "k" }, "הצעד הבא: הבדיקה הזולה ביותר"), h("div", { class: "v soft", dir: "auto" }, inline(p.cheapest_test))) : null) : null,
      research.length ? h("div", { class: "rows" }, research.slice(0, 5).map((r) => h("a", { class: "rec-row", href: `#research/${r.id}`, onclick: (ev) => { ev.preventDefault(); openRecordById("research", r.id); } }, h("span", { class: "avatar" }, icon("chart")), h("div", { class: "main" }, h("div", { class: "title", dir: "auto" }, human(r.title)), h("div", { class: "meta" }, r.status ? pill(r.status) : null, r.updated ? h("span", {}, ago(r.updated)) : null))))) : null,
      h("div", { class: "row-flex" }, h("button", { class: "btn sm", onclick: () => researchPicker({ product: p.id, problem: p.problem }) }, icon("chart", "sm"), "מחקר נתונים")),
      evidenceRest.length ? h("details", { class: "card pad" }, h("summary", {}, "ראיות כלליות"), h("div", { class: "mt" }, md(evidenceRest.join("\n")))) : null,
      p.notes ? h("details", { class: "card pad" }, h("summary", {}, "הערות"), h("div", { class: "mt" }, md(p.notes))) : null,
      p.supplier_questions ? h("details", { class: "card pad" }, h("summary", {}, "שאלות לספקים"), h("div", { class: "mt" }, md(p.supplier_questions))) : null,
      await connections("product", p, rel)),
    metaLine(p),
  ];
}

async function route(o = {}) {
  const [view, id] = (location.hash.slice(1) || "overview").split("/");
  const n = ++ROUTING;
  pulse({ soft: true });
  const quiet = o.quiet && document.getElementById("main") && $root.dataset.view === view;
  const scroll = window.scrollY;
  // A link straight to a record opens the list with the record on top, so closing the record lands on the list.
  if (id && view !== "product" && (SCHEMA.types[view] || view === "agent" || view === "run")) history.replaceState(null, "", `#${view === "agent" || view === "run" ? "agents" : view}`);
  const main = quiet ? document.getElementById("main") : shell(view);
  $root.dataset.view = view;
  if (view !== "ask") CURRENT = { view, type: SCHEMA.types[view] ? view : null, id: null };
  let content;
  try {
    if (view === "overview" || !view) content = await viewOverview();
    else if (view === "ask") content = viewAsk(id);
    else if (view === "inbox") content = await viewInbox();
    else if (view === "phases") content = await viewPhases();
    else if (view === "agents") content = await viewAgents();
    else if (view === "settings") content = await viewSettings();
    else if (view === "users") content = await viewUsers();
    else if (view === "product") content = id ? await viewProductPage(id) : await viewProducts();
    else if (view === "research") { content = await viewResearch(); if (id) setTimeout(() => openRecordById("research", id)); }
    else if (view === "agent" || view === "run") { content = await viewAgents(); if (id) setTimeout(() => openRecordById(view, id)); }
    else if (SCHEMA.types[view]) content = await viewList(view, id);
    else content = await viewOverview();
  } catch (e) {
    if (e.message === "signed_out") return;
    content = h("div", { class: "card empty" }, icon(navigator.onLine ? "alert" : "wifioff"), h("b", {}, navigator.onLine ? "משהו לא נטען" : "אין חיבור, ואין עותק שמור של המסך הזה"), h("p", { class: "small" }, navigator.onLine ? e.message : "המסך ייטען כשהחיבור יחזור."), h("button", { class: "btn sm", onclick: () => route() }, "לנסות שוב"));
  }
  if (n !== ROUTING) return;
  const paint = () => {
    main.replaceChildren(...[content].flat(Infinity).filter(Boolean));
    if (view !== "ask") main.append(h("button", { class: "fab", "aria-label": "העוזר", title: "העוזר (מקש /)", onclick: () => openAssistant() }, icon("spark")));
    if (quiet) window.scrollTo(0, scroll);
  };
  if (!quiet && document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(paint); else paint();
  paintBadges();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !SHEETS.length && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); openAssistant(); }
});

// The browser's history: back closes the sheet on top; anything else is a new screen.
let LAST_POP = 0;
function onPop(e) {
  LAST_POP = performance.now();
  if (SKIP_NAV > 0) { SKIP_NAV--; const f = AFTER_NAV.shift(); if (f) f(); return; }
  const top = SHEETS[SHEETS.length - 1];
  const n = e.state && e.state.shq === "sheet" ? e.state.n : 0;
  if (top && top.seq > n && location.href === top.prevHref) { top.close(false, true); return; }
  closeAllSheets(); route();
}
function onHash() { if (performance.now() - LAST_POP < 400) return; closeAllSheets(); route(); }
function closeAllSheets() { for (const sh of [...SHEETS].reverse()) sh.close(true, true); }

// ---------- the pulse: badges, new notifications, approvals, while the app is open ----------
let PULSE_TIMER = null, PULSE_BUSY = false;
let PULSE_LAST = 0;
async function pulse(o = {}) {
  if (PULSE_BUSY || document.hidden || !ME) return;
  if (o.soft && Date.now() - PULSE_LAST < 15000) return;
  PULSE_BUSY = true; PULSE_LAST = Date.now();
  try {
    const was = PULSE.unread;
    const p = await get("pulse");
    PULSE = p; paintBadges();
    if (p.unread > was && was !== null) announce(p.unread - was);
  } catch {} finally { PULSE_BUSY = false; }
}
// A new notification while the app is open: a banner at the top, like the phone's own.
async function announce(n) {
  const { items } = await get("notifs", { limit: n }).catch(() => ({ items: [] }));
  const x = items.find((i) => !i.read);
  if (!x || $root.dataset.view === "inbox") { if ($root.dataset.view === "inbox") route({ quiet: true }); return; }
  const el = h("a", { class: `heads-up k-${x.kind}`, href: x.url.replace(/^\//, "") || "#inbox", onclick: async () => { el.remove(); await post({ op: "notif_read", ids: [x.id] }).catch(() => {}); pulse(); } },
    h("span", { class: "avatar" }, icon(KIND_ICON[x.kind] || "bell")), h("div", { class: "grow" }, h("b", { dir: "auto" }, human(x.title)), x.body ? h("span", { class: "small", dir: "auto" }, human(x.body)) : null));
  document.body.append(el);
  haptic(12);
  requestAnimationFrame(() => el.classList.add("in"));
  let y0 = null;
  el.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener("touchmove", (e) => { if (y0 != null && e.touches[0].clientY < y0 - 20) el.remove(); }, { passive: true });
  setTimeout(() => { el.classList.remove("in"); setTimeout(() => el.remove(), 300); }, 6000);
}
function startPulse() {
  clearInterval(PULSE_TIMER);
  PULSE_TIMER = setInterval(pulse, 45000);
  pulse();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && ME) { pulse(); syncPush(); } });
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.op === "push") pulse();
  if (d.op === "nav" && d.url) { const u = new URL(d.url, location.origin); if (u.hash && u.hash !== location.hash) location.hash = u.hash.slice(1); else if (u.hash) route(); }
});

// ---------- offline ----------
let FROM_CACHE = null; // when the last answer came from the device's copy: its time
function paintOffline() {
  const bar = document.querySelector(".offline-bar");
  if (!bar) return;
  const off = !navigator.onLine || FROM_CACHE;
  bar.classList.toggle("hide", !off);
  bar.lastChild.textContent = !navigator.onLine ? "אין חיבור. מוצג מה שנשמר במכשיר." : FROM_CACHE ? `השרת לא ענה. מוצג עותק מ${ago(FROM_CACHE)}.` : "";
}
window.addEventListener("online", () => { FROM_CACHE = null; paintOffline(); route({ quiet: true }); pulse(); });
window.addEventListener("offline", paintOffline);

// ---------- gestures ----------
// Swipe in from the right edge (the start side in Hebrew) goes back, as in native apps; the installed app has no browser
// back button. Pull down at the top of a screen refreshes it.
(function gestures() {
  let sx = null, sy = 0, edge = false, pull = null, ind = null;
  document.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    sx = t.clientX; sy = t.clientY;
    edge = t.clientX > window.innerWidth - 22 || t.clientX < 22;
    pull = !SHEETS.length && window.scrollY <= 0 && document.getElementById("main") && !e.target.closest("textarea, input, .chat, .composer") ? t.clientY : null;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (pull == null) return;
    const dy = e.touches[0].clientY - pull;
    if (dy <= 0 || window.scrollY > 0) return;
    if (!ind) { ind = h("div", { class: "ptr" }, icon("refresh")); document.body.append(ind); }
    const d = Math.min(dy * 0.5, 90);
    ind.style.transform = `translateY(${d}px) rotate(${d * 4}deg)`;
    ind.classList.toggle("ready", d >= 64);
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0];
    if (edge && sx != null) {
      const dx = sx > window.innerWidth / 2 ? sx - t.clientX : t.clientX - sx;
      if (dx > 70 && Math.abs(t.clientY - sy) < 60) {
        haptic(6);
        if (SHEETS.length) SHEETS[SHEETS.length - 1].close();
        else if (history.length > 1 && location.hash && location.hash !== "#overview") history.back();
      }
    }
    if (ind) {
      const ready = ind.classList.contains("ready");
      const el = ind; ind = null;
      if (ready) { el.classList.add("spin-it"); haptic(10); Promise.all([route({ quiet: true }), pulse()]).finally(() => el.remove()); } else el.remove();
    }
    sx = null; pull = null; edge = false;
  });
})();

// The keyboard on a phone covers the bottom of the screen without resizing it: --kb is its height, so the assistant's
// composer and sheets stay above it.
if (window.visualViewport) {
  const kb = () => { const v = window.visualViewport; const k = Math.max(0, window.innerHeight - v.height - v.offsetTop); document.documentElement.style.setProperty("--kb", `${Math.round(k)}px`); document.body.classList.toggle("kb-open", k > 80); };
  window.visualViewport.addEventListener("resize", kb); window.visualViewport.addEventListener("scroll", kb);
}

async function boot(to) {
  try {
    if (location.hash.startsWith("#invite/")) return showInvite(location.hash.slice(8));
    SCHEMA = await get("schema");
    ME = SCHEMA.me;
    phaseLabels();
    [OV] = await Promise.all([get("overview"), loadNames()]);
    COUNTS = OV.counts;
    PULSE.approvals = PENDING = (OV.approvals_pending || []).length;
    if (to) history.replaceState(null, "", `#${to}`);
    window.onhashchange = onHash;
    window.onpopstate = onPop;
    route();
    startPulse();
    syncPush();
  } catch (e) { if (e.message !== "signed_out") $root.replaceChildren(h("div", { class: "login" }, h("div", { class: "card empty" }, icon(navigator.onLine ? "alert" : "wifioff"), h("b", {}, navigator.onLine ? "לא הצלחתי להתחבר לשרת" : "אין חיבור לאינטרנט"), h("p", { class: "small" }, navigator.onLine ? e.message : "Store HQ ייפתח כשהחיבור יחזור."), h("button", { class: "btn", onclick: () => boot() }, "לנסות שוב")))); }
}
boot();
