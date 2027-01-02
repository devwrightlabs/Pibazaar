/**
 * PiBazaar Cloudflare Pages advanced-mode worker.
 *
 * Intercepts /api/* and serves it from Supabase (PostgREST) with Pi Auth ONLY
 * via the Pi Platform API (GET https://api.minepi.com/v2/me). Every other request is passed to
 * env.ASSETS.fetch(request) with SPA fallback and Pi Browser security headers.
 *
 * Environment variables (configured on the Cloudflare Pages project):
 *   SUPABASE_URL              (plain text)  — Supabase project URL
 *   SUPABASE_ANON_KEY         (secret)      — Public read-only PostgREST key
 *   SUPABASE_SERVICE_ROLE_KEY (secret)      — Service-role key for writes & user upsert
 *   SESSION_SECRET            (secret)      — HMAC-SHA256 signing key for session tokens
 *   PI_API_KEY                (secret, opt) — Pi Developer API key for U2A payments only
 *   PIPEG_API_URL             (plain, opt)  — PegPay merchant API base URL (live mode when set with key)
 *   PIPEG_API_KEY             (secret, opt) — PegPay merchant secret key (sk_*); unset => simulated PegPay adapter
 */

// Pi Platform API identity endpoint (Pi Developer Portal / sandbox.minepi.com tokens).
// Override with PI_ME_URL (full URL) or PI_API_BASE_URL (origin) for tests.
export const PI_PLATFORM_ME_URL = 'https://api.minepi.com/v2/me'
export const PI_ME_TIMEOUT_MS = 9000
export const PI_API_BASE = 'https://api.minepi.com/v2'
export const SESSION_COOKIE_NAME = 'pibazaar_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days

export const LISTING_FEE_PI = 0.5
export const PLATFORM_FEE_RATE = 0.02 // 2%
const PI_SCALE = 10_000 // 4 decimal places (0.0001 Pi)

export const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' https://sdk.minepi.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://socialchain.app",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()'

export const SECURITY_HEADERS = {
  'content-security-policy': CSP_HEADER,
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'permissions-policy': PERMISSIONS_POLICY,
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
const VALID_DISPUTE_REASON_CODES = new Set([
  'item_not_received',
  'item_not_as_described',
  'damaged_in_transit',
  'counterfeit_or_prohibited',
  'seller_unresponsive',
  'buyer_unresponsive',
  'other',
])
const VALID_EVIDENCE_TYPES = new Set(['photo', 'receipt', 'tracking', 'chat_screenshot', 'video', 'document', 'other'])
const VALID_DISPUTE_RESOLUTIONS = new Set(['evidence_requested', 'under_review', 'resolved_buyer', 'resolved_seller', 'closed'])
const COMPLETED_ESCROW_STATUSES = new Set(['released', 'completed', 'auto_released'])

export function isValidHttpUrl(v) {
  if (typeof v !== 'string' || v.length === 0 || v.length > 1000) return false
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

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

/** Display-only Pi formatting: trims trailing zeros ("1.0000" -> "1", "0.5000" -> "0.5"). Never used for math. */
export function formatPiDisplay(amountPi) {
  const exact = toPiDecimalString(typeof amountPi === 'string' ? Number(amountPi) : amountPi)
  return exact.includes('.') ? exact.replace(/0+$/, '').replace(/\.$/, '') : exact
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

// ─── Pi Platform Auth Verification ────────────────────────────────────────────

/** Resolve the Pi /v2/me URL, allowing env overrides for tests. */
export function resolvePiMeUrl(env = {}) {
  const direct = env && typeof env.PI_ME_URL === 'string' ? env.PI_ME_URL.trim() : ''
  if (direct) return direct
  const base = env && typeof env.PI_API_BASE_URL === 'string' ? env.PI_API_BASE_URL.trim().replace(/\/+$/, '') : ''
  if (base) return base.endsWith('/v2/me') ? base : base + '/v2/me'
  return PI_PLATFORM_ME_URL
}

/**
 * Verify a Pi SDK accessToken server-side with the Pi Platform API:
 * GET https://api.minepi.com/v2/me, Authorization: Bearer <accessToken>.
 * Trusts ONLY the uid/username Pi returns — never browser-supplied identity.
 */
export async function verifyPiPlatformMe(accessToken, fetchImpl = fetch, env = {}, timeoutMs = PI_ME_TIMEOUT_MS) {
  if (!accessToken || typeof accessToken !== 'string' || !accessToken.trim()) {
    return { ok: false, status: 400, error: 'Missing accessToken' }
  }
  const url = resolvePiMeUrl(env)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + accessToken.trim(),
        Accept: 'application/json',
      },
      signal: controller.signal,
    })
  } catch {
    return { ok: false, status: 503, error: 'Failed to verify Pi access token' }
  } finally {
    clearTimeout(timer)
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: 401, error: 'Failed to verify Pi access token' }
  }
  if (res.status !== 200) {
    // Other 4xx from Pi means the token was not accepted; 5xx is an upstream failure.
    const status = res.status >= 500 ? 502 : 401
    return { ok: false, status, error: 'Failed to verify Pi access token' }
  }

  const data = await res.json().catch(() => null)
  const uid = data && typeof data.uid === 'string' ? data.uid.trim() : ''
  const username = data && typeof data.username === 'string' ? data.username.trim() : ''
  if (!uid || !username) {
    return { ok: false, status: 502, error: 'Invalid Pi response: missing user identity' }
  }
  return { ok: true, user: { uid, username } }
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
  const { method = 'GET', body, privileged = false, prefer, headers = {}, signal } = opts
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
    ...(signal ? { signal } : {}),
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
  const isVerified = Boolean(row.is_verified)
  const isKycVerified = Boolean(row.is_kyc_verified)
  return {
    id: row.id,
    piUid: row.pi_uid ?? null,
    username: row.username ?? 'Pioneer',
    email: null,
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? null,
    walletAddress: row.wallet_address ?? row.pi_wallet_address ?? null,
    piWalletAddress: row.pi_wallet_address ?? row.wallet_address ?? null,
    isVerified,
    isKycVerified,
    verifiedPioneer: isVerified || isKycVerified,
    role: row.role ?? 'user',
    isSuspended: Boolean(row.is_suspended),
    trustScore: num(row.trust_score) ?? 0,
    reviewCount: Number(row.review_count ?? 0),
    totalSales: Number(row.total_sales ?? 0),
    themePreference: row.theme_preference ?? 'dark',
    jurisdictionMode: row.jurisdiction_mode ?? 'local',
    country: row.country ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializePublicUser(row) {
  const isVerified = Boolean(row.is_verified)
  const isKycVerified = Boolean(row.is_kyc_verified)
  return {
    id: row.id,
    username: row.username ?? 'Pioneer',
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? null,
    trustScore: num(row.trust_score) ?? 0,
    reviewCount: Number(row.review_count ?? 0),
    totalSales: Number(row.total_sales ?? 0),
    isVerified,
    isKycVerified,
    verifiedPioneer: isVerified || isKycVerified,
    createdAt: row.created_at ?? null,
  }
}

export function serializeSellerBadge(row) {
  if (!row) return null
  const isVerified = Boolean(row.is_verified ?? row.isVerified)
  const isKycVerified = Boolean(row.is_kyc_verified ?? row.isKycVerified)
  return {
    username: row.username ?? 'Pioneer',
    isVerified,
    isKycVerified,
    verifiedPioneer: isVerified || isKycVerified,
    trustScore: num(row.trust_score ?? row.trustScore) ?? 0,
    reviewCount: Number(row.review_count ?? row.reviewCount ?? 0),
  }
}

// ─── Read-only community showcase catalog (preview samples) ──────────────────
// Ported from the legacy Pages Functions catalog. Served ONLY from memory when
// Supabase has zero real active listings (or Supabase is not configured in local
// preview). Never written to the database, never purchasable.

export const SHOWCASE_SELLER_ID = '11111111-1111-4111-8111-111111111111'
const SHOWCASE_CREATED = '2026-06-01T12:00:00.000Z'
const SHOWCASE_SAMPLE_MESSAGE = 'Sample listings are preview-only and cannot be purchased'

const showcasePhoto = (id) => 'https://images.unsplash.com/' + id + '?auto=format&fit=crop&w=900&q=80'

export const SHOWCASE_ITEMS = [
  { id: '11111111-1111-4111-8111-111111111101', title: 'Everyday smartphone, unlocked', description: 'Community showcase — not a live offer. A clean photo-first example of a local electronics listing on BazaarNet.', priceInPi: 42, category: 'Electronics', condition: 'good', productType: 'physical', images: [showcasePhoto('photo-1511707171634-5f897ff02aa9')], city: 'Nassau', country: 'Bahamas', locationLat: 25.0443, locationLng: -77.3504 },
  { id: '11111111-1111-4111-8111-111111111102', title: 'Studio headphones', description: 'Community showcase — not a live offer. Sample listing so the marketplace is browsable before neighbors publish.', priceInPi: 18.5, category: 'Electronics', condition: 'like_new', productType: 'physical', images: [showcasePhoto('photo-1505740420928-5e560c06d30e')], city: 'Freeport', country: 'Bahamas', locationLat: 26.5333, locationLng: -78.7 },
  { id: '11111111-1111-4111-8111-111111111103', title: 'Weekend sneakers', description: 'Community showcase — not a live offer. Fashion card with a square product photo and a Pi price.', priceInPi: 12, category: 'Fashion', condition: 'good', productType: 'physical', images: [showcasePhoto('photo-1542291026-7eec264c27ff')], city: 'Nassau', country: 'Bahamas', locationLat: 25.0307, locationLng: -77.3941 },
  { id: '11111111-1111-4111-8111-111111111104', title: 'Mirrorless camera body', description: 'Community showcase — not a live offer. Example of a higher-priced local pickup listing.', priceInPi: 96, category: 'Electronics', condition: 'good', productType: 'physical', images: [showcasePhoto('photo-1516035069371-29a1b244cc32')], city: 'Marsh Harbour', country: 'Bahamas', locationLat: 26.5412, locationLng: -77.0636 },
  { id: '11111111-1111-4111-8111-111111111105', title: 'Potted olive tree', description: 'Community showcase — not a live offer. Home and garden sample for the neighborhood feed.', priceInPi: 7.25, category: 'Home', condition: 'new', productType: 'physical', images: [showcasePhoto('photo-1485955900006-10f4d324d411')], city: 'George Town', country: 'Bahamas', locationLat: 23.5036, locationLng: -75.7776 },
  { id: '11111111-1111-4111-8111-111111111106', title: 'City bicycle', description: 'Community showcase — not a live offer. Vehicles sample with a location pill.', priceInPi: 55, category: 'Vehicles', condition: 'good', productType: 'physical', images: [showcasePhoto('photo-1485965120184-e220f721d03e')], city: 'Nassau', country: 'Bahamas', locationLat: 25.079, locationLng: -77.419 },
  { id: '11111111-1111-4111-8111-111111111107', title: 'Ceramic pour-over set', description: 'Community showcase — not a live offer. A small home listing with a warm product photo.', priceInPi: 4.5, category: 'Home', condition: 'new', productType: 'physical', images: [showcasePhoto('photo-1495474472287-4d71bcdd2085')], city: "Governor's Harbour", country: 'Bahamas', locationLat: 25.1949, locationLng: -76.2447 },
  { id: '11111111-1111-4111-8111-111111111108', title: 'Paperback novel bundle', description: 'Community showcase — not a live offer. Books sample so an empty area never looks abandoned.', priceInPi: 3, category: 'Books', condition: 'good', productType: 'physical', images: [showcasePhoto('photo-1544947950-fa07a98d237f')], city: 'Freeport', country: 'Bahamas', locationLat: 26.523, locationLng: -78.678 },
]

const SHOWCASE_IDS = new Set(SHOWCASE_ITEMS.map((item) => item.id))

export function isShowcaseListingId(id) {
  return typeof id === 'string' && SHOWCASE_IDS.has(id.toLowerCase())
}

function isShowcaseRow(row) {
  return Boolean(row) && isShowcaseListingId(row.id)
}

function toShowcaseListing(item) {
  return {
    id: item.id,
    sellerId: SHOWCASE_SELLER_ID,
    title: item.title,
    description: item.description,
    priceInPi: item.priceInPi,
    category: item.category,
    condition: item.condition,
    productType: item.productType,
    status: 'active',
    images: item.images,
    locationLat: item.locationLat ?? null,
    locationLng: item.locationLng ?? null,
    city: item.city,
    country: item.country,
    originCountry: item.country,
    allowOffers: false,
    isBoosted: false,
    isProSeller: false,
    shippingCarrier: null,
    scheduledFor: null,
    sellerBadge: serializeSellerBadge({ username: 'Community Showcase', is_verified: false, is_kyc_verified: false, trust_score: 0, review_count: 0 }),
    deletedAt: null,
    createdAt: SHOWCASE_CREATED,
    updatedAt: SHOWCASE_CREATED,
    isSample: true,
    is_sample: true,
    showcase: true,
  }
}

function markSampleListing(listing) {
  const item = SHOWCASE_ITEMS.find((entry) => entry.id === String(listing.id || '').toLowerCase())
  // Stored showcase copies without coordinates use the in-memory catalog.
  // This only changes the response; the database is not modified.
  const location = item && (listing.locationLat == null || listing.locationLng == null)
    ? { locationLat: item.locationLat, locationLng: item.locationLng, city: item.city, country: item.country }
    : {}
  return { ...listing, ...location, allowOffers: false, isSample: true, is_sample: true, showcase: true }
}

function showcaseSeller() {
  return {
    id: SHOWCASE_SELLER_ID,
    username: 'Community Showcase',
    avatarUrl: null,
    bio: 'Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.',
    trustScore: 0,
    totalSales: 0,
    isVerified: false,
    isKycVerified: false,
    createdAt: SHOWCASE_CREATED,
  }
}

function showcasePublicUser() {
  const seller = showcaseSeller()
  return {
    id: seller.id,
    username: seller.username,
    avatarUrl: seller.avatarUrl,
    bio: seller.bio,
    trustScore: seller.trustScore,
    reviewCount: 0,
    totalSales: seller.totalSales,
    isVerified: false,
    isKycVerified: false,
    verifiedPioneer: false,
    createdAt: seller.createdAt,
    showcase: true,
  }
}

function supabaseReadConfigured(env) {
  return Boolean(env && env.SUPABASE_URL && sbKey(env, false))
}

/** True when Supabase holds at least one real (non-showcase) active listing. Null when unknown. */
async function hasRealActiveListings(env, fetchImpl) {
  const r = await sbFetch(
    env,
    'listings?select=id&deleted_at=is.null&or=(status.eq.active,and(status.is.null,is_active.eq.true))&id=not.in.(' + SHOWCASE_ITEMS.map((item) => item.id).join(',') + ')&limit=1',
    {},
    fetchImpl,
  ).catch(() => ({ ok: false, data: null }))
  if (!r.ok || !Array.isArray(r.data)) return null
  return r.data.length > 0
}

function queryShowcase(url, limit, offset) {
  const sp = url.searchParams
  const q = (sp.get('q') || sp.get('search') || '').trim().toLowerCase()
  const category = sp.get('category')
  const condition = sp.get('condition')
  const productType = sp.get('productType')
  const country = sp.get('country')
  const sellerId = sp.get('sellerId')
  const minPrice = sp.get('minPrice')
  const maxPrice = sp.get('maxPrice')
  const sort = sp.get('sort') || 'recent'

  let rows = SHOWCASE_ITEMS.map(toShowcaseListing)
  if (sellerId && sellerId !== SHOWCASE_SELLER_ID) rows = []
  if (q) rows = rows.filter((row) => row.title.toLowerCase().includes(q) || row.description.toLowerCase().includes(q))
  if (category && category !== 'All') rows = rows.filter((row) => row.category === category)
  if (condition) rows = rows.filter((row) => row.condition === condition)
  if (productType) rows = rows.filter((row) => row.productType === productType)
  if (country) rows = rows.filter((row) => row.country === country)
  const minN = minPrice !== null && minPrice !== '' ? Number(minPrice) : NaN
  const maxN = maxPrice !== null && maxPrice !== '' ? Number(maxPrice) : NaN
  if (Number.isFinite(minN)) rows = rows.filter((row) => row.priceInPi >= minN)
  if (Number.isFinite(maxN)) rows = rows.filter((row) => row.priceInPi <= maxN)
  if (sort === 'price_asc') rows.sort((a, b) => a.priceInPi - b.priceInPi)
  else if (sort === 'price_desc') rows.sort((a, b) => b.priceInPi - a.priceInPi)
  else if (sort === 'title') rows.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }) || String(a.id).localeCompare(String(b.id)))

  return json({
    listings: rows.slice(offset, offset + limit),
    total: rows.length,
    limit,
    offset,
    showcase: true,
    showcaseFallback: true,
  })
}

function showcaseDetailResponse(id) {
  const item = SHOWCASE_ITEMS.find((row) => row.id === String(id).toLowerCase())
  if (!item) return null
  return json({ listing: toShowcaseListing(item), seller: showcaseSeller(), showcase: true, showcaseFallback: true })
}

function sampleRejected() {
  return json({ error: SHOWCASE_SAMPLE_MESSAGE }, 400)
}


