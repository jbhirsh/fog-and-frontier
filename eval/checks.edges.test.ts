// The edges of eval/checks.ts's graders that the other two files leave open:
// each boundary, each half of a compound condition, and the detail a grade
// reports, so a grader that drifts fails here rather than in a scored run.
import { describe, expect, it } from 'vitest';
import { badGateway, badInput, notFound } from '../api/_gqlError.js';
import {
  checkAlltrails,
  checkDiscoverStructural,
  checkGenerateGraceful,
  checkGenerateHappy,
  classifyGeminiError,
  haversineKm,
} from './checks.js';
import type { CheckResult, DiscoverExpect, ResolverOutcome } from './types.js';

const record = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Castle Rock Loop',
  shortDescription: 'short',
  longDescription: 'long',
  category: 'hiking',
  region: 'south-bay',
  city: 'Los Gatos',
  lat: 37.2309,
  lng: -122.0961,
  duration: '1-2 Hours',
  difficulty: 'moderate',
  dogFriendly: false,
  cardLine: 'Sandstone boulders, oak woods, a falls overlook.',
  ...overrides,
});
const grade = (results: CheckResult[], name: string): [string, string] | undefined => {
  const check = results.find((c) => c.name === name);
  return check && [check.status, check.detail];
};
const happy = (
  overrides: Record<string, unknown>,
  expectation: Parameters<typeof checkGenerateHappy>[1],
  name: string,
) => grade(checkGenerateHappy({ activity: record(overrides) }, expectation), name);
const ok = (value: unknown): ResolverOutcome => ({ ok: true, value });
const threw = (error: unknown): ResolverOutcome => ({ ok: false, error });

describe('haversineKm', () => {
  it('measures a degree of longitude on the equator, and a degree north of it', () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.195, 3);
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.195, 3);
    // Off the equator a degree of longitude shrinks with the cosine of the latitude.
    expect(haversineKm({ lat: 60, lng: 0 }, { lat: 60, lng: 1 })).toBeCloseTo(55.597, 2);
    expect(haversineKm({ lat: 10, lng: 20 }, { lat: 12, lng: 23 })).toBeCloseTo(395.82, 2);
  });
});

describe('classifyGeminiError', () => {
  it('reads the code a GraphQL error carries', () => {
    expect(classifyGeminiError(badInput('no title'))).toEqual({
      code: 'BAD_USER_INPUT',
      infra: false,
      message: 'no title',
    });
  });
});

describe('the required fields', () => {
  it('names a missing or null field as missing, not as mistyped', () => {
    expect(happy({ name: undefined }, {}, 'schema:required')).toEqual(['fail', 'name missing']);
    expect(happy({ city: null }, {}, 'schema:required')).toEqual(['fail', 'city missing']);
  });

  it('fails output that is no object at all', () => {
    expect(checkGenerateHappy(null, {})).toEqual([
      {
        name: 'schema:required',
        status: 'fail',
        detail: 'resolver output was not shaped { activity: object }',
      },
    ]);
  });
});

describe('the enum fields', () => {
  it('leaves an absent or null optional field ungraded', () => {
    expect(happy({}, {}, 'schema:enums')).toEqual(['pass', 'all present enum fields legal']);
    expect(happy({ parkType: null, region: undefined }, {}, 'schema:enums')).toEqual([
      'pass',
      'all present enum fields legal',
    ]);
    expect(happy({ region: null }, {}, 'schema:enums')?.[0]).toBe('pass');
  });

  it.each([
    ['category', 'walking'],
    ['parkType', 'federal'],
    ['duration', '3 Hours'],
    ['priceRange', 'cheap'],
  ])('holds %s to its values', (field, value) => {
    expect(
      happy({ [field]: value }, {}, 'schema:enums')?.[1]?.startsWith(
        `${field}="${value}" not in [`,
      ),
    ).toBe(true);
  });
});

describe('the city', () => {
  it('matches however either side is spaced or cased', () => {
    expect(
      happy({ city: ' Los Gatos ' }, { city: ['Campbell', 'los gatos'] }, 'expect:city'),
    ).toEqual(['pass', 'city= Los Gatos ']);
    expect(happy({ city: 'los gatos' }, { city: [' LOS GATOS '] }, 'expect:city')?.[0]).toBe(
      'pass',
    );
  });
});

