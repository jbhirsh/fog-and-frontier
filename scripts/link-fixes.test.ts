import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MAX_ACTIVITY_JSON as CATALOG_MAX } from '../api/_resolvers/catalog.ts';
import {
  apply,
  changeRow,
  check,
  FIX_FIELDS,
  linkProblem,
  main,
  MAX_ACTIVITY_JSON,
  MAX_ENTRIES,
  parseFixes,
  readFiles,
  SENTINEL_ID,
  table,
} from './link-fixes.ts';
import type { Deps, Entry } from './link-fixes.ts';

// What the module handed runAsScript as it loaded.
const script = vi.hoisted(() => [] as unknown[][]);
vi.mock('./run-as-script.ts', async (original) => ({
  ...(await original<typeof import('./run-as-script.ts')>()),
  runAsScript: (...args: unknown[]) => script.push(args),
}));

const entry = (over: Partial<Entry> = {}): Entry => ({
  id: 'cafe',
  field: 'menuUrl',
  old: 'https://cafe.example/old-menu',
  new: 'https://cafe.example/menu',
  why: "the cafe's own site links it",
  ...over,
});

const file = (entries: unknown[]) => JSON.stringify({ entries });

/** A catalog row as `a.j` holds one: the fields parseCatalogActivity needs. */
const row = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: 'cafe',
    name: 'Cafe',
    shortDescription: 'Coffee.',
    category: 'food',
    region: 'bay-area',
    location: { city: 'Oakland', coords: { lat: 37.8, lng: -122.27 } },
    duration: '1 hour',
    coverImage: 'https://upload.wikimedia.org/x.jpg',
    menuUrl: 'https://cafe.example/old-menu',
    ...over,
  });

describe('the rules held equal elsewhere', () => {
  it("matches the catalog's size limit and the smoke check's activity", () => {
    expect(MAX_ACTIVITY_JSON).toBe(CATALOG_MAX);
    expect(readFileSync('scripts/smoke.mjs', 'utf8')).toContain(
      `const SENTINEL_ACTIVITY_SLUG = '${SENTINEL_ID}';`,
    );
  });
});

describe('linkProblem', () => {
  it('takes an https link a save keeps', () => {
    expect(linkProblem('menuUrl', 'https://cafe.example/menu')).toBeNull();
  });

  it.each([
    ['menuUrl', 'http://cafe.example/menu', 'https'],
    ['menuUrl', 'not a link', 'https'],
    ['menuUrl', 'https://vertexaisearch.cloud.google.com/x', 'a save keeps'],
    ['dogRulesUrl', 'https://www.bringfido.com/x', 'listing site'],
    ['coverImage', 'https://images.example/x.jpg', 'CDN_HOSTS'],
  ] as const)('refuses %s %s', (field, url, why) => {
    expect(linkProblem(field, url)).toContain(why);
  });

  it("asks only a dog rules link to be the place's own page", () => {
    expect(linkProblem('menuUrl', 'https://www.bringfido.com/x')).toBeNull();
  });

  it('takes a cover image on an image host the app serves', () => {
    expect(linkProblem('coverImage', 'https://upload.wikimedia.org/a.jpg')).toBeNull();
  });
});

describe('parseFixes', () => {
  it('reads the entries', () => {
    expect(parseFixes(file([entry()]))).toEqual({ entries: [entry()] });
    expect(FIX_FIELDS).not.toContain('allTrailsUrl');
    expect(FIX_FIELDS).not.toContain('sourceUrl');
  });

  it('takes as many entries as the limit', () => {
    const most = Array.from({ length: MAX_ENTRIES }, (_, i) => entry({ id: `a${i}` }));
    expect(parseFixes(file(most))).toEqual({ entries: most });
  });

  it.each([
    ['not JSON', 'nope', 'not JSON'],
    ['null', 'null', 'no `entries` list'],
    ['a null entry', file([null]), 'entry 1: not an object'],
    ['no list', '{}', 'no `entries` list'],
    ['an empty list', file([]), 'no entries'],
    ['too many', file(Array.from({ length: MAX_ENTRIES + 1 }, () => entry())), 'more than 50'],
    ['a non-object', file([1]), 'entry 1: not an object'],
    ['no id', file([{ ...entry(), id: ' ' }]), 'no id'],
    ['allTrailsUrl', file([entry({ field: 'allTrailsUrl' as Entry['field'] })]), 'field must be'],
    ['sourceUrl', file([entry({ field: 'sourceUrl' as Entry['field'] })]), 'field must be'],
    ['no why', file([{ ...entry(), why: '' }]), 'must be text'],
    ['an old link not text', file([{ ...entry(), old: 3 }]), 'must be text'],
    ['the sentinel', file([entry({ id: SENTINEL_ID })]), "smoke check's activity"],
    ['no change', file([entry({ new: entry().old })]), 'new is the old link'],
    ['a bad link', file([entry({ new: 'http://x.example' })]), 'new is not an https link'],
    ['the same field twice', file([entry(), entry()]), "cafe's menuUrl is in the file twice"],
  ])('refuses %s', (_name, text, problem) => {
    const parsed = parseFixes(text);
    expect('problems' in parsed && parsed.problems.join('\n')).toContain(problem);
  });
});

