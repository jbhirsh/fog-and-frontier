import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changedFiles,
  fetchCommit,
  firstPushBase,
  isIgnorable,
  main,
  realDeps,
  shouldBuild,
  type Deps,
} from './vercel-ignore.ts';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const PREVIEW = { VERCEL_ENV: 'preview', VERCEL_GIT_PREVIOUS_SHA: A, VERCEL_GIT_COMMIT_SHA: B };
const diffing = (files: string[] | null, base: string | null = A): Deps => ({
  diff: () => files,
  base: () => Promise.resolve(base),
});

describe('isIgnorable', () => {
  it.each([
    'README.md',
    'CLAUDE.md',
    '.github/workflows/ci.yml',
    '.github/ci.json',
    '.github/workflows/visual.yml',
    'docs/screenshots/home.png',
    'eval/golden-set.json',
    'tests/visual/pages.spec.ts',
    'tests/visual/pages.spec.ts-snapshots/home-chromium-linux.png',
    'src/test/setup.ts',
    'src/lib/regions.test.ts',
    'scripts/vercel-ignore.test.ts',
    'api/_resolvers/trips.test.ts',
    'scripts/smoke.test.mjs',
  ])('ignores %s', (path) => expect(isIgnorable(path)).toBe(true));

  it.each([
    'src/App.tsx',
    'api/_schema.ts',
    '.github/workflows/smoke.yml',
    '.github/workflows/smoke-skipped.yml',
    'api/graphql.ts',
    'shared/isoRegions.ts',
    'vercel.json',
    '.vercelignore',
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    'scripts/gen-regions.ts',
    'public/robots.txt',
    'index.html',
    'src/index.css',
    'src/lib/regions.ts',
    'src/docs/x.ts',
    'src/.github/x.yml',
    'src/eval/x.ts',
    'src/tests/x.ts',
    'api/src/test/x.ts',
    'notes.md.ts',
    'src/a.test.tsx.snap',
  ])('does not ignore %s', (path) => expect(isIgnorable(path)).toBe(false));
});

describe('shouldBuild', () => {
  it('skips a push of only ignorable files, or of none', async () => {
    expect(await shouldBuild(PREVIEW, diffing(['README.md', 'tests/visual/pages.spec.ts']))).toBe(
      false,
    );
    expect(await shouldBuild(PREVIEW, diffing([]))).toBe(false);
  });

  it('builds when any file may reach the site', async () => {
    expect(await shouldBuild(PREVIEW, diffing(['README.md', 'src/App.tsx']))).toBe(true);
  });

  it('always builds production and anything that is not a preview', async () => {
    for (const VERCEL_ENV of ['production', 'development', undefined]) {
      expect(await shouldBuild({ ...PREVIEW, VERCEL_ENV }, diffing([]))).toBe(true);
    }
  });

  it('builds when it cannot tell: a bad sha, a git error', async () => {
    expect(await shouldBuild({ ...PREVIEW, VERCEL_GIT_COMMIT_SHA: undefined }, diffing([]))).toBe(
      true,
    );
    for (const bad of ['--output=x', 'z' + A, A + 'z']) {
      expect(await shouldBuild({ ...PREVIEW, VERCEL_GIT_PREVIOUS_SHA: bad }, diffing([]))).toBe(
        true,
      );
      expect(await shouldBuild({ ...PREVIEW, VERCEL_GIT_COMMIT_SHA: bad }, diffing([]))).toBe(true);
    }
    expect(await shouldBuild(PREVIEW, diffing(null))).toBe(true);
  });

  it("compares a branch's first push with its base, and builds when there is none", async () => {
    const first = { ...PREVIEW, VERCEL_GIT_PREVIOUS_SHA: undefined };
    expect(await shouldBuild(first, diffing(['README.md']))).toBe(false);
    expect(await shouldBuild(first, diffing(['src/App.tsx']))).toBe(true);
    expect(
      await shouldBuild({ ...first, VERCEL_GIT_PREVIOUS_SHA: '' }, diffing(['README.md'])),
    ).toBe(false);
    expect(await shouldBuild(first, diffing([], null))).toBe(true);
  });

  it('does not look for a base when the branch has a previous deployment', async () => {
    const deps = {
      diff: () => [],
      base: () => Promise.reject(new Error('asked')),
    } satisfies Deps;
    expect(await shouldBuild(PREVIEW, deps)).toBe(false);
  });
});

describe('main', () => {
  it('exits 0 for a skip and 1 for a build, saying which', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await main([], PREVIEW, diffing(['README.md']))).toBe(0);
    expect(await main([], PREVIEW, diffing(['src/App.tsx']))).toBe(1);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it("reads the process's environment and git by default", async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(await main([])).toBe(1);
    vi.unstubAllEnvs();
    log.mockRestore();
    expect(realDeps.diff).toBe(changedFiles);
    expect(realDeps.base).toBe(firstPushBase);
  });
});

