import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PI_PLATFORM_ME_URL,
  resolvePiMeUrl,
  LISTING_FEE_PI,
  PLATFORM_FEE_RATE,
  SESSION_COOKIE_NAME,
  calculatePlatformFeePi,
  calculateSellerPayoutPi,
  toPiDecimalString,
  signSessionToken,
  verifySessionToken,
  verifyPiPlatformMe,
  validateListingInput,
  validateEscrowInput,
  handleRequest,
  resolvePegPayMode,
  buildPegPayBreakdown,
  isFeatureEnabled,
  requireFeature,
  FEATURE_FLAG_KEYS,
} from './_worker.js'

const SECRET = 'test-session-secret-with-at-least-32-chars-0123456789'
const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'
const LISTING_1 = '33333333-3333-4333-8333-333333333333'
const ESCROW_1 = '44444444-4444-4444-8444-444444444444'

function baseEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    SESSION_SECRET: SECRET,
    ASSETS: {
      fetch: async () =>
        new Response('<html><body>PiBazaar</body></html>', {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'x-frame-options': 'DENY', // must be stripped by worker
          },
        }),
    },
    ...overrides,
  }
}

function jsonResp(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

// ─── 1. Pi Platform GET /v2/me verification ───────────────────────────────────

test('verifyPiPlatformMe calls GET /v2/me with Bearer token and returns verified identity', async () => {
  let calledUrl = null
  let calledOpts = null
  const mockFetch = async (url, opts) => {
    calledUrl = url
    calledOpts = opts
    return jsonResp({ uid: 'pi-uid-real', username: 'RealPioneer' })
  }
  const res = await verifyPiPlatformMe('pi-access-token-123', mockFetch)
  assert.equal(res.ok, true)
  assert.equal(calledUrl, PI_PLATFORM_ME_URL)
  assert.equal(calledUrl, 'https://api.minepi.com/v2/me')
  assert.equal(calledOpts.method, 'GET')
  assert.equal(calledOpts.headers.Authorization, 'Bearer pi-access-token-123')
  assert.equal(calledOpts.headers.Accept, 'application/json')
  assert.equal(calledOpts.body, undefined)
  assert.ok(calledOpts.signal, 'expected AbortController signal')
  assert.deepEqual(res.user, { uid: 'pi-uid-real', username: 'RealPioneer' })
})

test('resolvePiMeUrl defaults to Pi Platform /v2/me and honors PI_ME_URL / PI_API_BASE_URL', () => {
  assert.equal(resolvePiMeUrl({}), 'https://api.minepi.com/v2/me')
  assert.equal(resolvePiMeUrl({ PI_ME_URL: 'https://pi.test/v2/me' }), 'https://pi.test/v2/me')
  assert.equal(resolvePiMeUrl({ PI_API_BASE_URL: 'https://pi.test/' }), 'https://pi.test/v2/me')
})

test('verifyPiPlatformMe rejects invalid token (401) and missing token (400)', async () => {
  const empty = await verifyPiPlatformMe('', async () => { throw new Error('should not fetch') })
  assert.equal(empty.ok, false)
  assert.equal(empty.status, 400)

  const bad = await verifyPiPlatformMe('bad-tok', async () => jsonResp({ error: 'unauthorized' }, 401))
  assert.equal(bad.ok, false)
  assert.equal(bad.status, 401)
})

test('verifyPiPlatformMe maps upstream 5xx and network failure without leaking details', async () => {
  const upstream = await verifyPiPlatformMe('tok', async () => jsonResp({ error: 'boom' }, 500))
  assert.equal(upstream.ok, false)
  assert.equal(upstream.status, 502)

  const down = await verifyPiPlatformMe('tok', async () => { throw new Error('network down secret-token') })
  assert.equal(down.ok, false)
  assert.equal(down.status, 503)
  assert.equal(String(down.error).includes('secret-token'), false)
})

test('verifyPiPlatformMe fails closed when Pi response is missing uid', async () => {
  const missing = await verifyPiPlatformMe('tok', async () => jsonResp({ username: 'NoUid' }))
  assert.equal(missing.ok, false)
  assert.equal(missing.status, 502)

  const nested = await verifyPiPlatformMe('tok', async () => jsonResp({ user: { uid: 'nested', username: 'Nested' } }))
  assert.equal(nested.ok, false)
})

test('POST /api/auth/pi trusts ONLY Pi /v2/me uid/username and sets SameSite=None; Secure; HttpOnly cookie', async () => {
  let insertedUser = null
  const mockFetch = async (url, opts = {}) => {
    if (url === PI_PLATFORM_ME_URL) {
      assert.equal(opts.method, 'GET')
      assert.equal(opts.headers.Authorization, 'Bearer valid-token')
      return jsonResp({ uid: 'pi-verified-uid', username: 'VerifiedPioneer' })
    }
    if (url.includes('/rest/v1/users?select=*&pi_uid=eq.pi-verified-uid')) {
      return jsonResp([])
    }
    if (url.endsWith('/rest/v1/users') && opts.method === 'POST') {
      insertedUser = JSON.parse(opts.body)
      return jsonResp([{ id: USER_A, ...insertedUser }], 201)
    }
    throw new Error('Unexpected fetch: ' + url)
  }

  const req = new Request('https://pibazaar-j7v.pages.dev/api/auth/pi', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Browser attempts to spoof uid and username — must be ignored!
    body: JSON.stringify({
      accessToken: 'valid-token',
      uid: 'spoofed-uid',
      username: 'SpoofedAdmin',
      role: 'admin',
    }),
  })
  const res = await handleRequest(req, baseEnv(), mockFetch)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(insertedUser.pi_uid, 'pi-verified-uid')
  assert.equal(insertedUser.username, 'VerifiedPioneer')
  assert.equal(insertedUser.role, 'user')
  assert.equal(data.user.piUid, 'pi-verified-uid')
  assert.equal(data.user.username, 'VerifiedPioneer')
  assert.equal(data.isNewUser, true)
  assert.equal(typeof data.token, 'string')

  const cookie = res.headers.get('set-cookie') || ''
  assert.match(cookie, new RegExp('^' + SESSION_COOKIE_NAME + '='))
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /Secure/i)
  assert.match(cookie, /SameSite=None/i)
  assert.match(cookie, /Path=\//i)
})

test('Pi Auth ONLY: /api/auth/login and /api/auth/signup return 404', async () => {
  for (const path of ['/api/auth/login', '/api/auth/signup']) {
    const req = new Request('https://pibazaar-j7v.pages.dev' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'a', password: 'b' }),
    })
    const res = await handleRequest(req, baseEnv(), async () => { throw new Error('no fetch') })
    assert.equal(res.status, 404)
  }
})

test('POST /api/auth/pi returns 401 and sets no session cookie for an invalid Pi token', async () => {
  let dbCalls = 0
  const res = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/pi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'expired-token', uid: 'spoofed-uid', username: 'SpoofedAdmin' }),
    }),
    baseEnv(),
    async (url) => {
      if (String(url) === PI_PLATFORM_ME_URL) return jsonResp({ error: 'unauthorized' }, 401)
      dbCalls++
      return jsonResp([])
    },
  )
  assert.equal(res.status, 401)
  assert.equal(res.headers.get('set-cookie'), null)
  assert.equal(dbCalls, 0)
})

test('POST /api/auth/pi fails closed (no session cookie) when Pi /v2/me omits uid or is unreachable', async () => {
  const missing = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/pi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-token', uid: 'spoofed-uid', username: 'SpoofedAdmin' }),
    }),
    baseEnv(),
    async (url) => {
      if (String(url) === PI_PLATFORM_ME_URL) return jsonResp({ username: 'NoUid' })
      throw new Error('database must not be touched: ' + url)
    },
  )
  assert.equal(missing.status, 502)
  assert.equal(missing.headers.get('set-cookie'), null)

  const down = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/pi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-token' }),
    }),
    baseEnv(),
    async (url) => {
      if (String(url) === PI_PLATFORM_ME_URL) throw new Error('pi unreachable')
      throw new Error('database must not be touched: ' + url)
    },
  )
  assert.equal(down.status, 503)
  assert.equal(down.headers.get('set-cookie'), null)
})

test('POST /api/auth/pi uses env PI_ME_URL override', async () => {
  let called = null
  const res = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/pi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-token' }),
    }),
    baseEnv({ PI_ME_URL: 'https://pi.test/custom/me' }),
    async (url, opts = {}) => {
      if (String(url) === 'https://pi.test/custom/me') {
        called = String(url)
        return jsonResp({ uid: 'pi-verified-uid', username: 'VerifiedPioneer' })
      }
      if (String(url).includes('/rest/v1/users?select=*&pi_uid=eq.pi-verified-uid')) {
        return jsonResp([{ id: USER_A, pi_uid: 'pi-verified-uid', username: 'VerifiedPioneer', role: 'user', is_suspended: false }])
      }
      if (String(url).includes('/rest/v1/users') && opts.method === 'PATCH') {
        return jsonResp([{ id: USER_A, pi_uid: 'pi-verified-uid', username: 'VerifiedPioneer', role: 'user' }])
      }
      throw new Error('Unexpected fetch: ' + url)
    },
  )
  assert.equal(called, 'https://pi.test/custom/me')
  assert.equal(res.status, 200)
})

// ─── 2. HMAC-SHA256 session signing, expiry, and tamper rejection ─────────────

test('HMAC session token signs, verifies, rejects expiry, tampering, and wrong secret', async () => {
  const now = 1_800_000_000_000
  const tok = await signSessionToken(
    { sub: USER_A, piUid: 'pi-1', username: 'PioneerA', role: 'user' },
    SECRET,
    { nowMs: now, ttlSeconds: 300 },
  )

  const ok = await verifySessionToken(tok, SECRET, { nowMs: now + 60_000 })
  assert.equal(ok.sub, USER_A)
  assert.equal(ok.username, 'PioneerA')

  // Expired
  const expired = await verifySessionToken(tok, SECRET, { nowMs: now + 301_000 })
  assert.equal(expired, null)

  // Tampered payload
  const [h, b, s] = tok.split('.')
  const tamperedPayload = Buffer.from(JSON.stringify({ sub: USER_B, role: 'admin', exp: Math.floor(now / 1000) + 9999 }))
    .toString('base64url')
  assert.equal(await verifySessionToken(h + '.' + tamperedPayload + '.' + s, SECRET, { nowMs: now }), null)

  // Tampered signature
  const flippedSig = s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A')
  assert.equal(await verifySessionToken(h + '.' + b + '.' + flippedSig, SECRET, { nowMs: now }), null)

  // Wrong secret
  assert.equal(await verifySessionToken(tok, 'wrong-secret-0123456789abcdef', { nowMs: now }), null)
})

// ─── 3. Auth & ownership guards ───────────────────────────────────────────────

test('Unauthenticated protected endpoints return 401', async () => {
  const env = baseEnv()
  const checks = [
    ['GET', '/api/auth/me'],
    ['POST', '/api/listings'],
    ['GET', '/api/users/me/dashboard'],
    ['GET', '/api/escrow'],
    ['GET', '/api/favorites'],
    ['GET', '/api/notifications'],
  ]
  for (const [method, path] of checks) {
    const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev' + path, { method }), env, async () => {
      throw new Error('should not query DB without auth')
    })
    assert.equal(res.status, 401, method + ' ' + path + ' should be 401')
  }
})

test('Session cookie authenticates /api/auth/me and logout clears cookie', async () => {
  const tok = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const mockFetch = async (url) => {
    if (url.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) {
      return jsonResp([{ id: USER_A, pi_uid: 'pi-a', username: 'Alice', role: 'user', is_verified: true, is_suspended: false }])
    }
    throw new Error('Unexpected: ' + url)
  }

  const meRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/me', {
      headers: { cookie: SESSION_COOKIE_NAME + '=' + encodeURIComponent(tok) },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(meRes.status, 200)
  const me = await meRes.json()
  assert.equal(me.user.id, USER_A)
  assert.equal(me.user.username, 'Alice')

  const outRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/auth/logout', { method: 'POST' }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(outRes.status, 200)
  assert.match(outRes.headers.get('set-cookie') || '', /Max-Age=0/i)
  assert.match(outRes.headers.get('set-cookie') || '', /SameSite=None/i)
})

