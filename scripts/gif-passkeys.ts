// Passkey buttons for sign-in card and account menu in GIFs. Beside
// gif-setup.ts, not in gif-scenarios/. jbhirsh/ci's gif tool treats every module
// there as a scenario. So changing a helper would record it and fail.
import type { Page } from '@playwright/test';

/**
 * Adds PublicKeyCredential if missing, so passkeysSupported()
 * (src/lib/passkeys.ts) shows passkey buttons while recording. No passkey
 * runs: scenarios stub the auth routes.
 */
export async function withPasskeys(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (typeof window.PublicKeyCredential !== 'function') {
      Object.defineProperty(window, 'PublicKeyCredential', {
        value: class PublicKeyCredential {},
        configurable: true,
      });
    }
  });
}
