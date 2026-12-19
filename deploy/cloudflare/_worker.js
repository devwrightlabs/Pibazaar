/**
 * PiBazaar Cloudflare Pages advanced-mode worker.
 *
 * Intercepts /api/* and serves it from Supabase (PostgREST) with Pi Auth ONLY
 * via Pi App Studio (/pi/auth/v1/login). Every other request is passed to
 * env.ASSETS.fetch(request) with SPA fallback and Pi Browser security headers.
 *
 * Environment variables (configured on the Cloudflare Pages project):
 *   SUPABASE_URL              (plain text)  — Supabase project URL
 *   SUPABASE_ANON_KEY         (secret)      — Public read-only PostgREST key
 *   SUPABASE_SERVICE_ROLE_KEY (secret)      — Service-role key for writes & user upsert
 *   SESSION_SECRET            (secret)      — HMAC-SHA256 signing key for session tokens
 *   PI_API_KEY                (secret, opt) — Pi Developer API key for U2A payments only
 */

export const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login'
export const PI_API_BASE = 'https://api.minepi.com/v2'
export const SESSION_COOKIE_NAME = 'pibazaar_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days

export const LISTING_FEE_PI = 0.5
export const PLATFORM_FEE_RATE = 0.02 // 2%
const PI_SCALE = 10_000 // 4 decimal places (0.0001 Pi)

export const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://sdk.minepi.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://socialchain.app",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
].join('; ')

export const SECURITY_HEADERS = {
  'content-security-policy': CSP_HEADER,
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  ...SECURITY_HEADERS,
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME_RE = /^[a-zA-Z0-9_.]{3,30}$/
const VALID_CONDITIONS = new Set(['new', 'like_new', 'good', 'fair'])
const VALID_PRODUCT_TYPES = new Set(['physical', 'digital', 'service'])
const VALID_LISTING_STATUSES = new Set(['draft', 'active', 'scheduled'])
const VALID_RELEASE_TYPES = new Set(['shipping', 'local_meetup', 'digital'])

// ─── Exact decimal / money helpers (integer scaled to 1e-4 Pi) ────────────────

export function toPiUnits(amountPi) {
  if (typeof amountPi !== 'number' || !Number.isFinite(amountPi)) {
    throw new Error('Invalid Pi amount')
  }
  return Math.round(amountPi * PI_SCALE)
}

export function fromPiUnits(units) {
  return units / PI_SCALE
}

export function toPiDecimalString(amountPi) {
  const units = toPiUnits(amountPi)
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  const whole = Math.floor(abs / PI_SCALE)
  const frac = String(abs % PI_SCALE).padStart(4, '0')
  return sign + whole + '.' + frac
}

/** 2% platform fee deducted from seller payout on escrow release (exact integer math). */
export function calculatePlatformFeePi(amountPi) {
  const units = toPiUnits(amountPi)
  if (units < 0) throw new Error('Amount cannot be negative')
  // 2% = 2 / 100 = 1 / 50; round half-up to nearest 0.0001 Pi.
  const feeUnits = Math.round((units * 2) / 100)
  return fromPiUnits(feeUnits)
}

/** Net Pi paid out to seller after 2% platform fee (exact integer math). */
export function calculateSellerPayoutPi(amountPi) {
  const units = toPiUnits(amountPi)
  if (units < 0) throw new Error('Amount cannot be negative')
  const feeUnits = Math.round((units * 2) / 100)
  return fromPiUnits(units - feeUnits)
}

// ─── Response & cookie helpers ────────────────────────────────────────────────

export function json(body, status = 200, extraHeaders = {}) {
  const headers = new Headers({ ...JSON_HEADERS, ...extraHeaders })
  headers.delete('x-frame-options')
  return new Response(JSON.stringify(body), { status, headers })
}

export function applySecurityHeaders(response) {
  const headers = new Headers(response.headers)
  headers.delete('x-frame-options')
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export function buildSessionCookie(token, maxAge = SESSION_TTL_SECONDS) {
  return (
    SESSION_COOKIE_NAME +
    '=' +
    encodeURIComponent(token) +
    '; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=' +
    String(maxAge)
  )
}

export function clearSessionCookie() {
  return SESSION_COOKIE_NAME + '=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0'
}

export function parseCookie(header, name) {
  if (!header) return null
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const k = part.slice(0, idx).trim()
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}

// ─── HMAC-SHA256 Session Token (Web Crypto API) ───────────────────────────────

function b64urlEncode(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function b64urlDecode(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4)
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

async function importHmacKey(secret) {
  if (!secret || typeof secret !== 'string' || secret.length < 16) {
    throw new Error('SESSION_SECRET is not configured')
  }
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export async function signSessionToken(payload, secret, opts = {}) {
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000)
  const ttl = opts.ttlSeconds ?? SESSION_TTL_SECONDS
  const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        sub: payload.sub,
        piUid: payload.piUid ?? null,
        username: payload.username,
        role: payload.role ?? 'user',
        iat: nowSec,
        exp: nowSec + ttl,
      }),
    ),
  )
  const signingInput = header + '.' + body
  const key = await importHmacKey(secret)
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput)),
  )
  return signingInput + '.' + b64urlEncode(sig)
}

export async function verifySessionToken(token, secret, opts = {}) {
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerB64, bodyB64, sigB64] = parts
  try {
    const key = await importHmacKey(secret)
    const signingInput = headerB64 + '.' + bodyB64
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput)),
    )
    const actualSig = b64urlDecode(sigB64)
    if (!constantTimeEqual(expectedSig, actualSig)) return null
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(bodyB64)))
    const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000)
    if (!claims || typeof claims.sub !== 'string' || typeof claims.exp !== 'number') return null
    if (claims.exp <= nowSec) return null
    return claims
  } catch {
    return null
  }
}

// ─── Pi App Studio Auth Exchange ──────────────────────────────────────────────

/**
 * Exchange a Pi SDK accessToken server-side via Pi App Studio.
 * No PI_API_KEY is required. Never trust browser-supplied uid/username —
 * return ONLY the identity verified by App Studio.
 */
export async function verifyAppStudioLogin(accessToken, fetchImpl = fetch) {
  if (!accessToken || typeof accessToken !== 'string' || !accessToken.trim()) {
    return { ok: false, status: 400, error: 'Missing accessToken' }
  }
  const res = await fetchImpl(APP_STUDIO_LOGIN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ accessToken: accessToken.trim() }),
  })
  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 401 || res.status === 403 ? 401 : 502,
      error: 'Failed to verify Pi access token',
    }
  }
  const data = await res.json().catch(() => null)
  const uid = data && data.user && typeof data.user.uid === 'string' ? data.user.uid.trim() : ''
  const username =
    data && data.user && typeof data.user.username === 'string' ? data.user.username.trim() : ''
  if (!uid || !username) {
    return { ok: false, status: 502, error: 'Invalid App Studio response: missing user identity' }
  }
  return {
    ok: true,
    user: { uid, username },
    sessionToken: typeof data.sessionToken === 'string' ? data.sessionToken : null,
  }
}

// ─── Input validation ─────────────────────────────────────────────────────────

