import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { motion } from 'framer-motion'
import { Lock, ShieldCheck } from 'lucide-react'

/** Polished signed-out gate: warm illustration, one clear Pi-only sign-in action. */
export default function SignInGate({
  icon,
  title,
  description,
  ctaLabel = 'Login with Pi',
}: {
  icon?: ReactNode
  title: string
  description: string
  ctaLabel?: string
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mt-2 flex flex-col items-center text-center rounded-[24px] border border-[#EADFCF] bg-white px-6 py-10 shadow-[0_1px_2px_rgba(74,52,25,0.05),0_12px_32px_-18px_rgba(74,52,25,0.25)]"
    >
      <div className="relative mb-4">
        <div
          className="w-16 h-16 rounded-[20px] flex items-center justify-center text-white text-[26px] font-bold"
          style={{
            background: 'linear-gradient(160deg, #17808A 0%, #0F6B73 55%, #0B555C 100%)',
            boxShadow: '0 10px 22px -10px rgba(15,107,115,0.8)',
          }}
        >
          {icon ?? 'π'}
        </div>
        <span className="absolute -right-2 -bottom-1 w-7 h-7 rounded-full bg-[#FBEFD9] text-[#9A6416] border-2 border-white flex items-center justify-center">
          <Lock className="w-3.5 h-3.5" />
        </span>
      </div>
      <h2 className="text-[18px] leading-[24px] font-bold font-heading text-[#182026]">{title}</h2>
      <p className="mt-1 text-[14px] leading-[20px] text-[#5F6A73] max-w-[270px]">{description}</p>
      <Link
        href="/login"
        className="mt-6 inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-white text-[#0B555C] border border-[#0F6B73]/25 text-[15px] font-bold shadow-[0_8px_20px_-12px_rgba(15,107,115,0.6)] active:scale-[0.97] transition"
      >
        <span className="w-6 h-6 rounded-full bg-[#0F6B73] text-white flex items-center justify-center text-[13px]" aria-hidden="true">π</span>
        {ctaLabel}
      </Link>
      <p className="mt-4 inline-flex items-center gap-1 text-[12px] font-semibold text-[#1D6F42]">
        <ShieldCheck className="w-3.5 h-3.5" />
        Pi Auth only — we never ask for keys or seed phrases.
      </p>
    </motion.div>
  )
}
