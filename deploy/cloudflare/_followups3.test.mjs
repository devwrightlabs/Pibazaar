import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleRequest, SHOWCASE_ITEMS } from './_worker.js'
import { createShareCardCache, SHARE_CACHE_MS } from '../../artifacts/pibazaar/src/lib/shareCardCache.ts'

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SESSION_SECRET: 'test-session-secret-with-at-least-32-chars-0123456789',
  ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) },
}
const read = (p) => readFileSync(new URL('../../artifacts/pibazaar/src/' + p, import.meta.url), 'utf8')
const ID = '11111111-1111-4111-8111-111111111101'

async function api(path) {
  const calls = []
  const response = await handleRequest(new Request('https://bazaarnet-app.pages.dev' + path), env, async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET' })
    return new Response('[]', { headers: { 'content-type': 'application/json', 'content-range': '*/0' } })
  })
  assert.equal(response.status, 200)
  assert.ok(calls.every((c) => c.method === 'GET'), 'showcase data must not write to the database')
  return response.json()
}

const PLACES = {
  Nassau: [24.98, 25.12, -77.55, -77.30],
  Freeport: [26.45, 26.60, -78.85, -78.60],
  'Marsh Harbour': [26.50, 26.58, -77.12, -77.02],
  'George Town': [23.46, 23.55, -75.82, -75.73],
  "Governor's Harbour": [25.15, 25.24, -76.29, -76.20],
}

test('all showcase listings have Bahamas coordinates matching their stated location', async () => {
  const { listings } = await api('/api/listings?limit=100')
  assert.equal(listings.length, SHOWCASE_ITEMS.length)
  assert.equal(listings.length, 8)
  for (const listing of listings) {
    assert.equal(listing.country, 'Bahamas')
    const bounds = PLACES[listing.city]
    assert.ok(bounds, 'known Bahamas city: ' + listing.city)
    assert.equal(typeof listing.locationLat, 'number')
    assert.equal(typeof listing.locationLng, 'number')
    assert.ok(listing.locationLat >= bounds[0] && listing.locationLat <= bounds[1], listing.title)
    assert.ok(listing.locationLng >= bounds[2] && listing.locationLng <= bounds[3], listing.title)
    assert.equal(listing.showcase, true)
    assert.equal(listing.isSample, true)
    assert.equal(listing.allowOffers, false)
    const detail = await api('/api/listings/' + listing.id)
    assert.equal(detail.listing.locationLat, listing.locationLat)
    assert.equal(detail.listing.locationLng, listing.locationLng)
  }
  assert.ok(listings.some((l) => l.city === 'Nassau'))
  assert.ok(listings.some((l) => l.city === 'Freeport'))
})