export function validateListingInput(body, { partial = false, isDraft = false } = {}) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid JSON body' }
  const out = {}

  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || (!isDraft && body.title.trim().length < 1) || body.title.length > 140) {
      return { ok: false, error: 'Title must be 1–140 characters' }
    }
    out.title = body.title.trim()
  } else if (!partial && !isDraft) {
    return { ok: false, error: 'Title is required' }
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > 5000) {
      return { ok: false, error: 'Description must be at most 5000 characters' }
    }
    out.description = body.description
  }

  if (body.priceInPi !== undefined) {
    const p = Number(body.priceInPi)
    if (!Number.isFinite(p) || p < 0 || (!isDraft && p <= 0) || p > 1_000_000_000) {
      return { ok: false, error: 'priceInPi must be a valid positive number' }
    }
    out.priceInPi = toPiDecimalString(p)
  } else if (!partial && !isDraft) {
    return { ok: false, error: 'priceInPi is required' }
  }

  if (body.category !== undefined) {
    if (typeof body.category !== 'string' || (!isDraft && body.category.trim().length < 1) || body.category.length > 80) {
      return { ok: false, error: 'Category must be 1–80 characters' }
    }
    out.category = body.category.trim()
  } else if (!partial && !isDraft) {
    return { ok: false, error: 'Category is required' }
  }

  if (body.condition !== undefined) {
    if (!VALID_CONDITIONS.has(body.condition)) {
      return { ok: false, error: 'Invalid condition' }
    }
    out.condition = body.condition
  }

  if (body.productType !== undefined) {
    if (!VALID_PRODUCT_TYPES.has(body.productType)) {
      return { ok: false, error: 'Invalid productType' }
    }
    out.productType = body.productType
  }

  if (body.status !== undefined) {
    if (!VALID_LISTING_STATUSES.has(body.status)) {
      return { ok: false, error: 'Invalid status' }
    }
    out.status = body.status
  }

  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.length > 20 || !body.images.every((u) => typeof u === 'string' && u.length <= 1000)) {
      return { ok: false, error: 'images must be an array of up to 20 URLs' }
    }
    out.images = body.images
  }

  if (body.city !== undefined) out.city = body.city === null ? null : String(body.city).slice(0, 120)
  if (body.country !== undefined) out.country = body.country === null ? null : String(body.country).slice(0, 120)
  if (body.originCountry !== undefined) out.originCountry = body.originCountry === null ? null : String(body.originCountry).slice(0, 120)
  if (body.allowOffers !== undefined) out.allowOffers = Boolean(body.allowOffers)
  if (body.shippingCarrier !== undefined) out.shippingCarrier = body.shippingCarrier === null ? null : String(body.shippingCarrier).slice(0, 120)
  if (body.locationLat !== undefined) {
    const v = body.locationLat === null ? null : Number(body.locationLat)
    if (v !== null && (!Number.isFinite(v) || v < -90 || v > 90)) return { ok: false, error: 'Invalid locationLat' }
    out.locationLat = v
  }
  if (body.locationLng !== undefined) {
    const v = body.locationLng === null ? null : Number(body.locationLng)
    if (v !== null && (!Number.isFinite(v) || v < -180 || v > 180)) return { ok: false, error: 'Invalid locationLng' }
    out.locationLng = v
  }
  if (body.scheduledFor !== undefined) {
    if (body.scheduledFor !== null && Number.isNaN(Date.parse(String(body.scheduledFor)))) {
      return { ok: false, error: 'Invalid scheduledFor timestamp' }
    }
    out.scheduledFor = body.scheduledFor
  }

  return { ok: true, data: out }
}

export function validateEscrowInput(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid JSON body' }
  if (typeof body.listingId !== 'string' || !UUID_RE.test(body.listingId)) {
    return { ok: false, error: 'listingId must be a valid UUID' }
  }
  if (body.releaseType !== undefined && !VALID_RELEASE_TYPES.has(body.releaseType)) {
    return { ok: false, error: 'Invalid releaseType' }
  }
  if (body.shippingAddressId !== undefined && body.shippingAddressId !== null) {
    if (typeof body.shippingAddressId !== 'string' || !UUID_RE.test(body.shippingAddressId)) {
      return { ok: false, error: 'shippingAddressId must be a valid UUID' }
    }
  }
  if (body.milestones !== undefined) {
    if (!Array.isArray(body.milestones) || body.milestones.length > 20) {
      return { ok: false, error: 'Invalid milestones' }
    }
    for (const m of body.milestones) {
      if (!m || typeof m.title !== 'string' || !m.title.trim() || !Number.isFinite(Number(m.amountPi)) || Number(m.amountPi) <= 0) {
        return { ok: false, error: 'Each milestone must have a title and positive amountPi' }
      }
    }
  }
  return {
    ok: true,
    data: {
      listingId: body.listingId,
      releaseType: body.releaseType,
      shippingAddressId: body.shippingAddressId ?? null,
      shippingMethod: typeof body.shippingMethod === 'string' ? body.shippingMethod.slice(0, 120) : null,
      milestones: body.milestones,
    },
  }
}

// ─── Supabase PostgREST helpers ───────────────────────────────────────────────

function sbKey(env, privileged = false) {
  if (privileged) return env.SUPABASE_SERVICE_ROLE_KEY || null
  return env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || null
}

function sbHeaders(env, privileged = false, extra = {}) {
  const key = sbKey(env, privileged)
  const h = { apikey: key, accept: 'application/json', ...extra }
  if (key && key.startsWith('eyJ')) h.authorization = 'Bearer ' + key
  return h
}

