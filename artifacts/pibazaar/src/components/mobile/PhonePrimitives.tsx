import React from 'react'
import { Link, useLocation } from 'wouter'
import { ChevronLeft, Check, AlertCircle, ShieldCheck, Star, RotateCw, ShieldAlert } from 'lucide-react'
import { motion } from 'framer-motion'

interface PhoneScreenProps {
  title: string
  /** Render the top-bar title as a non-heading when the page body owns the h1. */
  titleAs?: 'h1' | 'p'
  subtitle?: string
  backHref?: string
  backLabel?: string
  rightSlot?: React.ReactNode
  children: React.ReactNode
  bottomBar?: React.ReactNode
  bottomBarClassName?: string
  bottomClearance?: number
}

/**
 * Centered phone-native screen shell (375px–430px iPhone fit, 8pt spacing,
 * crisp white surface, safe-area padding, zero horizontal overflow).
 */
export function PhoneScreen({
  title,
  titleAs = 'h1',
  subtitle,
  backHref,
  backLabel = 'Back',
  rightSlot,
  children,
  bottomBar,
  bottomBarClassName,
  bottomClearance = 112,
}: PhoneScreenProps) {
  const [, setLocation] = useLocation()

  return (
    <main
      className="min-h-screen w-full overflow-x-hidden bg-[#FBF7F1] text-[#182026]"
      style={{
        paddingTop: 'max(16px, env(safe-area-inset-top))',
        paddingBottom: bottomBar
          ? 'calc(320px + env(safe-area-inset-bottom))'
          : 'calc(' + bottomClearance + 'px + env(safe-area-inset-bottom))',
      }}
    >
      <div className="phone-shell">
        <header className="flex items-center justify-between gap-2 py-2 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            {backHref ? (
              <Link
                href={backHref}
                aria-label={backLabel}
                className="inline-flex items-center justify-center w-11 h-11 -ml-2 rounded-full text-[#182026] hover:bg-[#F5EDE0] active:scale-95 transition shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => (window.history.length > 1 ? window.history.back() : setLocation('/'))}
                aria-label={backLabel}
                className="inline-flex items-center justify-center w-11 h-11 -ml-2 rounded-full text-[#182026] hover:bg-[#F5EDE0] active:scale-95 transition shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              {titleAs === 'p' ? (
                <p className="text-[20px] leading-[26px] font-bold font-heading text-[#182026] truncate">
                  {title}
                </p>
              ) : (
                <h1 className="text-[20px] leading-[26px] font-bold font-heading text-[#182026] truncate">
                  {title}
                </h1>
              )}
              {subtitle && (
                <p className="text-[13px] leading-[18px] text-[#5A6570] line-clamp-2">{subtitle}</p>
              )}
            </div>
          </div>
          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </header>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          className="space-y-4"
        >
          {children}
        </motion.div>
      </div>

      {bottomBar && (
        <div
          className={`fixed inset-x-0 z-30 pointer-events-none${bottomBarClassName ? ` ${bottomBarClassName}` : ""}`}
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
        >
          <div className="phone-shell pointer-events-auto">
            <div
              className="rounded-[24px] border border-[#EADFCF] px-3 pt-3 pb-3"
              style={{
                backgroundColor: 'rgba(255,255,255,0.94)',
                backdropFilter: 'saturate(180%) blur(18px)',
                WebkitBackdropFilter: 'saturate(180%) blur(18px)',
                boxShadow: '0 2px 6px rgba(24,32,38,0.05), 0 18px 40px -18px rgba(24,32,38,0.30)',
              }}
            >
              {bottomBar}
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

/** State 1 — Empty: warm sand circular icon, clear title, 1-line helper, single deep-teal pill CTA */
export function EmptyStateCard({
  icon,
  title,
  description,
  ctaLabel,
  onCta,
  ctaHref,
}: {
  icon: React.ReactNode
  title: string
  description: string
  ctaLabel?: string
  onCta?: () => void
  ctaHref?: string
}) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-4 rounded-[24px] border border-dashed border-[#E0D2BD] bg-white/70">
      <div className="w-16 h-16 rounded-[20px] bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center mb-4">
        {icon}
      </div>
      <h2 className="text-[18px] font-semibold font-heading text-[#182026] mb-1">{title}</h2>
      <p className="text-[14px] text-[#5A6570] max-w-[280px] mb-6">{description}</p>
      {ctaLabel && ctaHref && (
        <Link
          href={ctaHref}
          className="inline-flex items-center justify-center h-12 px-6 rounded-2xl bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-bold transition active:scale-[0.97]"
        >
          {ctaLabel}
        </Link>
      )}
      {ctaLabel && !ctaHref && onCta && (
        <button
          type="button"
          onClick={onCta}
          className="inline-flex items-center justify-center h-12 px-6 rounded-2xl bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-bold transition active:scale-[0.97]"
        >
          {ctaLabel}
        </button>
      )}
    </div>
  )
}

/** State 2 — Loading: layout-matching skeleton rows (rounded thumbnail + 2 gray text bars, NO spinners) */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 p-3 rounded-2xl bg-[#F5EDE0]/60"
        >
          <div className="w-14 h-14 rounded-xl skeleton-shimmer shrink-0" />
          <div className="flex-1 space-y-2 min-w-0">
            <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-1/2 rounded-md skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** State 3 — Error: soft blush circular !, clear title + reassurance, single Try again pill CTA */
export function ErrorStateCard({
  title,
  description,
  onRetry,
  titleAs = 'h2',
}: {
  title: string
  description: string
  onRetry?: () => void
  /** Heading level for the error title (use h1 when the screen shell title is not a heading). */
  titleAs?: 'h1' | 'h2'
}) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-4 rounded-[24px] border border-[#F3D3CE] bg-white" role="alert">
      <div className="w-16 h-16 rounded-[20px] bg-[#FCE8E6] text-[#C62828] flex items-center justify-center mb-4">
        <AlertCircle className="w-7 h-7" />
      </div>
      {titleAs === 'h1' ? (
        <h1 className="text-[18px] font-semibold font-heading text-[#182026] mb-1">{title}</h1>
      ) : (
        <h2 className="text-[18px] font-semibold font-heading text-[#182026] mb-1">{title}</h2>
      )}
      <p className="text-[14px] text-[#5A6570] max-w-[280px] mb-2">{description}</p>
      <p className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#1D6F42] mb-6">
        <ShieldCheck className="w-3.5 h-3.5" />
        Your data is safe — nothing was changed.
      </p>
      {onRetry && (
        <motion.button
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={onRetry}
          className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-[#0F6B73] hover:bg-[#0B555C] text-[#FFFFFF] text-[15px] font-bold transition"
        >
          <RotateCw className="w-4 h-4" />
          Retry
        </motion.button>
      )}
    </div>
  )
}

/** State 4 — Success toast: dark bottom pill with green checkmark & matching verb */
export function SuccessToast({
  message,
  visible,
}: {
  message: string | null
  visible: boolean
}) {
  if (!visible || !message) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#182026] text-[#FFFFFF] text-[14px] font-medium shadow-lg whitespace-nowrap"
      style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
    >
      <span className="w-5 h-5 rounded-full bg-[#E3F2E8] text-[#1D6F42] flex items-center justify-center shrink-0">
        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
      </span>
      <span>{message}</span>
    </div>
  )
}

/** Verified Pioneer badge + star rating pill */
export function VerifiedPioneerPill({
  isVerified,
  trustScore,
  reviewCount,
}: {
  isVerified?: boolean
  trustScore?: number
  reviewCount?: number
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {isVerified && (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E3F2E8] text-[#1D6F42] text-[12px] font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          Verified Pioneer
        </span>
      )}
      {typeof trustScore === 'number' && (
        <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[#5A6570]">
          <Star className="w-3.5 h-3.5 fill-[#0F6B73] text-[#0F6B73]" />
          <span className="text-[#182026] font-semibold">{trustScore.toFixed(1)}</span>
          {typeof reviewCount === 'number' && <span>({reviewCount})</span>}
        </span>
      )}
    </div>
  )
}
