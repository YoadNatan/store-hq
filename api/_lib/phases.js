// Store HQ · the plan, phase by phase: what happens when, what runs by itself and what waits for a person.
//
// The phases follow the business plan (https://claude.ai/artifact/EryDVBuj53DaPYP7ePVeps): each ends in a milestone
// task ("אבן דרך N"). A task belongs to a phase by its "phase" field; a task without one is placed by its due date, or
// by its area. Status is computed from the tasks, the milestone and the dates, so the screen is never edited by hand.
"use strict";
const M = require("./model.js");

const PHASES = [
  {
    key: "p0", n: 0, name: "תשתית ועסק רשום", start: "2026-12-05", end: "2026-12-14", milestone: "אבן דרך 0",
    goal: "אפשר לגבות כסף: עוסק מורשה, חשבון בנק עסקי, חשבונות פרסום על שם העסק, ו-Store HQ עובד עם הסוכנים.",
    auto: ["מכין פעולות מכין כל הרשמה וטופס עם קישורים וערכים להעתקה", "המנהל הראשי כותב סיכום יומי, מריץ מחקר לפי הצורך ומפעיל סוכנים", "שעון הסוכנים רץ כל שעה"],
    owner: ["פתיחת עוסק מורשה ובחירת רו״ח", "חשבון בנק וכרטיס לעסק", "פתיחת Meta Business ו-TikTok for Business"],
    agents: ["מכין פעולות", "המנהל הראשי"],
  },
  {
    key: "p1", n: 1, name: "אימות ביקוש ומתחרים", start: "2026-12-05", end: "2026-12-24", milestone: "אבן דרך 1",
    goal: "הוכחה שיש ביקוש בישראל ושאין מתחרה שמוכר את אותה הבטחה: נפחי חיפוש בעברית, מתחרים, מודעות, ציון המוצר נשאר מעל 4.",
    auto: ["חוקר כאבים כורה כאבים ומחירים מביקורות ופורומים", "חוקר מתחרים מוצא מתחרים בישראל ובעולם ובודק כל אחד כל שבוע (מחירים, מוצרים חדשים, מלאי)", "מנתח הוקים שומר מבנה מופשט ממודעות שרצות הרבה זמן", "מנקד מוצרים מעדכן ציונים מהראיות"],
    owner: ["בדיקה בדפדפן לאתרים שחוסמים (לחיצה אחת, Claude עושה)", "צפייה בספריית המודעות כשמתבקש"],
    agents: ["חוקר כאבים", "חוקר מתחרים", "מנתח הוקים", "מנקד מוצרים"],
  },
  {
    key: "p2", n: 2, name: "ספקים ודוגמאות", start: "2026-12-05", end: "2027-01-03", milestone: "אבן דרך 2",
    goal: "ספק ראשי בלי מינימום הזמנה ששולח לישראל תוך 14 יום, מידות שתואמות את הטבלה, וספק גיבוי.",
    auto: ["צייד ספקים מוצא ומשווה ספקים בלי מינימום", "טיוטות פנייה לכל ספק, תזכורות וקריאת תשובות", "פסילה אוטומטית של ספק עם מינימום"],
    owner: ["אישור שליחת הפניות (אישור אחד)", "אישור תקציב דוגמאות והזמנתן", "מדידת הדוגמאות כשהן מגיעות"],
    agents: ["צייד ספקים", "מכין פעולות"],
  },
  {
    key: "p3", n: 3, name: "מותג", start: "2026-12-15", end: "2026-12-28", milestone: "אבן דרך 3",
    goal: "שם, לוגו, הבטחה וטון מאושרים; סימן מסחר נבדק ודומיין נרכש.",
    auto: ["הצעות שם ובדיקת דומיין וסימן מסחר", "בודק ציות ומותג עובר על הטענות"],
    owner: ["בחירת שם ולוגו (החלטת מותג)", "רכישת הדומיין"],
    agents: ["בודק ציות ומותג", "כותב חנות"],
  },
  {
    key: "p4", n: 4, name: "חנות Shopify", start: "2026-12-15", end: "2027-01-10", milestone: "אבן דרך 4",
    goal: "החנות מוכנה ורכישת ניסיון אמיתית עברה: תשלום, חשבונית, הזמנה מהספק ומייל משלוח.",
    auto: ["כותב חנות כותב דפי מוצר וחובה כטיוטה", "בדיקת החנות: עברית, ₪, RTL, עמודים", "מוצא המידה בדף המוצר"],
    owner: ["פתיחת Shopify ותשלום (אישור כסף)", "בחירת סליקה", "אישור פרסום דפים ומדיניות", "רכישת ניסיון"],
    agents: ["כותב חנות", "בודק ציות ומותג"],
  },
  {
    key: "p5", n: 5, name: "תוכן וקריאייטיב", start: "2026-12-20", end: "2027-01-17", milestone: "אבן דרך 5",
    goal: "9 קריאייטיבים מקוריים ב-3 זוויות, עברו בדיקת ציות ואושרו.",
    auto: ["כותב בריפים כותב בריפים מקוריים מהוקים מופשטים", "מפיק קריאייטיב מכין הפקה עם כלי AI", "בודק ציות לפני כל פרסום"],
    owner: ["אישור קריאייטיבים לפרסום", "תקציב ליוצרי UGC"],
    agents: ["כותב בריפים", "מפיק קריאייטיב", "בודק ציות ומותג"],
  },
  {
    key: "p6", n: 6, name: "השקה רכה", start: "2027-01-11", end: "2027-01-20", milestone: "אבן דרך 6",
    goal: "10–20 הזמנות ראשונות: 90% הגיעו תוך 14 יום, פחות מ-15% החלפות מידה.",
    auto: ["מעקב הזמנות מסנכרן הזמנות ובודק משלוחים", "שירות לקוחות מכין תשובות", "אישור מידה אחרי הזמנה"],
    owner: ["אישור תקציב השקה", "אישור תבניות מענה ללקוחות (פעם אחת)"],
    agents: ["מעקב הזמנות", "שירות לקוחות"],
  },
  {
    key: "p7", n: 7, name: "ניסוי מודעות ושער סקייל", start: "2027-01-18", end: "2027-02-15", milestone: "אבן דרך 7",
    goal: "ROAS מעל 2.0 על 30 רכישות לפחות. עברנו: מגדילים. לא עברנו: זווית אחרת או מוצר הבא.",
    auto: ["אנליסט קמפיינים קורא תוצאות וממליץ", "שומר תקציב עוצר חריגות (דרך בקשת אישור)", "ניסויים נסגרים עם לקח"],
    owner: ["אישור תקציב הניסוי", "העלאת מודעות (עד חיבור API)"],
    agents: ["אנליסט קמפיינים", "שומר תקציב"],
  },
  {
    key: "p8", n: 8, name: "צמיחה ל-20 הזמנות ביום", start: "2027-02-16", end: "2027-05-31", milestone: "אבן דרך 8",
    goal: "20 הזמנות ביום, סל ממוצע 209 ₪, מוצרים נלווים וסדרת מיילים.",
    auto: ["כספים מחשב רווח ורזרבת מע״מ", "מנקד מוצרים מכייל את המודל מתוצאות אמיתיות", "חוקר מתחרים ממשיך לעקוב"],
    owner: ["החלטות תקציב גדולות", "מלאי מקומי כשהקצב יציב"],
    agents: ["כספים", "מנקד מוצרים", "חוקר מתחרים"],
  },
  {
    key: "p9", n: 9, name: "300 אלף ₪ בחודש", start: "2027-06-01", end: "2027-12-31", milestone: "אבן דרך 9",
    goal: "כ-48 הזמנות ביום. מותג שני או ערוץ נוסף לפי מה שהמודל למד.",
    auto: ["כל הסוכנים", "כיול המודל מכל מוצר שהוכרע"],
    owner: ["כיוון אסטרטגי ותקציבים"],
    agents: ["המנהל הראשי"],
  },
];
const KEYS = PHASES.map((p) => p.key);
const AREA_PHASE = { research: "p1", product: "p2", store: "p4", creative: "p5", orders: "p6", campaigns: "p7", ops: "p0" };

