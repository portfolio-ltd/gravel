// Where the search opens when it was opened from the search box.

/** On top of the box that was clicked, with the results below it. */
export interface PaletteAnchor { left: number; top: number; width: number }

const WIDTH = 520
const MARGIN = 12

/** The place for the search given the box that was clicked, kept inside the window. */
export function anchorFor(box: { left: number; top: number }, viewportWidth: number): PaletteAnchor {
  const width = Math.max(240, Math.min(WIDTH, viewportWidth - 2 * MARGIN))
  const left = Math.max(MARGIN, Math.min(box.left, viewportWidth - width - MARGIN))
  return { left: Math.round(left), top: Math.max(8, Math.round(box.top)), width: Math.round(width) }
}
