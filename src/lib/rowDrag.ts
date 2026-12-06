// Dragging a place's row by its handle, on a trip's day on a phone (#294):
// where it would drop, and how far the rows it passes step aside. Plain
// functions over the rows' boxes as they were when the drag began, so they
// can be tested exactly; TripPhone feeds them the pointer.

/** How far the pointer goes before a press on the handle is a drag, not a tap, in px. */
export const DRAG_SLOP = 4;

/** A row's box, from the top of the viewport, as it was when the drag began. */
export interface RowBox {
  top: number;
  height: number;
}

/**
 * Where the row at `from`, moved `dy` px, would drop: past each row whose
 * middle its leading edge has passed (its bottom going down, its top going
 * up), so a tall row and a short one swap as soon as they overlap by half
 * the one passed, whichever is held.
 */
export function dropIndex(rows: readonly RowBox[], from: number, dy: number): number {
  const row = rows[from];
  if (!row) return from;
  const middle = (r: RowBox) => r.top + r.height / 2;
  if (dy > 0) {
    const bottom = row.top + row.height + dy;
    return from + rows.slice(from + 1).filter((r) => middle(r) < bottom).length;
  }
  const top = row.top + dy;
  return from - rows.slice(0, from).filter((r) => middle(r) > top).length;
}

/**
 * How far the row at `k` steps aside, in px, while the row at `from` (of
 * `height`) is held over `to`: the rows between move up or down one place
 * to make room; the rest, and the held row itself, stay.
 */
export function rowShift(k: number, from: number, to: number, height: number): number {
  if (from < k && k <= to) return -height;
  if (to <= k && k < from) return height;
  return 0;
}