export function serializeListing(row, seller = null) {
  let images = Array.isArray(row.images) ? row.images.filter((x) => typeof x === 'string' && x) : []
  if (images.length === 0 && Array.isArray(row.image_urls)) {
    images = row.image_urls.filter((x) => typeof x === 'string' && x)
  }
  if (images.length === 0 && typeof row.image_url === 'string' && row.image_url) {
    images = [row.image_url]
  }
  const badgeSource = seller || row.seller || null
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
    sellerBadge: badgeSource ? serializeSellerBadge(badgeSource) : null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeEscrow(row) {
  const proofUrls = Array.isArray(row.delivery_proof_urls)
    ? row.delivery_proof_urls.filter((x) => typeof x === 'string' && x)
    : row.delivery_proof
      ? [row.delivery_proof]
      : []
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
    deliveryProof: row.delivery_proof ?? proofUrls[0] ?? null,
    deliveryProofUrls: proofUrls,
    deliveryProofNote: row.delivery_proof_note ?? null,
    deliveryProofSubmittedAt: row.delivery_proof_submitted_at ?? null,
    buyerConfirmedAt: row.buyer_confirmed_at ?? null,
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

export function serializeReview(row) {
  return {
    id: row.id,
    reviewerId: row.reviewer_id,
    revieweeId: row.reviewee_id,
    escrowId: row.escrow_id ?? null,
    reviewerRole: row.reviewer_role ?? 'buyer',
    rating: Number(row.rating ?? 0),
    comment: row.comment ?? null,
    sellerResponse: row.seller_response ?? null,
    sellerRespondedAt: row.seller_responded_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeSavedSearch(row) {
  return {
    id: row.id,
    userId: row.user_id,
    query: row.query ?? '',
    category: row.category ?? null,
    maxPricePi: num(row.max_price_pi),
    notifyEnabled: row.notify_enabled !== false,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeConversation(row) {
  return {
    id: row.id,
    participantA: row.participant_a ?? null,
    participantB: row.participant_b ?? null,
    listingId: row.listing_id ?? null,
    escrowId: row.escrow_id ?? null,
    lastMessage: row.last_message ?? null,
    lastMessageAt: row.last_message_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeDispute(row) {
  return {
    id: row.id,
    escrowId: row.escrow_id,
    openedBy: row.opened_by,
    reasonCode: row.reason_code,
    description: row.description ?? '',
    status: row.status ?? 'open',
    resolutionNote: row.resolution_note ?? null,
    resolvedBy: row.resolved_by ?? null,
    resolvedAt: row.resolved_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

export function serializeDisputeEvidence(row) {
  return {
    id: row.id,
    disputeId: row.dispute_id,
    submittedBy: row.submitted_by,
    evidenceType: row.evidence_type ?? 'photo',
    fileUrl: row.file_url,
    caption: row.caption ?? null,
    createdAt: row.created_at ?? null,
  }
}

export function serializeDisputeTimelineEvent(row) {
  return {
    id: row.id,
    disputeId: row.dispute_id,
    actorId: row.actor_id ?? null,
    eventType: row.event_type,
    summary: row.summary ?? '',
    createdAt: row.created_at ?? null,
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

  // Verify accessToken server-side with Pi Platform GET /v2/me. Ignore any browser-supplied uid/username.
  const verified = await verifyPiPlatformMe(body.accessToken, fetchImpl, env)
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

// Full list of categories used by a shop's active listings, independent of the
// current search, category filter, sort, or page, so the shop's category picker
// can offer every category even when only the first page is loaded.
async function shopCategoryList(env, sellerId, fetchImpl, showcase) {
  if (!sellerId) return undefined
  const showcaseCats = () =>
    sellerId !== SHOWCASE_SELLER_ID
      ? []
      : [...new Set(SHOWCASE_ITEMS.map(toShowcaseListing).map((row) => row.category).filter((c) => typeof c === 'string' && c))].sort()
  if (showcase || !supabaseReadConfigured(env)) return showcaseCats()
  if (!UUID_RE.test(sellerId)) return []
  const cats = new Set()
  const step = 1000
  for (let off = 0; off < 20000; off += step) {
    const q = 'listings?select=category&deleted_at=is.null&or=(status.eq.active,and(status.is.null,is_active.eq.true))&seller_id=eq.' + encodeURIComponent(sellerId) + '&order=category.asc&limit=' + step + '&offset=' + off
    const r = await sbFetch(env, q, {}, fetchImpl).catch(() => ({ ok: false }))
    if (!r.ok || !Array.isArray(r.data)) return undefined
    for (const row of r.data) if (typeof row.category === 'string' && row.category.trim()) cats.add(row.category)
    if (r.data.length < step) break
  }
  return [...cats].sort()
}

async function withShopCategories(response, env, url, fetchImpl) {
  const sellerId = url.searchParams.get('sellerId')
  if (!sellerId || !response || response.status !== 200) return response
  let body
  try {
    body = await response.clone().json()
  } catch {
    return response
  }
  if (!body || !Array.isArray(body.listings)) return response
  const categories = await shopCategoryList(env, sellerId, fetchImpl, body.showcase === true)
  if (!categories) return response
  return json({ ...body, categories }, 200)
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
  else if (sort === 'title') params.set('order', 'title.asc.nullslast,id.asc')
  else params.set('order', 'is_boosted.desc.nullslast,created_at.desc')
  params.set('limit', String(limit))
  params.set('offset', String(offset))

  if (!supabaseReadConfigured(env)) return queryShowcase(url, limit, offset)
  const r = await sbFetch(env, 'listings?' + params.toString(), { prefer: 'count=exact' }, fetchImpl)
  if (r.status === 416) return json({ listings: [], total: r.total, limit, offset })
  if (!r.ok || !Array.isArray(r.data)) return queryShowcase(url, limit, offset)
  const sellerMap = new Map()
  const sellerIds = [...new Set(r.data.map((row) => row.seller_id).filter((id) => typeof id === 'string' && UUID_RE.test(id)))]
  if (sellerIds.length > 0) {
    const uRes = await sbFetch(
      env,
      'users?select=id,username,is_verified,is_kyc_verified,trust_score,review_count&id=in.(' + sellerIds.map(encodeURIComponent).join(',') + ')',
      {},
      fetchImpl,
    ).catch(() => ({ ok: false, data: [] }))
    if (uRes.ok && Array.isArray(uRes.data)) {
      for (const u of uRes.data) sellerMap.set(u.id, u)
    }
  }
  const realRows = r.data.filter((row) => !isShowcaseRow(row))
  if (realRows.length === 0) {
    // No real rows on this page. If the marketplace has zero real active
    // listings overall, serve the read-only showcase catalog instead.
    const hasReal = await hasRealActiveListings(env, fetchImpl)
    if (hasReal === false) {
      if (r.data.length > 0) {
        // Showcase rows previously stored in the DB: label them as samples.
        return json({
          listings: r.data.map((row) => markSampleListing(serializeListing(row, sellerMap.get(row.seller_id) || null))),
          total: r.total,
          limit,
          offset,
          showcase: true,
          showcaseFallback: true,
        })
      }
      return queryShowcase(url, limit, offset)
    }
  }
  return json({
    listings: realRows.map((row) => serializeListing(row, sellerMap.get(row.seller_id) || null)),
    total: realRows.length === r.data.length ? r.total : realRows.length,
    limit,
    offset,
    showcase: false,
    showcaseFallback: false,
  })
}

async function handleGetListing(env, id, caller, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  if (isShowcaseListingId(id) && !supabaseReadConfigured(env)) {
    return showcaseDetailResponse(id)
  }
  const r = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1', {}, fetchImpl)
  if (!r.ok || !Array.isArray(r.data)) {
    const sample = isShowcaseListingId(id) ? showcaseDetailResponse(id) : null
    return sample || json({ error: 'Database unavailable' }, 503)
  }
  const row = r.data[0]
  if (!row && isShowcaseListingId(id)) {
    const sample = showcaseDetailResponse(id)
    if (sample) return sample
  }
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
  if (isShowcaseRow(row)) {
    return json({ listing: markSampleListing(serializeListing(row, seller)), seller: seller || showcaseSeller(), showcase: true, showcaseFallback: true })
  }
  return json({ listing: serializeListing(row, seller), seller })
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

  const updatedRow = upd.data[0]
  const oldPrice = num(existing.price_in_pi)
  const newPrice = d.priceInPi !== undefined ? Number(d.priceInPi) : oldPrice
  let priceDropped = false
  let notificationsSent = 0

  if (oldPrice !== null && newPrice !== null && toPiUnits(newPrice) < toPiUnits(oldPrice)) {
    priceDropped = true
    const nowIso = patch.updated_at
    await sbFetch(
      env,
      'listing_price_history',
      {
        method: 'POST',
        privileged: true,
        body: {
          listing_id: id,
          old_price_pi: toPiDecimalString(oldPrice),
          new_price_pi: toPiDecimalString(newPrice),
          changed_at: nowIso,
        },
      },
      fetchImpl,
    ).catch(() => null)

    const [favRes, searchRes] = await Promise.all([
      sbFetch(env, 'favorites?select=user_id&listing_id=eq.' + encodeURIComponent(id), { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
      sbFetch(env, 'saved_searches?select=id,user_id,query,category,max_price_pi&notify_enabled=eq.true', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
    ])

    const recipientIds = new Set()
    if (favRes.ok && Array.isArray(favRes.data)) {
      for (const f of favRes.data) {
        if (f.user_id && f.user_id !== user.id) recipientIds.add(f.user_id)
      }
    }
    if (searchRes.ok && Array.isArray(searchRes.data)) {
      const titleLower = String(updatedRow.title || existing.title || '').toLowerCase()
      const descLower = String(updatedRow.description || existing.description || '').toLowerCase()
      const catLower = String(updatedRow.category || existing.category || '').toLowerCase()
      for (const s of searchRes.data) {
        if (!s.user_id || s.user_id === user.id) continue
        if (s.category && String(s.category).toLowerCase() !== catLower) continue
        const sMax = num(s.max_price_pi)
        if (sMax !== null && toPiUnits(newPrice) > toPiUnits(sMax)) continue
        const q = String(s.query || '').trim().toLowerCase()
        if (q && !titleLower.includes(q) && !descLower.includes(q)) continue
        recipientIds.add(s.user_id)
      }
    }

    if (recipientIds.size > 0) {
      const oldStr = toPiDecimalString(oldPrice)
      const newStr = toPiDecimalString(newPrice)
      const rows = [...recipientIds].map((uid) => ({
        user_id: uid,
        type: 'price_drop',
        title: 'Price drop: ' + String(updatedRow.title || existing.title || 'Listing').slice(0, 80),
        body: 'Dropped from ' + formatPiDisplay(oldStr) + ' Pi to ' + formatPiDisplay(newStr) + ' Pi.',
        is_read: false,
        metadata: { listingId: id, oldPricePi: oldStr, newPricePi: newStr },
        created_at: nowIso,
      }))
      const nRes = await sbFetch(env, 'notifications', { method: 'POST', privileged: true, body: rows }, fetchImpl).catch(() => ({ ok: false }))
      if (nRes.ok) notificationsSent = rows.length
    }
  }

  return json({
    listing: serializeListing(updatedRow),
    ...(priceDropped ? { priceDropped: true, notificationsSent } : {}),
  })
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
  if (isShowcaseListingId(d.listingId)) return sampleRejected()

  const lr = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(d.listingId) + '&deleted_at=is.null&limit=1', { privileged: true }, fetchImpl)
  if (!lr.ok) return json({ error: 'Database unavailable' }, 503)
  const listing = Array.isArray(lr.data) ? lr.data[0] : null
  if (!listing || listing.status !== 'active') return json({ error: 'Listing is not available' }, 404)
  if (isShowcaseRow(listing)) return sampleRejected()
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

  if (action === 'delivery-proof') {
    if (escrow.seller_id !== user.id) return json({ error: 'Only the seller can submit delivery proof' }, 403)
    if (!['funded', 'shipped', 'delivered'].includes(escrow.status)) {
      return json({ error: 'Delivery proof can only be submitted for funded or shipped orders' }, 409)
    }
    const body = await readJsonBody(request)
    const rawUrls = body && Array.isArray(body.proofUrls) ? body.proofUrls : body && typeof body.proofUrl === 'string' ? [body.proofUrl] : []
    if (rawUrls.length === 0 || rawUrls.length > 6 || !rawUrls.every(isValidHttpUrl)) {
      return json({ error: 'Provide 1–6 valid http(s) photo proof URLs' }, 400)
    }
    const note = body && typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : null
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      {
        method: 'PATCH',
        privileged: true,
        prefer: 'return=representation',
        body: {
          delivery_proof: rawUrls[0],
          delivery_proof_urls: rawUrls,
          delivery_proof_note: note,
          delivery_proof_submitted_at: nowIso,
          status: 'delivered',
          updated_at: nowIso,
        },
      },
      fetchImpl,
    )
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to save delivery proof' }, 503)
    await sbFetch(env, 'notifications', {
      method: 'POST',
      privileged: true,
      body: {
        user_id: escrow.buyer_id,
        type: 'delivery_proof',
        title: 'Delivery proof uploaded',
        body: 'The seller submitted delivery proof. Inspect and confirm to release escrow.',
        is_read: false,
        metadata: { escrowId: id, listingId: escrow.listing_id, proofCount: rawUrls.length },
        created_at: nowIso,
      },
    }, fetchImpl).catch(() => null)
    return json({ escrow: serializeEscrow(upd.data[0]) })
  }

  if (action === 'confirm' || action === 'release') {
    if (escrow.buyer_id !== user.id) return json({ error: 'Only the buyer can confirm delivery and release escrow' }, 403)
    if (!['funded', 'shipped', 'delivered'].includes(escrow.status)) {
      return json({ error: 'Escrow cannot be released in its current state' }, 409)
    }
    const body = await readJsonBody(request)
    if (body && body.confirmed === false) {
      return json({ error: 'Buyer confirmation is required before releasing escrow' }, 400)
    }
    const hasProof =
      (Array.isArray(escrow.delivery_proof_urls) && escrow.delivery_proof_urls.length > 0) ||
      Boolean(escrow.delivery_proof)
    if (body && body.requireDeliveryProof === true && !hasProof) {
      return json({ error: 'Delivery proof must be submitted before releasing escrow' }, 409)
    }
    const upd = await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(id),
      {
        method: 'PATCH',
        privileged: true,
        prefer: 'return=representation',
        body: {
          status: 'released',
          buyer_confirmed_at: nowIso,
          released_at: nowIso,
          updated_at: nowIso,
        },
      },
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
      return json({ error: 'Expected listing fee of ' + LISTING_FEE_PI + ' Pi' }, 400)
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

// ─── Feature 1: Reviews & Trust Score Recalculation ──────────────────────────

async function handleCreateEscrowReview(request, env, user, escrowId, fetchImpl) {
  if (!UUID_RE.test(escrowId)) return json({ error: 'Escrow not found' }, 404)
  const eRes = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(escrowId) + '&limit=1', { privileged: true }, fetchImpl)
  if (!eRes.ok) return json({ error: 'Database unavailable' }, 503)
  const escrow = Array.isArray(eRes.data) ? eRes.data[0] : null
  if (!escrow) return json({ error: 'Escrow not found' }, 404)
  if (escrow.buyer_id !== user.id && escrow.seller_id !== user.id) {
    return json({ error: 'Only escrow participants can leave a review' }, 403)
  }
  if (!COMPLETED_ESCROW_STATUSES.has(escrow.status)) {
    return json({ error: 'Reviews can only be submitted after escrow is completed or released' }, 409)
  }

  const body = await readJsonBody(request)
  const rating = body ? Number(body.rating) : NaN
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return json({ error: 'rating must be an integer between 1 and 5' }, 400)
  }
  const comment = body && typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : null

  const existing = await sbFetch(
    env,
    'reviews?select=id&reviewer_id=eq.' + encodeURIComponent(user.id) + '&escrow_id=eq.' + encodeURIComponent(escrowId) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  if (existing.ok && Array.isArray(existing.data) && existing.data[0]) {
    return json({ error: 'You have already reviewed this escrow' }, 409)
  }

  const reviewerRole = escrow.buyer_id === user.id ? 'buyer' : 'seller'
  const revieweeId = reviewerRole === 'buyer' ? escrow.seller_id : escrow.buyer_id
  const nowIso = new Date().toISOString()

  const ins = await sbFetch(
    env,
    'reviews',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        reviewer_id: user.id,
        reviewee_id: revieweeId,
        escrow_id: escrowId,
        reviewer_role: reviewerRole,
        rating,
        comment,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) return json({ error: 'Failed to save review' }, 503)

  // Auto-recalculate reviewee trust_score & review_count
  const allRes = await sbFetch(
    env,
    'reviews?select=rating&reviewee_id=eq.' + encodeURIComponent(revieweeId),
    { privileged: true },
    fetchImpl,
  )
  const ratings = allRes.ok && Array.isArray(allRes.data)
    ? allRes.data.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5)
    : [rating]
  const count = ratings.length || 1
  const sum = ratings.reduce((acc, n) => acc + n, 0)
  const trustScore = Math.round((sum * 100) / count) / 100

  await sbFetch(
    env,
    'users?id=eq.' + encodeURIComponent(revieweeId),
    {
      method: 'PATCH',
      privileged: true,
      body: { trust_score: trustScore.toFixed(2), review_count: count, updated_at: nowIso },
    },
    fetchImpl,
  )

  return json({ review: serializeReview(ins.data[0]), trustScore, reviewCount: count }, 201)
}

async function handleReviewResponse(request, env, user, reviewId, fetchImpl) {
  if (!UUID_RE.test(reviewId)) return json({ error: 'Review not found' }, 404)
  const rRes = await sbFetch(env, 'reviews?select=*&id=eq.' + encodeURIComponent(reviewId) + '&limit=1', { privileged: true }, fetchImpl)
  const review = rRes.ok && Array.isArray(rRes.data) ? rRes.data[0] : null
  if (!review) return json({ error: 'Review not found' }, 404)
  if (review.reviewee_id !== user.id) return json({ error: 'Only the reviewed user can respond' }, 403)
  const body = await readJsonBody(request)
  const responseText = body && typeof body.response === 'string' ? body.response.trim() : ''
  if (!responseText || responseText.length > 1000) return json({ error: 'Response must be 1–1000 characters' }, 400)
  const nowIso = new Date().toISOString()
  const upd = await sbFetch(
    env,
    'reviews?id=eq.' + encodeURIComponent(reviewId),
    {
      method: 'PATCH',
      privileged: true,
      prefer: 'return=representation',
      body: { seller_response: responseText, seller_responded_at: nowIso, updated_at: nowIso },
    },
    fetchImpl,
  )
  if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to save response' }, 503)
  return json({ review: serializeReview(upd.data[0]) })
}

// ─── Feature 2: Saved Searches ───────────────────────────────────────────────

async function handleListSavedSearches(env, user, fetchImpl) {
  const r = await sbFetch(
    env,
    'saved_searches?select=*&user_id=eq.' + encodeURIComponent(user.id) + '&order=created_at.desc&limit=50',
    { privileged: true },
    fetchImpl,
  )
  if (!r.ok) return json({ error: 'Database unavailable' }, 503)
  return json({ savedSearches: (r.data || []).map(serializeSavedSearch) })
}

async function handleCreateSavedSearch(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 200) : ''
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 80) : null
  let maxPricePi = null
  if (body.maxPricePi !== undefined && body.maxPricePi !== null && body.maxPricePi !== '') {
    const p = Number(body.maxPricePi)
    if (!Number.isFinite(p) || p <= 0 || p > 1_000_000) {
      return json({ error: 'maxPricePi must be a valid positive number' }, 400)
    }
    maxPricePi = toPiDecimalString(p)
  }
  if (!query && !category && maxPricePi === null) {
    return json({ error: 'Provide at least a query, category, or maxPricePi' }, 400)
  }
  const notifyEnabled = body.notifyEnabled !== false
  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'saved_searches',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        user_id: user.id,
        query,
        category,
        max_price_pi: maxPricePi,
        notify_enabled: notifyEnabled,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) return json({ error: 'Failed to create saved search' }, 503)
  return json({ savedSearch: serializeSavedSearch(ins.data[0]) }, 201)
}

async function handleDeleteSavedSearch(env, user, id, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Saved search not found' }, 404)
  const cur = await sbFetch(env, 'saved_searches?select=id,user_id&id=eq.' + encodeURIComponent(id) + '&limit=1', { privileged: true }, fetchImpl)
  const row = cur.ok && Array.isArray(cur.data) ? cur.data[0] : null
  if (!row) return json({ error: 'Saved search not found' }, 404)
  if (row.user_id !== user.id) return json({ error: 'Forbidden' }, 403)
  const del = await sbFetch(env, 'saved_searches?id=eq.' + encodeURIComponent(id), { method: 'DELETE', privileged: true }, fetchImpl)
  if (!del.ok) return json({ error: 'Failed to delete saved search' }, 503)
  return json({ ok: true })
}

// ─── Feature 3: Recently Viewed & Personalized Discovery ───────────────────────

async function handleRecordListingView(env, listingId, caller, fetchImpl) {
  if (!UUID_RE.test(listingId)) return json({ error: 'Listing not found' }, 404)
  const lRes = await sbFetch(env, 'listings?select=id,status&id=eq.' + encodeURIComponent(listingId) + '&deleted_at=is.null&limit=1', {}, fetchImpl)
  const listing = lRes.ok && Array.isArray(lRes.data) ? lRes.data[0] : null
  if (!listing && isShowcaseListingId(listingId)) return json({ ok: true, listingId, trackedForUser: false, sample: true })
  if (!listing) return json({ error: 'Listing not found' }, 404)

  const nowIso = new Date().toISOString()
  await sbFetch(
    env,
    'listing_views',
    {
      method: 'POST',
      privileged: true,
      body: { listing_id: listingId, viewer_id: caller ? caller.id : null, viewed_at: nowIso },
    },
    fetchImpl,
  ).catch(() => null)

  if (caller) {
    await sbFetch(
      env,
      'recently_viewed?on_conflict=user_id,listing_id',
      {
        method: 'POST',
        privileged: true,
        prefer: 'resolution=merge-duplicates',
        body: { user_id: caller.id, listing_id: listingId, viewed_at: nowIso },
      },
      fetchImpl,
    ).catch(() => null)
  }

  return json({ ok: true, listingId, trackedForUser: Boolean(caller) })
}

async function handleRecentlyViewed(env, user, fetchImpl) {
  const r = await sbFetch(
    env,
    'recently_viewed?select=listing_id,viewed_at,listings(*)&user_id=eq.' + encodeURIComponent(user.id) + '&order=viewed_at.desc&limit=20',
    { privileged: true },
    fetchImpl,
  )
  if (!r.ok) return json({ error: 'Database unavailable' }, 503)
  const items = (r.data || [])
    .filter((row) => row.listings && row.listings.status !== 'removed' && !row.listings.deleted_at)
    .map((row) => ({
      listingId: row.listing_id,
      viewedAt: row.viewed_at,
      listing: serializeListing(row.listings),
    }))
  return json({ items })
}

async function handlePersonalizedDiscovery(env, caller, fetchImpl) {
  let recentlyViewed = []
  const categoryScores = new Map()

  if (caller) {
    const uid = encodeURIComponent(caller.id)
    const [rvRes, favRes, ssRes] = await Promise.all([
      sbFetch(env, 'recently_viewed?select=listing_id,viewed_at,listings(*)&user_id=eq.' + uid + '&order=viewed_at.desc&limit=12', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
      sbFetch(env, 'favorites?select=listing_id,listings(category)&user_id=eq.' + uid + '&limit=50', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
      sbFetch(env, 'saved_searches?select=category&user_id=eq.' + uid + '&limit=20', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
    ])

    if (rvRes.ok && Array.isArray(rvRes.data)) {
      for (const row of rvRes.data) {
        if (!row.listings || row.listings.deleted_at || row.listings.status === 'removed') continue
        const listing = serializeListing(row.listings)
        recentlyViewed.push({ listingId: row.listing_id, viewedAt: row.viewed_at, listing })
        if (listing.category) categoryScores.set(listing.category, (categoryScores.get(listing.category) || 0) + 1)
      }
    }
    if (favRes.ok && Array.isArray(favRes.data)) {
      for (const row of favRes.data) {
        const cat = row.listings?.category
        if (cat) categoryScores.set(cat, (categoryScores.get(cat) || 0) + 3)
      }
    }
    if (ssRes.ok && Array.isArray(ssRes.data)) {
      for (const row of ssRes.data) {
        if (row.category) categoryScores.set(row.category, (categoryScores.get(row.category) || 0) + 2)
      }
    }
  }

  const activeRes = await sbFetch(
    env,
    'listings?select=*&deleted_at=is.null&status=eq.active&order=is_boosted.desc.nullslast,created_at.desc&limit=60',
    {},
    fetchImpl,
  )
  const activeListings = activeRes.ok && Array.isArray(activeRes.data) ? activeRes.data.map((r) => serializeListing(r)) : []

  // Group active listings by category
  const byCategory = new Map()
  for (const item of activeListings) {
    const cat = item.category || 'Other'
    if (!byCategory.has(cat)) byCategory.set(cat, [])
    byCategory.get(cat).push(item)
  }

  // Rank categories: personalized score first, then listing count fallback
  let topCategories = [...categoryScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat)

  for (const [cat] of [...byCategory.entries()].sort((a, b) => b[1].length - a[1].length)) {
    if (!topCategories.includes(cat)) topCategories.push(cat)
  }
  topCategories = topCategories.slice(0, 6)

  const categoryRows = topCategories
    .map((category) => ({
      category,
      listings: (byCategory.get(category) || []).slice(0, 8),
    }))
    .filter((row) => row.listings.length > 0)

  return json({
    personalized: Boolean(caller && categoryScores.size > 0),
    recentlyViewed,
    topCategories,
    categoryRows,
  })
}

// ─── Feature 6: Shareable Listing Card (Pi Fireside & Social) ────────────────

const SAMPLE_SHARE_LABEL = 'Sample listing — not for sale'

function showcaseShareCardResponse(url, id) {
  const item = SHOWCASE_ITEMS.find((row) => row.id === String(id).toLowerCase())
  if (!item) return null
  const card = buildShareCard(url, toShowcaseListing(item), showcaseSeller().username, false)
  const description = SAMPLE_SHARE_LABEL + '. ' + card.ogMeta.description
  return json({
    shareCard: {
      ...card,
      showcase: true,
      description,
      firesideText: SAMPLE_SHARE_LABEL + '\n' + card.firesideText,
      ogMeta: {
        ...card.ogMeta,
        title: SAMPLE_SHARE_LABEL + ' — ' + card.ogMeta.title,
        description,
      },
    },
    showcase: true,
  })
}

function buildShareCard(url, listing, sellerUsername, isVerifiedSeller) {
  const priceFormatted = formatPiDisplay(listing.priceInPi) + ' Pi'
  const canonicalUrl = url.origin + '/products/' + encodeURIComponent(listing.id)
  const badgeTag = isVerifiedSeller ? ' [Verified Pioneer]' : ''
  const firesideText = [
    listing.title + ' — ' + priceFormatted,
    'Category: ' + listing.category + ' | Seller: @' + sellerUsername + badgeTag,
    canonicalUrl,
    '#BazaarNet #PiNetwork #PiFireside',
  ].join('\n')
  const ogDescription = (listing.description || listing.title).slice(0, 160)
  return {
    listingId: listing.id,
    title: listing.title,
    priceInPi: listing.priceInPi,
    status: listing.status,
    priceFormatted,
    sellerUsername,
    isVerifiedSeller,
    category: listing.category,
    canonicalUrl,
    firesideText,
    ogMeta: {
      title: listing.title + ' (' + priceFormatted + ') — BazaarNet',
      description: ogDescription,
      image: listing.images[0] || null,
      url: canonicalUrl,
      type: 'product',
    },
  }
}

async function handleListingShareCard(env, url, id, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  if (isShowcaseListingId(id) && !supabaseReadConfigured(env)) {
    const sample = showcaseShareCardResponse(url, id)
    if (sample) return sample
  }
  const r = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1', {}, fetchImpl)
  if (!r.ok || !Array.isArray(r.data)) {
    const sample = isShowcaseListingId(id) ? showcaseShareCardResponse(url, id) : null
    return sample || json({ error: 'Database unavailable' }, 503)
  }
  const row = r.data[0]
  if (!row && isShowcaseListingId(id)) {
    const sample = showcaseShareCardResponse(url, id)
    if (sample) return sample
  }
  if (!row || row.status === 'removed' || row.status === 'deleted' || row.status === 'draft') {
    return json({ error: 'Listing not found' }, 404)
  }
  if (isShowcaseRow(row)) {
    const sample = showcaseShareCardResponse(url, id)
    if (sample) return sample
  }

  let sellerUsername = 'Pioneer'
  let isVerifiedSeller = false
  if (row.seller_id && UUID_RE.test(row.seller_id)) {
    const uRes = await sbFetch(
      env,
      'users?select=id,username,is_verified,is_kyc_verified&id=eq.' + encodeURIComponent(row.seller_id) + '&limit=1',
      {},
      fetchImpl,
    ).catch(() => ({ ok: false, data: [] }))
    if (uRes.ok && Array.isArray(uRes.data) && uRes.data[0]) {
      sellerUsername = uRes.data[0].username || 'Pioneer'
      isVerifiedSeller = Boolean(uRes.data[0].is_verified || uRes.data[0].is_kyc_verified)
    }
  }

  const listing = serializeListing(row)
  return json({ shareCard: buildShareCard(url, listing, sellerUsername, isVerifiedSeller) })
}

// ─── Feature 7: Seller Analytics Dashboard ───────────────────────────────────

async function handleSellerAnalytics(env, user, fetchImpl) {
  const uid = encodeURIComponent(user.id)
  const [lRes, eRes] = await Promise.all([
    sbFetch(env, 'listings?select=id,title,category,status,price_in_pi&seller_id=eq.' + uid + '&deleted_at=is.null&order=created_at.desc&limit=200', { privileged: true }, fetchImpl),
    sbFetch(env, 'escrow_transactions?select=id,listing_id,amount_pi,platform_fee_pi,status&seller_id=eq.' + uid + '&limit=500', { privileged: true }, fetchImpl),
  ])
  if (!lRes.ok || !eRes.ok) return json({ error: 'Database unavailable' }, 503)

  const listings = Array.isArray(lRes.data) ? lRes.data : []
  const escrows = Array.isArray(eRes.data) ? eRes.data : []
  const listingIds = listings.map((l) => l.id).filter((id) => typeof id === 'string' && UUID_RE.test(id))

  let views = []
  let saves = []
  if (listingIds.length > 0) {
    const idList = listingIds.map(encodeURIComponent).join(',')
    const [vRes, fRes] = await Promise.all([
      sbFetch(env, 'listing_views?select=listing_id&listing_id=in.(' + idList + ')&limit=5000', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
      sbFetch(env, 'favorites?select=listing_id&listing_id=in.(' + idList + ')&limit=5000', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: [] })),
    ])
    if (vRes.ok && Array.isArray(vRes.data)) views = vRes.data
    if (fRes.ok && Array.isArray(fRes.data)) saves = fRes.data
  }

  const viewsByListing = new Map()
  for (const v of views) viewsByListing.set(v.listing_id, (viewsByListing.get(v.listing_id) || 0) + 1)

  const savesByListing = new Map()
  for (const s of saves) savesByListing.set(s.listing_id, (savesByListing.get(s.listing_id) || 0) + 1)

  const ordersByListing = new Map()
  const completedByListing = new Map()
  const revenueUnitsByListing = new Map()
  const feeUnitsByListing = new Map()

  let totalOrders = 0
  let completedOrders = 0
  let totalRevenueUnits = 0
  let totalFeeUnits = 0

  for (const e of escrows) {
    if (e.status === 'cancelled') continue
    totalOrders += 1
    ordersByListing.set(e.listing_id, (ordersByListing.get(e.listing_id) || 0) + 1)

    if (COMPLETED_ESCROW_STATUSES.has(e.status)) {
      completedOrders += 1
      completedByListing.set(e.listing_id, (completedByListing.get(e.listing_id) || 0) + 1)
      const amt = num(e.amount_pi) ?? 0
      const amtUnits = toPiUnits(amt)
      const feeUnits = toPiUnits(calculatePlatformFeePi(amt))
      totalRevenueUnits += amtUnits
      totalFeeUnits += feeUnits
      revenueUnitsByListing.set(e.listing_id, (revenueUnitsByListing.get(e.listing_id) || 0) + amtUnits)
      feeUnitsByListing.set(e.listing_id, (feeUnitsByListing.get(e.listing_id) || 0) + feeUnits)
    }
  }

  const totalViews = views.length
  const totalSaves = saves.length
  const conversionRate = totalViews > 0 ? Number((totalOrders / totalViews).toFixed(4)) : 0

  const perListing = listings.map((l) => {
    const lv = viewsByListing.get(l.id) || 0
    const ls = savesByListing.get(l.id) || 0
    const lo = ordersByListing.get(l.id) || 0
    const lc = completedByListing.get(l.id) || 0
    const revU = revenueUnitsByListing.get(l.id) || 0
    const feeU = feeUnitsByListing.get(l.id) || 0
    return {
      listingId: l.id,
      title: l.title ?? '',
      category: l.category ?? 'Other',
      status: mapStatus(l.status),
      views: lv,
      saves: ls,
      orders: lo,
      completedOrders: lc,
      conversionRate: lv > 0 ? Number((lo / lv).toFixed(4)) : 0,
      revenuePi: toPiDecimalString(fromPiUnits(revU)),
      netPayoutPi: toPiDecimalString(fromPiUnits(revU - feeU)),
    }
  })

  return json({
    totalViews,
    totalSaves,
    totalOrders,
    completedOrders,
    conversionRate,
    totalRevenuePi: toPiDecimalString(fromPiUnits(totalRevenueUnits)),
    platformFeesPi: toPiDecimalString(fromPiUnits(totalFeeUnits)),
    netPayoutPi: toPiDecimalString(fromPiUnits(totalRevenueUnits - totalFeeUnits)),
    listings: perListing,
  })
}

// ─── Feature 8: Structured Dispute Resolution Center ─────────────────────────

async function handleListDisputes(env, user, url, fetchImpl) {
  const statusFilter = url.searchParams.get('status')
  if (user.role === 'admin') {
    const qs = 'disputes?select=*&order=created_at.desc&limit=100' + (statusFilter ? '&status=eq.' + encodeURIComponent(statusFilter) : '')
    const r = await sbFetch(env, qs, { privileged: true }, fetchImpl)
    return r.ok ? json({ disputes: (r.data || []).map(serializeDispute) }) : json({ error: 'Database unavailable' }, 503)
  }

  const uid = encodeURIComponent(user.id)
  const eRes = await sbFetch(env, 'escrow_transactions?select=id&or=(buyer_id.eq.' + uid + ',seller_id.eq.' + uid + ')&limit=200', { privileged: true }, fetchImpl)
  if (!eRes.ok) return json({ error: 'Database unavailable' }, 503)
  const escrowIds = (eRes.data || []).map((e) => e.id).filter((id) => UUID_RE.test(id))
  if (escrowIds.length === 0) return json({ disputes: [] })

  const qs =
    'disputes?select=*&escrow_id=in.(' +
    escrowIds.map(encodeURIComponent).join(',') +
    ')' +
    (statusFilter ? '&status=eq.' + encodeURIComponent(statusFilter) : '') +
    '&order=created_at.desc&limit=100'
  const r = await sbFetch(env, qs, { privileged: true }, fetchImpl)
  return r.ok ? json({ disputes: (r.data || []).map(serializeDispute) }) : json({ error: 'Database unavailable' }, 503)
}

async function handleCreateDispute(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)
  const escrowId = typeof body.escrowId === 'string' ? body.escrowId : ''
  const reasonCode = typeof body.reasonCode === 'string' ? body.reasonCode : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''

  if (!UUID_RE.test(escrowId)) return json({ error: 'escrowId must be a valid UUID' }, 400)
  if (!VALID_DISPUTE_REASON_CODES.has(reasonCode)) return json({ error: 'Invalid reasonCode' }, 400)
  if (description.length < 10 || description.length > 2000) {
    return json({ error: 'description must be 10–2000 characters' }, 400)
  }

  const eRes = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(escrowId) + '&limit=1', { privileged: true }, fetchImpl)
  const escrow = eRes.ok && Array.isArray(eRes.data) ? eRes.data[0] : null
  if (!escrow) return json({ error: 'Escrow not found' }, 404)
  if (escrow.buyer_id !== user.id && escrow.seller_id !== user.id) {
    return json({ error: 'Only escrow participants can open a dispute' }, 403)
  }
  if (['released', 'completed', 'auto_released', 'cancelled'].includes(escrow.status)) {
    return json({ error: 'Escrow is already finalized' }, 409)
  }

  const existing = await sbFetch(env, 'disputes?select=id&escrow_id=eq.' + encodeURIComponent(escrowId) + '&limit=1', { privileged: true }, fetchImpl)
  if (existing.ok && Array.isArray(existing.data) && existing.data[0]) {
    return json({ error: 'A dispute already exists for this escrow' }, 409)
  }

  const nowIso = new Date().toISOString()
  const dIns = await sbFetch(
    env,
    'disputes',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        escrow_id: escrowId,
        opened_by: user.id,
        reason_code: reasonCode,
        description,
        status: 'open',
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!dIns.ok || !dIns.data?.[0]) return json({ error: 'Failed to open dispute' }, 503)
  const dispute = dIns.data[0]

  await sbFetch(
    env,
    'escrow_transactions?id=eq.' + encodeURIComponent(escrowId),
    { method: 'PATCH', privileged: true, body: { status: 'disputed', dispute_reason: description.slice(0, 1000), updated_at: nowIso } },
    fetchImpl,
  ).catch(() => null)

  const tIns = await sbFetch(
    env,
    'dispute_timeline_events',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        dispute_id: dispute.id,
        actor_id: user.id,
        event_type: 'dispute_opened',
        summary: 'Dispute opened (' + reasonCode + ')',
        created_at: nowIso,
      },
    },
    fetchImpl,
  )

  const otherParty = escrow.buyer_id === user.id ? escrow.seller_id : escrow.buyer_id
  await sbFetch(env, 'notifications', {
    method: 'POST',
    privileged: true,
    body: {
      user_id: otherParty,
      type: 'dispute_opened',
      title: 'A dispute was opened on your order',
      body: 'Reason: ' + reasonCode,
      is_read: false,
      metadata: { disputeId: dispute.id, escrowId },
      created_at: nowIso,
    },
  }, fetchImpl).catch(() => null)

  return json(
    {
      dispute: serializeDispute(dispute),
      timeline: tIns.ok && Array.isArray(tIns.data) ? tIns.data.map(serializeDisputeTimelineEvent) : [],
    },
    201,
  )
}

async function handleGetDispute(env, user, disputeId, fetchImpl) {
  if (!UUID_RE.test(disputeId)) return json({ error: 'Dispute not found' }, 404)
  const dRes = await sbFetch(env, 'disputes?select=*&id=eq.' + encodeURIComponent(disputeId) + '&limit=1', { privileged: true }, fetchImpl)
  const dispute = dRes.ok && Array.isArray(dRes.data) ? dRes.data[0] : null
  if (!dispute) return json({ error: 'Dispute not found' }, 404)

  const eRes = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(dispute.escrow_id) + '&limit=1', { privileged: true }, fetchImpl)
  const escrow = eRes.ok && Array.isArray(eRes.data) ? eRes.data[0] : null
  if (user.role !== 'admin' && (!escrow || (escrow.buyer_id !== user.id && escrow.seller_id !== user.id))) {
    return json({ error: 'Forbidden' }, 403)
  }

  const [evRes, tlRes] = await Promise.all([
    sbFetch(env, 'dispute_evidence?select=*&dispute_id=eq.' + encodeURIComponent(disputeId) + '&order=created_at.asc', { privileged: true }, fetchImpl),
    sbFetch(env, 'dispute_timeline_events?select=*&dispute_id=eq.' + encodeURIComponent(disputeId) + '&order=created_at.asc', { privileged: true }, fetchImpl),
  ])

  return json({
    dispute: serializeDispute(dispute),
    escrow: escrow ? serializeEscrow(escrow) : null,
    evidence: evRes.ok && Array.isArray(evRes.data) ? evRes.data.map(serializeDisputeEvidence) : [],
    timeline: tlRes.ok && Array.isArray(tlRes.data) ? tlRes.data.map(serializeDisputeTimelineEvent) : [],
  })
}

async function handleAddDisputeEvidence(request, env, user, disputeId, fetchImpl) {
  if (!UUID_RE.test(disputeId)) return json({ error: 'Dispute not found' }, 404)
  const dRes = await sbFetch(env, 'disputes?select=*&id=eq.' + encodeURIComponent(disputeId) + '&limit=1', { privileged: true }, fetchImpl)
  const dispute = dRes.ok && Array.isArray(dRes.data) ? dRes.data[0] : null
  if (!dispute) return json({ error: 'Dispute not found' }, 404)
  if (['resolved_buyer', 'resolved_seller', 'closed'].includes(dispute.status)) {
    return json({ error: 'Dispute is already resolved or closed' }, 409)
  }

  const eRes = await sbFetch(env, 'escrow_transactions?select=id,buyer_id,seller_id&id=eq.' + encodeURIComponent(dispute.escrow_id) + '&limit=1', { privileged: true }, fetchImpl)
  const escrow = eRes.ok && Array.isArray(eRes.data) ? eRes.data[0] : null
  if (user.role !== 'admin' && (!escrow || (escrow.buyer_id !== user.id && escrow.seller_id !== user.id))) {
    return json({ error: 'Forbidden' }, 403)
  }

  const body = await readJsonBody(request)
  const evidenceType = body && typeof body.evidenceType === 'string' ? body.evidenceType : 'photo'
  const fileUrl = body && typeof body.fileUrl === 'string' ? body.fileUrl.trim() : ''
  const caption = body && typeof body.caption === 'string' ? body.caption.trim().slice(0, 500) : null

  if (!VALID_EVIDENCE_TYPES.has(evidenceType)) return json({ error: 'Invalid evidenceType' }, 400)
  if (!isValidHttpUrl(fileUrl)) return json({ error: 'fileUrl must be a valid http(s) URL' }, 400)

  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'dispute_evidence',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        dispute_id: disputeId,
        submitted_by: user.id,
        evidence_type: evidenceType,
        file_url: fileUrl,
        caption,
        created_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !ins.data?.[0]) return json({ error: 'Failed to submit evidence' }, 503)

  if (dispute.status === 'evidence_requested') {
    await sbFetch(
      env,
      'disputes?id=eq.' + encodeURIComponent(disputeId),
      { method: 'PATCH', privileged: true, body: { status: 'under_review', updated_at: nowIso } },
      fetchImpl,
    ).catch(() => null)
  }

  const tIns = await sbFetch(
    env,
    'dispute_timeline_events',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        dispute_id: disputeId,
        actor_id: user.id,
        event_type: 'evidence_submitted',
        summary: 'Submitted ' + evidenceType + ' evidence' + (caption ? ': ' + caption.slice(0, 120) : ''),
        created_at: nowIso,
      },
    },
    fetchImpl,
  )

  return json(
    {
      evidence: serializeDisputeEvidence(ins.data[0]),
      timelineEvent: tIns.ok && tIns.data?.[0] ? serializeDisputeTimelineEvent(tIns.data[0]) : null,
    },
    201,
  )
}

async function handleResolveDispute(request, env, user, disputeId, fetchImpl) {
  if (user.role !== 'admin') {
    return json({ error: 'Admin privileges required to resolve disputes' }, 403)
  }
  if (!UUID_RE.test(disputeId)) return json({ error: 'Dispute not found' }, 404)
  const dRes = await sbFetch(env, 'disputes?select=*&id=eq.' + encodeURIComponent(disputeId) + '&limit=1', { privileged: true }, fetchImpl)
  const dispute = dRes.ok && Array.isArray(dRes.data) ? dRes.data[0] : null
  if (!dispute) return json({ error: 'Dispute not found' }, 404)

  const body = await readJsonBody(request)
  const resolution = body && typeof body.resolution === 'string' ? body.resolution : ''
  const resolutionNote = body && typeof body.resolutionNote === 'string' ? body.resolutionNote.trim() : ''

  if (!VALID_DISPUTE_RESOLUTIONS.has(resolution)) return json({ error: 'Invalid resolution status' }, 400)
  if (!resolutionNote || resolutionNote.length > 2000) {
    return json({ error: 'resolutionNote is required (1–2000 chars)' }, 400)
  }

  const nowIso = new Date().toISOString()
  const isTerminal = ['resolved_buyer', 'resolved_seller', 'closed'].includes(resolution)
  const upd = await sbFetch(
    env,
    'disputes?id=eq.' + encodeURIComponent(disputeId),
    {
      method: 'PATCH',
      privileged: true,
      prefer: 'return=representation',
      body: {
        status: resolution,
        resolution_note: resolutionNote,
        resolved_by: user.id,
        ...(isTerminal ? { resolved_at: nowIso } : {}),
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to update dispute' }, 503)

  const eRes = await sbFetch(env, 'escrow_transactions?select=id,buyer_id,seller_id&id=eq.' + encodeURIComponent(dispute.escrow_id) + '&limit=1', { privileged: true }, fetchImpl)
  const escrow = eRes.ok && Array.isArray(eRes.data) ? eRes.data[0] : null

  if (escrow && resolution === 'resolved_seller') {
    await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(escrow.id),
      { method: 'PATCH', privileged: true, body: { status: 'released', released_at: nowIso, updated_at: nowIso } },
      fetchImpl,
    ).catch(() => null)
  } else if (escrow && resolution === 'resolved_buyer') {
    await sbFetch(
      env,
      'escrow_transactions?id=eq.' + encodeURIComponent(escrow.id),
      { method: 'PATCH', privileged: true, body: { status: 'cancelled', updated_at: nowIso } },
      fetchImpl,
    ).catch(() => null)
  }

  const tIns = await sbFetch(
    env,
    'dispute_timeline_events',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        dispute_id: disputeId,
        actor_id: user.id,
        event_type: isTerminal ? 'dispute_resolved' : 'status_changed',
        summary: 'Moderator set status to ' + resolution + ': ' + resolutionNote.slice(0, 160),
        created_at: nowIso,
      },
    },
    fetchImpl,
  )

  if (escrow) {
    const notifyRows = [escrow.buyer_id, escrow.seller_id].filter(Boolean).map((uid) => ({
      user_id: uid,
      type: 'dispute_resolved',
      title: 'Dispute update: ' + resolution,
      body: resolutionNote.slice(0, 200),
      is_read: false,
      metadata: { disputeId, escrowId: escrow.id, resolution },
      created_at: nowIso,
    }))
    if (notifyRows.length > 0) {
      await sbFetch(env, 'notifications', { method: 'POST', privileged: true, body: notifyRows }, fetchImpl).catch(() => null)
    }
  }

  return json({
    dispute: serializeDispute(upd.data[0]),
    timelineEvent: tIns.ok && tIns.data?.[0] ? serializeDisputeTimelineEvent(tIns.data[0]) : null,
  })
}

// ─── PegPay settlement rail (optional) ─────────────────────────────────────────
//
// PegPay (DevWright Labs' dollar-pegged payment rails) is offered as an OPTIONAL
// settlement rail next to the default Pi Wallet escrow flow.
//
// Pi Bazaar listings are priced in Pi, and Terms §4 says the buyer pays exactly
// the item price shown at checkout (the 2% platform fee is deducted from the
// seller's payout, never added to the buyer). PegPay's POST /v1/quotes converts a
// USD amount into Pi at a locked rate, which would change the Pi amount the
// buyer pays. So Pi Bazaar never re-prices through a USD quote: the PegPay
// settlement amount is always the listing's exact Pi price (integer 1e-4 units).
//
// Adapter selection is a pure env-var flip (zero code changes):
//   PIPEG_API_URL + PIPEG_API_KEY set  -> mode "live"      (PegPay Mainnet merchant API)
//   otherwise                         -> mode "simulated" (local simulated adapter)
// The live adapter authenticates to PegPay (GET /v1/catalog with the merchant
// key) before recording a settlement, and never moves Pi by itself.

export const PIPEG_KIND = 'pipeg_checkout'

export function resolvePegPayMode(env) {
  const url = String(env?.PEGPAY_API_URL ?? env?.PIPEG_API_URL ?? env?.PIPEQ_API_URL ?? '').trim()
  const key = String(env?.PEGPAY_API_KEY ?? env?.PIPEG_API_KEY ?? env?.PIPEQ_API_KEY ?? '').trim()
  return url && key ? 'live' : 'simulated'
}

/** Deterministic PegPay payment id for one buyer + listing (idempotency key). */
export function pipegPaymentId(listingId, buyerId) {
  return 'pipeg_' + String(listingId).toLowerCase() + '_' + String(buyerId).toLowerCase()
}

export function pipegQuoteId(listingId, buyerId) {
  return 'pipeg_quote_' + String(listingId).toLowerCase() + '_' + String(buyerId).toLowerCase()
}

/** Exact Terms §4 breakdown for a Pi-priced listing, in integer 1e-4 Pi units. */
export function buildPegPayBreakdown(pricePi) {
  const units = toPiUnits(Number(pricePi))
  if (!Number.isInteger(units) || units <= 0) throw new Error('Invalid Pi amount')
  const feeUnits = Math.round((units * 2) / 100)
  return {
    itemPricePi: toPiDecimalString(fromPiUnits(units)),
    buyerFeePi: '0.0000',
    buyerTotalPi: toPiDecimalString(fromPiUnits(units)),
    platformFeePi: toPiDecimalString(fromPiUnits(feeUnits)),
    sellerPayoutPi: toPiDecimalString(fromPiUnits(units - feeUnits)),
    listingFeePi: toPiDecimalString(LISTING_FEE_PI),
    currency: 'PI',
    terms: 'Terms §4: buyer pays the item price; 2% platform fee is deducted from the seller payout.',
  }
}

async function pipegLiveCheck(env, fetchImpl) {
  const base = String(env?.PEGPAY_API_URL ?? env?.PIPEG_API_URL ?? env?.PIPEQ_API_URL ?? '').trim().replace(/\/+$/, '')
  const key = String(env?.PEGPAY_API_KEY ?? env?.PIPEG_API_KEY ?? env?.PIPEQ_API_KEY ?? '').trim()
  try {
    const res = await fetchImpl(base + '/v1/catalog', {
      method: 'GET',
      headers: { authorization: 'Bearer ' + key, accept: 'application/json' },
    })
    if (!res.ok) return { ok: false, status: 502 }
    return { ok: true }
  } catch {
    return { ok: false, status: 502 }
  }
}

async function loadPegPayListing(env, listingId, user, fetchImpl) {
  if (!UUID_RE.test(listingId)) return { error: json({ error: 'listingId must be a valid UUID' }, 400) }
  if (isShowcaseListingId(listingId)) return { error: sampleRejected() }
  const lr = await sbFetch(env, 'listings?select=*&id=eq.' + encodeURIComponent(listingId) + '&deleted_at=is.null&limit=1', { privileged: true }, fetchImpl)
  if (!lr.ok) return { error: json({ error: 'Database unavailable' }, 503) }
  const listing = Array.isArray(lr.data) ? lr.data[0] : null
  if (!listing || listing.status !== 'active') return { error: json({ error: 'Listing is not available' }, 404) }
  if (isShowcaseRow(listing)) return { error: sampleRejected() }
  if (listing.seller_id === user.id) return { error: json({ error: 'You cannot buy your own listing' }, 400) }
  const price = num(listing.price_in_pi) ?? num(listing.price_pi) ?? 0
  if (!(price > 0)) return { error: json({ error: 'Listing has an invalid price' }, 400) }
  return { listing, price }
}

async function loadPegPayEvent(env, paymentId, fetchImpl) {
  const ev = await sbFetch(env, 'pi_payment_events?select=*&payment_id=eq.' + encodeURIComponent(paymentId) + '&limit=1', { privileged: true }, fetchImpl)
  if (!ev.ok) return { ok: false, row: null }
  return { ok: true, row: Array.isArray(ev.data) ? ev.data[0] ?? null : null }
}

function serializePegPayPayment(row, mode) {
  return {
    paymentId: row.payment_id,
    status: row.status,
    amountPi: toPiDecimalString(num(row.amount_pi) ?? 0),
    listingId: row.listing_id ?? null,
    escrowId: row.escrow_id ?? null,
    txid: row.txid ?? null,
    rail: 'pipeg',
    mode,
  }
}

function handlePegPayStatus(env) {
  const mode = resolvePegPayMode(env)
  return json({
    rail: 'pipeg',
    mode,
    simulated: mode === 'simulated',
    settlement: 'pi_denominated',
    endpoints: {
      quote: 'GET /api/payments/pipeg/quote?listingId=<uuid>',
      initiate: 'POST /api/payments/pipeg/initiate',
      confirm: 'POST /api/payments/pipeg/confirm',
    },
  })
}

async function handlePegPayQuote(env, user, url, fetchImpl) {
  const listingId = (url.searchParams.get('listingId') || '').trim()
  const loaded = await loadPegPayListing(env, listingId, user, fetchImpl)
  if (loaded.error) return loaded.error
  const mode = resolvePegPayMode(env)
  if (mode === 'live') {
    const chk = await pipegLiveCheck(env, fetchImpl)
    if (!chk.ok) return json({ error: 'PegPay live settlement is unavailable right now. Try again shortly.' }, 502)
  }
  return json({
    rail: 'pipeg',
    mode,
    simulated: mode === 'simulated',
    quoteId: pipegQuoteId(loaded.listing.id, user.id),
    paymentId: pipegPaymentId(loaded.listing.id, user.id),
    listingId: loaded.listing.id,
    breakdown: buildPegPayBreakdown(loaded.price),
  })
}

async function handlePegPayInitiate(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  const listingId = body && typeof body.listingId === 'string' ? body.listingId.trim() : ''
  const loaded = await loadPegPayListing(env, listingId, user, fetchImpl)
  if (loaded.error) return loaded.error
  const { listing, price } = loaded
  const mode = resolvePegPayMode(env)
  if (mode === 'live') {
    const chk = await pipegLiveCheck(env, fetchImpl)
    if (!chk.ok) return json({ error: 'PegPay live settlement is unavailable right now. Try again shortly.' }, 502)
  }
  const breakdown = buildPegPayBreakdown(price)
  const paymentId = pipegPaymentId(listing.id, user.id)

  const existing = await loadPegPayEvent(env, paymentId, fetchImpl)
  if (!existing.ok) return json({ error: 'Database unavailable' }, 503)
  if (existing.row && existing.row.user_id && existing.row.user_id !== user.id) {
    return json({ error: 'Payment not found' }, 404)
  }
  if (existing.row && (existing.row.status === 'initiated' || existing.row.status === 'completed')) {
    let escrow = null
    if (existing.row.escrow_id) {
      const er = await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(existing.row.escrow_id) + '&limit=1', { privileged: true }, fetchImpl)
      escrow = er.ok && Array.isArray(er.data) ? er.data[0] ?? null : null
    }
    return json({
      rail: 'pipeg', mode, simulated: mode === 'simulated', idempotent: true,
      payment: serializePegPayPayment(existing.row, mode),
      escrow: escrow ? serializeEscrow(escrow) : null,
      breakdown,
    })
  }

  // Reuse an open escrow for this buyer + listing, otherwise create one (pending).
  const nowIso = new Date().toISOString()
  let escrow = null
  const open = await sbFetch(
    env,
    'escrow_transactions?select=*&listing_id=eq.' + encodeURIComponent(listing.id) + '&buyer_id=eq.' + encodeURIComponent(user.id) + '&status=eq.pending&order=created_at.desc&limit=1',
    { privileged: true },
    fetchImpl,
  )
  if (open.ok && Array.isArray(open.data) && open.data[0]) escrow = open.data[0]
  if (!escrow) {
    const ins = await sbFetch(env, 'escrow_transactions', {
      method: 'POST', privileged: true, prefer: 'return=representation',
      body: {
        listing_id: listing.id,
        buyer_id: user.id,
        seller_id: listing.seller_id,
        amount_pi: breakdown.buyerTotalPi,
        platform_fee_pi: breakdown.platformFeePi,
        status: 'pending',
        release_type: listing.product_type === 'digital' ? 'digital' : 'shipping',
        shipping_carrier: listing.shipping_carrier ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    }, fetchImpl)
    if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) return json({ error: 'Failed to create order' }, 503)
    escrow = ins.data[0]
  }

  const rec = await sbFetch(env, 'pi_payment_events', {
    method: 'POST', privileged: true, prefer: 'resolution=merge-duplicates,return=representation',
    body: {
      payment_id: paymentId,
      kind: PIPEG_KIND,
      status: 'initiated',
      amount_pi: breakdown.buyerTotalPi,
      listing_id: listing.id,
      escrow_id: escrow.id,
      user_id: user.id,
      updated_at: nowIso,
    },
  }, fetchImpl)
  if (!rec.ok) return json({ error: 'Failed to record PegPay payment' }, 503)
  const row = Array.isArray(rec.data) && rec.data[0] ? rec.data[0] : {
    payment_id: paymentId, status: 'initiated', amount_pi: breakdown.buyerTotalPi, listing_id: listing.id, escrow_id: escrow.id, user_id: user.id,
  }
  return json({
    rail: 'pipeg', mode, simulated: mode === 'simulated', idempotent: false,
    payment: serializePegPayPayment(row, mode),
    escrow: serializeEscrow(escrow),
    breakdown,
  }, 201)
}

async function handlePegPayConfirm(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  const paymentId = body && typeof body.paymentId === 'string' ? body.paymentId.trim().toLowerCase() : ''
  if (!/^pipeg_[0-9a-f-]{36}_[0-9a-f-]{36}$/.test(paymentId)) return json({ error: 'Invalid paymentId' }, 400)
  const txid = body && typeof body.txid === 'string' && body.txid.trim() ? body.txid.trim().slice(0, 200) : null

  const found = await loadPegPayEvent(env, paymentId, fetchImpl)
  if (!found.ok) return json({ error: 'Database unavailable' }, 503)
  const ev = found.row
  if (!ev || ev.kind !== PIPEG_KIND || ev.user_id !== user.id) return json({ error: 'Payment not found' }, 404)

  const mode = resolvePegPayMode(env)
  const er = ev.escrow_id
    ? await sbFetch(env, 'escrow_transactions?select=*&id=eq.' + encodeURIComponent(ev.escrow_id) + '&limit=1', { privileged: true }, fetchImpl)
    : { ok: true, data: [] }
  let escrow = er.ok && Array.isArray(er.data) ? er.data[0] ?? null : null

  if (ev.status === 'completed') {
    return json({ rail: 'pipeg', mode, simulated: mode === 'simulated', idempotent: true, payment: serializePegPayPayment(ev, mode), escrow: escrow ? serializeEscrow(escrow) : null })
  }
  if (mode === 'live') {
    const chk = await pipegLiveCheck(env, fetchImpl)
    if (!chk.ok) return json({ error: 'PegPay live settlement is unavailable right now. Try again shortly.' }, 502)
    // Live settlement must be backed by a real Pi transaction id.
    if (!txid) return json({ error: 'Missing txid for live PegPay settlement' }, 400)
  }
  if (escrow && escrow.buyer_id !== user.id) return json({ error: 'Payment not found' }, 404)
  if (escrow && !['pending', 'funded'].includes(escrow.status)) return json({ error: 'Order is not awaiting payment' }, 409)

  // Exact-amount guard: the settled amount must equal the order amount (integer units).
  const settledUnits = toPiUnits(num(ev.amount_pi) ?? 0)
  if (escrow && toPiUnits(num(escrow.amount_pi) ?? 0) !== settledUnits) {
    return json({ error: 'Payment amount does not match the order total' }, 409)
  }

  const nowIso = new Date().toISOString()
  const finalTxid = txid ?? (mode === 'simulated' ? 'sim_' + paymentId : null)
  if (escrow && escrow.status === 'pending') {
    const upd = await sbFetch(env, 'escrow_transactions?id=eq.' + encodeURIComponent(escrow.id), {
      method: 'PATCH', privileged: true, prefer: 'return=representation',
      body: { status: 'funded', pi_payment_id: paymentId, pi_txid: finalTxid, updated_at: nowIso },
    }, fetchImpl)
    if (!upd.ok || !upd.data?.[0]) return json({ error: 'Failed to fund escrow' }, 503)
    escrow = upd.data[0]
  }
  const done = await sbFetch(env, 'pi_payment_events?payment_id=eq.' + encodeURIComponent(paymentId), {
    method: 'PATCH', privileged: true, prefer: 'return=representation',
    body: { status: 'completed', txid: finalTxid, updated_at: nowIso },
  }, fetchImpl)
  if (!done.ok) return json({ error: 'Failed to record PegPay settlement' }, 503)
  const row = Array.isArray(done.data) && done.data[0] ? done.data[0] : { ...ev, status: 'completed', txid: finalTxid }
  return json({ rail: 'pipeg', mode, simulated: mode === 'simulated', idempotent: false, payment: serializePegPayPayment(row, mode), escrow: escrow ? serializeEscrow(escrow) : null })
}


// ─── Fail-Closed Feature Flags (Wave 1A shell) ───────────────────────────────
// Spec: FEATURE_FLAGS_SPEC.md §3–§4. Every flag defaults to false. Missing DB,
// missing table, or any read error resolves to false / degraded — never true.

export const FEATURE_FLAG_CATALOG = Object.freeze({
  saved_searches: { compliance_tier: 0, description: 'Save mobile filter and category presets as saved searches.' },
  seller_response_badge: { compliance_tier: 0, description: 'Computed median seller reply-speed badge on listings.' },
  featured_listings: { compliance_tier: 1, description: 'Featured listing slots (Tier 1 monetization — paused).' },
})
export const FEATURE_FLAG_KEYS = Object.freeze(Object.keys(FEATURE_FLAG_CATALOG))
const FEATURE_KEY_RE = /^[a-z0-9_]{2,64}$/
const FEATURE_FLAG_COLUMNS = 'key,enabled,stage,compliance_tier,requires_legal_signoff,legal_signoff_ref,description,updated_by,updated_at'

function tier2Unlocked(env) {
  return String(env?.ALLOW_TIER2_FLAGS || '').trim() === 'true'
}

function tier1Unpaused(env) {
  // Tier 1 monetization stays paused unless the owner explicitly unpauses it server-side.
  return String(env?.ALLOW_TIER1_FLAGS || '').trim() === 'true'
}

function isTier2Row(row) {
  return Number(row?.compliance_tier) === 2 || row?.requires_legal_signoff === true || row?.requires_legal_signoff === 1
}

function rowEnabled(row, env) {
  if (!row) return false
  const on = row.enabled === true || row.enabled === 1
  if (!on) return false
  if (isTier2Row(row)) {
    const ref = typeof row.legal_signoff_ref === 'string' ? row.legal_signoff_ref.trim() : ''
    if (!ref || !tier2Unlocked(env)) return false
  }
  if (Number(row.compliance_tier) === 1 && !tier1Unpaused(env)) return false
  return true
}

function defaultFlagMap() {
  const flags = {}
  for (const key of FEATURE_FLAG_KEYS) flags[key] = false
  return flags
}

// Isolate-level 30s TTL cache of feature_flags rows, keyed by Supabase URL.
// Only successful reads are cached (degraded/error results are never cached), and
// every successful admin PATCH invalidates the entry for that Supabase URL.
export const FEATURE_FLAG_CACHE_TTL_MS = 30_000
const featureFlagRowsCache = new Map()

export function clearFeatureFlagCache(env) {
  if (env && env.SUPABASE_URL) featureFlagRowsCache.delete(String(env.SUPABASE_URL))
  else featureFlagRowsCache.clear()
}

/**
 * Reads all feature flag rows, using the 30s cache when fresh.
 * Returns { ok, rows, cached }. Never throws. Failures are not cached.
 * Cache entries are scoped to the Supabase URL and the fetch implementation,
 * so independent callers never share rows.
 */
async function readFeatureFlagRows(env, fetchImpl) {
  if (!env?.SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY)) {
    return { ok: false, rows: null, cached: false }
  }
  const cacheKey = String(env.SUPABASE_URL)
  const implKey = typeof fetchImpl === 'function' ? fetchImpl : fetch
  let bucket = featureFlagRowsCache.get(cacheKey)
  const hit = bucket ? bucket.get(implKey) : undefined
  if (hit && Date.now() - hit.at < FEATURE_FLAG_CACHE_TTL_MS) {
    return { ok: true, rows: hit.rows, cached: true }
  }
  if (hit && bucket) bucket.delete(implKey)
  try {
    const r = await sbFetch(
      env,
      'feature_flags?select=' + FEATURE_FLAG_COLUMNS + '&order=key.asc',
      {},
      fetchImpl,
    )
    if (!r.ok || !Array.isArray(r.data)) return { ok: false, rows: null, cached: false }
    const rows = r.data.filter((row) => row && typeof row.key === 'string')
    if (!bucket) {
      bucket = new WeakMap()
      featureFlagRowsCache.set(cacheKey, bucket)
    }
    bucket.set(implKey, { at: Date.now(), rows })
    return { ok: true, rows, cached: false }
  } catch {
    return { ok: false, rows: null, cached: false }
  }
}

/** Fail-closed single flag read. Never throws. */
export async function isFeatureEnabled(env, key, fetchImpl = fetch) {
  if (!key || typeof key !== 'string' || !FEATURE_KEY_RE.test(key)) return false
  if (!Object.prototype.hasOwnProperty.call(FEATURE_FLAG_CATALOG, key)) return false
  const r = await readFeatureFlagRows(env, fetchImpl)
  if (!r.ok) return false
  const row = r.rows.find((item) => item.key === key)
  if (!row) return false
  return rowEnabled(row, env)
}

/** Returns a 503 FEATURE_DISABLED response when the flag is off, otherwise null. */
export async function requireFeature(env, key, fetchImpl = fetch) {
  const enabled = await isFeatureEnabled(env, key, fetchImpl)
  if (!enabled) {
    return json({ error: 'FEATURE_DISABLED', flag: key }, 503, { 'cache-control': 'no-store' })
  }
  return null
}

async function handlePublicFeatures(env, fetchImpl) {
  const updatedAt = new Date().toISOString()
  const degraded = () => json({ flags: {}, degraded: true, updatedAt }, 200, { 'cache-control': 'no-store' })
  try {
    const r = await readFeatureFlagRows(env, fetchImpl)
    if (!r.ok || !Array.isArray(r.rows)) return degraded()
    const flags = defaultFlagMap()
    let latest = null
    for (const row of r.rows) {
      if (!row || typeof row.key !== 'string') continue
      // Only catalogued Wave 1 keys are exposed; Tier 2 rows are never surfaced publicly.
      if (!Object.prototype.hasOwnProperty.call(FEATURE_FLAG_CATALOG, row.key)) continue
      if (isTier2Row(row)) continue
      flags[row.key] = rowEnabled(row, env)
      if (typeof row.updated_at === 'string' && (!latest || row.updated_at > latest)) latest = row.updated_at
    }
    return json({ flags, degraded: false, updatedAt: latest || updatedAt }, 200, { 'cache-control': 'no-store' })
  } catch {
    return degraded()
  }
}

export function verifyFeatureAdminToken(request, env) {
  const primary = typeof env?.FEATURE_ADMIN_TOKEN === 'string' ? env.FEATURE_ADMIN_TOKEN.trim() : ''
  const fallback = typeof env?.SUPPORT_ADMIN_TOKEN === 'string' ? env.SUPPORT_ADMIN_TOKEN.trim() : ''
  const configured = primary || fallback
  if (!configured || configured.length < 16) {
    return { ok: false, status: 503, body: { error: 'ADMIN_UNAVAILABLE' } }
  }
  let provided = (request.headers.get('x-admin-token') || '').trim()
  if (!provided) {
    const auth = (request.headers.get('authorization') || '').trim()
    if (auth.toLowerCase().startsWith('bearer ')) provided = auth.slice(7).trim()
  }
  if (!provided || !constantTimeEqualStr(provided, configured)) {
    return { ok: false, status: 401, body: { error: 'Unauthorized' } }
  }
  return { ok: true }
}

function featureAdminPrecheck(request, env) {
  const auth = verifyFeatureAdminToken(request, env)
  if (!auth.ok) return json(auth.body, auth.status, { 'cache-control': 'no-store' })
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'ADMIN_UNAVAILABLE' }, 503, { 'cache-control': 'no-store' })
  }
  return null
}

