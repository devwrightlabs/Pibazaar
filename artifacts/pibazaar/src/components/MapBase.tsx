

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MapContainer,
  TileLayer,
  Marker,
  Circle,
  LayersControl,
  useMapEvents,
} from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import '@/styles/map-controls.css'
import { moveLeafletControlsOutside } from '@/lib/leafletControls'
import MapMarkerPanel from './MapMarkerPanel'
import { useMapPanelTabBridge } from '@/lib/mapPanelFocus'
import MappedListingList, { highlightMapMarker } from './MappedListingList'
import type { Map as LeafletMap } from 'leaflet'
import type { Listing } from '@/lib/api/types'
import { useUIStore } from '@/store/useUIStore'
import { useStore } from '@/store/useStore'
import { useListings } from '@/lib/api/hooks'

/* ─── Leaflet CSS injection (idempotent) ───────────────────────────────── */


/* ─── Custom gold pin icon (HTML/CSS divIcon) ──────────────────────────── */

const GOLD_ICON = L.divIcon({
  html: `<div style="width:24px;height:24px;background:var(--color-accent, var(--color-gold, #F0C040));border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid var(--color-bg);box-shadow:0 2px 8px var(--color-backdrop)"></div>`,
  className: 'bn-listing-marker',
  iconSize: [44, 44],
  iconAnchor: [22, 34],
})

/* ─── Tile URLs ────────────────────────────────────────────────────────── */

const TILES = {
  street: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  night: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
  },
} as const

/* ─── Props ────────────────────────────────────────────────────────────── */

interface MapBaseProps {
  radius?: number
  /** When provided, fixes the container height (e.g. "400px") */
  height?: string
  /** Optional explicit listings; otherwise fetched via useListings */
  listings?: Listing[]
  /** Hidden for the locked, blurred preview shown to signed-out users. */
  showListingList?: boolean
  /** h3 when the map is inside a dialog that already has an h2 title. */
  listHeadingLevel?: 2 | 3
}

/* ─── Persistent map events handler ────────────────────────────────────── */

function MapEventHandler() {
  const setMapCenter = useUIStore((s) => s.setMapCenter)
  const setMapZoom = useUIStore((s) => s.setMapZoom)

  useMapEvents({
    moveend(e) {
      const map = e.target as LeafletMap
      const c = map.getCenter()
      setMapCenter([c.lat, c.lng])
    },
    zoomend(e) {
      const map = e.target as LeafletMap
      setMapZoom(map.getZoom())
    },
  })

  return null
}

/* ─── Component ────────────────────────────────────────────────────────── */

