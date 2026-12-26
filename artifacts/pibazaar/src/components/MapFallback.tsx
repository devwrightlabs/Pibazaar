import { useState } from 'react'

interface Props {
  onLocationFound: (lat: number, lng: number, city: string) => void
  onRetryLocation: () => void
  /** Feedback shown after a retry that is still denied. */
  retryNote?: string | null
  retrying?: boolean
}

/**
 * Built-in city coordinates so "browse by city" works without an external
 * geocoding request (CSP connect-src only allows same-origin + socialchain).
 */
export const CITY_COORDS: ReadonlyArray<{ names: string[]; lat: number; lng: number; label: string }> = [
  { names: ['nassau'], lat: 25.0343, lng: -77.3963, label: 'Nassau, Bahamas' },
  { names: ['freeport'], lat: 26.5333, lng: -78.7, label: 'Freeport, Bahamas' },
  { names: ['miami'], lat: 25.7617, lng: -80.1918, label: 'Miami, USA' },
  { names: ['new york', 'nyc'], lat: 40.7128, lng: -74.006, label: 'New York, USA' },
  { names: ['london'], lat: 51.5074, lng: -0.1278, label: 'London, UK' },
  { names: ['lagos'], lat: 6.5244, lng: 3.3792, label: 'Lagos, Nigeria' },
  { names: ['nairobi'], lat: -1.2921, lng: 36.8219, label: 'Nairobi, Kenya' },
  { names: ['manila'], lat: 14.5995, lng: 120.9842, label: 'Manila, Philippines' },
  { names: ['jakarta'], lat: -6.2088, lng: 106.8456, label: 'Jakarta, Indonesia' },
  { names: ['ho chi minh', 'saigon', 'hcmc'], lat: 10.8231, lng: 106.6297, label: 'Ho Chi Minh City, Vietnam' },
  { names: ['hanoi'], lat: 21.0278, lng: 105.8342, label: 'Hanoi, Vietnam' },
  { names: ['seoul'], lat: 37.5665, lng: 126.978, label: 'Seoul, South Korea' },
  { names: ['toronto'], lat: 43.6532, lng: -79.3832, label: 'Toronto, Canada' },
  { names: ['kingston'], lat: 17.9712, lng: -76.7936, label: 'Kingston, Jamaica' },
  { names: ['port of spain'], lat: 10.6549, lng: -61.5019, label: 'Port of Spain, Trinidad and Tobago' },
]

export function lookupCity(query: string): { lat: number; lng: number; label: string } | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  for (const c of CITY_COORDS) {
    if (c.names.some((n) => n === q || q.startsWith(n + ',') || q.includes(n))) {
      return { lat: c.lat, lng: c.lng, label: c.label }
    }
  }
  return null
}

export default function MapFallback({ onLocationFound, onRetryLocation, retryNote, retrying = false }: Props) {
  const [city, setCity] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleSearch = () => {
    const trimmed = city.trim()
    if (!trimmed) return
    setError(null)
    const found = lookupCity(trimmed)
    if (!found) {
      setError('City not found. Try Nassau, Freeport, Miami, or another major city.')
      return
    }
    onLocationFound(found.lat, found.lng, found.label)
  }

  return (
    <section
      aria-labelledby="map-city-heading"
      data-testid="map-city-fallback"
      className="flex flex-col items-center justify-center p-5 rounded-2xl text-center bg-white border border-[#EADFCF]"
    >
      <h2
        id="map-city-heading"
        className="text-lg font-semibold mb-2 font-heading text-[#182026]"
      >
        Enter your city to see nearby listings
      </h2>
      <p className="text-sm mb-4 text-[#5A6570]">
        Location is off, so the map is showing the default area. Search a city or try location again.
      </p>

      <div className="w-full max-w-xs space-y-3">
        <label htmlFor="map-city-input" className="sr-only">City or neighborhood</label>
        <input
          id="map-city-input"
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Enter city name..."
          className="w-full min-h-[44px] px-4 py-3 rounded-xl text-sm outline-none bg-[#F5EDE0] text-[#182026] border border-[#EADFCF] placeholder:text-[#5A6570]"
        />
        {error && (
          <p className="text-[13px] font-semibold text-[#9A4A26]" role="alert" data-testid="map-city-error">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={handleSearch}
          disabled={!city.trim()}
          data-testid="map-city-search"
          className="w-full min-h-[44px] py-3 rounded-xl text-sm font-semibold disabled:opacity-50 bg-[#0F6B73] text-white"
        >
          Search City
        </button>
        <button
          type="button"
          onClick={onRetryLocation}
          disabled={retrying}
          data-testid="map-retry-location"
          className="w-full min-h-[44px] py-3 rounded-xl text-sm font-bold border border-[#0F6B73] text-[#0F6B73] bg-transparent disabled:opacity-60"
        >
          {retrying ? 'Checking location…' : 'Retry Location Access'}
        </button>
        {retryNote && (
          <p className="text-[13px] font-semibold text-[#182026]" role="status" aria-live="polite" data-testid="map-retry-note">
            {retryNote}
          </p>
        )}
      </div>
    </section>
  )
}
