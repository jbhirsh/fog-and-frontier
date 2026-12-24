import { test as base } from '@playwright/test';
import { recordCoverage } from './coverage/record.ts';

// Playwright's `test` plus the coverage recorder (jbhirsh/ci's visual-coverage):
// notes pages and pop-ups shot, nothing without shots.
export const test = base.extend<{ _coverage: undefined }>({
  _coverage: [
    async ({ page }, use, info) => {
      const start = Date.now();
      await use(undefined);
      await recordCoverage(page, info, start, '.', 'tests/visual/shots');
    },
    { auto: true },
  ],
});
export { expect } from '@playwright/test';
