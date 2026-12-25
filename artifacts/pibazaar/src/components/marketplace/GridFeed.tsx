import type { RecommendedListing } from '@/hooks/useMarketplace'
import ProductCard from './ProductCard'
import ProductCardSkeleton from './ProductCardSkeleton'

const SKELETON_COUNT = 6

interface GridFeedProps {
  listings: RecommendedListing[]
  loadingMore: boolean
  headingLevel?: 'h2' | 'h3'
}

export default function GridFeed({ listings, loadingMore, headingLevel = 'h3' }: GridFeedProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 px-4">
      {listings.map((item, i) => (
        <ProductCard key={item.id} item={item} layout="grid" index={i} headingLevel={headingLevel} />
      ))}
      {loadingMore &&
        Array.from({ length: SKELETON_COUNT }).map((_, i) => (
          <ProductCardSkeleton key={`grid-skeleton-${i}`} />
        ))}
    </div>
  )
}