function serializeFeatureFlag(row) {
  return {
    key: row.key,
    enabled: row.enabled === true || row.enabled === 1,
    stage: row.stage || 'wave1',
    compliance_tier: Number(row.compliance_tier ?? 0),
    requires_legal_signoff: row.requires_legal_signoff === true || row.requires_legal_signoff === 1,
    legal_signoff_ref: row.legal_signoff_ref ?? null,
    description: row.description || '',
    updated_by: row.updated_by || 'system',
    updated_at: row.updated_at || null,
  }
}

async function handleAdminListFeatures(request, env, fetchImpl) {
  const denied = featureAdminPrecheck(request, env)
  if (denied) return denied
  const [rows, audit] = await Promise.all([
    sbFetch(env, 'feature_flags?select=' + FEATURE_FLAG_COLUMNS + '&order=compliance_tier.asc,key.asc', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: null })),
    sbFetch(env, 'feature_flag_audit?select=id,flag_key,previous_enabled,new_enabled,actor,reason,created_at&order=created_at.desc&limit=25', { privileged: true }, fetchImpl).catch(() => ({ ok: false, data: null })),
  ])
  if (!rows.ok || !Array.isArray(rows.data)) {
    return json({ error: 'Feature flags unavailable' }, 503, { 'cache-control': 'no-store' })
  }
  const flags = rows.data
    .filter((row) => row && typeof row.key === 'string' && Object.prototype.hasOwnProperty.call(FEATURE_FLAG_CATALOG, row.key) && !isTier2Row(row))
    .map(serializeFeatureFlag)
  const auditRows = audit.ok && Array.isArray(audit.data)
    ? audit.data
        .filter((a) => a && Object.prototype.hasOwnProperty.call(FEATURE_FLAG_CATALOG, a.flag_key))
        .map((a) => ({
          id: a.id,
          flag_key: a.flag_key,
          previous_enabled: a.previous_enabled === true,
          new_enabled: a.new_enabled === true,
          actor: a.actor || 'admin',
          reason: a.reason || '',
          created_at: a.created_at || null,
        }))
    : []
  return json({ flags, audit: auditRows, tier1Paused: !tier1Unpaused(env) }, 200, { 'cache-control': 'no-store' })
}

