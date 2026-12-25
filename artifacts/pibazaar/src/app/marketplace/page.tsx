import { Link } from 'wouter'
import MarketplaceFeed from '@/components/marketplace/MarketplaceFeed'
import ErrorBoundary from '@/components/ErrorBoundary'
import SiteFooter from '@/components/SiteFooter'

export default function MarketplacePage() {
  return (
    <main
      className="min-h-screen w-full overflow-x-hidden bg-[#FFFFFF] text-[#182026]"
      style={{ paddingBottom: 'calc(96px + env(safe-area-inset-bottom))' }}
    >
      <div className="phone-shell pt-4 space-y-4">
        <header className="space-y-1">
          <h1 className="text-[22px] leading-[28px] font-bold font-heading text-[#182026]">
            Marketplace
          </h1>
          <p className="text-[14px] text-[#5A6570]">
            Buy and sell with Pi escrow protection
          </p>
        </header>

        {/* Quick feature pills */}
        <nav className="flex gap-2 overflow-x-auto scrollbar-hide pb-1" aria-label="Marketplace tools">
          <Link
            href="/discovery"
            className="shrink-0 inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold"
          >
            Discover
          </Link>
          <Link
            href="/saved-searches"
            className="shrink-0 inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold"
          >
            Saved Searches
          </Link>
          <Link
            href="/analytics"
            className="shrink-0 inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold"
          >
            Analytics
          </Link>
          <Link
            href="/disputes"
            className="shrink-0 inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold"
          >
            Disputes
          </Link>
        </nav>

        <ErrorBoundary>
          <MarketplaceFeed headingLevel="h2" />
        </ErrorBoundary>
      </div>

      <SiteFooter />
    </main>
  )
}
