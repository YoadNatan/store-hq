// Store HQ · the video studio: short clips from our own pictures, Hebrew voice-over, and a finished ad put together.
//
//   Clips: Google's video model in the Gemini API (Gemini Omni Flash, VIDEO_MODEL, same GEMINI_API_KEY as pictures;
//     VIDEO_RES 720p by default). A clip starts from one of OUR OWN pictures (an asset: generated here or our photo of
//     the sample), so the product looks like itself; "scene" clips (the problem, no product) start from text only.
//     Veo's preview ids were shut down in the Gemini API (22.10.2026); Omni Flash is Google's replacement there.
//   Voice: ElevenLabs text to speech (ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, ELEVEN_MODEL default eleven_v3, which
//     speaks Hebrew). The script is ours (Claude or the owner wrote it).
//   The ad: Creatomate (CREATOMATE_API_KEY) renders clips + voice + Hebrew captions (right to left, CREATOMATE_FONT)
//     + an end card (headline, price, call to action) in 9:16, 4:5 or 1:1, with a small "made with AI" label.
//   Long jobs: a clip or a render that isn't ready is saved as an asset with status "rendering" and a job; media_poll
//     (the page, every few seconds) or the clock (collect) finishes it. Files go to Vercel Blob (videos need it; Redis
//     only holds small files), the same way as the pictures.
//   Money: nothing is made without an approved money request "תקציב חודשי לוידאו וקול" (cost = monthly ceiling in ILS).
//     Each clip, voice-over and render is counted (estimates in USD, cfg mediaspend:<YYYY-MM>); agents stop at
//     MEDIA_AGENT_DAILY a day. The vendors' monthly plans (ElevenLabs, Creatomate) are part of the same request.
//   Rules: only our own pictures go in (never supplier, marketplace or competitor ones), no invented testimonials (no
//     person presented as a customer), no medical claims; every ad made here is marked as made with AI.
"use strict";
const H = require("./http.js");
const S = require("./store.js");
const M = require("./model.js");
const ST = require("./studio.js");

const now = () => new Date().toISOString();
const month = () => now().slice(0, 7);
const day = () => now().slice(0, 10);
const USD_ILS = () => Number(H.env("USD_ILS")) || 3.7;
const bad = (m, status) => Object.assign(new Error(m), { status: status || 400, code: "bad_input" });
const clip = (s, k) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > k ? `${t.slice(0, k - 1)}…` : t; };
const r2 = (n) => Math.round(n * 100) / 100;
const lines = (t) => (Array.isArray(t) ? t : String(t || "").split(/\r?\n/)).map((l) => String(l).trim()).filter(Boolean);

// Tests swap the network: fn(url, {method, headers, body, binary}) → {status, json} or, for binary, {status, buf, mime}.
let fetcher = null;
function _setFetch(fn) { fetcher = fn; }
async function call(url, opts = {}) {
  if (fetcher) return fetcher(url, opts);
  const r = await fetch(url, { method: opts.method, headers: opts.headers, body: opts.body });
  if (opts.binary) {
    const buf = Buffer.from(await r.arrayBuffer());
    let json = null; if (r.status >= 300) { try { json = JSON.parse(buf.toString("utf8")); } catch { /* not json */ } }
    return { status: r.status, buf, json, mime: (r.headers.get("content-type") || "").split(";")[0] };
  }
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text: json ? null : text.slice(0, 300) };
}
const errOf = (r) => `${r.status} ${(r.json && ((r.json.error && (r.json.error.message || r.json.error)) || r.json.hint || r.json.detail && (r.json.detail.message || r.json.detail) || r.json.message)) || r.text || ""}`.slice(0, 300);