test('Listing PATCH/DELETE enforces ownership (403 for non-owner, 200 for owner)', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const tokA = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const mockFetch = async (url, opts = {}) => {
    if (url.includes('id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'Bob', is_suspended: false }])
    if (url.includes('id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'Alice', is_suspended: false }])
    if (url.includes('/rest/v1/listings?') && (!opts.method || opts.method === 'GET')) {
      return jsonResp([{ id: LISTING_1, seller_id: USER_A, title: 'Phone', price_in_pi: '10.0000', status: 'active' }])
    }
    if (url.includes('/rest/v1/listings?') && opts.method === 'PATCH') {
      return jsonResp([{ id: LISTING_1, seller_id: USER_A, title: 'Updated Phone', price_in_pi: '12.0000', status: 'active' }])
    }
    throw new Error('Unexpected: ' + url)
  }

  // Non-owner PATCH -> 403
  const resForbidden = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1, {
      method: 'PATCH',
      headers: { authorization: 'Bearer ' + tokB, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Hijack' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(resForbidden.status, 403)

  // Non-owner DELETE -> 403
  const delForbidden = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1, {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + tokB },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(delForbidden.status, 403)

  // Owner PATCH -> 200
  const resOk = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1, {
      method: 'PATCH',
      headers: { authorization: 'Bearer ' + tokA, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Updated Phone', priceInPi: 12 }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(resOk.status, 200)
})

// ─── 4. Fee & money math (0.5 Pi listing fee, 2% platform fee, no float drift) ─

test('Fee & money math matches Terms §4 with zero float drift', () => {
  assert.equal(LISTING_FEE_PI, 0.5)
  assert.equal(PLATFORM_FEE_RATE, 0.02)
  assert.equal(toPiDecimalString(0.5), '0.5000')
  assert.equal(calculatePlatformFeePi(100), 2)
  assert.equal(calculateSellerPayoutPi(100), 98)

  // Classic binary float drift cases (0.1 + 0.2, 19.99 * 0.02, 33.33 * 0.02)
  assert.equal(calculatePlatformFeePi(19.99), 0.3998)
  assert.equal(calculateSellerPayoutPi(19.99), 19.5902)
  assert.equal(toPiDecimalString(calculatePlatformFeePi(19.99) + calculateSellerPayoutPi(19.99)), '19.9900')

  assert.equal(calculatePlatformFeePi(33.33), 0.6666)
  assert.equal(calculateSellerPayoutPi(33.33), 32.6634)
  assert.equal(toPiDecimalString(calculatePlatformFeePi(33.33) + calculateSellerPayoutPi(33.33)), '33.3300')

  assert.equal(calculatePlatformFeePi(0.3), 0.006)
  assert.equal(calculateSellerPayoutPi(0.3), 0.294)
})

// ─── 5. Listing & order/escrow input validation ───────────────────────────────

test('Listing and escrow input validation rejects invalid inputs and accepts valid ones', () => {
  assert.equal(validateListingInput({}).ok, false)
  assert.equal(validateListingInput({ title: 'Item', priceInPi: -5, category: 'Electronics' }).ok, false)
  assert.equal(validateListingInput({ title: 'Item', priceInPi: 0, category: 'Electronics' }).ok, false)
  assert.equal(validateListingInput({ title: 'Item', priceInPi: 10, category: 'Electronics', condition: 'broken' }).ok, false)

  const okListing = validateListingInput({ title: 'Pi Phone', priceInPi: 25.5, category: 'Electronics', condition: 'like_new' })
  assert.equal(okListing.ok, true)
  assert.equal(okListing.data.priceInPi, '25.5000')

  assert.equal(validateEscrowInput({ listingId: 'not-a-uuid' }).ok, false)
  assert.equal(validateEscrowInput({ listingId: LISTING_1, releaseType: 'teleport' }).ok, false)
  assert.equal(validateEscrowInput({ listingId: LISTING_1, releaseType: 'shipping' }).ok, true)
})

test('Escrow creation computes exact 2% fee and blocks self-purchase', async () => {
  const tokA = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  let createdBody = null
  const mockFetch = async (url, opts = {}) => {
    if (url.includes('id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'Alice', is_suspended: false }])
    if (url.includes('id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'Bob', is_suspended: false }])
    if (url.includes('/rest/v1/listings?')) {
      return jsonResp([{ id: LISTING_1, seller_id: USER_A, title: 'Phone', price_in_pi: '19.9900', status: 'active', product_type: 'physical' }])
    }
    if (url.endsWith('/rest/v1/escrow_transactions') && opts.method === 'POST') {
      createdBody = JSON.parse(opts.body)
      return jsonResp([{ id: ESCROW_1, ...createdBody }], 201)
    }
    throw new Error('Unexpected: ' + url)
  }

  // Self-purchase blocked
  const selfRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/escrow', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokA, 'content-type': 'application/json' },
      body: JSON.stringify({ listingId: LISTING_1 }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(selfRes.status, 400)

  // Buyer B creates escrow
  const buyRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/escrow', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokB, 'content-type': 'application/json' },
      body: JSON.stringify({ listingId: LISTING_1 }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(buyRes.status, 201)
  assert.equal(createdBody.amount_pi, '19.9900')
  assert.equal(createdBody.platform_fee_pi, '0.3998')
})

// ─── 6. Pi U2A payment handlers (503 when unconfigured, idempotent when set) ──

test('Pi U2A listing-fee payment returns 503 without PI_API_KEY and is idempotent with it', async () => {
  const tokA = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const userFetch = async (url) => {
    if (url.includes('id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'Alice', is_suspended: false }])
    throw new Error('Unexpected: ' + url)
  }

  const noKeyRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/payments/listing-fee/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokA, 'content-type': 'application/json' },
      body: JSON.stringify({ paymentId: 'pay-1', listingId: LISTING_1 }),
    }),
    baseEnv({ PI_API_KEY: undefined }),
    userFetch,
  )
  assert.equal(noKeyRes.status, 503)

  // Idempotent second call when pi_payment_events already has payment_id
  let piApproveCalls = 0
  const idempFetch = async (url) => {
    if (url.includes('id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'Alice', is_suspended: false }])
    if (url.includes('/rest/v1/listings?')) return jsonResp([{ id: LISTING_1, seller_id: USER_A, status: 'draft' }])
    if (url.includes('/rest/v1/pi_payment_events?')) return jsonResp([{ payment_id: 'pay-1', status: 'approved' }])
    if (url.includes('api.minepi.com')) { piApproveCalls++; return jsonResp({}) }
    throw new Error('Unexpected: ' + url)
  }
  const idempRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/payments/listing-fee/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokA, 'content-type': 'application/json' },
      body: JSON.stringify({ paymentId: 'pay-1', listingId: LISTING_1 }),
    }),
    baseEnv({ PI_API_KEY: 'test-pi-key' }),
    idempFetch,
  )
  assert.equal(idempRes.status, 200)
  const idempJson = await idempRes.json()
  assert.equal(idempJson.idempotent, true)
  assert.equal(piApproveCalls, 0)
})

// ─── 7. CSP & Security headers (no X-Frame-Options, exact connect-src & frame-ancestors) ─

test('API and static responses enforce CSP (connect-src socialchain.app, frame-ancestors) and omit X-Frame-Options', async () => {
  const env = baseEnv()
  const apiRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/healthz'),
    env,
    async () => jsonResp([]),
  )
  const pageRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/'),
    env,
    async () => jsonResp([]),
  )

  for (const res of [apiRes, pageRes]) {
    assert.equal(res.headers.get('x-frame-options'), null)
    const csp = res.headers.get('content-security-policy') || ''
    assert.ok(csp.includes("connect-src 'self' https://socialchain.app"), 'CSP missing exact connect-src')
    assert.ok(csp.includes("frame-ancestors 'self' https://*.pinet.com https://*.minepi.com"), 'CSP missing frame-ancestors')
  }
})

// ─── 8. Marketplace 8 Features Tests ──────────────────────────────────────────

const USER_ADMIN = '55555555-5555-4555-8555-555555555555'
const USER_OUTSIDER = '66666666-6666-4666-8666-666666666666'
const CONV_1 = '77777777-7777-4777-8777-777777777777'
const DISPUTE_1 = '88888888-8888-4888-8888-888888888888'
const SEARCH_1 = '99999999-9999-4999-8999-999999999999'
const makeToken = (sub, role = 'user') => signSessionToken({ sub, piUid: 'pi-' + sub.slice(0, 8), username: 'User_' + sub.slice(0, 4), role }, SECRET)

test('Feature 1: Verified Pioneer badges, escrow review creation, duplicate guard & trust_score recalculation', async () => {
  const tokBuyer = await makeToken(USER_A)
  const tokOutsider = await makeToken(USER_OUTSIDER)
  let savedReview = null
  let patchedUser = null

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) {
      return jsonResp([{ id: USER_A, username: 'BuyerA', role: 'user', is_suspended: false }])
    }
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_OUTSIDER)) {
      return jsonResp([{ id: USER_OUTSIDER, username: 'Outsider', role: 'user', is_suspended: false }])
    }
    if (u.includes('/rest/v1/escrow_transactions?select=*&id=eq.' + ESCROW_1)) {
      return jsonResp([{
        id: ESCROW_1, listing_id: LISTING_1, buyer_id: USER_A, seller_id: USER_B,
        amount_pi: '25.0000', status: 'released',
      }])
    }
    if (u.includes('/rest/v1/reviews?select=id&reviewer_id=eq.' + USER_A)) {
      return jsonResp(savedReview ? [{ id: savedReview.id }] : [])
    }
    if (u.endsWith('/rest/v1/reviews') && method === 'POST') {
      savedReview = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ...JSON.parse(opts.body) }
      return jsonResp([savedReview], 201)
    }
    if (u.includes('/rest/v1/reviews?select=rating&reviewee_id=eq.' + USER_B)) {
      return jsonResp([{ rating: 5 }, { rating: 4 }])
    }
    if (u.includes('/rest/v1/users?id=eq.' + USER_B) && method === 'PATCH') {
      patchedUser = JSON.parse(opts.body)
      return jsonResp([patchedUser])
    }
    if (u.includes('/rest/v1/reviews?select=*&reviewee_id=eq.' + USER_B)) {
      return jsonResp(savedReview ? [savedReview] : [])
    }
    if (u.includes('/rest/v1/users?select=id,username,is_verified,is_kyc_verified,trust_score,review_count&id=eq.' + USER_B)) {
      return jsonResp([{
        id: USER_B, username: 'SellerB', is_verified: true, is_kyc_verified: true,
        trust_score: '4.50', review_count: 2,
      }])
    }
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  // Non-participant blocked (403)
  const denied = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/escrow/' + ESCROW_1 + '/reviews', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokOutsider, 'content-type': 'application/json' },
      body: JSON.stringify({ rating: 5, comment: 'Nice' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(denied.status, 403)

  // Buyer submits valid review -> 201 + trust_score updated to 4.50
  const okRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/escrow/' + ESCROW_1 + '/reviews', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ rating: 5, comment: 'Fast shipping!' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(okRes.status, 201)
  const okData = await okRes.json()
  assert.equal(okData.review.reviewerRole, 'buyer')
  assert.equal(okData.trustScore, 4.5)
  assert.equal(okData.reviewCount, 2)
  assert.equal(patchedUser.trust_score, '4.50')
  assert.equal(patchedUser.review_count, 2)

  // Duplicate review rejected (409)
  const dupRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/escrow/' + ESCROW_1 + '/reviews', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ rating: 5, comment: 'Again' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(dupRes.status, 409)

  // GET /api/users/:id/reviews returns reviews + verified Pioneer badge summary
  const listRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/users/' + USER_B + '/reviews'),
    baseEnv(),
    mockFetch,
  )
  assert.equal(listRes.status, 200)
  const listData = await listRes.json()
  assert.equal(listData.reviews.length, 1)
  assert.equal(listData.summary.verifiedPioneer, true)
  assert.equal(listData.summary.trustScore, 4.5)
})

test('Feature 2: Saved searches CRUD & price-drop history + watchlist notifications on listing PATCH', async () => {
  const tokSeller = await makeToken(USER_A)
  const tokBuyer = await makeToken(USER_B)
  let priceHistoryInserted = null
  let notificationsInserted = null
  let createdSearch = null

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) {
      return jsonResp([{ id: USER_A, username: 'SellerA', role: 'user', is_suspended: false }])
    }
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_B)) {
      return jsonResp([{ id: USER_B, username: 'BuyerB', role: 'user', is_suspended: false }])
    }
    if (u.endsWith('/rest/v1/saved_searches') && method === 'POST') {
      createdSearch = { id: SEARCH_1, ...JSON.parse(opts.body) }
      return jsonResp([createdSearch], 201)
    }
    if (u.includes('/rest/v1/saved_searches?select=*&user_id=eq.' + USER_B)) {
      return jsonResp(createdSearch ? [createdSearch] : [])
    }
    if (u.includes('/rest/v1/saved_searches?select=id,user_id&id=eq.' + SEARCH_1)) {
      return jsonResp(createdSearch ? [{ id: SEARCH_1, user_id: USER_B }] : [])
    }
    if (u.includes('/rest/v1/saved_searches?id=eq.' + SEARCH_1) && method === 'DELETE') {
      createdSearch = null
      return jsonResp([])
    }
    if (u.includes('/rest/v1/listings?select=*&id=eq.' + LISTING_1)) {
      return jsonResp([{
        id: LISTING_1, seller_id: USER_A, title: 'Pi Hardware Node', description: 'Mint condition',
        price_in_pi: '100.0000', category: 'Electronics', status: 'active',
      }])
    }
    if (u.includes('/rest/v1/listings?id=eq.' + LISTING_1) && method === 'PATCH') {
      const body = JSON.parse(opts.body)
      return jsonResp([{
        id: LISTING_1, seller_id: USER_A, title: 'Pi Hardware Node', description: 'Mint condition',
        price_in_pi: body.price_in_pi, category: 'Electronics', status: 'active',
      }])
    }
    if (u.endsWith('/rest/v1/listing_price_history') && method === 'POST') {
      priceHistoryInserted = JSON.parse(opts.body)
      return jsonResp([priceHistoryInserted], 201)
    }
    if (u.includes('/rest/v1/favorites?select=user_id&listing_id=eq.' + LISTING_1)) {
      return jsonResp([{ user_id: USER_B }])
    }
    if (u.includes('/rest/v1/saved_searches?select=id,user_id,query,category,max_price_pi&notify_enabled=eq.true')) {
      return jsonResp([
        { id: SEARCH_1, user_id: USER_OUTSIDER, query: 'hardware', category: 'Electronics', max_price_pi: '80.0000' },
        { id: '99999999-9999-4999-8999-999999999998', user_id: USER_B, query: 'hardware', category: 'Electronics', max_price_pi: '90.0000' },
      ])
    }
    if (u.endsWith('/rest/v1/notifications') && method === 'POST') {
      notificationsInserted = JSON.parse(opts.body)
      return jsonResp(notificationsInserted, 201)
    }
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  // Create saved search
  const postRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/saved-searches', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'hardware', category: 'Electronics', maxPricePi: 90 }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(postRes.status, 201)
  const postJson = await postRes.json()
  assert.equal(postJson.savedSearch.maxPricePi, 90)

  // Seller drops price from 100 -> 75 Pi
  const patchRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1, {
      method: 'PATCH',
      headers: { authorization: 'Bearer ' + tokSeller, 'content-type': 'application/json' },
      body: JSON.stringify({ priceInPi: 75 }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(patchRes.status, 200)
  const patchJson = await patchRes.json()
  assert.equal(patchJson.priceDropped, true)
  assert.equal(patchJson.notificationsSent, 2) // deduplicated USER_B + USER_OUTSIDER
  assert.equal(priceHistoryInserted.old_price_pi, '100.0000')
  assert.equal(priceHistoryInserted.new_price_pi, '75.0000')
  assert.equal(notificationsInserted.length, 2)
  assert.equal(notificationsInserted[0].type, 'price_drop')

  // Delete saved search
  const delRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/saved-searches/' + SEARCH_1, {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + tokBuyer },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(delRes.status, 200)
})

test('Feature 3: Listing view tracking, recently viewed & personalized discovery (signed-in & fallback)', async () => {
  const tokA = await makeToken(USER_A)
  let viewRecorded = null
  let recentlyViewedUpserted = null

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) {
      return jsonResp([{ id: USER_A, username: 'BuyerA', role: 'user', is_suspended: false }])
    }
    if (u.includes('/rest/v1/listings?select=id,status&id=eq.' + LISTING_1)) {
      return jsonResp([{ id: LISTING_1, status: 'active' }])
    }
    if (u.endsWith('/rest/v1/listing_views') && method === 'POST') {
      viewRecorded = JSON.parse(opts.body)
      return jsonResp([viewRecorded], 201)
    }
    if (u.includes('/rest/v1/recently_viewed?on_conflict=user_id,listing_id') && method === 'POST') {
      recentlyViewedUpserted = JSON.parse(opts.body)
      return jsonResp([recentlyViewedUpserted], 201)
    }
    if (u.includes('/rest/v1/recently_viewed?select=listing_id,viewed_at,listings(*)')) {
      return jsonResp([{
        listing_id: LISTING_1,
        viewed_at: '2026-12-19T08:00:00Z',
        listings: { id: LISTING_1, seller_id: USER_B, title: 'Pi Mug', price_in_pi: '5.0000', category: 'Home', status: 'active' },
      }])
    }
    if (u.includes('/rest/v1/favorites?select=listing_id,listings(category)')) {
      return jsonResp([{ listing_id: LISTING_1, listings: { category: 'Electronics' } }])
    }
    if (u.includes('/rest/v1/saved_searches?select=category')) {
      return jsonResp([{ category: 'Electronics' }])
    }
    if (u.includes('/rest/v1/listings?select=*&deleted_at=is.null&status=eq.active')) {
      return jsonResp([
        { id: LISTING_1, seller_id: USER_B, title: 'Pi Mug', price_in_pi: '5.0000', category: 'Home', status: 'active' },
        { id: '33333333-3333-4333-8333-333333333334', seller_id: USER_B, title: 'Pi Node', price_in_pi: '50.0000', category: 'Electronics', status: 'active' },
      ])
    }
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  // Record view while signed in
  const vRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1 + '/view', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokA },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(vRes.status, 200)
  assert.equal(viewRecorded.listing_id, LISTING_1)
  assert.equal(recentlyViewedUpserted.user_id, USER_A)

  // Signed-in personalized discovery ranks Electronics first (favorite=3 + saved_search=2)
  const pRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/discovery/personalized', {
      headers: { authorization: 'Bearer ' + tokA },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(pRes.status, 200)
  const pData = await pRes.json()
  assert.equal(pData.personalized, true)
  assert.equal(pData.topCategories[0], 'Electronics')
  assert.equal(pData.recentlyViewed.length, 1)

  // Signed-out graceful fallback
  const anonRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/discovery/personalized'),
    baseEnv(),
    mockFetch,
  )
  assert.equal(anonRes.status, 200)
  const anonData = await anonRes.json()
  assert.equal(anonData.personalized, false)
  assert.equal(anonData.recentlyViewed.length, 0)
  assert.ok(anonData.categoryRows.length > 0)
})

