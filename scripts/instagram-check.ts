/**
 * Instagram canary (#6): reads known reels as findSharedPlaces does, to catch
 * page changes weekly.
 *
 * Usage:
 *   npm run instagram:check
 *   INSTAGRAM_REPORT=report.md npm run instagram:check
 *   npm run instagram:check -- --debug
 *
 * Exits 1 if an embed page or media can't be read, or no post page can. Replace removed
 * reels in CANARY_POSTS. Failed posts reread once (Dec 7 blip); lasting failures go
 * to Claude (#419). `--debug` never prints page text: Claude reads it.
 */

import { writeFileSync } from 'node:fs';
import {
  EMBED_HEADERS,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  PAGE_HEADERS,
  SOURCE_TIMEOUT_MS,
  cookiesFrom,
  fetchMedia,
  parseEmbedPage,
  parseInstagramUrl,
  parsePostPage,
  readInstagramPost,
  type InstagramLink,
  type InstagramPost,
  type ReadSteps,
} from '../api/_instagram.ts';
import { runAsScript } from './run-as-script.ts';

/**
 * Public captioned posts: three reels (first's video fetched) and a photo. First two
 * geotagged. The last lists nine hikes, video over inline limit (17.7 MB): the
 * upload case, needing Gemini's key, so not run.
 */
export const CANARY_POSTS = [
  'https://www.instagram.com/reel/Ddl9QKSv0D7/',
  'https://www.instagram.com/p/Dc1X4T0mPon/',
  'https://www.instagram.com/reel/DXPfcsORBo6/',
  'https://www.instagram.com/reel/DeneiZFxFGB/',
];

export interface CanaryRead {
  url: string;
  post: InstagramPost;
  steps: ReadSteps;
  /** Whether its picture and smallest video were fetched, when it was tried. */
  image?: boolean;
  video?: boolean;
}

const yes = (v: unknown) => (v ? 'yes' : 'no');
const tried = (v: boolean | undefined) => (v === undefined ? '–' : yes(v));

/** What's wrong with one post's read, if anything. */
export function postFailures(r: CanaryRead): string[] {
  const failures: string[] = [];
  if (r.steps.embed !== 'ok' || !r.post.caption) {
    failures.push(`${r.url}: the embed page gave no caption (${r.steps.embed})`);
  }
  if (r.image === false) failures.push(`${r.url}: its picture couldn't be fetched`);
  if (r.video === false) failures.push(`${r.url}: its video couldn't be fetched`);
  return failures;
}

const NO_POST_PAGE = 'The post page could not be read for any post, so no video or geotag is read';
const noPostPage = (reads: CanaryRead[]) => reads.length > 0 && reads.every((r) => r.steps.page !== 'ok');

/** A post that failed its first read and passed its second. */
export interface Blip {
  url: string;
  first: string[];
}

