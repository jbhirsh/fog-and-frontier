import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Build caching (#346), here since vercel.json can't comment. Hashed /assets
// are `immutable` for a year; the rest revalidates. The SPA fallback excludes
// /assets/, so stale chunks 404, not cache index.html. That cached 404 is
// harmless unless rolled back to that deploy.

interface VercelConfig {
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as VercelConfig;

describe('vercel.json caching', () => {
  it('caches only /assets, for a year, as immutable', () => {
    expect(config.headers).toEqual([
      {
        source: '/assets/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ]);
  });

  it('sends every other path but the API to index.html, and never an asset', () => {
    const fallback = config.rewrites.find((r) => r.destination === '/index.html');
    expect(fallback?.source).toBe('/((?!api/|assets/).*)');
    // Vercel's sources are path-to-regexp patterns; this one's group is a plain regex.
    const pattern = new RegExp(`^${fallback?.source.slice(1).replace(/^\((.*)\)$/, '$1')}$`);
    expect(pattern.test('trips/abc')).toBe(true);
    expect(pattern.test('')).toBe(true);
    expect(pattern.test('assets/index-CS4_3lgu.js')).toBe(false);
    expect(pattern.test('api/graphql')).toBe(false);
  });
});
