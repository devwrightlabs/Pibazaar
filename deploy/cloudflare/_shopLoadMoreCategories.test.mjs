import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleRequest, SHOWCASE_SELLER_ID } from './_worker.js'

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

test('Showcase shop: seller request returns the full category list of active sample listings', async () => {
  const env = { SESSION_SECRET: SECRET }
  const all = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sellerId=' + SHOWCASE_SELLER_ID + '&limit=100'), env)).json()
  assert.ok(Array.isArray(all.categories), 'categories returned')
  const expected = [...new Set(all.listings.map((l) => l.category).filter(Boolean))].sort()
  assert.deepEqual(all.categories, expected)
  // Filtering by one category still returns the whole shop's category list.
  const one = all.categories[0]
  const filtered = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sellerId=' + SHOWCASE_SELLER_ID + '&category=' + encodeURIComponent(one) + '&limit=1'), env)).json()
  assert.deepEqual(filtered.categories, expected)
  // Marketplace requests without sellerId are unchanged.
  const market = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?limit=5'), env)).json()
  assert.equal(market.categories, undefined)
})

test('Database shop: categories come from all active listings of the seller, not the filtered page', async () => {
  const urls = []
  const page = [{ id: 'a', seller_id: SELLER, title: 'Apple crate', category: 'Home', status: 'active', price_in_pi: 3 }]
  const fetchImpl = async (url) => {
    const s = String(url)
    urls.push(s)
    const u = new URL(s)
    if (u.pathname.endsWith('/listings') && u.searchParams.get('select') === 'category') {
      const rows = [{ category: 'Home' }, { category: 'Books' }, { category: 'Vintage Finds' }, { category: 'Books' }, { category: '' }]
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.pathname.endsWith('/listings')) {
      return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/230' } })
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const res = await handleRequest(
    new Request('https://bazaarnet.app/api/listings?sellerId=' + SELLER + '&category=Home&limit=100'),
    baseEnv(),
    fetchImpl,
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.deepEqual(body.categories, ['Books', 'Home', 'Vintage Finds'])
  const catCall = urls.find((u) => u.includes('select=category'))
  assert.ok(catCall, 'category query sent')
  const sp = new URL(catCall).searchParams
  assert.equal(sp.get('seller_id'), 'eq.' + SELLER)
  assert.equal(sp.get('deleted_at'), 'is.null')
  assert.match(sp.get('or') || '', /status\.eq\.active/)
  assert.equal(sp.get('category'), null, 'category list ignores the current category filter')
})

test('Shop page: Load more drops responses after the category, search, or sort changed, and uses server categories', () => {
  const src = readFileSync(new URL('../../artifacts/pibazaar/src/app/shop/[sellerId]/page.tsx', import.meta.url), 'utf8')
  const loadMore = src.slice(src.indexOf('async function loadMore()'), src.indexOf("if (state.status === 'loading')"))
  assert.match(loadMore, /const requestKey = browseKey/)
  assert.match(loadMore, /const res = await listingsApi\.list\([\s\S]*?if \(!stillCurrent\(\)\) return/)
  assert.match(loadMore, /browseKeyRef\.current === requestKey/)
  assert.match(src, /\.\.\.state\.categories/)
})
