/**
 * AuthProvider
 *
 * Pi-only authentication for the PiBazaar web app against the self-contained
 * Express backend (`/api/auth/*`). There is no manual username/password flow:
 * the sole entry point is "Login with Pi", which runs the Pi SDK inside the Pi
 * Browser, then exchanges the access token with the backend, which validates it
 * via GET https://api.minepi.com/v2/me (Bearer, no API key) before issuing our
 * JWT. The JWT is the single source of truth, persisted via the API client's
 * token helpers. On mount we restore the session from GET /auth/me.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useLocation } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { authApi, setToken, getToken, ApiError } from '@/lib/api/client'
import { useRealtimeSync } from '@/lib/api/hooks'
import {
  initPiSdk,
  piDebugAlert,
  getResolvedSandboxMode,
  describePiSdkUnavailable,
  isPiBrowserEnvironment,
  withTimeout,
  PI_BROWSER_REQUIRED_MESSAGE,
} from '@/lib/pi-sdk'
import { useStore } from '@/store/useStore'
import type { SelfUser } from '@/lib/api/types'

/**
 * Required by `Pi.authenticate(scopes, onIncompletePaymentFound)`. The Pi SDK
 * invokes this when a previously-created payment for this user was never
 * completed. We only request the `username` scope here (no payments), so this
 * is a safety net: log it for observability. Payment completion is handled in
 * the dedicated checkout flow, not during sign-in.
 */
function onIncompletePaymentFound(payment: unknown): void {
  console.warn('[pi-sdk] Incomplete payment found during authentication:', payment)
}

interface AuthContextValue {
  user: SelfUser | null
  isAuthenticated: boolean
  isLoading: boolean
  isLoggingIn: boolean
  authError: string | null
  clearError: () => void
  loginWithPi: () => Promise<{ user: SelfUser; isNewUser: boolean }>
  logout: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  isLoggingIn: false,
  authError: null,
  clearError: () => {},
  loginWithPi: async () => {
    throw new Error('Auth provider not mounted')
  },
  logout: () => {},
  refresh: async () => {},
})

export function useAuth() {
  return useContext(AuthContext)
}

