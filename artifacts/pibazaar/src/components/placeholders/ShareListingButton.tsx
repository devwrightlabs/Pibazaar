import { useState } from 'react'
import { Share2, Check } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'

interface ShareListingButtonProps {
  listingId: string
}

export function ShareListingButton({ listingId }: ShareListingButtonProps) {
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleShare() {
    setLoading(true)
    try {
      const { shareCard } = await marketplaceFeaturesApi.getListingShareCard(listingId)
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: shareCard.ogMeta.title,
          text: shareCard.firesideText,
          url: shareCard.canonicalUrl,
        })
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareCard.firesideText)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2400)
    } catch {
      // User dismissed share sheet or clipboard unavailable
    } finally {
      setLoading(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleShare}
      disabled={loading}
      className="inline-flex items-center gap-1.5 h-11 min-h-[44px] px-4 rounded-full bg-[#F5EDE0] hover:bg-[#EAE0CF] text-[#182026] text-[13px] font-semibold transition active:scale-95"
    >
      {copied ? (
        <>
          <Check className="w-4 h-4 text-[#1D6F42]" />
          Copied for Fireside
        </>
      ) : (
        <>
          <Share2 className="w-4 h-4 text-[#0F6B73]" />
          {loading ? 'Preparing...' : 'Share'}
        </>
      )}
    </button>
  )
}
