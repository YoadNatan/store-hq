// Store HQ · prepared actions ("מוכן לביצוע"): every step that only a person can do, prepared so the person only approves
// and taps. An action carries the direct links, the values to copy, the steps, a drafted message and a prompt for Claude
// in the person's own browser (forms that need their sign-in).
//
// Supplier outreach is the full loop:
//   prepareOutreach  builds one drafted message per supplier (the product's questions + the standing ones), and one
//                    approval request (kind outreach) for the batch. Nothing leaves the app before it is approved.
//   approval         approved → the actions turn "ready" (one tap: Gmail with the message filled in, WhatsApp, or the
//                    supplier's own page with the message to paste); rejected → skipped.
//   markAction       "sent" → waiting for a reply, the supplier becomes "contacted", a follow-up date is set.
//   followUps        (the clock) an unanswered message gets a polite follow-up drafted, at most twice, under the same
//                    approval.
//   recordReply      the reply (pasted, or found by Claude in Gmail) is read into the supplier record: price, shipping,
//                    days, MOQ, branding, per-order dropshipping. A supplier that needs a minimum order is rejected
//                    (the owner's rule).
"use strict";
const M = require("./model.js");
const H = require("./http.js");

const bad = (message, status) => Object.assign(new Error(message), { status: status || 400, code: "bad_input" });
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const USD_ILS = () => Number(H.env("USD_ILS")) || 3.7;
const FOLLOW_UP_DAYS = 4, MAX_FOLLOW_UPS = 2;
const OPEN = ["needs_approval", "ready", "waiting_reply"];
const SENDS = ["outreach", "form"];

// The questions every supplier gets (the owner's rules: no MOQ, automated per-order dropshipping to Israel).
const STANDING_QUESTIONS = [
  "Do you accept single-unit orders with no minimum order quantity (MOQ = 1), shipped one by one to our customers in Israel (dropshipping)?",
  "Can orders be placed automatically (Shopify app, API, CJ/DSers-style integration, or a daily order sheet), with tracking numbers returned?",
  "What is your unit price for single orders, and the shipping cost and delivery time to Israel (door to door, with tracking)? Which carrier?",
  "Can you ship in plain or branded packaging with our own insert card, without a minimum? If there is a minimum for branded packaging, what is it?",
  "How long is your processing time before an order ships?",
  "What happens with defective or wrong items (replacement, refund, who pays the return)?",
  "Can we order one sample to our address in Israel first, and at what cost?",
];

const lines = (t) => String(t || "").split(/\r?\n/).map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
const emailIn = (s) => (String(s || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i) || [])[0] || "";
const phoneIn = (s) => { const m = String(s || "").match(/(?:\+|00)\d[\d\s-]{7,}\d/); return m ? m[0].replace(/[^\d+]/g, "").replace(/^00/, "+") : ""; };
const urlIn = (s) => (String(s || "").match(/https?:\/\/[^\s;,]+/) || [])[0] || "";

function channelFor(sup) {
  const text = `${sup.contact || ""} ${sup.contact_channel || ""}`;
  const email = emailIn(text);
  if (email) return { channel: "email", to: email };
  const phone = /whatsapp|וואטסאפ|ווטסאפ/i.test(text) ? phoneIn(text) : "";
  if (phone) return { channel: "whatsapp", to: phone };
  const url = urlIn(sup.contact) || sup.url || "";
  if (/form|טופס|inquiry|rfi/i.test(text)) return { channel: "form", to: url };
  return { channel: "platform", to: url };
}

