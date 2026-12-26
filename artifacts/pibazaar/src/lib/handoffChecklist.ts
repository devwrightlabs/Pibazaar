/**
 * BN-3 · "Not as Described" handoff checklist — pure helpers.
 *
 * Rows are derived from existing listing fields (condition, description,
 * price) — no schema change. The confirm action unlocks only when every row
 * is checked.
 */

import { formatStroopsPi, piToStroops } from './stroops.ts'

export interface ChecklistListing {
  condition?: string | null
  description?: string | null
  priceInPi?: number | string | null
  title?: string | null
}

export interface ChecklistRow {
  id: 'condition' | 'accessories' | 'damage' | 'price'
  label: string
  detail: string
}

export type ChecklistState = Record<string, boolean>

const CONDITION_LABELS: Record<string, string> = {
  new: 'New',
  like_new: 'Like New',
  good: 'Good',
  fair: 'Fair',
}

export function conditionLabel(condition: string | null | undefined): string {
  if (!condition) return ''
  return CONDITION_LABELS[condition] ?? condition.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function sentences(description: string): string[] {
  return description
    .split(/(?:\r?\n|[.;•])+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function findSentence(description: string, re: RegExp): string | null {
  for (const s of sentences(description)) {
    if (re.test(s)) return s.slice(0, 120)
  }
  return null
}

/** True when the listing carries enough detail to build a checklist. */
export function listingHasChecklistDetails(listing: ChecklistListing | null | undefined): boolean {
  if (!listing) return false
  const hasCondition = !!String(listing.condition ?? '').trim()
  const hasDescription = !!String(listing.description ?? '').trim()
  const hasPrice = piToStroops(listing.priceInPi ?? null) !== null
  return hasCondition || hasDescription || hasPrice
}

/** Build checklist rows from existing listing fields. */
export function buildHandoffChecklist(listing: ChecklistListing | null | undefined): ChecklistRow[] {
  if (!listingHasChecklistDetails(listing) || !listing) return []
  const description = String(listing.description ?? '')
  const cond = conditionLabel(listing.condition)
  const accessories = findSentence(description, /\b(accessor(?:y|ies)|includes?|included|comes with|with (?:the )?(?:charger|case|box|cable|remote|manual))\b/i)
  const damage = findSentence(description, /\b(scratch(?:es|ed)?|dents?|cracks?|damages?|damaged|scuffs?|wear|chips?|chipped|flaws?|broken)\b/i)
  const stroops = piToStroops(listing.priceInPi ?? null)

  return [
    {
      id: 'condition',
      label: cond ? 'Condition matches the listing (' + cond + ')' : 'Condition matches the listing',
      detail: cond ? 'Listed condition: ' + cond : 'Compare the item with the listing photos.',
    },
    {
      id: 'accessories',
      label: 'Included accessories are all here',
      detail: accessories ?? 'Check for any accessories shown or mentioned in the listing.',
    },
    {
      id: 'damage',
      label: 'No damage beyond what the listing describes',
      detail: damage ?? 'Look over the item for scratches, dents, or cracks.',
    },
    {
      id: 'price',
      label: stroops !== null ? 'Price agreed: ' + formatStroopsPi(stroops) : 'Price agreed matches the order',
      detail: 'Confirm the amount in the order matches what you both agreed.',
    },
  ]
}

export function checkedCount(rows: ReadonlyArray<ChecklistRow>, state: ChecklistState): number {
  return rows.filter((r) => state[r.id] === true).length
}

/** Confirm unlocks only when there is at least one row and every row is checked. */
export function isChecklistComplete(rows: ReadonlyArray<ChecklistRow>, state: ChecklistState): boolean {
  return rows.length > 0 && rows.every((r) => state[r.id] === true)
}

export function toggleChecklistRow(state: ChecklistState, id: string, checked?: boolean): ChecklistState {
  const next = { ...state }
  next[id] = checked === undefined ? !state[id] : checked
  return next
}

/** Verdict strip text, e.g. "3 of 4 checks match". */
export function checklistVerdict(rows: ReadonlyArray<ChecklistRow>, state: ChecklistState): string {
  return checkedCount(rows, state) + ' of ' + rows.length + ' checks match'
}

/** Accessible helper text for the locked confirm button. */
export function checklistHelperText(rows: ReadonlyArray<ChecklistRow>, state: ChecklistState): string {
  if (isChecklistComplete(rows, state)) return 'All checks match. You can confirm the item.'
  return checkedCount(rows, state) + ' of ' + rows.length + ' checked — check every row to confirm.'
}
