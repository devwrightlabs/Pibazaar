// Self-contained static server for the browser tests.
// Serves the built frontend (artifacts/pibazaar/dist/public) on 127.0.0.1 with an
// SPA fallback, so tests never depend on a live deployment. API calls are stubbed
// by each test through Playwright routes.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const DIST = path.resolve(here, '../../artifacts/pibazaar/dist/public')

// Mirror the production _headers file so CSP checks run against the local build.
const HEADER_RULES = (() => {
  const rules = []
  let current = null
  for (const raw of fs.readFileSync(path.join(here, '_headers'), 'utf8').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    if (!/^\s/.test(raw)) { current = { pattern: raw.trim(), headers: {} }; rules.push(current); continue }
    const i = raw.indexOf(':')
    if (current && i > 0) current.headers[raw.slice(0, i).trim()] = raw.slice(i + 1).trim()
  }
  return rules
})()
function headersFor(pathname) {
  const out = {}
  for (const rule of HEADER_RULES) {
    const re = new RegExp('^' + rule.pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
    if (re.test(pathname)) Object.assign(out, rule.headers)
  }
  return out
}

const TYPES = {

  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

export async function startBrowserTestServer() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('Build the frontend first: pnpm --filter @workspace/pibazaar run build (missing ' + DIST + ')')
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    if (url.pathname.startsWith('/api/')) {
      // Unstubbed API calls fail loudly instead of reaching any backend.
      res.writeHead(503, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'API not stubbed in browser test' }))
      return
    }
    let file = path.join(DIST, decodeURIComponent(url.pathname))
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(DIST, 'index.html')
    }
    res.writeHead(200, { ...headersFor(url.pathname), 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    base: 'http://127.0.0.1:' + port,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) }),
  }
}
