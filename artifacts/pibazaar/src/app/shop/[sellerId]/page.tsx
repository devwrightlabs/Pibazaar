/**
 * Public seller storefront — /shop/:sellerId
 * Gives Pro Storefront sellers a real, shareable public shop page.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'wouter'
import { BadgeCheck, Check, ImageOff, Search, Share2, Sparkles, Store, X } from 'lucide-react'
import { ApiError, listingsApi, usersApi } from '@/lib/api/client'
import type { Listing, ListingsPage, PublicUser } from '@/lib/api/types'
import { PhoneScreen, EmptyStateCard, ErrorStateCard, SkeletonList, VerifiedPioneerPill } from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'
import { MARKETPLACE_CATEGORIES } from '@/lib/categories'
import {
  buildShopSellerHeader,
  isValidSellerId,
  selectActiveSellerListings,
  sellerHasProStorefront,
  shareShopLink,
  shopShareUrl,
  type ShopSellerHeader,
} from '@/lib/sellerShop'
import {
  SHOP_SEARCH_MAX,
  SHOP_SORT_OPTIONS,
  sortSellerListings,
  filterAndSortSellerListings,
  findNewSinceLastVisit,
  isShopSort,
  readShopSeen,
  writeShopSeen,
  type ShopSort,
} from '@/lib/shopBrowse'

type LoadState =
  | { status: 'loading' }
  | { status: 'invalid' }
  | { status: 'error' }
  | {
      status: 'ready'
      listings: Listing[]
      seller: ShopSellerHeader
      sellerFound: boolean
      /** Total active listings this seller has, from the server count. */
      total: number
      /** Raw rows fetched so far (before client-side filtering). */
      fetched: number
      /** Every category used by this shop's active listings, from the server. */
      categories: string[]
    }

const SHOP_PAGE_SIZE = 100

function serverCategories(res: ListingsPage): string[] {
  return Array.isArray(res.categories) ? res.categories.filter((c) => typeof c === 'string' && c.trim() !== '') : []
}

async function loadShop(sellerId: string): Promise<LoadState> {
  let listings: Listing[] = []
  let total = 0
  let fetched = 0
  let categories: string[] = []
  try {
    const res = await listingsApi.list({ sellerId, limit: SHOP_PAGE_SIZE, sort: 'recent' })
    listings = selectActiveSellerListings(res.listings, sellerId)
    fetched = res.listings?.length ?? 0
    total = Math.max(Number(res.total) || 0, listings.length)
    categories = serverCategories(res)
  } catch {
    return { status: 'error' }
  }

  let profile: PublicUser | null = null
  try {
    profile = (await usersApi.get(sellerId)).user ?? null
  } catch (err) {
    // A database outage is retryable; do not present it as a missing seller.
    if (err instanceof ApiError && err.status === 503) return { status: 'error' }
    profile = null
  }

  let detailSeller: PublicUser | null = null
  if (!profile && listings.length > 0) {
    try {
      detailSeller = (await listingsApi.get(listings[0].id)).seller ?? null
    } catch {
      detailSeller = null
    }
  }

  return {
    status: 'ready',
    listings,
    seller: buildShopSellerHeader(sellerId, profile, detailSeller, listings),
    sellerFound: Boolean(profile || detailSeller || listings.length > 0),
    total,
    fetched,
    categories,
  }
}

function serverSort(sort: ShopSort): 'recent' | 'price_asc' | 'price_desc' | 'title' {
  return sort
}

const ALL_CATEGORIES = 'All'

function inCategory(listings: Listing[], category: string): Listing[] {
  return category === ALL_CATEGORIES ? listings : listings.filter((l) => l.category === category)
}

