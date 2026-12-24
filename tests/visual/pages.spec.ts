import { type Page } from '@playwright/test';
import { test, expect } from './test';
import { axeAfterEach } from './axe-check';
import { layoutAfterEach } from './layout-check';
import { motionAfterEach } from './motion-check';
import {
  TRIP_VIEWS,
  dateFieldsMask,
  expectNoOffsiteRequests,
  mockApis,
  settleTripView,
  signIn,
  waitForVisualReady,
  seedPhotos,
  assertNoHorizontalOverflow,
  stubGenerateActivity,
} from './helpers';
import { waitForMapTiles, waitForStill } from '../../scripts/page-waits.ts';

// Visual sweep: each screen at desktop (1470x956) and iPhone 17 Pro (402x681),
// both projects. Add to SCREENS for both, or `only`. One theme. Targets
// wrapping, scaling, dvh, tap targets, stacking and the LocationPicker map.

axeAfterEach(test);
motionAfterEach(test);
layoutAfterEach(test);

const COMPLETED_FIXTURE_ID = 'fixture-completed-scenic';

interface Screen {
  /** the shot's file name, which visual review pairs by across the viewports */
  name: string;
  open: (page: Page, mobile: boolean) => Promise<void>;
  /** set only for a state that exists on one viewport (the Filters sheet is a phone's) */
  only?: 'mobile';
}

// Explore and Add are owner-gated: flip the dev/test-only override before
// the page boots so useOwner() returns isOwner=true under Playwright.
async function asOwner(page: Page) {
  await page.addInitScript(() => {
    (window as { __TEST_FORCE_OWNER__?: boolean }).__TEST_FORCE_OWNER__ = true;
  });
}

// A phone's Add is in its tab bar (#289), a desktop's in the toolbar.
async function openAdd(page: Page, mobile: boolean) {
  await page.goto('/');
  await waitForVisualReady(page);
  const add = mobile
    ? page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Add', exact: true })
    : page.getByRole('button', { name: /Add activity/ });
  await add.click();
}

