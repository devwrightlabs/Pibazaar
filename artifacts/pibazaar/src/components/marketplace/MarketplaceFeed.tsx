
import { useCallback } from 'react'
import ErrorBoundary from '@/components/ErrorBoundary'
import { useMarketplace, type RecommendedListing } from '@/hooks/useMarketplace'
import { useUIStore } from '@/store/useUIStore'
import CategoryNav from './CategoryNav'
import ControlBar from './ControlBar'
import GridFeed from './GridFeed'
import ListFeed from './ListFeed'
import SwipeFeed from './SwipeFeed'
import PullToRefresh from './PullToRefresh'
import ProductCardSkeleton from './ProductCardSkeleton'
import { FeedEmptyState, FeedErrorState } from './FeedStates'
import ShowcaseBanner, { listingsAreShowcase } from './ShowcaseBanner'
import QuickFilterChips from './QuickFilterChips'

const SKELETON_COUNT = 6

type ListingHeadingLevel = 'h2' | 'h3'

interface MarketplaceFeedProps {
  initialListings?: RecommendedListing[]
  /** Heading level for listing titles / feed states so each route keeps a gap-free outline. */
  headingLevel?: ListingHeadingLevel
}

function FeedContent({ initialListings = [], headingLevel = 'h3' }: MarketplaceFeedProps) {
  const {
    listings,
    showcaseFallback,
    loading,
    loadingMore,
    error,
    hasMore,
    activeCategory,
    setCategory,
    searchQuery,
    setQ,
    sortOrder,
    setSort,
    total,
    priceBand,
    setPriceBand,
    condition,
    setCondition,
    clearQuickFilters,
    sentinelRef,
    retry,
    refresh,
  } = useMarketplace(initialListings)

  const viewMode = useUIStore((s) => s.viewMode)

  const handleRefresh = useCallback(async () => {
    await refresh()
  }, [refresh])

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <div>
        {/* Category navigation — placed above the showcase notice and feed so every
            chip sits fully above the fixed bottom nav on first paint (390x844 & 375x812). */}
        {viewMode !== 'swipe' && (
          <div className="px-4 mt-2 mb-1 bn-home-cats" data-testid="category-nav">
            <CategoryNav activeCategory={activeCategory} onSelect={setCategory} />
          </div>
        )}

        {/* Compact showcase notice sits above the search/sort controls so it and the
            category chips both clear the fixed bottom nav on first paint. */}
        <ShowcaseBanner active={Boolean(showcaseFallback) && listings.length > 0} />

        <ControlBar
          searchQuery={searchQuery}
          onSearch={setQ}
          sortOrder={sortOrder}
          onSort={setSort}
        />

        {/* Quick Pi price-range + condition chips with a live match count. Placed
            below the search/sort controls so "Search listings" still clears the
            fixed bottom nav on first paint (390x844). */}
        {viewMode !== 'swipe' && (
          <QuickFilterChips
            priceBand={priceBand}
            onPriceBand={setPriceBand}
            condition={condition}
            onCondition={setCondition}
            onClear={() => {
              setQ('')
              setCategory('All')
              setSort('recent')
              clearQuickFilters()
            }}
            matchCount={total}
            loading={loading || loadingMore}
            activeFilterCount={
              (searchQuery ? 1 : 0) +
              (activeCategory !== 'All' ? 1 : 0) +
              (priceBand !== 'any' ? 1 : 0) +
              (condition !== null ? 1 : 0)
            }
          />
        )}

        {/* Initial loading state — layout-matching shimmer skeletons */}
        {loading && listings.length === 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 px-4" aria-busy="true" aria-label="Loading listings">
            {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Error state */}
        {error && listings.length === 0 && <FeedErrorState headingLevel={headingLevel} message={error} onRetry={retry} />}

        {/* Empty state */}
        {!loading && !error && listings.length === 0 && (
          <FeedEmptyState
            headingLevel={headingLevel}
            filtered={Boolean(searchQuery) || activeCategory !== 'All' || priceBand !== 'any' || condition !== null}
            query={searchQuery || undefined}
            onClear={() => {
              setQ('')
              setCategory('All')
              clearQuickFilters()
            }}
          />
        )}

        {/* Feed — routed by viewMode */}
        {listings.length > 0 && viewMode === 'grid' && (
          <GridFeed listings={listings} loadingMore={loadingMore} headingLevel={headingLevel} />
        )}
        {listings.length > 0 && viewMode === 'list' && (
          <ListFeed listings={listings} loadingMore={loadingMore} headingLevel={headingLevel} />
        )}
        {listings.length > 0 && viewMode === 'swipe' && (
          <SwipeFeed listings={listings} headingLevel={headingLevel} />
        )}

        {/* Sentinel element for IntersectionObserver (infinite scroll) */}
        {hasMore && viewMode !== 'swipe' && (
          <div ref={sentinelRef} className="h-4 mt-4" aria-hidden="true" />
        )}
        {hasMore && viewMode === 'swipe' && (
          <div ref={sentinelRef} className="h-1" aria-hidden="true" />
        )}

        {/* End of results (grid/list only — swipe has its own end card) */}
        {!hasMore && listings.length > 0 && viewMode !== 'swipe' && (
          <p className="text-center text-sm py-8 text-text-sub">
            You&apos;ve seen all listings in this area.
          </p>
        )}
      </div>
    </PullToRefresh>
  )
}

export default function MarketplaceFeed({ initialListings = [], headingLevel = 'h3' }: MarketplaceFeedProps) {
  return (
    <ErrorBoundary>
      <FeedContent initialListings={initialListings} headingLevel={headingLevel} />
    </ErrorBoundary>
  )
}
