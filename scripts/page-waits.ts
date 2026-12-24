// Playwright condition waits shared by visual tests, README screenshots and GIF
// scenarios. They return at the named state, never a guessed duration (jbhirsh/ci#58),
// failing at Playwright's limit. In-page checks are exported functions, for DOM tests.
import type { Page } from '@playwright/test';

/**
 * In page: whether every Leaflet tile loaded or failed, and faded in (scripted,
 * 200 ms, ignoring `animations: 'disabled'`). Failed counts done, so the caller's
 * check names it.
 */
export function mapTilesShown(): boolean {
  const tiles = [...document.querySelectorAll<HTMLImageElement>('img.leaflet-tile')];
  return tiles.length > 0 && tiles.every((tile) => tile.complete && getComputedStyle(tile).opacity === '1');
}

/**
 * In the page: whether no CSS animation or transition is still running. One
 * that never ends (a spinner) isn't waited for. Motion driven by script, such
 * as Leaflet's pans, isn't seen.
 */
export function nothingMoving(): boolean {
  return document
    .getAnimations()
    .every(
      (animation) =>
        animation.playState !== 'running' || animation.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY,
    );
}

/** Waits until the page's Leaflet map shows every tile it asked for. */
export async function waitForMapTiles(page: Pick<Page, 'waitForFunction'>): Promise<void> {
  await page.waitForFunction(mapTilesShown);
}

/** Waits until nothing on the page moves, as once a sheet has risen or a dialog opened. */
export async function waitForStill(page: Pick<Page, 'waitForFunction'>): Promise<void> {
  await page.waitForFunction(nothingMoving);
}
