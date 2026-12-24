import type { Activity, Category } from '../data/types';
import { distanceMiles } from '../data/home';

// "What else is close?" (#65). Pure for unit and mutation tests; ActivityDetail
// groups by category, and trip suggestions (#72) share its coordinate check.

// Activity-to-activity radius: roughly "do it the same day without a second
// drive".
export const NEARBY_RADIUS_MILES = 15;

// Capped per category, so dense hikes can't crowd out food near a hike.
export const NEARBY_PER_CATEGORY = 3;

export interface NearbyActivity {
  activity: Activity;
  miles: number;
}

export interface NearbyGroup {
  category: Category;
  items: NearbyActivity[];
}

// Section heading per category group in ActivityDetail.
export const NEARBY_GROUP_HEADING: Record<Category, string> = {
  food: 'Nearby food',
  hiking: 'Nearby hikes',
  cycling: 'Nearby rides',
  water: 'Nearby on the water',
  culture: 'Nearby culture',
  scenic: 'Nearby scenic spots',
  climbing: 'Nearby climbing',
  camping: 'Nearby camping',
  other: 'More nearby',
};

/**
 * Whether coordinates are usable. Rows can lack them, and (0, 0) means never
 * set (AddActivity refuses it).
 */
export function hasUsableCoords(activity: Activity): boolean {
  const coords = activity.location.coords;
  if (!coords) return false;
  const { lat, lng } = coords;
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
}

/**
 * Every other activity within `radiusMiles` of `origin` (inclusive), nearest
 * first. Excludes `origin` itself (by id) and anything without usable coords;
 * returns nothing when `origin` has no usable coords.
 */
export function rankNearby(
  origin: Activity,
  catalog: readonly Activity[],
  radiusMiles: number = NEARBY_RADIUS_MILES,
): NearbyActivity[] {
  if (!hasUsableCoords(origin)) return [];
  const from = origin.location.coords;
  return catalog
    .filter((a) => a.id !== origin.id && hasUsableCoords(a))
    .map((activity) => ({
      activity,
      miles: distanceMiles(from, activity.location.coords),
    }))
    .filter((x) => x.miles <= radiusMiles)
    .sort((x, y) => x.miles - y.miles);
}

/**
 * Groups a nearest-first ranking, keeping `perCategory` (≥ 1) each, ordered by
 * nearest member. Food leads unless the origin is food: the section's main use.
 */
export function groupNearby(
  ranked: readonly NearbyActivity[],
  originCategory: Category,
  perCategory: number = NEARBY_PER_CATEGORY,
): NearbyGroup[] {
  const groups = new Map<Category, NearbyActivity[]>();
  for (const item of ranked) {
    let items = groups.get(item.activity.category);
    if (!items) {
      items = [];
      groups.set(item.activity.category, items);
    }
    if (items.length < perCategory) items.push(item);
  }
  const ordered = [...groups].map(([category, items]) => ({ category, items }));
  if (originCategory === 'food') return ordered;
  return [...ordered.filter((g) => g.category === 'food'), ...ordered.filter((g) => g.category !== 'food')];
}

/** {@link rankNearby} then {@link groupNearby}, with the defaults above. */
export function nearbyByCategory(
  origin: Activity,
  catalog: readonly Activity[],
  opts: { radiusMiles?: number; perCategory?: number } = {},
): NearbyGroup[] {
  return groupNearby(rankNearby(origin, catalog, opts.radiusMiles), origin.category, opts.perCategory);
}
