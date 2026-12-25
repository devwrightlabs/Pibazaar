import { Link } from 'wouter'
import { Plus } from 'lucide-react'
import { ConversationList } from '@/app/chat/page'
import { PhoneScreen } from '@/components/mobile/PhonePrimitives'

export default function MessagesPage() {
  return (
    <PhoneScreen
      title="Messages"
      subtitle="Buyer & seller order threads"
      backHref="/marketplace"
      rightSlot={
        <Link
          href="/chat/new"
          aria-label="New message"
          className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#0F6B73] text-[#FFFFFF] active:scale-95 transition"
        >
          <Plus className="w-5 h-5" />
        </Link>
      }
    >
      <ConversationList />
    </PhoneScreen>
  )
}
