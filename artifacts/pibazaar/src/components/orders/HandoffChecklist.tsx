import { useEffect, useMemo, useState } from 'react'
import { Link } from 'wouter'
import { Check, ClipboardCheck } from 'lucide-react'
import { listingsApi } from '@/lib/api/client'
import type { Listing } from '@/lib/api/types'
import {
  buildHandoffChecklist,
  checklistHelperText,
  checklistVerdict,
  isChecklistComplete,
  toggleChecklistRow,
  type ChecklistState,
} from '@/lib/handoffChecklist'

interface HandoffChecklistProps {
  listingId: string
  /** Opens the existing dispute path. */
  onSomethingWrong: () => void
  /** Reports whether the buyer may confirm (all rows checked). */
  onReadyChange: (ready: boolean) => void
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; listing: Listing }

/**
 * BN-3 · Buyer handoff checklist. The parent keeps "Item matches — confirm"
 * disabled until onReadyChange(true).
 */
export default function HandoffChecklist({ listingId, onSomethingWrong, onReadyChange }: HandoffChecklistProps) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' })
  const [state, setState] = useState<ChecklistState>({})
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoad({ kind: 'loading' })
    listingsApi
      .get(listingId)
      .then((res) => {
        if (active) setLoad({ kind: 'ready', listing: res.listing })
      })
      .catch(() => {
        if (active) setLoad({ kind: 'error' })
      })
    return () => {
      active = false
    }
  }, [listingId, attempt])

  const rows = useMemo(() => (load.kind === 'ready' ? buildHandoffChecklist(load.listing) : []), [load])
  const complete = isChecklistComplete(rows, state)


  return (
    <section
      aria-labelledby="handoff-checklist-title"
      data-testid="handoff-checklist"
      className="rounded-2xl border border-[#EADFCF] bg-white p-4"
    >
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-full bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center shrink-0" aria-hidden="true">
          <ClipboardCheck className="w-4 h-4" />
        </span>
        <h2 id="handoff-checklist-title" className="text-[16px] font-bold text-[#182026]">
          Check the item before you confirm
        </h2>
      </div>

      {load.kind === 'loading' && (
        <div className="mt-3 space-y-2" aria-busy="true" aria-label="Loading listing details" data-testid="handoff-loading">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton-shimmer w-full h-12 rounded-xl" />
          ))}
        </div>
      )}

      {load.kind === 'error' && (
        <div className="mt-3 rounded-xl bg-[#FCE8E6] p-3" role="alert" data-testid="handoff-error">
          <p className="text-[14px] font-semibold text-[#182026]">Couldn&apos;t load the listing details.</p>
          <button
            type="button"
            onClick={() => setAttempt((a) => a + 1)}
            className="mt-2 inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#0F6B73] text-white text-[14px] font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {load.kind === 'ready' && rows.length === 0 && (
        <div className="mt-3" data-testid="handoff-empty">
          <p className="text-[14px] text-[#5A6570]">Ask the seller to confirm condition in chat.</p>
          <Link
            href="/messages"
            className="mt-2 inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-[#0F6B73] text-[#0F6B73] text-[14px] font-bold"
          >
            Message seller
          </Link>
        </div>
      )}

      {load.kind === 'ready' && rows.length > 0 && (
        <>
          <p
            className={
              'mt-3 inline-flex items-center min-h-[32px] px-3 rounded-full text-[13px] font-bold ' +
              (complete ? 'bg-[#E3F2E8] text-[#1D6F42]' : 'bg-[#F5EDE0] text-[#9A4A26]')
            }
            role="status"
            aria-live="polite"
            data-testid="handoff-verdict"
          >
            {checklistVerdict(rows, state)}
          </p>
          <ul className="mt-3 space-y-2">
            {rows.map((row) => {
              const checked = state[row.id] === true
              return (
                <li key={row.id}>
                  <label
                    className={
                      'flex items-start gap-3 min-h-[48px] w-full px-3 py-2.5 rounded-xl border cursor-pointer ' +
                      (checked ? 'border-[#0F6B73] bg-[#F5EDE0]/60' : 'border-[#EADFCF] bg-white')
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = toggleChecklistRow(state, row.id, e.target.checked)
                        setState(next)
                        onReadyChange(isChecklistComplete(rows, next))
                      }}
                      className="mt-0.5 w-6 h-6 shrink-0 accent-[#0F6B73]"
                      data-testid={'handoff-row-' + row.id}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold text-[#182026] leading-5">{row.label}</span>
                      <span className="block text-[12px] text-[#5A6570] leading-4 mt-0.5 break-words">{row.detail}</span>
                    </span>
                    {checked && <Check className="w-4 h-4 mt-1 text-[#0F6B73] shrink-0" aria-hidden="true" />}
                  </label>
                </li>
              )
            })}
          </ul>
          <p id="handoff-confirm-help" className="mt-3 text-[13px] text-[#5A6570]" data-testid="handoff-helper">
            {checklistHelperText(rows, state)}
          </p>
        </>
      )}

      <button
        type="button"
        onClick={onSomethingWrong}
        data-testid="handoff-something-wrong"
        className="mt-3 inline-flex items-center justify-center min-h-[44px] w-full px-4 rounded-xl border border-[#9A4A26] text-[#9A4A26] text-[14px] font-bold"
      >
        Something&apos;s wrong
      </button>
    </section>
  )
}
