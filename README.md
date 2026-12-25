# Store HQ

אפליקציית הניהול של מותג הדרופשיפינג: מחקר כאבים, מוצרים עם מודל ניקוד שלומד מתוצאות, ספריית הוקים (מבנה בלבד), קריאייטיב, ניסויים, קמפיינים, הזמנות, לקחים ומשימות. סוכני Claude עושים את העבודה החוזרת, ו-Claude מתחבר לאפליקציה כ-Connector (MCP).

Management app for the dropshipping brand. Vanilla JS on Vercel, Upstash Redis, an MCP server with OAuth for Claude, and Claude agents on a schedule. Built on the patterns of NAVON HQ.

## Run locally

```
npm install
npm run dev        # http://localhost:4400, passcode store-dev, in-memory store
npm test
```

## Deploy (Vercel)

1. Import this repo as a new Vercel project (framework: Other; no build command; output `public`).
2. Storage → add **Upstash for Redis** (Marketplace) to the project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Environment variables (Production):

| Variable | What | Needed |
|---|---|---|
| `APP_SECRET` | 32+ random chars; signs sessions and Claude tokens | yes |
| `OWNER_PASSCODE` | the owner's passcode to sign in (and to approve Claude's connection); everyone else signs in with their own email and password, set through an invite link from the Users screen | yes |
| `CRON_SECRET` | random; Vercel sends it to `/api/tick` | for scheduled agents |
| `ANTHROPIC_API_KEY` | Claude API key for agents and "Ask Claude" | for agents |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | the Store HQ app from the Shopify Dev Dashboard (see "Shopify" below) | when a store exists |
| `GEMINI_API_KEY` | Google AI Studio key (billing on) for the picture studio; pictures are made only within an approved monthly budget | for pictures |
| `BLOB_READ_WRITE_TOKEN` | set by Vercel when a Blob store is connected (Storage → Blob); keeps pictures on a CDN. Without it they are kept in Redis | recommended with pictures |
| `IMAGE_MODEL`, `IMAGE_SIZE` | default `gemini-3.1-flash-image` (Nano Banana 2), `1K`; e.g. `gemini-3.1-flash-lite-image` costs half | optional |
| `IMAGE_AGENT_DAILY` | pictures agents may make a day (default 12) | optional |
| `CJ_API_KEY` | CJdropshipping API key: supplier search, quotes to Israel and supplier pictures (inside the app only) | for suppliers |
| `APIFY_TOKEN` | Apify token (free plan, $5 of use a month): Google Trends for Israel, Meta ads, TikTok and site visits. The app reads the month's balance and moves to the backup when it runs out | for research |
| (no variable) | the collector: backup for Google Trends and Meta ads without a quota, installed on a Mac from Settings → "אוסף מחקר במחשב שלך"; remove it with `curl -fsSL <site>/collector/install.sh \| bash -s -- remove` | optional |
| `SERPAPI_KEY` | backup for Apify: SerpApi key (free plan, 250 searches a month; the app stops at 240): Google Trends for Israel, Meta ads and TikTok videos | optional |
| `VANEFORM_KEY` | backup for Apify: Vaneform key (free plan, 100 lookups a month; the app stops at 95): estimated monthly visits of competitors | optional |
| `SITE_URL` | the app's public address for webhooks, e.g. `https://store-hq-blue.vercel.app` (falls back to Vercel's production URL) | optional |
| `SHOPIFY_STORE`, `SHOPIFY_ADMIN_TOKEN` | only for a store that still has a legacy admin custom-app token | legacy |
| `SHOPIFY_WEBHOOK_SECRET` | a legacy app's secret, to verify webhooks (the Dev Dashboard app's client secret is used anyway) | legacy |
| `AGENT_MODEL`, `AGENT_EFFORT` | default `claude-opus-5-5`, `medium` | optional |
| `CRON_MODE` | `frequent` when cron runs more than daily (Pro plan) | optional |
| `USD_ILS` | dollar rate used when a supplier's reply quotes USD (default 3.7, marked as an assumption) | optional |
| `AGENT_MAX_INPUT` | billed input tokens one agent run may use before it stops and writes its summary (default 400000; cache reads count a tenth) | optional |
| `AGENT_CONTEXT_EDITING` | `off` turns off clearing old tool results from long agent conversations | optional |
| `MCP_TOKEN` | 32+ chars; a fixed bearer token for Claude Code or scripts | optional |

4. Connect Claude: Settings → Connectors → Add custom connector → `https://<your-domain>/api/mcp`. Sign in (email and password, or the owner's passcode) and allow. Each person connects their own Claude.

## Scheduling

`vercel.json` runs `/api/tick` once a day at 05:00 UTC (07:00/08:00 Israel), which is what the Hobby plan allows. `.github/workflows/tick.yml` adds a free hourly clock: GitHub Actions calls `/api/tick?mode=frequent` at minute 7 of every hour, so each agent waits for its own hour. It needs the repository secret `CRON_SECRET` (same value as in Vercel). While hourly ticks keep coming (within 3 hours), the daily Vercel tick waits for each agent's hour too; if they stop, it runs every agent due that day. Automatic runs have one main switch on the agents screen (off until someone turns it on); an agent whose own switch is off sits out even then. Runs by hand always work. On Pro you can instead set the Vercel cron to `0 * * * *` with `CRON_MODE=frequent`.

## Shopify

One brand = one Shopify store (a `brand` record, `BR-…`, with its `shop` domain). Since 1.1.2026 stores can't make new
admin custom apps with a fixed token, so Store HQ uses one app from the Shopify Dev Dashboard:

1. dev.shopify.com → Apps → Create app. App URL: this site. Redirect URL: `https://<site>/shopify/callback`.
   Access scopes: the list in `api/_lib/shopify.js` `SCOPES` (also shown by the `shopify_status` tool). Protected
   customer data: orders (Store HQ keeps only the city). Release, then install it on the store.
2. Vercel env: `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, redeploy.
3. In the brand's page: "חיבור לשופיפיי". A store in the app's organization connects with the client credentials grant
   (24h tokens, fetched again by themselves); any other store goes through the authorization code grant with an
   expiring offline token that is refreshed. Tokens are kept under `shopify:tok:<shop>`, never in records.

Then: `shopify_setup_store` (checks ILS, time zone, Hebrew, the theme's direction; hidden pages from the brand; order
webhooks; policies only after the owner approves the exact text), `shopify_push_product` (a product record → a draft
with Hebrew copy, size guide, variants, cost, our own images; refuses suppliers with a minimum order and marketplace
pictures), `shopify_publish_product` (only after an approved publish request). Orders get `fulfil_via`: which
supplier gets each line.

## Layout

- `api/_lib/model.js` the record types (single source of truth), the scoring model and its recalibration, unit economics
- `api/_lib/tools.js` the tools shared by MCP, agents and the in-app chat
- `api/_lib/agents.js` agent templates, the Claude tool loop, schedules, Ask Claude
- `api/_lib/oauth.js`, `api/mcp.js` Claude's connector
- `api/_lib/actions.js` prepared actions ("מוכן לביצוע"): supplier outreach (draft → one approval → one-tap send → follow-ups → reply read into the supplier), `fetch_page`
- `api/_lib/integrations.js` Shopify orders
- `api/_lib/free.js` the free research readers (Amazon page, Google autocomplete, Tranco)
- `api/_lib/shopify.js` Shopify stores: connecting, products as drafts, store setup, approvals for publish and policies
- `public/` the page (Hebrew, RTL)
