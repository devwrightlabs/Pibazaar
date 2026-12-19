import test from 'node:test'
import assert from 'node:assert/strict'
import {
  APP_STUDIO_LOGIN_URL,
  LISTING_FEE_PI,
  PLATFORM_FEE_RATE,
  SESSION_COOKIE_NAME,
  calculatePlatformFeePi,
  calculateSellerPayoutPi,
  toPiDecimalString,
  signSessionToken,
  verifySessionToken,
  verifyAppStudioLogin,
  validateListingInput,
  validateEscrowInput,
  handleRequest,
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

// ─── 1. Pi App Studio /pi/auth/v1/login verification ──────────────────────────

test('verifyAppStudioLogin calls App Studio endpoint and returns verified identity', async () => {
  let calledUrl = null
  let calledOpts = null
  const mockFetch = async (url, opts) => {
    calledUrl = url
    calledOpts = opts
    return jsonResp({
      sessionToken: 'appstudio-tok',
      user: { uid: 'pi-uid-real', username: 'RealPioneer' },
    })
  }
  const res = await verifyAppStudioLogin('pi-access-token-123', mockFetch)
  assert.equal(res.ok, true)
  assert.equal(calledUrl, APP_STUDIO_LOGIN_URL)
  assert.equal(calledOpts.method, 'POST')
  assert.deepEqual(JSON.parse(calledOpts.body), { accessToken: 'pi-access-token-123' })
  assert.deepEqual(res.user, { uid: 'pi-uid-real', username: 'RealPioneer' })
})

test('verifyAppStudioLogin rejects invalid token (401) and missing token (400)', async () => {
  const empty = await verifyAppStudioLogin('', async () => { throw new Error('should not fetch') })
  assert.equal(empty.ok, false)
  assert.equal(empty.status, 400)

  const bad = await verifyAppStudioLogin('bad-tok', async () => jsonResp({ error: 'unauthorized' }, 401))
  assert.equal(bad.ok, false)
  assert.equal(bad.status, 401)
})

test('POST /api/auth/pi trusts ONLY App Studio uid/username and sets SameSite=None; Secure; HttpOnly cookie', async () => {
  let insertedUser = null
  const mockFetch = async (url, opts = {}) => {
    if (url === APP_STUDIO_LOGIN_URL) {
      return jsonResp({
        sessionToken: 'appstudio-session',
        user: { uid: 'pi-verified-uid', username: 'VerifiedPioneer' },
      })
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

// ─── 4. Fee & money math (0.5 π listing fee, 2% platform fee, no float drift) ─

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
