// Production's data and photos for local builds, so pictures (PR GIFs via
// scripts/gif-setup.ts, README screenshots) look as production. Real catalog,
// photos via its image CDN, OpenStreetMap tiles. liveSite layers over the visual
// tests' stub (tests/visual/helpers.ts's mockApis); refused reads get the stub.
// waitForPhotos holds captures until photos load.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { osmTileUrl, tileOf } from './osm-tiles.ts';

/** The live site, whose catalog, road miles and image CDN a recording uses. */
export const PRODUCTION = 'https://fog-and-frontier.vercel.app';
/** Its API. */
export const LIVE_GRAPHQL = `${PRODUCTION}/api/graphql`;
/**
 * Width and quality asked of production's image CDN for photos the build doesn't
 * send through it. Uses vercel.json's largest images.sizes and its one quality.
 */
export const CDN_WIDTH = 1280;
export const CDN_QUALITY = 75;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i;

/** The OpenStreetMap tile for a map tile's URL (CARTO's or its own), or null if it isn't one. */
export function osmTile(url: string): string | null {
  const tile = tileOf(url);
  return tile ? osmTileUrl(tile) : null;
}

/**
 * Live data over the scenario's stubbed API (call after mockApis): GraphQL reads go
 * to production `api`. Refused (signed-in) or new-field
 * reads, and writes, go to the stub. Other requests (pre-#338 Google Fonts) reach
 * the network.
 */
export async function liveSite(page: Pick<Page, 'route'>, api = LIVE_GRAPHQL): Promise<void> {
  const stubbed = new Set<string>();
  await page.route('**/api/graphql', async (route) => {
    // No body (a GET) reads as an empty one.
    const body = (route.request().postDataJSON() ?? {}) as {
      query?: string;
      operationName?: string;
    };
    if (!/^\s*query\b/.test(body.query ?? '')) return route.fallback();
    try {
      const response = await route.fetch({ url: api });
      const json = (await response.json()) as { errors?: unknown[] };
      if (response.ok() && !json.errors?.length) return await route.fulfill({ response, json });
    } catch {
      // Unreachable: the stub's answer it is.
    }
    const name = body.operationName ?? 'a read';
    if (!stubbed.has(name)) {
      stubbed.add(name);
      console.warn(`pr-gif: ${api} couldn't answer ${name}, so the stub did`);
    }
    return route.fallback();
  });
}

/**
 * Where to fetch a picture, or null to leave it (build assets, never-resolving .test
 * hosts). Tiles: OpenStreetMap (CARTO needs Vercel's key).
 * Others go via production's CDN, as Wikimedia throttles direct requests.
 * `direct` is the fallback.
 */
export function pictureSource(url: string, production = PRODUCTION): { url: string; direct?: string } | null {
  const tile = osmTile(url);
  if (tile) return { url: tile };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname === '/_vercel/image') {
    return {
      url: `${production}/_vercel/image${parsed.search}`,
      direct: parsed.searchParams.get('url') ?? undefined,
    };
  }
  if (
    ['localhost', '127.0.0.1'].includes(parsed.hostname) ||
    parsed.hostname.endsWith('.test') ||
    !['http:', 'https:'].includes(parsed.protocol)
  )
    return null;
  return {
    url: `${production}/_vercel/image?url=${encodeURIComponent(url)}&w=${CDN_WIDTH}&q=${CDN_QUALITY}`,
    direct: url,
  };
}

/** Where photos are kept between recordings. */
export const PHOTO_CACHE = join(homedir(), '.cache', 'pr-gif', 'photos');

/** A photo's file in the cache: its URL's hash. */
export function photoFile(cache: string, url: string): string {
  return join(cache, createHash('sha1').update(url).digest('hex'));
}

/**
 * Serves photos and tiles per pictureSource via a disk cache, fetching once.
 * Double failures aren't cached; they go in `failed` so callers refuse gappy
 * recordings. Register last, to precede other image routes.
 */
export async function cachePhotos(
  page: Pick<Page, 'route'>,
  { cache = PHOTO_CACHE, production = PRODUCTION }: { cache?: string; production?: string } = {},
): Promise<{ failed: Map<string, string> }> {
  const failed = new Map<string, string>();
  mkdirSync(cache, { recursive: true });
  await page.route(
    (url) => IMAGE.test(url.href) || url.pathname === '/_vercel/image',
    async (route) => {
      const requested = route.request().url();
      const source = pictureSource(requested, production);
      if (!source) return route.fallback();
      const named = source.direct ?? source.url;
      const file = photoFile(cache, source.url);
      if (existsSync(file) && existsSync(`${file}.type`)) {
        return route.fulfill({
          body: readFileSync(file),
          contentType: readFileSync(`${file}.type`, 'utf8'),
        });
      }
      let why = '';
      let refusal: Awaited<ReturnType<typeof route.fetch>> | undefined;
      for (const url of source.direct ? [source.url, source.direct] : [source.url]) {
        try {
          const response = await route.fetch({ url });
          // An image, not just a 200: a site without the image CDN answers
          // /_vercel/image with its own index.html.
          const type = response.headers()['content-type'] ?? 'image/jpeg';
          if (response.ok() && type.startsWith('image/')) {
            const body = await response.body();
            writeFileSync(file, body);
            writeFileSync(`${file}.type`, type);
            failed.delete(named);
            return await route.fulfill({ response, body });
          }
          why = response.ok() ? `not an image (${type})` : `HTTP ${response.status()}`;
          refusal = response;
        } catch (error) {
          why = error instanceof Error ? error.message.split('\n')[0] : String(error);
        }
      }
      failed.set(named, why);
      return refusal ? route.fulfill({ response: refusal }) : route.abort();
    },
  );
  return { failed };
}

/** Says which photos didn't load, by host, e.g. "3 from upload.wikimedia.org (HTTP 429)". */
export function describeFailed(failed: ReadonlyMap<string, string>): string {
  const byHost = new Map<string, { count: number; why: Set<string> }>();
  for (const [url, why] of failed) {
    let host = url;
    try {
      host = new URL(url).host;
    } catch {
      // Not a URL: named as it is.
    }
    const entry = byHost.get(host) ?? { count: 0, why: new Set<string>() };
    entry.count += 1;
    entry.why.add(why);
    byHost.set(host, entry);
  }
  return [...byHost].map(([host, { count, why }]) => `${count} from ${host} (${[...why].join(', ')})`).join('; ');
}

/**
 * Waits (up to `timeoutMs`) for visible photos, lazy ones included, so
 * recordings don't open blank. Failed ones count done (cachePhotos reports);
 * lower ones load on scroll.
 */
export async function waitForPhotos(page: Pick<Page, 'waitForFunction'>, timeoutMs = 20_000): Promise<boolean> {
  try {
    await page.waitForFunction(
      () =>
        [...document.images].every((img) => {
          const box = img.getBoundingClientRect();
          const inView = box.bottom > 0 && box.top < innerHeight && box.width > 0;
          return !inView || !img.getAttribute('src') || img.complete;
        }),
      undefined,
      { timeout: timeoutMs },
    );
    return true;
  } catch {
    console.warn(`pr-gif: some photos in view hadn't loaded after ${timeoutMs / 1000} s`);
    return false;
  }
}
