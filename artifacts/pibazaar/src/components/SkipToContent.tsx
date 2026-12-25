import { useEffect } from 'react'
import { useLocation } from 'wouter'

/**
 * Ensures the page's main landmark is addressable by the skip link:
 * <main id="main" tabindex="-1">. Pages that render their own <main> get the
 * id/tabindex stamped on; views without a <main> (e.g. order tracker, chat)
 * get role="main" on their root content element instead.
 */
function ensureMainTarget() {
  const mains = Array.from(document.querySelectorAll('main'))
  const target =
    mains[0] ??
    document.querySelector<HTMLElement>('[data-app-content] > *') ??
    document.querySelector<HTMLElement>('[data-app-content]')
  if (!target) return
  for (const m of mains.slice(1)) {
    if (m.id === 'main') m.removeAttribute('id')
  }
  const stale = document.getElementById('main')
  if (stale && stale !== target) stale.removeAttribute('id')
  target.id = 'main'
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  if (target.tagName !== 'MAIN' && !target.hasAttribute('role')) target.setAttribute('role', 'main')
}

export function MainLandmarkSync() {
  const [location] = useLocation()
  useEffect(() => {
    ensureMainTarget()
    const root = document.getElementById('root') ?? document.body
    const observer = new MutationObserver(() => ensureMainTarget())
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [location])
  return null
}

export default function SkipToContent() {
  return (
    <a
      href="#main"
      className="skip-to-content"
      onClick={(e) => {
        ensureMainTarget()
        const target = document.getElementById('main')
        if (target) {
          e.preventDefault()
          target.focus()
          target.scrollIntoView({ block: 'start' })
        }
      }}
    >
      Skip to content
    </a>
  )
}