async function handleAdminPatchFeature(request, env, rawKey, fetchImpl) {
  // 1. Admin auth (503 unset/short, 401 invalid) + service-role required.
  const denied = featureAdminPrecheck(request, env)
  if (denied) return denied

  // 2. Validate key + body.
  let key = rawKey
  try { key = decodeURIComponent(rawKey) } catch { return json({ error: 'Invalid flag key' }, 400) }
  if (!FEATURE_KEY_RE.test(key)) return json({ error: 'Invalid flag key' }, 400)
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object' || typeof body.enabled !== 'boolean') {
    return json({ error: 'enabled must be a boolean' }, 400)
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 280) : ''
  const nextEnabled = body.enabled

  // Unknown (non-catalog) keys are rejected — never auto-created.
  // A stored Tier 2 row still hits the compliance lock (403) instead of being toggled.
  const inCatalog = Object.prototype.hasOwnProperty.call(FEATURE_FLAG_CATALOG, key)

  // 3. Fetch existing row.
  const cur = await sbFetch(
    env,
    'feature_flags?select=' + FEATURE_FLAG_COLUMNS + '&key=eq.' + encodeURIComponent(key) + '&limit=1',
    { privileged: true },
    fetchImpl,
  ).catch(() => ({ ok: false, data: null }))
  if (!cur.ok) return json({ error: 'Feature flags unavailable' }, 503, { 'cache-control': 'no-store' })
  if (!Array.isArray(cur.data) || !cur.data[0]) return json({ error: 'Feature flag not found', flag: key }, 404)
  const row = cur.data[0]
  const previousEnabled = row.enabled === true || row.enabled === 1
  if (!inCatalog && !(nextEnabled === true && isTier2Row(row))) {
    return json({ error: 'Feature flag not found', flag: key }, 404)
  }

  // 4. Tier 2 compliance lock.
  if (nextEnabled === true && isTier2Row(row)) {
    const ref = typeof row.legal_signoff_ref === 'string' ? row.legal_signoff_ref.trim() : ''
    if (!ref || !tier2Unlocked(env)) {
      return json({ error: 'COMPLIANCE_LOCKED', flag: key, message: 'Tier 2 flag requires legal_signoff_ref and server unlock.' }, 403)
    }
  }
  // Tier 1 monetization pause (server-side).
  if (nextEnabled === true && Number(row.compliance_tier) === 1 && !tier1Unpaused(env)) {
    return json({ error: 'MONETIZATION_PAUSED', flag: key, message: 'Tier 1 monetization flags stay off until monetization is unpaused.' }, 403)
  }

  // 5. Update + audit (sequential with failure check; revert if audit fails).
  const nowIso = new Date().toISOString()
  const upd = await sbFetch(
    env,
    'feature_flags?key=eq.' + encodeURIComponent(key),
    { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { enabled: nextEnabled, updated_by: 'admin', updated_at: nowIso } },
    fetchImpl,
  ).catch(() => ({ ok: false, data: null }))
  if (!upd.ok || !Array.isArray(upd.data) || !upd.data[0]) {
    return json({ error: 'Failed to update feature flag' }, 503, { 'cache-control': 'no-store' })
  }
  const ins = await sbFetch(
    env,
    'feature_flag_audit',
    { method: 'POST', privileged: true, prefer: 'return=representation', body: { flag_key: key, previous_enabled: previousEnabled, new_enabled: nextEnabled, actor: 'admin', reason, created_at: nowIso } },
    fetchImpl,
  ).catch(() => ({ ok: false, data: null }))
  if (!ins.ok) {
    await sbFetch(
      env,
      'feature_flags?key=eq.' + encodeURIComponent(key),
      { method: 'PATCH', privileged: true, body: { enabled: previousEnabled, updated_by: row.updated_by || 'system', updated_at: row.updated_at || nowIso } },
      fetchImpl,
    ).catch(() => null)
    return json({ error: 'Failed to record feature flag audit' }, 503, { 'cache-control': 'no-store' })
  }
  const audit = Array.isArray(ins.data) && ins.data[0]
    ? ins.data[0]
    : { flag_key: key, previous_enabled: previousEnabled, new_enabled: nextEnabled, actor: 'admin', reason, created_at: nowIso }

  // 6. Invalidate the isolate cache so the next read reflects the new state.
  clearFeatureFlagCache(env)
  return json({ flag: serializeFeatureFlag(upd.data[0]), audit }, 200, { 'cache-control': 'no-store' })
}

