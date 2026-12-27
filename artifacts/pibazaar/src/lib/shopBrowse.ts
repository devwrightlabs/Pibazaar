import type { Listing } from './api/types'

export type ShopSort = 'recent' | 'price_asc' | 'price_desc' | 'title'

export const SHOP_SORT_OPTIONS: { key: ShopSort; label: string }[] = [
  { key: 'recent', label: 'Newest' },
  { key: 'price_asc', label: 'Pi: low to high' },
  { key: 'price_desc', label: 'Pi: high to low' },
  { key: 'title', label: 'A to Z' },
]

export const SHOP_SEARCH_MAX = 80

function norm(value: string | null | undefined): string {
  return (value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
}

/** Search only within this seller's listings (title, description, category). Every word must match. */
export function searchSellerListings(listings: Listing[], query: string): Listing[] {
  const words = norm(query).slice(0, SHOP_SEARCH_MAX).split(/\s+/).filter(Boolean)
  if (words.length === 0) return listings
  return listings.filter((l) => {
    const hay = norm(l.title) + ' ' + norm(l.description) + ' ' + norm(l.category)
    return words.every((w) => hay.includes(w))
  })
}

export function sortSellerListings(listings: Listing[], sort: ShopSort): Listing[] {
  const out = [...listings]
  const time = (l: Listing) => {
    const t = Date.parse(l.createdAt || '')
    return Number.isFinite(t) ? t : 0
  }
  switch (sort) {
    case 'price_asc':
      return out.sort((a, b) => a.priceInPi - b.priceInPi || time(b) - time(a))
    case 'price_desc':
      return out.sort((a, b) => b.priceInPi - a.priceInPi || time(b) - time(a))
    case 'title':
      return out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
    case 'recent':
    default:
      return out.sort((a, b) => time(b) - time(a))
  }
}

export function filterAndSortSellerListings(listings: Listing[], query: string, sort: ShopSort): Listing[] {
  return sortSellerListings(searchSellerListings(listings, query), sort)
}

export function isShopSort(value: string): value is ShopSort {
  return SHOP_SORT_OPTIONS.some((o) => o.key === value)
}

export const SHOP_SEEN_PREFIX = 'bazaarnet_shop_seen_v1:'

/** Standout: ids the visitor has not seen on a previous visit to this shop. */
export function findNewSinceLastVisit(listings: Listing[], seenIds: string[] | null): string[] {
  if (!seenIds) return []
  const seen = new Set(seenIds)
  return listings.filter((l) => !seen.has(l.id)).map((l) => l.id)
}

export function readShopSeen(sellerId: string, storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): string[] | null {
  try {
    const raw = storage?.getItem(SHOP_SEEN_PREFIX + sellerId)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : null
  } catch {
    return null
  }
}

export function writeShopSeen(sellerId: string, ids: string[], storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try {
    storage?.setItem(SHOP_SEEN_PREFIX + sellerId, JSON.stringify(ids.slice(0, 500)))
  } catch {
    // ignore
  }
}
