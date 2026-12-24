import type { Activity, Category } from '../data/types';
import { distanceMiles } from '../data/home';
import { hasUsableCoords } from './nearbyActivities';
import type { TripActivity } from './userTrips';

// Candidates for a voting trip (#72): catalog activities near the shortlist,
// favoring missing categories (all hikes suggests food). Pure for tests;
// TripDetail renders.

// "Near" is a short drive, not region: `norcal` spans Shasta to Tahoe.
export const TRIP_SUGGESTION_RADIUS_MILES = 25;

// How many suggestions show at first, and how many more each "Show more" adds.
export const TRIP_SUGGESTIONS_PAGE = 6;

export interface TripSuggestion {
  activity: Activity;
  /** Miles to the nearest candidate. */
  miles: number;
  /** That candidate's name, for "N mi from <name>". */
  nearName: string;
}

/** Candidates' current catalog rows, else their add-time snapshots. */
export function candidateActivities(
  candidates: readonly Pick<TripActivity, 'activity_id' | 'snapshot'>[],
  catalog: readonly Activity[],
): Activity[] {
  const byId = new Map(catalog.map((a) => [a.id, a]));
  const out: Activity[] = [];
  for (const c of candidates) {
    const current = c.activity_id ? byId.get(c.activity_id) : undefined;
    const activity = current ?? c.snapshot;
    if (activity) out.push(activity);
  }
  return out;
}

/**
 * Catalog activities within `radiusMiles` of candidates, excluding them.
 * Round-robin by category, scarcest first (ties: nearer), nearest first within.
 * Empty without coordinates (new trips).
 */
export function suggestForTrip(
  candidates: readonly Pick<TripActivity, 'activity_id' | 'snapshot'>[],
  catalog: readonly Activity[],
  radiusMiles: number = TRIP_SUGGESTION_RADIUS_MILES,
): TripSuggestion[] {
  const onTrip = candidateActivities(candidates, catalog);
  const anchors = onTrip.filter(hasUsableCoords);

  // In-catalog candidates resolve to catalog ids; departed ones can't be
  // suggested.
  const taken = new Set<string>(onTrip.map((a) => a.id));

  const tripCount = new Map<Category, number>();
  for (const a of onTrip) {
    tripCount.set(a.category, (tripCount.get(a.category) ?? 0) + 1);
  }

  const byCategory = new Map<Category, TripSuggestion[]>();
  for (const activity of catalog) {
    if (taken.has(activity.id) || !hasUsableCoords(activity)) continue;
    let nearest: TripSuggestion | null = null;
    for (const anchor of anchors) {
      const miles = distanceMiles(anchor.location.coords, activity.location.coords);
      // Ties keep the earlier candidate.
      if (miles <= radiusMiles && (!nearest || miles < nearest.miles)) {
        nearest = { activity, miles, nearName: anchor.name };
      }
    }
    if (!nearest) continue;
    const list = byCategory.get(activity.category) ?? [];
    list.push(nearest);
    byCategory.set(activity.category, list);
  }

  const groups = [...byCategory.values()].map((items) => items.sort((x, y) => x.miles - y.miles));
  groups.sort((x, y) => {
    const gap = (tripCount.get(x[0].activity.category) ?? 0) - (tripCount.get(y[0].activity.category) ?? 0);
    return gap !== 0 ? gap : x[0].miles - y[0].miles;
  });

  // Interleave: every group's first, then every group's second, and so on.
  // The sort is stable, so within a round the groups keep their order.
  return groups
    .flatMap((g) => g.map((item, round) => ({ item, round })))
    .sort((x, y) => x.round - y.round)
    .map(({ item }) => item);
}
