import { useState } from 'react'
import { useLocation } from 'wouter'
import { motion } from 'framer-motion'
import { MapPin, ShieldCheck, Sparkles, ImageOff, BadgeCheck, Zap } from 'lucide-react'

import type { Listing } from '@/lib/api/types'
import FavoriteButton from '@/components/marketplace/FavoriteButton'
import { formatPi } from '@/lib/formatPi'

export type CardLayout = 'grid' | 'list' | 'swipe'

const CONDITION_LABELS: Record<Listing['condition'], string> = {
  new: 'New',
  like_new: 'Like New',
  good: 'Good',
  fair: 'Fair',
}

interface ProductCardProps {
  item: Listing
  layout?: CardLayout
  index?: number
  /** Heading level for the listing title so each route keeps a gap-free outline. */
  headingLevel?: 'h2' | 'h3'
}

/** Deterministic warm sand/teal artwork used when a listing has no photo. */
function MediaFallback({ title, category }: { title: string; category?: string }) {
  const seed = Array.from(title || 'pi').reduce((a, c) => a + c.charCodeAt(0), 0)
  const warm = seed % 2 === 0
  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center gap-2"
      style={{
        background: warm
          ? 'linear-gradient(145deg, #F8EFDF 0%, #EEDFC8 100%)'
          : 'linear-gradient(145deg, #E4F0EF 0%, #CFE3E2 100%)',
      }}
      aria-hidden="true"
    >
      <div className="w-12 h-12 rounded-2xl bg-white/80 flex items-center justify-center shadow-sm">
        <ImageOff className="w-5 h-5 text-[#0F6B73]" />
      </div>
      {category && (
        <span className="text-[12px] font-semibold tracking-wide uppercase text-[#5F6A73]">{category}</span>
      )}
    </div>
  )
}

function PriceBlock({ pi, size = 'md' }: { pi: number; size?: 'md' | 'lg' }) {
  return (
    <div className="flex items-baseline gap-1.5 min-w-0 flex-wrap">
      <span
        className={`font-heading font-bold tracking-tight text-[#182026] ${size === 'lg' ? 'text-[24px] leading-[28px]' : 'text-[19px] leading-[24px]'}`}
      >
        {formatPi(pi)} <span className="text-[#0F6B73]">Pi</span>
      </span>
    </div>
  )
}

