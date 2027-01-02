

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
}

function MapViewInner({ center, zoom, listings, radius, onError, listingsFailed = false, fitListings = false }: MapViewInnerProps) {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapShellRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<import('leaflet').Map | null>(null)
  const markersLayerRef = useRef<import('leaflet').LayerGroup | null>(null)
  const markersByIdRef = useRef(new Map<string, import('leaflet').Marker>())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const closePanel = useCallback(() => setSelectedId(null), [])
  const selected = listings.find((listing) => listing.id === selectedId && listing.locationLat != null && listing.locationLng != null)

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

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© OpenStreetMap contributors',
        }).addTo(map)

        const markersLayer = L.layerGroup().addTo(map)
        map.on('click', () => setSelectedId(null))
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
        if (fitListings) {
          const points = listings
            .filter((listing) => listing.locationLat != null && listing.locationLng != null)
            .map((listing) => L.latLng(listing.locationLat as number, listing.locationLng as number))
          if (points.length > 0 && points.some((point) => !map.getBounds().contains(point))) {
            map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: DEFAULT_ZOOM, animate: false })
          }
        }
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
        {selected && !listingsFailed && <MapMarkerPanel listing={selected} onClose={closePanel} />}
      </div>
      {!listingsFailed && (
        <MappedListingList
          collapsible
          listings={listings.filter((listing) => listing.locationLat != null && listing.locationLng != null)}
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
          {mapError}
        </p>
        <button
          onClick={() => setMapError(null)}
          className="px-4 py-2 rounded-lg font-medium text-sm"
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
            fitListings={locationDenied && center === DEFAULT_CENTER}
          />
        </div>
      </ErrorBoundary>
    </div>
  )
}
