// Store HQ · agent runs that stop early: closing summary, partial status, cost guards, continuing across ticks.
// A fake Claude client replays scripted responses and records every request.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "../dev/server.mjs";

process.env.SHQ_DEV = "1";
process.env.SHQ_NO_SEED = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

let server, base, cookie = "";
before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: "store-dev" }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(() => server.close());
const app = async (body) => { const r = await fetch(`${base}/api/app`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const tool = async (name, args) => { const r = await app({ op: "tool", name, args }); if (r.status !== 200) throw new Error(`${name}: ${r.json && r.json.error}`); return r.json.result; };
const { createRequire } = await import("node:module");
const AG = createRequire(import.meta.url)("../api/_lib/agents.js");

// script: function(req, n) → response
const fake = (script) => {
  const reqs = [];
  AG._setClient({ beta: { messages: { create: async (req) => { reqs.push(JSON.parse(JSON.stringify(req))); const r = script(req, reqs.length); if (r instanceof Error) throw r; return r; } } } });
  return reqs;
};
const toolUse = (n) => ({ stop_reason: "tool_use", usage: { input_tokens: 250000, output_tokens: 100 }, content: [{ type: "text", text: `צעד ${n}` }, { type: "tool_use", id: `tu_${n}`, name: "list_records", input: { type: "task", limit: 1 } }] });
const said = (text, extra) => ({ stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 5000 }, content: [{ type: "text", text }], ...(extra || {}) });

let agent, partial;
test("a run that hits its token cap stops, writes a closing summary and is marked partial", async () => {
  agent = (await tool("install_agent", { template: "supplier_scout" })).agent;
  const reqs = fake((req, n) => (req.tool_choice ? said("מה נעשה: נשמר SP-001.\nמה נשאר: לבדוק 2 ספקים.\nאיך להמשיך: מהספק השני.") : toolUse(n)));
  partial = await AG.runAgent(await tool("get_record", { type: "agent", id: agent.id }), { trigger: "owner" });
  assert.equal(partial.status, "partial");
  assert.equal(partial.stop, "token_budget");
  assert.match(partial.summary, /מה נשאר/);
  // 2 working calls (500K > 400K cap) + the closing call
  assert.equal(reqs.length, 3);
  const first = reqs[0], last = reqs[2];
  assert.deepEqual(first.cache_control, { type: "ephemeral" });
  assert.equal(first.context_management.edits[0].type, "clear_tool_uses_20250919");
  assert.ok(first.betas.includes("context-management-2025-06-27"));
  assert.deepEqual(last.tool_choice, { type: "none" });
  const tail = last.messages[last.messages.length - 1];
  assert.equal(tail.role, "user");
  assert.ok(tail.content.some((b) => b.type === "tool_result") && tail.content.some((b) => b.type === "text" && /אל תפעיל כלים/.test(b.text)));
  assert.equal(partial.usage.calls, 3);
});

test("continuing a partial run starts from its summary and links both runs", async () => {
  const reqs = fake(() => said("סיימתי את 2 הספקים."));
  const next = await tool("run_agent", { agent: agent.id, continue_run: partial.id });
  assert.equal(next.status, "done");
  assert.equal(next.continued_from, partial.id);
  assert.equal(next.continues, 1);
  assert.match(reqs[0].messages[0].content, new RegExp(`המשך של ריצה ${partial.id}`));
  assert.match(reqs[0].messages[0].content, /מה נשאר: לבדוק 2 ספקים/);
  const prev = await tool("get_record", { type: "run", id: partial.id });
  assert.equal(prev.continued_by, next.id);
  await assert.rejects(tool("run_agent", { agent: agent.id, continue_run: partial.id }), /already continued/);
  await assert.rejects(tool("run_agent", { agent: agent.id, continue_run: next.id }), /only a run that stopped early/);
});

test("context editing refused by the API: the loop goes on without it", async () => {
  const reqs = fake((req) => (req.context_management ? Object.assign(new Error("context_management: not supported"), { status: 400 }) : said("בוצע.")));
  const r = await AG.runAgent(await tool("get_record", { type: "agent", id: agent.id }), { trigger: "owner" });
  assert.equal(r.status, "done");
  assert.equal(reqs.length, 2);
  assert.ok(!reqs[1].context_management && !reqs[1].betas.includes("context-management-2025-06-27"));
});

test("the tick marks runs cut off by the server and continues partial runs", async () => {
  // a run stuck in "running" for 20 minutes
  const S = createRequire(import.meta.url)("../api/_lib/store.js");
  const old = await tool("list_records", { type: "run", limit: 1 });
  const stuck = { ...old.records[0], id: "RN-900", status: "running", started: new Date(Date.now() - 20 * 60000).toISOString(), finished: undefined, continued_by: undefined, continued_from: undefined, summary: "" };
  await S.hset("rec:run", stuck.id, stuck);
  const reqs = fake(() => said("המשכתי וסיימתי."));
  const off = await AG.tick(250000, {});
  assert.deepEqual([off.auto, off.stale, off.ran], [false, ["RN-900"], []], "main switch off: the run is marked, nothing starts");
  assert.equal(reqs.length, 0);
  await tool("set_auto_runs", { on: true });
  const out = await AG.tick(250000, {});
  const cont = out.ran.find((x) => x.continued === "RN-900");
  assert.ok(cont, JSON.stringify(out));
  assert.equal(cont.status, "done");
  assert.match(reqs.at(-1).messages[0].content, /השרת עצר את הריצה/);
  const marked = await tool("get_record", { type: "run", id: "RN-900" });
  assert.equal(marked.stop, "killed");
  assert.ok(marked.continued_by);
});

test("an agent that is turned off: the clock starts nothing for it, a person still can", async () => {
  const S = createRequire(import.meta.url)("../api/_lib/store.js");
  await tool("save_record", { type: "agent", id: agent.id, fields: { schedule: "daily", hour: 0, enabled: "no" } });
  const old = await tool("list_records", { type: "run", limit: 1 });
  const at = new Date(Date.now() - 3600e3).toISOString();
  await S.hset("rec:run", "RN-901", { ...old.records[0], id: "RN-901", agent: agent.id, status: "partial", stop: "time_budget", started: at, finished: at, continues: 0, continued_by: undefined, continued_from: undefined, summary: "נשאר עוד." });
  await S.hset("cfg", "agentq", [{ agent: agent.id, name: "x", note: "בדיקה", at: new Date().toISOString() }]);
  await S.hset("cfg", "clock", {});
  const reqs = fake(() => said("בוצע."));
  const out = await AG.tick(250000, { frequent: true });
  assert.deepEqual(out.ran, [], "no schedule, no queue, no continuing");
  assert.equal(reqs.length, 0, "no paid call");
  assert.equal((await AG.queueOf()).length, 0);
  assert.ok((await app({ op: "tool", name: "get_overview", args: {} })).json.result.agents_off.includes(agent.id));
  assert.equal((await tool("run_agent", { agent: agent.id, continue_run: "RN-901" })).status, "done");
  assert.equal((await tool("run_agent", { agent: agent.id })).status, "done");
});