test('Feature 4: Seller photo delivery proof & buyer confirmation before escrow release', async () => {
  const tokBuyer = await makeToken(USER_A)
  const tokSeller = await makeToken(USER_B)
  let escrowState = {
    id: ESCROW_1, listing_id: LISTING_1, buyer_id: USER_A, seller_id: USER_B,
    amount_pi: '30.0000', platform_fee_pi: '0.6000', status: 'shipped', release_type: 'shipping',
    delivery_proof_urls: [],
  }

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'BuyerA', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'SellerB', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/escrow_transactions?select=*&id=eq.' + ESCROW_1)) return jsonResp([escrowState])
    if (u.includes('/rest/v1/escrow_transactions?id=eq.' + ESCROW_1) && method === 'PATCH') {
      escrowState = { ...escrowState, ...JSON.parse(opts.body) }
      return jsonResp([escrowState])
    }
    if (u.endsWith('/rest/v1/notifications') && method === 'POST') return jsonResp([], 201)
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  // Buyer cannot submit delivery proof (403)
  const buyerProof = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/orders/' + ESCROW_1 + '/delivery-proof', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ proofUrls: ['https://cdn.example.com/proof1.jpg'] }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(buyerProof.status, 403)

  // Seller invalid URL rejected (400)
  const badProof = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/orders/' + ESCROW_1 + '/delivery-proof', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokSeller, 'content-type': 'application/json' },
      body: JSON.stringify({ proofUrls: ['javascript:alert(1)'] }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(badProof.status, 400)

  // Seller submits valid photo proof -> status becomes delivered
  const okProof = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/orders/' + ESCROW_1 + '/delivery-proof', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokSeller, 'content-type': 'application/json' },
      body: JSON.stringify({ proofUrls: ['https://cdn.example.com/proof1.jpg'], note: 'Left at front porch' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(okProof.status, 200)
  const okProofJson = await okProof.json()
  assert.equal(okProofJson.escrow.status, 'delivered')
  assert.deepEqual(okProofJson.escrow.deliveryProofUrls, ['https://cdn.example.com/proof1.jpg'])

  // Buyer confirm with confirmed: false rejected (400)
  const unconfirmed = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/orders/' + ESCROW_1 + '/confirm', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ confirmed: false }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(unconfirmed.status, 400)

  // Buyer confirms -> released with buyerConfirmedAt & releasedAt
  const released = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/orders/' + ESCROW_1 + '/confirm', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ confirmed: true }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(released.status, 200)
  const relJson = await released.json()
  assert.equal(relJson.escrow.status, 'released')
  assert.ok(relJson.escrow.buyerConfirmedAt)
  assert.ok(relJson.escrow.releasedAt)
})

test('Feature 5: Buyer-seller messaging tied to listing/escrow with strict participant-only access & notifications', async () => {
  const tokBuyer = await makeToken(USER_A)
  const tokOutsider = await makeToken(USER_OUTSIDER)
  let notifCreated = null
  const convRow = {
    id: CONV_1, participant_a: USER_A, participant_b: USER_B,
    listing_id: LISTING_1, escrow_id: ESCROW_1, last_message: 'Hi!',
  }

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'BuyerA', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_OUTSIDER)) return jsonResp([{ id: USER_OUTSIDER, username: 'Outsider', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/escrow_transactions?select=id,buyer_id,seller_id,listing_id&id=eq.' + ESCROW_1)) {
      return jsonResp([{ id: ESCROW_1, buyer_id: USER_A, seller_id: USER_B, listing_id: LISTING_1 }])
    }
    if (u.includes('/rest/v1/conversations?select=*&participant_a=eq.')) return jsonResp([])
    if (u.endsWith('/rest/v1/conversations') && method === 'POST') return jsonResp([convRow], 201)
    if (u.includes('/rest/v1/conversations?select=*&id=eq.' + CONV_1)) return jsonResp([convRow])
    if (u.endsWith('/rest/v1/messages') && method === 'POST') {
      return jsonResp([{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', ...JSON.parse(opts.body) }], 201)
    }
    if (u.endsWith('/rest/v1/notifications') && method === 'POST') {
      notifCreated = JSON.parse(opts.body)
      return jsonResp([notifCreated], 201)
    }
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  const postConv = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/conversations', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ recipientId: USER_B, escrowId: ESCROW_1, content: 'When will it ship?' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(postConv.status, 201)
  const convData = await postConv.json()
  assert.equal(convData.conversation.escrowId, ESCROW_1)
  assert.equal(convData.conversation.listingId, LISTING_1)
  assert.equal(notifCreated.type, 'new_message')
  assert.equal(notifCreated.user_id, USER_B)

  // Outsider blocked from reading messages (403)
  const outsiderRead = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/conversations/' + CONV_1 + '/messages', {
      headers: { authorization: 'Bearer ' + tokOutsider },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(outsiderRead.status, 403)
})

test('Feature 6: Shareable listing card returns Pi Fireside text & OG metadata', async () => {
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('/rest/v1/listings?select=*&id=eq.' + LISTING_1)) {
      return jsonResp([{
        id: LISTING_1, seller_id: USER_B, title: 'Vintage Pi Hoodie',
        description: 'Limited edition Pioneer hoodie', price_in_pi: '15.5000',
        category: 'Apparel', status: 'active', images: ['https://cdn.example.com/hoodie.png'],
      }])
    }
    if (u.includes('/rest/v1/users?select=id,username,is_verified,is_kyc_verified&id=eq.' + USER_B)) {
      return jsonResp([{ id: USER_B, username: 'PiMaker', is_verified: true, is_kyc_verified: false }])
    }
    throw new Error('Unexpected: ' + u)
  }

  const res = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/listings/' + LISTING_1 + '/share-card'),
    baseEnv(),
    mockFetch,
  )
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.shareCard.sellerUsername, 'PiMaker')
  assert.equal(data.shareCard.isVerifiedSeller, true)
  assert.equal(data.shareCard.canonicalUrl, 'https://pibazaar-j7v.pages.dev/products/' + LISTING_1)
  assert.ok(data.shareCard.firesideText.includes('#PiFireside'))
  assert.equal(data.shareCard.ogMeta.image, 'https://cdn.example.com/hoodie.png')
})

test('Feature 7: Seller analytics computes views, saves, conversion rate & exact Pi revenue/payout', async () => {
  const tokSeller = await makeToken(USER_B)
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'SellerB', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/listings?select=id,title,category,status,price_in_pi')) {
      return jsonResp([{ id: LISTING_1, title: 'Pi Node', category: 'Electronics', status: 'active', price_in_pi: '12.3450' }])
    }
    if (u.includes('/rest/v1/escrow_transactions?select=id,listing_id,amount_pi,platform_fee_pi,status')) {
      return jsonResp([
        { id: ESCROW_1, listing_id: LISTING_1, amount_pi: '12.3450', status: 'released' },
        { id: '44444444-4444-4444-8444-444444444445', listing_id: LISTING_1, amount_pi: '7.6550', status: 'completed' },
        { id: '44444444-4444-4444-8444-444444444446', listing_id: LISTING_1, amount_pi: '10.0000', status: 'cancelled' },
      ])
    }
    if (u.includes('/rest/v1/listing_views?select=listing_id')) {
      return jsonResp(Array.from({ length: 8 }, () => ({ listing_id: LISTING_1 })))
    }
    if (u.includes('/rest/v1/favorites?select=listing_id')) {
      return jsonResp([{ listing_id: LISTING_1 }, { listing_id: LISTING_1 }, { listing_id: LISTING_1 }])
    }
    throw new Error('Unexpected: ' + u)
  }

  const res = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/seller/analytics', {
      headers: { authorization: 'Bearer ' + tokSeller },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.totalViews, 8)
  assert.equal(data.totalSaves, 3)
  assert.equal(data.totalOrders, 2) // excludes cancelled
  assert.equal(data.completedOrders, 2)
  assert.equal(data.conversionRate, 0.25) // 2 / 8
  assert.equal(data.totalRevenuePi, '20.0000')
  assert.equal(data.platformFeesPi, '0.4000')
  assert.equal(data.netPayoutPi, '19.6000')
  assert.equal(data.listings.length, 1)
})

test('Feature 8: Structured disputes center — open, evidence upload, timeline, and admin-only resolve', async () => {
  const tokBuyer = await makeToken(USER_A)
  const tokAdmin = await makeToken(USER_ADMIN, 'admin')
  let disputeRow = null
  const evidenceRows = []
  const timelineRows = []

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    const method = (opts.method || 'GET').toUpperCase()
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'BuyerA', role: 'user', is_suspended: false }])
    if (u.includes('/rest/v1/users?select=*&id=eq.' + USER_ADMIN)) return jsonResp([{ id: USER_ADMIN, username: 'ModAdmin', role: 'admin', is_suspended: false }])
    if (u.includes('/rest/v1/escrow_transactions?select=*&id=eq.' + ESCROW_1) || u.includes('/rest/v1/escrow_transactions?select=id,buyer_id,seller_id&id=eq.' + ESCROW_1)) {
      return jsonResp([{ id: ESCROW_1, listing_id: LISTING_1, buyer_id: USER_A, seller_id: USER_B, status: 'delivered' }])
    }
    if (u.includes('/rest/v1/escrow_transactions?id=eq.' + ESCROW_1) && method === 'PATCH') return jsonResp([])
    if (u.includes('/rest/v1/disputes?select=id&escrow_id=eq.' + ESCROW_1)) return jsonResp(disputeRow ? [{ id: disputeRow.id }] : [])
    if (u.endsWith('/rest/v1/disputes') && method === 'POST') {
      disputeRow = { id: DISPUTE_1, ...JSON.parse(opts.body) }
      return jsonResp([disputeRow], 201)
    }
    if (u.includes('/rest/v1/disputes?select=*&id=eq.' + DISPUTE_1)) return jsonResp(disputeRow ? [disputeRow] : [])
    if (u.includes('/rest/v1/disputes?id=eq.' + DISPUTE_1) && method === 'PATCH') {
      disputeRow = { ...disputeRow, ...JSON.parse(opts.body) }
      return jsonResp([disputeRow])
    }
    if (u.endsWith('/rest/v1/dispute_evidence') && method === 'POST') {
      const ev = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', ...JSON.parse(opts.body) }
      evidenceRows.push(ev)
      return jsonResp([ev], 201)
    }
    if (u.includes('/rest/v1/dispute_evidence?select=*&dispute_id=eq.' + DISPUTE_1)) return jsonResp(evidenceRows)
    if (u.endsWith('/rest/v1/dispute_timeline_events') && method === 'POST') {
      const ev = { id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd' + timelineRows.length, ...JSON.parse(opts.body) }
      timelineRows.push(ev)
      return jsonResp([ev], 201)
    }
    if (u.includes('/rest/v1/dispute_timeline_events?select=*&dispute_id=eq.' + DISPUTE_1)) return jsonResp(timelineRows)
    if (u.endsWith('/rest/v1/notifications') && method === 'POST') return jsonResp([], 201)
    throw new Error('Unexpected: ' + method + ' ' + u)
  }

  // Open dispute
  const openRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/disputes', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({
        escrowId: ESCROW_1,
        reasonCode: 'damaged_in_transit',
        description: 'Package arrived crushed and item screen is cracked.',
      }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(openRes.status, 201)
  const openJson = await openRes.json()
  assert.equal(openJson.dispute.status, 'open')
  assert.equal(openJson.timeline.length, 1)

  // Upload evidence
  const evRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/disputes/' + DISPUTE_1 + '/evidence', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({
        evidenceType: 'photo',
        fileUrl: 'https://cdn.example.com/damaged-box.jpg',
        caption: 'Crushed corner of shipping box',
      }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(evRes.status, 201)

  // Non-admin resolve blocked (403)
  const nonAdminResolve = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/disputes/' + DISPUTE_1 + '/resolve', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokBuyer, 'content-type': 'application/json' },
      body: JSON.stringify({ resolution: 'resolved_buyer', resolutionNote: 'Refund me' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(nonAdminResolve.status, 403)

  // Admin resolves dispute -> 200
  const adminResolve = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/disputes/' + DISPUTE_1 + '/resolve', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokAdmin, 'content-type': 'application/json' },
      body: JSON.stringify({ resolution: 'resolved_buyer', resolutionNote: 'Photo evidence confirms transit damage; refunded buyer.' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(adminResolve.status, 200)
  const resJson = await adminResolve.json()
  assert.equal(resJson.dispute.status, 'resolved_buyer')

  // GET /api/disputes/:id returns evidence + ordered timeline (3 events)
  const detailRes = await handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/disputes/' + DISPUTE_1, {
      headers: { authorization: 'Bearer ' + tokBuyer },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(detailRes.status, 200)
  const detailJson = await detailRes.json()
  assert.equal(detailJson.evidence.length, 1)
  assert.equal(detailJson.timeline.length, 3)
  assert.deepEqual(
    detailJson.timeline.map((e) => e.eventType),
    ['dispute_opened', 'evidence_submitted', 'dispute_resolved'],
  )
})

// ─── PegPay optional settlement rail ──────────────────────────────────────────

const PIPEG_LIVE_ENV = { PIPEG_API_URL: 'https://pipeg.example.test/', PIPEG_API_KEY: 'sk_live_test_key' }
const PIPEG_PAYMENT_ID = 'pipeg_' + LISTING_1 + '_' + USER_B

function pipegMock(state, calls = []) {
  return async (url, opts = {}) => {
    calls.push({ url, opts })
    if (url.includes('pipeg.example.test')) {
      if (state.pipegDown) return jsonResp({ error: 'unauthorized' }, 401)
      return jsonResp({ products: [] })
    }
    if (url.includes('/rest/v1/users?') && url.includes('id=eq.' + USER_A)) return jsonResp([{ id: USER_A, username: 'Alice', is_suspended: false }])
    if (url.includes('/rest/v1/users?') && url.includes('id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'Bob', is_suspended: false }])
    if (url.includes('/rest/v1/listings?')) {
      return jsonResp([{ id: LISTING_1, seller_id: USER_A, title: 'Phone', price_in_pi: state.price ?? '19.9900', status: 'active', product_type: 'physical' }])
    }
    if (url.includes('/rest/v1/pi_payment_events?') && (!opts.method || opts.method === 'GET')) {
      return jsonResp(state.event ? [state.event] : [])
    }
    if (url.endsWith('/rest/v1/pi_payment_events') && opts.method === 'POST') {
      state.event = { ...JSON.parse(opts.body) }
      return jsonResp([state.event], 201)
    }
    if (url.includes('/rest/v1/pi_payment_events?payment_id=eq.') && opts.method === 'PATCH') {
      state.event = { ...state.event, ...JSON.parse(opts.body) }
      return jsonResp([state.event])
    }
    if (url.includes('/rest/v1/escrow_transactions?') && (!opts.method || opts.method === 'GET')) {
      return jsonResp(state.escrow ? [state.escrow] : [])
    }
    if (url.endsWith('/rest/v1/escrow_transactions') && opts.method === 'POST') {
      state.escrow = { id: ESCROW_1, ...JSON.parse(opts.body) }
      state.escrowCreates = (state.escrowCreates ?? 0) + 1
      return jsonResp([state.escrow], 201)
    }
    if (url.includes('/rest/v1/escrow_transactions?id=eq.') && opts.method === 'PATCH') {
      state.escrow = { ...state.escrow, ...JSON.parse(opts.body) }
      return jsonResp([state.escrow])
    }
    throw new Error('Unexpected: ' + opts.method + ' ' + url)
  }
}

async function pipegCall(path, { token, method = 'GET', body, env = {}, fetchImpl }) {
  return handleRequest(
    new Request('https://pibazaar-j7v.pages.dev/api/payments/pipeg' + path, {
      method,
      headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }),
    baseEnv(env),
    fetchImpl,
  )
}

test('PegPay: mode switches to live only when PIPEG_API_URL and PIPEG_API_KEY are both set', async () => {
  assert.equal(resolvePegPayMode({}), 'simulated')
  assert.equal(resolvePegPayMode({ PIPEG_API_URL: 'https://x' }), 'simulated')
  assert.equal(resolvePegPayMode({ PIPEG_API_KEY: 'k' }), 'simulated')
  assert.equal(resolvePegPayMode(PIPEG_LIVE_ENV), 'live')
  const sim = await (await pipegCall('', { fetchImpl: pipegMock({}) })).json()
  assert.equal(sim.mode, 'simulated')
  const live = await (await pipegCall('', { env: PIPEG_LIVE_ENV, fetchImpl: pipegMock({}) })).json()
  assert.equal(live.mode, 'live')
  assert.equal(live.simulated, false)
})

test('PegPay: quote, initiate, confirm require Pi auth (401 when signed out)', async () => {
  const f = pipegMock({})
  assert.equal((await pipegCall('/quote?listingId=' + LISTING_1, { fetchImpl: f })).status, 401)
  assert.equal((await pipegCall('/initiate', { method: 'POST', body: { listingId: LISTING_1 }, fetchImpl: f })).status, 401)
  assert.equal((await pipegCall('/confirm', { method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: f })).status, 401)
})

test('PegPay: quote returns exact Terms §4 breakdown with zero float drift', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const q = await (await pipegCall('/quote?listingId=' + LISTING_1, { token: tokB, fetchImpl: pipegMock({ price: '19.9900' }) })).json()
  assert.equal(q.mode, 'simulated')
  assert.equal(q.paymentId, PIPEG_PAYMENT_ID)
  assert.equal(q.breakdown.itemPricePi, '19.9900')
  assert.equal(q.breakdown.buyerFeePi, '0.0000')
  assert.equal(q.breakdown.buyerTotalPi, '19.9900')
  assert.equal(q.breakdown.platformFeePi, '0.3998')
  assert.equal(q.breakdown.sellerPayoutPi, '19.5902')
  assert.equal(q.breakdown.listingFeePi, '0.5000')

  const tiny = buildPegPayBreakdown(0.1 + 0.2) // 0.30000000000000004 -> 0.3000
  assert.equal(tiny.buyerTotalPi, '0.3000')
  const odd = buildPegPayBreakdown('0.0025') // 2% = 0.00005 -> rounds half-up to 0.0001
  assert.equal(odd.platformFeePi, '0.0001')
  assert.equal(odd.sellerPayoutPi, '0.0024')
  for (let i = 1; i <= 500; i++) {
    const b = buildPegPayBreakdown(i * 0.0001 * 7.77)
    const units = (s) => Math.round(Number(s) * 10000)
    assert.equal(units(b.platformFeePi) + units(b.sellerPayoutPi), units(b.buyerTotalPi))
  }
})

test('PegPay: simulated initiate creates one pending escrow and is idempotent on retry', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const state = {}
  const calls = []
  const f = pipegMock(state, calls)
  const first = await pipegCall('/initiate', { token: tokB, method: 'POST', body: { listingId: LISTING_1 }, fetchImpl: f })
  assert.equal(first.status, 201)
  const j1 = await first.json()
  assert.equal(j1.mode, 'simulated')
  assert.equal(j1.idempotent, false)
  assert.equal(j1.payment.paymentId, PIPEG_PAYMENT_ID)
  assert.equal(j1.payment.status, 'initiated')
  assert.equal(j1.payment.amountPi, '19.9900')
  assert.equal(state.escrow.status, 'pending')
  assert.equal(state.escrow.amount_pi, '19.9900')
  assert.equal(state.escrow.platform_fee_pi, '0.3998')
  assert.equal(state.event.kind, 'pipeg_checkout')

  const second = await pipegCall('/initiate', { token: tokB, method: 'POST', body: { listingId: LISTING_1 }, fetchImpl: f })
  assert.equal(second.status, 200)
  const j2 = await second.json()
  assert.equal(j2.idempotent, true)
  assert.equal(j2.payment.paymentId, PIPEG_PAYMENT_ID)
  assert.equal(state.escrowCreates, 1)
  assert.equal(calls.filter((c) => c.url.includes('pipeg.example.test')).length, 0)
})

test('PegPay: initiate blocks self-purchase and invalid listing ids', async () => {
  const tokA = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  assert.equal((await pipegCall('/initiate', { token: tokA, method: 'POST', body: { listingId: LISTING_1 }, fetchImpl: pipegMock({}) })).status, 400)
  assert.equal((await pipegCall('/quote?listingId=nope', { token: tokB, fetchImpl: pipegMock({}) })).status, 400)
})

test('PegPay: simulated confirm funds escrow, records ledger event, and is idempotent', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const tokA = await signSessionToken({ sub: USER_A, piUid: 'pi-a', username: 'Alice', role: 'user' }, SECRET)
  const state = {}
  const f = pipegMock(state, [])
  await pipegCall('/initiate', { token: tokB, method: 'POST', body: { listingId: LISTING_1 }, fetchImpl: f })

  // Another user cannot confirm someone else's payment
  assert.equal((await pipegCall('/confirm', { token: tokA, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: f })).status, 404)

  const c = await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: f })
  assert.equal(c.status, 200)
  const cj = await c.json()
  assert.equal(cj.idempotent, false)
  assert.equal(cj.payment.status, 'completed')
  assert.equal(cj.escrow.status, 'funded')
  assert.equal(state.escrow.pi_payment_id, PIPEG_PAYMENT_ID)
  assert.equal(state.event.status, 'completed')

  const again = await (await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: f })).json()
  assert.equal(again.idempotent, true)
  assert.equal(again.payment.status, 'completed')
})