// ---------- setup and prices ----------
const VIDEO_MODEL = () => H.env("VIDEO_MODEL") || "gemini-omni-1.1-flash";
const VIDEO_RES = () => (/^(360p|720p|1080p|4k)$/.test(H.env("VIDEO_RES")) ? H.env("VIDEO_RES") : "720p");
// USD per second of video. 720p from Google's token price (5,792 tokens/s × $17.50/M), 360p a third; 1080p and 4k are
// upscales billed above 720p: kept high on purpose until checked, so the budget holds. Unknown models count as Veo.
const VIDEO_PRICES = { "gemini-omni-1.1-flash": { "360p": 0.034, "720p": 0.102, "1080p": 0.15, "4k": 0.3 } };
const videoUsd = (sec, model = VIDEO_MODEL(), res = VIDEO_RES()) => sec * ((VIDEO_PRICES[model] && VIDEO_PRICES[model][res]) || 0.4);
const EST_SECONDS = 8;                                                     // reserved per clip before we know its length
const VOICE_1K = () => Number(H.env("VOICE_PRICE_1K")) || 0.08;           // ElevenLabs pay-as-you-go, per 1,000 characters
const RENDER_SEC = () => Number(H.env("RENDER_PRICE_SEC")) || 0.006;       // Creatomate Essential ≈ $45 / (289 × 30 s)
const ELEVEN_MODEL = () => H.env("ELEVEN_MODEL") || "eleven_v3";
const FONT = () => H.env("CREATOMATE_FONT") || "Rubik";
const has = { video: () => !!H.env("GEMINI_API_KEY"), voice: () => !!H.env("ELEVENLABS_API_KEY"), compose: () => !!H.env("CREATOMATE_API_KEY"), blob: () => !!H.env("BLOB_READ_WRITE_TOKEN") };
const HOW = {
  video: "סרטונים לא מחוברים: צריך מפתח Gemini API (אותו מפתח של התמונות) ב-Vercel בשם GEMINI_API_KEY.",
  voice: "קריינות לא מחוברת: צריך חשבון ElevenLabs (מומלץ Creator, 22$ לחודש) ומפתח API ב-Vercel בשם ELEVENLABS_API_KEY. אפשר גם ELEVENLABS_VOICE_ID לקול קבוע.",
  compose: "הרכבת מודעות לא מחוברת: צריך חשבון Creatomate (Essential, 45$ לחודש) ומפתח API ב-Vercel בשם CREATOMATE_API_KEY.",
  blob: "סרטונים צריכים אחסון קבצים: Vercel Blob (Storage → Blob, נוצר BLOB_READ_WRITE_TOKEN).",
};
const ASPECTS = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080] };
const agentDaily = () => Number(H.env("MEDIA_AGENT_DAILY")) || 6;
const PENDING = "https://rendering.invalid/"; // a placeholder link while a job runs (the page shows a spinner)
const KIND_HE = { video: "קליפ", voice: "קריינות", ad_video: "מודעת וידאו" };

