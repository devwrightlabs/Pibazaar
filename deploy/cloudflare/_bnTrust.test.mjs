import test from 'node:test'
import assert from 'node:assert/strict'
import {
  piToStroops,
  formatStroops,
  formatStroopsPi,
  comparePiExact,
} from '../../artifacts/pibazaar/src/lib/stroops.ts'
import {
  detectMeetupAgreement,
  findMeetupAgreement,
  encodeMeetupStatus,
  parseMeetupStatus,
  meetupStatuses,
  isCheckInWindowOpen,
  checkInPrompt,
  meetupCardTitle,
  applyMeetupReply,
  currentMeetupStatus,
  MEETUP_LEAD_MS,
} from '../../artifacts/pibazaar/src/lib/meetupCheckin.ts'
import { detectChatGuard, threadNeedsGuard, paymentStatusLabel } from '../../artifacts/pibazaar/src/lib/chatGuard.ts'
import {
  buildHandoffChecklist,
  isChecklistComplete,
  toggleChecklistRow,
  checklistVerdict,
  checklistHelperText,
  checkedCount,
} from '../../artifacts/pibazaar/src/lib/handoffChecklist.ts'

// ── stroops ──────────────────────────────────────────────────────────────
test('stroops: exact integer conversion without float drift', () => {
  assert.equal(piToStroops(1), 10_000_000n)
  assert.equal(piToStroops('0.1'), 1_000_000n)
  assert.equal(piToStroops('1.0000001'), 10_000_001n)
  assert.equal(piToStroops(0.1 + 0.2), 3_000_000n)
  assert.equal(piToStroops('2.12345675'), 21_234_568n)
  assert.equal(piToStroops(null), null)
  assert.equal(piToStroops('abc'), null)
  assert.equal(formatStroops(12_500_000n), '1.25')
  assert.equal(formatStroopsPi(50_000_000n), '5 Pi')
  assert.equal(comparePiExact('1.10', 1.1), 0)
  assert.equal(comparePiExact('1.1000001', '1.1'), 1)
})

// ── BN-1 ─────────────────────────────────────────────────────────────────
const msg = (id, content, createdAt, senderId = 'buyer') => ({ id, senderId, content, createdAt })

test('BN-1: structured meetup agreement is detected', () => {
  const a = detectMeetupAgreement(msg('m1', 'Meetup · Sat 3:00 PM · Library entrance', '2026-12-23T10:00:00'))
  assert.ok(a)
  assert.equal(a.whenLabel, 'Sat 3:00 PM')
  assert.equal(a.place, 'Library entrance')
  assert.equal(meetupCardTitle(a), 'Meetup · Sat 3:00 PM · Library entrance')
  assert.equal(checkInPrompt(a), 'Still on for 3:00 PM?')
  assert.ok(a.atMs !== null)
  assert.equal(new Date(a.atMs).getDay(), 6)
  assert.equal(new Date(a.atMs).getHours(), 15)
})

test('BN-1: natural meetup agreement is detected', () => {
  const a = detectMeetupAgreement(msg('m1', "Let's meet tomorrow at 3pm at the central station", '2026-12-23T10:00:00'))
  assert.ok(a)
  assert.equal(a.whenLabel, 'Tomorrow 3:00 PM')
  assert.equal(a.place, 'the central station')
  assert.equal(new Date(a.atMs).getDate(), 24)
})

test('BN-1: ordinary chat is not a meetup agreement', () => {
  assert.equal(detectMeetupAgreement(msg('m1', 'Is this still available?', '2026-12-23T10:00:00')), null)
  assert.equal(detectMeetupAgreement(msg('m2', 'Can we meet sometime?', '2026-12-23T10:00:00')), null)
  assert.equal(findMeetupAgreement([msg('m3', 'Nice photos, thanks', '2026-12-23T10:00:00')]), null)
})

