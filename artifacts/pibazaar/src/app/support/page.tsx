/**
 * Support & Feedback Hub — BazaarNet (Ported from PegPay Cycle 3)
 *
 * Tabs: Feature Requests, Bug Reports, My Private Tickets.
 * Supports live upvoting, authenticated submission, private ticket ownership
 * isolation, ticket detail & comments, and all 4 UI states.
 */

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { Link } from 'wouter'
import {
  Bug,
  Lightbulb,
  Lock,
  ThumbsUp,
  MessageSquare,
  Plus,
  Send,
  Mail,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { supportApi } from '@/lib/api/client'
import type { SupportItem, SupportItemKind, SupportComment } from '@/lib/api/types'
import { useStore } from '@/store/useStore'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
  SuccessToast,
} from '@/components/mobile/PhonePrimitives'

type HubTab = 'feature' | 'bug' | 'ticket'

const STATUS_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  open: { bg: '#E6F2F3', fg: '#0F6B73', label: 'Open' },
  triaged: { bg: '#FBEFD9', fg: '#9A6416', label: 'Triaged' },
  in_progress: { bg: '#E8EEF9', fg: '#1E4E8C', label: 'In progress' },
  resolved: { bg: '#E3F2E8', fg: '#1D6F42', label: 'Resolved' },
  closed: { bg: '#ECEAE6', fg: '#5A6570', label: 'Closed' },
}

