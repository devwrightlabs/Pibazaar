// Regression coverage for map, product refetch, and sharing follow-ups.
// MAP_TEST_BASE_URL=http://127.0.0.1:PORT node --test deploy/cloudflare/_followups3.browser.test.mjs
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { startBrowserTestServer } from './_browserTestServer.mjs'
import { handleRequest } from './_worker.js'

const require = createRequire(import.meta.url)
// MAP_TEST_BASE_URL is optional: without it the test serves the local build and stubs the API.
let BASE = process.env.MAP_TEST_BASE_URL
let localServer = null
const OUT = process.env.MAP_TEST_OUT
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
const LIVE = '99999999-9999-4999-8999-999999999998'
const SAMPLE = '11111111-1111-4111-8111-111111111101'
const INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="radio"], [tabindex]:not([tabindex="-1"])'
const VIEWPORTS = [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 430, height: 932 }]

async function size(locator, label) {
  await locator.waitFor({ state: 'visible' })
  const b = await locator.boundingBox()
  assert.ok(b && b.width >= 43.5 && b.height >= 43.5, label + ' must be at least 44x44: ' + JSON.stringify(b))
  return b
}
async function nested(page, scope = page) {
  const found = await scope.locator('.leaflet-container').evaluateAll((maps, sel) =>
    maps.flatMap((m) => [...m.querySelectorAll(sel)].map((e) => e.outerHTML.slice(0, 160))), INTERACTIVE)
  assert.deepEqual(found, [], 'no nested interactive elements inside the map')
}
async function shot(page, name) {
  if (!OUT) return
  fs.mkdirSync(OUT, { recursive: true })
  await page.waitForTimeout(350)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, name + ': horizontal overflow')
  assert.doesNotMatch(await page.locator('body').innerText(), /\$|\bUSD\b|π/)
  await page.screenshot({ path: OUT + '/' + name + '.png' })
}
async function navigate(page, path) {
  await page.evaluate((p) => history.pushState(null, '', p), path)
}
async function poll(fn, label, timeout = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await fn()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Timed out: ' + label)
}
const visible = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
})

// Offline fixtures: the worker's read-only showcase responses, with no database.
const fixtureEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SESSION_SECRET: 'test-session-secret-with-at-least-32-chars-0123456789',
  ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) },
}
async function workerJson(path) {
  const response = await handleRequest(new Request('https://bazaarnet-app.pages.dev' + path), fixtureEnv, async () =>
    new Response('[]', { headers: { 'content-type': 'application/json', 'content-range': '*/0' } }))
  assert.equal(response.status, 200, path)
  return response.json()
}
let showcaseList

/** Tap clusters (and spiderfied clusters) until the given marker is individually visible. */
async function expandClustersUntilVisible(page, id) {
  const marker = page.locator('[data-map-marker="' + id + '"]')
  for (let i = 0; i < 6; i++) {
    if (await marker.isVisible()) return
    const cluster = page.locator('.bn-map-cluster').first()
    if ((await cluster.count()) === 0) break
    await cluster.click()
    await page.waitForTimeout(400)
  }
  await marker.waitFor({ state: 'visible' })
}

