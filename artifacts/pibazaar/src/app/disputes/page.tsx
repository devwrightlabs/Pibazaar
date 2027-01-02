import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/store/useStore'
import { ShieldAlert, Plus, Paperclip, Clock } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type {
  Dispute,
  DisputeEvidence,
  DisputeTimelineEvent,
  DisputeReasonCode,
} from '@/lib/api/types'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
  SuccessToast,
} from '@/components/mobile/PhonePrimitives'

const STATUS_BADGE: Record<string, string> = {
  open: 'bg-[#FCE8E6] text-[#C62828]',
  evidence_requested: 'bg-[#F5EDE0] text-[#182026]',
  under_review: 'bg-[#F5EDE0] text-[#0F6B73]',
  resolved_buyer: 'bg-[#E3F2E8] text-[#1D6F42]',
  resolved_seller: 'bg-[#E3F2E8] text-[#1D6F42]',
  closed: 'bg-[#E3F2E8] text-[#1D6F42]',
}

export default function DisputesPage() {
  const { isAuthenticated } = useStore()
  const [disputes, setDisputes] = useState<Dispute[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<{
    dispute: Dispute
    evidence: DisputeEvidence[]
    timeline: DisputeTimelineEvent[]
  } | null>(null)

  const [escrowId, setEscrowId] = useState('')
  const [reasonCode, setReasonCode] = useState<DisputeReasonCode>('item_not_received')
  const [description, setDescription] = useState('')
  const [evidenceUrl, setEvidenceUrl] = useState('')
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const flashToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2600)
  }

  const loadList = useCallback(async () => {
    if (!isAuthenticated) {
      setDisputes([])
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.listDisputes()
      setDisputes(res.disputes)
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401) {
        setDisputes([])
      } else {
        setError("Couldn't load disputes. Check your connection. Your cases are safe.")
      }
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    void loadList()
  }, [loadList])

  async function loadDetail(id: string) {
    setBusy(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.getDisputeDetail(id)
      setSelectedId(id)
      setDetail({ dispute: res.dispute, evidence: res.evidence, timeline: res.timeline })
    } catch {
      setError("Couldn't load dispute timeline. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  async function handleOpen(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.createDispute({
        escrowId: escrowId.trim(),
        reasonCode,
        description: description.trim(),
      })
      setEscrowId('')
      setDescription('')
      setShowForm(false)
      flashToast('Dispute opened')
      await loadList()
      await loadDetail(res.dispute.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open dispute')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddEvidence(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedId) return
    setBusy(true)
    setError(null)
    try {
      await marketplaceFeaturesApi.addDisputeEvidence(selectedId, {
        evidenceType: 'photo',
        fileUrl: evidenceUrl.trim(),
        caption: caption.trim() || undefined,
      })
      setEvidenceUrl('')
      setCaption('')
      flashToast('Evidence uploaded')
      await loadDetail(selectedId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload evidence')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PhoneScreen
      title="Dispute Center"
      subtitle="Escrow protection, evidence & timeline"
      backHref="/orders"
      rightSlot={
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1 h-11 min-h-[44px] px-3.5 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold active:scale-95 transition"
        >
          <Plus className="w-4 h-4 text-[#0F6B73]" />
          Open
        </button>
      }
    >
      {showForm && (
        <form onSubmit={handleOpen} className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3">
          <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
            Open an escrow dispute
          </h2>
          <label className="block text-[13px] font-medium text-[#5A6570]">
            Order / Escrow ID
            <input
              type="text"
              placeholder="Paste order UUID"
              value={escrowId}
              onChange={(e) => setEscrowId(e.target.value)}
              required
              className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px]"
            />
          </label>
          <label className="block text-[13px] font-medium text-[#5A6570]">
            Reason
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as DisputeReasonCode)}
              className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px]"
            >
              <option value="item_not_received">Item not received</option>
              <option value="item_not_as_described">Item not as described</option>
              <option value="damaged_in_transit">Damaged in transit</option>
              <option value="counterfeit_or_prohibited">Counterfeit or prohibited</option>
              <option value="seller_unresponsive">Seller unresponsive</option>
              <option value="buyer_unresponsive">Buyer unresponsive</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="block text-[13px] font-medium text-[#5A6570]">
            What happened?
            <textarea
              rows={3}
              placeholder="Share clear details (at least 10 characters)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              className="mt-1 w-full p-3 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px]"
            />
          </label>
          <div className="flex items-center justify-between pt-2 gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] text-[14px] font-medium text-[#5A6570] px-3 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-semibold transition"
            >
              {busy ? 'Opening...' : 'Open dispute'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonList rows={3} />
      ) : error ? (
        <ErrorStateCard
          title="Couldn't load disputes"
          description={error}
          onRetry={loadList}
        />
      ) : disputes.length === 0 ? (
        <EmptyStateCard
          icon={<ShieldAlert className="w-7 h-7" />}
          title="No open disputes"
          description="Your Pi escrow orders are protected. Open a case if an order arrives damaged or missing."
          ctaLabel="Open a dispute"
          onCta={() => setShowForm(true)}
        />
      ) : (
        <div className="space-y-3">
          {disputes.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => loadDetail(d.id)}
              className="w-full text-left p-4 rounded-2xl bg-[#F5EDE0] space-y-2 active:scale-[0.99] transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold text-[#182026] capitalize">
                  {d.reasonCode.replaceAll('_', ' ')}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${
                    STATUS_BADGE[d.status] || 'bg-[#FFFFFF] text-[#182026]'
                  }`}
                >
                  {d.status.replaceAll('_', ' ')}
                </span>
              </div>
              <p className="text-[14px] text-[#5A6570] line-clamp-2">{d.description}</p>
            </button>
          ))}
        </div>
      )}

      {detail && (
        <section className="p-4 rounded-2xl bg-[#F5EDE0] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
              Case timeline
            </h2>
            <span className="text-[12px] font-semibold text-[#0F6B73] uppercase">
              {detail.dispute.status.replaceAll('_', ' ')}
            </span>
          </div>
          <p className="text-[14px] text-[#182026]">{detail.dispute.description}</p>

          <div className="space-y-2">
            <h3 className="text-[13px] font-semibold text-[#5A6570] flex items-center gap-1.5">
              <Paperclip className="w-4 h-4 text-[#0F6B73]" />
              Evidence ({detail.evidence.length})
            </h3>
            {detail.evidence.map((ev) => (
              <div key={ev.id} className="p-3 rounded-xl bg-[#FFFFFF] text-[13px]">
                <a
                  href={ev.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#0F6B73] underline break-all"
                >
                  {ev.caption || ev.fileUrl}
                </a>
              </div>
            ))}
            <form onSubmit={handleAddEvidence} className="space-y-2 pt-2">
              <input
                type="url"
                placeholder="Evidence photo URL (https://...)"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                required
                className="w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[14px]"
              />
              <input
                type="text"
                placeholder="Short caption (optional)"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[14px]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[14px] font-semibold"
              >
                Upload evidence
              </button>
            </form>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#182026]/10">
            <h3 className="text-[13px] font-semibold text-[#5A6570] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#0F6B73]" />
              Timeline
            </h3>
            <ol className="space-y-2">
              {detail.timeline.map((ev) => (
                <li key={ev.id} className="p-3 rounded-xl bg-[#FFFFFF] text-[13px]">
                  <p className="font-semibold text-[#182026]">{ev.summary}</p>
                  <p className="text-[12px] text-[#5A6570] mt-0.5">
                    {new Date(ev.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </PhoneScreen>
  )
}
