// Store HQ · the video studio: the money gate (its own monthly approval), clips only from our own pictures (Gemini
// interactions, a file that is polled and downloaded, a job finished later), a Hebrew voice-over (ElevenLabs) and the
// ad put together (Creatomate: right-to-left captions, the voice, the AI label, end card). The network is faked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
for (const k of ["GEMINI_API_KEY", "BLOB_READ_WRITE_TOKEN", "ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID", "CREATOMATE_API_KEY"]) delete process.env[k];

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => { for (const k of ["GEMINI_API_KEY", "ELEVENLABS_API_KEY", "CREATOMATE_API_KEY"]) delete process.env[k]; server.close(); });
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const toolErr = async (name, args) => { const r = await app({ op: "tool", name, args }); assert.notEqual(r.status, 200); return r.json.error; };
const { createRequire } = await import("node:module");
const rq = createRequire(import.meta.url);
const MD = rq("../api/_lib/media.js");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
// A tiny "MP4": just a movie header saying 8 seconds (timescale 1000, duration 8000).
const mvhd = Buffer.alloc(32); mvhd.write("mvhd", 4); mvhd.writeUInt32BE(1000, 4 + 16); mvhd.writeUInt32BE(8000, 4 + 20);
const MP4 = Buffer.concat([Buffer.from("....ftypisom"), mvhd]);
const MP3 = Buffer.alloc(16000 * 6, 1); // 6 seconds at 128 kbit/s

const calls = [];
let interaction = "uri"; // uri | pending
let render = "planned";
MD._setFetch(async (url, opts = {}) => {
  const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : null;
  calls.push({ url, method: opts.method || "GET", body, headers: opts.headers || {} });
  if (url.endsWith("/v1beta/interactions") && opts.method === "POST") {
    assert.equal(opts.headers["x-goog-api-key"], "g-key");
    if (interaction === "pending") return { status: 200, json: { id: "v1_abc", status: "in_progress" } };
    return { status: 200, json: { id: "v1_x", status: "completed", steps: [{ type: "user_input" }, { type: "model_output", content: [{ type: "video", mime_type: "video/mp4", uri: "https://generativelanguage.googleapis.com/v1beta/files/f123" }] }] } };
  }
  if (url.endsWith("/v1beta/interactions/v1_abc")) return { status: 200, json: { id: "v1_abc", status: "completed", steps: [{ type: "model_output", content: [{ type: "video", mime_type: "video/mp4", data: MP4.toString("base64") }] }] } };
  if (url.endsWith("/v1beta/files/f123")) return { status: 200, json: { name: "files/f123", state: "ACTIVE" } };
  if (url.includes("/files/f123:download")) return { status: 200, buf: MP4, mime: "video/mp4" };
  if (url.startsWith("https://api.elevenlabs.io/v1/voices")) return { status: 200, json: { voices: [{ voice_id: "vo1", name: "נועה", labels: { accent: "israeli" } }] } };
  if (url.startsWith("https://api.elevenlabs.io/v1/text-to-speech/")) {
    assert.equal(opts.headers["xi-api-key"], "el-key");
    return { status: 200, buf: MP3, mime: "audio/mpeg" };
  }
  if (url === "https://api.creatomate.com/v2/renders" && opts.method === "POST") {
    assert.equal(opts.headers.authorization, "Bearer cm-key");
    return { status: 202, json: { id: "r1", status: render, url: render === "succeeded" ? "https://f002.creatomate.com/r1.mp4" : null } };
  }
  if (url === "https://api.creatomate.com/v2/renders/r1") return { status: 200, json: { id: "r1", status: "succeeded", url: "https://f002.creatomate.com/r1.mp4" } };
  return { status: 404, json: null };
});

let pid, pic, foreign;
test("not connected: says what to connect, nothing is called", async () => {
  pid = (await tool("save_record", { type: "product", fields: { name: "רתמה בטוחה", bullets: "לא נמשך\nשתי נקודות חיבור", price: 169 } })).id;
  pic = (await app({ op: "asset_upload", data: `data:image/png;base64,${PNG.toString("base64")}`, product: pid, title: "הדוגמה" })).json.id;
  const st = await tool("media_status", {});
  assert.equal(st.video.connected, false);
  assert.ok(st.how.some((x) => /GEMINI_API_KEY/.test(x)) && st.how.some((x) => /ELEVENLABS_API_KEY/.test(x)) && st.how.some((x) => /CREATOMATE_API_KEY/.test(x)));
  const r = await tool("video_generate", { product: pid, from: pic });
  assert.equal(r.ok, false);
  assert.equal(r.connect, true);
  assert.equal(calls.length, 0);
});

test("clips start only from our own pictures", async () => {
  process.env.GEMINI_API_KEY = "g-key";
  foreign = (await tool("save_record", { type: "asset", fields: { title: "ספק", source: "ours", url: "https://ae01.alicdn.com/kf/x.jpg", product: pid } })).id;
  assert.match(await toolErr("video_generate", { product: pid, from: foreign }), /זכויות יוצרים/);
  assert.match(await toolErr("video_generate", { product: pid }), /תמונה שלנו/);
});

test("no budget: one money approval of its own, nothing made", async () => {
  const r = await tool("video_generate", { product: pid, from: pic });
  assert.equal(r.ok, false);
  assert.match(r.approval, /^AP-/);
  const again = await tool("video_generate", { product: pid, from: pic });
  assert.equal(again.approval, r.approval);
  const ap = await tool("get_record", { type: "approval", id: r.approval });
  assert.equal(ap.kind, "money");
  assert.match(ap.title, /תקציב חודשי לוידאו וקול/);
  assert.equal(ap.cost, 450);
  assert.equal(calls.length, 0);
  await tool("decide_approval", { id: ap.id, decision: "approved" });
});

