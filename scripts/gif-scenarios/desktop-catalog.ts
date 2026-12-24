// The catalog on a laptop: main has tagged cards, filter pills and a wide
// dialog. The branch the phone's design, widened. Opens filters, picks
// hikes, then a place.
//
//   npm run gif -- scripts/gif-scenarios/desktop-catalog.ts
//
// Production's catalog, signed out, in List.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { DESKTOP } from './desktop.ts';
import { catalogReady } from './phone.ts';

const scenario: Scenario = {
  name: 'desktop-catalog',
  ...DESKTOP,
  path: '/?view=list',
  async setup(page) {
    await mockApis(page);
  },
  async ready(page, gif) {
    await catalogReady(page, gif);
    await page.waitForTimeout(1200);
    await gif.glide(page, { x: 640, y: 420 }, 0);
  },
  async play(page, gif) {
    await page.waitForTimeout(1500);
    const filters = page.getByRole('button', { name: /^Filters/ });
    if (await filters.isVisible()) {
      await gif.click(page, filters, { ms: 700 });
      await page.waitForTimeout(1000);
      const sheet = page.getByRole('dialog', { name: 'Filters' });
      await gif.click(page, sheet.getByRole('group', { name: 'What' }).getByRole('button', { name: 'Hikes' }), {
        ms: 700,
      });
      await page.waitForTimeout(700);
      await gif.click(page, sheet.getByRole('button', { name: /^Show \d+ place/ }), { ms: 700 });
    } else {
      // Main: the category pill.
      await page.getByRole('combobox', { name: 'Category' }).selectOption('hiking');
    }
    await page.waitForTimeout(1500);
    await gif.click(page, page.locator('[data-activity-id] button').first(), { ms: 800 });
    await page.waitForTimeout(1500);
    await gif.scroll(page, 500, 1400);
    await page.waitForTimeout(1500);
  },
};

export default scenario;