describe('the coordinates', () => {
  const at = (lat: unknown, lng: unknown, toleranceKm = 200) =>
    happy({ lat, lng }, { geo: { lat: 0, lng: 1, toleranceKm } }, 'expect:geo');

  it('reports the distance to two places', () => {
    expect(at(0, 0)).toEqual(['pass', '111.19 km from expected (≤ 200 km)']);
    expect(at(0, 0, 100)).toEqual(['fail', '111.19 km from expected, exceeds tolerance 100 km']);
  });

  it('passes a place exactly at the tolerance', () => {
    expect(
      happy({ lat: 0, lng: 1 }, { geo: { lat: 0, lng: 1, toleranceKm: 0 } }, 'expect:geo'),
    ).toEqual(['pass', '0 km from expected (≤ 0 km)']);
  });

  it.each([
    ['0', 0, 'lat="0", lng=0'],
    [0, '0', 'lat=0, lng="0"'],
    [Number.NaN, 0, 'lat=NaN, lng=0'],
    [0, Number.POSITIVE_INFINITY, 'lat=0, lng=Infinity'],
  ])('fails lat %s, lng %s as not numbers', (lat, lng, shown) => {
    expect(at(lat, lng)).toEqual(['fail', `lat/lng missing or non-numeric (${shown})`]);
  });
});

describe('a restaurant’s fields', () => {
  it.each([
    [{ cuisine: 'Thai', priceRange: '$$' }, 'pass'],
    [{ cuisine: '  ', priceRange: '$$' }, 'missing: cuisine'],
    [{ cuisine: 7, priceRange: '$$' }, 'missing: cuisine'],
    [{ cuisine: 'Thai', priceRange: '  ' }, 'missing: priceRange'],
    [{ cuisine: 'Thai', priceRange: 2 }, 'missing: priceRange'],
    [{}, 'missing: cuisine, priceRange'],
  ])('grades %o', (fields, want) => {
    const result = happy(fields, { restaurantFields: true }, 'expect:restaurant-fields');
    expect(want === 'pass' ? result?.[0] : result?.[1]).toBe(want);
  });
});

describe('the AllTrails link', () => {
  const trails = { allTrailsTrails: ['us/california/castle-rock-loop', 'us/california/other'] };
  const link = (allTrailsUrl: unknown) =>
    happy({ allTrailsUrl }, trails, 'expect:allTrailsUrl')?.[1];

  it('calls a blank or absent link missing, not a bad URL', () => {
    const missing =
      'allTrailsUrl missing; expected one of [us/california/castle-rock-loop, us/california/other]';
    expect(link('  ')).toBe(missing);
    expect(link(undefined)).toBe(missing);
  });

  it('wants alltrails.com itself, not a host ending in it', () => {
    expect(link('https://fakealltrails.com/trail/us/california/castle-rock-loop')).toMatch(
      /, expected one of/,
    );
    expect(link('https://alltrails.com/trail/us/california/castle-rock-loop')).toBe(
      'allTrailsUrl=https://alltrails.com/trail/us/california/castle-rock-loop',
    );
  });

  it('fails a page that names no trail', () => {
    expect(link('https://www.alltrails.com/explore')).toMatch(/, expected one of/);
  });
});

describe('the park it is part of', () => {
  it('passes a draft of any of the parks itself', () => {
    expect(
      happy(
        { name: 'Sanborn County Park', partOf: undefined },
        { partOf: ['Castle Rock State Park', 'Sanborn County Park'] },
        'expect:partOf',
      ),
    ).toEqual(['pass', 'drafted the park itself, Sanborn County Park']);
  });
});

describe('a graceful rejection', () => {
  const graceful = (allowedErrors: ('BAD_GATEWAY' | 'BAD_USER_INPUT')[]) => ({
    graceful: { allowedErrors, ifReturned: null },
  });

  it('never passes an error with no graceful code, whatever the case allows', () => {
    const anyCode = { graceful: { allowedErrors: ['OTHER'] as never[], ifReturned: null } };
    expect(checkGenerateGraceful(threw(notFound('gone')), anyCode)[0]?.status).toBe('fail');
  });

  it('passes any of the allowed codes', () => {
    expect(
      checkGenerateGraceful(
        threw(badGateway('no such place')),
        graceful(['BAD_USER_INPUT', 'BAD_GATEWAY']),
      )[0],
    ).toEqual({
      name: 'graceful:error',
      status: 'pass',
      detail: 'rejected with BAD_GATEWAY: no such place',
    });
  });
});

describe('the AllTrails lookup', () => {
  const allNull = { graceful: { allNull: true as const } };

  it('fails output that is no object, or a lookup that is none', () => {
    const notShaped = 'resolver output was not shaped { lookup: object }';
    expect(checkAlltrails(ok(null), allNull)[0]?.detail).toBe(notShaped);
    expect(checkAlltrails(ok({ lookup: 'none' }), allNull)[0]?.detail).toBe(notShaped);
  });

  it('allows an absent field as null where the range does', () => {
    const results = checkAlltrails(ok({ lookup: {} }), {
      lookup: { allTrailsRating: { nullable: true } },
    });
    expect(results).toEqual([
      { name: 'alltrails:allTrailsRating', status: 'pass', detail: 'null (allowed)' },
    ]);
  });

  it('fails a number that is not finite', () => {
    const results = checkAlltrails(ok({ lookup: { hikeDistanceMiles: Infinity } }), {
      lookup: { hikeDistanceMiles: {} },
    });
    expect(results[0]?.detail).toBe('expected a number, got Infinity');
  });

  it('passes a value on either bound', () => {
    const range = { lookup: { allTrailsRating: { min: 4, max: 5 } } };
    expect(checkAlltrails(ok({ lookup: { allTrailsRating: 4 } }), range)[0]?.status).toBe('pass');
    expect(checkAlltrails(ok({ lookup: { allTrailsRating: 5 } }), range)[0]?.status).toBe('pass');
  });

  it('passes any graceful code when the allowed list is empty', () => {
    const results = checkAlltrails(threw(badGateway('parse failed')), {
      graceful: { allowedErrors: [] },
    });
    expect(results[0]).toEqual({
      name: 'alltrails:graceful',
      status: 'pass',
      detail: 'rejected gracefully with BAD_GATEWAY: parse failed',
    });
  });
});

