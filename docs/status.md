# Pi Bazaar — Status

Last updated: 2026-12-19 (America/Nassau, UTC-5)

## Current production state (`https://pibazaar-j7v.pages.dev`)
- Live deployment: `5789b5b6-0601-4947-b6c7-2340b198eab9` (from `main`).
- Public read-only endpoints (`/api/healthz`, `/api/listings`, `/api/listings/:id`) are live against Supabase (`gxenijxxfzkwlenygfiq`).
- All 12 QA fixes and the 404 fast-fail fix are live.

## Prepared on branch `feat/pi-auth-and-migration` (NOT deployed, NOT migrated)
- **Supabase SQL migration** (`deploy/supabase/001_pi_bazaar_schema.sql`):
  - Idempotent reconciliation of `users`, `listings`, `saved_addresses`, `escrow_transactions`, `favorites`, `conversations`, `messages`, `notifications`, `reviews`, `platform_revenue`, `shipping_carriers`, and `pi_payment_events`.
  - Uses exact `NUMERIC` money columns (never `FLOAT`).
  - Preserves existing rows in `user_profiles` (1 row) and `user_preferences` (1 row) untouched.
- **Pi Auth ONLY + Supabase write-flow worker** (`deploy/cloudflare/_worker.js`):
  - `POST /api/auth/pi` exchanges `{ accessToken }` server-side via Pi App Studio (`POST https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login`), trusts ONLY App Studio's returned `user.uid` and `user.username`, upserts/loads the user in Supabase via `SUPABASE_SERVICE_ROLE_KEY`, and sets an HMAC-SHA256 signed `HttpOnly; Secure; SameSite=None; Path=/` session cookie (`SESSION_SECRET`).
  - No email/password, Gmail, or other login providers (`/api/auth/login` and `/api/auth/signup` return 404).
  - Full listings CRUD with owner checks, favorites/saved, orders/escrow (2% platform fee, exact integer math), conversations/messages, notifications, addresses, dashboard, and idempotent Pi U2A payment handlers (`approve`, `complete`, `complete-incomplete`, returning 503 if `PI_API_KEY` is not configured).
- **Frontend & CSP updates**:
  - `Pi.init({ version: '2.0' })` called with no `sandbox` flag (auto-detected).
  - `credentials: 'include'` enabled on API requests so the `SameSite=None; Secure; HttpOnly` cookie is sent automatically.
  - `deploy/cloudflare/_headers` and `_worker.js` omit `X-Frame-Options` and set `Content-Security-Policy` with `connect-src 'self' https://socialchain.app` and `frame-ancestors 'self' https://*.pinet.com https://*.minepi.com`.
- **Automated unit tests** (`deploy/cloudflare/_worker.test.mjs`):
  - 13 tests passing via `node --test deploy/cloudflare/_worker.test.mjs`.
  - Frontend typecheck passing via `pnpm --filter @workspace/pibazaar run typecheck`.

## Waiting on Brenden's explicit approval (Level 3 protected actions)
1. Approve executing `deploy/supabase/001_pi_bazaar_schema.sql` on Supabase project `gxenijxxfzkwlenygfiq`.
2. Supply Cloudflare Pages secrets:
   - `SUPABASE_SERVICE_ROLE_KEY` (required for Pi Auth user upsert & write endpoints; not exposed by Supabase MCP).
   - `SESSION_SECRET` (can be supplied by Brenden or generated securely with `openssl rand -hex 32` on deploy).
   - `PI_API_KEY` (optional for Pi Auth login; required only for Pi U2A listing-fee & escrow payments).
3. Approve merging `feat/pi-auth-and-migration` to `main` and deploying to Cloudflare Pages production.