test('PegPay: confirm rejects amount mismatch and unknown payment ids', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const state = {
    event: { payment_id: PIPEG_PAYMENT_ID, kind: 'pipeg_checkout', status: 'initiated', amount_pi: '19.9900', listing_id: LISTING_1, escrow_id: ESCROW_1, user_id: USER_B },
    escrow: { id: ESCROW_1, buyer_id: USER_B, seller_id: USER_A, amount_pi: '25.0000', status: 'pending' },
  }
  assert.equal((await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: pipegMock(state) })).status, 409)
  assert.equal((await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: 'pipeg_bad' }, fetchImpl: pipegMock({}) })).status, 400)
  assert.equal((await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, fetchImpl: pipegMock({}) })).status, 404)
})

test('PegPay: live mode authenticates to PegPay, requires txid on confirm, and surfaces PegPay outages', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const state = {}
  const calls = []
  const f = pipegMock(state, calls)
  const q = await (await pipegCall('/quote?listingId=' + LISTING_1, { token: tokB, env: PIPEG_LIVE_ENV, fetchImpl: f })).json()
  assert.equal(q.mode, 'live')
  assert.equal(q.breakdown.buyerTotalPi, '19.9900') // never re-priced by a USD quote
  const liveCalls = calls.filter((c) => c.url.includes('pipeg.example.test'))
  assert.equal(liveCalls.length, 1)
  assert.equal(liveCalls[0].url, 'https://pipeg.example.test/v1/catalog')
  assert.equal(liveCalls[0].opts.headers.authorization, 'Bearer sk_live_test_key')

  const init = await pipegCall('/initiate', { token: tokB, method: 'POST', body: { listingId: LISTING_1 }, env: PIPEG_LIVE_ENV, fetchImpl: f })
  assert.equal(init.status, 201)

  const noTx = await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID }, env: PIPEG_LIVE_ENV, fetchImpl: f })
  assert.equal(noTx.status, 400)
  assert.equal(state.escrow.status, 'pending')

  const ok = await (await pipegCall('/confirm', { token: tokB, method: 'POST', body: { paymentId: PIPEG_PAYMENT_ID, txid: 'abc123' }, env: PIPEG_LIVE_ENV, fetchImpl: f })).json()
  assert.equal(ok.mode, 'live')
  assert.equal(ok.payment.status, 'completed')
  assert.equal(ok.payment.txid, 'abc123')
  assert.equal(ok.escrow.status, 'funded')

  const down = await pipegCall('/quote?listingId=' + LISTING_1, { token: tokB, env: PIPEG_LIVE_ENV, fetchImpl: pipegMock({ pipegDown: true }) })
  assert.equal(down.status, 502)
})


// ─── Support & Feedback Hub (PegPay Cycle 3 parity) ──────────────────────────

const SUPPORT_PUBLIC_ID = '55555555-5555-4555-8555-555555555551'
const SUPPORT_PRIVATE_ID = '55555555-5555-4555-8555-555555555552'
const COMMENT_1 = '66666666-6666-4666-8666-666666666661'
const ADDON_ORDER_1 = '77777777-7777-4777-8777-777777777771'

async function cookieFor(userId, username = 'PioneerA') {
  const tok = await signSessionToken({ sub: userId, piUid: 'pi-' + userId, username }, SECRET)
  return SESSION_COOKIE_NAME + '=' + tok
}

function makeUserRow(id, username = 'PioneerA') {
  return {
    id,
    pi_uid: 'pi-' + id,
    username,
    is_suspended: false,
    is_verified_seller: true,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-20T00:00:00.000Z',
  }
}

test('Support Hub: GET /api/support/items lists public items and scopes private tickets to owner', async () => {
  const seenUrls = []
  const mockFetch = async (url) => {
    const u = String(url)
    seenUrls.push(u)
    if (u.includes('/rest/v1/users?')) return jsonResp([makeUserRow(USER_A)])
    if (u.includes('/rest/v1/support_items?')) {
      return jsonResp([
        {
          id: SUPPORT_PUBLIC_ID,
          user_id: USER_A,
          kind: 'feature',
          visibility: 'public',
          title: 'Add Nassau pickup filter',
          description: 'Filter listings by island pickup zone',
          category: 'discovery',
          status: 'open',
          upvote_count: 4,
          admin_note: null,
          triaged_at: null,
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ])
    }
    if (u.includes('/rest/v1/support_upvotes?')) return jsonResp([])
    return jsonResp([])
  }

  // Public anonymous listing
  const pubRes = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items?kind=feature'),
    baseEnv(),
    mockFetch,
  )
  assert.equal(pubRes.status, 200)
  const pubData = await pubRes.json()
  assert.equal(pubData.items.length, 1)
  assert.equal(pubData.items[0].title, 'Add Nassau pickup filter')
  assert.ok(seenUrls.some((u) => u.includes('visibility=eq.public')))

  // Private scope requires auth
  const anonPriv = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items?scope=mine&visibility=private'),
    baseEnv(),
    mockFetch,
  )
  assert.equal(anonPriv.status, 401)

  // Signed-in owner private scope filters strictly by user_id
  const cookieA = await cookieFor(USER_A)
  const mineRes = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items?scope=mine&visibility=private', {
      headers: { cookie: cookieA },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(mineRes.status, 200)
  assert.ok(seenUrls.some((u) => u.includes('user_id=eq.' + USER_A) && u.includes('visibility=eq.private')))
})

test('Support Hub: POST /api/support/items validates input and creates item for signed-in user', async () => {
  const cookieA = await cookieFor(USER_A)
  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?')) return jsonResp([makeUserRow(USER_A)])
    if (u.includes('/rest/v1/support_items') && opts.method === 'POST') {
      const body = JSON.parse(opts.body)
      return jsonResp([{ id: SUPPORT_PRIVATE_ID, ...body }], 201)
    }
    return jsonResp([])
  }

  // Signed out rejected
  const unauth = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'bug', title: 'Short', description: 'Valid description here' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(unauth.status, 401)

  // Invalid title rejected
  const bad = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ kind: 'ticket', title: 'Hi', description: 'Escrow question details' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(bad.status, 400)

  // Valid ticket defaults to visibility=private
  const ok = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ kind: 'ticket', title: 'Escrow payout help', description: 'Need help confirming delivery proof' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(ok.status, 201)
  const data = await ok.json()
  assert.equal(data.item.kind, 'ticket')
  assert.equal(data.item.visibility, 'private')
})

test('Support Hub: private ticket enforces strict 403 ownership guard for non-owners on read, upvote, and comment', async () => {
  const cookieA = await cookieFor(USER_A, 'OwnerA')
  const cookieB = await cookieFor(USER_B, 'OtherB')
  const privateTicket = {
    id: SUPPORT_PRIVATE_ID,
    user_id: USER_A,
    kind: 'ticket',
    visibility: 'private',
    title: 'Private billing issue',
    description: 'Order #42 details',
    category: 'escrow',
    status: 'open',
    upvote_count: 0,
    admin_note: null,
    triaged_at: null,
    created_at: '2026-12-24T00:00:00.000Z',
    updated_at: '2026-12-24T00:00:00.000Z',
  }

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?') && u.includes(USER_A)) return jsonResp([makeUserRow(USER_A, 'OwnerA')])
    if (u.includes('/rest/v1/users?') && u.includes(USER_B)) return jsonResp([makeUserRow(USER_B, 'OtherB')])
    if (u.includes('/rest/v1/support_items?')) return jsonResp([privateTicket])
    if (u.includes('/rest/v1/support_comments') && opts.method === 'POST') {
      const b = JSON.parse(opts.body)
      return jsonResp([{ id: COMMENT_1, ...b }], 201)
    }
    return jsonResp([])
  }

  // Anonymous GET -> 403
  const anonGet = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID),
    baseEnv(),
    mockFetch,
  )
  assert.equal(anonGet.status, 403)

  // Non-owner USER_B GET -> 403
  const otherGet = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID, { headers: { cookie: cookieB } }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(otherGet.status, 403)

  // Non-owner USER_B upvote -> 403
  const otherUp = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID + '/upvote', {
      method: 'POST',
      headers: { cookie: cookieB },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(otherUp.status, 403)

  // Non-owner USER_B comment -> 403
  const otherComment = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID + '/comments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieB },
      body: JSON.stringify({ body: 'Snooping' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(otherComment.status, 403)

  // Owner USER_A GET -> 200
  const ownerGet = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID, { headers: { cookie: cookieA } }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(ownerGet.status, 200)
  const ownerData = await ownerGet.json()
  assert.equal(ownerData.item.id, SUPPORT_PRIVATE_ID)

  // Owner USER_A comment -> 201
  const ownerComment = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PRIVATE_ID + '/comments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ body: 'Attached delivery photo' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(ownerComment.status, 201)
})

test('Support Hub: upvote toggles cleanly on public items', async () => {
  const cookieA = await cookieFor(USER_A)
  let upvoted = false
  let count = 2

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?')) return jsonResp([makeUserRow(USER_A)])
    if (u.includes('/rest/v1/support_items?') && (!opts.method || opts.method === 'GET')) {
      return jsonResp([{
        id: SUPPORT_PUBLIC_ID,
        user_id: USER_B,
        kind: 'feature',
        visibility: 'public',
        title: 'Dark mode toggle',
        description: 'Optional night palette',
        category: 'ui',
        status: 'open',
        upvote_count: count,
        created_at: '2026-12-24T00:00:00.000Z',
        updated_at: '2026-12-24T00:00:00.000Z',
      }])
    }
    if (u.includes('/rest/v1/support_upvotes?') && (!opts.method || opts.method === 'GET')) {
      return jsonResp(upvoted ? [{ id: 'u1' }] : [])
    }
    if (u.includes('/rest/v1/support_upvotes') && opts.method === 'POST') {
      upvoted = true
      return jsonResp([{ id: 'u1' }], 201)
    }
    if (u.includes('/rest/v1/support_upvotes?') && opts.method === 'DELETE') {
      upvoted = false
      return jsonResp([], 200)
    }
    if (u.includes('/rest/v1/support_items?') && opts.method === 'PATCH') {
      const b = JSON.parse(opts.body)
      count = b.upvote_count
      return jsonResp([{ id: SUPPORT_PUBLIC_ID, upvote_count: count }])
    }
    return jsonResp([])
  }

  const up1 = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PUBLIC_ID + '/upvote', {
      method: 'POST',
      headers: { cookie: cookieA },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(up1.status, 200)
  assert.deepEqual(await up1.json(), { upvoted: true, upvoteCount: 3 })

  const up2 = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PUBLIC_ID + '/upvote', {
      method: 'POST',
      headers: { cookie: cookieA },
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(up2.status, 200)
  assert.deepEqual(await up2.json(), { upvoted: false, upvoteCount: 2 })
})

test('Support Hub: admin triage fails closed (503 when unset, 403 on bad token, 200 on valid token)', async () => {
  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/support_items?') && opts.method === 'PATCH') {
      const b = JSON.parse(opts.body)
      return jsonResp([{
        id: SUPPORT_PUBLIC_ID,
        user_id: USER_A,
        kind: 'bug',
        visibility: 'public',
        title: 'Bug report',
        description: 'Details',
        category: 'general',
        status: b.status,
        upvote_count: 1,
        admin_note: b.admin_note,
        triaged_at: b.triaged_at,
        created_at: '2026-12-24T00:00:00.000Z',
        updated_at: b.updated_at,
      }])
    }
    return jsonResp([])
  }

  // 1. Unset SUPPORT_ADMIN_TOKEN -> 503 fail closed
  const r503 = await handleRequest(
    new Request('https://bazaarnet.app/api/support/admin/items/' + SUPPORT_PUBLIC_ID, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-support-admin-token': 'anything' },
      body: JSON.stringify({ status: 'triaged', adminNote: 'Looking into it' }),
    }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(r503.status, 503)

  // 2. Wrong token -> 403
  const r403 = await handleRequest(
    new Request('https://bazaarnet.app/api/support/admin/items/' + SUPPORT_PUBLIC_ID, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-support-admin-token': 'wrong-token' },
      body: JSON.stringify({ status: 'triaged' }),
    }),
    baseEnv({ SUPPORT_ADMIN_TOKEN: 'super-secret-admin-token-xyz' }),
    mockFetch,
  )
  assert.equal(r403.status, 403)

  // 3. Valid token -> 200
  const r200 = await handleRequest(
    new Request('https://bazaarnet.app/api/support/admin/items/' + SUPPORT_PUBLIC_ID, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-support-admin-token': 'super-secret-admin-token-xyz' },
      body: JSON.stringify({ status: 'in_progress', adminNote: 'Scheduled for next release' }),
    }),
    baseEnv({ SUPPORT_ADMIN_TOKEN: 'super-secret-admin-token-xyz' }),
    mockFetch,
  )
  assert.equal(r200.status, 200)
  const data = await r200.json()
  assert.equal(data.item.status, 'in_progress')
  assert.equal(data.item.adminNote, 'Scheduled for next release')
  assert.ok(data.item.triagedAt)
})

// ─── Non-Custodial Seller / Listing Add-Ons ──────────────────────────────────

test('Seller Add-ons: public catalog returns exact Pi prices and non-custodial flag', async () => {
  const res = await handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons/catalog'),
    baseEnv(),
  )
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.nonCustodial, true)
  assert.equal(data.currency, 'PI')
  assert.equal(data.addons.length, 2)
  assert.equal(data.addons[0].code, 'featured_boost_7d')
  assert.equal(data.addons[0].amountPi, '1.0000')
  assert.equal(data.addons[1].code, 'pro_seller_monthly')
  assert.equal(data.addons[1].amountPi, '5.0000')
})

