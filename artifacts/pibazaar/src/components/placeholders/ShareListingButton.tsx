import { useState } from 'react'
import { Share2, Check } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'

interface ShareListingButtonProps {
  listingId: string
}

interface SharePayload {
  title: string
  text: string
  url: string
}

function localSharePayload(listingId: string): SharePayload {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bazaarnet-app.pages.dev'
  const url = origin + '/products/' + encodeURIComponent(listingId)
  return { title: 'BazaarNet listing', text: url, url }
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

export function ShareListingButton({ listingId }: ShareListingButtonProps) {
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [manualUrl, setManualUrl] = useState<string | null>(null)

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(null), 2400)
  }

  async function copyLinkFallback(url: string) {
    const ok = await copyText(url)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2400)
      showToast('Link copied')
    } else {
      setManualUrl(url)
    }
  }

  async function handleShare() {
    setLoading(true)
    setManualUrl(null)
    let payload = localSharePayload(listingId)
    try {
      const { shareCard } = await marketplaceFeaturesApi.getListingShareCard(listingId)
      if (shareCard?.canonicalUrl) {
        payload = {
          title: shareCard.ogMeta?.title || shareCard.title || payload.title,
          text: shareCard.firesideText || shareCard.canonicalUrl,
          url: shareCard.canonicalUrl,
        }
      }
    } catch {
      // Share card unavailable: still share the listing link itself.
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: payload.title, text: payload.text, url: payload.url })
          return
        } catch (err) {
          // User dismissed the native share sheet: nothing else to do.
          if (err instanceof DOMException && err.name === 'AbortError') return
        }
      }
      await copyLinkFallback(payload.url)
    } finally {
      setLoading(false)
    }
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
          <p className="text-[13px] font-semibold text-[#182026] mb-2">Copy this listing link</p>
          <input
            readOnly
            value={manualUrl}
            aria-label="Listing link"
            onFocus={(e) => e.currentTarget.select()}
            className="w-full min-h-[44px] px-3 rounded-xl border border-[#E2D7C5] text-[13px] text-[#182026]"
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
      <SuccessToast message={toast} visible={Boolean(toast)} />
    </>
  )
}
