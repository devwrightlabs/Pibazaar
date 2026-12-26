/**
 * ChatInterface — conversation room UI backed by the Express API.
 *
 * History comes from React Query (`useMessages`), sending via `useSendMessage`.
 * Incoming messages are delivered globally by `useRealtimeSync` (mounted in the
 * auth provider), which appends to the `qk.messages(conversationId)` cache — so
 * this component just renders from the query cache and auto-scrolls.
 */

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/components/providers/PiAuthProvider'
import { useMessages, useSendMessage } from '@/lib/api/hooks'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { motion } from 'framer-motion'
import { Send, ChevronLeft, MessageCircle } from 'lucide-react'
import SignInGate from '@/components/mobile/SignInGate'
import MeetupCheckInCard from '@/components/chat/MeetupCheckInCard'
import ChatGuardBanner from '@/components/chat/ChatGuardBanner'
import { SuccessToast } from '@/components/mobile/PhonePrimitives'
import { useConversations } from '@/lib/api/hooks'
import { detectChatGuard, threadNeedsGuard } from '@/lib/chatGuard'
import { meetupReplyLabel, parseMeetupStatus, formatStatusTime, type MeetupReply } from '@/lib/meetupCheckin'

interface ChatInterfaceProps {
  /** conversations.id */
  conversationId: string
  /** Display name of the other participant. */
  otherUserName?: string
  /** Called when the user taps the back arrow. */
  onBack?: () => void
}

