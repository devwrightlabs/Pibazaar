import { useEffect, type RefObject } from 'react'

const PANEL = '[data-testid="map-marker-panel"]'

/**
 * Keyboard path from the map straight to the selected marker details.
 * Leaflet's controls sit between the map and the details panel in tab order,
 * so while a panel is open, Tab from the focused map moves into the panel.
 * Close and Escape still return focus to the map (see MapMarkerPanel).
 */
export function useMapPanelTabBridge(shellRef: RefObject<HTMLElement | null>, panelOpen: boolean) {
  useEffect(() => {
    const shell = shellRef.current
    if (!shell || !panelOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      const map = shell.querySelector<HTMLElement>('.leaflet-container')
      if (!map || document.activeElement !== map) return
      const target = shell.querySelector<HTMLElement>(PANEL + ' button, ' + PANEL + ' a[href]')
      if (!target) return
      event.preventDefault()
      target.focus({ preventScroll: true })
    }
    shell.addEventListener('keydown', onKeyDown)
    return () => shell.removeEventListener('keydown', onKeyDown)
  }, [shellRef, panelOpen])
}
