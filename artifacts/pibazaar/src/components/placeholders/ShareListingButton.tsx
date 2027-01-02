import { useEffect, useMemo, useRef, useState } from 'react'
import { createShareCardCache, type ShareListingSnapshot } from '@/lib/shareCardCache'
import { Share2, Check } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'

interface ShareListingButtonProps {
  listingId: string
  isSample?: boolean
  priceInPi?: number
  status?: string
  title?: string
  onStale?: () => void
}

interface SharePayload {
  title: string
  text: string
  url: string
  sample: boolean
}

const SAMPLE_SHARE_LABEL = 'Sample listing — not for sale'
const shareCards = createShareCardCache((listingId, signal) => marketplaceFeaturesApi.getListingShareCard(listingId, signal))

export function invalidateShareCard(listingId: string) {
  shareCards.invalidate(listingId)
}

function withSampleLabel(value: string): string {
  return value.includes(SAMPLE_SHARE_LABEL) ? value : SAMPLE_SHARE_LABEL + '\n' + value
}

function sharePayload(listingId: string, isSample: boolean, snapshot?: ShareListingSnapshot): SharePayload {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bazaarnet-app.pages.dev'
  const url = origin + '/products/' + encodeURIComponent(listingId)
  const card = shareCards.get(listingId, snapshot)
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

export function ShareListingButton({ listingId, isSample = false, priceInPi, status, title, onStale }: ShareListingButtonProps) {
  const snapshot = useMemo<ShareListingSnapshot | undefined>(
    () => priceInPi !== undefined && status !== undefined && title !== undefined ? { priceInPi, status, title } : undefined,
    [priceInPi, status, title],
  )
  const onStaleRef = useRef(onStale)
  onStaleRef.current = onStale
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const [copiedSample, setCopiedSample] = useState<string | null>(null)
  const sharingRef = useRef(false)

  // Fetch when the product page loads or its listing changes, so the tap can
  // open the native share sheet before the browser's user activation expires.
  useEffect(() => {
    let active = true
    setManualUrl(null)
    setCopiedSample(null)
    setCopied(false)

    const checked = () => {
      if (active && shareCards.needsRefresh(listingId, snapshot)) onStaleRef.current?.()
    }
    const unsubscribe = shareCards.subscribe(listingId)
    void shareCards.prefetch(listingId, snapshot).then(checked)

    const revalidate = () => {
      if (document.visibilityState === 'visible') {
        void shareCards.refresh(listingId, snapshot).then(checked)
      }
    }
    const refreshIfExpired = () => {
      if (document.visibilityState !== 'visible') return
      if (!shareCards.get(listingId, snapshot) && !shareCards.mismatches(listingId, snapshot)) {
        void shareCards.prefetch(listingId, snapshot).then(checked)
      }
    }
    document.addEventListener('visibilitychange', revalidate)
    window.addEventListener('focus', refreshIfExpired)
    return () => {
      active = false
      unsubscribe()
      document.removeEventListener('visibilitychange', revalidate)
      window.removeEventListener('focus', refreshIfExpired)
    };
  }, [listingId, snapshot])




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
    const payload = sharePayload(listingId, isSample, snapshot)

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
    if (!shareCards.get(listingId, snapshot) && !shareCards.mismatches(listingId, snapshot)) {
      void shareCards.prefetch(listingId, snapshot, true).then(() => {
        if (shareCards.needsRefresh(listingId, snapshot)) onStaleRef.current?.()
      })
    }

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
          className="fixed left-1/2 -translate-x-1/2 z-50 w-auto max-w-[calc(100vw-32px)] px-4 py-3 rounded-2xl bg-[#182026] text-white shadow-lg"
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
        >
          <p className="text-[14px] font-semibold">Link copied</p>
        </div>
      )}
      <SuccessToast message={toast} visible={Boolean(toast)} />
    </>
  )
}
