/**
 * BN-1 · "Confirm Before You Go" meetup check-in — pure helpers.
 *
 * Persistence uses existing chat message storage (no migration):
 *  - A meetup agreement is a chat message. Structured form:
 *      "Meetup · Sat 3:00 PM · Library entrance"
 *    Natural form is also detected, e.g. "Let's meet Saturday at 3pm at the library".
 *  - A check-in reply is posted as a chat message both sides can read:
 *      "Meetup check-in: I'm on my way"
 *
 * All functions are pure so they can be unit tested without the DOM.
 */

export type MeetupReply = 'on_my_way' | 'running_late' | 'reschedule'

export const MEETUP_REPLIES: ReadonlyArray<{ id: MeetupReply; label: string }> = [
  { id: 'on_my_way', label: "I'm on my way" },
  { id: 'running_late', label: 'Running late' },
  { id: 'reschedule', label: 'Need to reschedule' },
]

export const MEETUP_STATUS_PREFIX = 'Meetup check-in:'

/** Lead time before the meetup at which the "Still on for …?" prompt appears. */
export const MEETUP_LEAD_MS = 24 * 60 * 60 * 1000
/** Keep the prompt visible this long after the meetup time has passed. */
export const MEETUP_GRACE_MS = 3 * 60 * 60 * 1000

export interface ChatMessageLike {
  id: string
  senderId: string
  content: string
  createdAt: string
}

export interface MeetupAgreement {
  messageId: string
  /** Human label for the agreed time, e.g. "Sat 3:00 PM". */
  whenLabel: string
  /** Agreed place, or empty string when none was stated. */
  place: string
  /** Resolved epoch ms of the meetup, or null when it cannot be resolved. */
  atMs: number | null
  agreedAt: string
}

export interface MeetupStatus {
  messageId: string
  senderId: string
  reply: MeetupReply
  label: string
  at: string
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function meetupReplyLabel(reply: MeetupReply): string {
  return MEETUP_REPLIES.find((r) => r.id === reply)?.label ?? reply
}

export function encodeMeetupStatus(reply: MeetupReply): string {
  return MEETUP_STATUS_PREFIX + ' ' + meetupReplyLabel(reply)
}

export function parseMeetupStatus(content: string): MeetupReply | null {
  const text = String(content ?? '').trim()
  if (!text.toLowerCase().startsWith(MEETUP_STATUS_PREFIX.toLowerCase())) return null
  const rest = text.slice(MEETUP_STATUS_PREFIX.length).trim().toLowerCase().replace(/[.!]+$/, '')
  for (const r of MEETUP_REPLIES) {
    if (rest === r.label.toLowerCase()) return r.id
  }
  if (rest === 'on my way') return 'on_my_way'
  return null
}

interface ParsedTime {
  hour: number
  minute: number
  label: string
  index: number
  length: number
}

function parseTime(text: string): ParsedTime | null {
  // 3pm, 3 pm, 3:00 PM, 3.30pm
  const ampm = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(text)
  if (ampm) {
    let hour = Number(ampm[1])
    const minute = ampm[2] ? Number(ampm[2]) : 0
    if (hour >= 1 && hour <= 12 && minute <= 59) {
      const pm = ampm[3].toLowerCase() === 'pm'
      const h24 = (hour % 12) + (pm ? 12 : 0)
      return {
        hour: h24,
        minute,
        label: hour + ':' + String(minute).padStart(2, '0') + ' ' + (pm ? 'PM' : 'AM'),
        index: ampm.index,
        length: ampm[0].length,
      }
    }
  }
  // 24h "15:00" or "at 15:30"
  const h24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text)
  if (h24) {
    const hour = Number(h24[1])
    const minute = Number(h24[2])
    const pm = hour >= 12
    const h12 = hour % 12 === 0 ? 12 : hour % 12
    return {
      hour,
      minute,
      label: h12 + ':' + String(minute).padStart(2, '0') + ' ' + (pm ? 'PM' : 'AM'),
      index: h24.index,
      length: h24[0].length,
    }
  }
  if (/\bnoon\b/i.test(text)) {
    const i = text.toLowerCase().indexOf('noon')
    return { hour: 12, minute: 0, label: '12:00 PM', index: i, length: 4 }
  }
  return null
}

interface ParsedDay {
  kind: 'today' | 'tomorrow' | 'weekday'
  weekday?: number
  label: string
}

function parseDay(text: string): ParsedDay | null {
  const lower = text.toLowerCase()
  if (/\btoday\b|\btonight\b/.test(lower)) return { kind: 'today', label: 'Today' }
  if (/\btomorrow\b/.test(lower)) return { kind: 'tomorrow', label: 'Tomorrow' }
  const wd = /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(day|nesday|sday|urday)?\b/.exec(lower)
  if (wd) {
    const key = wd[1]
    const idx = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(key)
    if (idx >= 0) return { kind: 'weekday', weekday: idx, label: DAY_SHORT[idx] }
  }
  return null
}

