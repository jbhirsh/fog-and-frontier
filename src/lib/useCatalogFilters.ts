import { useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { HOME_LOCATION, distanceMiles } from '../data/home';
import type { Activity, Category, CostTier, Duration, ParkType } from '../data/types';
import { COST_TIERS } from './cost';
import { isEffectivelyCompleted, type Overrides } from './userCompleted';
import type { DrivingMiles } from './drivingMiles';

// Catalog filters shared by every activity list (grid, split view #4), so all
// filter identically. Filters #9, #5 and #16 stack on this.

/**
 * How long, as the filter asks it (#292): four choices rather than seven,
 * by the owners' decision. An activity keeps its own duration; a group
 * matches each of its durations.
 */
export type DurationGroup = 'hours' | 'half' | 'day';
export type DurationFilter = 'Any' | DurationGroup;

/** The durations each group matches: every duration in exactly one. */
export const DURATION_GROUPS: Readonly<Record<DurationGroup, readonly Duration[]>> = {
  hours: ['1-2 Hours', '2-3 Hours'],
  half: ['Half Day'],
  day: ['Full Day', 'Weekend', 'Multi-Day'],
};

/** Whether `duration` is one the filter `group` keeps ('Any' keeps all). */
export function matchesDuration(duration: Duration, group: DurationFilter): boolean {
  return group === 'Any' || DURATION_GROUPS[group].includes(duration);
}

/** How much, as the filter asks it: up to this tier per person (#85). */
export type CostFilter = 'Any' | CostTier;

/**
 * Whether `tier` is within `max`: 'Any' keeps all, unknown included; else known
 * costs up to it.
 */
export function withinCost(tier: CostTier | undefined, max: CostFilter): boolean {
  if (max === 'Any') return true;
  return tier !== undefined && COST_TIERS.indexOf(tier) <= COST_TIERS.indexOf(max);
}
type CategoryFilter = 'Any' | Category;
type ParkTypeFilter = 'Any' | ParkType;

export interface CatalogFilterState {
  search: string;
  maxDistance: number;
  duration: DurationFilter;
  category: CategoryFilter;
  parkType: ParkTypeFilter;
  dogOnly: boolean;
  /** "Completed only" (#5): keep just the activities marked completed. */
  completedOnly: boolean;
  /** How much (#85): up to this per person; 'Any' for every place. */
  maxCost: CostFilter;
  /**
   * Contributors (#9): keep the activities any of these accounts added (OR).
   * Empty means anyone's.
   */
  contributors: readonly string[];
}

export const INITIAL_CATALOG_FILTERS: CatalogFilterState = {
  search: '',
  maxDistance: Infinity,
  duration: 'Any',
  category: 'Any',
  parkType: 'Any',
  dogOnly: false,
  completedOnly: false,
  maxCost: 'Any',
  contributors: [],
};

// URL-synced `?completed=1` (#5): shareable, and /adventures redirects to it.
const COMPLETED_PARAM = 'completed';

/** Whether the URL asks for "Completed only" (`?completed=1`). */
export function readCompletedOnly(params: URLSearchParams): boolean {
  return params.get(COMPLETED_PARAM) === '1';
}

/**
 * `params` with "Completed only" set or removed (clean default URL), others
 * kept.
 */
export function withCompletedOnly(params: URLSearchParams, completedOnly: boolean): URLSearchParams {
  const next = new URLSearchParams(params);
  if (completedOnly) next.set(COMPLETED_PARAM, '1');
  else next.delete(COMPLETED_PARAM);
  return next;
}

// The contributors filter is URL-synced as `?contributors=a@x.com,b@x.com`
// (#9), so a list filtered to someone's picks is shareable.
export const CONTRIBUTORS_PARAM = 'contributors';

/** The accounts a `?contributors=` value names: trimmed, lower-cased, once each. */
export function parseContributors(raw: string | null): string[] {
  const emails = (raw ?? '').split(',').map((e) => e.trim().toLowerCase());
  return [...new Set(emails)].filter((e) => e !== '');
}

/**
 * A copy of `params` filtered to `contributors`, or with the filter cleared
 * (param removed) when there are none. Other params are kept.
 */
export function withContributors(params: URLSearchParams, contributors: readonly string[]): URLSearchParams {
  const next = new URLSearchParams(params);
  if (contributors.length > 0) next.set(CONTRIBUTORS_PARAM, contributors.join(','));
  else next.delete(CONTRIBUTORS_PARAM);
  return next;
}

/** Every account credited in `activities`, once each, sorted by email. */
export function contributorOptions(activities: readonly Activity[]): string[] {
  const all = new Set(activities.flatMap((a) => a.contributors ?? []));
  return [...all].sort((x, y) => x.localeCompare(y));
}

/**
 * Filters activities, sorted nearest to `from` (visitor #66, else
 * {@link HOME_LOCATION}), road miles from `driving` else straight-line.
 * Distance, duration, category, parkType, dog and text gates. "Completed only"
 * needs `overrides` ({@link isEffectivelyCompleted}).
 */
export function applyCatalogFilters(
  activities: Activity[],
  filters: CatalogFilterState,
  overrides: Overrides = {},
  from: { lat: number; lng: number } = HOME_LOCATION.coords,
  driving: DrivingMiles = new Map(),
): Activity[] {
  const { search, maxDistance, duration, category, parkType, dogOnly, completedOnly, maxCost, contributors } = filters;
  const q = search.trim().toLowerCase();
  return activities
    .map((a) => ({
      a,
      miles: driving.get(a.id) ?? distanceMiles(from, a.location.coords),
    }))
    .filter(({ a, miles }) => {
      if (miles > maxDistance) return false;
      if (!matchesDuration(a.duration, duration)) return false;
      if (category !== 'Any' && a.category !== category) return false;
      if (parkType !== 'Any' && (a.parkType ?? 'none') !== parkType) return false;
      if (dogOnly && !a.dogFriendly) return false;
      if (completedOnly && !isEffectivelyCompleted(a, overrides)) return false;
      if (!withinCost(a.costTier, maxCost)) return false;
      if (contributors.length > 0 && !a.contributors?.some((c) => contributors.includes(c))) return false;
      if (q) {
        const hay = `${a.name} ${a.shortDescription} ${a.location.city} ${a.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((x, y) => x.miles - y.miles)
    .map(({ a }) => a);
}

export interface CatalogFilters extends CatalogFilterState {
  setSearch: Dispatch<SetStateAction<string>>;
  setMaxDistance: Dispatch<SetStateAction<number>>;
  setDuration: Dispatch<SetStateAction<DurationFilter>>;
  setCategory: Dispatch<SetStateAction<CategoryFilter>>;
  setParkType: Dispatch<SetStateAction<ParkTypeFilter>>;
  setDogOnly: Dispatch<SetStateAction<boolean>>;
  setCompletedOnly: Dispatch<SetStateAction<boolean>>;
  setMaxCost: Dispatch<SetStateAction<CostFilter>>;
  setContributors: Dispatch<SetStateAction<readonly string[]>>;
  /**
   * Filter `activities` (memoized), using completion `overrides`, measured from
   * `from` (default home).
   */
  applyFilters: (
    activities: Activity[],
    overrides?: Overrides,
    from?: { lat: number; lng: number },
    driving?: DrivingMiles,
  ) => Activity[];
}

/**
 * Shared catalog filter state: the filter values, their setters, and a
 * memoized {@link applyCatalogFilters} bound to the current state.
 */
export function useCatalogFilters(): CatalogFilters {
  const [search, setSearch] = useState(INITIAL_CATALOG_FILTERS.search);
  const [maxDistance, setMaxDistance] = useState<number>(INITIAL_CATALOG_FILTERS.maxDistance);
  const [duration, setDuration] = useState<DurationFilter>(INITIAL_CATALOG_FILTERS.duration);
  const [category, setCategory] = useState<CategoryFilter>(INITIAL_CATALOG_FILTERS.category);
  const [parkType, setParkType] = useState<ParkTypeFilter>(INITIAL_CATALOG_FILTERS.parkType);
  const [dogOnly, setDogOnly] = useState(INITIAL_CATALOG_FILTERS.dogOnly);
  const [completedOnly, setCompletedOnly] = useState(INITIAL_CATALOG_FILTERS.completedOnly);
  const [maxCost, setMaxCost] = useState<CostFilter>(INITIAL_CATALOG_FILTERS.maxCost);
  const [contributors, setContributors] = useState<readonly string[]>(INITIAL_CATALOG_FILTERS.contributors);

  const applyFilters = useMemo(() => {
    const filters: CatalogFilterState = {
      search,
      maxDistance,
      duration,
      category,
      parkType,
      dogOnly,
      completedOnly,
      maxCost,
      contributors,
    };
    return (
      activities: Activity[],
      overrides?: Overrides,
      from?: { lat: number; lng: number },
      driving?: DrivingMiles,
    ) => applyCatalogFilters(activities, filters, overrides, from, driving);
  }, [search, maxDistance, duration, category, parkType, dogOnly, completedOnly, maxCost, contributors]);

  return {
    search,
    maxDistance,
    duration,
    category,
    parkType,
    dogOnly,
    completedOnly,
    maxCost,
    contributors,
    setSearch,
    setMaxDistance,
    setDuration,
    setCategory,
    setParkType,
    setDogOnly,
    setCompletedOnly,
    setMaxCost,
    setContributors,
    applyFilters,
  };
}
