import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const view = readFileSync(new URL('../../artifacts/pibazaar/src/components/MapView.tsx', import.meta.url), 'utf8')
const base = readFileSync(new URL('../../artifacts/pibazaar/src/components/MapBase.tsx', import.meta.url), 'utf8')

test('Maps keep keyboard panning and move Leaflet controls outside the focusable map container', () => {
  // The map itself must stay keyboard-navigable so arrow keys pan it.
  const viewMapOptions = view.match(/L\.map\(mapRef\.current, \{([\s\S]*?)\n\s*\}\)/)
  assert.ok(viewMapOptions, 'MapView creates the Leaflet map')
  assert.doesNotMatch(viewMapOptions[1], /keyboard:\s*false/)
  const baseMapOptions = base.match(/<MapContainer([\s\S]*?)>/)
  assert.ok(baseMapOptions, 'MapBase renders MapContainer')
  assert.doesNotMatch(baseMapOptions[1], /keyboard=\{false\}/)
  // Controls are moved out of the focusable container in both maps.
  assert.match(view, /moveLeafletControlsOutside\(map\.getContainer\(\), mapShellRef\.current\)/)
  assert.match(base, /moveLeafletControlsOutside\(map\.getContainer\(\), mapShellRef\.current\)/)
  // Markers inside the focusable map are not separate tab stops.
  assert.match(view, /L\.marker\([^)]*keyboard: false/)
  assert.match(base, /<Marker[\s\S]*?keyboard=\{false\}/)
})
