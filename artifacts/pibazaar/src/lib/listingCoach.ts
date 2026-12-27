/**
 * Listing Quality Coach — concrete, client-side suggestions before publishing.
 * No network or database access; reads the draft the seller is editing.
 */

export interface ListingDraftLike {
  title: string
  description: string
  priceInPi: number
  category: string
  condition: string
  images: string[]
  city?: string | null
}

export interface CoachTip {
  id: string
  field: 'photos' | 'title' | 'description' | 'price' | 'details'
  message: string
  /** Points this tip is worth toward the 100-point quality score. */
  weight: number
}

export interface CoachResult {
  score: number
  grade: 'Needs work' | 'Good' | 'Great'
  tips: CoachTip[]
  passed: string[]
}

const GENERIC_TITLES = /^(item|stuff|for sale|selling|sale|test|asdf|thing|misc|other)$/i
const CONTACT_RE = /(https?:\/\/|www\.|\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b|@[a-z0-9_]+\.(com|net))/i
const OFFSITE_PAY_RE = /\b(paypal|venmo|cash ?app|zelle|western union|bank transfer|wire transfer|gift card)\b/i

export function coachListing(draft: ListingDraftLike): CoachResult {
  const tips: CoachTip[] = []
  const passed: string[] = []
  const title = (draft.title || '').trim()
  const description = (draft.description || '').trim()
  const photos = Array.isArray(draft.images) ? draft.images.length : 0

  // Photos (30)
  if (photos === 0) tips.push({ id: 'photos-none', field: 'photos', weight: 30, message: 'Add at least one clear photo. Listings with photos get far more buyer messages.' })
  else if (photos < 3) tips.push({ id: 'photos-few', field: 'photos', weight: 12, message: 'Add ' + (3 - photos) + ' more photo' + (3 - photos === 1 ? '' : 's') + ' — show the front, back, and any flaws.' })
  else passed.push('Good photo coverage (' + photos + ' photos).')

  // Title (25)
  if (!title) tips.push({ id: 'title-missing', field: 'title', weight: 25, message: 'Add a title with the brand, item, and one key detail.' })
  else if (GENERIC_TITLES.test(title) || title.length < 12) tips.push({ id: 'title-short', field: 'title', weight: 15, message: 'Make the title more specific: brand + item + model, size, or color (e.g. "Sony WH-1000XM4 headphones, black").' })
  else if (title.length > 8 && title === title.toUpperCase() && /[A-Z]/.test(title)) tips.push({ id: 'title-caps', field: 'title', weight: 6, message: 'Avoid ALL CAPS in the title — it reads like shouting. Use normal capitalization.' })
  else if (title.length > 80) tips.push({ id: 'title-long', field: 'title', weight: 5, message: 'Shorten the title to under 80 characters so it is not cut off on phones.' })
  else passed.push('Title is specific and easy to scan.')

  // Description (25)
  const words = description ? description.split(/\s+/).length : 0
  if (!description) tips.push({ id: 'desc-missing', field: 'description', weight: 25, message: 'Describe the item: condition, age, what is included, and why you are selling.' })
  else if (words < 15) tips.push({ id: 'desc-short', field: 'description', weight: 14, message: 'Add more detail (' + words + ' word' + (words === 1 ? '' : 's') + ' so far). Mention condition, age, included accessories, and any defects.' })
  else if (!/\b(condition|new|used|scratch|wear|works|working|flaw|defect|mint|excellent|good)\b/i.test(description)) tips.push({ id: 'desc-condition', field: 'description', weight: 6, message: 'Say what condition the item is in and mention any scratches or wear — buyers trust honest listings.' })
  else passed.push('Description covers the details buyers ask about.')

  // Price (10)
  if (!(draft.priceInPi > 0)) tips.push({ id: 'price-missing', field: 'price', weight: 10, message: 'Set a price in Pi.' })
  else passed.push('Price is set in Pi.')

  // Details (10)
  if (!draft.category) tips.push({ id: 'category-missing', field: 'details', weight: 5, message: 'Pick a category so buyers can find your item.' })
  if (!draft.condition) tips.push({ id: 'condition-missing', field: 'details', weight: 5, message: 'Choose a condition (new, like new, good…).' })
  if (draft.category && draft.condition) passed.push('Category and condition are set.')

  // Safety (does not change score, but important)
  if (CONTACT_RE.test(description) || CONTACT_RE.test(title)) {
    tips.push({ id: 'safety-contact', field: 'description', weight: 0, message: 'Remove phone numbers or outside links. Keep chats inside BazaarNet so the Chat Guard can protect you.' })
  }
  if (OFFSITE_PAY_RE.test(description)) {
    tips.push({ id: 'safety-payment', field: 'description', weight: 0, message: 'Avoid asking for payment outside Pi. Buyers are safest paying in Pi through BazaarNet.' })
  }

  const lost = tips.reduce((sum, t) => sum + t.weight, 0)
  const score = Math.max(0, Math.min(100, 100 - lost))
  const grade: CoachResult['grade'] = score >= 85 ? 'Great' : score >= 60 ? 'Good' : 'Needs work'
  tips.sort((a, b) => b.weight - a.weight)
  return { score, grade, tips, passed }
}
