import { useCallback, useEffect, useMemo, useState } from 'react'
import { Flag, Lock, PauseCircle, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  SuccessToast,
} from '@/components/mobile/PhonePrimitives'

/**
 * Owner toggle panel — /admin/features (FEATURE_FLAGS_SPEC.md §5).
 * Admin token lives in React state + sessionStorage only (never localStorage, never URL).
 */

const TOKEN_KEY = 'bazaarnet_feature_admin_token'

interface AdminFlag {
  key: string
  enabled: boolean
  stage: string
  compliance_tier: number
  requires_legal_signoff: boolean
  legal_signoff_ref: string | null
  description: string
  updated_by: string
  updated_at: string | null
}

interface AuditEntry {
  id: number | string
  flag_key: string
  previous_enabled: boolean
  new_enabled: boolean
  actor: string
  reason: string
  created_at: string | null
}

function readStoredToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

function storeToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* sessionStorage unavailable — keep token in memory only */
  }
}

function labelFor(key: string): string {
  return key
    .split('_')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

function formatWhen(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function FlagToggle({
  flag,
  disabled,
  busy,
  onToggle,
}: {
  flag: AdminFlag
  disabled: boolean
  busy: boolean
  onToggle: (next: boolean) => void
}) {
  const on = flag.enabled
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${labelFor(flag.key)} ${on ? 'on' : 'off'}`}
      data-testid="feature-flag-toggle"
      data-flag={flag.key}
      disabled={disabled || busy}
      onClick={() => onToggle(!on)}
      className="relative inline-flex items-center justify-center shrink-0 rounded-full disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.97] transition"
      style={{ minWidth: 56, minHeight: 44, width: 56, height: 44 }}
    >
      <span
        aria-hidden="true"
        className="relative block rounded-full transition-colors"
        style={{ width: 48, height: 28, backgroundColor: on ? '#0F6B73' : '#D9CBB6' }}
      >
        <span
          className="absolute top-[3px] block rounded-full bg-white shadow transition-transform"
          style={{ width: 22, height: 22, left: 3, transform: on ? 'translateX(20px)' : 'translateX(0)' }}
        />
      </span>
    </button>
  )
}

function FlagRow({
  flag,
  locked,
  lockLabel,
  busy,
  onToggle,
}: {
  flag: AdminFlag
  locked: boolean
  lockLabel?: string
  busy: boolean
  onToggle: (next: boolean) => void
}) {
  return (
    <li
      data-testid="feature-flag-row"
      className="flex items-center gap-3 p-3 rounded-2xl bg-white border border-[#EADFCF]"
    >
      <div className="w-11 h-11 rounded-xl bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center shrink-0">
        {locked ? <Lock className="w-5 h-5" /> : <Flag className="w-5 h-5" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold text-[#182026] truncate">{labelFor(flag.key)}</p>
        <p className="text-[12px] leading-[16px] text-[#5A6570] break-words">{flag.description}</p>
        <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B7680]">
          {flag.enabled ? 'On' : 'Off'}
          {lockLabel ? ` · ${lockLabel}` : ''}
        </p>
      </div>
      <FlagToggle flag={flag} disabled={locked} busy={busy} onToggle={onToggle} />
    </li>
  )
}

export default function AdminFeaturesPage() {
  const [token, setToken] = useState<string>(() => readStoredToken())
  const [tokenInput, setTokenInput] = useState('')
  const [flags, setFlags] = useState<AdminFlag[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [tier1Paused, setTier1Paused] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const flashToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2600)
  }

  const load = useCallback(async (adminToken: string) => {
    if (!adminToken) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/features', {
        headers: { accept: 'application/json', 'x-admin-token': adminToken },
        cache: 'no-store',
      })
      const data = (await res.json().catch(() => null)) as
        | { flags?: AdminFlag[]; audit?: AuditEntry[]; tier1Paused?: boolean; error?: string }
        | null
      if (res.status === 401) {
        setError('That admin token was not accepted. Check it and try again.')
        setLoaded(true)
        return
      }
      if (!res.ok || !data || !Array.isArray(data.flags)) {
        setError(
          res.status === 503
            ? 'Feature flag admin is not configured on the server yet.'
            : "Couldn't load feature flags. Check your connection.",
        )
        setLoaded(true)
        return
      }
      // Tier 2 rows are never rendered, even if a server ever returned one.
      setFlags(data.flags.filter((f) => f && f.compliance_tier !== 2 && !f.requires_legal_signoff))
      setAudit(Array.isArray(data.audit) ? data.audit.slice(0, 10) : [])
      setTier1Paused(data.tier1Paused !== false)
      setLoaded(true)
    } catch {
      setError("Couldn't load feature flags. Check your connection.")
      setLoaded(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (token) void load(token)
  }, [token, load])

  const groups = useMemo(() => {
    const tier0 = flags.filter((f) => f.compliance_tier === 0)
    const tier1 = flags.filter((f) => f.compliance_tier === 1)
    return { tier0, tier1 }
  }, [flags])

  async function toggle(flag: AdminFlag, next: boolean) {
    if (!token) return
    setBusyKey(flag.key)
    try {
      const res = await fetch(`/api/admin/features/${encodeURIComponent(flag.key)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'x-admin-token': token },
        body: JSON.stringify({ enabled: next }),
      })
      const data = (await res.json().catch(() => null)) as { flag?: AdminFlag; error?: string } | null
      if (!res.ok || !data?.flag) {
        flashToast(data?.error === 'MONETIZATION_PAUSED' ? 'Monetization is paused' : "Couldn't update flag")
        return
      }
      const updated = data.flag
      setFlags((prev) => prev.map((f) => (f.key === updated.key ? { ...f, ...updated } : f)))
      setAudit((prev) => [
        {
          id: `local-${Date.now()}`,
          flag_key: updated.key,
          previous_enabled: flag.enabled,
          new_enabled: updated.enabled,
          actor: 'admin',
          reason: '',
          created_at: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 10))
      flashToast(updated.enabled ? `Turned on ${labelFor(updated.key)}` : `Turned off ${labelFor(updated.key)}`)
    } catch {
      flashToast("Couldn't update flag")
    } finally {
      setBusyKey(null)
    }
  }

  function submitToken(e: React.FormEvent) {
    e.preventDefault()
    const next = tokenInput.trim()
    if (!next) return
    storeToken(next)
    setToken(next)
    setTokenInput('')
  }

  function clearToken() {
    storeToken('')
    setToken('')
    setFlags([])
    setAudit([])
    setLoaded(false)
    setError(null)
  }

  const showUnlock = !token
  const showLoading = Boolean(token) && loading
  const showError = Boolean(token) && !loading && Boolean(error)
  const showEmpty = Boolean(token) && !loading && !error && loaded && flags.length === 0
  const showSuccess = Boolean(token) && !loading && !error && flags.length > 0

  return (
    <PhoneScreen title="Feature flags" backHref="/settings">
      <div
        data-testid="admin-features"
        className="pb-36"
        style={{ paddingBottom: 'calc(140px + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-start gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-[#F5EDE0] text-[#0F6B73] flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[20px] leading-[26px] font-bold font-heading text-[#182026]">Feature flags</h1>
            <p className="text-[13px] leading-[18px] text-[#5A6570]">
              Every flag ships off and fails closed until you turn it on.
            </p>
          </div>
        </div>

        {showUnlock && (
          <form onSubmit={submitToken} className="rounded-[24px] border border-[#EADFCF] bg-white p-4" data-testid="admin-token-form">
            <label htmlFor="feature-admin-token" className="block text-[14px] font-semibold text-[#182026] mb-2">
              Admin token
            </label>
            <input
              id="feature-admin-token"
              type="password"
              autoComplete="off"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Enter admin token"
              className="w-full h-12 px-4 rounded-2xl border border-[#EADFCF] bg-[#FBF7F1] text-[15px] text-[#182026] outline-none focus:border-[#0F6B73]"
            />
            <button
              type="submit"
              className="mt-3 w-full inline-flex items-center justify-center h-12 min-h-[44px] rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold active:scale-[0.97] transition"
            >
              Unlock flags
            </button>
            <p className="mt-3 flex items-center gap-1.5 text-[12px] text-[#5A6570]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1D6F42]" />
              Kept for this browser tab only.
            </p>
          </form>
        )}

        {showLoading && (
          <div data-testid="admin-flags-loading">
            <SkeletonList rows={3} />
          </div>
        )}

        {showError && (
          <div role="alert" data-testid="admin-flags-error" className="flex flex-col items-center text-center py-10 px-4 rounded-[24px] border border-[#F3D3CE] bg-white">
            <div className="w-16 h-16 rounded-[20px] bg-[#FCE8E6] text-[#C62828] flex items-center justify-center mb-4">
              <Flag className="w-7 h-7" />
            </div>
            <h2 className="text-[18px] font-semibold font-heading text-[#182026] mb-1">Couldn&apos;t load feature flags</h2>
            <p className="text-[14px] text-[#5A6570] max-w-[280px] mb-6">{error}</p>
            <button
              type="button"
              onClick={() => void load(token)}
              className="inline-flex items-center justify-center gap-2 h-12 min-h-[44px] px-6 rounded-2xl bg-[#0F6B73] text-white text-[15px] font-bold active:scale-[0.97] transition"
            >
              <RefreshCw className="w-4 h-4" />
              Try again
            </button>
            <button
              type="button"
              onClick={clearToken}
              className="mt-3 inline-flex items-center justify-center h-11 min-h-[44px] px-5 rounded-2xl text-[#0F6B73] text-[14px] font-semibold"
            >
              Use a different token
            </button>
          </div>
        )}

        {showEmpty && (
          <div data-testid="admin-flags-empty">
            <EmptyStateCard
              icon={<Flag className="w-7 h-7" />}
              title="No feature flags yet"
              description="Wave 1 flags appear here once the feature flag migration is applied."
              ctaLabel="Reload flags"
              onCta={() => void load(token)}
            />
          </div>
        )}

        {showSuccess && (
          <div data-testid="admin-flags-success" className="space-y-5">
            <section aria-labelledby="tier0-heading">
              <h2 id="tier0-heading" className="text-[13px] font-bold uppercase tracking-[0.06em] text-[#5A6570] mb-2 px-1">
                Tier 0 — Utility &amp; Craft
              </h2>
              {groups.tier0.length === 0 ? (
                <p className="text-[13px] text-[#5A6570] px-1">No Tier 0 flags.</p>
              ) : (
                <ul className="space-y-2">
                  {groups.tier0.map((flag) => (
                    <FlagRow
                      key={flag.key}
                      flag={flag}
                      locked={false}
                      busy={busyKey === flag.key}
                      onToggle={(next) => void toggle(flag, next)}
                    />
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="tier1-heading">
              <h2 id="tier1-heading" className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-[0.06em] text-[#5A6570] mb-2 px-1">
                <PauseCircle className="w-4 h-4" />
                Tier 1 — Monetization (Paused)
              </h2>
              {groups.tier1.length === 0 ? (
                <p className="text-[13px] text-[#5A6570] px-1">No Tier 1 flags.</p>
              ) : (
                <ul className="space-y-2">
                  {groups.tier1.map((flag) => (
                    <FlagRow
                      key={flag.key}
                      flag={flag}
                      locked={tier1Paused && !flag.enabled}
                      lockLabel={tier1Paused ? 'Paused' : undefined}
                      busy={busyKey === flag.key}
                      onToggle={(next) => void toggle(flag, next)}
                    />
                  ))}
                </ul>
              )}
              <p className="mt-2 px-1 text-[12px] leading-[16px] text-[#5A6570]">
                Monetization stays paused. These flags remain off until monetization is unpaused.
              </p>
            </section>

            <section aria-labelledby="tier2-heading" data-testid="admin-flags-tier2">
              <h2 id="tier2-heading" className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-[0.06em] text-[#5A6570] mb-2 px-1">
                <Lock className="w-4 h-4" />
                Tier 2 — Regulated / Legal-Locked
              </h2>
              <p className="px-1 text-[12px] leading-[16px] text-[#5A6570]">
                No regulated flags are available. Nothing in this tier is seeded.
              </p>
            </section>

            <section aria-labelledby="audit-heading">
              <h2 id="audit-heading" className="text-[13px] font-bold uppercase tracking-[0.06em] text-[#5A6570] mb-2 px-1">
                Recent changes
              </h2>
              {audit.length === 0 ? (
                <p className="text-[13px] text-[#5A6570] px-1" data-testid="admin-flags-audit-empty">No flag changes yet.</p>
              ) : (
                <ul className="space-y-2" data-testid="admin-flags-audit">
                  {audit.map((a) => (
                    <li key={String(a.id)} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-[#F5EDE0]/60">
                      <span className="text-[13px] font-semibold text-[#182026] truncate">{labelFor(a.flag_key)}</span>
                      <span className="text-[12px] text-[#5A6570] whitespace-nowrap">
                        {a.previous_enabled ? 'ON' : 'OFF'} → {a.new_enabled ? 'ON' : 'OFF'} · {a.actor}
                        {a.created_at ? ` · ${formatWhen(a.created_at)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <button
              type="button"
              onClick={clearToken}
              className="inline-flex items-center justify-center h-11 min-h-[44px] px-5 rounded-2xl border border-[#EADFCF] bg-white text-[#0F6B73] text-[14px] font-semibold"
            >
              Lock admin panel
            </button>
          </div>
        )}
      </div>
      <SuccessToast message={toast} visible={Boolean(toast)} />
    </PhoneScreen>
  )
}
