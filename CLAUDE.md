# CLAUDE.md — Pusat Integrasi

Internal "Marketplace Control Dashboard" for an Indonesian multi-brand seller. Six modules: Shop, Live Commerce, Video, KOL & Affiliate, Ads, SKU & Bundling (plus Health, Decisions, Settings, and the host portal "Saya"). UI copy, domain terms, and error messages are in **Indonesian**; keep new user-facing text in Indonesian and code identifiers in English-ish, matching existing files.

@AGENTS.md

**Next.js here is NOT the version you know** (Next 16.4.6, React 19.3). `AGENTS.md` (imported above) requires reading `node_modules/next/dist/docs/` before writing Next code. That folder only exists after `npm install`.

## Commands

```bash
npm install          # node_modules is NOT present in the checkout; run this first
npm run dev          # Next dev server on :3000, log in with an existing admin account
npm run build        # next build
npm run start        # next start
npm run lint         # eslint (flat config, eslint.config.mjs)
npm test             # vitest run (no vitest.config file; defaults apply)
```

Only one test file exists: `src/lib/sku/import.test.ts` (CSV parser, validator, HPP/bundling stock math). Run `npm test` after touching `src/lib/sku/`.

Deploy: Vercel, `framework: nextjs`, region `sin1` (`vercel.json`). `.vercel/` is gitignored; the project link is local.

## Environment

Set in `.env.local` (gitignored) for local, and as Vercel Production env vars:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — **server only**. `src/lib/db.ts` throws if `db()` is called in a browser.

Never add a `NEXT_PUBLIC_` prefix to either. Never print or commit the service role key.

The Supabase Edge Function (`supabase/functions/integrasi`) reads its own secrets from the Supabase Vault / function env (for example `MP_RELAY_URL`, `MP_RELAY_KEY`, `PUBLIC_BASE_URL`). `ext-sync` reads secret names like `ext_perf_ads_key` and `ext_kol_service_key` from the Vault. Do not write secret values into code, docs, or commits.

## Architecture

```
Marketplace APIs (Shopee, TikTok Shop, TikTok for Business, WhatsApp Commerce)
  └─► Edge Function `integrasi` (connectors, OAuth, token refresh, backfill, webhooks, login)
        └─► RAW tables per app/endpoint (shopee_orders, tiktok_orders, affiliate_api_data, ...)
              └─► normalize functions (pg_cron) ─► MODULE tables shop_*, live_*, ads_*, kol_*, video_*
CSV master SKU ─► src/lib/sku validator ─► raw_csv_imports ─► sku_* (stock, HPP, price, bundle, mapping)
MODULE tables ─► mart_shop_daily, mart_overview_daily, mart_health_score_daily ─► alerts_evaluate() ─► ops_alerts
Next.js (src/app) ─► server-side rpc() calls to Postgres read functions ─► pages
```

- Table prefixes in schema `public`: `core_`, `raw_`, `ops_`, `mart_`, `sku_`, `shop_`, `live_`, `ads_`, `kol_`, `video_`. The Supabase API only exposes `public`.
- RLS is enabled on all tables with **no policies**, so the browser cannot read anything. Only the service role (server) touches data.
- `ext-sync` (`supabase/functions/ext-sync`) pulls one-way from two *external* Supabase projects (Performance Ads and wacommerce-kol) into this database, with `x-cron-secret` auth. It never writes to the sources.
- The Edge Function is one large file (~6,500 lines). Its router is at the bottom (`route()`): `/shopee/callback`, `/tiktok/callback`, `/tiktok-ads/callback`, `/shopee-live/callback`, `/webhooks/{shopee,tiktok}`, `/internal/*` (sync-all, probe, live-sync, promo-sync), `/auth/login|logout`, `/admin/*`, `/data/*`. Anything else returns 404.
- **Marketplace relay:** production Shopee/TikTok calls are sent through a fixed-IP VPS (container `integrasi-mp-relay`) because the marketplaces whitelist IPs. Setting `MP_RELAY_URL` turns it on; deleting it goes back to direct calls. Signatures use the path, not the domain, so the relay is transparent. Only server fetches go through it; OAuth browser links do not.

### Pg_cron schedule (from README)

| Job | Schedule | Purpose |
|---|---|---|
| `integrasi-sync` | every minute | Edge Function pulls API data (incremental + staged backfill) |
| `shop-normalize` | every minute | new/changed orders → `shop_orders`, `shop_order_items` (watermark per platform) |
| `pipeline-tick` | every 10 min | normalize Live/Ads/KOL/Video (1-day restatement), SKU mapping, stock from orders, marts, health |
| `backfill-tick` | every minute | historical backfill per month down to 2022-01, then stops itself |
| `alerts-evaluate` | minute 5 and 35 | rules engine → `ops_alerts` |

Each run is logged to `ops_sync_runs` and shown on the **Sync & Data Health** page.

## Frontend layout

