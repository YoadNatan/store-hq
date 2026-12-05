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
| `APIFY_TOKEN` | Apify API token | for research agents |
| `SHOPIFY_STORE`, `SHOPIFY_ADMIN_TOKEN` | `xxx.myshopify.com` and an Admin API token (orders read) | when the store exists |
| `SHOPIFY_WEBHOOK_SECRET` | the app's secret, to verify webhooks sent to `/api/shopify` | optional |
| `AGENT_MODEL`, `AGENT_EFFORT` | default `claude-opus-5-5`, `medium` | optional |
| `CRON_MODE` | `frequent` when cron runs more than daily (Pro plan) | optional |
| `USD_ILS` | dollar rate used when a supplier's reply quotes USD (default 3.7, marked as an assumption) | optional |
| `MCP_TOKEN` | 32+ chars; a fixed bearer token for Claude Code or scripts | optional |

4. Connect Claude: Settings → Connectors → Add custom connector → `https://<your-domain>/api/mcp`. Sign in (email and password, or the owner's passcode) and allow. Each person connects their own Claude.

## Scheduling

`vercel.json` runs `/api/tick` once a day at 05:00 UTC (07:00/08:00 Israel), which is what the Hobby plan allows. `.github/workflows/tick.yml` adds a free hourly clock: GitHub Actions calls `/api/tick?mode=frequent` at minute 7 of every hour, so each agent waits for its own hour. It needs the repository secret `CRON_SECRET` (same value as in Vercel). While hourly ticks keep coming (within 3 hours), the daily Vercel tick waits for each agent's hour too; if they stop, it runs every agent due that day. On Pro you can instead set the Vercel cron to `0 * * * *` with `CRON_MODE=frequent`.

## Layout

- `api/_lib/model.js` the record types (single source of truth), the scoring model and its recalibration, unit economics
- `api/_lib/tools.js` the tools shared by MCP, agents and the in-app chat
- `api/_lib/agents.js` agent templates, the Claude tool loop, schedules, Ask Claude
- `api/_lib/oauth.js`, `api/mcp.js` Claude's connector
- `api/_lib/actions.js` prepared actions ("מוכן לביצוע"): supplier outreach (draft → one approval → one-tap send → follow-ups → reply read into the supplier), `fetch_page`
- `api/_lib/integrations.js` Apify, Shopify
- `public/` the page (Hebrew, RTL)
