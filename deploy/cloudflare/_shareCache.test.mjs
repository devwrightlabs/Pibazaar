import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest } from './_worker.js'
import { createShareCardCache, SHARE_CACHE_MS } from '../../artifacts/pibazaar/src/lib/shareCardCache.ts'

const LIVE = '99999999-9999-4999-8999-999999999998'
const SAMPLE = '11111111-1111-4111-8111-111111111101'
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SESSION_SECRET: 'test-session-secret-with-at-least-32-chars-0123456789',
  ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) },
}

function fixture() {
  const row = { id: LIVE, seller_id: null, title: 'Original lamp', description: 'Lamp', price_in_pi: '3.5', category: 'Home', status: 'active', images: [] }
  const state = { row }
  const get = (id = LIVE) => handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/listings/' + id + '/share-card'),
    env,
    async (url, opts = {}) => {
      assert.equal(opts.method || 'GET', 'GET')
      const u = String(url)
      const data = u.includes('/rest/v1/listings') && u.includes('id=eq.' + LIVE) && state.row ? [state.row] : []
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  )
  const load = async (id) => {
    const res = await get(id)
    const body = await res.json()
    if (!res.ok) throw Object.assign(new Error(body.error), { status: res.status })
    return body
  }
  return { state, get, load }
}

const snapshot = (row) => ({ priceInPi: Number(row.price_in_pi), status: row.status, title: row.title })

test('Worker share cards are never cached and return current status, price, and title', async () => {
  const f = fixture()
  let res = await f.get()
  assert.equal(res.headers.get('cache-control'), 'no-store')
  let { shareCard } = await res.json()
  assert.equal(shareCard.status, 'active')
  assert.equal(shareCard.priceInPi, 3.5)

  f.state.row.price_in_pi = '8'
  f.state.row.title = 'Updated lamp'
  f.state.row.status = 'sold'
  res = await f.get()
  assert.equal(res.headers.get('cache-control'), 'no-store')
  ;({ shareCard } = await res.json())
  assert.equal(shareCard.status, 'sold')
  assert.equal(shareCard.priceInPi, 8)
  assert.ok(shareCard.firesideText.includes('Updated lamp — 8 Pi'))

  f.state.row.status = 'removed'
  res = await f.get()
  assert.equal(res.status, 404)
  assert.equal(res.headers.get('cache-control'), 'no-store')

  const sample = await f.get(SAMPLE)
  assert.equal(sample.status, 200)
  assert.equal(sample.headers.get('cache-control'), 'no-store')
  assert.equal((await sample.json()).shareCard.status, 'active')
})

test('client share-card cache expires after 60 seconds', async () => {
  assert.ok(SHARE_CACHE_MS <= 60_000)
  const f = fixture()
  let now = 1000
  let calls = 0
  const cache = createShareCardCache((id) => { calls++; return f.load(id) }, () => now)
  const initial = snapshot(f.state.row)
  await cache.prefetch(LIVE, initial)
  await cache.prefetch(LIVE, initial)
  assert.equal(calls, 1)
  now += SHARE_CACHE_MS - 1
  assert.equal(cache.get(LIVE, initial).title, 'Original lamp')
  now += 1
  assert.equal(cache.get(LIVE, initial), null)
  f.state.row.title = 'After expiry'
  f.state.row.price_in_pi = '9'
  await cache.prefetch(LIVE, snapshot(f.state.row))
  assert.equal(calls, 2)
  assert.equal(cache.get(LIVE, snapshot(f.state.row)).title, 'After expiry')
})

test('price and title change invalidates the cached share card and refetches it', async () => {
  const f = fixture()
  let calls = 0
  const cache = createShareCardCache((id) => { calls++; return f.load(id) })
  const before = snapshot(f.state.row)
  await cache.prefetch(LIVE, before)
  assert.equal(cache.get(LIVE, before).priceInPi, 3.5)

  f.state.row.price_in_pi = '12'
  f.state.row.title = 'New lamp title'
  const after = snapshot(f.state.row)
  assert.equal(cache.get(LIVE, after), null, 'old card must not be shared')
  await cache.prefetch(LIVE, after)
  assert.equal(calls, 2)
  const card = cache.get(LIVE, after)
  assert.equal(card.priceInPi, 12)
  assert.equal(card.title, 'New lamp title')
  assert.ok(card.firesideText.includes('New lamp title — 12 Pi'))
})

test('status change invalidates the cached share card', async () => {
  const f = fixture()
  let calls = 0
  const cache = createShareCardCache((id) => { calls++; return f.load(id) })
  await cache.prefetch(LIVE, snapshot(f.state.row))
  f.state.row.status = 'sold'
  const sold = snapshot(f.state.row)
  assert.equal(cache.get(LIVE, sold), null)
  await cache.prefetch(LIVE, sold)
  assert.equal(calls, 2)
  assert.equal(cache.get(LIVE, sold).status, 'sold')
})

test('a card that differs from the displayed listing is flagged without a refetch loop', async () => {
  const f = fixture()
  let calls = 0
  const cache = createShareCardCache((id) => { calls++; return f.load(id) })
  const displayed = snapshot(f.state.row)
  f.state.row.price_in_pi = '20'
  await cache.prefetch(LIVE, displayed)
  assert.equal(cache.mismatches(LIVE, displayed), true)
  assert.equal(cache.get(LIVE, displayed), null)
  await cache.prefetch(LIVE, displayed)
  assert.equal(calls, 1)
  const current = snapshot(f.state.row)
  await cache.prefetch(LIVE, current)
  assert.equal(cache.get(LIVE, current).priceInPi, 20)
})

test('removed listing invalidates cached and pending share cards', async () => {
  const f = fixture()
  const cache = createShareCardCache(f.load)
  const initial = snapshot(f.state.row)
  await cache.prefetch(LIVE, initial)
  assert.ok(cache.get(LIVE, initial))

  f.state.row.status = 'removed'
  await cache.refresh(LIVE, initial)
  assert.equal(cache.get(LIVE, initial), null)
  assert.equal(cache.get(LIVE), null)

  // The product page clears the cache when it discovers the listing is gone.
  f.state.row.status = 'active'
  await cache.prefetch(LIVE, initial)
  assert.ok(cache.get(LIVE, initial))
  cache.invalidate(LIVE)
  f.state.row = null
  assert.equal(cache.get(LIVE), null)
  await cache.prefetch(LIVE, initial)
  assert.equal(cache.get(LIVE), null)
})

test('a prefetched response arriving after invalidation is discarded', async () => {
  const f = fixture()
  const old = await f.load(LIVE)
  let release
  let calls = 0
  const cache = createShareCardCache((id) => {
    calls++
    if (calls === 1) return new Promise((resolve) => { release = () => resolve(old) })
    return f.load(id)
  })
  const initial = snapshot(f.state.row)
  const first = cache.prefetch(LIVE, initial)
  await Promise.resolve()
  cache.invalidate(LIVE)
  f.state.row.price_in_pi = '15'
  const next = snapshot(f.state.row)
  await cache.prefetch(LIVE, next)
  release()
  await first
  assert.equal(cache.get(LIVE, next).priceInPi, 15)
  assert.equal(cache.get(LIVE, initial), null)

  // Removal while the only request is pending must leave nothing cached.
  let release2
  const cache2 = createShareCardCache(() => new Promise((resolve) => { release2 = () => resolve(old) }))
  const pending = cache2.prefetch(LIVE, initial)
  await Promise.resolve()
  cache2.invalidate(LIVE)
  release2()
  await pending
  assert.equal(cache2.get(LIVE), null)
})
