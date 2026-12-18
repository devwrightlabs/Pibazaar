

import { Link, useLocation } from 'wouter'
import { Badge } from '@/components/ui/badge'

/* ─── SVG icon helpers ────────────────────────────────────────────────── */

function HomeIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-gold)' : 'var(--color-subtext)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5z" />
      <path d="M9 21V12h6v9" />
    </svg>
  )
}

function SearchIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-gold)' : 'var(--color-subtext)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </svg>
  )
}

function OrdersIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-gold)' : 'var(--color-subtext)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="18" rx="2" />
      <path d="M8 7h8M8 12h6M8 17h4" />
    </svg>
  )
}

function HeartIcon({ active }: { active: boolean }) {
  return active ? (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="var(--color-gold)" aria-hidden="true">
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  ) : (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-subtext)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  )
}

function DashboardIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-gold)' : 'var(--color-subtext)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="4" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="11" width="7" height="10" rx="1" />
    </svg>
  )
}

function SettingsIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-gold)' : 'var(--color-subtext)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

/* ─── Nav definition ──────────────────────────────────────────────────── */

interface NavItem {
  href: string
  label: string
  Icon: (props: { active: boolean }) => React.JSX.Element
  badgeCount?: number
}

const LEFT_ITEMS: NavItem[] = [
  { href: '/', label: 'Home', Icon: HomeIcon },
  { href: '/browse', label: 'Search', Icon: SearchIcon },
]

const RIGHT_ITEMS: NavItem[] = [
  { href: '/saved', label: 'Saved', Icon: HeartIcon },
  { href: '/orders', label: 'My Orders', Icon: OrdersIcon, badgeCount: 0 },
  { href: '/dashboard', label: 'Dashboard', Icon: DashboardIcon },
  { href: '/settings', label: 'Settings', Icon: SettingsIcon },
]

/* ─── Component ───────────────────────────────────────────────────────── */

export default function BottomNav() {
  const pathname = useLocation()[0]

  const renderItem = (item: NavItem) => {
    const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
    return (
      <Link
        key={item.href}
        href={item.href}
        className="flex flex-1 basis-0 min-w-0 flex-col items-center gap-1 min-h-[44px] py-1 transition-colors active:scale-95"
      >
        <div className="relative">
          <item.Icon active={isActive} />
          {item.badgeCount !== undefined && item.badgeCount > 0 && (
            <Badge
              variant="error"
              count={item.badgeCount}
              className="absolute -top-1.5 -right-2.5"
            />
          )}
        </div>
        <span
          className="max-w-full truncate whitespace-nowrap text-[10px] font-semibold tracking-normal sm:text-[11px] sm:tracking-wider"
          style={{ color: isActive ? 'var(--color-gold)' : 'var(--color-subtext)' }}
        >
          {item.label}
        </span>
      </Link>
    )
  }

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around px-1 py-3 border-t sm:px-2"
      style={{
        backgroundColor: 'var(--color-secondary-bg)',
        borderColor: 'var(--color-border)',
        minWidth: '320px',
      }}
    >
      {LEFT_ITEMS.map(renderItem)}

      {/* Center Sell button */}
      <Link href="/create" className="flex flex-1 basis-0 min-w-0 flex-col items-center gap-0.5 -mt-4 min-h-[44px]">
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center text-2xl shadow-lg border-4 transition-transform active:scale-90"
          style={{
            backgroundColor: 'var(--color-gold)',
            borderColor: 'var(--color-secondary-bg)',
          }}
        >
          <span style={{ color: '#0A0A0F', fontWeight: 900, fontSize: '28px', lineHeight: 1 }}>+</span>
        </div>
        <span
          className="max-w-full truncate whitespace-nowrap text-[10px] font-bold tracking-normal sm:text-[11px] sm:tracking-wider"
          style={{ color: pathname.startsWith('/create') ? 'var(--color-gold)' : 'var(--color-subtext)' }}
        >
          Sell
        </span>
      </Link>

      {RIGHT_ITEMS.map(renderItem)}
    </nav>
  )
}
