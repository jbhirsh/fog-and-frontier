import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { linkResult, linkReturnURL, withoutLinkResult } from './accountLinks';

// Return addresses are untrusted. Reading any never throws, names only Google
// or Apple; tidying leaves no marks. linkResult reads back linkReturnURL.

const queries = fc
  .array(fc.tuple(fc.constantFrom('account', 'provider', 'error', 'view', 'q'), fc.string()), {
    maxLength: 6,
  })
  .map((pairs) => `?${new URLSearchParams(pairs).toString()}`);

describe('linkResult', () => {
  it('never throws, and names only Google or Apple', async () => {
    await fc.assert(
      fc.property(fc.oneof(queries, fc.string()), (search) => {
        const result = linkResult(search);
        if (result) expect(['google', 'apple']).toContain(result.provider);
      }),
    );
  });

  it('reads back what linkReturnURL wrote', async () => {
    await fc.assert(
      fc.property(
        queries,
        fc.constantFrom('google' as const, 'apple' as const),
        fc.constantFrom('linked' as const, 'link-failed' as const),
        (search, provider, outcome) => {
          const back = new URL(linkReturnURL(`https://example.com/p${search}`, provider, outcome));
          expect(linkResult(back.search)).toMatchObject({ provider, linked: outcome === 'linked' });
        },
      ),
    );
  });
});

describe('withoutLinkResult', () => {
  it('leaves nothing a linking added, and the rest as it was', async () => {
    await fc.assert(
      fc.property(queries, (search) => {
        const tidied = new URLSearchParams(withoutLinkResult(search));
        for (const name of ['account', 'provider', 'error', 'error_description']) {
          expect(tidied.has(name)).toBe(false);
        }
        const kept = [...new URLSearchParams(search)].filter(([name]) => name === 'view' || name === 'q');
        expect([...tidied]).toEqual(kept);
      }),
    );
  });
});
