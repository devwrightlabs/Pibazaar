import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('Map containers are not keyboard-focusable, so zoom and attribution links are not nested interactive controls', () => {
  const view = readFileSync(new URL('../../artifacts/pibazaar/src/components/MapView.tsx', import.meta.url), 'utf8')
  const base = readFileSync(new URL('../../artifacts/pibazaar/src/components/MapBase.tsx', import.meta.url), 'utf8')
  assert.match(view, /L\.map\(mapRef\.current, \{[\s\S]*?keyboard: false/)
  assert.match(base, /<MapContainer[\s\S]*?keyboard=\{false\}/)
})
