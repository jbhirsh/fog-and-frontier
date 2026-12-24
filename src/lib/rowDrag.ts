// Phone trip-day row dragging (#294): drop target and rows stepping aside. Pure
// over the drag-start boxes, for exact tests; TripPhone feeds the pointer.

/** How far the pointer goes before a press on the handle is a drag, not a tap, in px. */
export const DRAG_SLOP = 4;

/** A row's box, from the top of the viewport, as it was when the drag began. */
export interface RowBox {
  top: number;
  height: number;
}

/**
 * Drop index for `from` moved `dy`: past rows whose middle its leading edge
 * passed. Unequal rows swap at half overlap.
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
 * Step-aside px for row `k` while `from` (of `height`) is over `to`: rows
 * between shift one place; others stay.
 */
export function rowShift(k: number, from: number, to: number, height: number): number {
  if (from < k && k <= to) return -height;
  if (to <= k && k < from) return height;
  return 0;
}
