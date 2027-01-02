

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Listing } from '@/lib/api/types'
import ErrorBoundary from './ErrorBoundary'
import MapFallback from './MapFallback'
import RadiusSlider from './RadiusSlider'
import LoadingSkeleton from './LoadingSkeleton'
import { useListings } from '@/lib/api/hooks'
import 'leaflet/dist/leaflet.css'
import '@/styles/map-controls.css'
import { moveLeafletControlsOutside } from '@/lib/leafletControls'
import MappedListingList, { highlightMapMarker } from './MappedListingList'
import MapMarkerPanel from './MapMarkerPanel'
import { useMapPanelTabBridge } from '@/lib/mapPanelFocus'
import { FeedErrorState } from './marketplace/FeedStates'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'

const DEFAULT_CENTER: [number, number] = [25.0343, -77.3963]
const DEFAULT_ZOOM = 12

interface MapViewInnerProps {
  center: [number, number]
  zoom: number
  listings: Listing[]
  radius: number
  onError: (err: unknown) => void
  listingsFailed?: boolean
  fitListings?: boolean
  located?: boolean
}

function MapViewInner({ center, zoom, listings, radius, onError, listingsFailed = false, fitListings = false, located = false }: MapViewInnerProps) {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapShellRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<import('leaflet').Map | null>(null)
  const markersLayerRef = useRef<import('leaflet').LayerGroup | null>(null)
  const markersByIdRef = useRef(new Map<string, import('leaflet').Marker>())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const closePanel = useCallback(() => setSelectedId(null), [])
  const selected = listings.find((listing) => listing.id === selectedId && listing.locationLat != null && listing.locationLng != null)
  const [clusters, setClusters] = useState<MarkerCluster[]>([])
  const [spider, setSpider] = useState<SpiderLayout | null>(null)
  const spiderRef = useRef<SpiderLayout | null>(null)
  spiderRef.current = spider
  const refreshClustersRef = useRef<() => void>(() => {})
  const [visibleCount, setVisibleCount] = useState<number | null>(null)
  useMapPanelTabBridge(mapShellRef, Boolean(selected && !listingsFailed))

  useEffect(() => {
    if (typeof window === 'undefined') return
    let isMounted = true

    const initMap = async () => {
      try {
        const L = (await import('leaflet')).default
        if (!mapRef.current || !isMounted) return

        if (mapInstanceRef.current) {
          mapInstanceRef.current.remove()
          mapInstanceRef.current = null
        }

        const map = L.map(mapRef.current, {
          center,
          zoom,
          zoomControl: true,
          // Keyboard navigation stays on so arrow keys pan the focused map.
        })

        // The map container is focusable, so keep its zoom and attribution
        // links from being interactive controls nested inside it.
        moveLeafletControlsOutside(map.getContainer(), mapShellRef.current)

        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map)

        const markersLayer = L.layerGroup().addTo(map)
        map.on('click', () => setSelectedId(null))
        map.on('zoomstart', () => {
          if (spiderRef.current) {
            restoreSpider(markersByIdRef.current, spiderRef.current)
            spiderRef.current = null
            setSpider(null)
          }
        })
        markersLayerRef.current = markersLayer
        markersByIdRef.current = new Map()
        mapInstanceRef.current = map

        L.circle(center, {
          radius: radius * 1000,
          color: '#F0C040',
          fillColor: '#F0C040',
          fillOpacity: 0.05,
          weight: 1,
        }).addTo(map)

        const goldIcon = L.divIcon({
          html: `<div style="width:24px;height:24px;background:#F0C040;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid #000;box-shadow:0 2px 8px rgba(0,0,0,0.4)"></div>`,
          className: 'bn-listing-marker',
          iconSize: [44, 44],
          iconAnchor: [22, 34],
        })

        listings.forEach((listing) => {
          if (listing.locationLat == null || listing.locationLng == null) return
          // Markers sit inside the focusable map, so they are not separate tab stops
          // (that would nest interactive elements). Tapping a marker still opens it.
          const marker = L.marker([listing.locationLat, listing.locationLng], { icon: goldIcon, keyboard: false })
          marker.on('click', () => setSelectedId(listing.id))
          markersLayer.addLayer(marker)
          marker.getElement()?.setAttribute('data-map-marker', listing.id)
          markersByIdRef.current.set(listing.id, marker)
        })
        setSpider(null)
        const refresh = () => {
          const next = computeClusters(L, map, markersByIdRef.current, spiderRef.current)
          applyClusterVisibility(markersByIdRef.current, next)
          setClusters(next)
          setVisibleCount(countMarkersInView(map, markersByIdRef.current))
        }
        refreshClustersRef.current = refresh
        // Reposition clusters as the map is dragged, not only when the drag ends.
        const followMove = () => {
          setClusters(computeClusters(L, map, markersByIdRef.current, spiderRef.current))
          const current = spiderRef.current
          if (current) {
            const legs = current.legs.map((leg) => {
              const a = map.latLngToContainerPoint(leg.from)
              const b = map.latLngToContainerPoint(leg.to)
              return { ...leg, x1: a.x, y1: a.y, x2: b.x, y2: b.y }
            })
            const moved = { ...current, legs }
            spiderRef.current = moved
            setSpider(moved)
          }
        }
        map.on('move', followMove)
        map.on('zoomend moveend resize', refresh)
        refresh()
        if (fitListings) {
          const points = listings
            .filter((listing) => listing.locationLat != null && listing.locationLng != null)
            .map((listing) => L.latLng(listing.locationLat as number, listing.locationLng as number))
          // No user location: show every mapped listing, even when they are already inside the default view.
          if (points.length > 0) {
            map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: DEFAULT_ZOOM, animate: false })
          }
        }
        refreshClustersRef.current()
      } catch (err) {
        console.error('Map init error:', err)
        onError(err)
      }
    }

    void initMap()

    return () => {
      isMounted = false
      setSelectedId(null)
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [center, zoom, listings, radius, fitListings])

  const expandCluster = (cluster: MarkerCluster) => {
    const map = mapInstanceRef.current
    if (!map) return
    const origin = document.activeElement
    void import('leaflet').then(({ default: L }) => {
      if (mapInstanceRef.current !== map) return
      // The cluster button disappears after expansion; keep keyboard focus on the map.
      const focusMap = () => {
        const active = document.activeElement
        if (!active || active === document.body || active === origin || active.classList.contains('bn-map-cluster')) {
          map.getContainer().focus({ preventScroll: true })
        }
      }
      const members = cluster.ids.map((id) => markersByIdRef.current.get(id)).filter((m): m is import('leaflet').Marker => Boolean(m))
      const base = members.map((m) => baseLatLng(m))
      const bounds = L.latLngBounds(base)
      const zoom = map.getZoom()
      const needed = map.getBoundsZoom(bounds, false, L.point(96, 96))
      if (needed > zoom && zoom < map.getMaxZoom()) {
        // Zoom straight to the level that separates the members.
        map.fitBounds(bounds, { padding: [56, 56], maxZoom: Math.min(map.getMaxZoom(), Math.max(needed, zoom + 1)), animate: false })
        refreshClustersRef.current()
        const stillGrouped = computeClusters(L, map, markersByIdRef.current, null).some((c) => c.ids.some((id) => cluster.ids.includes(id)))
        if (!stillGrouped) {
          focusMap()
          return
        }
      }
      // Members share (almost) the same spot: fan them out around the cluster.
      if (spiderRef.current) restoreSpider(markersByIdRef.current, spiderRef.current)
      const next = spreadSpider(L, map, cluster, members)
      spiderRef.current = next
      setSpider(next)
      refreshClustersRef.current()
      focusMap()
    })
  }

  return (
    <>
      <div
        ref={mapShellRef}
        className="bn-map-shell"
        style={{ position: 'relative', width: '100%', height: '60vh', minHeight: '400px', borderRadius: '12px' }}
      >
        <div
          ref={mapRef}
          role="application"
          aria-label="Map of nearby listings. Use the arrow keys to pan."
          style={{ width: '100%', height: '100%', minHeight: '400px', borderRadius: '12px' }}
        />
        {spider && (
          <svg className="bn-spider-legs" aria-hidden="true" focusable="false">
            {spider.legs.map((leg) => (
              <line key={leg.id} x1={leg.x1} y1={leg.y1} x2={leg.x2} y2={leg.y2} />
            ))}
          </svg>
        )}
        {clusters.map((cluster) => (
          <button
            key={cluster.ids.join('|')}
            type="button"
            className="bn-map-cluster"
            data-map-cluster={cluster.ids.length}
            aria-label={cluster.ids.length + ' listings here. Show each listing.'}
            style={{ left: cluster.x, top: cluster.y }}
            onClick={() => expandCluster(cluster)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              expandCluster(cluster)
            }}
          >
            <span aria-hidden="true">{cluster.ids.length}</span>
          </button>
        ))}
        {selected && !listingsFailed && <MapMarkerPanel listing={selected} onClose={closePanel} />}
      </div>
      {!listingsFailed && (
        <MappedListingList
          collapsible
          listings={listings.filter((listing) => listing.locationLat != null && listing.locationLng != null)}
          headingText={
            located && visibleCount !== null
              ? visibleCount + ' in view of ' + listings.filter((listing) => listing.locationLat != null && listing.locationLng != null).length
              : undefined
          }
          onHighlight={(id, active) =>
            highlightMapMarker(mapInstanceRef.current, markersByIdRef.current.get(id), active)
          }
        />
      )}
    </>
  )
}

