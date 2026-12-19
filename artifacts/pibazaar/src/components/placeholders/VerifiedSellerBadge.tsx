import type { SellerBadge } from '@/lib/api/types'
import { VerifiedPioneerPill } from '@/components/mobile/PhonePrimitives'

interface VerifiedSellerBadgeProps {
  badge: SellerBadge | null | undefined
}

export function VerifiedSellerBadge({ badge }: VerifiedSellerBadgeProps) {
  if (!badge) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[14px] font-semibold text-[#182026]">@{badge.username}</span>
      <VerifiedPioneerPill
        isVerified={badge.verifiedPioneer}
        trustScore={badge.trustScore}
        reviewCount={badge.reviewCount}
      />
    </div>
  )
}
