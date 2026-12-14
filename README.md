# H&N Conference Tracker

Health & Nutrition conference tracker for the MSC H&N team: overview with map, list of conferences, a page per conference and email briefing drafts.

Hosted on Vercel. Every push to `main` redeploys the site.

## How saving works

- `index.html` is the whole page.
- `api/state.js` stores one shared copy of the tracker in an Upstash Redis database, so everyone sees the same list.
- Anyone with the link can **view**. To **edit** (statuses, owners, adding conferences), a person signs in once with an editor code.
- If two editors save at the same moment, the second one is told and shown the latest version, so nothing is silently overwritten.

## Setup in Vercel (one time)

1. **Storage** tab → add **Upstash Redis** (free) → connect it to this project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
2. **Settings → Environment Variables** → add `EDITOR_CODES`, one `Name:code` pair per editor, separated by commas, e.g.
   `Boi:river-7425, Kavya:mango-3381`
   Codes must be at least 6 characters. To remove someone, delete their pair.
3. **Deployments** → latest deployment → **⋯ → Redeploy** (environment changes only apply after a redeploy).
4. Open the site, click **Editor sign-in** at the bottom of the left menu and enter your code. The first editor to sign in copies the starting list into the database.

Without the database, the page still works, but changes stay in each person's browser.
