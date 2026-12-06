// Store HQ · the agents' clock. Vercel cron calls GET /api/tick (vercel.json) daily, and GitHub Actions calls
// GET /api/tick?mode=frequent hourly (.github/workflows/tick.yml), both with Authorization: Bearer <CRON_SECRET>.
// Without CRON_SECRET it refuses, except on the dev server. The answer never includes record contents.
"use strict";
const H = require("./_lib/http.js");
const A = require("./_lib/auth.js");
const AG = require("./_lib/agents.js");

module.exports = async (req, res) => {
  const secret = H.env("CRON_SECRET");
  const auth = String(req.headers.authorization || "");
  if (!(secret ? H.same(auth, `Bearer ${secret}`) : A.dev())) return H.send(res, 401, { error: "unauthorized" });
  try {
    const t0 = Date.now();
    await require("./_lib/seed.js").ensureSeed();
    await require("./_lib/notify.js").digest().catch((e) => console.error("digest:", e && e.message));
    const follow_ups = (await require("./_lib/actions.js").followUps("app").catch((e) => { console.error("follow-ups:", e && e.message); return []; })).length;
    // Competitors whose weekly check is due: plain catalogue reads, no Claude (up to ~40s of the tick).
    const competitors = (await require("./_lib/competitors.js").checkDue(40000, "app").catch((e) => { console.error("competitors:", e && e.message); return []; })).length;
    const research = (await require("./_lib/research.js").collect("app").catch((e) => { console.error("research:", e && e.message); return []; })).length;
    const media = (await require("./_lib/media.js").collect("app").catch((e) => { console.error("media:", e && e.message); return []; })).length;
    const r = await AG.tick(250000 - (Date.now() - t0), { frequent: H.query(req).mode === "frequent" });
    return H.send(res, 200, { ok: true, ...r, follow_ups, competitors, research, media, ms: Date.now() - t0 });
  } catch (e) {
    console.error("tick:", e && e.message);
    return H.send(res, 500, { ok: false, error: e && e.message ? e.message.slice(0, 200) : "error" });
  }
};
