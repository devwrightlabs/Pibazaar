

import type { RecommendedListing } from '@/hooks/useMarketplace'
import ProductCard from './ProductCard'
import ProductCardSkeleton from './ProductCardSkeleton'

const SKELETON_COUNT = 6

interface GridFeedProps {
  listings: RecommendedListing[]
  loadingMore: boolean
}

export default function GridFeed({ listings, loadingMore }: GridFeedProps) {
  return (
    <div className="grid grid-cols-2 gap-4 px-4 sm:grid-cols-3 lg:grid-cols-4">
      {listings.map((item) => (
        <ProductCard key={item.id} item={item} layout="grid" />
      ))}
      {loadingMore &&
        Array.from({ length: SKELETON_COUNT }).map((_, i) => (
          <ProductCardSkeleton key={`grid-skeleton-${i}`} />
        ))}
    </div>
  )
}
