import { describe, expect, it, vi } from 'vitest';

// Every place is `distance.meters` from the draft.
const distance = vi.hoisted(() => ({ meters: 0 }));
vi.mock('./_duplicates.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./_duplicates.js')>()),
  distanceMeters: () => distance.meters,
}));
vi.mock('./_db.js', () => ({ db: () => ({}) }));

const { PARENT_RADIUS_METERS, matchParent } = await import('./_parents.js');

describe('matchParent at the edge of reach', () => {
  const park = { id: 'point-reyes', name: 'Point Reyes National Seashore', lat: 38, lng: -122 };
  const draft = { name: 'Chimney Rock Trail', lat: 38, lng: -122, partOf: park.name };

  it('matches a park exactly as far away as a park may be', () => {
    distance.meters = PARENT_RADIUS_METERS;
    expect(matchParent(draft, [park])).toBe('point-reyes');
  });

  it('turns down a park a metre further', () => {
    distance.meters = PARENT_RADIUS_METERS + 1;
    expect(matchParent(draft, [park])).toBeNull();
  });
});
