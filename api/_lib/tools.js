// Store HQ · the tools. One list serves three callers: Claude through the MCP connector (api/mcp.js), the agents
// (agents.js) and "Ask Claude" inside the app (api/chat.js). Each tool says who may use it:
//   scope   read | write | external (calls Shopify, costs money or quota) | delete
//   agents  false keeps it away from agents (deleting, starting other agents)
//   chief   true: only the chief manager agent ("המנהל הראשי") gets it (queueing other agents)
"use strict";
const M = require("./model.js");
const I = require("./integrations.js");
const AC = require("./actions.js");
const SH = require("./shopify.js");

const TYPE_NAMES = Object.keys(M.TYPES);
const fieldDoc = (t) => {
  const T = M.TYPES[t];
  const fs = Object.entries(T.fields).filter(([, f]) => !f.computed).map(([k, f]) => `${k}${f.required ? "*" : ""}${f.type === "select" ? `(${f.options.join("|")})` : f.type === "ref" ? `(→${f.ref} id)` : f.type === "number" ? "(number)" : f.type === "date" ? "(YYYY-MM-DD)" : ""}`);
  return `- ${t} (${T.label})${T.readOnly ? " read only" : ""}: ${fs.join(", ")}${T.note ? `. ${T.note}` : ""}`;
};
const SCHEMA_DOC = TYPE_NAMES.map(fieldDoc).join("\n");

const obj = (properties, required) => ({ type: "object", properties, required: required || [], additionalProperties: false });
const typeProp = { type: "string", enum: TYPE_NAMES, description: "Record type." };

