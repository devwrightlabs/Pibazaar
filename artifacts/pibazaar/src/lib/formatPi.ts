/**
 * Shared Pi amount display formatter for BazaarNet.
 *
 * Trims unnecessary trailing zeros after the decimal point (and drops the
 * decimal point when every fractional digit is zero), keeping up to 4 decimal
 * places (the ledger precision of 0.0001 Pi):
 *   1.0000 -> "1"   5.0000 -> "5"   0.5000 -> "0.5"
 *   12.5000 -> "12.5"   0.1234 -> "0.1234"
 *
 * Accepts numbers or exact decimal strings from the API (e.g. "1.0000").
 * Display only — never use for payment math.
 */
export function formatPi(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0'
  const n = typeof value === 'string' ? Number(value.trim()) : value
  if (!Number.isFinite(n)) return '0'
  const units = Math.round(n * 10_000)
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  const whole = Math.floor(abs / 10_000)
  const frac = String(abs % 10_000).padStart(4, '0').replace(/0+$/, '')
  return sign + String(whole) + (frac ? '.' + frac : '')
}

/** Same as formatPi but suffixed with " Pi" (e.g. "1.0000" -> "1 Pi"). */
export function formatPiAmount(value: number | string | null | undefined): string {
  return formatPi(value) + ' Pi'
}