- `src/app/(dash)/` — 34 dashboard pages behind one shared layout (`layout.tsx`: nav, filter bar, `getMe()`). Subfolders per module (`shop`, `live`, `video`, `kol`, `ads`, `sku`, `finance`, `health`, `decisions`, `settings`, `akses`, `akun`, `saya`).
- `src/app/(dash)/**/actions.ts` and `src/app/login/actions.ts` — 12 files with `'use server'`. Every mutation starts with `editGuard(moduleKey)` and returns `{ error }` or throws.
- `src/app/(dash)/live/_lib/` — shared data loaders and action helpers for the Live module.
- `src/proxy.ts` — first-layer check: no `pi_session` cookie → redirect to `/login?next=…`. It is only a cookie-presence check. Real session validation is `requireSession()` in `src/lib/auth.ts` (hashed token in `admin_sessions`) and `getMe()` in `src/lib/access.ts`.
- `src/components/` — `filter-bar`, `kpi`, `charts` (Recharts), `data-table` (TanStack Table), `nav`, `number-inputs` (Indonesian thousands formatting while typing), `action-form`, `page-head`.
- `src/lib/` — `db.ts` (server client + `rpc()` helper), `access.ts` (permissions), `modules.ts` (menu + access config), `filters.ts` (WIB date ranges), `format.ts`, `shops.ts`, `live-*.ts` (commission, schedule, week, time, swap logic), `ads-analytic.ts`, `notify.ts`, `edge.ts`, `sku/` (CSV parsing and import validation).
- `public/` — legacy static pages served through `vercel.json` rewrites: `/beranda`, `/privacy`, `/terms`, `/support`, `/docs`, `/ui-copy`. Rewrites `/admin/*`, `/auth/*`, `/webhooks/*`, `/data/*`, and the OAuth callbacks go to the Edge Function. `/admin` redirects to `/settings`.

## Access model (`src/lib/access.ts`, `src/lib/modules.ts`)

- Roles on `admin_users`: `developer` and `superadmin` have **full** access (`me.full`). `member` belongs to a division (`division`) with `divisionRole` `leader` or `staff`.
- A member sees a module only if it is in `me.modules` (from the `app_context` RPC), and only sub-modules not marked `leaderOnly` unless they are leader.
- `fullOnly` modules (`sistem`: Health, Decisions, Settings) are for full-access accounts only.
- Role `ceo`: sees every business module (including `fullOnly` ones, read-only), may edit non-`fullOnly` modules, but marketplace writes on `/promo/kelola` stay with division leaders (the Edge Function also rejects CEO).
- Data visibility rules live in `src/lib/visibility.ts`: `seesMoney` (HPP, margin, stock value: full, CEO, leaders; staff do not), `seesPii` (full buyer data: full + CRM division; others get masked JSON via `maskPii` in the Happiness adapter). A module with `staffOwners` (Ads) is hidden from staff of other divisions.
- **Host accounts** (`host_code` set) see only the `saya` module (portal). `requirePage()` redirects them to `/saya`. Full-access and Live leaders can preview a host with `?sebagai=KODE` (read-only).
- Writes: `canEditModule()` = full access, or a leader of a division that has the module. Pages call `requirePage(module, sub)` before reading data; server actions call `editGuard(module)`.
- To add a page: add an entry to `MODULES` in `src/lib/modules.ts` (this drives the access check), add the same `[module, sub]` pair to `NAV_GROUPS` in the same file (this drives the sidebar grouping; `src/lib/modules.test.ts` fails if a sub is missing or listed twice), then call `requirePage` in the page. Menu groups are by business function and may mix subs from different access modules; access per item still follows its own module.

## Business rules (do not change without asking)

- **Gross GMV is never reduced.** Cancellations and refunds are shown separately. Net revenue = GMV − cancel − refund.
- **IDR only.** Data in another currency is rejected (example: TikTok live sessions labelled USD are not counted).
- **Dashboard stock is the source of truth.** Stock decrements from orders are idempotent per platform + order + item. **Pushing stock to marketplaces is not active** and only turns on when the user explicitly asks.
- **Production login gate is still open** (README "GATE PRODUKSI"): the production login method has to be decided before the dashboard drives sensitive business decisions. Today it uses the existing admin login.
- CSV master SKU import is all-or-nothing: one error rejects the whole file (`src/lib/sku/import.ts`). Stock comes from `MASTER-STOCK`; the `QTY STOCK` column in the single-SKU master is ignored (per `docs/REBUILD-PLAN.md`).

## Database migrations

- `supabase/migrations/0001_…` to `0129_…`. Numbers 0007 and 0011 do not exist (gaps are intentional history). Next free number: **0130**.
- Migrations 0015+ are the "rebuild" (foundation, normalization, marts, alerts, dash read functions). The rebuild plan is in `docs/REBUILD-PLAN.md`.
- Migrations are plain SQL files; this repo has no migration runner script. How they get applied to the remote project (Supabase CLI, dashboard SQL editor, or MCP) is not recorded in the repo. `supabase/.temp` (CLI link state) is gitignored.
- Adding a module (from README): raw storage → `<module>_*` tables + idempotent `<module>_normalize(p_since)` that logs to `ops_sync_runs` → call it from `pipeline_tick()` → read function `dash_<module>(p_from, p_to, p_platform)` → page under `src/app/(dash)/<module>/`.

## Git and repo hygiene

- Branch: `main`. Commit messages are short Indonesian summaries with a module prefix, e.g. `Performa Host: …`, `Live: …`, `Kalender: …` (see `git log`).
- `.gitignore` covers `.env*`, `.vercel`, `node_modules`, `.next`, `next-env.d.ts`, `supabase/.temp`, `coverage`.
- **Untracked `backup/*.ts` and `backup/*.html` files exist** (10 at the time of writing, e.g. `backup/index-sebelum-*.ts`). They are snapshots, not source. Do not stage them unless asked; do not delete them.
- `docs/` holds planning and API docs (`API-PUSAT-INTEGRASI.md`, `API-DATA-V1.md`, `REBUILD-PLAN.md`, `endpoint-backlog.md`). `public/docs/` is a published copy served at `/docs`. Keep them in sync when you change an API contract.

## Known gaps

- No vitest config and only one test file; the Edge Function (6.5k lines) has no tests.
- `README.md` points to `BRIEF.md` and `API_PIPELINE_RULES.md` in the sibling folder `~/marketplace-dashboard`. Those files are the spec and are not in this repo.
- `README.md` lists `.env.local` with a hard-coded Supabase project URL. Treat it as an example; the real value comes from the environment.
