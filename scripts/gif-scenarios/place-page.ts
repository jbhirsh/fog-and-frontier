// A place's phone page: main has tall photo and one fact per line. The branch
// (#293) has Back/Share, one facts line, Directions, rows. Scrolls to Nearby
// and back.
//
//   npm run gif -- scripts/gif-scenarios/place-page.ts
//
// Production's catalog, signed out.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { PHONE } from './phone.ts';

const scenario: Scenario = {
  name: 'place-page',
  ...PHONE,
  // Dog friendly, rated, free, in a park, with places near it.
  path: '/activity/blue-heron-strawberry-hill',
  async setup(page) {
    await mockApis(page);
  },
  async ready(page, gif) {
    await page.getByRole('dialog', { name: 'Blue Heron Lake and Strawberry Hill Loop' }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    await gif.glide(page, { x: 200, y: 600 }, 0);
  },
  async play(page, gif) {
    await page.waitForTimeout(1500);
    await gif.scroll(page, 1100, 2200);
    await page.waitForTimeout(2000);
    await gif.scroll(page, -1100, 1800);
    await page.waitForTimeout(1000);
  },
};

export default scenario;
