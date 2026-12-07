import { describe, expect, it } from 'vitest';
import {
  ACTIVITIES_QUERY,
  BOT_BLOCKING_HOSTS,
  HOST_STRIKES,
  LINK_FIELDS,
  collectLinks,
  embedHasPost,
  instagramEmbedUrl,
  judge,
  report,
} from './link-check.mjs';

const page = { url: 'https://example.com/trail', image: false };
const image = { url: 'https://upload.wikimedia.org/a.jpg', image: true };

describe('collectLinks', () => {
  it('lists every outbound link an activity surfaces', () => {
    // Only a cover image must serve an image.
    expect(LINK_FIELDS).toEqual([
      { field: 'allTrailsUrl', image: false },
      { field: 'menuUrl', image: false },
      { field: 'reservationUrl', image: false },
      { field: 'coverImage', image: true },
      { field: 'sourceUrl', image: false },
      { field: 'dogRulesUrl', image: false },
    ]);
    expect(ACTIVITIES_QUERY).toBe(
      '{ activities { id name allTrailsUrl menuUrl reservationUrl coverImage sourceUrl dogRulesUrl } }',
    );
    const links = collectLinks([
      {
        id: 'muir',
        name: 'Muir Woods',
        allTrailsUrl: ' https://www.alltrails.com/trail/x ',
        menuUrl: null,
        reservationUrl: '',
        coverImage: 'https://upload.wikimedia.org/m.jpg',
      },
      { id: 'cafe', name: 'Cafe', menuUrl: 'https://cafe.example/menu', coverImage: '  ' },
    ]);
    expect(links).toEqual([
      {
        id: 'muir',
        name: 'Muir Woods',
        field: 'allTrailsUrl',
        url: 'https://www.alltrails.com/trail/x',
        image: false,
      },
      {
        id: 'muir',
        name: 'Muir Woods',
        field: 'coverImage',
        url: 'https://upload.wikimedia.org/m.jpg',
        image: true,
      },
      {
        id: 'cafe',
        name: 'Cafe',
        field: 'menuUrl',
        url: 'https://cafe.example/menu',
        image: false,
      },
    ]);
  });
});

