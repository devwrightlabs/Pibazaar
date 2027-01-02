import { useEffect, useMemo, useState } from 'react'
import { useSearch, useLocation, Link } from 'wouter'
import { motion } from 'framer-motion'
import { Search, X, ArrowUpDown, Bookmark, SlidersHorizontal } from 'lucide-react'

import { useListings } from '@/lib/api/hooks'
import type { ListingQuery, ListingCondition } from '@/lib/api/types'
import ProductCard from '@/components/marketplace/ProductCard'
import ProductCardSkeleton from '@/components/marketplace/ProductCardSkeleton'
import CategoryNav from '@/components/marketplace/CategoryNav'
import { FeedEmptyState, FeedErrorState } from '@/components/marketplace/FeedStates'
import ShowcaseBanner, { listingsAreShowcase } from '@/components/marketplace/ShowcaseBanner'
import ErrorBoundary from '@/components/ErrorBoundary'
import SiteFooter from '@/components/SiteFooter'
import { useStore } from '@/store/useStore'

const CONDITIONS: { label: string; value: '' | ListingCondition }[] = [
  { label: 'Any condition', value: '' },
  { label: 'New', value: 'new' },
  { label: 'Like New', value: 'like_new' },
  { label: 'Good', value: 'good' },
  { label: 'Fair', value: 'fair' },
]

const SORTS: { label: string; value: NonNullable<ListingQuery['sort']> }[] = [
  { label: 'Most recent', value: 'recent' },
  { label: 'Price: low to high', value: 'price_asc' },
  { label: 'Price: high to low', value: 'price_desc' },
]

const SKELETON_COUNT = 6

