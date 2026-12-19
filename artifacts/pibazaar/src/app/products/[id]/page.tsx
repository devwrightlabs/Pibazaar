import { useEffect, useState } from 'react'
import { useParams, useLocation } from 'wouter'
import { Package } from 'lucide-react'
import { useListing, useStartConversation } from '@/lib/api/hooks'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import { useAuth } from '@/components/providers/PiAuthProvider'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
  VerifiedPioneerPill,
} from '@/components/mobile/PhonePrimitives'
import { ShareListingButton } from '@/components/placeholders/ShareListingButton'

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [, setLocation] = useLocation()
  const { user } = useAuth()
  const { data, isLoading, error, refetch } = useListing(id)
  const startConversation = useStartConversation()
  const [activeImg, setActiveImg] = useState(0)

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

  if (isLoading) {
    return (
      <PhoneScreen title="Listing" backHref="/marketplace">
        <SkeletonList rows={4} />
      </PhoneScreen>
    )
  }

  if (error) {
    return (
      <PhoneScreen title="Listing" backHref="/marketplace">
        <ErrorStateCard
          title="Couldn't load listing"
          description="Check your connection and try again."
          onRetry={() => void refetch()}
        />
      </PhoneScreen>
    )
  }

  if (!listing) {
    return (
      <PhoneScreen title="Listing" backHref="/marketplace">
        <EmptyStateCard
          icon={<Package className="w-7 h-7" />}
          title="Listing not found"
          description="This item may have been sold or removed."
          ctaLabel="Browse marketplace"
          ctaHref="/marketplace"
        />
      </PhoneScreen>
    )
  }

  const sellerName = seller?.username || 'Pioneer'
  const isOwner = Boolean(user && user.id === listing.sellerId)
  const priceStr = `${listing.priceInPi} Pi`

  return (
    <PhoneScreen
      title={listing.category || 'Listing'}
      backHref="/marketplace"
      rightSlot={<ShareListingButton listingId={listing.id} />}
      bottomBar={
        !isOwner ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleMessageSeller}
              disabled={startConversation.isPending}
              className="w-full py-1.5 text-center text-[14px] font-semibold text-[#5A6570] hover:text-[#182026] transition"
            >
              Message @{sellerName}
            </button>
            <button
              type="button"
              onClick={() => setLocation(`/checkout/${listing.id}`)}
              className="w-full h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-semibold transition active:scale-[0.98]"
            >
              Buy for {priceStr}
            </button>
            <p className="w-full py-1 text-center text-[13px] font-medium text-[#5A6570]">
              Pi Wallet or PiPeg settlement at checkout
            </p>
          </div>
        ) : undefined
      }
    >
      {/* Clean Photo Surface */}
      <div className="w-full aspect-[4/3] rounded-2xl bg-[#F5EDE0] overflow-hidden flex items-center justify-center">
        {listing.images[activeImg] ? (
          <img
            src={listing.images[activeImg]}
            alt={listing.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-[14px] text-[#5A6570]">No photo uploaded</span>
        )}
      </div>

      {listing.images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          {listing.images.map((img, i) => (
            <button
              key={img + i}
              type="button"
              onClick={() => setActiveImg(i)}
              className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 ${
                i === activeImg ? 'border-[#0F6B73]' : 'border-transparent'
              }`}
            >
              <img src={img} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Price-first hierarchy */}
      <section className="space-y-1">
        <p className="text-[28px] leading-[34px] font-bold font-heading text-[#182026]">
          {priceStr}
        </p>
        <h2 className="text-[20px] leading-[26px] font-semibold font-heading text-[#182026]">
          {listing.title}
        </h2>
        <p className="text-[13px] text-[#5A6570]">
          {listing.condition.replace('_', ' ')} · {listing.productType}
          {listing.city || listing.country ? ` · ${[listing.city, listing.country].filter(Boolean).join(', ')}` : ''}
        </p>
      </section>

      {/* Seller row with Verified Pioneer badge + rating */}
      <section className="p-4 rounded-2xl bg-[#F5EDE0] flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[15px] font-semibold text-[#182026] truncate">@{sellerName}</p>
          <VerifiedPioneerPill
            isVerified={Boolean(seller?.isVerified || seller?.isKycVerified)}
            trustScore={seller?.trustScore ?? 0}
            reviewCount={(seller as { reviewCount?: number } | null)?.reviewCount ?? 0}
          />
        </div>
      </section>

      {/* Concise description */}
      {listing.description && (
        <section className="space-y-1.5">
          <h3 className="text-[14px] font-semibold text-[#182026]">Description</h3>
          <p className="text-[15px] leading-[22px] text-[#5A6570] whitespace-pre-line">
            {listing.description}
          </p>
        </section>
      )}
    </PhoneScreen>
  )
}
