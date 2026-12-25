import { Link, useLocation } from 'wouter'
import { motion } from 'framer-motion'
import { House, Search, Plus, ReceiptText, LayoutDashboard } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

interface NavItem {
  href: string
  label: string
  Icon: LucideIcon
}

const LEFT_ITEMS: NavItem[] = [
  { href: '/', label: 'Home', Icon: House },
  { href: '/browse', label: 'Search', Icon: Search },
]

const RIGHT_ITEMS: NavItem[] = [
  { href: '/orders', label: 'Orders', Icon: ReceiptText },
  { href: '/dashboard', label: 'Dash', Icon: LayoutDashboard },
]

export default function BottomNav() {
  const pathname = useLocation()[0]

  const renderItem = (item: NavItem) => {
    const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
    const Icon = item.Icon
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        className="relative flex flex-1 basis-0 min-w-0 flex-col items-center justify-center gap-1 min-h-[48px] pt-1.5 pb-1"
      >
        <motion.span
          whileTap={{ scale: 0.88 }}
          // Framer Motion adds tabindex=0 to whileTap elements; the parent link is the tab stop.
          tabIndex={-1}
          className="relative flex items-center justify-center h-8 w-12 rounded-full transition-colors"
          style={{ backgroundColor: isActive ? 'rgba(15, 107, 115, 0.10)' : 'transparent' }}
        >
          <Icon
            className="w-[22px] h-[22px]"
            strokeWidth={isActive ? 2.4 : 1.9}
            color={isActive ? '#0F6B73' : '#6B7680'}
          />
        </motion.span>
        <span
          className="max-w-full truncate whitespace-nowrap text-[12px] leading-[15px] tracking-tight"
          style={{ color: isActive ? '#0F6B73' : '#6B7680', fontWeight: isActive ? 700 : 600 }}
        >
          {item.label}
        </span>
      </Link>
    )
  }

  const sellActive = pathname.startsWith('/create')

  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none lg:hidden"
      style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
    >
      <div className="phone-shell pointer-events-auto">
        <div
          className="relative flex items-end justify-around rounded-[24px] border border-[#EADFCF] px-1 pt-1.5 pb-1.5"
          style={{
            backgroundColor: 'rgba(255,255,255,0.92)',
            backdropFilter: 'saturate(180%) blur(18px)',
            WebkitBackdropFilter: 'saturate(180%) blur(18px)',
            boxShadow: '0 2px 6px rgba(24,32,38,0.05), 0 18px 40px -18px rgba(24,32,38,0.30)',
          }}
        >
          {LEFT_ITEMS.map(renderItem)}

          {/* Center Sell — elevated focal button */}
          <Link
            href="/create"
            aria-label="Sell an item"
            className="relative flex flex-1 basis-0 min-w-0 flex-col items-center justify-end gap-1 min-h-[48px] pb-1"
          >
            <motion.span
              whileTap={{ scale: 0.9 }}
              // Framer Motion adds tabindex=0 to whileTap elements; the parent link is the tab stop.
              tabIndex={-1}
              className="absolute -top-[26px] flex items-center justify-center w-[56px] h-[56px] rounded-full border-[4px]"
              style={{
                borderColor: '#FBF7F1',
                background: sellActive
                  ? 'linear-gradient(160deg, #C8643B 0%, #B3542E 100%)'
                  : 'linear-gradient(160deg, #17808A 0%, #0F6B73 55%, #0B555C 100%)',
                boxShadow: '0 10px 22px -8px rgba(15, 107, 115, 0.75), 0 1px 0 rgba(255,255,255,0.25) inset',
              }}
            >
              <Plus className="w-7 h-7 text-white" strokeWidth={2.6} />
            </motion.span>
            <span
              className="max-w-full truncate whitespace-nowrap text-[12px] leading-[15px] font-bold tracking-tight"
              style={{ color: sellActive ? '#9A4A26' : '#0F6B73' }}
            >
              + Sell
            </span>
          </Link>

          {RIGHT_ITEMS.map(renderItem)}
        </div>
      </div>
    </nav>
  )
}