export default function ChatInterface({
  conversationId,
  otherUserName = 'Chat',
  onBack,
}: ChatInterfaceProps) {
  const { user } = useAuth()
  const { data, isLoading, isError, refetch } = useMessages(conversationId)
  const sendMessage = useSendMessage(conversationId)
  const [text, setText] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const conversations = useConversations()

  const messages = data?.messages ?? []
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const conversation = conversations.data?.conversations.find((c) => c.id === conversationId) as
    | ({ listingId: string | null; escrowId?: string | null } & Record<string, unknown>)
    | undefined

  const threadGuard = threadNeedsGuard(messages)
  const draftGuard = detectChatGuard(text)
  const guardReasons = Array.from(new Set([...threadGuard.reasons, ...draftGuard.reasons]))
  const guard = {
    flagged: guardReasons.length > 0,
    reasons: guardReasons,
    passphrase: guardReasons.includes('passphrase'),
  }

  const sendMeetupStatus = (content: string) => sendMessage.mutateAsync(content)

  const onMeetupSent = (reply: MeetupReply) => {
    setToast('Check-in sent: ' + meetupReplyLabel(reply))
    window.setTimeout(() => setToast(null), 3500)
  }

  const handleSend = () => {
    const trimmed = text.trim()
    if (!trimmed || sendMessage.isPending) return
    sendMessage.mutate(trimmed, {
      onSuccess: () => setText(''),
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  if (!user) {
    return (
      <div className="px-4 pt-6 pb-32">
        <SignInGate title="Sign in to view this conversation" description="Chat privately with buyers and sellers about listings and orders." />
      </div>
    )
  }

  return (
    <div className="flex flex-col bg-background min-w-[320px]" style={{ height: 'calc(100dvh - 56px)', paddingBottom: 'calc(84px + env(safe-area-inset-bottom))' }}>
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-[#EADFCF] bg-white/80 backdrop-blur flex-shrink-0">
        {onBack && (
          <button
            onClick={onBack}
            className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center hover:bg-[#F5EDE0] active:scale-95 transition-colors"
            aria-label="Back"
          >
            <ChevronLeft className="w-5 h-5 text-[#182026]" />
          </button>
        )}
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 text-white"
          style={{ background: 'linear-gradient(160deg, #17808A 0%, #0B555C 100%)' }}
        >
          <span className="font-bold text-sm">{otherUserName.charAt(0).toUpperCase()}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-heading font-bold text-[15px] truncate text-[#182026]">{otherUserName}</p>
          <p className="text-[11px] font-semibold text-[#1D6F42] inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1D6F42]" /> BazaarNet chat
          </p>
        </div>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {isLoading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`flex ${i % 2 ? 'justify-end' : 'justify-start'}`}>
                <Skeleton className="h-10 w-1/2 rounded-2xl" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center h-full text-center gap-2 px-6" role="alert">
            <p className="font-semibold text-[#182026]">Couldn&apos;t load messages</p>
            <p className="text-sm text-[#5F6A73]">Your conversation is safe. Check your connection and retry.</p>
            <button onClick={() => void refetch()} className="mt-2 h-11 px-5 rounded-2xl bg-[#0F6B73] text-white text-sm font-bold active:scale-[0.97]">Retry</button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <div className="w-16 h-16 rounded-[20px] bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center mb-3">
              <MessageCircle className="w-7 h-7" />
            </div>
            <p className="font-semibold mb-1 text-foreground">Start the conversation</p>
            <p className="text-sm text-muted-foreground">Say hello to {otherUserName}!</p>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isOwn = msg.senderId === user.id
              const statusReply = parseMeetupStatus(msg.content)
              if (statusReply) {
                return (
                  <div key={msg.id} className="flex justify-center my-2" data-testid="meetup-status-chip">
                    <span className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-[#F5EDE0] border border-[#EADFCF] text-[#182026] text-[12px] font-semibold">
                      <span className="w-2 h-2 rounded-full bg-[#0F6B73]" aria-hidden="true" />
                      {isOwn ? 'You' : otherUserName}: {meetupReplyLabel(statusReply)} · {formatStatusTime(msg.createdAt)}
                    </span>
                  </div>
                )
              }
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  className={`flex ${isOwn ? 'justify-end' : 'justify-start'} mb-1.5`}
                >
                  <div className={`max-w-[78%] px-3.5 py-2 rounded-[20px] shadow-sm ${
                        isOwn
                          ? 'bg-[#0F6B73] text-white rounded-br-[6px]'
                          : 'bg-white text-[#182026] border border-[#EADFCF] rounded-bl-[6px]'
                      }`}>
                    <p className="break-words whitespace-pre-wrap text-[15px] leading-[20px]">{msg.content}</p>
                    <span className={`block text-[10px] mt-0.5 text-right ${isOwn ? 'text-white/70' : 'text-[#8A939B]'}`}>
                      {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </motion.div>
              )
            })}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      <ChatGuardBanner
        guard={guard}
        conversationId={conversationId}
        listingId={conversation?.listingId ?? null}
        escrowId={conversation?.escrowId ?? null}
      />

      <MeetupCheckInCard
        messages={messages}
        loading={isLoading}
        currentUserId={user.id}
        sendStatus={sendMeetupStatus}
        onSent={onMeetupSent}
      />

      <SuccessToast message={toast} visible={!!toast} />

      {/* Composer */}
      <div className="px-3 pt-2 pb-3 flex-shrink-0">
        <div className="flex items-end gap-2 p-1.5 pl-2 rounded-[24px] bg-white border border-[#EADFCF] shadow-[0_6px_18px_-12px_rgba(74,52,25,0.35)]">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message…"
            rows={1}
            disabled={sendMessage.isPending}
            className="flex-1 min-h-[44px] px-3 py-2.5 text-[15px] resize-none outline-none bg-transparent text-[#182026] placeholder:text-[#5A6570] disabled:opacity-50 max-h-[120px]"
          />
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={handleSend}
            disabled={!text.trim() || sendMessage.isPending}
            aria-label="Send message"
            className="h-11 w-11 rounded-full bg-[#0F6B73] text-white flex items-center justify-center disabled:opacity-40 transition-opacity shrink-0"
          >
            {sendMessage.isPending ? (
              <span className="text-[11px] font-bold">…</span>
            ) : (
              <Send className="w-[18px] h-[18px]" />
            )}
          </motion.button>
        </div>
      </div>
    </div>
  )
}