let browser
before(async () => {
  if (!BASE) {
    localServer = await startBrowserTestServer()
    BASE = localServer.base
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  showcaseList = await workerJson('/api/listings?limit=100')
  // A purchasable (non-sample) listing built from the showcase detail shape.
  detail = await workerJson('/api/listings/' + SAMPLE)
  detail.listing = { ...detail.listing, id: LIVE, title: 'Original wooden lamp', priceInPi: 3.5, isSample: false, is_sample: false, showcase: false }
  detail.seller = { ...detail.seller, id: '55555555-5555-4555-8555-555555555555', username: 'lamp_seller' }
  delete detail.showcase
  delete detail.showcaseFallback
  card = await workerJson('/api/listings/' + SAMPLE + '/share-card')
  const url = 'https://bazaarnet-app.pages.dev/products/' + LIVE
  card.shareCard = {
    ...card.shareCard, listingId: LIVE, title: detail.listing.title, priceInPi: 3.5, status: 'active',
    canonicalUrl: url, firesideText: detail.listing.title + ' — 3.5 Pi\n' + url, showcase: false,
  }
  delete card.showcase
})
after(async () => {
  if (browser) await browser.close()
  if (localServer) await localServer.close()
})
let detail, card

for (const viewport of VIEWPORTS) {
const vp = viewport.width + 'x' + viewport.height
test(vp + ': map, product retry, and sharing follow-ups', { concurrency: true }, async (t) => {
    async function open(viewport, { signedIn = false, touch = true, copy = false } = {}) {
      const ctx = await browser.newContext({
        viewport, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce',
      })
      ctx.setDefaultTimeout(15000)
      await ctx.addInitScript(({ signedIn, copy }) => {
        if (signedIn) localStorage.setItem('pibazaar-token', 'browser-test-token')
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: {
            getCurrentPosition: (_ok, fail) => setTimeout(() => fail({ code: 1, message: 'denied' }), 0),
            watchPosition: () => 0, clearWatch() {},
          },
        })
        window.__shares = []
        window.__copies = []
        window.__inClick = false
        window.addEventListener('click', (e) => {
          if (e.target.closest?.('button[aria-label="Share listing"]')) window.__inClick = true
        }, true)
        window.addEventListener('click', () => { window.__inClick = false })
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: copy ? undefined : async (data) => { window.__shares.push({ data, inClick: window.__inClick }) },
        })
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (text) => { window.__copies.push(text) } },
        })
        // Keep the real retry sequence while shortening its delays in failure tests.
        const original = window.setTimeout.bind(window)
        window.setTimeout = (fn, delay, ...args) =>
          original(fn, window.__fastRetries && delay >= 1000 && delay <= 4000 ? 20 : delay, ...args)
      }, { signedIn, copy })
      await ctx.route('**/*', (rt) => {
        const q = rt.request()
        if (!['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || !q.url().startsWith(BASE)) return rt.abort()
        return rt.continue()
      })
      // Default API stubs; scenario routes registered later take precedence.
      await ctx.route((u) => u.pathname.startsWith('/api/'), (rt) => rt.fulfill({ status: 404, json: { error: 'Not stubbed' } }))
      await ctx.route((u) => u.pathname === '/api/listings', (rt) => rt.fulfill({ json: showcaseList }))
      await ctx.route((u) => u.pathname === '/api/listings/' + LIVE, (rt) => rt.fulfill({ json: detail }))
      await ctx.route((u) => u.pathname === '/api/listings/' + LIVE + '/share-card', (rt) =>
        rt.fulfill({ json: card, headers: { 'cache-control': 'no-store' } }))
      for (const item of showcaseList.listings) {
        await ctx.route((u) => u.pathname === '/api/listings/' + item.id, async (rt) =>
          rt.fulfill({ json: await workerJson('/api/listings/' + item.id) }))
        await ctx.route((u) => u.pathname === '/api/listings/' + item.id + '/share-card', async (rt) =>
          rt.fulfill({ json: await workerJson('/api/listings/' + item.id + '/share-card'), headers: { 'cache-control': 'no-store' } }))
      }
      if (signedIn) {
        await ctx.route('**/api/auth/me', (rt) => rt.fulfill({ json: {
          user: { id: '55555555-5555-4555-8555-555555555555', piUid: 'browser-test', username: 'browser_test', walletAddress: null },
        } }))
      }
      const page = await ctx.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      return { ctx, page, errors }
    }

      {
        const scenario = (name, fn, options = {}) => t.test(vp + ': ' + name, async () => {
          const f = await open(viewport, options)
          try {
            await fn(f.page, f.ctx)
            assert.deepEqual(f.errors, [], 'no uncaught page errors')
          } finally {
            await f.ctx.close()
          }
        })

        await scenario('showcase markers, external popup, price-first list, and keyboard access', async (page) => {
          const responsePromise = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/listings')
          await page.goto(BASE + '/map')
          const { listings } = await (await responsePromise).json()
          assert.equal(listings.length, 8)
          assert.ok(listings.every((l) => l.country === 'Bahamas' && typeof l.locationLat === 'number' && typeof l.locationLng === 'number'))
          await poll(async () => (await page.locator('.leaflet-marker-icon.bn-listing-marker').count()) === 8, 'eight showcase markers')
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.waitForTimeout(500)
          // Nearby markers are grouped into clusters; only unclustered markers are shown individually.
          for (const marker of await page.locator('.leaflet-marker-icon:visible').all()) await size(marker, 'marker')
          await shot(page, 'map-showcase-' + vp)

          await size(page.getByRole('button', { name: 'Back', exact: true }), 'Back')
          const map = page.locator('.leaflet-container')
          await map.focus()
          for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
            const before = await page.locator('.leaflet-map-pane').evaluate((e) => getComputedStyle(e).transform)
            await page.keyboard.press(key)
            await poll(async () => (await page.locator('.leaflet-map-pane').evaluate((e) => getComputedStyle(e).transform)) !== before, key + ' pans map')
            await page.waitForTimeout(250)
          }

          const freeport = listings.find((l) => l.city === 'George Town')
          const marker = page.locator('[data-map-marker="' + freeport.id + '"]')
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await expandClustersUntilVisible(page, freeport.id)
          // Tap near the transparent edge of the enlarged marker area.
          const edge = await marker.evaluate((e) => {
            const r = e.getBoundingClientRect()
            const points = [[3, 3], [r.width - 3, 3], [3, r.height - 3], [r.width - 3, r.height - 3], [22, 22]]
            const p = points.find(([x, y]) => {
              const hit = document.elementFromPoint(r.x + x, r.y + y)
              return hit && (hit === e || e.contains(hit))
            })
            return p ? { x: p[0], y: p[1] } : null
          })
          assert.ok(edge, 'marker has a clickable area')
          await marker.click({ position: edge })
          const panel = page.getByTestId('map-marker-panel')
          await panel.waitFor()
          assert.match(await panel.innerText(), /George Town, Bahamas/)
          const close = panel.getByRole('button', { name: 'Close popup' })
          await size(close, 'popup Close')
          assert.equal(await panel.evaluate((e) => Boolean(e.closest('.leaflet-container, [role="application"]'))), false)
          await nested(page)
          assert.equal(await page.locator('.leaflet-popup').count(), 0)
          const panelBox = await panel.boundingBox()
          const attributionBox = await page.locator('.leaflet-control-attribution').boundingBox()
          assert.ok(panelBox.y + panelBox.height <= attributionBox.y + 1, 'marker details leave map attribution visible')
          await shot(page, 'map-popup-' + vp)
          await close.click()
          await panel.waitFor({ state: 'hidden' })
          await marker.click({ position: edge })
          await panel.waitFor()
          await close.focus()
          await page.keyboard.press('Escape')
          await panel.waitFor({ state: 'hidden' })

          const list = page.getByTestId('mapped-listings')
          const row = list.locator('[data-mapped-listing]').first()
          await row.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          for (const item of await list.locator('[data-mapped-listing]').all()) {
            const info = await item.evaluate((a) => {
              const price = a.querySelector('[data-mapped-price]')
              const title = a.querySelector('h3')
              if (!price || !title) return null
              const p = price.getBoundingClientRect(), h = title.getBoundingClientRect()
              return {
                before: Boolean(price.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING),
                priceText: price.textContent, priceBottom: p.bottom, titleTop: h.top,
                width: h.width, height: h.height,
              }
            })
            assert.ok(info, 'row contains price and title heading')
            assert.equal(info.before, true)
            assert.match(info.priceText, / Pi$/)
            assert.ok(info.priceBottom <= info.titleTop + 1)
            assert.ok(info.width >= 44 && info.height >= 44)
          }
          await shot(page, 'map-list-' + vp)
          const href = await row.getAttribute('href')
          await row.focus()
          await page.keyboard.press('Enter')
          await page.waitForURL(BASE + href)
          await page.getByRole('button', { name: 'Share listing' }).waitFor()
        })

        await scenario('listing load errors show Retry and recover', async (page) => {
          await page.addInitScript(() => { window.__fastRetries = true })
          let mode = viewport.width === 390 ? 'network' : '500'
          await page.route((u) => u.pathname === '/api/listings', (rt) => {
            if (mode === 'network') return rt.abort('failed')
            if (mode === '500') return rt.fulfill({ status: 500, json: { error: 'Simulated server error' } })
            return rt.fallback()
          })
          await page.goto(BASE + '/map')
          const error = page.getByRole('alert').filter({ hasText: "Couldn't load listings" })
          await error.waitFor()
          assert.match(await error.innerText(), /We couldn't load listings right now\. Please try again\./)
          assert.equal(await page.getByText('No listings with a map location to show.').count(), 0)
          const retry = error.getByRole('button', { name: 'Retry' })
          await size(retry, 'map error Retry')
          await error.scrollIntoViewIfNeeded()
          await shot(page, 'map-error-' + vp)
          mode = 'ok'
          await retry.click()
          await page.getByRole('heading', { name: 'Listings on the map (8)' }).waitFor()
          assert.equal(await error.count(), 0)
          await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'markers after retry')
        })

        await scenario('successful empty results offer a link to browse listings', async (page) => {
          const unmapped = { ...detail.listing, id: '77777777-7777-4777-8777-999999999991', locationLat: null, locationLng: null }
          let listings = []
          await page.route((u) => u.pathname === '/api/listings', (rt) =>
            rt.fulfill({ json: { listings, total: listings.length, limit: 100, offset: 0 } }))
          for (let i = 0; i < 2; i++) {
            if (i) listings = [unmapped]
            await page.goto(BASE + '/map')
            const empty = page.getByTestId('mapped-listings-empty')
            await empty.waitFor()
            assert.equal(await page.getByRole('heading', { name: "Couldn't load listings" }).count(), 0)
            await size(empty.getByRole('link', { name: 'Browse all listings' }), 'Browse all listings')
          }
          await page.getByTestId('mapped-listings-empty').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await shot(page, 'map-empty-' + vp)
          await page.getByRole('link', { name: 'Browse all listings' }).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.getByRole('link', { name: 'Browse all listings' }).click()
          await page.waitForURL(BASE + '/browse')
        })

        await scenario('Back returns through in-app history and otherwise goes home', async (page) => {
          await page.goto(BASE + '/map')
          await page.getByRole('button', { name: 'Back', exact: true }).click()
          await page.waitForURL(BASE + '/')

          await page.goto(BASE + '/browse')
          await page.locator('h1').first().waitFor()
          await navigate(page, '/map')
          await page.getByRole('heading', { name: 'Nearby Listings', exact: true }).waitFor()
          await page.evaluate(() => history.replaceState(null, '', '/map?view=all'))
          await page.getByRole('button', { name: 'Back', exact: true }).click()
          await page.waitForURL(BASE + '/browse')

          // A visitor arriving from another website must not be sent back to it.
          await page.route('https://external.example/**', (rt) => rt.fulfill({
            contentType: 'text/html', body: '<a href="' + BASE + '/map">Open map</a>',
          }))
          await page.goto('https://external.example/')
          await page.getByRole('link', { name: 'Open map' }).click()
          await page.getByRole('heading', { name: 'Nearby Listings', exact: true }).waitFor()
          await page.getByRole('button', { name: 'Back', exact: true }).click()
          await page.waitForURL(BASE + '/')
        })

        await scenario('home and location-modal maps have large layer controls, markers, and external popups', async (page) => {
          await page.goto(BASE + '/')
          await page.getByRole('button', { name: 'Choose a location' }).click()
          const dialog = page.getByRole('dialog')
          await dialog.waitFor()
          for (const kind of ['modal', 'home']) {
            if (kind === 'home') {
              await page.keyboard.press('Escape')
              await dialog.waitFor({ state: 'hidden' })
              await page.getByRole('tab', { name: /^Map$/ }).click()
            }
            const scope = kind === 'modal' ? dialog : page
            await scope.locator('.leaflet-marker-icon').first().waitFor({ state: 'attached' })
            const toggle = scope.locator('.leaflet-control-layers-toggle')
            await size(toggle, kind + ' layer toggle')
            await toggle.scrollIntoViewIfNeeded()
            if (kind === 'home') await shot(page, 'map-layers-' + vp)
            for (const marker of await scope.locator('.leaflet-marker-icon').all()) await size(marker, kind + ' marker')
            await scope.locator('.leaflet-marker-icon').first().click()
            const panel = scope.getByTestId('map-marker-panel')
            await panel.waitFor()
            const close = panel.getByRole('button', { name: 'Close popup' })
            await size(close, kind + ' Close')
            await nested(page, scope)
            if (kind === 'modal') {
              await page.keyboard.press('Escape')
              await panel.waitFor({ state: 'hidden' })
              assert.equal(await dialog.isVisible(), true, 'first Escape closes only the marker details')
            } else {
              await close.click()
              await panel.waitFor({ state: 'hidden' })
            }
          }
        }, { signedIn: true, touch: viewport.width !== 375 })

        async function productFixture(page) {
          const state = { mode: 'ok', cardMode: 'ok', title: detail.listing.title, price: detail.listing.priceInPi, cardRequests: 0, hold: null }
          await page.route((u) => u.pathname === '/api/listings/' + LIVE, (rt) => {
            if (state.mode === 'network') return rt.abort('failed')
            if (state.mode === '500' || state.mode === '404') return rt.fulfill({ status: Number(state.mode), json: { error: 'Simulated error' } })
            const d = structuredClone(detail)
            Object.assign(d.listing, { title: state.title, priceInPi: state.price })
            return rt.fulfill({ json: d })
          })
          await page.route((u) => u.pathname === '/api/listings/' + LIVE + '/share-card', async (rt) => {
            state.cardRequests++
            if (state.hold) await state.hold
            if (state.cardMode === '404') return rt.fulfill({ status: 404, json: { error: 'Listing not found' } }).catch(() => {})
            const c = structuredClone(card)
            Object.assign(c.shareCard, {
              title: state.title, priceInPi: state.price,
              status: state.cardMode === 'removed' ? 'removed' : 'active',
              firesideText: state.title + ' — ' + state.price + ' Pi\n' + c.shareCard.canonicalUrl,
            })
            return rt.fulfill({ json: c, headers: { 'cache-control': 'no-store' } }).catch(() => {})
          })
          return state
        }

        async function refreshProduct(page) {
          await navigate(page, '/map')
          await page.getByRole('heading', { name: 'Nearby Listings', exact: true }).waitFor()
          await page.evaluate(() => { window.__fastRetries = true })
          await navigate(page, '/products/' + LIVE)
        }

        await scenario('product refetch failures keep loaded listing and allow retry', async (page) => {
          const state = await productFixture(page)
          await page.goto(BASE + '/products/' + LIVE)
          await page.getByRole('button', { name: 'Share listing' }).waitFor()
          const notice = page.getByTestId('listing-refresh-notice')
          for (const mode of ['500', 'network']) {
            state.mode = mode
            await refreshProduct(page)
            await notice.waitFor()
            assert.equal(await notice.getAttribute('role'), 'status')
            assert.ok((await page.locator('body').innerText()).includes(detail.listing.title))
            assert.equal(await page.getByText('Listing not found', { exact: true }).count(), 0)
            const retry = notice.getByRole('button', { name: 'Retry' })
            await size(retry, 'product Retry')
            if (mode === '500') {
              await notice.scrollIntoViewIfNeeded()
              await shot(page, 'product-retry-' + vp)
            }
            state.mode = 'ok'
            await retry.click()
            await notice.waitFor({ state: 'hidden' })
          }

          state.mode = '404'
          await refreshProduct(page)
          await page.getByText('Listing not found', { exact: true }).first().waitFor()
          assert.equal(await notice.count(), 0)
          assert.equal(await page.getByRole('button', { name: 'Share listing' }).count(), 0)
        })

        await scenario('product initial load failure shows full error and recovers', async (page) => {
          const state = await productFixture(page)
          await page.addInitScript(() => { window.__fastRetries = true })
          state.mode = '500'
          await page.goto(BASE + '/products/' + LIVE)
          const retry = page.getByRole('button', { name: /Retry|Try again/i })
          await retry.waitFor()
          assert.equal(await page.getByTestId('listing-refresh-notice').count(), 0)
          assert.equal(await page.getByText('Listing not found', { exact: true }).count(), 0)
          state.mode = 'ok'
          await retry.click()
          await page.getByRole('button', { name: 'Share listing' }).waitFor()
        })

        async function share(page) {
          const n = await page.evaluate(() => window.__shares.length)
          await page.getByRole('button', { name: 'Share listing' }).click()
          await poll(() => page.evaluate((n) => window.__shares.length > n, n), 'share call')
          const result = await page.evaluate(() => window.__shares.at(-1))
          await page.waitForTimeout(100)
          return result
        }

        await scenario('visibility refresh shares the old card until the new card arrives', async (page) => {
          const state = await productFixture(page)
          await page.clock.install()
          const initialCard = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/listings/' + LIVE + '/share-card')
          await page.goto(BASE + '/products/' + LIVE)
          await initialCard
          await page.getByRole('button', { name: 'Share listing' }).waitFor()
          await page.waitForTimeout(200)
          await page.clock.fastForward(61000)

          let release
          state.hold = new Promise((r) => { release = r })
          try {
            const before = state.cardRequests
            await visible(page)
            await poll(() => state.cardRequests > before, 'visibility refresh request')
            const immediate = await share(page)
            assert.equal(immediate.inClick, true)
            assert.ok(immediate.data.text.includes(detail.listing.title + ' — ' + detail.listing.priceInPi + ' Pi'), immediate.data.text)

            // Replace with a new card while keeping the displayed listing unchanged.
            const nextCard = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/listings/' + LIVE + '/share-card')
            state.hold = null
            release()
            await nextCard
            await page.waitForTimeout(200)
          } finally {
            state.hold = null
            release()
          }

          // A changed card replaces the old one. Use the current snapshot for the
          // next refresh so both the page and the share card agree.
          let release2
          state.hold = new Promise((r) => { release2 = r })
          try {
            state.title = 'Updated wooden lamp'
            state.price = 7
            const before = state.cardRequests
            await visible(page)
            await poll(() => state.cardRequests > before, 'second visibility refresh')
            const old = await share(page)
            assert.ok(old.data.text.includes(detail.listing.title))
            state.hold = null
            release2()
          } finally {
            state.hold = null
            release2()
          }
          await page.waitForFunction(() => document.title.includes('Updated wooden lamp'))
          await page.waitForTimeout(300)
          const updated = await share(page)
          assert.ok(updated.data.text.includes('Updated wooden lamp — 7 Pi'), updated.data.text)

          state.cardMode = '404'
          state.mode = '404'
          await visible(page)
          await page.getByText('Listing not found', { exact: true }).first().waitFor()
          assert.equal(await page.getByRole('button', { name: 'Share listing' }).count(), 0)
        })

        await scenario('Buy and checkout stay disabled while stale details show, and recover after refetch', async (page) => {
          const state = await productFixture(page)
          await page.goto(BASE + '/products/' + LIVE)
          const buy = page.getByRole('button', { name: 'Buy with Escrow' })
          await buy.waitFor()
          assert.equal(await buy.isDisabled(), false)
          const notice = page.getByTestId('listing-refresh-notice')
          for (const mode of ['500', 'network']) {
            state.mode = mode
            await refreshProduct(page)
            await notice.waitFor()
            await buy.waitFor()
            assert.equal(await buy.isDisabled(), true, mode + ': Buy disabled while stale')
            await buy.click({ force: true })
            await page.waitForTimeout(300)
            assert.equal(new URL(page.url()).pathname, '/products/' + LIVE, mode + ': Buy does not open checkout')
            if (mode === '500') await shot(page, 'stale-buy-disabled-' + vp)
            state.mode = 'ok'
            await notice.getByRole('button', { name: 'Retry' }).click()
            await notice.waitFor({ state: 'hidden' })
            await poll(async () => !(await buy.isDisabled()), mode + ': Buy re-enabled after refetch')
          }

          // Checkout opened earlier keeps payment disabled while its listing is stale.
          await page.goto(BASE + '/checkout/' + LIVE)
          const pay = page.getByRole('button', { name: /^Pay .* into Escrow$/ })
          await pay.waitFor()
          assert.equal(await pay.isDisabled(), false)
          const checkoutNotice = page.getByTestId('checkout-stale-notice')
          for (const mode of ['500', 'network']) {
            await navigate(page, '/products/' + LIVE)
            await page.getByRole('button', { name: 'Share listing' }).waitFor()
            await page.evaluate(() => { window.__fastRetries = true })
            state.mode = mode
            await navigate(page, '/checkout/' + LIVE)
            await checkoutNotice.waitFor()
            await pay.waitFor()
            assert.equal(await pay.isDisabled(), true, mode + ': checkout payment disabled while stale')
            if (mode === '500') await shot(page, 'stale-checkout-disabled-' + vp)
            state.mode = 'ok'
            await checkoutNotice.getByRole('button', { name: 'Retry' }).click()
            await checkoutNotice.waitFor({ state: 'hidden' })
            await poll(async () => !(await pay.isDisabled()), mode + ': checkout re-enabled after refetch')
          }
        })

        async function checkPanelTab(scope, page, label) {
          const marker = scope.locator('.leaflet-marker-icon:visible').first()
          await marker.click({ force: true })
          const panel = scope.getByTestId('map-marker-panel')
          await panel.waitFor()
          const map = scope.locator('.leaflet-container').first()
          await map.focus()
          assert.equal(await map.evaluate((e) => document.activeElement === e), true, label + ': map focused')
          await page.keyboard.press('Tab')
          assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close popup', label + ': Tab from map lands on panel Close')
          await page.keyboard.press('Escape')
          await panel.waitFor({ state: 'hidden' })
          assert.equal(await map.evaluate((e) => document.activeElement === e), true, label + ': Escape returns focus to the map')
          await marker.click({ force: true })
          await panel.waitFor()
          await map.focus()
          await page.keyboard.press('Tab')
          await panel.getByRole('button', { name: 'Close popup' }).click()
          await panel.waitFor({ state: 'hidden' })
          assert.equal(await map.evaluate((e) => document.activeElement === e), true, label + ': Close returns focus to the map')
          // Shift+Tab from the map is not redirected into the panel.
          await marker.click({ force: true })
          await panel.waitFor()
          await map.focus()
          await page.keyboard.press('Shift+Tab')
          assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="map-marker-panel"]'))), false, label + ': Shift+Tab leaves the map normally')
          await page.keyboard.press('Escape').catch(() => {})
        }

        await scenario('Tab moves from the map straight to the marker details panel', async (page) => {
          await page.goto(BASE + '/map')
          await page.locator('.leaflet-marker-icon').first().waitFor({ state: 'attached' })
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await checkPanelTab(page, page, '/map')
          await shot(page, 'map-panel-tab-' + vp)
        })

        await scenario('home and location-modal maps: Tab moves from the map to the details panel', async (page) => {
          await page.goto(BASE + '/')
          await page.getByRole('button', { name: 'Choose a location' }).click()
          const dialog = page.getByRole('dialog')
          await dialog.waitFor()
          await dialog.locator('.leaflet-marker-icon').first().waitFor({ state: 'attached' })
          await checkPanelTab(dialog, page, 'location modal')
          if (await dialog.isVisible()) await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await page.getByRole('tab', { name: /^Map$/ }).click()
          await page.locator('.leaflet-marker-icon').first().waitFor({ state: 'attached' })
          await checkPanelTab(page, page, 'home map')
        }, { signedIn: true })

        await scenario('a share-card refresh that hangs times out and keeps the old card', async (page) => {
          const state = await productFixture(page)
          await page.clock.install()
          const initialCard = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/listings/' + LIVE + '/share-card')
          await page.goto(BASE + '/products/' + LIVE)
          await initialCard
          await page.getByRole('button', { name: 'Share listing' }).waitFor()
          await page.waitForTimeout(200)
          await page.clock.fastForward(61000)
          let release
          state.hold = new Promise((r) => { release = r })
          const aborted = page.waitForEvent('requestfailed', {
            predicate: (req) => new URL(req.url()).pathname === '/api/listings/' + LIVE + '/share-card',
            timeout: 20000,
          })
          try {
            const before = state.cardRequests
            await visible(page)
            await poll(() => state.cardRequests > before, 'hanging visibility refresh')
            await page.clock.fastForward(7000)
            const failure = await aborted
            assert.match(failure.failure()?.errorText || '', /ABORT/i, 'timed-out refresh request is aborted')
            const kept = await share(page)
            assert.ok(kept.data.text.includes(detail.listing.title + ' — ' + detail.listing.priceInPi + ' Pi'), 'old card kept: ' + kept.data.text)
          } finally {
            state.hold = null
            release()
          }
        })

        await scenario('map library failure shows a friendly message and a 44px Retry that reloads the map', async (page) => {
          let blocked = true
          await page.route((u) => /\/assets\/leaflet[^/]*\.js$/.test(u.pathname), (rt) => (blocked ? rt.abort('failed') : rt.continue()))
          await page.goto(BASE + '/map')
          const heading = page.getByRole('heading', { name: 'Map unavailable' })
          await heading.waitFor()
          const card = heading.locator('..')
          const text = await card.innerText()
          assert.match(text, /We couldn't load the map right now\. Please try again\./)
          assert.doesNotMatch(text, /dynamically imported module|Failed to fetch|\.js|https?:/)
          const retry = card.getByRole('button', { name: 'Retry' })
          await size(retry, 'map library Retry')
          await shot(page, 'map-library-error-' + vp)
          blocked = false
          await retry.click()
          await page.locator('.leaflet-container').waitFor()
          await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'map restored after Retry')
        })

        await scenario('overlapping markers cluster, clusters are 44px and keyboard reachable, and expand on tap', async (page) => {
          await page.goto(BASE + '/map')
          await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'eight showcase markers')
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.waitForTimeout(500)
          const clusters = page.locator('.bn-map-cluster')
          assert.ok((await clusters.count()) > 0, 'overlapping markers form clusters at the default zoom')
          for (const c of await clusters.all()) {
            await size(c, 'cluster')
            assert.equal(await c.evaluate((e) => Boolean(e.closest('.leaflet-container'))), false, 'cluster is outside the focusable map')
          }
          // Every listing is reachable: visible single markers plus clustered members.
          const counts = await clusters.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-map-cluster'))))
          const singles = await page.locator('.leaflet-marker-icon:visible').count()
          assert.equal(singles + counts.reduce((a, b) => a + b, 0), 8, 'clusters plus single markers cover all 8 listings')
          await nested(page)
          await shot(page, 'map-clusters-' + vp)

          // Keyboard: Tab reaches a cluster and Enter expands it.
          const first = clusters.first()
          await first.focus()
          assert.equal(await first.evaluate((e) => document.activeElement === e), true, 'cluster is keyboard focusable')
          const before = await clusters.count()
          await page.keyboard.press('Enter')
          await page.waitForTimeout(600)
          assert.ok((await page.locator('.leaflet-marker-icon:visible').count()) > singles || (await clusters.count()) !== before, 'Enter expands the focused cluster')

          // Each cluster expands into individually tappable markers.
          // Enter above may already have expanded the focused cluster; start fresh.
          await page.goto(BASE + '/map')
          await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'markers after reload')
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.waitForTimeout(500)
          const hitAt = (loc) => loc.evaluate((e) => {
            const r = e.getBoundingClientRect()
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            return Boolean(top && (top === e || e.contains(top)))
          })
          for (const c of await clusters.all()) assert.equal(await hitAt(c), true, 'cluster center receives a tap')
          let expandedMembers = 0
          for (let guard = 0; guard < 6 && (await clusters.count()) > 0; guard++) {
            const cluster = clusters.first()
            const count = Number(await cluster.getAttribute('data-map-cluster'))
            await cluster.click()
            await page.waitForTimeout(600)
            const ids = await page.locator('.leaflet-marker-icon:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-map-marker')))
            let tapped = 0
            for (const id of ids) {
              const m = page.locator('[data-map-marker="' + id + '"]')
              if (!(await hitAt(m))) continue
              await m.click()
              const panel = page.getByTestId('map-marker-panel')
              await panel.waitFor()
              await panel.getByRole('button', { name: 'Close popup' }).click()
              await panel.waitFor({ state: 'hidden' })
              tapped++
            }
            assert.ok(tapped >= count, 'expanded cluster members can be tapped (' + tapped + ' of ' + count + ')')
            expandedMembers += count
            await page.goto(BASE + '/map')
            await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'markers after reload')
            await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
            await page.waitForTimeout(500)
          }
          assert.ok(expandedMembers >= 2, 'clusters were expanded')
          for (const m of await page.locator('.leaflet-marker-icon:visible').all()) await size(m, 'marker')
          await shot(page, 'map-clusters-expanded-' + vp)
        })

        await scenario('list heading matches the markers in view when centered on a location', async (page) => {
          await page.goto(BASE + '/map')
          const heading = page.locator('[data-testid="mapped-listings"]').getByRole('heading').first()
          await heading.waitFor()
          await poll(async () => (await page.locator('.leaflet-marker-icon').count()) === 8, 'eight showcase markers')
          await page.waitForTimeout(500)
          assert.equal((await heading.innerText()).trim(), 'Listings on the map (8)')
          const inView = () => page.evaluate(() => {
            const map = document.querySelector('.leaflet-container').getBoundingClientRect()
            return [...document.querySelectorAll('.leaflet-marker-icon')].filter((e) => {
              const r = e.getBoundingClientRect()
              const x = r.x + r.width / 2, y = r.y + r.height / 2
              return x >= map.x && x <= map.right && y >= map.y && y <= map.bottom
            }).length
          })
          assert.equal(await inView(), 8, 'without a user location every marker is in view')

          // Choose a location in Nassau: the map centers there.
          await page.getByPlaceholder(/city/i).fill('Nassau')
          await page.getByRole('button', { name: 'Search City' }).click()
          await poll(async () => /in view of 8$/.test((await heading.innerText()).trim()), 'heading shows in-view count')
          await page.waitForTimeout(800)
          const text = (await heading.innerText()).trim()
          const n = Number(text.split(' ')[0])
          assert.equal(n, await inView(), 'heading count equals markers in view: ' + text)
          assert.ok(n < 8, 'a Nassau-centered view does not contain every Bahamas marker: ' + text)
          await page.locator('[data-testid="mapped-listings"]').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await shot(page, 'map-in-view-count-' + vp)
        })

        await scenario('expanding a cluster returns focus to the map', async (page) => {
          for (const method of ['Enter', 'Space', 'click']) {
            await page.goto(BASE + '/map')
            const cluster = page.locator('.bn-map-cluster').first()
            await cluster.waitFor()
            await page.waitForTimeout(300)
            const before = await page.locator('.leaflet-marker-icon:visible').count()
            if (method === 'click') {
              await cluster.click()
            } else {
              await cluster.focus()
              await page.keyboard.press(method)
            }
            await poll(
              async () => page.evaluate(() => document.activeElement === document.querySelector('.leaflet-container')),
              method + ': focus returns to the map after cluster expansion',
            )
            assert.ok((await page.locator('.leaflet-marker-icon:visible').count()) >= before, method + ': listings are revealed')
          }
        })

        await scenario('clusters follow the map while it is being dragged', async (page) => {
          await page.goto(BASE + '/map')
          await poll(async () => (await page.locator('.bn-map-cluster').count()) > 0, 'clusters')
          await page.locator('.bn-map-shell').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.waitForTimeout(500)

          const readPositions = () => page.evaluate(() => {
            const marker = document.querySelector('.leaflet-marker-icon')
            const cluster = document.querySelector('.bn-map-cluster')
            const center = (e) => {
              const r = e.getBoundingClientRect()
              return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
            }
            return {
              marker: center(marker),
              cluster: center(cluster),
              clusterStyle: [cluster.style.left, cluster.style.top],
            }
          })
          const start = await page.evaluate(() => {
            const map = document.querySelector('.leaflet-container')
            const r = map.getBoundingClientRect()
            for (let y = Math.max(80, r.top + 60); y < Math.min(innerHeight - 100, r.bottom - 60); y += 20) {
              for (let x = r.left + 30; x < r.right - 90; x += 20) {
                const el = document.elementFromPoint(x, y)
                if (el && map.contains(el) && !el.closest('.leaflet-marker-icon, .leaflet-control')) return { x, y }
              }
            }
            return null
          })
          assert.ok(start, 'found an empty part of the map to drag')
          const before = await readPositions()
          await page.mouse.move(start.x, start.y)
          await page.mouse.down()
          try {
            await page.mouse.move(start.x + 20, start.y + 10, { steps: 3 })
            await page.mouse.move(start.x + 45, start.y + 25, { steps: 3 })
            await page.waitForTimeout(100)
            const during = await readPositions()
            const mx = during.marker.x - before.marker.x
            const my = during.marker.y - before.marker.y
            assert.ok(Math.hypot(mx, my) > 15, 'map moved while the pointer is still down: ' + JSON.stringify({ before, during }))
            assert.ok(
              Math.abs((during.cluster.x - before.cluster.x) - mx) <= 1.5 &&
              Math.abs((during.cluster.y - before.cluster.y) - my) <= 1.5,
              'cluster moves with the map during the drag: ' + JSON.stringify({ before, during }),
            )
          } finally {
            await page.mouse.up()
          }
        })

        await scenario('copy fallback shows only Link copied and preserves clipboard text', async (page) => {
          for (const id of [SAMPLE, LIVE]) {
            const cardResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/listings/' + id + '/share-card')
            await page.goto(BASE + '/products/' + id)
            const data = await (await cardResponse).json()
            await page.getByRole('button', { name: 'Share listing' }).waitFor()
            await page.waitForTimeout(200)
            await page.getByRole('button', { name: 'Share listing' }).click()
            await poll(() => page.evaluate(() => window.__copies.length === 1), 'clipboard copy')
            const copied = await page.evaluate(() => window.__copies[0])
            if (id === SAMPLE) {
              assert.equal(copied, data.shareCard.firesideText)
              assert.ok(copied.startsWith('Sample listing — not for sale'))
            } else {
              assert.equal(copied, data.shareCard.canonicalUrl)
            }
            const toast = id === SAMPLE ? page.getByTestId('sample-share-copied') : page.getByRole('status').filter({ hasText: /^Link copied$/ })
            await toast.waitFor()
            assert.equal((await toast.innerText()).trim(), 'Link copied')
            if (id === SAMPLE) await shot(page, 'copy-toast-' + vp)
          }
        }, { copy: true })
      }
})
}
