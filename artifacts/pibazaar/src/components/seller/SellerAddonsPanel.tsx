import { useEffect, useState, useCallback } from 'react'
import { Sparkles, ShieldCheck, CheckCircle2 } from 'lucide-react'
import { sellerAddonsApi } from '@/lib/api/client'
import type { SellerAddonCatalogItem, SellerAddonOrder, SellerListingAnalytics } from '@/lib/api/types'
import { useStore } from '@/store/useStore'
import { SkeletonList, ErrorStateCard, SuccessToast } from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'

function addonPricePi(addon: SellerAddonCatalogItem): string {
  return formatPi(addon.pricePi ?? addon.amountPi)
}

function addonPricePrefix(addon: SellerAddonCatalogItem): string {
  return addon.usdPegged ? '~' : ''
}

interface SellerAddonsPanelProps {
  listings?: SellerListingAnalytics[]
}

export default function SellerAddonsPanel({ listings = [] }: SellerAddonsPanelProps) {
  const { isAuthenticated } = useStore()
  const [catalog, setCatalog] = useState<SellerAddonCatalogItem[]>([])
  const [orders, setOrders] = useState<SellerAddonOrder[]>([])
  const [selectedListingId, setSelectedListingId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [purchasing, setPurchasing] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [purchaseError, setPurchaseError] = useState<string | null>(null)
  const [rateSource, setRateSource] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3400)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const catRes = await sellerAddonsApi.getCatalog()
      setCatalog(catRes.addons ?? [])
      setRateSource((catRes as { rateSource?: string }).rateSource ?? null)
      if (isAuthenticated) {
        try {
          const ordRes = await sellerAddonsApi.listOrders()
          setOrders(ordRes.orders ?? [])
        } catch {
          setOrders([])
        }
      }
    } catch {
      setError("Couldn't load seller add-ons. Check your connection.")
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!selectedListingId && listings.length > 0) {
      setSelectedListingId(listings[0].listingId)
    }
  }, [listings, selectedListingId])

  const handleActivate = async (addon: SellerAddonCatalogItem) => {
    if (!isAuthenticated) {
      showToast('Sign in with Pi to activate seller add-ons')
      return
    }
    if (addon.requiresListing && !selectedListingId) {
      showToast('Post a listing first to boost it')
      return
    }
    setPurchasing(addon.code)
    setPurchaseError(null)
    try {
      const res = await sellerAddonsApi.purchase({
        addonCode: addon.code,
        listingId: addon.requiresListing ? selectedListingId : undefined,
        paymentRail: 'pi_u2a',
      })
      setOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)])
      if (res.order.status === 'pending') {
        showToast('Order created (pending Pi payment confirmation)')
      } else {
        showToast(`${addon.name} activated (${formatPi(res.order.amountPi)} Pi)`)
      }
    } catch (err) {
      const status = (err as { status?: number } | null)?.status
      if (status === 503) {
        setPurchaseError('Payment for add-ons is not available yet. No charge was made and nothing was activated.')
      } else if (status === 403 || status === 401) {
        setPurchaseError(
          !isAuthenticated || status === 401
            ? 'Please sign in with Pi to activate seller add-ons.'
            : "This add-on can't be activated right now. No charge was made.",
        )
      } else {
        setPurchaseError("Couldn't activate add-on. Check your connection and try again.")
      }
    } finally {
      setPurchasing(null)
    }
  }

  return (
    <section className="space-y-3 pt-2" aria-label="Seller Boost and Pro Storefront">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#0F6B73]" />
          <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
            Seller Boost &amp; Pro Pass
          </h2>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-[#E6F2F3] text-[#0F6B73] text-[11px] font-semibold">
          Non-custodial
        </span>
      </div>

      <div className="p-3 rounded-2xl bg-white border border-[#E2D7C5] flex items-start gap-2 text-[12px] text-[#5A6570]">
        <ShieldCheck className="w-4 h-4 text-[#0F6B73] shrink-0 mt-0.5" />
        <span>
          Seller add-ons are direct one-time Pi payments with no stored credit balance, wallet top-up, or auto-debit.
        </span>
      </div>

      <p className="px-1 text-[12px] leading-snug text-[#4A5560]" data-testid="pegpay-attribution">
        {rateSource === 'pegpay' || rateSource === 'last-known'
          ? 'Live USD-pegged prices shown in Pi · '
          : 'Prices shown in Pi · '}
        <span className="font-semibold">Powered by PegPay</span>
      </p>

      {purchaseError && (
        <div role="alert" className="p-3 rounded-2xl bg-[#FCE8E6] text-[#C62828] text-[13px] font-medium">
          {purchaseError}
        </div>
      )}

      {loading ? (
        <SkeletonList rows={2} />
      ) : error ? (
        <ErrorStateCard title="Couldn't load add-ons" description={error} onRetry={load} />
      ) : (
        <div className="space-y-3">
          {catalog.map((addon) => (
            <div key={addon.code} className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[15px] font-semibold text-[#182026]">{addon.name}</p>
                  <p className="text-[13px] text-[#5A6570] mt-0.5 leading-snug">
                    {addon.description}
                  </p>
                </div>
                <span className="text-[15px] font-bold text-[#0F6B73] shrink-0">
                  {addonPricePrefix(addon)}{addonPricePi(addon)} Pi
                </span>
              </div>

              {addon.requiresListing && listings.length > 0 && (
                <div>
                  <label className="block text-[12px] font-semibold text-[#5A6570] mb-1">
                    Listing to boost
                  </label>
                  <select
                    value={selectedListingId}
                    onChange={(e) => setSelectedListingId(e.target.value)}
                    className="w-full min-h-[44px] h-11 px-3 rounded-xl bg-white border border-[#E2D7C5] text-[13px] text-[#182026]"
                  >
                    {listings.map((l) => (
                      <option key={l.listingId} value={l.listingId}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                disabled={purchasing === addon.code}
                onClick={() => void handleActivate(addon)}
                className="w-full h-11 rounded-xl bg-[#0F6B73] text-white font-semibold text-[14px] active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                {purchasing === addon.code
                  ? 'Activating…'
                  : `Activate · ${addonPricePrefix(addon)}${addonPricePi(addon)} Pi`}
              </button>
            </div>
          ))}

          {orders.length > 0 && (
            <div className="space-y-2 pt-1">
              <h3 className="text-[13px] font-semibold text-[#5A6570]">Your active &amp; recent add-ons</h3>
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className="p-3 rounded-xl bg-white border border-[#E2D7C5] flex items-center justify-between gap-2 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#182026] truncate flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1D6F42] shrink-0" />
                      {ord.addonName}
                    </p>
                    <p className="text-[12px] text-[#5A6570]">
                      {formatPi(ord.amountPi)} Pi · {ord.status}
                      {ord.expiresAt ? ` · expires ${new Date(ord.expiresAt).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </section>
  )
}
