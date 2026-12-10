import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAll, failure, fetchCatalog, main, probe, recheckDead } from './check-links.mjs';
import { HOST_STRIKES } from './link-check.mjs';

// What the module handed runAsScript as it loaded.
const script = vi.hoisted(() => []);
vi.mock('./run-as-script.ts', () => ({ runAsScript: (...args) => script.push(args) }));

afterEach(() => vi.restoreAllMocks());

/** A response as fetch gives one, with the URL it ended at. */
function response(body, { status = 200, type = 'text/html', url = '', headers = {} } = {}) {
  const res = new Response(body, { status, headers: { 'content-type': type, ...headers } });
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

/** A network whose fetch answers by URL. */
function fakeNet(answer) {
  return { fetch: vi.fn(async (url, init) => answer(String(url), init)) };
}

const catalog = (activities) =>
  response(JSON.stringify({ data: { activities } }), { type: 'application/json' });

describe('fetchCatalog', () => {
  it('reads the activities through the public GraphQL query', async () => {
    const net = fakeNet(() => catalog([{ id: 'a', name: 'A' }]));
    expect(await fetchCatalog('https://example.com', net)).toEqual([{ id: 'a', name: 'A' }]);
    const [url, init] = net.fetch.mock.calls[0];
    expect(String(url)).toBe('https://example.com/api/graphql');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body).query).toMatch(/^\{ activities \{ id name /);
  });

  it("says why the catalog couldn't be read", async () => {
    const errors = fakeNet(() =>
      response(JSON.stringify({ errors: [{ message: 'boom' }] }), { status: 500 }),
    );
    await expect(fetchCatalog('https://x.dev', errors)).rejects.toThrow(
      'catalog read failed: HTTP 500: boom',
    );
    const html = fakeNet(() => response('<html>gateway</html>', { status: 502 }));
    await expect(fetchCatalog('https://x.dev', html)).rejects.toThrow(
      'catalog read failed: HTTP 502: <html>gateway</html>',
    );
  });

  it('refuses an answer without activities, or an error status, whatever the body', async () => {
    const answers = [
      [response(JSON.stringify({ errors: [{ message: 'boom' }] })), 'HTTP 200: boom'],
      [response('{}'), 'HTTP 200: {}'],
      [response('{"data":null}'), 'HTTP 200: {"data":null}'],
      [response('<html>ok</html>'), 'HTTP 200: <html>ok</html>'],
      [response('{"errors":[]}', { status: 500 }), 'HTTP 500: {"errors":[]}'],
      [response('{}', { status: 500 }), 'HTTP 500: {}'],
      [
        response(JSON.stringify({ data: { activities: [] } }), { status: 503 }),
        'HTTP 503: {"data":{"activities":[]}}',
      ],
    ];
    for (const [res, detail] of answers) {
      await expect(
        fetchCatalog(
          'https://x.dev',
          fakeNet(() => res),
        ),
      ).rejects.toThrow(`catalog read failed: ${detail}`);
    }
  });

  it('cuts a page that is not JSON to its first 200 characters', async () => {
    const page = `<html>${'x'.repeat(300)}`;
    const net = fakeNet(() => response(page, { status: 502 }));
    await expect(fetchCatalog('https://x.dev', net)).rejects.toThrow(
      new RegExp(`^catalog read failed: HTTP 502: ${page.slice(0, 200)}$`),
    );
  });
});

describe('failure', () => {
  it('names a timeout, else the most specific reason undici gives', () => {
    expect(failure(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toEqual({
      error: 'timeout',
    });
    expect(failure({ cause: { code: 'ENOTFOUND', message: 'm' } })).toEqual({ error: 'ENOTFOUND' });
    expect(failure({ cause: { message: 'redirect count exceeded' } })).toEqual({
      error: 'redirect count exceeded',
    });
    expect(failure({ code: 'ECONNRESET' })).toEqual({ error: 'ECONNRESET' });
    expect(failure(new Error('fetch failed badly'))).toEqual({ error: 'fetch failed badly' });
    expect(failure(undefined)).toEqual({ error: 'fetch failed' });
  });
});

describe('probe', () => {
  it("reports a page's status, type and where it ended up", async () => {
    const net = fakeNet(() => response('ok', { url: 'https://example.com/final' }));
    expect(await probe('https://example.com/start', net)).toEqual({
      status: 200,
      contentType: 'text/html',
      finalUrl: 'https://example.com/final',
    });
    expect(net.fetch.mock.calls[0][1]).toMatchObject({
      redirect: 'follow',
      headers: { 'user-agent': expect.stringContaining('FogAndFrontierLinkCheck'), accept: '*/*' },
    });
  });

  it('reads an answer with no body, such as a 204', async () => {
    const net = fakeNet(() => response(null, { status: 204 }));
    expect(await probe('https://example.com/empty', net)).toMatchObject({ status: 204 });
  });

  it('tries a 429 once, without waiting out its Retry-After', async () => {
    const net = fakeNet(() => response('', { status: 429, headers: { 'retry-after': '2' } }));
    expect(await probe('https://example.com/a', net)).toMatchObject({ status: 429 });
    expect(net.fetch).toHaveBeenCalledTimes(1);
  });

  it('reads an Instagram post through its embed page', async () => {
    const up = fakeNet(() => response('"contextJSON":"{\\"shortcode_media\\":{}}"'));
    const result = await probe('https://www.instagram.com/p/ABCDE12345/', up);
    expect(String(up.fetch.mock.calls[0][0])).toBe(
      'https://www.instagram.com/p/ABCDE12345/embed/captioned/',
    );
    expect(result).toMatchObject({ status: 200, post: true });
    expect(up.fetch.mock.calls[0][1].headers).toEqual({
      'user-agent': 'FogAndFrontier/1.0 (+https://fog-and-frontier.vercel.app)',
    });
    const gone = fakeNet(() => response('', { status: 404 }));
    expect(await probe('https://instagram.com/reel/ABCDE12345', gone)).toEqual({
      status: 404,
      contentType: 'text/html',
      finalUrl: '',
    });
    const down = fakeNet(() =>
      Promise.reject(Object.assign(new Error(), { name: 'TimeoutError' })),
    );
    expect(await probe('https://instagram.com/p/ABCDE12345', down)).toEqual({ error: 'timeout' });
  });

  it('reads an Instagram error answer with no body', async () => {
    const gone = fakeNet(() => response(null, { status: 404 }));
    expect(await probe('https://instagram.com/p/ABCDE12345', gone)).toEqual({
      status: 404,
      contentType: 'text/html',
      finalUrl: '',
    });
  });

  it('reports a request that failed', async () => {
    const net = fakeNet(() => Promise.reject({ cause: { code: 'ENOTFOUND' } }));
    expect(await probe('https://gone.example', net)).toEqual({ error: 'ENOTFOUND' });
  });
});

describe('checkAll', () => {
  const link = (name, url, field = 'menuUrl') => ({ id: name, name, field, url, image: false });

  it('judges every link, one at a time per host, sorted by place and field', async () => {
    const net = fakeNet((url) => response('', { status: url.endsWith('/gone') ? 404 : 200 }));
    const results = await checkAll(
      [
        link('Zed', 'https://a.example/ok'),
        link('Abe', 'https://a.example/gone'),
        link('Abe', 'https://b.example/ok', 'allTrailsUrl'),
        link('Bad', 'not a url'),
      ],
      net,
    );
    expect(results.map((r) => [r.name, r.field, r.verdict])).toEqual([
      ['Abe', 'allTrailsUrl', 'ok'],
      ['Abe', 'menuUrl', 'dead'],
      ['Bad', 'menuUrl', 'dead'],
      ['Zed', 'menuUrl', 'ok'],
    ]);
  });

  it('keeps probing a host that answers, and stops after 429s in a row', async () => {
    const links = (host) =>
      Array.from({ length: HOST_STRIKES + 2 }, (_, i) => link(`P${i}`, `https://${host}/${i}`));
    const fine = fakeNet(() => response(''));
    const ok = await checkAll(links('fine.example'), fine);
    expect(fine.fetch).toHaveBeenCalledTimes(HOST_STRIKES + 2);
    expect(ok.every((r) => r.verdict === 'ok')).toBe(true);
    const limited = fakeNet(() => response('', { status: 429 }));
    await checkAll(links('busy.example'), limited);
    expect(limited.fetch).toHaveBeenCalledTimes(HOST_STRIKES);
  });

  it('starts counting again after a host answers', async () => {
    let call = 0;
    // 429, 429, 200, then 429s: the 200 clears the first two.
    const net = fakeNet(() => response('', { status: ++call === 3 ? 200 : 429 }));
    const links = Array.from({ length: 8 }, (_, i) => link(`P${i}`, `https://busy.example/${i}`));
    await checkAll(links, net);
    expect(net.fetch).toHaveBeenCalledTimes(2 + 1 + HOST_STRIKES);
  });

  it('stops probing a host that keeps refusing, and sends the rest to review', async () => {
    const net = fakeNet(() => Promise.reject(Object.assign(new Error(), { name: 'TimeoutError' })));
    const links = Array.from({ length: HOST_STRIKES + 2 }, (_, i) =>
      link(`P${i}`, `https://slow.example/${i}`),
    );
    const results = await checkAll(links, net);
    expect(net.fetch).toHaveBeenCalledTimes(HOST_STRIKES);
    expect(results.every((r) => r.verdict === 'review')).toBe(true);
  });
});

describe('recheckDead', () => {
  const dead = (id, url) => ({
    id,
    name: id,
    field: 'menuUrl',
    url,
    image: false,
    verdict: 'dead',
    reason: 'HTTP 404',
  });

  it('fetches each dead link once more, keeping it dead only when it fails again', async () => {
    const net = fakeNet((url) => response('', { status: url.includes('back') ? 200 : 404 }));
    const ok = {
      id: 'c',
      name: 'c',
      field: 'menuUrl',
      url: 'https://c.example/x',
      verdict: 'ok',
      reason: 'HTTP 200',
    };
    const results = await recheckDead(
      [
        dead('a', 'https://a.example/back'),
        dead('b', 'https://b.example/gone'),
        ok,
        dead('d', 'not a url'),
      ],
      net,
    );
    expect(results.map((r) => r.verdict)).toEqual(['ok', 'dead', 'ok', 'dead']);
    expect(net.fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://a.example/back',
      'https://b.example/gone',
    ]);
  });
});

describe('main', () => {
  it('hands its main to runAsScript', () => {
    expect(script).toEqual([[expect.stringMatching(/\/scripts\/check-links\.mjs$/), main]]);
  });

  it('exits 1 when one link of several is dead', async () => {
    const mixed = (url) =>
      url.endsWith('/api/graphql')
        ? catalog([
            { id: 'a', name: 'A', menuUrl: 'https://a.example/gone' },
            { id: 'b', name: 'B', menuUrl: 'https://b.example/menu' },
          ])
        : response('', { status: url.includes('gone') ? 404 : 200 });
    expect(await main([], { env: {}, net: fakeNet(mixed), write: vi.fn() })).toBe(1);
  });

  it('writes the links dead both times where LINKS_DEAD says, and passes a blip', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'links-')), 'dead.json');
    let blips = 0;
    const once = (url) => {
      if (url.endsWith('/api/graphql'))
        return catalog([
          { id: 'a', name: 'A', menuUrl: 'https://a.example/gone' },
          { id: 'b', name: 'B', menuUrl: 'https://b.example/blip' },
        ]);
      if (url.includes('blip')) return response('', { status: blips++ === 0 ? 404 : 200 });
      return response('', { status: 404 });
    };
    expect(await main([], { env: { LINKS_DEAD: out }, net: fakeNet(once), write: vi.fn() })).toBe(
      1,
    );
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual([
      { id: 'a', name: 'A', field: 'menuUrl', url: 'https://a.example/gone', reason: 'HTTP 404' },
    ]);
  });

  const answer = (url) =>
    url.endsWith('/api/graphql')
      ? catalog([{ id: 'a', name: 'A', menuUrl: 'https://a.example/menu' }])
      : response('', { status: url.includes('gone') ? 404 : 200 });

  it('prints the report, writes it where LINKS_REPORT says, and exits 0 with nothing dead', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'links-')), 'report.md');
    const write = vi.fn();
    const net = fakeNet(answer);
    expect(await main([], { env: { LINKS_REPORT: out }, net, write })).toBe(0);
    expect(String(net.fetch.mock.calls[0][0])).toBe(
      'https://fog-and-frontier.vercel.app/api/graphql',
    );
    expect(write.mock.calls[0][0]).toContain('# Link audit');
    expect(readFileSync(out, 'utf8')).toBe(write.mock.calls[0][0]);
  });

  it('checks the site given, or LINKS_BASE_URL, and exits 1 when a link is dead', async () => {
    const dead = (url) =>
      url.endsWith('/api/graphql')
        ? catalog([{ id: 'a', name: 'A', menuUrl: 'https://a.example/gone' }])
        : answer(url);
    const net = fakeNet(dead);
    expect(await main(['https://preview.example'], { env: {}, net, write: vi.fn() })).toBe(1);
    expect(String(net.fetch.mock.calls[0][0])).toBe('https://preview.example/api/graphql');
    const fromEnv = fakeNet(answer);
    await main([], {
      env: { LINKS_BASE_URL: 'https://env.example' },
      net: fromEnv,
      write: vi.fn(),
    });
    expect(String(fromEnv.fetch.mock.calls[0][0])).toBe('https://env.example/api/graphql');
  });

  it('uses the real fetch, pacing and stdout by default', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        String(url).endsWith('/api/graphql')
          ? catalog([
              {
                id: 'a',
                name: 'A',
                menuUrl: 'https://a.example/1',
                sourceUrl: 'https://a.example/2',
              },
            ])
          : response(''),
      ),
    );
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      expect(await main([], { env: {} })).toBe(0);
    } finally {
      // Back to src/test/setup.ts's offline fetch, for the tests after this.
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    }
    expect(stdout.mock.calls[0][0]).toContain('# Link audit');
  });
});
