// Google's sign-in button (#319): signed in to Google, it drew, then swapped for a
// personalized one, a flash. The card now draws its own. Record as production, with a stand-in
// One Tap client:
//
//   VITE_GOOGLE_ONE_TAP_CLIENT_ID=123-test.apps.googleusercontent.com \
//     npm run gif -- scripts/gif-scenarios/sign-in-google.ts
//
// Production's catalog, signed out.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { PHONE, catalogReady } from './phone.ts';

const scenario: Scenario = {
  name: 'sign-in-google',
  ...PHONE,
  async setup(page) {
    await mockApis(page);
    await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
  },
  ready: catalogReady,
  async play(page, gif) {
    await page.waitForTimeout(500);
    for (let time = 0; time < 2; time += 1) {
      await gif.click(page, page.getByRole('button', { name: 'Sign in', exact: true }), {
        ms: 600,
      });
      await page.waitForTimeout(2200);
      const card = page.getByRole('dialog', { name: 'Sign in' });
      await gif.click(page, card.getByRole('button', { name: 'Close' }), { ms: 600 });
      await page.waitForTimeout(900);
    }
  },
};

export default scenario;
