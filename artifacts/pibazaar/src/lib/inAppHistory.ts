const KEY = '__bazaarNetHistoryIndex'
let installed = false

type HistoryState = Record<string, unknown>

function indexOf(state: unknown): number {
  if (state && typeof state === 'object') {
    const value = (state as HistoryState)[KEY]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

function tagged(state: unknown, index: number): unknown {
  if (state == null) return { [KEY]: index }
  if (typeof state === 'object' && !Array.isArray(state)) return { ...(state as HistoryState), [KEY]: index }
  return state
}

/** Track this app's own history so Back never sends a visitor to an external site. */
export function installHistoryTracking() {
  if (installed || typeof window === 'undefined') return
  installed = true
  const history = window.history
  const push = history.pushState
  const replace = history.replaceState

  // A fresh full-page load starts a new tracking session. Reloading preserves
  // the current entry's index, which still points to earlier entries.
  try {
    replace.call(history, tagged(history.state, indexOf(history.state)), '')
  } catch {
    // History can be unavailable in restricted browsing contexts.
  }

  history.pushState = function (data: unknown, unused: string, url?: string | URL | null) {
    return push.call(this, tagged(data, indexOf(this.state) + 1), unused, url)
  }
  history.replaceState = function (data: unknown, unused: string, url?: string | URL | null) {
    return replace.call(this, tagged(data, indexOf(this.state)), unused, url)
  }
}

export function hasInAppHistory(): boolean {
  return typeof window !== 'undefined' && indexOf(window.history.state) > 0
}
