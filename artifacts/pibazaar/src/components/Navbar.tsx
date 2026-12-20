import { useState } from 'react'
import { Link } from 'wouter'
import { motion } from 'framer-motion'
import { Globe2, MapPin } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { useUIStore } from '@/store/useUIStore'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/components/providers/PiAuthProvider'
import NotificationBell from '@/components/NotificationBell'
import ProfileDrawer from '@/components/ProfileDrawer'

export default function Navbar() {
  const { currentUser, isAuthenticated } = useStore()
  const jurisdictionMode = useUIStore((s) => s.jurisdictionMode)
  const setJurisdictionMode = useUIStore((s) => s.setJurisdictionMode)
  const { isLoading } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const isLocal = jurisdictionMode === 'local'

  return (
    <header
      className="sticky top-0 z-50 w-full border-b border-[#EADFCF]/80"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        backgroundColor: 'rgba(251,247,241,0.86)',
        backdropFilter: 'saturate(180%) blur(16px)',
        WebkitBackdropFilter: 'saturate(180%) blur(16px)',
      }}
    >
      <div className="phone-shell flex items-center justify-between gap-2 h-14">
        {/* Logo — links home */}
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="Go home">
          <motion.div
            whileTap={{ scale: 0.92 }}
            className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
            style={{
              background: 'linear-gradient(160deg, #17808A 0%, #0F6B73 55%, #0B555C 100%)',
              boxShadow: '0 6px 14px -6px rgba(15,107,115,0.7)',
            }}
          >
            <span className="font-bold text-[#FFFFFF] text-[17px] leading-none">π</span>
          </motion.div>
          <span className="text-[18px] font-bold font-heading tracking-tight text-[#182026] whitespace-nowrap">
            Pi Bazaar
          </span>
        </Link>

        {/* Jurisdiction toggle */}
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={() => setJurisdictionMode(isLocal ? 'global' : 'local')}
          className="flex min-w-0 items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border transition-colors"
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
              className="flex items-center gap-2"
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
              className="inline-flex items-center justify-center gap-1 h-9 px-3.5 rounded-full bg-[#FFFFFF] text-[#0F6B73] border border-[#0F6B73]/25 text-[13px] font-bold shadow-sm transition-all active:scale-95"
            >
              <span aria-hidden="true">π</span> Sign in
            </Link>
          )}
        </div>
      </div>

      <ProfileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </header>
  )
}
