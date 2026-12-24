// Map tiles by grid place `z/x/y` (#338). CARTO's need production's key, so
// network stand-ins answer CARTO and OpenStreetMap with OSM tiles. PR GIFs live
// (live-site.ts), visual tests from tests/visual/tiles/.

// CARTO's ({a-d}.basemaps.cartocdn.com/<style>/z/x/y[@2x].png, any query) and
// OpenStreetMap's ([{a-c}.]tile.openstreetmap.org/z/x/y.png).
const TILE =
  /^https:\/\/(?:[a-d]\.basemaps\.cartocdn\.com\/[^/?#]+|(?:[a-c]\.)?tile\.openstreetmap\.org)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})(?:@2x)?\.png(?:[?#]|$)/;

/** A CARTO or OpenStreetMap tile's place, `z/x/y`, or null if the URL isn't a tile. */
export function tileOf(url: string): string | null {
  const match = TILE.exec(url);
  return match ? `${Number(match[1])}/${Number(match[2])}/${Number(match[3])}` : null;
}

/** OpenStreetMap's standard tile at `z/x/y`. */
export function osmTileUrl(tile: string): string {
  return `https://tile.openstreetmap.org/${tile}.png`;
}
