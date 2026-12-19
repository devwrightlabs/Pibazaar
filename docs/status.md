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
