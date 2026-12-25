# Cloudflare Pages API worker

`_worker.js` is deployed as the Pages advanced-mode worker for project `pibazaar`.
It must be attached as the `_worker.js` form field of the deployment upload (not as a
static asset), otherwise it is served as a plain file and `/api/*` falls through to `index.html`.

Pages project environment variables (production + preview; see `.env.example`):
- `SUPABASE_URL` (plain text)
- `SUPABASE_ANON_KEY` (secret)
- `SUPABASE_SERVICE_ROLE_KEY` (secret — required for Pi Auth upsert & writes)
- `SESSION_SECRET` (secret — HMAC-SHA256 key for session tokens/cookies)
- `PI_API_KEY` (secret, optional — required only for Pi U2A payments; not needed for Pi Auth)

Headers: `_headers` and `_worker.js` omit `X-Frame-Options` and set `Content-Security-Policy`
with `connect-src 'self' https://socialchain.app` and `frame-ancestors 'self' https://*.pinet.com https://*.minepi.com`.

`_redirects`: `/* /index.html 200` (the worker handles `/api/*` before static routing).