describe('readFiles', () => {
  const files: Record<string, string> = {
    'a.json': file([entry()]),
    'b.json': file([entry({ field: 'reservationUrl' })]),
    'c.json': file([entry()]),
    'bad.json': '{}',
  };
  const read = (f: string) => {
    if (!(f in files)) throw new Error('missing');
    return files[f];
  };

  it("reads every file's entries", () => {
    expect(readFiles(['a.json', 'b.json'], read)).toHaveLength(2);
  });

  it('needs a file', () => {
    expect(() => readFiles([], read)).toThrow('name the fixes files');
  });

  it('names every problem by its file, and an entry in two files', () => {
    expect(() => readFiles(['a.json', 'c.json', 'bad.json', 'gone.json'], read)).toThrow(
      "bad.json: no `entries` list\ngone.json: can't be read\ncafe's menuUrl is in two files",
    );
  });
});

describe('changeRow', () => {
  it('changes only the field, when it still holds the old link', () => {
    const result = changeRow(row(), entry());
    expect(result.ok && JSON.parse(result.json)).toEqual(
      JSON.parse(row({ menuUrl: 'https://cafe.example/menu' })),
    );
  });

  it('matches a stored link with spaces around it, either side', () => {
    expect(changeRow(row({ menuUrl: ' https://cafe.example/old-menu\n' }), entry()).ok).toBe(true);
    expect(changeRow(row(), entry({ old: ' https://cafe.example/old-menu ' })).ok).toBe(true);
  });

  it('takes a row exactly as long as the limit', () => {
    const base = JSON.stringify({ ...JSON.parse(row()), menuUrl: entry().new, description: '' });
    const fits = row({ description: 'x'.repeat(MAX_ACTIVITY_JSON - base.length) });
    const result = changeRow(fits, entry());
    expect(result.ok && result.json.length).toBe(MAX_ACTIVITY_JSON);
  });

  it('skips a field that changed since', () => {
    expect(changeRow(row({ menuUrl: 'https://cafe.example/other' }), entry())).toEqual({
      ok: false,
      why: 'menuUrl no longer holds the old link',
      skip: true,
    });
  });

  it('refuses a row that is not JSON, not an object, too long or one the catalog would drop', () => {
    expect(changeRow('nope', entry())).toMatchObject({ ok: false, why: 'its row is not JSON' });
    expect(changeRow('[]', entry())).toEqual({ ok: false, why: 'its row is not an object' });
    const long = row({ description: 'x'.repeat(MAX_ACTIVITY_JSON) });
    expect(changeRow(long, entry())).toEqual({ ok: false, why: 'the row would be too long' });
    const refused = changeRow(row({ name: null }), entry());
    expect(!refused.ok && refused.why).toBe('the catalog would refuse it (name)');
  });
});

describe('table', () => {
  it('keeps each cell on one line, with no pipe', () => {
    expect(table([{ entry: entry({ old: 'a|b\n\n c' }), result: 'ok' }])).toContain(
      '| `cafe` | menuUrl | a\\|b c | https://cafe.example/menu | ok |',
    );
  });
});

/** A response as fetch gives one. */
function response(body: string, status = 200, type = 'text/html') {
  return new Response(body, { status, headers: { 'content-type': type } });
}

const catalogAnswer = (activities: unknown[]) =>
  response(JSON.stringify({ data: { activities } }), 200, 'application/json');