export default function MapView() {
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER)
  const [radius, setRadius] = useState(50)
  const [locationDenied, setLocationDenied] = useState(false)
  const [locationLoading, setLocationLoading] = useState(true)
  const [mapError, setMapError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [retryNote, setRetryNote] = useState<string | null>(null)
  const [areaLabel, setAreaLabel] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const { data, isLoading: listingsLoading, isError: listingsError, refetch: refetchListings } = useListings({ limit: 100 })
  const listings = useMemo(() => (data?.listings ?? []).filter((l) => l.status === 'active'), [data])

  useEffect(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setLocationDenied(true)
      setLocationLoading(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter([pos.coords.latitude, pos.coords.longitude])
        setLocationDenied(false)
        setLocationLoading(false)
      },
      () => {
        setLocationDenied(true)
        setLocationLoading(false)
      },
      { timeout: 8000 }
    )
  }, [])

  const handleRetryLocation = () => {
    setRetryNote(null)
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationDenied(true)
      setRetryNote('Location is not available on this device. Enter your city to see nearby listings.')
      return
    }
    const policy = (document as Document & { permissionsPolicy?: { allowsFeature?: (f: string) => boolean }; featurePolicy?: { allowsFeature?: (f: string) => boolean } })
    const allowed = policy.permissionsPolicy?.allowsFeature?.('geolocation') ?? policy.featurePolicy?.allowsFeature?.('geolocation')
    if (allowed === false) {
      setLocationDenied(true)
      setRetryNote('Location is turned off for this site. Enter your city to see nearby listings.')
      return
    }
    setRetrying(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter([pos.coords.latitude, pos.coords.longitude])
        setLocationDenied(false)
        setRetrying(false)
        setRetryNote(null)
        setAreaLabel('Your current location')
        setToast('Location updated')
        window.setTimeout(() => setToast(null), 3500)
      },
      () => {
        setLocationDenied(true)
        setRetrying(false)
        setRetryNote('Location is still off. Enter your city to see nearby listings.')
      },
      { timeout: 8000 }
    )
  }

  const handleManualLocation = (lat: number, lng: number, city: string) => {
    setCenter([lat, lng])
    setLocationDenied(false)
    setAreaLabel(city)
    setToast('Showing listings near ' + city)
    window.setTimeout(() => setToast(null), 3500)
  }

  useEffect(() => {
    if (mapError) console.error('Map failed to load:', mapError)
  }, [mapError])

  if (locationLoading || listingsLoading) {
    return <LoadingSkeleton rows={4} variant="rows" />
  }

  if (mapError) {
    return (
      <div
        className="flex flex-col items-center justify-center min-h-[400px] rounded-2xl p-6 text-center"
        style={{ backgroundColor: 'var(--color-card-bg)' }}
      >

        <h2 className="text-lg font-semibold mb-2" style={{ color: 'var(--color-text)' }}>
          Map unavailable
        </h2>
        <p className="text-sm mb-4" style={{ color: 'var(--color-subtext)' }}>
          We couldn't load the map right now. Please try again.
        </p>
        <button
          type="button"
          onClick={() => setMapError(null)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-4 py-2 rounded-lg font-medium text-sm"
          style={{ backgroundColor: 'var(--color-gold)', color: '#FFFFFF' }}
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <RadiusSlider value={radius} onChange={setRadius} />
      {areaLabel && (
        <h2 className="text-[15px] font-semibold text-[#182026]" data-testid="map-area-label">Nearby · {areaLabel}</h2>
      )}
      {locationDenied && (
        <MapFallback
          onLocationFound={handleManualLocation}
          onRetryLocation={handleRetryLocation}
          retryNote={retryNote}
          retrying={retrying}
        />
      )}
      <SuccessToast message={toast} visible={!!toast} />
      {listingsError && (
        <FeedErrorState
          headingLevel="h2"
          message="We couldn't load listings right now. Please try again."
          onRetry={() => void refetchListings()}
        />
      )}
      <ErrorBoundary
        fallback={
          <div
            className="flex flex-col items-center justify-center min-h-[400px] rounded-2xl p-6 text-center"
            style={{ backgroundColor: 'var(--color-card-bg)' }}
          >
    
            <h2 className="text-lg font-semibold mb-2" style={{ color: 'var(--color-text)', fontFamily: 'Sora, sans-serif' }}>
              Map failed to load
            </h2>
            <p className="text-sm mb-4" style={{ color: 'var(--color-subtext)' }}>
              There was an error rendering the map.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg font-medium text-sm"
              style={{ backgroundColor: 'var(--color-gold)', color: '#FFFFFF' }}
            >
              Reload Page
            </button>
          </div>
        }
      >
        <div>
          <MapViewInner
            center={center}
            zoom={DEFAULT_ZOOM}
            listings={listings}
            radius={radius}
            onError={(err) => setMapError(err instanceof Error ? err.message : 'Map failed to initialize')}
            listingsFailed={listingsError}
            fitListings={locationDenied}
            located={!locationDenied}
          />
        </div>
      </ErrorBoundary>
    </div>
  )
}

interface MarkerCluster {
  ids: string[]
  x: number
  y: number
  lat: number
  lng: number
}

interface SpiderLayout {
  ids: string[]
  legs: {
    id: string
    x1: number
    y1: number
    x2: number
    y2: number
    from: import('leaflet').LatLng
    to: import('leaflet').LatLng
  }[]
}

type MarkerMap = Map<string, import('leaflet').Marker>
type LeafletModule = typeof import('leaflet')

const CLUSTER_DISTANCE_PX = 44
const basePositions = new WeakMap<import('leaflet').Marker, import('leaflet').LatLng>()

function baseLatLng(marker: import('leaflet').Marker): import('leaflet').LatLng {
  return basePositions.get(marker) ?? marker.getLatLng()
}

function rememberBase(marker: import('leaflet').Marker) {
  if (!basePositions.has(marker)) basePositions.set(marker, marker.getLatLng())
}

/**
 * Group markers whose 44px tap areas overlap at the current zoom.
 * This compares every pair of markers (O(n²)). /map currently loads at most
 * 100 listings; if /map ever goes above 100 listings, switch to grid clustering.
 */
function computeClusters(
  L: LeafletModule,
  map: import('leaflet').Map,
  markers: MarkerMap,
  spider: SpiderLayout | null,
): MarkerCluster[] {
  const entries = [...markers.entries()].map(([id, marker]) => {
    rememberBase(marker)
    return { id, marker, point: map.latLngToContainerPoint(baseLatLng(marker)) }
  })
  const parent = entries.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (entries[i].point.distanceTo(entries[j].point) < CLUSTER_DISTANCE_PX) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, number[]>()
  entries.forEach((_, i) => {
    const root = find(i)
    groups.set(root, [...(groups.get(root) ?? []), i])
  })
  const clusters: MarkerCluster[] = []
  for (const members of groups.values()) {
    if (members.length < 2) continue
    const ids = members.map((i) => entries[i].id)
    if (spider && ids.every((id) => spider.ids.includes(id))) continue
    const x = members.reduce((sum, i) => sum + entries[i].point.x, 0) / members.length
    const y = members.reduce((sum, i) => sum + entries[i].point.y, 0) / members.length
    const latlng = map.containerPointToLatLng(L.point(x, y))
    clusters.push({ ids, x, y, lat: latlng.lat, lng: latlng.lng })
  }
  return clusters
}

function applyClusterVisibility(markers: MarkerMap, clusters: MarkerCluster[]) {
  const hidden = new Set(clusters.flatMap((cluster) => cluster.ids))
  for (const [id, marker] of markers) {
    const el = marker.getElement()
    if (!el) continue
    const hide = hidden.has(id)
    el.style.visibility = hide ? 'hidden' : ''
    el.style.pointerEvents = hide ? 'none' : ''
  }
}

function countMarkersInView(map: import('leaflet').Map, markers: MarkerMap): number {
  const bounds = map.getBounds()
  let count = 0
  for (const marker of markers.values()) {
    if (bounds.contains(baseLatLng(marker))) count++
  }
  return count
}

function restoreSpider(markers: MarkerMap, spider: SpiderLayout) {
  for (const id of spider.ids) {
    const marker = markers.get(id)
    if (marker && basePositions.has(marker)) marker.setLatLng(basePositions.get(marker)!)
  }
}

/** Fan clustered markers out in a circle (or spiral) around the cluster center. */
function spreadSpider(
  L: LeafletModule,
  map: import('leaflet').Map,
  cluster: MarkerCluster,
  members: import('leaflet').Marker[],
): SpiderLayout {
  const center = map.latLngToContainerPoint(L.latLng(cluster.lat, cluster.lng))
  const legs: SpiderLayout['legs'] = []
  const ids: string[] = []
  members.forEach((marker, index) => {
    rememberBase(marker)
    const ring = Math.floor(index / 8)
    const inRing = Math.min(members.length - ring * 8, 8)
    const angle = (2 * Math.PI * (index % 8)) / inRing - Math.PI / 2
    const distance = 48 + ring * 46
    const target = L.point(center.x + distance * Math.cos(angle), center.y + distance * Math.sin(angle))
    const targetLatLng = map.containerPointToLatLng(target)
    marker.setLatLng(targetLatLng)
    const id = marker.getElement()?.getAttribute('data-map-marker') ?? String(index)
    ids.push(id)
    legs.push({
      id, x1: center.x, y1: center.y, x2: target.x, y2: target.y,
      from: L.latLng(cluster.lat, cluster.lng), to: targetLatLng,
    })
  })
  return { ids, legs }
}
