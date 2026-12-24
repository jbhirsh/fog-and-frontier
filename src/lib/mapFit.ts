// Max zoom out (#291 follow-up): the world (256px at zoom 0, doubling) stays at
// least map height, so no grey. Sideways it repeats, so width is unlimited.

/** A Web Mercator tile's side, in px: the world's height at zoom 0. */
const TILE_PX = 256;

/** The latitude Web Mercator stops at, north and south. */
export const WORLD_EDGE_LAT = 85.0511;

/** The least zoom at which the world fills a map `height` px tall. */
export function fillZoom(height: number): number {
  if (!Number.isFinite(height) || height <= TILE_PX) return 0;
  return Math.ceil(Math.log2(height / TILE_PX));
}

/**
 * maxBounds: the world's top and bottom, unbounded sideways, where it repeats.
 */
export const WORLD_BOUNDS: [[number, number], [number, number]] = [
  [-WORLD_EDGE_LAT, -1e5],
  [WORLD_EDGE_LAT, 1e5],
];
