import { useEffect, useState } from 'react'
import { useParams, useLocation } from 'wouter'
import { ShieldCheck, Lock } from 'lucide-react'
import { motion } from 'framer-motion'
import { usePiUsdPrice, formatUsd } from '@/hooks/usePiUsdPrice'
import { useListing, useCreateEscrow } from '@/lib/api/hooks'
import { pipegApi, type PiPegStatusResponse } from '@/lib/api/client'
import { useAuth } from '@/components/providers/PiAuthProvider'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
  SuccessToast,
} from '@/components/mobile/PhonePrimitives'

function formatPiExact(n: number): string {
  const units = Math.round(n * 10_000)
  const whole = Math.floor(Math.abs(units) / 10_000)
  const frac = String(Math.abs(units) % 10_000).padStart(4, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : String(whole)
}

export default function CheckoutPage() {
  const { listingId } = useParams<{ listingId: string }>()
  const [, setLocation] = useLocation()
  const { user } = useAuth()
  const { data, isLoading, error, refetch } = useListing(listingId)
  const createEscrow = useCreateEscrow()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [rail, setRail] = useState<'pi_wallet' | 'pipeg'>('pi_wallet')
  const [pipegStatus, setPipegStatus] = useState<PiPegStatusResponse | null>(null)
  const [pipegPending, setPipegPending] = useState(false)
  const usdPerPi = usePiUsdPrice()

  useEffect(() => {
    let cancelled = false
    pipegApi
      .getStatus()
      .then((s) => { if (!cancelled) setPipegStatus(s) })
      .catch(() => { if (!cancelled) setPipegStatus(null) })
    return () => { cancelled = true }
  }, [])

  const listing = data?.listing
  const seller = data?.seller

  if (isLoading) {
    return (
      <PhoneScreen title="Checkout" backHref="/marketplace">
        <div className="space-y-4" aria-busy="true" aria-label="Loading checkout">
          <div className="pb-card p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="skeleton-shimmer w-16 h-16 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <div className="skeleton-shimmer h-4 w-3/4 rounded-md" />
                <div className="skeleton-shimmer h-3 w-1/2 rounded-md" />
              </div>
            </div>
            <div className="skeleton-shimmer h-3 w-full rounded-md" />
            <div className="skeleton-shimmer h-3 w-full rounded-md" />
            <div className="skeleton-shimmer h-5 w-full rounded-md" />
          </div>
          <div className="skeleton-shimmer h-20 w-full rounded-[20px]" />
        </div>
      </PhoneScreen>
    )
  }

  if (error) {
    return (
      <PhoneScreen title="Checkout" backHref="/marketplace">
        <ErrorStateCard
          title="Couldn't load checkout"
          description="Check your connection. You haven't been charged."
          onRetry={() => void refetch()}
        />
      </PhoneScreen>
    )
  }

  if (!listing) {
    return (
      <PhoneScreen title="Checkout" backHref="/marketplace">
        <EmptyStateCard
          icon={<ShieldCheck className="w-7 h-7" />}
          title="Item unavailable"
          description="This listing is no longer available for purchase."
          ctaLabel="Browse marketplace"
          ctaHref="/marketplace"
        />
      </PhoneScreen>
    )
  }

  const sellerName = seller?.username || 'Pioneer'
  const amountUnits = Math.round(listing.priceInPi * 10_000)
  const feeUnits = Math.round((amountUnits * 2) / 100)
  const priceText = `${formatPiExact(amountUnits / 10_000)} Pi`
  const feeText = `${formatPiExact(feeUnits / 10_000)} Pi`

  async function handlePipegSettle() {
    if (!listing) return
    setPipegPending(true)
    try {
      const started = await pipegApi.initiate(listing.id)
      if (started.payment.status === 'completed' && started.escrow) {
        setToast('PiPeg settlement confirmed')
        window.setTimeout(() => setLocation('/orders/' + started.escrow!.id), 900)
        return
      }
      if (started.mode === 'live') {
        // Live PiPeg settlement is completed by the Pi transaction; the order stays open.
        setToast('PiPeg order created')
        window.setTimeout(() => setLocation('/orders/' + started.escrow!.id), 900)
        return
      }
      const done = await pipegApi.confirm(started.payment.paymentId)
      setToast('PiPeg settlement confirmed')
      const orderId = done.escrow?.id ?? started.escrow?.id
      window.setTimeout(() => setLocation(orderId ? '/orders/' + orderId : '/orders'), 900)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not settle with PiPeg. Try again.')
    } finally {
      setPipegPending(false)
    }
  }

  async function handleConfirmOrder() {
    if (!listing) return
    if (!user) {
      setLocation('/login')
      return
    }
    setSubmitError(null)
    if (rail === 'pipeg') {
      await handlePipegSettle()
      return
    }
    try {
      const res = await createEscrow.mutateAsync({
        listingId: listing.id,
        releaseType: listing.productType === 'digital' ? 'digital' : 'shipping',
      })
      setToast('Escrow order created')
      window.setTimeout(() => setLocation(`/orders/${res.escrow.id}`), 900)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not start escrow payment. Try again.')
    }
  }

  return (
    <PhoneScreen
      title={`Pay @${sellerName}`}
      backHref={`/products/${listing.id}`}
      bottomBar={
        <div className="space-y-1">
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={handleConfirmOrder}
            disabled={createEscrow.isPending || pipegPending}
            className="pb-cta w-full !min-h-[52px]"
          >
            <Lock className="w-4 h-4" />
            {createEscrow.isPending || pipegPending
              ? rail === 'pipeg' ? 'Preparing PiPeg…' : 'Preparing Pi Wallet…'
              : `Pay ${priceText} into Escrow`}
          </motion.button>
          <button
            type="button"
            onClick={() => setLocation(`/products/${listing.id}`)}
            className="w-full py-2 text-center text-[14px] font-semibold text-[#5F6A73] hover:text-[#182026]"
          >
            Cancel
          </button>
        </div>
      }
    >
      {/* Itemized summary card */}
      <section className="pb-card p-4 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-[#F5EDE0] overflow-hidden shrink-0 flex items-center justify-center">
            {listing.images[0] ? (
              <img src={listing.images[0]} alt={listing.title} className="w-full h-full object-cover" />
            ) : (
              <span className="text-[18px] font-bold text-[#0F6B73]">π</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-[#182026] truncate">{listing.title}</p>
            <p className="text-[13px] text-[#5A6570]">Sold by @{sellerName}</p>
          </div>
        </div>

        <div className="pt-4 border-t border-dashed border-[#EADFCF] space-y-2.5 text-[14px]">
          <div className="flex items-center justify-between">
            <span className="text-[#5A6570]">Item price</span>
            <span className="font-medium text-[#182026]">{priceText}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#5A6570]">Platform escrow fee (2%, paid by seller)</span>
            <span className="font-medium text-[#182026]">{feeText}</span>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[#EADFCF]">
            <span className="text-[16px] font-semibold text-[#182026]">Total due today</span>
            <span className="text-right">
              <span className="block text-[22px] leading-[26px] font-bold font-heading text-[#182026]">{priceText}</span>
              {formatUsd(amountUnits / 10_000, usdPerPi) && (
                <span className="block text-[12px] font-semibold text-[#5F6A73]">≈ {formatUsd(amountUnits / 10_000, usdPerPi)} USD</span>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Optional settlement rail: quiet text choice, keeps one primary CTA */}
      <section className="space-y-2" aria-label="Payment method">
        <p className="px-1 text-[13px] font-bold uppercase tracking-[0.06em] text-[#5F6A73]">Pay with</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment method">
          {(['pi_wallet', 'pipeg'] as const).map((option) => {
            const active = rail === option
            return (
              <motion.button
                key={option}
                whileTap={{ scale: 0.97 }}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setRail(option)}
                className="flex items-center gap-2.5 p-3 rounded-2xl border text-left transition-colors"
                style={{
                  backgroundColor: active ? '#F1F8F7' : '#FFFFFF',
                  borderColor: active ? '#0F6B73' : '#EADFCF',
                  boxShadow: active ? '0 0 0 3px rgba(15,107,115,0.12)' : '0 1px 2px rgba(74,52,25,0.04)',
                }}
              >
                <span
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-[15px] font-bold shrink-0"
                  style={{ backgroundColor: active ? '#0F6B73' : '#F5EDE0', color: active ? '#FFFFFF' : '#0F6B73' }}
                >
                  π
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-[#182026]">{option === 'pi_wallet' ? 'Pi Wallet' : 'PiPeg'}</span>
                  <span className="block text-[11px] text-[#5F6A73] truncate">{option === 'pi_wallet' ? 'Pay in Pi' : 'Settlement rail'}</span>
                </span>
              </motion.button>
            )
          })}
        </div>
      </section>

      <section className="flex items-start gap-3 rounded-[20px] border border-[#CFE3E2] bg-[#F1F8F7] p-4">
        <span className="w-9 h-9 rounded-xl bg-[#0F6B73] text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </span>
        <div>
          <p className="text-[14px] font-bold text-[#182026]">Protected by Pi Escrow</p>
          <p className="text-[12.5px] leading-[18px] text-[#5F6A73]">
            Funds are held safely and released to the seller only after you confirm delivery.
          </p>
        </div>
      </section>

      {/* Plain reassurance */}
      <p className="text-[13px] leading-[19px] text-[#5F6A73] px-1">
        {rail === 'pipeg'
          ? `You're sending ${priceText} to @${sellerName} through PiPeg settlement into BazaarNet escrow. Funds release only after you confirm delivery.`
          : `You're sending ${priceText} to @${sellerName} via BazaarNet escrow. You'll confirm it in your Pi Wallet, and funds release only after you confirm delivery.`}
        {rail === 'pipeg' && pipegStatus?.mode === 'simulated' && (
          <span className="block mt-1">PiPeg is running in simulated mode until live PiPeg credentials are configured. No Pi leaves your wallet.</span>
        )}
      </p>

      {submitError && (
        <p className="p-3 rounded-xl bg-[#FCE8E6] text-[#C62828] text-[13px] font-medium" role="alert">
          {submitError}
        </p>
      )}

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </PhoneScreen>
  )
}
