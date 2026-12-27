import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleRequest } from './_worker.js'

const SECRET = 'test-secret'
function baseEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    SESSION_SECRET: SECRET,
    ...overrides,
  }
}
const SELLER = '55555555-5555-4555-8555-555555555555'

test('Showcase: sort=title orders listings A to Z and pages stay in that order', async () => {
  const env = { SESSION_SECRET: SECRET }
  const all = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sort=title&limit=100'), env)).json()
  assert.equal(all.showcaseFallback, true)
  const titles = all.listings.map((l) => l.title)
  const expected = [...titles].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  assert.deepEqual(titles, expected)
  const p1 = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sort=title&limit=3'), env)).json()
  const p2 = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sort=title&limit=3&offset=3'), env)).json()
  assert.deepEqual([...p1.listings, ...p2.listings].map((l) => l.title), titles.slice(0, 6))
})

test('Database: sort=title asks the database for title order, and category narrows a seller search', async () => {
  const urls = []
  const rows = [
    { id: 'a', seller_id: SELLER, title: 'Apple crate', category: 'Home', status: 'active', price_in_pi: 3 },
    { id: 'b', seller_id: SELLER, title: 'banana stand', category: 'Home', status: 'active', price_in_pi: 2 },
  ]
  const fetchImpl = async (url) => {
    urls.push(String(url))
    const u = new URL(String(url))
    if (u.pathname.endsWith('/listings')) {
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-1/230' } })
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const res = await handleRequest(
    new Request('https://bazaarnet.app/api/listings?sellerId=' + SELLER + '&q=stand&category=Home&sort=title&limit=100&offset=100'),
    baseEnv(),
    fetchImpl,
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.total, 230)
  const listingCall = urls.find((u) => u.includes('/listings?') && u.includes('seller_id=eq.'))
  assert.ok(listingCall, 'seller listings query sent')
  const sp = new URL(listingCall).searchParams
  assert.equal(sp.get('order'), 'title.asc.nullslast,id.asc')
  assert.equal(sp.get('category'), 'eq.Home')
  assert.equal(sp.get('offset'), '100')
  assert.match(sp.get('and') || '', /title\.ilike\.\*stand\*/)
})

test('Shop page: category filter, server A to Z, and Load more stays when nothing matches yet', () => {
  const src = readFileSync(new URL('../../artifacts/pibazaar/src/app/shop/[sellerId]/page.tsx', import.meta.url), 'utf8')
  assert.match(src, /data-testid="shop-category"/)
  assert.match(src, /category: category !== ALL_CATEGORIES \? category : undefined/)
  assert.match(src, /sort === 'title'/)
  assert.match(src, /function serverSort\(sort: ShopSort\)[^{]*\{\s*return sort\s*\}/)
  assert.match(src, /\{hasMore && \(\s*<button/)
  assert.doesNotMatch(src, /hasMore && visibleListings\.length > 0/)
  assert.match(src, /: state\.fetched < state\.total/)
})
