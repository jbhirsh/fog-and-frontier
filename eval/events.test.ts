import { afterEach, describe, expect, it, vi } from 'vitest';

/** A promise the test settles when it chooses, from outside any case. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { opened, open };
}
const event = (name: string, n: number) =>
  console.info(JSON.stringify({ level: 'info', event: name, n }));

// A fresh copy of the module, listening over a console.info that records
// what it's asked to print.
async function load() {
  const printed: unknown[][] = [];
  vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void printed.push(args));
  vi.resetModules();
  const { withEvents } = await import('./events.js');
  return { withEvents, printed };
}

describe('withEvents', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps each case’s events to itself while cases run side by side', async () => {
    const { withEvents } = await load();
    // Each event waits on its own gate; the gates open interleaved across
    // the two cases, and out of order within each.
    const gates = { a: [gate(), gate(), gate()], b: [gate(), gate()] };
    const run = (id: 'a' | 'b') =>
      withEvents(id, async () => {
        await Promise.all(
          gates[id].map(async ({ opened }, i) => {
            await opened;
            event(`${id}.event`, i);
          }),
        );
        return id;
      });
    const both = Promise.all([run('a'), run('b')]);
    for (const [id, i] of [
      ['a', 1],
      ['b', 0],
      ['a', 0],
      ['b', 1],
      ['a', 2],
    ] as const) {
      gates[id][i].open();
      await gates[id][i].opened;
    }
    const [a, b] = await both;
    expect(a.result).toBe('a');
    expect(a.events.map((e) => e.event)).toEqual(['a.event', 'a.event', 'a.event']);
    expect(a.events.map((e) => e.n)).toEqual([1, 0, 2]);
    expect(b.events.map((e) => e.event)).toEqual(['b.event', 'b.event']);
  });

  it('prints each line after its case’s id, and keeps only event lines', async () => {
    const { withEvents, printed } = await load();
    const { events } = await withEvents('gen-big-basin', () => {
      console.info('not json');
      console.info(JSON.stringify({ level: 'info' }));
      // JSON that isn't an object: a number, a string, null.
      console.info('5');
      console.info('"event"');
      console.info('null');
      event('draft.trail_search', 1);
      return Promise.resolve();
    });
    expect(events).toEqual([{ level: 'info', event: 'draft.trail_search', n: 1 }]);
    expect(printed[0]).toEqual(['[gen-big-basin]', 'not json']);
    expect(printed).toHaveLength(6);
    // Outside any case, a line prints as it is and is kept by none.
    console.info('outside');
    expect(printed.at(-1)).toEqual(['outside']);
    expect(events).toHaveLength(1);
  });

  it('listens once, however many cases run', async () => {
    const { withEvents, printed } = await load();
    await withEvents('one', () => Promise.resolve(event('x', 1)));
    const two = await withEvents('two', () => Promise.resolve(event('y', 2)));
    expect(printed).toEqual([
      ['[one]', JSON.stringify({ level: 'info', event: 'x', n: 1 })],
      ['[two]', JSON.stringify({ level: 'info', event: 'y', n: 2 })],
    ]);
    expect(two.events).toEqual([{ level: 'info', event: 'y', n: 2 }]);
  });
});
