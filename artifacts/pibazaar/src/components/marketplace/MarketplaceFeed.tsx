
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

const SKELETON_COUNT = 6

interface MarketplaceFeedProps {
  initialListings?: RecommendedListing[]
}

function FeedContent({ initialListings = [] }: MarketplaceFeedProps) {
  const {
    listings,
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
        <ControlBar
          searchQuery={searchQuery}
          onSearch={setQ}
          sortOrder={sortOrder}
          onSort={setSort}
        />

        {/* Category navigation */}
        {viewMode !== 'swipe' && (
          <div className="mt-3 mb-4 pl-4">
            <CategoryNav activeCategory={activeCategory} onSelect={setCategory} />
          </div>
        )}

        {/* Initial loading state */}
        {loading && listings.length === 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 px-4">
            {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
              <div
                key={i}
                className="rounded-2xl overflow-hidden"
                style={{ backgroundColor: 'var(--color-card-bg)', border: '1px solid var(--color-border)' }}
              >
                <div className="skeleton-shimmer w-full aspect-square" />
                <div className="p-3 space-y-2">
                  <div className="skeleton-shimmer h-3 rounded w-4/5" />
                  <div className="skeleton-shimmer h-3 rounded w-3/5" />
                  <div className="skeleton-shimmer h-4 rounded w-2/5" />
                </div>
                <div className="flex gap-2 px-3 pb-3">
                  <div className="skeleton-shimmer h-8 rounded-lg flex-1" />
                  <div className="skeleton-shimmer h-8 rounded-lg flex-1" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error state */}
        {error && listings.length === 0 && (
          <div className="mx-4 flex flex-col items-center justify-center rounded-2xl px-4 py-16 text-center" style={{ backgroundColor: 'var(--color-card-bg)' }}>
            <p className="mb-2 font-semibold" style={{ color: 'var(--color-text)' }}>
              Listings did not load
            </p>
            <p className="mb-4 text-sm" style={{ color: 'var(--color-subtext)' }}>
              The marketplace is still here. Try again in a moment.
            </p>
            <button
              onClick={retry}
              className="rounded-full px-6 py-3 text-sm font-semibold"
              style={{ backgroundColor: 'var(--color-gold)', color: '#FFF8F2' }}
            >
              Try again
            </button>
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && listings.length === 0 && (
          <div className="mx-4 flex flex-col items-center justify-center rounded-2xl px-4 py-16 text-center" style={{ backgroundColor: 'var(--color-card-bg)' }}>
            <p className="mb-2 font-semibold" style={{ color: 'var(--color-text)' }}>
              {searchQuery ? 'No results found' : 'Be the first to list in your area'}
            </p>
            <p className="mb-4 text-sm" style={{ color: 'var(--color-subtext)' }}>
              {searchQuery
                ? `No listings match "${searchQuery}". Try different keywords.`
                : 'Neighbors have not posted here yet. A photo and a Pi price is enough to start.'}
            </p>
            <a
              href="/create"
              className="rounded-full px-6 py-3 text-sm font-semibold"
              style={{ backgroundColor: 'var(--color-gold)', color: '#FFF8F2' }}
            >
              List an item
            </a>
          </div>
        )}

        {/* Feed — routed by viewMode */}
        {listings.length > 0 && viewMode === 'grid' && (
          <GridFeed listings={listings} loadingMore={loadingMore} />
        )}
        {listings.length > 0 && viewMode === 'list' && (
          <ListFeed listings={listings} loadingMore={loadingMore} />
        )}
        {listings.length > 0 && viewMode === 'swipe' && (
          <SwipeFeed listings={listings} />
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

export default function MarketplaceFeed({ initialListings = [] }: MarketplaceFeedProps) {
  return (
    <ErrorBoundary>
      <FeedContent initialListings={initialListings} />
    </ErrorBoundary>
  )
}