const TOOLS = [
  {
    name: "get_overview", title: "Business overview", scope: "read",
    description: "Today's picture of the store business: counts, product pipeline by stage, top-scored products, test spend/revenue/ROAS, orders in the last 30 days (stuck, issues), open tasks, recent learnings, the scoring weights and recent changes. Start here.",
    input_schema: obj({}),
    run: () => M.overview(),
  },
  {
    name: "list_records", title: "List records", scope: "read",
    description: `List records of one type, newest first, optionally filtered by exact field values (e.g. {"stage":"testing"}). Types and fields:\n${SCHEMA_DOC}`,
    input_schema: obj({ type: typeProp, filter: { type: "object", description: "Exact-match field filters.", additionalProperties: true }, limit: { type: "integer", minimum: 1, maximum: 200 } }, ["type"]),
    run: async (_c, a) => ({ records: await M.list(a.type, a.filter, a.limit || 50) }),
  },
  {
    name: "get_record", title: "Get a record", scope: "read",
    description: "One record by type and id (e.g. product PD-004).",
    input_schema: obj({ type: typeProp, id: { type: "string" } }, ["type", "id"]),
    run: async (_c, a) => { const r = await M.get(a.type, a.id); if (!r) throw Object.assign(new Error(`No ${a.type} ${a.id}.`), { status: 404 }); return r; },
  },
  {
    name: "search", title: "Search", scope: "read",
    description: "Find records of any type by text or id.",
    input_schema: obj({ query: { type: "string" } }, ["query"]),
    run: async (_c, a) => ({ results: await M.search(a.query) }),
  },
  {
    name: "save_record", title: "Create or update a record", scope: "write",
    description: `Create a record (no id) or update one (id; only the fields you pass change; null clears a field). Look first (search/list_records) and update instead of duplicating. Computed fields (score, veto, ctr, cpa, roas) are set by the app. Closing an experiment (outcome winner/loser/inconclusive) with a learning also saves a learning record. Types and fields (* required):\n${SCHEMA_DOC}\nRules: hooks hold only the abstract structure, never a competitor's wording, footage, images or brand; creative briefs are our own original work.`,
    input_schema: obj({ type: typeProp, id: { type: "string", description: "Omit to create." }, fields: { type: "object", additionalProperties: true } }, ["type", "fields"]),
    run: async (c, a) => {
      if (M.TYPES[a.type].readOnly) throw Object.assign(new Error(`${a.type} records are written by the app only.`), { status: 400 });
      if (a.type === "agent" && c.via === "agent") throw Object.assign(new Error("Agents can't create or change agents."), { status: 403 });
      return M.save(a.type, a.fields, a.id, c.by);
    },
  },
  {
    name: "import_records", title: "Import many records", scope: "write",
    description: "Save many records at once, idempotently: a record whose title field (problem.title, product.name, hook.template, creative.title, experiment.title, campaign.name, order.number, learning.insight, task.title, supplier.name, action.title, approval.title) matches an existing one is updated, otherwise created. Link records by title with refs, e.g. {type:\"product\", fields:{name:\"…\"}, refs:{problem:\"<problem title>\"}}; items are saved in order, so a batch can link to records it creates earlier. Use it to bring a whole research round, a scoring table or a plan into Store HQ. Same fields and rules as save_record.",
    input_schema: obj({ items: { type: "array", maxItems: 200, items: { type: "object", properties: { type: typeProp, fields: { type: "object", additionalProperties: true }, refs: { type: "object", additionalProperties: { type: "string" } } }, required: ["type", "fields"], additionalProperties: false } } }, ["items"]),
    run: async (c, a) => {
      if (c.via === "agent" && a.items.some((x) => x.type === "agent")) throw Object.assign(new Error("Agents can't create or change agents."), { status: 403 });
      return M.importRecords(a.items, c.by);
    },
  },
  {
    name: "delete_record", title: "Delete a record", scope: "delete", agents: false,
    description: "Delete a record. Only when the owner asked for it.",
    input_schema: obj({ type: typeProp, id: { type: "string" } }, ["type", "id"]),
    run: async (c, a) => ({ deleted: await M.remove(a.type, a.id, c.by) }),
  },
  {
    name: "list_approvals", title: "Approvals waiting", scope: "read",
    description: "The owner's approval queue: requests about money, publishing, legal or brand, with their status (pending, changes = sent back with a note, approved, rejected). Agents create requests with save_record type approval (title, kind, recommendation, alternatives, cost, evidence, related) and never decide them.",
    input_schema: obj({ status: { type: "string", enum: ["pending", "changes", "approved", "rejected"] } }),
    run: async (_c, a) => ({ approvals: await M.list("approval", a.status ? { status: a.status } : null, 100) }),
  },
  {
    name: "decide_approval", title: "Decide an approval request", scope: "write", agents: false,
    description: "Record the owner's decision on an approval request: approved (creates a task to carry it out), rejected (needs the reason; saved as a learning) or changes (sent back to the agents with the note). Only the owner and admins decide. Through the connector, only when they said so in their own words.",
    input_schema: obj({ id: { type: "string" }, decision: { type: "string", enum: ["approved", "rejected", "changes"] }, note: { type: "string" } }, ["id", "decision"]),
    run: async (c, a) => M.decide(a.id, a.decision, a.note, c.by, c.name),
  },
  {
    name: "score_product", title: "Score a product", scope: "write",
    description: "Set a product's scorer criteria (1–5 each) with the evidence, and get its weighted score and vetoes back. Criteria: c_pain (pain severity/frequency), c_spend (proven spend: ads running 30+ days, sales, prices paid), c_demand_il (Israeli demand: Hebrew search volume/trend), c_margin (gross margin at a realistic NIS price incl. shipping and VAT), c_brand (room for a range around one problem, repeat purchase), c_gap (differentiation: what only we offer against Israeli competitors), c_competition (set by the app from the competitor records: proven demand vs. a crowded market; don't set it by hand), c_regulatory (regulatory simplicity in Israel), c_shipping (shipping/returns risk; 5 = low risk). A 1 on margin or regulation is a veto. Score only from evidence; leave a criterion out rather than guess.",
    input_schema: obj({
      id: { type: "string", description: "Product id." },
      scores: obj(Object.fromEntries(M.CRITERIA.filter((k) => !M.TYPES.product.fields[k].computed).map((k) => [k, { type: "integer", minimum: 1, maximum: 5 }]))),
      evidence: { type: "string", description: "Evidence per criterion, with links." },
      main_risk: { type: "string" }, cheapest_test: { type: "string" },
    }, ["id", "scores"]),
    run: async (c, a) => {
      const fields = { ...a.scores };
      for (const k of ["evidence", "main_risk", "cheapest_test"]) if (a[k]) fields[k] = a[k];
      const p = await M.save("product", fields, a.id, c.by);
      return { id: p.id, name: p.name, score: p.score, veto: p.veto, weights: (await M.weights()).values };
    },
  },
  {
    name: "get_scoring_model", title: "Scoring model", scope: "read",
    description: "The product scoring model: current weights, version and how they changed over time (recalibrated from real test results).",
    input_schema: obj({}),
    run: () => M.weights(),
  },
  {
    name: "recalibrate_scoring", title: "Recalibrate the scoring model", scope: "write",
    description: "Move the scoring weights toward the criteria that best separated winning from losing products in real tests (needs 5+ decided products). Re-scores every product and records a learning.",
    input_schema: obj({}),
    run: (c) => M.recalibrate(c.by),
  },
  {
    name: "unit_economics", title: "Unit economics", scope: "read",
    description: "Israeli unit economics for one order: price incl. VAT (18% by default), product cost, shipping, payment fees (3.5% by default) and optional CPA → net price, gross margin, break-even CPA and ROAS, profit per order.",
    input_schema: obj({ price: { type: "number" }, cost: { type: "number" }, shipping_cost: { type: "number" }, cpa: { type: "number" }, vat: { type: "number" }, fee_pct: { type: "number" } }, ["price", "cost"]),
    run: async (_c, a) => M.unitEconomics(a),
  },
  {
    name: "get_learnings", title: "Learnings", scope: "read",
    description: "What the business has learned (from tests, research and model updates), newest first. Read before deciding or creating.",
    input_schema: obj({ topic: { type: "string", enum: M.TYPES.learning.fields.topic.options }, limit: { type: "integer", minimum: 1, maximum: 100 } }),
    run: async (_c, a) => ({ learnings: await M.list("learning", a.topic ? { topic: a.topic } : null, a.limit || 30) }),
  },
  {
    name: "prepare_outreach", title: "Prepare supplier outreach", scope: "write",
    description: `Draft one inquiry per supplier of a product (English, with the product's supplier_questions plus the standing ones: no MOQ, per-order dropshipping to Israel, automatic ordering and tracking, unit price, shipping cost and days to Israel, branded packaging/insert without minimum, processing time, defects, a sample) as "action" records (kind outreach, status needs_approval, channel email/whatsapp/form/platform from the supplier's business contact), and open ONE approval request (kind outreach) for the batch. Skips rejected suppliers, suppliers with moq > 1 and suppliers that already have an open outreach. By default takes the product's candidate suppliers; pass supplier ids to choose. Nothing is sent: after the owner approves, the actions become ready and a person sends each with one tap. Standing questions: ${AC.STANDING_QUESTIONS.length}.`,
    input_schema: obj({ product: { type: "string", description: "Product id (PD-…)." }, suppliers: { type: "array", items: { type: "string" }, description: "Supplier ids; omit for all candidates." }, questions: { type: "string", description: "Extra questions in English, one per line." }, note: { type: "string", description: "Why now (Hebrew), shown on the actions." } }, ["product"]),
    run: async (c, a) => AC.prepareOutreach(a, c.by),
  },
  {
    name: "mark_action", title: "Mark a prepared action", scope: "write",
    description: "Record what happened with a prepared action (type action): sent (the person sent the message or submitted the form; outreach then waits for a reply, gets a follow-up date, and its supplier becomes contacted; only for actions that are ready, i.e. approved), done, skipped, or ready (reopen). Agents may not mark sent: only a person, or Claude acting in the person's own Gmail/browser at their request.",
    input_schema: obj({ id: { type: "string" }, status: { type: "string", enum: ["sent", "done", "skipped", "ready"] }, note: { type: "string", description: "Hebrew: what was done or why skipped." } }, ["id", "status"]),
    run: async (c, a) => {
      if (c.via === "agent" && a.status === "sent") throw Object.assign(new Error("Agents can't mark messages as sent: only a person sends."), { status: 403 });
      return AC.markAction(a.id, a.status, a.note, c.by);
    },
  },
  {
    name: "record_reply", title: "Record a supplier's reply", scope: "write",
    description: "Save a supplier's reply on its outreach action and read it into the supplier record: unit price and shipping (converted from USD at USD_ILS, default 3.7, marked as an assumption), delivery days, MOQ, branding, per-order dropshipping, a Hebrew summary and what is still open. A supplier that needs a minimum order or won't ship single orders is rejected (the owner's rule); otherwise it becomes quoted. Give reply (the text) and, if you already read it, answers; without answers Claude reads the text. Never invent answers the reply doesn't state.",
    input_schema: obj({ id: { type: "string", description: "The outreach action (AC-…)." }, reply: { type: "string" }, answers: obj({ moq: { type: "integer" }, per_order_dropship: { type: "string", enum: ["yes", "no", "unknown"] }, unit_price_usd: { type: "number" }, shipping_usd: { type: "number" }, shipping_days: { type: "integer" }, branding: { type: "string", enum: ["yes", "maybe", "no"] }, summary_he: { type: "string" }, open_questions_he: { type: "string" } }) }, ["id"]),
    run: async (c, a) => AC.recordReply(a.id, a.reply, a.answers, c.by),
  },
  {
    name: "fetch_page", title: "Read a web page", scope: "read",
    description: "Read a public web page as plain text (title + text, up to 60,000 characters): supplier and product pages, platform help pages, government service pages, any link stored in a record. Many marketplaces block automated reading (AliExpress, Alibaba, CJ): for supplier prices and shipping use supplier_search / supplier_quote (CJ's official API); otherwise say so and prepare a browser task (an action with browser_prompt) for the owner instead of guessing. Keep only facts with their link; never store competitor wording or review text.",
    input_schema: obj({ url: { type: "string" }, max_chars: { type: "integer", minimum: 1000, maximum: 60000 } }, ["url"]),
    run: async (_c, a) => AC.fetchPage(a.url, a.max_chars),
  },
  {
    name: "supplier_search", title: "Search CJdropshipping suppliers", scope: "external",
    description: "Search per-order (MOQ 1) supplier listings on CJdropshipping through its official API instead of reading blocked pages: price (low end of a range, plus price_high_usd), inventory, and for the top results weight, variants and the cheapest shipping to Israel with days and carrier, landed cost in ILS. Query in English works best (CJ search is loose: check titles); max_price in USD. Needs CJ_API_KEY and says how to connect otherwise. Use supplier_quote to save a listing as a supplier. USD→ILS is an assumption (USD_ILS).",
    input_schema: obj({ query: { type: "string" }, max_price: { type: "number" }, size: { type: "integer", minimum: 1, maximum: 50 }, freight: { type: "integer", minimum: 0, maximum: 5, description: "How many top results get a shipping quote to Israel (default 3)." } }, ["query"]),
    run: async (_c, a) => require("./sourcing.js").search(a),
  },
  {
    name: "supplier_quote", title: "Quote one CJ listing to Israel", scope: "external",
    description: "One CJdropshipping listing in depth through the official API: variants with price and weight, and the shipping options to Israel per variant with cost and days. best = the cheapest landed cost in ILS; chosen = the variant a supplier record carries: the one you name with vid or match (a word of the variant name, e.g. \"M\" or \"Black\"; pick the size or model most customers will buy), otherwise the middle-priced quoted one; range_ils = landed cost across quoted variants. save with product (PD-…) saves it as a supplier candidate (per-order, MOQ 1, link, unit cost and shipping in ILS for the chosen variant, evidence with date, variant and range; the listing's picture links go to supplier.images for looking inside the app only, never to the store or as a reference); with supplier (SP-…) it updates that record's numbers. Always give short_name when saving: what is sold, in Hebrew, 2–5 words; it is the name people see.",
    input_schema: obj({ id: { type: "string", description: "CJ pid." }, product: { type: "string" }, supplier: { type: "string" }, variants: { type: "integer", minimum: 1, maximum: 6, description: "How many variants get a shipping quote (default 3)." }, vid: { type: "string" }, match: { type: "string" }, short_name: { type: "string", description: "Hebrew name of the item, 2–5 words, no item numbers (e.g. \"כיסוי אוזניים מרגיע\")." }, save: { type: "boolean" } }, ["id"]),
    run: async (c, a) => require("./sourcing.js").quote({ ...a, by: c.by }),
  },
  {
    name: "supplier_images", title: "Supplier pictures from CJ (inside the app only)", scope: "external",
    description: "Fetch a CJ supplier's listing pictures through CJ's API and keep them as links on the supplier record (images), so the team can see and compare suppliers' products inside the app. They are the supplier's pictures: never put them on the store, in ads, or use them as a reference for generated pictures.",
    input_schema: obj({ supplier: { type: "string", description: "Supplier id (SP-…) with a CJ link." } }, ["supplier"]),
    run: async (c, a) => require("./studio.js").supplierImages(a.supplier, c.by),
  },
  {
    name: "studio_status", title: "Content studio: budget and setup", scope: "read",
    description: "The picture studio's state: whether the image model is connected (GEMINI_API_KEY), the model and size, price per picture, the approved monthly budget (a money approval), spend and pictures this month, how many pictures are left, and where files are kept (Vercel Blob or Redis).",
    input_schema: obj({}),
    run: async () => require("./studio.js").budget(),
  },
  {
    name: "image_generate", title: "Make our own pictures", scope: "external",
    description: "Make 1–4 original pictures with the image model (Google Gemini) from a product's facts (our own texts), a creative brief (CR-) and a direction, and save each as an asset record (AS-) with its link, prompt and cost. kind: product (studio shot, 1:1), lifestyle (4:5), ad (4:5), story (9:16), banner (16:9), other; aspect overrides. references: up to 4 of OUR OWN asset ids (generated here or our own photos, e.g. of the sample) to keep the product's look; supplier, marketplace or competitor pictures are refused. text_overlay: Hebrew text to render (check it before use); otherwise no text. Costs money: it works only within an approved monthly budget (it opens the money request once if there is none); agents also stop at a daily cap. Pictures are drafts: the owner picks what goes on the store (asset_to_store) or into ads.",
    input_schema: obj({ product: { type: "string" }, creative: { type: "string" }, kind: { type: "string", enum: ["product", "lifestyle", "ad", "story", "banner", "other"] }, aspect: { type: "string", enum: ["1:1", "4:5", "9:16", "16:9", "3:4", "4:3"] }, direction: { type: "string", description: "What to show, mood, setting (Hebrew or English)." }, count: { type: "integer", minimum: 1, maximum: 4 }, references: { type: "array", maxItems: 4, items: { type: "string" } }, text_overlay: { type: "string" }, budget_ils: { type: "number", description: "Monthly ceiling to ask for when no budget exists yet (default 100)." } }),
    run: async (c, a) => require("./studio.js").generate(a, c),
  },
  {
    name: "asset_to_store", title: "Put a picture on the product's store page", scope: "write",
    description: "Add one of our own pictures (asset AS-…) to its product's store images (product.images, in order), or take it off (remove). It goes to Shopify with the next push, as a draft. Only our own pictures; supplier pictures are refused.",
    input_schema: obj({ asset: { type: "string" }, remove: { type: "boolean" } }, ["asset"]),
    run: async (c, a) => require("./studio.js").toStore(a.asset, c.by, a.remove),
  },
  {
    name: "media_status", title: "Video studio: setup and budget", scope: "read",
    description: "The video studio's state: whether clips (Google's video model in the Gemini API, GEMINI_API_KEY), Hebrew voice-over (ElevenLabs, ELEVENLABS_API_KEY) and ad composition (Creatomate, CREATOMATE_API_KEY) are connected, prices (per clip, per 100 characters, per 30 s ad), the approved monthly budget for video and voice (a money approval), spend and counts this month, file storage, and what is missing to connect. voices: also list the ElevenLabs voices (id, name).",
    input_schema: obj({ voices: { type: "boolean" } }),
    run: async (_c, a) => require("./media.js").status(a),
  },
  {
    name: "video_generate", title: "Make a short video clip", scope: "external",
    description: "Make one short clip (about 8 seconds, vertical 9:16 or 16:9) with Google's video model and save it as an asset (AS-, kind video). from: one of OUR OWN pictures (asset AS-…, generated or our photo of the sample) that the clip starts from, so the product looks exactly like itself; scene: true for a shot of the problem without the product (text only). Direction, the product's facts and a creative brief (CR-) shape the prompt; no speech or text in the clip (the voice-over and Hebrew captions come in ad_compose). Supplier, marketplace or competitor pictures are refused. Costs money: only within the approved monthly video and voice budget (opens the money request once if there is none); agents stop at a daily cap. A clip that takes longer comes back pending (status rendering): read it with media_poll.",
    input_schema: obj({ product: { type: "string" }, creative: { type: "string" }, from: { type: "string", description: "Our own picture (AS-…) the clip starts from." }, scene: { type: "boolean" }, direction: { type: "string" }, aspect: { type: "string", enum: ["9:16", "16:9"] }, budget_ils: { type: "number", description: "Monthly ceiling to ask for when no budget exists yet (default 450, subscriptions included)." } }),
    run: async (c, a) => require("./media.js").video(a, c),
  },
  {
    name: "voice_generate", title: "Record a Hebrew voice-over", scope: "external",
    description: "Turn our own Hebrew script (text, up to 1,500 characters ≈ 60 s; write it first, e.g. from a creative brief: short sentences, the hook first, no medical or invented claims) into a voice-over with ElevenLabs, saved as an asset (AS-, kind voice) with its length. voice: an ElevenLabs voice id (media_status voices lists them), otherwise ELEVENLABS_VOICE_ID or the account's first voice. Costs money within the monthly video and voice budget.",
    input_schema: obj({ text: { type: "string" }, product: { type: "string" }, creative: { type: "string" }, voice: { type: "string" }, title: { type: "string" } }, ["text"]),
    run: async (c, a) => require("./media.js").voice(a, c),
  },
  {
    name: "ad_compose", title: "Put a video ad together", scope: "external",
    description: "Render a finished video ad with Creatomate from our own material and save it as an asset (AS-, kind ad_video): clips (up to 8 of our assets in order: video clips and/or our pictures, 3 s each), voice (a voice asset), captions (Hebrew lines, shown in order over the clips, right to left), an end card (headline, price: the product's by default, cta: default \"להזמנה באתר\") and a small \"נוצר בעזרת AI\" label (ai_label false to leave out; platforms require disclosing AI ads). aspect 9:16 (Reels/TikTok, default), 4:5 (feed) or 1:1. With creative, the brief gets the ad's link and becomes ready. Rendering takes ~30-60 s: the answer may be pending (read with media_poll). Costs money within the monthly video and voice budget. Never a person presented as a customer or an invented testimonial.",
    input_schema: obj({ product: { type: "string" }, clips: { type: "array", minItems: 1, maxItems: 8, items: { type: "string" } }, voice: { type: "string" }, captions: { type: "array", maxItems: 12, items: { type: "string" } }, headline: { type: "string" }, cta: { type: "string" }, price: { type: "number" }, aspect: { type: "string", enum: ["9:16", "4:5", "1:1"] }, creative: { type: "string" }, end_image: { type: "string" }, ai_label: { type: "boolean" }, title: { type: "string" } }, ["product", "clips"]),
    run: async (c, a) => require("./media.js").compose(a, c),
  },
  {
    name: "media_poll", title: "Finish a clip or ad that is rendering", scope: "write",
    description: "Check a video asset that is still rendering (status rendering) and, when it is ready, save the file and its cost. The clock also finishes them.",
    input_schema: obj({ asset: { type: "string" } }, ["asset"]),
    run: async (c, a) => require("./media.js").poll(a.asset, c.by),
  },
  {
    name: "content_write", title: "Write store page or ad copy", scope: "write",
    description: "Claude writes, in Hebrew and our own words, from the product's facts, its problem, the brand, the hook library (abstract structure only) and the latest learnings: what store_page → title, handle, benefits, description and FAQ; what ad_copy → count (1–6) ad versions, each with angle, opening hook, primary text, headline, CTA and a picture idea. No medical or invented claims, numbers or reviews; facts that are missing are listed. save: store_page writes into the product (store fields; Shopify only on the next push, as a draft); ad_copy saves each version as a creative brief (CR-, kind copy). Without save it returns the draft only; draft + save keeps a draft the person already read without writing it again.",
    input_schema: obj({ product: { type: "string" }, what: { type: "string", enum: ["store_page", "ad_copy"] }, count: { type: "integer", minimum: 1, maximum: 6 }, direction: { type: "string" }, save: { type: "boolean" }, draft: { type: "object", additionalProperties: true, description: "A draft returned earlier, to save as it is (no new writing)." } }, ["product", "what"]),
    run: async (c, a) => require("./studio.js").write(a, c),
  },
  {
    name: "sync_shopify_orders", title: "Sync orders from Shopify", scope: "external",
    description: "Pull the latest orders from Shopify into the orders list (no customer names or contact details). Each order gets fulfil_via: which supplier gets each line (product → its supplier). Without brand: every connected store.",
    input_schema: obj({ limit: { type: "integer", minimum: 1, maximum: 100 }, brand: { type: "string", description: "Brand id (BR-…) or shop domain." } }),
    run: async (c, a) => I.shopifySyncOrders(c.by, a.limit, a.brand),
  },
  {
    name: "shopify_status", title: "Shopify connection", scope: "read",
    description: "Which Shopify stores are connected (per brand), how (client credentials / OAuth / legacy token), the app's scopes and redirect URL, and the owner's setup steps when the app isn't set up yet.",
    input_schema: obj({}),
    run: async () => SH.status(),
  },
  {
    name: "shopify_connect", title: "Connect a Shopify store", scope: "external", agents: false,
    description: "Connect a brand's store (brand id or xxx.myshopify.com) with the Dev Dashboard app: tries the client credentials grant (same organization, no click); otherwise returns connect_url for the owner to approve in Shopify. Registers the order webhooks.",
    input_schema: obj({ shop: { type: "string", description: "Brand id or xxx.myshopify.com." } }, ["shop"]),
    run: async (c, a) => SH.connect(a.shop, c.by),
  },
  {
    name: "shopify_push_product", title: "Write a product to Shopify as a draft", scope: "external",
    description: "Create or update a product record on its brand's Shopify store: Hebrew title and description (description, bullets, size_guide table), options and variants (options lines like \"מידה: XS, S, M\"), price and compare-at price, cost, SKUs, our own images (images: one https link a line), SEO, and storehq metafields linking the record and its supplier. A new product is always a DRAFT; an existing one keeps its status. Refuses a supplier with a minimum order above 1 or a rejected one, and pictures from suppliers or marketplaces (copyright). dry_run returns the exact input and warnings without calling Shopify.",
    input_schema: obj({ id: { type: "string", description: "Product id (PD-…)." }, brand: { type: "string", description: "Brand id, when the product has none." }, dry_run: { type: "boolean" } }, ["id"]),
    run: async (c, a) => SH.pushProduct(a.id, { brand: a.brand, dry_run: a.dry_run }, c.by),
  },
  {
    name: "shopify_publish_product", title: "Publish a product on Shopify", scope: "external",
    description: "Make a product that is already on Shopify active and visible on the Online Store. Only with the owner's approval: without an approved publish request naming the product, it opens one (once) and stops.",
    input_schema: obj({ id: { type: "string" } }, ["id"]),
    run: async (c, a) => SH.publishProduct(a.id, c.by),
  },
  {
    name: "shopify_setup_store", title: "Check and set up a brand's store", scope: "external",
    description: "For a brand without a store: opens the money approval for Shopify Basic, returns the owner's steps and what is already prepared (prepared: the pages, the legal request for the policies once the business details are filled, and each product's exact draft with what blocks it). The first connection of the store builds it by itself: every product of the brand as a draft, then this setup. For a connected store: checks currency (ILS), time zone, Hebrew as the default language (adds Hebrew if missing), whether the main theme sets right-to-left (rtl_patch: true patches layout/theme.liquid, keeping a backup), creates the pages (about, contact, FAQ, size guide) as hidden drafts from the brand record, registers order webhooks, and writes the policies (refund, shipping, privacy, terms, contact) only after the owner approved that exact text (opens the legal request otherwise). Saves the report on the brand.",
    input_schema: obj({ brand: { type: "string", description: "Brand id (BR-…), name or shop." }, rtl_patch: { type: "boolean" } }, ["brand"]),
    run: async (c, a) => SH.setupStore(a.brand, { rtl_patch: a.rtl_patch }, c.by),
  },
  {
    name: "competitor_check", title: "Check a competitor now", scope: "write",
    description: "Read a competitor's public catalogue (Shopify or WooCommerce) and record what changed since the last check: products in total and the ones that compete with ours (the record's match words), their price range, new products, removed ones and price moves. Saves the result on the competitor record (changes, history) and tells the team about new products and price moves. It also counts reviews on the relevant product pages and estimates orders a month from their growth (an estimate with its method, never a claim), reads the traffic rank (Cloudflare Radar, when set up), and recomputes the competition score of the linked products. A site that refuses the server gets a prepared browser check (an action with a browser_prompt); its result comes back here as items (with platform and total). The clock checks every competitor weekly by itself (check_days). Keep only facts; never store their wording, reviews or pictures.",
    input_schema: obj({ id: { type: "string", description: "Competitor id (CM-…)." }, platform: { type: "string" }, total: { type: "integer", description: "Products on the site, when items holds only the relevant ones." }, items: { type: "array", maxItems: 3000, description: "Only from a browser check: the catalogue items (title, price, compare, type, url, in_stock…).", items: { type: "object", additionalProperties: true } } }, ["id"]),
    run: async (c, a) => require("./competitors.js").check(a.id, { items: a.items, platform: a.platform, total: a.total }, c.by),
  },
  {
    name: "competitor_intel", title: "Record a competitor's ads and traffic", scope: "write",
    description: "Record what was seen in public places for one competitor: its active Meta Ad Library ads (per ad only the start date, the format video|image|carousel|other and the abstract hook type), the number of active ads, a public traffic estimate (visits a month, with its source) and followers. Never pass ad wording, images, people or comments. Works out how long the oldest ad has run (30+ days = a sign it sells), new ads in 30 days, formats and hook types, alerts the team on jumps, and recomputes the linked products' competition score. It comes from the weekly browser check that covers every competitor.",
    input_schema: obj({
      id: { type: "string", description: "Competitor id (CM-…)." },
      ads: { type: "array", maxItems: 300, items: obj({ started: { type: "string", description: "YYYY-MM-DD" }, format: { type: "string", enum: ["video", "image", "carousel", "other"] }, angle: { type: "string", enum: ["question", "bold_claim", "pattern_interrupt", "before_after", "pov", "problem_agitation", "social_proof", "curiosity_gap", "demo"] } }) },
      ads_active: { type: "integer", minimum: 0 },
      traffic_visits: { type: "integer", minimum: 0, description: "Visits a month, as a public estimate shows it." },
      traffic_source: { type: "string", description: "Where the estimate is from, e.g. \"Similarweb, נובמבר 2026\"." },
      followers: { type: "integer", minimum: 0 },
    }, ["id"]),
    run: async (c, a) => require("./competitors.js").intel(a.id, a, c.by),
  },
  {
    name: "competition_score", title: "A product's competition score", scope: "write",
    description: "Recompute one product's competition score (c_competition, 1–5) from its competitors and explain it: proven demand with few Israeli sellers scores high; no proof at all, a crowd of sellers, heavy ad pressure or a price war scores low; strong differentiation (c_gap 4+) lifts a crowded market a little. Also estimates the orders a month the direct competitors share. Runs by itself after every competitor check.",
    input_schema: obj({ product: { type: "string", description: "Product id (PD-…)." } }, ["product"]),
    run: async (c, a) => require("./competitors.js").market(a.product, c.by),
  },
  {
    name: "compare_competitors", title: "Compare a product with its competitors", scope: "read",
    description: "One of our products side by side with the competitors linked to it (or to its problem): price range, free shipping, size exchange, size guide, sets, training, reviews, ads (count, age), estimated orders a month, traffic, last change, the competition score with its reasons (market), plus what stands out (where we are cheaper or not, who offers what we promise).",
    input_schema: obj({ product: { type: "string", description: "Product id (PD-…)." } }, ["product"]),
    run: async (_c, a) => require("./competitors.js").compare(a.product),
  },
  {
    name: "research_sources", title: "Research sources and recent runs", scope: "read",
    description: "Every research and data source Store HQ can use; nothing is billed. sources run now: from our own server in seconds (Amazon product page: full star spread, bought last month, best-seller rank and complaint topics; Google autocomplete for Israel; Tranco site ranking), or through Apify's free monthly credit in 1-3 minutes (Google Trends Israel, Meta Ad Library Israel, TikTok top ads and hashtags, site visits). manual ones prepare a check for Claude in the owner's browser: Minea, Kalodata, and whatever Apify can't take now. apify: the credit used, left and when it renews. For each: what it gives, input fields, last run; plus the automatic sources and the 20 latest research runs.",
    input_schema: obj({}),
    run: async () => require("./research.js").sources(),
  },
  {
    name: "research_run", title: "Run a research source", scope: "external",
    description: "Run one research source and save the result as a research record (RS-…). At once, from the server: amazon_reviews {url: a /dp/ link}, suggest {terms: up to 5 Hebrew terms, comma separated: what Israelis type in Google around them, no volumes}, traffic {domain: the Tranco rank with its move}. Through Apify's free monthly credit, 1-3 minutes (status running; read with research_poll, or the clock collects it): traffic then also has monthly visits, and trends {terms: up to 5; range: \"today 5-y\"|\"\"(12 months)|\"today 3-m\"}, meta_ads {q: keyword}, tiktok_ads {country US|GB|IL; period 7|30|180}, tiktok_trends {country IL|US|GB; period 7|30|90; pets: \"yes\"|\"\"}. When the credit doesn't cover a run the backup is used by itself: a server service when its key is set (trends, meta_ads, tiktok_videos {q; country}), then the collector on the owner's computer when connected (trends, meta_ads; status running until the computer is on), otherwise a prepared check in the owner's browser (status waiting, costs the owner a few minutes). minea|kalodata {q} are always a browser check. research_sources says what is used now and how much credit is left. Nothing is billed. Only numbers, counts and our own paraphrases are saved: never review text, ad wording or pictures. Link product/problem so the result shows on their pages.",
    input_schema: obj({ source: { type: "string", enum: ["amazon_reviews", "suggest", "trends", "tiktok_ads", "tiktok_trends", "tiktok_videos", "meta_ads", "traffic", "minea", "kalodata"] }, params: { type: "object", additionalProperties: true }, product: { type: "string", description: "Product id (PD-…) this research is for." }, problem: { type: "string", description: "Problem id (PR-…)." } }, ["source", "params"]),
    run: async (c, a) => require("./research.js").start(a, c.by),
  },
  {
    name: "research_poll", title: "Read a research run", scope: "write",
    description: "Read a research run (RS-…); one still working at Apify says running, a finished one is summarised into its record. From a browser check only (trends, meta_ads, tiktok_ads, tiktok_trends): pass items, the rows read on the page exactly as the check asks (numbers, dates, categories; never ad wording), and total for meta_ads; they are summarised into the record and the prepared action closes.",
    input_schema: obj({ id: { type: "string" }, items: { type: "array", maxItems: 400, items: { type: "object", additionalProperties: true } }, total: { type: "integer", minimum: 0 } }, ["id"]),
    run: async (c, a) => require("./research.js").poll(a.id, c.by, a.items, a.total),
  },
  {
    name: "research_ideas", title: "What research the business needs now", scope: "read",
    description: "Ready-made inputs so nobody has to type keywords or URLs: the leading products and problems (with the Amazon links already found in records), competitors and their domains, gaps (research that is missing or stale for each, e.g. no Google Trends in 30 days, no Meta ads check in 14 days, a competitor without traffic data), the research already run (source, input, when, status) so you don't repeat it, and how many automatic runs are left today. Choose the inputs yourself from this and the web, then research_run.",
    input_schema: obj({}),
    run: async () => require("./research.js").ideas(),
  },
  {
    name: "queue_agent", title: "Put an agent to work", scope: "write", chief: true,
    description: "Chief manager only: queue another agent to run on the next tick (hourly), before the scheduled agents, with a precise note (what to do, on which record ids) and why. One entry per agent (queueing it again updates the note); up to 6 a day; not yourself. You can't install, change or delete agents.",
    input_schema: obj({ agent: { type: "string", description: "Agent id (AG-…) or name." }, note: { type: "string" }, why: { type: "string" } }, ["agent", "note"]),
    run: async (c, a) => require("./agents.js").queueAgent(c, a),
  },
  {
    name: "get_phases", title: "The plan, phase by phase", scope: "read",
    description: "The business plan's phases (p0 infrastructure … p9 300K NIS a month): dates, goal, milestone, what runs by itself (agents) and what waits for the owner, status (done, now, at_risk, late, next), task counts, open tasks and prepared actions waiting. A task belongs to a phase by its phase field (p0–p9); set it when you open a task.",
    input_schema: obj({}),
    run: async () => require("./phases.js").list(),
  },
  {
    name: "run_agent", title: "Run an agent", scope: "write", agents: false,
    description: "Start one of the app's agents now (by id or name), optionally with a note for this run. Returns the run when it finishes (up to a few minutes). continue_run: the id of a run that stopped early (status partial); the new run picks up from its summary of what is left.",
    input_schema: obj({ agent: { type: "string" }, note: { type: "string" }, continue_run: { type: "string", description: "RN-… of a partial run to continue" } }, ["agent"]),
    run: async (c, a) => require("./agents.js").runByRef(a.agent, { trigger: c.via === "mcp" ? "claude" : "owner", note: a.note, continueFrom: a.continue_run }),
  },
  {
    name: "list_agent_runs", title: "Agent runs", scope: "read",
    description: "Recent agent runs with their summaries.",
    input_schema: obj({ agent: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 } }),
    run: async (_c, a) => ({ runs: (await M.list("run", a.agent ? { agent: a.agent } : null, a.limit || 10)).map(({ steps, ...r }) => r) }),
  },
  {
    name: "install_agent", title: "Add an agent from a template", scope: "write", agents: false,
    description: () => `Add one of the ready agents: ${require("./agents.js").TEMPLATES.map((t) => `${t.key} (${t.name})`).join(", ")}.`,
    input_schema: obj({ template: { type: "string" } }, ["template"]),
    run: async (c, a) => require("./agents.js").install(a.template, c.by),
  },
  {
    name: "install_all_agents", title: "Add every ready agent", scope: "write", agents: false,
    description: "Install every agent template that isn't installed yet (each runs on its own schedule and spends the owner's Claude API budget). Only when the owner asked for it.",
    input_schema: obj({}),
    run: async (c) => require("./agents.js").installAll(c.by),
  },
  {
    name: "set_auto_runs", title: "Automatic runs on or off", scope: "write", agents: false,
    description: "The main switch for everything the clock starts by itself on paid APIs: scheduled agents, the chief's queue, continuing partial runs, and the competitors' ads and visits through Apify. (Reading competitors' public catalogues is free and always runs.) Off: only a person starts runs. On: the agents with enabled=yes follow their schedule again (returned in agents). get_overview shows the state as auto_runs. Only when the owner asked for it.",
    input_schema: obj({ on: { type: "boolean" } }, ["on"]),
    run: async (c, a) => require("./agents.js").setAutoRuns(a.on, c.by),
  },
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));
const describe = (t) => (typeof t.description === "function" ? t.description() : t.description);