describe('judge', () => {
  it('passes a page that answers 2xx', () => {
    expect(judge(page, { status: 200, contentType: 'text/html' })).toEqual({
      verdict: 'ok',
      reason: 'HTTP 200',
    });
    expect(judge(page, { status: 203 }).verdict).toBe('ok');
    expect(judge(page, { status: 206 }).verdict).toBe('ok');
  });

  it('passes an image link only when it serves an image', () => {
    expect(judge(image, { status: 200, contentType: 'image/jpeg' }).verdict).toBe('ok');
    expect(judge(image, { status: 200, contentType: 'IMAGE/PNG' }).verdict).toBe('ok');
    expect(judge(image, { status: 200, contentType: 'text/html; charset=UTF-8' })).toEqual({
      verdict: 'dead',
      reason: 'not an image (HTTP 200, text/html; charset=UTF-8)',
    });
    expect(judge(image, { status: 200 })).toEqual({
      verdict: 'dead',
      reason: 'not an image (HTTP 200, no content type)',
    });
  });

  it.each([404, 410])('calls %s dead', (status) => {
    expect(judge(page, { status })).toEqual({ verdict: 'dead', reason: `HTTP ${status}` });
  });

  it.each([300, 199])('calls an unexpected %s dead', (status) => {
    expect(judge(page, { status })).toEqual({ verdict: 'dead', reason: `HTTP ${status}` });
  });

  it.each([400, 401, 403, 405, 406, 451, 499, 999])(
    'sends %s to review: a block, not proof',
    (status) => {
      expect(judge(page, { status })).toEqual({ verdict: 'review', reason: `HTTP ${status}` });
    },
  );

  it('sends a 429 to review, as a link this run couldn’t check', () => {
    expect(judge(page, { status: 429 })).toEqual({
      verdict: 'review',
      reason: 'HTTP 429 (rate limited: not checked this run)',
    });
  });

  it.each([201, 202, 204, 299])('sends a %s, likely a challenge page, to review', (status) => {
    expect(judge(image, { status, contentType: 'text/html' })).toEqual({
      verdict: 'review',
      reason: `HTTP ${status} (a challenge page?)`,
    });
  });

  it('sends a page that now redirects to the home page to review', () => {
    expect(
      judge(
        { url: 'https://cafe.example/menu', image: false },
        { status: 200, contentType: 'text/html', finalUrl: 'https://cafe.example/' },
      ),
    ).toEqual({ verdict: 'review', reason: 'redirects to the home page' });
    // A home page link, or a redirect somewhere else, is fine.
    expect(
      judge(
        { url: 'https://cafe.example/', image: false },
        { status: 200, finalUrl: 'https://cafe.example/' },
      ).verdict,
    ).toBe('ok');
    expect(
      judge(
        { url: 'https://cafe.example/menu', image: false },
        { status: 200, finalUrl: 'https://cafe.example/menus/fall' },
      ).verdict,
    ).toBe('ok');
  });

  it('sends a link left unprobed to review, saying why', () => {
    expect(judge(page, { skipped: 'host kept refusing; not probed' })).toEqual({
      verdict: 'review',
      reason: 'host kept refusing; not probed',
    });
    expect(HOST_STRIKES).toBe(3);
  });

  it('says when a host blocks every script', () => {
    expect(BOT_BLOCKING_HOSTS).toEqual(['alltrails.com']);
    for (const url of ['https://www.alltrails.com/trail/x', 'https://alltrails.com/trail/x']) {
      expect(judge({ url, image: false }, { status: 403 })).toEqual({
        verdict: 'review',
        reason: 'HTTP 403 (blocks scripts)',
      });
    }
    expect(judge({ url: 'https://notalltrails.com/x', image: false }, { status: 403 }).reason).toBe(
      'HTTP 403',
    );
  });

  it('sends a server error to review', () => {
    expect(judge(page, { status: 500 })).toEqual({ verdict: 'review', reason: 'HTTP 500' });
    expect(judge(page, { status: 503 }).verdict).toBe('review');
  });

  it('calls a host that doesn’t resolve dead', () => {
    expect(judge(page, { error: 'ENOTFOUND' })).toEqual({
      verdict: 'dead',
      reason: "host doesn't resolve",
    });
  });

  it('sends other failures to review', () => {
    expect(judge(page, { error: 'timeout' })).toEqual({ verdict: 'review', reason: 'timed out' });
    expect(judge(page, { error: 'ECONNRESET' })).toEqual({
      verdict: 'review',
      reason: 'ECONNRESET',
    });
  });

  it('passes a plain http link', () => {
    expect(judge({ url: 'http://example.com/x', image: false }, { status: 200 }).verdict).toBe(
      'ok',
    );
  });

  it('notes a script block on any 4xx or a 999 from a host that blocks scripts, not a 5xx', () => {
    const trail = { url: 'https://www.alltrails.com/trail/x', image: false };
    expect(judge(trail, { status: 999 }).reason).toBe('HTTP 999 (blocks scripts)');
    expect(judge(trail, { status: 499 }).reason).toBe('HTTP 499 (blocks scripts)');
    expect(judge(trail, { status: 500 })).toEqual({ verdict: 'review', reason: 'HTTP 500' });
    expect(judge(trail, { status: 503 }).reason).toBe('HTTP 503');
  });

  it('passes a page whose final URL is empty or unreadable', () => {
    for (const finalUrl of ['', 'not a url', undefined]) {
      expect(judge(page, { status: 200, finalUrl }).verdict).toBe('ok');
    }
  });

  it('calls a link that isn’t a web address dead, whatever came back', () => {
    for (const url of [
      'not a url',
      'ftp://example.com/x',
      'javascript:alert(1)',
      'xhttps://example.com/x',
      'file:///x',
    ]) {
      expect(judge({ url, image: false }, { status: 200 })).toEqual({
        verdict: 'dead',
        reason: 'not a web address',
      });
    }
  });
});