describe('discover’s structure', () => {
  const expectAll: DiscoverExpect = {
    structural: { minEvents: 1, maxEvents: 2, minFieldCoverage: 1 },
    datesWithinRange: true,
    dedupe: true,
    judgeEvents: { minPlausibleFraction: 0.8 },
  };
  const now = new Date(2026, 6, 15, 12); // a Wednesday
  const event = (overrides: Record<string, unknown> = {}) => ({
    name: 'Farmers Market',
    startDate: '2026-07-15',
    sourceUrl: 'https://market.example/july',
    ...overrides,
  });
  const check = (events: unknown[], name: string, range: 'week' | 'tomorrow' = 'week') =>
    grade(checkDiscoverStructural({ events }, expectAll, range, now), name);

  it('fails output that is no object', () => {
    expect(checkDiscoverStructural(null, expectAll, 'week', now)[0]?.name).toBe('structural:shape');
  });

  it('passes a count on either bound, and fails one under it', () => {
    expect(check([event()], 'structural:count')).toEqual(['pass', '1 events (expected 1-2)']);
    expect(check([event(), event({ name: 'Jazz' })], 'structural:count')?.[0]).toBe('pass');
    expect(check([], 'structural:count')).toEqual(['fail', '0 events, expected 1-2']);
  });

  it.each(['name', 'startDate', 'sourceUrl'])(
    'counts an event with a blank or no %s as thin',
    (key) => {
      expect(check([event({ [key]: '  ' })], 'structural:field-coverage')).toEqual([
        'fail',
        '0/1 (0%) < 100%',
      ]);
      expect(check([event({ [key]: undefined })], 'structural:field-coverage')?.[0]).toBe('fail');
    },
  );

  it.each(['2026-07-15x', 'x2026-07-15', '0050-07-15', '2026-13-01', '2026-04-31'])(
    'fails the date %s',
    (startDate) => {
      expect(check([event({ startDate })], 'structural:iso-dates')).toEqual([
        'fail',
        `event[0].startDate="${startDate}"`,
      ]);
    },
  );

  it('passes a leap day, and grades nothing of an event with no start', () => {
    expect(check([event({ startDate: '2028-02-29' })], 'structural:iso-dates')?.[0]).toBe('pass');
    expect(check([event({ startDate: undefined })], 'structural:date-window')).toEqual([
      'pass',
      'no events with valid dates to grade',
    ]);
  });

  it('takes tomorrow as one day', () => {
    expect(
      check([event({ startDate: '2026-07-17' })], 'structural:date-window', 'tomorrow'),
    ).toEqual(['pass', 'all 1 dated events overlap 2026-07-16..2026-07-16 (±1d)']);
    expect(
      check([event({ startDate: '2026-07-18' })], 'structural:date-window', 'tomorrow')?.[1],
    ).toBe('1/1 events outside 2026-07-16..2026-07-16 (±1d): 2026-07-18');
  });

  it('passes an event ending the day before the window, and fails one ending earlier', () => {
    expect(
      check(
        [event({ startDate: '2026-07-10', endDate: '2026-07-14' })],
        'structural:date-window',
      )?.[0],
    ).toBe('pass');
    expect(
      check(
        [event({ startDate: '2026-07-10', endDate: '2026-07-13' })],
        'structural:date-window',
      )?.[1],
    ).toBe('1/1 events outside 2026-07-15..2026-07-22 (±1d): 2026-07-10..2026-07-13');
  });

  it('takes an http link as well as https', () => {
    expect(
      check([event({ sourceUrl: 'http://market.example' })], 'structural:source-urls'),
    ).toEqual(['pass', 'all present sourceUrls are http(s)']);
  });

  it('folds names to lower case, so ß and ss stay apart as they do there', () => {
    expect(
      check([event({ name: 'Straße Fest' }), event({ name: 'Strasse Fest' })], 'structural:dedupe'),
    ).toEqual(['pass', 'no duplicate event names']);
  });

  it('skips names with no letters or digits, leaving them to the coverage check', () => {
    expect(check([event({ name: '...' }), event({ name: '!!!' })], 'structural:dedupe')?.[0]).toBe(
      'pass',
    );
  });
});
