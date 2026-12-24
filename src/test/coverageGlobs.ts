import viteConfigSource from '../../vite.config.ts?raw';

// Coverage globs from vite.config.ts's text, for tests that hold another list
// in step with them (mutationScope).
const coverageBlock = viteConfigSource.split('coverage: {')[1];

function arrayBody(key: 'include' | 'exclude'): string {
  return coverageBlock.split(`${key}: [`)[1].split(']')[0];
}

// The quoted globs in a chunk of the config, with `//` comments dropped first
// (their apostrophes would confuse the match).
function quotedGlobs(body: string): string[] {
  const code = body
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
  return [...code.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

// The globs in vite.config.ts's coverage `include` / `exclude` array.
export function coverageGlobs(key: 'include' | 'exclude'): string[] {
  return quotedGlobs(arrayBody(key));
}
