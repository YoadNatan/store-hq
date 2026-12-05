// Store HQ · the agents: Claude doing the business's recurring jobs with the app's own tools (tools.js), on a schedule,
// when started from the app, or when Claude (through the connector) runs one. Also "Ask Claude" inside the app.
//
// A run is a manual tool-use loop on the Messages API (model AGENT_MODEL, Claude Opus 5.5 by default, adaptive
// thinking, effort AGENT_EFFORT or medium, server-side refusal fallbacks on), plus Anthropic's web search when the
// agent has web on. Agents can read and write the app's records and run the approved Apify actors; they can't delete,
// change agents or start other agents. Every run is a "run" record with its steps and token usage.
//
// Before each run Claude gets the standing rules and the latest learnings, so the agents learn from what the business
// has learned.
//
// Schedules are in Israel time. The clock (api/tick.js) is Vercel cron: once a day on the Hobby plan (vercel.json), so
// a due agent runs at that tick whatever its hour; with CRON_MODE=frequent (Pro plan, cron every 10–60 minutes) each
// agent waits for its hour.
"use strict";
const S = require("./store.js");
const M = require("./model.js");
const T = require("./tools.js");
const H = require("./http.js");

const RULES = `You work for an Israeli Shopify dropshipping brand (first niche: pets). The owner writes Hebrew: write Hebrew in every record and summary.
Standing rules from the owner:
- Build a brand around one real, painful problem that people provably spend money on. Never invent pains, numbers or evidence; mark guesses as guesses.
- Respect copyright strictly. From competitors keep only abstract structure (hook type, angle, proof type, format). Never store or reuse their wording, footage, images, music, logos or brand names, and never use their creative as an AI generation reference. Our creative is written fresh.
- Israel regulation: cosmetics need Ministry of Health notification; health claims are supervised; medical devices and vet products are regulated. Flag these.
- Store aggregated insights and short paraphrases only, never raw review text.
- Prefer updating an existing record to creating a duplicate: look first (search, list_records).
- Every stage should learn: read get_learnings before deciding, and when a run teaches something durable, save it as a learning with its evidence.
- You can't spend money, publish, change ads or message customers. Propose those as tasks for the owner.`;

