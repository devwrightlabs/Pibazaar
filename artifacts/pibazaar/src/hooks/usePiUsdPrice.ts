import { useQuery } from '@tanstack/react-query'

interface PiPriceResponse {
  price: number | null
  source?: string | null
}

async function fetchPiUsdPrice(): Promise<number | null> {
  try {
    const res = await fetch('/api/pi-price', { headers: { accept: 'application/json' } })
    if (!res.ok) return null
    const data = (await res.json()) as PiPriceResponse
    return typeof data.price === 'number' && Number.isFinite(data.price) && data.price > 0 ? data.price : null
  } catch {
    return null
  }
}

/**
 * Live Pi → USD reference price (display only; checkout always charges the
 * listing's Pi price). Shared by every card through React Query's cache, so the
 * whole grid makes one request. Returns null when no rate is available — the UI
 * then shows the Pi price alone rather than inventing a USD value.
 */
export function usePiUsdPrice(): number | null {
  const { data } = useQuery({
    queryKey: ['pi-usd-price'],
    queryFn: fetchPiUsdPrice,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
  })
  return data ?? null
}

export function formatUsd(pi: number, usdPerPi: number | null): string | null {
  if (usdPerPi === null || !Number.isFinite(pi)) return null
  const usd = pi * usdPerPi
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatPi(pi: number): string {
  if (!Number.isFinite(pi)) return '0'
  return pi.toLocaleString('en-US', { minimumFractionDigits: pi % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })
}