## 2026-12-19 — 8 Marketplace Features + Phone-Native UI/UX System (`feat/marketplace-8-features`)
- **Branch:** `feat/marketplace-8-features` (branched from `feat/pi-auth-and-migration` `36225bc`, **local only** — not pushed, not merged to `main`, no live Supabase SQL executed, no Cloudflare deploy).
- **Additive SQL Migration:** `deploy/supabase/002_marketplace_8_features.sql` (idempotent, exact `NUMERIC(18, 4)` money columns, covers reviews/trust badges, saved searches & price history, recently viewed, delivery proof & buyer confirmation, contextual listing/order conversations, listing views for seller analytics, and structured disputes + evidence + timeline).
- **Cloudflare Worker API (`deploy/cloudflare/_worker.js`):** Implemented all 8 features while preserving Pi-only App Studio auth (`/pi/auth/v1/login`), CSP (`connect-src 'self' https://socialchain.app`, `frame-ancestors`), no `X-Frame-Options`, `SameSite=None; Secure; HttpOnly` cookies, and exact integer-scaled Pi arithmetic.
- **Phone-Native UI/UX System (`artifacts/pibazaar/src/`):**
  - Applied Brenden's organic palette (`#FFFFFF` surface, `#F5EDE0` warm sand cards, `#0F6B73` deep ocean teal CTA, `#182026` charcoal ink, `#5A6570` muted slate, `#E3F2E8`/`#1D6F42` success pill, `#FCE8E6`/`#C62828` error) and 8-point spacing scale across `index.css`, `ThemeProvider`, `Navbar`, `BottomNav`, `PhonePrimitives`, and all feature/core screens.
  - Built real, centered phone-native pages with all 4 states (Empty, Skeleton Loading, Error with `Try again`, Success toast) for Saved Searches (`/saved-searches`), Personalized Discovery (`/discovery`), Seller Analytics (`/analytics` & `/seller/analytics`), Dispute Resolution Center (`/disputes`), Product Detail (`/products/:id`), and High-Trust Payment Checkout (`/checkout/:listingId`).
  - Fixed `artifacts/pibazaar/vite.config.ts` so `PORT` and `BASE_PATH` default safely for local/CI builds.
- **Verification:**
  - `node --test deploy/cloudflare/_worker.test.mjs`: **21/21 passing** (13 baseline + 8 new feature test suites).
  - `pnpm --filter @workspace/pibazaar run typecheck`: **0 errors**.
  - `pnpm --filter @workspace/pibazaar run build`: **0 errors**.
  - Headless Chrome mobile verification at **390×844** and **375×812** across 7 routes (`/`, `/marketplace`, `/saved-searches`, `/analytics`, `/disputes`, `/messages`, `/dashboard`): **14/14 checks passed** (0 horizontal overflow, 0px center drift, 0 uncaught JS console errors).

## 2026-12-19 — Code gap closure: App Studio auth audit, PiPeg rail, CI (`feat/marketplace-8-features`, local only)
- **Pi Auth audit:** Removed every remaining `/v2/me` reference. `artifacts/api-server/src/lib/pi.ts` `verifyPiToken` now exchanges the Pi SDK `accessToken` via Pi App Studio `POST https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login` and returns only App Studio's `user.uid`/`user.username` (no Pi API key). Legacy `.migration-backup` auth routes (`/api/auth/pi`, `/api/auth/verify`) were switched to the same exchange, and stale `/v2/me` comments in the login page, `PiAuthProvider`, and `.agents/memory` were updated. Repo grep for `v2/me`: **0 hits**.
- **Pi.init:** `artifacts/pibazaar/src/lib/pi-sdk.ts` already called `pi.init({ version: '2.0' })`; removed the now-unused sandbox-mode plumbing (`resolvedSandboxMode`, `getResolvedSandboxMode`, `VITE_PI_SANDBOX` override) and the `sandbox?` option from the SDK type. `.migration-backup/src/lib/pi-sdk.ts` `pi.init({ version: '2.0', sandbox: false })` changed to `pi.init({ version: '2.0' })`. The sandbox-iframe host check remains only to decide whether Pi sign-in is possible in the current environment; it is never passed to `Pi.init`.
- **PiPeg optional settlement rail (`deploy/cloudflare/_worker.js`):**
  - `GET /api/payments/pipeg` (mode/status), `GET /api/payments/pipeg/quote?listingId=`, `POST /api/payments/pipeg/initiate`, `POST /api/payments/pipeg/confirm` (quote/initiate/confirm require a Pi session).
  - Mode is an env-var flip: `PIPEG_API_URL` + `PIPEG_API_KEY` set → `mode: "live"` (authenticates to PiPeg `GET /v1/catalog`; confirm requires a Pi `txid`); otherwise `mode: "simulated"`.
  - Pi-denominated settlement using exact integer 1e-4 Pi math and the Terms §4 breakdown (buyer pays the item price; 2% platform fee deducted from seller payout). PiPeg USD→Pi quotes are deliberately not used because they would change the buyer's Pi total.
  - Idempotency via deterministic `pipeg_<listingId>_<buyerId>` payment ids recorded in `pi_payment_events` (`kind = pipeg_checkout`); initiate reuses/creates one pending escrow, confirm funds it once and rejects amount mismatches.
  - Typed client `pipegApi` in `artifacts/pibazaar/src/lib/api/client.ts`; checkout gets a quiet "Pay with: Pi Wallet | PiPeg" text choice under the summary while keeping the single `Send X Pi` CTA; product detail shows a quiet PiPeg note.