test('Seller Add-ons: purchase validates listing ownership, uses exact Pi math, and is idempotent', async () => {
  // PegPay unreachable here: recorded amount falls back to the base catalog Pi price.
  const __restorePegPay = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('pegpay offline in test') }
  resetPegPayPublicRateCache()
  try {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const cookieB = await cookieFor(USER_B, 'OtherB')
  const storedOrders = new Map()

  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?') && u.includes(USER_A)) return jsonResp([makeUserRow(USER_A, 'SellerA')])
    if (u.includes('/rest/v1/users?') && u.includes(USER_B)) return jsonResp([makeUserRow(USER_B, 'OtherB')])
    if (u.includes('/rest/v1/listings?')) {
      return jsonResp([{ id: LISTING_1, seller_id: USER_A, status: 'active' }])
    }
    if (u.includes('/rest/v1/seller_addon_orders?') && (!opts.method || opts.method === 'GET')) {
      if (u.includes('payment_id=eq.')) {
        const pid = decodeURIComponent(u.split('payment_id=eq.')[1].split('&')[0])
        return jsonResp(storedOrders.has(pid) ? [storedOrders.get(pid)] : [])
      }
      return jsonResp([...storedOrders.values()].filter((o) => u.includes(o.seller_id)))
    }
    if (u.includes('/rest/v1/seller_addon_orders') && opts.method === 'POST') {
      const b = JSON.parse(opts.body)
      const row = { id: ADDON_ORDER_1, ...b }
      storedOrders.set(b.payment_id, row)
      return jsonResp([row], 201)
    }
    return jsonResp([])
  }

  // Non-owner cannot boost USER_A's listing -> 403
  const forbidden = await handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieB },
      body: JSON.stringify({ addonCode: 'featured_boost_7d', listingId: LISTING_1 }),
    }),
    baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' }),
    mockFetch,
  )
  assert.equal(forbidden.status, 403)

  // Owner boosts own listing with explicit paymentId -> 201
  const created = await handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ addonCode: 'featured_boost_7d', listingId: LISTING_1, paymentId: 'pay-boost-001' }),
    }),
    baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' }),
    mockFetch,
  )
  assert.equal(created.status, 201)
  const d1 = await created.json()
  assert.equal(d1.idempotent, false)
  assert.equal(d1.nonCustodial, true)
  assert.equal(d1.simulated, true)
  assert.equal(d1.order.amountPi, '1.0000')
  assert.equal(d1.order.status, 'active')

  // Retry with same paymentId -> 200 idempotent
  const retry = await handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ addonCode: 'featured_boost_7d', listingId: LISTING_1, paymentId: 'pay-boost-001' }),
    }),
    baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' }),
    mockFetch,
  )
  assert.equal(retry.status, 200)
  const d2 = await retry.json()
  assert.equal(d2.idempotent, true)
  assert.equal(d2.order.id, ADDON_ORDER_1)

  // List seller's own add-ons -> returns 1 order
  const listRes = await handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons', { headers: { cookie: cookieA } }),
    baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' }),
    mockFetch,
  )
  assert.equal(listRes.status, 200)
  const listData = await listRes.json()
  assert.equal(listData.orders.length, 1)
  } finally {
    globalThis.fetch = __restorePegPay
  }
})

// ─── Ship Gate: simulated seller add-on activation is opt-in only ────────────

function makeAddonMock(storedOrders, writes) {
  return async (url, opts = {}) => {
    const u = String(url)
    if (u.includes('/rest/v1/users?')) return jsonResp([makeUserRow(USER_A, 'SellerA')])
    if (u.includes('/rest/v1/listings?')) return jsonResp([{ id: LISTING_1, seller_id: USER_A, status: 'active' }])
    if (u.includes('/rest/v1/seller_addon_orders?') && (!opts.method || opts.method === 'GET')) {
      if (u.includes('payment_id=eq.')) {
        const pid = decodeURIComponent(u.split('payment_id=eq.')[1].split('&')[0])
        return jsonResp(storedOrders.has(pid) ? [storedOrders.get(pid)] : [])
      }
      return jsonResp([...storedOrders.values()])
    }
    if (u.includes('/rest/v1/seller_addon_orders') && opts.method === 'POST') {
      const b = JSON.parse(opts.body)
      const row = { id: ADDON_ORDER_1, ...b }
      storedOrders.set(b.payment_id, row)
      writes.push(row)
      return jsonResp([row], 201)
    }
    return jsonResp([])
  }
}

async function purchaseAddon(cookie, body, env, mockFetch) {
  return handleRequest(
    new Request('https://bazaarnet.app/api/seller/addons/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ addonCode: 'featured_boost_7d', listingId: LISTING_1, ...body }),
    }),
    env,
    mockFetch,
  )
}

test('Seller Add-ons Ship Gate: explicit simulated rail returns 403 when ALLOW_SIMULATED_ADDONS is unset or false', async () => {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  for (const flag of [undefined, 'false', 'FALSE', '']) {
    const stored = new Map()
    const writes = []
    const overrides = { PI_API_KEY: 'configured-pi-key' }
    if (flag !== undefined) overrides.ALLOW_SIMULATED_ADDONS = flag
    const res = await purchaseAddon(
      cookieA,
      { paymentRail: 'simulated', paymentId: 'sim-blocked-1' },
      baseEnv(overrides),
      makeAddonMock(stored, writes),
    )
    assert.equal(res.status, 403, 'flag=' + String(flag))
    assert.deepEqual(await res.json(), { error: 'Simulated add-on activation is disabled in production' })
    assert.equal(writes.length, 0)
  }
})

test('Seller Add-ons Ship Gate: pi_u2a without PI_API_KEY fails closed 503 and never activates for free', async () => {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  const res = await purchaseAddon(cookieA, { paymentRail: 'pi_u2a' }, baseEnv(), makeAddonMock(stored, writes))
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'Pi payment rail is not configured yet' })
  assert.equal(writes.length, 0)

  // Default rail (omitted) is pi_u2a and also fails closed
  const resDefault = await purchaseAddon(cookieA, {}, baseEnv({ ALLOW_SIMULATED_ADDONS: 'false' }), makeAddonMock(stored, writes))
  assert.equal(resDefault.status, 503)
  assert.equal(writes.length, 0)
})

test('Seller Add-ons Ship Gate: pipeg without live PegPay env vars fails closed 503 when simulation is not allowed', async () => {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  const res = await purchaseAddon(
    cookieA,
    { paymentRail: 'pipeg' },
    baseEnv({ PIPEG_API_URL: 'https://pipeg.example' }), // key missing => not live
    makeAddonMock(stored, writes),
  )
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'PegPay payment rail is not configured yet' })
  assert.equal(writes.length, 0)
})

test('Seller Add-ons Ship Gate: with ALLOW_SIMULATED_ADDONS=true explicit simulated sandbox purchase succeeds and is idempotent', async () => {
  // PegPay unreachable here: recorded amount falls back to the base catalog Pi price.
  const __restorePegPay = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('pegpay offline in test') }
  resetPegPayPublicRateCache()
  try {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  const env = baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' })
  const mock = makeAddonMock(stored, writes)

  const created = await purchaseAddon(cookieA, { paymentRail: 'simulated', paymentId: 'sim-ok-1' }, env, mock)
  assert.equal(created.status, 201)
  const d1 = await created.json()
  assert.equal(d1.simulated, true)
  assert.equal(d1.order.paymentRail, 'simulated')
  assert.equal(d1.order.amountPi, '1.0000')
  assert.equal(d1.order.status, 'active')

  const retry = await purchaseAddon(cookieA, { paymentRail: 'simulated', paymentId: 'sim-ok-1' }, env, mock)
  assert.equal(retry.status, 200)
  const d2 = await retry.json()
  assert.equal(d2.idempotent, true)
  assert.equal(d2.order.id, d1.order.id)
  assert.equal(writes.length, 1)
  } finally {
    globalThis.fetch = __restorePegPay
  }
})

test('Seller Add-ons Ship Gate: configured live rails create pending (not free-active) orders', async () => {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  const res = await purchaseAddon(
    cookieA,
    { paymentRail: 'pi_u2a', paymentId: 'live-u2a-1' },
    baseEnv({ PI_API_KEY: 'configured-pi-key' }),
    makeAddonMock(stored, writes),
  )
  assert.equal(res.status, 201)
  const d = await res.json()
  assert.equal(d.simulated, false)
  assert.equal(d.order.paymentRail, 'pi_u2a')
  assert.equal(d.order.status, 'pending')
})

// ─── Support Hub read-only anon fallback ────────────────────────────────────

test('Support Hub: public GET /api/support/items works read-only with SUPABASE_ANON_KEY only and stays public-only', async () => {
  const calls = []
  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    calls.push({ u, headers: opts.headers || {} })
    if (u.includes('/rest/v1/support_items?')) {
      // Simulate a misconfigured backend returning a private row too; worker must drop it.
      return jsonResp([
        { id: SUPPORT_PUBLIC_ID, user_id: USER_A, kind: 'feature', visibility: 'public', title: 'Public idea', description: 'Visible to everyone', category: 'general', status: 'open', upvote_count: 2, created_at: '2026-12-24T00:00:00.000Z', updated_at: '2026-12-24T00:00:00.000Z' },
        { id: SUPPORT_PRIVATE_ID, user_id: USER_B, kind: 'ticket', visibility: 'private', title: 'Secret ticket', description: 'Must never leak', category: 'general', status: 'open', upvote_count: 0, created_at: '2026-12-24T00:00:00.000Z', updated_at: '2026-12-24T00:00:00.000Z' },
      ])
    }
    return jsonResp([])
  }
  const env = baseEnv({ SUPABASE_SERVICE_ROLE_KEY: '' })
  const res = await handleRequest(new Request('https://bazaarnet.app/api/support/items'), env, mockFetch)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.items.length, 1)
  assert.equal(data.items[0].visibility, 'public')
  assert.ok(!JSON.stringify(data).includes('Secret ticket'))
  const itemCall = calls.find((c) => c.u.includes('/rest/v1/support_items?'))
  assert.ok(itemCall.u.includes('visibility=eq.public'))
  assert.equal(itemCall.headers.apikey, 'anon-key')

  // Private scope without service role fails closed
  const cookieA = await cookieFor(USER_A)
  const mine = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items?scope=mine', { headers: { cookie: cookieA } }),
    env,
    mockFetch,
  )
  assert.ok(mine.status === 401 || mine.status === 503)
  const mineData = await mine.json()
  assert.ok(!JSON.stringify(mineData).includes('Secret ticket'))
})

test('Support Hub writes and POST /api/auth/pi fail closed when SUPABASE_SERVICE_ROLE_KEY is absent', async () => {
  let writes = 0
  const mockFetch = async (url, opts = {}) => {
    if (opts.method && opts.method !== 'GET') writes++
    return jsonResp([])
  }
  const env = baseEnv({ SUPABASE_SERVICE_ROLE_KEY: '' })
  const cookieA = await cookieFor(USER_A)
  const post = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ kind: 'feature', title: 'New idea title', description: 'Details for the idea' }),
    }),
    env,
    mockFetch,
  )
  assert.ok(post.status === 401 || post.status === 503, 'write status ' + post.status)

  const vote = await handleRequest(
    new Request('https://bazaarnet.app/api/support/items/' + SUPPORT_PUBLIC_ID + '/upvote', { method: 'POST', headers: { cookie: cookieA } }),
    env,
    mockFetch,
  )
  assert.ok(vote.status === 401 || vote.status === 503, 'upvote status ' + vote.status)

  const auth = await handleRequest(
    new Request('https://bazaarnet.app/api/auth/pi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'pi-access-token' }),
    }),
    env,
    async (url) => {
      if (String(url).includes('/v2/me')) return jsonResp({ uid: 'pi-uid', username: 'Pioneer' })
      return jsonResp([])
    },
  )
  assert.equal(auth.status, 503)
  assert.equal(writes, 0)
})

test('CSP script-src does not allow unsafe-inline', async () => {
  const { CSP_HEADER } = await import('./_worker.js')
  const scriptSrc = CSP_HEADER.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src'))
  if (!scriptSrc) throw new Error('script-src missing')
  if (scriptSrc.includes("'unsafe-inline'")) throw new Error('script-src contains unsafe-inline: ' + scriptSrc)
  if (!scriptSrc.includes("'self'") || !scriptSrc.includes('https://sdk.minepi.com')) {
    throw new Error('script-src lost required sources: ' + scriptSrc)
  }
})

// ─── Read-only showcase catalog fallback ──────────────────────────────────────

const SAMPLE_ID = '11111111-1111-4111-8111-111111111102'

function emptySupabaseFetch(calls = []) {
  return async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET' })
    if (String(url).includes('/rest/v1/')) {
      return jsonResp([], 200, { 'content-range': '*/0' })
    }
    throw new Error('Unexpected: ' + url)
  }
}

test('Showcase: GET /api/listings returns labeled samples when Supabase has 0 rows, with filters', async () => {
  const calls = []
  const res = await handleRequest(
    new Request('https://bazaarnet.app/api/listings'),
    baseEnv(),
    emptySupabaseFetch(calls),
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.showcaseFallback, true)
  assert.equal(body.showcase, true)
  assert.ok(body.listings.length >= 6)
  assert.equal(body.total, body.listings.length)
  for (const listing of body.listings) {
    assert.equal(listing.isSample, true)
    assert.equal(listing.is_sample, true)
    assert.equal(listing.showcase, true)
    assert.equal(listing.allowOffers, false)
  }
  const text = JSON.stringify(body)
  assert.equal(text.includes('π'), false)
  assert.equal(text.includes('PiPeg'), false)
  assert.equal(text.includes('pibazaar.app'), false)
  assert.equal(calls.some((c) => c.method !== 'GET'), false, 'showcase fallback must be read-only')

  const cat = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?category=Books'), baseEnv(), emptySupabaseFetch())).json()
  assert.ok(cat.listings.length >= 1)
  assert.ok(cat.listings.every((l) => l.category === 'Books' && l.isSample === true))

  const cond = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?condition=like_new'), baseEnv(), emptySupabaseFetch())).json()
  assert.ok(cond.listings.length >= 1)
  assert.ok(cond.listings.every((l) => l.condition === 'like_new'))

  const search = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?q=bicycle'), baseEnv(), emptySupabaseFetch())).json()
  assert.equal(search.listings.length, 1)
  assert.equal(search.listings[0].title, 'City bicycle')

  const sorted = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sort=price_asc&limit=3'), baseEnv(), emptySupabaseFetch())).json()
  assert.equal(sorted.listings.length, 3)
  assert.ok(sorted.total > 3)
  assert.ok(sorted.listings[0].priceInPi <= sorted.listings[1].priceInPi)
  assert.ok(sorted.listings[1].priceInPi <= sorted.listings[2].priceInPi)
  const page2 = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?sort=price_asc&limit=3&offset=3'), baseEnv(), emptySupabaseFetch())).json()
  assert.notEqual(page2.listings[0].id, sorted.listings[0].id)

  const none = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?q=zzzz-no-match'), baseEnv(), emptySupabaseFetch())).json()
  assert.equal(none.listings.length, 0)
  assert.equal(none.showcaseFallback, true)
})

test('Showcase: GET /api/listings falls back when Supabase is not configured (local preview)', async () => {
  const env = baseEnv({ SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined })
  const res = await handleRequest(new Request('https://bazaarnet.app/api/listings'), env, async () => { throw new Error('no network') })
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.showcaseFallback, true)
  assert.ok(body.listings.length > 0 && body.listings.every((l) => l.isSample === true))
})

test('Showcase: GET /api/listings returns ONLY real Supabase rows when >= 1 real listing exists', async () => {
  const real = { id: LISTING_1, seller_id: USER_A, title: 'Real phone', price_in_pi: '19.9900', status: 'active', product_type: 'physical', category: 'Electronics' }
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('/rest/v1/listings?')) return jsonResp([real], 200, { 'content-range': '0-0/1' })
    if (u.includes('/rest/v1/users?')) return jsonResp([{ id: USER_A, username: 'Alice' }])
    throw new Error('Unexpected: ' + u)
  }
  const body = await (await handleRequest(new Request('https://bazaarnet.app/api/listings'), baseEnv(), mockFetch)).json()
  assert.equal(body.listings.length, 1)
  assert.equal(body.listings[0].id, LISTING_1)
  assert.notEqual(body.listings[0].isSample, true)
  assert.equal(body.showcaseFallback, false)

  // Filtered query with no matches while real listings exist elsewhere: honest empty result, no samples.
  const filteredFetch = async (url) => {
    const u = String(url)
    if (u.includes('/rest/v1/listings?select=id&')) return jsonResp([{ id: LISTING_1 }])
    if (u.includes('/rest/v1/listings?')) return jsonResp([], 200, { 'content-range': '*/0' })
    throw new Error('Unexpected: ' + u)
  }
  const filtered = await (await handleRequest(new Request('https://bazaarnet.app/api/listings?category=Books'), baseEnv(), filteredFetch)).json()
  assert.equal(filtered.listings.length, 0)
  assert.equal(filtered.showcaseFallback, false)
})

