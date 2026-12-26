
import { formatPi } from '@/lib/formatPi'

interface PaymentBreakdownProps {
  amountPi: number
}

export default function PaymentBreakdown({ amountPi }: PaymentBreakdownProps) {
  const fee = parseFloat((amountPi * 0.025).toFixed(6))
  const total = parseFloat((amountPi + fee).toFixed(6))

  return (
    <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'var(--color-card-bg)', border: '1px solid rgba(255,255,255,0.08)' }}>
      <h3 className="font-semibold text-sm" style={{ color: 'var(--color-text)', fontFamily: 'Sora, sans-serif' }}>
        Payment Breakdown
      </h3>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between items-center">
          <span style={{ color: 'var(--color-subtext)' }}>Item price</span>
          <span style={{ color: 'var(--color-text)' }}>{formatPi(amountPi)} Pi</span>
        </div>
        <div className="flex justify-between items-center">
          <span style={{ color: 'var(--color-subtext)' }}>Escrow fee (2.5%)</span>
          <span style={{ color: 'var(--color-subtext)' }}>{formatPi(fee)} Pi</span>
        </div>
        <div className="border-t pt-2" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
          <div className="flex justify-between items-center">
            <span className="font-semibold" style={{ color: 'var(--color-text)' }}>Total</span>
            <span className="font-bold" style={{ color: 'var(--color-gold)' }}>{formatPi(total)} Pi</span>
          </div>
        </div>
      </div>
    </div>
  )
}
