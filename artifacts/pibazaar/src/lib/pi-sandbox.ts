/**
 * Pi Developer Portal sandbox detection for Pi.init().
 *
 * Inside https://sandbox.minepi.com the Pi SDK must be initialised with
 * { version: '2.0', sandbox: true }. Everywhere else it must be
 * { version: '2.0' } with no sandbox key (matches PegPay's verified flow).
 *
 * Host checks compare the parsed hostname exactly, so lookalikes such as
 * "sandbox.minepi.com.evil.com" or "evil-sandbox.minepi.com" never match.
 */

export const PI_SANDBOX_HOSTNAME = 'sandbox.minepi.com'

export type PiInitOptions = { version: '2.0'; sandbox?: true }

export interface PiSandboxLocationLike {
  hostname?: string
  ancestorOrigins?: ArrayLike<string> | null
}

export interface PiSandboxEnvironment {
  location?: PiSandboxLocationLike | null
  referrer?: string | null
}

/** True only when `value` parses as a URL whose hostname is exactly sandbox.minepi.com. */
export function isPiSandboxOrigin(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    return new URL(value).hostname.toLowerCase() === PI_SANDBOX_HOSTNAME
  } catch {
    return false
  }
}

/** True when the page runs inside the Pi Developer Portal sandbox (sandbox.minepi.com). */
export function isPiSandboxEnvironment(env?: PiSandboxEnvironment): boolean {
  let location: PiSandboxLocationLike | null | undefined
  let referrer: string | null | undefined
  if (env) {
    location = env.location
    referrer = env.referrer
  } else {
    if (typeof window === 'undefined') return false
    location = window.location as unknown as PiSandboxLocationLike
    referrer = typeof document !== 'undefined' ? document.referrer : null
  }

  try {
    if (location && typeof location.hostname === 'string' && location.hostname.toLowerCase() === PI_SANDBOX_HOSTNAME) {
      return true
    }
  } catch {
    /* hostname unavailable */
  }

  try {
    const ancestors = location?.ancestorOrigins
    if (ancestors && typeof ancestors.length === 'number') {
      for (let i = 0; i < ancestors.length; i++) {
        if (isPiSandboxOrigin(ancestors[i])) return true
      }
    }
  } catch {
    /* ancestorOrigins unavailable (e.g. Firefox) */
  }

  try {
    if (isPiSandboxOrigin(referrer)) return true
  } catch {
    /* referrer unavailable */
  }

  return false
}

/** Options passed to Pi.init(): sandbox flag only inside sandbox.minepi.com. */
export function getPiInitOptions(env?: PiSandboxEnvironment): PiInitOptions {
  return isPiSandboxEnvironment(env) ? { version: '2.0', sandbox: true } : { version: '2.0' }
}
