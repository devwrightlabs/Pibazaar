/**
 * SiteFooter — simple legal/support footer shown on browsing pages (/, /marketplace,
 * /browse) so Terms, Privacy and Support are reachable without visiting /login.
 * Bottom padding clears the fixed bottom navigation.
 */

import { Link } from 'wouter'

export default function SiteFooter() {
  return (
    <footer
      className="mt-8 mb-8 border-t border-border px-4 pt-6 pb-32 text-center text-sm"
      aria-label="Legal and support"
    >
      <nav className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
        <Link href="/terms" className="text-primary hover:underline">
          Terms of Service
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/privacy" className="text-primary hover:underline">
          Privacy Policy
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/refund" className="text-primary hover:underline">
          Refund Policy
        </Link>
        <span className="text-muted-foreground" aria-hidden="true">·</span>
        <Link href="/support" className="text-primary hover:underline">
          Support
        </Link>
      </nav>
      <p className="mt-3 text-xs text-muted-foreground">© PiBazaar · Built for the Pi Network community</p>
    </footer>
  )
}
