// Example `npm run gif` scenario: opens an activity, presses keys. PRs commit
// their own copy, recorded (pr-gif.yml) and attached (pr-gif-attach.yml). Try:
//
//   npm run gif -- scripts/gif-scenarios/open-activity.ts
//
// Local builds of main and branch read production's catalog. setup stubs what
// it can't answer; owner screens sign in here (signIn, tests/visual/helpers.ts).

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';

const scenario: Scenario = {
  name: 'open-activity',
  path: '/?view=list',
  viewport: { width: 1100, height: 640 },
  // Below the app header.
  clip: { x: 0, y: 80, width: 1100, height: 560 },
  width: 600,
  async setup(page) {
    await mockApis(page);
  },
  async ready(page, gif) {
    await page.locator('[data-activity-id]').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    // Start where the first move will be seen.
    await gif.glide(page, { x: 550, y: 420 }, 0);
  },
  async play(page, gif) {
    await page.waitForTimeout(400);
    await gif.click(page, page.locator('[data-activity-id]').first(), { ms: 700 });
    await page.waitForTimeout(900);
    await gif.scroll(page, 300);
    await page.waitForTimeout(500);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(500);
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
  },
};

export default scenario;