type Stmt = { sql: string; args?: { value: string }[] };
type Pipeline = {
  requests: { type: string; stmt?: Stmt; batch?: { steps: { stmt: Stmt }[] } }[];
};

type Fake = {
  files?: Record<string, string>;
  catalog?: unknown[];
  after?: unknown[];
  link?: number;
  rows?: string[][];
  affected?: number;
  /** Every read of the catalog fails. */
  offline?: boolean;
  /** An UPDATE Turso refuses, with this message. */
  refuse?: string;
  turso?: number;
  env?: Record<string, string>;
};

/** Deps with a network answering the catalog, links and Turso as given. */
function deps(given: Fake = {}) {
  const catalog = given.catalog ?? [{ id: 'cafe', menuUrl: 'https://cafe.example/old-menu' }];
  const {
    files = { 'f.json': file([entry()]) },
    after = catalog,
    link = 200,
    rows = [['cafe', row()]],
    affected = 1,
    refuse,
    offline = false,
    turso = 200,
    env = { TURSO_HOST: 'db.example', TURSO_LINK_FIXES_TOKEN: 'tok' },
  } = given;
  const out: string[] = [];
  const sent: Pipeline[] = [];
  const urls: string[] = [];
  const headers: Record<string, string>[] = [];
  let catalogReads = 0;
  const answer = (url: string, body: string): Response => {
    if (url.endsWith('/api/graphql')) return catalogAnswer(catalogReads++ === 0 ? catalog : after);
    if (url !== 'https://db.example/v2/pipeline') return response('', link);
    const sentBody = JSON.parse(body) as Pipeline;
    sent.push(sentBody);
    if (turso !== 200) return response(`no${'.'.repeat(300)}`, turso);
    // A batch as Turso runs one: a step after a failed one doesn't run, and
    // ROLLBACK runs only when COMMIT didn't.
    const batch = (steps: { stmt: Stmt }[]) => {
      const step_results: unknown[] = [];
      const step_errors: unknown[] = [];
      let failed = false;
      for (const { stmt } of steps) {
        const runs: boolean = stmt.sql === 'ROLLBACK' ? failed : !failed;
        const refused: boolean = runs && refuse !== undefined && stmt.sql.startsWith('UPDATE');
        failed ||= refused;
        const count = stmt.sql.startsWith('UPDATE') ? affected : 0;
        step_results.push(runs && !refused ? { affected_row_count: count } : null);
        step_errors.push(refused ? { message: refuse } : null);
      }
      return { step_results, step_errors };
    };
    const results = sentBody.requests.map((r) =>
      r.type === 'close'
        ? { type: 'ok', response: { type: 'close' } }
        : {
            type: 'ok',
            response: {
              result: r.batch
                ? batch(r.batch.steps)
                : { rows: rows.map((r2) => r2.map((value) => ({ type: 'text', value }))) },
            },
          },
    );
    return response(JSON.stringify({ results }), 200, 'application/json');
  };
  const fetch = vi.fn(
    (input: string | URL, init?: { body?: string; headers?: Record<string, string> }) => {
      const url = input instanceof URL ? input.href : input;
      urls.push(url);
      if (url.includes('db.example')) headers.push(init?.headers ?? {});
      if (offline && url.endsWith('/api/graphql')) return Promise.reject(new Error('offline'));
      return Promise.resolve(answer(url, init?.body ?? ''));
    },
  );
  const d: Deps = {
    env,
    net: { fetch: fetch as unknown as typeof globalThis.fetch },
    read: (f) => files[f],
    write: (m) => out.push(m),
    now: () => 1700000000000,
  };
  return { d, out, sent, fetch, urls, headers };
}

