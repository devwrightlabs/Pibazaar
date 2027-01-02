import { useEffect, useState } from 'react'
import { useParams, useLocation, Link } from 'wouter'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Package,
  MessageCircle,
  Lock,
  ShieldCheck,
  Truck,
  Handshake,
  Download,
  MapPin,
  ImageOff,
  BadgeCheck,
  Zap,
  ChevronLeft,
  ChevronRight,
  Store,
} from 'lucide-react'
import { useListing, useStartConversation } from '@/lib/api/hooks'
import { ApiError, marketplaceFeaturesApi } from '@/lib/api/client'
import { useAuth } from '@/components/providers/PiAuthProvider'
import {
  PhoneScreen,
  ErrorStateCard,
  VerifiedPioneerPill,
} from '@/components/mobile/PhonePrimitives'
import { ShareListingButton, invalidateShareCard } from '@/components/placeholders/ShareListingButton'
import { formatPi } from '@/lib/formatPi'
import { shopPath } from '@/lib/sellerShop'
import EscrowProtectionSheet, { EscrowProtectionPill } from '@/components/marketplace/EscrowProtectionSheet'
import { applyIndexingState } from '@/components/RouteTitle'

function isSampleListing(item: { isSample?: boolean; is_sample?: boolean; showcase?: boolean }) {
  return Boolean(item.isSample || item.is_sample || item.showcase)
}

const CONDITION_LABELS: Record<string, string> = {
  new: 'New',
  like_new: 'Like New',
  good: 'Good',
  fair: 'Fair',
}

function DetailSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading listing">
      <div className="skeleton-shimmer w-full aspect-[4/3] rounded-[24px]" />
      <div className="space-y-2">
        <div className="skeleton-shimmer h-8 w-2/5 rounded-lg" />
        <div className="skeleton-shimmer h-5 w-4/5 rounded-lg" />
        <div className="skeleton-shimmer h-4 w-3/5 rounded-lg" />
      </div>
      <div className="pb-card p-4 flex items-center gap-3">
        <div className="skeleton-shimmer w-12 h-12 rounded-full" />
        <div className="flex-1 space-y-2">
          <div className="skeleton-shimmer h-4 w-1/2 rounded-md" />
          <div className="skeleton-shimmer h-3 w-1/3 rounded-md" />
        </div>
      </div>
      <div className="pb-card p-4 space-y-3">
        <div className="skeleton-shimmer h-4 w-2/5 rounded-md" />
        <div className="skeleton-shimmer h-3 w-full rounded-md" />
        <div className="skeleton-shimmer h-3 w-5/6 rounded-md" />
      </div>
    </div>
  )
}

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [, setLocation] = useLocation()
  const { user } = useAuth()
  const { data, isLoading, error, refetch } = useListing(id)
  const startConversation = useStartConversation()
  const [activeImg, setActiveImg] = useState(0)
  const [imgErrors, setImgErrors] = useState<Record<number, boolean>>({})
  const [escrowSheetOpen, setEscrowSheetOpen] = useState(false)

  useEffect(() => {
    if (id) {
      void marketplaceFeaturesApi.recordListingView(id).catch(() => null)
    }
  }, [id])

  const listing = data?.listing
  const seller = data?.seller

  async function handleMessageSeller() {
    if (!listing || !seller) return
    if (!user) {
      setLocation('/login')
      return
    }
    try {
      const res = await startConversation.mutateAsync({
        recipientId: seller.id,
        listingId: listing.id,
        content: `Hi @${seller.username}, is "${listing.title}" still available?`,
      })
      setLocation(`/messages/${res.conversationId}`)
    } catch {
      setLocation('/messages')
    }
  }

  const isMissing = error instanceof ApiError && error.status === 404
  const notFound = isMissing || (!error && !isLoading && !listing)

  useEffect(() => {
    if (isLoading) {
      document.title = 'Listing · BazaarNet'
    } else if (notFound) {
      document.title = 'Listing not found · BazaarNet'
    } else if (error && !listing) {
      document.title = 'Listing · BazaarNet'
    } else if (listing) {
      document.title = listing.title + ' · BazaarNet'
    }
  }, [isLoading, notFound, error, listing])

  // A removed listing must not remain in the prefetched share-card cache.
  useEffect(() => {
    if (id && notFound) {
      invalidateShareCard(id)
      invalidateShareCard(id.toLowerCase())
    }
  }, [id, notFound])

  // Wave 7: a missing listing is a not-found view — noindex it and drop the canonical.
  // Runs after RouteTitle's effect (child effects run first), and re-applies the
  // indexable state if the listing later resolves.
  useEffect(() => {
    if (isLoading) return
    const path = window.location.pathname
    applyIndexingState(notFound, path)
  }, [isLoading, notFound])

  if (isLoading) {
    return (
      <PhoneScreen title="Listing" backHref="/marketplace">
        <DetailSkeleton />
      </PhoneScreen>
    )
  }


  if (error && !isMissing && !listing) {
    return (
      <PhoneScreen title="Listing" titleAs="p" backHref="/marketplace">
        <ErrorStateCard
          title="Couldn't load listing"
          titleAs="h1"
          description="Check your connection and try again."
          onRetry={() => void refetch()}
        />
      </PhoneScreen>
    )
  }

  // React Query keeps the previous data when a refetch returns 404.
  if (!listing || isMissing) {
    return (
      <PhoneScreen title="Listing" titleAs="p" backHref="/browse">
        <section
          aria-labelledby="listing-not-found-title"
          className="flex flex-col items-center text-center py-10 px-4 rounded-[24px] border border-dashed border-[#E0D2BD] bg-white/70"
        >
          <div className="w-16 h-16 rounded-[20px] bg-[#F5EDE0] text-[#0B555C] flex items-center justify-center mb-4">
            <Package className="w-7 h-7" aria-hidden="true" />
          </div>
          <h1 id="listing-not-found-title" className="text-[18px] font-semibold font-heading text-[#182026] mb-1">
            Listing not found
          </h1>
          <p className="text-[14px] text-[#5A6570] max-w-[280px] mb-6">
            This listing may have been sold, removed, or the link is incorrect.
          </p>
          <Link
            href="/browse"
            className="inline-flex items-center justify-center min-h-[44px] h-12 px-6 rounded-2xl bg-[#0B555C] hover:bg-[#0F6B73] text-[#FFFFFF] text-[15px] font-bold transition active:scale-[0.97]"
          >
            Browse listings
          </Link>
        </section>
      </PhoneScreen>
    )
  }

  const sellerName = seller?.username || 'Pioneer'
  const isOwner = Boolean(user && user.id === listing.sellerId)
  const piText = `${formatPi(listing.priceInPi)} Pi`
  const images = listing.images ?? []
  const currentImg = images[activeImg]
  const showImg = Boolean(currentImg) && !imgErrors[activeImg]
  const conditionLabel = CONDITION_LABELS[listing.condition] ?? listing.condition
  const locationText = [listing.city, listing.country].filter(Boolean).join(', ')
  const isDigital = listing.productType === 'digital'
  const sample = isSampleListing(listing)
  // Stale details are showing after a failed refresh: don't start checkout from them.
  const staleListing = Boolean(error && !isMissing)

  const step = (dir: number) => {
    if (images.length < 2) return
    setActiveImg((i) => (i + dir + images.length) % images.length)
  }

  return (
    <PhoneScreen
      title={listing.category || 'Listing'}
      titleAs="p"
      backHref="/marketplace"
      rightSlot={
        <ShareListingButton
          listingId={listing.id}
          isSample={sample}
          priceInPi={listing.priceInPi}
          status={listing.status}
          title={listing.title}
          onStale={() => void refetch()}
        />
      }
      bottomBar={
        !sample && !isOwner ? (
          <div className="flex items-center gap-3">
            <div className="min-w-0 shrink-0 pl-1">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#5F6A73]">Total</p>
              <p className="text-[18px] leading-[22px] font-bold font-heading text-[#182026] whitespace-nowrap">
                {piText}
              </p>
            </div>
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={handleMessageSeller}
              disabled={startConversation.isPending}
              aria-label={`Message @${sellerName}`}
              className="w-12 h-12 shrink-0 rounded-2xl bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center disabled:opacity-60"
            >
              <MessageCircle className="w-5 h-5" />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={() => {
                if (staleListing) return
                setLocation(`/checkout/${listing.id}`)
              }}
              disabled={staleListing}
              aria-describedby={staleListing ? 'listing-refresh-notice' : undefined}
              className="pb-cta flex-1 min-w-0 !px-3 text-[15px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Lock className="w-4 h-4 shrink-0" />
              <span className="truncate">Buy with Escrow</span>
            </motion.button>
          </div>
        ) : undefined
      }
    >
      {error && !isMissing && (
        <div
          role="status"
          aria-live="polite"
          data-testid="listing-refresh-notice"
          id="listing-refresh-notice"
          className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#E2D7C5] bg-[#F5EDE0] px-3 py-2 text-[13px] text-[#182026]"
        >
          <span>Couldn't refresh this listing. Showing the last loaded details.</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex shrink-0 items-center justify-center min-h-[44px] min-w-[44px] rounded-lg border border-[#0F6B73] bg-white px-3 font-semibold text-[#0F6B73]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Gallery */}
      <div className={`relative w-full ${sample ? 'aspect-[3/1]' : 'aspect-[4/3]'} rounded-[24px] overflow-hidden bg-[#F5EDE0] shadow-[0_12px_32px_-18px_rgba(74,52,25,0.45)]`}>
        <AnimatePresence mode="wait" initial={false}>
          {showImg ? (
            <motion.img
              key={currentImg}
              src={currentImg}
              alt={listing.title}
              initial={{ opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              drag={images.length > 1 ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.15}
              onDragEnd={(_, info) => {
                if (info.offset.x < -40) step(1)
                else if (info.offset.x > 40) step(-1)
              }}
              onError={() => setImgErrors((m) => ({ ...m, [activeImg]: true }))}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-2"
              style={{ background: 'linear-gradient(145deg, #F8EFDF 0%, #EEDFC8 100%)' }}
            >
              <div className="w-14 h-14 rounded-2xl bg-white/80 flex items-center justify-center shadow-sm">
                <ImageOff className="w-6 h-6 text-[#0F6B73]" />
              </div>
              <span className="text-[13px] font-medium text-[#5F6A73]">No photo uploaded yet</span>
            </div>
          )}
        </AnimatePresence>

        <div className="absolute top-3 left-3 flex gap-1.5">
          {sample && (
            <span data-testid="sample-badge" className="inline-flex items-center h-7 px-2.5 rounded-full bg-[#182026]/85 text-white text-[12px] font-bold uppercase tracking-wide shadow-sm">
              Sample Listing
            </span>
          )}
          {listing.isProSeller && (
            <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[#0F6B73] text-white text-[12px] font-bold uppercase tracking-wide shadow-sm">
              <BadgeCheck className="w-3.5 h-3.5" /> Pro seller
            </span>
          )}
          {listing.isBoosted && (
            <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[#C8643B] text-white text-[12px] font-bold uppercase tracking-wide shadow-sm">
              <Zap className="w-3.5 h-3.5 fill-current" /> Boosted
            </span>
          )}
        </div>

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous photo"
              className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/85 text-[#182026] flex items-center justify-center shadow-sm backdrop-blur active:scale-90 transition"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next photo"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/85 text-[#182026] flex items-center justify-center shadow-sm backdrop-blur active:scale-90 transition"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <span className="absolute bottom-3 right-3 h-6 px-2 rounded-full bg-[#182026]/70 text-white text-[12px] font-semibold flex items-center backdrop-blur">
              {activeImg + 1} / {images.length}
            </span>
          </>
        )}
      </div>

      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto scrollbar-hide -mt-1">
          {images.map((img, i) => (
            <button
              key={img + i}
              type="button"
              onClick={() => setActiveImg(i)}
              aria-label={`Show photo ${i + 1}`}
              className={`w-16 h-16 rounded-2xl overflow-hidden shrink-0 border-2 transition ${
                i === activeImg ? 'border-[#0F6B73] shadow-md' : 'border-transparent opacity-80'
              }`}
            >
              <img src={img} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Price-first hierarchy */}
      <section className="space-y-2">
        <div className="flex items-baseline gap-2 flex-wrap">
          <p className="text-[32px] leading-[36px] font-bold font-heading tracking-tight text-[#182026]">
            {formatPi(listing.priceInPi)} <span className="text-[#0F6B73]">Pi</span>
          </p>
        </div>
        <div>
          <EscrowProtectionPill onOpen={() => setEscrowSheetOpen(true)} expanded={escrowSheetOpen} />
        </div>
        <h1 className="text-[20px] leading-[26px] font-semibold font-heading text-[#182026]">
          {listing.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center h-7 px-2.5 rounded-full bg-white border border-[#EADFCF] text-[12px] font-semibold text-[#182026]">
            {conditionLabel}
          </span>
          <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white border border-[#EADFCF] text-[12px] font-semibold text-[#182026] capitalize">
            {isDigital ? <Download className="w-3.5 h-3.5 text-[#0F6B73]" /> : <Package className="w-3.5 h-3.5 text-[#0F6B73]" />}
            {listing.productType}
          </span>
          {locationText && (
            <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white border border-[#EADFCF] text-[12px] font-semibold text-[#182026]">
              <MapPin className="w-3.5 h-3.5 text-[#C8643B]" />
              {locationText}
            </span>
          )}
          {listing.allowOffers && (
            <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[#FBEFD9] text-[12px] font-semibold text-[#9A6416]">
              <Handshake className="w-3.5 h-3.5" />
              Offers welcome
            </span>
          )}
        </div>
      </section>

      {/* Inline preview notice in normal document flow, so it never covers the escrow card on first paint. */}
      {sample && (
        <p
          role="status"
          data-testid="sample-checkout-disabled"
          className="px-3.5 py-2.5 rounded-2xl bg-[#FBEFD9] border border-[#F0DDB8] text-center text-[13px] leading-[18px] font-semibold text-[#7A4E10]"
        >
          Preview sample listing — checkout disabled
        </p>
      )}

      {/* Sample listings put the escrow steps ahead of the seller card so every step
          clears the fixed bottom nav on first paint (390x844 & 375x812). */}
      <div className="flex flex-col gap-4">
      {/* Pi Escrow protection breakdown */}
      <section className={"rounded-[20px] border border-[#CFE3E2] bg-[#F1F8F7] p-4 space-y-3" + (sample ? " order-first" : "")}>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#0F6B73] text-white flex items-center justify-center">
            <ShieldCheck className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-[15px] font-bold font-heading text-[#182026]">Pi Escrow Protection</h2>
            <p className="text-[12px] text-[#5F6A73]">Your payment stays protected until you confirm.</p>
          </div>
        </div>
        <ol className="space-y-2.5">
          {[
            { Icon: Lock, title: 'You pay into escrow', text: `Your ${piText} is held safely — the seller can't withdraw it yet.` },
            { Icon: isDigital ? Download : Truck, title: isDigital ? 'Seller delivers digitally' : 'Seller ships or meets you', text: isDigital ? 'You receive the digital item and check it matches the listing.' : 'Track shipping or arrange a local meetup with the seller.' },
            { Icon: ShieldCheck, title: 'You confirm, funds release', text: 'Release payment only when you are happy. Open a dispute if something is wrong.' },
          ].map(({ Icon, title, text }, i) => (
            <li key={title} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className="w-7 h-7 rounded-full bg-white border border-[#CFE3E2] text-[#0F6B73] flex items-center justify-center shrink-0">
                  <Icon className="w-3.5 h-3.5" />
                </span>
                {i < 2 && <span className="w-px flex-1 bg-[#CFE3E2] mt-1" />}
              </div>
              <div className="pb-1">
                <p className="text-[13px] font-semibold text-[#182026]">{title}</p>
                <p className="text-[12.5px] leading-[18px] text-[#5F6A73]">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Seller card */}
      <section className={"pb-card p-4 flex items-center gap-3" + (sample ? "" : " order-first")}>
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center text-[18px] font-bold text-white shrink-0"
          style={{ background: 'linear-gradient(160deg, #17808A 0%, #0B555C 100%)' }}
        >
          {sellerName.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[15px] font-semibold text-[#182026] truncate">@{sellerName}</p>
          <VerifiedPioneerPill
            isVerified={Boolean(seller?.isVerified || seller?.isKycVerified)}
            trustScore={seller?.trustScore ?? 0}
            reviewCount={(seller as { reviewCount?: number } | null)?.reviewCount ?? 0}
          />
          {typeof seller?.totalSales === 'number' && seller.totalSales > 0 && (
            <p className="text-[12px] text-[#5F6A73]">{seller.totalSales} completed sales</p>
          )}
          {(seller?.id || listing.sellerId) && (
            <Link
              href={shopPath(seller?.id || listing.sellerId)}
              className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-bold text-[#0F6B73] underline-offset-2 hover:underline"
              data-testid="view-seller-shop"
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              View seller shop
            </Link>
          )}
        </div>
        {!isOwner && !sample && (
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={handleMessageSeller}
            disabled={startConversation.isPending}
            className="shrink-0 h-11 min-h-[44px] px-3.5 rounded-xl bg-[#F5EDE0] text-[#0F6B73] text-[13px] font-bold disabled:opacity-60"
          >
            Message
          </motion.button>
        )}
      </section>

      </div>

      {/* Description */}
      {listing.description && (
        <section className="pb-card p-4 space-y-2">
          <h2 className="text-[14px] font-bold font-heading text-[#182026]">Description</h2>
          <p className="text-[15px] leading-[22px] text-[#3F4A52] whitespace-pre-line">
            {listing.description}
          </p>
        </section>
      )}
      <EscrowProtectionSheet
        open={escrowSheetOpen}
        onClose={() => setEscrowSheetOpen(false)}
        piText={piText}
        isDigital={isDigital}
        sample={sample}
      />
    </PhoneScreen>
  )
}
