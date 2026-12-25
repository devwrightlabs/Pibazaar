/** Subtle notice shown while the marketplace is serving read-only preview samples. */
export default function ShowcaseBanner({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <div
      role="status"
      data-testid="showcase-banner"
      className="mx-4 mb-3 bn-showcase-banner px-3.5 py-2.5 rounded-2xl bg-[#FBEFD9] border border-[#F0DDB8] text-[12.5px] leading-[18px] font-semibold text-[#7A4E10]"
    >
      Showing preview sample listings — sign in with Pi to publish the first live listing.
    </div>
  )
}

export function listingsAreShowcase(data: { showcaseFallback?: boolean; showcase?: boolean; listings?: Array<{ isSample?: boolean; is_sample?: boolean; showcase?: boolean }> } | undefined) {
  if (!data) return false
  if (data.showcaseFallback || data.showcase) return true
  const rows = data.listings ?? []
  return rows.length > 0 && rows.every((row) => row.isSample || row.is_sample || row.showcase)
}
