import { Link } from 'wouter'

const LINKS = [
  { href: '/help', label: 'Help' },
  { href: '/support', label: 'Support' },
  { href: '/refund', label: 'Refunds' },
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
]

export default function LegalFooter() {
  return (
    <footer
      className="px-4 pt-8"
      style={{ paddingBottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}
    >
      <nav className="flex flex-wrap justify-center gap-x-4 gap-y-2" aria-label="Policies">
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="text-xs font-semibold"
            style={{ color: 'var(--color-subtext)' }}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <p className="mt-3 text-center text-[11px]" style={{ color: 'var(--color-subtext)' }}>
        BazaarNet · peer-to-peer marketplace for Pioneers
      </p>
    </footer>
  )
}
