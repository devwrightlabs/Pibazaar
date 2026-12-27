/**
 * Public seller storefront — /shop/:sellerId
 * Gives Pro Storefront sellers a real, shareable public shop page.
 */

import { useEffect, useState } from 'react'
import { Link, useParams } from 'wouter'
import { BadgeCheck, Check, ImageOff, Share2, Sparkles, Store } from 'lucide-react'
import { listingsApi, usersApi } from '@/lib/api/client'
import type { Listing, PublicUser } from '@/lib/api/types'
import { PhoneScreen, EmptyStateCard, ErrorStateCard, SkeletonList, VerifiedPioneerPill } from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'
import {
  buildShopSellerHeader,
  isValidSellerId,
  selectActiveSellerListings,
  sellerHasProStorefront,
  shareShopLink,
  shopShareUrl,
  type ShopSellerHeader,
} from '@/lib/sellerShop'

type LoadState =
  | { status: 'loading' }
  | { status: 'invalid' }
  | { status: 'error' }
  | { status: 'ready'; listings: Listing[]; seller: ShopSellerHeader; sellerFound: boolean }

async function loadShop(sellerId: string): Promise<LoadState> {
  let listings: Listing[] = []
  try {
    const res = await listingsApi.list({ sellerId, limit: 100, sort: 'recent' })
    listings = selectActiveSellerListings(res.listings, sellerId)
  } catch {
    return { status: 'error' }
  }

  let profile: PublicUser | null = null
  try {
    profile = (await usersApi.get(sellerId)).user ?? null
  } catch {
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
  }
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

function ShopListingTile({ listing }: { listing: Listing }) {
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
          title="Shop not found"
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
            Active listings ({listings.length})
          </h2>
          {pro && (
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0F6B73]">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Pro seller
            </span>
          )}
        </div>
        {listings.length === 0 ? (
          <EmptyStateCard
            icon={<Store className="h-7 w-7" aria-hidden="true" />}
            title="No active listings right now"
            description={'@' + seller.username + ' has nothing listed at the moment. Check back soon or browse similar items.'}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {listings.map((listing) => (
              <ShopListingTile key={listing.id} listing={listing} />
            ))}
          </div>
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
