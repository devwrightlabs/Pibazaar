import { useState } from 'react'
import { Link } from 'wouter'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { escrowApi, conversationsApi } from '@/lib/api/client'
import {
  GUARD_BANNER_TEXT,
  GUARD_PASSPHRASE_TEXT,
  paymentStatusLabel,
  type GuardResult,
} from '@/lib/chatGuard'

interface ChatGuardBannerProps {
  guard: GuardResult
  conversationId: string
  listingId?: string | null
  escrowId?: string | null
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; label: string; confirmed: boolean; orderId: string | null }
  | { kind: 'none' }

/**
 * BN-2 · Inline amber warning. "Check payment status" reads the real order
 * status from the server — it never opens a link from the message.
 */
export default function ChatGuardBanner({ guard, conversationId, listingId, escrowId }: ChatGuardBannerProps) {
  const [check, setCheck] = useState<CheckState>({ kind: 'idle' })

  if (!guard.flagged) return null

  const runCheck = async () => {
    setCheck({ kind: 'loading' })
    try {
      let orderId: string | null = escrowId ?? null
      if (!orderId) {
        // Look up a conversation tied to an order for this listing.
        const convs = await conversationsApi.list().catch(() => ({ conversations: [] as Array<{ id: string; escrowId?: string | null }> }))
        const match = (convs.conversations as Array<{ id: string; escrowId?: string | null }>).find((c) => c.id === conversationId)
        orderId = match?.escrowId ?? null
      }
      if (!orderId && listingId) {
        const list = await escrowApi.list()
        const match = list.escrows.find((e) => e.listingId === listingId)
        orderId = match?.id ?? null
      }
      if (!orderId) {
        const list = await escrowApi.list()
        if (list.escrows.length === 1) orderId = list.escrows[0].id
      }
      if (!orderId) {
        setCheck({ kind: 'none' })
        return
      }
      const { escrow } = await escrowApi.get(orderId)
      const s = paymentStatusLabel(escrow.status)
      setCheck({ kind: 'done', label: s.label, confirmed: s.confirmed, orderId })
    } catch {
      // Fail silent per spec: keep the warning, drop the status result.
      setCheck({ kind: 'idle' })
    }
  }

  return (
    <div
      role="note"
      data-testid="chat-guard-banner"
      className="mx-3 mt-2 rounded-2xl border border-[#F3DFA6] bg-[#FEF3C7] px-3 py-2.5 text-[#92400E]"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-[18px]">{GUARD_BANNER_TEXT}</p>
          {guard.passphrase && (
            <p className="text-[13px] font-bold leading-[18px] mt-1" data-testid="chat-guard-passphrase">
              {GUARD_PASSPHRASE_TEXT}
            </p>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={check.kind === 'loading'}
          data-testid="chat-guard-check"
          className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#92400E] text-white text-[13px] font-bold active:scale-[0.97] disabled:opacity-70"
        >
          Check payment status
        </button>
        {check.kind === 'loading' && (
          <span className="skeleton-shimmer inline-block h-5 w-40 rounded-md" aria-label="Checking payment status" role="status" data-testid="chat-guard-loading" />
        )}
      </div>

      {check.kind === 'done' && (
        <div className="mt-2 flex flex-wrap items-center gap-2" role="status" aria-live="polite" data-testid="chat-guard-result">
          <span
            className={
              'inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-full text-[12px] font-bold ' +
              (check.confirmed ? 'bg-[#E3F2E8] text-[#1D6F42]' : 'bg-white text-[#92400E]')
            }
          >
            {check.confirmed && <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />}
            {check.label}
          </span>
          {check.orderId && (
            <Link
              href={'/orders/' + check.orderId}
              className="inline-flex items-center min-h-[44px] px-3 rounded-xl border border-[#92400E] text-[#92400E] text-[13px] font-bold"
            >
              View order
            </Link>
          )}
        </div>
      )}
      {check.kind === 'none' && (
        <div className="mt-2 flex flex-wrap items-center gap-2" role="status" aria-live="polite" data-testid="chat-guard-result">
          <span className="text-[13px] font-semibold">No order found for this chat yet.</span>
          <Link
            href="/orders"
            className="inline-flex items-center min-h-[44px] px-3 rounded-xl border border-[#92400E] text-[#92400E] text-[13px] font-bold"
          >
            View orders
          </Link>
        </div>
      )}
    </div>
  )
}
