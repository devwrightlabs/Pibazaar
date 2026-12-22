import { useState } from 'react'
import { useStore } from '@/store/useStore'
import { usePiAuth } from '@/components/providers/PiAuthProvider'
import ErrorBoundary from '@/components/ErrorBoundary'
import MarketplaceFeed from '@/components/marketplace/MarketplaceFeed'
import MapModal from '@/components/MapModal'

export default function HomePage() {
  const { isAuthenticated } = useStore()
  const { handleLogin, loggingIn, error: authError } = usePiAuth()
  const [locationModalOpen, setLocationModalOpen] = useState(false)

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl">
        {!isAuthenticated && (
          <section className="mx-4 mt-4 rounded-2xl p-4 shadow-card" style={{ backgroundColor: 'var(--color-card-bg)' }}>
            <p className="text-xs font-semibold tracking-wide" style={{ color: 'var(--color-gold)' }}>
              PIONEER MARKETPLACE
            </p>
            <h1 className="mt-1 font-heading text-2xl font-bold" style={{ color: 'var(--color-text)' }}>
              Buy and sell nearby with Pi
            </h1>
            <p className="mt-2 text-sm" style={{ color: 'var(--color-subtext)' }}>
              Photos first, prices in Pi, and checkout that never asks for your wallet passphrase.
            </p>
            <button
              onClick={() => void handleLogin()}
              disabled={loggingIn}
              className="mt-4 flex h-12 w-full items-center justify-center rounded-2xl text-base font-bold disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-gold)', color: '#FFF8F2' }}
            >
              {loggingIn ? 'Connecting…' : 'Login with Pi'}
            </button>
            {authError && (
              <p className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>
                {authError}
              </p>
            )}
          </section>
        )}

        <div className="flex items-end justify-between px-4 pb-2 pt-4">
          <div>
            <p className="text-xs font-semibold tracking-wide" style={{ color: 'var(--color-subtext)' }}>
              NEAR YOU
            </p>
            <h2 className="font-heading text-xl font-bold" style={{ color: 'var(--color-text)' }}>
              Today’s listings
            </h2>
          </div>
          <button
            onClick={() => setLocationModalOpen(true)}
            className="h-11 rounded-full px-4 text-sm font-semibold"
            style={{ backgroundColor: 'var(--color-card-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border-token)' }}
          >
            Map
          </button>
        </div>

        <ErrorBoundary>
          <MarketplaceFeed />
        </ErrorBoundary>
      </div>

      <MapModal open={locationModalOpen} onClose={() => setLocationModalOpen(false)} />
    </main>
  )
}
