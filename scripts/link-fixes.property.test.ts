import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FIX_FIELDS, linkProblem, MAX_ENTRIES, parseFixes, SENTINEL_ID } from './link-fixes.ts';

// A fixes file is Claude's, so any text at all: parseFixes never throws, and
// whatever it takes holds every rule.
const anyEntry = fc.record({
  id: fc.oneof(fc.string(), fc.constant(SENTINEL_ID), fc.integer()),
  field: fc.oneof(fc.constantFrom(...FIX_FIELDS, 'allTrailsUrl', 'sourceUrl'), fc.string()),
  old: fc.oneof(fc.webUrl(), fc.string()),
  new: fc.oneof(fc.webUrl({ validSchemes: ['https', 'http'] }), fc.string()),
  why: fc.oneof(fc.string(), fc.constant(null)),
});

describe('parseFixes, for any input', () => {
  it('never throws on any text', async () => {
    await fc.assert(
      fc.property(fc.string(), (text) => {
        expect(() => parseFixes(text)).not.toThrow();
      }),
    );
  });

  it('takes only entries that follow every rule', async () => {
    await fc.assert(
      fc.property(fc.array(anyEntry, { maxLength: MAX_ENTRIES + 5 }), (entries) => {
        const parsed = parseFixes(JSON.stringify({ entries }));
        if ('problems' in parsed) {
          expect(parsed.problems.length).toBeGreaterThan(0);
          return;
        }
        expect(parsed.entries.length).toBeGreaterThan(0);
        expect(parsed.entries.length).toBeLessThanOrEqual(MAX_ENTRIES);
        const keys = new Set<string>();
        for (const e of parsed.entries) {
          expect(FIX_FIELDS).toContain(e.field);
          expect(e.id).not.toBe(SENTINEL_ID);
          expect(e.new).not.toBe(e.old);
          expect(new URL(e.new).protocol).toBe('https:');
          expect(linkProblem(e.field, e.new)).toBeNull();
          expect(e.why.trim()).not.toBe('');
          keys.add(`${e.id} ${e.field}`);
        }
        expect(keys.size).toBe(parsed.entries.length);
      }),
    );
  });
});
