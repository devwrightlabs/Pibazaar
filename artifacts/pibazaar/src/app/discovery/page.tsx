import { useEffect, useState, useCallback } from 'react'
import { Link } from 'wouter'
import { Compass, Clock } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type { PersonalizedDiscoveryResponse } from '@/lib/api/types'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
} from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'

export default function DiscoveryPage() {
  const [data, setData] = useState<PersonalizedDiscoveryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.getPersonalizedDiscovery()
      setData(res)
    } catch {
      setError("Couldn't load discovery feed. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const hasContent =
    data && (data.recentlyViewed.length > 0 || data.categoryRows.length > 0)

  return (
    <PhoneScreen
      title="Discover"
      subtitle={data?.personalized ? 'Picked from your activity' : 'Popular on BazaarNet'}
      backHref="/"
    >
      {loading ? (
        <SkeletonList rows={4} />
      ) : error ? (
        <ErrorStateCard
          title="Couldn't load discovery"
          description={error}
          onRetry={load}
        />
      ) : !hasContent ? (
        <EmptyStateCard
          icon={<Compass className="w-7 h-7" />}
          title="Nothing to explore yet"
          description="Browse a few listings and we'll surface your recently viewed items and favorite categories here."
          ctaLabel="Browse marketplace"
          ctaHref="/marketplace"
        />
      ) : (
        <div className="space-y-6">
          {data.recentlyViewed.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0F6B73]" />
                <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
                  Recently viewed
                </h2>
              </div>
              <div className="flex gap-3 overflow-x-auto scrollbar-hide pb-1">
                {data.recentlyViewed.map((item) => (
                  <Link
                    key={item.listingId}
                    href={`/products/${item.listingId}`}
                    className="w-[156px] shrink-0 rounded-2xl bg-[#F5EDE0] p-3 space-y-2 active:scale-[0.98] transition"
                  >
                    <div className="w-full h-24 rounded-xl bg-[#FFFFFF] overflow-hidden flex items-center justify-center">
                      {item.listing.images[0] ? (
                        <img
                          src={item.listing.images[0]}
                          alt={item.listing.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[12px] text-[#5A6570]">{item.listing.category}</span>
                      )}
                    </div>
                    <p className="text-[14px] font-semibold text-[#182026] truncate">
                      {item.listing.title}
                    </p>
                    <p className="text-[14px] font-bold text-[#0F6B73]">
                      {formatPi(item.listing.priceInPi)} Pi
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data.categoryRows.map((row) => (
            <section key={row.category} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
                  {row.category}
                </h2>
                <Link
                  href={`/browse?category=${encodeURIComponent(row.category)}`}
                  className="text-[13px] font-semibold text-[#0F6B73]"
                >
                  See all
                </Link>
              </div>
              <div className="space-y-2.5">
                {row.listings.map((listing) => (
                  <Link
                    key={listing.id}
                    href={`/products/${listing.id}`}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-[#F5EDE0] active:scale-[0.99] transition"
                  >
                    <div className="w-14 h-14 rounded-xl bg-[#FFFFFF] overflow-hidden shrink-0 flex items-center justify-center">
                      {listing.images[0] ? (
                        <img
                          src={listing.images[0]}
                          alt={listing.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] text-[#5A6570]">Pi</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[15px] font-semibold text-[#182026] truncate">
                        {listing.title}
                      </p>
                      <p className="text-[13px] text-[#5A6570] truncate">
                        {listing.city || listing.country || listing.category}
                      </p>
                    </div>
                    <span className="text-[15px] font-bold text-[#0F6B73] shrink-0">
                      {formatPi(listing.priceInPi)} Pi
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </PhoneScreen>
  )
}