/** Convenience wrapper used by the home hero's "Login with Pi" button. */
export function usePiAuth() {
  const ctx = useContext(AuthContext)
  return {
    ...ctx,
    handleLogin: async () => {
      piDebugAlert('0/5 Button clicked (home)')
      try {
        await ctx.loginWithPi()
      } catch (err) {
        // Detailed message already surfaced via authError; this is the
        // console-less visual-debug catch-all.
        piDebugAlert(`Login failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    // Session-restore loading (use for skeletons/avatar).
    loading: ctx.isLoading,
    // In-flight manual login attempt (use to gate the login button so a stalled
    // session restore can never leave it permanently disabled).
    loggingIn: ctx.isLoggingIn,
    error: ctx.authError,
  }
}

interface PiAuthResultLite {
  accessToken: string
  user: { uid: string; username: string; wallet_address?: string }
}

function messageFromError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return fallback
}

export default function PiAuthProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, setCurrentUser } = useStore()
  const [, navigate] = useLocation()
  const queryClient = useQueryClient()
  const [isLoading, setIsLoading] = useState(true)
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  // Keep React Query caches live over the WebSocket while authenticated.
  useRealtimeSync()

  const clearError = useCallback(() => setAuthError(null), [])

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setCurrentUser(null)
      return
    }
    try {
      const { user } = await authApi.me()
      setCurrentUser(user)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken(null)
        setCurrentUser(null)
      }
    }
  }, [setCurrentUser])

  // Restore session on mount.
  useEffect(() => {
    let active = true
    ;(async () => {
      await refresh()
      if (active) setIsLoading(false)
    })()
    return () => {
      active = false
    }
  }, [refresh])

  // Pi authentication routine, driven ONLY by an explicit user tap on the
  // "Login with Pi" button. `Pi.authenticate()` opens the Pi "Allow" dialog,
  // which the Pi Browser only shows in response to a user gesture — so we never
  // call it automatically on load (doing so left a never-resolving promise that
  // a subsequent manual tap deduped onto, freezing the button on "Connecting…").
  // Returning users are still signed in automatically by `refresh()` (their
  // saved JWT session), which runs on mount without any SDK call.
  //
  // Awaits Pi.init() fully, authenticates with the `username` scope, then
  // exchanges the access token with the backend (validated via GET /v2/me before
  // a session is issued). A single in-flight promise dedupes rapid double-taps.
  const piLoginInFlight = useRef<
    Promise<{ user: SelfUser; isNewUser: boolean } | null> | null
  >(null)

  const runPiLogin = useCallback(
    (): Promise<{ user: SelfUser; isNewUser: boolean } | null> => {
      // Dedupe only a rapid second tap onto the same in-flight attempt.
      if (piLoginInFlight.current) return piLoginInFlight.current

      const attempt = (async () => {
        setAuthError(null)
        piDebugAlert('1/5 Login started')

        // Outside the Pi Browser / Pi Sandbox, Pi.authenticate() never settles.
        // Fail fast with a clear message instead of hanging on "Connecting…".
        if (!isPiBrowserEnvironment()) {
          piDebugAlert('Not running inside the Pi Browser — Pi login unavailable here')
          setAuthError(PI_BROWSER_REQUIRED_MESSAGE)
          return null
        }

        // Initialise the Pi SDK when present, but do NOT gate login on init
        // reporting success — the reliable signal that we are inside the Pi
        // Browser is simply that `window.Pi` has been injected.
        const ready = await withTimeout(initPiSdk(), 8000, PI_BROWSER_REQUIRED_MESSAGE).catch(() => false)
        piDebugAlert(
          `2/5 Pi.init ready=${ready}, sandbox=${getResolvedSandboxMode()}, ` +
            `window.Pi present=${!!(typeof window !== 'undefined' && window.Pi)}`,
        )

        // If the SDK was never injected we are not inside the Pi Browser / Sandbox.
        // Surface it clearly — otherwise the button looks dead.
        if (typeof window === 'undefined' || !window.Pi) {
          const diagnostic = describePiSdkUnavailable()
          try {
            window.alert(`[PiBazaar] ${diagnostic}`)
          } catch {
            /* alert blocked */
          }
          setAuthError(diagnostic)
          return null
        }

        // Native Pi SDK authentication — `username` scope only. This opens the
        // Pi "Allow" dialog and runs from the user's button tap.
        let piAuth: PiAuthResultLite
        try {
          piDebugAlert('3/5 Calling Pi.authenticate(["username"])…')
          // Safety net: if the Pi dialog never answers (e.g. the SDK cannot
          // reach its host), stop waiting and reset the button.
          piAuth = (await withTimeout(
            window.Pi.authenticate(['username'], onIncompletePaymentFound),
            20000,
            PI_BROWSER_REQUIRED_MESSAGE,
          )) as PiAuthResultLite
          piDebugAlert(`4/5 Pi.authenticate OK — user=${piAuth?.user?.username ?? '(none)'}`)
        } catch (err) {
          console.warn('[pi-sdk] Pi.authenticate failed:', err)
          const message = messageFromError(err, 'Pi authentication was cancelled or failed.')
          piDebugAlert(`ERROR Pi.authenticate: ${message}`)
          setAuthError(message)
          return null
        }
        if (!piAuth?.accessToken) {
          piDebugAlert('ERROR: Pi.authenticate returned no access token')
          setAuthError('Pi did not return an access token. Please try again.')
          return null
        }

        try {
          // If already logged in, link Pi to it; otherwise log in / provision.
          const linking = !!getToken()
          const { token, user, isNewUser } = await authApi.pi(
            { accessToken: piAuth.accessToken, walletAddress: piAuth.user?.wallet_address },
            { link: linking },
          )
          setToken(token)
          // Fresh login switches identity — drop cached data. Linking keeps the same user.
          if (!linking) queryClient.clear()
          setCurrentUser(user)
          piDebugAlert(`5/5 Backend login OK — welcome ${user.username}`)
          return { user, isNewUser: !!isNewUser }
        } catch (err) {
          const message = messageFromError(err, 'Could not log in with Pi. Please try again.')
          piDebugAlert(`ERROR backend exchange: ${message}`)
          setAuthError(message)
          throw err
        }
      })()

      piLoginInFlight.current = attempt
      setIsLoggingIn(true)
      return attempt.finally(() => {
        piLoginInFlight.current = null
        setIsLoggingIn(false)
      })
    },
    [setCurrentUser, queryClient],
  )

  const loginWithPi = useCallback(async () => {
    const result = await runPiLogin()
    if (!result) throw new Error('Pi login is unavailable.')
    return result
  }, [runPiLogin])

  const logout = useCallback(() => {
    authApi.logout().catch(() => {})
    setToken(null)
    setCurrentUser(null)
    // Drop all cached server data so the next user never sees the previous one's.
    queryClient.clear()
    navigate('/login')
  }, [navigate, setCurrentUser, queryClient])

  return (
    <AuthContext.Provider
      value={{
        user: currentUser,
        isAuthenticated: !!currentUser,
        isLoading,
        isLoggingIn,
        authError,
        clearError,
        loginWithPi,
        logout,
        refresh,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
