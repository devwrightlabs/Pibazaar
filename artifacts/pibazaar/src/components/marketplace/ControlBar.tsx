import { useState, useRef, useCallback, useEffect } from 'react'
import { motion } from 'framer-motion'
import { LayoutGrid, List, GalleryHorizontalEnd, Search, X, Sun, Moon, ArrowUpDown } from 'lucide-react'

import { useUIStore, type ViewMode, type ThemeMode } from '@/store/useUIStore'
import type { SortOrder } from '@/hooks/useMarketplace'

/* ─── Types ──────────────────────────────────────────────────────────── */

interface ControlBarProps {
  /** Current search query (optional — hides search input when omitted) */
  searchQuery?: string
  onSearch?: (q: string) => void
  /** Current sort order */
  sortOrder?: SortOrder
  onSort?: (s: SortOrder) => void
}

/* ─── View mode buttons ──────────────────────────────────────────────── */

const VIEW_BUTTONS: Array<{ mode: ViewMode; label: string; Icon: typeof LayoutGrid }> = [
  { mode: 'grid', label: 'Grid view', Icon: LayoutGrid },
  { mode: 'list', label: 'List view', Icon: List },
  { mode: 'swipe', label: 'Swipe view', Icon: GalleryHorizontalEnd },
]

const SORT_OPTIONS: Array<{ value: SortOrder; label: string }> = [
  { value: 'recent', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
]

/* ─── Component ──────────────────────────────────────────────────────── */

export default function ControlBar({
  searchQuery,
  onSearch,
  sortOrder = 'recent',
  onSort,
}: ControlBarProps) {
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const themeMode = useUIStore((s) => s.themeMode)
  const setThemeMode = useUIStore((s) => s.setThemeMode)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [localQuery, setLocalQuery] = useState(searchQuery ?? '')

  useEffect(() => {
    setLocalQuery(searchQuery ?? '')
  }, [searchQuery])

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value
      setLocalQuery(value)
      if (debounceRef.current) clearTimeout(debounceRef.current)
      debounceRef.current = setTimeout(() => {
        onSearch?.(value)
      }, 250)
    },
    [onSearch],
  )

  const handleClear = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    setLocalQuery('')
    onSearch?.('')
  }, [onSearch])

  const isDark = (themeMode as ThemeMode) === 'dark'

  return (
    <div role="toolbar" aria-label="Browse controls" className="px-4 space-y-3">
      {/* Search bar */}
      {onSearch && (
        <div className="pb-search">
          <Search className="w-[18px] h-[18px] text-[#5F6A73] shrink-0" />
          <input
            type="search"
            placeholder="Search listings, brands, categories…"
            value={localQuery}
            onChange={handleSearchChange}
            aria-label="Search listings"
            className="flex-1 self-stretch min-h-[44px] bg-transparent text-[15px] text-[#182026] placeholder:text-[#5A6570] focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73] min-w-0"
          />
          {localQuery && (
            <button
              onClick={handleClear}
              aria-label="Clear search"
              className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] -mr-3 rounded-full bg-[#F3EBDD] text-[#5F6A73] flex items-center justify-center active:scale-90 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* View mode + sort */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-[#F3EBDD]">
          {VIEW_BUTTONS.map(({ mode, label, Icon }) => {
            const isActive = viewMode === mode
            return (
              <motion.button
                key={mode}
                whileTap={{ scale: 0.92 }}
                onClick={() => setViewMode(mode)}
                aria-label={label}
                aria-pressed={isActive}
                className="relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors"
                style={{
                  backgroundColor: isActive ? '#FFFFFF' : 'transparent',
                  boxShadow: isActive ? '0 1px 3px rgba(74,52,25,0.14)' : 'none',
                  color: isActive ? '#0F6B73' : '#6B7680',
                }}
              >
                <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 2.4 : 2} />
              </motion.button>
            )
          })}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {onSort && (
            <label className="relative inline-flex items-center min-w-0 max-w-[150px] shrink" data-testid="marketplace-sort">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#0F6B73] absolute left-3 pointer-events-none" />
              <select
                value={sortOrder}
                onChange={(e) => onSort(e.target.value as SortOrder)}
                aria-label="Sort listings"
                className="h-11 min-h-[44px] w-full min-w-[44px] max-w-[150px] rounded-full pl-8 pr-3 text-[12px] font-bold bg-white text-[#0F6B73] border border-[#EADFCF] shadow-sm appearance-none cursor-pointer focus:outline-none truncate"
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => setThemeMode(isDark ? 'light' : 'dark')}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-white border border-[#EADFCF] shadow-sm flex items-center justify-center text-[#0F6B73]"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </motion.button>
        </div>
      </div>
    </div>
  )
}
