import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { motion } from 'framer-motion'
import { SearchX, WifiOff, RotateCw, Plus, ShieldCheck } from 'lucide-react'

/** Feed empty state — warm illustration + one clear next action. */
export function FeedEmptyState({
  filtered,
  query,
  onClear,
  headingLevel = 'h3',
}: {
  filtered?: boolean
  query?: string
  onClear?: () => void
  /** Heading level so the state never skips a level under the page h1. */
  headingLevel?: 'h2' | 'h3'
}) {
  const Heading = headingLevel
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-4 mt-2 flex flex-col items-center text-center rounded-[24px] border border-dashed border-[#E0D2BD] bg-white/70 px-6 py-10"
    >
      <div className="relative mb-4">
        <div className="w-16 h-16 rounded-[20px] bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center rotate-[-4deg]">
          <SearchX className="w-7 h-7" />
        </div>
        <div className="absolute -right-2 -bottom-1 w-7 h-7 rounded-full bg-[#C8643B] text-white flex items-center justify-center shadow-md rotate-[6deg]">
          <Plus className="w-4 h-4" strokeWidth={2.6} />
        </div>
      </div>
      <Heading className="text-[18px] leading-[24px] font-bold font-heading text-[#182026]">
        {filtered ? 'No matches yet' : 'No listings found'}
      </Heading>
      <p className="mt-1 text-[14px] leading-[20px] text-[#5F6A73] max-w-[270px]">
        {filtered
          ? query
            ? `Nothing matches “${query}”. Try different keywords or clear your filters.`
            : 'Try a different category, condition, or search term.'
          : 'Be the first Pioneer to list something here — it only takes a minute.'}
      </p>
      {filtered && onClear ? (
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={onClear}
          className="mt-5 inline-flex items-center justify-center h-12 px-6 rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold shadow-[0_10px_24px_-12px_rgba(15,107,115,0.8)]"
        >
          Clear filters
        </motion.button>
      ) : (
        <Link
          href="/create"
          className="mt-5 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold shadow-[0_10px_24px_-12px_rgba(15,107,115,0.8)] active:scale-[0.97] transition"
        >
          <Plus className="w-4 h-4" strokeWidth={2.6} />
          List an item
        </Link>
      )}
    </motion.div>
  )
}

/** Feed error state — plain explanation, data-safe reassurance, Retry. */
export function FeedErrorState({
  message,
  onRetry,
  headingLevel = 'h3',
}: {
  message?: ReactNode
  onRetry: () => void
  headingLevel?: 'h2' | 'h3'
}) {
  const Heading = headingLevel
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="mx-4 mt-2 flex flex-col items-center text-center rounded-[24px] border border-[#F3D3CE] bg-white px-6 py-10 shadow-[0_8px_24px_-16px_rgba(198,40,40,0.35)]"
    >
      <div className="w-16 h-16 rounded-[20px] bg-[#FCE8E6] text-[#C62828] flex items-center justify-center mb-4">
        <WifiOff className="w-7 h-7" />
      </div>
      <Heading className="text-[18px] leading-[24px] font-bold font-heading text-[#182026]">Couldn&apos;t load listings</Heading>
      <p className="mt-1 text-[14px] leading-[20px] text-[#5F6A73] max-w-[280px]">
        {message || 'The marketplace took too long to respond. Check your connection and try again.'}
      </p>
      <p className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-[#1D6F42]">
        <ShieldCheck className="w-3.5 h-3.5" />
        Your saved items and orders are safe.
      </p>
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={onRetry}
        className="mt-5 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold shadow-[0_10px_24px_-12px_rgba(15,107,115,0.8)]"
      >
        <RotateCw className="w-4 h-4" />
        Retry
      </motion.button>
    </motion.div>
  )
}
