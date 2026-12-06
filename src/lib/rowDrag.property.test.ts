import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { dropIndex, rowShift } from './rowDrag';

// The pointer goes anywhere, over rows of any height: the drop is always a
// place in the day, and the rows passed make exactly the room it takes.

const day = fc
  .array(fc.integer({ min: 20, max: 200 }), { minLength: 1, maxLength: 12 })
  .map((heights) => {
    let top = 0;
    return heights.map((height) => {
      const row = { top, height };
      top += height;
      return row;
    });
  });

describe('a row’s drag, for any day and any pointer', () => {
  it('drops inside the day, and the rows passed move by the held row’s height', () => {
    fc.assert(
      fc.property(day, fc.nat(), fc.integer({ min: -5000, max: 5000 }), (rows, pick, dy) => {
        const from = pick % rows.length;
        const to = dropIndex(rows, from, dy);
        expect(to).toBeGreaterThanOrEqual(0);
        expect(to).toBeLessThan(rows.length);
        if (dy === 0) expect(to).toBe(from);
        const height = rows[from].height;
        const shifts = rows.map((_, k) => rowShift(k, from, to, height));
        expect(shifts[from]).toBe(0);
        expect(shifts.filter((s) => s !== 0)).toHaveLength(Math.abs(to - from));
        expect(shifts.reduce((a, b) => a + b, 0)).toBe((from - to) * height);
      }),
    );
  });
});
