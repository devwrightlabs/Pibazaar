// Verifier Jan 1, 2027: showcase seller profile + share-card endpoint (read-only).
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest, SHOWCASE_SELLER_ID } from './_worker.js'

const SAMPLE_ID = '11111111-1111-4111-8111-111111111101'
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999'

function baseEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    SESSION_SECRET: 'test-session-secret-with-at-least-32-chars-0123456789',
    ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) },
    ...overrides,
  }
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

function recordingFetch(handler, calls = []) {
  return async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET' })
    return handler(String(url))
  }
}

const emptyDb = () => jsonResp([])
const noSupabase = { SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined }

test('Verifier BN-7: showcase seller profile resolves from the in-memory catalog', async () => {
  const calls = []
  const res = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/users/' + SHOWCASE_SELLER_ID),
    baseEnv(),
    recordingFetch(emptyDb, calls),
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.user.id, SHOWCASE_SELLER_ID)
  assert.equal(body.user.username, 'Community Showcase')
  assert.equal(body.showcase, true)
  assert.equal(calls.some((c) => c.method !== 'GET'), false, 'showcase seller lookup must be read-only')

  const local = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/users/' + SHOWCASE_SELLER_ID),
    baseEnv(noSupabase),
    async () => { throw new Error('no network') },
  )
  assert.equal(local.status, 503)
})

test('Verifier BN-7: a real user row wins over the showcase seller, unknown users stay 404', async () => {
  const real = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/users/' + SHOWCASE_SELLER_ID),
    baseEnv(),
    recordingFetch((u) => (u.includes('/rest/v1/users') ? jsonResp([{ id: SHOWCASE_SELLER_ID, username: 'RealPioneer' }]) : emptyDb())),
  )
  assert.equal(real.status, 200)
  assert.equal((await real.json()).user.username, 'RealPioneer')

  const missing = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/users/' + UNKNOWN_ID),
    baseEnv(),
    recordingFetch(emptyDb),
  )
  assert.equal(missing.status, 404)
})

test('Verifier BN-8: share-card serves showcase listings from memory (Pi-only)', async () => {
  const calls = []
  const res = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/listings/' + SAMPLE_ID + '/share-card'),
    baseEnv(),
    recordingFetch(emptyDb, calls),
  )
  assert.equal(res.status, 200)
  const { shareCard } = await res.json()
  assert.equal(shareCard.listingId, SAMPLE_ID)
  assert.equal(shareCard.title, 'Everyday smartphone, unlocked')
  assert.equal(shareCard.priceFormatted, '42 Pi')
  assert.equal(shareCard.sellerUsername, 'Community Showcase')
  assert.equal(shareCard.canonicalUrl, 'https://bazaarnet-app.pages.dev/products/' + SAMPLE_ID)
  assert.ok(shareCard.firesideText.includes(shareCard.canonicalUrl))
  assert.equal(JSON.stringify(shareCard).includes('$'), false)
  assert.equal(calls.some((c) => c.method !== 'GET'), false, 'share-card must be read-only')

  const local = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/listings/' + SAMPLE_ID + '/share-card'),
    baseEnv(noSupabase),
    async () => { throw new Error('no network') },
  )
  assert.equal(local.status, 200)
})

test('Verifier BN-8: share-card still serves live listings and 404s unknown ids', async () => {
  const live = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/listings/' + UNKNOWN_ID + '/share-card'),
    baseEnv(),
    recordingFetch((u) => {
      if (u.includes('/rest/v1/listings')) return jsonResp([{ id: UNKNOWN_ID, seller_id: null, title: 'Live lamp', description: 'Nice', price_in_pi: '3.5', category: 'Home', status: 'active', images: [] }])
      return emptyDb()
    }),
  )
  assert.equal(live.status, 200)
  assert.equal((await live.json()).shareCard.priceFormatted, '3.5 Pi')

  const missing = await handleRequest(
    new Request('https://bazaarnet-app.pages.dev/api/listings/88888888-8888-4888-8888-888888888888/share-card'),
    baseEnv(),
    recordingFetch(emptyDb),
  )
  assert.equal(missing.status, 404)

  const bad = await handleRequest(new Request('https://bazaarnet-app.pages.dev/api/listings/1/share-card'), baseEnv(), recordingFetch(emptyDb))
  assert.equal(bad.status, 404)
})
