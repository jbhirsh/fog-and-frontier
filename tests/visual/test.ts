import { test as base } from '@playwright/test';
import { recordCoverage } from './coverage/record.ts';

// The visual specs' `test`: plain Playwright's, plus the coverage check's
// recorder, which notes after each test which page and pop-ups its shots are
// of (jbhirsh/ci's visual-coverage). It writes nothing for a test without a shot.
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
