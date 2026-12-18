// The reduced-motion check in real WebKit (ci#317, step 7). jbhirsh/ci's sync puts this one file
// into each web app's test folder beside axe-check.ts (sync/manifest.json): edit it here, never
// there. On the page a visual test ends on it turns on the `prefers-reduced-motion: reduce`
// setting, as a person who asks their phone for less motion has, and fails the test when anything
// on the page is still moving (WCAG 2.3.3, and the platform's own setting).
//
//   import { test } from './fixtures';
//   import { motionAfterEach } from './motion-check';
//   motionAfterEach(test);
//
// Moving is an animation the browser is playing on an element a person can see: a CSS animation
// or transition, or one a script started (Element.animate), that loops for ever or runs longer
// than a frame. An app that honors the setting ends its animations at once (the usual rule gives
// them a 0.01ms duration and one turn), so none is left to find. One that must move for a reason
// (a spinner that is the only sign of work) is one element with a reason, marked in the app's code
// with `data-motion-ok="why"` after the owner approved that element; it is never a rule switched
// off. Only what the browser reports is seen: a script that moves things by hand, frame by
// frame, is not.
//
// The scan runs in afterEach, after the test's screenshot, so a failing check never stops the
// shots the visual run uploads. The page logic is text, as axe-check.ts's is: a function sent into
// a page would be run through coverage and mutation instrumentation the page does not have.

import type { Page } from '@playwright/test';

/** One thing still moving, in words a person can act on. */
export type MotionProblem = { what: string; where: string };

/**
 * Every animation the browser is playing that a person can see, as a name and a place. Run in the
 * page, after the setting is on (reading the animations makes the browser restyle first, so a rule
 * that ends them has taken effect by then).
 */
const MOVING = `(() => {
  const describe = (e) => {
    const t = e.tagName.toLowerCase();
    const id = e.id ? '#' + e.id : '';
    const name = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30);
    const cls = typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/)[0] : '';
    return t + id + (id ? '' : cls) + (name ? ' "' + name + '"' : '');
  };
  const seen = new Set();
  const found = [];
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running' && a.playState !== 'pending') continue;
    const timing = a.effect?.getComputedTiming();
    const target = a.effect?.target;
    if (!timing || !(target instanceof Element) || !target.isConnected) continue;
    // a frame is the shortest a person could see; an animation the setting cut to a blink has ended by then
    if (timing.iterations !== Infinity && timing.endTime <= 1) continue;
    const box = target.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || getComputedStyle(target).visibility === 'hidden') continue;
    if (target.closest('[data-motion-ok]:not([data-motion-ok=""])')) continue;
    const kind = a.animationName ? 'animation "' + a.animationName + '"' : a.transitionProperty ? 'transition of ' + a.transitionProperty : 'a scripted animation';
    const key = describe(target) + kind;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ what: 'still moves with reduced motion on: ' + kind + (timing.iterations === Infinity ? ', for ever' : ''), where: describe(target) });
  }
  return found;
})()`;

/** Turns reduced motion on and reports what still moves. */
export async function motionProblems(page: Page): Promise<MotionProblem[]> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return page.evaluate<MotionProblem[]>(MOVING);
}

/** A check's problems as the text a failing test shows. */
export function describeProblems(found: readonly MotionProblem[]): string {
  return found.map((p) => `WCAG 2.3.3: ${p.where} ${p.what}`).join('\n');
}

/** The part of Playwright's `test` this file needs: its afterEach, which also gets the test's info. */
type TestInfo = { status?: string; expectedStatus: string };
export type MotionTest = {
  afterEach: (hook: (fixtures: { page: Page }, info: TestInfo) => Promise<void>) => void;
};

/**
 * Checks the page every test in this file ends on, and fails the test when it still moves with
 * reduced motion on. Call it once, at the top of the spec file.
 */
export function motionAfterEach(test: MotionTest): void {
  test.afterEach(async ({ page }, info) => {
    // A test that already failed (or timed out) reports that; its page may be gone.
    if (info.status !== info.expectedStatus) return;
    const found = await motionProblems(page);
    if (!found.length) return;
    const list = describeProblems(found);
    throw new Error(`${found.length} thing(s) still move with reduced motion on:\n${list}`);
  });
}
