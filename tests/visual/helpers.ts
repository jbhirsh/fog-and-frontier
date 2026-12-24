import { existsSync, readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import {
  PHOTO_HOST,
  FIXTURE_EMAIL,
  fixturePhoto,
  FIXTURE_TRIP_CREATED_AT,
  fixtureActivities,
  fixtureCompleted,
  fixtureTripMembers,
  fixtureTrips,
  type FixtureTrip,
} from './fixtures';
import type { Activity } from '../../src/data/types';
import { distanceMiles } from '../../src/data/home';
import { osmTileUrl, tileOf } from '../../scripts/osm-tiles.ts';

// Blank 1x1 PNG for outside images besides fixtures and tiles.
const BLANK_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=',
  'base64',
);

// Owner photos (#19) by page: how many each activity has. `seedPhotos` fills
// it, and the mocked `activityPhotos` read serves it, from the fixture
// photos (tests/visual/fixtures.ts).
const photoSeeds = new WeakMap<Page, Record<string, number>>();

// Activity to GraphQL row with __typenames (mirrors src/test/render.tsx's
// toActivityRow); newer fields null.
function toActivityRow(a: Activity) {
  return {
    __typename: 'Activity',
    id: a.id,
    name: a.name,
    shortDescription: a.shortDescription,
    longDescription: a.longDescription ?? null,
    category: a.category,
    region: a.region,
    parkType: a.parkType ?? null,
    location: {
      __typename: 'Location',
      city: a.location.city,
      coords: {
        __typename: 'Coords',
        lat: a.location.coords.lat,
        lng: a.location.coords.lng,
      },
    },
    duration: a.duration,
    durationDetail: a.durationDetail ?? null,
    difficulty: a.difficulty ?? null,
    dogFriendly: a.dogFriendly ?? null,
    coverImage: a.coverImage,
    coverCredit: a.coverCredit ?? null,
    galleryImages: a.galleryImages ?? null,
    allTrailsUrl: a.allTrailsUrl ?? null,
    allTrailsRating: a.allTrailsRating ?? null,
    hikeDistanceMiles: a.hikeDistanceMiles ?? null,
    hikeElevationFeet: a.hikeElevationFeet ?? null,
    cuisine: a.cuisine ?? null,
    priceRange: a.priceRange ?? null,
    costTier: a.costTier ?? null,
    hours: a.hours ?? null,
    reservationUrl: a.reservationUrl ?? null,
    menuUrl: a.menuUrl ?? null,
    sourceUrl: a.sourceUrl ?? null,
    dogRulesUrl: a.dogRulesUrl ?? null,
    cardLine: a.cardLine ?? null,
    cardName: a.cardName ?? null,
    dietary: a.dietary ?? null,
    completed: a.completed ?? null,
    completedDate: a.completedDate ?? null,
    notes: a.notes ?? null,
    contributors: a.contributors ?? null,
  };
}

// GraphQL rows for the fixture trips (#59), with the __typenames the Apollo
// cache needs.
function toTripListRow(t: FixtureTrip) {
  const scheduled = t.activities.filter((a) => a.dayIndex !== null).length;
  return {
    __typename: 'TripListItem',
    id: t.id,
    creatorEmail: FIXTURE_EMAIL,
    title: t.title,
    description: t.description,
    startDate: t.startDate,
    endDate: t.endDate,
    coverImageUrl: null,
    status: t.status,
    createdAt: FIXTURE_TRIP_CREATED_AT,
    markedPastAt: null,
    scheduledCount: scheduled,
    unscheduledCount: t.activities.length - scheduled,
  };
}

export function toTripRow(t: FixtureTrip) {
  return {
    __typename: 'Trip',
    id: t.id,
    creatorEmail: FIXTURE_EMAIL,
    title: t.title,
    description: t.description,
    startDate: t.startDate,
    endDate: t.endDate,
    coverImageUrl: null,
    status: t.status,
    createdAt: FIXTURE_TRIP_CREATED_AT,
    markedPastAt: null,
    activities: t.activities.map((a) => ({
      __typename: 'TripActivity',
      id: a.id,
      tripId: t.id,
      activityId: a.activityId,
      addedByEmail: a.addedByEmail,
      addedAt: FIXTURE_TRIP_CREATED_AT,
      dayIndex: a.dayIndex,
      startTime: a.startTime,
      displayOrder: a.displayOrder,
      snapshot: {
        ...toActivityRow(fixtureActivities[a.activityId]),
        __typename: 'ActivitySnapshot',
      },
    })),
    members: fixtureTripMembers.map((m) => ({ __typename: 'TripMember', ...m })),
    invites: [],
    votes: t.votes.map((v) => ({ __typename: 'TripVote', ...v })),
  };
}

// Signs the page in as the fixture member (dev/test-only flag in
// src/lib/authShim.ts), so the trips pages render their signed-in views.
// The fixture member is also an owner (they can create trips), so the owner
// flag is set too.
export async function signIn(page: Page) {
  await page.addInitScript((email) => {
    const w = window as { __TEST_FORCE_EMAIL__?: string; __TEST_FORCE_OWNER__?: boolean };
    w.__TEST_FORCE_EMAIL__ = email;
    w.__TEST_FORCE_OWNER__ = true;
  }, FIXTURE_EMAIL);
}