describe('check', () => {
  it('passes an entry whose old link production holds and whose new one answers', async () => {
    const { d, out, urls } = deps();
    expect(await check(['f.json'], d)).toBe(0);
    expect(out[0]).toContain('| ok: new answers HTTP 200 |');
    expect(urls[0]).toBe('https://fog-and-frontier.vercel.app/api/graphql');
    expect(urls.some((u) => u.includes('db.example'))).toBe(false);
  });

  it('fails a link that does not answer, a changed field and a missing activity', async () => {
    const dead = deps({ link: 404 });
    expect(await check(['f.json'], dead.d)).toBe(1);
    expect(dead.out[0]).toContain('new is dead: HTTP 404');
    const moved = deps({ catalog: [{ id: 'cafe', menuUrl: 'https://cafe.example/now' }] });
    expect(await check(['f.json'], moved.d)).toBe(1);
    expect(moved.out[0]).toContain('menuUrl holds https://cafe.example/now, not the old link');
    const empty = deps({ catalog: [{ id: 'cafe' }] });
    expect(await check(['f.json'], empty.d)).toBe(1);
    expect(empty.out[0]).toContain('menuUrl holds nothing');
    const gone = deps({ catalog: [] });
    expect(await check(['f.json'], gone.d)).toBe(1);
    expect(gone.out[0]).toContain('no such activity in the catalog');
  });

  it('shows a field holding something other than text', async () => {
    const odd = deps({ catalog: [{ id: 'cafe', menuUrl: 3 }] });
    expect(await check(['f.json'], odd.d)).toBe(1);
    expect(odd.out[0]).toContain('menuUrl holds 3, not the old link');
  });

  it('holds a new cover image to serving an image', async () => {
    const cover = entry({ field: 'coverImage', new: 'https://upload.wikimedia.org/new.jpg' });
    const { d, out } = deps({
      files: { 'f.json': file([cover]) },
      catalog: [{ id: 'cafe', coverImage: cover.old }],
    });
    expect(await check(['f.json'], d)).toBe(1);
    expect(out[0]).toContain('not an image');
  });

  it('reads the site LINKS_BASE_URL names', async () => {
    const { d, urls } = deps({ env: { LINKS_BASE_URL: 'https://preview.example' } });
    await check(['f.json'], d);
    expect(urls[0]).toBe('https://preview.example/api/graphql');
  });
});

