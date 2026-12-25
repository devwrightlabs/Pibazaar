/**
 * UserSearch
 *
 * The API contract exposes no public user-search endpoint, so free-text user
 * lookup is intentionally unavailable. Conversations are started from a
 * listing's "Message seller" button instead. This component renders an
 * explanatory, disabled state to make that flow discoverable.
 */

import { Link } from 'wouter'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from '@/components/ui/empty'

interface Props {
  /** Retained for backwards compatibility; unused. */
  onSelectUser?: () => void
  excludeUserId?: string
}

export default function UserSearch(_props: Props) {
  return (
    <Empty className="border border-border">
      <EmptyHeader>
        <EmptyTitle>Search isn’t available</EmptyTitle>
        <EmptyDescription>
          Start a conversation from a listing’s “Message seller” button.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link href="/browse" className="inline-flex items-center justify-center font-semibold transition-all duration-150 active:scale-95 disabled:opacity-50 disabled:pointer-events-none bg-gold text-white hover:opacity-90 px-5 py-2.5 text-sm rounded-xl min-h-[44px]">
          Browse listings
        </Link>
      </EmptyContent>
    </Empty>
  )
}