test('BN-1: status messages encode, parse, and are not treated as agreements', () => {
  for (const reply of ['on_my_way', 'running_late', 'reschedule']) {
    const encoded = encodeMeetupStatus(reply)
    assert.equal(parseMeetupStatus(encoded), reply)
    assert.equal(detectMeetupAgreement(msg('s', encoded, '2026-12-23T11:00:00')), null)
  }
  assert.equal(parseMeetupStatus('Meetup check-in: Arrived'), null)
  assert.equal(parseMeetupStatus('hello'), null)
})

test('BN-1: check-in transitions — latest reply wins and chips are timestamped', () => {
  const messages = [
    msg('m1', 'Meetup · Sat 3:00 PM · Library entrance', '2026-12-23T10:00:00'),
    msg('s0', encodeMeetupStatus('reschedule'), '2026-12-23T09:00:00'),
    msg('s1', encodeMeetupStatus('on_my_way'), '2026-12-26T14:00:00', 'buyer'),
    msg('s2', encodeMeetupStatus('running_late'), '2026-12-26T14:10:00', 'seller'),
  ]
  const agreement = findMeetupAgreement(messages)
  const statuses = meetupStatuses(messages, agreement)
  assert.deepEqual(statuses.map((s) => s.reply), ['on_my_way', 'running_late'])
  assert.equal(currentMeetupStatus(statuses).reply, 'running_late')
  assert.equal(currentMeetupStatus(statuses).senderId, 'seller')

  const next = applyMeetupReply(statuses, { messageId: 's3', senderId: 'buyer', reply: 'reschedule', label: 'Need to reschedule', at: '2026-12-26T14:20:00' })
  assert.equal(currentMeetupStatus(next).reply, 'reschedule')
  assert.equal(next.length, 3)
  const replaced = applyMeetupReply(next, { messageId: 's3', senderId: 'buyer', reply: 'on_my_way', label: "I'm on my way", at: '2026-12-26T14:21:00' })
  assert.equal(replaced.length, 3)
  assert.equal(currentMeetupStatus(replaced).reply, 'on_my_way')
})

test('BN-1: prompt appears only inside the lead-time window', () => {
  const agreement = findMeetupAgreement([msg('m1', 'Meetup · Sat 3:00 PM · Library entrance', '2026-12-21T10:00:00')])
  assert.ok(agreement && agreement.atMs)
  assert.equal(isCheckInWindowOpen(agreement, agreement.atMs - MEETUP_LEAD_MS - 60_000), false)
  assert.equal(isCheckInWindowOpen(agreement, agreement.atMs - 2 * 60 * 60 * 1000), true)
  assert.equal(isCheckInWindowOpen(agreement, agreement.atMs + 60 * 60 * 1000), true)
  assert.equal(isCheckInWindowOpen(agreement, agreement.atMs + 4 * 60 * 60 * 1000), false)
  assert.equal(isCheckInWindowOpen(null, Date.now()), false)
  const vague = { ...agreement, atMs: null }
  assert.equal(isCheckInWindowOpen(vague, 0), true)
})

// ── BN-2 ─────────────────────────────────────────────────────────────────
test('BN-2: off-platform redirects are flagged', () => {
  for (const text of [
    'Message me on WhatsApp instead',
    'Add me on telegram @seller',
    'text me on signal app',
    'Call me at +1 242 555 0199',
    'my email is seller@example.com',
    'Lets talk outside BazaarNet',
    'DM me on instagram dm',
  ]) {
    const r = detectChatGuard(text)
    assert.equal(r.flagged, true, text)
    assert.ok(r.reasons.includes('off_platform'), text + ' -> ' + r.reasons.join(','))
  }
})

test('BN-2: fake payment screenshot claims are flagged', () => {
  for (const text of [
    "Here's a screenshot of payment",
    'I sent it outside, see the screenshot',
    'I already sent the Pi, check your wallet',
    'Attached proof of payment',
    'Payment sent, here is the receipt screenshot',
  ]) {
    const r = detectChatGuard(text)
    assert.equal(r.flagged, true, text)
    assert.ok(r.reasons.includes('payment_claim'), text + ' -> ' + r.reasons.join(','))
  }
})

