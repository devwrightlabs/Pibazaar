import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { X } from 'lucide-react'
import type { Listing } from '@/lib/api/types'
import { formatPi } from '@/lib/formatPi'

/** Selected marker details. Rendered beside the focusable map, never inside it. */
export default function MapMarkerPanel({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const panelRef = useRef<HTMLElement>(null)
  const [bottom, setBottom] = useState(56)

  // Keep the map attribution visible below the selected listing.
  useLayoutEffect(() => {
    const shell = panelRef.current?.closest('.bn-map-shell')
    const attribution = shell?.querySelector<HTMLElement>('.leaflet-control-attribution')
    if (!shell || !attribution) return
    const update = () => {
      const outer = shell.getBoundingClientRect()
      const attr = attribution.getBoundingClientRect()
      setBottom(Math.max(8, Math.ceil(outer.bottom - attr.top + 8)))
    }
    update()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(attribution)
    observer?.observe(shell)
    return () => observer?.disconnect()
  }, [])

  const close = () => {
    const panel = panelRef.current
    if (panel && panel.contains(document.activeElement)) {
      const shell = panel.closest('.bn-map-shell')
      shell?.querySelector<HTMLElement>('.leaflet-container')?.focus({ preventScroll: true })
    }
    onClose()
  }

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Close this panel first; a surrounding location dialog closes on the next Escape.
      e.stopImmediatePropagation()
      const panel = panelRef.current
      if (panel && panel.contains(document.activeElement)) {
        panel.closest('.bn-map-shell')?.querySelector<HTMLElement>('.leaflet-container')?.focus({ preventScroll: true })
      }
      onClose()
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [onClose])

  const place = [listing.city, listing.country].filter(Boolean).join(', ')
  const sample = listing.showcase || listing.isSample || listing.is_sample

  return (
    <section
      ref={panelRef}
      aria-label="Selected map listing"
      data-testid="map-marker-panel"
      className="absolute left-2 right-2 rounded-2xl bg-[#16213E] p-3 text-white shadow-xl overflow-y-auto"
      style={{ zIndex: 1200, bottom, maxHeight: 'calc(100% - ' + (bottom + 8) + 'px)' }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold" style={{ color: '#F0C040' }}>{formatPi(listing.priceInPi)} Pi</p>
          <h3 className="text-sm font-semibold break-words">{listing.title}</h3>
          {place && <p className="mt-1 text-xs" style={{ color: '#D5DCE5' }}>{place}</p>}
          {sample && <p className="mt-1 text-xs" style={{ color: '#D5DCE5' }}>Sample listing — not for sale</p>}
        </div>
        <button
          type="button"
          aria-label="Close popup"
          onClick={close}
          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-white/10 text-white outline-none hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-[#F0C040]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <Link
        href={'/products/' + encodeURIComponent(listing.id)}
        className="mt-2 flex min-h-[44px] min-w-[44px] w-full items-center justify-center rounded-xl bg-[#0F6B73] px-3 py-2 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[#F0C040]"
      >
        View listing
      </Link>
    </section>
  )
}
