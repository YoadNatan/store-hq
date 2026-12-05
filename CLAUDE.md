# Store HQ: notes for agents

- Vanilla JS, no bundler. Vercel functions in `api/` (keep the count low: Hobby allows 12), shared code in `api/_lib/`, the page in `public/` (strict CSP: no inline scripts or style attributes; build DOM with textContent).
- Record types and fields live only in `api/_lib/model.js` `TYPES`; the UI and tool descriptions are generated from it.
- Tools in `api/_lib/tools.js` serve MCP, agents and the in-app chat. Agents never get `delete_record`, `run_agent`, `install_agent`, `install_all_agents`, `decide_approval`, or writes to `agent` records. Decisions on money, publishing, legal and brand go to the owner as `approval` records; a save never changes an approval's status, only `decide_approval` does.
- Business rules the owner set: never store competitor wording/visuals (hooks are abstract structure only), never invent evidence, no customer names or contact details in orders, Hebrew in records.
- People: `api/_lib/users.js` (owner + admins + members, invite links, scrypt passwords, session version). Admins have the owner's full rights; members can't use `ADMIN_TOOLS` or manage users. Records' `created_by`/`updated_by` hold the user id (`owner` for the owner).
- Tests: `npm test` (dev server + in-memory store). Run them before pushing.
- Secrets live only in Vercel env vars. Never commit `.env*` or `.vercel/`. Ask the owner before changing Vercel settings or secrets, and before deploying to production.
- Store HQ is the project's system of record. `api/_lib/seed.js` holds the opening data from before the app existed; it imports once (cfg `seeded`). Bump its VERSION after adding items so existing deployments pick them up (the import updates by title, no duplicates).
- Shopify (`api/_lib/shopify.js`): one brand record = one store. Products go to Shopify only as drafts; making one active (`shopify_publish_product`) and writing policies need an approved approval. Never push supplier/marketplace pictures; never link a supplier with a minimum order above 1. Tests fake Shopify in `test/shopify.test.mjs`.
