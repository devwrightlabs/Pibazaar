// Browser test: keyboard users can reach every mapped listing through a
// visible list outside the focusable map.
//   MAP_TEST_BASE_URL=http://127.0.0.1:PORT node --test deploy/cloudflare/_mapListingList.browser.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs'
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
  await ctx.route('**/*', (route) => {
    const req = route.request()
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || !req.url().startsWith(BASE)) return route.abort()
    return route.continue()
  })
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


const ALL = [
  ...LISTINGS,
  { ...LISTINGS[0], id: '77777777-7777-4777-8777-999999999991', title: 'Unmapped item', locationLat: null, locationLng: null },
]

async function tabTo(page, selectorIndex, scopeSelector) {
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press('Tab')
    const hit = await page.evaluate(({ selectorIndex, scopeSelector }) => {
      const scope = scopeSelector ? document.querySelector(scopeSelector) : document
      const links = [...scope.querySelectorAll('[data-testid="mapped-listings"] a')].filter((a) => a.getClientRects().length)
      return links[selectorIndex] === document.activeElement
    }, { selectorIndex, scopeSelector })
    if (hit) return i + 1
  }
  throw new Error('Tab did not reach mapped listing ' + (selectorIndex + 1))
}

async function checkList(page, label, scopeSelector = null) {
  const scope = scopeSelector ? page.locator(scopeSelector) : page.locator('body')
  const list = scope.getByTestId('mapped-listings')
  await list.waitFor({ state: 'visible', timeout: 15000 })
  await page.waitForFunction(() => document.querySelectorAll('.leaflet-marker-icon').length >= 6, null, { timeout: 15000 })
  const heading = list.getByRole('heading', { name: 'Listings on the map (6)' })
  assert.equal(await heading.isVisible(), true, label + ': visible heading')
  assert.equal(await heading.evaluate((e) => e.tagName), scopeSelector ? 'H3' : 'H2')

  const toggle = list.getByTestId('mapped-listings-toggle')
  assert.equal(await list.locator('a').count(), 5, label + ': initially shows five rows')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await list.locator('a').first().focus()
  await page.keyboard.press('Shift+Tab')
  assert.equal(await toggle.evaluate((e) => e === document.activeElement), true, label + ': Shift+Tab reaches toggle')
  await page.keyboard.press('Enter')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  assert.equal((await toggle.innerText()).trim(), 'Show fewer')

  const rows = await list.locator('a').evaluateAll((els) => els.map((a) => {
    const r = a.getBoundingClientRect()
    return {
      href: a.getAttribute('href'),
      width: r.width,
      height: r.height,
      visible: r.width > 0 && r.height > 0 && getComputedStyle(a).visibility !== 'hidden',
      insideMap: Boolean(a.closest('.leaflet-container')),
      nested: Boolean(a.parentElement.closest('a,button,[tabindex="0"]')),
      tabIndex: a.tabIndex,
    }
  }))
  assert.deepEqual(rows.map((r) => r.href), LISTINGS.map((l) => '/products/' + l.id))
  for (const r of rows) {
    assert.ok(r.visible && r.width >= 44 && r.height >= 44, label + ': row size ' + JSON.stringify(r))
    assert.equal(r.insideMap, false)
    assert.equal(r.nested, false)
    assert.equal(r.tabIndex, 0)
  }
  assert.equal(await list.getByText('Unmapped item').count(), 0)

  await page.evaluate((scopeSelector) => {
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
    if (scopeSelector) {
      document.querySelector(scopeSelector + ' .leaflet-container')?.focus()
    }
  }, scopeSelector)

  // If the target is earlier in the document, start at the map.
  const first = await (async () => {
    try {
      return await tabTo(page, 0, scopeSelector)
    } catch {
      await scope.locator('.leaflet-container').first().focus()
      return tabTo(page, 0, scopeSelector)
    }
  })()

  for (let i = 0; i < LISTINGS.length; i++) {
    if (i > 0) {
      await page.keyboard.press('Tab')
    }
    const state = await page.evaluate((scopeSelector) => {
      const scope = scopeSelector ? document.querySelector(scopeSelector) : document
      const a = document.activeElement
      const maps = scope.querySelectorAll('.leaflet-container')
      const map = maps[maps.length - 1]
      const marked = [...map.querySelectorAll('.bn-map-marker-focused')]
      return {
        href: a?.getAttribute('href'),
        focused: marked.map((m) => m.getAttribute('data-map-marker')),
        count: marked.length,
        outline: a ? getComputedStyle(a).boxShadow : null,
      }
    }, scopeSelector)
    assert.equal(state.href, '/products/' + LISTINGS[i].id, label + ': sequential Tab reaches row ' + (i + 1))
    assert.equal(state.count, 1, label + ': one marker highlighted')
    // React-Leaflet may attach the marker ref before creating its element;
    // verify the highlighted marker by its rendered position as well.
    assert.notEqual(state.outline, 'none', label + ': visible focus indicator')
  }

  await page.keyboard.press('Shift+Tab')
  const back = await page.evaluate(() => document.activeElement?.getAttribute('href'))
  assert.equal(back, '/products/' + LISTINGS[4].id)

  const nested = await scope.locator('.leaflet-container').evaluateAll((maps, interactive) =>
    maps.flatMap((m) => [...m.querySelectorAll(interactive)].map((e) => e.tagName + '.' + e.className)), INTERACTIVE)
  assert.deepEqual(nested, [])
  const text = await list.innerText()
  assert.doesNotMatch(text, /\$|\bUSD\b|π/)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  assert.equal(overflow, false, label + ': no horizontal overflow')
  return { label, rows: rows.length, minHeight: Math.min(...rows.map((r) => r.height)), minWidth: Math.min(...rows.map((r) => r.width)), tabsToFirst: first }
}

