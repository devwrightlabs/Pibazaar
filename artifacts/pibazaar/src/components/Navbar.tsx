import { useState } from 'react'
import { Link } from 'wouter'
import { useStore } from '@/store/useStore'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/components/providers/PiAuthProvider'
import NotificationBell from '@/components/NotificationBell'
import ProfileDrawer from '@/components/ProfileDrawer'

export default function Navbar() {
  const { currentUser, isAuthenticated } = useStore()
  const { isLoading } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)

  return (
    <header
      className="sticky top-0 z-50 w-full border-b"
      style={{
        backgroundColor: 'rgba(246, 241, 234, 0.92)',
        borderColor: 'var(--color-border-token)',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        backdropFilter: 'blur(12px)',
      }}
    >
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3" style={{ paddingLeft: 16, paddingRight: 16 }}>
        <Link href="/" className="flex min-w-0 items-center gap-2" aria-label="BazaarNet home">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--color-gold)' }}
          >
            <span className="text-sm font-bold" style={{ color: '#FFF8F2' }}>π</span>
          </div>
          <span className="truncate font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>
            BazaarNet
          </span>
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          <NotificationBell />
          {isLoading ? (
            <Skeleton shape="line" className="h-9 w-20 rounded-xl" />
          ) : isAuthenticated && currentUser ? (
            <button
              onClick={() => setDrawerOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--color-gold)' }}
              aria-label="Open profile menu"
            >
              <span className="text-sm font-bold" style={{ color: '#FFF8F2' }}>
                {(currentUser.username ?? 'P').charAt(0).toUpperCase()}
              </span>
            </button>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold"
              style={{ backgroundColor: 'var(--color-gold)', color: '#FFF8F2' }}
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
