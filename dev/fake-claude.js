// Store HQ · a stand-in for the Anthropic client, for the dev server (SHQ_FAKE_CLAUDE=1) and tests. It streams a
// scripted answer word by word, so the live assistant, its action cards and the stop button can be tried without an
// API key. Scripts by the last user message:
//   contains "משימה"  → asks to create a task (save_record), then answers after the result
//   contains "איטי"   → a slow answer (for the stop button)
//   anything else      → a short answer that ends with suggestions
// Install: require("../api/_lib/agents.js").anthropic = () => require("./fake-claude.js").client
"use strict";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    if (typeof m.content === "string") return { text: m.content, results: false };
    const results = m.content.some((b) => b.type === "tool_result");
    const text = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    return { text, results, files: m.content.filter((b) => b.type === "image" || b.type === "document").length };
  }
  return { text: "" };
}
function firstQuestion(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user" && Array.isArray(m.content) && m.content.some((b) => b.type === "text")) return m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (m.role === "user" && typeof m.content === "string") return m.content;
  }
  return "";
}

function plan(req) {
  const last = lastUserText(req.messages);
  if (last.results) {
    const ok = !req.messages[req.messages.length - 1].content.some((b) => b.is_error);
    return { text: ok ? "יצרתי את המשימה ושמרתי אותה במשימות. היא מופיעה עכשיו ברשימה עם תאריך היעד.\n\n→ להוסיף עוד משימה למחר\n→ להראות את כל המשימות הפתוחות" : "לא הצלחתי לשמור את המשימה. אפשר לנסות שוב.", stop: "end_turn" };
  }
  const q = firstQuestion(req.messages);
  if (/משימה/.test(q)) {
    return {
      text: "בסדר, אצור משימה חדשה:",
      tool: { name: "save_record", input: { type: "task", fields: { title: "לבדוק מחירי משלוח לישראל אצל הספקים", area: "ops", status: "todo", due: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10) } } },
      stop: "tool_use",
    };
  }
  if (/איטי/.test(q)) return { text: Array.from({ length: 60 }, (_, i) => `שורה ${i + 1} של תשובה ארוכה.`).join(" "), stop: "end_turn", slow: 120 };
  const seen = last.files ? `ראיתי את הקובץ שצירפת (${last.files}). ` : "";
  return {
    text: `${seen}הנה מה שחשוב עכשיו:\n\n**1. אישורים שמחכים לך.** יש בקשות שמחכות להחלטה, כדאי לעבור עליהן קודם.\n\n**2. משימות.** כמה משימות מגיעות ליעד השבוע.\n\n**3. סוכנים.** הריצה האחרונה הסתיימה בהצלחה.\n\n→ להראות את האישורים הפתוחים\n→ ליצור משימה לבדיקת ספקים\n→ לסכם את ריצות הסוכנים מהיום`,
    stop: "end_turn",
  };
}

function message(req, p) {
  const content = [];
  if (p.text) content.push({ type: "text", text: p.text });
  if (p.tool) content.push({ type: "tool_use", id: `toolu_fake_${++seq}`, name: p.tool.name, input: p.tool.input });
  return { id: `msg_fake_${seq}`, type: "message", role: "assistant", model: req.model, content, stop_reason: p.stop, usage: { input_tokens: 10, output_tokens: 10 } };
}

function stream(req) {
  const p = plan(req);
  const final = message(req, p);
  let aborted = false;
  const events = async function* () {
    yield { type: "message_start", message: { ...final, content: [] } };
    await sleep(150);
    let i = 0;
    for (const b of final.content) {
      if (b.type === "text") {
        yield { type: "content_block_start", index: i, content_block: { type: "text", text: "" } };
        const words = b.text.split(/(\s+)/);
        for (let w = 0; w < words.length; w += 4) {
          if (aborted) { const e = new Error("Request was aborted."); e.name = "APIUserAbortError"; throw e; }
          yield { type: "content_block_delta", index: i, delta: { type: "text_delta", text: words.slice(w, w + 4).join("") } };
          await sleep(p.slow || 25);
        }
      } else {
        yield { type: "content_block_start", index: i, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } };
      }
      yield { type: "content_block_stop", index: i };
      i++;
    }
    yield { type: "message_delta", delta: { stop_reason: p.stop } };
    yield { type: "message_stop" };
  };
  let done = false;
  const it = events();
  return {
    [Symbol.asyncIterator]() { return { next: async () => { const r = await it.next(); if (r.done) done = true; return r; } }; },
    async finalMessage() { if (!done) for await (const _ of { [Symbol.asyncIterator]: () => it }) { /* drain */ } return final; },
    abort() { aborted = true; },
  };
}

const client = {
  beta: { messages: { stream, create: async (req) => message(req, plan(req)) } },
  messages: { create: async (req) => (/name conversations/.test(String(req.system)) ? message(req, { text: "שיחה על מצב העסק", stop: "end_turn" }) : message(req, plan(req))), stream },
};

module.exports = { client };
