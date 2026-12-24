import { test, expect } from './test';
import { expectNoOffsiteRequests, mockApis, stubGenerateActivity, waitForVisualReady } from './helpers';

// Desktop only: a hit test, not a screenshot, so outside pages.spec.ts.

// After each test in the file: nothing it asked for went outside unanswered.
test.afterEach(({ page }) => expectNoOffsiteRequests(page));

test.describe('add activity dialog — desktop', () => {
  test.beforeEach(async ({ page }) => {
    await mockApis(page, { refuseOffsite: true });
  });

  // The sticky Add title must cover the scrolled map (Leaflet once painted over
  // it). Hit-test its bottom edge. Tiles ignore hits and hide until loaded, so
  // make them hittable and await one.
  test('add activity — the map scrolls under the dialog title', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 560 });
    await page.addInitScript(() => {
      (window as { __TEST_FORCE_OWNER__?: boolean }).__TEST_FORCE_OWNER__ = true;
    });
    await stubGenerateActivity(page);
    await page.goto('/');
    await waitForVisualReady(page);
    await page.getByRole('button', { name: /Add activity/ }).click();
    await page.getByLabel('Title').fill('Test Adventure');
    await page.getByRole('button', { name: /Generate/ }).click();
    await page.getByRole('heading', { name: 'Review & save' }).waitFor();
    const dialog = page.getByRole('dialog', { name: 'Add activity' });
    await dialog.locator('.leaflet-tile-loaded').first().waitFor();
    const result = await dialog.evaluate((d) => {
      const title = d.querySelector('h2')!.parentElement!;
      const map = d.querySelector('.leaflet-container')!;
      const bar = title.getBoundingClientRect();
      d.scrollTop += map.getBoundingClientRect().top - (bar.top + bar.height / 2);
      const style = document.createElement('style');
      style.textContent = '.leaflet-container, .leaflet-container * { pointer-events: auto !important; }';
      document.head.append(style);
      const r = title.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.bottom - 6;
      const hit = document.elementFromPoint(x, y);
      title.style.visibility = 'hidden';
      const under = document.elementFromPoint(x, y);
      title.style.visibility = '';
      return {
        mapLayerUnder: !!under?.closest('.leaflet-tile, .leaflet-marker-icon, .leaflet-control'),
        titleOnTop: title.contains(hit),
      };
    });
    expect(result).toEqual({ mapLayerUnder: true, titleOnTop: true });
  });
});