test('Showcase: GET /api/listings/:id returns the sample listing for a showcase ID', async () => {
  const res = await handleRequest(new Request('https://bazaarnet.app/api/listings/' + SAMPLE_ID), baseEnv(), emptySupabaseFetch())
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.listing.id, SAMPLE_ID)
  assert.equal(body.listing.isSample, true)
  assert.equal(body.listing.showcase, true)
  assert.ok(body.seller)

  const env = baseEnv({ SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined })
  const local = await handleRequest(new Request('https://bazaarnet.app/api/listings/' + SAMPLE_ID), env, async () => { throw new Error('no network') })
  assert.equal(local.status, 200)

  const view = await handleRequest(new Request('https://bazaarnet.app/api/listings/' + SAMPLE_ID + '/view', { method: 'POST' }), baseEnv(), emptySupabaseFetch())
  assert.equal(view.status, 200)

  const missing = await handleRequest(new Request('https://bazaarnet.app/api/listings/99999999-9999-4999-8999-999999999999'), baseEnv(), emptySupabaseFetch())
  assert.equal(missing.status, 404)
})

test('Showcase: POST /api/orders rejects showcase listing IDs with 400 (no fake transactions)', async () => {
  const tokB = await signSessionToken({ sub: USER_B, piUid: 'pi-b', username: 'Bob', role: 'user' }, SECRET)
  const calls = []
  const mockFetch = async (url, opts = {}) => {
    const u = String(url)
    calls.push({ url: u, method: opts.method || 'GET' })
    if (u.includes('id=eq.' + USER_B)) return jsonResp([{ id: USER_B, username: 'Bob', is_suspended: false }])
    if (u.includes('/rest/v1/')) return jsonResp([])
    throw new Error('Unexpected: ' + u)
  }
  for (const path of ['/api/orders', '/api/escrow']) {
    const res = await handleRequest(
      new Request('https://bazaarnet.app' + path, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + tokB, 'content-type': 'application/json' },
        body: JSON.stringify({ listingId: SAMPLE_ID }),
      }),
      baseEnv(),
      mockFetch,
    )
    assert.equal(res.status, 400)
    assert.deepEqual(await res.json(), { error: 'Sample listings are preview-only and cannot be purchased' })
  }
  assert.equal(calls.some((c) => c.method === 'POST'), false, 'no escrow write for sample listings')

  const fav = await handleRequest(
    new Request('https://bazaarnet.app/api/favorites/' + SAMPLE_ID, { method: 'POST', headers: { authorization: 'Bearer ' + tokB } }),
    baseEnv(),
    mockFetch,
  )
  assert.equal(fav.status, 400)
})


// ─── Wave 1A fail-closed feature flags ──────────────────────────────────────

const FLAG_ADMIN_TOKEN = 'feature-admin-token-0123456789'
const FLAG_ROWS = [
  { key: 'featured_listings', enabled: false, stage: 'wave1', compliance_tier: 1, requires_legal_signoff: false, legal_signoff_ref: null, description: 'Featured listing slots (Tier 1 monetization — paused).', updated_by: 'system', updated_at: '2026-12-25T12:00:00.000Z' },
  { key: 'saved_searches', enabled: false, stage: 'wave1', compliance_tier: 0, requires_legal_signoff: false, legal_signoff_ref: null, description: 'Save mobile filter and category presets.', updated_by: 'system', updated_at: '2026-12-25T12:00:00.000Z' },
  { key: 'seller_response_badge', enabled: false, stage: 'wave1', compliance_tier: 0, requires_legal_signoff: false, legal_signoff_ref: null, description: 'Median seller reply-speed badge.', updated_by: 'system', updated_at: '2026-12-25T12:00:00.000Z' },
]

function flagDb(rows = FLAG_ROWS, opts = {}) {
  const state = rows.map((r) => ({ ...r }))
  const audit = []
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const method = (init.method || 'GET').toUpperCase()
    calls.push({ u, method, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined })
    if (opts.throwOnRead && method === 'GET') throw new Error('db down')
    if (opts.missingTable) return jsonResp({ code: 'PGRST205', message: 'table missing' }, 404)
    if (u.includes('/rest/v1/feature_flag_audit')) {
      if (method === 'POST') {
        if (opts.auditFails) return jsonResp({ error: 'fail' }, 500)
        const row = { id: audit.length + 1, ...JSON.parse(init.body) }
        audit.push(row)
        return jsonResp([row], 201)
      }
      return jsonResp(audit.slice().reverse())
    }
    if (u.includes('/rest/v1/feature_flags')) {
      const m = u.match(/key=eq\.([^&]+)/)
      const key = m ? decodeURIComponent(m[1]) : null
      if (method === 'PATCH') {
        const row = state.find((r) => r.key === key)
        if (!row) return jsonResp([])
        Object.assign(row, JSON.parse(init.body))
        return jsonResp([{ ...row }])
      }
      const out = key ? state.filter((r) => r.key === key) : state
      return jsonResp(out.map((r) => ({ ...r })))
    }
    return jsonResp([])
  }
  return { fetchImpl, state, audit, calls }
}

test('Feature flags: GET /api/features fails closed (degraded, no flags) when DB unconfigured, missing, or erroring', async () => {
  const unconfigured = await handleRequest(new Request('https://bazaarnet.app/api/features'), { ASSETS: baseEnv().ASSETS }, async () => { throw new Error('no db') })
  assert.equal(unconfigured.status, 200)
  assert.equal(unconfigured.headers.get('cache-control'), 'no-store')
  const u = await unconfigured.json()
  assert.deepEqual(u.flags, {})
  assert.equal(u.degraded, true)

  const missing = flagDb(FLAG_ROWS, { missingTable: true })
  const mres = await handleRequest(new Request('https://bazaarnet.app/api/features'), baseEnv(), missing.fetchImpl)
  assert.equal(mres.status, 200)
  const md = await mres.json()
  assert.deepEqual(md.flags, {})
  assert.equal(md.degraded, true)

  const down = flagDb(FLAG_ROWS, { throwOnRead: true })
  const dres = await handleRequest(new Request('https://bazaarnet.app/api/features'), baseEnv(), down.fetchImpl)
  assert.equal(dres.status, 200)
  const dd = await dres.json()
  assert.deepEqual(dd.flags, {})
  assert.equal(dd.degraded, true)
})

test('Feature flags: GET /api/features returns all Wave 1 flags defaulting to false and never exposes Tier 2 or sensitive columns', async () => {
  const db = flagDb([
    ...FLAG_ROWS,
    { key: 'custodial_pi_escrow', enabled: true, stage: 'wave1', compliance_tier: 2, requires_legal_signoff: true, legal_signoff_ref: null, description: 'should never surface', updated_by: 'system', updated_at: '2026-12-25T12:00:00.000Z' },
  ])
  const res = await handleRequest(new Request('https://bazaarnet.app/api/features'), baseEnv({ SUPABASE_SERVICE_ROLE_KEY: '' }), db.fetchImpl)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.degraded, false)
  assert.deepEqual(data.flags, { saved_searches: false, seller_response_badge: false, featured_listings: false })
  assert.equal(Object.prototype.hasOwnProperty.call(data.flags, 'custodial_pi_escrow'), false)
  const text = JSON.stringify(data)
  assert.equal(text.includes('updated_by'), false)
  assert.equal(text.includes('legal_signoff_ref'), false)
  const call = db.calls.find((c) => c.u.includes('/rest/v1/feature_flags'))
  assert.equal(call.headers.apikey, 'anon-key')
})

test('Feature flags: seeded migration defaults every flag OFF and seeds zero Tier 2 rows', async () => {
  const fs = await import('node:fs')
  const sql = fs.readFileSync(new URL('../supabase/004_feature_flags.sql', import.meta.url), 'utf8')
  assert.match(sql, /enabled BOOLEAN NOT NULL DEFAULT FALSE/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  const inserts = [...sql.matchAll(/\('([a-z0-9_]+)',\s*(TRUE|FALSE),\s*'wave1',\s*(\d)/g)]
  assert.equal(inserts.length, 3)
  for (const row of inserts) assert.equal(row[2], 'FALSE')
  assert.deepEqual(inserts.map((r) => r[1]).sort(), ['featured_listings', 'saved_searches', 'seller_response_badge'])
  assert.equal(inserts.some((r) => r[3] === '2'), false)
  assert.equal(/custodial_pi_escrow/.test(sql), false)
  assert.deepEqual(FEATURE_FLAG_KEYS.slice().sort(), ['featured_listings', 'saved_searches', 'seller_response_badge'])
})

test('Feature flags: isFeatureEnabled and requireFeature fail closed for missing, disabled, and DB errors', async () => {
  const db = flagDb()
  assert.equal(await isFeatureEnabled(baseEnv(), 'nonexistent', db.fetchImpl), false)
  assert.equal(await isFeatureEnabled(baseEnv(), 'saved_searches', db.fetchImpl), false)
  const denied = await requireFeature(baseEnv(), 'saved_searches', db.fetchImpl)
  assert.equal(denied.status, 503)
  assert.deepEqual(await denied.json(), { error: 'FEATURE_DISABLED', flag: 'saved_searches' })

  const down = flagDb(FLAG_ROWS, { throwOnRead: true })
  assert.equal(await isFeatureEnabled(baseEnv(), 'saved_searches', down.fetchImpl), false)
  assert.equal(await isFeatureEnabled({}, 'saved_searches', async () => { throw new Error('no') }), false)

  const on = flagDb(FLAG_ROWS.map((r) => r.key === 'saved_searches' ? { ...r, enabled: true } : r))
  assert.equal(await isFeatureEnabled(baseEnv(), 'saved_searches', on.fetchImpl), true)
  assert.equal(await requireFeature(baseEnv(), 'saved_searches', on.fetchImpl), null)

  const tier1On = flagDb(FLAG_ROWS.map((r) => r.key === 'featured_listings' ? { ...r, enabled: true } : r))
  assert.equal(await isFeatureEnabled(baseEnv(), 'featured_listings', tier1On.fetchImpl), false)

  const tier2On = flagDb([{ key: 'saved_searches', enabled: true, compliance_tier: 2, requires_legal_signoff: true, legal_signoff_ref: 'legal-1' }])
  assert.equal(await isFeatureEnabled(baseEnv(), 'saved_searches', tier2On.fetchImpl), false)
})

test('Feature flags: admin endpoints fail closed (503 unset/short token, 401 missing/invalid token, 503 without service role)', async () => {
  const db = flagDb()
  const unset = await handleRequest(new Request('https://bazaarnet.app/api/admin/features'), baseEnv(), db.fetchImpl)
  assert.equal(unset.status, 503)
  assert.deepEqual(await unset.json(), { error: 'ADMIN_UNAVAILABLE' })

  const short = await handleRequest(new Request('https://bazaarnet.app/api/admin/features', { headers: { 'x-admin-token': 'short' } }), baseEnv({ FEATURE_ADMIN_TOKEN: 'short' }), db.fetchImpl)
  assert.equal(short.status, 503)

  const env = baseEnv({ FEATURE_ADMIN_TOKEN: FLAG_ADMIN_TOKEN })
  const missing = await handleRequest(new Request('https://bazaarnet.app/api/admin/features'), env, db.fetchImpl)
  assert.equal(missing.status, 401)
  const bad = await handleRequest(new Request('https://bazaarnet.app/api/admin/features', { headers: { 'x-admin-token': 'wrong-token-wrong-token' } }), env, db.fetchImpl)
  assert.equal(bad.status, 401)

  const patchNoToken = await handleRequest(new Request('https://bazaarnet.app/api/admin/features/saved_searches', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: true }) }), env, db.fetchImpl)
  assert.equal(patchNoToken.status, 401)

  const noService = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features', { headers: { 'x-admin-token': FLAG_ADMIN_TOKEN } }),
    baseEnv({ SUPPORT_ADMIN_TOKEN: FLAG_ADMIN_TOKEN, SUPABASE_SERVICE_ROLE_KEY: '' }),
    db.fetchImpl,
  )
  assert.equal(noService.status, 503)
  assert.equal(db.calls.length, 0)
})

test('Feature flags: admin list and PATCH update a Tier 0 flag, write audit, and reject unknown or invalid keys', async () => {
  const db = flagDb()
  const env = baseEnv({ SUPPORT_ADMIN_TOKEN: FLAG_ADMIN_TOKEN })
  const headers = { 'x-admin-token': FLAG_ADMIN_TOKEN, 'content-type': 'application/json' }

  const list = await handleRequest(new Request('https://bazaarnet.app/api/admin/features', { headers }), env, db.fetchImpl)
  assert.equal(list.status, 200)
  const listed = await list.json()
  assert.equal(listed.flags.length, 3)
  assert.ok(listed.flags.every((f) => f.enabled === false))
  assert.equal(listed.tier1Paused, true)
  assert.ok(Array.isArray(listed.audit))

  const bearer = await handleRequest(new Request('https://bazaarnet.app/api/admin/features', { headers: { authorization: 'Bearer ' + FLAG_ADMIN_TOKEN } }), env, db.fetchImpl)
  assert.equal(bearer.status, 200)

  const patch = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/saved_searches', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true, reason: 'owner flip' }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(patch.status, 200)
  const patched = await patch.json()
  assert.equal(patched.flag.key, 'saved_searches')
  assert.equal(patched.flag.enabled, true)
  assert.equal(patched.flag.updated_by, 'admin')
  assert.equal(db.audit.length, 1)
  assert.equal(db.audit[0].flag_key, 'saved_searches')
  assert.equal(db.audit[0].previous_enabled, false)
  assert.equal(db.audit[0].new_enabled, true)
  assert.equal(db.audit[0].actor, 'admin')

  const pub = await handleRequest(new Request('https://bazaarnet.app/api/features'), env, db.fetchImpl)
  const pubData = await pub.json()
  assert.equal(pubData.flags.saved_searches, true)
  assert.equal(pubData.flags.seller_response_badge, false)

  const unknown = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/not_a_flag', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(unknown.status, 404)

  const invalid = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/BAD-KEY', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(invalid.status, 400)

  const badBody = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/saved_searches', { method: 'PATCH', headers, body: JSON.stringify({ enabled: 'yes' }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(badBody.status, 400)

  const tier1 = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/featured_listings', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(tier1.status, 403)
  assert.equal((await tier1.json()).error, 'MONETIZATION_PAUSED')
  assert.equal(db.state.find((r) => r.key === 'featured_listings').enabled, false)
})

test('Feature flags: Tier 2 enable is COMPLIANCE_LOCKED and audit failure reverts the update', async () => {
  const db = flagDb([
    ...FLAG_ROWS,
    { key: 'custodial_pi_escrow', enabled: false, stage: 'wave1', compliance_tier: 2, requires_legal_signoff: true, legal_signoff_ref: null, description: 'locked', updated_by: 'system', updated_at: '2026-12-25T12:00:00.000Z' },
  ])
  const env = baseEnv({ FEATURE_ADMIN_TOKEN: FLAG_ADMIN_TOKEN })
  const headers = { 'x-admin-token': FLAG_ADMIN_TOKEN, 'content-type': 'application/json' }
  const locked = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/custodial_pi_escrow', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true }) }),
    env,
    db.fetchImpl,
  )
  assert.equal(locked.status, 403)
  assert.equal((await locked.json()).error, 'COMPLIANCE_LOCKED')
  assert.equal(db.state.find((r) => r.key === 'custodial_pi_escrow').enabled, false)

  const failing = flagDb(FLAG_ROWS, { auditFails: true })
  const res = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/seller_response_badge', { method: 'PATCH', headers, body: JSON.stringify({ enabled: true }) }),
    env,
    failing.fetchImpl,
  )
  assert.equal(res.status, 503)
  assert.equal(failing.state.find((r) => r.key === 'seller_response_badge').enabled, false)
})

// ─── Wave 2 gap fixes ────────────────────────────────────────────────────────

function wave2AssetEnv(mode) {
  // mode 'missing404': assets 404 for unknown paths (local harness)
  // mode 'spaFallback': assets answer any missing path with the SPA shell (Cloudflare Pages)
  const shell = '<!DOCTYPE html><html><body><div id="root"></div></body></html>'
  return baseEnv({
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname
        if (p === '/' || p === '/index.html') {
          return new Response(shell, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        if (p === '/favicon.svg') return new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } })
        if (mode === 'spaFallback') return new Response(shell, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } })
      },
    },
  })
}