/** Resolve a day + time to epoch ms relative to the message time (local time). */
export function resolveMeetupTime(day: ParsedDay | null, time: { hour: number; minute: number } | null, referenceMs: number): number | null {
  if (!time || !Number.isFinite(referenceMs)) return null
  const ref = new Date(referenceMs)
  const candidate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), time.hour, time.minute, 0, 0)
  if (!day || day.kind === 'today') {
    if (!day && candidate.getTime() < referenceMs - 60 * 60 * 1000) candidate.setDate(candidate.getDate() + 1)
    return candidate.getTime()
  }
  if (day.kind === 'tomorrow') {
    candidate.setDate(candidate.getDate() + 1)
    return candidate.getTime()
  }
  const target = day.weekday ?? ref.getDay()
  let diff = (target - ref.getDay() + 7) % 7
  if (diff === 0 && candidate.getTime() < referenceMs - 60 * 60 * 1000) diff = 7
  candidate.setDate(candidate.getDate() + diff)
  return candidate.getTime()
}

function cleanPlace(raw: string): string {
  return raw
    .replace(/[?!.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/** Detect a meetup agreement in one message. Returns null when none. */
export function detectMeetupAgreement(message: ChatMessageLike): MeetupAgreement | null {
  const content = String(message?.content ?? '').trim()
  if (!content || parseMeetupStatus(content)) return null
  const refMs = Date.parse(message.createdAt)

  // Structured: "Meetup · Sat 3:00 PM · Library entrance"
  const structured = /^meetup\s*[·|\-]\s*([^·|]+?)\s*(?:[·|]\s*(.+))?$/i.exec(content)
  if (structured) {
    const when = structured[1].trim()
    const time = parseTime(when)
    const day = parseDay(when)
    return {
      messageId: message.id,
      whenLabel: when,
      place: cleanPlace(structured[2] ?? ''),
      atMs: resolveMeetupTime(day, time, refMs),
      agreedAt: message.createdAt,
    }
  }

  // Natural: must mention meeting AND include a time.
  if (!/\b(meet|meetup|meet-up|meeting up|pick ?up|handoff|hand off)\b/i.test(content)) return null
  const time = parseTime(content)
  if (!time) return null
  const day = parseDay(content)
  const whenLabel = (day ? day.label + ' ' : '') + time.label

  let place = ''
  const atPlace = /\b(?:at|by|near|outside|in front of)\s+(?!\d)([A-Za-z][^,.?!]{1,60})/i.exec(content)
  if (atPlace) place = cleanPlace(atPlace[1])

  return {
    messageId: message.id,
    whenLabel,
    place,
    atMs: resolveMeetupTime(day, time, refMs),
    agreedAt: message.createdAt,
  }
}

/** Latest meetup agreement in a thread (later agreements replace earlier ones). */
export function findMeetupAgreement(messages: ReadonlyArray<ChatMessageLike>): MeetupAgreement | null {
  let latest: MeetupAgreement | null = null
  for (const m of messages ?? []) {
    const found = detectMeetupAgreement(m)
    if (found) latest = found
  }
  return latest
}

/** All check-in status chips in chronological order. */
export function meetupStatuses(messages: ReadonlyArray<ChatMessageLike>, agreement: MeetupAgreement | null): MeetupStatus[] {
  if (!agreement) return []
  const agreedMs = Date.parse(agreement.agreedAt)
  const out: MeetupStatus[] = []
  for (const m of messages ?? []) {
    const reply = parseMeetupStatus(m.content)
    if (!reply) continue
    const t = Date.parse(m.createdAt)
    if (Number.isFinite(agreedMs) && Number.isFinite(t) && t < agreedMs) continue
    out.push({ messageId: m.id, senderId: m.senderId, reply, label: meetupReplyLabel(reply), at: m.createdAt })
  }
  return out
}

/** Whether the "Still on for …?" 1-tap prompt should show at `nowMs`. */
export function isCheckInWindowOpen(agreement: MeetupAgreement | null, nowMs: number): boolean {
  if (!agreement) return false
  if (agreement.atMs === null) return true
  const delta = agreement.atMs - nowMs
  return delta <= MEETUP_LEAD_MS && delta >= -MEETUP_GRACE_MS
}

/** Prompt question, e.g. "Still on for 3:00 PM?" */
export function checkInPrompt(agreement: MeetupAgreement): string {
  const time = parseTime(agreement.whenLabel)
  return 'Still on for ' + (time ? time.label : agreement.whenLabel) + '?'
}

/** Card title, e.g. "Meetup · Sat 3:00 PM · Library entrance". */
export function meetupCardTitle(agreement: MeetupAgreement): string {
  return 'Meetup · ' + agreement.whenLabel + (agreement.place ? ' · ' + agreement.place : '')
}

/** Apply a reply: the newest reply becomes the current status (last write wins). */
export function applyMeetupReply(history: ReadonlyArray<MeetupStatus>, next: MeetupStatus): MeetupStatus[] {
  return [...history.filter((h) => h.messageId !== next.messageId), next]
}

export function currentMeetupStatus(history: ReadonlyArray<MeetupStatus>): MeetupStatus | null {
  return history.length ? history[history.length - 1] : null
}

/** Short timestamp for a status chip, e.g. "3:05 PM". */
export function formatStatusTime(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  const h = d.getHours()
  const pm = h >= 12
  const h12 = h % 12 === 0 ? 12 : h % 12
  return h12 + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (pm ? 'PM' : 'AM')
}

export const _internal = { DAY_NAMES }
