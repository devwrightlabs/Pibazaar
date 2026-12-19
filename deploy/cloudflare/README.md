# Cloudflare Pages API worker

`_worker.js` is deployed as the Pages advanced-mode worker for project `pibazaar`.
It must be attached as the `_worker.js` form field of the deployment upload (not as a
static asset), otherwise it is served as a plain file and /api/* falls through to index.html.

Pages project environment variables (production + preview):
- SUPABASE_URL (plain text)
- SUPABASE_ANON_KEY (secret)

`_redirects`: `/* /index.html 200` (the worker handles /api/* before static routing).
