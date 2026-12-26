/**
 * BN-2 · Fake-payment & off-platform chat guard — pure detector.
 *
 * Flags chat text that:
 *  - tries to move the conversation off BazaarNet (WhatsApp, Telegram, Signal,
 *    phone numbers, email addresses, "text me", …),
 *  - claims payment with a screenshot or outside BazaarNet,
 *  - includes an external / suspicious link,
 *  - mentions a wallet passphrase / seed phrase.
 *
 * Pure and side-effect free so it can be unit tested thoroughly.
 */

export type GuardReason = 'off_platform' | 'payment_claim' | 'external_link' | 'passphrase'

export interface GuardResult {
  flagged: boolean
  reasons: GuardReason[]
  passphrase: boolean
}

const OFF_PLATFORM_PATTERNS: RegExp[] = [
  /\bwhats\s?app\b/i,
  /\btelegram\b/i,
  /\bsignal\s+(app|me)\b/i,
  /\b(?:on|via|through)\s+signal\b/i,
  /\bwechat\b/i,
  /\bviber\b/i,
  /\b(?:instagram|insta|ig)\s*(?:dm|dms|direct)\b/i,
  /\b(?:dm|message|text|call|contact|reach|chat with)\s+me\s+(?:on|via|at|through)\b/i,
  /\btext\s+me\b/i,
  /\bcall\s+me\b/i,
  /\bmy\s+(?:phone|cell|mobile|number|email|e-mail)\b/i,
  /\b(?:outside|off)\s+(?:of\s+)?(?:bazaarnet|the\s+app|platform|this\s+app|here)\b/i,
  /\boff[-\s]platform\b/i,
  // Phone numbers: 7+ digits allowing spaces, dashes, dots, parentheses.
  /(?:\+?\d[\s.\-()]*){7,}/,
  // Email addresses, including "name [at] domain" obfuscation.
  /[a-z0-9._%+-]+\s*(?:@|\[at\]|\(at\))\s*[a-z0-9.-]+\s*(?:\.|\[dot\]|\(dot\))\s*[a-z]{2,}/i,
]

const PAYMENT_CLAIM_PATTERNS: RegExp[] = [
  /\bscreen\s?shots?\b/i,
  /\bscreen\s?cap(?:ture)?s?\b/i,
  /\bpayment\s+(?:proof|receipt|confirmation)\b/i,
  /\bproof\s+of\s+payment\b/i,
  /\b(?:already|just)\s+(?:sent|paid|transferred)\b/i,
  /\bi\s+(?:sent|paid|transferred)\s+(?:it|the\s+pi|you|the\s+payment|the\s+money)\b/i,
  /\b(?:sent|paid)\s+(?:it\s+)?(?:outside|directly|to\s+your\s+wallet)\b/i,
  /\bcheck\s+your\s+wallet\b/i,
  /\brefund\s+(?:me|fee|first)\b/i,
]

const LINK_PATTERN = /\b(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9-]+\.(?:com|net|org|io|app|xyz|top|link|click|site|online|info|me|co)\b(?:\/[^\s]*)?/gi

const TRUSTED_LINK_HOSTS = ['bazaarnet', 'pibazaar', 'p2pbazaar.net']

const PASSPHRASE_PATTERNS: RegExp[] = [
  /\bpass\s?phrase\b/i,
  /\bseed\s+(?:phrase|words?)\b/i,
  /\brecovery\s+(?:phrase|words?)\b/i,
  /\b(?:24|twenty[-\s]four)[-\s]words?\b/i,
  /\bprivate\s+key\b/i,
  /\bmnemonic\b/i,
  /\bwallet\s+(?:password|pin)\b/i,
]

function hasExternalLink(text: string): boolean {
  const matches: string[] = text.match(LINK_PATTERN) ?? []
  return matches.some((m) => {
    const lower = m.toLowerCase()
    // Ignore plain email domains already caught elsewhere only if part of an email.
    return !TRUSTED_LINK_HOSTS.some((h) => lower.includes(h))
  })
}

export function detectChatGuard(content: string | null | undefined): GuardResult {
  const text = String(content ?? '')
  const reasons: GuardReason[] = []
  if (!text.trim()) return { flagged: false, reasons, passphrase: false }

  // Strip emails before link detection so "me@example.com" is off-platform, not a link.
  const withoutEmails = text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')

  if (OFF_PLATFORM_PATTERNS.some((re) => re.test(text))) reasons.push('off_platform')
  if (PAYMENT_CLAIM_PATTERNS.some((re) => re.test(text))) reasons.push('payment_claim')
  if (hasExternalLink(withoutEmails)) reasons.push('external_link')
  const passphrase = PASSPHRASE_PATTERNS.some((re) => re.test(text))
  if (passphrase) reasons.push('passphrase')

  return { flagged: reasons.length > 0, reasons, passphrase }
}

/** True when any message in the thread should raise the guard banner. */
export function threadNeedsGuard(messages: ReadonlyArray<{ content: string }>): GuardResult {
  const reasons = new Set<GuardReason>()
  for (const m of messages ?? []) {
    for (const r of detectChatGuard(m?.content).reasons) reasons.add(r)
  }
  const list = [...reasons]
  return { flagged: list.length > 0, reasons: list, passphrase: reasons.has('passphrase') }
}

export const GUARD_BANNER_TEXT = 'Only trust payment shown as Confirmed in BazaarNet. A screenshot is not proof.'
export const GUARD_PASSPHRASE_TEXT = 'Never share your 24-word passphrase.'

/** Plain-English label for a live escrow status returned by the server. */
export function paymentStatusLabel(status: string | null | undefined): { label: string; confirmed: boolean } {
  switch (status) {
    case 'pending':
      return { label: 'Pending payment — not confirmed yet', confirmed: false }
    case 'funded':
      return { label: 'Confirmed — funded in escrow', confirmed: true }
    case 'shipped':
      return { label: 'Confirmed — funded in escrow, shipped', confirmed: true }
    case 'delivered':
      return { label: 'Confirmed — funded in escrow, delivered', confirmed: true }
    case 'released':
    case 'completed':
    case 'auto_released':
      return { label: 'Confirmed — released to the seller', confirmed: true }
    case 'disputed':
      return { label: 'Under dispute', confirmed: false }
    case 'cancelled':
      return { label: 'Cancelled', confirmed: false }
    default:
      return { label: 'No order found for this chat yet', confirmed: false }
  }
}
