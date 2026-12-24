// `npm run gif -- <scenario.ts> [options]`: before/after GIFs via jbhirsh/ci's
// GIF tool (gif/cli.ts; settings in .github/ci.json's `gif`). Clones or pulls
// ../ci (a failed pull runs what's there), runs it with APP_ROOT here;
// CI_TOOLING_DIR names another clone. Scenario shapes (scripts/gif-types.ts) are
// copied so CI without ../ci passes; gif/selftest.ts catches drift.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAsScript } from './run-as-script.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Fetches the GIF tool (unless CI_TOOLING_DIR names a clone) and runs it with
 * these arguments; resolves to its exit code.
 * @param {readonly string[]} argv
 * @param {NodeJS.ProcessEnv} env
 * @param {string} root the checkout, beside which ../ci is cloned: given
 *   always, so a test can't reach a real one
 * @returns {Promise<number>}
 */
export function run(argv, env, root) {
  const given = env.CI_TOOLING_DIR;
  const tooling = given ? path.resolve(given) : path.resolve(root, '..', 'ci');
  /** Runs git, its output shown; says whether it worked. */
  const git = (/** @type {string[]} */ args) => spawnSync('git', args, { stdio: 'inherit', env }).status === 0;

  if (!given) {
    if (existsSync(path.join(tooling, '.git'))) {
      if (!git(['-C', tooling, 'pull', '--ff-only', '--quiet'])) {
        console.warn(`gif: couldn't update ${tooling}; running it as it is`);
      }
    } else if (!git(['clone', '--quiet', 'https://github.com/jbhirsh/ci', tooling])) {
      console.error(`gif: couldn't clone jbhirsh/ci into ${tooling}`);
      return Promise.resolve(1);
    }
  }
  // ci replaced gif/cli.mjs with cli.ts (jbhirsh/ci#155). cli.mjs still wins, for
  // older clones whose cli.ts alone did nothing. cli.ts needs Node 22.18+ type
  // stripping and a clone outside node_modules.
  const candidates = ['cli.mjs', 'cli.ts'].map((name) => path.join(tooling, 'gif', name));
  const cli = candidates.find((file) => existsSync(file));
  if (!cli) {
    console.error(`gif: ${candidates[0]} isn't there: is ${tooling} a clone of jbhirsh/ci?`);
    return Promise.resolve(1);
  }
  const result = spawnSync(process.execPath, [cli, ...argv], {
    stdio: 'inherit',
    env: { ...env, APP_ROOT: root },
  });
  return Promise.resolve(result.status ?? 1);
}

/**
 * `npm run gif`: runs the tool for this checkout, with this process's
 * environment.
 * @param {readonly string[]} argv
 */
export function main(argv) {
  return run(argv, process.env, ROOT);
}

runAsScript(import.meta.url, main);
