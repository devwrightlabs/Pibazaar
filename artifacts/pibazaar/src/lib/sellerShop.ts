/**
 * Public seller storefront helpers (no DB changes — reads existing public endpoints).
 *
 * Listings come from GET /api/listings?sellerId=<id> (public, active only).
 * Seller profile comes from GET /api/users/<id>; when that is unavailable (for
 * example the read-only Community Showcase seller), the header falls back to the
 * seller object on GET /api/listings/<first listing id>, then to the listing's
 * public sellerBadge.
 */

import type { Listing, PublicUser } from './api/types'

export const SHOP_PUBLIC_ORIGIN = 'https://bazaarnet-app.pages.dev'
export const SHOP_ROUTE_PREFIX = '/shop/'

const SELLER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

export function isValidSellerId(id: string | null | undefined): boolean {
  return typeof id === 'string' && SELLER_ID_RE.test(id)
}

export function shopPath(sellerId: string): string {
  return SHOP_ROUTE_PREFIX + encodeURIComponent(sellerId)
}

export function shopShareUrl(sellerId: string, origin: string = SHOP_PUBLIC_ORIGIN): string {
  return origin.replace(/\/+$/, '') + shopPath(sellerId)
}

/** Only active, non-deleted listings that belong to this seller. */
export function selectActiveSellerListings(listings: Listing[] | null | undefined, sellerId: string): Listing[] {
  if (!Array.isArray(listings)) return []
  return listings.filter(
    (l) =>
      l &&
      l.sellerId === sellerId &&
      (l.status === 'active' || (l.status as string | undefined) == null) &&
      !l.deletedAt,
  )
}

export function sellerHasProStorefront(listings: Listing[] | null | undefined): boolean {
  return Array.isArray(listings) && listings.some((l) => Boolean(l?.isProSeller))
}

export interface ShopSellerHeader {
  id: string
  username: string
  bio: string | null
  avatarUrl: string | null
  trustScore: number
  totalSales: number
  isVerified: boolean
  isKycVerified: boolean
}

type BadgeLike = { username?: string; trustScore?: number; isVerified?: boolean; isKycVerified?: boolean } | null | undefined

export function buildShopSellerHeader(
  sellerId: string,
  profile: Partial<PublicUser> | null | undefined,
  detailSeller: Partial<PublicUser> | null | undefined,
  listings: Listing[] | null | undefined,
): ShopSellerHeader {
  const badge = (listings ?? []).map((l) => (l as Listing & { sellerBadge?: BadgeLike }).sellerBadge).find(Boolean) ?? null
  const src = profile ?? detailSeller ?? null
  const username = (src?.username || badge?.username || 'Pioneer').trim() || 'Pioneer'
  return {
    id: sellerId,
    username,
    bio: typeof src?.bio === 'string' && src.bio.trim() ? src.bio.trim() : null,
    avatarUrl: typeof src?.avatarUrl === 'string' && src.avatarUrl ? src.avatarUrl : null,
    trustScore: Number(src?.trustScore ?? badge?.trustScore ?? 0) || 0,
    totalSales: Number(src?.totalSales ?? 0) || 0,
    isVerified: Boolean(src?.isVerified ?? badge?.isVerified),
    isKycVerified: Boolean(src?.isKycVerified ?? badge?.isKycVerified),
  }
}

export type ShopShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed'

export interface ShopShareDeps {
  share?: (data: ShareData) => Promise<void>
  writeText?: (text: string) => Promise<void>
}

export function buildShopShareText(username: string, listingCount: number): string {
  const count = listingCount === 1 ? '1 active listing' : listingCount + ' active listings'
  return 'Shop @' + username + ' on BazaarNet — ' + count + '. Pay safely in Pi with escrow.'
}

export async function shareShopLink(
  sellerId: string,
  username: string,
  listingCount: number,
  deps: ShopShareDeps = {},
): Promise<ShopShareOutcome> {
  const url = shopShareUrl(sellerId)
  const text = buildShopShareText(username, listingCount)
  const shareFn =
    deps.share ??
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? navigator.share.bind(navigator) : undefined)
  if (shareFn) {
    try {
      await shareFn({ title: 'BazaarNet shop: @' + username, text, url })
      return 'shared'
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') return 'cancelled'
    }
  }
  const write =
    deps.writeText ??
    (typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? navigator.clipboard.writeText.bind(navigator.clipboard)
      : undefined)
  if (!write) return 'failed'
  try {
    await write(text + '\n' + url)
    return 'copied'
  } catch {
    return 'failed'
  }
}
