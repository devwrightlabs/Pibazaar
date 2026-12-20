/** Layout-matching shimmer skeleton for a grid product card (never a spinner). */
export default function ProductCardSkeleton() {
  return (
    <div className="pb-card overflow-hidden" aria-hidden="true">
      <div className="skeleton-shimmer w-full aspect-[4/3]" />
      <div className="px-3 pt-2.5 pb-3 space-y-2">
        <div className="skeleton-shimmer h-5 rounded-md" style={{ width: '55%' }} />
        <div className="skeleton-shimmer h-3.5 rounded-md" style={{ width: '90%' }} />
        <div className="skeleton-shimmer h-3.5 rounded-md" style={{ width: '65%' }} />
        <div className="flex items-center justify-between pt-0.5">
          <div className="skeleton-shimmer h-3 rounded-md" style={{ width: '45%' }} />
          <div className="skeleton-shimmer h-3 rounded-md" style={{ width: '20%' }} />
        </div>
      </div>
    </div>
  )
}
