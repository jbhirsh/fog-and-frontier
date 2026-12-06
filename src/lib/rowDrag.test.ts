import { describe, expect, it } from 'vitest';
import { dropIndex, rowShift } from './rowDrag';

// Three rows of 76px, from 100.
const rows = [0, 1, 2].map((k) => ({ top: 100 + 76 * k, height: 76 }));

describe('dropIndex', () => {
  it('stays put until its leading edge passes a neighbour’s middle', () => {
    expect(dropIndex(rows, 0, 0)).toBe(0);
    expect(dropIndex(rows, 0, 37)).toBe(0);
    // Its edge on the neighbour's middle isn't past it yet.
    expect(dropIndex(rows, 0, 38)).toBe(0);
    expect(dropIndex(rows, 1, -38)).toBe(1);
    expect(dropIndex(rows, 0, 39)).toBe(1);
    expect(dropIndex(rows, 1, -37)).toBe(1);
    expect(dropIndex(rows, 1, -39)).toBe(0);
  });

  it('swaps a tall row with a short one once it covers half of it', () => {
    const tall = [
      { top: 0, height: 130 },
      { top: 130, height: 86 },
    ];
    expect(dropIndex(tall, 0, 42)).toBe(0);
    expect(dropIndex(tall, 0, 44)).toBe(1);
    expect(dropIndex(tall, 1, -64)).toBe(1);
    expect(dropIndex(tall, 1, -66)).toBe(0);
  });

  it('drops past every row, whichever way', () => {
    expect(dropIndex(rows, 0, 400)).toBe(2);
    expect(dropIndex(rows, 2, -400)).toBe(0);
  });

  it('keeps a row it doesn’t know where it is', () => {
    expect(dropIndex(rows, 5, 100)).toBe(5);
  });
});

describe('rowShift', () => {
  it('moves the rows a drag down passes up a place', () => {
    expect([0, 1, 2, 3].map((k) => rowShift(k, 0, 2, 76))).toEqual([0, -76, -76, 0]);
  });

  it('moves the rows a drag up passes down a place', () => {
    expect([0, 1, 2, 3].map((k) => rowShift(k, 3, 1, 76))).toEqual([0, 76, 76, 0]);
  });

  it('moves nothing while the row is held where it was', () => {
    expect([0, 1, 2].map((k) => rowShift(k, 1, 1, 76))).toEqual([0, 0, 0]);
  });
});
