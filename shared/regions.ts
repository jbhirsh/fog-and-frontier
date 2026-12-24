// Where an activity is (#274): an original California area, or an ISO 3166
// subdivision (US-OR, JP-26) or subdivision-less country (HK). Shared by app and
// API, which can't import each other. The ISO list is type-only here, so the
// app loads its 3,600 entries lazily.

import type { ISO_REGIONS } from './isoRegions';

/** California, as the app divides it, each area with its name. */
export const CALIFORNIA_REGIONS = [
  ['sf', 'San Francisco'],
  ['north-bay', 'North Bay'],
  ['east-bay', 'East Bay'],
  ['south-bay', 'South Bay'],
  ['peninsula', 'Peninsula'],
  ['central-coast', 'Central Coast'],
  ['norcal', 'NorCal'],
  ['socal', 'SoCal'],
] as const;

type CaliforniaRegion = (typeof CALIFORNIA_REGIONS)[number][0];
type IsoRegion = (typeof ISO_REGIONS)[number][0];

export type Region = CaliforniaRegion | IsoRegion;

/** Ids saved before #274, which named two states outright, and what each is now. */
export const LEGACY_REGIONS: Readonly<Record<string, Region>> = {
  oregon: 'US-OR',
  washington: 'US-WA',
};