- **CI:** `.github/workflows/ci.yml` now runs on push to `main` and `feat/**` and on pull requests: pnpm install → worker unit tests → build workspace libs → frontend typecheck → frontend build. No deploy steps or secrets.
- **Verification:** worker tests **29/29 passing** (21 existing + 8 PiPeg), frontend typecheck **0 errors**, root typecheck **0 errors**, production build **OK**, CI YAML parses cleanly, secret scan clean.
- **Not done (needs Brenden's explicit approval):** no push, no merge to `main`, no Supabase migrations, no Cloudflare deploy.

## 2026-12-21 — Dedicated /refund Refund Policy page + footer link (`feat/marketplace-8-features`, local only)
- **Problem (QA pass 2026-12-21):** `/refund` rendered the soft 404 ("This page doesn't exist yet") and no footer linked to a Refund Policy.
- **Fix:**
  - New `artifacts/pibazaar/src/app/refund/page.tsx`: phone-native Refund Policy page (`< Back` context header, centered `.phone-shell`, crisp white `#FFFFFF` surface, warm sand `#F5EDE0` "Customer refund rule" callout quoting Terms §6 verbatim, charcoal `#182026` ink, 8pt spacing, `pb-32` to clear the 5-tab bottom nav). Sections: when you can get a refund, escrow protection, delivery proof & buyer confirmation before escrow release, how to request a refund (order chat → dispute before confirming receipt → Dispute Resolution Center timeline), how refunds are paid, fees (0.5 π flat seller listing fee, 2% platform fee from seller payout), contact `support@pibazaar.app`.
  - `App.tsx`: registered `/refund` and alias `/refunds`.
  - Added a `Refund Policy` (`/refund`) link to `SiteFooter` (shared by `/` and `/browse`) and to the footers on `/terms`, `/privacy`, and `/support`. `/marketplace` previously had no legal footer, so it now renders `SiteFooter`.
- **Verification (local build served on 127.0.0.1:4391, headless Chrome):**
  - `pnpm --filter @workspace/pibazaar run typecheck`: 0 errors. `pnpm --filter @workspace/pibazaar run build`: OK. `node --test deploy/cloudflare/_worker.test.mjs`: 29/29 passing.
  - `/refund` and `/refunds` render the "Refund Policy" heading (not the 404) at 390×844 and 375×812, with the customer refund rule, fees, and support email present.
  - `Refund Policy` footer link present on `/`, `/marketplace`, `/browse`, `/terms`, `/privacy`, `/support`.
  - All checked routes: `scrollWidth === innerWidth`, `centerDiff = 0`, 0 uncaught JS errors. Temp server stopped afterward.
- **Not done:** local only — no Cloudflare deploy, no Supabase migrations, no GitHub push, no merge to `main`. Live `/refund` on `pibazaar-j7v.pages.dev` stays a soft 404 until the next approved deploy.

## 2026-12-24 — Overnight Upgrade Cycle (`feat/bazaarnet-overnight-cycle`)
- **Branding:** Rebranded all user-facing surfaces to **BazaarNet** (no "Pi" prefix in UI/title/meta/footer) and replaced the app logo and favicon with an original geometric woven-grid market-bag SVG emblem (`#0F6B73` / `#F5EDE0`).
- **Problem-First & Proactive Mobile UX:** Upgraded Home with a problem-first hero (*"Buy and sell locally for Pi without guessing who to trust."*), single `Sign in with Pi` CTA (App Studio `/pi/auth/v1/login`, no `sandbox` flag), and proactive quick-action / next-step cards. Fixed signed-out 401 console noise on `/saved-searches`, `/analytics`, and `/disputes`.
- **Portable Support & Feedback Hub (`/support`):** Added idempotent `deploy/supabase/003_support_hub_and_seller_tiers.sql`, Worker APIs (`/api/support/items`, `/upvote`, `/comments`, fail-closed `SUPPORT_ADMIN_TOKEN` triage with `503` when unset / `403` on mismatch), strict private ticket `403` ownership guard, and full phone-native UI.
- **Non-Custodial Seller Add-Ons:** Added `seller_addon_orders` (`NUMERIC(18,4)`), `/api/seller/addons/catalog`, `/api/seller/addons`, and `/api/seller/addons/purchase` (exact Pi math, listing ownership check, idempotency, simulated fallback) wired into `/analytics`.
- **Verification (Local Only):** 36/36 worker unit tests PASS; `typecheck:libs`, `pibazaar`, and `api-server` typechecks 0 errors; production build 0 errors; 24/24 Playwright checks across `375×812`, `390×844`, and `430×932` PASS (0 console errors, 0 failed asset loads, 0 horizontal overflow). Ready for DevWright CTO Ship Gate & DevWright Legal review.

### 2026-12-24 — Ship Gate fixes (CTO + Legal) on `feat/bazaarnet-overnight-cycle`
- **CTO blocker:** Seller add-on simulated activation now requires explicit `ALLOW_SIMULATED_ADDONS=true` (dev/sandbox only, default unset). Otherwise `simulated` → 403, and `pi_u2a`/`pipeg` without live config → 503; never activated for free. `.env.example` documents the flag. `/analytics` add-on panel shows a clean inline error on 503/403.
- **Legal:** Replaced `support@pibazaar.app` with `devwrightlabs@gmail.com` across `artifacts/pibazaar/src/`; scoped the seller add-on non-custodial disclosure to add-ons only.
- Tests: 41/41 worker tests PASS; typecheck + build 0 errors. Local only.

### 2026-12-24 — QA polish pass (`feat/bazaarnet-overnight-cycle`)
- Removed every `π` glyph from rendered UI/Worker text (home/login/sign-in buttons, `/terms` & `/refund` "0.5 Pi", prices, labels); repo-wide grep = 0.
- Added shared `formatPi()` (`artifacts/pibazaar/src/lib/formatPi.ts`) + Worker `formatPiDisplay()` so Pi prices trim trailing zeros (`1.0000` → `1 Pi`, `0.5000` → `0.5 Pi`).
- Fixed signed-out `GET /api/favorites` 401 console error on `/` and `/browse` (query enabled only when signed in).
- Verified: worker 41/41 PASS, formatPi 1/1 PASS, typecheck + build 0 errors, Playwright 12/12 (390×844 & 375×812 × 6 routes) PASS. Local only.

### 2026-12-24 — Craft polish & cleanup (`feat/bazaarnet-overnight-cycle`)
- `/browse`: condition chips and sort control now sit on separate rows (no "Like New" / sort overlap at 390 or 375).
- Replaced raw 🔔 emoji with Lucide `Bell` icon (navbar bell + notifications fallback).
- Renamed user-facing/source "PiPeg" → "PegPay"; added `/api/payments/pegpay*` aliases alongside legacy `/payments/pipeg*`; env lookup prefers `PEGPAY_API_*` with `PIPEG_API_*` fallback. Legal pages untouched.
- Support Hub: public read-only `GET /api/support/items` falls back to `SUPABASE_ANON_KEY` (RLS public-only) when `SUPABASE_SERVICE_ROLE_KEY` is absent; writes, private scopes, and Pi auth stay fail-closed.
- Verified locally; no DB seeding, migration, deploy, push, or merge.