// Trip views (#59) for desktop and mobile specs. `ready` text appears only
// after mocked data renders, avoiding loading snapshots.
export const TRIP_VIEWS = [
  { name: 'trips-list', path: '/trips', ready: 'Spring Getaway' },
  { name: 'trips-new', path: '/trips/new', ready: 'Open voting first' },
  // A trip opens on its plan, the map behind its Map tab (#294).
  { name: 'trip-planning', path: '/trips/fixture-trip-planning', ready: 'Coast Weekend' },
  { name: 'trip-voting', path: '/trips/fixture-trip-voting', ready: 'Spring Getaway' },
] as const;

export async function settleTripView(page: Page, view: { ready: string }) {
  await expect(page.getByText(view.ready).first()).toBeVisible();
  await waitForVisualReady(page);
}

/**
 * Date/time fields for a shot's `mask`: WebKit shows the real clock's date in
 * empty ones, which page.clock can't fake. Size and place are still checked.
 */
export function dateFieldsMask(page: Page) {
  return [page.locator('input[type="date"], input[type="time"], input[type="datetime-local"]')];
}

// The map tiles the fixtures' maps show (#338): OpenStreetMap's, at
// tests/visual/tiles/z/x/y.png (its README says where they come from).
const TILES = new URL('./tiles/', import.meta.url);

/**
 * Stubs all requests. `refuseOffsite` (visual specs) aborts unstubbed outside
 * requests; otherwise they pass, as GIFs and screenshots need (One Tap script).
 */
export async function mockApis(page: Page, { refuseOffsite = false } = {}) {
  // Pin location to "declined" so distances read "from San Jose" (#66).
  await page.addInitScript(() => {
    localStorage.setItem('fogandfrontier.location.v1', 'denied');
  });
  // One GraphQL endpoint: route by operationName.
  await page.route('**/api/graphql', async (route) => {
    const body = route.request().postDataJSON() as {
      operationName?: string;
      variables?: { lat?: number; lng?: number; id?: string; activityId?: string };
    } | null;
    const op = body?.operationName;
    let data: Record<string, unknown> = {};
    switch (op) {
      case 'Activities':
        data = {
          activities: Object.values(fixtureActivities).map(toActivityRow),
        };
        break;
      case 'Completed':
        data = {
          completed: Object.entries(fixtureCompleted).map(([id, completed]) => ({
            __typename: 'CompletedEntry',
            id,
            completed,
          })),
        };
        break;
      case 'ActivityReviews':
        // No fixture reviews: the section is owner-only until one exists, so
        // the default (non-owner) screenshots stay unchanged (#184).
        data = { activityReviews: [] };
        break;
      case 'ActivityPhotos': {
        const activityId = body?.variables?.activityId ?? '';
        const count = photoSeeds.get(page)?.[activityId] ?? 0;
        data = {
          activityPhotos: Array.from({ length: count }, (_, i) => ({
            __typename: 'ActivityPhoto',
            id: `${activityId}-photo-${i + 1}`,
            activityId,
            url: fixturePhoto(`owner${(i % 2) + 1}.webp`),
            createdAt: '2026-10-01T00:00:00.000Z',
          })),
        };
        break;
      }
      case 'TripsList':
        data = { trips: Object.values(fixtureTrips).map(toTripListRow) };
        break;
      case 'TripDetail': {
        const trip = fixtureTrips[body?.variables?.id ?? ''];
        data = { trip: trip ? toTripRow(trip) : null };
        break;
      }
      case 'UsersList':
        data = { users: [] };
        break;
      case 'PendingSuggestions':
        // No suggestions waiting (#73): the owners' review queue renders
        // nothing, so the owner screenshots stay unchanged.
        data = { pendingSuggestions: [] };
        break;
      case 'DrivingMiles': {
        // Road miles (#66) as 1.3x straight line, so snapshots show loaded
        // state.
        const from = { lat: body?.variables?.lat ?? 0, lng: body?.variables?.lng ?? 0 };
        data = {
          drivingMiles: Object.values(fixtureActivities).map((a) => ({
            __typename: 'DrivingDistance',
            id: a.id,
            miles: Math.round(distanceMiles(from, a.location.coords) * 13) / 10,
          })),
        };
        break;
      }
      case 'Discover':
        data = {
          discover: {
            __typename: 'DiscoverResult',
            range: 'weekend',
            events: [],
            sources: [],
          },
        };
        break;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    });
  });
  // Fixture photos and tiles are local; other images a 1x1 PNG. refuseOffsite
  // refuses and notes the rest (and missing tiles) for expectNoOffsiteRequests.
  // PR GIFs layer live-site.ts routes over this stub.
  const offsite: string[] = [];
  if (refuseOffsite) offsiteRequests.set(page, offsite);
  await page.route(/^https?:\/\/(?!localhost)/i, async (route) => {
    const url = new URL(route.request().url());
    const tile = tileOf(url.href);
    if (tile) {
      const file = new URL(`${tile}.png`, TILES);
      if (existsSync(file)) {
        await route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(file) });
        return;
      }
      if (refuseOffsite) {
        offsite.push(
          `${url.href}: map tile ${tile} isn't in tests/visual/tiles. Save ${osmTileUrl(tile)} as tests/visual/tiles/${tile}.png and commit it with the change (tests/visual/tiles/README.md)`,
        );
        await route.abort();
        return;
      }
    }
    if (url.hostname === PHOTO_HOST) {
      const file = new URL(`./photos/${url.pathname.slice(1)}`, import.meta.url);
      const known = /^\/[a-z0-9]+\.webp$/.test(url.pathname) && existsSync(file);
      await (known
        ? route.fulfill({ status: 200, contentType: 'image/webp', body: readFileSync(file) })
        : route.fulfill({ status: 404 }));
      return;
    }
    if (/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(url.pathname)) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: BLANK_PNG_BYTES,
      });
      return;
    }
    if (!refuseOffsite) {
      await route.continue();
      return;
    }
    offsite.push(url.href);
    await route.abort();
  });
}

