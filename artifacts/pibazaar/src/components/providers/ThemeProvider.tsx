import { useEffect } from 'react'
import { useUIStore } from '@/store/useUIStore'
import { useStore } from '@/store/useStore'

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const themePreset = useUIStore((state) => state.themePreset)
  const hasHydrated = useUIStore((state) => state._hasHydrated)
  const themeVars = useStore((state) => state.themeVars)

  useEffect(() => {
    const root = document.documentElement
    const resolved = hasHydrated && themePreset === 'dark' ? 'dark' : 'light'
    root.setAttribute('data-theme', resolved)
    if (resolved === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }, [themePreset, hasHydrated])

  useEffect(() => {
    if (!themeVars || typeof themeVars !== 'object') return
    const root = document.documentElement
    for (const [k, v] of Object.entries(themeVars)) {
      if (k.startsWith('--') && typeof v === 'string') {
        root.style.setProperty(k, v)
      }
    }
  }, [themeVars])

  return <>{children}</>
}
