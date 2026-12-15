# Namma Stores — Production Smoke-Test Checklist

Run this checklist immediately after deploying to your single Cloudflare production Worker (`*.workers.dev`) and connecting your Supabase project:

## 1. Runtime & Configuration Health
- [ ] `GET /health` returns HTTP 200 JSON with `ok: true`, `supabase_configured: true`, `owner_email_configured: true`.
- [ ] `GET /api/non-existent` returns HTTP 401/404 JSON (never `index.html`).
- [ ] Direct page refresh on `/sellers`, `/qr-codes`, `/poster-studio`, `/analytics`, and `/settings` loads the SPA cleanly.

## 2. Authentication & Access Control
- [ ] Visiting `/` while logged out redirects to `/login`.
- [ ] Signing in with the Google account matching `OWNER_EMAIL` bootstraps the workspace Owner atomically on first sign-in.
- [ ] Signing in with an uninvited Google account shows the **Access Denied** screen and blocks all `/api/*` access.
- [ ] Inviting a team member in **Settings → Team** creates an allowlist record (and provides a copyable link if `RESEND_API_KEY` is unset).
- [ ] Suspending a team member immediately blocks their next request with **Account Suspended**.

## 3. Sellers & Permanent QR Routing
- [ ] Adding the first seller assigns sequential code `NS001` and creates one immutable primary QR token.
- [ ] Post-save prompt displays **Generate Seller QR & Poster** and opens Poster Studio with that seller selected.
- [ ] Editing the seller never changes `seller_code` or the primary QR token.
- [ ] Scanning `GET /q/:token` on a mobile browser records a valid human scan, sets the `ns_vid` HttpOnly cookie, and redirects (`302`) to the seller storefront `/s/:slug` (or configured destination URL).
- [ ] Visiting `/s/:slug` displays only public storefront fields (shop name, Kannada name, category, area, city) with zero owner PII.
- [ ] Deactivating the seller causes `GET /q/:token` to return HTTP `410` (Inactive) immediately.

## 4. Poster Studio & Private Storage
- [ ] Preview English (`en`) and Kannada (`kn`) posters with crisp Noto Sans Kannada rendering.
- [ ] Download A4, A5, Square, 4:5 PDFs and High-Res PNG; confirm files open cleanly at 300-DPI proportions.
- [ ] Save EN + KN pair to private `seller-posters` bucket and verify signed download works.
- [ ] Upload Light/Dark logos in **Settings → Brand** and verify sidebar/login display.
- [ ] Upload a draft master in **Settings → Master Posters**, preview in Poster Studio without activating, then publish/rollback.

## 5. Analytics & Messaging
- [ ] Verify Overview and Analytics counts match real scan events and show conversions as **Not connected** when no marketplace integration is attached.
- [ ] Export CSV from **Analytics** and confirm clean UTF-8 download.
- [ ] Confirm **Settings → Platform → System Health** reports `OK` for Worker, Supabase, PostgreSQL, and all three private storage buckets (`poster-masters`, `brand-assets`, `seller-posters`).
