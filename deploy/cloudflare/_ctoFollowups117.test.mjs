// Source checks for the #116 QA map fixes and the #117 CTO follow-ups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL('../../artifacts/pibazaar/src/' + p, import.meta.url), 'utf8')

test('both maps load OpenStreetMap tiles without subdomains and link the copyright page', () => {
  for (const file of ['components/MapBase.tsx', 'components/MapView.tsx']) {
    const src = read(file)
    assert.doesNotMatch(src, /\{s\}\.tile\.openstreetmap\.org/, file + ' uses no a/b/c subdomains')
    assert.doesNotMatch(src, /cartocdn/, file + ' does not use CARTO tiles')
    assert.match(src, /https:\/\/tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/, file)
    assert.match(src, /https:\/\/www\.openstreetmap\.org\/copyright/, file + ' links attribution to the copyright page')
  }
})

test('Night View is visually distinct through a local dark tile filter', () => {
  assert.match(read('components/MapBase.tsx'), /className="bn-night-tiles"/)
  assert.match(read('styles/map-controls.css'), /\.leaflet-layer\.bn-night-tiles \.leaflet-tile \{\s*filter: invert/)
})

test('/map library failure shows a friendly message and a 44px Retry', () => {
  const src = read('components/MapView.tsx')
  assert.doesNotMatch(src, /\{\s*mapError\s*\}\s*<\/p>/)
  assert.match(src, /We couldn't load the map right now\. Please try again\./)
  assert.match(src, /onClick=\{\(\) => setMapError\(null\)\}\s*className="inline-flex min-h-\[44px\] min-w-\[44px\]/)
})

test('/map clusters overlapping markers with 44px keyboard-reachable cluster buttons', () => {
  const src = read('components/MapView.tsx')
  assert.match(src, /className="bn-map-cluster"/)
  assert.match(src, /event\.key !== 'Enter' && event\.key !== ' '/)
  const css = read('styles/map-controls.css')
  assert.match(css, /\.bn-map-cluster \{[^}]*width: 44px;[^}]*height: 44px;/)
  assert.doesNotMatch(src, /markercluster/, 'no external cluster library or assets')
})

test('/map fits all markers without a location and reports in-view counts with one', () => {
  const src = read('components/MapView.tsx')
  assert.match(src, /fitListings=\{locationDenied\}/)
  assert.match(src, /' in view of '/)
})

test('support error focus is skipped when the user typed again after submitting', () => {
  const src = read('app/support/page.tsx')
  assert.match(src, /editedSinceSubmitRef\.current = false/)
  assert.match(src, /if \(editedSinceSubmitRef\.current\) return\s*\n\s*alert\.focus/)
  assert.equal((src.match(/editedSinceSubmitRef\.current = true/g) || []).length, 2)
})

test('swipe and list image buttons are labelled View {title}', () => {
  const src = read('components/marketplace/ProductCard.tsx')
  assert.match(src, /aspect-\[4\/5\] text-left" aria-label=\{`View \$\{item\.title\}`\}/)
  assert.match(src, /w-\[120px\] shrink-0 overflow-hidden self-stretch" aria-label=\{`View \$\{item\.title\}`\}/)
})

test('FavoriteButton stays focusable while saving', () => {
  const src = read('components/marketplace/FavoriteButton.tsx')
  assert.doesNotMatch(src, /\sdisabled=\{isPending\}/)
  assert.match(src, /aria-disabled=\{isPending \|\| undefined\}/)
  assert.match(src, /if \(isPending\) return/) 
})

test('list view SAMPLE badge sits at the bottom of the thumbnail, clear of Save', () => {
  const src = read('components/marketplace/ProductCard.tsx')
  const list = src.slice(src.indexOf('bottom-2 left-2 flex flex-col gap-1 z-10'))
  assert.ok(list.length > 0 && list.length < src.length, 'list thumbnail badges are bottom-left')
  assert.match(src, /w-\[120px\] justify-end pr-2/)
})

test('showcase banner offers signed-in users a Sell link', () => {
  const src = read('components/marketplace/ShowcaseBanner.tsx')
  assert.match(src, /isAuthenticated \? \(/)
  assert.match(src, /href="\/create"/)
  assert.match(src, /post the first live listing/)
  assert.match(src, /sign in with Pi to publish the first live listing\./)
})
