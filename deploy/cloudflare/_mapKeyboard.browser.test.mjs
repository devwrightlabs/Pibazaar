// Browser test: arrow keys pan the BazaarNet maps, and the focusable map
// container does not contain nested interactive controls.
//
// Run against a built preview (pnpm --filter ./artifacts/pibazaar run build,
// then PORT=... pnpm --filter ./artifacts/pibazaar run serve):
//   MAP_TEST_BASE_URL=http://127.0.0.1:PORT node --test deploy/cloudflare/_mapKeyboard.browser.test.mjs
//
// Uses playwright-core from PLAYWRIGHT_CORE_PATH (default "playwright-core")
// and Chrome from CHROME_PATH (default /usr/bin/google-chrome).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { startBrowserTestServer } from './_browserTestServer.mjs'

const require = createRequire(import.meta.url)
// MAP_TEST_BASE_URL is optional: without it the test serves the local build itself.
let BASE = process.env.MAP_TEST_BASE_URL
let localServer = null
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')

const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="radio"], [tabindex]:not([tabindex="-1"])'

// Listings with coordinates so markers render. Live showcase listings have no
// coordinates, so without this mock the marker case would never be exercised.
const LISTINGS = Array.from({ length: 6 }, (_, i) => ({
  id: '77777777-7777-4777-8777-' + String(i + 1).padStart(12, '0'),
  sellerId: '55555555-5555-4555-8555-555555555555',
  title: 'Mapped item ' + (i + 1),
  description: 'Listing with a map location',
  priceInPi: 5 + i,
  category: 'Home',
  condition: 'good',
  productType: 'physical',
  status: 'active',
  images: [],
  locationLat: 25.0343 + (i - 3) * 0.004,
  locationLng: -77.3963 + (i - 3) * 0.004,
  city: 'Nassau',
  country: 'Bahamas',
  createdAt: new Date(Date.UTC(2026, 11, 1) - i * 3600_000).toISOString(),
}))

async function openPage(browser, viewport, { signedIn = false } = {}) {
  const ctx = await browser.newContext({ viewport, geolocation: undefined, permissions: [] })
  if (signedIn) {
    // MapBase only renders for signed-in users (home map view and location modal).
    await ctx.addInitScript(() => window.localStorage.setItem('pibazaar-token', 'browser-test-token'))
  }
  const page = await ctx.newPage()
  if (signedIn) {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: '55555555-5555-4555-8555-555555555555', piUid: 'browser-test', username: 'browser_test', walletAddress: null },
        }),
      }),
    )
  }
  await page.route('**/api/listings**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ listings: LISTINGS, total: LISTINGS.length, limit: 100, offset: 0 }),
    }),
  )
  return { ctx, page }
}

async function inspectMap(page) {
  return page.evaluate((interactive) => {
    const map = document.querySelector('.leaflet-container')
    if (!map) return null
    const pane = map.querySelector('.leaflet-map-pane')
    const controls = document.querySelector('.leaflet-control-container')
    return {
      tabindex: map.getAttribute('tabindex'),
      paneTransform: pane ? getComputedStyle(pane).transform : null,
      controlsInsideMap: map.contains(controls),
      markers: map.querySelectorAll('.leaflet-marker-icon').length,
      nested: [...map.querySelectorAll(interactive)].map(
        (e) => e.tagName.toLowerCase() + '.' + String(e.className).split(/\s+/).slice(0, 2).join('.'),
      ),
      zoomButtonsOutside: [...document.querySelectorAll('.leaflet-control-zoom a')].every((a) => !map.contains(a)),
    }
  }, INTERACTIVE)
}

async function focusMap(page) {
  await page.evaluate(() => document.querySelector('.leaflet-container').focus())
  return page.evaluate(() => document.activeElement === document.querySelector('.leaflet-container'))
}

async function panWith(page, key) {
  const before = (await inspectMap(page)).paneTransform
  await page.keyboard.press(key)
  await page.waitForTimeout(600)
  const after = (await inspectMap(page)).paneTransform
  return { before, after, moved: before !== after }
}

async function checkMap(page, label) {
  await page.waitForSelector('.leaflet-container', { timeout: 20000 })
  await page.waitForTimeout(1200)
  const info = await inspectMap(page)
  assert.ok(info, label + ': map rendered')
  assert.equal(info.tabindex, '0', label + ': map container is keyboard focusable')
  assert.equal(info.controlsInsideMap, false, label + ': Leaflet controls sit outside the map container')
  assert.equal(info.zoomButtonsOutside || (await page.locator('.leaflet-control-zoom a').count()) === 0, true, label + ': zoom buttons are outside the map')
  assert.ok(info.markers > 0, label + ': markers rendered (' + info.markers + ')')
  assert.deepEqual(info.nested, [], label + ': no interactive elements nested inside the focusable map')
  assert.equal(await focusMap(page), true, label + ': map can receive keyboard focus')
  const results = {}
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
    const r = await panWith(page, key)
    results[key] = r
    assert.equal(r.moved, true, label + ': ' + key + ' pans the map (' + r.before + ' -> ' + r.after + ')')
  }
  return { label, markers: info.markers, results }
}

test('arrow keys pan the maps and controls are not nested in the focusable map', async () => {
  if (!BASE) {
    localServer = await startBrowserTestServer()
    BASE = localServer.base
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const report = []
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 812 }]) {
      // MapView on /map
      {
        const { ctx, page } = await openPage(browser, viewport)
        await page.goto(BASE + '/map', { waitUntil: 'domcontentloaded' })
        await page.locator('.leaflet-container .leaflet-marker-icon').first().waitFor({ state: 'attached' })
        report.push(await checkMap(page, 'MapView /map ' + viewport.width + 'x' + viewport.height))
        await ctx.close()
      }
      // MapBase on the home page map view
      {
        const { ctx, page } = await openPage(browser, viewport, { signedIn: true })
        await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
        const locationButton = page.getByRole('button', { name: 'Choose a location' })
        await locationButton.waitFor({ state: 'visible' })
        await locationButton.click()
        report.push(await checkMap(page, 'MapBase location modal ' + viewport.width + 'x' + viewport.height))
        await page.keyboard.press('Escape')
        await page.getByRole('tab', { name: /^Map$/ }).click()
        report.push(await checkMap(page, 'MapBase home map view ' + viewport.width + 'x' + viewport.height))
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
    if (localServer) await localServer.close()
  }
  console.log(JSON.stringify(report, null, 2))
})
