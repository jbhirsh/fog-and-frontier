import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { InstagramPost, ReadSteps } from '../api/_instagram.ts';

const mocks = vi.hoisted(() => ({
  readInstagramPost: vi.fn(),
  fetchMedia: vi.fn(),
  // What the module handed runAsScript as it loaded.
  script: [] as unknown[][],
}));
vi.mock('./run-as-script.ts', () => ({
  runAsScript: (...args: unknown[]) => mocks.script.push(args),
}));
vi.mock('../api/_instagram.ts', async (importActual) => ({
  ...(await importActual<typeof import('../api/_instagram.ts')>()),
  readInstagramPost: mocks.readInstagramPost,
  fetchMedia: mocks.fetchMedia,
}));

const { CANARY_POSTS, judge, readAll } = await import('./instagram-check.ts');
const { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } = await import('../api/_instagram.ts');

const REEL = 'https://www.instagram.com/reel/Ddl9QKSv0D7/';
const PHOTO = 'https://www.instagram.com/p/Dc1X4T0mPon/';
const OK: ReadSteps = { embed: 'ok', page: 'ok' };
const reel: InstagramPost = {
  shortcode: 'Ddl9QKSv0D7',
  url: REEL,
  caption: 'Waterfalls',
  imageUrl: 'https://scontent.cdninstagram.com/poster.jpg',
  isVideo: true,
  videoUrls: [
    'https://scontent.cdninstagram.com/small.mp4',
    'https://scontent.cdninstagram.com/big.mp4',
  ],
  geotag: { name: 'Cataract Falls', lat: 37.9, lng: -122.6 },
};
const photo: InstagramPost = {
  shortcode: 'Dc1X4T0mPon',
  url: PHOTO,
  caption: 'Flowers',
  isVideo: false,
};

describe('judge', () => {
  it('passes posts that read as findSharedPlaces reads them, in a table', () => {
    const { failures, report } = judge([
      { url: REEL, post: reel, steps: OK, image: true, video: true },
      { url: PHOTO, post: photo, steps: { embed: 'ok', page: 'timed out' } },
    ]);
    expect(failures).toEqual([]);
    expect(report).toBe(
      [
        '# Instagram canary',
        '',
        'Every post read as findSharedPlaces reads it.',
        '',
        '| Post | Embed page | Post page | Caption | Videos | Geotag | Picture | Video |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |',
        `| ${REEL} | ok | ok | yes | 2 | yes | yes | yes |`,
        `| ${PHOTO} | ok | timed out | yes | 0 | no | – | – |`,
        '',
      ].join('\n'),
    );
  });

  it('fails on an embed page with no caption, and on media not fetched', () => {
    const { failures, report } = judge([
      { url: REEL, post: { ...reel, caption: undefined }, steps: OK, image: false, video: false },
      {
        url: PHOTO,
        post: { shortcode: 'Dc1X4T0mPon', url: PHOTO },
        steps: { embed: 'HTTP 404', page: 'ok' },
      },
    ]);
    expect(failures).toEqual([
      `${REEL}: the embed page gave no caption (ok)`,
      `${REEL}: its picture couldn't be fetched`,
      `${REEL}: its video couldn't be fetched`,
      `${PHOTO}: the embed page gave no caption (HTTP 404)`,
    ]);
    expect(report).toContain(`Failed:\n\n- ${REEL}: the embed page gave no caption (ok)\n- `);
    expect(report).toContain(`| ${REEL} | ok | ok | no | 2 | yes | no | no |`);
  });

  it('fails on an embed page that went wrong, even with a caption', () => {
    expect(
      judge([{ url: REEL, post: reel, steps: { embed: 'HTTP 500', page: 'ok' } }]).failures,
    ).toEqual([`${REEL}: the embed page gave no caption (HTTP 500)`]);
  });

  it('fails when the post page reads for no post, but not for one', () => {
    const page = (p: string): ReadSteps => ({ embed: 'ok', page: p });
    expect(
      judge([
        { url: REEL, post: reel, steps: page('sent to the login page') },
        { url: PHOTO, post: photo, steps: page('HTTP 429') },
      ]).failures,
    ).toEqual(['The post page could not be read for any post, so no video or geotag is read']);
    expect(
      judge([
        { url: REEL, post: reel, steps: page('sent to the login page') },
        { url: PHOTO, post: photo, steps: OK },
      ]).failures,
    ).toEqual([]);
    expect(judge([]).failures).toEqual([]);
  });
});

