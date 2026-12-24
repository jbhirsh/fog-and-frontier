// Dragging trip places on a phone (#294), signed in: a handle moves a place later,
// then onto the next day. On main it only opens a menu.
//
//   npm run gif -- scripts/gif-scenarios/trip-drag.ts
//
// Stub trip on production places (live-trip.ts). Saves are answered on a copy
// the reload reads.

import type { Page } from '@playwright/test';
import type { Scenario } from '../gif-types.ts';
import { fixtureTrips } from '../../tests/visual/fixtures';
import { PHONE } from './phone.ts';
import { LIVE_TRIP, tripReady } from './live-trip.ts';

const TRIP = fixtureTrips['fixture-trip-planning'];
const PLACES = structuredClone(TRIP.activities);

/** SetStartTimes and AssignSlot, written into the stub's trip. */
async function answerSaves(page: Page): Promise<void> {
  // Each recording starts from the stub's own places.
  TRIP.activities = structuredClone(PLACES);
  await page.route('**/api/graphql', (route) => {
    const body = route.request().postDataJSON() as {
      operationName?: string;
      variables?: { input?: Record<string, unknown> };
    } | null;
    const input = body?.variables?.input ?? {};
    const place = (id: unknown) => TRIP.activities.find((a) => a.id === id);
    if (body?.operationName === 'SetStartTimes') {
      const times = input.times as { taId: string; startTime: string }[];
      for (const t of times) {
        const a = place(t.taId);
        if (a) a.startTime = t.startTime;
      }
      return route.fulfill({
        json: { data: { setStartTimes: { tripActivities: times.map((t) => ({ id: t.taId })) } } },
      });
    }
    if (body?.operationName === 'AssignSlot') {
      const a = place(input.taId);
      if (a) {
        a.dayIndex = input.dayIndex as number | null;
        a.startTime = input.startTime as string | null;
      }
      return route.fulfill({
        json: { data: { assignSlot: { tripActivity: { id: input.taId } } } },
      });
    }
    return route.fallback();
  });
}

const scenario: Scenario = {
  name: 'trip-drag',
  ...PHONE,
  ...LIVE_TRIP,
  async setup(page) {
    await LIVE_TRIP.setup(page);
    await answerSaves(page);
  },
  ready: (page, gif) => tripReady(page, gif, { x: 200, y: 600 }),
  async play(page, gif) {
    await page.waitForTimeout(1000);
    const rows = page.getByRole('list').filter({ has: page.getByText(/^Add a place to/) });
    const handles = page.getByRole('button', { name: /^Move or change/ });
    const days = page.getByRole('group', { name: 'Day' });
    // The first place, down past the next one.
    const second = await rows.getByRole('listitem').nth(1).boundingBox();
    const handle = await handles.nth(0).boundingBox();
    if (!second || !handle) throw new Error('pr-gif: the day has fewer than two places');
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await gif.drag(page, { x, y }, { x, y: y + second.height + 12 }, 1200);
    await page.waitForTimeout(1600);
    // Then the first again, onto the next day's button.
    await gif.drag(page, handles.nth(0), days.getByRole('button').nth(1), 1400);
    await page.waitForTimeout(2000);
  },
};

export default scenario;
