import { useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ShieldCheck, Lock, Truck, Download, X, ChevronRight } from 'lucide-react'

interface EscrowProtectionSheetProps {
  open: boolean
  onClose: () => void
  /** Formatted Pi price, e.g. "42 Pi". */
  piText: string
  isDigital: boolean
  sample: boolean
}

/**
 * EscrowProtectionSheet — mobile bottom sheet explaining how Pi escrow protects
 * this purchase. Opened from the "Pi Escrow protected" pill beside the price.
 * Accessible dialog: labelled, Escape closes, focus moves to Close on open and
 * returns to the trigger on close, Tab is kept inside the sheet.
 */
export default function EscrowProtectionSheet({ open, onClose, piText, isDigital, sample }: EscrowProtectionSheetProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const t = window.setTimeout(() => closeRef.current?.focus(), 30)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focusables = [...panelRef.current.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])')]
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      returnFocusRef.current?.focus?.()
    }
  }, [open, onClose])

  const steps = [
    { Icon: Lock, title: 'You pay in Pi into escrow', text: 'Your ' + piText + " is held safely. The seller can't withdraw it yet." },
    {
      Icon: isDigital ? Download : Truck,
      title: isDigital ? 'Seller delivers digitally' : 'Seller ships or meets you',
      text: isDigital ? 'You receive the digital item and check it matches the listing.' : 'Track shipping or arrange a local meetup with the seller.',
    },
    { Icon: ShieldCheck, title: 'You confirm, funds release', text: 'Release payment only when you are happy. Open a dispute if something is wrong.' },
  ]

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-end justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button
            type="button"
            aria-label="Close escrow protection details"
            tabIndex={-1}
            onClick={onClose}
            className="absolute inset-0 bg-[#182026]/55 backdrop-blur-[2px]"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="escrow-sheet-title"
            data-testid="escrow-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="relative w-full max-w-[480px] rounded-t-[28px] bg-white px-5 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-[0_-18px_40px_-20px_rgba(24,32,38,0.45)] max-h-[88dvh] overflow-y-auto"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#E2D7C5]" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-[#0F6B73] text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="escrow-sheet-title" className="text-[18px] leading-[24px] font-bold font-heading text-[#182026]">
                    Pi Escrow Protection
                  </h2>
                  <p className="text-[13px] text-[#5A6570]">Non-custodial. You stay in control until you confirm.</p>
                </div>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-[#F5EDE0] text-[#182026] flex items-center justify-center active:scale-95 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <ol className="mt-4 space-y-3">
              {steps.map(({ Icon, title, text }, i) => (
                <li key={title} className="flex gap-3 rounded-2xl bg-[#F1F8F7] border border-[#CFE3E2] p-3">
                  <span className="w-8 h-8 rounded-full bg-white border border-[#CFE3E2] text-[#0F6B73] flex items-center justify-center shrink-0 text-[13px] font-bold">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#182026]">
                      <span className="sr-only">{'Step ' + (i + 1) + ': '}</span>
                      {title}
                    </p>
                    <p className="text-[13px] leading-[18px] text-[#3F4A52]">{text}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-4 rounded-2xl bg-[#F5EDE0] border border-[#E2D7C5] p-3 flex items-center justify-between gap-3">
              <span className="text-[13px] font-semibold text-[#5A6570]">Held in escrow</span>
              <span className="text-[18px] font-bold font-heading text-[#182026] whitespace-nowrap">{piText}</span>
            </div>

            {sample && (
              <p className="mt-3 text-center text-[13px] font-semibold text-[#7A4E10]">Preview sample listing — checkout disabled</p>
            )}

            <button
              type="button"
              onClick={onClose}
              className="mt-4 w-full h-12 min-h-[48px] rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold active:scale-[0.98] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
            >
              Got it
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

interface EscrowProtectionPillProps {
  onOpen: () => void
  expanded: boolean
}

/** Tappable trust pill shown beside the Pi price on the listing page. */
export function EscrowProtectionPill({ onOpen, expanded }: EscrowProtectionPillProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label="Pi Escrow protected — see how escrow protects this purchase"
      data-testid="escrow-pill"
      className="inline-flex items-center gap-1.5 h-11 min-h-[44px] pl-3 pr-2 rounded-full bg-[#F1F8F7] border border-[#CFE3E2] text-[13px] font-bold text-[#0B555C] active:scale-[0.97] transition-transform focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
    >
      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
      Pi Escrow protected
      <ChevronRight className="w-4 h-4" aria-hidden="true" />
    </button>
  )
}
