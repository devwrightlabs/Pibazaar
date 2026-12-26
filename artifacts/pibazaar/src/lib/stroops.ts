/**
 * Integer stroops helpers for BazaarNet trust/handoff UI.
 *
 * 1 Pi = 10_000_000 stroops. Amounts are converted to integer stroops with
 * BigInt before any comparison or display, so displayed Pi never drifts from
 * floating-point rounding. Display only trims trailing zeros.
 */

export const STROOPS_PER_PI = 10_000_000n

/**
 * Convert a Pi amount (number or decimal string from the API) to integer
 * stroops. Rounds half-up at the stroop using string math, never float math.
 * Returns null when the value is missing or not a finite decimal.
 */
export function piToStroops(value: number | string | null | undefined): bigint | null {
  if (value === null || value === undefined) return null
  let s = typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(12) : '') : String(value).trim()
  if (!s) return null
  // Expand exponent notation deterministically via toFixed when present.
  if (/e/i.test(s)) {
    const n = Number(s)
    if (!Number.isFinite(n)) return null
    s = n.toFixed(12)
  }
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s)
  if (!m || (!m[2] && !m[3])) return null
  const negative = m[1] === '-'
  const whole = m[2] || '0'
  const fracRaw = m[3] || ''
  const frac7 = (fracRaw + '0000000').slice(0, 7)
  const nextDigit = fracRaw.length > 7 ? Number(fracRaw[7]) : 0
  let stroops = BigInt(whole) * STROOPS_PER_PI + BigInt(frac7)
  if (nextDigit >= 5) stroops += 1n
  return negative ? -stroops : stroops
}

/** Format integer stroops as a Pi amount string without the unit (e.g. 12500000n -> "1.25"). */
export function formatStroops(stroops: bigint): string {
  const negative = stroops < 0n
  const abs = negative ? -stroops : stroops
  const whole = abs / STROOPS_PER_PI
  const frac = (abs % STROOPS_PER_PI).toString().padStart(7, '0').replace(/0+$/, '')
  return (negative ? '-' : '') + whole.toString() + (frac ? '.' + frac : '')
}

/** Format integer stroops with the " Pi" unit (e.g. "1.25 Pi"). */
export function formatStroopsPi(stroops: bigint): string {
  return formatStroops(stroops) + ' Pi'
}

/** Compare two Pi amounts exactly in integer stroops. Returns null if either is invalid. */
export function comparePiExact(a: number | string | null | undefined, b: number | string | null | undefined): number | null {
  const sa = piToStroops(a)
  const sb = piToStroops(b)
  if (sa === null || sb === null) return null
  return sa === sb ? 0 : sa < sb ? -1 : 1
}