async function sbFetch(env, path, opts = {}, fetchImpl = fetch) {
  const { method = 'GET', body, privileged = false, prefer, headers = {} } = opts
  const key = sbKey(env, privileged)
  if (!env.SUPABASE_URL || !key) {
    return { ok: false, status: 503, data: null, total: 0, error: privileged ? 'SUPABASE_SERVICE_ROLE_KEY not configured' : 'Supabase not configured' }
  }
  const base = String(env.SUPABASE_URL).replace(/\/+$/, '')
  const reqHeaders = sbHeaders(env, privileged, {
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(prefer ? { prefer } : {}),
    ...headers,
  })
  const res = await fetchImpl(base + '/rest/v1/' + path, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  const range = res.headers.get('content-range') || ''
  const totalStr = range.split('/')[1]
  const total = totalStr && totalStr !== '*' ? Number(totalStr) : Array.isArray(data) ? data.length : 0
  return { ok: res.ok, status: res.status, data, total }
}

// ─── Serializers (DB snake_case -> frontend camelCase contract) ───────────────

function num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function mapCondition(c) {
  if (c === 'new' || c === 'like_new' || c === 'good' || c === 'fair') return c
  if (c === 'used') return 'good'
  if (c === 'refurbished') return 'fair'
  return 'good'
}

function mapStatus(s) {
  if (s === 'draft' || s === 'active' || s === 'sold' || s === 'removed' || s === 'scheduled') return s
  if (s === 'paused') return 'draft'
  if (s === 'banned' || s === 'deleted') return 'removed'
  return s || 'active'
}

export function serializeSelf(row) {
  return {
    id: row.id,
    piUid: row.pi_uid ?? null,
    username: row.username ?? 'Pioneer',
    email: null,
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? null,
    walletAddress: row.wallet_address ?? row.pi_wallet_address ?? null,
    piWalletAddress: row.pi_wallet_address ?? row.wallet_address ?? null,
    isVerified: Boolean(row.is_verified),
    isKycVerified: Boolean(row.is_kyc_verified),
    role: row.role ?? 'user',
    isSuspended: Boolean(row.is_suspended),
    trustScore: num(row.trust_score) ?? 0,
    totalSales: Number(row.total_sales ?? 0),
    themePreference: row.theme_preference ?? 'dark',
    jurisdictionMode: row.jurisdiction_mode ?? 'local',
    country: row.country ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializePublicUser(row) {
  return {
    id: row.id,
    username: row.username ?? 'Pioneer',
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? null,
    trustScore: num(row.trust_score) ?? 0,
    totalSales: Number(row.total_sales ?? 0),
    isVerified: Boolean(row.is_verified),
    isKycVerified: Boolean(row.is_kyc_verified),
    createdAt: row.created_at ?? null,
  }
}

export function serializeListing(row) {
  let images = Array.isArray(row.images) ? row.images.filter((x) => typeof x === 'string' && x) : []
  if (images.length === 0 && Array.isArray(row.image_urls)) {
    images = row.image_urls.filter((x) => typeof x === 'string' && x)
  }
  if (images.length === 0 && typeof row.image_url === 'string' && row.image_url) {
    images = [row.image_url]
  }
  return {
    id: row.id,
    sellerId: row.seller_id,
    title: row.title ?? '',
    description: row.description || row.detailed_description || '',
    priceInPi: num(row.price_in_pi) ?? num(row.price_pi) ?? 0,
    category: row.category ?? 'Other',
    condition: mapCondition(row.condition),
    productType: row.product_type ?? 'physical',
    status: mapStatus(row.status ?? (row.is_active === false ? 'draft' : 'active')),
    images,
    locationLat: num(row.location_lat),
    locationLng: num(row.location_lng),
    city: row.city ?? null,
    country: row.country ?? row.ships_from ?? null,
    originCountry: row.origin_country ?? row.ships_from ?? null,
    allowOffers: row.allow_offers !== false,
    isBoosted: Boolean(row.is_boosted),
    isProSeller: Boolean(row.is_pro_seller),
    shippingCarrier: row.shipping_carrier ?? null,
    scheduledFor: row.scheduled_for ?? null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeEscrow(row) {
  return {
    id: row.id,
    listingId: row.listing_id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    amountPi: num(row.amount_pi) ?? num(row.amount) ?? 0,
    platformFeePi: num(row.platform_fee_pi) ?? 0,
    status: row.status ?? 'pending',
    releaseType: row.release_type ?? 'shipping',
    piPaymentId: row.pi_payment_id ?? null,
    piTxid: row.pi_txid ?? null,
    shippingMethod: row.shipping_method ?? null,
    shippingCarrier: row.shipping_carrier ?? null,
    shippingAddressId: row.shipping_address_id ?? null,
    trackingNumber: row.tracking_number ?? null,
    deliveryProof: row.delivery_proof ?? null,
    meetupCode: row.meetup_code ?? null,
    milestones: row.milestones ?? null,
    disputeReason: row.dispute_reason ?? null,
    notes: row.notes ?? null,
    autoReleaseAt: row.auto_release_at ?? null,
    releasedAt: row.released_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

function serializeNotification(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type ?? 'info',
    title: row.title ?? '',
    body: row.body ?? row.message ?? null,
    isRead: Boolean(row.is_read),
    metadata: row.metadata ?? null,
    createdAt: row.created_at ?? null,
  }
}

function serializeMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id ?? row.thread_id,
    senderId: row.sender_id,
    content: row.content ?? '',
    isRead: Boolean(row.is_read),
    createdAt: row.created_at ?? null,
  }
}

function serializeAddress(row) {
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    streetAddress: row.street_address,
    city: row.city,
    stateProvince: row.state_province ?? null,
    postalCode: row.postal_code ?? null,
    countryCode: row.country_code,
    phoneNumber: row.phone_number ?? null,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

// ─── Auth extraction ──────────────────────────────────────────────────────────

function extractSessionToken(request) {
  const auth = request.headers.get('authorization') || ''
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim()
  return parseCookie(request.headers.get('cookie'), SESSION_COOKIE_NAME)
}

async function authenticateRequest(request, env, fetchImpl) {
  const token = extractSessionToken(request)
  if (!token || !env.SESSION_SECRET) return null
  const claims = await verifySessionToken(token, env.SESSION_SECRET)
  if (!claims || !UUID_RE.test(claims.sub)) return null
  const r = await sbFetch(env, 'users?select=*&id=eq.' + encodeURIComponent(claims.sub) + '&limit=1', { privileged: true }, fetchImpl)
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null
  return r.data[0]
}

async function readJsonBody(request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

function pgLike(q) {
  return q.replace(/[\\%_]/g, (m) => '\\' + m).replace(/[(),."]/g, ' ')
}

// ─── Pi U2A Payment API helpers (requires PI_API_KEY) ─────────────────────────

async function piPaymentFetch(env, path, opts = {}, fetchImpl = fetch) {
  if (!env.PI_API_KEY) {
    return { ok: false, status: 503, error: 'Pi payments are not configured (missing PI_API_KEY)' }
  }
  const { method = 'GET', body } = opts
  const res = await fetchImpl(PI_API_BASE + path, {
    method,
    headers: {
      authorization: 'Key ' + env.PI_API_KEY,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) return { ok: false, status: 502, error: 'Pi payment API error (' + res.status + ')', data }
  return { ok: true, status: res.status, data }
}

// ─── Route handlers ───────────────────────────────────────────────────────────

async function handleHealthz(env, fetchImpl) {
  if (!env.SUPABASE_URL || !sbKey(env, false)) {
    return json({ status: 'error', database: 'not_configured' }, 503)
  }
  const r = await sbFetch(env, 'listings?select=id&limit=1', { privileged: false }, fetchImpl)
  if (!r.ok || !Array.isArray(r.data)) {
    return json({ status: 'error', database: 'error', code: r.status }, 503)
  }
  return json({ status: 'ok', database: 'connected' })
}

async function handlePiAuth(request, env, fetchImpl) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET is not configured' }, 503)
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured' }, 503)

  const body = await readJsonBody(request)
  if (!body || typeof body.accessToken !== 'string' || !body.accessToken.trim()) {
    return json({ error: 'Missing accessToken' }, 400)
  }
  const walletAddress = typeof body.walletAddress === 'string' && body.walletAddress.trim() ? body.walletAddress.trim().slice(0, 200) : null

  // Exchange accessToken server-side via Pi App Studio. Ignore any browser-supplied uid/username.
  const verified = await verifyAppStudioLogin(body.accessToken, fetchImpl)
  if (!verified.ok) return json({ error: verified.error }, verified.status)

  const { uid: piUid, username: piUsername } = verified.user

  // Look up existing user by pi_uid.
  const existing = await sbFetch(
    env,
    'users?select=*&pi_uid=eq.' + encodeURIComponent(piUid) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  if (!existing.ok) return json({ error: 'Database error looking up user' }, 503)

  let userRow = Array.isArray(existing.data) ? existing.data[0] : null
  let isNewUser = false
  const nowIso = new Date().toISOString()

  if (userRow) {
    if (userRow.is_suspended) return json({ error: 'Account suspended' }, 403)
    const patch = {
      is_verified: true,
      updated_at: nowIso,
      ...(walletAddress ? { wallet_address: walletAddress, pi_wallet_address: walletAddress } : {}),
    }
    const upd = await sbFetch(
      env,
      'users?id=eq.' + encodeURIComponent(userRow.id),
      { method: 'PATCH', body: patch, privileged: true, prefer: 'return=representation' },
      fetchImpl,
    )
    if (upd.ok && Array.isArray(upd.data) && upd.data[0]) userRow = upd.data[0]
  } else {
    isNewUser = true
    const cleanBase = piUsername.slice(0, 30) || 'Pioneer'
    const ins = await sbFetch(
      env,
      'users',
      {
        method: 'POST',
        privileged: true,
        prefer: 'return=representation',
        body: {
          pi_uid: piUid,
          username: cleanBase,
          wallet_address: walletAddress,
          pi_wallet_address: walletAddress,
          is_verified: true,
          role: 'user',
          created_at: nowIso,
          updated_at: nowIso,
        },
      },
      fetchImpl,
    )
    if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
      return json({ error: 'Failed to provision user account' }, 503)
    }
    userRow = ins.data[0]
  }

  const token = await signSessionToken(
    { sub: userRow.id, piUid: userRow.pi_uid, username: userRow.username, role: userRow.role ?? 'user' },
    env.SESSION_SECRET,
  )

  return json(
    { token, isNewUser, user: serializeSelf(userRow) },
    200,
    { 'set-cookie': buildSessionCookie(token) },
  )
}

async function handleListListings(env, url, fetchImpl) {
  const sp = url.searchParams
  const q = (sp.get('q') || sp.get('search') || '').trim()
  const category = sp.get('category')
  const condition = sp.get('condition')
  const productType = sp.get('productType')
  const country = sp.get('country')
  const sellerId = sp.get('sellerId')
  const minPrice = sp.get('minPrice')
  const maxPrice = sp.get('maxPrice')
  const sort = sp.get('sort') || 'recent'
  const limit = Math.min(Math.max(Number(sp.get('limit')) || 30, 1), 100)
  let offset = Math.max(Number(sp.get('offset')) || 0, 0)
  const page = Number(sp.get('page'))
  if (!sp.get('offset') && page > 1) offset = (page - 1) * limit

  const params = new URLSearchParams()
  params.set('select', '*')
  params.set('deleted_at', 'is.null')
  params.set('or', '(status.eq.active,and(status.is.null,is_active.eq.true))')
  if (q) {
    const like = pgLike(q)
    params.set('and', '(or(title.ilike.*' + like + '*,description.ilike.*' + like + '*))')
  }
  if (category && category !== 'All') params.set('category', 'eq.' + category)
  if (condition) params.set('condition', 'eq.' + condition)
  if (productType) params.set('product_type', 'eq.' + productType)
  if (country) params.set('country', 'eq.' + country)
  if (sellerId) {
    if (!UUID_RE.test(sellerId)) return json({ listings: [], total: 0, limit, offset })
    params.set('seller_id', 'eq.' + sellerId)
  }
  const minN = minPrice !== null && minPrice !== '' ? Number(minPrice) : NaN
  const maxN = maxPrice !== null && maxPrice !== '' ? Number(maxPrice) : NaN
  if (Number.isFinite(minN)) params.append('price_in_pi', 'gte.' + minN)
  if (Number.isFinite(maxN)) params.append('price_in_pi', 'lte.' + maxN)
  if (sort === 'price_asc') params.set('order', 'price_in_pi.asc.nullslast,created_at.desc')
  else if (sort === 'price_desc') params.set('order', 'price_in_pi.desc.nullslast,created_at.desc')
  else params.set('order', 'is_boosted.desc.nullslast,created_at.desc')
  params.set('limit', String(limit))
  params.set('offset', String(offset))

  const r = await sbFetch(env, 'listings?' + params.toString(), { prefer: 'count=exact' }, fetchImpl)
  if (r.status === 416) return json({ listings: [], total: r.total, limit, offset })
  if (!r.ok || !Array.isArray(r.data)) return json({ error: 'Database unavailable' }, 503)
  return json({ listings: r.data.map(serializeListing), total: r.total, limit, offset })
}

async function handleGetListing(env, id, caller, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  const r = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1', {}, fetchImpl)
  if (!r.ok || !Array.isArray(r.data)) return json({ error: 'Database unavailable' }, 503)
  const row = r.data[0]
  if (!row || row.status === 'removed' || row.status === 'deleted' || row.status === 'banned') {
    return json({ error: 'Listing not found' }, 404)
  }
  if (row.status === 'draft' && (!caller || caller.id !== row.seller_id)) {
    return json({ error: 'Listing not found' }, 404)
  }
  let seller = null
  if (row.seller_id && UUID_RE.test(row.seller_id)) {
    const u = await sbFetch(env, 'users?select=*&id=eq.' + encodeURIComponent(row.seller_id) + '&limit=1', {}, fetchImpl)
    if (u.ok && Array.isArray(u.data) && u.data[0]) seller = serializePublicUser(u.data[0])
  }
  return json({ listing: serializeListing(row), seller })
}

async function handleCreateListing(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  const isDraft = body && body.status === 'draft'
  const v = validateListingInput(body, { partial: false, isDraft })
  if (!v.ok) return json({ error: v.error }, 400)
  const d = v.data
  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'listings',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        seller_id: user.id,
        title: d.title ?? 'Untitled draft',
        description: d.description ?? '',
        price_in_pi: d.priceInPi ?? '0.0000',
        category: d.category ?? 'Other',
        condition: d.condition ?? 'good',
        product_type: d.productType ?? 'physical',
        status: d.status ?? 'active',
        images: d.images ?? [],
        location_lat: d.locationLat ?? null,
        location_lng: d.locationLng ?? null,
        city: d.city ?? null,
        country: d.country ?? null,
        origin_country: d.originCountry ?? null,
        allow_offers: d.allowOffers ?? true,
        shipping_carrier: d.shippingCarrier ?? null,
        scheduled_for: d.scheduledFor ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) return json({ error: 'Failed to create listing' }, 503)
  return json({ listing: serializeListing(ins.data[0]) }, 201)
}

async function handleUpdateListing(request, env, user, id, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  const cur = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1', { privileged: true }, fetchImpl)
  if (!cur.ok) return json({ error: 'Database unavailable' }, 503)
  const existing = Array.isArray(cur.data) ? cur.data[0] : null
  if (!existing) return json({ error: 'Listing not found' }, 404)
  if (existing.seller_id !== user.id) return json({ error: 'You do not own this listing' }, 403)

  const body = await readJsonBody(request)
  const v = validateListingInput(body, { partial: true, isDraft: existing.status === 'draft' })
  if (!v.ok) return json({ error: v.error }, 400)
  const d = v.data
  const patch = { updated_at: new Date().toISOString() }
  if (d.title !== undefined) patch.title = d.title
  if (d.description !== undefined) patch.description = d.description
  if (d.priceInPi !== undefined) patch.price_in_pi = d.priceInPi
  if (d.category !== undefined) patch.category = d.category
  if (d.condition !== undefined) patch.condition = d.condition
  if (d.productType !== undefined) patch.product_type = d.productType
  if (d.status !== undefined) patch.status = d.status
  if (d.images !== undefined) patch.images = d.images
  if (d.locationLat !== undefined) patch.location_lat = d.locationLat
  if (d.locationLng !== undefined) patch.location_lng = d.locationLng
  if (d.city !== undefined) patch.city = d.city
  if (d.country !== undefined) patch.country = d.country
  if (d.originCountry !== undefined) patch.origin_country = d.originCountry
  if (d.allowOffers !== undefined) patch.allow_offers = d.allowOffers
  if (d.shippingCarrier !== undefined) patch.shipping_carrier = d.shippingCarrier
  if (d.scheduledFor !== undefined) patch.scheduled_for = d.scheduledFor

  const upd = await sbFetch(
    env,
    'listings?id=eq.' + encodeURIComponent(id),
    { method: 'PATCH', privileged: true, prefer: 'return=representation', body: patch },
    fetchImpl,
  )
  if (!upd.ok || !Array.isArray(upd.data) || !upd.data[0]) return json({ error: 'Failed to update listing' }, 503)
  return json({ listing: serializeListing(upd.data[0]) })
}

async function handleDeleteListing(env, user, id, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  const cur = await sbFetch(env, 'listings?select=id,seller_id&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1', { privileged: true }, fetchImpl)
  if (!cur.ok) return json({ error: 'Database unavailable' }, 503)
  const existing = Array.isArray(cur.data) ? cur.data[0] : null
  if (!existing) return json({ error: 'Listing not found' }, 404)
  if (existing.seller_id !== user.id) return json({ error: 'You do not own this listing' }, 403)

  const nowIso = new Date().toISOString()
  const upd = await sbFetch(
    env,
    'listings?id=eq.' + encodeURIComponent(id),
    { method: 'PATCH', privileged: true, body: { status: 'removed', deleted_at: nowIso, updated_at: nowIso } },
    fetchImpl,
  )
  if (!upd.ok) return json({ error: 'Failed to delete listing' }, 503)
  return json({ ok: true })
}

async function handleUpdateMe(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)
  const patch = { updated_at: new Date().toISOString() }
  if (body.username !== undefined) {
    if (typeof body.username !== 'string' || !USERNAME_RE.test(body.username)) {
      return json({ error: 'Username must be 3–30 alphanumeric/._ characters' }, 400)
    }
    if (body.username !== user.username) {
      const taken = await sbFetch(env, 'users?select=id&username=eq.' + encodeURIComponent(body.username) + '&id=neq.' + encodeURIComponent(user.id) + '&limit=1', { privileged: true }, fetchImpl)
      if (taken.ok && Array.isArray(taken.data) && taken.data.length > 0) {
        return json({ error: 'Username is already taken' }, 409)
      }
    }
    patch.username = body.username
  }
  if (body.bio !== undefined) patch.bio = body.bio === null ? null : String(body.bio).slice(0, 500)
  if (body.avatarUrl !== undefined) patch.avatar_url = body.avatarUrl === null ? null : String(body.avatarUrl).slice(0, 1000)
  if (body.walletAddress !== undefined) patch.wallet_address = body.walletAddress === null ? null : String(body.walletAddress).slice(0, 200)
  if (body.themePreference !== undefined) {
    if (body.themePreference !== 'dark' && body.themePreference !== 'light') return json({ error: 'Invalid themePreference' }, 400)
    patch.theme_preference = body.themePreference
  }
  if (body.jurisdictionMode !== undefined) {
    if (body.jurisdictionMode !== 'local' && body.jurisdictionMode !== 'global') return json({ error: 'Invalid jurisdictionMode' }, 400)
    patch.jurisdiction_mode = body.jurisdictionMode
  }
  if (body.country !== undefined) patch.country = body.country === null ? null : String(body.country).slice(0, 100)

  const upd = await sbFetch(
    env,
    'users?id=eq.' + encodeURIComponent(user.id),
    { method: 'PATCH', privileged: true, prefer: 'return=representation', body: patch },
    fetchImpl,
  )
  if (!upd.ok || !Array.isArray(upd.data) || !upd.data[0]) return json({ error: 'Failed to update profile' }, 503)
  return json({ user: serializeSelf(upd.data[0]) })
}

async function handleDashboard(env, user, fetchImpl) {
  const uid = encodeURIComponent(user.id)
  const [myListings, escrows, notifs] = await Promise.all([
    sbFetch(env, 'listings?select=status&seller_id=eq.' + uid + '&deleted_at=is.null', { privileged: true }, fetchImpl),
    sbFetch(env, 'escrow_transactions?select=buyer_id,seller_id,status,amount_pi&or=(buyer_id.eq.' + uid + ',seller_id.eq.' + uid + ')', { privileged: true }, fetchImpl),
    sbFetch(env, 'notifications?select=id&user_id=eq.' + uid + '&is_read=eq.false', { privileged: true, prefer: 'count=exact' }, fetchImpl),
  ])
  const lRows = Array.isArray(myListings.data) ? myListings.data : []
  const eRows = Array.isArray(escrows.data) ? escrows.data : []
  const activeStatuses = new Set(['pending', 'funded', 'shipped', 'delivered', 'disputed'])
  const doneStatuses = new Set(['released', 'completed', 'auto_released'])

  let revenueUnits = 0
  let sales = 0
  let purchases = 0
  let activeEscrows = 0
  for (const e of eRows) {
    if (activeStatuses.has(e.status)) activeEscrows++
    if (e.buyer_id === user.id) purchases++
    if (e.seller_id === user.id && doneStatuses.has(e.status)) {
      sales++
      revenueUnits += toPiUnits(Number(e.amount_pi ?? 0))
    }
  }
  return json({
    activeListings: lRows.filter((x) => x.status === 'active').length,
    draftListings: lRows.filter((x) => x.status === 'draft').length,
    sales,
    purchases,
    activeEscrows,
    revenuePi: fromPiUnits(revenueUnits),
    unreadNotifications: notifs.total || 0,
    unreadMessages: 0,
  })
}

async function handleCreateEscrow(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  const v = validateEscrowInput(body)
  if (!v.ok) return json({ error: v.error }, 400)
  const d = v.data

  const lr = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(d.listingId) + '&deleted_at=is.null&limit=1', { privileged: true }, fetchImpl)
  if (!lr.ok) return json({ error: 'Database unavailable' }, 503)
  const listing = Array.isArray(lr.data) ? lr.data[0] : null
  if (!listing || listing.status !== 'active') return json({ error: 'Listing is not available' }, 404)
  if (listing.seller_id === user.id) return json({ error: 'You cannot buy your own listing' }, 400)

  const amountPi = num(listing.price_in_pi) ?? num(listing.price_pi) ?? 0
  if (amountPi <= 0) return json({ error: 'Listing has an invalid price' }, 400)

  const releaseType = d.releaseType ?? (listing.product_type === 'digital' ? 'digital' : 'shipping')
  let milestones = null
  if (releaseType === 'digital' && d.milestones && d.milestones.length > 0) {
    const sumUnits = d.milestones.reduce((acc, m) => acc + toPiUnits(Number(m.amountPi)), 0)
    if (sumUnits !== toPiUnits(amountPi)) {
      return json({ error: 'Milestone amounts must sum to the listing price' }, 400)
    }
    milestones = d.milestones.map((m) => ({
      id: crypto.randomUUID(),
      title: m.title.trim(),
      amountPi: fromPiUnits(toPiUnits(Number(m.amountPi))),
      status: 'pending',
    }))
  }

  const feePi = calculatePlatformFeePi(amountPi)
  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'escrow_transactions',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        listing_id: listing.id,
        buyer_id: user.id,
        seller_id: listing.seller_id,
        amount_pi: toPiDecimalString(amountPi),
        platform_fee_pi: toPiDecimalString(feePi),
        status: 'pending',
        release_type: releaseType,
        shipping_address_id: d.shippingAddressId,
        shipping_method: d.shippingMethod,
        shipping_carrier: listing.shipping_carrier ?? null,
        milestones,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) return json({ error: 'Failed to create order' }, 503)
  return json({ escrow: serializeEscrow(ins.data[0]) }, 201)
}

async function handleEscrowAction(request, env, user, id, action, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Escrow not found' }, 404)
  const cur = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1', { privileged: true }, fetchImpl)
  if (!cur.ok) return json({ error: 'Database unavailable' }, 503)
  const escrow = Array.isArray(cur.data) ? cur.data[0] : null
  if (!escrow) return json({ error: 'Escrow not found' }, 404)
  if (escrow.buyer_id !== user.id && escrow.seller_id !== user.id) {
    return json({ error: 'You are not part of this escrow' }, 403)
  }

  const nowIso = new Date().toISOString()

  if (action === 'dispute') {
    if (['released', 'completed', 'auto_released', 'cancelled'].includes(escrow.status)) {
      return json({ error: 'Escrow is already finalised' }, 409)
    }
    const body = await readJsonBody(request)
    const reason = body && typeof body.reason === 'string' ? body.reason.trim() : ''
    if (!reason || reason.length > 1000) return json({ error: 'Dispute reason is required (1–1000 chars)' }, 400)
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { status: 'disputed', dispute_reason: reason, updated_at: nowIso } },
      fetchImpl,
    )
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to update escrow' }, 503)
    return json({ escrow: serializeEscrow(upd.data[0]) })
  }

  if (action === 'cancel') {
    if (escrow.status !== 'pending') return json({ error: 'Only unfunded escrows can be cancelled' }, 409)
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { status: 'cancelled', updated_at: nowIso } },
      fetchImpl,
    )
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to cancel escrow' }, 503)
    return json({ escrow: serializeEscrow(upd.data[0]) })
  }

  if (action === 'confirm') {
    if (escrow.buyer_id !== user.id) return json({ error: 'Only the buyer can confirm delivery' }, 403)
    if (!['funded', 'shipped', 'delivered'].includes(escrow.status)) {
      return json({ error: 'Escrow cannot be released in its current state' }, 409)
    }
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { status: 'released', released_at: nowIso, updated_at: nowIso } },
      fetchImpl,
    )
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to release escrow' }, 503)
    return json({ escrow: serializeEscrow(upd.data[0]) })
  }

  if (action === 'approve' || action === 'complete') {
    if (escrow.buyer_id !== user.id) return json({ error: 'Only the buyer can pay' }, 403)
    const body = await readJsonBody(request)
    const paymentId = body && typeof body.paymentId === 'string' ? body.paymentId.trim() : ''
    if (!paymentId) return json({ error: 'Missing paymentId' }, 400)

    if (action === 'approve') {
      if (escrow.pi_payment_id === paymentId) return json({ escrow: serializeEscrow(escrow) }) // idempotent
      if (escrow.status !== 'pending') return json({ error: 'Escrow is not awaiting payment' }, 409)
      const piRes = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId) + '/approve', { method: 'POST' }, fetchImpl)
      if (!piRes.ok) return json({ error: piRes.error }, piRes.status)
      const upd = await sbFetch(
        env,
        'escrow_transactions?id=eq.' + encodeURIComponent(id),
        { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { pi_payment_id: paymentId, updated_at: nowIso } },
        fetchImpl,
      )
      if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to record payment approval' }, 503)
      return json({ escrow: serializeEscrow(upd.data[0]) })
    }

    // complete
    const txid = body && typeof body.txid === 'string' ? body.txid.trim() : ''
    if (!txid) return json({ error: 'Missing txid' }, 400)
    if (escrow.status === 'funded' && escrow.pi_payment_id === paymentId) {
      return json({ escrow: serializeEscrow(escrow) }) // idempotent
    }
    if (escrow.status !== 'pending') return json({ error: 'Escrow is not awaiting payment' }, 409)
    const piRes = await piPaymentFetch(
      env,
      '/payments/' + encodeURIComponent(paymentId) + '/complete',
      { method: 'POST', body: { txid } },
      fetchImpl,
    )
    if (!piRes.ok) return json({ error: piRes.error }, piRes.status)
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { status: 'funded', pi_payment_id: paymentId, pi_txid: txid, updated_at: nowIso } },
      fetchImpl,
    )
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to record payment completion' }, 503)
    return json({ escrow: serializeEscrow(upd.data[0]) })
  }

  return json({ error: 'Not found' }, 404)
}