describe('apply', () => {
  const applied = [{ id: 'cafe', menuUrl: 'https://cafe.example/menu' }];

  it('reads the rows, changes each link where it still holds the old one, and reads it back', async () => {
    const { d, out, sent } = deps({ catalog: applied });
    expect(await apply(['f.json'], d)).toBe(0);
    expect(sent[0].requests[0].stmt?.sql).toBe('SELECT id, j FROM a WHERE id IN (?)');
    const steps = sent[1].requests[0].batch?.steps.map((step) => step.stmt) ?? [];
    expect(steps.map((stmt) => stmt.sql.split(' ')[0])).toEqual([
      'BEGIN',
      'UPDATE',
      'COMMIT',
      'ROLLBACK',
    ]);
    const update = steps[1];
    expect(update.sql).toBe(
      "UPDATE a SET j = json_set(j, '$.menuUrl', ?), t = ? WHERE id = ? AND trim(json_extract(j, '$.menuUrl'), ' ' || char(9, 10, 13)) = ?",
    );
    expect(update.args?.map((a) => a.value)).toEqual([
      'https://cafe.example/menu',
      '1700000000000',
      'cafe',
      'https://cafe.example/old-menu',
    ]);
    expect(sent[1].requests.at(-1)?.type).toBe('close');
    expect(sent[0].requests[0].stmt?.args?.map((a) => a.value)).toEqual(['cafe']);
    expect(
      sent[1].requests[0].batch?.steps.map((step) => 'condition' in step && step.condition),
    ).toEqual([
      false,
      { type: 'ok', step: 0 },
      { type: 'ok', step: 1 },
      { type: 'not', cond: { type: 'ok', step: 2 } },
    ]);
    expect(out[0]).toContain(
      '| https://cafe.example/old-menu | https://cafe.example/menu | changed |',
    );
  });

  it('skips a link changed before the run or during it, writing nothing for the first', async () => {
    const before = deps({ rows: [['cafe', row({ menuUrl: 'https://cafe.example/now' })]] });
    expect(await apply(['f.json'], before.d)).toBe(0);
    expect(before.sent).toHaveLength(1);
    expect(before.urls.filter((u) => u.endsWith('/api/graphql'))).toEqual([]);
    expect(before.out[0]).toContain('skipped: menuUrl no longer holds the old link');
    const during = deps({ affected: 0 });
    expect(await apply(['f.json'], during.d)).toBe(0);
    expect(during.out[0]).toContain('skipped: changed since it was read');
  });

  it('writes nothing when any entry is refused', async () => {
    const two = file([entry(), entry({ id: 'park', field: 'reservationUrl' })]);
    const { d, out, sent } = deps({
      files: { 'f.json': two },
      rows: [
        ['cafe', row()],
        ['park', row({ reservationUrl: 'https://cafe.example/old-menu', name: null })],
      ],
    });
    expect(await apply(['f.json'], d)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(out[0]).toContain('nothing applied');
    expect(out[0]).toContain('refused: the catalog would refuse it (name)');
  });

  it('skips an activity deleted since, and applies the rest', async () => {
    const two = file([entry(), entry({ id: 'gone', field: 'reservationUrl' })]);
    const { d, out } = deps({ files: { 'f.json': two }, catalog: applied });
    expect(await apply(['f.json'], d)).toBe(0);
    expect(out[0]).toContain('skipped: no such activity');
    expect(out[0]).toContain('| changed |');
  });

  it('matches a stored link with spaces around it', async () => {
    const { d, out } = deps({
      catalog: applied,
      rows: [['cafe', row({ menuUrl: ' https://cafe.example/old-menu\n' })]],
    });
    const {
      d: d2,
      out: out2,
      sent,
    } = deps({
      catalog: applied,
      files: { 'f.json': file([entry({ old: ' https://cafe.example/old-menu ' })]) },
    });
    expect(await apply(['f.json'], d2)).toBe(0);
    expect(out2[0]).toContain('| changed |');
    expect(sent[1].requests[0].batch?.steps[1].stmt.args?.[3].value).toBe(
      'https://cafe.example/old-menu',
    );
    expect(await apply(['f.json'], d)).toBe(0);
    expect(out[0]).toContain('| changed |');
  });

  it('fails when any one link reads back wrong', async () => {
    const two = file([entry(), entry({ field: 'reservationUrl' })]);
    const { d, out } = deps({
      files: { 'f.json': two },
      rows: [['cafe', row({ reservationUrl: 'https://cafe.example/old-menu' })]],
      catalog: applied,
    });
    expect(await apply(['f.json'], d)).toBe(1);
    expect(out[0]).toContain(
      '| menuUrl | https://cafe.example/old-menu | https://cafe.example/menu | changed |',
    );
    expect(out[0]).toContain('changed, but the catalog reads nothing');
  });

  it('changes nothing when Turso refuses one of the changes', async () => {
    const { d, sent } = deps({ refuse: 'disk full' });
    await expect(apply(['f.json'], d)).rejects.toThrow(
      'Turso refused the change, so no link changed: disk full',
    );
    expect(sent).toHaveLength(2);
  });

  it("refuses a batch Turso answered oddly: an error after COMMIT, or no COMMIT's result", async () => {
    const odd = (result: unknown) => {
      const { d, fetch } = deps();
      const real = fetch.getMockImplementation();
      let calls = 0;
      fetch.mockImplementation((input, init) =>
        calls++ === 1
          ? Promise.resolve(
              response(
                JSON.stringify({ results: [{ type: 'ok', response: { result } }] }),
                200,
                'application/json',
              ),
            )
          : real!(input, init),
      );
      return apply(['f.json'], d);
    };
    const done = { affected_row_count: 1 };
    await expect(
      odd({
        step_results: [done, done, done, null],
        step_errors: [null, null, null, { message: 'late' }],
      }),
    ).rejects.toThrow('so no link changed: late');
    await expect(odd({ step_results: [done, done, null, null], step_errors: [] })).rejects.toThrow(
      'so no link changed: no result',
    );
    await expect(odd(undefined)).rejects.toThrow('so no link changed: no result');
    // A batch with no errors listed at all went through.
    expect(await odd({ step_results: [done, done, done, null] })).toBe(1);
  });

  it('still writes the table when the read back fails', async () => {
    const { d, out } = deps({ offline: true });
    expect(await apply(['f.json'], d)).toBe(1);
    expect(out[0]).toContain('changed, but the catalog read failed: offline');
  });

  it('fails when the catalog reads something else after the change', async () => {
    const { d, out } = deps({ catalog: [] });
    expect(await apply(['f.json'], d)).toBe(1);
    expect(out[0]).toContain('changed, but the catalog reads nothing');
  });

  it('sends the token and asks for JSON', async () => {
    const { d, headers } = deps({
      catalog: [{ id: 'cafe', menuUrl: 'https://cafe.example/menu' }],
    });
    await apply(['f.json'], d);
    expect(headers[0]).toEqual({ 'content-type': 'application/json', authorization: 'Bearer tok' });
  });

  it('needs the host and the token, and says how to renew a refused one', async () => {
    await expect(apply(['f.json'], deps({ env: {} }).d)).rejects.toThrow('TURSO_HOST and');
    const hostOnly = deps({ env: { TURSO_HOST: 'db.example' } });
    await expect(apply(['f.json'], hostOnly.d)).rejects.toThrow('TURSO_HOST and');
    await expect(apply(['f.json'], deps({ turso: 403 }).d)).rejects.toThrow('HTTP 403): it may');
    await expect(apply(['f.json'], deps({ turso: 401 }).d)).rejects.toThrow(
      'turso db tokens create fog-and-frontier-prod -p a:data_read,data_update -e 365d',
    );
    const failed = apply(['f.json'], deps({ turso: 500 }).d);
    await expect(failed).rejects.toThrow(`HTTP 500: no${'.'.repeat(198)}`);
    await expect(failed).rejects.not.toThrow(`no${'.'.repeat(199)}`);
  });

  it('fails on a statement Turso refused', async () => {
    const { d, fetch } = deps();
    fetch.mockImplementationOnce(() =>
      Promise.resolve(
        response(JSON.stringify({ results: [{ type: 'error', error: { message: 'bad' } }] })),
      ),
    );
    await expect(apply(['f.json'], d)).rejects.toThrow('Turso refused a statement: bad');
    fetch.mockImplementationOnce(() => Promise.resolve(response('{}')));
    await expect(apply(['f.json'], d)).rejects.toThrow('Turso refused a statement: no result');
    fetch.mockImplementationOnce(() =>
      Promise.resolve(response(JSON.stringify({ results: [{ type: 'error' }] }))),
    );
    await expect(apply(['f.json'], d)).rejects.toThrow('Turso refused a statement: no result');
  });

  it("reads an answer with no rows as no activity, and ignores the close's own result", async () => {
    const { d, out, fetch } = deps();
    fetch.mockImplementationOnce(() =>
      Promise.resolve(response(JSON.stringify({ results: [{ type: 'ok' }, { type: 'error' }] }))),
    );
    expect(await apply(['f.json'], d)).toBe(0);
    expect(out[0]).toContain('skipped: no such activity');
  });
});

describe('main', () => {
  it('hands its main to runAsScript', () => {
    expect(script).toContainEqual([expect.stringMatching(/\/scripts\/link-fixes\.ts$/), main]);
  });

  it('runs check or apply, and refuses anything else', async () => {
    const { d } = deps({ after: [{ id: 'cafe', menuUrl: 'https://cafe.example/menu' }] });
    expect(await main(['check', 'f.json'], d)).toBe(0);
    expect(await main(['apply', 'f.json'], d)).toBe(0);
    await expect(main(['delete'], d)).rejects.toThrow('usage: link-fixes.ts check|apply');
  });

  it('reads the files, the network, the clock and the env, and writes stdout and the summary, by default', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'link-fixes-'));
    const fixes = join(dir, 'f.json');
    writeFileSync(fixes, file([entry()]));
    const summary = join(dir, 'summary.md');
    const { fetch, sent } = deps({
      catalog: [{ id: 'cafe', menuUrl: 'https://cafe.example/menu' }],
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('TURSO_HOST', 'db.example');
    vi.stubEnv('TURSO_LINK_FIXES_TOKEN', 'tok');
    vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
    vi.stubEnv('LINKS_BASE_URL', undefined);
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const before = Date.now();
    try {
      expect(await main(['apply', fixes])).toBe(0);
      expect(String(write.mock.calls[0][0])).toContain('# Link fixes: applied');
      expect(readFileSync(summary, 'utf8')).toContain('| changed |');
      const t = Number(sent[1].requests[0].batch?.steps[1].stmt.args?.[1].value);
      expect(t).toBeGreaterThanOrEqual(before);
      vi.stubEnv('GITHUB_STEP_SUMMARY', '');
      await expect(main(['nope'])).rejects.toThrow('usage');
      // The link has changed by now, so check fails: only where it writes matters here.
      expect(await main(['check', fixes])).toBe(1);
      expect(readFileSync(summary, 'utf8')).not.toContain('# Link fixes: check');
    } finally {
      write.mockRestore();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
