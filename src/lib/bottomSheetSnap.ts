/**
 * Pure snap-point math for the list sheet (#96), unit-tested without React or
 * DOM.
 *
 * Rest positions:
 * - `peek`: grabber and header; map fills.
 * - `half`: lower half.
 * - `full`: nearly all, for browsing.
 */
export type SheetSnap = 'peek' | 'half' | 'full';

/** Rest heights in pixels for one viewport height. */
export type SnapHeights = Record<SheetSnap, number>;

// Pixel twins of SNAP_CSS: peek 5.5rem (grabber and header, #291). Half and
// full fractions are of the screen above the tab bar (#289).
const PEEK_PX = 88;
const HALF_FRACTION = 0.52;
const FULL_FRACTION = 0.9;

/**
 * Resting CSS heights. Peek is fixed so the map dominates. Half and full follow
 * the dynamic viewport. {@link snapHeights} is the drag math's pixel
 * equivalent.
 */
export const SNAP_CSS: Record<SheetSnap, string> = {
  peek: '5.5rem',
  half: 'calc((100dvh - var(--tab-bar)) * 0.52)',
  full: 'calc((100dvh - var(--tab-bar)) * 0.9)',
};

/**
 * Beyond this travel it's a drag (snap), not a tap (cycle), so shaky taps
 * cycle.
 */
export const DRAG_THRESHOLD_PX = 6;

/** Pixel rest heights for `viewportHeight` pixels of screen above the tab bar, if any. */
export function snapHeights(viewportHeight: number): SnapHeights {
  return {
    peek: PEEK_PX,
    half: Math.round(viewportHeight * HALF_FRACTION),
    full: Math.round(viewportHeight * FULL_FRACTION),
  };
}

const ORDER: readonly SheetSnap[] = ['peek', 'half', 'full'];

/**
 * The closest rest position. Ties go lower, so a midpoint release never grows
 * the sheet.
 */
export function nearestSnap(height: number, heights: SnapHeights): SheetSnap {
  return ORDER.reduce((best, snap) =>
    Math.abs(heights[snap] - height) < Math.abs(heights[best] - height) ? snap : best,
  );
}

/** Tap / Enter / Space on the grabber: peek → half → full → back to peek. */
export function cycleSnap(snap: SheetSnap): SheetSnap {
  return ORDER[(ORDER.indexOf(snap) + 1) % ORDER.length];
}

/**
 * Arrow keys on the grabber: one step up (`1`) or down (`-1`), stopping at
 * the ends instead of wrapping.
 */
export function stepSnap(snap: SheetSnap, direction: 1 | -1): SheetSnap {
  const index = Math.min(Math.max(ORDER.indexOf(snap) + direction, 0), ORDER.length - 1);
  return ORDER[index];
}

/**
 * Live sheet height while a drag is in progress. Dragging up (a smaller
 * `currentY`) grows the sheet; the result stays between the peek and full
 * rest heights.
 */
export function dragHeight(startHeight: number, startY: number, currentY: number, heights: SnapHeights): number {
  const next = startHeight + (startY - currentY);
  return Math.min(Math.max(next, heights.peek), heights.full);
}

/** Whether a pointer that moved from `startY` to `currentY` is a drag. */
export function isDrag(startY: number, currentY: number): boolean {
  return Math.abs(startY - currentY) > DRAG_THRESHOLD_PX;
}