function phaseOf(t) {
  if (t.phase && KEYS.includes(t.phase)) return t.phase;
  const m = /אבן דרך (\d+)/.exec(String(t.title || ""));
  if (m && KEYS.includes(`p${m[1]}`)) return `p${m[1]}`;
  if (t.due) {
    // the phase this due date falls in, preferring the one of the task's area when several overlap
    const fits = PHASES.filter((p) => t.due >= p.start && t.due <= p.end);
    if (fits.length) return (fits.find((p) => p.key === AREA_PHASE[t.area]) || fits[fits.length - 1]).key;
    if (t.due > PHASES[PHASES.length - 1].end) return PHASES[PHASES.length - 1].key;
  }
  return AREA_PHASE[t.area] || "p0";
}

const israelDay = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

async function list() {
  const today = israelDay();
  const tasks = await M.list("task");
  const actions = (await M.list("action")).filter((a) => ["ready", "needs_approval", "waiting_reply"].includes(a.status));
  const agents = await M.list("agent");
  const auto = await require("./agents.js").autoRuns();
  const runs = (await M.list("run")).sort((a, b) => String(b.started || "").localeCompare(String(a.started || "")));
  const out = PHASES.map((p) => {
    const mine = tasks.filter((t) => phaseOf(t) === p.key);
    const milestone = mine.find((t) => String(t.title).startsWith(p.milestone));
    const work = mine.filter((t) => t !== milestone);
    const done = work.filter((t) => t.status === "done").length;
    const open = work.filter((t) => t.status !== "done").sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const late = open.filter((t) => t.due && t.due < today);
    const ids = new Set(mine.map((t) => t.id));
    const waiting = actions.filter((a) => a.task && ids.has(a.task));
    let status;
    if (milestone && milestone.status === "done") status = "done";
    else if (today > p.end) status = "late";
    else if (today >= p.start) status = late.length ? "at_risk" : "now";
    else status = "next";
    const ag = p.agents.map((name) => {
      const a = agents.find((x) => x.name === name);
      if (!a) return { name, installed: false };
      const r = runs.find((x) => x.agent === a.id);
      return { name, id: a.id, installed: true, enabled: auto && a.enabled !== "no", schedule: a.schedule, last_run: r ? r.started : null, last_status: r ? r.status : null };
    });
    return {
      key: p.key, n: p.n, name: p.name, start: p.start, end: p.end, goal: p.goal, auto: p.auto, owner: p.owner, status,
      milestone: milestone ? { id: milestone.id, title: milestone.title, status: milestone.status, notes: milestone.notes || "" } : null,
      tasks: { total: work.length, done, doing: work.filter((t) => t.status === "doing").length, waiting: work.filter((t) => t.status === "waiting").length, late: late.length },
      open: open.slice(0, 12).map((t) => ({ id: t.id, title: t.title, status: t.status, due: t.due || null, area: t.area || null })),
      waiting_on_you: waiting.slice(0, 8).map((a) => ({ id: a.id, title: a.title, status: a.status, minutes: a.minutes ?? null })),
      agents: ag,
    };
  });
  const current = out.filter((p) => p.status === "now" || p.status === "at_risk" || p.status === "late");
  return { today, phases: out, current: current.map((p) => p.key), next: (out.find((p) => p.status === "next") || {}).key || null };
}

module.exports = { PHASES, KEYS, phaseOf, list };
