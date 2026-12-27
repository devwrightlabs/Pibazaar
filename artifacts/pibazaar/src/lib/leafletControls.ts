/**
 * Move Leaflet's control container (zoom buttons, layer switcher, attribution)
 * out of the map container and into a wrapper around it.
 *
 * With keyboard navigation on, Leaflet makes the map container focusable
 * (tabindex="0"). Any link or button left inside it, such as the zoom and
 * attribution controls, is then an interactive element nested inside another
 * interactive element. Moving the controls beside the map container keeps
 * arrow-key panning while removing that nesting. The wrapper must be
 * position: relative and the same size as the map so the controls stay in
 * their corners.
 */
export function moveLeafletControlsOutside(mapContainer: HTMLElement, wrapper: HTMLElement | null): void {
  if (!wrapper || wrapper === mapContainer) return
  const controls = mapContainer.querySelector<HTMLElement>(':scope > .leaflet-control-container')
  if (controls) wrapper.appendChild(controls)
}