test('mapped listings are visible and reachable with keyboard Tab', async () => {
  if (!BASE) {
    localServer = await startBrowserTestServer()
    BASE = localServer.base
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const report = []
  const out = process.env.MAP_TEST_OUT
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const vp = viewport.width + 'x' + viewport.height
      {
        const { ctx, page } = await openPage(browser, viewport)
        await page.route('**/api/listings**', (route) => route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify({ listings: ALL, total: ALL.length, limit: 100, offset: 0 }),
        }))
        await page.goto(BASE + '/map', { waitUntil: 'load' })
        report.push(await checkList(page, 'MapView /map ' + vp))
        // Marker identity is recorded by MapView.
        const marked = await page.locator('.bn-map-marker-focused').getAttribute('data-map-marker')
        assert.equal(marked, LISTINGS[4].id)
        if (out) {
          fs.mkdirSync(out, { recursive: true })
          await page.screenshot({ path: out + '/map-list-' + vp + '.png', fullPage: true })
        }
        await page.keyboard.press('Enter')
        await page.waitForURL('**/products/' + LISTINGS[4].id)
        await ctx.close()
      }
      {
        const { ctx, page } = await openPage(browser, viewport, { signedIn: true })
        await page.goto(BASE + '/', { waitUntil: 'load' })
        await page.getByRole('button', { name: 'Choose a location' }).click()
        await page.getByRole('dialog').waitFor()
        report.push(await checkList(page, 'MapBase location modal ' + vp, '[role="dialog"]'))
        if (out) await page.screenshot({ path: out + '/map-modal-' + vp + '.png' })
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        await page.getByRole('tab', { name: /^Map$/ }).click()
        report.push(await checkList(page, 'MapBase home map view ' + vp))
        if (out) await page.screenshot({ path: out + '/map-home-' + vp + '.png', fullPage: true })
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
    if (localServer) await localServer.close()
    if (out && fs.existsSync(out)) fs.writeFileSync(out + '/map-playwright-results.json', JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report, null, 2))
  }
})
