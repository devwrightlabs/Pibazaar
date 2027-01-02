import { useEffect, useRef, useState } from 'react'
import { Share2, Check } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type { ListingShareCard } from '@/lib/api/types'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'

interface ShareListingButtonProps {
  listingId: string
  isSample?: boolean
}

interface SharePayload {
  title: string
  text: string
  url: string
  sample: boolean
}

const SAMPLE_SHARE_LABEL = 'Sample listing — not for sale'
const SHARE_CACHE_MS = 5 * 60 * 1000

const shareCache = new Map<string, { card: ListingShareCard; storedAt: number }>()
const shareRequests = new Map<string, Promise<void>>()

function cachedCard(listingId: string): ListingShareCard | null {
  const entry = shareCache.get(listingId)
  if (!entry) return null
  if (Date.now() - entry.storedAt > SHARE_CACHE_MS) {
    shareCache.delete(listingId)
    return null
  }
  return entry.card
}

function prefetchShareCard(listingId: string): Promise<void> {
  if (cachedCard(listingId)) return Promise.resolve()
  const pending = shareRequests.get(listingId)
  if (pending) return pending
  const task = Promise.resolve()
    .then(() => marketplaceFeaturesApi.getListingShareCard(listingId))
    .then((result) => {
      const card = result?.shareCard
      if (card?.canonicalUrl) {
        if (shareCache.size >= 50) {
          const oldest = shareCache.keys().next().value
          if (oldest !== undefined) shareCache.delete(oldest)
        }
        shareCache.set(listingId, { card, storedAt: Date.now() })
      }
    })
    .catch(() => {
      // Share card unavailable: the tap still shares the listing link itself.
    })
    .finally(() => {
      shareRequests.delete(listingId)
    })
  shareRequests.set(listingId, task)
  return task
}

function withSampleLabel(value: string): string {
  return value.includes(SAMPLE_SHARE_LABEL) ? value : SAMPLE_SHARE_LABEL + '\n' + value
}

function sharePayload(listingId: string, isSample: boolean): SharePayload {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bazaarnet-app.pages.dev'
  const url = origin + '/products/' + encodeURIComponent(listingId)
  const card = cachedCard(listingId)
  let payload: SharePayload = { title: 'BazaarNet listing', text: url, url, sample: isSample }
  if (card?.canonicalUrl) {
    payload = {
      title: card.ogMeta?.title || card.title || payload.title,
      text: card.firesideText || card.canonicalUrl,
      url: card.canonicalUrl,
      sample: isSample || Boolean(card.showcase),
    }
  }
  if (payload.sample) {
    payload.text = withSampleLabel(payload.text)
    if (!payload.title.includes(SAMPLE_SHARE_LABEL)) {
      payload.title = SAMPLE_SHARE_LABEL + ' — ' + payload.title
    }
  }
  return payload
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy copy path.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function ShareListingButton({ listingId, isSample = false }: ShareListingButtonProps) {
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const [copiedSample, setCopiedSample] = useState<string | null>(null)
  const sharingRef = useRef(false)

  // Fetch when the product page loads so the tap can open the native share
  // sheet before the browser's user activation expires.
  useEffect(() => {
    void prefetchShareCard(listingId)
  }, [listingId])

  useEffect(() => {
    if (!copiedSample) return
    const timer = window.setTimeout(() => setCopiedSample(null), 5000)
    return () => window.clearTimeout(timer)
  }, [copiedSample])

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(null), 2400)
  }

  async function copyLinkFallback(payload: SharePayload) {
    const value = payload.sample ? payload.text : payload.url
    const ok = await copyText(value)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2400)
      if (payload.sample) setCopiedSample(value)
      else showToast('Link copied')
    } else {
      setManualUrl(value)
    }
  }

  function handleShare() {
    if (sharingRef.current) return
    setManualUrl(null)
    setCopiedSample(null)
    const payload = sharePayload(listingId, isSample)

    let native: Promise<void> | null = null
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        // Must run synchronously inside the click handler, with no await before it.
        native = Promise.resolve(navigator.share({ title: payload.title, text: payload.text, url: payload.url }))
      }
    } catch (err) {
      native = Promise.reject(err)
    }

    // Prepare the next tap if this one happened before the card was ready.
    if (!cachedCard(listingId)) void prefetchShareCard(listingId)

    sharingRef.current = true
    setLoading(true)
    void (async () => {
      try {
        if (native) {
          try {
            await native
            return
          } catch (err) {
            // User dismissed the native share sheet: nothing else to do.
            if ((err instanceof DOMException || err instanceof Error) && err.name === 'AbortError') return
            if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') return
          }
        }
        await copyLinkFallback(payload)
      } finally {
        sharingRef.current = false
        setLoading(false)
      }
    })()
  }

  return (
    <>
      <button
        type="button"
        onClick={handleShare}
        disabled={loading}
        aria-label="Share listing"
        className="inline-flex items-center gap-1.5 h-11 min-h-[44px] px-4 rounded-full bg-[#F5EDE0] hover:bg-[#EAE0CF] text-[#182026] text-[13px] font-semibold transition active:scale-95"
      >
        {copied ? (
          <>
            <Check className="w-4 h-4 text-[#1D6F42]" />
            Link copied
          </>
        ) : (
          <>
            <Share2 className="w-4 h-4 text-[#0F6B73]" />
            {loading ? 'Preparing...' : 'Share'}
          </>
        )}
      </button>
      {manualUrl && (
        <div
          role="dialog"
          aria-label="Share listing link"
          className="fixed left-1/2 -translate-x-1/2 z-50 w-[min(340px,calc(100vw-32px))] p-4 rounded-2xl bg-white shadow-lg border border-[#EADFCF]"
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
        >
          <p className="text-[13px] font-semibold text-[#182026] mb-2">Copy this listing share text</p>
          <textarea
            readOnly
            value={manualUrl}
            aria-label="Listing link"
            onFocus={(e) => e.currentTarget.select()}
            rows={manualUrl.includes('\n') ? 6 : 2}
            className="w-full min-h-[44px] p-3 rounded-xl border border-[#E2D7C5] text-[13px] text-[#182026] resize-none"
          />
          <button
            type="button"
            onClick={() => setManualUrl(null)}
            className="mt-2 w-full min-h-[44px] rounded-xl bg-[#0F6B73] text-white text-[13px] font-semibold"
          >
            Done
          </button>
        </div>
      )}
      {copiedSample && (
        <div
          role="status"
          aria-live="polite"
          data-testid="sample-share-copied"
          className="fixed left-1/2 -translate-x-1/2 z-50 w-[min(340px,calc(100vw-32px))] p-4 rounded-2xl bg-[#182026] text-white shadow-lg"
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
        >
          <p className="text-[14px] font-semibold mb-1">Listing copied</p>
          <p className="text-[13px] whitespace-pre-line break-words">{copiedSample}</p>
        </div>
      )}
      <SuccessToast message={toast} visible={Boolean(toast)} />
    </>
  )
}