function draftMessage(product, sup, extra) {
  const qs = [...lines(product.supplier_questions), ...lines(extra), ...STANDING_QUESTIONS];
  const seen = new Set();
  const unique = qs.filter((q) => { const k = q.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const item = sup.url ? `the item on this page: ${sup.url}` : "your product";
  return {
    subject: (() => { const en = String(product.name).replace(/[^\x20-\x7E]/g, " ").replace(/[^A-Za-z0-9]+$/, "").replace(/\s+/g, " ").trim(); return `Dropshipping inquiry: single orders to Israel${/[A-Za-z]{3}/.test(en) ? ` (${en.slice(0, 60)})` : ""}`; })(),
    message: [
      /cjdropshipping/i.test(`${sup.platform || ""} ${sup.url || ""}`) ? "Hello CJdropshipping team," : `Hello ${String(sup.name).replace(/[^\x20-\x7E]/g, "").split(":")[0].trim() || "there"} team,`,
      "",
      `We are a new online pet brand in Israel and we are interested in ${item}.`,
      "We work with dropshipping only: each customer order is placed with you one by one and shipped directly to the customer in Israel. We do not hold stock.",
      "",
      "Could you please answer these questions:",
      ...unique.map((q, i) => `${i + 1}. ${q}`),
      "",
      "Thank you, we look forward to your reply.",
    ].join("\n"),
  };
}

const FOLLOW_UP = (a, n) => [
  "Hello,",
  "",
  n === 1 ? "Just following up on our message below about single-unit dropshipping orders to Israel. We would be glad to hear from you." : "One last follow-up on our inquiry below. If single orders to Israel are not possible for you, a short reply saying so would help us too.",
  "",
  "----- Previous message -----",
  String(a.message || "").split("----- Previous message -----")[0].trim(),
].join("\n");

function browserPrompt(sup, channel) {
  return [
    `Open ${sup.url || "the supplier's page"} in my browser.`,
    channel === "form" ? "Find the supplier's inquiry / contact form for this product." : "Find the button to message this supplier (Contact Supplier / Send Inquiry / Chat).",
    "Paste the message below exactly as written (subject too, if there is a field). Leave quantity at 1 if asked.",
    "Use only my business details that are already filled in. Do not type passwords, ID numbers or card details; if a sign-in is needed, stop and ask me to sign in.",
    "Stop before pressing Send and show me the filled form, so I press Send myself.",
  ].join("\n");
}

// Builds outreach actions for a product's suppliers and one approval request for the batch.
async function prepareOutreach({ product, suppliers, questions, note }, by) {
  const p = await M.get("product", String(product || ""));
  if (!p) throw bad(`No product ${product}.`, 404);
  const all = (await M.list("supplier")).filter((s) => s.product === p.id);
  const pick = suppliers && suppliers.length ? all.filter((s) => suppliers.includes(s.id)) : all.filter((s) => s.status === "candidate");
  const actions = await M.list("action");
  const out = { product: p.id, created: [], skipped: [] };
  for (const s of pick) {
    if (s.status === "rejected") { out.skipped.push({ id: s.id, why: "נפסל" }); continue; }
    if (s.moq != null && s.moq > 1) { out.skipped.push({ id: s.id, why: `מינימום ${s.moq} (כלל: בלי מינימום)` }); continue; }
    if (actions.some((a) => a.supplier === s.id && a.kind === "outreach" && OPEN.includes(a.status))) { out.skipped.push({ id: s.id, why: "כבר יש פנייה פתוחה" }); continue; }
    const ch = channelFor(s);
    if (!ch.to) { out.skipped.push({ id: s.id, why: "אין ערוץ קשר או קישור" }); continue; }
    const d = draftMessage(p, s, questions);
    const a = await M.save("action", {
      title: `פנייה לספק: ${s.name}`.slice(0, 500), kind: "outreach", status: "needs_approval", area: "product", product: p.id, supplier: s.id,
      channel: ch.channel, to: ch.to, subject: d.subject, message: d.message, minutes: ch.channel === "email" ? 1 : 3,
      why: `לברר מחיר, משלוח וזמן לישראל, מינימום הזמנה ומיתוג עבור ${p.id}, כדי לבחור ספק בלי מינימום.${note ? `\n${note}` : ""}`,
      links: [s.url ? `דף הספק | ${s.url}` : "", urlIn(s.contact) && urlIn(s.contact) !== s.url ? `ערוץ הקשר | ${urlIn(s.contact)}` : ""].filter(Boolean).join("\n"),
      browser_prompt: ch.channel === "email" || ch.channel === "whatsapp" ? null : browserPrompt(s, ch.channel),
    }, null, by);
    out.created.push(a.id);
  }
  if (out.created.length) {
    const ids = out.created.join(", ");
    const ap = await M.save("approval", {
      title: `לשלוח ${out.created.length} פניות לספקים של ${p.name}`.slice(0, 500), kind: "outreach",
      recommendation: `ההודעות מוכנות (באנגלית, עם השאלות על מינימום, דרופשיפינג להזמנה בודדת, משלוח לישראל, מיתוג ודוגמה). אישור הופך אותן ל"מוכן לביצוע": שליחה בלחיצה מ-Gmail, WhatsApp או דף הספק. האישור כולל עד ${MAX_FOLLOW_UPS} תזכורות מנומסות אם אין תשובה תוך ${FOLLOW_UP_DAYS} ימים. אפשר לפתוח כל פעולה ולערוך את ההודעה לפני האישור.`,
      alternatives: "להחזיר לתיקון עם מה לשנות בהודעות, או לדחות ספק מסוים בדף שלו.",
      related: `${ids}, ${p.id}`, cost: 0,
    }, null, by);
    for (const id of out.created) { const a = await M.get("action", id); await M.save("action", { approval: ap.id }, a.id, by); }
    out.approval = ap.id;
  }
  return out;
}

// The other approval an action waits for, or null when approval `id` may decide it. Requests name actions for context
// too (a sample order mentions the message about the same product), and only the action's own request decides it. An
// owner that is already decided or gone no longer holds the action, so a new request can take it over.
async function heldBy(a, id) {
  const owners = String(a.approval || "").match(/\bAP-\d+/g) || [];
  if (owners.includes(id)) return null;
  for (const o of owners) {
    const ap = await M.get("approval", o);
    if (ap && ["pending", "changes"].includes(ap.status)) return o;
  }
  return null;
}

// Called by model.decide() for an approval that names AC- ids. Decides only its own actions (heldBy).
async function onDecision(ap, decision, by) {
  const ids = String(ap.related || "").match(/\bAC-\d+/g) || [];
  const changed = [];
  for (const id of ids) {
    const a = await M.get("action", id);
    if (!a || a.status !== "needs_approval" || await heldBy(a, ap.id)) continue;
    if (decision === "approved") { await M.save("action", { status: "ready", approval: ap.id }, id, by); changed.push(id); }
    if (decision === "rejected") { await M.save("action", { status: "skipped", result: `נדחה ב-${ap.id}: ${ap.decision_note || ""}` }, id, by); changed.push(id); }
  }
  return changed.join(", ");
}

// save() calls this before writing an action: a message to the outside can't become "ready" without an approved request,
// and only a person (or Claude acting for them) marks one as sent.
async function gate(r, existing, by) {
  if (!SENDS.includes(r.kind)) return r;
  const was = existing ? existing.status : null;
  if (r.status === "ready" && was !== "ready") {
    const ap = r.approval ? await M.get("approval", r.approval) : null;
    if (!ap || ap.status !== "approved") r.status = "needs_approval";
  }
  if (String(by || "").startsWith("agent:") && ["waiting_reply", "done"].includes(r.status) && was !== r.status) r.status = was || "needs_approval";
  return r;
}

// sent | done | skipped | ready (reopen)
async function markAction(id, status, note, by) {
  const a = await M.get("action", id);
  if (!a) throw bad(`No action ${id}.`, 404);
  const f = {};
  if (status === "sent") {
    if (SENDS.includes(a.kind) && a.status !== "ready") throw bad(`${id} is not approved for sending yet (${a.status}).`);
    f.status = SENDS.includes(a.kind) ? "waiting_reply" : "done";
    f.sent_at = today();
    if (SENDS.includes(a.kind)) f.follow_up = addDays(today(), FOLLOW_UP_DAYS);
    if (a.supplier) { const s = await M.get("supplier", a.supplier); if (s && s.status === "candidate") await M.save("supplier", { status: "contacted" }, s.id, by); }
  } else if (status === "done" || status === "skipped") {
    f.status = status;
  } else if (status === "ready") {
    f.status = "ready";
  } else throw bad("status: sent, done, skipped or ready.");
  if (note) f.result = `${a.result ? `${a.result}\n` : ""}${today()}: ${String(note).slice(0, 4000)}`;
  const saved = await M.save("action", f, id, by);
  if (a.task && f.status === "done") {
    const open = (await M.list("action")).filter((x) => x.task === a.task && x.id !== id && OPEN.includes(x.status));
    if (!open.length) { const t = await M.get("task", a.task); if (t && t.status !== "done") await M.save("task", { status: "done", notes: `${t.notes ? `${t.notes}\n\n` : ""}בוצע דרך ${id}.` }, t.id, by); }
  }
  return saved;
}

// Reads a supplier's reply into the supplier record. answers can come from the caller (Claude through the connector
// reads the email itself); otherwise Claude (Haiku) reads the pasted text.
const ANSWER_FIELDS = {
  moq: { type: "integer", description: "Minimum order quantity in units (1 if single orders are fine). Omit if not stated." },
  per_order_dropship: { type: "string", enum: ["yes", "no", "unknown"], description: "Will they ship single orders one by one to customers in Israel?" },
  unit_price_usd: { type: "number", description: "Unit price for single orders in USD. Omit if not stated." },
  shipping_usd: { type: "number", description: "Shipping per unit to Israel in USD. Omit if not stated." },
  shipping_days: { type: "integer", description: "Delivery days to Israel (upper end of the range). Omit if not stated." },
  branding: { type: "string", enum: ["yes", "maybe", "no"], description: "Branded packaging / our insert card without a minimum." },
  summary_he: { type: "string", description: "2-4 sentence Hebrew summary of the answers, paraphrased, no names of people." },
  open_questions_he: { type: "string", description: "Hebrew: what they didn't answer, or what to ask next." },
};
async function readReply(text) {
  if (!H.env("ANTHROPIC_API_KEY")) return null;
  const c = require("./agents.js").anthropic();
  const res = await c.messages.create({
    model: "claude-haiku-5-5", max_tokens: 2000,
    system: "You read a supplier's reply to a dropshipping inquiry and fill in only what it actually says. Never guess numbers: leave a field out when the reply doesn't state it. Convert prices to USD only if the reply states another currency and the rate is obvious; otherwise leave them out and say so in open_questions_he.",
    messages: [{ role: "user", content: `The supplier's reply:\n<reply>\n${String(text).slice(0, 20000)}\n</reply>` }],
    output_config: { format: { type: "json_schema", schema: { type: "object", properties: ANSWER_FIELDS, required: ["per_order_dropship", "summary_he"], additionalProperties: false } } },
  });
  const t = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try { return JSON.parse(t); } catch { return null; }
}
async function recordReply(id, reply, answers, by) {
  const a = await M.get("action", id);
  if (!a) throw bad(`No action ${id}.`, 404);
  if (!reply && !answers) throw bad("Give the reply text (reply) or the answers.");
  const got = answers || (reply ? await readReply(reply) : null);
  const f = { reply: reply ? String(reply).slice(0, 20000) : a.reply };
  const out = { action: id, read: !!got };
  if (got && a.supplier) {
    const s = await M.get("supplier", a.supplier);
    const sf = {};
    const rate = USD_ILS();
    if (got.moq != null) sf.moq = Number(got.moq);
    if (got.unit_price_usd != null) sf.unit_cost = Math.round(got.unit_price_usd * rate * 100) / 100;
    if (got.shipping_usd != null) sf.shipping_il = Math.round(got.shipping_usd * rate * 100) / 100;
    if (got.shipping_days != null) sf.shipping_days = Number(got.shipping_days);
    if (got.branding) sf.branding = got.branding;
    const noMoq = (sf.moq == null || sf.moq <= 1) && got.per_order_dropship !== "no";
    sf.status = noMoq ? "quoted" : "rejected";
    const conv = got.unit_price_usd != null || got.shipping_usd != null ? ` מחירים הומרו מדולר לפי ${rate} ₪ (הנחה).` : "";
    sf.notes = `${s.notes ? `${s.notes}\n\n` : ""}תשובת הספק (${today()}, ${id}): ${got.summary_he || ""}${conv}${got.open_questions_he ? `\nפתוח: ${got.open_questions_he}` : ""}${noMoq ? "" : "\nנפסל: כלל הבעלים, רק בלי מינימום ודרופשיפינג להזמנה בודדת."}`;
    out.supplier = (await M.save("supplier", sf, s.id, by)).id;
    out.supplier_status = sf.status;
  }
  f.status = "done";
  f.result = got ? `${got.summary_he || ""}${got.open_questions_he ? `\nפתוח: ${got.open_questions_he}` : ""}` : "התשובה נשמרה. עוד לא נקראה לרשומת הספק (אין מפתח Claude, או שלא הצלחתי לקרוא אותה).";
  await M.save("action", f, id, by);
  return { ...out, answers: got };
}

// The clock: unanswered messages past their follow-up date get a follow-up drafted (same approval, at most twice).
async function followUps(by) {
  const due = (await M.list("action")).filter((a) => a.status === "waiting_reply" && a.follow_up && a.follow_up <= today() && (a.follow_ups || 0) < MAX_FOLLOW_UPS);
  const out = [];
  for (const a of due) {
    const n = (a.follow_ups || 0) + 1;
    await M.save("action", { status: "ready", follow_ups: n, follow_up: null, subject: a.subject && !/^Re:/i.test(a.subject) ? `Re: ${a.subject}` : a.subject, message: FOLLOW_UP(a, n), result: `${a.result ? `${a.result}\n` : ""}${today()}: אין תשובה, הוכנה תזכורת ${n}.` }, a.id, by || "app");
    out.push(a.id);
  }
  if (out.length) await require("./notify.js").emit("supplier_reply", { title: "תזכורות לספקים מוכנות", body: `${out.length} פניות בלי תשובה. התזכורת מוכנה לשליחה בלחיצה.`, url: "/#action", tag: "followups" });
  return out;
}

// Reads a public web page as text, for agents and the assistant (pages that the web tools can't reach by themselves,
// such as links stored in records). Only public http(s) addresses.
const PRIVATE = /^(localhost|0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|\[?::1\]?$|\[?f[cd]|\[?fe80)/i;
// A URL the server may fetch: http(s) on a public address only (no localhost, private ranges or internal names).
async function publicUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { throw bad("url: a full http(s) address."); }
  if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname) || /\.(local|internal)$/i.test(u.hostname)) throw bad("Only public http(s) pages.");
  const dns = require("dns").promises;
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((x) => PRIVATE.test(x.address))) throw bad("Only public http(s) pages.");
  return u;
}
async function fetchPage(url, maxChars) {
  const u = await publicUrl(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(u, { redirect: "follow", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; StoreHQ/1.0)", Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5" } });
    const type = r.headers.get("content-type") || "";
    if (!/text|json|xml/.test(type)) return { ok: r.ok, status: r.status, url: r.url, type, text: "", note: "Not a text page." };
    const raw = (await r.text()).slice(0, 2_000_000);
    const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
    const text = /html/.test(type) ? raw.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim() : raw;
    const max = Math.min(Number(maxChars) || 30000, 60000);
    return { ok: r.ok, status: r.status, url: r.url, title: title.trim().slice(0, 300), text: text.slice(0, max), truncated: text.length > max, note: r.ok ? undefined : "The site refused or failed; try web_fetch, or a browser task for the owner." };
  } catch (e) {
    return { ok: false, url: String(url), error: e.name === "AbortError" ? "timeout" : String(e.message || e).slice(0, 200) };
  } finally { clearTimeout(timer); }
}

module.exports = { STANDING_QUESTIONS, prepareOutreach, heldBy, onDecision, gate, markAction, recordReply, followUps, fetchPage, publicUrl, channelFor, draftMessage };