/** What the reads say: the failures, and a Markdown report. */
export function judge(reads: CanaryRead[], blips: Blip[] = []): { failures: string[]; report: string } {
  const failures = reads.flatMap(postFailures);
  if (noPostPage(reads)) failures.push(NO_POST_PAGE);
  const rows = reads.map(
    (r) =>
      `| ${r.url} | ${r.steps.embed} | ${r.steps.page} | ${yes(r.post.caption)} | ` +
      `${r.post.videoUrls?.length ?? 0} | ${yes(r.post.geotag)} | ${tried(r.image)} | ${tried(r.video)} |`,
  );
  const report = [
    '# Instagram canary',
    '',
    failures.length === 0
      ? 'Every post read as findSharedPlaces reads it.'
      : ['Failed:', '', ...failures.map((f) => `- ${f}`)].join('\n'),
    '',
    ...(blips.length === 0
      ? []
      : [
          'Read again, at once, and fine the second time:',
          '',
          ...blips.map((b) => `- ${b.url}: first ${b.first.join('; ')}`),
          '',
        ]),
    '| Post | Embed page | Post page | Caption | Videos | Geotag | Picture | Video |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
  return { failures, report };
}

function linkOf(url: string): InstagramLink {
  const link = parseInstagramUrl(url);
  if (!link) throw new Error(`Not an Instagram post: ${url}`);
  return link;
}

/** Reads one post, and with `media`, fetches its picture and smallest video. */
async function readOne(url: string, media: boolean, fetchImpl: typeof fetch): Promise<CanaryRead> {
  const { post, steps } = await readInstagramPost(linkOf(url), fetchImpl);
  const read: CanaryRead = { url, post, steps };
  if (media) {
    if (post.imageUrl) read.image = (await fetchMedia(post.imageUrl, MAX_IMAGE_BYTES, fetchImpl)) !== null;
    const smallest = post.videoUrls?.[0];
    if (smallest) read.video = (await fetchMedia(smallest, MAX_VIDEO_BYTES, fetchImpl)) !== null;
  }
  return read;
}

/** Reads each post, and fetches the first one's picture and smallest video. */
export async function readAll(urls: string[], fetchImpl: typeof fetch = fetch): Promise<CanaryRead[]> {
  const reads: CanaryRead[] = [];
  // Media once a run is enough to know Instagram's servers still answer.
  for (const url of urls) reads.push(await readOne(url, reads.length === 0, fetchImpl));
  return reads;
}

/**
 * Rereads failed posts once, at once (all, if no post page read), keeping
 * the second. Returns reads and second-time passes.
 */
export async function recheck(
  reads: CanaryRead[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ reads: CanaryRead[]; blips: Blip[] }> {
  const all = noPostPage(reads);
  const blips: Blip[] = [];
  const out: CanaryRead[] = [];
  for (const [i, read] of reads.entries()) {
    const first = postFailures(read);
    if (!all && first.length === 0) {
      out.push(read);
      continue;
    }
    const again = await readOne(read.url, i === 0, fetchImpl);
    if (first.length > 0 && postFailures(again).length === 0) blips.push({ url: read.url, first });
    out.push(again);
  }
  if (all && !noPostPage(out)) blips.push({ url: 'every post', first: [NO_POST_PAGE] });
  return { reads: out, blips };
}

const EMBED_MARKERS = ['"contextJSON":"', 'gql_data', 'shortcode_media', 'edge_media_to_caption'];
const PAGE_MARKERS = ['<script type="application/json"', 'video_versions', '"caption"', 'image_versions2'];

/** One page's answer, as facts: never its text. */
function described(name: string, r: Response, html: string, markers: string[], parsed: InstagramPost | null): string {
  const found = markers.map((m) => `${m}: ${html.includes(m) ? 'yes' : 'no'}`).join(', ');
  const fields = parsed
    ? Object.entries(parsed)
        .filter(([k, v]) => v !== undefined && k !== 'url' && k !== 'shortcode')
        .map(([k]) => k)
        .join(', ') || 'none'
    : 'no post';
  return (
    `  ${name}: HTTP ${r.status}, ended at ${new URL(r.url || 'https://www.instagram.com/').pathname}, ` +
    `${r.headers.get('content-type') ?? 'no content type'}, ${html.length} characters\n` +
    `    markers: ${found}\n    parsed: ${fields}`
  );
}

/** What each page answered for each post, as `--debug` prints it. */
export async function debug(urls: string[], fetchImpl: typeof fetch = fetch): Promise<string> {
  const lines = ['## Debug', '', '```text'];
  for (const url of urls) {
    const link = linkOf(url);
    lines.push(url);
    try {
      const r = await fetchImpl(`https://www.instagram.com/p/${link.shortcode}/embed/captioned/`, {
        headers: EMBED_HEADERS,
        signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      });
      const html = await r.text();
      lines.push(described('embed page', r, html, EMBED_MARKERS, parseEmbedPage(html, link)));
    } catch (error) {
      lines.push(`  embed page: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      // One limit for both requests, as readInstagramPost has it.
      const signal = AbortSignal.timeout(SOURCE_TIMEOUT_MS);
      const home = await fetchImpl('https://www.instagram.com/', {
        headers: PAGE_HEADERS,
        signal,
      });
      const cookie = cookiesFrom(home.headers);
      await home.body?.cancel();
      const r = await fetchImpl(link.url, {
        headers: { ...PAGE_HEADERS, ...(cookie ? { cookie } : {}) },
        signal,
      });
      const html = await r.text();
      lines.push(
        `  cookies from the home page: ${cookie ? cookie.split('; ').length : 0}`,
        described('post page', r, html, PAGE_MARKERS, parsePostPage(html, link)),
      );
    } catch (error) {
      lines.push(`  post page: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  lines.push('```', '');
  return lines.join('\n');
}

async function main() {
  const { reads, blips } = await recheck(await readAll(CANARY_POSTS));
  const judged = judge(reads, blips);
  const report = process.argv.includes('--debug') ? `${judged.report}\n${await debug(CANARY_POSTS)}` : judged.report;
  console.log(report);
  if (process.env.INSTAGRAM_REPORT) writeFileSync(process.env.INSTAGRAM_REPORT, report);
  if (judged.failures.length > 0) process.exitCode = 1;
}

runAsScript(import.meta.url, main);
