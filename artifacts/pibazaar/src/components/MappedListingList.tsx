import { useId, useState } from 'react'
import { Link } from 'wouter'
import type { Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import type { Listing } from '@/lib/api/types'
import { formatPi } from '@/lib/formatPi'

export function highlightMapMarker(
  map: LeafletMap | null,
  marker: LeafletMarker | null | undefined,
  active: boolean,
  pan = true,
) {
  if (!map || !marker) return
  const el = marker.getElement()
  if (!el) return
  el.classList.toggle('bn-map-marker-focused', active)
  marker.setZIndexOffset(active ? 1000 : 0)
  if (active && pan) {
    const position = marker.getLatLng()
    if (!map.getBounds().pad(-0.1).contains(position)) {
      map.panTo(position, { animate: false })
    }
  }
}

const INITIAL_VISIBLE = 5

interface MappedListingListProps {
  collapsible?: boolean
  listings: Listing[]
  onHighlight: (listingId: string, active: boolean) => void
  headingLevel?: 2 | 3
  compact?: boolean
}

export default function MappedListingList({
  listings,
  onHighlight,
  headingLevel = 2,
  compact = false,
  collapsible = true,
}: MappedListingListProps) {
  const headingId = useId()
  const listId = useId()
  const [expanded, setExpanded] = useState(false)
  const canCollapse = collapsible && listings.length > INITIAL_VISIBLE
  const shown = canCollapse && !expanded ? listings.slice(0, INITIAL_VISIBLE) : listings
  const Heading = headingLevel === 3 ? 'h3' : 'h2'

  return (
    <section
      aria-labelledby={headingId}
      data-testid="mapped-listings"
      className={
        compact
          ? 'max-h-[42%] shrink-0 overflow-y-auto rounded-none p-3'
          : 'mt-4 rounded-2xl p-4 border'
      }
      style={{
        backgroundColor: 'var(--color-card-bg)',
        borderColor: 'var(--color-border)',
        color: 'var(--color-text)',
      }}
    >
      <Heading
        id={headingId}
        className="text-lg font-semibold mb-3"
        style={{ fontFamily: 'Sora, sans-serif', color: 'var(--color-text)' }}
      >
        Listings on the map ({listings.length})
      </Heading>
      {canCollapse && (
        <button
          type="button"
          data-testid="mapped-listings-toggle"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
          className="mb-3 flex w-full min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B73] focus-visible:ring-offset-2"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)', backgroundColor: 'var(--color-card-bg)' }}
        >
          {expanded ? 'Show fewer' : 'Show all ' + listings.length + ' listings'}
        </button>
      )}
      {listings.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--color-subtext)' }}>
          No listings with a map location to show.
        </p>
      ) : (
        <ul id={listId} className="grid grid-cols-1 md:grid-cols-2 gap-2 list-none p-0 m-0">
          {shown.map((listing) => {
            const place = [listing.city, listing.country].filter(Boolean).join(', ')
            const sample = listing.showcase || listing.isSample || listing.is_sample
            return (
              <li key={listing.id} className="min-w-0">
                <Link
                  href={'/products/' + encodeURIComponent(listing.id)}
                  data-mapped-listing={listing.id}
                  onFocus={() => onHighlight(listing.id, true)}
                  onBlur={() => onHighlight(listing.id, false)}
                  onMouseEnter={() => onHighlight(listing.id, true)}
                  onMouseLeave={(e) => {
                    if (document.activeElement !== e.currentTarget) onHighlight(listing.id, false)
                  }}
                  className="flex items-center justify-between gap-3 min-h-[44px] min-w-[44px] px-3 py-3 rounded-xl border outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B73] focus-visible:ring-offset-2 hover:bg-black/5"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold break-words">{listing.title}</span>
                    {(place || sample) && (
                      <span className="block text-xs mt-0.5 break-words" style={{ color: 'var(--color-subtext)' }}>
                        {[place, sample ? 'Sample listing — not for sale' : ''].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm font-semibold">{formatPi(listing.priceInPi)} Pi</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