// ---------- the budget (one money approval for video, voice and the ads) ----------
const MARK = "תקציב חודשי לוידאו וקול";
async function approvals() {
  const all = (await M.list("approval", { kind: "money" })).filter((a) => String(a.title).includes(MARK));
  return { yes: all.find((a) => a.status === "approved") || null, open: all.find((a) => ["pending", "changes"].includes(a.status)) || null, rejected: all.find((a) => a.status === "rejected") || null };
}
async function spent(m = month()) { return (await S.getJSON(`cfg:mediaspend:${m}`)) || { usd: 0, videos: 0, voices: 0, ads: 0 }; }
async function addSpend(usd, what) {
  const sp = await spent();
  sp.usd = Math.round((sp.usd + usd) * 10000) / 10000;
  sp[what] = (sp[what] || 0) + 1;
  await S.setJSON(`cfg:mediaspend:${month()}`, sp, 400 * 86400);
}
async function status(args = {}) {
  const a = await approvals();
  const sp = await spent();
  const cap = a.yes ? Number(a.yes.cost) || 0 : 0;
  const spentIls = r2(sp.usd * USD_ILS());
  const out = {
    video: { connected: has.video(), model: VIDEO_MODEL(), resolution: VIDEO_RES(), usd_per_second: r2(videoUsd(1) * 1000) / 1000, ils_per_8s_clip: r2(videoUsd(8) * USD_ILS()) },
    voice: { connected: has.voice(), model: ELEVEN_MODEL(), voice: H.env("ELEVENLABS_VOICE_ID") || null, ils_per_100_chars: r2(VOICE_1K() * 0.1 * USD_ILS()) },
    compose: { connected: has.compose(), font: FONT(), ils_per_30s: r2(RENDER_SEC() * 30 * USD_ILS()) },
    storage: has.blob() ? "blob" : "redis",
    approval: a.yes ? a.yes.id : null, waiting: a.open ? a.open.id : null, rejected: !a.yes && a.rejected ? a.rejected.id : null,
    monthly_ils: cap, spent_ils: spentIls, left_ils: Math.max(0, r2(cap - spentIls)), this_month: { videos: sp.videos || 0, voices: sp.voices || 0, ads: sp.ads || 0 },
    how: [!has.video() && HOW.video, !has.blob() && HOW.blob, !has.voice() && HOW.voice, !has.compose() && HOW.compose].filter(Boolean),
  };
  if (args.voices && has.voice()) out.voices = await voices().catch((e) => ({ error: e.message }));
  return out;
}
async function askBudget(by, ils) {
  const a = await approvals();
  if (a.open) return a.open;
  const cap = Number(ils) || 450;
  const clipIls = videoUsd(8) * USD_ILS();
  return M.save("approval", {
    title: `${MARK} (סרטונים, קריינות והרכבת מודעות)`, kind: "money", cost: cap,
    recommendation: `לאשר עד ${cap} ₪ בחודש לסרטוני המודעות שלנו: קליפים קצרים מהתמונות שלנו (Gemini, ${VIDEO_MODEL()}, ${VIDEO_RES()}, כ-${clipIls.toFixed(1)} ₪ לקליפ של 8 שניות), קריינות בעברית (ElevenLabs) והרכבת מודעה מוכנה עם כתוביות בעברית (Creatomate). כולל המנויים: ElevenLabs Creator כ-22$ וCreatomate Essential כ-45$ לחודש (כ-250 ₪). האפליקציה סופרת כל קליפ, קריינות והרכבה ועוצרת בתקרה; סוכנים מוגבלים ל-${agentDaily()} ביום.`,
    alternatives: "- רק קליפים, בלי מנויים (כ-200 ₪): קריינות ועריכה ידנית באפליקציה כמו CapCut.\n- תקרה נמוכה יותר לחודש הראשון (למשל 300 ₪).\n- צלם/יוצר UGC אמיתי: מאות שקלים לסרטון, אבל אדם אמיתי עם המוצר.",
    evidence: "מחירים נבדקו 6.12.2026: Gemini API (Omni Flash כ-0.10$ לשנייה ב-720p), elevenlabs.io/pricing/api, creatomate.com/pricing. מסמך ההשוואה: https://claude.ai/artifact/8xMEHCxMXnt8cTTtCvaRvZ (RS-009).",
    related: "studio",
  }, null, by);
}
// The money gate for one job: ok, or the answer to give back (connect / ask / over / agent cap).
async function gate(usd, ctx, args) {
  const by = ctx.by || "owner";
  const a = await approvals();
  if (!a.yes) {
    if (a.rejected && !args.ask_again) return { ok: false, rejected: a.rejected.id, note: `בקשת התקציב ${a.rejected.id} נדחתה. אפשר לפתוח בקשה חדשה עם תקרה אחרת (ask_again).` };
    const req = await askBudget(by, args.budget_ils);
    return { ok: false, approval: req.id, note: `כדי ליצור סרטונים וקריינות צריך אישור תקציב חודשי (${req.id}, עד ${req.cost} ₪). אחרי האישור לוחצים שוב.` };
  }
  const st = await status();
  if (st.spent_ils + usd * USD_ILS() > st.monthly_ils) return { ok: false, over: true, note: `התקציב החודשי לוידאו וקול (${st.monthly_ils} ₪) כמעט נגמר: נוצלו ${st.spent_ils} ₪. להגדלה פותחים בקשה חדשה.` };
  if (ctx.via === "agent") {
    const n = (await S.getJSON(`cfg:mediaagent:${day()}`)) || 0;
    if (n + 1 > agentDaily()) return { ok: false, note: `סוכנים כבר יצרו ${n} פריטי וידאו/קול היום (תקרה ${agentDaily()}). ממשיכים מחר.` };
    await S.setJSON(`cfg:mediaagent:${day()}`, n + 1, 3 * 86400);
  }
  return null;
}

