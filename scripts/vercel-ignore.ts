// Vercel's Ignored Build Step (vercel.json's `ignoreCommand`): skips a preview
// build when nothing that changed since the branch's last deployment can
// change the deployed site, so a push of only tests, CI, docs or evals spends
// none of Vercel's daily deployment cap (the free plan's 100 a day, shared
// with production, which then fails every build with "Resource is limited").
//
// Exit code, as Vercel reads it: 0 skips the build, 1 runs it. It builds
// whenever it can't tell: production, a commit the clone doesn't have, any
// git or GitHub error. Only a clean answer "every changed file is one the
// site never reads" skips.
//
// What a push is compared with: VERCEL_GIT_PREVIOUS_SHA, the last successful
// deployment of this branch, so commits skipped earlier count in the next
// push's diff and a skipped push never hides a change from the one after it.
// A branch's first push has none, so it is compared with its pull request's
// base (a stacked PR's is the branch below it), or with main when it has no
// pull request yet. That base is read from GitHub, and fetched by commit,
// the repository being public. A commit identical to the one compared with
// (a message-only amend, a rebase onto an unchanged base) changes no files
// and is skipped too.
//
//   VERCEL_ENV                 production always builds
//   VERCEL_GIT_PREVIOUS_SHA    the branch's last deployed commit
//   VERCEL_GIT_COMMIT_SHA      the pushed commit
//   VERCEL_GIT_PULL_REQUEST_ID, VERCEL_GIT_REPO_OWNER, VERCEL_GIT_REPO_SLUG
//                              where a first push's base comes from
//
// What the site never reads is IGNORABLE below. The smoke workflows are left
// out of it (a change to them must be smoke-tested). Nothing under scripts/ is
// listed (a script may one day be part of the build), nor a config file
// (vite.config.ts, vercel.json, package.json, tsconfig*.json).

import { execFileSync } from 'node:child_process';
import { runAsScript } from './run-as-script.ts';

export type Env = Record<string, string | undefined>;

/** Whether the deployed site can't depend on this path. */
export function isIgnorable(path: string): boolean {
  // Built on each call, not once at load: Stryker treats a module-level
  // pattern as a "static" mutant, which CI's incremental runs left unkilled
  // here, and the same goes for the sha and name checks below.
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
  const {
    VERCEL_GIT_REPO_OWNER: owner,
    VERCEL_GIT_REPO_SLUG: repo,
    VERCEL_GIT_PULL_REQUEST_ID: pull,
  } = env;
  if (!owner || !repo || !isName(owner) || !isName(repo)) return null;
  let ref = 'main';
  if (pull) {
    if (!/^\d+$/.test(pull)) return null;
    let body: unknown;
    try {
      const response = await fetchApi(
        `https://api.github.com/repos/${owner}/${repo}/pulls/${pull}`,
        {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vercel-ignore' },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        },
      );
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
export async function main(
  _argv: string[],
  env: Env = process.env,
  deps: Deps = realDeps,
): Promise<number> {
  const build = await shouldBuild(env, deps);
  console.log(
    build
      ? 'vercel-ignore: building.'
      : 'vercel-ignore: only tests, docs, CI or evals changed, skipping the build.',
  );
  return build ? 1 : 0;
}

runAsScript(import.meta.url, main);