let clipId;
test("a clip from our picture: image-to-video, file polled and downloaded, length and cost saved", async () => {
  const r = await tool("video_generate", { product: pid, from: pic, direction: "יד מלבישה רתמה" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.seconds, 8);
  clipId = r.asset;
  const post = calls.find((c) => c.url.endsWith("/interactions"));
  assert.equal(post.body.model, "gemini-omni-1.1-flash");
  assert.equal(post.body.generation_config.video_config.task, "image_to_video");
  assert.equal(post.body.response_format.aspect_ratio, "9:16");
  assert.equal(post.body.input[0].type, "image");
  assert.match(post.body.input[1].text, /No speech/);
  assert.match(post.body.input[1].text, /exactly/);
  const a = await tool("get_record", { type: "asset", id: clipId });
  assert.equal(a.kind, "video");
  assert.equal(a.status, "new");
  assert.equal(a.references, pic);
  const k = /k=([a-f0-9]{24})/.exec(a.url)[1];
  const f = await fetch(`${base}/api/app?op=img&k=${k}`);
  assert.equal(f.headers.get("content-type"), "video/mp4");
  const st = await tool("media_status", {});
  assert.equal(st.this_month.videos, 1);
  assert.ok(st.spent_ils > 2.5 && st.spent_ils < 3.5, String(st.spent_ils));
});

test("a clip that takes longer is saved as rendering and finished by media_poll (and the clock)", async () => {
  interaction = "pending";
  const r = await tool("video_generate", { product: pid, scene: true, direction: "כלב מושך ברחוב" });
  assert.equal(r.pending, true);
  const a = await tool("get_record", { type: "asset", id: r.asset });
  assert.equal(a.status, "rendering");
  assert.equal(calls.filter((c) => c.url.endsWith("/interactions")).pop().body.generation_config.video_config.task, "text_to_video");
  const done = await tool("media_poll", { asset: r.asset });
  assert.equal(done.ok, true);
  assert.equal((await tool("get_record", { type: "asset", id: r.asset })).status, "new");
  assert.deepEqual(await MD.collect("app"), []);
  interaction = "uri";
});

let voiceId;
test("Hebrew voice-over: our script, ElevenLabs v3, saved with its length", async () => {
  process.env.ELEVENLABS_API_KEY = "el-key";
  const st = await tool("media_status", { voices: true });
  assert.equal(st.voices[0].id, "vo1");
  const r = await tool("voice_generate", { product: pid, text: "הוא מושך מהרגע שיוצאים מהדלת? יש דרך רגועה יותר." });
  assert.equal(r.ok, true, JSON.stringify(r));
  voiceId = r.asset;
  assert.equal(r.seconds, 6);
  const tts = calls.find((c) => c.url.includes("/text-to-speech/vo1"));
  assert.equal(tts.body.model_id, "eleven_v3");
  const a = await tool("get_record", { type: "asset", id: voiceId });
  assert.equal(a.kind, "voice");
  assert.match(a.prompt, /מושך/);
  assert.match(await toolErr("ad_compose", { product: pid, clips: [clipId], voice: pic }), /לא מה שצריך/);
});

test("the ad: clips, voice, right-to-left captions, AI label and end card; finished by polling; brief gets the link", async () => {
  process.env.CREATOMATE_API_KEY = "cm-key";
  const cr = await tool("save_record", { type: "creative", fields: { title: "פתיח משיכה", product: pid, kind: "video", brief: "הוק" } });
  assert.match(await toolErr("ad_compose", { product: pid, clips: [foreign] }), /זכויות יוצרים/);
  const r = await tool("ad_compose", { product: pid, clips: [clipId, pic], voice: voiceId, captions: ["מושך מהדלת?", "יש דרך רגועה"], headline: "טיול רגוע מהיום", creative: cr.id, aspect: "4:5" });
  assert.equal(r.pending, true, JSON.stringify(r));
  const sc = calls.find((c) => c.url === "https://api.creatomate.com/v2/renders").body;
  assert.equal(sc.width, 1080); assert.equal(sc.height, 1350);
  const texts = sc.elements.filter((e) => e.type === "text");
  assert.ok(texts.every((t) => t.text_direction === "rtl"));
  assert.ok(texts.some((t) => t.text === "נוצר בעזרת AI"));
  assert.ok(texts.some((t) => t.text === "169 ₪"));
  assert.ok(texts.some((t) => t.text === "להזמנה באתר"));
  assert.equal(sc.elements.filter((e) => e.type === "audio").length, 1);
  assert.deepEqual(sc.elements.filter((e) => e.track === 1 && e.time === 0).map((e) => e.type), ["video"]);
  assert.equal(sc.duration, 8 + 3 + 2.5);
  const done = await tool("media_poll", { asset: r.asset });
  assert.equal(done.ok, true, JSON.stringify(done));
  const a = await tool("get_record", { type: "asset", id: r.asset });
  assert.equal(a.kind, "ad_video");
  assert.equal(a.url, "https://f002.creatomate.com/r1.mp4"); // no Blob here: kept at Creatomate, with a note
  assert.match(a.notes, /30 יום/);
  const c2 = await tool("get_record", { type: "creative", id: cr.id });
  assert.equal(c2.asset_url, a.url);
  assert.equal(c2.status, "ready");
  assert.equal((await tool("media_status", {})).this_month.ads, 1);
});

test("the monthly ceiling holds", async () => {
  const ap = (await tool("list_records", { type: "approval" })).records.find((x) => /וידאו וקול/.test(x.title));
  await tool("save_record", { type: "approval", id: ap.id, fields: { cost: 5 } });
  const r = await tool("video_generate", { product: pid, from: pic });
  assert.equal(r.ok, false);
  assert.equal(r.over, true);
});