// ---------- our own pictures and clips ----------
async function ourAsset(id, kinds) {
  const a = await M.get("asset", id);
  if (!a) throw bad(`אין נכס ${id}`, 404);
  if (!["generated", "ours"].includes(a.source) || ST.foreign(a.url)) throw bad(`${id} אינו נכס שלנו, ולכן לא נכנס לסרטון (זכויות יוצרים).`);
  if (a.status === "rendering" || a.status === "failed") throw bad(`${id} עוד לא מוכן (${a.status}).`);
  if (kinds && !kinds.includes(isVideo(a) ? "video" : a.kind === "voice" ? "voice" : "image")) throw bad(`${id} הוא ${KIND_HE[a.kind] || "תמונה"}, לא מה שצריך כאן.`);
  return a;
}
const isVideo = (a) => a.kind === "video" || a.kind === "ad_video";
// Seconds in an MP4 (the movie header, mvhd). null when it can't be read.
function mp4Seconds(buf) {
  const i = buf.indexOf("mvhd");
  if (i < 0 || i + 32 > buf.length) return null;
  const v = buf[i + 4];
  const scale = v === 1 ? buf.readUInt32BE(i + 24) : buf.readUInt32BE(i + 16);
  const dur = v === 1 ? Number(buf.readBigUInt64BE(i + 28)) : buf.readUInt32BE(i + 20);
  return scale ? Math.round((dur / scale) * 10) / 10 : null;
}
async function keepFile(buf, mime) {
  if (!has.blob() && buf.length > 7 * 1024 * 1024) throw bad(HOW.blob);
  return ST.storeFile(buf, mime);
}

