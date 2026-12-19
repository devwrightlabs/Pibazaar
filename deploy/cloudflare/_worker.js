/**
 * PiBazaar Cloudflare Pages advanced-mode worker.
 *
 * Intercepts /api/* and serves it from the Supabase project (PostgREST) using the
 * SUPABASE_URL and SUPABASE_ANON_KEY environment variables configured on the Pages
 * project. Every other request is passed to the static assets (SPA fallback to
 * /index.html is preserved by Pages itself).
 *
 * Response shapes mirror artifacts/api-server (Express) so the frontend contract
 * in artifacts/pibazaar/src/lib/api is unchanged.
 *
 * Supabase schema (legacy Next.js schema) -> API contract mapping:
 *   listings.seller_id        -> sellerId
 *   listings.price_in_pi      -> priceInPi (falls back to price_pi)
 *   listings.image_urls[]     -> images (falls back to [image_url])
 *   listings.condition        -> condition (used -> good, refurbished -> fair)
 *   listings.status           -> status (paused -> draft, banned/deleted -> removed)
 *   listings.ships_from       -> country
 *   users / profiles          -> public seller profile
 */

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } })
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function sbHeaders(env, extra = {}) {
  const key = env.SUPABASE_ANON_KEY
  const h = { apikey: key, accept: 'application/json', ...extra }
  // Legacy JWT anon keys are also sent as Bearer; new publishable keys are not JWTs.
  if (key && key.startsWith('eyJ')) h.authorization = 'Bearer ' + key
  return h
}

async function sbGet(env, path) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '')
  const res = await fetch(base + '/rest/v1/' + path, { headers: sbHeaders(env) })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  return { res, data }
}

async function sbGetCounted(env, path) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '')
  const res = await fetch(base + '/rest/v1/' + path, { headers: sbHeaders(env, { prefer: 'count=exact' }) })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  const range = res.headers.get('content-range') || ''
  const totalStr = range.split('/')[1]
  const total = totalStr && totalStr !== '*' ? Number(totalStr) : Array.isArray(data) ? data.length : 0
  return { res, data, total }
}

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
  if (s === 'active' || s === 'sold') return s
  if (s === 'paused') return 'draft'
  if (s === 'banned' || s === 'deleted') return 'removed'
  return s || 'active'
}

function serializeListing(row) {
  let images = Array.isArray(row.image_urls) ? row.image_urls.filter((x) => typeof x === 'string' && x) : []
  if (images.length === 0 && typeof row.image_url === 'string' && row.image_url) images = [row.image_url]
  return {
    id: row.id,
    sellerId: row.seller_id,
    title: row.title ?? '',
    description: row.description || row.detailed_description || '',
    priceInPi: num(row.price_in_pi) ?? num(row.price_pi) ?? 0,
    category: row.category ?? 'Other',
    condition: mapCondition(row.condition),
    productType: 'physical',
    status: mapStatus(row.status ?? (row.is_active === false ? 'paused' : 'active')),
    images,
    locationLat: num(row.location_lat),
    locationLng: num(row.location_lng),
    city: null,
    country: row.ships_from ?? null,
    originCountry: row.ships_from ?? null,
    allowOffers: true,
    isBoosted: Boolean(row.is_boosted),
    isProSeller: false,
    shippingCarrier: null,
    scheduledFor: null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

async function loadSeller(env, sellerId) {
  if (!sellerId || !UUID_RE.test(sellerId)) return null
  const id = encodeURIComponent(sellerId)
  const [u, p] = await Promise.all([
    sbGet(env, 'users?select=id,username,avatar_url,created_at&id=eq.' + id + '&limit=1').catch(() => ({ data: null })),
    sbGet(env, 'profiles?select=id,username,avatar_url,bio,is_verified,is_pro_seller,seller_rating,created_at&id=eq.' + id + '&limit=1').catch(() => ({ data: null })),
  ])
  const user = Array.isArray(u.data) ? u.data[0] : null
  const prof = Array.isArray(p.data) ? p.data[0] : null
  if (!user && !prof) return null
  return {
    id: sellerId,
    username: (user && user.username) || (prof && prof.username) || 'Pioneer',
    avatarUrl: (user && user.avatar_url) || (prof && prof.avatar_url) || null,
    bio: (prof && prof.bio) || null,
    trustScore: prof && prof.seller_rating != null ? Number(prof.seller_rating) : 0,
    totalSales: 0,
    isVerified: Boolean(prof && prof.is_verified),
    isKycVerified: false,
    createdAt: (user && user.created_at) || (prof && prof.created_at) || null,
    isProSeller: Boolean(prof && prof.is_pro_seller),
  }
}

function dbError(detail) {
  return json({ error: 'Database unavailable', detail: detail || undefined }, 503)
}

async function healthz(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ status: 'error', database: 'not_configured' }, 503)
  }
  try {
    const { res, data } = await sbGet(env, 'listings?select=id&limit=1')
    if (!res.ok || !Array.isArray(data)) {
      return json({ status: 'error', database: 'error', code: res.status }, 503)
    }
    return json({ status: 'ok', database: 'connected' })
  } catch (e) {
    return json({ status: 'error', database: 'unreachable' }, 503)
  }
}