// ─── Main API router ──────────────────────────────────────────────────────────


// ─── Portable Support & Feedback Hub (Ported from PegPay Cycle 3) ─────────────

const SUPPORT_KINDS = new Set(['bug', 'feature', 'ticket'])
const SUPPORT_VISIBILITIES = new Set(['public', 'private'])
const SUPPORT_STATUSES = new Set(['open', 'triaged', 'in_progress', 'resolved', 'closed'])

export function constantTimeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const enc = new TextEncoder()
  const ba = enc.encode(a)
  const bb = enc.encode(b)
  if (ba.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i]
  }
  return diff === 0
}

export function verifySupportAdminToken(request, env) {
  const configured = typeof env?.SUPPORT_ADMIN_TOKEN === 'string' ? env.SUPPORT_ADMIN_TOKEN.trim() : ''
  if (!configured) {
    return { ok: false, status: 503, error: 'Support admin triage is not configured' }
  }
  let provided = (request.headers.get('x-support-admin-token') || '').trim()
  if (!provided) {
    const auth = (request.headers.get('authorization') || '').trim()
    if (auth.toLowerCase().startsWith('bearer ')) {
      provided = auth.slice(7).trim()
    }
  }
  if (!provided || !constantTimeEqualStr(provided, configured)) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }
  return { ok: true }
}

