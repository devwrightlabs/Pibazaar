import { useState } from 'react'
import { Camera, CheckCircle2 } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type { Escrow } from '@/lib/api/types'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'

interface DeliveryProofPanelProps {
  orderId: string
  role: 'buyer' | 'seller'
  onUpdated?: (escrow: Escrow) => void
}

export function DeliveryProofPanel({ orderId, role, onUpdated }: DeliveryProofPanelProps) {
  const [proofUrl, setProofUrl] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const flashToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2600)
  }

  async function handleSubmitProof(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { escrow } = await marketplaceFeaturesApi.submitDeliveryProof(orderId, {
        proofUrls: [proofUrl.trim()],
        note: note.trim() || undefined,
      })
      setProofUrl('')
      setNote('')
      flashToast('Delivery proof sent')
      onUpdated?.(escrow)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload delivery proof.')
    } finally {
      setBusy(false)
    }
  }

  async function handleBuyerConfirm() {
    setBusy(true)
    setError(null)
    try {
      const { escrow } = await marketplaceFeaturesApi.confirmOrderDelivery(orderId, { confirmed: true })
      flashToast('Escrow released')
      onUpdated?.(escrow)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not release escrow.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3">
      <div className="flex items-center gap-2">
        {role === 'seller' ? (
          <Camera className="w-5 h-5 text-[#0F6B73]" />
        ) : (
          <CheckCircle2 className="w-5 h-5 text-[#0F6B73]" />
        )}
        <h3 className="text-[16px] font-semibold font-heading text-[#182026]">
          {role === 'seller' ? 'Photo proof of delivery' : 'Confirm delivery'}
        </h3>
      </div>

      {error && (
        <p className="p-3 rounded-xl bg-[#FCE8E6] text-[#C62828] text-[13px] font-medium" role="alert">
          {error}
        </p>
      )}

      {role === 'seller' ? (
        <form onSubmit={handleSubmitProof} className="space-y-2.5">
          <input
            type="url"
            placeholder="Photo proof URL (https://...)"
            value={proofUrl}
            onChange={(e) => setProofUrl(e.target.value)}
            required
            className="w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[14px]"
          />
          <input
            type="text"
            placeholder="Optional delivery note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[14px]"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-semibold transition"
          >
            {busy ? 'Uploading...' : 'Submit delivery proof'}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-[14px] text-[#5A6570]">
            Confirm only after you have received and inspected the item. This releases Pi to the seller.
          </p>
          <button
            type="button"
            onClick={handleBuyerConfirm}
            disabled={busy}
            className="w-full h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-semibold transition"
          >
            {busy ? 'Releasing...' : 'Confirm delivery & release escrow'}
          </button>
        </div>
      )}

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </section>
  )
}
