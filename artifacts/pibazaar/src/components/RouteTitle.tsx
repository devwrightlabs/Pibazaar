import { useEffect } from 'react'
import { useLocation } from 'wouter'

const BRAND = 'BazaarNet'

const EXACT_TITLES: Record<string, string> = {
  '/': BRAND + ' — Local Pi Marketplace',
  '/browse': 'Browse Listings · ' + BRAND,
  '/marketplace': 'Marketplace · ' + BRAND,
  '/discovery': 'Discovery · ' + BRAND,
  '/map': 'Map · ' + BRAND,
  '/messages': 'Messages · ' + BRAND,
  '/chat': 'Messages · ' + BRAND,
  '/chat/new': 'New Message · ' + BRAND,
  '/orders': 'Orders · ' + BRAND,
  '/dashboard': 'Dashboard · ' + BRAND,
  '/login': 'Sign In · ' + BRAND,
  '/create': 'Sell an Item · ' + BRAND,
  '/bulk-upload': 'Bulk Upload · ' + BRAND,
  '/profile': 'Profile · ' + BRAND,
  '/settings': 'Settings · ' + BRAND,
  '/notifications': 'Notifications · ' + BRAND,
  '/saved': 'Saved Listings · ' + BRAND,
  '/saved-searches': 'Saved Searches · ' + BRAND,
  '/analytics': 'Seller Analytics · ' + BRAND,
  '/seller/analytics': 'Seller Analytics · ' + BRAND,
  '/disputes': 'Disputes · ' + BRAND,
  '/shipping': 'Shipping · ' + BRAND,
  '/support': 'Support Hub · ' + BRAND,
  '/help': 'Support Hub · ' + BRAND,
  '/terms': 'Terms of Service · ' + BRAND,
  '/privacy': 'Privacy Policy · ' + BRAND,
  '/refund': 'Refund Policy · ' + BRAND,
  '/refunds': 'Refund Policy · ' + BRAND,
  '/admin/features': 'Feature Flags · ' + BRAND,
}

const PREFIX_TITLES: Array<[RegExp, string]> = [
  [/^\/products\/[^/]+$/, 'Listing · ' + BRAND],
  [/^\/messages\/[^/]+$/, 'Conversation · ' + BRAND],
  [/^\/chat\/[^/]+$/, 'Conversation · ' + BRAND],
  [/^\/orders\/[^/]+$/, 'Order Details · ' + BRAND],
  [/^\/checkout\/[^/]+$/, 'Checkout · ' + BRAND],
  [/^\/transactions\/escrow\/[^/]+$/, 'Escrow · ' + BRAND],
]

export function titleForPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (EXACT_TITLES[path]) return EXACT_TITLES[path]
  for (const [re, title] of PREFIX_TITLES) {
    if (re.test(path)) return title
  }
  return 'Page Not Found · ' + BRAND
}

/**
 * Sets a unique, descriptive document.title per route.
 * Rendered before the route tree so pages with dynamic titles (e.g. product
 * detail) can override it in their own effects, which run afterwards.
 */
/**
 * Wave 7: keep crawler directives in sync with what the page actually shows.
 * - Not-found views (unknown routes and missing listings) get
 *   <meta name="robots" content="noindex, nofollow"> and lose <link rel="canonical">
 *   so a nonexistent URL is never declared canonical.
 * - Valid views restore "index, follow" and the canonical for the current path.
 */
export function applyIndexingState(notFound: boolean, path: string) {
  let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
  if (!robots) {
    robots = document.createElement('meta')
    robots.setAttribute('name', 'robots')
    document.head.appendChild(robots)
  }
  robots.setAttribute('content', notFound ? 'noindex, nofollow' : 'index, follow')

  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (notFound) {
    canonical?.remove()
    return
  }
  const href = window.location.origin + path
  if (canonical) {
    canonical.setAttribute('href', href)
    return
  }
  const link = document.createElement('link')
  link.setAttribute('rel', 'canonical')
  link.setAttribute('href', href)
  document.head.appendChild(link)
}

export function isNotFoundTitle(pathname: string): boolean {
  return titleForPath(pathname) === 'Page Not Found · ' + BRAND
}

export default function RouteTitle() {
  const [location] = useLocation()
  useEffect(() => {
    const path = location.split(/[?#]/)[0] || '/'
    document.title = titleForPath(path)
    // Product detail decides its own not-found state once the listing request
    // settles (see app/products/[id]/page.tsx); every other route is decided here.
    const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
    if (/^\/products\/[^/]+$/.test(normalized)) {
      applyIndexingState(false, path)
      return
    }
    applyIndexingState(isNotFoundTitle(path), path)
  }, [location])
  return null
}
