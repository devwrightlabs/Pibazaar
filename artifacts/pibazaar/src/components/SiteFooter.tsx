/**
 * SiteFooter — legal and support links reachable from browsing pages.
 * Bottom padding clears the fixed 5-tab mobile navigation.
 */

import { Link } from 'wouter'

export default function SiteFooter() {
  return (
    <footer
      className="mt-8 mb-8 border-t border-border px-4 pt-6 pb-32 text-center text-sm"
      aria-label="Legal and support"
    >
      <nav className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2" aria-label="Legal and support">
        <Link href="/terms" className="inline-flex items-center min-h-[44px] px-1 text-primary hover:underline">
          Terms of Service
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/privacy" className="inline-flex items-center min-h-[44px] px-1 text-primary hover:underline">
          Privacy Policy
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/refund" className="inline-flex items-center min-h-[44px] px-1 text-primary hover:underline">
          Refund Policy
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/support" className="inline-flex items-center min-h-[44px] px-1 text-primary hover:underline">
          Support Hub
        </Link>
      </nav>
      <p className="mt-3 text-xs text-muted-foreground">© BazaarNet · Peer-to-peer marketplace for Pioneers</p>
    </footer>
  )
}