const TEMPLATES = [
  {
    key: "pain_researcher", name: "חוקר כאבים", schedule: "weekly", weekday: 0, hour: 8, web: "yes",
    instructions: `מצא כאבים אמיתיים בנישת חיות המחמד (כלבים וחתולים) שאנשים בישראל ובעולם מוציאים עליהם כסף.
1. קרא את הבעיות הקיימות (list_records problem) ואת הלקחים (get_learnings research) כדי לא לחזור על עצמך.
2. חפש ברשת ביקורות, פורומים ושרשורים (Reddit, אמזון, קבוצות פייסבוק ציבוריות) על מוצרים בנישה. אפשר להריץ junglee/amazon-reviews-scraper על מוצר אחד מוביל (מוגבל ל-10 ביקורות בתוכנית החינמית).
3. קבץ את התלונות לכאבים. לכל כאב: שכיחות, חומרה 1–5, סימני הוצאה, פתרונות שנכשלו ולמה, מי סובל, 2–3 קישורי ראיה, ודגל רגולציה.
4. שמור או עדכן בעיות (save_record problem). בסוף כתוב סיכום קצר: 3 הכאבים החזקים השבוע ומה השתנה.`,
  },
  {
    key: "product_scorer", name: "מנקד מוצרים", schedule: "daily", hour: 9, web: "yes",
    instructions: `נקד מוצרים במודל product-scorer.
1. מצא מוצרים בשלב idea/research בלי ציון או עם ציון חלקי (list_records product).
2. לכל אחד אסוף ראיות לכל קריטריון (חיפוש ברשת, Google Trends ישראל דרך apify/google-trends-scraper, unit_economics למרווח במחיר ש״ח ריאלי כולל מע״מ ומשלוח).
3. קבע ציונים רק מראיות (score_product), עם הסיכון העיקרי והבדיקה הזולה ביותר. אל תנחש קריטריון בלי ראיה.
4. אם יש 5+ מוצרים שהוכרעו בניסויים, הרץ recalibrate_scoring.
5. סכם: הדירוג המעודכן ומה הייתי בודק עכשיו.`,
  },
  {
    key: "hook_analyst", name: "מנתח הוקים", schedule: "weekly", weekday: 2, hour: 8, web: "yes",
    instructions: `בנה את ספריית ההוקים מתוך מודעות שרצות הרבה זמן בנישה (מדד לרווחיות).
1. הרץ codebyte/tiktok-creative-center-top-ads על קטגוריית Pets (ארה״ב/בריטניה, 30 יום) או השתמש בחיפוש.
2. לכל מודעה רלוונטית חלץ רק DNA מופשט: סוג הוק ב-3 שניות הראשונות, הכאב, ההבטחה, סוג ההוכחה, פורמט, הצעה ו-CTA, ימי ריצה ומספר וריאציות.
3. שמור תבנית מופשטת אחת לכל מודעה (save_record hook, source=competitor), למשל: "שאלה על [כאב] ואז הדגמה קרובה של [מנגנון] ואז הוכחה חברתית במספרים". אסור לשמור ניסוח, תמונות, צילומים או שם מותג.
4. דרג תבניות: קודם לפי התוצאות שלנו (our_ctr, our_cpa), ואז לפי אורך חיים אצל מתחרים.`,
  },
  {
    key: "creative_briefer", name: "כותב בריפים", schedule: "manual", hour: 10, web: "no",
    instructions: `כתוב בריפים מקוריים לקריאייטיב עבור מוצרים בשלב testing או sourcing.
1. קרא את המוצר, הבעיה שלו, את תבניות ההוקים המובילות ואת הלקחים בתחום creative.
2. לכל מוצר כתוב 3 בריפים שונים (save_record creative, status=brief): כל אחד מבוסס תבנית הוק אחרת, עם תסריט וידאו של 15–30 שניות בעברית, טקסט על המסך, שוטים, ופרומפט לייצור תמונה/וידאו ב-AI מהמוצר שלנו בלבד.
3. הכל מקורי. בלי ניסוח, תמונות או סגנון מזוהה של מתחרים.`,
  },
  {
    key: "campaign_analyst", name: "אנליסט קמפיינים", schedule: "daily", hour: 8, web: "no",
    instructions: `נתח את הניסויים והקמפיינים.
1. קרא ניסויים פעילים, קמפיינים, ואת הלקחים בתחום campaign.
2. לכל ניסוי: האם יש מספיק נתונים להכרעה (לפחות הוצאה של CPA יעד אחד או שניים)? השווה ל-break-even מ-unit_economics.
3. אם ניסוי הוכרע, עדכן outcome ו-learning (זה יוצר לקח). אם ההכרעה ברורה אבל דורשת פעולה בפלטפורמה (עצירה, הגדלת תקציב), צור משימה לבעלים: אתה לא משנה מודעות.
4. עדכן our_ctr/our_cpa בתבניות ההוק שהקריאייטיב שלהן רץ.
5. סכם: מה לעצור, מה להגדיל, מה לבדוק הבא.`,
  },
  {
    key: "order_tracker", name: "מעקב הזמנות", schedule: "daily", hour: 7, web: "no",
    instructions: `שמור על ההזמנות.
1. אם Shopify מחובר, הרץ sync_shopify_orders.
2. מצא הזמנות במצב new יותר מיום (לא הוזמנו מהספק), הזמנות בלי מספר מעקב יותר מ-5 ימים, והזמנות במצב issue.
3. לכל אחת צור משימה (area=orders) אם אין כבר משימה פתוחה עליה.
4. סכם: כמה הזמנות, כמה תקועות, ומה דורש פעולה היום.`,
  },
];

const israel = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(d || new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
};

async function install(key, by) {
  const t = TEMPLATES.find((x) => x.key === key || x.name === key);
  if (!t) throw Object.assign(new Error(`No template ${key}. Templates: ${TEMPLATES.map((x) => x.key).join(", ")}.`), { status: 400 });
  const existing = (await M.list("agent")).find((a) => a.name === t.name);
  if (existing) return { already: true, agent: existing };
  const { key: _k, ...fields } = t;
  return { agent: await M.save("agent", fields, null, by || "owner") };
}

