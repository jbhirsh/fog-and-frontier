import { describe, expect, it } from 'vitest';
import type { TripActivity } from './_trips.js';
import { dateToIso, mapCatalogActivity, mapTripActivity, parseCatalogActivity } from './_gqlMap.js';

/** A stored catalog row with every field `Activity` declares non-null. */
const validRow = {
  name: 'Mt. Tam loop',
  shortDescription: 'A loop',
  category: 'hiking',
  region: 'sf',
  location: { city: 'Mill Valley', coords: { lat: 37.9, lng: -122.6 } },
  duration: 'half-day',
  coverImage: 'https://example.com/a.jpg',
};

function tripActivity(snapshot: unknown): TripActivity {
  return {
    id: 'ta1',
    trip_id: 't1',
    activity_id: 'a1',
    added_by_email: 'a@example.com',
    added_at: 1,
    day_index: null,
    start_time: null,
    display_order: 0,
    snapshot,
  };
}

/** The snapshot a trip activity carries once mapped. */
function snapshotOf(raw: unknown) {
  return mapTripActivity(tripActivity(raw)).snapshot;
}

describe('dateToIso', () => {
  it('passes an absent field through as undefined and a clear as null', () => {
    expect(dateToIso(undefined)).toBeUndefined();
    expect(dateToIso(null)).toBeNull();
  });

  it('turns a Date into its YYYY-MM-DD day', () => {
    expect(dateToIso(new Date('2026-07-04T00:00:00Z'))).toBe('2026-07-04');
  });

  it('passes a string through as it is', () => {
    expect(dateToIso('2026-07-04')).toBe('2026-07-04');
  });

  it('reads anything else as null', () => {
    expect(dateToIso(5)).toBeNull();
    expect(dateToIso({})).toBeNull();
  });
});

describe('mapTripActivity snapshot', () => {
  it('is null for a snapshot that is not an object', () => {
    expect(snapshotOf(null)).toBeNull();
    expect(snapshotOf('a snapshot')).toBeNull();
    expect(snapshotOf(7)).toBeNull();
  });

  it('keeps a finite number and drops NaN, Infinity and strings', () => {
    expect(snapshotOf({ allTrailsRating: 4.5 })?.allTrailsRating).toBe(4.5);
    expect(snapshotOf({ allTrailsRating: Number.NaN })?.allTrailsRating).toBeNull();
    expect(snapshotOf({ hikeDistanceMiles: Infinity })?.hikeDistanceMiles).toBeNull();
    expect(snapshotOf({ hikeElevationFeet: '1200' })?.hikeElevationFeet).toBeNull();
  });

  it('keeps a completedDate only when it is exactly YYYY-MM-DD', () => {
    expect(snapshotOf({ completedDate: '2026-07-04' })?.completedDate).toBe('2026-07-04');
    for (const bad of [
      '2026-07-04T10:00',
      'x2026-07-04',
      '26-07-04',
      '2026-7-04',
      '2026-07-4',
      '2026-aa-04',
      '2026-07-bb',
      'abcd-07-04',
      20260704,
      ['2026-07-04'],
    ]) {
      expect(snapshotOf({ completedDate: bad })?.completedDate, String(bad)).toBeNull();
    }
  });

  it('keeps an enum value only when it is one the schema declares', () => {
    const s = snapshotOf({
      category: 'hiking',
      difficulty: 'easy',
      parkType: 'state',
      costTier: '$$',
    });
    expect(s).toMatchObject({
      category: 'hiking',
      difficulty: 'easy',
      parkType: 'state',
      costTier: '$$',
    });
    expect(snapshotOf({ difficulty: 'extreme', category: 'skydiving' })).toMatchObject({
      difficulty: null,
      category: null,
    });
    expect(snapshotOf({ difficulty: ['easy'] })?.difficulty).toBeNull();
  });

  it('keeps a whole location and drops a partial one', () => {
    const coords = { lat: 1, lng: 2 };
    expect(snapshotOf({ location: { city: 'Bend', coords } })?.location).toEqual({
      city: 'Bend',
      coords,
    });
    for (const bad of [
      null,
      'Bend',
      { coords },
      { city: 'Bend' },
      { city: 'Bend', coords: null },
      { city: 'Bend', coords: { lat: 1 } },
      { city: 'Bend', coords: { lng: 2 } },
    ]) {
      expect(snapshotOf({ location: bad })?.location, JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('mapCatalogActivity', () => {
  it("keeps the activity's own string id, else uses the row's", () => {
    expect(mapCatalogActivity({ id: 'own' }, 'row').id).toBe('own');
    expect(mapCatalogActivity({ id: 5 }, 'row').id).toBe('row');
    expect(mapCatalogActivity({}, 'row').id).toBe('row');
  });

  it('keeps a park that is another activity, as a non-empty string', () => {
    expect(mapCatalogActivity({ parentId: 'park' }, 'row').parentId).toBe('park');
    expect(mapCatalogActivity({ parentId: 'row' }, 'row').parentId).toBeNull();
    expect(mapCatalogActivity({ parentId: '' }, 'row').parentId).toBeNull();
    expect(mapCatalogActivity({ parentId: 5 }, 'row').parentId).toBeNull();
  });
});

describe('parseCatalogActivity', () => {
  it('rejects a row that is not an object', () => {
    for (const raw of [[], [validRow], null, 'row']) {
      expect(parseCatalogActivity(raw, 'r')).toEqual({ ok: false, invalid: ['(not an object)'] });
    }
  });

  it('names each required field a row is missing', () => {
    expect(parseCatalogActivity({ ...validRow, name: 5, location: null }, 'r')).toEqual({
      ok: false,
      invalid: ['name', 'location'],
    });
  });

  it('accepts a whole row, taking the row id when the JSON has none', () => {
    const result = parseCatalogActivity({ ...validRow, parentId: 'park' }, 'r');
    expect(result).toMatchObject({ ok: true, activity: { id: 'r', parentId: 'park' } });
  });
});