test('BN-2: external links and passphrase requests are flagged', () => {
  const link = detectChatGuard('Verify your order here: https://pi-wallet-verify.xyz/login')
  assert.ok(link.reasons.includes('external_link'))
  const trusted = detectChatGuard('See https://p2pbazaar.net/products/123')
  assert.equal(trusted.reasons.includes('external_link'), false)
  const pass = detectChatGuard('Send me your 24-word passphrase to release the payment')
  assert.equal(pass.passphrase, true)
  assert.ok(pass.reasons.includes('passphrase'))
})

test('BN-2: normal meetup and item chat is not flagged', () => {
  for (const text of [
    'Is the item still available?',
    "Let's meet Saturday at 3pm at the library",
    'Can you send more photos of the back?',
    'Meetup · Sat 3:00 PM · Library entrance',
    'Meetup check-in: I\'m on my way',
    'Thanks, see you tomorrow!',
    'Does it come with the charger?',
    'The price is 5 Pi',
  ]) {
    const r = detectChatGuard(text)
    assert.equal(r.flagged, false, text + ' -> ' + r.reasons.join(','))
  }
})

test('BN-2: thread-level detection and live status labels', () => {
  const clean = threadNeedsGuard([{ content: 'Hi' }, { content: 'See you at 3' }])
  assert.equal(clean.flagged, false)
  const dirty = threadNeedsGuard([{ content: 'Hi' }, { content: 'whatsapp me' }, { content: 'my seed phrase?' }])
  assert.equal(dirty.flagged, true)
  assert.equal(dirty.passphrase, true)
  assert.equal(paymentStatusLabel('funded').confirmed, true)
  assert.equal(paymentStatusLabel('pending').confirmed, false)
  assert.equal(paymentStatusLabel(null).label, 'No order found for this chat yet')
})

// ── BN-3 ─────────────────────────────────────────────────────────────────
const listing = {
  title: 'Headphones',
  condition: 'like_new',
  description: 'Includes charger and case. Small scratch on the left cup.',
  priceInPi: '5.0000',
}

test('BN-3: checklist is derived from listing fields', () => {
  const rows = buildHandoffChecklist(listing)
  assert.equal(rows.length, 4)
  assert.match(rows[0].label, /Like New/)
  assert.match(rows[1].detail, /Includes charger and case/)
  assert.match(rows[2].detail, /Small scratch/)
  assert.equal(rows[3].label, 'Price agreed: 5 Pi')
  assert.deepEqual(buildHandoffChecklist({ condition: null, description: '', priceInPi: null }), [])
  assert.deepEqual(buildHandoffChecklist(null), [])
})

test('BN-3: confirm stays locked until every row is checked, relocks when one is unchecked', () => {
  const rows = buildHandoffChecklist(listing)
  let state = {}
  assert.equal(isChecklistComplete(rows, state), false)
  assert.equal(checklistVerdict(rows, state), '0 of 4 checks match')
  for (const row of rows.slice(0, 3)) state = toggleChecklistRow(state, row.id, true)
  assert.equal(checkedCount(rows, state), 3)
  assert.equal(checklistVerdict(rows, state), '3 of 4 checks match')
  assert.equal(isChecklistComplete(rows, state), false)
  assert.match(checklistHelperText(rows, state), /3 of 4 checked/)
  state = toggleChecklistRow(state, rows[3].id, true)
  assert.equal(isChecklistComplete(rows, state), true)
  assert.equal(checklistVerdict(rows, state), '4 of 4 checks match')
  state = toggleChecklistRow(state, rows[1].id, false)
  assert.equal(isChecklistComplete(rows, state), false)
  assert.equal(isChecklistComplete([], {}), false)
})