// Escape a value for PostgREST filter syntax.
function pgLike(q) {
  return q.replace(/[\\%_]/g, (m) => '\\' + m).replace(/[(),."]/g, ' ')
}

async function listListings(env, url) {
  const sp = url.searchParams
  const q = (sp.get('q') || sp.get('search') || '').trim()
  const category = sp.get('category')
  const condition = sp.get('condition')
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
  const ands = []
  if (q) {
    const like = pgLike(q)
    ands.push('or(title.ilike.*' + like + '*,description.ilike.*' + like + '*)')
  }
  if (ands.length) params.set('and', '(' + ands.join(',') + ')')
  if (category && category !== 'All') params.set('category', 'eq.' + category)
  if (condition) {
    // Reverse-map API condition names onto the legacy enum (new, like_new, used, refurbished).
    const rev = { good: 'used', fair: 'refurbished' }
    params.set('condition', 'eq.' + (rev[condition] || condition))
  }
  if (country) params.set('ships_from', 'eq.' + country)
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

  const { res, data, total } = await sbGetCounted(env, 'listings?' + params.toString())
  if (res.status === 416) return json({ listings: [], total, limit, offset })
  if (!res.ok || !Array.isArray(data)) return dbError('listings query failed (' + res.status + ')')
  return json({ listings: data.map(serializeListing), total, limit, offset })
}

async function getListing(env, id) {
  if (!UUID_RE.test(id)) return json({ error: 'Listing not found' }, 404)
  const { res, data } = await sbGet(env, 'listings?select=*&id=eq.' + encodeURIComponent(id) + '&deleted_at=is.null&limit=1')
  if (!res.ok || !Array.isArray(data)) return dbError('listing query failed (' + res.status + ')')
  const row = data[0]
  if (!row || row.status === 'deleted' || row.status === 'banned') return json({ error: 'Listing not found' }, 404)
  const listing = serializeListing(row)
  const seller = await loadSeller(env, row.seller_id)
  if (seller) listing.isProSeller = Boolean(seller.isProSeller)
  if (seller) delete seller.isProSeller
  return json({ listing, seller })
}

async function getPublicUser(env, id, sub) {
  if (!UUID_RE.test(id)) {
    if (!sub) return json({ error: 'User not found' }, 404)
    return json(sub === 'listings' ? { listings: [] } : { reviews: [] })
  }
  if (sub === 'listings') {
    const { res, data } = await sbGet(env, 'listings?select=*&seller_id=eq.' + id + '&deleted_at=is.null&order=created_at.desc&limit=100')
    if (!res.ok || !Array.isArray(data)) return dbError()
    return json({ listings: data.map(serializeListing) })
  }
  if (sub === 'reviews') return json({ reviews: [] })
  const seller = await loadSeller(env, id)
  if (!seller) return json({ error: 'User not found' }, 404)
  delete seller.isProSeller
  return json({ user: seller })
}

// Routes that require a signed-in user in the Express API. The Express API
// answers unauthenticated requests with 401 { error: "Unauthorized" }.
const AUTH_PREFIXES = [
  '/auth/me', '/users/me', '/escrow', '/conversations', '/notifications',
  '/addresses', '/favorites', '/storage/uploads', '/messages', '/offers', '/orders', '/saved', '/dashboard',
]

async function handleApi(request, env, url) {
  const method = request.method.toUpperCase()
  let path = url.pathname.replace(/^\/api/, '') || '/'
  if (path.length > 1) path = path.replace(/\/+$/, '')

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { allow: 'GET, HEAD, POST, PATCH, DELETE, OPTIONS' } })
  }

  if (method === 'GET' || method === 'HEAD') {
    if (path === '/' || path === '/healthz') return healthz(env)
    if (path === '/listings') {
      try { return await listListings(env, url) } catch { return dbError('listings query failed') }
    }
    let m = path.match(/^\/listings\/([^/]+)$/)
    if (m && m[1] !== 'bulk') {
      try { return await getListing(env, decodeURIComponent(m[1])) } catch { return dbError('listing query failed') }
    }
    m = path.match(/^\/users\/([^/]+)(?:\/(listings|reviews))?$/)
    if (m && m[1] !== 'me') {
      try { return await getPublicUser(env, decodeURIComponent(m[1]), m[2]) } catch { return dbError() }
    }
    if (path === '/shipping/carriers') return json({ carriers: [] })
  }

  if (path === '/auth/logout' && method === 'POST') return json({ ok: true })

  if (path === '/auth/pi' || path === '/auth/login' || path === '/auth/signup') {
    return json({ error: 'Pi sign-in is not available on this deployment yet.' }, 503)
  }

  if (AUTH_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
    return json({ error: 'Unauthorized' }, 401)
  }
  if (/^\/listings(\/|$)/.test(path) || /^\/reviews(\/|$)/.test(path) || /^\/payments(\/|$)/.test(path) || /^\/pi\//.test(path)) {
    return json({ error: 'Unauthorized' }, 401)
  }

  return json({ error: 'Not found' }, 404)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/ws') return json({ error: 'Not found' }, 404)
      try {
        return await handleApi(request, env, url)
      } catch {
        return json({ error: 'Internal server error' }, 500)
      }
    }
    const assetRes = await env.ASSETS.fetch(request)
    // SPA fallback for client-side routes when Pages does not already rewrite them.
    if (assetRes.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) {
      const accept = request.headers.get('accept') || ''
      const last = url.pathname.split('/').pop() || ''
      if (!last.includes('.') && (accept.includes('text/html') || accept === '' || accept.includes('*/*'))) {
        return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { method: 'GET', headers: request.headers }))
      }
    }
    return assetRes
  },
}