function BrowseContent() {
  const searchString = useSearch()
  const [, navigate] = useLocation()
  const isAuthenticated = useStore((s) => s.isAuthenticated)

  const initialParams = useMemo(
    () => new URLSearchParams(searchString),
    [searchString],
  )

  const [searchInput, setSearchInput] = useState(initialParams.get('q') ?? '')
  const [debouncedQuery, setDebouncedQuery] = useState(searchInput)
  const [category, setCategory] = useState(initialParams.get('category') ?? 'All')
  const [condition, setCondition] = useState<'' | ListingCondition>('')
  const [sort, setSort] = useState<NonNullable<ListingQuery['sort']>>('recent')

  // Debounce the search box (~250ms) so filtering feels instant.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput), 250)
    return () => clearTimeout(t)
  }, [searchInput])

  // Keep the URL query string in sync with q/category.
  useEffect(() => {
    const params = new URLSearchParams()
    if (debouncedQuery) params.set('q', debouncedQuery)
    if (category !== 'All') params.set('category', category)
    const qs = params.toString()
    navigate(`/browse${qs ? `?${qs}` : ''}`, { replace: true })
  }, [debouncedQuery, category, navigate])

  const query: ListingQuery = {
    q: debouncedQuery || undefined,
    category: category === 'All' ? undefined : category,
    condition: condition || undefined,
    sort,
    limit: 50,
    offset: 0,
  }

  const { data, isLoading, isFetching, isError, error, refetch } = useListings(query)
  const listings = data?.listings ?? []
  const filtered = Boolean(debouncedQuery) || category !== 'All' || Boolean(condition)
  const activeFilterCount =
    (debouncedQuery ? 1 : 0) + (category !== 'All' ? 1 : 0) + (condition ? 1 : 0)

  const clearAll = () => {
    setSearchInput('')
    setDebouncedQuery('')
    setCategory('All')
    setCondition('')
    setSort('recent')
  }

  return (
    <main className="min-h-screen bg-background" style={{ paddingBottom: "calc(140px + env(safe-area-inset-bottom))" }}>
      <div className="px-4 pt-4">
        <div className="flex items-end justify-between gap-3 mb-4">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#9A4A26]">Marketplace</p>
            <h1 className="text-[26px] leading-[32px] font-bold font-heading tracking-tight text-[#182026]">
              Search &amp; discover
            </h1>
          </div>
          {isAuthenticated && (
            <Link
              href="/saved-searches"
              className="inline-flex items-center gap-1.5 h-11 min-h-[44px] px-3 rounded-full bg-white border border-[#EADFCF] shadow-sm text-[12px] font-bold text-[#0F6B73] active:scale-95 transition"
            >
              <Bookmark className="w-3.5 h-3.5" />
              Saved
            </Link>
          )}
        </div>

        {/* Search */}
        <div className="pb-search mb-3">
          <Search className="w-[18px] h-[18px] text-[#5F6A73] shrink-0" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search listings, brands, categories…"
            aria-label="Search listings"
            className="flex-1 self-stretch min-h-[44px] bg-transparent text-[15px] text-[#182026] placeholder:text-[#5A6570] focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73] min-w-0"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full flex items-center justify-center active:scale-90 transition"
            >
              <span className="w-7 h-7 rounded-full bg-[#F3EBDD] text-[#5F6A73] flex items-center justify-center">
                <X className="w-3.5 h-3.5" />
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Category chips */}
      <div className="px-4 mb-3">
        <CategoryNav activeCategory={category} onSelect={setCategory} />
      </div>

      {/* Condition chips — own row, horizontally scrollable, never overlaps sort */}
      <div className="px-4 mb-2">
        <div
          className="flex gap-2 overflow-x-auto scrollbar-hide w-full min-w-0"
          role="group"
          aria-label="Filter by condition"
          data-testid="browse-condition-chips"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#5F6A73] shrink-0 self-center" aria-hidden="true" />
          {CONDITIONS.map((c) => {
            const isActive = condition === c.value
            return (
              <motion.button
                key={c.label}
                whileTap={{ scale: 0.95 }}
                onClick={() => setCondition(c.value)}
                aria-pressed={isActive}
                className="pb-chip !h-11 !min-h-[44px] !text-[12px]"
              >
                {c.label}
              </motion.button>
            )
          })}
        </div>
      </div>

      {/* Active filter count + 1-tap reset, beside sort. Wraps on narrow phones. */}
      <div className="px-4 flex flex-wrap items-center justify-between gap-2 mb-4" data-testid="browse-filter-bar">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {activeFilterCount > 0 && (
            <>
              <span
                data-testid="browse-active-filter-count"
                role="status"
                aria-live="polite"
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-full bg-[#0F6B73] text-white text-[13px] font-bold whitespace-nowrap"
              >
                {activeFilterCount} {activeFilterCount === 1 ? 'filter' : 'filters'}
              </span>
              <button
                type="button"
                onClick={clearAll}
                data-testid="browse-reset-filters"
                aria-label="Reset filters"
                className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-3 rounded-full bg-white border border-[#EADFCF] shadow-sm text-[13px] font-bold text-[#9A4A26] active:scale-[0.97] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                Reset filters
              </button>
            </>
          )}
        </div>
        <label className="relative inline-flex items-center shrink-0 ml-auto" data-testid="browse-sort">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#0F6B73] absolute left-3 pointer-events-none" />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as NonNullable<ListingQuery['sort']>)}
            className="h-11 min-h-[44px] max-w-[140px] rounded-full pl-8 pr-2 text-[12px] font-bold bg-white text-[#0F6B73] border border-[#EADFCF] shadow-sm appearance-none cursor-pointer focus:outline-none truncate"
            aria-label="Sort listings"
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ShowcaseBanner active={listingsAreShowcase(data) && listings.length > 0} />

      {/* Results header */}
      {!isLoading && !isError && listings.length > 0 && (
        <div className="px-4 flex items-center justify-between mb-3">
          <p className="text-[13px] font-semibold text-[#5F6A73]">
            <span className="text-[#182026] font-bold">{data?.total ?? listings.length}</span>{' '}
            {(data?.total ?? listings.length) === 1 ? 'listing' : 'listings'}
            {category !== 'All' ? ` in ${category}` : ''}
          </p>
          {isFetching && <span className="text-[12px] font-semibold text-[#0F6B73]">Updating…</span>}
        </div>
      )}

      {/* Results */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 px-4" aria-busy="true" aria-label="Loading listings">
          {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      ) : isError ? (
        <FeedErrorState headingLevel="h2" message={error instanceof Error ? error.message : undefined} onRetry={() => void refetch()} />
      ) : listings.length === 0 ? (
        <FeedEmptyState headingLevel="h2" filtered={filtered} query={debouncedQuery || undefined} onClear={filtered ? clearAll : undefined} />
      ) : (
        <motion.div
          key={`${category}-${condition}-${sort}-${debouncedQuery}`}
          initial={{ opacity: 0.4 }}
          animate={{ opacity: isFetching ? 0.7 : 1 }}
          transition={{ duration: 0.2 }}
          className="grid grid-cols-2 gap-3 px-4"
        >
          {listings.map((listing, i) => (
            <ProductCard key={listing.id} item={listing} layout="grid" index={i} headingLevel="h2" />
          ))}
        </motion.div>
      )}

      <SiteFooter />
    </main>
  )
}

export default function BrowsePage() {
  return (
    <ErrorBoundary>
      <BrowseContent />
    </ErrorBoundary>
  )
}
