// What every PR GIF needs (.github/ci.json `gif.setup`). Pictures as production
// shows them (scripts/live-site.ts), real reads and photos over the scenario's
// stubs, OpenStreetMap tiles. A failed photo stops the run before publishing.
//
// Added options:
//   --production <url>      live API and image CDN
//                           (https://fog-and-frontier.vercel.app)
//   --allow-missing-photos  publish despite failed photos
import type { Page } from '@playwright/test';
import type { Setup, SetupContext } from './gif-types.ts';
import { PHOTO_CACHE, PRODUCTION, cachePhotos, describeFailed, liveSite } from './live-site.ts';

/** The live site the options name, without a trailing slash. */
export function production(options: SetupContext['options']): string {
  const given = options.production;
  if (given === undefined || given === true || given === false) return PRODUCTION;
  // A scheme and the first character of a host: the rest isn't checked.
  if (!/^https?:\/\/[^/\s]/.test(given)) throw new Error('--production must be an http(s) URL');
  return given.replace(/\/+$/, '');
}

// The photos each page failed to load, as cachePhotos notes them.
const failures = new WeakMap<Page, ReadonlyMap<string, string>>();

export default {
  options: {
    production: { type: 'string' },
    'allow-missing-photos': { type: 'boolean' },
  },
  // After the scenario's stub, so these routes come first; cachePhotos last,
  // so cached photos win.
  async afterSetup(page, { options }) {
    const live = production(options);
    await liveSite(page, `${live}/api/graphql`);
    failures.set(page, (await cachePhotos(page, { production: live })).failed);
  },
  // Check before recording for failed visible photos, and after for ones
  // failing mid-flow.
  check(page, { side, options }) {
    const failed = failures.get(page);
    if (!failed?.size || options['allow-missing-photos'] === true) return Promise.resolve();
    return Promise.reject(
      new Error(
        `pr-gif: ${failed.size} photo${failed.size === 1 ? '' : 's'} didn't load for ${side}: ${describeFailed(failed)}. ` +
          `Nothing was published. Photos that did load are cached in ${PHOTO_CACHE}; try again once the host lets this machine back in, ` +
          'or pass --allow-missing-photos.',
      ),
    );
  },
} satisfies Setup;
