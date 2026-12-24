// A park's hikes and stops on a phone. Main has a boxed bar and cramped title.
// The branch has a card stack with count, its section titled by name.
//
//   npm run gif -- scripts/gif-scenarios/park-section.ts
//
// Production's catalog, signed out, scrolled to Baker Beach before recording.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { PHONE, catalogReady } from './phone.ts';

const scenario: Scenario = {
  name: 'park-section',
  ...PHONE,
  async setup(page) {
    await mockApis(page);
  },
  async ready(page, gif) {
    await catalogReady(page, gif);
    // The list pages in on scroll (#102): scroll until the park's bar loads,
    // then place it a third down.
    const bar = page.getByRole('button', { name: /hikes & stops in Baker Beach/ });
    for (let i = 0; i < 60 && (await bar.count()) === 0; i++) {
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(250);
    }
    await bar.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1500);
  },
  async play(page, gif) {
    await page.waitForTimeout(1000);
    await gif.click(page, page.getByRole('button', { name: /hikes & stops in Baker Beach/ }), {
      ms: 800,
    });
    await page.waitForTimeout(1200);
    await gif.scroll(page, 320, 1000);
    await page.waitForTimeout(1600);
  },
};

export default scenario;
