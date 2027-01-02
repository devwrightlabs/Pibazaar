import { lazy, Suspense } from 'react'
import { useLocation } from 'wouter'
import { ChevronLeft } from 'lucide-react'
import { hasInAppHistory } from '@/lib/inAppHistory'
import LoadingSkeleton from '@/components/LoadingSkeleton'
import ErrorBoundary from '@/components/ErrorBoundary'

const MapView = lazy(() => import('@/components/MapView'))

export default function MapPage() {
  const [, setLocation] = useLocation()
  const goBack = () => {
    if (hasInAppHistory()) window.history.back()
    else setLocation('/')
  }
  return (
    <main className="min-h-screen" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div className="px-4 pt-6 pb-32">
        <div className="flex items-center gap-2 mb-4">
          <button
            type="button"
            aria-label="Back"
            onClick={goBack}
            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#182026] hover:bg-[#F5EDE0] outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B73]"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1
            className="text-2xl font-bold"
            style={{ fontFamily: 'Sora, sans-serif', color: '#182026' }}
          >
            Nearby Listings
          </h1>
        </div>
        <ErrorBoundary>
          <Suspense fallback={<div style={{height:"55vh", backgroundColor:"var(--color-card-bg)"}} className="rounded-2xl skeleton-shimmer"/>}><MapView /></Suspense>
        </ErrorBoundary>
      </div>
    </main>
  )
}
