# Namma Stores — Single Cloudflare Production Deployment Guide

Single production target:
- **Worker name:** `namma-stores-console`
- **Hosting:** Cloudflare Workers + Workers Static Assets (Free Plan)
- **Production URL:** `https://namma-stores-console.<your-subdomain>.workers.dev`
- **Supabase project:** `namma-stores-production` (`vqbmoshfwhkwbzkkxjkr`)
- **Supabase URL:** `https://vqbmoshfwhkwbzkkxjkr.supabase.co`

No staging Worker, no second Supabase project, and no additional Cloudflare products (KV/D1/R2/DO).

---

## 1. GitHub Repository Structure & Root Directory

- **Root directory:** `/` (repository root)
- **Key paths:**
  - `wrangler.jsonc` — Single production Worker & Workers Static Assets config (`dist/` + `worker/index.ts`)
  - `worker/` — Pure Web API Cloudflare Worker (`/health`, `/api/*`, `/q/:token`, static asset fallback)
  - `src/` — React + TypeScript + Vite SPA
  - `public/` — Static assets (`public/_headers`, `public/assets/...`)
  - `supabase/migrations/` — Idempotent SQL migrations for a fresh Supabase database
  - `scripts/smoke-test.ts` — Local build & live production smoke test

---

## 2. Fresh Supabase Project Bootstrap (`vqbmoshfwhkwbzkkxjkr`)

Assume the database, storage buckets, team allowlist, and Google OAuth start completely empty.

### A. Run SQL migrations in order
Run via Supabase CLI:
```bash
supabase link --project-ref vqbmoshfwhkwbzkkxjkr
supabase db push
```
Or paste and run each file in order in the **Supabase SQL Editor** for `vqbmoshfwhkwbzkkxjkr`:
1. `supabase/migrations/0001_initial_schema.sql` — 14 tables, `seller_code_seq`, immutability triggers, `app_private` helpers + grants, strict RLS policies, and atomic/public-safe RPCs.
2. `supabase/migrations/0002_storage_buckets.sql` — Private Storage buckets (`poster-masters`, `brand-assets`, `seller-posters`) and authenticated RBAC object policies.
3. `supabase/migrations/0003_seed_v2_masters.sql` — Seeds Design Slot 1 with the official v2 English and Kannada master poster metadata.

### B. Configure Google OAuth
1. In **Google Cloud Console → APIs & Services → Credentials** (OAuth 2.0 Web Client):
   - Authorized redirect URI:
     `https://vqbmoshfwhkwbzkkxjkr.supabase.co/auth/v1/callback`
2. In **Supabase Dashboard (`vqbmoshfwhkwbzkkxjkr`) → Authentication → Providers → Google**:
   - Enable Google and paste the Google Client ID and Client Secret.
3. In **Supabase Dashboard (`vqbmoshfwhkwbzkkxjkr`) → Authentication → URL Configuration**:
   - **Site URL:** `https://namma-stores-console.<your-subdomain>.workers.dev`
   - **Redirect URLs:**
     - `https://namma-stores-console.<your-subdomain>.workers.dev/auth/callback`
     - `http://localhost:3000/auth/callback` (optional, for local development)

---

## 3. Environment Variables & Secrets

### Frontend public build variables (browser-safe, injected at Vite build time)
Set in Cloudflare Workers Builds **Build Variables** (or local `.env` before `npm run build`):
- `VITE_SUPABASE_URL` = `https://vqbmoshfwhkwbzkkxjkr.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_6JT_IN_RqvqXq8Znmr3TDQ_0Sm-FcgV`

### Cloudflare Worker encrypted runtime secrets (NEVER prefix with `VITE_`, NEVER commit)
Set via Cloudflare Dashboard (**Workers & Pages → `namma-stores-console` → Settings → Variables and Secrets**) or CLI (`npx wrangler secret put <NAME>`):
- `SUPABASE_URL` = `https://vqbmoshfwhkwbzkkxjkr.supabase.co`
- `SUPABASE_SECRET_KEY` = Your secret key from Supabase (`sb_secret_...` — supported directly via `apikey` header without Bearer JWT errors)
- `OWNER_EMAIL` = Google email address of the initial Owner (bootstrapped atomically on first sign-in)
- `APP_URL` = `https://namma-stores-console.<your-subdomain>.workers.dev`
- `RESEND_API_KEY` *(optional)* = Resend API key for team invite and seller poster emails
- `RESEND_WEBHOOK_SECRET` *(optional)* = Resend Svix webhook signing secret (`whsec_...`)
- `RESEND_FROM_EMAIL` *(optional)* = Verified sender, e.g. `Namma Stores <noreply@nammastores.in>`

---

## 4. Build & Deployment (Choose One Method)

### Option A — Cloudflare Workers Builds (GitHub-connected, no GitHub Actions required)
1. Cloudflare Dashboard → **Workers & Pages → Create → Import a repository** → select your GitHub repo.
2. Configure:
   - **Worker name:** `namma-stores-console`
   - **Production branch:** `main`
   - **Root directory:** `/` (leave blank / root)
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Non-production branch builds / Preview URLs:** Disabled
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` under **Build variables**.
4. Add `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OWNER_EMAIL`, `APP_URL` (and optional Resend secrets) under **Runtime Variables & Secrets** (encrypted).
5. Trigger the initial production deployment.

### Option B — Direct CLI deployment from local machine
```bash
# 1. Authenticate Wrangler once
npx wrangler login

# 2. Set Worker encrypted secrets once
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put OWNER_EMAIL
npx wrangler secret put APP_URL
# Optional:
# npx wrangler secret put RESEND_API_KEY
# npx wrangler secret put RESEND_WEBHOOK_SECRET

# 3. Build frontend and deploy
npm run deploy
```

---

## 5. Production Smoke Test

Run immediately after deployment:
```bash
SMOKE_URL=https://namma-stores-console.<your-subdomain>.workers.dev npm run smoke
```
For full authenticated API + Storage + live QR checks, pass a session token and an active QR token:
```bash
SMOKE_URL=https://namma-stores-console.<your-subdomain>.workers.dev \
SMOKE_ACCESS_TOKEN="<supabase-access-token>" \
SMOKE_QR_TOKEN="<active-seller-qr-token>" \
npm run smoke
```
Then verify in browser using `docs/PRODUCTION_CHECKLIST.md`.

---

## 6. Rollback Procedure

### CLI rollback
```bash
npm run rollback
# or: npx wrangler rollback
```

### Cloudflare Dashboard rollback
1. Open **Cloudflare Dashboard → Workers & Pages → `namma-stores-console` → Deployments**.
2. Click **⋯** next to the last known-good version and choose **Rollback**.
3. Re-run `SMOKE_URL=https://namma-stores-console.<your-subdomain>.workers.dev npm run smoke` to confirm recovery.
