import type { Activity } from '../data/types';

/**
 * Pure, Leaflet-free geographic bounds. Mirrors the four edges of a map
 * viewport. Kept as a plain shape so the bounds filter can be unit-tested
 * without instantiating a map.
 *
 * See issue #95 (part of split-view #4): the list auto-refilters to the
 * activities whose coordinates fall inside the current viewport.
 */
export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

// Minimal LatLngBounds shape, so this pure module needn't import Leaflet.
interface LeafletLatLngBoundsLike {
  getNorth(): number;
  getSouth(): number;
  getEast(): number;
  getWest(): number;
}

// Wrap a longitude into [-180, 180) by taking off whole turns.
function wrapLng(lng: number): number {
  return lng - 360 * Math.round(lng / 360);
}

/**
 * Converts Leaflet bounds to {@link MapBounds}, the only Leaflet seam.
 * Normalizes longitudes, which exceed [-180, 180] across world copies. Spans of
 * a full world or more become the whole range, not a misleading antimeridian
 * window.
 */
export function toMapBounds(bounds: LeafletLatLngBoundsLike): MapBounds {
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const west = bounds.getWest();
  const east = bounds.getEast();
  if (east - west >= 360) return { north, south, east: 180, west: -180 };
  return { north, south, east: wrapLng(east), west: wrapLng(west) };
}

/**
 * Whether a point is inside `bounds`, edges inclusive. Antimeridian viewports
 * (east < west) match either side. Longitudes must be normalized
 * ({@link toMapBounds}).
 */
export function isWithinBounds(lat: number, lng: number, bounds: MapBounds): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;

  const withinLat = lat <= bounds.north && lat >= bounds.south;
  if (!withinLat) return false;

  const withinLng =
    bounds.west <= bounds.east ? lng >= bounds.west && lng <= bounds.east : lng >= bounds.west || lng <= bounds.east;

  return withinLng;
}

/**
 * Activities within {@link MapBounds}, excluding missing or non-finite
 * coordinates. Stacks on other catalog filters: pass an already filtered list.
 */
export function filterByBounds(activities: readonly Activity[], bounds: MapBounds): Activity[] {
  return activities.filter((activity) => {
    // Coords are typed as required, but a row can still arrive without them.
    // Non-finite values need no check here: isWithinBounds rejects them.
    const coords = activity.location.coords;
    if (!coords) return false;
    return isWithinBounds(coords.lat, coords.lng, bounds);
  });
}

/** South-west and north-east corners, in Leaflet's `[[lat, lng], [lat, lng]]`. */
export type LatLngCorners = [[number, number], [number, number]];

/**
 * Smallest box around activities with finite coordinates for
 * `fitBounds`/`flyToBounds`, or `null`. "Clear bounds" reframes to it (#106).
 */
export function activitiesBounds(activities: readonly Activity[]): LatLngCorners | null {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const activity of activities) {
    // Coords are typed as required, but a row can still arrive without them.
    const coords = activity.location.coords;
    if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
      continue;
    }
    south = Math.min(south, coords.lat);
    north = Math.max(north, coords.lat);
    west = Math.min(west, coords.lng);
    east = Math.max(east, coords.lng);
  }
  return north === -Infinity
    ? null
    : [
        [south, west],
        [north, east],
      ];
}

/**
 * Separates programmatic viewport changes from the user's. "Clear bounds"
 * (#106) arms it; the watcher ignores that flight through its `moveend`.
 */
export interface MoveGate {
  /** Mark the next viewport change, up to its `moveend`, as programmatic. */
  arm(): void;
  /**
   * Return the viewport mid-move: a drag stops a flight without its `moveend`,
   * so the drag's counts.
   */
  disarm(): void;
  /** Whether a programmatic move is under way. */
  isArmed(): boolean;
  /**
   * Whether the watcher should ignore a viewport event of this type. True
   * while armed; a `moveend` ends the programmatic move and disarms the gate.
   */
  swallow(eventType: string): boolean;
}

export function createMoveGate(): MoveGate {
  let armed = false;
  return {
    arm() {
      armed = true;
    },
    disarm() {
      armed = false;
    },
    isArmed() {
      return armed;
    },
    swallow(eventType) {
      if (!armed) return false;
      if (eventType === 'moveend') armed = false;
      return true;
    },
  };
}

/**
 * Fit padding for a `size` map, leaving half each axis for pins. Too much
 * padding (landscape phones) gives a NaN zoom. Null if not laid out.
 */
export function fitPaddingFor(
  size: { x: number; y: number },
  pad: { top: number; bottom: number; side: number },
): { top: number; bottom: number; side: number } | null {
  if (size.x <= 0 || size.y <= 0) return null;
  const vertical = pad.top + pad.bottom;
  const scale = vertical > 0 ? Math.min(1, size.y / 2 / vertical) : 1;
  return {
    top: pad.top * scale,
    bottom: pad.bottom * scale,
    side: Math.min(pad.side, size.x / 4),
  };
}

/** Whether a map-pixel point is inside the padding, so a pan wouldn't move. */
export function isInsidePadding(
  point: { x: number; y: number },
  size: { x: number; y: number },
  pad: { top: number; bottom: number; side: number },
): boolean {
  return point.x >= pad.side && point.x <= size.x - pad.side && point.y >= pad.top && point.y <= size.y - pad.bottom;
}

/**
 * Debounce: runs `fn` `delay` ms after the last call, for the ~400 ms bounds
 * recompute. `cancel` drops pending calls. The repo's one debounce helper.
 */
export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delay = 400,
): ((...args: Args) => void) & { cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const debounced = (...args: Args): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      fn(...args);
    }, delay);
  };

  debounced.cancel = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };

  return debounced;
}
