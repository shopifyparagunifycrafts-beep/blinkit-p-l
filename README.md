# Blinkit Monthly P&L

Internal tool for Goyal Metal Crafts (Parage & Unify on Blinkit). Upload the monthly Blinkit payout zip, add ad spend, and get the SKU-level P&L, SL banner and display allocation, recommended actions and a cost master.

Stack: Vite + vanilla JS, `@supabase/supabase-js` (Postgres + magic-link auth), hosted as a static site on Vercel. There is no custom backend. All P&L maths lives in `src/lib/pnlCore.js` (pure functions, unit-tested).

## Layout

```
src/lib/pnlCore.js       P&L maths (ported verbatim from the Claude artifact)
src/lib/parse.worker.js  Web Worker: unzips and parses the payout files off the main thread
src/lib/db.js            Supabase reads/writes     src/lib/mapping.js  model <-> table mapping
src/lib/ads.js           ad spend sheet + Blinkit ads report readers
src/views.js, main.js    UI
supabase/migrations/     schema, RLS, save_month RPC
scripts/                 one-time import from the artifact
tests/                   vitest unit + regression tests
```

## Setup (local)

1. `npm install`
2. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (Supabase dashboard → Project Settings → API; use the anon / publishable key only).
3. `npm run dev`, then open the printed URL.
4. `npm test` runs the unit tests; `npm run build` makes a production build in `dist/`.

> Windows: if the folder name contains `&`, `npm run` / `npx` can fail inside `cmd.exe`. Clone into a path without `&`, or call node directly, e.g. `node node_modules/vitest/vitest.mjs run`.

## Environment variables

| Name | Where | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Vercel + local `.env` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | Vercel + local `.env` | Anon/publishable key. Safe in the browser because RLS blocks everything for non-allow-listed users |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Local shell only, for `scripts/import-from-artifact.js` | The service-role key bypasses RLS. Never put it in Vercel, in `src/`, or in git |

## Supabase setup

1. Create the project (name it `blinkit-pnl`).
2. Apply `supabase/migrations/*.sql` in order (`supabase db push`, or paste into the SQL editor).
3. Authentication → Providers → Email: keep **Email** on, turn **Confirm email** as you like, and under Authentication → Sign In / Providers turn **Allow new users to sign up** OFF.
4. Authentication → URL Configuration: set **Site URL** to the live URL, and add the Vercel preview pattern (e.g. `https://blinkit-pnl-*.vercel.app`) and `http://localhost:5173` to Redirect URLs.
5. Invite each person: Authentication → Users → **Invite user**. Then add them to the allow-list (RLS only lets listed users read or write anything):

```sql
insert into public.app_users (user_id, email)
select id, email from auth.users where email in ('person@example.com');
```

Signing in works only for invited users (`shouldCreateUser: false`), and the data is visible only to users in `app_users`.

## Public link mode (no login)

By default the app needs a login. To let anyone with the link open it and see the same data:

1. Apply `supabase/migrations/20261209000100_public_access.sql`.
2. Set `VITE_PUBLIC_MODE=true` (Vercel env var, then redeploy).

**Anyone with the link can then view, edit and delete every month, cost and ad figure.** Undo with `supabase/rollback/public_access_off.sql` and by removing `VITE_PUBLIC_MODE`. Without the migration the public build shows load errors, and with the migration but without the env var the login screen still appears.

## Import the existing months from the artifact (one time)

1. Open the old artifact and click **Export JSON** (downloads `blinkit-pnl-export.json`: all saved months, the cost master and SL mappings).
2. Put the file anywhere (it is git-ignored if named `*.export.json`), then run from the repo root, with the service-role key in a `.env` that is not committed:

```
node --env-file=.env scripts/import-from-artifact.js blinkit-pnl-export.json --dry-run
node --env-file=.env scripts/import-from-artifact.js blinkit-pnl-export.json
```

The script saves each month through the same `save_month` RPC the app uses, then reads it back and prints a table comparing row counts, **Net payout** and the sum of NET (inflow + refunds) per month with the export. It exits non-zero on any mismatch and is safe to re-run.

## Add a month

1. Sign in, then drop the payout zip (or the three xlsx files inside it) into **Add a month**. Progress steps show as it reads; the parsing runs in a Web Worker, so the page stays responsive.
2. Check the **Cost master** tab for SKUs flagged "no cost" and fill in landed costs.
3. Ad spend, any of:
   - type the month's **Total ad spend**;
   - upload a `.csv` / `.xlsx` with **Product ID** and **Spend** columns (per-product spend, scaled to the total);
   - upload Blinkit's ads report (`Report_….xls`) for product listing, recommendation and SL banner spend, and enter **Display ads spend**. Check the SKUs matched to each SL campaign in the **SL & display** tab.
4. Click **Save <month>**. Re-uploading a saved month replaces its rows atomically (one transaction) and keeps its ad spend unless you change it.
5. **Delete month** asks for confirmation and is the only way anything is removed.

## Deploy (Vercel)

The repo is connected to Vercel: pushes to `main` deploy to production, pull requests get preview URLs. Build command `npm run build`, output `dist`, framework preset Vite. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Production and Preview. No `vercel.json` is needed (single page, no client-side routes).

Workflow: branch from `main` → PR → check the preview → merge.

## Roll back

- **App:** Vercel dashboard → Deployments → pick the last good production deployment → **Promote to Production** (instant). Or `git revert <sha>` on `main` and push.
- **Database:** migrations are additive. To undo a bad month, re-upload the payout zip (replaces it) or use **Delete month**. Supabase Pro keeps daily backups / PITR if you need a full restore; on the free plan export with `pg_dump` before risky changes.

## Tests

`tests/pnlCore.test.js` covers: aggregation of a hand-calculated sample month, per-SKU P&L (including a real SKU row from the saved September 2026 data), totals, SL/display allocation, and the model ↔ table round trip. To add a full real-month regression, run the app on a payout zip you trust, then pin its totals in a new test.