// ---------- clips (Gemini Omni Flash) ----------
const G = "https://generativelanguage.googleapis.com/v1beta";
const gHead = () => ({ "x-goog-api-key": H.env("GEMINI_API_KEY"), "Content-Type": "application/json" });
// The first video item anywhere in an interaction (REST puts it in steps[].content[]).
function findVideo(j) {
  if (!j || typeof j !== "object") return null;
  if (j.type === "video" && (j.data || j.uri)) return j;
  for (const v of Array.isArray(j) ? j : Object.values(j)) { const f = findVideo(v); if (f) return f; }
  return null;
}
const fileId = (uri) => (/files\/([^/:?]+)/.exec(String(uri || "")) || [])[1] || null;
// Reads a finished interaction or file into bytes: {buf} | {wait: job} | throws.
async function videoBytes(j) {
  const v = findVideo(j);
  if (v && v.data) return { buf: Buffer.from(v.data, "base64"), mime: v.mime_type || "video/mp4" };
  if (v && v.uri) return fileBytes(fileId(v.uri));
  if (j && /fail|error|cancel/i.test(String(j.status || ""))) throw bad(`Gemini: ${(j.error && j.error.message) || j.status}`, 502);
  if (j && j.id && String(j.status || "") !== "completed") return { wait: { kind: "omni", id: j.id } };
  throw bad("Gemini לא החזיר סרטון. כדאי לנסח את הכיוון אחרת.", 502);
}
async function fileBytes(id, waitMs = 45000) {
  if (!id) throw bad("Gemini: אין קובץ", 502);
  const t0 = Date.now();
  for (;;) {
    const r = await call(`${G}/files/${id}`, { headers: gHead() });
    const state = r.json && r.json.state;
    if (state === "FAILED") throw bad("Gemini: יצירת הסרטון נכשלה", 502);
    if (state === "ACTIVE" || r.status === 404 && fetcher) break;
    if (Date.now() - t0 > waitMs) return { wait: { kind: "gfile", id } };
    await new Promise((ok) => setTimeout(ok, fetcher ? 1 : 5000));
  }
  const d = await call(`${G}/files/${id}:download?alt=media`, { headers: { "x-goog-api-key": H.env("GEMINI_API_KEY") }, binary: true });
  if (d.status >= 300 || !d.buf) throw bad(`Gemini download: ${errOf(d)}`, 502);
  return { buf: d.buf, mime: d.mime && d.mime.startsWith("video/") ? d.mime : "video/mp4" };
}
async function videoPrompt({ facts, creative, direction, scene, hasImage, aspect }) {
  const p = facts && facts.p;
  const base = [
    scene ? "A short, realistic social video shot that shows the moment of the problem (no product in frame)." : "Animate this exact product photo into a short, realistic social video shot for a phone ad.",
    p && !scene ? `The product: ${p.store_title || p.name}.${p.bullets ? ` What it does: ${clip(lines(p.bullets).join("; "), 300)}.` : ""}` : "",
    facts && facts.problem ? `The problem: ${clip(facts.problem.title, 200)}.` : "",
    creative ? `Creative brief (ours): ${clip(creative.brief || creative.title, 700)}` : "",
    direction ? `Direction from the owner: ${clip(direction, 600)}` : "",
    hasImage ? "Keep the product exactly as it looks in the image: shape, colours, parts. Do not add or change features." : "",
    "Natural light, handheld phone camera feel, one continuous shot, subtle realistic motion. Israeli everyday setting.",
    "No speech or dialogue (a voice-over is added later); soft ambient sound only. No text, captions, logos, watermarks or brand names.",
    `Aspect ratio ${aspect}. Original footage: never imitate a known ad, brand or video. No medical claims.`,
  ].filter(Boolean).join("\n");
  if (!process.env.ANTHROPIC_API_KEY) return base;
  try {
    const c = require("./agents.js").anthropic();
    const res = await c.messages.create({
      model: "claude-haiku-5-5", max_tokens: 700,
      system: "You write one prompt for a video model from a brief. English, 50-120 words: subject, action in the shot, camera move, setting, light, mood, sound. Keep every constraint you are given (no text, no speech, keep the product as in the image, aspect, no brands). Our own original footage only; no medical or exaggerated claims. Reply with the prompt only.",
      messages: [{ role: "user", content: base }],
    });
    const t = res.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    return t.length > 40 ? `${t}\nNo speech, no text, no logos.${hasImage ? " Keep the product exactly as in the image." : ""}` : base;
  } catch { return base; }
}
// args: { product?, creative?, from?: AS- (our picture), scene?: true (text only), direction?, aspect 9:16|16:9 }
async function video(args, ctx = {}) {
  const by = ctx.by || "owner";
  const creative = args.creative ? await M.get("creative", args.creative) : null;
  if (args.creative && !creative) throw bad(`אין קריאייטיב ${args.creative}`, 404);
  let from = args.from ? await ourAsset(args.from, ["image"]) : null;
  const pid = args.product || (creative && creative.product) || (from && from.product) || null;
  const facts = pid ? await ST.productFacts(pid) : null;
  if (!from && !args.scene) throw bad("צריך תמונה שלנו של המוצר (from: AS-…) כדי שהמוצר ייראה כמו שהוא. לסצנה בלי המוצר: scene.");
  if (args.scene) from = null;
  if (!has.video()) return { ok: false, connect: true, note: HOW.video };
  const aspect = args.aspect === "16:9" ? "16:9" : "9:16";
  const stop = await gate(videoUsd(EST_SECONDS), ctx, args);
  if (stop) return stop;
  const img = from ? await ST.assetBytes(from) : null;
  if (from && !img) throw bad(`לא הצלחתי לקרוא את ${from.id}`);
  const prompt = await videoPrompt({ facts, creative, direction: args.direction, scene: !!args.scene, hasImage: !!img, aspect });
  const input = img ? [{ type: "image", data: img.buf.toString("base64"), mime_type: img.mime }, { type: "text", text: prompt }] : prompt;
  const r = await call(`${G}/interactions`, {
    method: "POST", headers: gHead(),
    body: JSON.stringify({ model: VIDEO_MODEL(), input, response_format: { type: "video", aspect_ratio: aspect, resolution: VIDEO_RES(), delivery: "uri" }, generation_config: { video_config: { task: img ? "image_to_video" : "text_to_video" } } }),
  });
  if (r.status >= 300) throw bad(`Gemini: ${errOf(r)}`, 502);
  const title = `${args.scene ? "סצנה" : "קליפ"}${facts ? ` · ${clip(facts.p.store_title || facts.p.name, 50)}` : creative ? ` · ${clip(creative.title, 50)}` : ""}`;
  const base = {
    title, kind: "video", source: "generated", product: pid || undefined, creative: creative ? creative.id : undefined, brand: facts && facts.p.brand ? facts.p.brand : undefined,
    use: "ads", aspect, prompt, direction: args.direction || undefined, model: `${VIDEO_MODEL()} ${VIDEO_RES()}`, references: from ? from.id : undefined,
  };
  return finishClip(base, await videoBytes(r.json), by, creative);
}
async function finishClip(base, got, by, creative, id) {
  if (got.wait) {
    const a = await M.save("asset", { ...base, url: base.url || PENDING, status: "rendering", job: JSON.stringify(got.wait) }, id || null, by);
    return { ok: true, pending: true, asset: a.id, note: `הקליפ בהכנה (${a.id}). התוצאה תופיע תוך דקה-שתיים.` };
  }
  const sec = mp4Seconds(got.buf) || EST_SECONDS;
  const usd = videoUsd(sec);
  const f = await keepFile(got.buf, got.mime);
  await addSpend(usd, "videos");
  const a = await M.save("asset", { ...base, url: f.url, status: "new", job: null, seconds: sec, cost_usd: Math.round(usd * 10000) / 10000 }, id || null, by);
  if (creative && creative.status === "brief") await M.save("creative", { status: "producing", kind: "video", ai_tool: `Gemini ${VIDEO_MODEL()}` }, creative.id, by);
  return { ok: true, asset: a.id, url: a.url, seconds: sec, cost_ils: r2(usd * USD_ILS()) };
}

