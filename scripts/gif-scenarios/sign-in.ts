// Signing in on a phone (#317): card, failing passkey error, close. The GIF build
// (gif.build.env, .github/ci.json) sets VERCEL_ENV=production to show sign-in and
// VITE_APPLE_CLIENT_ID for Apple; setup calls withPasskeys.
//
//   npm run gif -- scripts/gif-scenarios/sign-in.ts
//
// Production's catalog, signed out. Passkey options are refused here, so the
// error always shows.

import { mockApis } from '../../tests/visual/helpers';
import type { Scenario } from '../gif-types.ts';
import { withPasskeys } from '../gif-passkeys.ts';
import { PHONE, catalogReady } from './phone.ts';

const scenario: Scenario = {
  name: 'sign-in',
  ...PHONE,
  async setup(page) {
    await mockApis(page);
    await withPasskeys(page);
    await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
    await page.route('**/api/auth/passkey/**', (route) =>
      route.fulfill({ status: 400, json: { message: 'No passkey' } }),
    );
  },
  ready: catalogReady,
  async play(page, gif) {
    await page.waitForTimeout(600);
    await gif.click(page, page.getByRole('button', { name: 'Sign in', exact: true }), { ms: 700 });
    await page.waitForTimeout(1400);
    const card = page.getByRole('dialog', { name: 'Sign in' });
    await gif.glide(page, card.getByRole('button', { name: 'Continue with Apple' }), 600);
    await page.waitForTimeout(500);
    await gif.glide(page, card.getByRole('button', { name: 'Continue with Google' }), 500);
    await page.waitForTimeout(500);
    await gif.click(page, card.getByRole('button', { name: /Sign in with a passkey/ }), {
      ms: 600,
    });
    await card.getByRole('alert').waitFor();
    await page.waitForTimeout(1800);
    await gif.click(page, card.getByRole('button', { name: 'Close' }), { ms: 700 });
    await page.waitForTimeout(1000);
  },
};

export default scenario;