// An activity's source on Instagram (#6), judged by its embed page.
describe('Instagram posts', () => {
  const post = { url: 'https://www.instagram.com/reel/Ddl9QKSv0D7/', image: false };

  it('reads a post link through its embed page', () => {
    for (const url of [
      'https://www.instagram.com/reel/Ddl9QKSv0D7/',
      'https://instagram.com/p/Ddl9QKSv0D7',
      'http://m.instagram.com/someone/reels/Ddl9QKSv0D7/?igsh=x',
      'https://www.instagram.com/tv/Ddl9QKSv0D7#top',
    ]) {
      expect(instagramEmbedUrl(url)).toBe(
        'https://www.instagram.com/p/Ddl9QKSv0D7/embed/captioned/',
      );
    }
    for (const url of [
      'https://example.com/p/Ddl9QKSv0D7/',
      'https://www.instagram.com/bayareatrails/',
      'https://www.instagram.com/p/abc/',
      'https://www.instagram.com/p/Ddl9QKSv0D7x!/',
      'https://example.com/?next=https://www.instagram.com/p/Ddl9QKSv0D7/',
    ]) {
      expect(instagramEmbedUrl(url)).toBeNull();
    }
  });

  it('tells a post that’s up from one that’s gone, or a page it can’t read', () => {
    const context = JSON.stringify(JSON.stringify({ gql_data: { shortcode_media: { id: '1' } } }));
    expect(embedHasPost(`{"isProfileEmbed":false,"contextJSON":${context}}`)).toBe(true);
    const empty = JSON.stringify(JSON.stringify({ gql_data: { shortcode_media: null } }));
    expect(embedHasPost(`{"contextJSON":${empty}}`)).toBe(false);
    expect(embedHasPost('{"isProfileEmbed":false,"contextJSON":null}')).toBe(false);
    expect(embedHasPost('<html><script src="app.js"></script></html>')).toBeNull();
  });

  it('calls a post that’s gone dead, and a changed page one to check', () => {
    expect(judge(post, { status: 200, contentType: 'text/html', post: true })).toEqual({
      verdict: 'ok',
      reason: 'HTTP 200',
    });
    expect(judge(post, { status: 200, contentType: 'text/html', post: false })).toEqual({
      verdict: 'dead',
      reason: 'post taken down or private',
    });
    expect(judge(post, { status: 200, contentType: 'text/html', post: null })).toEqual({
      verdict: 'review',
      reason: "Instagram's embed page has changed",
    });
    // An error answer is judged as any other.
    expect(judge(post, { status: 404 })).toEqual({ verdict: 'dead', reason: 'HTTP 404' });
  });
});

describe('report', () => {
  const row = (verdict, name, reason) => ({
    id: name.toLowerCase(),
    name,
    field: 'coverImage',
    url: `https://x.test/${name}`,
    verdict,
    reason,
  });

  it('lists the dead, then the ones to review, with a count', () => {
    const md = report([
      row('ok', 'Fine', 'HTTP 200'),
      row('review', 'Blocked', 'HTTP 403'),
      row('dead', 'Gone', 'HTTP 404'),
    ]);
    expect(md).toBe(
      [
        '# Link audit',
        '',
        '3 links: 1 dead, 1 to review, 1 ok.',
        '',
        '## Dead',
        '',
        '| Activity | Field | Why | Link |',
        '|---|---|---|---|',
        '| Gone (`gone`) | coverImage | HTTP 404 | https://x.test/Gone |',
        '',
        '## Review by hand',
        '',
        '| Activity | Field | Why | Link |',
        '|---|---|---|---|',
        '| Blocked (`blocked`) | coverImage | HTTP 403 | https://x.test/Blocked |',
        '',
      ].join('\n'),
    );
  });

  it('leaves out an empty section', () => {
    expect(report([row('ok', 'Fine', 'HTTP 200')])).toBe(
      '# Link audit\n\n1 link: 0 dead, 0 to review, 1 ok.\n',
    );
  });
});

describe('report cells', () => {
  it('escapes a | so it can’t end a table cell', () => {
    const md = report([
      {
        id: 'a',
        name: 'Fish | Chips',
        field: 'menuUrl',
        url: 'https://x.test/a|b',
        verdict: 'dead',
        reason: 'HTTP 404',
      },
    ]);
    expect(md).toContain('| Fish \\| Chips (`a`) | menuUrl | HTTP 404 | https://x.test/a\\|b |');
  });
});