// ---------- voice (ElevenLabs) ----------
const EL = "https://api.elevenlabs.io/v1";
async function voices() {
  const r = await call(`${EL}/voices`, { headers: { "xi-api-key": H.env("ELEVENLABS_API_KEY") } });
  if (r.status >= 300) throw bad(`ElevenLabs: ${errOf(r)}`, 502);
  return ((r.json && r.json.voices) || []).slice(0, 40).map((v) => ({ id: v.voice_id, name: v.name, labels: v.labels ? Object.values(v.labels).filter(Boolean).join(", ") : "" }));
}
// args: { text (Hebrew, ours), product?, creative?, voice?, title? }
async function voice(args, ctx = {}) {
  const by = ctx.by || "owner";
  const text = String(args.text || "").trim();
  if (text.length < 4) throw bad("צריך טקסט לקריינות (בעברית, שלנו)");
  if (text.length > 1500) throw bad("הקריינות ארוכה מדי (עד 1,500 תווים, כ-60 שניות)");
  const creative = args.creative ? await M.get("creative", args.creative) : null;
  if (args.creative && !creative) throw bad(`אין קריאייטיב ${args.creative}`, 404);
  const pid = args.product || (creative && creative.product) || null;
  if (pid && !(await M.get("product", pid))) throw bad(`אין מוצר ${pid}`, 404);
  if (!has.voice()) return { ok: false, connect: true, note: HOW.voice };
  const usd = (text.length / 1000) * VOICE_1K();
  const stop = await gate(usd, ctx, args);
  if (stop) return stop;
  let vid = args.voice || H.env("ELEVENLABS_VOICE_ID");
  if (!vid) { const vs = await voices(); vid = vs[0] && vs[0].id; }
  if (!vid) throw bad("אין קולות בחשבון ElevenLabs");
  const r = await call(`${EL}/text-to-speech/${encodeURIComponent(vid)}?output_format=mp3_44100_128`, {
    method: "POST", headers: { "xi-api-key": H.env("ELEVENLABS_API_KEY"), "Content-Type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: ELEVEN_MODEL() }), binary: true,
  });
  if (r.status >= 300 || !r.buf || !r.buf.length) throw bad(`ElevenLabs: ${errOf(r)}`, 502);
  const f = await keepFile(r.buf, "audio/mpeg");
  await addSpend(usd, "voices");
  const sec = Math.round((r.buf.length / 16000) * 10) / 10;                // 128 kbit/s
  const a = await M.save("asset", {
    title: clip(args.title || `קריינות · ${clip(text, 40)}`, 120), kind: "voice", source: "generated", url: f.url, product: pid || undefined, creative: creative ? creative.id : undefined,
    use: "ads", status: "new", seconds: sec, prompt: text, model: `ElevenLabs ${ELEVEN_MODEL()} · ${vid}`, cost_usd: Math.round(usd * 10000) / 10000,
  }, null, by);
  return { ok: true, asset: a.id, url: a.url, seconds: sec, cost_ils: r2(usd * USD_ILS()) };
}

// ---------- the ad (Creatomate) ----------
const CM = "https://api.creatomate.com/v2/renders";
const cmHead = () => ({ authorization: `Bearer ${H.env("CREATOMATE_API_KEY")}`, "Content-Type": "application/json" });
const text = (t, o) => ({ type: "text", text: t, font_family: FONT(), font_weight: "700", text_direction: "rtl", fill_color: "#ffffff", x: "50%", width: "88%", x_alignment: "50%", y_alignment: "50%", ...o });
// The RenderScript: clips in order on track 1, the voice on track 2, captions spread over the clips, an end card.
function script({ clips, voice: vo, captions, headline, price, cta, aspect, aiLabel, endImage }) {
  const [width, height] = ASPECTS[aspect];
  const els = [];
  let t = 0;
  for (const c of clips) {
    const d = isVideo(c) ? Math.max(1, Math.min(20, Number(c.seconds) || 5)) : 3;
    els.push(isVideo(c) ? { type: "video", track: 1, time: t, duration: d, source: c.url, fit: "cover", volume: vo ? "15%" : "60%" } : { type: "image", track: 1, time: t, duration: d, source: c.url, fit: "cover" });
    t += d;
  }
  const voiceSec = vo ? Number(vo.seconds) || 0 : 0;
  if (voiceSec > t && els.length) { const last = els[els.length - 1]; last.duration += voiceSec - t; if (last.type === "video") last.loop = true; t = voiceSec; }
  const main = t, END = 2.5;
  if (vo) els.push({ type: "audio", track: 2, time: 0, source: vo.url, volume: "100%", duration: Math.min(voiceSec || main, main) });
  const caps = lines(captions).slice(0, 12);
  caps.forEach((c, i) => els.push(text(clip(c, 90), { track: 3, time: r2((main / caps.length) * i), duration: r2(main / caps.length), y: "76%", font_size: "6 vmin", background_color: "rgba(0,0,0,0.55)" })));
  if (endImage) els.push({ type: "image", track: 1, time: main, duration: END, source: endImage.url, fit: "cover", opacity: "45%" });
  if (headline) els.push(text(clip(headline, 60), { track: 4, time: main, duration: END, y: "40%", font_size: "8 vmin" }));
  if (price) els.push(text(`${price} ₪`, { track: 5, time: main, duration: END, y: "54%", font_size: "9 vmin", fill_color: "#ffd84d" }));
  if (cta) els.push(text(clip(cta, 30), { track: 6, time: main, duration: END, y: "68%", font_size: "6 vmin", background_color: "#ffffff", fill_color: "#111111" }));
  if (aiLabel) els.push(text("נוצר בעזרת AI", { track: 7, time: 0, duration: main + END, y: "4%", x: "84%", width: "28%", font_size: "2.6 vmin", font_weight: "400", opacity: "75%" }));
  return { output_format: "mp4", width, height, frame_rate: 30, duration: r2(main + END), fill_color: "#111111", elements: els };
}
// args: { product, clips: [AS-…], voice?: AS-, captions?: lines, headline?, cta?, price?, aspect 9:16|4:5|1:1, creative?, end_image?: AS-, title? }
async function compose(args, ctx = {}) {
  const by = ctx.by || "owner";
  const facts = await ST.productFacts(args.product);
  if (!facts) throw bad("צריך מוצר (PD-…)");
  const ids = (args.clips || []).slice(0, 8);
  if (!ids.length) throw bad("צריך לפחות קליפ או תמונה אחת שלנו (clips: AS-…)");
  const clips = [];
  for (const id of ids) clips.push(await ourAsset(id, ["video", "image"]));
  const vo = args.voice ? await ourAsset(args.voice, ["voice"]) : null;
  const endImage = args.end_image ? await ourAsset(args.end_image, ["image"]) : clips.find((c) => !isVideo(c)) || null;
  const creative = args.creative ? await M.get("creative", args.creative) : null;
  if (args.creative && !creative) throw bad(`אין קריאייטיב ${args.creative}`, 404);
  if (!has.compose()) return { ok: false, connect: true, note: HOW.compose };
  const aspect = ASPECTS[args.aspect] ? args.aspect : "9:16";
  const sc = script({ clips, voice: vo, captions: args.captions, headline: args.headline, price: args.price === 0 ? null : args.price || facts.p.price, cta: args.cta || "להזמנה באתר", aspect, aiLabel: args.ai_label !== false, endImage });
  const usd = sc.duration * RENDER_SEC();
  const stop = await gate(usd, ctx, args);
  if (stop) return stop;
  const r = await call(CM, { method: "POST", headers: cmHead(), body: JSON.stringify(sc) });
  if (r.status >= 300) throw bad(`Creatomate: ${errOf(r)}`, 502);
  const job = Array.isArray(r.json) ? r.json[0] : r.json;
  const base = {
    title: clip(args.title || `מודעת וידאו ${aspect} · ${facts.p.store_title || facts.p.name}`, 120), kind: "ad_video", source: "generated", product: facts.p.id, creative: creative ? creative.id : undefined, brand: facts.p.brand || undefined,
    use: "ads", aspect, references: [...ids, vo && vo.id].filter(Boolean).join(" "), prompt: JSON.stringify({ captions: lines(args.captions), headline: args.headline || null, cta: args.cta || null }), model: "Creatomate",
    seconds: sc.duration, direction: args.direction || undefined,
  };
  return finishRender(base, job, by, creative, null, usd);
}
async function finishRender(base, job, by, creative, id, usd) {
  if (!job || !job.id) throw bad("Creatomate לא החזיר עבודה", 502);
  if (job.status === "failed") {
    if (id) await M.save("asset", { status: "failed", job: null, notes: clip(job.error_message || "failed", 300) }, id, by);
    throw bad(`Creatomate: ${job.error_message || "ההרכבה נכשלה"}`, 502);
  }
  if (job.status !== "succeeded" || !job.url) {
    const a = await M.save("asset", { ...base, url: PENDING, status: "rendering", job: JSON.stringify({ kind: "creatomate", id: job.id, usd }) }, id, by);
    return { ok: true, pending: true, asset: a.id, note: `המודעה בהרכבה (${a.id}). זה לוקח כחצי דקה עד דקה.` };
  }
  let url = job.url, note = null;
  if (has.blob()) {
    const d = await call(job.url, { binary: true });
    if (d.status < 300 && d.buf) url = (await ST.storeFile(d.buf, "video/mp4")).url;
  } else note = "הקובץ נשמר אצל Creatomate ל-30 יום. כדאי לחבר Vercel Blob כדי לשמור אותו אצלנו.";
  await addSpend(usd, "ads");
  const a = await M.save("asset", { ...base, url, status: "new", job: null, cost_usd: Math.round(usd * 10000) / 10000, notes: note || undefined }, id, by);
  if (creative) await M.save("creative", { asset_url: url, kind: "video", status: ["brief", "producing"].includes(creative.status) ? "ready" : creative.status, ai_tool: "Gemini + ElevenLabs + Creatomate" }, creative.id, by);
  return { ok: true, asset: a.id, url, seconds: base.seconds, cost_ils: r2(usd * USD_ILS()), note };
}

// ---------- finishing what is still rendering ----------
async function poll(id, by = "app") {
  const a = await M.get("asset", id);
  if (!a) throw bad(`אין נכס ${id}`, 404);
  if (a.status !== "rendering" || !a.job) return { ok: true, asset: a.id, status: a.status, url: a.url };
  let job; try { job = JSON.parse(a.job); } catch { job = {}; }
  const base = { title: a.title, kind: a.kind, aspect: a.aspect, seconds: a.seconds };
  const creative = a.creative ? await M.get("creative", a.creative) : null;
  try {
    if (job.kind === "creatomate") {
      const r = await call(`${CM}/${job.id}`, { headers: cmHead() });
      if (r.status >= 300) throw bad(`Creatomate: ${errOf(r)}`, 502);
      return await finishRender(base, r.json, by, creative, a.id, Number(job.usd) || (Number(a.seconds) || 10) * RENDER_SEC());
    }
    let got;
    if (job.kind === "gfile") got = await fileBytes(job.id, 1);
    else {
      const r = await call(`${G}/interactions/${job.id}`, { headers: gHead() });
      if (r.status >= 300) throw bad(`Gemini: ${errOf(r)}`, 502);
      got = await videoBytes(r.json);
    }
    if (got.wait) return { ok: true, pending: true, asset: a.id, status: "rendering" };
    return await finishClip(base, got, by, creative, a.id);
  } catch (e) {
    if (e.status === 502) { await M.save("asset", { status: "failed", job: null, notes: clip(e.message, 300) }, a.id, by); return { ok: false, asset: a.id, status: "failed", note: e.message }; }
    throw e;
  }
}
// The clock: finish up to 6 jobs; give up on ones older than a day.
async function collect(by = "app") {
  const out = [];
  for (const a of (await M.list("asset", { status: "rendering" })).slice(0, 6)) {
    if (Date.now() - Date.parse(a.created) > 86400000) { await M.save("asset", { status: "failed", job: null, notes: "לא הסתיים תוך יום" }, a.id, by); continue; }
    out.push(await poll(a.id, by).catch((e) => ({ ok: false, asset: a.id, note: e.message })));
  }
  return out;
}

module.exports = { status, askBudget, video, voice, voices, compose, poll, collect, script, mp4Seconds, videoUsd, MARK, _setFetch };