export default function SupportPage() {
  const { isAuthenticated } = useStore()
  const [tab, setTab] = useState<HubTab>('feature')
  const [items, setItems] = useState<SupportItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [boardAvailable, setBoardAvailable] = useState(true)
  const [toast, setToast] = useState<string | null>(null)

  // New submission drawer
  const [showForm, setShowForm] = useState(false)
  const [formKind, setFormKind] = useState<SupportItemKind>('feature')
  const [formCategory, setFormCategory] = useState('general')
  const [formTitle, setFormTitle] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [failedSubmits, setFailedSubmits] = useState(0)
  const submitRef = useRef<HTMLButtonElement>(null)
  const formErrorRef = useRef<HTMLParagraphElement>(null)
  // Set when the user edits the form after pressing Submit, so a late error
  // does not pull focus away from what they are typing.
  const editedSinceSubmitRef = useRef(false)

  // Expanded item detail & comments
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [commentsByItem, setCommentsByItem] = useState<Record<string, SupportComment[]>>({})
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null)
  const [commentDraft, setCommentDraft] = useState('')
  const [postingComment, setPostingComment] = useState(false)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3200)
  }, [])

  const loadItems = useCallback(async () => {
    if (tab === 'ticket' && !isAuthenticated) {
      setItems([])
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    setBoardAvailable(true)
    try {
      const res = await supportApi.listItems(
        tab === 'ticket'
          ? { scope: 'mine', visibility: 'private' }
          : { kind: tab, scope: 'public' },
      )
      setItems(res.items ?? [])
      setBoardAvailable(res.boardAvailable !== false)
    } catch {
      setError("Couldn't load support items. Check your connection. Your tickets are safe.")
    } finally {
      setLoading(false)
    }
  }, [tab, isAuthenticated])

  useEffect(() => {
    void loadItems()
  }, [loadItems])

  const openNewForm = (kind: SupportItemKind) => {
    setFormKind(kind)
    setFormError(null)
    setShowForm(true)
  }

  useLayoutEffect(() => {
    if (!showForm) return
    const submit = submitRef.current
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Primary"]')
    if (!submit || !nav || nav.getClientRects().length === 0) return
    // Include the raised Sell button, which extends above the navigation bar.
    let limit = nav.getBoundingClientRect().top
    nav.querySelectorAll('a, span').forEach((el) => {
      if (el.getClientRects().length > 0) limit = Math.min(limit, el.getBoundingClientRect().top)
    })
    const overlap = submit.getBoundingClientRect().bottom + 12 - limit
    if (overlap > 0) window.scrollBy({ top: Math.ceil(overlap), behavior: 'instant' })
  }, [showForm, formKind, formError, failedSubmits])

  useLayoutEffect(() => {
    if (!showForm || !formError) return
    const alert = formErrorRef.current
    if (!alert) return
    if (editedSinceSubmitRef.current) return
    alert.focus({ preventScroll: true })
    alert.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [showForm, formKind, formError, failedSubmits])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    editedSinceSubmitRef.current = false
    setFormError(null)
    const failSubmit = (message: string) => {
      setFormError(message)
      setFailedSubmits((count) => count + 1)
    }
    if (!isAuthenticated) {
      failSubmit('Please sign in with Pi first to submit feedback or a private ticket.')
      return
    }
    const title = formTitle.trim()
    const description = formDesc.trim()
    if (title.length < 3) {
      failSubmit('Please enter a title of at least 3 characters.')
      return
    }
    if (description.length < 5) {
      failSubmit('Please share a few details (at least 5 characters).')
      return
    }
    setSubmitting(true)
    try {
      const res = await supportApi.createItem({
        kind: formKind,
        visibility: formKind === 'ticket' ? 'private' : 'public',
        title,
        description,
        category: formCategory,
      })
      setFormTitle('')
      setFormDesc('')
      setShowForm(false)
      if (formKind === tab) {
        setItems((prev) => [res.item, ...prev])
      } else {
        setTab(formKind)
      }
      showToast(
        formKind === 'ticket'
          ? 'Private ticket submitted'
          : formKind === 'bug'
            ? 'Bug report submitted'
            : 'Feature request posted',
      )
    } catch (err) {
      failSubmit(err instanceof Error ? err.message : 'Could not submit right now. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpvote = async (item: SupportItem) => {
    if (!isAuthenticated) {
      showToast('Sign in with Pi to upvote')
      return
    }
    try {
      const res = await supportApi.toggleUpvote(item.id)
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, hasUpvoted: res.upvoted, upvoteCount: res.upvoteCount }
            : it,
        ),
      )
      showToast(res.upvoted ? 'Upvoted' : 'Upvote removed')
    } catch {
      showToast("Couldn't update upvote. Try again.")
    }
  }

  const toggleExpand = async (item: SupportItem) => {
    if (expandedId === item.id) {
      setExpandedId(null)
      return
    }
    setExpandedId(item.id)
    setCommentDraft('')
    setLoadingDetail(item.id)
    try {
      const res = await supportApi.getItem(item.id)
      setCommentsByItem((prev) => ({ ...prev, [item.id]: res.comments ?? [] }))
    } catch {
      setCommentsByItem((prev) => ({ ...prev, [item.id]: prev[item.id] ?? [] }))
    } finally {
      setLoadingDetail(null)
    }
  }

  const handlePostComment = async (itemId: string) => {
    const body = commentDraft.trim()
    if (!body || !isAuthenticated) return
    setPostingComment(true)
    try {
      const res = await supportApi.addComment(itemId, body)
      setCommentsByItem((prev) => ({
        ...prev,
        [itemId]: [...(prev[itemId] ?? []), res.comment],
      }))
      setCommentDraft('')
      showToast('Reply posted')
    } catch {
      showToast("Couldn't post reply. Try again.")
    } finally {
      setPostingComment(false)
    }
  }

  return (
    <PhoneScreen
      title="Support & Feedback"
      subtitle="Vote on features, report bugs, or open a private ticket"
      backHref="/"
      bottomClearance={showForm ? 140 : 112}
      rightSlot={
        <button
          type="button"
          onClick={() => openNewForm(tab)}
          className="inline-flex items-center gap-1 h-11 min-h-[44px] px-3 rounded-xl bg-[#0F6B73] text-white text-[13px] font-semibold active:scale-95 transition-transform"
        >
          <Plus className="w-4 h-4" />
          New
        </button>
      }
    >
      <div className="space-y-4">
        {/* 3-Tab Switcher */}
        <div
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#F5EDE0]"
          role="tablist"
          aria-label="Support hub sections"
        >
          {(
            [
              { key: 'feature', label: 'Features', Icon: Lightbulb },
              { key: 'bug', label: 'Bugs', Icon: Bug },
              { key: 'ticket', label: 'My Tickets', Icon: Lock },
            ] as const
          ).map(({ key, label, Icon }) => {
            const active = tab === key
            return (
              <button
                key={key}
                id={`support-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`support-panel-${key}`}
                onClick={() => setTab(key)}
                className="flex items-center justify-center gap-1.5 h-11 min-h-[44px] rounded-xl text-[13px] font-semibold transition-colors"
                style={{
                  backgroundColor: active ? '#FFFFFF' : 'transparent',
                  color: active ? '#0F6B73' : '#5A6570',
                  boxShadow: active ? '0 1px 3px rgba(24,32,38,0.08)' : 'none',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        {/* Submission Form */}
        {showForm && (
          <form
            onSubmit={handleCreate}
            className="p-4 rounded-2xl bg-[#F5EDE0] border border-[#E2D7C5] space-y-2"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold font-heading text-[#182026]">
                Submit to Support Hub
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 -my-2 text-[13px] font-medium text-[#5A6570]"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: 'feature', label: 'Feature' },
                  { key: 'bug', label: 'Bug' },
                  { key: 'ticket', label: 'Private Ticket' },
                ] as const
              ).map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFormKind(key)}
                  className="h-11 min-h-[44px] rounded-xl text-[12px] font-semibold border transition-colors"
                  style={{
                    backgroundColor: formKind === key ? '#0F6B73' : '#FFFFFF',
                    color: formKind === key ? '#FFFFFF' : '#182026',
                    borderColor: formKind === key ? '#0F6B73' : '#E2D7C5',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#5A6570] mb-1">
                Category
              </label>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-white border border-[#E2D7C5] text-[14px] text-[#182026]"
              >
                <option value="general">General</option>
                <option value="escrow">Escrow &amp; Payments</option>
                <option value="listings">Listings &amp; Discovery</option>
                <option value="messaging">Buyer / Seller Chat</option>
                <option value="account">Pi Auth &amp; Account</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#5A6570] mb-1">
                Title
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => {
                  editedSinceSubmitRef.current = true
                  setFormTitle(e.target.value)
                }}
                placeholder={
                  formKind === 'ticket'
                    ? 'e.g. Question about escrow order #104'
                    : formKind === 'bug'
                      ? 'e.g. Photo upload stalled on mobile'
                      : 'e.g. Add local island pickup filter'
                }
                maxLength={160}
                className="w-full h-11 px-3 rounded-xl bg-white border border-[#E2D7C5] text-[14px] text-[#182026] placeholder:text-[#5A6570]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#5A6570] mb-1">
                Details
              </label>
              <textarea
                rows={3}
                value={formDesc}
                onChange={(e) => {
                  editedSinceSubmitRef.current = true
                  setFormDesc(e.target.value)
                }}
                placeholder="Share what happened or what you'd like to see..."
                maxLength={4000}
                className="w-full p-3 rounded-xl bg-white border border-[#E2D7C5] text-[14px] text-[#182026] placeholder:text-[#5A6570]"
              />
            </div>

            {formKind === 'ticket' && (
              <p className="text-[12px] text-[#5A6570] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#0F6B73]" />
                Private tickets are visible only to you and BazaarNet support.
              </p>
            )}

            {formError && (
              <p ref={formErrorRef} role="alert" tabIndex={-1} className="text-[13px] font-medium text-[#C62828] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-[#0F6B73]" style={{ scrollMarginTop: 'calc(72px + env(safe-area-inset-top))', scrollMarginBottom: 'calc(110px + env(safe-area-inset-bottom))' }}>
                {formError}
              </p>
            )}

            <button
              ref={submitRef}
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#0F6B73] text-white font-semibold text-[15px] disabled:opacity-60"
            >
              {submitting ? 'Submitting…' : 'Submit'}
            </button>
          </form>
        )}

        {/* List / 4-State Handling */}
        {(['feature', 'bug', 'ticket'] as const).filter((key) => key !== tab).map((key) => (
          <div
            key={key}
            id={`support-panel-${key}`}
            role="tabpanel"
            aria-labelledby={`support-tab-${key}`}
            hidden
          />
        ))}
        <div
          id={`support-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`support-tab-${tab}`}
        >
        {loading ? (
          <SkeletonList rows={3} />
        ) : tab === 'ticket' && !isAuthenticated ? (
          <EmptyStateCard
            icon={<Lock className="w-7 h-7" />}
            title="Sign in for private tickets"
            description="Your private support tickets are protected and visible only to your Pi account."
            ctaLabel="Sign in with Pi"
            ctaHref="/login"
          />
        ) : error ? (
          <ErrorStateCard
            title="Couldn't load support hub"
            description={error}
            onRetry={loadItems}
          />
        ) : !boardAvailable && tab !== 'ticket' ? (
          <div data-testid="support-board-unavailable">
            <EmptyStateCard
              icon={<Lightbulb className="w-7 h-7" />}
              title="The public support board isn't open yet"
              description="Bug reports and feature requests can't be shown or posted on this site right now. Check back soon, or keep browsing the marketplace."
              ctaLabel="Browse the marketplace"
              ctaHref="/marketplace"
            />
          </div>
        ) : items.length === 0 ? (
          <EmptyStateCard
            icon={
              tab === 'bug' ? (
                <Bug className="w-7 h-7" />
              ) : tab === 'ticket' ? (
                <Lock className="w-7 h-7" />
              ) : (
                <Lightbulb className="w-7 h-7" />
              )
            }
            title={
              tab === 'ticket'
                ? 'No private tickets yet'
                : tab === 'bug'
                  ? 'No open bug reports'
                  : 'No feature requests yet'
            }
            description={
              tab === 'ticket'
                ? 'Need help with an order, escrow, or account? Open a private ticket anytime.'
                : 'Be the first Pioneer to share an idea or report an issue.'
            }
            ctaLabel={tab === 'ticket' ? 'Open private ticket' : 'Post first item'}
            onCta={() => openNewForm(tab)}
          />
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const st = STATUS_STYLE[item.status] ?? STATUS_STYLE.open
              const isOpen = expandedId === item.id
              const comments = commentsByItem[item.id] ?? []
              return (
                <article
                  key={item.id}
                  className="p-4 rounded-2xl bg-[#F5EDE0] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{ backgroundColor: st.bg, color: st.fg }}
                        >
                          {st.label}
                        </span>
                        <span className="text-[11px] font-medium text-[#5A6570] capitalize">
                          {item.category}
                        </span>
                        {item.visibility === 'private' && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F6B73]">
                            <Lock className="w-3 h-3" /> Private
                          </span>
                        )}
                      </div>
                      <h3 className="text-[15px] font-semibold text-[#182026] leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[13px] text-[#5A6570] leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    {item.visibility === 'public' && (
                      <button
                        type="button"
                        onClick={() => void handleUpvote(item)}
                        aria-label={`Upvote ${item.title}`}
                        className="shrink-0 flex flex-col items-center justify-center w-12 h-14 rounded-xl border transition-colors active:scale-95"
                        style={{
                          backgroundColor: item.hasUpvoted ? '#0F6B73' : '#FFFFFF',
                          color: item.hasUpvoted ? '#FFFFFF' : '#182026',
                          borderColor: item.hasUpvoted ? '#0F6B73' : '#E2D7C5',
                        }}
                      >
                        <ThumbsUp className="w-4 h-4" />
                        <span className="text-[12px] font-bold mt-0.5">{item.upvoteCount}</span>
                      </button>
                    )}
                  </div>

                  {item.adminNote && (
                    <div className="p-2.5 rounded-xl bg-white border border-[#E2D7C5] text-[12px] text-[#182026]">
                      <span className="font-semibold text-[#0F6B73]">BazaarNet note: </span>
                      {item.adminNote}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleExpand(item)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0F6B73]"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{isOpen ? 'Hide replies' : 'View replies'}</span>
                    {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {isOpen && (
                    <div className="pt-2 border-t border-[#182026]/10 space-y-2.5">
                      {loadingDetail === item.id ? (
                        <p className="text-[12px] text-[#5A6570]">Loading replies…</p>
                      ) : comments.length === 0 ? (
                        <p className="text-[12px] text-[#5A6570]">No replies yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {comments.map((c) => (
                            <div
                              key={c.id}
                              className="p-2.5 rounded-xl bg-white text-[13px] text-[#182026]"
                            >
                              <div className="flex items-center justify-between text-[11px] text-[#5A6570] mb-0.5">
                                <span className="font-semibold text-[#0F6B73]">
                                  {c.isAdmin ? 'BazaarNet Support' : 'Pioneer'}
                                </span>
                                <span>{new Date(c.createdAt).toLocaleDateString()}</span>
                              </div>
                              <p>{c.body}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {isAuthenticated && (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder="Add a reply…"
                            className="flex-1 h-10 px-3 rounded-xl bg-white border border-[#E2D7C5] text-[13px] text-[#182026] placeholder:text-[#5A6570]"
                          />
                          <button
                            type="button"
                            disabled={postingComment || !commentDraft.trim()}
                            onClick={() => void handlePostComment(item.id)}
                            className="h-10 px-3 rounded-xl bg-[#0F6B73] text-white disabled:opacity-50"
                            aria-label="Send reply"
                          >
                            <Send className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
        </div>

        {/* Direct Email & Policy Fallback */}
        <section className="p-4 rounded-2xl bg-[#F5EDE0] space-y-2">
          <div className="flex items-center gap-2 text-[#182026] font-semibold text-[14px]">
            <Mail className="w-4 h-4 text-[#0F6B73]" />
            <span>Direct email support</span>
          </div>
          <p className="text-[13px] text-[#5A6570]">
            Prefer email? Reach us anytime at{' '}
            <a href="mailto:devwrightlabs@gmail.com" className="inline-flex items-center min-h-[44px] px-1 font-semibold text-[#0F6B73] underline">
              devwrightlabs@gmail.com
            </a>
            . Include your Pi username and order ID if applicable.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-[13px] font-semibold text-[#0F6B73]">
            <Link href="/refund" className="inline-flex items-center min-h-[44px] px-1 hover:underline">Refund Policy</Link>
            <Link href="/terms" className="inline-flex items-center min-h-[44px] px-1 hover:underline">Terms of Service</Link>
            <Link href="/privacy" className="inline-flex items-center min-h-[44px] px-1 hover:underline">Privacy Policy</Link>
          </div>
        </section>
      </div>

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </PhoneScreen>
  )
}