function serializeSupportItem(row, hasUpvoted = false) {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    visibility: row.visibility,
    title: row.title,
    description: row.description,
    category: row.category || 'general',
    status: row.status || 'open',
    upvoteCount: Number(row.upvote_count ?? 0),
    hasUpvoted: Boolean(hasUpvoted),
    adminNote: row.admin_note ?? null,
    triagedAt: row.triaged_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function serializeSupportComment(row) {
  return {
    id: row.id,
    itemId: row.item_id,
    authorId: row.author_id ?? null,
    isAdmin: Boolean(row.is_admin),
    body: row.body,
    createdAt: row.created_at,
  }
}

async function handleListSupportItems(env, url, user, fetchImpl) {
  const kind = (url.searchParams.get('kind') || '').trim().toLowerCase()
  const scope = (url.searchParams.get('scope') || '').trim().toLowerCase()
  const visibility = (url.searchParams.get('visibility') || '').trim().toLowerCase()

  if (kind && !SUPPORT_KINDS.has(kind)) {
    return json({ error: 'Invalid kind filter' }, 400)
  }

  const wantsPrivate = scope === 'mine' || visibility === 'private'
  if (wantsPrivate) {
    if (!user) return json({ error: 'Authentication required to view private tickets' }, 401)
    if (user.is_suspended) return json({ error: 'Account suspended' }, 403)
  }

  const params = ['select=*']
  if (wantsPrivate) {
    params.push('user_id=eq.' + encodeURIComponent(user.id))
    if (visibility === 'private') params.push('visibility=eq.private')
  } else {
    params.push('visibility=eq.public')
  }
  if (kind) params.push('kind=eq.' + encodeURIComponent(kind))
  params.push('order=upvote_count.desc,created_at.desc')
  params.push('limit=100')

  // Public read-only listing can fall back to the anon key when the service
  // role key is absent. RLS policy support_items_public_read only exposes
  // visibility = 'public' rows to anon, and the query itself filters
  // visibility=eq.public. Private scopes ("mine") stay service-role only and
  // fail closed (503) without SUPABASE_SERVICE_ROLE_KEY.
  const hasServiceRole = Boolean(String(env?.SUPABASE_SERVICE_ROLE_KEY || '').trim())
  // No database configured at all (same condition /api/healthz reports as
  // "not_configured"): the public board has nothing stored, so answer with an
  // empty board instead of a 503 error. Private scopes still fail closed below.
  if (!wantsPrivate && !supabaseReadConfigured(env)) {
    return json({ items: [], boardAvailable: false })
  }
  if (wantsPrivate && !hasServiceRole) return json({ error: 'Database unavailable' }, 503)
  const publicAnonRead = !wantsPrivate && !hasServiceRole
  const res = await sbFetch(env, 'support_items?' + params.join('&'), { privileged: !publicAnonRead }, fetchImpl)
  if (!res.ok) return json({ error: 'Database unavailable' }, 503)

  let rows = Array.isArray(res.data) ? res.data : []
  if (!wantsPrivate) rows = rows.filter((r) => r && r.visibility === 'public')
  let upvotedIds = new Set()
  if (user && rows.length > 0 && hasServiceRole) {
    const upRes = await sbFetch(
      env,
      'support_upvotes?select=item_id&user_id=eq.' + encodeURIComponent(user.id) + '&limit=500',
      { privileged: true },
      fetchImpl,
    )
    if (upRes.ok && Array.isArray(upRes.data)) {
      upvotedIds = new Set(upRes.data.map((r) => r.item_id))
    }
  }

  return json({
    items: rows.map((r) => serializeSupportItem(r, upvotedIds.has(r.id))),
    boardAvailable: true,
  })
}

async function handleGetSupportItem(request, env, id, user, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Support item not found' }, 404)
  const res = await sbFetch(
    env,
    'support_items?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  const item = res.ok && Array.isArray(res.data) ? res.data[0] : null
  if (!item) return json({ error: 'Support item not found' }, 404)

  if (item.visibility === 'private') {
    const isOwner = Boolean(user && item.user_id === user.id)
    const isAdmin = verifySupportAdminToken(request, env).ok
    if (!isOwner && !isAdmin) {
      return json({ error: 'Forbidden: private support ticket' }, 403)
    }
  }

  const cRes = await sbFetch(
    env,
    'support_comments?select=*&item_id=eq.' + encodeURIComponent(id) + '&order=created_at.asc&limit=100',
    { privileged: true },
    fetchImpl,
  )
  let hasUpvoted = false
  if (user) {
    const uRes = await sbFetch(
      env,
      'support_upvotes?select=id&item_id=eq.' + encodeURIComponent(id) + '&user_id=eq.' + encodeURIComponent(user.id) + '&limit=1',
      { privileged: true },
      fetchImpl,
    )
    hasUpvoted = Boolean(uRes.ok && Array.isArray(uRes.data) && uRes.data.length > 0)
  }

  return json({
    item: serializeSupportItem(item, hasUpvoted),
    comments: cRes.ok && Array.isArray(cRes.data) ? cRes.data.map(serializeSupportComment) : [],
  })
}

async function handleCreateSupportItem(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)

  const kind = typeof body.kind === 'string' ? body.kind.trim().toLowerCase() : ''
  if (!SUPPORT_KINDS.has(kind)) {
    return json({ error: 'kind must be bug, feature, or ticket' }, 400)
  }

  const defaultVis = kind === 'ticket' ? 'private' : 'public'
  const visibility = typeof body.visibility === 'string' && body.visibility.trim()
    ? body.visibility.trim().toLowerCase()
    : defaultVis
  if (!SUPPORT_VISIBILITIES.has(visibility)) {
    return json({ error: 'visibility must be public or private' }, 400)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  const category = typeof body.category === 'string' && body.category.trim()
    ? body.category.trim().slice(0, 60)
    : 'general'

  if (title.length < 3 || title.length > 160) {
    return json({ error: 'title must be 3-160 characters' }, 400)
  }
  if (description.length < 5 || description.length > 4000) {
    return json({ error: 'description must be 5-4000 characters' }, 400)
  }

  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'support_items',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        user_id: user.id,
        kind,
        visibility,
        title,
        description,
        category,
        status: 'open',
        upvote_count: 0,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
    return json({ error: 'Failed to create support item' }, 503)
  }
  return json({ item: serializeSupportItem(ins.data[0], false) }, 201)
}

async function handleToggleSupportUpvote(env, id, user, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Support item not found' }, 404)
  const itemRes = await sbFetch(
    env,
    'support_items?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  const item = itemRes.ok && Array.isArray(itemRes.data) ? itemRes.data[0] : null
  if (!item) return json({ error: 'Support item not found' }, 404)

  if (item.visibility === 'private') {
    if (item.user_id !== user.id) {
      return json({ error: 'Forbidden: private support ticket' }, 403)
    }
    return json({ error: 'Private tickets cannot be upvoted' }, 400)
  }

  const existing = await sbFetch(
    env,
    'support_upvotes?select=id&item_id=eq.' + encodeURIComponent(id) + '&user_id=eq.' + encodeURIComponent(user.id) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  const already = existing.ok && Array.isArray(existing.data) && existing.data.length > 0
  const currentCount = Number(item.upvote_count ?? 0)
  const nowIso = new Date().toISOString()

  if (already) {
    await sbFetch(
      env,
      'support_upvotes?item_id=eq.' + encodeURIComponent(id) + '&user_id=eq.' + encodeURIComponent(user.id),
      { method: 'DELETE', privileged: true },
      fetchImpl,
    )
    const nextCount = Math.max(0, currentCount - 1)
    await sbFetch(
      env,
      'support_items?id=eq.' + encodeURIComponent(id),
      { method: 'PATCH', privileged: true, body: { upvote_count: nextCount, updated_at: nowIso } },
      fetchImpl,
    )
    return json({ upvoted: false, upvoteCount: nextCount })
  }

  const ins = await sbFetch(
    env,
    'support_upvotes',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: { item_id: id, user_id: user.id, created_at: nowIso },
    },
    fetchImpl,
  )
  if (!ins.ok) return json({ error: 'Failed to record upvote' }, 503)

  const nextCount = currentCount + 1
  await sbFetch(
    env,
    'support_items?id=eq.' + encodeURIComponent(id),
    { method: 'PATCH', privileged: true, body: { upvote_count: nextCount, updated_at: nowIso } },
    fetchImpl,
  )
  return json({ upvoted: true, upvoteCount: nextCount })
}

async function handleCreateSupportComment(request, env, id, user, fetchImpl) {
  if (!UUID_RE.test(id)) return json({ error: 'Support item not found' }, 404)
  const adminCheck = verifySupportAdminToken(request, env)
  const isAdmin = adminCheck.ok
  if (!user && !isAdmin) return json({ error: 'Unauthorized' }, 401)
  if (user && user.is_suspended && !isAdmin) return json({ error: 'Account suspended' }, 403)

  const itemRes = await sbFetch(
    env,
    'support_items?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1',
    { privileged: true },
    fetchImpl,
  )
  const item = itemRes.ok && Array.isArray(itemRes.data) ? itemRes.data[0] : null
  if (!item) return json({ error: 'Support item not found' }, 404)

  if (item.visibility === 'private') {
    const isOwner = Boolean(user && item.user_id === user.id)
    if (!isOwner && !isAdmin) {
      return json({ error: 'Forbidden: private support ticket' }, 403)
    }
  }

  const body = await readJsonBody(request)
  const text = body && typeof body.body === 'string' ? body.body.trim() : ''
  if (!text || text.length > 2000) {
    return json({ error: 'Comment body must be 1-2000 characters' }, 400)
  }

  const nowIso = new Date().toISOString()
  const ins = await sbFetch(
    env,
    'support_comments',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        item_id: id,
        author_id: user ? user.id : null,
        is_admin: isAdmin,
        body: text,
        created_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
    return json({ error: 'Failed to add comment' }, 503)
  }
  return json({ comment: serializeSupportComment(ins.data[0]) }, 201)
}

async function handleAdminTriageSupportItem(request, env, itemIdFromPath, fetchImpl) {
  const auth = verifySupportAdminToken(request, env)
  if (!auth.ok) return json({ error: auth.error }, auth.status)

  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)

  const id = itemIdFromPath || (typeof body.itemId === 'string' ? body.itemId.trim() : '')
  if (!UUID_RE.test(id)) return json({ error: 'Support item not found' }, 404)

  const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : ''
  if (!SUPPORT_STATUSES.has(status)) {
    return json({ error: 'Invalid status' }, 400)
  }

  const adminNote = typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 2000) : null
  const nowIso = new Date().toISOString()

  const patchRes = await sbFetch(
    env,
    'support_items?id=eq.' + encodeURIComponent(id),
    {
      method: 'PATCH',
      privileged: true,
      prefer: 'return=representation',
      body: {
        status,
        admin_note: adminNote,
        triaged_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!patchRes.ok || !Array.isArray(patchRes.data) || !patchRes.data[0]) {
    return json({ error: 'Support item not found' }, 404)
  }
  return json({ item: serializeSupportItem(patchRes.data[0], false) })
}

// ─── Non-Custodial Seller / Listing Add-Ons ──────────────────────────────────

export const SELLER_ADDON_CATALOG = Object.freeze([
  Object.freeze({
    code: 'featured_boost_7d',
    name: 'Featured Listing Boost (7 days)',
    description: 'Pin one active listing near the top of local & category feeds for 7 days. Seller add-ons are direct one-time Pi payments with no stored credit balance, wallet top-up, or auto-debit.',
    amountPi: '1.0000',
    durationDays: 7,
    requiresListing: true,
    nonCustodial: true,
  }),
  Object.freeze({
    code: 'pro_seller_monthly',
    name: 'Pro Seller Storefront Pass (30 days)',
    description: 'Unlock priority discovery placement, expanded conversion insights, and a Pro Storefront badge for 30 days. Seller add-ons are direct one-time Pi payments with no stored credit balance, wallet top-up, or auto-debit.',
    amountPi: '5.0000',
    durationDays: 30,
    requiresListing: false,
    nonCustodial: true,
  }),
])

const SELLER_ADDON_MAP = new Map(SELLER_ADDON_CATALOG.map((a) => [a.code, a]))
const ALLOWED_ADDON_RAILS = new Set(['pi_u2a', 'pipeg', 'simulated'])

function serializeSellerAddonOrder(row) {
  const catalog = SELLER_ADDON_MAP.get(row.addon_code)
  return {
    id: row.id,
    sellerId: row.seller_id,
    listingId: row.listing_id ?? null,
    addonCode: row.addon_code,
    addonName: catalog ? catalog.name : row.addon_code,
    amountPi: toPiDecimalString(Number(row.amount_pi)),
    paymentRail: row.payment_rail,
    paymentId: row.payment_id,
    status: row.status,
    expiresAt: row.expires_at ?? null,
    nonCustodial: true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// ─── Public PegPay SDK / API pricing (USD-pegged add-ons, displayed in Pi) ────
//
// Mirrors PLU-Lumina 46ce7ba: when env.PEGPAY is a Cloudflare Service Binding
// (PEGPAY -> pi-gateway) requests go to https://pegpay.internal through that
// binding and never use global fetch, avoiding Cloudflare pages.dev -> pages.dev
// Error 1042. Otherwise falls back to PEGPAY_API_URL / PIPEG_API_URL, or the
// public default https://pi-gateway-app.pages.dev.
//   GET  /v1/dashboard/price  — public, no key required
//   POST /v1/quotes           — merchant endpoint; only called when a key is configured
// Read-only pricing: never activates add-ons and never changes the fail-closed
// ALLOW_SIMULATED_ADDONS purchase gate.

export const DEFAULT_PEGPAY_PUBLIC_API_URL = 'https://pi-gateway-app.pages.dev'
const PEGPAY_SERVICE_ORIGIN = 'https://pegpay.internal'
const PEGPAY_PUBLIC_TIMEOUT_MS = 6000
const PEGPAY_LAST_KNOWN_TTL_MS = 15 * 60 * 1000
// Fresh in-memory TTL: bursts of price/quote/catalog calls within 30s reuse the
// last successful live rate instead of calling PegPay on every request.
export const PEGPAY_FRESH_TTL_MS = 30_000
const PEGPAY_QUOTE_TTL_MS = 90_000

// USD anchors for seller add-ons (server-side only; never sent to or shown in the UI).
export const SELLER_ADDON_USD_ANCHORS = Object.freeze({
  featured_boost_7d: 1,
  pro_seller_monthly: 5,
})

const pegpayLastKnownRates = new Map()

export function resetPegPayPublicRateCache() {
  pegpayLastKnownRates.clear()
}

export function getPegPayPublicConfig(env) {
  const useBinding = Boolean(env?.PEGPAY && typeof env.PEGPAY.fetch === 'function')
  const rawUrl = String(env?.PEGPAY_API_URL ?? env?.PIPEG_API_URL ?? '').trim()
  const fallbackUrl = (rawUrl || DEFAULT_PEGPAY_PUBLIC_API_URL).replace(/\/+$/, '')
  const apiKey = String(env?.PEGPAY_API_KEY ?? env?.PIPEG_API_KEY ?? '').trim()
  return {
    useBinding,
    binding: useBinding ? env.PEGPAY : null,
    transport: useBinding ? 'service-binding' : 'public-fetch',
    baseUrl: useBinding ? PEGPAY_SERVICE_ORIGIN : fallbackUrl,
    cacheKey: useBinding ? 'service:PEGPAY' : fallbackUrl,
    apiKey,
  }
}

function pegpayPublicFetch(cfg, url, init) {
  if (cfg.useBinding) return cfg.binding.fetch(url, init)
  return fetch(url, init)
}

function pegpayWarn(message, detail) {
  // Never log API keys or Authorization headers.
  if (detail === undefined) console.warn('[pegpay] ' + message)
  else console.warn('[pegpay] ' + message, detail)
}

async function pegpayRequestJson(cfg, path, init) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), PEGPAY_PUBLIC_TIMEOUT_MS) : null
  try {
    const res = await pegpayPublicFetch(cfg, cfg.baseUrl + path, { ...init, signal: ctrl ? ctrl.signal : undefined })
    if (!res || !res.ok) {
      pegpayWarn(path + ' returned non-OK status', res ? res.status : 'no-response')
      return null
    }
    return await res.json().catch(() => null)
  } catch (err) {
    pegpayWarn(path + ' failed', err instanceof Error ? err.name : 'error')
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function pegpayDecimalToScaled(value, scale) {
  let s = typeof value === 'number' ? String(value) : String(value).trim()
  if (/e/i.test(s)) s = Number(value).toFixed(scale + 6)
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') throw new RangeError('Invalid decimal')
  const [w, f = ''] = s.split('.')
  const frac = (f + '0'.repeat(scale)).slice(0, scale)
  let n = BigInt(w || '0') * 10n ** BigInt(scale) + BigInt(frac || '0')
  if (f.length > scale && Number(f[scale]) >= 5) n += 1n
  return n
}

/** USD -> Pi at the live rate, rounded up to 4 decimals (BazaarNet ledger precision). */
export function quoteUsdInPi4(usdAmount, piUsdRate) {
  const cents = pegpayDecimalToScaled(usdAmount, 2)
  const rate = pegpayDecimalToScaled(piUsdRate, 12)
  if (rate <= 0n) throw new RangeError('piUsdRate must be positive')
  const denom = 100n * rate
  const units = (cents * 10_000n * 1_000_000_000_000n + denom - 1n) / denom
  const whole = units / 10_000n
  const frac = String(units % 10_000n).padStart(4, '0')
  return whole.toString() + '.' + frac
}

/** Live Pi/USD rate from PegPay public GET /v1/dashboard/price, with last-known fallback. */
export async function fetchPegPayPublicRate(env) {
  const cfg = getPegPayPublicConfig(env)
  const fresh = pegpayLastKnownRates.get(cfg.cacheKey)
  const startedAt = Date.now()
  if (fresh && fresh.live && fresh.rate > 0 && startedAt - fresh.savedAt < PEGPAY_FRESH_TTL_MS && startedAt >= fresh.savedAt) {
    return {
      piUsdRate: fresh.rate,
      rateSource: 'pegpay',
      isLive: fresh.isLive,
      quotedAt: fresh.quotedAt,
      expiresAt: new Date(fresh.savedAt + PEGPAY_QUOTE_TTL_MS).toISOString(),
      transport: cfg.transport,
      cached: true,
    }
  }
  const headers = { Accept: 'application/json' }
  if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey
  const data = await pegpayRequestJson(cfg, '/v1/dashboard/price', { method: 'GET', headers })
  const rawRate = data && typeof data === 'object' ? (data.piUsdRate ?? data.priceUsd) : null
  const rate = rawRate === null || rawRate === undefined ? NaN : Number(rawRate)
  const now = Date.now()
  if (Number.isFinite(rate) && rate > 0) {
    const fetchedAt = typeof data.fetchedAt === 'number' && Number.isFinite(data.fetchedAt)
      ? new Date(data.fetchedAt).toISOString()
      : new Date(now).toISOString()
    pegpayLastKnownRates.set(cfg.cacheKey, { rate, savedAt: now, live: true, isLive: Boolean(data.isLive ?? true), quotedAt: fetchedAt })
    return {
      piUsdRate: rate,
      rateSource: 'pegpay',
      isLive: Boolean(data.isLive ?? true),
      quotedAt: fetchedAt,
      expiresAt: new Date(now + PEGPAY_QUOTE_TTL_MS).toISOString(),
      transport: cfg.transport,
    }
  }
  const cached = pegpayLastKnownRates.get(cfg.cacheKey)
  if (cached && now - cached.savedAt <= PEGPAY_LAST_KNOWN_TTL_MS && cached.rate > 0) {
    return {
      piUsdRate: cached.rate,
      rateSource: 'last-known',
      isLive: false,
      quotedAt: new Date(cached.savedAt).toISOString(),
      expiresAt: new Date(now + PEGPAY_QUOTE_TTL_MS).toISOString(),
      transport: cfg.transport,
    }
  }
  return {
    piUsdRate: null,
    rateSource: 'unavailable',
    isLive: false,
    quotedAt: new Date(now).toISOString(),
    expiresAt: null,
    transport: cfg.transport,
  }
}

/**
 * Quote a USD amount in Pi. Uses PegPay POST /v1/quotes only when a merchant key
 * is configured (that endpoint requires a key); otherwise computes from the
 * public GET /v1/dashboard/price rate. Returns null piAmount when no rate exists.
 */
export async function createPegPayPublicQuote(usdAmount, env) {
  const cfg = getPegPayPublicConfig(env)
  if (cfg.apiKey) {
    const data = await pegpayRequestJson(cfg, '/v1/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
      body: JSON.stringify({ usdAmount }),
    })
    const piUsdRate = Number(data?.piUsdRate)
    const piAmount = Number(data?.piAmount)
    if (data && Number.isFinite(piUsdRate) && piUsdRate > 0 && Number.isFinite(piAmount) && piAmount > 0) {
      pegpayLastKnownRates.set(cfg.cacheKey, { rate: piUsdRate, savedAt: Date.now(), live: true, isLive: true, quotedAt: new Date().toISOString() })
      const expiresAt = typeof data.expiresAt === 'number' && Number.isFinite(data.expiresAt)
        ? new Date(data.expiresAt).toISOString()
        : typeof data.expiresAt === 'string' ? data.expiresAt : new Date(Date.now() + PEGPAY_QUOTE_TTL_MS).toISOString()
      return {
        piAmount: quoteUsdInPi4(usdAmount, piUsdRate),
        pegpayPiAmount: piAmount,
        rateSource: 'pegpay',
        quoteId: typeof data.quoteId === 'string' ? data.quoteId : null,
        expiresAt,
        quotedAt: new Date().toISOString(),
        transport: cfg.transport,
        quoteMethod: 'pegpay-quotes',
      }
    }
  }
  const rate = await fetchPegPayPublicRate(env)
  return {
    piAmount: rate.piUsdRate ? quoteUsdInPi4(usdAmount, rate.piUsdRate) : null,
    pegpayPiAmount: null,
    rateSource: rate.rateSource,
    quoteId: null,
    expiresAt: rate.expiresAt,
    quotedAt: rate.quotedAt,
    transport: cfg.transport,
    quoteMethod: 'public-price',
  }
}

function addonDisplayPi(addon, rate) {
  const usd = SELLER_ADDON_USD_ANCHORS[addon.code]
  if (usd && rate.piUsdRate) {
    return { pricePi: quoteUsdInPi4(usd, rate.piUsdRate), pegged: true }
  }
  return { pricePi: toPiDecimalString(Number(addon.amountPi)), pegged: false }
}

async function handleGetSellerAddonCatalog(env) {
  const rate = await fetchPegPayPublicRate(env)
  const addons = SELLER_ADDON_CATALOG.map((addon) => {
    const d = addonDisplayPi(addon, rate)
    return {
      ...addon,
      pricePi: d.pricePi,
      usdPegged: d.pegged,
      rateSource: d.pegged ? rate.rateSource : 'catalog',
    }
  })
  return json({
    addons,
    nonCustodial: true,
    currency: 'PI',
    quoteProvider: 'pegpay',
    rateSource: rate.rateSource,
    quotedAt: rate.quotedAt,
    expiresAt: rate.expiresAt,
    disclosure: 'Seller add-ons are direct one-time Pi payments with no stored credit balance, wallet top-up, or auto-debit.',
  }, 200, { 'cache-control': 'public, max-age=30' })
}

async function handlePegPayPublicPrice(env) {
  const rate = await fetchPegPayPublicRate(env)
  return json({
    provider: 'pegpay',
    rateSource: rate.rateSource,
    isLive: rate.isLive,
    piUsdRate: rate.piUsdRate,
    quotedAt: rate.quotedAt,
    expiresAt: rate.expiresAt,
    transport: rate.transport,
    currency: 'PI',
  }, rate.piUsdRate ? 200 : 503, { 'cache-control': 'no-store' })
}

async function handlePegPayPublicQuote(request, env) {
  let body = null
  try { body = await request.json() } catch { body = null }
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)
  let usdAmount = null
  let addonCode = null
  if (typeof body.addonCode === 'string' && body.addonCode.trim()) {
    addonCode = body.addonCode.trim()
    if (!SELLER_ADDON_MAP.has(addonCode) || !SELLER_ADDON_USD_ANCHORS[addonCode]) {
      return json({ error: 'Unknown add-on code' }, 400)
    }
    usdAmount = SELLER_ADDON_USD_ANCHORS[addonCode]
  } else {
    usdAmount = Number(body.usdAmount)
    if (!Number.isFinite(usdAmount) || usdAmount <= 0 || usdAmount > 100000) {
      return json({ error: 'Provide a valid addonCode or positive usdAmount' }, 400)
    }
    usdAmount = Math.round(usdAmount * 100) / 100
  }
  const quote = await createPegPayPublicQuote(usdAmount, env)
  if (!quote.piAmount) {
    return json({ error: 'Live Pi quote is unavailable right now', provider: 'pegpay', rateSource: 'unavailable' }, 503, { 'cache-control': 'no-store' })
  }
  return json({
    provider: 'pegpay',
    addonCode,
    piAmount: quote.piAmount,
    pricePi: quote.piAmount,
    currency: 'PI',
    rateSource: quote.rateSource,
    quoteMethod: quote.quoteMethod,
    quoteId: quote.quoteId,
    quotedAt: quote.quotedAt,
    expiresAt: quote.expiresAt,
    transport: quote.transport,
    nonCustodial: true,
    previewOnly: true,
  }, 200, { 'cache-control': 'no-store' })
}

async function handleListSellerAddons(env, user, fetchImpl) {
  const res = await sbFetch(
    env,
    'seller_addon_orders?select=*&seller_id=eq.' + encodeURIComponent(user.id) + '&order=created_at.desc&limit=50',
    { privileged: true },
    fetchImpl,
  )
  if (!res.ok) return json({ error: 'Database unavailable' }, 503)
  const rows = Array.isArray(res.data) ? res.data : []
  return json({
    orders: rows.map(serializeSellerAddonOrder),
    nonCustodial: true,
  })
}

async function handlePurchaseSellerAddon(request, env, user, fetchImpl) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body' }, 400)

  const addonCode = typeof body.addonCode === 'string' ? body.addonCode.trim() : ''
  const addon = SELLER_ADDON_MAP.get(addonCode)
  if (!addon) {
    return json({ error: 'Unknown add-on code' }, 400)
  }

  let listingId = null
  if (addon.requiresListing) {
    const rawListingId = typeof body.listingId === 'string' ? body.listingId.trim() : ''
    if (!UUID_RE.test(rawListingId)) {
      return json({ error: 'A valid listingId is required for Featured Listing Boost' }, 400)
    }
    const lRes = await sbFetch(
      env,
      'listings?select=id,seller_id,status&id=eq.' + encodeURIComponent(rawListingId) + '&deleted_at=is.null&limit=1',
      { privileged: true },
      fetchImpl,
    )
    const listing = lRes.ok && Array.isArray(lRes.data) ? lRes.data[0] : null
    if (!listing) return json({ error: 'Listing not found' }, 404)
    if (listing.seller_id !== user.id) {
      return json({ error: 'Forbidden: you can only boost your own listing' }, 403)
    }
    listingId = listing.id
  }

  const requestedRail = typeof body.paymentRail === 'string' && body.paymentRail.trim()
    ? body.paymentRail.trim().toLowerCase()
    : 'pi_u2a'
  if (!ALLOWED_ADDON_RAILS.has(requestedRail)) {
    return json({ error: 'paymentRail must be pi_u2a, pipeg, or simulated' }, 400)
  }

  // Ship Gate (one-way door): simulated add-on activation is a dev/sandbox-only
  // opt-in. Without the explicit flag, add-ons are NEVER activated for free.
  const allowSimulated = String(env?.ALLOW_SIMULATED_ADDONS || '').trim().toLowerCase() === 'true'
  const hasLivePiKey = Boolean(String(env?.PI_API_KEY || '').trim())
  const hasLivePegPay = Boolean(String(env?.PEGPAY_API_URL || env?.PIPEG_API_URL || '').trim() && String(env?.PEGPAY_API_KEY || env?.PIPEG_API_KEY || '').trim())

  if (requestedRail === 'simulated' && !allowSimulated) {
    return json({ error: 'Simulated add-on activation is disabled in production' }, 403)
  }
  if (requestedRail === 'pi_u2a' && !hasLivePiKey && !allowSimulated) {
    return json({ error: 'Pi payment rail is not configured yet' }, 503)
  }
  if (requestedRail === 'pipeg' && !hasLivePegPay && !allowSimulated) {
    return json({ error: 'PegPay payment rail is not configured yet' }, 503)
  }

  const effectiveRail =
    requestedRail === 'simulated'
      ? 'simulated'
      : requestedRail === 'pi_u2a'
        ? (hasLivePiKey ? 'pi_u2a' : 'simulated')
        : (hasLivePegPay ? 'pipeg' : 'simulated')
  const simulated = effectiveRail === 'simulated'

  const rawPaymentId = typeof body.paymentId === 'string' ? body.paymentId.trim().slice(0, 120) : ''
  const paymentId = rawPaymentId || ('addon_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20))

  // Idempotency check on payment_id
  if (rawPaymentId) {
    const existingRes = await sbFetch(
      env,
      'seller_addon_orders?select=*&payment_id=eq.' + encodeURIComponent(paymentId) + '&limit=1',
      { privileged: true },
      fetchImpl,
    )
    const existing = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data[0] : null
    if (existing) {
      if (existing.seller_id !== user.id) {
        return json({ error: 'Forbidden' }, 403)
      }
      return json({
        idempotent: true,
        simulated: existing.payment_rail === 'simulated',
        nonCustodial: true,
        order: serializeSellerAddonOrder(existing),
      })
    }
  }

  // Exact integer-scaled Pi amount (no float drift). Matches the live USD-pegged
  // Pi price shown in the catalog; falls back to the base catalog Pi price when
  // PegPay has no rate. Only reached after the fail-closed rail gates above.
  const pegRate = await fetchPegPayPublicRate(env)
  // Fail closed on live settlement rails: if PegPay has no rate (live or the
  // 15-minute last-known fallback), never record the unpegged base 1 Pi / 5 Pi
  // catalog price (~17x undercharge vs the $1 / $5 USD anchors). Simulated
  // sandbox orders (ALLOW_SIMULATED_ADDONS=true) keep the base-price fallback.
  if (!simulated && SELLER_ADDON_USD_ANCHORS[addon.code] && (pegRate.piUsdRate === null || pegRate.piUsdRate === undefined)) {
    return json({ error: 'QUOTE_UNAVAILABLE', code: 'QUOTE_UNAVAILABLE', message: 'Live PegPay pricing is temporarily unavailable. Please try again shortly.' }, 503)
  }
  const amountPi = addonDisplayPi(addon, pegRate).pricePi
  const now = Date.now()
  const nowIso = new Date(now).toISOString()
  const expiresAt = new Date(now + addon.durationDays * 86_400_000).toISOString()
  const initialStatus = simulated ? 'active' : 'pending'

  const ins = await sbFetch(
    env,
    'seller_addon_orders',
    {
      method: 'POST',
      privileged: true,
      prefer: 'return=representation',
      body: {
        seller_id: user.id,
        listing_id: listingId,
        addon_code: addon.code,
        amount_pi: amountPi,
        payment_rail: effectiveRail,
        payment_id: paymentId,
        status: initialStatus,
        expires_at: expiresAt,
        created_at: nowIso,
        updated_at: nowIso,
      },
    },
    fetchImpl,
  )
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
    return json({ error: 'Failed to create seller add-on order' }, 503)
  }

  return json(
    {
      idempotent: false,
      simulated,
      nonCustodial: true,
      order: serializeSellerAddonOrder(ins.data[0]),
    },
    201,
  )
}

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

  // Display-only Pi → USD reference price for listing cards (median of
  // Gate.io / OKX / Bitget, CoinGecko fallback). Never used to re-price checkout.
  if (path === '/pi-price' && (method === 'GET' || method === 'HEAD')) {
    return handlePiPrice(fetchImpl)
  }

  // Public PegPay pricing (read-only, Pi-only display). Service binding env.PEGPAY when bound.
  if (path === '/pegpay/price' && (method === 'GET' || method === 'HEAD')) {
    return handlePegPayPublicPrice(env)
  }
  if (path === '/pegpay/quote' && method === 'POST') {
    return handlePegPayPublicQuote(request, env)
  }

  // Public listings browse & detail
  if (path === '/listings' && (method === 'GET' || method === 'HEAD')) {
    return withShopCategories(await handleListListings(env, url, fetchImpl), env, url, fetchImpl)
  }
  let m = path.match(/^\/listings\/([^/]+)\/share-card$/)
  if (m && (method === 'GET' || method === 'HEAD')) {
    const response = await handleListingShareCard(env, url, decodeURIComponent(m[1]), fetchImpl)
    const headers = new Headers(response.headers)
    headers.set('cache-control', 'no-store')
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
  m = path.match(/^\/listings\/([^/]+)\/view$/)
  if (m && method === 'POST') {
    const caller = await authenticateRequest(request, env, fetchImpl).catch(() => null)
    return handleRecordListingView(env, decodeURIComponent(m[1]), caller, fetchImpl)
  }
  if (path === '/discovery/personalized' && (method === 'GET' || method === 'HEAD')) {
    const caller = await authenticateRequest(request, env, fetchImpl).catch(() => null)
    return handlePersonalizedDiscovery(env, caller, fetchImpl)
  }
  m = path.match(/^\/listings\/([^/]+)$/)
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
      const [r, u] = await Promise.all([
        sbFetch(env, 'reviews?select=*&reviewee_id=eq.' + encodeURIComponent(id) + '&order=created_at.desc&limit=50', {}, fetchImpl),
        sbFetch(env, 'users?select=id,username,is_verified,is_kyc_verified,trust_score,review_count&id=eq.' + encodeURIComponent(id) + '&limit=1', {}, fetchImpl).catch(() => ({ ok: false, data: [] })),
      ])
      if (!r.ok) return json({ error: 'Database unavailable' }, 503)
      const uRow = u.ok && Array.isArray(u.data) ? u.data[0] : null
      return json({
        reviews: (r.data || []).map(serializeReview),
        summary: uRow ? serializeSellerBadge(uRow) : null,
      })
    }
    const controller = new AbortController()
    let timer
    let r
    try {
      r = await Promise.race([
        sbFetch(env, 'users?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1', { signal: controller.signal }, fetchImpl),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Database lookup timed out'))
            controller.abort()
          }, 5000)
        }),
      ])
    } catch {
      return json({ error: 'Database unavailable' }, 503)
    } finally {
      clearTimeout(timer)
    }
    // Only a clean, empty database response may fall back to the showcase seller.
    if (!r?.ok || !Array.isArray(r.data)) return json({ error: 'Database unavailable' }, 503)
    if (r.data[0]) return json({ user: serializePublicUser(r.data[0]) })
    if (r.data.length > 0) return json({ error: 'Database unavailable' }, 503)
    // Read-only Community Showcase seller lives in memory, not in the users table.
    if (id.toLowerCase() === SHOWCASE_SELLER_ID) return json({ user: showcasePublicUser(), showcase: true })
    return json({ error: 'User not found' }, 404)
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
  if (path === '/users/me/recently-viewed' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleRecentlyViewed(env, user, fetchImpl)
  }

  // Saved searches (Feature 2)
  if (path === '/saved-searches' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleListSavedSearches(env, user, fetchImpl)
  }
  if (path === '/saved-searches' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateSavedSearch(request, env, user, fetchImpl)
  }
  m = path.match(/^\/saved-searches\/([^/]+)$/)
  if (m && method === 'DELETE') {
    const denied = requireUser(); if (denied) return denied
    return handleDeleteSavedSearch(env, user, decodeURIComponent(m[1]), fetchImpl)
  }

  // Seller analytics (Feature 7)
  if (path === '/seller/analytics' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleSellerAnalytics(env, user, fetchImpl)
  }

  // Review seller response (Feature 1)
  m = path.match(/^\/reviews\/([^/]+)\/response$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleReviewResponse(request, env, user, decodeURIComponent(m[1]), fetchImpl)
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
    if (isShowcaseListingId(listingId)) return sampleRejected()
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
  m = path.match(/^\/(?:escrow|orders)\/([^/]+)$/)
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
  m = path.match(/^\/(?:escrow|orders)\/([^/]+)\/reviews$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateEscrowReview(request, env, user, decodeURIComponent(m[1]), fetchImpl)
  }
  m = path.match(/^\/(?:escrow|orders)\/([^/]+)\/(approve|complete|dispute|cancel|confirm|release|delivery-proof)$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleEscrowAction(request, env, user, decodeURIComponent(m[1]), m[2], fetchImpl)
  }

  // Structured Disputes (Feature 8)
  if (path === '/disputes' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleListDisputes(env, user, url, fetchImpl)
  }
  if (path === '/disputes' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateDispute(request, env, user, fetchImpl)
  }
  m = path.match(/^\/disputes\/([^/]+)$/)
  if (m && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    return handleGetDispute(env, user, decodeURIComponent(m[1]), fetchImpl)
  }
  m = path.match(/^\/disputes\/([^/]+)\/evidence$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleAddDisputeEvidence(request, env, user, decodeURIComponent(m[1]), fetchImpl)
  }
  m = path.match(/^\/disputes\/([^/]+)\/resolve$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleResolveDispute(request, env, user, decodeURIComponent(m[1]), fetchImpl)
  }

  // Conversations & Messages (Feature 5: tied to listingId & optional escrowId)
  if (path === '/conversations' && method === 'GET') {
    const denied = requireUser(); if (denied) return denied
    const uid = encodeURIComponent(user.id)
    const listingId = url.searchParams.get('listingId')
    const escrowId = url.searchParams.get('escrowId')
    let qs = 'conversations?select=*&or=(participant_a.eq.' + uid + ',participant_b.eq.' + uid + ')'
    if (listingId) {
      if (!UUID_RE.test(listingId)) return json({ conversations: [] })
      qs += '&listing_id=eq.' + encodeURIComponent(listingId)
    }
    if (escrowId) {
      if (!UUID_RE.test(escrowId)) return json({ conversations: [] })
      qs += '&escrow_id=eq.' + encodeURIComponent(escrowId)
    }
    qs += '&order=last_message_at.desc.nullslast&limit=100'
    const r = await sbFetch(env, qs, { privileged: true }, fetchImpl)
    return r.ok ? json({ conversations: (r.data || []).map(serializeConversation) }) : json({ error: 'Database unavailable' }, 503)
  }
  if (path === '/conversations' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    const body = await readJsonBody(request)
    const recipientId = body && typeof body.recipientId === 'string' ? body.recipientId : ''
    const content = body && typeof body.content === 'string' ? body.content.trim() : ''
    if (!UUID_RE.test(recipientId) || !content || content.length > 4000) return json({ error: 'Invalid recipientId or content' }, 400)
    if (recipientId === user.id) return json({ error: 'You cannot message yourself' }, 400)

    let listingId = body.listingId && UUID_RE.test(body.listingId) ? body.listingId : null
    if (listingId && isShowcaseListingId(listingId)) return sampleRejected()
    const escrowId = body.escrowId && UUID_RE.test(body.escrowId) ? body.escrowId : null
    if (body.escrowId !== undefined && body.escrowId !== null && body.escrowId !== '' && !escrowId) {
      return json({ error: 'Invalid escrowId' }, 400)
    }
    if (escrowId) {
      const eRes = await sbFetch(env, 'escrow_transactions?select=id,buyer_id,seller_id,listing_id&id=eq.' + encodeURIComponent(escrowId) + '&limit=1', { privileged: true }, fetchImpl)
      const esc = eRes.ok && Array.isArray(eRes.data) ? eRes.data[0] : null
      if (!esc) return json({ error: 'Escrow not found' }, 404)
      const validPair =
        (esc.buyer_id === user.id && esc.seller_id === recipientId) ||
        (esc.seller_id === user.id && esc.buyer_id === recipientId)
      if (!validPair) return json({ error: 'Conversation participants must match the escrow buyer and seller' }, 403)
      if (!listingId && esc.listing_id) listingId = esc.listing_id
    }

    const [a, b] = [user.id, recipientId].sort()
    const nowIso = new Date().toISOString()

    // Deterministic lookup for existing conversation matching (a, b, listingId, escrowId)
    let lookupQs = 'conversations?select=*&participant_a=eq.' + encodeURIComponent(a) + '&participant_b=eq.' + encodeURIComponent(b)
    lookupQs += listingId ? '&listing_id=eq.' + encodeURIComponent(listingId) : '&listing_id=is.null'
    lookupQs += escrowId ? '&escrow_id=eq.' + encodeURIComponent(escrowId) : '&escrow_id=is.null'
    lookupQs += '&limit=1'

    const existingConv = await sbFetch(env, lookupQs, { privileged: true }, fetchImpl)
    let conv = existingConv.ok && Array.isArray(existingConv.data) ? existingConv.data[0] : null

    if (conv) {
      const upd = await sbFetch(
        env,
        'conversations?id=eq.' + encodeURIComponent(conv.id),
        { method: 'PATCH', privileged: true, prefer: 'return=representation', body: { last_message: content, last_message_at: nowIso, updated_at: nowIso } },
        fetchImpl,
      )
      if (upd.ok && upd.data?.[0]) conv = upd.data[0]
    } else {
      const cIns = await sbFetch(env, 'conversations', {
        method: 'POST',
        privileged: true,
        prefer: 'return=representation',
        body: {
          participant_a: a,
          participant_b: b,
          listing_id: listingId,
          escrow_id: escrowId,
          last_message: content,
          last_message_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        },
      }, fetchImpl)
      conv = cIns.data?.[0] || null
    }
    if (!conv) return json({ error: 'Failed to create conversation' }, 503)

    const mIns = await sbFetch(env, 'messages', {
      method: 'POST', privileged: true, prefer: 'return=representation',
      body: { conversation_id: conv.id, sender_id: user.id, content, is_read: false, created_at: nowIso },
    }, fetchImpl)
    if (!mIns.ok || !mIns.data?.[0]) return json({ error: 'Failed to send message' }, 503)

    await sbFetch(env, 'notifications', {
      method: 'POST',
      privileged: true,
      body: {
        user_id: recipientId,
        type: 'new_message',
        title: 'New message from @' + (user.username || 'Pioneer'),
        body: content.slice(0, 140),
        is_read: false,
        metadata: { conversationId: conv.id, listingId, escrowId, senderId: user.id },
        created_at: nowIso,
      },
    }, fetchImpl).catch(() => null)

    return json({ conversationId: conv.id, conversation: serializeConversation(conv), message: serializeMessage(mIns.data[0]) }, 201)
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
    const recipientId = conv.participant_a === user.id ? conv.participant_b : conv.participant_a
    if (recipientId) {
      await sbFetch(env, 'notifications', {
        method: 'POST',
        privileged: true,
        body: {
          user_id: recipientId,
          type: 'new_message',
          title: 'New message from @' + (user.username || 'Pioneer'),
          body: content.slice(0, 140),
          is_read: false,
          metadata: { conversationId: convId, listingId: conv.listing_id ?? null, escrowId: conv.escrow_id ?? null, senderId: user.id },
          created_at: nowIso,
        },
      }, fetchImpl).catch(() => null)
    }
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

  // PegPay optional settlement rail
  if ((path === '/payments/pipeg' || path === '/payments/pegpay') && (method === 'GET' || method === 'HEAD')) {
    return handlePegPayStatus(env)
  }
  if ((path === '/payments/pipeg/quote' || path === '/payments/pegpay/quote') && (method === 'GET' || method === 'HEAD')) {
    const denied = requireUser(); if (denied) return denied
    return handlePegPayQuote(env, user, url, fetchImpl)
  }
  if ((path === '/payments/pipeg/initiate' || path === '/payments/pegpay/initiate') && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handlePegPayInitiate(request, env, user, fetchImpl)
  }
  if ((path === '/payments/pipeg/confirm' || path === '/payments/pegpay/confirm') && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handlePegPayConfirm(request, env, user, fetchImpl)
  }


  // Portable Support & Feedback Hub
  if (path === '/support/items' && (method === 'GET' || method === 'HEAD')) {
    return handleListSupportItems(env, url, user, fetchImpl)
  }
  if (path === '/support/items' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleCreateSupportItem(request, env, user, fetchImpl)
  }
  m = path.match(/^\/support\/items\/([^/]+)$/)
  if (m && (method === 'GET' || method === 'HEAD')) {
    return handleGetSupportItem(request, env, decodeURIComponent(m[1]), user, fetchImpl)
  }
  m = path.match(/^\/support\/items\/([^/]+)\/upvote$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleToggleSupportUpvote(env, decodeURIComponent(m[1]), user, fetchImpl)
  }
  m = path.match(/^\/support\/items\/([^/]+)\/comments$/)
  if (m && method === 'POST') {
    return handleCreateSupportComment(request, env, decodeURIComponent(m[1]), user, fetchImpl)
  }
  m = path.match(/^\/support\/admin\/items\/([^/]+)$/)
  if (m && (method === 'PATCH' || method === 'POST')) {
    return handleAdminTriageSupportItem(request, env, decodeURIComponent(m[1]), fetchImpl)
  }
  if (path === '/support/admin/triage' && method === 'POST') {
    return handleAdminTriageSupportItem(request, env, null, fetchImpl)
  }

  // Non-Custodial Seller / Listing Add-Ons
  if (path === '/seller/addons/catalog' && (method === 'GET' || method === 'HEAD')) {
    return handleGetSellerAddonCatalog(env)
  }
  if (path === '/seller/addons' && (method === 'GET' || method === 'HEAD')) {
    const denied = requireUser(); if (denied) return denied
    return handleListSellerAddons(env, user, fetchImpl)
  }
  if (path === '/seller/addons/purchase' && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handlePurchaseSellerAddon(request, env, user, fetchImpl)
  }

  // Pi U2A Listing Fee Payment handlers
  m = path.match(/^\/payments\/listing-fee\/(approve|complete|complete-incomplete)$/)
  if (m && method === 'POST') {
    const denied = requireUser(); if (denied) return denied
    return handleListingFeePayment(request, env, user, m[1], fetchImpl)
  }

  // Fail-closed feature flags (Wave 1A)
  if (path === '/features' && (method === 'GET' || method === 'HEAD')) {
    return handlePublicFeatures(env, fetchImpl)
  }
  if (path === '/admin/features' && (method === 'GET' || method === 'HEAD')) {
    return handleAdminListFeatures(request, env, fetchImpl)
  }
  m = path.match(/^\/admin\/features\/([^/]+)$/)
  if (m && (method === 'PATCH' || method === 'POST')) {
    return handleAdminPatchFeature(request, env, m[1], fetchImpl)
  }

  return json({ error: 'Not found' }, 404)
}


// ─── Display-only Pi/USD reference price ─────────────────────────────────────
let piPriceCache = { at: 0, price: null, source: null }
const PI_PRICE_TTL_MS = 60 * 1000

async function readJsonWithTimeout(fetchImpl, url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null
  try {
    const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function positiveNumber(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

export async function resolvePiUsdPrice(fetchImpl = fetch) {
  if (piPriceCache.price && Date.now() - piPriceCache.at < PI_PRICE_TTL_MS) return piPriceCache
  const [gate, okx, bitget] = await Promise.all([
    readJsonWithTimeout(fetchImpl, 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=PI_USDT', 4000),
    readJsonWithTimeout(fetchImpl, 'https://www.okx.com/api/v5/market/ticker?instId=PI-USDT', 4000),
    readJsonWithTimeout(fetchImpl, 'https://api.bitget.com/api/v2/spot/market/tickers?symbol=PIUSDT', 4000),
  ])
  const quotes = [
    positiveNumber(gate && gate[0] && gate[0].last),
    positiveNumber(okx && okx.data && okx.data[0] && okx.data[0].last),
    positiveNumber(bitget && bitget.data && bitget.data[0] && bitget.data[0].lastPr),
  ].filter((n) => n !== null)
  let price = null
  let source = null
  if (quotes.length > 0) {
    const sorted = quotes.slice().sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    price = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
    source = 'median:' + quotes.length
  } else {
    const cg = await readJsonWithTimeout(fetchImpl, 'https://api.coingecko.com/api/v3/simple/price?ids=pi-network&vs_currencies=usd', 4000)
    price = positiveNumber(cg && cg['pi-network'] && cg['pi-network'].usd)
    source = price ? 'coingecko' : null
  }
  if (price) piPriceCache = { at: Date.now(), price, source }
  return { price: price || (piPriceCache.price ?? null), source: source || piPriceCache.source }
}

async function handlePiPrice(fetchImpl) {
  const { price, source } = await resolvePiUsdPrice(fetchImpl)
  return json({ price, source, currency: 'USD', displayOnly: true }, price ? 200 : 503, {
    'cache-control': 'public, max-age=60',
  })
}

// Client-side routes rendered by artifacts/pibazaar/src/App.tsx. Keep in sync.
const SPA_EXACT_ROUTES = new Set([
  '/',
  '/browse',
  '/bulk-upload',
  '/chat',
  '/chat/new',
  '/create',
  '/dashboard',
  '/login',
  '/map',
  '/marketplace',
  '/messages',
  '/notifications',
  '/orders',
  '/privacy',
  '/profile',
  '/settings',
  '/terms',
  '/support',
  '/help',
  '/refund',
  '/refunds',
  '/shipping',
  '/saved',
  '/saved-searches',
  '/discovery',
  '/analytics',
  '/seller/analytics',
  '/disputes',
  '/admin/features',
  '/index.html',
])
const SPA_PARAM_ROUTES = [
  /^\/chat\/[^/]+$/,
  /^\/checkout\/[^/]+$/,
  /^\/messages\/[^/]+$/,
  /^\/orders\/[^/]+$/,
  /^\/products\/[^/]+$/,
  /^\/shop\/[^/]+$/,
  /^\/transactions\/escrow\/[^/]+$/,
]

export function isKnownSpaRoute(pathname) {
  let p = String(pathname || '/')
  try { p = decodeURIComponent(p) } catch { /* keep raw */ }
  if (p.length > 1) p = p.replace(/\/+$/, '') || '/'
  if (SPA_EXACT_ROUTES.has(p)) return true
  return SPA_PARAM_ROUTES.some((re) => re.test(p))
}

// Wave 8: /products/:id is a known client route, but a listing that does not exist
// should still be a real HTTP 404 (with X-Robots-Tag noindex) rather than a 200 shell.
const PRODUCT_DETAIL_ROUTE_RE = /^\/products\/([^/]+)$/
const PRODUCT_LOOKUP_TIMEOUT_MS = 3000

function productDetailId(pathname) {
  let p = String(pathname || '/')
  try { p = decodeURIComponent(p) } catch { /* keep raw */ }
  if (p.length > 1) p = p.replace(/\/+$/, '') || '/'
  const m = PRODUCT_DETAIL_ROUTE_RE.exec(p)
  return m ? m[1] : null
}

/**
 * True only when the listing is genuinely missing. Showcase sample IDs always exist.
 * Non-UUID ids are missing without any database roundtrip. In showcase-only mode
 * (Supabase not configured) any non-sample id is missing. When Supabase is
 * configured, only a successful 200 response with an empty array counts as missing;
 * errors, non-200 responses, and timeouts fail open so DB blips never 404 real pages.
 */
export async function isMissingProductDetail(id, env, fetchImpl = fetch) {
  if (isShowcaseListingId(id)) return false
  if (!UUID_RE.test(id)) return true
  if (!supabaseReadConfigured(env)) return true
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PRODUCT_LOOKUP_TIMEOUT_MS)
  try {
    const base = String(env.SUPABASE_URL).replace(/\/+$/, '')
    const res = await fetchImpl(
      base + '/rest/v1/listings?select=id&id=eq.' + encodeURIComponent(id.toLowerCase()) + '&limit=1',
      { method: 'GET', headers: sbHeaders(env, false), signal: controller.signal },
    )
    if (!res || res.status !== 200) return false
    const data = await res.json()
    return Array.isArray(data) && data.length === 0
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

// Original non-Pi geometric BazaarNet market-bag icon (16/32/48px PNG frames),
// identical to artifacts/pibazaar/public/favicon.ico. Embedded so /favicon.ico is
// always served as image/x-icon even if the static asset is missing.
const FAVICON_ICO_BASE64 = 'AAABAAMAEBAAAAEAIADeAgAANgAAACAgAAABACAAVgcAABQDAAAwMAAAAQAgAM0MAABqCgAAiVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAACpUlEQVR4nFWSTaiUVRzGf//j+86Hc696M7sjFX1AQmUKWhBO9IXcXCduAldRFF0kDEKxTYugTS7CRYqbqIW0EsFNGrfNvSVhEky1uC5qlSAmNnfm/Zj3/J8WM++Aq3MO5zzPOc/vOQawePKz3d5MTxNjjxjbkhsSSKge3QFJWIaxSpkdv/vlF31b/OTzZxW4Spp2lY1mgjA9jhxJePTZ2hpNvCxuGX4wceIZS1tdDYeVjAQJAwZ5QXQHOQHopCmammk0rKzZ6sYiPxOQespGqsUBGOYFLz22kx/eeZOVd4/wyhOPsJEXBAAXYInnmcy9F5BSSbPM46riobk25w8f5Otffufcz79x/sgSD2/pUFYVhpAcJMM9DXKBTyBtAu4Ohpx67QW+X/+bb67/wYUbf3Kxv86nb/QYDIYYzKBKTlJDCsC9LOet/c9weM8u7o1ybp54G4AyRrbPdTj64l4uXO8zl6ZTPiLMapJjiOUDe1nYvsDZ1V/Z0WmzOL+Zc2s32PrAFo69/PyknakY9wm42iQxo6wiZ6+scal/kygRLHCpv87jV9bY091BYoa7Qx2hdhOabAAhGO00IVggWD03QChGMJuAdN3/ApNIQqCsIndGGUVVYWbcGWaUVSQJAZtehk8j1L8rAPl4zO2NIR8cep2nHlxg6bldYHDo6SdZ2r+Pyz9dIy9L5hsN4jSCLXx4opQrMWTFuOLRbXO8f2AfO7d2GGQFCOZbKf/8t8FXK9f46/a/NDYF3F24V7bt2Mcr1mi+6tmoMrOkHI8Z5QXUpCWIESRaaTIRx1hZmibKix8TCyx7WVy1RrOrPKMRjNbm1n1VaconxohHx5I0UVnekuKyAXTe+2h3kobTirFHVbWRG17DndBGjlwCZZitqsiPD7/7tv8/y5rOi6cHs+UAAAAASUVORK5CYIKJUE5HDQoaCgAAAA1JSERSAAAAIAAAACAIBgAAAHN6evQAAAcdSURBVHiclZdrjFVXFcd/a5/XfcwwvIZXW1pIB+jECaUVRRsFCQSaKGrLYIxGY2vq9INEE6s1qUG/1CbEmNA0gNVofbSUqcaipRJjSi1WKSkYkEERWgTLaBlmYGbuPO49ey8/nDP3nnu5WL3Jyd5n3733f+211v+/9hEAVAURBZiz7bFVID2qugbnFqAuQAEUTdu0A6popp80ms5Jx4SKqlzEcFCs2zX43Uf/lCxAAJUq+LZt4RwtbMfwoBgvcHEM1qYbN4BXDXoH8Kl1RhDPR21cwbqdQ2+FD9H7rTKoCN3dXmdnpzeguX2m0LLBjg4rqg7FJFY2ADUFzxrYbEwVVadgTKEorlQ6cGVGbhN9fdbQ22sHbLjdFFs22OHhMooA3v8NrtcDr7rbQ1Xc6EjZFAob2gZL2+nttTLrG4+u9MQcVuccqiYNS7q2Bopq2k129AQknaMKyfIGg2i6jwJOEaOxfa9vnNtKFAqTE4ml7wBuAKfK0Pgk1iX/GYFpUYgIOJddd+0+gKgqEviCjbf6wBqNKySnp8F114JPxhYBNnd1sGrhPAThtQv9/LrvDSqxJed7OHUZ8PoQpmNG4xhV1vjAfKxNLWtCs7QVoGwt03MhP9i8nnVdt4Ix1Xmv9J3ls8+8yKXRMULP4K4PnnjaWgSd76N41+d4bcyIYJ1jx0dWs275Eg6dPMv3Dh/HOsf9K7tYu3wJu+9dx71P7UMakrYxf5L/FFQ9/3/huGeEy6Vx7ljQzkdXLKPv3EXu+fE+BkrjCPBC3xv8rmcL629fxorf/pHfnznP7NYisbUNLKrvK4qpiUdzcANMVGLuvGEO2z+8moGxcXb+4RiXRkrMyueYmY+4OjbOE4eO0j80zLc3fYi1S25hrFwmDdA14DqloAqmyt1mHE9PP1waZ0FrkdVdS3n+6F/56bFTdMyeQUsY0BIGdLTP4BfHT/PDV17n/Z3L6Jg9nbGRMTwjGXfXwMkc2v9vMTIiXBmfZM2tC3l47XsoDV3h410d3L1sEQAiGcIAke9RGrrMA3et4OzAEC+fOU9rFCR0hQbwNLlnf+2bqhnQKQNEEtcvntnGwZ5uZhTylCYmCTwPI5KuT2VuyhKgHFuKUUipXGHNjp9w4uIlCoFX1YwsOKqYZuAKGIRSucInb1/KjNYil0ZK5PIRu189xoZdeyhby2ScPGVruXvXXnYeOkYuH3FpdIxiMc9nVnYxWa4gZENR//jXgqcWSiLg7cU86hz5wMeLIi4Oj/La+X4MQjEKcGlcj198m9vmzsKLIvLBJGots4uFpKKoa3p6ZcqAqjuzE5LWWocYQ/9wiWCizGRsKYQBbw5eIfQ8XCpS+cBn0lrO/WuASrlCRzGPda5BD+rB0yRsAo6iKqgqIkl5+Nj3n6PvQj+FlgKBMbzrsSfJ/lqjiKdfP8mTLx+h86b5nHikJ0nSqhEZJmRo71/3EiE1+RSBXVs2MhJb9hw5wf5TZ/n5ffcQGA+X1u+evb/hfbfcyH13rWCa7zHFwBqrMjTM4PnZ+NerYrZNMr01Cgl9D0lPHHimphtA6Hu05kKwbgq5jvPXiN5UCOrApyZlaKYKX3j2Rfr+8RaF1hZCz7D+iafrQtBWyLHvL6d55tWjdN58Ayce6cmcvlGAajh+U3AFFaqGiMAvP7+ZWIQdLx1mz9E+jnzlc0R+koQobNz9LOuXLuLrGz+An4rYVFFqVL9skfIbr1d1lwinTMYxqDK3tcC0mW0snN5Ke0ueO29K7gJJjght+YiO9pnctnAeI4NXUVUmKslayQDW51pDCLI1W4HAM/zq5Bm++MF3E3oeI4PD3L9qOZ+4o5OxSkycxtozhv0PbKElChkZHMb3DGKE5/98Ck+kpgMN4GkxcrYRHAXrHK1hyEunz7H1uQOMVWKKUcCcaS0sbp9JIfBpy0e05SOKYcDiubOYM62FYhQwaR1f3fMC+0/8jZZcmNGDenBUrUz/0sMXRMyNauNE/1J3VXUeGB6fYNHMNpbOmVUtpUYy9EITQUqj+fe3Bzjz78tMy4W1+Gf3VVXECDb+py/qDuIHnyaOHUzdjjLSrMr0XET/1RHeHBiqkTur6VMeTN9D32N6PqpXwjoBUiee8TTWg75Vu8NUyp9CAKeqaf5na4R1jtDziDzv2mxudCuKcw5rXd28DHgyK66osewwwzu+c0Sde1zyBU/VVZpVLNV0U2ex6ebW1t7j7Lt1qMuKT80z6VORKOfh4seH9/7oiNDd7dHZ6bUNju2TfH6Djo4qkH6kJHf4ZpWs0e3NOK61+QrqUDWSy4tOjB8YrYxuAqykeaZ0d4dt827eDvKgiAk0jlOCXN+AevG6fkgQQYxB47iCY+doPPIQvb3lVOOqya4ArT1fXmVM+nmuugDngkZwpR6sOXg1WSsgFxE9KGp3jfzsqbrP8/8A0KLkOpfISZAAAAAASUVORK5CYIKJUE5HDQoaCgAAAA1JSERSAAAAMAAAADAIBgAAAFcC+YcAAAyUSURBVHicvZp5kBzVecB/3+trZvZgdYEMAQQSIoCFFRljMIIlClgmlbL4IyusuBKKFLjKxFDYKQIEqjaqAKZim3JAOClDxTGEQ2wc45CKHY4CGUOEDbJByBh0IYFkBJJ2d/aYo/u9L3/0HD2zs6sVSaWrdt+b6e73ft/53tfTQvvx+OMea9dagIWDd5zpJBjA6SWq7nScmwcYUFCo/UPr/cx39b42L2i2tb6Sva/RdwiHFHlLxDyDxkOHv/X1XwMw8LjHUMpWP6QT/LE3f/1U8t5tojqA53ers2hiwbkpoJ3hG2izh2+cV1QMYgwYg8bxOOiQK7nbR//hrl3tQpjGoIODPmvX2mNvvXMdef9VE4RXqXXdrly2Wokdzur/C7wCzqrGVaflskVdt4TRVabgvdr7lRvXMbTWMjjot1pgcNBn/fpkwa13XGcKhXuoVHDWJggeWrdSBlQbzvHR4DPAWffRlrEa51XVWYznSxCgk5PXj9z3zXvrzFI3yfxb//YKr9D9mJZLVh2CqOnk00eE7/Bd875ZwLfGA43ZnHOIqISRZ8sTXyhuuHsjAwOeoCoLb7v9JOdHW1HtUpuA0BG+o4Y6arYVtNmdCq9tlm0VuE0Rzjk8D5AJ4njZyH3f3GsQUSdmvYnCHk0S1wKv08Fr5vwM8HoEeG2Hb46rmfEbChMxJNZJEPQ4I+sRUZl/851LxZfXEI1wCiAz+2abVTrACyACgqRXOMWptmhbM+O3W1s7fNdMHKqIgGrFqfuELz5flCjMablkQbxpM80s4T0jJNYxUYmJbZp2fWMoBB6B8bBqjxJeM8PXFOyclTDMmUrli76il4q1ioog08B3iocWgepaF4YnyhyTj+g/9QSWzO1DBHYdHmXLewc4OFGiLxfV7p/qPpoZv11hLfGgKlirqnqpL6pL1dpZwmtGhlZ4gGK5wp998gy+euEKTpvfR+h5AMTWsXt4lA0/+yXfffl18r6PqSMfLXx6iForAksNylycBW36vmaDtB2+JbDSVgTGKlXu/NwFPPCFz7F0fh+BMbVAEAIjLOrr5Z6Bz7Lh8j+gEicdrJlRWDYJTBGo4UagOtevRVrj5qPN8b4IhybLXHfBcr626lyKYxN0RyEv7N7Pszv2YJ2jf/GJrFp8IsWxCa6+cAX7R8dY/9RLzC3kSFynTFSHpxN8iyVkwV/frlMzTYeBOqRJAZwqffmIF7+8lr5chO8Z/uap/+Ybz/+CxLk0+wF/cf4n+MbnL8ZaR+IcF9z7CHuHi/hGcNoKr9Ok5PZWqe0sP2qONwKHR4qsPPl4FvZ243mGf9+2kzue3UxvFDKvkGd+Ice8fI57f/oK//LKNkLfp7eQ45LTTqY4PDpFYQ34Dq7aDo8q5mjTZP0CBxgR1p27jD9ZfjqJdQT5iCe27cA3HsYI1lmscyBKFAY88cYO/CjAWcflH1/CVf2foicMsM4hLfDagakpYJbLHDV83dyqRJ7HhjUXs/qsxew5PMof3/8DntvxLpFnKMfpOhBbSzlO8I3h1ffeZ/WGR/nF3t/Sv3QR/7TuD1nQXUiFnKKkdnidKqAq/mxyfHZABTwRKknCockSB8YmmVPIU7GWF3bvI/I8juvJp6VDdtxamn5h17sUyxXUKR+MjfPh+CTlJKEQ+Li6IFO2He2bvWYr829en00xs4CH8UrMx3q6uPHic1h79lLygY91jolqXNsyZColbYjR2F4UQh/f80is5Ydbt3Pn0y+x++AwPbkQa6cKMR08Sk2AWcIbgVI14ZS5vTxx5edZfNw8SpNl6h4bGIOiSFuh15QlPZdkXKZQyLH/8Chr7v9XXt93gK4waLFEqytPFcLMtEDV/U4zfQHuu3wVi4+dy3BxohYOSuh5WFWMpICxtbUYSPuJcxgRrDoCzzT8eaQ4wfF9vdx/xWUNS0on+EzsZYUwTe5O8E0LGISJSsynT1rIykUnMDZZJvK9FN732TM8yspvP8jNTz5PEKShVVuIAQh8n5uefJ6V336IvcNjhL5fu9ejOFli+YkL+f3TTma8XMWIdPaGdmGaFuiQZzPwkLpPNbGcvmAOpgYO6UIWBD5v7P+QLTvf5UdbtzNRruAb03AtYwyVOOa/3tzFlu17eGXvfoLATxew+jSe4czj5uGsnR66gxB+c4S2RaLNGqgAiidN/3aqWAfWWrqjEC8f0hUGWKdY57A1l0vXDMPcQg4vDPCMpOedIpLOIaTrSj09zkYITdPo1GBtSR31vmhDo/UY7Y7CtFPIpeC1DDKnkMP4fmsikDS0rXN0RSFeV56+Wr4qlisZhvqc7Tmfls/10y0WmALfEg/SsoBEvs93X/olT/1mN8f2drNvpEg+Cjk4McnVj/0nXs2Ps/lo70iRfD7HPT99hSe37eSD4jif/d1TuPLcZTNmmvY2m1b92cGnFmhoSISqtdz17GZ273oPAh8Cnzm93YyWK3zvuZ/T6cgf000uCvnJ1u1QjSFO2LLvAOtWnEmUEzrWyJm2UxHkT59r26WVFuFCz/DAFZfx4zd30ZuP2HVwhMe2bGNBdxfXX3QOvjG4jAUEeOTVbewbLrLu3GWcsXABxVKZy844lcBPK1mZwQKd4FHwZwdft0DtpAilOGHVWUtYteIsIGTb9u388+ZfMa+Q586B1eAFZAYDhBd2vsvO/R9w7coVrDx7OVCCSpWR4ji5XNS08CzhGxZoh+/8rKY2uKYxkA8CnnljB5t27mVhbzdvHThEFAQMl8r83X9sIvAMTjMWENhfHCfKRXz/51t57bcHeX+0SP/ik7lw8YnN+Y4CPpNGM/CdgqnxseZutRj40sYfs3v3exAF4HvM6enm4MQkNw39pFXw2pHv7aKQj3jgxS0QJ1CJefiU3+G1v/pzolyY2Q3MDj61wJTonga+ZXemBJ7HLZeez4+2vk1PLuKDsQlefmc/PbmQ1eeeXVtNm1IIwuZ39jE8UeKipYs4/pgexsoV1ixb2hoDNSGmKLJlwc1aYDbwjSDW9HG2CNUk4ZrP/B5Xn7ccyYW8+OYu+u99iCU9c3n0yjWEHdaBi+95iJ8dGuHGVZ/mj875ODpZQoxHsVQml5NGEM+0+8y4CkBqgY7wdcHq99TSaDVp7iTHyxUS5+gV4cPxSex4iYlqlclqTJw4XG0yA1hVDoxNYssVSrHFlasUy1U8YxpzV2zS4kJHEkJV8WcFj+IUIs+w9f0PSaoJRgQjQmA84iTm/FNO4E/7P8X5i06gOxdRrsaNbYdTJR+FXHfRJ9l80sfoX3IScRwTGA8RSFTBOn717vuYxk51ZiHq7ilzvnqLtvtVO3y9NSKMV6o8fuUa1qw4i+HRMQIv1aBnDPkwQGuFTaejKwwQYyhV40YZGVvHnGO6eX7bDi77++8T1jeKR4JvBLGqpkluZvi6yQJj+MoPnua4nm7OW3oy1KswhThJahVX0FEA6xR1lsjzwPfSzVsY8Po773H1gz9s1BszxUBrZlKVOTfcchCReTinWs81jY1UKzykO8ZyHJP3fb70meWsPmMx8wq5lnjN3Nz5qKlspFThmd/s5B+fe5mRyTL50Me56d0nA6+IiFp3SPpuuOkl4wXnubiqIJmnFFPhs65kraVYqhAFHvlacdIi/Aw+XL+kHMdUqzGFKEwXvkYp2en6zDhOHb4vJPFmX50+rYE5H8TNDN/UqKuVh/O68jhN9/WzWXQko0VFyfk+XYGPdVrT/CzgFRBURIxz+rRxvnlYK5Uy1B8Y64zw2WIicbYxsWi6EE3XNn8OTY/6g6zEOlTrP9+2uk8zG7W0ChiN47JR+7AZu/uut1XdRsnlBOdsw/odS7jWAbWh0Y4TtbRaX13b/+rAmmnRzvOnrZUwFNRuHNv40NsGVRHrBl2lMoaXOuI0j7Sbk0xn2iP6/eyu1xZhMm36S6XRSmUskXgQVAxr15qR73xrj9rqNeIHRkUUVTdTPdqw5Gxgjha+/ftWeBXfN2qTa8qPPLKHgbXGMDRkGRz0ixvu3mgnJ6+XMPIwxqCaNOzYXvC3W2QaYWYT2LO4XnEuwRgjfuC5Sun6iY0PbaS/32doyDZL1v5Bn03rk95rv7bO+P538IM+rZTAqU0L4lo8HumJwf8JfD1gRAFPwhCN4xG18bUTjz34KP39Pps2JdD+skftV/tjvnzDqeL5tyk6IKb2soetv+wxA3zdYP/b2BBADGIETZJxYMgrlW8f/bdHdjEw4DE01HjZY+pDzMwFc6/7yzOdyoCz9hJUM6/bzAD/EZ8uNH3eORU5ZJC3VOQZ1A6NP/y9X7ez1Y//AavuecO2AAiFAAAAAElFTkSuQmCC'

function faviconBytes() {
  const bin = atob(FAVICON_ICO_BASE64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function serveFavicon(request, env, url) {
  const headers = {
    'content-type': 'image/x-icon',
    'cache-control': 'public, max-age=86400',
  }
  try {
    if (env && env.ASSETS) {
      const asset = await env.ASSETS.fetch(request)
      const ct = asset.headers.get('content-type') || ''
      if (asset.ok && !ct.includes('text/html')) {
        const buf = await asset.arrayBuffer()
        const sig = new Uint8Array(buf.slice(0, 4))
        // ICO header: 00 00 01 00
        if (sig.length === 4 && sig[0] === 0 && sig[1] === 0 && sig[2] === 1 && sig[3] === 0) {
          return applySecurityHeaders(new Response(request.method === 'HEAD' ? null : buf, { status: 200, headers }))
        }
      }
    }
  } catch { /* fall through to embedded icon */ }
  const bytes = faviconBytes()
  return applySecurityHeaders(new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers }))
}


const SITEMAP_PATHS = ['/', '/browse', '/support', '/terms', '/privacy', '/refund']

const MANIFEST_JSON = JSON.stringify({
  name: 'BazaarNet',
  short_name: 'BazaarNet',
  description: 'Peer-to-peer local marketplace',
  start_url: '/',
  display: 'standalone',
  background_color: '#FBF7F1',
  theme_color: '#0F6B73',
  icons: [
    { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: '/favicon.ico', sizes: '48x48', type: 'image/x-icon' },
  ],
})

const ROBOTS_TXT = 'User-agent: *\nAllow: /\n\nSitemap: https://pibazaar-j7v.pages.dev/sitemap.xml\n'

function sitemapXml(origin) {
  const base = String(origin || 'https://pibazaar-j7v.pages.dev').replace(/\/+$/, '')
  const urls = SITEMAP_PATHS.map((p) => '  <url><loc>' + base + p + '</loc></url>').join('\n')
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n'
}

function serveDiscoveryFile(request, body, contentType) {
  return applySecurityHeaders(new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': contentType,
      'cache-control': 'public, max-age=300',
    },
  }))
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
  if (url.pathname === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
    return serveDiscoveryFile(request, sitemapXml(url.origin), 'application/xml; charset=utf-8')
  }
  if (url.pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
    return serveDiscoveryFile(request, ROBOTS_TXT, 'text/plain; charset=utf-8')
  }
  if (url.pathname === '/manifest.json' && (request.method === 'GET' || request.method === 'HEAD')) {
    return serveDiscoveryFile(request, MANIFEST_JSON, 'application/json; charset=utf-8')
  }
  if (url.pathname === '/favicon.ico' && (request.method === 'GET' || request.method === 'HEAD')) {
    return serveFavicon(request, env, url)
  }
  const assetRes = await env.ASSETS.fetch(request)
  if (request.method === 'GET' || request.method === 'HEAD') {
    const ct = assetRes.headers.get('content-type') || ''
    const last = url.pathname.split('/').pop() || ''
    const looksLikeFile = last.includes('.')
    // Cloudflare Pages may answer a missing path with the SPA shell (200 text/html)
    // or with 404. Either way, a navigation to a non-file path gets the SPA shell,
    // with HTTP 404 when the path is not a known client route (real 404, branded UI).
    const shellServed = assetRes.status === 404 || (assetRes.status === 200 && ct.includes('text/html') && url.pathname !== '/' && !looksLikeFile)
    if (shellServed && !looksLikeFile) {
      const accept = request.headers.get('accept') || ''
      if (assetRes.status === 200 || accept.includes('text/html') || accept === '' || accept.includes('*/*')) {
        const spa = assetRes.status === 200 && ct.includes('text/html') && url.pathname !== '/'
          ? assetRes
          : await env.ASSETS.fetch(
              new Request(new URL('/index.html', url.origin), { method: 'GET', headers: request.headers }),
            )
        let known = isKnownSpaRoute(url.pathname)
        if (known) {
          const productId = productDetailId(url.pathname)
          if (productId !== null && (await isMissingProductDetail(productId, env, fetchImpl))) known = false
        }
        const out = applySecurityHeaders(spa)
        if (known) return out
        const headers = new Headers(out.headers)
        headers.set('cache-control', 'no-store')
        // Unknown client routes are real 404s: tell crawlers not to index the branded 404 shell.
        headers.set('x-robots-tag', 'noindex, nofollow')
        return new Response(request.method === 'HEAD' ? null : out.body, { status: 404, statusText: 'Not Found', headers })
      }
    }
  }
  return applySecurityHeaders(assetRes)
}

export default {
  fetch(request, env) {
    return handleRequest(request, env)
  },
}