// ---------- the Claude loop ----------
let client = null;
function anthropic() {
  if (client) return client;
  if (!H.env("ANTHROPIC_API_KEY")) throw Object.assign(new Error("ANTHROPIC_API_KEY is not set: agents and Ask Claude are off."), { status: 503 });
  const Anthropic = require("@anthropic-ai/sdk");
  client = new (Anthropic.default || Anthropic)();
  return client;
}
const MODEL = () => H.env("AGENT_MODEL") || "claude-opus-5-5";
const EFFORT = () => H.env("AGENT_EFFORT") || "medium";
const short = (v, n) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s && s.length > n ? `${s.slice(0, n)}…` : s; };

async function systemPrompt(extra) {
  const learnings = await M.list("learning", null, 15);
  const ov = await M.overview();
  return [
    RULES,
    `Today (Israel): ${israel().date}.`,
    `Current state: ${JSON.stringify({ counts: ov.counts, products_by_stage: ov.products_by_stage, top_products: ov.top_products, tests: ov.tests, orders_30d: ov.orders_30d })}`,
    learnings.length ? `Latest learnings (newest first):\n${learnings.map((l) => `- [${l.topic || "-"}/${l.confidence || "-"}] ${short(l.insight, 300)}`).join("\n")}` : "No learnings recorded yet.",
    extra || "",
  ].filter(Boolean).join("\n\n");
}

// Runs the loop on `messages` (mutated: every response is appended unchanged). Returns { text, steps, usage, stop }.
async function loop({ messages, system, ctx, web, budgetMs }) {
  const c = anthropic();
  const tools = [...T.claudeList(ctx)];
  if (web) tools.push({ type: "web_search_20260318", name: "web_search", max_uses: 8 });
  const t0 = Date.now();
  const steps = [];
  const usage = { input: 0, output: 0, cache_read: 0 };
  let container, text = "", stop = "";
  for (let i = 0; i < 30; i++) {
    if (Date.now() - t0 > (budgetMs || 240000)) { stop = "time_budget"; break; }
    const res = await c.beta.messages.create({
      model: MODEL(), max_tokens: 16000, system, tools, messages,
      thinking: { type: "adaptive" }, output_config: { effort: EFFORT() },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      ...(container ? { container } : {}),
    });
    usage.input += res.usage?.input_tokens || 0; usage.output += res.usage?.output_tokens || 0; usage.cache_read += res.usage?.cache_read_input_tokens || 0;
    if (res.container?.id) container = res.container.id;
    stop = res.stop_reason;
    if (stop === "refusal") { text = "הבקשה נדחתה על ידי מסנני הבטיחות."; break; }
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) {
      if (b.type === "server_tool_use") steps.push({ tool: b.name, input: short(b.input, 300) });
      if (b.type === "fallback") steps.push({ note: `fallback ${b.from?.model} → ${b.to?.model}` });
    }
    const said = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (said) text = said;
    if (stop === "pause_turn") continue;
    if (stop !== "tool_use") break;
    const calls = res.content.filter((b) => b.type === "tool_use");
    const results = await Promise.all(calls.map(async (b) => {
      const r = await T.call(ctx, b.name, b.input);
      steps.push({ tool: b.name, input: short(b.input, 300), ok: r.ok, result: short(r.ok ? r.result : r.error, 300) });
      return { type: "tool_result", tool_use_id: b.id, content: short(r.ok ? r.result : r.error, 80000), ...(r.ok ? {} : { is_error: true }) };
    }));
    messages.push({ role: "user", content: results });
  }
  return { text, steps, usage, stop };
}

