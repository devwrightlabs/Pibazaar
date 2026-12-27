import { useMemo } from 'react'
import { CheckCircle2, Lightbulb, Sparkles } from 'lucide-react'
import { coachListing, type ListingDraftLike } from '@/lib/listingCoach'

export function ListingQualityCoach({ draft }: { draft: ListingDraftLike }) {
  const result = useMemo(() => coachListing(draft), [draft])
  const tone =
    result.grade === 'Great'
      ? { bar: '#1D6F42', text: 'text-[#1D6F42]' }
      : result.grade === 'Good'
        ? { bar: '#B87D14', text: 'text-[#8A5D12]' }
        : { bar: '#C8643B', text: 'text-[#A14A28]' }

  return (
    <section
      className="rounded-2xl border border-[#E2D7C5] bg-white p-4 space-y-3"
      aria-labelledby="listing-coach-heading"
      data-testid="listing-coach"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="listing-coach-heading" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-[#182026]">
          <Sparkles className="h-4 w-4 text-[#0F6B73]" aria-hidden="true" />
          Listing Quality Coach
        </h2>
        <span className={'text-[13px] font-bold ' + tone.text} data-testid="listing-coach-score">
          {result.score}/100 · {result.grade}
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[#F5EDE0]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={result.score}
        aria-label="Listing quality score"
      >
        <div className="h-full rounded-full transition-[width]" style={{ width: result.score + '%', backgroundColor: tone.bar }} />
      </div>
      {result.tips.length === 0 ? (
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1D6F42]" role="status" data-testid="listing-coach-ready">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Looks ready to publish. Buyers can see what they need.
        </p>
      ) : (
        <ul className="space-y-2" aria-live="polite" data-testid="listing-coach-tips">
          {result.tips.map((tip) => (
            <li key={tip.id} className="flex items-start gap-2 rounded-xl bg-[#FBF7F0] p-2.5 text-[13px] leading-[18px] text-[#3F4A52]">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#B87D14]" aria-hidden="true" />
              <span>{tip.message}</span>
            </li>
          ))}
        </ul>
      )}
      {result.passed.length > 0 && result.tips.length > 0 && (
        <p className="text-[12px] text-[#5F6A73]">Already good: {result.passed.join(' ')}</p>
      )}
      <p className="text-[12px] text-[#5F6A73]">Suggestions only — you can publish whenever the required fields are filled.</p>
    </section>
  )
}