// ctx: { via: "mcp" | "app" | "agent", by, name?, admin? }. admin false = a team member (users.js ADMIN_TOOLS are out).
const ADMIN_TOOLS = require("./users.js").ADMIN_TOOLS;
function allowed(ctx, t) {
  if (t.chief) return ctx.via === "agent" && !!ctx.chief;
  if (ctx.via === "agent") return t.agents !== false && t.scope !== "delete";
  if (ctx.admin === false && ADMIN_TOOLS.includes(t.name)) return false;
  return true;
}
function forCaller(ctx) { return TOOLS.filter((t) => allowed(ctx, t)); }
function mcpList(ctx) {
  return forCaller(ctx).map((t) => ({
    name: t.name, title: t.title, description: describe(t), inputSchema: t.input_schema,
    annotations: { title: t.title, readOnlyHint: t.scope === "read", destructiveHint: t.scope === "delete", openWorldHint: t.scope === "external" },
  }));
}
function claudeList(ctx) {
  return forCaller(ctx).map((t) => ({ name: t.name, description: describe(t), input_schema: t.input_schema }));
}
async function call(ctx, name, args) {
  const t = byName.get(name);
  if (!t || !allowed(ctx, t)) return { ok: false, error: `Unknown tool: ${name}` };
  try {
    return { ok: true, result: await t.run(ctx, args || {}) };
  } catch (e) {
    if (e && (e.status || e.code === "bad_input")) return { ok: false, error: e.message };
    console.error("tool", name, e && e.stack);
    return { ok: false, error: `${name} failed: ${e && e.message ? e.message.slice(0, 300) : "error"}` };
  }
}

module.exports = { TOOLS, get: (n) => byName.get(n), mcpList, claudeList, call, SCHEMA_DOC };
