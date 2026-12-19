import { useEffect, useState } from 'react'
import { useParams, useLocation } from 'wouter'
import { ShieldCheck } from 'lucide-react'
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
        <SkeletonList rows={3} />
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
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setLocation(`/products/${listing.id}`)}
            className="w-full py-1.5 text-center text-[14px] font-semibold text-[#5A6570] hover:text-[#182026]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmOrder}
            disabled={createEscrow.isPending || pipegPending}
            className="w-full h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] disabled:opacity-50 text-[#FFFFFF] text-[15px] font-semibold transition active:scale-[0.98]"
          >
            {createEscrow.isPending || pipegPending
              ? rail === 'pipeg' ? 'Preparing PiPeg...' : 'Preparing Pi Wallet...'
              : `Send ${priceText}`}
          </button>
        </div>
      }
    >
      {/* Warm sand itemized summary card */}
      <section className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-xl bg-[#FFFFFF] overflow-hidden shrink-0 flex items-center justify-center">
            {listing.images[0] ? (
              <img src={listing.images[0]} alt={listing.title} className="w-full h-full object-cover" />
            ) : (
              <span className="text-[12px] text-[#5A6570]">Pi</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-[#182026] truncate">{listing.title}</p>
            <p className="text-[13px] text-[#5A6570]">Sold by @{sellerName}</p>
          </div>
        </div>

        <div className="pt-3 border-t border-[#182026]/10 space-y-2 text-[14px]">
          <div className="flex items-center justify-between">
            <span className="text-[#5A6570]">Item price</span>
            <span className="font-medium text-[#182026]">{priceText}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#5A6570]">Platform escrow fee (2%, paid by seller)</span>
            <span className="font-medium text-[#182026]">{feeText}</span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#182026]/10 text-[16px]">
            <span className="font-semibold text-[#182026]">Total</span>
            <span className="font-bold font-heading text-[#182026]">{priceText}</span>
          </div>
        </div>
      </section>

      {/* Optional settlement rail: quiet text choice, keeps one primary CTA */}
      <section className="px-1 space-y-2" aria-label="Payment method">
        <p className="text-[13px] font-semibold text-[#5A6570]">Pay with</p>
        <div className="flex items-center gap-4" role="radiogroup" aria-label="Payment method">
          {(['pi_wallet', 'pipeg'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={rail === option}
              onClick={() => setRail(option)}
              className={`py-1 text-[14px] font-semibold transition ${
                rail === option ? 'text-[#0F6B73] underline underline-offset-4' : 'text-[#5A6570]'
              }`}
            >
              {option === 'pi_wallet' ? 'Pi Wallet' : 'PiPeg'}
            </button>
          ))}
        </div>
      </section>

      {/* Plain reassurance */}
      <p className="text-[14px] leading-[20px] text-[#5A6570] px-1">
        {rail === 'pipeg'
          ? `You're sending ${priceText} to @${sellerName} through PiPeg settlement into Pi Bazaar escrow. Funds release only after you confirm delivery.`
          : `You're sending ${priceText} to @${sellerName} via Pi Bazaar escrow. You'll confirm it in your Pi Wallet, and funds release only after you confirm delivery.`}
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
