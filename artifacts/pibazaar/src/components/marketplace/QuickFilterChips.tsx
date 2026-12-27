import { X } from 'lucide-react'
import type { ListingCondition } from '@/lib/api/types'
import type { PriceBand } from '@/hooks/useMarketplace'

interface QuickFilterChipsProps {
  priceBand: PriceBand
  onPriceBand: (band: PriceBand) => void
  condition: ListingCondition | null
  onCondition: (condition: ListingCondition | null) => void
  onClear: () => void
  /** Total matches reported by the listings API for the active filters. */
  matchCount: number
  loading: boolean
  /** How many filters are currently applied (search, category, price, condition). */
  activeFilterCount: number
}

const PRICE_BANDS: Array<{ key: Exclude<PriceBand, 'any'>; label: string; aria: string }> = [
  { key: 'under10', label: 'Under 10 Pi', aria: 'Price under 10 Pi' },
  { key: '10to50', label: '10–50 Pi', aria: 'Price 10 to 50 Pi' },
  { key: 'over50', label: '50+ Pi', aria: 'Price 50 Pi and up' },
]

const CONDITIONS: Array<{ key: ListingCondition; label: string }> = [
  { key: 'new', label: 'New' },
  { key: 'like_new', label: 'Like New' },
  { key: 'good', label: 'Good' },
  { key: 'fair', label: 'Fair' },
]

const chipBase =
  'shrink-0 inline-flex items-center justify-center h-11 min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold border transition-colors active:scale-[0.97] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]'
const chipOn = 'bg-[#0F6B73] text-white border-[#0F6B73] shadow-sm'
const chipOff = 'bg-white text-[#182026] border-[#E2D7C5]'

/**
 * QuickFilterChips — one-tap Pi price-range and condition filters with a live
 * match-count pill, an active-filter count badge, and a one-tap "Reset filters" action. Horizontally scrollable
 * so it never causes horizontal page overflow on 390px screens.
 */
export default function QuickFilterChips({
  priceBand,
  onPriceBand,
  condition,
  onCondition,
  onClear,
  matchCount,
  loading,
  activeFilterCount,
}: QuickFilterChipsProps) {
  const active = activeFilterCount > 0
  const countLabel = loading ? 'Updating…' : matchCount + (matchCount === 1 ? ' match' : ' matches')

  return (
    <div className="px-4 mt-3 space-y-2" data-testid="quick-filters">
      <div className="flex flex-wrap items-center justify-between gap-2 min-h-[44px]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            data-testid="match-count"
            role="status"
            aria-live="polite"
            className="inline-flex items-center min-h-[44px] px-3 rounded-full bg-[#F5EDE0] border border-[#E2D7C5] text-[12px] font-bold text-[#182026] whitespace-nowrap"
          >
            {countLabel}
          </span>
          {active && (
            <span
              data-testid="active-filter-count"
              role="status"
              aria-live="polite"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-full bg-[#0F6B73] text-white text-[13px] font-bold whitespace-nowrap"
            >
              {activeFilterCount} {activeFilterCount === 1 ? 'filter' : 'filters'}
            </span>
          )}
        </div>
        {active && (
          <button
            type="button"
            onClick={onClear}
            data-testid="reset-filters"
            aria-label="Reset filters"
            className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-3 rounded-full bg-white border border-[#EADFCF] shadow-sm text-[13px] font-bold text-[#9A4A26] active:scale-[0.97] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            Reset filters
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Filter by price"
        className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <span
          data-testid="price-filter-label"
          className="shrink-0 text-[12px] font-bold uppercase tracking-[0.06em] text-[#5A6570]"
          aria-hidden="true"
        >
          Price
        </span>
        {PRICE_BANDS.map(({ key, label, aria }) => {
          const on = priceBand === key
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              aria-label={aria}
              onClick={() => onPriceBand(on ? 'any' : key)}
              className={chipBase + ' ' + (on ? chipOn : chipOff)}
            >
              {label}
            </button>
          )
        })}
      </div>
      <div
        role="group"
        aria-label="Filter by condition"
        data-testid="condition-filter-row"
        className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <span
          data-testid="condition-filter-label"
          className="shrink-0 text-[12px] font-bold uppercase tracking-[0.06em] text-[#5A6570]"
          aria-hidden="true"
        >
          Condition
        </span>
        {CONDITIONS.map(({ key, label }) => {
          const on = condition === key
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              aria-label={'Condition: ' + label}
              onClick={() => onCondition(on ? null : key)}
              className={chipBase + ' ' + (on ? chipOn : chipOff)}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