export default function MapBase({ radius, height, listings: listingsProp, showListingList = false, listHeadingLevel = 2 }: MapBaseProps) {
  const mapCenter = useUIStore((s) => s.mapCenter)
  const mapZoom = useUIStore((s) => s.mapZoom)
  const hasHydrated = useUIStore((s) => s._hasHydrated)
  const themeMode = useUIStore((s) => s.themeMode)
  const storeRadius = useStore((s) => s.mapRadius)
  const userLocation = useStore((s) => s.userLocation)

  // Fetch active listings unless explicitly provided via props.
  const { data } = useListings({ limit: 100 }, listingsProp === undefined)
  const listings = useMemo<Listing[]>(
    () => listingsProp ?? data?.listings ?? [],
    [listingsProp, data],
  )

  const mapRef = useRef<LeafletMap | null>(null)
  const mapShellRef = useRef<HTMLDivElement>(null)
  const markersByIdRef = useRef(new Map<string, L.Marker>())

  // Once the map exists, move its controls out of the focusable map container
  // so they are not interactive controls nested inside it. Keyboard panning
  // stays enabled.
  const setMapRef = useCallback((map: LeafletMap | null) => {
    mapRef.current = map
    if (map) moveLeafletControlsOutside(map.getContainer(), mapShellRef.current)
  }, [])
  const [locating, setLocating] = useState(false)
  const [visibleListings, setVisibleListings] = useState<Listing[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const closePanel = useCallback(() => setSelectedId(null), [])
  const selected = visibleListings.find((listing) => listing.id === selectedId)
  useMapPanelTabBridge(mapShellRef, Boolean(selected))
  const effectiveRadius = radius ?? storeRadius

  /* ── Read gold color from CSS variable for Leaflet SVG compatibility ── */
  const [goldColor, setGoldColor] = useState('#F0C040')
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const val = getComputedStyle(document.documentElement).getPropertyValue('--color-gold').trim()
      if (val) setGoldColor(val)
    })
    return () => cancelAnimationFrame(raf)
  }, [themeMode])

  /* ── Filter listings within current radius ─────────────────────────── */
  useEffect(() => {
    const center = userLocation ?? mapCenter
    const toRadians = (deg: number) => (deg * Math.PI) / 180
    const distanceKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
      const earthRadiusKm = 6371
      const dLat = toRadians(bLat - aLat)
      const dLng = toRadians(bLng - aLng)
      const p =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRadians(aLat)) *
          Math.cos(toRadians(bLat)) *
          Math.sin(dLng / 2) *
          Math.sin(dLng / 2)
      const c = 2 * Math.atan2(Math.sqrt(p), Math.sqrt(1 - p))
      return earthRadiusKm * c
    }

    const inRange = listings.filter((listing) => {
      if (listing.status !== 'active') return false
      if (typeof listing.locationLat !== 'number' || typeof listing.locationLng !== 'number') return false
      return distanceKm(center[0], center[1], listing.locationLat, listing.locationLng) <= effectiveRadius
    })
    setVisibleListings(inRange)
  }, [effectiveRadius, listings, mapCenter, userLocation])

  /* ── "Locate Me" handler ───────────────────────────────────────────── */
  const handleLocateMe = useCallback(() => {
    if (!navigator.geolocation) return
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords
        mapRef.current?.flyTo([latitude, longitude], 14, { duration: 1.5 })
        setLocating(false)
      },
      (err) => {
        console.error('Geolocation error:', err)
        setLocating(false)
      },
      { timeout: 10000 },
    )
  }, [])

  // Wait for Zustand hydration so we use persisted center/zoom
  if (!hasHydrated) return null

  /* ── Determine which BaseLayer is checked by default based on theme ── */
  const isDark = themeMode === 'dark'
  const effectiveCenter = userLocation ?? mapCenter

  const inModal = showListingList && height === '100%'

  return (
    <>
    <div
      ref={mapShellRef}
      className="relative w-full bn-map-shell"
      style={
        inModal
          ? { flex: '1 1 58%', minHeight: 0, minWidth: '320px' }
          : { height: height ?? '55vh', minHeight: height ? undefined : '340px', minWidth: '320px' }
      }
    >
      <MapContainer
        center={effectiveCenter}
        zoom={mapZoom}
        className="w-full h-full rounded-2xl"
        aria-label="Map of nearby listings. Use the arrow keys to pan."
        zoomControl={false}
        ref={setMapRef}
        style={{ background: 'var(--color-card-bg)' }}
      >
        {/* ── Layer toggle ───────────────────────────────────────────── */}
        <LayersControl position="topright">
          <LayersControl.BaseLayer name="Street View" checked={!isDark}>
            <TileLayer url={TILES.street.url} attribution={TILES.street.attribution} />
          </LayersControl.BaseLayer>

          <LayersControl.BaseLayer name="Night View" checked={isDark}>
            <TileLayer url={TILES.night.url} attribution={TILES.night.attribution} className="bn-night-tiles" />
          </LayersControl.BaseLayer>

          <LayersControl.BaseLayer name="Satellite">
            <TileLayer url={TILES.satellite.url} attribution={TILES.satellite.attribution} />
          </LayersControl.BaseLayer>
        </LayersControl>

        <MapEventHandler />

        {/* Radius circle */}
        <Circle
          center={effectiveCenter}
          radius={effectiveRadius * 1000}
          pathOptions={{
            color: goldColor,
            fillColor: goldColor,
            fillOpacity: 0.05,
            weight: 1,
          }}
        />

        {/* Listing markers */}
        {visibleListings.map((listing) => {
          if (listing.locationLat == null || listing.locationLng == null) return null
          return (
            <Marker
              key={listing.id}
              ref={(marker) => {
                if (!marker) return
                markersByIdRef.current.set(listing.id, marker)
                marker.getElement()?.setAttribute('data-map-marker', listing.id)
              }}
              position={[listing.locationLat, listing.locationLng]}
              icon={GOLD_ICON}
              // Inside the focusable map, so not a separate tab stop (avoids
              // nested interactive elements). Tapping still works.
              keyboard={false}
              eventHandlers={{ click: () => setSelectedId(listing.id) }}
            />
          )
        })}
      </MapContainer>

      {/* MapBase has no zoom control in the top-left corner. Keep Locate me
          there, away from the attribution at the bottom of the map. */}
      <button
        onClick={handleLocateMe}
        disabled={locating}
        data-testid="map-locate-me"
        className="absolute top-3 left-3 z-[1000] w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shadow-lg transition-all active:scale-90 disabled:opacity-50"
        style={{
          backgroundColor: 'var(--color-card-bg)',
          border: '1px solid var(--color-border)',
        }}
        aria-label="Locate me"
      >
        {locating ? (
          <div
            className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: 'var(--color-gold)', borderTopColor: 'transparent' }}
          />
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--color-gold)" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
          </svg>
        )}
      </button>
        {selected && <MapMarkerPanel listing={selected} onClose={closePanel} />}
    </div>
      {showListingList && (
        <MappedListingList
          listings={visibleListings}
          headingLevel={listHeadingLevel}
          compact={inModal}
          // Highlight only: panning this map changes its center and can change
          // which listings fall within the radius.
          onHighlight={(id, active) =>
            highlightMapMarker(mapRef.current, markersByIdRef.current.get(id), active, false)
          }
        />
      )}
    </>
  )
}
