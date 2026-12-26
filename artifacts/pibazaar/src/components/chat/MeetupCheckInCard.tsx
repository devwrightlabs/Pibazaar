import { useMemo, useState } from 'react'
import { MapPin, Clock } from 'lucide-react'
import {
  MEETUP_REPLIES,
  checkInPrompt,
  currentMeetupStatus,
  encodeMeetupStatus,
  findMeetupAgreement,
  formatStatusTime,
  isCheckInWindowOpen,
  meetupCardTitle,
  meetupStatuses,
  type ChatMessageLike,
  type MeetupReply,
} from '@/lib/meetupCheckin'

interface MeetupCheckInCardProps {
  messages: ReadonlyArray<ChatMessageLike>
  /** True while the thread is loading — shows a layout-matching shimmer card. */
  loading?: boolean
  currentUserId: string
  /** Posts the encoded status into the existing chat thread. Rejects on failure. */
  sendStatus: (content: string) => Promise<unknown>
  /** Called after a status is posted successfully. */
  onSent?: (reply: MeetupReply) => void
  nowMs?: number
}

/**
 * BN-1 · Pinned "Confirm Before You Go" meetup card shown above the composer.
 * Empty (no meetup agreed) renders nothing.
 */
export default function MeetupCheckInCard({
  messages,
  loading = false,
  currentUserId,
  sendStatus,
  onSent,
  nowMs,
}: MeetupCheckInCardProps) {
  const [pending, setPending] = useState<MeetupReply | null>(null)
  const [failedReply, setFailedReply] = useState<MeetupReply | null>(null)

  const agreement = useMemo(() => findMeetupAgreement(messages), [messages])
  const statuses = useMemo(() => meetupStatuses(messages, agreement), [messages, agreement])
  const current = currentMeetupStatus(statuses)

  if (loading) {
    return (
      <div className="px-3 pt-2" aria-busy="true" aria-label="Loading meetup details" data-testid="meetup-loading">
        <div className="skeleton-shimmer w-full h-[88px] rounded-2xl" />
      </div>
    )
  }

  if (!agreement) return null

  const promptOpen = isCheckInWindowOpen(agreement, nowMs ?? Date.now())

  const submit = async (reply: MeetupReply) => {
    if (pending) return
    setPending(reply)
    setFailedReply(null)
    try {
      await sendStatus(encodeMeetupStatus(reply))
      onSent?.(reply)
    } catch {
      // Preserve the chosen reply so Retry resends the same one.
      setFailedReply(reply)
    } finally {
      setPending(null)
    }
  }

  return (
    <section
      aria-labelledby="meetup-checkin-title"
      data-testid="meetup-card"
      className="mx-3 mt-2 rounded-2xl border border-[#EADFCF] bg-white px-3 py-2.5 shadow-[0_6px_18px_-14px_rgba(74,52,25,0.35)]"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 w-7 h-7 rounded-full bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center shrink-0" aria-hidden="true">
          <MapPin className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="meetup-checkin-title" className="text-[14px] font-bold text-[#182026] leading-5 break-words">
            {meetupCardTitle(agreement)}
          </h2>
          <p className="text-[12px] text-[#5A6570] leading-4 mt-0.5">Confirm before you go so nobody makes a wasted trip.</p>
        </div>
      </div>

      {statuses.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Meetup check-in updates" data-testid="meetup-status-list">
          {statuses.slice(-3).map((s) => (
            <li
              key={s.messageId}
              className="inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-full bg-[#F5EDE0] text-[#182026] text-[12px] font-semibold"
            >
              <Clock className="w-3 h-3 text-[#0F6B73]" aria-hidden="true" />
              <span>
                {s.senderId === currentUserId ? 'You' : 'Them'}: {s.label} · {formatStatusTime(s.at)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {promptOpen && (
        <div className="mt-2">
          <p className="text-[13px] font-semibold text-[#182026]" data-testid="meetup-prompt">
            {checkInPrompt(agreement)}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Meetup check-in replies">
            {MEETUP_REPLIES.map((r) => {
              const selected = current?.reply === r.id && current.senderId === currentUserId
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void submit(r.id)}
                  disabled={pending !== null}
                  aria-pressed={selected}
                  data-testid={'meetup-reply-' + r.id}
                  className={
                    'inline-flex items-center justify-center min-h-[44px] px-3 rounded-xl border text-[13px] font-bold transition active:scale-[0.97] disabled:opacity-60 ' +
                    (selected
                      ? 'bg-[#0F6B73] border-[#0F6B73] text-white'
                      : 'bg-white border-[#0F6B73] text-[#0F6B73]')
                  }
                >
                  {pending === r.id ? 'Sending…' : r.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {failedReply && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#FCE8E6] px-3 py-1.5" role="alert" data-testid="meetup-error">
          <p className="text-[13px] font-semibold text-[#182026]">Couldn&apos;t send your update.</p>
          <button
            type="button"
            onClick={() => void submit(failedReply)}
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#0F6B73] text-white text-[13px] font-bold"
          >
            Retry
          </button>
        </div>
      )}
    </section>
  )
}