test('Wave 2: /favicon.ico is served as a real ICO with 200 image/x-icon', async () => {
  for (const mode of ['missing404', 'spaFallback']) {
    const res = await handleRequest(new Request('https://bazaarnet.app/favicon.ico'), wave2AssetEnv(mode))
    assert.equal(res.status, 200, mode)
    assert.match(res.headers.get('content-type') || '', /^image\/x-icon/, mode)
    const bytes = new Uint8Array(await res.arrayBuffer())
    assert.deepEqual([...bytes.slice(0, 4)], [0, 0, 1, 0], 'ICO header')
    const count = bytes[4] | (bytes[5] << 8)
    assert.ok(count >= 2, 'at least 16x16 and 32x32 frames')
    const sizes = []
    for (let i = 0; i < count; i++) sizes.push(bytes[6 + i * 16] || 256)
    assert.ok(sizes.includes(16) && sizes.includes(32), 'frames ' + sizes.join(','))
    assert.equal(res.headers.get('x-frame-options'), null)
  }
  const head = await handleRequest(new Request('https://bazaarnet.app/favicon.ico', { method: 'HEAD' }), wave2AssetEnv('spaFallback'))
  assert.equal(head.status, 200)
  assert.match(head.headers.get('content-type') || '', /^image\/x-icon/)
})

test('Wave 2: known SPA routes return 200 HTML and unknown routes return real 404 HTML', async () => {
  const known = [
    '/', '/browse', '/bulk-upload', '/chat', '/chat/new', '/chat/abc', '/checkout/abc', '/create', '/dashboard',
    '/login', '/map', '/marketplace', '/messages', '/messages/abc', '/notifications', '/orders', '/orders/abc',
    '/products/11111111-1111-4111-8111-111111111101', '/privacy', '/profile', '/settings', '/terms', '/support',
    '/help', '/refund', '/refunds', '/shipping', '/transactions/escrow/abc', '/saved', '/saved-searches',
    '/discovery', '/analytics', '/seller/analytics', '/disputes', '/admin/features', '/browse/',
  ]
  for (const mode of ['missing404', 'spaFallback']) {
    const env = wave2AssetEnv(mode)
    for (const route of known) {
      const res = await handleRequest(new Request('https://bazaarnet.app' + route, { headers: { accept: 'text/html' } }), env)
      assert.equal(res.status, 200, mode + ' ' + route)
      assert.match(res.headers.get('content-type') || '', /text\/html/, mode + ' ' + route)
    }
    for (const route of ['/this-route-does-not-exist-404', '/nope/deeper/path', '/products']) {
      const res = await handleRequest(new Request('https://bazaarnet.app' + route, { headers: { accept: 'text/html' } }), env)
      assert.equal(res.status, 404, mode + ' ' + route)
      assert.match(res.headers.get('content-type') || '', /text\/html/, mode + ' ' + route)
      assert.match(await res.text(), /id="root"/, 'SPA shell still served for branded 404')
      assert.equal(res.headers.get('x-frame-options'), null)
    }
    const svg = await handleRequest(new Request('https://bazaarnet.app/favicon.svg'), env)
    assert.equal(svg.status, 200)
    assert.match(svg.headers.get('content-type') || '', /image\/svg\+xml/)
  }
})

test('Wave 2: security headers include Permissions-Policy, base-uri and form-action, no unsafe-inline scripts', async () => {
  const env = wave2AssetEnv('spaFallback')
  const responses = [
    await handleRequest(new Request('https://bazaarnet.app/'), env),
    await handleRequest(new Request('https://bazaarnet.app/this-route-does-not-exist-404'), env),
    await handleRequest(new Request('https://bazaarnet.app/favicon.ico'), env),
    await handleRequest(new Request('https://bazaarnet.app/api/healthz'), env, async () => jsonResp([])),
  ]
  for (const res of responses) {
    const csp = res.headers.get('content-security-policy') || ''
    assert.ok(csp.includes("base-uri 'self'"), 'base-uri')
    assert.ok(csp.includes("form-action 'self'"), 'form-action')
    assert.ok(csp.includes("connect-src 'self' https://socialchain.app"), 'connect-src')
    const scriptSrc = csp.split(';').map((x) => x.trim()).find((x) => x.startsWith('script-src')) || ''
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), scriptSrc)
    assert.equal(res.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()')
    assert.equal(res.headers.get('x-frame-options'), null)
  }
})

test('Wave 2: feature flag reads use a 30s cache, PATCH invalidates it, degraded reads are not cached', async () => {
  const { clearFeatureFlagCache } = await import('./_worker.js')
  clearFeatureFlagCache()
  const db = flagDb(FLAG_ROWS.map((r) => (r.key === 'saved_searches' ? { ...r, enabled: true } : r)))
  let reads = 0
  const counting = async (url, init) => {
    if (String(url).includes('/rest/v1/feature_flags') && ((init && init.method) || 'GET').toUpperCase() === 'GET') reads++
    return db.fetchImpl(url, init)
  }
  const env = baseEnv({ FEATURE_ADMIN_TOKEN: FLAG_ADMIN_TOKEN })
  assert.equal(await isFeatureEnabled(env, 'saved_searches', counting), true)
  assert.equal(await isFeatureEnabled(env, 'saved_searches', counting), true)
  const pub = await handleRequest(new Request('https://bazaarnet.app/api/features'), env, counting)
  assert.equal((await pub.json()).flags.saved_searches, true)
  assert.equal(reads, 1, 'second and third reads served from cache')

  const patched = await handleRequest(
    new Request('https://bazaarnet.app/api/admin/features/saved_searches', {
      method: 'PATCH',
      headers: { 'x-admin-token': FLAG_ADMIN_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    }),
    env,
    counting,
  )
  assert.equal(patched.status, 200)
  assert.equal(await isFeatureEnabled(env, 'saved_searches', counting), false, 'cache invalidated after PATCH')

  clearFeatureFlagCache()
  let failReads = 0
  const flaky = flagDb(FLAG_ROWS)
  let down = true
  const flakyFetch = async (url, init) => {
    if (String(url).includes('/rest/v1/feature_flags')) failReads++
    if (down) throw new Error('db down')
    return flaky.fetchImpl(url, init)
  }
  const d1 = await handleRequest(new Request('https://bazaarnet.app/api/features'), baseEnv(), flakyFetch)
  assert.equal((await d1.json()).degraded, true)
  down = false
  const d2 = await handleRequest(new Request('https://bazaarnet.app/api/features'), baseEnv(), flakyFetch)
  assert.equal((await d2.json()).degraded, false, 'degraded response was not cached')
  assert.equal(failReads, 2)
})

// ─── Route drift guard (CTO two-way door) ─────────────────────────────────────

test('every static <Route path> in App.tsx is served HTTP 200 (not 404) by the worker', async () => {
  const app = readFileSync(new URL('../../artifacts/pibazaar/src/App.tsx', import.meta.url), 'utf8')
  const declared = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1])
  const staticRoutes = declared.filter((route) => !route.includes(':'))
  assert.ok(staticRoutes.length >= 25, 'expected the static route list, found ' + staticRoutes.length)
  assert.ok(declared.some((route) => route.includes(':')), 'sanity: param routes exist and are skipped')
  for (const mode of ['missing404', 'spaFallback']) {
    const env = wave2AssetEnv(mode)
    for (const route of staticRoutes) {
      const res = await handleRequest(new Request('https://bazaarnet.app' + route), env)
      assert.equal(res.status, 200, mode + ' ' + route + ' returned ' + res.status)
      assert.match(res.headers.get('content-type') || '', /text\/html/, mode + ' ' + route)
    }
  }
})


test('Wave 5: /sitemap.xml is real XML and /manifest.json is BazaarNet JSON', async () => {
  for (const mode of ['missing404', 'spaFallback']) {
    const env = wave2AssetEnv(mode)
    const sitemap = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/sitemap.xml'), env)
    assert.equal(sitemap.status, 200, mode + ' sitemap status')
    assert.match(sitemap.headers.get('content-type') || '', /application\/xml/, mode + ' sitemap type')
    const xml = await sitemap.text()
    assert.ok(xml.startsWith('<?xml'), mode + ' xml declaration')
    assert.ok(xml.includes('<urlset'), mode + ' urlset')
    assert.ok(xml.includes('/browse'), mode + ' browse')
    assert.ok(xml.includes('https://pibazaar-j7v.pages.dev/support'), mode + ' origin')
    assert.ok(!xml.includes('<!DOCTYPE html'), mode + ' not spa shell')

    const manifest = await handleRequest(new Request('https://bazaarnet-app.pages.dev/manifest.json'), env)
    assert.equal(manifest.status, 200, mode + ' manifest status')
    assert.match(manifest.headers.get('content-type') || '', /application\/json/, mode + ' manifest type')
    const raw = await manifest.text()
    const json = JSON.parse(raw)
    assert.equal(json.name, 'BazaarNet')
    assert.equal(json.short_name, 'BazaarNet')
    assert.ok(!raw.includes('Pi Bazaar'), 'no Pi Bazaar')
    assert.ok(!raw.includes('\u03c0'), 'no pi glyph')
    assert.ok(!raw.includes('<!DOCTYPE html'), 'not spa shell')
  }
  const head = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/sitemap.xml', { method: 'HEAD' }), wave2AssetEnv('spaFallback'))
  assert.equal(head.status, 200)
  assert.match(head.headers.get('content-type') || '', /application\/xml/)
})

test('Wave 6: /robots.txt is 200 text/plain and references the sitemap', async () => {
  for (const mode of ['missing404', 'spaFallback']) {
    const env = wave2AssetEnv(mode)
    for (const method of ['GET', 'HEAD']) {
      const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/robots.txt', { method }), env)
      assert.equal(res.status, 200, mode + ' ' + method + ' robots status')
      assert.match(res.headers.get('content-type') || '', /text\/plain/, mode + ' ' + method + ' robots type')
      if (method === 'GET') {
        const body = await res.text()
        assert.ok(body.includes('User-agent: *'), mode + ' user-agent')
        assert.ok(body.includes('Sitemap: https://pibazaar-j7v.pages.dev/sitemap.xml'), mode + ' sitemap line')
        assert.ok(!body.includes('<!DOCTYPE html'), mode + ' not spa shell')
      }
    }
  }
})

test('Wave 7: unknown routes (HTTP 404 shell) send X-Robots-Tag noindex, nofollow; known routes do not', async () => {
  for (const mode of ['missing404', 'spaFallback']) {
    const env = wave2AssetEnv(mode)
    for (const method of ['GET', 'HEAD']) {
      for (const route of ['/nonexistent-xyz', '/nope/deeper/path', '/products']) {
        const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev' + route, { method, headers: { accept: 'text/html' } }), env)
        assert.equal(res.status, 404, mode + ' ' + method + ' ' + route)
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', mode + ' ' + method + ' ' + route + ' x-robots-tag')
      }
      // Wave 8: /products/nonexistent is now a real 404 (see Wave 8 tests below).
      for (const route of ['/', '/browse', '/products/11111111-1111-4111-8111-111111111101']) {
        const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev' + route, { method, headers: { accept: 'text/html' } }), env)
        assert.equal(res.status, 200, mode + ' ' + method + ' ' + route)
        assert.equal(res.headers.get('x-robots-tag'), null, mode + ' ' + method + ' ' + route + ' no x-robots-tag')
      }
    }
  }
})

// ─── Wave 8: missing /products/:id listings are real HTTP 404s ────────────────

test('Wave 8: /products/:id returns 404 + X-Robots-Tag noindex when the listing is missing', async () => {
  const SAMPLE = '/products/11111111-1111-4111-8111-111111111101'
  const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999'
  const EXISTING_UUID = '33333333-3333-4333-8333-333333333333'
  const html = { accept: 'text/html' }
  const showcaseEnv = (mode) => {
    const env = wave2AssetEnv(mode)
    delete env.SUPABASE_URL
    delete env.SUPABASE_ANON_KEY
    delete env.SUPABASE_SERVICE_ROLE_KEY
    return env
  }
  const assertNotFound = async (res, label) => {
    assert.equal(res.status, 404, label + ' status')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', label + ' x-robots-tag')
    assert.match(res.headers.get('content-type') || '', /text\/html/, label + ' html')
  }
  const assertOk = (res, label) => {
    assert.equal(res.status, 200, label + ' status')
    assert.equal(res.headers.get('x-robots-tag'), null, label + ' no x-robots-tag')
  }

  for (const mode of ['missing404', 'spaFallback']) {
    // Showcase-only mode (no Supabase configured)
    const env = showcaseEnv(mode)
    const noDb = async () => { throw new Error('unexpected Supabase call') }
    for (const method of ['GET', 'HEAD']) {
      const missing = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/nonexistent', { method, headers: html }), env, noDb)
      await assertNotFound(missing, mode + ' ' + method + ' nonexistent')
      if (method === 'GET') assert.ok((await missing.text()).includes('id="root"'), mode + ' SPA shell body')
      const foo = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/foo', { method, headers: html }), env, noDb)
      await assertNotFound(foo, mode + ' ' + method + ' foo')
      const sample = await handleRequest(new Request('https://pibazaar-j7v.pages.dev' + SAMPLE, { method, headers: html }), env, noDb)
      assertOk(sample, mode + ' ' + method + ' sample')
      const unknown = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/' + UNKNOWN_UUID, { method, headers: html }), env, noDb)
      await assertNotFound(unknown, mode + ' ' + method + ' unknown uuid showcase-only')
    }

    // Supabase configured: mocked lookups
    const dbEnv = wave2AssetEnv(mode)
    const calls = []
    const mockDb = (rows, status = 200) => async (url) => {
      calls.push(String(url))
      return new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } })
    }
    const empty = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/' + UNKNOWN_UUID, { headers: html }), dbEnv, mockDb([]))
    await assertNotFound(empty, mode + ' mocked empty []')
    assert.ok(calls.some((u) => u.includes('/rest/v1/listings?select=id&id=eq.' + UNKNOWN_UUID + '&limit=1')), mode + ' lightweight existence query')

    const found = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/' + EXISTING_UUID, { headers: html }), dbEnv, mockDb([{ id: EXISTING_UUID }]))
    assertOk(found, mode + ' mocked existing uuid')

    const before = calls.length
    const nonUuid = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/nonexistent', { headers: html }), dbEnv, mockDb([]))
    await assertNotFound(nonUuid, mode + ' non-uuid with db configured')
    assert.equal(calls.length, before, mode + ' non-uuid skips Supabase roundtrip')
    const sampleDb = await handleRequest(new Request('https://pibazaar-j7v.pages.dev' + SAMPLE, { headers: html }), dbEnv, mockDb([]))
    assertOk(sampleDb, mode + ' sample with db configured')
    assert.equal(calls.length, before, mode + ' sample skips Supabase roundtrip')

    const errored = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/' + EXISTING_UUID, { headers: html }), dbEnv, mockDb({ message: 'boom' }, 500))
    assertOk(errored, mode + ' db 500 fails open')
    const thrown = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/products/' + EXISTING_UUID, { headers: html }), dbEnv, async () => { throw new Error('network down') })
    assertOk(thrown, mode + ' db network error fails open')
  }
})

// ─── Public PegPay SDK pricing (service binding + public fallback) ───────────

import {
  getPegPayPublicConfig,
  fetchPegPayPublicRate,
  createPegPayPublicQuote,
  quoteUsdInPi4,
  resetPegPayPublicRateCache,
  SELLER_ADDON_USD_ANCHORS,
} from './_worker.js'

const PEGPAY_RATE = 0.05

function pegpayStub({ rate = PEGPAY_RATE, priceStatus = 200, quotesStatus = 201, hang = false, throwErr = false } = {}) {
  const calls = []
  const impl = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url
    calls.push({ url, method: (init.method || 'GET').toUpperCase(), headers: init.headers || {}, body: init.body })
    if (throwErr) throw new Error('upstream boom sk_live_should_not_leak')
    if (hang) {
      return await new Promise((_, reject) => {
        const sig = init.signal
        if (sig) sig.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })
    }
    if (url.endsWith('/v1/dashboard/price')) {
      return new Response(JSON.stringify({ priceUsd: rate, piUsdRate: rate, isLive: true, source: 'median', fetchedAt: Date.now() }), { status: priceStatus, headers: { 'content-type': 'application/json' } })
    }
    if (url.endsWith('/v1/quotes')) {
      const body = JSON.parse(init.body || '{}')
      return new Response(JSON.stringify({ quoteId: 'q-123', usdAmount: body.usdAmount, piAmount: body.usdAmount / rate, piUsdRate: rate, buffer: 0.02, expiresAt: Date.now() + 90000 }), { status: quotesStatus, headers: { 'content-type': 'application/json' } })
    }
    return new Response('not found', { status: 404 })
  }
  return { impl, calls }
}

async function withGlobalFetch(impl, fn) {
  const original = globalThis.fetch
  globalThis.fetch = impl
  try {
    return await fn()
  } finally {
    globalThis.fetch = original
  }
}

test('PegPay public: quoteUsdInPi4 converts USD to Pi rounded up to 4 decimals', () => {
  assert.equal(quoteUsdInPi4(1, 0.05), '20.0000')
  assert.equal(quoteUsdInPi4(5, 0.05), '100.0000')
  assert.equal(quoteUsdInPi4(1, 0.05727), '17.4612')
  assert.equal(quoteUsdInPi4(50, 0.05727), '873.0575')
})

