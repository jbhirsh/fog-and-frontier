/**
 * Instagram canary (#6). Reads a few known public reels the way
 * findSharedPlaces does (api/_instagram.ts), so a change to Instagram's pages
 * shows up here, weekly, before someone's share comes back empty.
 *
 * Usage:
 *   npm run instagram:check
 *   INSTAGRAM_REPORT=report.md npm run instagram:check
 *   npm run instagram:check -- --debug
 *
 * Fails (exit 1) when the embed page, the steady source, can't be read for a
 * post; when the post page, for the video and geotag, can't be read for any; or
 * when a picture or video can't be fetched from Instagram's servers. A reel
 * that's been taken down fails it too: replace it in CANARY_POSTS.
 *
 * A post that fails is read once more, at once (the one immediate retry the
 * shared rules allow a third party): Instagram sometimes serves a runner a
 * page without the post (Dec 7's run), and a blip that clears passes, noted
 * in the report. A failure that lasts fails the run, and the workflow hands
 * it to Claude (#419; `.github/autofix/instagram.md`).
 *
 * `--debug` adds, for each post, what each page answered: its status, where
 * it ended up, its size and which of the markers the parsers look for it
 * holds. Never the page's text: a caption is a stranger's words, and Claude
 * reads this output.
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
 * Public posts to read, each with a caption: three reels (the first's video
 * is fetched) and a photo post. The first two are geotagged. The last, the
 * first post shared for real, lists nine hikes; its video is served only
 * above the inline limit (17.7 MB), the case findSharedPlaces uploads to
 * Gemini (which needs Gemini's key, so isn't run here).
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
const noPostPage = (reads: CanaryRead[]) =>
  reads.length > 0 && reads.every((r) => r.steps.page !== 'ok');

/** A post that failed its first read and passed its second. */
export interface Blip {
  url: string;
  first: string[];
}

/** What the reads say: the failures, and a Markdown report. */
export function judge(
  reads: CanaryRead[],
  blips: Blip[] = [],
): { failures: string[]; report: string } {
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
    if (post.imageUrl)
      read.image = (await fetchMedia(post.imageUrl, MAX_IMAGE_BYTES, fetchImpl)) !== null;
    const smallest = post.videoUrls?.[0];
    if (smallest) read.video = (await fetchMedia(smallest, MAX_VIDEO_BYTES, fetchImpl)) !== null;
  }
  return read;
}

/** Reads each post, and fetches the first one's picture and smallest video. */
export async function readAll(
  urls: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<CanaryRead[]> {
  const reads: CanaryRead[] = [];
  // Media once a run is enough to know Instagram's servers still answer.
  for (const url of urls) reads.push(await readOne(url, reads.length === 0, fetchImpl));
  return reads;
}

/**
 * Reads again, once and at once, each post that failed (every post, when
 * no post page read), keeping the second read. Returns the reads and the
 * posts that passed the second time.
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
const PAGE_MARKERS = [
  '<script type="application/json"',
  'video_versions',
  '"caption"',
  'image_versions2',
];

/** One page's answer, as facts: never its text. */
function described(
  name: string,
  r: Response,
  html: string,
  markers: string[],
  parsed: InstagramPost | null,
): string {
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
  const report = process.argv.includes('--debug')
    ? `${judged.report}\n${await debug(CANARY_POSTS)}`
    : judged.report;
  console.log(report);
  if (process.env.INSTAGRAM_REPORT) writeFileSync(process.env.INSTAGRAM_REPORT, report);
  if (judged.failures.length > 0) process.exitCode = 1;
}

runAsScript(import.meta.url, main);