function deferred() {
  let resolve, reject
  const promise = new Promise((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const card = (title = 'Original', status = 'active') => ({
  shareCard: { title, status, priceInPi: 3, canonicalUrl: 'https://bazaarnet-app.pages.dev/products/' + ID },
})
const snap = { title: 'Original', status: 'active', priceInPi: 3 }

test('background refresh keeps the old share card until the replacement resolves, even after 60 seconds', async () => {
  let now = 1000
  let next = Promise.resolve(card())
  const cache = createShareCardCache(() => next, () => now)
  await cache.prefetch(ID, snap)
  now += SHARE_CACHE_MS + 1000
  const d = deferred()
  next = d.promise
  const pending = cache.refresh(ID, snap)
  assert.equal(cache.get(ID, snap)?.title, 'Original')
  assert.equal(cache.get(ID, { ...snap, title: 'Different' }), null, 'a known listing change still prevents stale sharing')
  void cache.prefetch(ID, snap)
  assert.equal(cache.get(ID, snap)?.title, 'Original')
  d.resolve(card())
  await pending
  assert.equal(cache.get(ID, snap)?.title, 'Original')

  const d2 = deferred()
  next = d2.promise
  const second = cache.refresh(ID, snap)
  assert.equal(cache.get(ID)?.title, 'Original')
  d2.resolve(card('Replacement'))
  await second
  assert.equal(cache.get(ID)?.title, 'Replacement')
})

for (const mode of [404, 410, 'removed', 'deleted']) {
  test('background refresh clears the cached share card for ' + mode, async () => {
    let next = Promise.resolve(card())
    const cache = createShareCardCache(() => next)
    await cache.prefetch(ID, snap)
    const d = deferred()
    next = d.promise
    const pending = cache.refresh(ID, snap)
    await Promise.resolve()
    assert.equal(cache.get(ID, snap)?.title, 'Original')
    if (typeof mode === 'number') d.reject(Object.assign(new Error('missing'), { status: mode }))
    else d.resolve(card('Original', mode))
    await pending
    assert.equal(cache.get(ID, snap), null)
    assert.equal(cache.get(ID), null)
    assert.equal(cache.needsRefresh(ID, snap), true)
  })
}

test('layer switcher, marker hit areas, and external map details have accessible sizing', () => {
  const css = read('styles/map-controls.css')
  assert.match(css, /\.leaflet-control-layers \.leaflet-control-layers-toggle,[\s\S]*?width: 44px !important;[\s\S]*?height: 44px !important;/)
  for (const file of ['components/MapView.tsx', 'components/MapBase.tsx']) {
    const source = read(file)
    assert.match(source, /className: 'bn-listing-marker',\s*iconSize: \[44, 44\]/)
    assert.match(source, /<MapMarkerPanel /)
    assert.doesNotMatch(source, /bindPopup|<Popup/)
  }
})

test('map list, empty state, errors, back navigation, and copy confirmation use the requested presentation', () => {
  const list = read('components/MappedListingList.tsx')
  assert.ok(list.indexOf('<span data-mapped-price=') < list.indexOf('<ItemHeading'))
  assert.match(list, /<ItemHeading className="[^"]*min-h-\[44px\]/)
  assert.match(list, /href="\/browse"[\s\S]*?Browse all listings/)
  const view = read('components/MapView.tsx')
  assert.match(view, /<FeedErrorState/)
  assert.match(view, /refetchListings\(\)/)
  assert.match(read('app/map/page.tsx'), /hasInAppHistory\(\)[\s\S]*?window\.history\.back\(\)[\s\S]*?setLocation\('\/'\)/)
  const share = read('components/placeholders/ShareListingButton.tsx')
  const toast = share.slice(share.indexOf('data-testid="sample-share-copied"'), share.indexOf('<SuccessToast'))
  assert.match(toast, />Link copied</)
  assert.doesNotMatch(toast, /\{copiedSample\}/)
  assert.match(share, /payload\.sample \? payload\.text : payload\.url/)
  assert.match(read('app/products/[id]/page.tsx'), /role="status"[\s\S]*?data-testid="listing-refresh-notice"/)
})

test('stored showcase listings without coordinates use catalog locations without database writes', async () => {
  const rows = SHOWCASE_ITEMS.map((item) => ({
    id: item.id, seller_id: null, title: 'Stored ' + item.title, price_in_pi: String(item.priceInPi),
    status: 'active', images: [], city: 'Miami', country: 'United States',
    location_lat: null, location_lng: null,
  }))
  const request = async (path) => {
    const response = await handleRequest(new Request('https://bazaarnet-app.pages.dev' + path), env, async (url, opts = {}) => {
      assert.equal(opts.method || 'GET', 'GET')
      const u = decodeURIComponent(String(url))
      let data = []
      if (u.includes('/rest/v1/listings')) {
        if (u.includes('id=eq.')) data = rows.filter((r) => u.includes('id=eq.' + r.id))
        else if (!u.includes('id=not.in.')) data = rows
      }
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'content-range': '0-7/8' } })
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const list = await request('/api/listings?limit=100')
  assert.equal(list.listings.length, 8)
  for (const listing of list.listings) {
    const item = SHOWCASE_ITEMS.find((i) => i.id === listing.id)
    assert.equal(listing.title, 'Stored ' + item.title)
    assert.equal(listing.locationLat, item.locationLat)
    assert.equal(listing.locationLng, item.locationLng)
    assert.equal(listing.city, item.city)
    assert.equal(listing.showcase, true)
  }
  const detail = await request('/api/listings/' + ID)
  assert.equal(detail.listing.locationLat, SHOWCASE_ITEMS[0].locationLat)
  assert.equal(detail.listing.country, 'Bahamas')
  assert.equal(rows[0].location_lat, null)
})

test('a share-card refresh that never answers times out, aborts, and keeps the old card', async () => {
  let now = 1000
  let mode = 'ok'
  let seenSignal = null
  const cache = createShareCardCache((_id, signal) => {
    if (mode === 'ok') return Promise.resolve(card())
    seenSignal = signal
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  }, () => now, 40)
  await cache.prefetch(ID, snap)
  now += SHARE_CACHE_MS + 1000
  mode = 'hang'
  const started = Date.now()
  await cache.refresh(ID, snap)
  assert.ok(Date.now() - started < 5000, 'refresh settled after the timeout')
  assert.ok(seenSignal, 'refresh passes an AbortSignal to the loader')
  assert.equal(seenSignal.aborted, true, 'timed-out refresh is aborted')
  assert.equal(cache.get(ID, snap)?.title, 'Original', 'old card is kept after a timeout')
  assert.equal(cache.get(ID)?.title, 'Original')

  // The pending slot is released, so a later refresh can replace the card.
  mode = 'ok'
  await cache.refresh(ID, snap)
  assert.equal(cache.get(ID)?.title, 'Original')
})

test('a refresh that answers after its timeout does not replace the kept card', async () => {
  let mode = 'ok'
  let release
  const cache = createShareCardCache(() => {
    if (mode === 'ok') return Promise.resolve(card())
    return new Promise((resolve) => { release = resolve })
  }, Date.now, 30)
  await cache.prefetch(ID, snap)
  mode = 'late'
  const pending = cache.refresh(ID, snap)
  await new Promise((r) => setTimeout(r, 80))
  release(card('Late replacement'))
  await pending
  assert.equal(cache.get(ID)?.title, 'Original')
})

test('Buy and checkout are disabled while the stale listing notice is showing', () => {
  const product = read('app/products/[id]/page.tsx')
  assert.match(product, /const staleListing = Boolean\(error && !isMissing\)/)
  assert.match(product, /disabled=\{staleListing\}/)
  assert.match(product, /if \(staleListing\) return\s*\n\s*setLocation\(`\/checkout\//)
  const checkout = read('app/checkout/[listingId]/page.tsx')
  assert.match(checkout, /const staleListing = Boolean\(error && !listingMissing && listing\)/)
  assert.match(checkout, /disabled=\{createEscrow\.isPending \|\| pegpayPending \|\| staleListing\}/)
  assert.match(checkout, /if \(!listing \|\| staleListing\) return/)
})

test('Tab from a focused map moves straight to the open details panel', () => {
  const bridge = read('lib/mapPanelFocus.ts')
  assert.match(bridge, /event\.key !== 'Tab' \|\| event\.shiftKey/)
  assert.match(bridge, /document\.activeElement !== map/)
  assert.match(bridge, /target\.focus\(/)
  assert.match(read('components/MapView.tsx'), /useMapPanelTabBridge\(mapShellRef/)
  assert.match(read('components/MapBase.tsx'), /useMapPanelTabBridge\(mapShellRef/)
  const panel = read('components/MapMarkerPanel.tsx')
  assert.match(panel, /leaflet-container'\)\?\.focus/)
})

const sleep20 = () => new Promise((r) => setTimeout(r, 20))

test('repeated share-card timeouts cannot extend a card beyond five minutes after the last successful fetch', async () => {
  let now = 1000
  let mode = 'ok'
  let title = 'Original'
  const cache = createShareCardCache((_id, signal) => {
    if (mode === 'ok') return Promise.resolve(card(title))
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  }, () => now, 5)
  const fetched = now
  await cache.prefetch(ID, snap)
  mode = 'hang'
  for (let elapsed = 55_000; elapsed < 300_000; elapsed += 55_000) {
    now = fetched + elapsed
    await cache.refresh(ID, snap)
    assert.equal(cache.get(ID)?.title, 'Original', 'old card retained at ' + elapsed + 'ms')
  }
  now = fetched + 300_000 - 1
  assert.equal(cache.get(ID)?.title, 'Original')
  now = fetched + 300_000
  assert.equal(cache.get(ID), null, 'hard cap expires the old card')
  await cache.refresh(ID, snap)
  assert.equal(cache.get(ID), null, 'another timeout does not revive it')

  mode = 'ok'
  title = 'Fresh'
  await cache.prefetch(ID, snap)
  assert.equal(cache.get(ID)?.title, 'Fresh')
  const freshAt = now
  mode = 'hang'
  now = freshAt + 55_000
  await cache.refresh(ID, snap)
  now = freshAt + 100_000
  assert.equal(cache.get(ID)?.title, 'Fresh', 'a successful fetch starts a new retention window')
})

test('a background refresh does not serve a card five minutes old', async () => {
  let now = 1000
  let hang = null
  const cache = createShareCardCache(() => hang ? hang.promise : Promise.resolve(card()), () => now)
  await cache.prefetch(ID, snap)
  now += 300_000
  hang = deferred()
  const pending = cache.refresh(ID, snap)
  assert.equal(cache.get(ID), null)
  hang.resolve(card('New'))
  await pending
  assert.equal(cache.get(ID)?.title, 'New')
})

for (const kind of ['prefetch', 'refresh']) {
  test('unsubscribing the last consumer aborts an in-flight share-card ' + kind, async () => {
    const calls = []
    const cache = createShareCardCache((id, signal) => {
      const d = deferred()
      calls.push({ id, signal, d })
      return d.promise
    })
    const first = cache.subscribe(ID)
    const second = cache.subscribe(ID)
    const other = cache.subscribe('other')
    const pending = cache[kind](ID, snap)
    const otherPending = cache.prefetch('other', snap)
    await sleep20()
    assert.equal(calls.length, 2)

    first()
    first() // A repeated unsubscribe must not remove the remaining subscriber.
    assert.equal(calls[0].signal.aborted, false, 'another subscriber still needs this fetch')
    second()
    assert.equal(calls[0].signal.aborted, true, 'last unsubscribe aborts the fetch')
    assert.equal(calls[1].signal.aborted, false, 'other listings are unaffected')
    await pending

    const again = cache.subscribe(ID)
    const replacement = cache.prefetch(ID, snap)
    await sleep20()
    assert.equal(calls.length, 3, 'a new subscriber starts a fresh fetch')
    calls[2].d.resolve(card('Replacement'))
    await replacement
    calls[0].d.resolve(card('Aborted late response'))
    await sleep20()
    assert.equal(cache.get(ID)?.title, 'Replacement', 'aborted response is discarded')

    again()
    assert.equal(cache.get(ID)?.title, 'Replacement', 'completed cached cards remain available')
    other()
    assert.equal(calls[1].signal.aborted, true)
    await otherPending
  })
}

test('ShareListingButton subscribes to the share-card cache while mounted', () => {
  const src = read('components/placeholders/ShareListingButton.tsx')
  assert.match(src, /const unsubscribe = shareCards\.subscribe\(listingId\)/)
  assert.match(src, /return \(\) => \{\s*active = false\s*unsubscribe\(\)/)
})