test('PegPay public: service binding env.PEGPAY serves price + catalog without global fetch (no Error 1042)', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  const globalCalls = []
  const env = baseEnv({ PEGPAY: { fetch: stub.impl } })
  const cfg = getPegPayPublicConfig(env)
  assert.equal(cfg.useBinding, true)
  assert.equal(cfg.transport, 'service-binding')
  await withGlobalFetch(async (u) => { globalCalls.push(String(u)); throw new Error('global fetch must not be used when PEGPAY is bound') }, async () => {
    const price = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/price'), env)
    assert.equal(price.status, 200)
    const pj = await price.json()
    assert.equal(pj.rateSource, 'pegpay')
    assert.equal(pj.transport, 'service-binding')
    assert.equal(pj.piUsdRate, PEGPAY_RATE)

    const cat = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/seller/addons/catalog'), env)
    assert.equal(cat.status, 200)
    const cj = await cat.json()
    assert.equal(cj.quoteProvider, 'pegpay')
    assert.equal(cj.rateSource, 'pegpay')
    assert.equal(cj.addons[0].amountPi, '1.0000')
    assert.equal(cj.addons[0].pricePi, '20.0000')
    assert.equal(cj.addons[0].usdPegged, true)
    assert.equal(cj.addons[1].pricePi, '100.0000')
    assert.equal(cj.currency, 'PI')
    assert.ok(!JSON.stringify(cj).includes('priceUsd'))

    const q = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/quote', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addonCode: 'pro_seller_monthly' }),
    }), env)
    assert.equal(q.status, 200)
    const qj = await q.json()
    assert.equal(qj.piAmount, '100.0000')
    assert.equal(qj.addonCode, 'pro_seller_monthly')
    assert.equal(qj.quoteMethod, 'public-price')
    assert.equal(qj.transport, 'service-binding')
    assert.equal(qj.previewOnly, true)
  })
  assert.equal(globalCalls.length, 0)
  // 30s fresh TTL: catalog + quote reuse the rate fetched by /api/pegpay/price.
  assert.equal(stub.calls.length, 1)
  for (const c of stub.calls) {
    assert.ok(c.url.startsWith('https://pegpay.internal/v1/'), c.url)
    assert.equal(c.headers.Authorization, undefined)
  }
})

test('PegPay public: falls back to public https://pi-gateway-app.pages.dev with no key', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  await withGlobalFetch(stub.impl, async () => {
    const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/price'), baseEnv())
    assert.equal(res.status, 200)
    const j = await res.json()
    assert.equal(j.transport, 'public-fetch')
    assert.equal(j.rateSource, 'pegpay')
  })
  assert.equal(stub.calls[0].url, 'https://pi-gateway-app.pages.dev/v1/dashboard/price')
  assert.equal(stub.calls[0].headers.Authorization, undefined)
})

test('PegPay public: PEGPAY_API_URL / PIPEG_API_URL override and key is sent only when configured; POST /v1/quotes used with key', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  await withGlobalFetch(stub.impl, async () => {
    const res = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/quote', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addonCode: 'featured_boost_7d' }),
    }), baseEnv({ PIPEG_API_URL: 'https://pegpay.example.test/', PEGPAY_API_KEY: 'sk_test_abc' }))
    assert.equal(res.status, 200)
    const j = await res.json()
    assert.equal(j.quoteMethod, 'pegpay-quotes')
    assert.equal(j.quoteId, 'q-123')
    assert.equal(j.piAmount, '20.0000')
    assert.ok(!JSON.stringify(j).includes('sk_test_abc'))
  })
  assert.equal(stub.calls[0].url, 'https://pegpay.example.test/v1/quotes')
  assert.equal(stub.calls[0].method, 'POST')
  assert.equal(stub.calls[0].headers.Authorization, 'Bearer sk_test_abc')

  resetPegPayPublicRateCache()
  const stub2 = pegpayStub({ quotesStatus: 401 })
  await withGlobalFetch(stub2.impl, async () => {
    const q = await createPegPayPublicQuote(2, baseEnv({ PEGPAY_API_URL: 'https://pegpay2.example.test', PIPEG_API_KEY: 'sk_bad' }))
    assert.equal(q.quoteMethod, 'public-price')
    assert.equal(q.piAmount, '40.0000')
  })
  assert.deepEqual(stub2.calls.map((c) => c.url), ['https://pegpay2.example.test/v1/quotes', 'https://pegpay2.example.test/v1/dashboard/price'])
})

test('PegPay public: service binding wins over configured URL', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  const globalCalls = []
  await withGlobalFetch(async (u) => { globalCalls.push(String(u)); return new Response('{}', { status: 500 }) }, async () => {
    const rate = await fetchPegPayPublicRate(baseEnv({ PEGPAY: { fetch: stub.impl }, PEGPAY_API_URL: 'https://pi-gateway-app.pages.dev' }))
    assert.equal(rate.rateSource, 'pegpay')
    assert.equal(rate.transport, 'service-binding')
  })
  assert.equal(globalCalls.length, 0)
})

test('PegPay public: upstream failure degrades gracefully, leaks no secrets, catalog falls back to base Pi price', async () => {
  resetPegPayPublicRateCache()
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args.map(String).join(' '))
  try {
    const stub = pegpayStub({ throwErr: true })
    await withGlobalFetch(stub.impl, async () => {
      const price = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/price'), baseEnv({ PEGPAY_API_KEY: 'sk_live_secret_xyz' }))
      assert.equal(price.status, 503)
      const pj = await price.json()
      assert.equal(pj.rateSource, 'unavailable')
      assert.ok(!JSON.stringify(pj).includes('sk_live'))

      const cat = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/seller/addons/catalog'), baseEnv())
      assert.equal(cat.status, 200)
      const cj = await cat.json()
      assert.equal(cj.addons[0].pricePi, '1.0000')
      assert.equal(cj.addons[0].usdPegged, false)
      assert.equal(cj.addons[1].pricePi, '5.0000')

      const q = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/quote', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usdAmount: 3 }),
      }), baseEnv())
      assert.equal(q.status, 503)
    })
    const bad = pegpayStub({ priceStatus: 502 })
    await withGlobalFetch(bad.impl, async () => {
      const rate = await fetchPegPayPublicRate(baseEnv())
      assert.equal(rate.rateSource, 'unavailable')
    })
  } finally {
    console.warn = originalWarn
  }
  assert.ok(warnings.length > 0)
  assert.ok(warnings.every((w) => !w.includes('sk_') && !w.includes('Bearer')))
})

test('PegPay public: timeout aborts and last-known rate is reused within TTL', async () => {
  resetPegPayPublicRateCache()
  const ok = pegpayStub()
  await withGlobalFetch(ok.impl, async () => {
    const r = await fetchPegPayPublicRate(baseEnv())
    assert.equal(r.rateSource, 'pegpay')
  })
  // Age the cached rate past the 30s fresh TTL (but inside the 15-minute
  // last-known window) so the next call actually reaches PegPay and times out.
  const realNow = Date.now
  const hang = pegpayStub({ hang: true })
  const started = realNow()
  Date.now = () => realNow() + 31_000
  try {
    await withGlobalFetch(hang.impl, async () => {
      const r = await fetchPegPayPublicRate(baseEnv())
      assert.equal(r.rateSource, 'last-known')
      assert.equal(r.piUsdRate, PEGPAY_RATE)
    })
  } finally {
    Date.now = realNow
  }
  assert.equal(hang.calls.length, 1)
  assert.ok(realNow() - started < 9000, 'timeout should abort within ~6s')
})

test('PegPay public: quote validates input', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  await withGlobalFetch(stub.impl, async () => {
    const env = baseEnv()
    const post = (body) => handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body }), env)
    assert.equal((await post('not json')).status, 400)
    assert.equal((await post(JSON.stringify({ usdAmount: -1 }))).status, 400)
    assert.equal((await post(JSON.stringify({ addonCode: 'nope' }))).status, 400)
    const ok = await post(JSON.stringify({ usdAmount: 10 }))
    assert.equal(ok.status, 200)
    assert.equal((await ok.json()).piAmount, '200.0000')
  })
  assert.deepEqual(SELLER_ADDON_USD_ANCHORS, { featured_boost_7d: 1, pro_seller_monthly: 5 })
})

test('PegPay public: pricing endpoints never open the fail-closed add-on purchase gate', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub()
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  const sb = makeAddonMock(stored, writes)
  await withGlobalFetch(stub.impl, async () => {
    const env = baseEnv({ PEGPAY: { fetch: stub.impl }, PEGPAY_API_URL: 'https://pi-gateway-app.pages.dev', PI_API_KEY: '' })
    assert.equal(env.ALLOW_SIMULATED_ADDONS, undefined)
    const cat = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/seller/addons/catalog'), env, sb)
    assert.equal(cat.status, 200)
    const sim = await purchaseAddon(cookieA, { paymentRail: 'simulated', paymentId: 'pegpay-gate-1' }, env, sb)
    assert.equal(sim.status, 403)
    const u2a = await purchaseAddon(cookieA, { paymentRail: 'pi_u2a', paymentId: 'pegpay-gate-2' }, env, sb)
    assert.equal(u2a.status, 503)
    const pp = await purchaseAddon(cookieA, { paymentRail: 'pipeg', paymentId: 'pegpay-gate-3' }, env, sb)
    assert.equal(pp.status, 503)
  })
  assert.equal(writes.length, 0)
})

test('PegPay public: allowed sandbox add-on order records the same live USD-pegged Pi price the catalog shows', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub({ rate: 0.05 })
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const stored = new Map()
  const writes = []
  await withGlobalFetch(stub.impl, async () => {
    const env = baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' })
    const cat = await (await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/seller/addons/catalog'), env)).json()
    const created = await purchaseAddon(cookieA, { paymentRail: 'simulated', paymentId: 'pegpay-amount-1' }, env, makeAddonMock(stored, writes))
    assert.equal(created.status, 201)
    const d = await created.json()
    assert.equal(cat.addons[0].pricePi, '20.0000')
    assert.equal(d.order.amountPi, cat.addons[0].pricePi)
  })
  assert.equal(writes.length, 1)
})


// ─── PegPay hardening: 30s fresh TTL cache + fail-closed live add-on purchase ──

test('PegPay hardening: 30s fresh TTL reuses the cached live rate without calling PegPay again', async () => {
  resetPegPayPublicRateCache()
  const stub = pegpayStub({ rate: 0.05 })
  const env = baseEnv({ PEGPAY: { fetch: stub.impl } })
  await withGlobalFetch(async () => { throw new Error('global fetch must not be used') }, async () => {
    const first = await (await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/price'), env)).json()
    assert.equal(first.rateSource, 'pegpay')
    assert.equal(stub.calls.length, 1)

    const second = await (await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/price'), env)).json()
    const cat = await (await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/seller/addons/catalog'), env)).json()
    const q = await handleRequest(new Request('https://pibazaar-j7v.pages.dev/api/pegpay/quote', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addonCode: 'featured_boost_7d' }),
    }), env)
    assert.equal(q.status, 200)
    const qj = await q.json()
    assert.equal(stub.calls.length, 1, 'burst within 30s must not re-hit PegPay')
    assert.equal(second.piUsdRate, 0.05)
    assert.equal(second.rateSource, 'pegpay')
    assert.equal(second.quotedAt, first.quotedAt)
    assert.equal(cat.addons[0].pricePi, '20.0000')
    assert.equal(qj.piAmount, '20.0000')

    const direct = await fetchPegPayPublicRate(env)
    assert.equal(direct.cached, true)
    assert.equal(stub.calls.length, 1)
  })

  // After the fresh TTL lapses, PegPay is consulted again.
  const realNow = Date.now
  Date.now = () => realNow() + 31_000
  try {
    const later = pegpayStub({ rate: 0.04 })
    const r = await fetchPegPayPublicRate(baseEnv({ PEGPAY: { fetch: later.impl } }))
    assert.equal(later.calls.length, 1)
    assert.equal(r.piUsdRate, 0.04)
    assert.equal(r.rateSource, 'pegpay')
  } finally {
    Date.now = realNow
  }

  // resetPegPayPublicRateCache clears the fresh cache too.
  resetPegPayPublicRateCache()
  const again = pegpayStub({ rate: 0.05 })
  await fetchPegPayPublicRate(baseEnv({ PEGPAY: { fetch: again.impl } }))
  assert.equal(again.calls.length, 1)
  resetPegPayPublicRateCache()
})

test('PegPay hardening: live pi_u2a / pipeg add-on purchase fails closed 503 QUOTE_UNAVAILABLE when no PegPay rate exists', async () => {
  const cookieA = await cookieFor(USER_A, 'SellerA')
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    for (const [rail, overrides] of [
      ['pi_u2a', { PI_API_KEY: 'configured-pi-key' }],
      ['pipeg', { PI_API_KEY: '', PEGPAY_API_URL: 'https://pegpay.example.test', PEGPAY_API_KEY: 'sk_test_live' }],
    ]) {
      resetPegPayPublicRateCache()
      const stored = new Map()
      const writes = []
      const down = pegpayStub({ throwErr: true })
      await withGlobalFetch(down.impl, async () => {
        const env = baseEnv(overrides)
        assert.equal(env.ALLOW_SIMULATED_ADDONS, undefined)
        const res = await purchaseAddon(cookieA, { paymentRail: rail, paymentId: 'quote-down-' + rail }, env, makeAddonMock(stored, writes))
        assert.equal(res.status, 503, rail)
        const j = await res.json()
        assert.equal(j.error, 'QUOTE_UNAVAILABLE', rail)
        assert.equal(j.code, 'QUOTE_UNAVAILABLE', rail)
      })
      assert.equal(writes.length, 0, rail + ' must not record an unpegged order')
    }

    // Live rail with a healthy PegPay rate still records the pegged Pi price.
    resetPegPayPublicRateCache()
    const ok = pegpayStub({ rate: 0.05 })
    const stored = new Map()
    const writes = []
    await withGlobalFetch(ok.impl, async () => {
      const res = await purchaseAddon(cookieA, { paymentRail: 'pi_u2a', paymentId: 'quote-ok-u2a' }, baseEnv({ PI_API_KEY: 'configured-pi-key' }), makeAddonMock(stored, writes))
      assert.equal(res.status, 201)
      const d = await res.json()
      assert.equal(d.simulated, false)
      assert.equal(d.order.amountPi, '20.0000')
    })
    assert.equal(writes.length, 1)

    // Simulated sandbox mode keeps its base-price fallback when PegPay is down.
    resetPegPayPublicRateCache()
    const down2 = pegpayStub({ throwErr: true })
    const stored2 = new Map()
    const writes2 = []
    await withGlobalFetch(down2.impl, async () => {
      const res = await purchaseAddon(cookieA, { paymentRail: 'simulated', paymentId: 'quote-down-sim' }, baseEnv({ ALLOW_SIMULATED_ADDONS: 'true' }), makeAddonMock(stored2, writes2))
      assert.equal(res.status, 201)
      assert.equal((await res.json()).order.amountPi, '1.0000')
    })
    assert.equal(writes2.length, 1)
  } finally {
    console.warn = originalWarn
    resetPegPayPublicRateCache()
  }
})

test('Support Hub: public list is an empty board (not 503) when no database is configured; private stays closed', async () => {
  const env = baseEnv({ SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined })
  let called = 0
  const mockFetch = async () => {
    called++
    return jsonResp([])
  }
  const pub = await handleRequest(new Request('https://bazaarnet.app/api/support/items?kind=feature'), env, mockFetch)
  assert.equal(pub.status, 200)
  const data = await pub.json()
  assert.deepEqual(data.items, [])
  assert.equal(data.boardAvailable, false)
  assert.equal(called, 0)

  const anonMine = await handleRequest(new Request('https://bazaarnet.app/api/support/items?scope=mine&visibility=private'), env, mockFetch)
  assert.equal(anonMine.status, 401)
})

test('Support Hub: configured database reports boardAvailable true, and DB errors still return 503', async () => {
  const okFetch = async (url) => (String(url).includes('/rest/v1/support_items?') ? jsonResp([]) : jsonResp([]))
  const ok = await handleRequest(new Request('https://bazaarnet.app/api/support/items'), baseEnv(), okFetch)
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).boardAvailable, true)

  const failFetch = async (url) =>
    String(url).includes('/rest/v1/support_items?')
      ? new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'content-type': 'application/json' } })
      : jsonResp([])
  const bad = await handleRequest(new Request('https://bazaarnet.app/api/support/items'), baseEnv(), failFetch)
  assert.equal(bad.status, 503)
})