async function handleListingFeePayment(request, env, user, action, fetchImpl) {
  if (!env.PI_API_KEY) {
    return json({ error: 'Pi payments are not configured (missing PI_API_KEY)' }, 503)
  }
  const body = await readJsonBody(request)
  const paymentId = body && typeof body.paymentId === 'string' ? body.paymentId.trim() : ''
  if (!paymentId) return json({ error: 'Missing paymentId' }, 400)

  if (action === 'approve') {
    const listingId = body && typeof body.listingId === 'string' ? body.listingId.trim() : ''
    if (!UUID_RE.test(listingId)) return json({ error: 'Invalid listingId' }, 400)
    const lr = await sbFetch(env, 'listings?select=id,seller_id,status&id=eq.' + encodeURIComponent(listingId) + '&limit=1', { privileged: true }, fetchImpl)
    const listing = Array.isArray(lr.data) ? lr.data[0] : null
    if (!listing || listing.seller_id !== user.id) return json({ error: 'Listing not found' }, 404)

    // Idempotency check
    const ev = await sbFetch(env, 'pi_payment_events?select=*&payment_id=eq.' + encodeURIComponent(paymentId) + '&limit=1', { privileged: true }, fetchImpl)
    if (ev.ok && Array.isArray(ev.data) && ev.data[0]) return json({ ok: true, idempotent: true })

    const piInfo = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId), {}, fetchImpl)
    if (!piInfo.ok) return json({ error: piInfo.error }, piInfo.status)
    if (toPiUnits(Number(piInfo.data?.amount)) !== toPiUnits(LISTING_FEE_PI)) {
      return json({ error: 'Expected listing fee of ' + LISTING_FEE_PI + ' π' }, 400)
    }
    const meta = piInfo.data?.metadata
    if (!meta || meta.listingId !== listingId || meta.type !== 'listing_fee') {
      return json({ error: 'Payment metadata does not match listing' }, 400)
    }
    const app = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId) + '/approve', { method: 'POST' }, fetchImpl)
    if (!app.ok) return json({ error: app.error }, app.status)

    await sbFetch(env, 'pi_payment_events', {
      method: 'POST',
      privileged: true,
      prefer: 'resolution=ignore-duplicates',
      body: { payment_id: paymentId, kind: 'listing_fee', status: 'approved', amount_pi: toPiDecimalString(LISTING_FEE_PI), listing_id: listingId, user_id: user.id },
    }, fetchImpl)
    return json({ ok: true })
  }

  if (action === 'complete') {
    const listingId = body && typeof body.listingId === 'string' ? body.listingId.trim() : ''
    const txid = body && typeof body.txid === 'string' ? body.txid.trim() : ''
    if (!UUID_RE.test(listingId) || !txid) return json({ error: 'Missing listingId or txid' }, 400)
    const lr = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(listingId) + '&limit=1', { privileged: true }, fetchImpl)
    const listing = Array.isArray(lr.data) ? lr.data[0] : null
    if (!listing || listing.seller_id !== user.id) return json({ error: 'Listing not found' }, 404)

    const ev = await sbFetch(env, 'pi_payment_events?select=*&payment_id=eq.' + encodeURIComponent(paymentId) + '&limit=1', { privileged: true }, fetchImpl)
    if (ev.ok && ev.data?.[0]?.status === 'completed') {
      return json({ ok: true, idempotent: true, listing: serializeListing(listing) })
    }

    const comp = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId) + '/complete', { method: 'POST', body: { txid } }, fetchImpl)
    if (!comp.ok) return json({ error: comp.error }, comp.status)

    const nowIso = new Date().toISOString()
    const upd = await sbFetch(
      env,
      'listings?id=eq.' + encodeURIComponent(listingId),
      { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { status: 'active', updated_at: nowIso } },
      fetchImpl,
    )
    await sbFetch(env, 'pi_payment_events', {
      method: 'POST',
      privileged: true,
      prefer: 'resolution=merge-duplicates',
      body: { payment_id: paymentId, txid, kind: 'listing_fee', status: 'completed', amount_pi: toPiDecimalString(LISTING_FEE_PI), listing_id: listingId, user_id: user.id, updated_at: nowIso },
    }, fetchImpl)
    return json({ ok: true, listing: serializeListing(upd.data?.[0] ?? listing) })
  }

  if (action === 'complete-incomplete') {
    const piInfo = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId), {}, fetchImpl)
    if (!piInfo.ok) return json({ error: piInfo.error }, piInfo.status)
    const st = piInfo.data?.status || {}
    if (!st.developer_approved) {
      const app = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId) + '/approve', { method: 'POST' }, fetchImpl)
      if (!app.ok) return json({ error: app.error }, app.status)
    }
    const txid = piInfo.data?.transaction?.txid
    const listingId = piInfo.data?.metadata?.listingId
    if (st.transaction_verified && txid && !st.developer_completed) {
      const comp = await piPaymentFetch(env, '/payments/' + encodeURIComponent(paymentId) + '/complete', { method: 'POST', body: { txid } }, fetchImpl)
      if (!comp.ok) return json({ error: comp.error }, comp.status)
      if (typeof listingId === 'string' && UUID_RE.test(listingId)) {
        await sbFetch(
          env,
          'listings?id=eq.' + encodeURIComponent(listingId) + '&seller_id=eq.' + encodeURIComponent(user.id) + '&status=eq.draft',
          { method: 'PATCH', privileged: true, body: { status: 'active', updated_at: new Date().toISOString() } },
          fetchImpl,
        )
      }
    }
    return json({ ok: true })
  }

  return json({ error: 'Not found' }, 404)
}