describe('readAll', () => {
  beforeEach(() => {
    mocks.readInstagramPost.mockReset();
    mocks.fetchMedia.mockReset();
  });

  it('reads each post, fetching the first one’s picture and smallest video', async () => {
    mocks.readInstagramPost.mockImplementation(({ shortcode }: { shortcode: string }) =>
      Promise.resolve({ post: shortcode === 'Ddl9QKSv0D7' ? reel : photo, steps: OK }),
    );
    mocks.fetchMedia.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith('.jpg') ? { data: Buffer.from('x'), mimeType: 'image/jpeg' } : null,
      ),
    );
    const fetchImpl = vi.fn<typeof fetch>();
    const reads = await readAll([REEL, PHOTO], fetchImpl);
    expect(reads).toEqual([
      { url: REEL, post: reel, steps: OK, image: true, video: false },
      { url: PHOTO, post: photo, steps: OK },
    ]);
    expect(mocks.readInstagramPost).toHaveBeenCalledWith(
      { shortcode: 'Ddl9QKSv0D7', url: REEL },
      fetchImpl,
    );
    expect(mocks.fetchMedia.mock.calls).toEqual([
      [reel.imageUrl, MAX_IMAGE_BYTES, fetchImpl],
      [reel.videoUrls?.[0], MAX_VIDEO_BYTES, fetchImpl],
    ]);
  });

  it('fetches media for the first post only', async () => {
    mocks.readInstagramPost.mockResolvedValue({ post: reel, steps: OK });
    mocks.fetchMedia.mockResolvedValue({ data: Buffer.from('x'), mimeType: 'image/jpeg' });
    const reads = await readAll([REEL, REEL]);
    // Twice: the first post's image and its video; the second post fetches none.
    expect(mocks.fetchMedia).toHaveBeenCalledTimes(2);
    expect(reads[1]).toEqual({ url: REEL, post: reel, steps: OK });
  });

  it('tries no media a first post doesn’t have', async () => {
    mocks.readInstagramPost.mockResolvedValue({ post: photo, steps: OK });
    expect(await readAll([PHOTO])).toEqual([{ url: PHOTO, post: photo, steps: OK }]);
    expect(mocks.fetchMedia).not.toHaveBeenCalled();
  });

  it('refuses a link that isn’t an Instagram post', async () => {
    await expect(readAll(['https://example.com/reel/x/'])).rejects.toThrow(
      'Not an Instagram post: https://example.com/reel/x/',
    );
  });

  it('reads Instagram posts only', () => {
    expect(CANARY_POSTS).toHaveLength(4);
    for (const url of CANARY_POSTS)
      expect(url).toMatch(/^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/);
  });
});

describe('the script', () => {
  const main = () => {
    expect(mocks.script).toEqual([
      [expect.stringMatching(/\/scripts\/instagram-check\.ts$/), expect.any(Function)],
    ]);
    return (mocks.script[0][1] as () => Promise<void>)();
  };
  const reads = (post: InstagramPost) => {
    mocks.readInstagramPost.mockReset();
    mocks.fetchMedia.mockReset();
    mocks.readInstagramPost.mockResolvedValue({ post, steps: OK });
    mocks.fetchMedia.mockResolvedValue({ data: Buffer.from('x'), mimeType: 'image/jpeg' });
  };
  let log: MockInstance<typeof console.log>;
  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
  });

  it('prints the report for the canary posts, and exits 0 when every one reads', async () => {
    reads(reel);
    vi.stubEnv('INSTAGRAM_REPORT', '');
    await main();
    expect(mocks.readInstagramPost).toHaveBeenCalledTimes(CANARY_POSTS.length);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0][0])).toMatch(
      /^# Instagram canary\n\nEvery post read as findSharedPlaces reads it\./,
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('writes the report where INSTAGRAM_REPORT says, and exits 1 on a failure', async () => {
    reads({ ...reel, caption: undefined });
    const out = join(mkdtempSync(join(tmpdir(), 'instagram-')), 'report.md');
    vi.stubEnv('INSTAGRAM_REPORT', out);
    await main();
    expect(readFileSync(out, 'utf8')).toBe(log.mock.calls[0][0]);
    expect(readFileSync(out, 'utf8')).toContain('Failed:');
    expect(process.exitCode).toBe(1);
  });
});
