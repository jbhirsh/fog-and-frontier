import { beforeEach, describe, expect, it, vi } from 'vitest';

// The public catalog read, called directly: a stored row the schema can't
// serve is skipped and logged with why, so the owner can find and fix it.
// Only the boundaries are mocked: the database and the server log.

const { execute, logServerError } = vi.hoisted(() => ({
  execute: vi.fn(),
  logServerError: vi.fn<(err: unknown, ctx: unknown) => void>(),
}));
vi.mock('../_db.js', () => ({ db: () => ({ execute }) }));
vi.mock('../_log.js', () => ({ logServerError }));

const { catalogActivities } = await import('./catalog.js');

const TRAIL = {
  id: 'a1',
  name: 'Trail',
  shortDescription: 's',
  category: 'hiking',
  region: 'sf',
  location: { city: 'X', coords: { lat: 1, lng: 2 } },
  duration: 'Half Day',
  coverImage: 'http://img',
};

function rows(...r: { id: unknown; j: unknown }[]) {
  execute.mockResolvedValue({ rows: r });
}

/** The reason each skipped row was logged with, by row id. */
function skipped(): [string, string][] {
  return logServerError.mock.calls.map(([err, ctx]) => [
    (ctx as { detail: string }).detail,
    (err as Error).message,
  ]);
}

beforeEach(() => {
  execute.mockReset();
  logServerError.mockReset();
});

describe('catalogActivities', () => {
  it('skips a row with no JSON, and logs it as that', async () => {
    rows({ id: 'none', j: null }, { id: 'num', j: 5 }, { id: 'a1', j: JSON.stringify(TRAIL) });
    const out = await catalogActivities();
    expect(out.map((a) => a.id)).toEqual(['a1']);
    expect(skipped()).toEqual([
      ['activities: row id none', 'skipped invalid catalog row: no JSON'],
      ['activities: row id num', 'skipped invalid catalog row: no JSON'],
    ]);
  });

  it('skips a row of malformed JSON, and logs it as that', async () => {
    rows({ id: 'bad', j: 'not json' }, { id: 'a1', j: JSON.stringify(TRAIL) });
    const out = await catalogActivities();
    expect(out.map((a) => a.id)).toEqual(['a1']);
    expect(skipped()).toEqual([
      ['activities: row id bad', 'skipped invalid catalog row: malformed JSON'],
    ]);
    expect(logServerError.mock.calls[0][1]).toMatchObject({ route: '/api/graphql' });
  });
});
