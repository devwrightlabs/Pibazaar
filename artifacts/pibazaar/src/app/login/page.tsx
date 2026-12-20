/**
 * Login — PiBazaar
 *
 * Single-step authentication: one "Login with Pi" button that runs the Pi SDK
 * (`username` scope) via the shared auth provider. The provider awaits Pi.init()
 * fully before authenticating, sends the access token to the backend, and the
 * backend exchanges it server-side via Pi App Studio POST /pi/auth/v1/login (no Pi API key)
 * before issuing our JWT session. Login is gesture-only — `Pi.authenticate()` is
 * never called automatically on load (the Pi Browser only opens its "Allow"
 * dialog from a user tap). Returning users with a saved session are restored by
 * the provider's refresh() on mount; this page is the manual entry/redirect target.
 */

import { useEffect, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { motion } from 'framer-motion'
import { ShieldCheck, Lock, Store } from 'lucide-react'
import { useAuth } from '@/components/providers/PiAuthProvider'
import { piDebugAlert } from '@/lib/pi-sdk'

export default function LoginPage() {
  const [, navigate] = useLocation()
  const { loginWithPi, authError, isAuthenticated } = useAuth()
  const [piLoading, setPiLoading] = useState(false)

  // Already signed in → bounce home.
  useEffect(() => {
    if (isAuthenticated) navigate('/')
  }, [isAuthenticated, navigate])

  const handlePiLogin = async () => {
    piDebugAlert('0/5 Button clicked')
    if (piLoading) {
      piDebugAlert('Ignored: a login attempt is already running')
      return
    }
    setPiLoading(true)
    try {
      await loginWithPi()
      navigate('/')
    } catch (err) {
      // The detailed message is already shown via authError; this alert is the
      // visual-debug catch-all for environments without a dev console.
      piDebugAlert(`Login failed: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setPiLoading(false)
    }
  }

  return (
    <main className="min-h-[calc(100dvh-56px)] flex items-start justify-center bg-background px-4 pt-6 pb-32">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        className="w-full max-w-[398px] space-y-4"
      >
        <section className="pb-hero text-center">
          <div className="relative z-10 flex flex-col items-center">
            <div className="w-16 h-16 rounded-[20px] bg-white/15 backdrop-blur flex items-center justify-center mb-4 border border-white/20">
              <span className="font-bold text-white text-[30px] leading-none">π</span>
            </div>
            <h1 className="text-[26px] leading-[32px] font-bold font-heading tracking-tight text-white">Welcome to Pi Bazaar</h1>
            <p className="mt-1 text-[14px] leading-[20px] text-white/80 max-w-[280px]">
              The escrow-protected marketplace for Pioneers.
            </p>
          </div>
        </section>

        <section className="pb-card p-5 space-y-4">
          <p className="text-[14px] text-center text-[#5F6A73]">
            Sign in with your Pi account to start buying and selling.
          </p>

          {authError && (
            <div role="alert" className="p-3 rounded-xl text-[13px] font-medium bg-[#FCE8E6] text-[#C62828]">
              {authError}
            </div>
          )}

          {/* Disabled state is tied ONLY to an in-flight login attempt — never to
              session-restore loading, so a stalled GET /auth/me can't leave the
              button permanently dead. */}
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={() => void handlePiLogin()}
            disabled={piLoading}
            aria-busy={piLoading}
            className="w-full h-[52px] rounded-2xl bg-white text-[#0B555C] border-[1.5px] border-[#0F6B73]/30 font-bold text-[16px] flex items-center justify-center gap-2 shadow-[0_10px_24px_-14px_rgba(15,107,115,0.7)] disabled:opacity-60"
          >
            <span className="w-6 h-6 rounded-full bg-[#0F6B73] text-white flex items-center justify-center text-[13px]" aria-hidden="true">π</span>
            <span>{piLoading ? 'Connecting to Pi Browser…' : 'Login with Pi'}</span>
          </motion.button>

          <div className="grid grid-cols-3 gap-2 pt-1">
            {[
              { Icon: Lock, label: 'Pi Escrow' },
              { Icon: ShieldCheck, label: 'Pi Auth only' },
              { Icon: Store, label: 'Free to browse' },
            ].map(({ Icon, label }) => (
              <div key={label} className="flex flex-col items-center gap-1 rounded-xl bg-[#FBF7F1] border border-[#EADFCF] py-2 px-1 text-center">
                <Icon className="w-4 h-4 text-[#0F6B73]" />
                <span className="text-[11px] font-semibold leading-[14px] text-[#182026]">{label}</span>
              </div>
            ))}
          </div>
        </section>

        <p className="text-[12px] text-center text-[#5F6A73]">
          By continuing, you agree to our{' '}
          <Link href="/terms" className="text-[#0F6B73] font-semibold hover:underline">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="text-[#0F6B73] font-semibold hover:underline">
            Privacy Policy
          </Link>
        </p>
      </motion.div>
    </main>
  )
}
