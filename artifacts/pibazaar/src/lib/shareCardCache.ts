import type { ListingShareCard } from './api/types'

export const SHARE_CACHE_MS = 60 * 1000
/** Background share-card refreshes are aborted after this long; the previous card stays. */
export const SHARE_REFRESH_TIMEOUT_MS = 6000

export interface ShareListingSnapshot {
  priceInPi: number | string
  status: string
  title: string
}

type Loader = (listingId: string, signal?: AbortSignal) => Promise<{ shareCard?: ListingShareCard } | null | undefined>
interface Entry {
  card: ListingShareCard
  storedAt: number
  revision: string | undefined
}
interface Pending {
  task: Promise<void>
  revision: string | undefined
  background: boolean
}

function revisionOf(snapshot?: ShareListingSnapshot): string | undefined {
  return snapshot ? JSON.stringify([Number(snapshot.priceInPi), snapshot.status, snapshot.title]) : undefined
}

export function cardMatchesListing(card: ListingShareCard, snapshot?: ShareListingSnapshot): boolean {
  if (!snapshot) return true
  return (
    Number(card.priceInPi) === Number(snapshot.priceInPi) &&
    card.status === snapshot.status &&
    card.title === snapshot.title
  )
}

export function createShareCardCache(
  load: Loader,
  now: () => number = Date.now,
  refreshTimeoutMs: number = SHARE_REFRESH_TIMEOUT_MS,
) {
  const cache = new Map<string, Entry>()
  const requests = new Map<string, Pending>()
  const unavailable = new Set<string>()

  function liveEntry(id: string): Entry | null {
    const entry = cache.get(id)
    if (!entry) return null
    const age = now() - entry.storedAt
    // A visibility refresh keeps the previous card usable until it resolves.
    if (requests.get(id)?.background && age >= 0) return entry
    if (age >= SHARE_CACHE_MS || age < 0) {
      cache.delete(id)
      return null
    }
    return entry
  }

  /** Only return a fresh card that agrees with the listing currently shown. */
  function get(id: string, snapshot?: ShareListingSnapshot): ListingShareCard | null {
    const entry = liveEntry(id)
    if (!entry) return null
    if (!cardMatchesListing(entry.card, snapshot)) return null
    if (snapshot && entry.revision !== undefined && entry.revision !== revisionOf(snapshot)) return null
    return entry.card
  }

  function invalidate(id: string) {
    cache.delete(id)
    requests.delete(id)
  }

  /** After a refresh times out, keep the previous card usable for another cache window. */
  function keepAfterTimeout(id: string) {
    const kept = cache.get(id)
    if (kept) kept.storedAt = now()
  }

  function loadCard(id: string, snapshot?: ShareListingSnapshot, background = false): Promise<void> {
    const revision = revisionOf(snapshot)
    const entry: Pending = { task: Promise.resolve(), revision, background }
    // A background refresh that never answers must not pin the pending slot;
    // abort it and keep serving the previously loaded card.
    const controller = background && refreshTimeoutMs > 0 ? new AbortController() : null
    const timeout = controller
      ? setTimeout(() => controller.abort(), refreshTimeoutMs)
      : null
    entry.task = Promise.resolve()
      .then(() => load(id, controller?.signal))
      .then((result) => {
        if (timeout !== null) clearTimeout(timeout)
        // Ignore a response that started before the listing was invalidated.
        if (requests.get(id) !== entry) return
        // A refresh that timed out keeps the old card even if a late answer arrives.
        if (controller?.signal.aborted) {
          keepAfterTimeout(id)
          return
        }
        const card = result?.shareCard
        const status = card?.status as string | undefined
        if (status === 'removed' || status === 'deleted') {
          cache.delete(id)
          unavailable.add(id)
          return
        }
        if (card?.canonicalUrl) {
          unavailable.delete(id)
          if (!cache.has(id) && cache.size >= 50) {
            const oldest = cache.keys().next().value
            if (oldest !== undefined) cache.delete(oldest)
          }
          cache.set(id, { card, storedAt: now(), revision })
        }
      })
      .catch((err: unknown) => {
        if (timeout !== null) clearTimeout(timeout)
        if (requests.get(id) !== entry) return
        if (controller?.signal.aborted) {
          keepAfterTimeout(id)
          return
        }
        const status = err && typeof err === 'object' && 'status' in err ? (err as { status: unknown }).status : null
        if (status === 404 || status === 410) {
          cache.delete(id)
          unavailable.add(id)
        }
      })
      .finally(() => {
        if (requests.get(id) === entry) requests.delete(id)
      })
    requests.set(id, entry)
    return entry.task
  }

  /**
   * Fetch the card unless a matching one is cached or in flight.
   * A mismatched response is kept only as a marker for this same revision so
   * the page can refresh its own listing without starting a refetch loop.
   */
  function prefetch(id: string, snapshot?: ShareListingSnapshot, retryMismatch = false): Promise<void> {
    const revision = revisionOf(snapshot)
    const pending = requests.get(id)
    if (pending) {
      if (pending.revision === revision || !snapshot) return pending.task
      invalidate(id)
    }

    const entry = liveEntry(id)
    if (entry) {
      if (!snapshot) return Promise.resolve()
      const sameRevision = entry.revision === undefined || entry.revision === revision
      if (sameRevision && cardMatchesListing(entry.card, snapshot)) return Promise.resolve()
      if (sameRevision && entry.revision === revision && !retryMismatch) return Promise.resolve()
      cache.delete(id)
    }
    return loadCard(id, snapshot)
  }

  /** Background revalidation: keep the previous card until the new response arrives. */
  function refresh(id: string, snapshot?: ShareListingSnapshot): Promise<void> {
    const pending = requests.get(id)
    if (pending && pending.revision === revisionOf(snapshot)) return pending.task
    // Replacing the pending entry makes any older response harmless.
    return loadCard(id, snapshot, true)
  }

  function mismatches(id: string, snapshot?: ShareListingSnapshot): boolean {
    const entry = liveEntry(id)
    return Boolean(entry && snapshot && !cardMatchesListing(entry.card, snapshot))
  }

  function needsRefresh(id: string, snapshot?: ShareListingSnapshot): boolean {
    return unavailable.has(id) || mismatches(id, snapshot)
  }

  return { get, invalidate, prefetch, refresh, mismatches, needsRefresh }
}
