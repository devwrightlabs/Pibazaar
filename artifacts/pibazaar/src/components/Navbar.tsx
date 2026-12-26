import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { motion } from 'framer-motion'
import { Globe2, MapPin } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useUIStore } from '@/store/useUIStore'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/components/providers/PiAuthProvider'
import NotificationBell from '@/components/NotificationBell'
import ProfileDrawer from '@/components/ProfileDrawer'
import BazaarNetLogo from '@/components/BazaarNetLogo'

// Mirrors the phone bottom nav destinations 1:1 (Search -> /browse, + Sell -> /create, Dash -> /dashboard), plus Messages.
const DESKTOP_NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/browse', label: 'Browse' },
  { href: '/create', label: 'Sell' },
  { href: '/orders', label: 'Orders' },
  { href: '/messages', label: 'Messages' },
  { href: '/dashboard', label: 'Dashboard' },
]

export default function Navbar() {
  const { currentUser, isAuthenticated } = useStore()
  const jurisdictionMode = useUIStore((s) => s.jurisdictionMode)
  const setJurisdictionMode = useUIStore((s) => s.setJurisdictionMode)
  const { isLoading } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const pathname = useLocation()[0]
  const isLocal = jurisdictionMode === 'local'

  return (
    <header
      className="sticky top-0 z-50 w-full border-b border-[#EADFCF]/80"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        backgroundColor: 'rgba(251,247,241,0.88)',
        backdropFilter: 'saturate(180%) blur(16px)',
        WebkitBackdropFilter: 'saturate(180%) blur(16px)',
      }}
    >
      <div className="phone-shell desktop-header-shell flex items-center justify-between gap-2 h-14">
        {/* Original geometric BazaarNet logo — links home */}
        <Link href="/" className="flex shrink-0 items-center gap-2 min-h-[44px]" aria-label="BazaarNet home">
          <motion.div
            whileTap={{ scale: 0.92 }}
            // Framer Motion adds tabindex=0 to whileTap elements; keep this decorative
            // logo wrapper out of the tab order so the parent link is the only stop.
            tabIndex={-1}
            className="shrink-0 rounded-[12px]"
            style={{ boxShadow: '0 6px 14px -6px rgba(15,107,115,0.55)' }}
          >
            <BazaarNetLogo size={36} />
          </motion.div>
          <span className="text-[18px] font-bold font-heading tracking-tight text-[#182026] whitespace-nowrap">
            BazaarNet
          </span>
        </Link>

        {/* Desktop navigation — replaces the phone bottom nav at lg+ (1024px) */}
        <nav aria-label="Desktop navigation" className="hidden lg:flex flex-1 min-w-0 items-center justify-center gap-1">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-full text-[14px] font-semibold whitespace-nowrap transition-colors hover:bg-[#F5EDE0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F6B73]"
                style={{
                  color: isActive ? '#0B555C' : '#182026',
                  backgroundColor: isActive ? 'rgba(15, 107, 115, 0.10)' : 'transparent',
                }}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        {/* Jurisdiction toggle */}
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={() => setJurisdictionMode(isLocal ? 'global' : 'local')}
          className="flex min-w-0 items-center gap-1.5 h-11 min-h-[44px] px-3 rounded-full text-[12px] font-semibold border transition-colors"
          style={{
            backgroundColor: isLocal ? '#FBEFD9' : '#FFFFFF',
            color: isLocal ? '#9A6416' : '#0F6B73',
            borderColor: isLocal ? '#F0D9AE' : '#EADFCF',
          }}
          aria-label={`Switch to ${isLocal ? 'global' : 'local'} marketplace`}
        >
          {isLocal ? <MapPin className="w-3.5 h-3.5" /> : <Globe2 className="w-3.5 h-3.5" />}
          <span>{isLocal ? 'Local' : 'Global'}</span>
        </motion.button>

        {/* Auth area */}
        <div className="flex shrink-0 items-center gap-1.5">
          <NotificationBell />
          {isLoading ? (
            <Skeleton shape="line" className="h-9 w-20 rounded-xl" />
          ) : isAuthenticated && currentUser ? (
            <button
              onClick={() => setDrawerOpen(true)}
              className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px]"
              aria-label="Open profile menu"
            >
              <div className="w-9 h-9 rounded-full bg-[#0F6B73] flex items-center justify-center overflow-hidden ring-2 ring-white shadow-sm">
                {currentUser.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt={currentUser.username} className="w-full h-full object-cover" />
                ) : (
                  <span className="font-bold text-white text-xs">
                    {(currentUser.username ?? 'P').charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            </button>
          ) : (
            <Link
              href="/login"
              aria-label="Sign in"
              className="inline-flex items-center justify-center gap-1 h-11 min-h-[44px] px-3.5 rounded-full bg-[#FFFFFF] text-[#0F6B73] border border-[#0F6B73]/25 text-[13px] font-bold shadow-sm transition-all active:scale-95"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>

      <ProfileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </header>
  )
}
