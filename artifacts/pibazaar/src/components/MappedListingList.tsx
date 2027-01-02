import { useId, useRef, useState } from 'react'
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
  /** Overrides the "Listings on the map (N)" heading, e.g. when centered on a location. */
  headingText?: string
}

export default function MappedListingList({
  listings,
  onHighlight,
  headingLevel = 2,
  compact = false,
  collapsible = true,
  headingText,
}: MappedListingListProps) {
  const headingId = useId()
  const listId = useId()
  const [expanded, setExpanded] = useState(false)
  const highlightedRef = useRef<string | null>(null)

  // Only one marker is highlighted, even when scrolling moves a different
  // row underneath the pointer while the user navigates with the keyboard.
  const highlight = (id: string, active: boolean) => {
    const previous = highlightedRef.current
    if (active) {
      if (previous !== null && previous !== id) onHighlight(previous, false)
      highlightedRef.current = id
      onHighlight(id, true)
    } else {
      if (previous === id) highlightedRef.current = null
      onHighlight(id, false)
    }
  }
  const canCollapse = collapsible && listings.length > INITIAL_VISIBLE
  const shown = canCollapse && !expanded ? listings.slice(0, INITIAL_VISIBLE) : listings
  const Heading = headingLevel === 3 ? 'h3' : 'h2'
  const ItemHeading = headingLevel === 3 ? 'h4' : 'h3'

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
        {headingText ?? 'Listings on the map (' + listings.length + ')'}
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
        <div data-testid="mapped-listings-empty">
          <p className="text-sm font-semibold">No listings with a map location to show.</p>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-subtext)' }}>
            Some listings don't include a location. Browse the full marketplace to see everything available.
          </p>
          <Link
            href="/browse"
            className="mt-3 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#0F6B73] px-4 py-2 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B73] focus-visible:ring-offset-2"
          >
            Browse all listings
          </Link>
        </div>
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
                  onFocus={() => highlight(listing.id, true)}
                  onBlur={() => highlight(listing.id, false)}
                  onMouseEnter={(e) => {
                    const active = document.activeElement
                    if (
                      active instanceof HTMLElement &&
                      active !== e.currentTarget &&
                      active.hasAttribute('data-mapped-listing') &&
                      active.matches(':focus-visible') &&
                      e.currentTarget.closest('section')?.contains(active)
                    ) return
                    highlight(listing.id, true)
                  }}
                  onMouseLeave={(e) => {
                    if (document.activeElement !== e.currentTarget) highlight(listing.id, false)
                  }}
                  className="flex flex-col items-start gap-1 min-h-[44px] min-w-[44px] px-3 py-3 rounded-xl border outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B73] focus-visible:ring-offset-2 hover:bg-black/5"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                >
                  <span data-mapped-price="" className="text-sm font-semibold">{formatPi(listing.priceInPi)} Pi</span>
                  <ItemHeading className="flex w-full min-h-[44px] min-w-[44px] items-center text-sm font-semibold break-words">{listing.title}</ItemHeading>
                  {(place || sample) && (
                    <span className="block max-w-full text-xs break-words" style={{ color: 'var(--color-subtext)' }}>
                      {[place, sample ? 'Sample listing — not for sale' : ''].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
