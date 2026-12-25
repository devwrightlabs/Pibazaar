import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/store/useStore'
import { BarChart3, Eye, Heart, ShoppingBag, TrendingUp } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type { SellerAnalyticsResponse } from '@/lib/api/types'
import SellerAddonsPanel from '@/components/seller/SellerAddonsPanel'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
} from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'

export default function SellerAnalyticsPage() {
  const { isAuthenticated } = useStore()
  const [analytics, setAnalytics] = useState<SellerAnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [unauth, setUnauth] = useState(false)

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setUnauth(true)
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    setUnauth(false)
    try {
      const res = await marketplaceFeaturesApi.getSellerAnalytics()
      setAnalytics(res)
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401) {
        setUnauth(true)
      } else {
        setError("Couldn't load seller analytics. Check your connection. Your sales data is safe.")
      }
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <PhoneScreen
      title="Seller Analytics"
      subtitle="Views, saves, conversion & Pi revenue"
      backHref="/dashboard"
    >
      {loading ? (
        <SkeletonList rows={4} />
      ) : unauth ? (
        <EmptyStateCard
          icon={<BarChart3 className="w-7 h-7" />}
          title="Sign in to view analytics"
          description="Track listing views, saves, conversion rate, and net Pi payouts."
          ctaLabel="Sign in with Pi"
          ctaHref="/login"
        />
      ) : error ? (
        <ErrorStateCard
          title="Couldn't load analytics"
          description={error}
          onRetry={load}
        />
      ) : !analytics || analytics.listings.length === 0 ? (
        <EmptyStateCard
          icon={<BarChart3 className="w-7 h-7" />}
          title="No listing stats yet"
          description="Post your first item to track views, saves, and Pi revenue here."
          ctaLabel="Post an item"
          ctaHref="/create"
        />
      ) : (
        <div className="space-y-4">
          {/* Exact Pi Revenue Summary Card (Warm Sand) */}
          <section className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-[#5A6570]">Net Pi Payout</span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#E3F2E8] text-[#1D6F42] text-[12px] font-semibold">
                {analytics.completedOrders} completed
              </span>
            </div>
            <p className="text-[28px] leading-[34px] font-bold font-heading text-[#182026]">
              {formatPi(analytics.netPayoutPi)} Pi
            </p>
            <div className="pt-2 border-t border-[#182026]/10 space-y-1.5 text-[14px]">
              <div className="flex items-center justify-between">
                <span className="text-[#5A6570]">Gross revenue</span>
                <span className="font-semibold text-[#182026]">{formatPi(analytics.totalRevenuePi)} Pi</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5A6570]">Platform fee (2%)</span>
                <span className="font-medium text-[#5A6570]">-{formatPi(analytics.platformFeesPi)} Pi</span>
              </div>
            </div>
          </section>

          {/* 4 Metric Tiles (8pt grid) */}
          <section className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-[#F5EDE0]">
              <div className="flex items-center gap-1.5 text-[#5A6570] text-[13px] mb-1">
                <Eye className="w-4 h-4 text-[#0F6B73]" />
                Views
              </div>
              <p className="text-[22px] font-bold font-heading text-[#182026]">{analytics.totalViews}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F5EDE0]">
              <div className="flex items-center gap-1.5 text-[#5A6570] text-[13px] mb-1">
                <Heart className="w-4 h-4 text-[#0F6B73]" />
                Saves
              </div>
              <p className="text-[22px] font-bold font-heading text-[#182026]">{analytics.totalSaves}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F5EDE0]">
              <div className="flex items-center gap-1.5 text-[#5A6570] text-[13px] mb-1">
                <ShoppingBag className="w-4 h-4 text-[#0F6B73]" />
                Orders
              </div>
              <p className="text-[22px] font-bold font-heading text-[#182026]">{analytics.totalOrders}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F5EDE0]">
              <div className="flex items-center gap-1.5 text-[#5A6570] text-[13px] mb-1">
                <TrendingUp className="w-4 h-4 text-[#0F6B73]" />
                Conversion
              </div>
              <p className="text-[22px] font-bold font-heading text-[#182026]">
                {(analytics.conversionRate * 100).toFixed(1)}%
              </p>
            </div>
          </section>

          {/* Per-Listing Performance */}
          <section className="space-y-3 pt-2">
            <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
              By listing
            </h2>
            <div className="space-y-2.5">
              {analytics.listings.map((l) => (
                <div key={l.listingId} className="p-4 rounded-2xl bg-[#F5EDE0] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold text-[#182026] truncate">{l.title}</p>
                    <span className="text-[14px] font-bold text-[#0F6B73] shrink-0">
                      {formatPi(l.netPayoutPi)} Pi
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-[13px] text-[#5A6570]">
                    <span>{l.views} views</span>
                    <span>{l.saves} saves</span>
                    <span>{l.orders} orders</span>
                    <span>{(l.conversionRate * 100).toFixed(1)}% conv.</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
          <div className="mt-5">
        <SellerAddonsPanel listings={analytics?.listings ?? []} />
      </div>
    </PhoneScreen>
  )
}