// ─── Main API router ──────────────────────────────────────────────────────────

export async function handleApi(request, env, url, fetchImpl = fetch) {
  const method = request.method.toUpperCase()
  let path = url.pathname.replace(/^\/api/, '') || '/'
  if (path.length > 1) path = path.replace(/\/+$/, '')

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...SECURITY_HEADERS, allow: 'GET, HEAD, POST, PATCH, DELETE, OPTIONS' },
    })
  }

  // Health
  if ((method === 'GET' || method === 'HEAD') && (path === '/' || path === '/healthz')) {
    return handleHealthz(env, fetchImpl)
  }

  // Pi Auth ONLY (no email/password, no Gmail, no /auth/login or /auth/signup)
  if (path === '/auth/pi' && method === 'POST') {
    return handlePiAuth(request, env, fetchImpl)
  }
  if (path === '/auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() })
  }
  if (path === '/auth/me' && (method === 'GET' || method === 'HEAD')) {
    const user = await authenticateRequest(request, env, fetchImpl)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.is_suspended) return json({ error: 'Account suspended' }, 403)
    return json({ user: serializeSelf(user) })
  }

  // Public listings browse & detail
  if (path === '/listings' && (method === 'GET' || method === 'HEAD')) {
    return handleListListings(env, url, fetchImpl)
  }
  let m = path.match(/^\/listings\/([^/]+)$/)
  if (m && m[1] !== 'bulk' && (method === 'GET' || method === 'HEAD')) {
    const caller = await authenticateRequest(request, env, fetchImpl).catch(() => null)
    return handleGetListing(env, decodeURIComponent(m[1]), caller, fetchImpl)
  }

  // Public user profile / listings / reviews
  m = path.match(/^\/users\/([^/]+)(?:\/(listings|reviews))?$/)
  if (m && m[1] !== 'me' && (method === 'GET' || method === 'HEAD')) {
    const id = decodeURIComponent(m[1])
    if (!UUID_RE.test(id)) {
      if (!m[2]) return json({ error: 'User not found' }, 404)
      return json(m[2] === 'listings' ? { listings: [] } : { reviews: [] })
    }
    if (m[2] === 'listings') {
      const r = await sbFetch(env, 'listings?select=*&seller_id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&status=eq.active&order=created_at.desc&limit=100', {}, fetchImpl)
      return r.ok ? json({ listings: (r.data || []).map(serializeListing) }) : json({ error: 'Database unavailable' }, 503)
    }
    if (m[2] === 'reviews') {
      const r = await sbFetch(env, 'reviews?select=*&reviewee_id=eq.' + encodeURIComponent(id) + '&order=created_at.desc&limit=50', {}, fetchImpl)
      return r.ok ? json({ reviews: r.data || [] }) : json({ error: 'Database unavailable' }, 503)
    }
    const r = await sbFetch(env, 'users?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1', {}, fetchImpl)
    if (!r.ok || !r.data?.[0]) return json({ error: 'User not found' }, 404)
    return json({ user: serializePublicUser(r.data[0]) })
  }

  // Public shipping carriers
  if (path === '/shipping/carriers' && (method === 'GET' || method === 'HEAD')) {
    const country = url.searchParams.get('country')
    const qs = 'shipping_carriers?select=*&is_active=eq.true' + (country ? '&country_code=eq.' + encodeURIComponent(country.toUpperCase()) : '') + '&order=sort_order.asc'
    const r = await sbFetch(env, qs, {}, fetchImpl)
    const carriers = r.ok && Array.isArray(r.data) ? r.data : []
    return json({ carriers, grouped: { local: [], regional: [], international: [] }, disclaimer: 'Shipping couriers are informational outbound links.' })
  }

  // ── Authenticated routes below ──────────────────────────────────────────────

  const user = await authenticateRequest(request, env, fetchImpl)
  const requireUser = () => {
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.is_suspended) return json({ error: 'Account suspended' }, 403)
    return null
  }

  // Users /me
  if (path === '/users/me') {
    const denied = requireUser(); if (denied) return denied
    if (method === 'GET') return json({ user: serializeSelf(user) })
    if (method === 'PATCH') return handleUpdateMe(request, env, user, fetchImpl)
  }
  if (path === '/users/me/listings' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const st = url.searchParams.get('status')
    const qs = 'listings?select=*&seller_id=eq.' + encodeURIComponent(user.id) + '&deleted_at=is.null' + (st ? '&status=eq.' + encodeURIComponent(st) : '') + '&order=updated_at.desc'
    const r = await sbFetch(env, qs, { privileged: true }, fetchImpl)
    return r.ok ? json({ listings: (r.data || []).map(serializeListing) }) : json({ error: 'Database unavailable' }, 503)
  }
  if ((path === '/users/me/dashboard' || path === '/dashboard') && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleDashboard(env, user, fetchImpl)
  }

  // Listings mutations
  if (path === '/listings' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateListing(request, env, user, fetchImpl)
  }
  m = path.match(/^\/listings\/([^/]+)$/)
  if (m && m[1] !== 'bulk' && (method === 'PATCH' || method === 'DELETE')) {
    const denied = requireUser(); if (denied) return denied
    return method === 'PATCH'
      ? handleUpdateListing(request, env, user, decodeURIComponent(m[1]), fetchImpl)
      : handleDeleteListing(env, user, decodeURIComponent(m[1]), fetchImpl)
  }

  // Favorites / Saved
  if ((path === '/favorites' || path === '/saved') && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const r = await sbFetch(env, 'favorites?select=id,listing_id,created_at,listings(*)&user_id=eq.' + encodeURIComponent(user.id) + '&order=created_at.desc', { privileged: true }, fetchImpl)
    if (!r.ok) return json({ error: 'Database unavailable' }, 503)
    const favs = (r.data || []).filter((x) => x.listings).map((x) => ({
      id: String(x.id),
      listingId: x.listing_id,
      createdAt: x.created_at,
      listing: serializeListing(x.listings),
    }))
    return json({ favorites: favs })
  }
  m = path.match(/^\/favorites\/([^/]+)$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    const listingId = decodeURIComponent(m[1])
    if (!UUID_RE.test(listingId)) return json({ error: 'Listing not found' }, 404)
    const cur = await sbFetch(env, 'favorites?select=id&user_id=eq.' + encodeURIComponent(user.id) + '&listing_id=eq.' + encodeURIComponent(listingId) + '&limit=1', { privileged: true }, fetchImpl)
    if (cur.ok && Array.isArray(cur.data) && cur.data[0]) {
      await sbFetch(env, 'favorites?user_id=eq.' + encodeURIComponent(user.id) + '&listing_id=eq.' + encodeURIComponent(listingId), { method: 'DELETE', privileged: true }, fetchImpl)
      return json({ favorited: false })
    }
    const ins = await sbFetch(env, 'favorites', { method: 'POST', privileged: true, body: { user_id: user.id, listing_id: listingId } }, fetchImpl)
    if (!ins.ok) return json({ error: 'Listing not found' }, 404)
    return json({ favorited: true })
  }

  // Orders / Escrow
  if ((path === '/escrow' || path === '/orders') && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const role = url.searchParams.get('role')
    const uid = encodeURIComponent(user.id)
    const filter = role === 'buyer' ? 'buyer_id=eq.' + uid : role === 'seller' ? 'seller_id=eq.' + uid : 'or=(buyer_id.eq.' + uid + ',seller_id.eq.' + uid + ')'
    const r = await sbFetch(env, 'escrow_transactions?select=*&' + filter + '&order=created_at.desc&limit=100', { privileged: true }, fetchImpl)
    return r.ok ? json({ escrows: (r.data || []).map(serializeEscrow) }) : json({ error: 'Database unavailable' }, 503)
  }
  if ((path === '/escrow' || path === '/orders') && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateEscrow(request, env, user, fetchImpl)
  }
  m = path.match(/^\/escrow\/([^/]+)$/)
  if (m && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const id = decodeURIComponent(m[1])
    if (!UUID_RE.test(id)) return json({ error: 'Escrow not found' }, 404)
    const r = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1', { privileged: true }, fetchImpl)
    const row = r.data?.[0]
    if (!row) return json({ error: 'Escrow not found' }, 404)
    if (row.buyer_id !== user.id && row.seller_id !== user.id) return json({ error: 'You are not part of this escrow' }, 403)
    return json({ escrow: serializeEscrow(row) })
  }
  m = path.match(/^\/escrow\/([^/]+)\/(approve|complete|dispute|cancel|confirm)$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleEscrowAction(request, env, user, decodeURIComponent(m[1]), m[2], fetchImpl)
  }

  // Conversations & Messages
  if (path === '/conversations' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const uid = encodeURIComponent(user.id)
    const r = await sbFetch(env, 'conversations?select=*&or=(participant_a.eq.' + uid + ',participant_b.eq.' + uid + ')&order=last_message_at.desc.nullslast', { privileged: true }, fetchImpl)
    return r.ok ? json({ conversations: r.data || [] }) : json({ error: 'Database unavailable' }, 503)
  }
  if (path === '/conversations' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    const body = await readJsonBody(request)
    const recipientId = body && typeof body.recipientId === 'string' ? body.recipientId : ''
    const content = body && typeof body.content === 'string' ? body.content.trim() : ''
    if (!UUID_RE.test(recipientId) || !content || content.length > 4000) return json({ error: 'Invalid recipientId or content' }, 400)
    if (recipientId === user.id) return json({ error: 'You cannot message yourself' }, 400)
    const [a, b] = [user.id, recipientId].sort()
    const listingId = body.listingId && UUID_RE.test(body.listingId) ? body.listingId : null
    const nowIso = new Date().toISOString()
    const cIns = await sbFetch(env, 'conversations', {
      method: 'POST', privileged: true, prefer: 'return=representation,resolution=merge-duplicates',
      body: { participant_a: a, participant_b: b, listing_id: listingId, last_message: content, last_message_at: nowIso, updated_at: nowIso },
    }, fetchImpl)
    const conv = cIns.data?.[0]
    if (!conv) return json({ error: 'Failed to create conversation' }, 503)
    const mIns = await sbFetch(env, 'messages', {
      method: 'POST', privileged: true, prefer: 'return=representation',
      body: { conversation_id: conv.id, sender_id: user.id, content, is_read: false, created_at: nowIso },
    }, fetchImpl)
    if (!mIns.ok || !mIns.data?.[0]) return json({ error: 'Failed to send message' }, 503)
    return json({ conversationId: conv.id, message: serializeMessage(mIns.data[0]) }, 201)
  }
  m = path.match(/^\/conversations\/([^/]+)\/messages$/)
  if (m && (method === 'GET' || method === 'POST')) {
    const denied = requireUser(); if (denied) return denied
    const convId = decodeURIComponent(m[1])
    if (!UUID_RE.test(convId)) return json({ error: 'Conversation not found' }, 404)
    const cr = await sbFetch(env, 'conversations?select=*&id=eq.' + encodeURIComponent(convId) + '&limit=1', { privileged: true }, fetchImpl)
    const conv = cr.data?.[0]
    if (!conv) return json({ error: 'Conversation not found' }, 404)
    if (conv.participant_a !== user.id && conv.participant_b !== user.id) return json({ error: 'Forbidden' }, 403)
    if (method === 'GET') {
      const mr = await sbFetch(env, 'messages?select=*&conversation_id=eq.' + encodeURIComponent(convId) + '&order=created_at.asc&limit=100', { privileged: true }, fetchImpl)
      return mr.ok ? json({ messages: (mr.data || []).map(serializeMessage) }) : json({ error: 'Database unavailable' }, 503)
    }
    const body = await readJsonBody(request)
    const content = body && typeof body.content === 'string' ? body.content.trim() : ''
    if (!content || content.length > 4000) return json({ error: 'Message content is required' }, 400)
    const nowIso = new Date().toISOString()
    const mIns = await sbFetch(env, 'messages', { method: 'POST', privileged: true, prefer: 'return=representation', body: { conversation_id: convId, sender_id: user.id, content, is_read: false, created_at: nowIso } }, fetchImpl)
    if (!mIns.ok || !mIns.data?.[0]) return json({ error: 'Failed to send message' }, 503)
    await sbFetch(env, 'conversations?id=eq.' + encodeURIComponent(convId), { method: 'PATCH', privileged: true, body: { last_message: content, last_message_at: nowIso, updated_at: nowIso } }, fetchImpl)
    return json({ message: serializeMessage(mIns.data[0]) }, 201)
  }

  // Notifications
  if (path === '/notifications' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100)
    const r = await sbFetch(env, 'notifications?select=*&user_id=eq.' + encodeURIComponent(user.id) + '&order=created_at.desc&limit=' + limit, { privileged: true }, fetchImpl)
    const rows = r.ok && Array.isArray(r.data) ? r.data.map(serializeNotification) : []
    const unread = rows.filter((x) => !x.isRead).length
    return json({ notifications: rows, unread, unread_count: unread })
  }
  if (path === '/notifications/read-all' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    await sbFetch(env, 'notifications?user_id=eq.' + encodeURIComponent(user.id), { method: 'PATCH', privileged: true, body: { is_read: true } }, fetchImpl)
    return json({ ok: true })
  }
  m = path.match(/^\/notifications\/([^/]+)\/read$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    const id = decodeURIComponent(m[1])
    if (!UUID_RE.test(id)) return json({ error: 'Notification not found' }, 404)
    const upd = await sbFetch(env, 'notifications?id=eq.' + encodeURIComponent(id) + '&user_id=eq.' + encodeURIComponent(user.id), { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { is_read: true } }, fetchImpl)
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Notification not found' }, 404)
    return json({ notification: serializeNotification(upd.data[0]) })
  }

  // Addresses
  if (path === '/addresses' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const r = await sbFetch(env, 'saved_addresses?select=*&user_id=eq.' + encodeURIComponent(user.id) + '&order=is_default.desc,created_at.desc', { privileged: true }, fetchImpl)
    return r.ok ? json({ addresses: (r.data || []).map(serializeAddress) }) : json({ error: 'Database unavailable' }, 503)
  }
  if (path === '/addresses' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    const b = await readJsonBody(request)
    if (!b || !b.fullName || !b.streetAddress || !b.city || !b.countryCode) return json({ error: 'Missing required address fields' }, 400)
    const ins = await sbFetch(env, 'saved_addresses', {
      method: 'POST', privileged: true, prefer: 'return=representation',
      body: { user_id: user.id, full_name: String(b.fullName).slice(0, 120), street_address: String(b.streetAddress).slice(0, 240), city: String(b.city).slice(0, 120), state_province: b.stateProvince ?? null, postal_code: b.postalCode ?? null, country_code: String(b.countryCode).slice(0, 8), phone_number: b.phoneNumber ?? null, is_default: Boolean(b.isDefault) },
    }, fetchImpl)
    return ins.ok && ins.data?.[0] ? json({ address: serializeAddress(ins.data[0]) }, 201) : json({ error: 'Failed to save address' }, 503)
  }

  // Pi U2A Listing Fee Payment handlers
  m = path.match(/^\/payments\/listing-fee\/(approve|complete|complete-incomplete)$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleListingFeePayment(request, env, user, m[1], fetchImpl)
  }

  return json({ error: 'Not found' }, 404)
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  const url = new URL(request.url)
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/ws') return json({ error: 'Not found' }, 404)
    try {
      return await handleApi(request, env, url, fetchImpl)
    } catch {
      return json({ error: 'Internal server error' }, 500)
    }
  }
  const assetRes = await env.ASSETS.fetch(request)
  if (assetRes.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) {
    const accept = request.headers.get('accept') || ''
    const last = url.pathname.split('/').pop() || ''
    if (!last.includes('.') && (accept.includes('text/html') || accept === '' || accept.includes('*/*'))) {
      const spa = await env.ASSETS.fetch(
        new Request(new URL('/index.html', url.origin), { method: 'GET', headers: request.headers }),
      )
      return applySecurityHeaders(spa)
    }
  }
  return applySecurityHeaders(assetRes)
}

export default {
  fetch(request, env) {
    return handleRequest(request, env)
  },
}
