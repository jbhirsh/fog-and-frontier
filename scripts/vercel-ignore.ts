// Vercel's Ignored Build Step (vercel.json's `ignoreCommand`): exit 0 skips builds.
// That's when changes since the last deployment, or base, can't affect the site. That spares
// the free plan's 100 daily deployments (shared with production). Production, or any doubt, builds.
// Compares against VERCEL_GIT_PREVIOUS_SHA, else the PR base or main. Smoke
// workflows aren't ignorable (must be smoke-tested), nor scripts/ (may join the
// build) or configs.

import { execFileSync } from 'node:child_process';
import { runAsScript } from './run-as-script.ts';

export type Env = Record<string, string | undefined>;

/** Whether the deployed site can't depend on this path. */
export function isIgnorable(path: string): boolean {
  // Built per call: Stryker's "static" mutants on module-level patterns survive
  // incremental CI runs; same for sha and name checks below.
  const ignorable: RegExp[] = [
    /\.md$/, // docs, CLAUDE.md, the PR template
    /^docs\//, // the README's screenshots
    /^\.github\/(?!workflows\/smoke)/, // workflows and CI settings, but not the smoke workflows: a change to them is smoke-tested
    /^eval\//, // the answer-quality evals
    /^tests\//, // the visual tests and their snapshots
    /^src\/test\//, // the unit tests' fakes and setup
    /\.test\.(ts|tsx|mjs)$/, // a test beside its module
  ];
  return ignorable.some((pattern) => pattern.test(path));
}

/** The files changed from one commit to another, or null when git can't say. */
export function changedFiles(previous: string, head: string, cwd?: string): string[] | null {
  try {
    const out = execFileSync('git', ['diff', '--name-only', '-z', previous, head], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return out.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

const isSha = (value: string) => /^[0-9a-f]{40}$/.test(value);
const isName = (value: string) => /^[\w.-]+$/.test(value);
const FETCH_TIMEOUT_MS = 10_000;

/** What the script asks of the world, so a test can answer instead. */
export type Deps = {
  diff: (previous: string, head: string) => string[] | null;
  /** The commit a branch's first push is compared with, fetched into the clone, or null. */
  base: (env: Env) => Promise<string | null>;
};

/** Fetches a ref or commit of a repository into the clone and returns its commit, or null. */
export function fetchCommit(url: string, ref: string, cwd?: string): string | null {
  try {
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: FETCH_TIMEOUT_MS,
      }).trim();
    git('fetch', '--no-tags', '--depth=1', url, ref);
    const sha = git('rev-parse', 'FETCH_HEAD');
    return isSha(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** A first push's base: its pull request's base branch (a stacked PR's is the one below it), else main. */
export async function firstPushBase(
  env: Env,
  fetchApi: typeof fetch = fetch,
  fetchRef: typeof fetchCommit = fetchCommit,
): Promise<string | null> {
  const { VERCEL_GIT_REPO_OWNER: owner, VERCEL_GIT_REPO_SLUG: repo, VERCEL_GIT_PULL_REQUEST_ID: pull } = env;
  if (!owner || !repo || !isName(owner) || !isName(repo)) return null;
  let ref = 'main';
  if (pull) {
    if (!/^\d+$/.test(pull)) return null;
    let body: unknown;
    try {
      const response = await fetchApi(`https://api.github.com/repos/${owner}/${repo}/pulls/${pull}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vercel-ignore' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      body = await response.json();
    } catch {
      return null;
    }
    const sha = (body as { base?: { sha?: unknown } | null } | null)?.base?.sha;
    if (typeof sha !== 'string' || !isSha(sha)) return null;
    ref = sha;
  }
  return fetchRef(`https://github.com/${owner}/${repo}.git`, ref);
}

/** Whether the build should run: false only when every changed file is ignorable. */
export async function shouldBuild(env: Env, deps: Deps): Promise<boolean> {
  const { VERCEL_ENV, VERCEL_GIT_PREVIOUS_SHA: previous, VERCEL_GIT_COMMIT_SHA: head } = env;
  if (VERCEL_ENV !== 'preview') return true;
  if (!head || !isSha(head)) return true;
  const from = previous ? (isSha(previous) ? previous : null) : await deps.base(env);
  if (from === null) return true;
  const files = deps.diff(from, head);
  return files === null || !files.every(isIgnorable);
}

export const realDeps: Deps = { diff: changedFiles, base: firstPushBase };

/** Vercel's exit code: 1 builds, 0 skips. */
export async function main(_argv: string[], env: Env = process.env, deps: Deps = realDeps): Promise<number> {
  const build = await shouldBuild(env, deps);
  console.log(
    build ? 'vercel-ignore: building.' : 'vercel-ignore: only tests, docs, CI or evals changed, skipping the build.',
  );
  return build ? 1 : 0;
}

runAsScript(import.meta.url, main);