function ConditionPill({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center h-6 px-2 rounded-full bg-white/92 text-[#182026] text-[12px] font-semibold shadow-sm backdrop-blur">
      {label}
    </span>
  )
}

function SamplePill() {
  return (
    <span
      data-testid="sample-badge"
      className="inline-flex items-center h-6 px-2 rounded-full bg-[#182026]/85 text-white text-[12px] font-bold uppercase tracking-wide shadow-sm backdrop-blur"
    >
      Sample
    </span>
  )
}

function isSampleListing(item: Listing) {
  return Boolean(item.isSample || item.is_sample || item.showcase)
}

function BoostPill() {
  return (
    <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#C8643B] text-white text-[12px] font-bold uppercase tracking-wide shadow-sm">
      <Zap className="w-3 h-3 fill-current" />
      Boosted
    </span>
  )
}

function ProPill() {
  return (
    <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#0F6B73] text-white text-[12px] font-bold uppercase tracking-wide shadow-sm">
      <Sparkles className="w-3 h-3" />
      Pro seller
    </span>
  )
}

function SellerLine({ item }: { item: Listing }) {
  const locationText = [item.city, item.country].filter(Boolean).join(', ')
  return (
    <div className="flex items-center justify-between gap-2 min-w-0">
      <span className="flex items-start gap-1 text-[12px] text-[#5F6A73] min-w-0">
        {locationText ? (
          <>
            <MapPin className="w-3 h-3 shrink-0 mt-[2px]" />
            <span className="whitespace-normal break-words leading-[15px]">{locationText}</span>
          </>
        ) : (
          <span className="truncate">{item.productType === 'digital' ? 'Digital delivery' : 'Ships worldwide'}</span>
        )}
      </span>
      {item.isProSeller ? (
        <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[#0F6B73] shrink-0">
          <BadgeCheck className="w-3.5 h-3.5" />
          Pro
        </span>
      ) : (
        <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[#1D6F42] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          Escrow
        </span>
      )}
    </div>
  )
}

export default function ProductCard({ item, layout = 'grid', index = 0, headingLevel = 'h3' }: ProductCardProps) {
  const TitleTag = headingLevel
  const [, navigate] = useLocation()
  const [imgError, setImgError] = useState(false)

  const imageUrl = item.images[0]
  const hasImage = Boolean(imageUrl) && !imgError
  const conditionLabel = item.condition ? CONDITION_LABELS[item.condition] : null
  const locationText = [item.city, item.country].filter(Boolean).join(', ')
  const sample = isSampleListing(item)

  const handleOpen = () => {
    navigate(`/products/${item.id}`)
  }

  const handleBuy = (e: React.MouseEvent) => {
    e.stopPropagation()
    navigate(`/checkout/${item.id}`)
  }

  const entry = {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.32, delay: Math.min(index, 8) * 0.04, ease: [0.2, 0.8, 0.2, 1] as const },
  }

  // ----- SWIPE layout -----
  if (layout === 'swipe') {
    return (
      <motion.div {...entry} className="pb-card relative overflow-hidden flex flex-col">
        <button onClick={handleOpen} className="relative w-full overflow-hidden aspect-[4/5] text-left" aria-label={`View ${item.title}`}>
          {hasImage ? (
            <img src={imageUrl} alt={item.title} className="w-full h-full object-cover" loading="lazy" onError={() => setImgError(true)} />
          ) : (
            <MediaFallback title={item.title} category={item.category} />
          )}
          <div className="absolute top-3 left-3 flex gap-1.5 z-10">
            {sample && <SamplePill />}
            {item.isBoosted && <BoostPill />}
            {item.isProSeller && <ProPill />}
          </div>
          <div className="absolute bottom-3 left-3 flex gap-2 flex-wrap z-10">
            {conditionLabel && <ConditionPill label={conditionLabel} />}
          </div>
        </button>
        <div className="absolute top-3 right-3 z-20">
          <FavoriteButton
            listingId={item.id}
            size="md"
            className="flex w-11 h-11 min-w-[44px] min-h-[44px] items-center justify-center"
          />
        </div>

        <div className="p-4 flex flex-col gap-2 flex-1">
          <PriceBlock pi={item.priceInPi} size="lg" />
          <TitleTag className="text-[18px] leading-[24px] font-semibold line-clamp-2 font-heading text-[#182026]">
            {item.title}
          </TitleTag>
          {item.description && <p className="text-sm text-[#5F6A73] line-clamp-2">{item.description}</p>}
          <SellerLine item={item} />
        </div>

        <div className="flex gap-2 px-4 pb-4">
          <button
            onClick={handleOpen}
            className="flex-1 h-12 rounded-2xl text-sm font-semibold transition-all active:scale-[0.97] bg-[#F5EDE0] text-[#182026]"
          >
            View Details
          </button>
          {sample ? (
            <span className="flex-1 h-12 rounded-2xl text-xs font-semibold bg-[#F5EDE0] text-[#5F6A73] flex items-center justify-center text-center px-2">
              Preview sample
            </span>
          ) : (
            <button onClick={handleBuy} className="flex-1 pb-cta !min-h-[48px] !rounded-2xl text-sm">
              Buy with Pi
            </button>
          )}
        </div>
      </motion.div>
    )
  }

  // ----- LIST layout -----
  if (layout === 'list') {
    return (
      <motion.div
        {...entry}
        whileTap={{ scale: 0.985 }}
        // Framer Motion adds tabindex=0 to whileTap elements; the inner buttons are the tab stops.
        tabIndex={-1}
        className="pb-card relative overflow-hidden flex flex-row"
      >
        <button onClick={handleOpen} className="relative w-[120px] shrink-0 overflow-hidden self-stretch" aria-label={`View ${item.title}`}>
          <div className="w-[120px] h-full min-h-[128px]">
            {hasImage ? (
              <img src={imageUrl} alt={item.title} className="w-full h-full object-cover" loading="lazy" onError={() => setImgError(true)} />
            ) : (
              <MediaFallback title={item.title} />
            )}
            <div className="absolute bottom-2 left-2 flex flex-col gap-1 z-10">
              {sample && <SamplePill />}
              {item.isBoosted && <BoostPill />}
            </div>
          </div>
        </button>
        <div className="pointer-events-none absolute top-2 left-0 z-20 flex w-[120px] justify-end pr-2">
          <FavoriteButton
            listingId={item.id}
            size="sm"
            className="pointer-events-auto flex w-11 h-11 min-w-[44px] min-h-[44px] items-center justify-center"
          />
        </div>

        <div className="flex flex-col justify-between gap-1.5 p-3 flex-1 min-w-0">
          <PriceBlock pi={item.priceInPi} />
          <div className="flex items-start justify-between gap-2">
            <button onClick={handleOpen} className="text-left flex-1 min-w-0 min-h-[44px] flex items-center">
              <TitleTag className="text-[14px] leading-[19px] font-semibold line-clamp-2 text-[#182026]">{item.title}</TitleTag>
            </button>
            {conditionLabel && (
              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full shrink-0 bg-[#F5EDE0] text-[#5F6A73]">
                {conditionLabel}
              </span>
            )}
          </div>
          <SellerLine item={item} />
          <div className="flex gap-2 mt-1">
            <button
              onClick={handleOpen}
              className="flex-1 h-11 min-h-[44px] rounded-xl text-xs font-semibold transition-all active:scale-[0.97] bg-[#F5EDE0] text-[#182026]"
            >
              View Details
            </button>
            {sample ? (
              <span className="flex-1 h-11 min-h-[44px] rounded-xl text-[12px] font-semibold bg-[#F5EDE0] text-[#5F6A73] flex items-center justify-center">
                Preview sample
              </span>
            ) : (
              <button
                onClick={handleBuy}
                className="flex-1 h-11 min-h-[44px] rounded-xl text-xs font-bold transition-all active:scale-[0.97] bg-[#0F6B73] text-white"
              >
                Buy with Pi
              </button>
            )}
          </div>
        </div>
      </motion.div>
    )
  }

  // ----- GRID layout (default) -----
  return (
    <motion.article
      {...entry}
      whileTap={{ scale: 0.97 }}
      // Framer Motion adds tabindex=0 to whileTap elements; the inner buttons are the tab stops.
      tabIndex={-1}
      whileHover={{ y: -2 }}
      className="pb-card relative overflow-hidden flex flex-col group"
    >
      <button onClick={handleOpen} className="relative w-full aspect-[4/3] overflow-hidden text-left bg-[#F5EDE0]" aria-label={`View ${item.title}`}>
        {hasImage ? (
          <img
            src={imageUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <MediaFallback title={item.title} category={item.category} />
        )}

        <div className="absolute top-2 left-2 z-10 flex flex-col items-start gap-1">
          {sample && <SamplePill />}
          {item.isProSeller && <ProPill />}
          {item.isBoosted && <BoostPill />}
        </div>


        <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1 z-10">
          {conditionLabel && <ConditionPill label={conditionLabel} />}
        </div>
      </button>
      <div className="absolute top-2 right-2 z-20">
        <FavoriteButton
          listingId={item.id}
          size="sm"
          className="flex w-11 h-11 min-w-[44px] min-h-[44px] items-center justify-center"
        />
      </div>

      <button onClick={handleOpen} className="px-3 pt-2.5 pb-3 flex flex-col gap-1 flex-1 text-left min-w-0">
        <PriceBlock pi={item.priceInPi} />
        <TitleTag className="text-[13.5px] leading-[18px] font-medium line-clamp-2 text-[#182026] min-h-[36px]">
          {item.title}
        </TitleTag>
        <div className="mt-0.5">
          <SellerLine item={item} />
        </div>
        {locationText === '' && item.category && <span className="sr-only">{item.category}</span>}
      </button>
    </motion.article>
  )
}
