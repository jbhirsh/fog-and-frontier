import { expect, type Page } from '@playwright/test';
import { test } from '../test.ts';
import { assertNoHorizontalOverflow, mockApis, waitForVisualReady } from '../helpers.ts';

// What the generated shots (coverage.spec.ts, synced from jbhirsh/ci) need
// from this app: its stubs, an owner (so owner-only screens are offered), one
// theme (the app has no dark theme), and the settled state its screens use.
// It stands in for the handwritten curated-filter-sheet and explore-empty shots, which took the same pictures.
export const adapter = {
  test,
  shots: 'tests/visual/shots',
  themes: ['light'],
  prepare: async (page: Page) => {
    await page.addInitScript(() => {
      (window as { __TEST_FORCE_OWNER__?: boolean }).__TEST_FORCE_OWNER__ = true;
    });
    await mockApis(page, { refuseOffsite: true });
  },
  ready: waitForVisualReady,
  shoot: async (page: Page, name: string) => {
    // As the handwritten phone screens do: nothing sticks out past the screen (the desktop switch is 769px).
    if (page.viewportSize()!.width < 769) await assertNoHorizontalOverflow(page);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: false });
  },
};
