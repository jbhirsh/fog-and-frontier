// Visual screenshots (npm run test:visual, visual.yml) in Desktop Safari and iPhone 17 Pro
// (WebKit). They're written to git-ignored tests/visual/shots/, never compared here;
// jbhirsh/ci compares with main's. Only CI's count (laptop fonts differ). Photos and map
// tiles are stubbed (tests/visual/helpers.ts).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/visual',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // No retries, in CI too: a flaky test is a bug, found and fixed rather
  // than tried again (jbhirsh/ci#58).
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  // CI adds JUnit for jbhirsh/ci's job-summary (visual.yml), naming
  // each test with its project.
  reporter: process.env.CI
    ? [
        ['github'],
        // Logs tests done out of all (ci#435).
        ['./tests/visual/coverage/progress.ts'],
        ['html', { open: 'never' }],
        [
          'junit',
          {
            outputFile: 'test-results/junit.xml',
            includeProjectInTestName: true,
          },
        ],
      ]
    : 'list',
  // Where the screenshots go, for jbhirsh/ci's visual-shots to upload (visual.yml,
  // jbhirsh/ci#64). The names are `{state}-{project}-{platform}`, which visual
  // review's columns pair alike (`visual-review` in .github/ci.json).
  snapshotPathTemplate: '{testDir}/shots/{testFilePath}-snapshots/{arg}{-projectName}{-platform}{ext}',
  expect: {
    // 1% pixel diff absorbs font-aliasing flake; real regressions blow past this.
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      animations: 'disabled',
    },
  },
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    // --mode test sets MODE === 'test', enabling test-only overrides (owner flag, signed-in
    // email). Production's default mode dead-code-eliminates them.
    command: 'npx vite build --mode test && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  // Safari only, as the owner uses (#330): Playwright's Desktop Safari and iPhone 17 Pro
  // (18 Pro's screen). Linux WebKit isn't Apple's build: fonts and safe-area insets differ.
  projects: [
    {
      name: 'desktop',
      testMatch: /(pages|coverage|dialog-title\.desktop)\.spec\.ts/,
      // What exists on a phone alone (a screen's `only: 'mobile'`).
      grepInvert: /@mobile/,
      use: {
        ...devices['Desktop Safari'],
        // A 13 inch MacBook Air's screen (ci#247).
        viewport: { width: 1470, height: 956 },
      },
    },
    {
      name: 'mobile',
      testMatch: /(pages|coverage)\.spec\.ts/,
      use: { ...devices['iPhone 17 Pro'] },
    },
  ],
});
