// Swiping between places on a phone. Main slides in only photo and name, filling
// later; the branch slides the whole page.
//
//   npm run gif -- scripts/gif-scenarios/swipe-step.ts
//
// Production's catalog, signed out. Detail steps on touch, so use gif.swipe
// (finger), not drag's mouse.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { PHONE, catalogReady } from './phone.ts';

const scenario: Scenario = {
  name: 'swipe-step',
  ...PHONE,
  async setup(page) {
    await mockApis(page);
  },
  ready: catalogReady,
  async play(page, gif) {
    await page.waitForTimeout(600);
    await gif.click(page, page.locator('[data-activity-id] button').first(), { ms: 600 });
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(1500);
    for (let i = 0; i < 2; i++) {
      await gif.swipe(page, { x: 330, y: 560 }, { x: 70, y: 560 }, 320);
      await page.waitForTimeout(1600);
    }
  },
};

export default scenario;
