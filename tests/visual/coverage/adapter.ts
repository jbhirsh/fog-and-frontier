import { expect, type Page } from '@playwright/test';
import { test } from '../test.ts';
import { assertNoHorizontalOverflow, mockApis, waitForVisualReady } from '../helpers.ts';

// The app's inputs for generated shots (coverage.spec.ts, jbhirsh/ci): stubs, owner, one theme, settled state.
// Replaces handwritten filter-sheet and explore-empty shots.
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