const SCREENS: Screen[] = [
  {
    name: 'curated',
    open: async (page, mobile) => {
      await page.goto('/');
      await waitForVisualReady(page);
      if (mobile) await assertNoHorizontalOverflow(page);
      // Desktop home is Split (#93); wait for its tiles.
      else await waitForMapTiles(page);
    },
  },
  {
    // The foot of the list: one screen, scrolled to (ci#247).
    name: 'curated-foot',
    open: async (page, mobile) => {
      await page.goto('/');
      await waitForVisualReady(page);
      if (mobile) await assertNoHorizontalOverflow(page);
      else await waitForMapTiles(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    },
  },
  {
    name: 'curated-filters-on',
    open: async (page, mobile) => {
      await page.goto('/?completed=1');
      await waitForVisualReady(page);
      if (mobile) await assertNoHorizontalOverflow(page);
      else await waitForMapTiles(page);
    },
  },
  {
    // The phone map's fixed backdrop and sheet (#96) stitch badly in fullPage;
    // shoot the viewport.
    name: 'map',
    only: 'mobile',
    open: async (page) => {
      await page.goto('/map');
      await waitForVisualReady(page);
      // Leaflet's tiles load and fade in after the page.
      await waitForMapTiles(page);
    },
  },
  {
    // Half without transition (reduced motion, set before load): the frosted
    // sheet kept mid-transition pixels, varying between runs.
    name: 'map-sheet-half',
    only: 'mobile',
    open: async (page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/map');
      await waitForVisualReady(page);
      await page.locator('.leaflet-container').waitFor({ state: 'attached' });
      // Tap the grabber: peek → half. The pins under the sheet must not paint
      // through it (the map wrapper's `isolation: isolate`).
      await page.getByRole('button', { name: /Resize list/ }).click();
      // The map's tiles, behind the sheet.
      await waitForMapTiles(page);
    },
  },
  {
    name: 'activity-detail',
    open: async (page, mobile) => {
      await page.goto('/');
      await waitForVisualReady(page);
      // Open the first card (the long-name fixture). Clicking its button-shaped
      // card opens the ActivityDetail dialog.
      await page
        .locator('button')
        .filter({ hasText: /Deliberately Long Activity Name/ })
        .click();
      await page.getByRole('dialog').waitFor();
      await waitForVisualReady(page);
      // On desktop the Split map behind the dialog loads its tiles late.
      if (!mobile) await waitForMapTiles(page);
    },
  },
  {
    // Permalinks (#86): a link straight to an activity (a restaurant, sharing
    // the one route) opens its detail over the catalog.
    name: 'activity-permalink',
    open: async (page, mobile) => {
      await page.goto('/activity/fixture-short-food');
      await page.getByRole('dialog').waitFor();
      await waitForVisualReady(page);
      if (!mobile) await waitForMapTiles(page);
    },
  },
  {
    name: 'activity-not-found',
    open: async (page, mobile) => {
      await page.goto('/activity/no-such-activity');
      await page.getByRole('dialog', { name: 'Activity not found' }).waitFor();
      await waitForVisualReady(page);
      if (!mobile) await waitForMapTiles(page);
    },
  },
  {
    name: 'activity-detail-photos',
    open: async (page, mobile) => {
      // Your Photos is owner-only (#19): sign in, give the scenic fixture two.
      await signIn(page);
      seedPhotos(page, COMPLETED_FIXTURE_ID, 2);
      // The Adventures page is retired (#5); its list is now the catalog's
      // "Completed only" filter.
      await page.goto('/?completed=1');
      await waitForVisualReady(page);
      await page
        .locator('button')
        .filter({ hasText: /Completed Scenic Drive/ })
        .click();
      await page.getByRole('dialog').waitFor();
      await waitForVisualReady(page);
      // Scroll the photos heading into view so the snapshot frames it, once the
      // photos have loaded.
      await page.getByAltText('Completed Scenic Drive 2').waitFor();
      if (!mobile) await waitForMapTiles(page);
      await page.getByRole('heading', { name: 'Your Photos' }).scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'add-activity-form',
    open: async (page, mobile) => {
      await asOwner(page);
      await openAdd(page, mobile);
      await page.getByRole('dialog', { name: 'Add activity' }).waitFor();
      await waitForVisualReady(page);
      if (!mobile) await waitForMapTiles(page);
    },
  },
  {
    name: 'add-activity-review',
    open: async (page, mobile) => {
      await asOwner(page);
      await stubGenerateActivity(page);
      await openAdd(page, mobile);
      await page.getByRole('dialog', { name: 'Add activity' }).waitFor();
      await page.getByLabel('Title').fill('Test Adventure');
      await page.getByRole('button', { name: /Generate/ }).click();
      // Header changes to "Review & save" once the stub resolves.
      await page.getByRole('heading', { name: 'Review & save' }).waitFor();
      await waitForMapTiles(page);
    },
  },
];

/**
 * Why this handwritten shot exists beside generated ones (jbhirsh/ci#317). The
 * crawl can't reach it (empty, not found), or it needs data or taps ("filled").
 */
function why(name: string) {
  const description = name.includes('empty') ? 'empty' : name.includes('not-found') ? 'error' : 'filled';
  return { type: 'why', description };
}

// After each test in the file: nothing it asked for went outside unanswered.
test.afterEach(({ page }) => expectNoOffsiteRequests(page));

test.describe('visual regression', () => {
  test.beforeEach(async ({ page }) => {
    await mockApis(page, { refuseOffsite: true });
  });

  for (const screen of SCREENS) {
    const shot = async ({ page, isMobile }: { page: Page; isMobile: boolean }) => {
      await screen.open(page, isMobile);
      await expect(page).toHaveScreenshot(`${screen.name}.png`, { fullPage: false });
    };
    // A phone-only state is tagged, and the desktop project leaves out what
    // carries the tag (playwright.config.ts).
    const annotation = why(screen.name);
    if (screen.only === 'mobile') test(screen.name, { tag: '@mobile', annotation }, shot);
    else test(screen.name, { annotation }, shot);
  }
});

// Trips views (#59), signed in as the fixture member.
test.describe('visual regression — trips', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await mockApis(page, { refuseOffsite: true });
  });

  for (const view of TRIP_VIEWS) {
    test(view.name, { annotation: why(view.name) }, async ({ page, isMobile }) => {
      await page.goto(view.path);
      await settleTripView(page, view);
      if (isMobile) await assertNoHorizontalOverflow(page);
      await expect(page).toHaveScreenshot(`${view.name}.png`, {
        fullPage: false,
        mask: dateFieldsMask(page),
      });
    });
  }
});

// On ubuntu-latest, force-clicked markers don't open popups (likely the
// transformed hit target). The `min-h-11` fix shipped in PR #43; defensive
// coverage, tracked as follow-up.
test.describe('visual regression — map popup', () => {
  test.beforeEach(async ({ page }) => {
    await mockApis(page, { refuseOffsite: true });
  });

  test.fixme('map popup', { tag: '@mobile' }, async ({ page }) => {
    await page.goto('/map');
    await waitForVisualReady(page);
    await waitForMapTiles(page);
    // Marker 0 is HOME. Click the first activity, to check "View details" tap
    // size.
    const markers = page.locator('.leaflet-marker-icon');
    // Force-click: leaflet-zoom-animated markers fail actionability checks
    // though clickable.
    await markers.nth(1).click({ force: true });
    await page.locator('.leaflet-popup').waitFor();
    await waitForStill(page);
    await expect(page).toHaveScreenshot('map-popup.png', { fullPage: false });
  });
});
