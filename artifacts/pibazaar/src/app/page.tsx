

import { useState, useCallback, useEffect } from 'react'
import { useStore } from '@/store/useStore'
import { usePiAuth } from '@/components/providers/PiAuthProvider'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import ErrorBoundary from '@/components/ErrorBoundary'
import MarketplaceFeed from '@/components/marketplace/MarketplaceFeed'
import PullToRefresh from '@/components/marketplace/PullToRefresh'
import MapWrapper from '@/components/MapWrapper'
import MapModal from '@/components/MapModal'
import LeftSidebar from '@/components/layout/LeftSidebar'
import SiteFooter from '@/components/SiteFooter'
import { motion } from 'framer-motion'
import { ShieldCheck, Lock, MapPin, Menu, LayoutGrid, Map as MapIcon, ArrowRight, Sparkles } from 'lucide-react'
import { Link } from 'wouter'

/* ─── Unified feed skeleton ────────────────────────────────────────────── */

const SKELETON_GRID_COUNT = 6

function FeedSkeleton() {
  return (
    <div className="px-4" aria-busy="true" aria-label="Loading listings">
      <div className="flex items-center justify-between mb-4 mt-2">
        <div className="skeleton-shimmer h-6 w-40 rounded-lg" />
        <div className="skeleton-shimmer h-4 w-14 rounded-lg" />
      </div>
      <div className="skeleton-shimmer h-12 w-full rounded-2xl mb-3" />
      <div className="flex gap-2 mb-4 overflow-hidden">
        {[64, 112, 112, 96].map((w, i) => (
          <div key={i} className="skeleton-shimmer h-9 rounded-full shrink-0" style={{ width: w }} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: SKELETON_GRID_COUNT }).map((_, i) => (
          <div key={i} className="pb-card overflow-hidden">
            <div className="skeleton-shimmer w-full aspect-[4/3]" />
            <div className="px-3 pt-2.5 pb-3 space-y-2">
              <div className="skeleton-shimmer h-5 rounded-md w-3/5" />
              <div className="skeleton-shimmer h-3.5 rounded-md w-4/5" />
              <div className="skeleton-shimmer h-3 rounded-md w-2/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ─── Home Page ─────────────────────────────────────────────────────────── */

export default function HomePage() {
  const { isAuthenticated, currentUser, mapRadius, setMapRadius } = useStore()
  const { handleLogin, loading: authLoading, loggingIn, error: authError } = usePiAuth()
  const [refreshKey, setRefreshKey] = useState(0)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [locationModalOpen, setLocationModalOpen] = useState(false)
  const [pageReady, setPageReady] = useState(false)
  const [discoveryView, setDiscoveryView] = useState<'list' | 'map'>('list')

  useEffect(() => {
    const timer = setTimeout(() => setPageReady(true), 100)
    return () => clearTimeout(timer)
  }, [])

  const handleRefresh = useCallback(async () => {
    setRefreshKey((k) => k + 1)
    await new Promise<void>((r) => setTimeout(r, 800))
  }, [])

  const handleSidebarToggle = () => {
    setSidebarOpen((prev) => !prev)
  }

  return (
    <main className="min-h-screen min-w-[320px] bg-background">
      <PullToRefresh onRefresh={handleRefresh}>
        {/* ── Problem-first hero (unauthenticated) ─────────────────────── */}
        {!isAuthenticated && (
          <section className="phone-shell pt-2 pb-1 space-y-2 bn-home-hero-section">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
              className="pb-hero !p-3.5 bn-home-hero"
            >
              <div className="relative z-10">
                <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-white/15 text-[12px] font-bold uppercase tracking-[0.08em] text-white/95 backdrop-blur">
                  <Sparkles className="w-3.5 h-3.5" />
                  BazaarNet · Peer-to-peer Pi trades
                </span>
                <h1 className="mt-2 bn-home-hero-title text-[25px] leading-[30px] font-bold font-heading tracking-tight text-white">
                  Buy and sell locally for <span className="text-[#F6C879]">Pi</span> without guessing who to trust.
                </h1>
                <p className="mt-2 text-[14px] leading-[20px] text-white/85 max-w-[330px]">
                  Upfront Pi escrow, photo proof of delivery, and Verified Pioneer reviews — built for real everyday trades.
                </p>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  onClick={() => void handleLogin()}
                  disabled={loggingIn}
                  className="mt-3 bn-home-hero-cta w-full h-[46px] rounded-2xl bg-white text-[#0B555C] font-bold text-[16px] flex items-center justify-center gap-2 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.45)] disabled:opacity-60"
                >
                  <span>{loggingIn ? 'Connecting…' : 'Sign in with Pi'}</span>
                </motion.button>

                {authError && (
                  <p className="mt-3 text-xs text-[#FFD9D2]" role="alert">
                    {authError}
                  </p>
                )}

                <div className="mt-2 bn-home-hero-trust grid grid-cols-3 gap-2">
                  {[
                    { Icon: Lock, label: 'Upfront escrow' },
                    { Icon: ShieldCheck, label: 'Delivery proof' },
                    { Icon: MapPin, label: 'Verified reviews' },
                  ].map(({ Icon, label }) => (
                    <div key={label} className="flex flex-col items-center gap-1 rounded-xl bg-white/10 py-1.5 px-1 text-center backdrop-blur">
                      <Icon className="w-4 h-4 text-[#F6C879]" />
                      <span className="text-[12px] font-semibold leading-[15px] text-white/95">{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>

            {/* Proactive one-tap next steps */}
            <div className="p-2.5 bn-home-quick rounded-2xl bg-[#F5EDE0] border border-[#E2D7C5]/80">
              <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#5A6570] mb-1.5">
                Quick actions
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                <Link
                  href="/marketplace"
                  className="flex items-center justify-center px-1 py-2 bn-home-quick-link rounded-xl bg-white text-[#182026] text-[12px] leading-[15px] font-semibold text-center border border-[#E2D7C5] active:scale-[0.98] transition-transform"
                >
                  <span>Browse local</span>
                  
                </Link>
                <Link
                  href="/create"
                  className="flex items-center justify-center px-1 py-2 bn-home-quick-link rounded-xl bg-white text-[#182026] text-[12px] leading-[15px] font-semibold text-center border border-[#E2D7C5] active:scale-[0.98] transition-transform"
                >
                  <span>Post an item</span>
                  
                </Link>
                <Link
                  href="/saved-searches"
                  className="flex items-center justify-center px-1 py-2 bn-home-quick-link rounded-xl bg-white text-[#182026] text-[12px] leading-[15px] font-semibold text-center border border-[#E2D7C5] active:scale-[0.98] transition-transform"
                >
                  <span>Price-drop alerts</span>
                  
                </Link>
                <Link
                  href="/support"
                  className="flex items-center justify-center px-1 py-2 bn-home-quick-link rounded-xl bg-white text-[#182026] text-[12px] leading-[15px] font-semibold text-center border border-[#E2D7C5] active:scale-[0.98] transition-transform"
                >
                  <span>Support hub</span>
                  
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* ── Sticky header (when authenticated) ───────────────────────── */}
        {isAuthenticated && (
          <section
            className="sticky top-14 z-40 px-4 pt-4 pb-3"
            style={{ backgroundColor: 'rgba(251,247,241,0.9)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#0F6B73]">
                  {currentUser?.username ? 'Welcome back, @' + currentUser.username : 'Welcome back'}
                </p>
                <h1 className="text-[24px] leading-[30px] font-bold font-heading tracking-tight text-[#182026]">
                  Discover finds near you
                </h1>
              </div>
              <motion.button
                whileTap={{ scale: 0.92 }}
                onClick={handleSidebarToggle}
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-2xl bg-white border border-[#EADFCF] shadow-sm"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5 text-[#182026]" />
              </motion.button>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="inline-flex p-1 rounded-2xl bg-[#F3EBDD]" role="tablist" aria-label="Discovery layout">
                {([
                  { key: 'list', label: 'Grid', Icon: LayoutGrid },
                  { key: 'map', label: 'Map', Icon: MapIcon },
                ] as const).map(({ key, label, Icon }) => {
                  const active = discoveryView === key
                  return (
                    <button
                      key={key}
                      role="tab"
                      aria-selected={active}
                      onClick={() => setDiscoveryView(key)}
                      className="relative inline-flex items-center gap-1.5 rounded-xl px-4 text-[14px] font-bold transition-colors active:scale-95"
                      style={{
                        minHeight: 44,
                        minWidth: 44,
                        color: active ? '#0F6B73' : '#5F6A73',
                        backgroundColor: active ? '#FFFFFF' : 'transparent',
                        boxShadow: active ? '0 1px 3px rgba(74,52,25,0.12)' : 'none',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                      {label}
                    </button>
                  )
                })}
              </div>

              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => setLocationModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-2xl px-3.5 text-[13px] font-semibold bg-white text-[#182026] border border-[#EADFCF] shadow-sm"
                style={{ minHeight: 44 }}
                aria-label="Choose a location"
              >
                <MapPin className="w-4 h-4 text-[#C8643B]" />
                <span>Location</span>
              </motion.button>
            </div>
          </section>
        )}

        {isAuthenticated && (
          <section className="phone-shell pt-2 pb-1">
            <div className="p-3.5 rounded-2xl bg-[#F5EDE0] border border-[#E2D7C5]/80 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#0F6B73]">
                  Suggested next step
                </p>
                <Link href="/analytics" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-end text-[12px] font-semibold text-[#0F6B73] hover:underline">
                  Seller hub →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/create"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-between px-3 py-2.5 rounded-xl bg-[#0F6B73] text-white text-[13px] font-semibold active:scale-[0.98] transition-transform"
                >
                  <span>Post item (60s)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href="/saved-searches"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-between px-3 py-2.5 rounded-xl bg-white text-[#182026] text-[13px] font-semibold border border-[#E2D7C5] active:scale-[0.98] transition-transform"
                >
                  <span>Price-drop alerts</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#0F6B73]" />
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* ── Main content ─────────────────────────────────────────────── */}
        {!pageReady ? (
          <FeedSkeleton />
        ) : discoveryView === 'map' ? (
          <div className="px-4 pb-24 max-w-7xl mx-auto">
            <div className="mb-3 mt-1 flex items-center justify-between">
              <label htmlFor="map-radius" className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Radius: {mapRadius} km
              </label>
              <button
                onClick={() => setLocationModalOpen(true)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-xs font-semibold"
                style={{ color: 'var(--color-gold)' }}
              >
                Full Screen
              </button>
            </div>
            <input
              id="map-radius"
              type="range"
              min={5}
              max={200}
              value={mapRadius}
              onChange={(event) => setMapRadius(Number(event.target.value))}
              className="bn-home-radius mb-3 w-full min-h-[44px] min-w-[44px]"
              style={{ '--bn-radius-progress': (mapRadius - 5) / 195 } as React.CSSProperties}
            />
            <ErrorBoundary>
              <div className="rounded-2xl overflow-hidden">
                <MapWidget
                  isAuthenticated={isAuthenticated}
                  onLogin={() => void handleLogin()}
                  onExpand={() => setLocationModalOpen(true)}
                  height="calc(100dvh - 300px)"
                  radius={mapRadius}
                />
              </div>
            </ErrorBoundary>
          </div>
        ) : (
          /* ── List view: listings take the full width; the map lives behind
                the "Choose a location" header so it never blocks shopping. ── */
          <div className="pb-32">
            <div className="px-4 flex items-end justify-between mb-2 mt-2 bn-home-feed-head">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#9A4A26]">Fresh listings</p>
                <h2 className="text-[20px] leading-[26px] font-bold font-heading tracking-tight text-[#182026]">
                  Trending near you
                </h2>
              </div>
              <Link href="/browse" className="inline-flex items-center gap-1 min-h-[44px] px-1 text-[13px] font-bold text-[#0F6B73]">
                See all
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <ErrorBoundary>
              <MarketplaceFeed key={refreshKey} />
            </ErrorBoundary>
          </div>
        )}
      </PullToRefresh>

      <SiteFooter />

      {/* Left sidebar */}
      <ErrorBoundary>
        <LeftSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </ErrorBoundary>

      {/* Location modal (map + "Locate me") */}
      <MapModal open={locationModalOpen} onClose={() => setLocationModalOpen(false)} />
    </main>
  )
}

/* ─── Map Widget (used by the opt-in Map view) ────────────────────────── */

interface MapWidgetProps {
  isAuthenticated: boolean
  onLogin: () => void
  onExpand: () => void
  height: string
  radius: number
}

function MapWidget({ isAuthenticated, onLogin, onExpand, height, radius }: MapWidgetProps) {
  if (!isAuthenticated) {
    /* ── UNAUTHENTICATED: blurred overlay lock screen ─────────────── */
    return (
      <div className="relative rounded-2xl overflow-hidden" style={{ height }}>
        {/* Blurred map behind */}
        <div className="absolute inset-0" style={{ filter: 'blur(6px)' }}>
          <ErrorBoundary>
            <MapWrapper height={height} radius={radius} />
          </ErrorBoundary>
        </div>

        {/* Lock overlay */}
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 text-center px-6"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
        >
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center"
            style={{ backgroundColor: 'rgba(240, 192, 64, 0.15)' }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--color-gold)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <p className="text-sm font-bold" style={{ color: '#FFFFFF' }}>
            Connect Pi Wallet to view Local Sellers
          </p>
          <Button size="sm" onClick={onLogin}>
            Connect Wallet
          </Button>
        </div>
      </div>
    )
  }

  /* ── AUTHENTICATED: fully unlocked map with expand button ─────────── */
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold" style={{ color: 'var(--color-subtext)' }}>
          Local Sellers
        </span>
        <button
          onClick={onExpand}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 text-xs font-semibold transition-colors"
          style={{ color: 'var(--color-gold)' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
          </svg>
          Expand
        </button>
      </div>
      <div className="rounded-2xl">
        <ErrorBoundary>
          <MapWrapper height={height} radius={radius} showListingList />
        </ErrorBoundary>
      </div>
    </div>
  )
}
