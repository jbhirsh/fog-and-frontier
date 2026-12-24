// A trip's phone page. Main has large day columns; the branch (#294) a short
// header, Plan / Ideas / Map, day buttons, rows, handle moves.
//
//   npm run gif -- scripts/gif-scenarios/trip-phone.ts
//
// Trips need real sign-in: the stub trip on production's places (live-trip.ts).

import type { Scenario } from '../gif-types.ts';
import { PHONE } from './phone.ts';
import { LIVE_TRIP, tripReady } from './live-trip.ts';

const scenario: Scenario = {
  name: 'trip-phone',
  ...PHONE,
  ...LIVE_TRIP,
  ready: (page, gif) => tripReady(page, gif, { x: 200, y: 600 }),
  async play(page, gif) {
    await page.waitForTimeout(1200);
    const days = page.getByRole('group', { name: 'Day' });
    if (!(await days.isVisible())) {
      // Main: the days run down the page.
      await gif.scroll(page, 700, 1600);
      await page.waitForTimeout(1200);
      await gif.scroll(page, 700, 1600);
      await page.waitForTimeout(1500);
      return;
    }
    await gif.click(page, days.getByRole('button').nth(1), { ms: 700 });
    await page.waitForTimeout(900);
    await gif.click(page, days.getByRole('button').nth(0), { ms: 600 });
    await page.waitForTimeout(700);
    await gif.click(page, page.getByRole('button', { name: /^Move or change/ }).first(), {
      ms: 700,
    });
    await page.waitForTimeout(1400);
    // Its backdrop, above the dialog, puts it away.
    await gif.click(page, { x: 200, y: 110 }, { ms: 600 });
    await page.waitForTimeout(600);
    const show = page.getByRole('group', { name: 'Show' });
    await gif.click(page, show.getByRole('button', { name: /^Ideas/ }), { ms: 700 });
    await page.waitForTimeout(1200);
    await gif.click(page, show.getByRole('button', { name: 'Map' }), { ms: 600 });
    await page.waitForTimeout(1500);
  },
};

export default scenario;
