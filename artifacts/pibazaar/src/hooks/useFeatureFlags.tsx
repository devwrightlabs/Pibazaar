import { Fragment, createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Fail-closed feature flags (Wave 1A shell).
 * Every flag is false until GET /api/features succeeds, and stays false on any error.
 * No URL, cookie, or localStorage overrides are honored.
 */

export const FEATURE_FLAG_KEYS = ['saved_searches', 'seller_response_badge', 'featured_listings'] as const
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number]
export type FeatureFlagMap = Record<FeatureFlagKey, boolean>

export const DEFAULT_FEATURE_FLAGS: FeatureFlagMap = {
  saved_searches: false,
  seller_response_badge: false,
  featured_listings: false,
}

interface FeatureFlagsState {
  flags: FeatureFlagMap
  loading: boolean
  degraded: boolean
  refresh: () => Promise<void>
}

const FeatureFlagsContext = createContext<FeatureFlagsState>({
  flags: DEFAULT_FEATURE_FLAGS,
  loading: true,
  degraded: true,
  refresh: async () => {},
})

function normalizeFlags(input: unknown): FeatureFlagMap {
  const out: FeatureFlagMap = { ...DEFAULT_FEATURE_FLAGS }
  if (!input || typeof input !== 'object') return out
  const src = input as Record<string, unknown>
  for (const key of FEATURE_FLAG_KEYS) {
    out[key] = src[key] === true
  }
  return out
}

export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  const [flags, setFlags] = useState<FeatureFlagMap>(DEFAULT_FEATURE_FLAGS)
  const [loading, setLoading] = useState(true)
  const [degraded, setDegraded] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/features', { headers: { accept: 'application/json' }, cache: 'no-store' })
      if (!res.ok) {
        setFlags({ ...DEFAULT_FEATURE_FLAGS })
        setDegraded(true)
        return
      }
      const data = (await res.json()) as { flags?: unknown; degraded?: unknown }
      if (data?.degraded === true) {
        setFlags({ ...DEFAULT_FEATURE_FLAGS })
        setDegraded(true)
        return
      }
      setFlags(normalizeFlags(data?.flags))
      setDegraded(false)
    } catch {
      setFlags({ ...DEFAULT_FEATURE_FLAGS })
      setDegraded(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const value = useMemo(() => ({ flags, loading, degraded, refresh }), [flags, loading, degraded, refresh])
  return createElement(FeatureFlagsContext.Provider, { value }, children)
}

export function useFeatures(): FeatureFlagsState {
  return useContext(FeatureFlagsContext)
}

/** Alias requested by the Wave 1A dispatch. */
export const useFeatureFlags = useFeatures

export function useFeatureFlag(key: FeatureFlagKey): boolean {
  const { flags, loading } = useFeatures()
  if (loading) return false
  return flags[key] === true
}

export function FeatureGate({
  flag,
  fallback = null,
  children,
}: {
  flag: FeatureFlagKey
  fallback?: ReactNode
  children: ReactNode
}) {
  const enabled = useFeatureFlag(flag)
  return createElement(Fragment, null, enabled ? children : fallback)
}
