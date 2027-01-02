// CTO follow-ups to PR #111: labelled showcase shares and fail-closed seller lookups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest, SHOWCASE_SELLER_ID, SHOWCASE_ITEMS } from './_worker.js'

const LABEL = 'Sample listing — not for sale'
const SAMPLE_ID = '11111111-1111-4111-8111-111111111101'
const LIVE_ID = '99999999-9999-4999-8999-999999999999'
const UNKNOWN_ID = '88888888-8888-4888-8888-888888888888'

function env(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SESSION_SECRET: 'test-session-secret-with-at-least-32-chars-0123456789',
    ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) },
    ...overrides,
  }
}
const respond = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

function get(path, db, calls = [], e = env()) {
  return handleRequest(new Request('https://bazaarnet-app.pages.dev' + path), e, async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', signal: opts.signal })
    return db(String(url), opts)
  })
}

function assertSample(body) {
  assert.equal(body.showcase, true)
  assert.equal(body.shareCard.showcase, true)
  assert.ok(body.shareCard.firesideText.startsWith(LABEL + '\n'))
  assert.ok(body.shareCard.description.includes(LABEL))
  assert.ok(body.shareCard.ogMeta.title.includes(LABEL))
  assert.ok(body.shareCard.ogMeta.description.includes(LABEL))
}

test('share cards label every showcase listing as a sample', async () => {
  for (const item of SHOWCASE_ITEMS) {
    const calls = []
    const res = await get('/api/listings/' + item.id + '/share-card', () => respond([]), calls)
    assert.equal(res.status, 200)
    assertSample(await res.json())
    assert.ok(calls.every((c) => c.method === 'GET'))
  }
})

test('share cards label showcase listings when served from a stored showcase row or local catalog', async () => {
  const path = '/api/listings/' + SAMPLE_ID + '/share-card'
  const stored = await get(path, () => respond([{ id: SAMPLE_ID, status: 'active', title: 'Stored sample' }]))
  assert.equal(stored.status, 200)
  assertSample(await stored.json())

  const local = await get(path, () => { throw new Error('no database') }, [], env({ SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined }))
  assert.equal(local.status, 200)
  assertSample(await local.json())

  const degraded = await get(path, () => respond({ message: 'down' }, 500))
  assert.equal(degraded.status, 200)
  assertSample(await degraded.json())
})

test('share cards for live listings do not get the sample label', async () => {
  const res = await get('/api/listings/' + LIVE_ID + '/share-card', (u) =>
    u.includes('/rest/v1/listings')
      ? respond([{ id: LIVE_ID, seller_id: null, title: 'Live lamp', description: 'A real lamp for sale', price_in_pi: '3.5', category: 'Home', status: 'active', images: [] }])
      : respond([]))
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(JSON.stringify(body).includes(LABEL), false)
  assert.equal(body.showcase, undefined)
  assert.equal(body.shareCard.showcase, undefined)
  assert.equal(body.shareCard.ogMeta.title, 'Live lamp (3.5 Pi) — BazaarNet')
})

async function assertUnavailable(res) {
  assert.equal(res.status, 503)
  const body = await res.json()
  assert.deepEqual(body, { error: 'Database unavailable' })
}

test('seller lookup returns 503 on database errors instead of the showcase seller', async () => {
  for (const id of [SHOWCASE_SELLER_ID, UNKNOWN_ID]) {
    await assertUnavailable(await get('/api/users/' + id, () => respond({ message: 'internal error' }, 500)))
    await assertUnavailable(await get('/api/users/' + id, () => respond({ message: 'bad gateway' }, 502)))
    await assertUnavailable(await get('/api/users/' + id, () => { throw new TypeError('fetch failed') }))
    await assertUnavailable(await get('/api/users/' + id, () => new Response('<html>upstream error</html>', { status: 200 })))
    await assertUnavailable(await get('/api/users/' + id, () => respond({ unexpected: true })))
    await assertUnavailable(await get('/api/users/' + id, () => new Response('', { status: 200 })))
  }
})

test('seller lookup returns 503 when the database times out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const id of [SHOWCASE_SELLER_ID, UNKNOWN_ID]) {
    let started
    const waiting = new Promise((resolve) => { started = resolve })
    let signal
    const pending = get('/api/users/' + id, (_u, opts) => {
      signal = opts?.signal
      started()
      return new Promise(() => {})
    })
    await waiting
    t.mock.timers.tick(5000)
    await assertUnavailable(await pending)
    assert.equal(signal.aborted, true)
  }
})

test('seller lookup returns 503 when the database times out while reading the response', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let started
  const waiting = new Promise((resolve) => { started = resolve })
  const pending = get('/api/users/' + SHOWCASE_SELLER_ID, () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: () => {
      started()
      return new Promise(() => {})
    },
  }))
  await waiting
  t.mock.timers.tick(5000)
  await assertUnavailable(await pending)

  t.mock.timers.reset()
  await assertUnavailable(await get('/api/users/' + SHOWCASE_SELLER_ID, () => {
    throw new DOMException('The operation timed out', 'TimeoutError')
  }))
})

test('seller lookup falls back to the showcase seller only after a clean empty response', async () => {
  const calls = []
  const res = await get('/api/users/' + SHOWCASE_SELLER_ID, () => respond([]), calls)
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.showcase, true)
  assert.equal(body.user.id, SHOWCASE_SELLER_ID)
  assert.ok(calls.every((c) => c.method === 'GET'))

  const missing = await get('/api/users/' + UNKNOWN_ID, () => respond([]))
  assert.equal(missing.status, 404)
  assert.deepEqual(await missing.json(), { error: 'User not found' })
})

test('seller lookup returns a real database row ahead of the showcase seller', async () => {
  for (const id of [SHOWCASE_SELLER_ID, LIVE_ID]) {
    const res = await get('/api/users/' + id, () => respond([{ id, username: 'RealPioneer', email: 'private@example.com' }]))
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.user.id, id)
    assert.equal(body.user.username, 'RealPioneer')
    assert.equal(body.showcase, undefined)
    assert.equal(JSON.stringify(body).includes('private@example.com'), false)
  }
})
