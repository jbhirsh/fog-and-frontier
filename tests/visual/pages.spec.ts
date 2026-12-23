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

// The visual sweep: every screen below is shot on a desktop (1470x956) and
// on an iPhone 17 Pro (402x681 under Safari's bars), the `desktop` and
// `mobile` projects of playwright.config.ts both running this one file. A
// new page or state goes in SCREENS and is on both viewports with nothing
// else to write; one that exists on a viewport alone says `only`. (The app
// has no dark theme, so every screen is shot once.) Each snapshot targets a
// regression risk: filter wrapping, hero scaling, the dvh fix, dialog touch
// targets, form stacking, the LocationPicker map.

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
      // On desktop the home view defaults to Split (#93), which mounts a Leaflet
      // map alongside the list, whose tiles load and fade in after the page.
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
    // The phone's map is a position:fixed full-screen backdrop with a fixed
    // list sheet over it (#96), which fullPage stitching renders unreliably;
    // the viewport is exactly what the user sees.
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
    // Straight to half, without the 0.3s height transition (BottomSheet skips
    // it under reduced motion): the sheet is frosted (backdrop-blur), and the
    // browser kept its contents as last drawn mid-transition, a pixel apart
    // from run to run. Reduced motion is set before the page loads, so the
    // sheet reads it as it mounts.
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
      // Your Photos is owner-only (#19): sign in as the owner, and give the
      // completed-scenic fixture two photos so the section has thumbnails.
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
 * Why a handwritten shot exists beside the generated ones (the visual
 * coverage check, jbhirsh/ci#317): the crawl shoots every route and pop-up it
 * can open, so a shot here is a state it can't reach, which its name says
 * (empty, not found), or else one that needs data or a run of taps first
 * ("filled").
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

// Leaflet marker click doesn't trigger the popup under Playwright on
// ubuntu-latest — the marker is found and force-clickable, but Leaflet
// doesn't open the popup (likely the marker's transform-positioned hit
// target lands outside the click coordinate after force-click bypass).
// The underlying `min-h-11` tap-area fix shipped in PR #43; coverage here
// is defensive. Tracked as follow-up.
test.describe('visual regression — map popup', () => {
  test.beforeEach(async ({ page }) => {
    await mockApis(page, { refuseOffsite: true });
  });

  test.fixme('map popup', { tag: '@mobile' }, async ({ page }) => {
    await page.goto('/map');
    await waitForVisualReady(page);
    await waitForMapTiles(page);
    // Marker order: 0 = HOME, 1+ = activities. Click the first activity marker
    // so the popup has a "View details" link that we want to verify tap-target
    // sizing for.
    const markers = page.locator('.leaflet-marker-icon');
    // Force-click — Leaflet markers carry the leaflet-zoom-animated class
    // during pan/zoom and Playwright's actionability check fails them as
    // "non-actionable" even though they're clickable HTML buttons.
    await markers.nth(1).click({ force: true });
    await page.locator('.leaflet-popup').waitFor();
    await waitForStill(page);
    await expect(page).toHaveScreenshot('map-popup.png', { fullPage: false });
  });
});