// ---------- agent runs ----------
async function runAgent(agent, opts) {
  const o = opts || {};
  const lockKey = `lock:agent:${agent.id}`;
  if (!(await S.claim(lockKey, { at: Date.now() }, 600))) return { skipped: true, reason: "הסוכן כבר רץ." };
  const started = new Date().toISOString();
  let run = await M.save("run", {}, null, "app").catch(() => null);
  // run records are read-only for tools, so the app writes them directly
  const write = async (fields) => { run = { ...run, ...fields, updated: new Date().toISOString() }; await S.hset("rec:run", run.id, run); };
  await write({ agent: agent.id, trigger: o.trigger || "owner", status: "running", started });
  try {
    const ctx = { via: "agent", by: `agent:${agent.id}` };
    const system = await systemPrompt(`You are the agent "${agent.name}". End with a short Hebrew summary of what you did and found (it is saved as the run's summary).`);
    const messages = [{ role: "user", content: `${agent.instructions}${o.note ? `\n\nהערה לריצה הזו: ${o.note}` : ""}` }];
    const r = await loop({ messages, system, ctx, web: agent.web !== "no" });
    const status = r.stop === "end_turn" ? "done" : r.stop === "refusal" ? "refused" : `stopped (${r.stop})`;
    await write({ status, finished: new Date().toISOString(), summary: r.text.slice(0, 20000), steps: r.steps.slice(0, 200), usage: r.usage });
  } catch (e) {
    await write({ status: "failed", finished: new Date().toISOString(), summary: String(e && e.message ? e.message : e).slice(0, 2000) });
  } finally {
    await S.del(lockKey);
  }
  const a = await M.get("agent", agent.id);
  if (a) await S.hset("rec:agent", a.id, { ...a, last_run: run.started, last_status: run.status });
  await S.push("log", { at: new Date().toISOString(), by: `agent:${agent.id}`, type: "run", id: run.id, action: run.status, title: agent.name });
  return run;
}

async function runByRef(ref, opts) {
  const agents = await M.list("agent");
  const a = agents.find((x) => x.id === ref) || agents.find((x) => x.name === ref) || agents.find((x) => x.name.includes(String(ref)));
  if (!a) throw Object.assign(new Error(`No agent "${ref}". Agents: ${agents.map((x) => `${x.id} ${x.name}`).join(", ") || "none yet (install_agent)"}.`), { status: 404 });
  return runAgent(a, opts);
}

// Which agents are due now. clock: cfg "clock" { <agentId>: last scheduled date }.
async function due(now) {
  const t = israel(now);
  const frequent = H.env("CRON_MODE") === "frequent";
  const clock = (await S.hget("cfg", "clock")) || {};
  return (await M.list("agent")).filter((a) => {
    if (a.enabled === "no" || !["daily", "weekly"].includes(a.schedule)) return false;
    if (clock[a.id] === t.date) return false;
    if (a.schedule === "weekly" && Number(a.weekday ?? 0) !== t.weekday) return false;
    if (frequent && t.hour < Number(a.hour ?? 8)) return false;
    return true;
  });
}
async function tick(budgetMs) {
  const t0 = Date.now();
  const list = await due();
  const out = { due: list.length, ran: [], left: 0 };
  const clock = (await S.hget("cfg", "clock")) || {};
  for (const a of list) {
    if (Date.now() - t0 > (budgetMs || 30000)) { out.left++; continue; }
    clock[a.id] = israel().date;
    await S.hset("cfg", "clock", clock);
    const r = await runAgent(a, { trigger: "schedule" });
    out.ran.push({ agent: a.id, status: r.status || r.reason });
  }
  return out;
}

// ---------- Ask Claude (in the app) ----------
// The conversation lives in the store (chat:<id>, a day) so every response goes back unchanged.
async function chat(id, text) {
  const cid = /^[\w-]{8,64}$/.test(String(id || "")) ? id : require("crypto").randomBytes(9).toString("base64url");
  const messages = (await S.getJSON(`chat:${cid}`)) || [];
  messages.push({ role: "user", content: String(text || "").slice(0, 20000) });
  const system = await systemPrompt("You are the owner's assistant inside Store HQ. Answer briefly in Hebrew. Change records only when the owner asks you to.");
  const r = await loop({ messages, system, ctx: { via: "app", by: "claude" }, web: true, budgetMs: 200000 });
  await S.setJSON(`chat:${cid}`, messages, 86400);
  return { id: cid, text: r.text, steps: r.steps, stop: r.stop };
}

module.exports = { TEMPLATES, RULES, install, runAgent, runByRef, due, tick, chat, israel, loop };