describe('firstPushBase', () => {
  const OWNER = { VERCEL_GIT_REPO_OWNER: 'jbhirsh', VERCEL_GIT_REPO_SLUG: 'fog-and-frontier' };
  const PULL = { ...OWNER, VERCEL_GIT_PULL_REQUEST_ID: '388' };
  const BASE = 'c'.repeat(40);
  const REPO_URL = 'https://github.com/jbhirsh/fog-and-frontier.git';

  /** A fetch that answers every request alike, and a fetchCommit that records what it was asked. */
  const world = (body: unknown, ok = true) => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const fetched: [string, string][] = [];
    const fetchApi = ((url: string, init?: RequestInit) => {
      requests.push({ url, init });
      return Promise.resolve({ ok, json: () => Promise.resolve(body) });
    }) as unknown as typeof fetch;
    const fetchRef = (url: string, ref: string) => {
      fetched.push([url, ref]);
      return 'fetched';
    };
    return { requests, fetched, fetchApi, fetchRef };
  };

  it("reads the pull request's base commit from GitHub and fetches it", async () => {
    const w = world({ base: { sha: BASE } });
    expect(await firstPushBase(PULL, w.fetchApi, w.fetchRef)).toBe('fetched');
    expect(w.requests).toHaveLength(1);
    expect(w.requests[0]?.url).toBe(
      'https://api.github.com/repos/jbhirsh/fog-and-frontier/pulls/388',
    );
    expect(w.requests[0]?.init?.headers).toEqual({
      Accept: 'application/vnd.github+json',
      'User-Agent': 'vercel-ignore',
    });
    expect(w.requests[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(w.fetched).toEqual([[REPO_URL, BASE]]);
  });

  it('compares with main when there is no pull request, asking GitHub nothing', async () => {
    const w = world({});
    expect(await firstPushBase(OWNER, w.fetchApi, w.fetchRef)).toBe('fetched');
    expect(w.requests).toEqual([]);
    expect(w.fetched).toEqual([[REPO_URL, 'main']]);
  });

  it.each([
    ['an answer that is not ok', { base: { sha: BASE } }, false],
    ['no body', null, true],
    ['a body that is not an object', 'x', true],
    ['a body without a base', {}, true],
    ['a null base', { base: null }, true],
    ['a base with no sha', { base: {} }, true],
    ['a sha that is not a string', { base: { sha: 7 } }, true],
    ['a sha that is not a commit', { base: { sha: '--output=x' } }, true],
    ['a sha with extra characters', { base: { sha: BASE + 'z' } }, true],
  ])('has no base for %s', async (_name, body, ok) => {
    const w = world(body, ok);
    expect(await firstPushBase(PULL, w.fetchApi, w.fetchRef)).toBeNull();
    expect(w.fetched).toEqual([]);
  });

  it('has no base when GitHub is unreachable, or a name or number is not safe', async () => {
    const down = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    const w = world({ base: { sha: BASE } });
    expect(await firstPushBase(PULL, down, w.fetchRef)).toBeNull();
    const unsafe = [
      { VERCEL_GIT_PULL_REQUEST_ID: '388' },
      { ...PULL, VERCEL_GIT_REPO_OWNER: undefined },
      { ...PULL, VERCEL_GIT_REPO_SLUG: undefined },
      { ...PULL, VERCEL_GIT_REPO_OWNER: 'jb hirsh;x' },
      { ...PULL, VERCEL_GIT_REPO_SLUG: 'a b;c' },
      { ...PULL, VERCEL_GIT_PULL_REQUEST_ID: '1/../x' },
      { ...PULL, VERCEL_GIT_PULL_REQUEST_ID: '12ab' },
      { ...PULL, VERCEL_GIT_PULL_REQUEST_ID: 'ab12' },
    ];
    for (const env of unsafe) {
      expect(await firstPushBase(env, w.fetchApi, w.fetchRef)).toBeNull();
    }
    expect(w.requests).toEqual([]);
    expect(w.fetched).toEqual([]);
  });
});

describe('changedFiles', () => {
  // Git hooks export GIT_DIR (absolute in a worktree), which changedFiles'
  // git would follow instead of its cwd, diffing the outer repo.
  beforeEach(() => {
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
      vi.stubEnv(name, undefined);
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'ignore-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: dir },
      }).trim();
    git('init', '-q');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    return { dir, git };
  }

  it('lists the files that differ between two commits, names with spaces included', () => {
    const { dir, git } = repo();
    writeFileSync(join(dir, 'a.txt'), '1');
    git('add', 'a.txt');
    git('commit', '-qm', 'one');
    const first = git('rev-parse', 'HEAD');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', 'b c.ts'), '2');
    git('add', '.');
    git('commit', '-qm', 'two');
    const second = git('rev-parse', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', 'three');
    const third = git('rev-parse', 'HEAD');
    expect(changedFiles(first, second, dir)).toEqual(['src/b c.ts']);
    expect(changedFiles(second, third, dir)).toEqual([]);
    expect(changedFiles('c'.repeat(40), third, dir)).toBeNull();
  });

  it('fetches a ref of another repository into the clone, and says null for one it cannot reach', () => {
    const source = repo();
    writeFileSync(join(source.dir, 'a.txt'), '1');
    source.git('add', 'a.txt');
    source.git('commit', '-qm', 'one');
    const sha = source.git('rev-parse', 'HEAD');
    const branch = source.git('rev-parse', '--abbrev-ref', 'HEAD');
    const clone = repo();
    expect(fetchCommit(source.dir, branch, clone.dir)).toBe(sha);
    expect(fetchCommit(source.dir, 'nothing-here', clone.dir)).toBeNull();
  });
});