export function ShareShopButton({
  sellerId,
  username,
  listingCount,
  label = 'Share Shop Link',
  className = '',
}: {
  sellerId: string
  username: string
  listingCount: number
  label?: string
  className?: string
}) {
  const [feedback, setFeedback] = useState<string | null>(null)
  const [manualUrl, setManualUrl] = useState<string | null>(null)

  async function handleShare() {
    const outcome = await shareShopLink(sellerId, username, listingCount)
    if (outcome === 'cancelled') return
    if (outcome === 'failed') {
      setManualUrl(shopShareUrl(sellerId))
      setFeedback('Copy the shop link below.')
      return
    }
    setManualUrl(null)
    setFeedback(outcome === 'shared' ? 'Shared' : 'Link copied')
    window.setTimeout(() => setFeedback(null), 2400)
  }

  return (
    <div className={'flex flex-col gap-2 ' + className}>
      <button
        type="button"
        onClick={() => void handleShare()}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F6B73] px-4 text-[14px] font-bold text-white active:scale-[0.98] transition-transform"
        data-testid="share-shop-link"
      >
        {feedback === 'Shared' || feedback === 'Link copied' ? (
          <Check className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Share2 className="w-4 h-4" aria-hidden="true" />
        )}
        {feedback && feedback !== 'Copy the shop link below.' ? feedback : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {feedback ?? ''}
      </span>
      {manualUrl && (
        <input
          readOnly
          value={manualUrl}
          aria-label="Shop link"
          onFocus={(e) => e.currentTarget.select()}
          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-white px-3 text-[13px] text-[#182026]"
        />
      )}
    </div>
  )
}

function ShopListingTile({ listing, isNew = false }: { listing: Listing; isNew?: boolean }) {
  const image = listing.images?.[0]
  return (
    <Link
      href={'/products/' + listing.id}
      className="flex flex-col overflow-hidden rounded-2xl border border-[#E2D7C5] bg-white active:scale-[0.99] transition-transform"
      data-testid="shop-listing"
    >
      <div className="relative aspect-square w-full overflow-hidden bg-[#F5EDE0]">
        {image ? (
          <img src={image} alt={listing.title} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[#8A8178]">
            <ImageOff className="h-6 w-6" aria-hidden="true" />
          </div>
        )}
        {isNew && (
          <span className="absolute right-2 top-2 rounded-full bg-[#1D6F42] px-2 py-0.5 text-[12px] font-bold text-white" data-testid="shop-new-badge">
            New
          </span>
        )}
        {listing.isBoosted && (
          <span className="absolute left-2 top-2 rounded-full bg-[#C8643B] px-2 py-0.5 text-[12px] font-bold text-white">
            Boosted
          </span>
        )}
      </div>
      <div className="flex flex-col gap-0.5 p-2.5">
        <h3 className="line-clamp-2 text-[13px] font-semibold leading-tight text-[#182026]">{listing.title}</h3>
        <p className="text-[15px] font-bold text-[#0F6B73]">{formatPi(listing.priceInPi)} Pi</p>
      </div>
    </Link>
  )
}

export default function SellerShopPage() {
  const params = useParams<{ sellerId: string }>()
  const sellerId = decodeURIComponent(params.sellerId ?? '')
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ShopSort>('recent')
  const [newIds, setNewIds] = useState<string[]>([])
  const seenRecordedFor = useRef<string | null>(null)
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [category, setCategory] = useState<string>(ALL_CATEGORIES)
  const [serverMatches, setServerMatches] = useState<{ key: string; listings: Listing[]; total: number; fetched: number } | null>(null)
  const [serverSearchState, setServerSearchState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 300)
    return () => window.clearTimeout(t)
  }, [query])

  useEffect(() => {
    let cancelled = false
    if (!isValidSellerId(sellerId)) {
      setState({ status: 'invalid' })
      return
    }
    setState({ status: 'loading' })
    void loadShop(sellerId).then((next) => {
      if (!cancelled) setState(next)
    })
    return () => {
      cancelled = true
    }
  }, [sellerId, attempt])

  // Standout: mark listings added since this visitor's previous visit to this shop.
  useEffect(() => {
    if (state.status !== 'ready' || !state.sellerFound) return
    if (seenRecordedFor.current === sellerId) return
    seenRecordedFor.current = sellerId
    const ids = state.listings.map((l) => l.id)
    setNewIds(findNewSinceLastVisit(state.listings, readShopSeen(sellerId)))
    writeShopSeen(sellerId, ids)
  }, [state, sellerId])

  const shopTotal = state.status === 'ready' ? state.total : 0
  const shopFetched = state.status === 'ready' ? state.fetched : 0
  const isLargeShop = shopTotal > shopFetched

  // Large shops browse on the server whenever the view depends on listings beyond
  // the first page: a search, a category filter, or A to Z (which must order the
  // whole shop, not just the loaded page).
  const serverBrowse = isLargeShop && (Boolean(debouncedQuery) || category !== ALL_CATEGORIES || sort === 'title')
  const browseKey = [debouncedQuery, category, sort].join('\u0000')
  // Read after an awaited Load more so a response for an older view is dropped.
  const browseKeyRef = useRef(browseKey)
  browseKeyRef.current = browseKey
  const sellerIdRef = useRef(sellerId)
  sellerIdRef.current = sellerId

  useEffect(() => {
    if (!serverBrowse) {
      setServerMatches(null)
      setServerSearchState('idle')
      return
    }
    let cancelled = false
    setServerSearchState('loading')
    listingsApi
      .list({
        sellerId,
        q: debouncedQuery || undefined,
        category: category !== ALL_CATEGORIES ? category : undefined,
        limit: SHOP_PAGE_SIZE,
        offset: 0,
        sort: serverSort(sort),
      })
      .then((res) => {
        if (cancelled) return
        const rows = inCategory(selectActiveSellerListings(res.listings, sellerId), category)
        setServerMatches({ key: browseKey, listings: rows, total: Math.max(Number(res.total) || 0, rows.length), fetched: res.listings?.length ?? 0 })
        setServerSearchState('idle')
      })
      .catch(() => {
        if (!cancelled) setServerSearchState('error')
      })
    return () => {
      cancelled = true
    }
  }, [serverBrowse, browseKey, debouncedQuery, category, sort, sellerId])

  async function loadMore() {
    if (state.status !== 'ready' || loadingMore) return
    const requestKey = browseKey
    const requestSeller = sellerId
    const stillCurrent = () => browseKeyRef.current === requestKey && sellerIdRef.current === requestSeller
    setLoadingMore(true)
    setLoadMoreError(false)
    try {
      const useServer = serverBrowse && serverMatches !== null && serverMatches.key === browseKey
      const offset = useServer ? serverMatches!.fetched : state.fetched
      const res = await listingsApi.list({
        sellerId,
        q: useServer ? debouncedQuery || undefined : undefined,
        category: useServer && category !== ALL_CATEGORIES ? category : undefined,
        limit: SHOP_PAGE_SIZE,
        offset,
        sort: serverSort(sort),
      })
      // The category, search, or sort changed while this page was loading:
      // it belongs to the previous view, so do not append it.
      if (!stillCurrent()) return
      const rows = inCategory(selectActiveSellerListings(res.listings, sellerId), useServer ? category : ALL_CATEGORIES)
      const rawCount = res.listings?.length ?? 0
      const pageCategories = serverCategories(res)
      if (pageCategories.length > 0) {
        setState((prev) => {
          if (prev.status !== 'ready') return prev
          const merged = Array.from(new Set([...prev.categories, ...pageCategories]))
          return merged.length === prev.categories.length ? prev : { ...prev, categories: merged }
        })
      }
      if (useServer) {
        setServerMatches((prev) => {
          if (!prev) return prev
          const seen = new Set(prev.listings.map((l) => l.id))
          return { ...prev, listings: [...prev.listings, ...rows.filter((l) => !seen.has(l.id))], fetched: prev.fetched + rawCount }
        })
      } else {
        setState((prev) => {
          if (prev.status !== 'ready') return prev
          const seen = new Set(prev.listings.map((l) => l.id))
          return { ...prev, listings: [...prev.listings, ...rows.filter((l) => !seen.has(l.id))], fetched: prev.fetched + rawCount }
        })
      }
      if (rawCount === 0) {
        // Nothing more to fetch; stop offering Load more.
        if (useServer) setServerMatches((prev) => (prev ? { ...prev, total: prev.fetched } : prev))
        else setState((prev) => (prev.status === 'ready' ? { ...prev, total: prev.fetched } : prev))
      }
    } catch {
      if (stillCurrent()) setLoadMoreError(true)
    } finally {
      setLoadingMore(false)
    }
  }

  if (state.status === 'loading') {
    return (
      <PhoneScreen title="Seller Shop" backHref="/marketplace">
        <SkeletonList rows={3} />
      </PhoneScreen>
    )
  }

  if (state.status === 'error') {
    return (
      <PhoneScreen title="Seller Shop" backHref="/marketplace">
        <ErrorStateCard
          title="Couldn't load this shop"
          description="Check your connection and try again."
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </PhoneScreen>
    )
  }

  if (state.status === 'invalid' || (state.status === 'ready' && !state.sellerFound)) {
    return (
      <PhoneScreen title="Seller Shop" backHref="/marketplace">
        <EmptyStateCard
          icon={<Store className="h-7 w-7" aria-hidden="true" />}
          title="Seller not found"
          description="This seller shop link is invalid or the seller is no longer on BazaarNet."
        />
        <Link
          href="/marketplace"
          className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#0F6B73] px-4 text-[14px] font-bold text-white"
        >
          Browse the marketplace
        </Link>
      </PhoneScreen>
    )
  }

  const { listings, seller } = state
  const pro = sellerHasProStorefront(listings)
  const usingServerSearch = serverBrowse && serverMatches !== null && serverMatches.key === browseKey
  const visibleListings = usingServerSearch
    ? sortSellerListings(serverMatches!.listings, sort)
    : inCategory(filterAndSortSellerListings(listings, query, sort), category)
  // Keep offering the next page even when nothing loaded so far matches, so a
  // match further down a large shop can still be reached.
  const hasMore = usingServerSearch
    ? serverMatches!.fetched < serverMatches!.total
    : state.fetched < state.total
  const categoryOptions = Array.from(new Set<string>([...MARKETPLACE_CATEGORIES, ...state.categories, ...listings.map((l) => l.category).filter(Boolean), category]))
  const filtering = Boolean(query.trim()) || category !== ALL_CATEGORIES
  const shownTotal = isLargeShop ? state.total : listings.length
  const newSet = new Set(newIds)

  return (
    <PhoneScreen title="Seller Shop" backHref="/marketplace">
      <section
        className="rounded-3xl border border-[#E2D7C5] bg-white p-4 space-y-3"
        aria-label={'Shop of @' + seller.username}
        data-testid="shop-header"
      >
        <div className="flex items-start gap-3">
          {seller.avatarUrl ? (
            <img src={seller.avatarUrl} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />
          ) : (
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[20px] font-bold text-white"
              style={{ background: 'linear-gradient(160deg, #17808A 0%, #0B555C 100%)' }}
              aria-hidden="true"
            >
              {seller.username.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="truncate text-[18px] font-bold font-heading text-[#182026]">@{seller.username}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {pro && (
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-[#0F6B73] px-2 py-0.5 text-[12px] font-bold uppercase tracking-wide text-white"
                  data-testid="pro-storefront-badge"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Pro Storefront
                </span>
              )}
              <VerifiedPioneerPill
                isVerified={seller.isVerified || seller.isKycVerified}
                trustScore={seller.trustScore}
                reviewCount={0}
              />
            </div>
            {seller.totalSales > 0 && (
              <p className="text-[12px] text-[#5F6A73]">{seller.totalSales} completed sales</p>
            )}
          </div>
        </div>
        {seller.bio && <p className="text-[14px] leading-[20px] text-[#3F4A52] whitespace-pre-line">{seller.bio}</p>}
        <ShareShopButton sellerId={sellerId} username={seller.username} listingCount={listings.length} />
      </section>

      <section className="mt-4 space-y-3" aria-labelledby="shop-listings-heading">
        <div className="flex items-center justify-between px-0.5">
          <h2 id="shop-listings-heading" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-[#182026]">
            <Store className="h-4 w-4 text-[#0F6B73]" aria-hidden="true" />
            Active listings ({filtering ? visibleListings.length + ' of ' + shownTotal : shownTotal})
          </h2>
          {pro && (
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0F6B73]">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Pro seller
            </span>
          )}
        </div>
        {listings.length > 0 && (
          <div className="space-y-2" data-testid="shop-browse-controls">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8178]" aria-hidden="true" />
              <input
                type="search"
                value={query}
                maxLength={SHOP_SEARCH_MAX}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={'Search this shop'}
                aria-label="Search this seller's listings"
                data-testid="shop-search"
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-white pl-9 pr-12 text-[14px] text-[#182026]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear shop search"
                  className="absolute right-0 top-0 inline-flex h-full min-h-[44px] min-w-[44px] items-center justify-center text-[#5F6A73]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <label htmlFor="shop-category" className="sr-only">Filter this shop by category</label>
            <select
              id="shop-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              data-testid="shop-category"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-white px-3 text-[14px] font-semibold text-[#182026]"
            >
              {categoryOptions.map((c) => (
                <option key={c} value={c}>{c === ALL_CATEGORIES ? 'All categories' : c}</option>
              ))}
            </select>
            <label htmlFor="shop-sort" className="sr-only">Sort this shop</label>
            <select
              id="shop-sort"
              value={sort}
              onChange={(e) => {
                if (isShopSort(e.target.value)) setSort(e.target.value)
              }}
              data-testid="shop-sort"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-white px-3 text-[14px] font-semibold text-[#182026]"
            >
              {SHOP_SORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </select>
            {newIds.length > 0 && (
              <p className="text-[12px] font-semibold text-[#1D6F42]" role="status" data-testid="shop-new-since">
                {newIds.length} new listing{newIds.length === 1 ? '' : 's'} since your last visit.
              </p>
            )}
          </div>
        )}

        {listings.length === 0 ? (
          <EmptyStateCard
            icon={<Store className="h-7 w-7" aria-hidden="true" />}
            title="No active listings right now"
            description={'@' + seller.username + ' has nothing listed at the moment. Check back soon or browse similar items.'}
          />
        ) : visibleListings.length === 0 ? (
          <div data-testid="shop-no-matches">
            <EmptyStateCard
              icon={<Search className="h-7 w-7" aria-hidden="true" />}
              title={query.trim() ? 'No listings match your search' : 'No listings in this category'}
              description={
                (hasMore
                  ? 'Nothing loaded so far matches. Load more listings to keep looking'
                  : query.trim()
                    ? 'Nothing in this shop matches "' + query.trim() + '". Try a shorter word or clear the search'
                    : 'Nothing in this shop is listed under ' + category) + (hasMore ? ', or change the search or category.' : '.')
              }
            />
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setCategory(ALL_CATEGORIES)
              }}
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E2D7C5] bg-white px-4 text-[14px] font-bold text-[#0F6B73]"
            >
              {query.trim() ? 'Clear search' : 'Show all categories'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {visibleListings.map((listing) => (
              <ShopListingTile key={listing.id} listing={listing} isNew={newSet.has(listing.id)} />
            ))}
          </div>
        )}
        {isLargeShop && serverSearchState === 'loading' && (
          <p className="text-[12px] font-semibold text-[#5F6A73]" role="status" data-testid="shop-search-loading">
            {debouncedQuery ? 'Searching' : 'Loading'} all {state.total} listings in this shop…
          </p>
        )}
        {isLargeShop && serverSearchState === 'error' && (
          <p className="rounded-xl border border-[#F1C9BE] bg-[#FFF4F0] p-3 text-[12px] font-semibold text-[#8A3A22]" role="alert">
            Couldn't search the whole shop. Showing matches from the listings loaded so far.
          </p>
        )}
        {hasMore && (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            data-testid="shop-load-more"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E2D7C5] bg-white px-4 text-[14px] font-bold text-[#0F6B73] disabled:opacity-60"
          >
            {loadingMore ? 'Loading more…' : 'Load more listings'}
          </button>
        )}
        {loadMoreError && (
          <p className="text-[12px] font-semibold text-[#8A3A22]" role="alert">
            Couldn't load more listings. Check your connection and tap Load more listings again.
          </p>
        )}
        {isLargeShop && !filtering && (
          <p className="text-center text-[12px] text-[#5F6A73]" data-testid="shop-page-count">
            Showing {listings.length} of {state.total} listings.
          </p>
        )}
        {listings.length === 0 && (
          <Link
            href="/marketplace"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E2D7C5] bg-white px-4 text-[14px] font-bold text-[#0F6B73]"
          >
            Browse the marketplace
          </Link>
        )}
      </section>
    </PhoneScreen>
  )
}
