// A trip's "•••" menu on a phone (#287): main wraps badge, Edit, ••• and opens
// off-screen; the branch keeps them right.
//
//   npm run gif -- scripts/gif-scenarios/trip-menu.ts
//
// The visual tests' voting trip: production's need signed-in members, impossible
// locally.

import { mockApis, signIn } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';

const scenario: Scenario = {
  name: 'trip-menu',
  path: '/trips/fixture-trip-voting',
  viewport: { width: 390, height: 844 },
  clip: { x: 0, y: 0, width: 390, height: 844 },
  width: 390,
  async setup(page) {
    await mockApis(page);
    await signIn(page);
  },
  async ready(page, gif) {
    await page.getByRole('heading', { name: 'Spring Getaway' }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await gif.glide(page, { x: 200, y: 520 }, 0);
  },
  async play(page, gif) {
    await page.waitForTimeout(600);
    // Named by its icon on main, by its label on the branch.
    await gif.click(page, page.getByRole('button', { name: /more_horiz|More trip actions/ }), {
      ms: 700,
    });
    await page.waitForTimeout(2500);
  },
};

export default scenario;
