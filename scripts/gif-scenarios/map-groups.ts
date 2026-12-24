// The mobile map: main draws every pin, overlapping, tapping opens full detail.
// The branch groups overlaps into counts (#291); taps split them or show a card.
//
//   npm run gif -- scripts/gif-scenarios/map-groups.ts
//
// Production's catalog, signed out.

import type { Page } from '@playwright/test';
import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { PHONE, catalogReady } from './phone.ts';

type Point = { x: number; y: number };

// Middle of the widest matching marker in the clear map: below header,
// above sheet, away from zoom buttons.
async function widest(page: Page, selector: string): Promise<Point | null> {
  return page.evaluate((sel) => {
    let best: { x: number; y: number; w: number } | null = null;
    for (const el of document.querySelectorAll(sel)) {
      // Home's house isn't a place.
      if (el.textContent?.includes('home')) continue;
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      if (y < 140 || y > 600 || x < 30 || x > 330) continue;
      if (!best || r.width > best.w) best = { x, y, w: r.width };
    }
    return best && { x: best.x, y: best.y };
  }, selector);
}

const GROUP = '.pin-group';
const PIN = '.leaflet-marker-icon:not(.pin-group)';

const scenario: Scenario = {
  name: 'map-groups',
  ...PHONE,
  path: '/?view=map',
  async setup(page) {
    await mockApis(page);
  },
  async ready(page, gif) {
    await catalogReady(page, gif);
    await page.locator('.leaflet-marker-icon').nth(5).waitFor();
    await page.waitForTimeout(1500);
  },
  async play(page, gif) {
    await page.waitForTimeout(1500);
    const group = await widest(page, GROUP);
    if (group) {
      await gif.click(page, group, { ms: 800 });
    } else {
      // Main has no groups: zoom in as far, by the + button.
      const zoomIn = page.getByRole('button', { name: 'Zoom in' });
      await gif.click(page, zoomIn, { ms: 800 });
      await page.waitForTimeout(500);
      await gif.click(page, zoomIn, { ms: 300 });
    }
    await page.waitForTimeout(1800);
    const pin = await widest(page, PIN);
    if (pin) await gif.click(page, pin, { ms: 800 });
    await page.waitForTimeout(2200);
  },
};

export default scenario;