// The outside requests mockApis refused, by page.
const offsiteRequests = new WeakMap<Page, readonly string[]>();

/**
 * Fails on unstubbed outside requests or uncommitted tiles, or without
 * mockApis' refuseOffsite: true.
 */
export function expectNoOffsiteRequests(page: Page) {
  const refused = offsiteRequests.get(page);
  expect(refused, 'mockApis(page, { refuseOffsite: true }) before the test').toBeDefined();
  expect(refused, 'outside requests the stub refused').toEqual([]);
}

/**
 * Waits for fonts and visible photos, scrolling through so lazy covers load
 * (without changing `loading`). Failed photos fail the test, not blank.
 */
export async function waitForVisualReady(page: Page) {
  const broken = await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)));
    // Lazy photos scrolled into view, including ones the scroll mounts.
    const seen = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) seen.add(entry.target);
    });
    const observe = () => {
      for (const img of document.images) observer.observe(img);
    };
    const top = scrollY;
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) {
      scrollTo(0, y);
      observe();
      await frame();
      await frame();
    }
    scrollTo(0, top);
    observe();
    await frame();
    await frame();
    observer.disconnect();
    const due = [...document.images].filter((img) => img.loading !== 'lazy' || seen.has(img));
    await Promise.all(due.map((img) => img.decode().catch(() => undefined)));
    await Promise.all(
      ['Inter Variable', 'Hanken Grotesk Variable'].map((face) => document.fonts.load(`16px "${face}"`)),
    );
    await document.fonts.ready;
    return due.filter((img) => img.naturalWidth === 0).map((img) => img.currentSrc || img.src);
  });
  expect(broken, "photos that didn't load").toEqual([]);
}

// Gives an activity owner photos (#19), served by mockApis' `activityPhotos`.
// Owner-only, so pair it with signIn.
export function seedPhotos(page: Page, activityId: string, count = 2) {
  photoSeeds.set(page, { ...photoSeeds.get(page), [activityId]: count });
}

// Fails on horizontal overflow, catching sideways page scroll at 402px.
export async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, 'no element should extend past viewport width').toBe(innerWidth);
}

// Deterministic `generateActivity` stub: stable copy and pin. A full
// `GeneratedActivity` row (unused fields null) with __typenames.
const STUB_GENERATED = {
  __typename: 'GeneratedActivity' as const,
  name: 'Test Generated Adventure',
  shortDescription: 'A deterministic stub for the review step screenshot.',
  longDescription:
    'A longer description used to populate the review form. This is fixture text — nothing about it depends on the network.',
  category: 'hiking' as const,
  region: 'peninsula' as const,
  parkType: null,
  city: 'Half Moon Bay',
  lat: 37.4636,
  lng: -122.4286,
  duration: 'Half Day' as const,
  durationDetail: '3-4 hours',
  difficulty: 'moderate' as const,
  dogFriendly: true,
  hikeDistanceMiles: 4.2,
  hikeElevationFeet: 850,
  cuisine: null,
  priceRange: null,
  costTier: null,
  hours: null,
  reservationUrl: null,
  menuUrl: null,
  dietary: null,
  allTrailsUrl: null,
  notes: 'Stubbed notes for visual fixture.',
  coverImage: fixturePhoto('generated.webp'),
  coverCredit: null,
};

// Answers `GenerateActivity` with the stub, others fall back to mockApis'
// route. Call after mockApis.
export async function stubGenerateActivity(page: Page) {
  await page.route('**/api/graphql', async (route) => {
    const op = (route.request().postDataJSON() as { operationName?: string } | null)?.operationName;
    if (op !== 'GenerateActivity') {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          generateActivity: {
            __typename: 'GenerateActivityPayload',
            activity: STUB_GENERATED,
          },
        },
      }),
    });
  });
}
